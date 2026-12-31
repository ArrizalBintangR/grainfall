import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { FLOORS } from '../src/core/constants';
import type { Loadout, Tier } from '../src/core/types';
import { BLESSINGS, BLESSING_FLAGS, blessingById, rollOffers } from '../src/data/blessings';
import { ENEMIES, scaleHp } from '../src/data/enemies';
import { FAMILIES, familyOf, itemById, ITEMS, SLOTS, TIER_LEVEL, weaponDps } from '../src/data/items';
import { addXp, computeStats, dpsOf, forgeCost, MAX_LEVEL, newSave, powerOf, xpForNext } from '../src/data/progression';

const SPRITES = ['bolt', 'ember', 'shard', 'bomb', 'orb', 'gear', 'arrow', 'drop', 'star', 'needle', 'disc', 'flask'];
const kit = (t: number, up = 0): Loadout => ({ weapon: { id: 'blade' + t, up }, tool: { id: 'bomb' + t, up }, armor: { id: 'coat' + t, up }, lamp: { id: 'lamp' + t, up }, hourglass: { id: 'glass' + t, up }, charm: { id: 'fang' + t, up } });

describe('items', () => {
  it('forms a complete six-tier ladder', () => {
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length);
    for (const f of FAMILIES) for (let t = 1; t <= 6; t++) { const it = itemById(f.id + t)!; expect(it, f.id + t).toBeTruthy(); expect(it.slot).toBe(f.slot); expect(it.reqLevel).toBe(TIER_LEVEL[t]); }
    expect(ITEMS.every((i) => FAMILIES.some((f) => f.id === familyOf(i.id)))).toBe(true);
    for (const i of ITEMS) { if (i.weapon?.proj) expect(SPRITES).toContain(i.weapon.proj.sprite); expect(i.desc).toMatch(/\d/); expect(!!i.weapon || !!i.mods).toBe(true); }
  });
  it('every weapon tier beats the last by 1.6x or more, and price and power rise', () => {
    for (const f of FAMILIES) for (let t = 2; t <= 6; t++) {
      const a = itemById(f.id + (t - 1))!, b = itemById(f.id + t)!;
      expect(b.price).toBeGreaterThan(a.price); expect(b.power).toBeGreaterThan(a.power);
      if (f.slot === 'weapon') { expect(weaponDps(b.weapon!) / weaponDps(a.weapon!)).toBeGreaterThan(1.6); }
    }
  });
});

describe('progression', () => {
  it('levels grant health and damage', () => {
    const a = computeStats({}, 1, []), b = computeStats({}, 11, []);
    expect(b.maxHp - a.maxHp).toBe(60); expect(b.damage - a.damage).toBeCloseTo(0.4);
    expect(addXp(1, 0, xpForNext(1) + 5)).toEqual({ level: 2, xp: 5 });
    expect(addXp(29, 0, 1e9)).toEqual({ level: MAX_LEVEL, xp: 0 });
  });
  it('forging, power and clamps', () => {
    const k = kit(3);
    expect(powerOf(kit(3, 5), 7)).toBeGreaterThan(powerOf(k, 7));
    expect(dpsOf(kit(3, 5), 7)).toBeGreaterThan(dpsOf(k, 7) * 1.5);
    expect(forgeCost({ id: 'blade3', up: 5 })).toBeNull();
    const s = computeStats(kit(6, 5), 30, BLESSINGS.flatMap((b) => Array(b.max).fill(b.id)));
    expect(s.armor).toBeLessThanOrEqual(0.8); expect(s.chronoMax).toBeLessThanOrEqual(360); expect(new Set(s.flags).size).toBe(s.flags.length);
    expect(Number.isInteger(computeStats({ charm: { id: 'heel6', up: 5 } }, 1, []).jumps)).toBe(true);
    for (const v of Object.values(newSave().loadout)) expect(itemById(v!.id)).toBeTruthy();
  });
  it('hourglass descriptions match the computed stats', () => {
    for (const [t, sec] of [[1, 2], [2, 2.5], [3, 3.2], [4, 4], [5, 5], [6, 6]]) expect(computeStats({ hourglass: { id: 'glass' + t, up: 0 } }, 1, []).chronoMax / 60).toBeCloseTo(sec, 1);
  });
});

