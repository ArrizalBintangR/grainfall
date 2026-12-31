/** One peer-to-peer link: lossy datagrams for inputs, ordered reliable strings for the handshake. */
export interface Transport {
  readonly open: boolean;
  send(data: Uint8Array): void;
  sendReliable(msg: string): void;
  onData: (d: Uint8Array) => void;
  onReliable: (m: string) => void;
  onOpen: () => void;
  onClose: (why: string) => void;
  /** deliver whatever is due (only the simulated link needs it) */
  poll(): void;
  close(): void;
}
const nop = (): void => {};
const MAX_DATAGRAM = 1024, MAX_RELIABLE = 8192;

abstract class Base implements Transport {
  open = false;
  protected closed = false;
  onData: (d: Uint8Array) => void = nop;
  onReliable: (m: string) => void = nop;
  onOpen: () => void = nop;
  onClose: (why: string) => void = nop;
  abstract send(d: Uint8Array): void;
  abstract sendReliable(m: string): void;
  poll(): void {}
  close(): void { this.open = false; this.closed = true; }
  protected opened(): void { if (this.open || this.closed) return; this.open = true; this.onOpen(); }
  protected lost(why: string): void { if (this.closed) return; this.close(); this.onClose(why); }
}

// ───────────────────────── simulated link ─────────────────────────
export interface LinkQuality { latencyMs: number; jitterMs: number; lossPct: number }
export class LoopbackTransport extends Base {
  private peer!: LoopbackTransport;
  private queue: { at: number; d: Uint8Array | string }[] = [];
  private relAt = 0;
  private constructor(private q: LinkQuality, private now: () => number, private rand: () => number) { super(); this.open = true; }
  /** change conditions on a live link (both directions share one quality) */
  tune(q: LinkQuality): void { Object.assign(this.q, q); }
  static pair(q: LinkQuality, now: () => number = () => performance.now(), rand: () => number = Math.random): [LoopbackTransport, LoopbackTransport] {
    q = { ...q };
    const a = new LoopbackTransport(q, now, rand), b = new LoopbackTransport(q, now, rand);
    a.peer = b; b.peer = a; return [a, b];
  }
  private delay(): number { return Math.max(0, this.q.latencyMs + (this.rand() * 2 - 1) * this.q.jitterMs); }
  send(d: Uint8Array): void {
    if (this.closed || this.rand() * 100 < this.q.lossPct) return;
    this.peer.queue.push({ at: this.now() + this.delay(), d: d.slice() });
  }
  sendReliable(m: string): void {
    if (this.closed) return;
    this.relAt = Math.max(this.relAt, this.now() + this.delay());
    this.peer.queue.push({ at: this.relAt, d: m });
  }
  override poll(): void {
    const t = this.now(), due = this.queue.filter((m) => m.at <= t);
    if (!due.length) return;
    this.queue = this.queue.filter((m) => m.at > t);
    due.sort((a, b) => a.at - b.at);
    for (const m of due) { if (typeof m.d === 'string') this.onReliable(m.d); else this.onData(m.d); }
  }
  override close(): void { const p = this.peer; const was = !this.closed; super.close(); this.queue = []; if (was) p.lost('partner left'); }
}

// ───────────────────────── two tabs of one browser ─────────────────────────
export class BroadcastChannelTransport extends Base {
  private ch: BroadcastChannel;
  private readonly id = crypto.getRandomValues(new Uint32Array(1))[0];
  private peer = 0;
  private timer = 0;
  constructor(private host: boolean) {
    super();
    this.ch = new BroadcastChannel('grainfall-coop');
    this.ch.onmessage = (e) => this.recv(e.data);
    if (!host) { this.post('join'); this.timer = window.setInterval(() => this.post('join'), 500); }
    window.addEventListener('pagehide', this.bye);
  }
  private bye = (): void => this.close();
  private post(k: string, d?: unknown): void { if (!this.closed) this.ch.postMessage({ k, from: this.id, to: this.peer, d }); }
  private recv(m: any): void {
    if (this.closed || typeof m !== 'object' || m === null || typeof m.k !== 'string' || !Number.isInteger(m.from)) return;
    if (this.host && m.k === 'join' && (!this.peer || this.peer === m.from)) { this.peer = m.from; this.post('accept'); this.opened(); return; }
    if (!this.host && m.k === 'accept' && m.to === this.id && !this.peer) { this.peer = m.from; clearInterval(this.timer); this.opened(); return; }
    if (m.to !== this.id || m.from !== this.peer) return;
    if (m.k === 'u' && m.d instanceof Uint8Array && m.d.length <= MAX_DATAGRAM) this.onData(m.d);
    else if (m.k === 'r' && typeof m.d === 'string' && m.d.length <= MAX_RELIABLE) this.onReliable(m.d);
    else if (m.k === 'bye') this.lost('partner closed the tab');
  }
  send(d: Uint8Array): void { if (this.open) this.post('u', d); }
  sendReliable(m: string): void { if (this.open) this.post('r', m); }
  override close(): void {
    if (this.closed) return;
    if (this.peer) this.post('bye');
    clearInterval(this.timer); window.removeEventListener('pagehide', this.bye);
    super.close(); this.ch.close();
  }
}

