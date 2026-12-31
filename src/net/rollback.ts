import { NO_INPUT, type PInput, type SimEvent } from '../core/types';
import { decodePacket, encodeInputs, encodePing, INPUTS_PER_PACKET } from './packet';

/** GGPO-style rollback for two players, generic over any deterministic sim. */
export interface RollbackSim<S = unknown> {
  step(inputs: PInput[]): void;
  save(): S;
  load(s: S): void;
  hash(): number;
  /** events produced by the most recent step (optional) */
  events?: SimEvent[];
}
export interface RollbackOpts {
  local: 0 | 1;
  /** fire-and-forget datagram; may be lost, reordered or duplicated */
  send(data: Uint8Array): void;
  now?: () => number;
  delay?: number;
  maxPrediction?: number;
  /** distinguishes consecutive runs on one connection, 0..255 */
  epoch?: number;
  /** checksum cadence in frames */
  hashEvery?: number;
  timeoutMs?: number;
}
export type TickResult = 'advanced' | 'stalled' | 'skipped';
export type SessionState = 'running' | 'disconnected' | 'desync' | 'detached';
export interface RollbackStats {
  ping: number; rollbacks: number; maxDepth: number; lastDepth: number; resimTicks: number;
  stalls: number; skips: number; ahead: number; rejected: number; checks: number;
}
const same = (a: PInput, b: PInput): boolean => a.b === b.b && a.a === b.a && a.c === b.c;
const mod = (n: number, m: number): number => ((n % m) + m) % m;
/** Input history ring. Large enough for resim, redundancy and the whole unacked window. */
const RING = 256;
/** How far past the newest contiguous remote input a packet may legitimately reach. */
const HORIZON = 128;

export class RollbackSession<S = unknown> {
  /** next frame to simulate */
  frame = 0;
  state: SessionState = 'running';
  readonly stats: RollbackStats = { ping: 0, rollbacks: 0, maxDepth: 0, lastDepth: 0, resimTicks: 0, stalls: 0, skips: 0, ahead: 0, rejected: 0, checks: 0 };
  /** events of the last tick(), only from frames simulated for the first time */
  events: SimEvent[] = [];
  readonly delay: number;
  readonly maxPrediction: number;
  private readonly local: 0 | 1;
  private readonly remote: 0 | 1;
  private readonly send: (d: Uint8Array) => void;
  private readonly now: () => number;
  private readonly epoch: number;
  private readonly hashEvery: number;
  private readonly timeoutMs: number;
  /** authoritative inputs per player, indexed frame % RING */
  private readonly inputs: PInput[][];
  /** what the sim actually consumed for the remote player */
  private readonly used: PInput[];
  /** newest frame for which an authoritative input exists */
  private lastLocal: number;
  private lastRemote: number;
  /** newest of OUR frames the peer confirmed */
  private acked: number;
  private firstWrong = Infinity;
  private readonly snaps: { f: number; s: S }[];
  private readonly hashes = new Map<number, number>();
  private readonly peerHashes = new Map<number, number>();
  private sentHash = { f: 0, h: 0 };
  private remoteFrame = 0;
  private remoteAdv = 0;
  private advLocal = 0;
  private advRemote = 0;
  private sinceSkip = 0;
  private lastRecv: number;
  private calls = 0;
  private driver: ((frame: number) => PInput) | null = null;

  constructor(readonly sim: RollbackSim<S>, o: RollbackOpts) {
    this.local = o.local; this.remote = o.local === 0 ? 1 : 0;
    this.send = o.send; this.now = o.now ?? (() => performance.now());
    this.delay = o.delay ?? 2; this.maxPrediction = o.maxPrediction ?? 10;
    this.epoch = (o.epoch ?? 0) & 255; this.hashEvery = o.hashEvery ?? 60; this.timeoutMs = o.timeoutMs ?? 5000;
    this.inputs = [0, 1].map(() => new Array<PInput>(RING).fill(NO_INPUT));
    this.used = new Array<PInput>(RING).fill(NO_INPUT);
    // both sides know the first `delay` frames are empty
    this.lastLocal = this.lastRemote = this.acked = this.delay - 1;
    this.snaps = Array.from({ length: this.maxPrediction + 2 }, () => ({ f: -1, s: undefined as S }));
    this.lastRecv = this.now();
  }

  /** newest frame whose state can never change any more (state BEFORE this frame is final) */
  get confirmed(): number { return Math.min(this.lastRemote + 1, this.frame); }

  receive(data: Uint8Array): void {
    if (this.state !== 'running') return;
    const p = decodePacket(data);
    if (!p || p.epoch !== this.epoch) { this.stats.rejected++; return; }
    if (p.t === 'ping') { this.lastRecv = this.now(); this.send(encodePing(this.epoch, p.stamp, true)); return; }
    if (p.t === 'pong') {
      const rtt = (Math.floor(this.now()) - p.stamp) >>> 0;
      if (rtt < 10000) this.stats.ping = this.stats.ping ? this.stats.ping * 0.8 + rtt * 0.2 : rtt;
      this.lastRecv = this.now(); return;
    }
    const last = p.start + p.inputs.length - 1;
    // a gap, an absurd jump or an ack of something we never sent means a broken or hostile peer
    if (p.start > this.lastRemote + 1 || last > this.lastRemote + HORIZON || last > this.frame + HORIZON || p.ack > this.lastLocal) {
      this.stats.rejected++; return;
    }
    this.lastRecv = this.now();
    if (p.ack > this.acked) this.acked = p.ack;
    if (p.frame > this.remoteFrame && p.frame <= this.frame + HORIZON) { this.remoteFrame = p.frame; this.remoteAdv = p.adv; }
    for (let i = 0; i < p.inputs.length; i++) {
      const f = p.start + i;
      if (f <= this.lastRemote) continue;
      const v = p.inputs[i];
      this.inputs[this.remote][f % RING] = v;
      this.lastRemote = f;
      if (f < this.frame && f < this.firstWrong && !same(v, this.used[f % RING])) this.firstWrong = f;
    }
    if (p.hashFrame > 0 && p.hashFrame % this.hashEvery === 0 && p.hashFrame <= this.frame + HORIZON) this.peerHashes.set(p.hashFrame, p.hash);
  }

