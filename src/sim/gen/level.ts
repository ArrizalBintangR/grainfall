import { PLAYER_H, WORLD_H as H_, WORLD_W as W_ } from '../../core/constants';
import { dist, hash01 } from '../../core/dmath';
import { IS_LIQUID as IS_LIQUID_, IS_SOLID as IS_SOLID_, M as M_ } from '../../core/materials';
import { mixSeed, Rng } from '../../core/rng';
import type { BiomeId, LevelData, LevelInfo } from '../../core/types';
import { ENEMIES, type EnemyDef } from '../../data/enemies';
import { BORDER, Buf, Noise, sealLiquids, settlePowders } from './buf';
import { carveLink, carveRoom, dropCrumbs, erode, fillBase, gear, vein, type Ctx } from './carve';
import { ARCHES, basin, CYAN, deco, EMBER, FEATS, fl, flatten, GOLD, hang, LAMP, ledge, ledges, light, put, QUOTA, shut, span, TEAL, width } from './features';
import { CH, CW, makeLayout, OX, OY, type Room } from './layout';
import { digRoute, nodeAt, reach, RISE, RN, RX, RY, type Reach } from './reach';
// module-local aliases keep the per-cell loops off live import bindings
const H = H_, W = W_, IS_LIQUID = IS_LIQUID_, IS_SOLID = IS_SOLID_, M = M_;

const NAMES: string[][] = [
  ['The Upper Drift', 'Lantern Galleries', 'First Fallings'], ['Beekeeper Vaults', 'The Honeyed Archive', 'Slow Resin Halls'], ["The Mother's Loft", 'Dust Cathedral', 'The Moth Choir'],
  ['Cistern of Late Hours', 'The Sunken Escapement', 'Tidewound Stairs'], ['The Drowned Orrery', 'Verdigris Locks', 'Cold Pendulum'], ["Siltworm's Bed", 'The Undertow', 'Where Clocks Sink'],
  ['Cinder Foundry', 'The Mainspring Forge', 'Ashfall Works'], ['The Glassblowers', 'Overwound Furnaces', 'Red Minute'], ['The Last Second', "Horologist's Chamber", 'Noon Without Shadow'],
];
export const biomeOf = (floor: number): BiomeId => (floor <= 3 ? 'amber' : floor <= 6 ? 'drowned' : 'kiln');
export const grainTarget = (floor: number, loop: number): number => Math.min(590, 270 + (floor - 1) * 38 + loop * 20);
/** Encounter points for a floor; a moth costs 1/4, everything else 1. */
export const enemyBudget = (floor: number, loop: number): number => Math.round((14 + (floor - 1) * 2.86 + Math.min(4, loop) * 4) * (floor % 3 === 0 ? 0.5 : 1));

function assignRooms(c: Ctx): void {
  const ids = Object.keys(ARCHES).filter((k) => ARCHES[k].biomes.includes(c.biome)); const used: Record<string, number> = {};
  for (const r of c.lay.rooms) {
    if (r.role === 'arena') { r.arch = 'arena'; r.built = c.biome === 'kiln'; continue; }
    if (r.role === 'spawn') { r.arch = 'landing'; r.built = false; continue; }
    if (r.role === 'exit') { r.arch = 'gearhall'; r.built = true; continue; }
    if (r.role === 'shrine') { r.arch = 'shrine'; r.built = true; continue; }
    r.arch = c.rng.weighted(ids, (k) => ARCHES[k].w / (1 + 3 * (used[k] ?? 0))); used[r.arch] = (used[r.arch] ?? 0) + 1; r.built = ARCHES[r.arch].built;
  }
}

/** Solid doorstep with headroom, never sand, never wet. */
function pad(c: Ctx, r: Room, x: number, half: number, head: number): number {
  const y = flatten(c, r, x - half, x + half, c.wall); c.b.rect(x - half, y, x + half, y + 7, c.wall); c.b.rect(x - half, y - head, x + half, y, M.AIR); r.resv.push([x - half - 4, x + half + 4]); return y;
}

function furnish(c: Ctx, r: Room, made: Record<string, number>): void {
  const a = ARCHES[r.arch]; if (!a) return; const add = (f: string): void => { if (FEATS[f](c, r)) made[f] = (made[f] ?? 0) + 1; };
  for (const f of a.feats) add(f);
  const extra = r.gw * r.gh > 1 ? 2 : c.rng.chance(0.55) ? 1 : 0;
  for (let i = 0; i < extra; i++) add(c.rng.pick(r.gw > 1 ? [...a.minor, ...a.feats] : a.minor));
}

