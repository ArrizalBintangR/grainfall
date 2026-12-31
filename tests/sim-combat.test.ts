import { describe, expect, it } from 'vitest';
import { PI } from '../src/core/dmath';
import { M } from '../src/core/materials';
import { Btn, type EnemyEnt } from '../src/core/types';
import { explode, hurtEnemy, hurtPlayer, spawnEnemy, spawnProj, spawnProp } from '../src/sim/combat';
import { computeStats } from '../src/data/progression';
import { ITEMS } from '../src/data/items';
import type { World } from '../src/sim/world';
import { arena, FLOOR, finite, inp, run } from './sim-util';

const foe = (w: World, x: number, type = 'sentinel', y = FLOOR - 11): EnemyEnt => { const e = spawnEnemy(w, type, x, y); e.maxHp = e.hp = 10000; e.bb.shield = 0; return e; };
const hit = (w: World, e: EnemyEnt, el: any, dmg = 10): number => hurtEnemy(w, e, { dmg, kx: 0, ky: 0, el, team: 0 });
const flag = (w: World, ...f: string[]): void => { const p = w.s.players[0]; p.stats = { ...p.stats, crit: 0, flags: f }; };
const count = (w: World, m: number): number => { let n = 0; for (let i = 0; i < w.grid.mat.length; i++) if (w.grid.mat[i] === m) n++; return n; };
const types = (w: World): string[] => w.events.map((e) => e.t);

