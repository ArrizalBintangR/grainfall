/** The brains inside the real World: replay from a snapshot must be bit-identical, bosses must be beatable, crowds cheap. */
import { describe, expect, it } from 'vitest';
import { Btn, type PInput } from '../src/core/types';
import { World } from '../src/sim/world';
import { hurtEnemy, spawnEnemy } from '../src/sim/combat';
import { updateAIGlobal, updateEnemy } from '../src/sim/ai';
import { ENEMIES } from '../src/data/enemies';

const cfg = (seed: number, floor: number) => ({ seed, mode: 'run' as const, loop: 0, floor, players: [{ loadout: {}, level: 1, xp: 0 }] });
const input = (t: number): PInput => ({ b: (t % 240 < 150 ? Btn.RIGHT : Btn.LEFT) | (t % 50 < 12 ? Btn.JUMP : 0) | (t % 20 < 10 ? Btn.ATTACK : 0), a: (t * 13) % 4096, c: 0 });
const immortal = (w: World): void => { for (const p of w.s.players) p.hp = p.stats.maxHp; };

describe('AI in the real world', () => {
  for (const floor of [1, 5, 8]) it(`floor ${floor}: snapshot replay is identical with a crowd awake`, () => {
    const w = new World(cfg(11 + floor, floor)); const p = w.s.players[0];
    const ids = Object.keys(ENEMIES).filter((k) => !ENEMIES[k].boss);
    for (let t = 0; t < 60; t++) w.step([input(t)]);
    for (let i = 0; i < 24; i++) { const e = spawnEnemy(w, ids[i % ids.length], p.x + (i - 12) * 9, p.y - 20 - (i % 3) * 8, i % 6); e.bb.sleep = 0; e.alert = 1; }
    for (let t = 60; t < 400; t++) { immortal(w); w.step([input(t)]); }
    const snap = w.save(); const run = (): number[] => { const h: number[] = []; for (let t = 400; t < 700; t++) { immortal(w); w.step([input(t)]); if (t % 20 === 0) h.push(w.hash()); } return h; };
    const a = run(); w.load(snap); const b = run(); expect(b).toEqual(a);
  });
  for (const [floor, id, last] of [[3, 'boss_moth', 2], [6, 'boss_worm', 2], [9, 'boss_clock', 3]] as const) it(`${id} on its own floor`, () => {
    const w = new World(cfg(3, floor)), e = w.s.enemies.find((o) => o.type === id)!; expect(e, 'spawned by the level').toBeTruthy();
    const [x, y, rw, rh] = e.bb.room; expect(e.x).toBeGreaterThan(x); console.log(id, 'room', x, y, rw, rh, w.s.info.rooms.find((r) => r.x === x)?.kind, 'hp', e.hp);
    const seen = new Set<string>(), states = new Set<string>(); let hurt = 0, out = 0, t = 0; const p = w.s.players[0]; p.x = e.x - 90; p.y = y + rh - 24; let healed = 0, prev = e.hp;
    for (; t < 7000 && e.hp > 0; t++) {
      immortal(w); if (p.x < x || p.x > x + rw || p.y > y + rh + 30 || p.y < y - 20) { p.x = x + rw / 2; p.y = y + rh * 0.7; out++; }
      w.step([input(t)]); states.add(e.state);
      if (t > 200 && t % 12 === 0 && e.hp > 0) hurtEnemy(w, e, { dmg: e.maxHp / 260, kx: 0, ky: 0, el: 'phys', team: 0 });
      if (e.hp > prev) healed += e.hp - prev; prev = e.hp;
      for (const v of w.events) { if (v.t.startsWith('boss')) seen.add(v.t + (v.t === 'bossPhase' ? v.n : '')); if (v.t === 'hurt') hurt += v.n!; }
    }
    console.log(id, 'ticks', t, 'damage taken', hurt.toFixed(0), 'repositioned', out, 'healed', healed.toFixed(0), [...seen].join(), '|', [...states].join(' '));
    expect(seen).toContain('bossIntro'); expect(seen).toContain('bossPhase' + last); expect(seen).toContain('bossDead'); expect(hurt).toBeGreaterThan(30);
    for (let k = 0; k < 5; k++) w.step([input(k)]); expect(w.s.enemies.some((o) => o.boss)).toBe(false);
  });
  it('cost', () => {
    const w = new World(cfg(5, 7)); const p = w.s.players[0]; for (let t = 0; t < 60; t++) w.step([input(t)]);
    let quiet = 0; for (let t = 0; t < 300; t++) { const a = performance.now(); updateAIGlobal(w); for (const e of w.s.enemies) updateEnemy(w, e); quiet += performance.now() - a; w.s.tick++; }
    const ids = Object.keys(ENEMIES).filter((k) => !ENEMIES[k].boss), cost: Record<string, number> = {};
    for (let i = 0; i < 40; i++) { const e = spawnEnemy(w, ids[i % ids.length], p.x + (i - 20) * 7, p.y - 20); e.bb.sleep = 0; e.alert = 1; }
    let g = 0; for (let t = 0; t < 600; t++) { immortal(w); w.step([input(t)]); w.s.tick--; let a = performance.now(); updateAIGlobal(w); g += performance.now() - a; for (const e of w.s.enemies.slice()) { e.hp = e.maxHp; a = performance.now(); updateEnemy(w, e); const d = performance.now() - a, k = e.bb.sleep ? 'asleep' : e.type; cost[k] = (cost[k] ?? 0) + d; } w.s.tick++; }
    const sum = Object.values(cost).reduce((a, b) => a + b, 0); console.log('asleep floor ms/tick', quiet / 300, 'n', w.s.enemies.length, 'global', g / 600, 'brains', sum / 600, Object.entries(cost).map(([k, v]) => k + ' ' + (v / 600).toFixed(3)).join(' | '));
    expect(sum / 600).toBeLessThan(6);
  });
});