function arena(c: Ctx, r: Room, exitRight: boolean): { ex: number; ey: number } {
  const { b, rng } = c, w = width(r), cx = (r.x0 + r.x1) >> 1;
  if (c.biome === 'drowned') { // soft ground all around, so the worm can swim through it
    const lump = new Noise(c.seed + 31, 17, 9);
    for (let y = r.y0 - 50; y < r.y1 + 60; y++) for (let x = r.x0 - 44; x < r.x1 + 44; x++) { const m = b.get(x, y); if (IS_SOLID[m] && m !== M.BEDROCK) b.set(x, y, lump.at(x, y) > 0.72 ? M.STONE : M.DIRT); }
  }
  const ex = exitRight ? r.x1 - 46 : r.x0 + 46, ey = pad(c, r, ex, 22, 58);
  b.rect(ex - 30, ey - 62, ex + 30, ey - 57, c.wall); for (const q of [ex - 30, ex + 26]) b.rect(q, ey - 67, q + 4, ey - 46, c.wall); // lintel over the way out
  r.resv.push([exitRight ? r.x0 : r.x1 - 46, exitRight ? r.x0 + 46 : r.x1]);
  const tier = (k: number): number => r.y1 - 34 * k;
  if (c.biome === 'amber') {
    for (let k = 0; k < 2; k++) { const x = span(c, r, 46, 60); if (x >= 0) basin(c, r, x, 46, 10, M.OIL); }
    for (let k = 1; k <= 3; k++) for (let i = 0; i < 5 - (k & 1); i++) { const x = r.x0 + 34 + i * ((w - 90) / (4 - (k & 1))) + rng.int(-6, 6), lw = rng.int(34, 50); if (b.allAir(x, tier(k) - 20, x + lw, tier(k) + 4)) if (!shut(r, x, x + lw)) ledge(c, x, tier(k), lw, 'plank'); }
    for (const x of [cx - 120, cx - 50, cx + 50, cx + 120]) hang(c, 'chandelier', x, r, rng.int(34, 58));
    FEATS.dunes(c, r); for (let i = 0; i < 9; i++) { const x = rng.int(r.x0 + 30, r.x1 - 30); deco(c, 'roots', x, b.ceilAt(x, r.y1 - 90)); }
  } else if (c.biome === 'drowned') {
    for (let k = 0; k < 2; k++) { const x = span(c, r, 54, 60); if (x >= 0) basin(c, r, x, 54, 12, M.WATER, M.DIRT); }
    for (let k = 1; k <= 3; k++) for (let i = 0; i < 4; i++) { // earthen islands, food for the worm
      const lw = rng.int(38, 62), x = Math.round(r.x0 + 40 + i * ((w - 130) / 3) + (k & 1) * 22 - 11), y = tier(k) + rng.int(-2, 2); if (!b.allAir(x - 2, y - 22, x + lw + 2, y + 16)) continue;
      for (let j = 0; j < lw; j++) { const u = (2 * j) / lw - 1, d = 4 + (1 - u * u) * 9 + hash01(x + j, 4) * 3; for (let q = 0; q < d; q++) b.set(x + j, y + q, q < 1 ? M.MOSS : M.DIRT); }
      deco(c, 'roots', x + lw / 2, y + 12);
    }
    FEATS.crystals(c, r); FEATS.crystals(c, r);
  } else {
    for (const s of [-1, 1]) { const x = cx + s * 104 - 29; r.resv.push([x - 5, x + 63]); basin(c, r, x, 58, 12, M.LAVA); light(c, x + 29, r.y1 - 6, 110, EMBER, 0.35); ledge(c, x + 14, tier(1) + 2, 30, 'metal'); }
    gear(b, cx, r.y0 + 104, 30, M.METAL, 0.2); b.rectAir(cx - 2, r.y0 - 4, cx + 2, r.y0 + 74, M.METAL);
    for (const s of [-1, 1]) { gear(b, cx + s * 96, r.y0 + 82, 20, M.METAL, 0.1); b.rectAir(cx + s * 96 - 1, r.y0 - 4, cx + s * 96 + 1, r.y0 + 62, M.METAL); gear(b, s < 0 ? r.x0 : r.x1, r.y0 + 96, 34, M.METAL, 0.3, false); }
    for (let k = 1; k <= 3; k++) for (const s of [-1, 1]) for (const o of [k & 1 ? 46 : 62, 150]) ledge(c, cx + s * o - 17, tier(k), 34, k === 2 ? 'metal' : 'plank');
    deco(c, 'clockface', cx, r.y0 + 60, 1);
  }
  for (let i = 0; i < 5; i++) { const x = r.x0 + 40 + (i * (w - 80)) / 4; light(c, x, r.y1 - (i & 1 ? 96 : 46), 92, c.biome === 'drowned' ? CYAN : LAMP, 0.3); }
  c.enemies.push({ type: c.biome === 'amber' ? 'boss_moth' : c.biome === 'drowned' ? 'boss_worm' : 'boss_clock', x: exitRight ? cx + 60 : cx - 60, y: c.biome === 'drowned' ? r.y1 - 118 : c.biome === 'kiln' ? tier(1) - 44 : r.y0 + 72 });
  return { ex, ey };
}

