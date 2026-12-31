import type { Element, Loadout, OwnedItem, PlayerStats, SaveData } from '../core/types';
import { blessingById } from './blessings';
import { itemById, SLOTS, STARTER_HOURGLASS, STARTER_WEAPON, TIER_LEVEL, weaponDps } from './items';

/** Pure functions, no Math.pow (deterministic: used by sim). */
export const MAX_LEVEL = 30;
export const MAX_FORGE = 5;
export const HP_PER_LEVEL = 6;
export const DMG_PER_LEVEL = 0.04;
/** experience needed to go from `level` to `level + 1` */
export function xpForNext(level: number): number { return level >= MAX_LEVEL ? Infinity : 40 + 20 * level + 4 * level * level; }
/** Adds experience and resolves level-ups. At MAX_LEVEL xp stays 0. */
export function addXp(level: number, xp: number, gain: number): { level: number; xp: number } {
  let l = level, x = xp + gain;
  while (l < MAX_LEVEL && x >= xpForNext(l)) { x -= xpForNext(l); l++; }
  return { level: l, xp: l >= MAX_LEVEL ? 0 : x };
}

export const baseStats = (): PlayerStats => ({
  maxHp: 100, armor: 0, damage: 1, fireRate: 1, crit: 0.05, critMul: 1.75, knock: 1, moveSpeed: 1, jumps: 0, dashes: 1, dashCd: 60,
  lampR: 80, lampPow: 1, chronoMax: 60, chronoRegen: 0.05, echo: 0, rewindBlast: 0, grainMul: 1, xpMul: 1, magnet: 22,
  digMul: 1, projCount: 0, pierce: 0, explodeMul: 1, burn: 0, shock: 0, frost: 0, lifesteal: 0, regen: 0, thorns: 0, flaskMax: 2, immune: [], flags: [],
});
const INT_STATS = new Set(['jumps', 'dashes', 'projCount', 'pierce', 'flaskMax']); // forging never makes 1.12 jumps
/** [min, max] clamps */
const CLAMP: Partial<Record<keyof PlayerStats, [number, number]>> = {
  maxHp: [1, 99999], armor: [0, 0.8], damage: [0.1, 999], fireRate: [0.25, 4], crit: [0, 1], moveSpeed: [0.5, 1.9], jumps: [0, 8], dashes: [1, 6], dashCd: [15, 120],
  chronoMax: [30, 360], chronoRegen: [0, 3], burn: [0, 1], shock: [0, 1], frost: [0, 1], lifesteal: [0, 0.25], projCount: [0, 8], flaskMax: [0, 8], lampR: [30, 420], magnet: [8, 200],
};
function add(s: PlayerStats, mods: Partial<PlayerStats> | undefined, mul: number): void {
  if (!mods) return;
  for (const k of Object.keys(mods) as (keyof PlayerStats)[]) {
    const v = mods[k];
    if (k === 'flags') { for (const f of v as string[]) if (!s.flags.includes(f)) s.flags.push(f); }
    else if (k === 'immune') { for (const e of v as Element[]) if (!s.immune.includes(e)) s.immune.push(e); }
    else (s[k] as number) += (v as number) * (INT_STATS.has(k) ? 1 : mul);
  }
}
/** base + level + items×(1+0.12*up) + blessings, clamped */
export function computeStats(loadout: Loadout, level: number, blessings: string[]): PlayerStats {
  const s = baseStats();
  s.maxHp += HP_PER_LEVEL * (level - 1);
  s.damage += DMG_PER_LEVEL * (level - 1);
  for (const slot of SLOTS) { const o = loadout[slot]; if (o) add(s, itemById(o.id)?.mods, 1 + o.up * 0.12); }
  for (const id of blessings) { const b = blessingById(id); if (b) { add(s, b.mods, 1); if (b.flag && !s.flags.includes(b.flag)) s.flags.push(b.flag); } }
  if (s.flags.includes('glassCannon')) s.damage *= 2;
  for (const k of Object.keys(CLAMP) as (keyof PlayerStats)[]) { const c = CLAMP[k]!; const v = s[k] as number; (s[k] as number) = v < c[0] ? c[0] : v > c[1] ? c[1] : v; }
  s.maxHp = Math.round(s.maxHp);
  return s;
}
export function itemPower(o: OwnedItem | undefined): number { const d = o && itemById(o.id); return d ? Math.round(d.power * (1 + o.up * 0.12)) : 0; }
/** single headline number shown everywhere: 5 per level + the power printed on each equipped item */
export function powerOf(loadout: Loadout, level: number): number {
  let p = 5 * level; for (const s of SLOTS) p += itemPower(loadout[s]); return p;
}
export function weaponDamageMul(it: OwnedItem | undefined): number { return it ? 1 + it.up * 0.12 : 1; }
/** expected damage per second of the weapon or tool in a slot, all multipliers and average crits included */
export function dpsOf(loadout: Loadout, level: number, slot: 'weapon' | 'tool' = 'weapon', blessings: string[] = []): number {
  const o = loadout[slot], d = o && itemById(o.id); if (!d?.weapon) return 0;
  const s = computeStats(loadout, level, blessings), w = d.weapon;
  const n = w.kind === 'gun' ? (w.count + s.projCount) / w.count : 1;
  return weaponDps(w) * n * weaponDamageMul(o) * s.damage * s.fireRate * (1 + s.crit * (s.critMul - 1));
}
/** grains to forge an item from +up to +(up+1); null at the cap */
export function forgeCost(o: OwnedItem): number | null {
  const d = itemById(o.id); if (!d || o.up >= MAX_FORGE) return null;
  const base = Math.max(d.price, 60), f = [0.1, 0.15, 0.22, 0.32, 0.45][o.up];
  return Math.max(10, Math.round((base * f) / 5) * 5);
}
/** first tier the character has not unlocked yet */
export function nextUnlock(level: number): { level: number; tier: number } | null {
  for (let t = 1; t <= 6; t++) if (TIER_LEVEL[t] > level) return { level: TIER_LEVEL[t], tier: t };
  return null;
}
export const SAVE_VERSION = 1;
/** enough for a first tool, armour or charm before the first dive */
export const STARTING_GRAINS = 160;
export function newSave(): SaveData {
  return {
    v: SAVE_VERSION, grains: STARTING_GRAINS, level: 1, xp: 0, owned: { [STARTER_WEAPON]: 0, [STARTER_HOURGLASS]: 0 },
    loadout: { weapon: { id: STARTER_WEAPON, up: 0 }, hourglass: { id: STARTER_HOURGLASS, up: 0 } },
    bestFloor: 0, loop: 0, maxLoop: 0, runs: 0, wins: 0, kills: 0,
    settings: { master: 0.8, music: 0.6, sfx: 0.8, shake: 1, quality: 2, crt: false, flashes: true, showDebug: false }, seenIntro: false,
  };
}