describe('blessings', () => {
  it('has 40+, all flags, sane rolls', () => {
    expect(BLESSINGS.length).toBeGreaterThanOrEqual(40);
    for (const f of BLESSING_FLAGS) expect(BLESSINGS.some((b) => b.flag === f), f).toBe(true);
    const rng = new Rng(7); const have: string[] = [];
    for (let i = 0; i < 200; i++) { const o = rollOffers(rng, have, 1 + (i % 9), 3); expect(new Set(o).size).toBe(o.length); if (!o.length) break; have.push(o[0]); }
    for (const b of BLESSINGS) expect(have.filter((h) => h === b.id).length).toBeLessThanOrEqual(b.max);
    expect(rollOffers(new Rng(3), [], 2, 3)).toEqual(rollOffers(new Rng(3), [], 2, 3));
  });
  it('favours synergy', () => {
    const share = (have: string[]): number => { const r = new Rng(1); let n = 0; for (let i = 0; i < 3000; i++) n += rollOffers(r, have, 3, 3).filter((x) => blessingById(x)!.tags.includes('fire')).length; return n; };
    expect(share(['embers', 'firetrail', 'oilstrike'])).toBeGreaterThan(share([]) * 1.15);
  });
});

/** Assumed run results, from the design brief: grains and xp per floor, bosses included. */
const grainsOn = (f: number): number => 170 + 130 * f + (f === 3 ? 250 : f === 6 ? 500 : f === 9 ? 1200 : 0);
const xpOn = (f: number): number => 45 + 45 * f + (f === 3 ? 200 : f === 6 ? 420 : f === 9 ? 900 : 0);
describe('balance', () => {
  it('prints and checks the curve', () => {
    const rows: Record<string, string | number>[] = [];
    for (let t = 1; t <= 6; t++) {
      const lv = TIER_LEVEL[t], d = dpsOf(kit(t), lv), hp = (id: string, f: number, loop = 0): number => ENEMIES[id].hp * scaleHp(f, loop);
      rows.push({ tier: t, level: lv, power: powerOf(kit(t), lv), hp: computeStats(kit(t), lv, []).maxHp, ...Object.fromEntries(['blade', 'bolt', 'lens', 'horn'].map((f) => [f, Math.round(weaponDps(itemById(f + t)!.weapon!))])),
        'dps kit': Math.round(d), 'husk f1 s': +(hp('husk', 1) / d).toFixed(2), 'husk f9 s': +(hp('husk', 9) / d).toFixed(2), 'moth boss s': +(hp('boss_moth', 3) / d).toFixed(1), 'clock s': +(hp('boss_clock', 9) / d).toFixed(1), 'clock loop6 s': +(hp('boss_clock', 9, 6) / d).toFixed(1) });
    }
    console.table(rows);
    // simulated career: deeper as gear improves; always buys the cheapest missing next-tier piece it may equip
    let lv = 1, xp = 0, g = 0; const own: Record<string, number> = { weapon: 1, tool: 0, armor: 0, lamp: 0, hourglass: 1, charm: 0 }; const log: Record<string, string | number>[] = [];
    let dry = 0, maxDry = 0;
    for (let run = 1; run <= 30; run++) {
      const w = own.weapon, depth = Math.min(FLOORS, w + 1 + (own.armor >= w ? 1 : 0) + Math.floor(run / 5));
      let gi = 0, xi = 0; for (let f = 1; f <= depth; f++) { gi += grainsOn(f); xi += xpOn(f); }
      const loop = depth === FLOORS ? 1.5 : 1; g += gi * loop; ({ level: lv, xp } = addXp(lv, xp, xi * loop));
      const bought: string[] = [];
      for (let again = true; again;) {
        again = false;
        const opts = SLOTS.filter((s) => own[s] < 6 && TIER_LEVEL[own[s] + 1] <= lv).map((s) => ({ s, p: ITEMS.find((i) => i.slot === s && i.tier === ((own[s] + 1) as Tier))!.price })).sort((a, b) => (a.s === 'weapon' ? -1 : b.s === 'weapon' ? 1 : a.p - b.p));
        const o = opts.find((x) => x.p <= g); if (o) { g -= o.p; own[o.s]++; bought.push(o.s + own[o.s]); again = true; }
      }
      const done = SLOTS.every((s) => own[s] === 6);
      dry = bought.length || done ? 0 : dry + 1; maxDry = Math.max(maxDry, dry);
      log.push({ run, depth, income: Math.round(gi * loop), level: lv, bank: Math.round(g), bought: bought.join(' ') });
    }
    console.table(log);
    expect(log[0].bought).not.toBe(''); expect(maxDry).toBeLessThanOrEqual(2);
    expect(Number(rows[0]['husk f1 s'])).toBeLessThan(1.2); expect(Number(rows[5]['husk f9 s'])).toBeLessThan(0.1); expect(Number(rows[5]['clock loop6 s'])).toBeGreaterThan(5);
  });
});