/** Sealed strongroom in an unused cell; its tunnel ends in a boarded wall one shove away from a room. */
function vault(c: Ctx, gx: number, gy: number): Room | null {
  const { b } = c, n = c.lay.rooms.filter((r) => r.gy <= gy && r.gy + r.gh > gy && (r.gx + r.gw === gx || r.gx === gx + 1) && r.role !== 'arena')[0]; if (!n) return null;
  const left = n.gx < gx, cx = OX + gx * CW + (left ? 58 : CW - 58), cy = OY + gy * CH + 74, w = 27, h = 17;
  if (!b.allSolid(cx - w - 6, cy - h - 6, cx + w + 6, cy + h + 8)) return null;
  b.rect(cx - w - 5, cy - h - 5, cx + w + 5, cy + h + 5, c.biome === 'amber' ? M.STONE : M.METAL);
  for (let x = cx - w; x < cx + w; x++) { const u = (x - cx) / w; b.rect(x, cy - h * Math.sqrt(1 - u * u * 0.8), x + 1, cy + h, M.AIR); }
  const dir = left ? -1 : 1, y1 = cy + h; let x = cx + dir * (w - 2), guard = 0;
  while (guard++ < 150 && !(b.get(x, y1 - 12) === M.AIR && Math.abs(x - cx) > w + 5)) { for (let y = y1 - 25; y < y1; y++) b.set(x, y, M.AIR); b.rectWall(x, y1, x + 1, y1 + 3, c.wall); x += dir; }
  if (guard >= 150) return null;
  for (let i = 0; i < 6; i++) for (let y = y1 - 27; y < y1 + 1; y++) { const xx = x - dir * (i + 1); if (b.get(xx, y) !== M.AIR && i > 1) continue; b.set(xx, y, i === 2 || y % 7 === 0 ? M.WOOD : c.biome === 'amber' ? M.WOOD : M.DIRT); }
  const r: Room = { id: 500 + gx + gy * 6, gx, gy, gw: 1, gh: 1, role: 'vault', x0: cx - w, y0: cy - h, x1: cx + w, y1, arch: 'vault', built: true, fl: new Int16Array(w * 2).fill(y1), ce: new Int16Array(w * 2).fill(cy - h), resv: [], shafts: [] };
  put(c, 'chest', cx - dir * 8, y1, 1); light(c, cx, y1 - 16, 58, GOLD, 0.1); deco(c, 'bones', cx - dir * 21, y1); deco(c, 'pot', cx + dir * 8, y1); b.heap(cx + dir * 14, y1, 5, M.GRAIN);
  return r;
}

/** Cut a player-sized way along a node route, with planks wherever the climb or the gap would be too long. */
function dig(c: Ctx, path: number[], r: Reach, keep: { x: number; y: number }[]): void {
  const { b } = c, safe = (x: number, y: number): boolean => keep.some((k) => Math.abs(x - k.x) <= 14 && y >= k.y + PLAYER_H / 2 && y < k.y + PLAYER_H / 2 + 6); let since = 0;
  path.forEach((n, i) => {
    const cx = n % RX, cy = (n - cx) / RX, x = cx * RN + 2, y = r.foot[n] || (cy + 1) * RN;
    for (let yy = y - 23; yy < y; yy++) for (let xx = x - 8; xx < x + 8; xx++) { const m = b.get(xx, yy); if (IS_SOLID[m] && !safe(xx, yy)) b.set(xx, yy, M.AIR); }
    since = r.foot[n] ? 0 : since + 1;
    if (since >= 6 || (i === path.length - 1 && since > 2)) { for (let xx = x - 11; xx < x + 11; xx++) for (let k = 0; k < 2; k++) if (b.get(xx, y + k) === M.AIR && !keep.some((q) => Math.abs(xx - q.x) <= 14 && Math.abs(y - q.y) < 24)) b.set(xx, y + k, M.PLANK); since = 0; }
  });
}