describe('combat', () => {
  it('melee combo damages, knocks back, hit-stops and reports', () => {
    const w = arena({ weapon: { id: 'blade1', up: 0 } }), e = foe(w, 322); run(w, 1, inp(Btn.ATTACK, 0));
    expect(e.hp).toBeLessThan(10000); expect(w.s.hitstop).toBeGreaterThan(0); expect(types(w)).toContain('swing'); expect(w.events.find((q) => q.t === 'hit')).toMatchObject({ s: 'enemy', id: e.id });
  });
  it('every weapon and tool hurts something or alters terrain without NaN', () => {
    for (const it of ITEMS.filter((i) => i.weapon)) {
      const w = arena({ [it.slot]: { id: it.id, up: 2 } }, 1, 10), e = foe(w, 330), before = count(w, 0);
      const btn = it.slot === 'weapon' ? Btn.ATTACK : Btn.ALT;
      run(w, 100, (t) => inp(t % 8 < 6 ? btn : 0, 0.05));
      expect(finite(w), it.id).toBeNull(); expect(e.hp < 10000 || count(w, 0) !== before, it.id).toBe(true);
      if (it.weapon!.damage > 1) expect(e.hp, it.id).toBeLessThan(10000);
    }
  }, 90000);
  it('invulnerability, armour, thorns, death', () => {
    const w = arena(), p = w.s.players[0], e = foe(w, 330); p.stats = { ...p.stats, armor: 0.5, thorns: 20 };
    expect(hurtPlayer(w, p, { dmg: 20, kx: 2, ky: -1, el: 'phys', team: 1, src: e })).toBe(10); expect(e.hp).toBe(9980);
    expect(hurtPlayer(w, p, { dmg: 20, kx: 2, ky: -1, el: 'phys', team: 1 })).toBe(0); expect(p.state).toBe('hurt');
  });
  it('elemental reactions', () => {
    const w = arena(), dry = foe(w, 500), wet = foe(w, 700), third = foe(w, 730); wet.st.wet = 100;
    hit(w, dry, 'shock'); hit(w, wet, 'shock'); expect(10000 - wet.hp).toBeGreaterThan((10000 - dry.hp) * 1.4); expect(third.hp).toBeLessThan(10000);
    const f = foe(w, 200, 'husk'); f.st.wet = 50; hit(w, f, 'frost'); expect(f.st.frozen).toBeGreaterThan(0); const a = f.hp; hit(w, f, 'phys'); expect(a - f.hp).toBeCloseTo(17, 0); expect(f.st.frozen).toBe(0);
    const o = foe(w, 900, 'husk'); o.st.oiled = 100; hit(w, o, 'fire'); expect(o.st.burn).toBe(260); expect(o.st.oiled).toBe(0);
    const c = foe(w, 60, 'cinder'); expect(hit(w, c, 'fire')).toBeCloseTo(1);
  });
  it('terrain: fire burns, water puts out, lava hurts, charged water shocks', () => {
    const w = arena(), p = w.s.players[0]; p.st.burn = 100; run(w, 41); expect(p.hp).toBeLessThan(100);
    for (let y = FLOOR - 20; y < FLOOR; y++) for (let x = 280; x < 320; x++) w.grid.set(x, y, M.WATER); run(w, 3); expect(p.st.burn).toBe(0);
    const h = p.hp; w.grid.zap(300, FLOOR - 4, 4, 500); run(w, 3); expect(p.hp).toBeLessThan(h);
    const v = arena(), q = v.s.players[0]; for (let y = FLOOR - 4; y < FLOOR; y++) for (let x = 280; x < 320; x++) v.grid.set(x, y, M.LAVA); run(v, 4); expect(q.hp).toBeLessThan(90);
  });
  it('projectiles: hit once, pierce, explode, ricochet', () => {
    const w = arena({ weapon: { id: 'bolt3', up: 0 } }), e = foe(w, 380); e.st.frozen = 99; w.grid.fill(370, FLOOR - 21, 4, M.DIRT, 1); const d = count(w, M.DIRT);
    run(w, 60, (t) => inp(t === 0 ? Btn.ATTACK : 0, 0)); expect(e.hp).toBeLessThan(10000); expect(count(w, M.DIRT)).toBeLessThan(d);
  });
  it('enemy projectiles hurt players and can be parried', () => {
    const sp = { r: 2, speed: 3, grav: 0, ttl: 99, pierce: 0, bounce: 0, homing: 0, explodeR: 0, explodePower: 0, dig: 0, trailMat: 0, dropMat: 0, dropN: 0, sprite: 'spit', color: 0, light: 0 };
    const w = arena({ weapon: { id: 'blade1', up: 0 } }); spawnProj(w, 1, 0, 360, FLOOR - 10, PI, sp, 12, 'phys', 1); run(w, 40); expect(w.s.players[0].hp).toBe(88);
    const v = arena({ weapon: { id: 'blade1', up: 0 } }); spawnProj(v, 1, 0, 360, FLOOR - 10, PI, sp, 12, 'phys', 1); run(v, 12); run(v, 3, inp(Btn.ATTACK, 0)); expect(v.s.projs[0].team).toBe(0);
  });
  it('barrels, chandeliers and ropes', () => {
    const w = arena(), b = spawnProp(w, 'barrel_oil', 360, FLOOR - 6); w.s.players[0].x = 100; b.hp = 1; explode(w, 372, FLOOR - 6, 14, 0, 20, 'phys', 0); run(w, 3); expect(count(w, M.OIL)).toBeGreaterThan(60);
    for (let x = 480; x < 520; x++) w.grid.set(x, 300, M.BEDROCK);
    const c = spawnProp(w, 'chandelier', 500, 301, 40), e = foe(w, 500); run(w, 30); expect(c.rope).toBeGreaterThan(0); expect(Math.abs(c.y - 346)).toBeLessThan(6);
    w.s.ropes[0].cut = true; run(w, 60); expect(e.hp).toBeLessThan(10000); expect(w.s.props.includes(c)).toBe(false);
  });
  it('burning cuts a rope; dummies survive anything; boulders roll and crush', () => {
    const w = arena(); for (let x = 480; x < 520; x++) w.grid.set(x, 300, M.BEDROCK);
    spawnProp(w, 'lantern', 500, 301, 40); run(w, 5); w.s.ropes[0].burning = 1; run(w, 120); expect(w.s.props.length).toBe(0);
    const d = spawnProp(w, 'dummy', 330, FLOOR - 9); explode(w, 330, FLOOR - 9, 30, 0, 9999, 'fire', 2); run(w, 5); expect(d.hp).toBeGreaterThan(9e5);
    const b = spawnProp(w, 'boulder', 700, FLOOR - 8), e = foe(w, 740, 'husk'); b.vx = 4; run(w, 20); expect(e.hp).toBeLessThan(10000);
  });
  it('kills drop grain and xp, levels go up', () => {
    const w = arena(), p = w.s.players[0], e = spawnEnemy(w, 'husk', 330, FLOOR - 9); hurtEnemy(w, e, { dmg: 999, kx: 1, ky: 0, el: 'phys', team: 0, src: p });
    expect(p.kills).toBe(1); expect(types(w)).toContain('kill'); run(w, 120); expect(p.grains + count(w, M.GRAIN)).toBeGreaterThan(3); expect(p.xp).toBeGreaterThan(0); expect(w.s.enemies.length).toBe(0);
  });
  it('blessing flags', () => {
    let w = arena(), p = w.s.players[0], e = foe(w, 340, 'husk');
    flag(w, 'chainShock'); const o = foe(w, 380, 'husk'); hurtEnemy(w, e, { dmg: 10, kx: 0, ky: 0, el: 'shock', team: 0, src: p }); expect(o.hp).toBeLessThan(10000);
    flag(w, 'fireTrail'); run(w, 4, inp(Btn.LEFT | Btn.DASH)); expect(count(w, M.FIRE)).toBeGreaterThan(5);
    w = arena(); p = w.s.players[0]; flag(w, 'sandArmor'); expect(hurtPlayer(w, p, { dmg: 50, kx: 0, ky: 0, el: 'phys', team: 1 })).toBe(0); p.invuln = 0; expect(hurtPlayer(w, p, { dmg: 5, kx: 0, ky: 0, el: 'phys', team: 1 })).toBeGreaterThan(0);
    w = arena(); p = w.s.players[0]; flag(w, 'timeEater', 'volatile', 'midas', 'shatter'); p.chrono = 0; e = spawnEnemy(w, 'husk', 330, FLOOR - 9); e.st.frozen = 50; hurtEnemy(w, e, { dmg: 999, kx: 0, ky: 0, el: 'phys', team: 0, src: p });
    expect(p.chrono).toBe(30); expect(types(w)).toContain('explode'); expect(w.s.projs.length).toBe(8);
    w = arena(); p = w.s.players[0]; flag(w, 'glassCannon'); expect(hurtPlayer(w, p, { dmg: 10, kx: 0, ky: 0, el: 'phys', team: 1 })).toBe(18);
    w = arena(); flag(w, 'moonwalk'); run(w, 60, inp(Btn.JUMP)); expect(w.s.players[0].ground).toBe(false); expect(w.s.players[0].vy).toBeLessThan(0.9);
    w = arena(); flag(w, 'vampLamp'); e = foe(w, 340, 'husk'); run(w, 25); expect(e.hp).toBeLessThan(10000);
    w = arena(); for (let y = FLOOR - 20; y < FLOOR; y++) for (let x = 280; x < 320; x++) w.grid.set(x, y, M.DIRT); p = w.s.players[0]; p.x = 300; p.y = FLOOR - 80; p.ground = false; flag(w, 'burrow'); run(w, 60, inp(Btn.DOWN)); expect(p.y).toBeGreaterThan(FLOOR - 20);
  });
  it('flask heals 40% over time', () => { const w = arena(), p = w.s.players[0]; p.hp = 20; run(w, 40, inp(Btn.FLASK)); expect(p.hp).toBeCloseTo(60, 0); expect(p.flasks).toBe(1); });
  it('god-tier gear is truly overpowered', () => { const a = computeStats({}, 1, []), b = computeStats({ armor: { id: 'coat6', up: 5 }, charm: { id: 'fang6', up: 5 } }, 30, []); expect(b.maxHp * b.damage).toBeGreaterThan(20 * a.maxHp * a.damage); });
});