  /** Run once per 60 Hz tick. The local input is only consumed when the result is 'advanced'. */
  tick(input: PInput): TickResult {
    this.events = [];
    this.calls++;
    if (this.state === 'running') {
      if (this.now() - this.lastRecv > this.timeoutMs) this.state = 'disconnected';
      if (this.calls % 20 === 1) this.send(encodePing(this.epoch, Math.floor(this.now()) >>> 0, false));
    }
    this.reconcile();
    this.checkHashes();
    if (this.state === 'running') {
      if (this.frame - this.lastRemote > this.maxPrediction) { this.stats.stalls++; this.flush(); return 'stalled'; }
      if (this.shouldSkip()) { this.stats.skips++; this.flush(); return 'skipped'; }
    } else if (!this.driver) { return 'stalled'; }
    this.lastLocal = this.frame + this.delay;
    this.inputs[this.local][this.lastLocal % RING] = { b: input.b, a: input.a, c: input.c };
    if (this.driver) {
      this.lastRemote = this.frame;
      this.inputs[this.remote][this.frame % RING] = this.driver(this.frame);
    }
    this.flush();
    this.advance();
    this.events = this.sim.events ? this.sim.events.slice() : [];
    return 'advanced';
  }

  /** Give up on the peer: whatever was predicted becomes truth and `driver` plays the remote character from now on. */
  detach(driver: (frame: number) => PInput): void {
    this.reconcile();
    this.driver = driver; this.state = 'detached'; this.firstWrong = Infinity;
    this.lastRemote = this.frame - 1;
  }

  private remoteInput(f: number): PInput {
    if (f <= this.lastRemote) return this.inputs[this.remote][f % RING];
    const l = this.inputs[this.remote][mod(this.lastRemote, RING)];
    return { b: l.b, a: l.a, c: 0 }; // commands are one-shot: never guess them
  }

  private advance(): void {
    const f = this.frame;
    // hash before save: a resim passes here again and overwrites the stale value
    if (!this.driver && f > 0 && f % this.hashEvery === 0) this.hashes.set(f, this.sim.hash() >>> 0);
    if (!this.driver) { const slot = this.snaps[f % this.snaps.length]; slot.f = f; slot.s = this.sim.save(); }
    const r = this.remoteInput(f);
    this.used[f % RING] = r;
    const l = this.inputs[this.local][f % RING];
    this.sim.step(this.local === 0 ? [l, r] : [r, l]);
    this.frame = f + 1;
  }

  private reconcile(): void {
    const from = this.firstWrong;
    if (from >= this.frame) return;
    this.firstWrong = Infinity;
    const target = this.frame, slot = this.snaps[from % this.snaps.length];
    if (slot.f !== from) { this.state = 'desync'; return; } // unreachable while the stall window holds
    this.sim.load(slot.s);
    this.frame = from;
    while (this.frame < target) this.advance();
    const depth = target - from;
    this.stats.rollbacks++; this.stats.lastDepth = depth; this.stats.resimTicks += depth;
    if (depth > this.stats.maxDepth) this.stats.maxDepth = depth;
  }

  private checkHashes(): void {
    const safe = this.confirmed;
    for (const [f, h] of this.hashes) {
      if (f > safe) continue;
      if (f > this.sentHash.f) this.sentHash = { f, h };
      const o = this.peerHashes.get(f);
      if (o !== undefined) {
        this.stats.checks++; this.peerHashes.delete(f); this.hashes.delete(f);
        if (o !== h && this.state === 'running') this.state = 'desync';
      } else if (f < safe - 1200) this.hashes.delete(f);
    }
    for (const f of this.peerHashes.keys()) if (f < safe - 1200) this.peerHashes.delete(f);
  }

  private shouldSkip(): boolean {
    this.advLocal += (this.frame - this.remoteFrame - this.advLocal) * 0.05;
    this.advRemote += (this.remoteAdv - this.advRemote) * 0.05;
    this.stats.ahead = (this.advLocal - this.advRemote) / 2;
    this.sinceSkip++;
    if (this.stats.ahead < 0.75 || this.sinceSkip < 12 || this.frame < 30) return false;
    this.sinceSkip = 0;
    return true;
  }

  private flush(): void {
    if (this.state !== 'running') return;
    const start = this.acked + 1, n = Math.min(this.lastLocal - start + 1, INPUTS_PER_PACKET);
    const list: PInput[] = [];
    for (let i = 0; i < n; i++) list.push(this.inputs[this.local][(start + i) % RING]);
    this.send(encodeInputs({ epoch: this.epoch, start, inputs: list, ack: this.lastRemote, frame: this.frame,
      adv: this.frame - this.remoteFrame, hashFrame: this.sentHash.f, hash: this.sentHash.h }));
  }
}