function repair(c: Ctx, s: LevelInfo['spawn'], e: LevelInfo['exit']): Reach | null {
  const fix = (): Reach => { settlePowders(c.b); sealLiquids(c.b, c.wall); return reach(c.b.mat, s.x, s.y + PLAYER_H / 2 - 1, e.x, e.y + PLAYER_H / 2 - 1); };
  let r = fix(); const en = nodeAt(e.x, e.y + PLAYER_H / 2 - 1), sn = nodeAt(s.x, s.y + PLAYER_H / 2 - 1);
  const seen = (q: Room): boolean => { for (let y = Math.floor(q.y0 / RN); y < q.y1 / RN; y++) for (let x = Math.floor(q.x0 / RN) + 2; x < q.x1 / RN - 2; x++) if (r.foot[y * RX + x] && r.from[y * RX + x] >= 0) return true; return false; };
  const gaveUp = new Set<number>(), tries = new Map<number, number>(); // things that resist two attempts are left as they are
  const again = (k: number): void => { const n = (tries.get(k) ?? 0) + 1; tries.set(k, n); if (n >= 2) gaveUp.add(k); };
  for (let it = 0; it < 14; it++) {
    let path: number[] = [];
    if (r.from[en] < 0) path = digRoute(c.b.mat, r, (n) => r.from[n] >= 0, (n) => n === en);
    else if (r.need[sn] > RISE) path = digRoute(c.b.mat, r, (n) => n === sn, (n) => r.need[n] === 0);
    else {
      const lost = c.lay.rooms.find((q) => !gaveUp.has(-q.id - 1) && !seen(q)); if (lost) again(-lost.id - 1);
      if (lost) path = digRoute(c.b.mat, r, (n) => r.from[n] >= 0, (n) => { const x = (n % RX) * RN, y = Math.floor(n / RX) * RN; return r.foot[n] > 0 && x > lost.x0 + 14 && x < lost.x1 - 14 && y > lost.y0 && y < lost.y1 + 4; });
      else { // pits you can fall into but not leave
        let pit = -1; for (let n = 0; n < RX * RY && pit < 0; n++) if (r.foot[n] && r.from[n] >= 0 && r.need[n] > RISE && !gaveUp.has(n)) pit = n;
        if (pit < 0) return r; again(pit); path = digRoute(c.b.mat, r, (n) => n === pit, (n) => r.need[n] === 0);
      }
    }
    if (!path.length) continue; dig(c, path, r, [s, e]); r = fix();
  }
  return r.from[en] >= 0 && r.need[sn] <= RISE ? r : null;
}

interface Spot { x: number; y: number; room: Room }
function spotsOf(c: Ctx, r: Reach): Spot[] {
  const out: Spot[] = [];
  for (const q of c.lay.rooms) for (let y = Math.floor(q.y0 / RN); y <= Math.floor(q.y1 / RN); y++) for (let x = Math.floor(q.x0 / RN) + 2; x < q.x1 / RN - 2; x++) {
    const n = y * RX + x; if (r.foot[n] && r.from[n] >= 0 && r.foot[n - 1] && r.foot[n + 1] && !IS_LIQUID[c.b.get(x * RN + 2, r.foot[n] - 3)]) out.push({ x: x * RN + 2, y: r.foot[n], room: q });
  }
  return out;
}

