import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import type { PInput, RunConfig } from '../src/core/types';
import { newSave } from '../src/data/progression';
import { RollbackSession } from '../src/net/rollback';
import { LoopbackTransport } from '../src/net/transport';
import { Bot } from '../src/net/bot';
import { Rng } from '../src/core/rng';

const player = { loadout: newSave().loadout, level: 1, xp: 0 };
const cfg = (seed: number, floor: number): RunConfig => ({ seed, mode: 'run', loop: 0, floor, players: [structuredClone(player), structuredClone(player)] });

describe('real world over rollback', () => {
  it('two worlds on a bad link stay identical for 1200+ ticks, including rewinds', () => {
    let t = 0; const now = (): number => t, rnd = new Rng(4);
    const [la, lb] = LoopbackTransport.pair({ latencyMs: 50, jitterMs: 20, lossPct: 10 }, now, () => rnd.next());
    const wa = new World(cfg(42, 2)), wb = new World(cfg(42, 2));
    const A = new RollbackSession(wa, { local: 0, send: (d) => la.send(d), now }), B = new RollbackSession(wb, { local: 1, send: (d) => lb.send(d), now });
    la.onData = (d) => A.receive(d); lb.onData = (d) => B.receive(d);
    const ba = new Bot(0, null), bb = new Bot(1, 0);
    let rewound = false;
    for (let i = 0; i < 1500; i++) {
      t += 1000 / 60; la.poll(); lb.poll();
      const ia: PInput = ba.next(wa); if (i % 300 > 250) ia.b = 256; // hold REWIND
      A.tick(ia); B.tick(bb.next(wb));
      rewound ||= wa.s.rewinding > 0;
    }
    expect(A.state).toBe('running'); expect(B.state).toBe('running');
    expect(A.frame).toBeGreaterThan(1300); expect(A.stats.rollbacks).toBeGreaterThan(20);
    expect(A.stats.checks).toBeGreaterThan(15); expect(rewound).toBe(true);
    console.log('stats', A.stats);
  }, 120000);

  it('reward picks and the floor transition survive rollback', () => {
    let t = 0; const now = (): number => t, rnd = new Rng(5);
    const [la, lb] = LoopbackTransport.pair({ latencyMs: 45, jitterMs: 15, lossPct: 8 }, now, () => rnd.next());
    const wa = new World(cfg(9, 1)), wb = new World(cfg(9, 1));
    // same cheat on both sides before frame 0: everyone stands at an open exit
    for (const w of [wa, wb]) { w.s.enemies = []; w.s.exitOpen = true; for (const p of w.s.players) { p.x = p.px = w.s.info.exit.x; p.y = p.py = w.s.info.exit.y; } }
    const A = new RollbackSession(wa, { local: 0, send: (d) => la.send(d), now }), B = new RollbackSession(wb, { local: 1, send: (d) => lb.send(d), now });
    la.onData = (d) => A.receive(d); lb.onData = (d) => B.receive(d);
    const ba = new Bot(0, null), bb = new Bot(1, null);
    let worst = 0;
    for (let i = 0; i < 700; i++) { t += 1000 / 60; la.poll(); lb.poll(); const t0 = performance.now(); A.tick(ba.next(wa)); worst = Math.max(worst, performance.now() - t0); B.tick(bb.next(wb)); }
    expect(A.state).toBe('running'); expect(B.state).toBe('running');
    expect(wa.s.floor).toBe(2); expect(wb.s.floor).toBe(2); expect(A.stats.checks).toBeGreaterThan(4);
    console.log('worst tick ms', worst.toFixed(1), A.stats);
  }, 120000);

  it('snapshots can be loaded repeatedly without being mutated', () => {
    const w = new World(cfg(3, 1)), bot = new Bot(0, null);
    for (let i = 0; i < 120; i++) w.step([bot.next(w), bot.next(w)]);
    const s = w.save(), h = w.hash(), inp = Array.from({ length: 60 }, () => [bot.next(w), bot.next(w)]);
    const run = (): number => { w.load(s); expect(w.hash()).toBe(h); for (const i of inp) w.step(i); return w.hash(); };
    const a = run(); expect(run()).toBe(a); expect(run()).toBe(a);
  }, 60000);
});
