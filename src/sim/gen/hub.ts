import { PLAYER_H, WORLD_H as H, WORLD_W as W } from '../../core/constants';
import { clamp, hash01 } from '../../core/dmath';
import { M } from '../../core/materials';
import { Rng } from '../../core/rng';
import type { LevelData } from '../../core/types';
import { BORDER, Buf, Noise, sealLiquids, settlePowders } from './buf';
import { gear, smooth, vein, type Ctx } from './carve';
import { CYAN, deco, EMBER, GLOW, GOLD, LAMP, light, put, TEAL } from './features';
import { auxOf } from './level';

/** "The Stall": a market camped under the neck of the great hourglass. Yard on the left, the way down on the right. */
export function buildHub(): LevelData {
  const b = new Buf(), rng = new Rng(4242), g = b.mat, F = 392, X0 = 244, X1 = 780, MID = 512;
  const c: Ctx = { b, rng, seed: 77, biome: 'hub', floor: 0, loop: 0, lay: { rooms: [], links: [], path: [], free: [] }, lights: [], decor: [], props: [], enemies: [], wall: M.BRICK, rock: M.DIRT };
  const warp = new Noise(5, 60, 34), fine = new Noise(6, 8, 6), lip = new Noise(7, 26, 12), grit = new Noise(8, 6, 6);
  for (let y = BORDER; y < H - BORDER; y++) for (let x = BORDER; x < W - BORDER; x++) {
    let v = (y + warp.at(x, y) * 50 + fine.at(x, y) * 4) / 26; v -= Math.floor(v); g[y * W + x] = v < 0.3 ? M.STONE : M.DIRT;
  }
  // the cavern: two shoulders of rock leaning in, like the glass above
  const ceil = (x: number): number => { const u = (x - MID) / ((X1 - X0) / 2), a = Math.abs(u); return 226 + a * a * a * a * 92 - smooth(1 - Math.abs(a - 0.52) / 0.3) * 14 + lip.at(x, 0) * 12 + grit.at(x, 0) * 4; };
  for (let x = X0; x < X1; x++) for (let y = Math.round(ceil(x)); y < F; y++) if (x - X0 > grit.at(1, y) * 10 && X1 - x > grit.at(90, y) * 10) b.set(x, y, M.AIR);
  // paved street over brick vaults
  for (let x = 372; x < X1 + 6; x++) { const p = ((x - 372) % 44) / 22 - 1, arch = 11 + Math.round((1 - Math.sqrt(Math.max(0, 1 - p * p))) * 12); for (let y = F; y < F + 30; y++) b.set(x, y, y < F + 3 ? ((x + (y & 1) * 5) % 16 < 1 ? M.BRICK : M.STONE) : y < F + arch || Math.abs(p) > 0.9 ? M.BRICK : M.DIRT); }
  // ── the great glass: upper bulb full of stopped time, pinched to a crystal plug
  const neck = 306, half = (y: number): number => { const t = clamp((neck - y) / 74, 0, 1); return 4 + 50 * smooth(t) * (0.55 + 0.45 * t); };
  for (let y = 214; y <= neck; y++) { const hw = half(y); for (let x = Math.floor(MID - hw - 4); x <= MID + hw + 4; x++) { const d = Math.abs(x + 0.5 - MID); if (d > hw + 3) continue; b.set(x, y, d > hw ? M.GLASS : hash01(x, y, 2) < 0.07 ? M.GRAIN : M.SAND); } }
  for (const [y, h, e] of [[212, 5, 6], [neck - 26, 3, 3], [neck - 2, 4, 5]]) b.rect(MID - half(y + 1) - e, y, MID + half(y + 1) + e, y + h, M.METAL);
  b.rect(MID - 5, neck - 1, MID + 5, neck + 3, M.CRYSTAL); for (let k = 0; k < 9; k++) b.rect(MID - 4 + k / 2, neck + 3 + k, MID + 4 - k / 2, neck + 4 + k, M.CRYSTAL);
  b.heap(MID, F, 7, M.GRAIN); light(c, MID, neck + 14, 130, GOLD, 0.04); light(c, MID, 262, 90, GOLD, 0.05);
  // ── clockwork in the shoulders
  gear(b, X0 + 6, 306, 30, M.METAL, 0.1, false); gear(b, X1 - 8, 300, 36, M.METAL, 0.25, false); gear(b, 402, 232, 22, M.METAL, 0.2, false); gear(b, 640, 226, 26, M.METAL, 0, false);
  // ── shop: awning and loft of shelves, all one-way so it never blocks the street
  b.rect(408, 334, 492, 336, M.PLANK); b.rect(424, 306, 476, 308, M.PLANK); for (const x of [410, 489]) for (let y = 333; y > Math.max(ceil(x), 200); y--) if (g[y * W + x] === M.AIR && (y & 1)) b.set(x, y, M.PLANK);
  for (const [s, x, y] of [['pot', 430, 306], ['pot', 444, 306], ['pot', 470, 306], ['bookshelf', 426, 334], ['pot', 452, 334], ['bookshelf', 474, 334], ['banner', 414, 336], ['banner', 486, 336]] as [string, number, number][]) deco(c, s, x, y);
  put(c, 'shop', 450, F); light(c, 450, 366, 84, LAMP, 0.2); light(c, 450, 318, 60, LAMP, 0.35); c.props.push({ type: 'lantern', x: 450, y: 336, rope: 10 });
  // ── forge: a brick flue with a crucible in its throat
  for (let y = 210; y < 346; y++) { const w = 11 + smooth((y - 300) / 46) * 13; for (let x = Math.floor(590 - w); x < 590 + w; x++) if (g[y * W + x] !== M.METAL) b.set(x, y, (y % 6 === 0 || (x + ((y / 6) & 1) * 5) % 10 === 0) ? M.STONE : M.BRICK); }
  b.rect(574, 318, 606, 340, M.AIR); b.rect(578, 328, 602, 340, M.METAL); b.rect(581, 328, 599, 337, M.LAVA); b.rect(581, 328, 599, 330, M.AIR); b.rect(570, 340, 610, 346, M.METAL);
  put(c, 'forge', 590, F); light(c, 590, 326, 110, EMBER, 0.35); light(c, 590, 370, 80, EMBER, 0.4); deco(c, 'pipe', 616, F); deco(c, 'gear', 560, 312); deco(c, 'chain', 566, b.ceilAt(566, 330)); deco(c, 'chain', 616, b.ceilAt(616, 330));
  // ── altar: crystal teeth above a teal pool of light
  for (let k = -3; k <= 3; k++) { const x = 656 + k * 8, t = b.ceilAt(x, 330), L = 34 - Math.abs(k) * 7 + rng.int(-2, 3); for (let d = -4; d < L; d++) { const w = Math.max(0.5, (1 - d / L) * 4); b.rect(x - w + d * k * 0.06, t + d, x + w + d * k * 0.06 + 0.5, t + d + 1, M.CRYSTAL); } }
  put(c, 'net', 656, F); light(c, 656, 300, 90, GLOW, 0.06); light(c, 656, F - 20, 76, TEAL, 0.1); deco(c, 'statue', 636, F, 1); deco(c, 'statue', 676, F, -1);
  // ── gate: brick arch leaning out of the wall over the drop into the dark
  for (let x = 700; x < X1; x++) { const u = (x - 732) / 30, a = Math.abs(u) < 1 ? 330 - 14 * Math.sqrt(1 - u * u) : 332; for (let y = Math.round(a - 9); y < a; y++) if (g[y * W + x] === M.AIR) b.set(x, y, (y + x) % 7 === 0 ? M.STONE : M.BRICK); }
  put(c, 'gate', 732, F); light(c, 732, F - 24, 96, TEAL, 0.12); light(c, 704, 318, 64, LAMP, 0.35); deco(c, 'clockface', 732, 288, 1); deco(c, 'banner', 700, 332); deco(c, 'banner', 766, 332); deco(c, 'bigGear', 700, 280);
  // ── yard: everything a new weapon might want to ruin
  for (let x = X0 + 2; x < 262; x++) for (let y = F - Math.round((262 - x) * 1.6); y < F; y++) if (g[y * W + x] === M.AIR) b.set(x, y, M.DIRT);
  b.rect(306, F, 344, F + 16, M.BRICK); b.rect(310, F, 340, F + 12, M.WATER); b.rect(310, F, 340, F + 2, M.AIR);
  b.heap(274, F, 11, M.SAND); b.rect(352, F - 8, 364, F, M.WOOD); b.rect(354, F - 14, 362, F - 8, M.WOOD);
  b.rect(272, 358, 336, 360, M.PLANK); b.rect(284, 330, 318, 333, M.WOOD);
  for (const x of [286, 314]) { const t = b.ceilAt(x, 326); for (let y = t; y < 330; y++) b.set(x, y, M.WOOD); }
  put(c, 'dummy', 292, F); put(c, 'dummy', 322, 358); put(c, 'dummy', 300, 330); put(c, 'barrel_oil', 346 + 26, F); put(c, 'crate', 292, 358); put(c, 'crate', 280, 358);
  light(c, 326, F - 18, 78, CYAN, 0.08); light(c, 292, 344, 74, LAMP, 0.35); light(c, 384, 340, 88, LAMP, 0.3); deco(c, 'grass', 268, F - 1); deco(c, 'grass', 302, F); deco(c, 'bones', 290, 330); deco(c, 'mushroom', 304, F);
  // ── the rest of the street
  const hangers = [['chain', 366], ['chain', 392], ['stalactite', 344], ['roots', 330], ['chain', 536], ['stalactite', 682], ['roots', 270], ['banner', 398]] as const;
  for (const [s, x] of hangers) deco(c, s, x, b.ceilAt(x, 340)); c.props.push({ type: 'chandelier', x: 392, y: b.ceilAt(392, 340), rope: 34 }, { type: 'lantern', x: 624, y: b.ceilAt(624, 340), rope: 40 }, { type: 'lantern', x: 690, y: b.ceilAt(690, 330), rope: 30 });
  deco(c, 'bigGear', 392, 300); deco(c, 'gear', 368, 322); deco(c, 'mushroom', 690, F); deco(c, 'pot', 536, F); deco(c, 'bookshelf', 548, F); deco(c, 'grass', 386, F); deco(c, 'pipe', 494, F);
  for (let i = 0; i < 9; i++) vein(c, rng.int(X0, X1), F + rng.int(34, 60), rng.int(8, 18), 2, M.GRAIN);
  settlePowders(b); sealLiquids(b, M.BRICK);
  const spawn = { x: 398, y: F - PLAYER_H / 2 }, exit = { x: 732, y: F - PLAYER_H / 2 };
  return { mat: b.mat, aux: auxOf(b.mat), enemies: [], props: c.props, info: { biome: 'hub', floor: 0, name: 'The Stall', boss: null, spawn, exit, lights: c.lights, decor: c.decor,
    rooms: [{ x: X0, y: 212, w: 128, h: F - 212, kind: 'yard' }, { x: 372, y: 212, w: X1 - 372, h: F - 212, kind: 'hub' }] } };
}