function populate(c: Ctx, spots: Spot[], sx: number, sy: number): void {
  const { b, rng, floor, loop } = c, far = (p: { x: number; y: number }): boolean => dist(p.x, p.y, sx, sy) > 150; let left = enemyBudget(floor, loop);
  const defs = Object.values(ENEMIES).filter((d) => !d.boss && d.minFloor <= floor && d.biomes.includes(c.biome));
  const eliteP = Math.min(0.5, 0.02 + 0.022 * floor + loop * 0.12), taken: Spot[] = [], rooms = c.lay.rooms.filter((r) => r.role !== 'spawn' && r.role !== 'arena' && r.role !== 'vault'), load = new Map<number, number>();
  const by = new Map<number, Spot[]>(); for (const s of spots) if (far(s)) { const l = by.get(s.room.id); if (l) l.push(s); else by.set(s.room.id, [s]); }
  const fits = (x: number, y: number, w: number, h: number): boolean => { for (let j = Math.floor(y - h / 2); j < y + h / 2 - 0.5; j++) for (let i = Math.floor(x - w / 2); i <= x + w / 2; i++) { const m = b.get(i, j); if (IS_SOLID[m] || m === M.LAVA || m === M.ACID) return false; } return true; };
  const elite = (d: EnemyDef): { elite?: number } => (d.id !== 'moth' && rng.chance(eliteP) ? { elite: rng.int(1, 5) } : {});
  const walker = (d: EnemyDef, l: Spot[], near: Spot | null): Spot | null => {
    for (let i = 0; i < 30; i++) { const s = rng.pick(l); if (near && Math.abs(s.x - near.x) > 60) continue; if (taken.some((t) => Math.abs(t.x - s.x) < 12 && Math.abs(t.y - s.y) < 20)) continue; const y = s.y - d.h / 2; if (!fits(s.x, y, d.w, d.h)) continue; taken.push(s); c.enemies.push({ type: d.id, x: s.x, y, ...elite(d) }); left--; return s; }
    return null;
  };
  const flyer = (d: EnemyDef, l: Spot[], n: number): number => {
    let k = 0; const s = rng.pick(l), top = b.ceilAt(s.x, s.y - 18), cy = Math.max(top + 14, s.y - rng.int(34, 62));
    for (let i = 0; i < n * 8 && k < n; i++) { const x = s.x + rng.int(-22, 22), y = cy + rng.int(-14, 14); if (!far({ x, y }) || !fits(x, y, d.w + 1, d.h + 1) || !b.allAir(x - 1, y - 1, x + 1, y + 1)) continue; c.enemies.push({ type: d.id, x, y, ...elite(d) }); k++; }
    return k;
  };
  for (let guard = 0; guard < 400 && left >= 1; guard++) {
    const r = rng.weighted(rooms, (q) => ((by.get(q.id)?.length ?? 0) > 5 ? (q.gw * q.gh * (q.role === 'path' ? 1.2 : 1)) / (1 + (load.get(q.id) ?? 0)) : 0)), l = by.get(r.id); if (!l || l.length < 6) continue;
    const d = rng.weighted(defs, (q) => q.weight), before = left;
    if (d.id === 'moth') { const n = Math.min(rng.int(5, 9), left * 4); left -= flyer(d, l, n) / 4; }
    else if (d.fly) left -= flyer(d, l, Math.min(rng.int(1, 3), Math.floor(left)));
    else { const pack = d.id === 'husk' || d.id === 'skitter' ? 2 : 1; const first = walker(d, l, null); if (first && pack > 1 && left >= 1) walker(d, l, first); if (first && d.id === 'sentinel' && left >= 1 && rng.chance(0.4)) walker(ENEMIES.husk, l, first); }
    load.set(r.id, (load.get(r.id) ?? 0) + before - left);
  }
}

