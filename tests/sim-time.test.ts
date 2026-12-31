import { describe, expect, it } from 'vitest';
import { M } from '../src/core/materials';
import { Btn } from '../src/core/types';
import { hurtPlayer } from '../src/sim/combat';
import { World } from '../src/sim/world';
import { arena, FLOOR, inp, monkey, run } from './sim-util';

const runCfg = (seed: number, n = 1, floor = 1): any => ({ seed, mode: 'run', loop: 0, floor, players: Array.from({ length: n }, () => ({ loadout: { weapon: { id: 'blade3', up: 1 }, tool: { id: 'bomb2', up: 0 }, hourglass: { id: 'glass3', up: 0 } }, level: 8, xp: 0 })) });
describe('time', () => {
  it('rewind restores position and terrain, spends chrono, keeps time flowing', () => {
    const w = arena({ hourglass: { id: 'glass1', up: 0 } }); run(w, 6); const x0 = w.s.players[0].x; run(w, 30, inp(Btn.RIGHT)); w.grid.carve(340, FLOOR, 5, 999, false);
    w.grid.fill(340, FLOOR - 20, 6, M.STONE, 1); run(w, 30, inp(Btn.RIGHT)); expect(w.s.players[0].x - x0).toBeGreaterThan(60);
    const t = w.s.tick, c = w.s.players[0].chrono; let last = w.s.players[0].x, jump = 0;
    run(w, 36, () => { const p = w.s.players[0]; jump = Math.max(jump, Math.abs(p.x - last)); last = p.x; return inp(Btn.REWIND); });
    const p = w.s.players[0]; expect(Math.abs(p.x - x0)).toBeLessThan(10); expect(w.grid.get(340, FLOOR - 20)).toBe(M.AIR); expect(w.s.tick).toBe(t + 36); expect(p.chrono).toBeLessThan(c - 60); expect(jump).toBeLessThan(6); expect(p.state).toBe('rewind');
    run(w, 1); expect(w.events.some((e) => e.t === 'rewindEnd')).toBe(true); expect(w.s.players[0].invuln).toBeGreaterThanOrEqual(29); expect(w.s.rewinding).toBe(0);
  });
  it('last chance after a fatal hit; without it the run ends', () => {
    for (const use of [true, false]) {
      const w = arena(); w.s.mode = 'run'; run(w, 60, inp(Btn.RIGHT)); hurtPlayer(w, w.s.players[0], { dmg: 9999, kx: 0, ky: 0, el: 'phys', team: 1 }); run(w, 20); expect(w.s.phase).toBe('play'); expect(w.s.players[0].state).toBe('dead');
      if (use) { run(w, 25, inp(Btn.REWIND)); run(w, 5); expect(w.s.players[0].hp).toBe(100); expect(w.s.phase).toBe('play'); } else { run(w, 90); expect(w.s.phase).toBe('dead'); const t = w.s.phaseT; run(w, 50); expect(w.s.phaseT).toBe(t + 50); }
    }
  });
  it('secondWind rewinds for free once', () => {
    const w = arena(), f = (): any => w.s.players[0]; f().stats = { ...f().stats, flags: ['secondWind'] }; w.s.floorTick = 100; run(w, 100, inp(Btn.RIGHT)); const c = f().chrono;
    hurtPlayer(w, f(), { dmg: 9999, kx: 0, ky: 0, el: 'phys', team: 1 }); run(w, 120); expect(f().hp).toBe(100); expect(f().chrono).toBeGreaterThanOrEqual(c); hurtPlayer(w, f(), { dmg: 9999, kx: 0, ky: 0, el: 'phys', team: 1 }); expect(f().state).toBe('dead');
  });
  it('echo replays the undone path and attacks', () => {
    const w = arena({ weapon: { id: 'bolt1', up: 0 }, hourglass: { id: 'glass3', up: 0 } }); run(w, 60, inp(Btn.RIGHT | Btn.ATTACK, 0)); w.s.projs = []; run(w, 25, inp(Btn.REWIND)); run(w, 1);
    expect(w.s.echoes.length).toBe(1); w.s.projs = []; run(w, 30); expect(w.s.projs.length).toBeGreaterThan(0); expect(w.s.echoes[0].x).toBeGreaterThan(w.s.players[0].x + 5); run(w, 60); expect(w.s.echoes.length).toBe(0);
  });
  it('save/load is exact: replaying gives the same hash, also twice', () => {
    const w = new World(runCfg(11)), m = monkey(3), ins = Array.from({ length: 700 }, (_, t) => m(t));
    let snap: any = null; ins.forEach((i, t) => { if (t === 300) snap = w.save(); w.step([i]); });
    const h = w.hash(); for (let k = 0; k < 2; k++) { w.load(snap); for (let t = 300; t < 700; t++) w.step([ins[t]]); expect(w.hash()).toBe(h); }
    const o = new World(runCfg(11)); o.load(snap); for (let t = 300; t < 700; t++) o.step([ins[t]]); expect(o.hash()).toBe(h);
  }, 90000);
  it('two worlds stay in lockstep for 1500 ticks (co-op)', () => {
    const a = new World(runCfg(5, 2, 2)), b = new World(runCfg(5, 2, 2)), m = monkey(9), n = monkey(10);
    for (let t = 0; t < 1500; t++) { const i = [m(t), n(t)]; a.step(i); b.step(i); if (t % 100 === 99) expect(a.hash(), 't' + t).toBe(b.hash()); }
  }, 120000);
});
