import { describe, expect, it } from 'vitest';
import { Btn, type PInput, type SimEvent } from '../src/core/types';
import { Rng } from '../src/core/rng';
import { RollbackSession, type RollbackSim } from '../src/net/rollback';
import { LoopbackTransport } from '../src/net/transport';
import { decodePacket, encodeInputs } from '../src/net/packet';

/** order-sensitive toy sim: any wrong, missing or doubled input changes the hash forever */
class Toy implements RollbackSim<number[]> {
  v = [1, 2, 3]; events: SimEvent[] = []; cmds = 0; log: string[] = [];
  step(i: PInput[]): void {
    this.events = [];
    i.forEach((p, k) => {
      this.v[k] = (Math.imul(this.v[k] ^ p.b, 31) + p.a + this.v[2]) | 0;
      if (p.c) { this.v[2] = (this.v[2] + p.c * (k + 1)) | 0; this.events.push({ t: 'blessing', x: 0, y: 0, who: k, n: p.c }); }
    });
    this.v[2] = (this.v[2] * 5 + 1) | 0;
  }
  save(): number[] { return this.v.slice(); }
  load(s: number[]): void { this.v = s.slice(); }
  hash(): number { return (this.v[0] ^ Math.imul(this.v[1], 7) ^ Math.imul(this.v[2], 13)) >>> 0; }
}
const scripted = (seed: number) => {
  const r = new Rng(seed); let cur: PInput = { b: 0, a: 0, c: 0 };
  return (): PInput => { if (r.chance(0.12)) cur = { b: r.int(0, 2047), a: r.int(0, 4095), c: 0 }; return { ...cur, c: r.chance(0.02) ? r.int(1, 4) : 0 }; };
};
function duel(q: { latencyMs: number; jitterMs: number; lossPct: number }, ticks: number, drift = 0) {
  let t = 0; const now = (): number => t;
  const rnd = new Rng(99), [la, lb] = LoopbackTransport.pair(q, now, () => rnd.next());
  const A = new RollbackSession(new Toy(), { local: 0, send: (d) => la.send(d), now, hashEvery: 20 });
  const B = new RollbackSession(new Toy(), { local: 1, send: (d) => lb.send(d), now, hashEvery: 20 });
  la.onData = (d) => A.receive(d); lb.onData = (d) => B.receive(d);
  const ia = scripted(1), ib = scripted(2); let na = ia(), nb = ib();
  for (let i = 0; i < ticks; i++) {
    t += 1000 / 60; la.poll(); lb.poll();
    if (A.tick(na) === 'advanced') na = ia();
    if (drift && i % drift === 0) continue; // B's clock is slower
    if (B.tick(nb) === 'advanced') nb = ib();
  }
  // let both settle on the same frame with no input change
  const target = Math.max(A.frame, B.frame) + 30, idle = { b: 0, a: 0, c: 0 };
  for (let i = 0; i < 2000 && (A.confirmed < target || B.confirmed < target); i++) {
    t += 1000 / 60; la.poll(); lb.poll();
    if (A.frame < target) A.tick(idle); else A.tick(idle);
    B.tick(idle);
  }
  return { A, B, la, lb };
}