function dress(c: Ctx, spots: Spot[], ex: number, ey: number, sx: number, sy: number): void {
  const { b, rng } = c, rooms = c.lay.rooms, used: { x: number; y: number }[] = c.props.map((p) => ({ x: p.x, y: p.y })); used.push({ x: ex, y: ey }, { x: sx, y: sy });
  const free = (s: Spot, d: number): boolean => !used.some((u) => Math.abs(u.x - s.x) < d && Math.abs(u.y - s.y) < 24);
  const firm = (s: Spot, h: number): boolean => { for (let i = -h; i < h; i++) { const m = b.get(s.x + i, s.y); if (!IS_SOLID[m] || m === M.ICE || m === M.GUNPOWDER) return false; if (b.solid(s.x + i, s.y - 1)) return false; } return true; };
  const pick = (l: Spot[], half: number, d: number): Spot | null => { for (let i = 0; i < 40 && l.length; i++) { const s = rng.pick(l); if (firm(s, half) && free(s, d)) { used.push(s); return s; } } return null; };
  const of = (r: Room): Spot[] => spots.filter((s) => s.room === r);
  let chests = c.props.filter((p) => p.type === 'chest').length; // vaults
  for (const r of rooms) if (r.role === 'treasure' && chests < 4) { const s = pick(of(r), 8, 20); if (s) { put(c, 'chest', s.x, s.y); chests++; } }
  const deep = spots.filter((s) => dist(s.x, s.y, sx, sy) > 200); for (let g = 0; g < 9 && chests < 2; g++) { const s = pick(deep, 7, 16); if (s) { put(c, 'chest', s.x, s.y); chests++; } }
  const kind = rng.chance(0.5) ? 'shrine_hp' : 'shrine_chrono', sr = rooms.find((r) => r.role === 'shrine'); let sh = sr ? pick(of(sr), 9, 10) : null; for (let g = 0; g < 9 && !sh; g++) sh = pick(deep, 7, 14);
  if (sh) { put(c, kind, sh.x, sh.y); light(c, sh.x, sh.y - 18, 96, kind === 'shrine_hp' ? 0xff7a8a : TEAL, 0.08); }
  const barrels = c.biome === 'amber' ? ['barrel_oil', 'barrel_oil', 'barrel_powder'] : c.biome === 'drowned' ? ['barrel_acid', 'barrel_powder', 'barrel_oil'] : ['barrel_powder', 'barrel_powder', 'barrel_oil'];
  for (const r of rooms) {
    if (r.role === 'spawn' || r.role === 'vault') continue; const l = of(r), area = r.gw * r.gh;
    for (let i = 0; i < area * 2; i++) if (rng.chance(0.6)) { const s = pick(l, 6, 16); if (!s) continue; const t = rng.chance(0.55) ? 'crate' : (rng.pick(barrels) as 'barrel_oil'); put(c, t, s.x, s.y); if (t === 'crate' && rng.chance(0.4) && b.allAir(s.x + 7, s.y - 13, s.x + 20, s.y) && b.allSolid(s.x + 7, s.y, s.x + 20, s.y + 1)) { put(c, 'crate', s.x + 13, s.y); used.push({ x: s.x + 13, y: s.y }); } } // props do not stack on each other: huddle instead
    if (rng.chance(0.08) && r.y1 - r.y0 > 70) { const s = pick(l, 8, 16); if (s) put(c, 'boulder', s.x, s.y); }
    const stand = c.biome === 'amber' ? ['pot', 'pot', 'bones', 'bookshelf', 'statue', 'grass'] : c.biome === 'drowned' ? ['mushroom', 'grass', 'grass', 'bones', 'pipe', 'statue'] : ['pot', 'bones', 'pipe', 'statue', 'pipe'];
    for (let i = 0; i < area * 5; i++) { const s = pick(l, 4, 11); if (s) deco(c, r.built ? rng.pick(stand) : rng.pick(c.biome === 'kiln' ? ['bones', 'bones', 'pot'] : ['grass', 'mushroom', 'bones', 'grass']), s.x, s.y); }
    for (let i = 0; i < area * 4; i++) { const x = rng.int(r.x0 + 12, r.x1 - 12), y = b.ceilAt(x, fl(r, x) - 34); if (fl(r, x) - y > 50 && b.solid(x, y - 1) && b.solid(x - 3, y - 1) && b.solid(x + 3, y - 1)) deco(c, r.built ? rng.pick(['chain', 'chain', 'banner']) : rng.pick(c.biome === 'kiln' ? ['stalactite', 'chain'] : ['stalactite', 'roots', 'stalactite']), x, y); }
    if (r.built) deco(c, rng.pick(['bigGear', 'gear', 'clockface', 'bigGear']), rng.int(r.x0 + 34, r.x1 - 34), (r.y0 + r.y1) / 2 - rng.int(0, 14));
  }
  // torches: every room gets something, nothing gets everything
  const lit = (x: number, y: number, d: number): boolean => c.lights.some((q) => dist(q.x, q.y, x, y) < d), tone = c.biome === 'drowned' ? [LAMP, CYAN, CYAN] : c.biome === 'kiln' ? [LAMP, EMBER] : [LAMP, LAMP, 0xffd08a];
  for (let pass = 0; pass < 3; pass++) for (const r of rooms) {
    if (c.lights.length >= (pass ? 26 : 44)) break; const l = of(r); if (!l.length) continue;
    for (let i = 0; i < 12; i++) { const s = rng.pick(l); if (lit(s.x, s.y - 26, pass ? 62 : 84)) continue; if (b.solid(s.x, s.y - 26)) continue; light(c, s.x, s.y - 26, rng.int(68, 96), rng.pick(tone), 0.4); break; }
  }
}