// ───────────────────────── WebRTC with copy-paste signalling ─────────────────────────
const PREFIX = { offer: 'GFO1.', answer: 'GFA1.' } as const;
async function pump(data: Uint8Array, tr: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array> {
  const rd = new Blob([data as BlobPart]).stream().pipeThrough(tr as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const parts: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    n += value.length;
    if (n > limit) { void rd.cancel(); throw new Error('code too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export async function encodeCode(kind: 'offer' | 'answer', sdp: string): Promise<string> {
  const z = await pump(new TextEncoder().encode(sdp), new CompressionStream('deflate-raw'), 65536);
  let s = ''; for (const b of z) s += String.fromCharCode(b);
  return PREFIX[kind] + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function decodeCode(kind: 'offer' | 'answer', code: string): Promise<string> {
  const c = String(code).replace(/\s+/g, '');
  const other = kind === 'offer' ? 'answer' : 'offer';
  if (c.startsWith(PREFIX[other])) throw new Error(kind === 'offer' ? 'That is a reply code. Paste the invite code here.' : 'That is an invite code. Paste the reply code here.');
  const body = c.slice(PREFIX[kind].length);
  if (!c.startsWith(PREFIX[kind]) || c.length > 16384 || !/^[A-Za-z0-9_-]+$/.test(body)) throw new Error('That is not a Grainfall code.');
  let sdp: string;
  try {
    const raw = atob(body.replace(/-/g, '+').replace(/_/g, '/'));
    sdp = new TextDecoder('utf-8', { fatal: true }).decode(await pump(Uint8Array.from(raw, (x) => x.charCodeAt(0)), new DecompressionStream('deflate-raw'), 65536));
  } catch { throw new Error('The code is damaged. Copy it again in full.'); }
  // data only: refuse anything that would negotiate audio/video
  if (!sdp.startsWith('v=0') || !/^m=application /m.test(sdp) || /^m=(?!application )/m.test(sdp)) throw new Error('The code is damaged. Copy it again in full.');
  return sdp;
}

export class WebRtcTransport extends Base {
  private pc: RTCPeerConnection;
  private fast: RTCDataChannel;
  private rel: RTCDataChannel;
  constructor() {
    super();
    if (typeof RTCPeerConnection === 'undefined') throw new Error('This browser has no WebRTC.');
    this.pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    this.fast = this.pc.createDataChannel('i', { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
    this.rel = this.pc.createDataChannel('r', { negotiated: true, id: 1, ordered: true });
    this.fast.binaryType = 'arraybuffer';
    this.fast.onmessage = (e) => { if (e.data instanceof ArrayBuffer && e.data.byteLength <= MAX_DATAGRAM) this.onData(new Uint8Array(e.data)); };
    this.rel.onmessage = (e) => { if (typeof e.data === 'string' && e.data.length <= MAX_RELIABLE) this.onReliable(e.data); };
    const chk = (): void => { if (this.fast.readyState === 'open' && this.rel.readyState === 'open') this.opened(); };
    this.fast.onopen = this.rel.onopen = chk;
    this.rel.onclose = () => this.lost('partner left');
    this.pc.onconnectionstatechange = () => { if (this.pc.connectionState === 'failed') this.lost('no direct route between the two networks'); };
  }
  private gathered(timeout = 3000): Promise<void> {
    return new Promise((res) => {
      if (this.pc.iceGatheringState === 'complete') return res();
      const t = setTimeout(res, timeout);
      this.pc.addEventListener('icegatheringstatechange', () => { if (this.pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
  }
  async createOffer(): Promise<string> {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await this.gathered();
    return encodeCode('offer', this.pc.localDescription!.sdp);
  }
  async acceptAnswer(code: string): Promise<void> {
    await this.pc.setRemoteDescription({ type: 'answer', sdp: await decodeCode('answer', code) });
  }
  async answer(offer: string): Promise<string> {
    await this.pc.setRemoteDescription({ type: 'offer', sdp: await decodeCode('offer', offer) });
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await this.gathered();
    return encodeCode('answer', this.pc.localDescription!.sdp);
  }
  send(d: Uint8Array): void { if (this.open && this.fast.readyState === 'open' && this.fast.bufferedAmount < 65536) this.fast.send(d as Uint8Array<ArrayBuffer>); }
  sendReliable(m: string): void { if (this.open && this.rel.readyState === 'open') this.rel.send(m); }
  override close(): void { if (this.closed) return; super.close(); this.pc.close(); }
}