describe('rollback session', () => {
  it('two peers stay in agreement over a lossy, jittery link', () => {
    const { A, B } = duel({ latencyMs: 60, jitterMs: 25, lossPct: 12 }, 1500);
    expect(A.frame).toBeGreaterThan(1300);
    expect(A.stats.rollbacks).toBeGreaterThan(20);
    expect(A.state).toBe('running'); expect(B.state).toBe('running');
    expect(A.stats.checks).toBeGreaterThan(50); // every one compared equal, otherwise state = desync
    expect(A.stats.maxDepth).toBeLessThanOrEqual(10);
  });
  it('a slow peer is waited for instead of being outrun', () => {
    const { A, B } = duel({ latencyMs: 30, jitterMs: 5, lossPct: 0 }, 1800, 20);
    expect(A.state).toBe('running'); expect(B.state).toBe('running');
    expect(A.stats.skips).toBeGreaterThan(10);
    expect(Math.abs(A.frame - B.frame)).toBeLessThan(12);
  });
  it('never exceeds the prediction window and recovers after an outage', () => {
    let t = 0; const now = (): number => t; let cut = false;
    const boxA: Uint8Array[] = [], boxB: Uint8Array[] = [];
    const A = new RollbackSession(new Toy(), { local: 0, send: (d) => { if (!cut) boxB.push(d); }, now, hashEvery: 10 });
    const B = new RollbackSession(new Toy(), { local: 1, send: (d) => { if (!cut) boxA.push(d); }, now, hashEvery: 10 });
    const ia = scripted(5), ib = scripted(6);
    const run = (n: number): void => { for (let i = 0; i < n; i++) { t += 16; boxA.splice(0).forEach((d) => A.receive(d)); boxB.splice(0).forEach((d) => B.receive(d)); A.tick(ia()); B.tick(ib()); } };
    run(100); cut = true; const f = A.frame; run(120);
    expect(A.frame - f).toBeLessThanOrEqual(13); expect(A.stats.stalls).toBeGreaterThan(50);
    cut = false; run(200);
    expect(A.frame).toBeGreaterThan(f + 150); expect(A.state).toBe('running'); expect(A.stats.checks).toBeGreaterThan(20);
  });
  it('detects a desync', () => {
    let t = 0; const boxA: Uint8Array[] = [], boxB: Uint8Array[] = [], bad = new Toy();
    const A = new RollbackSession(new Toy(), { local: 0, send: (d) => boxB.push(d), now: () => t, hashEvery: 10 });
    const B = new RollbackSession(bad, { local: 1, send: (d) => boxA.push(d), now: () => t, hashEvery: 10 });
    for (let i = 0; i < 100; i++) { t += 16; if (i === 50) bad.v[0]++; boxA.splice(0).forEach((d) => A.receive(d)); boxB.splice(0).forEach((d) => B.receive(d)); A.tick({ b: 1, a: 0, c: 0 }); B.tick({ b: 2, a: 0, c: 0 }); }
    expect(A.state).toBe('desync'); expect(B.state).toBe('desync');
  });
  it('times out, then a driver can take over the partner', () => {
    let t = 0; const A = new RollbackSession(new Toy(), { local: 0, send: () => {}, now: () => t });
    for (let i = 0; i < 400; i++) { t += 16; A.tick({ b: 1, a: 0, c: 0 }); }
    expect(A.state).toBe('disconnected'); const f = A.frame;
    A.detach(() => ({ b: Btn.LEFT, a: 0, c: 0 }));
    for (let i = 0; i < 400; i++) expect(A.tick({ b: 1, a: 0, c: 0 })).toBe('advanced');
    expect(A.frame).toBe(f + 400);
  });
});

describe('packets from hostile peers', () => {
  it('random and mutated bytes never throw nor corrupt the session', () => {
    const r = new Rng(3), toy = new Toy(), A = new RollbackSession(toy, { local: 0, send: () => {}, now: () => 0 });
    const good = encodeInputs({ epoch: 0, start: 2, inputs: [{ b: 5, a: 100, c: 0 }], ack: 1, frame: 1, adv: 0, hashFrame: 0, hash: 0 });
    for (let i = 0; i < 20000; i++) {
      let u: Uint8Array;
      if (i & 1) { u = good.slice(); u[r.int(0, u.length - 1)] = r.int(0, 255); } else { u = new Uint8Array(r.int(0, 80)); for (let k = 0; k < u.length; k++) u[k] = r.int(0, 255); if (u.length > 1 && r.chance(0.5)) { u[0] = 0x47; u[1] = r.int(1, 3); } }
      const p = decodePacket(u);
      if (p?.t === 'input') for (const q of p.inputs) { expect(q.b).toBeLessThan(2048); expect(q.a).toBeLessThan(4096); expect(q.c).toBeLessThan(6); }
      A.receive(u);
    }
    A.tick({ b: 0, a: 0, c: 0 }); expect(A.frame).toBe(1);
  });
  it('rejects gaps, far-future frames and wrong lengths', () => {
    const base = { epoch: 0, inputs: [{ b: 1, a: 0, c: 0 }], ack: 1, frame: 1, adv: 0, hashFrame: 0, hash: 0 };
    const A = new RollbackSession(new Toy(), { local: 0, send: () => {}, now: () => 0 });
    A.receive(encodeInputs({ ...base, start: 50 })); A.receive(encodeInputs({ ...base, start: 1e6 })); A.receive(encodeInputs({ ...base, start: 2, ack: 99 }));
    expect(A.stats.rejected).toBe(3); expect(A.confirmed).toBe(0);
    expect(decodePacket(encodeInputs({ ...base, start: 2 }).slice(0, -1))).toBeNull();
    expect(decodePacket(encodeInputs({ ...base, start: 2, inputs: [{ b: 1, a: 0, c: 9 }] }))).toBeNull();
  });
});