function scatterGrain(c: Ctx, spots: Spot[], target: number, sx: number, sy: number, ex: number, ey: number): void {
  const { b, rng } = c; let n = b.count(M.GRAIN); const ground = spots.filter((s) => b.solid(s.x, s.y) && dist(s.x, s.y, sx, sy) > 40);
  for (let i = 0; i < 60 && n < target * 0.62; i++) { const s = rng.pick(ground); if (!s || (Math.abs(s.x - ex) < 26 && Math.abs(s.y - ey) < 40) || c.props.some((p) => Math.abs(p.x - s.x) < 14 && Math.abs(p.y - s.y) < 26)) continue; n += b.heap(s.x, s.y, rng.int(4, 7), M.GRAIN, target - n); }
  // seams start in the skin of a room so that a lantern can find them
  for (let i = 0; i < 500 && n < target; i++) {
    const r = rng.pick(c.lay.rooms), side = rng.int(0, 2), x = side === 0 ? r.x0 - rng.int(0, 6) : side === 1 ? r.x1 + rng.int(0, 6) : rng.int(r.x0, r.x1), y = side === 2 ? fl(r, x) + rng.int(4, 8) : rng.int(r.y0, r.y1);
    n += vein(c, x, y, rng.int(8, 16), 2.4, M.GRAIN, Math.min(40, target - n));
  }
  for (let i = W * H - 1; i >= 0 && n > target; i--) if (b.mat[i] === M.GRAIN && b.mat[i - W] !== M.GRAIN) { b.mat[i] = b.mat[i - W] === M.AIR ? M.AIR : M.DIRT; n--; }
}

export function auxOf(mat: Uint8Array): Uint8Array {
  const aux = new Uint8Array(mat.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, m = mat[i]; if (m === M.SAND || m === M.GRAIN || m === M.GUNPOWDER || m === M.ASH) aux[i] = (hash01(x, y, 17) * 256) | 0; else if (m === M.GAS) aux[i] = 255; }
  return aux;
}
export const roomInfo = (rooms: Room[]): LevelInfo['rooms'] => rooms.map((r) => ({ x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0, kind: r.role }));

export function buildLevel(seed0: number, floor: number, loop: number): LevelData {
  const base = mixSeed(mixSeed(seed0, floor), loop * 7919 + 13); let level: LevelData | null = null;
  for (let a = 0; a < 8 && !level; a++) level = attempt(mixSeed(base, a), floor, loop);
  if (!level) throw new Error(`gen: no traversable level for ${seed0}/${floor}/${loop}`);
  return level;
}

