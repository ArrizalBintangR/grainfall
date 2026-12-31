import { describe, expect, it } from 'vitest';
import { Btn } from '../src/core/types';
import { hurtEnemy } from '../src/sim/combat';
import { World } from '../src/sim/world';
import { embedded, finite, inp, monkey } from './sim-util';

const GEAR = [['blade', 'bomb', 'coat', 'glass', 'heel'], ['bolt', 'pyre', 'lamp', 'glass', 'coil'], ['lens', 'tide', 'coat', 'glass', 'fang'], ['horn', 'void', 'lamp', 'glass', 'purse'], ['blade', 'drill', 'coat', 'glass', 'coil']];
const SLOT: any = { blade: 'weapon', bolt: 'weapon', lens: 'weapon', horn: 'weapon', bomb: 'tool', pyre: 'tool', tide: 'tool', void: 'tool', drill: 'tool', coat: 'armor', lamp: 'lamp', glass: 'hourglass', heel: 'charm', fang: 'charm', coil: 'charm', purse: 'charm' };
const gear = (k: number, tier: number): any => Object.fromEntries(GEAR[k % GEAR.length].map((f) => [SLOT[f], { id: f + tier, up: k % 6 }]));
describe('fuzz', () => {
  it('nine floors of monkey input: no NaN, no throw, no embedding, clean transitions', () => {
    for (let seed = 1; seed <= 2; seed++) {
      const w = new World({ seed: seed * 77, mode: 'run', loop: 0, floor: 1, players: [0, 1].slice(0, seed).map((i) => ({ loadout: gear(seed + i, 3 + seed), level: 15, xp: 0 })) });
      const ms = [monkey(seed), monkey(seed + 50)]; let stuck = 0;
      for (let floor = 1; floor <= 9; floor++) {
        expect(w.s.floor).toBe(floor); expect(w.s.exitOpen).toBe(!w.s.info.boss);
        for (let t = 0; t < 300; t++) {
          w.step(w.s.players.map((_, i) => ({ ...ms[i](t), c: 0 })));
          for (const p of w.s.players) if (p.hp <= 0 && t % 100 === 99 && w.s.phase === 'play') { p.hp = p.stats.maxHp; p.state = 'fall'; }
          if (t % 25 === 0) expect(finite(w), `floor ${floor} t${t}`).toBeNull();
          for (let i = 0; i < w.s.players.length; i++) stuck = embedded(w, i) > 0 ? stuck + 1 : 0;
          expect(stuck, `embedded floor ${floor} t${t}`).toBeLessThan(12);
          if (w.s.phase === 'dead') { w.s.phase = 'play'; w.s.players.forEach((p) => { p.hp = p.stats.maxHp; p.state = 'fall'; p.deadT = 0; }); }
        }
        for (let g = 0; g < 9 && !w.s.exitOpen; g++) { for (const e of [...w.s.enemies]) if (e.boss) { e.invuln = 0; hurtEnemy(w, e, { dmg: 1e7, kx: 0, ky: 0, el: 'phys', team: 0, src: w.s.players[0] }); } for (let k = 0; k < 12; k++) w.step(w.s.players.map(() => inp())); }
        expect(w.s.exitOpen, 'boss dead opens exit on ' + floor).toBe(true);
        const ex = w.s.props.find((p) => p.type === 'exit')!; expect(ex, 'exit').toBeTruthy();
        for (let k = 0; k < 40 && w.s.phase === 'play'; k++) { const p = w.s.players[0]; if (p.hp <= 0) { p.hp = 50; p.state = 'fall'; } p.st.frozen = p.st.shock = 0; p.x = ex.x; p.y = ex.y + 4; w.step(w.s.players.map(() => inp(k % 2 ? Btn.INTERACT : 0))); }
        if (floor === 9) { expect(w.s.phase).toBe('won'); break; }
        expect(w.s.phase).toBe('reward'); expect(w.s.players[0].offers.length).toBe(3);
        for (let k = 0; k < 20; k++) w.step(w.s.players.map(() => inp()));
        w.step(w.s.players.map(() => inp(0, 0, 4))); w.step(w.s.players.map(() => inp(0, 0, 2)));
      }
      expect(w.s.players[0].blessings.length).toBeGreaterThanOrEqual(8);
    }
  }, 180000);
  it('sand flood after the timer rises and does not trap the player for good', () => {
    const w = new World({ seed: 4, mode: 'run', loop: 0, floor: 1, players: [{ loadout: {}, level: 1, xp: 0 }] }), m = monkey(1, false); w.s.enemies = []; w.s.floorTick = 8990; let seen = false, bur = 0;
    for (let t = 0; t < 1500; t++) { const i = m(t); w.step([{ ...i, b: i.b | (t % 40 < 20 ? Btn.JUMP : 0), c: 0 }]); seen ||= w.events.some((e) => e.t === 'sandfall'); bur = Math.max(bur, w.s.players[0].buried ?? 0); w.s.players[0].hp = 100; }
    expect(seen).toBe(true); expect(w.s.sandfall).toBeGreaterThan(1400); expect(bur).toBeLessThan(300);
  }, 60000);
  it('waiting forever is fatal, and the flood keeps growing', () => {
    const w = new World({ seed: 12, mode: 'run', loop: 0, floor: 1, players: [{ loadout: { weapon: { id: 'blade1', up: 0 } }, level: 1, xp: 0 }] }), sand = (): number => { let n = 0; for (const m of w.grid.mat) if (m === 3) n++; return n; };
    w.s.floorTick = 8999; const a = sand(); let t = 0, mid = 0;
    while (w.s.phase === 'play' && t < 12000) { w.step([inp()]); t++; if (t === 5300) { mid = sand(); expect(w.s.players[0].hp).toBeGreaterThan(0); } }
    console.log(`sand ${a} -> ${mid} -> ${sand()}, dead after ${t} ticks of sandfall`);
    expect(mid).toBeGreaterThan(a + 5000); expect(sand()).toBeGreaterThan(mid); expect(w.s.phase).toBe('dead'); expect(t).toBeGreaterThan(5500);
  }, 120000);
});
describe('timing', () => {
  it('reports step and snapshot cost', () => {
    const w = new World({ seed: 9, mode: 'run', loop: 0, floor: 7, players: [{ loadout: gear(1, 4), level: 15, xp: 0 }] }), m = monkey(4, false);
    for (let t = 0; t < 200; t++) { w.step([{ ...m(t), c: 0 }]); w.s.players[0].hp = 100; }
    let a = performance.now(); for (let t = 0; t < 400; t++) { w.step([{ ...m(t), c: 0 }]); w.s.players[0].hp = 100; } const step = (performance.now() - a) / 400;
    a = performance.now(); for (let k = 0; k < 300; k++) { w.grid.set(300, 300, k & 1); w.load(w.save()); } const sl = (performance.now() - a) / 300;
    a = performance.now(); for (let k = 0; k < 300; k++) w.hash(); const h = (performance.now() - a) / 300;
    console.log(`enemies ${w.s.enemies.length} props ${w.s.props.length} step ${step.toFixed(3)}ms save+load ${sl.toFixed(3)}ms hash ${h.toFixed(3)}ms`);
    expect(sl).toBeLessThan(3);
  }, 60000);
});