function attempt(seed: number, floor: number, loop: number): LevelData | null {
  const rng = new Rng(seed), biome = biomeOf(floor), boss = floor % 3 === 0, lay = makeLayout(rng, floor, boss), b = new Buf();
  const c: Ctx = { b, rng, seed: seed & 0xffffff, biome, floor, loop, lay, lights: [], decor: [], props: [], enemies: [], wall: biome === 'drowned' ? M.BRICK : biome === 'kiln' ? M.BRICK : M.STONE, rock: biome === 'amber' ? M.DIRT : M.STONE };
  fillBase(c); assignRooms(c);
  for (let i = 0; i < 34; i++) { // ore bodies
    const m = rng.pick(biome === 'amber' ? [M.SAND, M.SAND, M.STONE, M.COAL, M.GUNPOWDER] : biome === 'drowned' ? [M.SAND, M.CRYSTAL, M.COAL, M.ICE, M.MOSS] : [M.COAL, M.COAL, M.GUNPOWDER, M.CRYSTAL, M.SAND]);
    vein(c, rng.int(20, W - 20), rng.int(20, H - 20), rng.int(8, 26), m === M.SAND ? 4.5 : 2.6, m);
  }
  for (const r of lay.rooms) carveRoom(c, r);
  erode(c); dropCrumbs(c);
  const last = lay.path[lay.path.length - 1], first = lay.path[0];
  // doors first claim their floor, then the two thresholds, then everything else fights for what is left
  for (const l of lay.links) if (l.dir === 'h') carveLink(c, l);
  const sr = first.x0 + Math.floor(width(first) * rng.range(0.38, 0.62)), sy = pad(c, first, sr, 14, 34);
  let ex = 0, ey = 0; if (!boss) { ex = Math.floor((last.x0 + last.x1) / 2) + rng.int(-12, 12); ey = pad(c, last, ex, 16, 44); } else ({ ex, ey } = arena(c, last, last.gx > 0));
  for (const l of lay.links) if (l.dir === 'v') carveLink(c, l);
  const made: Record<string, number> = {}; for (const r of lay.rooms) furnish(c, r, made);
  for (const [f, n] of QUOTA[biome]) for (const r of rng.shuffle(lay.rooms.filter((q) => ARCHES[q.arch] && q.role !== 'exit'))) { if ((made[f] ?? 0) >= (boss ? 1 : n)) break; if (FEATS[f](c, r)) made[f] = (made[f] ?? 0) + 1; }
  for (const r of lay.rooms) if (r.role !== 'arena') ledges(c, r);
  // set dressing for the special rooms
  light(c, sr, sy - 40, 120, LAMP, 0.2); light(c, ex, ey - 24, 110, TEAL, 0.1); if (!boss) deco(c, 'clockface', ex, Math.max(ey - 78, b.ceilAt(ex, ey - 30) + 16), 0.8);
  if (biome === 'drowned') for (let y = BORDER; y < H - BORDER; y++) for (let x = BORDER; x < W - BORDER; x++) { const i = y * W + x; if ((b.mat[i] === M.STONE || b.mat[i] === M.DIRT || b.mat[i] === M.BRICK) && b.mat[i - W] === M.AIR && hash01(x >> 2, y >> 3, seed) < 0.55) { b.mat[i] = M.MOSS; if (hash01(x, y, 3) < 0.4 && b.mat[i + W] !== M.AIR) b.mat[i + W] = M.MOSS; } }
  for (let i = 0; i < 40; i++) { // firedamp: sealed pockets a few cells behind a wall
    const x = rng.int(24, W - 24), y = rng.int(24, H - 24); if (i > (biome === 'kiln' ? 39 : 14) || !b.allSolid(x - 12, y - 9, x + 12, y + 9)) continue; if (b.allSolid(x - 26, y - 20, x + 26, y + 20)) continue;
    b.ellipse(x, y, 9, 6, (xx, yy) => b.set(xx, yy, M.GAS));
  }
  const vaults: Room[] = []; for (const [gx, gy] of rng.shuffle(lay.free)) if (vaults.length < 2 && !(boss && gy > 2)) { const v = vault(c, gx, gy); if (v) vaults.push(v); }
  // thresholds stay dry and firm whatever moved in next door
  b.rect(sr - 12, sy - 28, sr + 12, sy, M.AIR); b.rect(sr - 12, sy, sr + 12, sy + 6, c.wall); b.rect(ex - 14, ey - 34, ex + 14, ey, M.AIR); b.rect(ex - 14, ey, ex + 14, ey + 6, c.wall);
  const spawn = { x: sr, y: sy - PLAYER_H / 2 }, exit = { x: ex, y: ey - PLAYER_H / 2 }, r = repair(c, spawn, exit); if (!r) return null;
  const spots = spotsOf(c, r); if (spots.length < 40) return null;
  dress(c, spots, ex, ey, sr, sy); populate(c, spots, sr, sy); lay.rooms.push(...vaults); scatterGrain(c, spots, grainTarget(floor, loop), sr, sy, ex, ey);
  put(c, 'exit', ex, ey);
  c.props = c.props.filter((p) => { // repairs may have moved a ceiling: hang things from what is there now
    if (!p.rope) return true; const top = b.ceilAt(p.x, b.solid(p.x, p.y) ? p.y + 6 : p.y); if (b.solid(p.x, top) || p.y - top > 40) return false;
    p.y = top; return b.allAir(p.x - 1, top, p.x + 2, top + 8);
  });
  const names = NAMES[floor - 1] ?? NAMES[8];
  return { mat: b.mat, aux: auxOf(b.mat), enemies: c.enemies, props: c.props, info: { biome, floor, name: rng.pick(names), boss: boss ? c.enemies[0].type : null, spawn, exit, rooms: roomInfo(lay.rooms), lights: c.lights, decor: c.decor } };
}
