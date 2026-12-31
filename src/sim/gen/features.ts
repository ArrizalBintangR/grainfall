import { clamp, dcos, dsin, hash01, TAU } from '../../core/dmath';
import { M } from '../../core/materials';
import type { PropType } from '../../core/types';
import { gear, type Ctx } from './carve';
import { Noise } from './buf';
import type { Room } from './layout';

/** Hitbox heights used to turn "stands on row y" into the centre coordinates that specs carry. */
export const PROP_H: Record<PropType, number> = {
  barrel_oil: 12, barrel_powder: 12, barrel_acid: 12, crate: 12, lantern: 8, chandelier: 10, chest: 10, dummy: 18, shrine_hp: 24, shrine_chrono: 24,
  exit: 30, shop: 30, forge: 26, gate: 40, net: 28, crystal: 14, boulder: 16,
};
export const LAMP = 0xffb45a, EMBER = 0xff6a1f, CYAN = 0x6fd8ff, GLOW = 0x6fb7ff, ACIDG = 0x9be22d, GOLD = 0xffcf6a, TEAL = 0x59f0d8;

export const put = (c: Ctx, type: PropType, x: number, foot: number, data?: number): void => { c.props.push({ type, x, y: foot - PROP_H[type] / 2, ...(data === undefined ? {} : { data }) }); };
export const light = (c: Ctx, x: number, y: number, r: number, color: number, flicker = 0.3): void => { c.lights.push({ x, y, r, color, flicker }); };
export const deco = (c: Ctx, s: string, x: number, y: number, f?: number): void => { c.decor.push({ s, x, y, f: f ?? (c.rng.chance(0.5) ? 1 : -1) }); };
export const fl = (r: Room, x: number): number => r.fl[clamp(Math.floor(x) - r.x0, 0, r.fl.length - 1)];
export const width = (r: Room): number => r.x1 - r.x0;

/** Reserve w free units of floor; -1 when the room is too busy. */
export function span(c: Ctx, r: Room, w: number, margin = 16): number {
  const a = r.x0 + margin, z = r.x1 - margin - w; if (z < a) return -1;
  const ok: number[] = []; for (let x = a; x <= z; x += 2) if (!r.resv.some((q) => x + w > q[0] && x < q[1])) ok.push(x);
  if (!ok.length) return -1; const x = c.rng.pick(ok); r.resv.push([x, x + w]); return x;
}
/** widest free stretch between min and max: [x, w] */
export function spanUpTo(c: Ctx, r: Room, max: number, min: number, margin = 14): [number, number] {
  for (let w = Math.min(max, width(r) - 2 * margin); w >= min; w -= 6) { const x = span(c, r, w, margin); if (x >= 0) return [x, w]; }
  return [-1, 0];
}
/** would [x0,x1) close a climbing shaft? */
export const shut = (r: Room, x0: number, x1: number): boolean => r.shafts.some((q) => x1 > q[0] && x0 < q[1]);
export function flatten(c: Ctx, r: Room, x0: number, x1: number, m?: number): number {
  const { b } = c, hs: number[] = []; for (let x = x0; x < x1; x++) hs.push(fl(r, x)); hs.sort((p, q) => p - q);
  const y = hs[hs.length >> 1];
  for (let x = x0; x < x1; x++) {
    const o = fl(r, x); for (let k = o; k < y; k++) b.set(x, k, M.AIR); for (let k = y; k < o; k++) b.set(x, k, m ?? c.rock);
    if (m) for (let k = y; k < y + 4; k++) b.set(x, k, m);
    if (x >= r.x0 && x < r.x1) r.fl[x - r.x0] = y;
  }
  return y;
}
/** suspended prop: anchor sits right under the ceiling */
export function hang(c: Ctx, type: 'lantern' | 'chandelier', x: number, r: Room, drop: number): boolean {
  const f = fl(r, x), top = c.b.ceilAt(x, f - 34); if (f - top < 46 || !c.b.solid(x, top - 1) || c.b.get(x, top - 1) === M.GLASS) return false;
  c.props.push({ type, x, y: top, rope: Math.round(clamp(drop, 10, f - top - 34)) }); return true;
}
/** Bowl in the floor. Liquid surface sits 3 below the rim so nothing laps over. */
export function basin(c: Ctx, r: Room, x: number, w: number, depth: number, liq: number, lining = liq === M.ACID ? M.GLASS : c.wall): number {
  const { b } = c, y = flatten(c, r, x - 5, x + w + 5), n = new Noise(c.seed + x, 9, 9);
  b.rectWall(x - 4, y, x + w + 4, y + depth + 5, lining);
  for (let i = 0; i < w; i++) {
    const u = (2 * i) / (w - 1) - 1, d = Math.round(depth * (1 - u * u * u * u * u * u) - n.at(i, 0) * 2.5);
    for (let k = 0; k < d; k++) b.set(x + i, y + k, k < 3 ? M.AIR : liq);
  }
  return y;
}
/** a body can still walk under something whose underside is at y */
const roomUnder = (r: Room, x0: number, x1: number, y: number): boolean => { for (let x = x0; x <= x1; x += 3) { const g = fl(r, x) - y; if (g > -4 && g < 23) return false; } return true; };
/** Floating or cantilevered ledge */
export function ledge(c: Ctx, x: number, y: number, w: number, kind: 'plank' | 'rock' | 'metal'): void {
  const { b } = c;
  if (kind === 'plank') { b.rectAir(x, y, x + w, y + 2, M.PLANK); return; }
  for (let i = 0; i < w; i++) { const u = (2 * i) / w - 1, d = kind === 'metal' ? 3 : 3 + Math.round((1 - u * u) * 5 + hash01(x + i, y)); for (let k = 0; k < d; k++) if (b.get(x + i, y + k) === M.AIR) b.set(x + i, y + k, kind === 'metal' ? (k === 1 && i % 6 < 3 ? M.STONE : M.METAL) : k === 0 && c.biome === 'drowned' ? M.MOSS : c.rock); }
}
/** Storeys of ledges so that tall rooms are worth climbing */
export function ledges(c: Ctx, r: Room, density = 1): void {
  const { b, rng } = c, kinds = r.built ? (c.biome === 'amber' ? ['plank', 'plank'] : ['plank', 'metal']) : ['rock', 'plank', 'rock'];
  const lift = (Math.max(...r.fl) - r.y0) / 30;
  for (let k = 1; k < lift - 0.7; k++) {
    const n = Math.max(1, Math.round((width(r) / 95) * density));
    for (let i = 0; i < n; i++) {
      const w = rng.int(26, 52), x = r.x0 + 6 + rng.int(0, Math.max(1, width(r) - 12 - w)), y = fl(r, x + w / 2) - 30 * k + rng.int(-2, 2);
      const kd = rng.pick(kinds) as 'plank'; if (shut(r, x, x + w) || !b.allAir(x - 2, y - 24, x + w + 2, y + 12) || (kd !== 'plank' && !roomUnder(r, x, x + w, y + 9))) continue;
      ledge(c, x, y, w, kd);
      if (rng.chance(0.35)) deco(c, 'chain', x + 4, b.ceilAt(x + 4, y - 2), 1), deco(c, 'chain', x + w - 4, b.ceilAt(x + w - 4, y - 2), 1);
    }
  }
}

type Feat = (c: Ctx, r: Room) => boolean;
export const FEATS: Record<string, Feat> = {
  /** oil below, flame above, one frayed rope between them */
  oilPool(c, r) {
    const [x, w] = spanUpTo(c, r, c.rng.int(38, 58), 30); if (x < 0) return false;
    const y = basin(c, r, x, w, c.rng.int(10, 14), M.OIL); hang(c, c.rng.chance(0.5) ? 'chandelier' : 'lantern', x + w / 2, r, 30);
    if (w > 46) c.b.rect(x + w / 2 - 9, y - 1, x + w / 2 + 9, y + 1, M.PLANK);
    const bx = x > r.x0 + 40 ? x - 9 : x + w + 9; put(c, 'barrel_oil', bx, fl(r, bx)); return true;
  },
  /** a tank slung from the ceiling; its weak belly is the point */
  tank(c, r) {
    const { b, rng } = c, w = rng.int(34, 50), x = span(c, r, w, 20); if (x < 0) return false;
    const liq = c.biome === 'amber' ? M.OIL : c.biome === 'kiln' ? rng.pick([M.LAVA, M.WATER, M.OIL]) : rng.pick([M.WATER, M.WATER, M.ACID]);
    const belly = liq === M.OIL || (liq === M.WATER && rng.chance(0.4)) ? M.WOOD : M.GLASS, h = 20, mid = x + w / 2, f = fl(r, mid), top = b.ceilAt(mid, f - 36);
    const y = top + 5; if (f - (y + h) < 34 || !b.allAir(x, y, x + w, y + h + 6)) return false;
    b.rect(x, y, x + w, y + h, M.METAL); b.rect(x + 3, y + 5, x + w - 3, y + h - 2, liq); b.rect(x + 3, y + 3, x + w - 3, y + 5, M.AIR); b.rect(x + 3, y + h - 2, x + w - 3, y + h, belly);
    if (liq !== M.LAVA && liq !== M.OIL) for (const q of [x, x + w - 3]) b.rect(q, y + 8, q + 3, y + h - 5, M.GLASS);
    for (const q of [x + 5, x + w - 8]) for (let k = y - 1; k > y - 40 && !b.solid(q + 1, k); k--) b.rect(q, k, q + 3, k + 1, M.METAL);
    if (liq === M.LAVA) light(c, mid, y + h + 6, 70, EMBER, 0.25); if (liq === M.ACID) light(c, mid, y + h + 6, 54, ACIDG, 0.1);
    r.resv.pop(); return true;
  },
  /** racks of loose powder behind a timber front, one lantern too close */
  powderStore(c, r) {
    const { b, rng } = c, w = 48, x = span(c, r, w); if (x < 0) return false; const y = flatten(c, r, x - 2, x + w + 2, c.wall);
    b.rectAir(x, y - 4, x + 2, y, M.WOOD); b.rectAir(x + w - 2, y - 4, x + w, y, M.WOOD); b.rectAir(x + 2, y - 2, x + w - 2, y, M.GUNPOWDER); // open bin, knee-high
    b.heap(x + w / 2, y - 2, 6, M.GUNPOWDER);
    if (b.allAir(x + 6, y - 44, x + w - 6, y - 26)) { b.rect(x + 8, y - 30, x + w - 8, y - 28, M.WOOD); b.heap(x + w / 2, y - 30, 6, M.GUNPOWDER); }
    put(c, 'barrel_powder', x - 10, fl(r, x - 10)); if (rng.chance(0.6)) put(c, 'barrel_powder', x + w + 10, fl(r, x + w + 10));
    hang(c, 'lantern', x + (rng.chance(0.5) ? -4 : w + 4), r, 22); return true;
  },
  lavaLake(c, r) {
    const { b, rng } = c, [x, w] = spanUpTo(c, r, rng.int(60, 110), 40); if (x < 0) return false;
    const y = basin(c, r, x, w, 14, M.LAVA);
    for (let i = x + 20; i < x + w - 16; i += 30) { const t = rng.int(-6, 0); b.rect(i - 5, y + t, i + 5, y + 16, M.STONE); b.rect(i - 7, y + t, i + 7, y + t + 3, c.wall); }
    if (rng.chance(0.7)) for (let i = x + 4; i < x + w - 20; i += 38) ledge(c, i, y - 30 - rng.int(0, 3), 24, rng.chance(0.5) ? 'metal' : 'plank');
    for (let i = x + 16; i < x + w; i += 44) light(c, i, y - 4, 88, EMBER, 0.35); return true;
  },
  waterBasin(c, r) {
    const { b, rng } = c, [x, w] = spanUpTo(c, r, rng.int(60, 120), 38); if (x < 0) return false;
    const y = basin(c, r, x, w, 16, M.WATER);
    if (rng.chance(0.6)) { b.rect(x - 14, y, x, y + 3, M.METAL); b.rect(x + w, y, x + w + 14, y + 3, M.METAL); } // conductive kerb
    for (let i = x + 24; i < x + w - 20; i += 40) { b.rect(i, y - 2, i + 7, y + 17, c.wall); b.rect(i - 2, y - 2, i + 9, y, M.METAL); }
    light(c, x + w / 2, y - 22, 80, CYAN, 0.08); return true;
  },
  /** frozen lid over deep water: heavy or hot things go through */
  iceBridge(c, r) {
    const { b, rng } = c, [x, w] = spanUpTo(c, r, rng.int(50, 90), 36); if (x < 0) return false;
    const y = basin(c, r, x, w, 16, M.WATER); b.rect(x, y, x + w, y + 3, M.ICE);
    for (let k = 0; k < 5; k++) { const i = x + rng.int(2, w - 3), t = b.ceilAt(i, y - 34), L = rng.int(6, 14); if (y - t > 52) for (let j = 0; j < L; j++) b.rectAir(i - (L - j) / 5, t + j, i + (L - j) / 5 + 1, t + j + 1, M.ICE); }
    light(c, x + w / 2, y - 24, 76, 0xa8e4ff, 0.05); return true;
  },
  /** tonnes of sand resting on old boards */
  sandCeiling(c, r) {
    const { b, rng } = c, w = rng.int(34, 56), x = span(c, r, w, 20); if (x < 0) return false; r.resv.pop();
    let y = 0; for (let i = x; i < x + w; i++) y = Math.max(y, b.ceilAt(i, fl(r, i) - 34)); const f = fl(r, x + w / 2); if (f - y < 34) return false;
    let t = y - 22; while (t < y - 8 && !b.allSolid(x - 3, t - 3, x + w + 3, t + 1)) t++; if (y - t < 10) return false;
    b.rect(x - 3, t, x, y + 3, c.wall); b.rect(x + w, t, x + w + 3, y + 3, c.wall);
    for (let j = t; j < y; j++) for (let i = x; i < x + w; i++) b.set(i, j, hash01(i, j, 5) < 0.05 ? M.GRAIN : M.SAND);
    b.rect(x - 3, y, x + w + 3, y + 3, M.WOOD); for (let i = x + 8; i < x + w - 4; i += 14) b.rectAir(i, y + 3, i + 3, y + 6, M.WOOD);
    b.heap(x + w / 2, f, 7, M.SAND); return true;
  },
  gearWheel(c, r) {
    const { b, rng } = c, h = fl(r, (r.x0 + r.x1) / 2) - r.y0, R = clamp(Math.round(h * 0.24), 14, 34), x = span(c, r, R * 2 + 12, 22), rot = rng.range(0, TAU);
    if (x < 0) { const wx = rng.chance(0.5) ? r.x0 : r.x1; gear(b, wx, r.y0 + 14, 18, M.METAL, rot, false); return true; }
    r.resv.pop(); const cx = x + R + 6; let base = 9999; for (let i = cx - R - 6; i <= cx + R + 6; i++) base = Math.min(base, fl(r, i)); const cy = base - 30 - R; gear(b, cx, cy, R, M.METAL, rot);
    const t = b.ceilAt(cx, cy - R - 4); if (cy - R - t < 60) b.rectAir(cx - 2, t, cx + 2, cy - R, M.METAL);
    light(c, cx, cy + R + 12, 70, LAMP, 0.25); return true;
  },
  /** timber floors with hatches, books and candles */
  storeys(c, r) {
    const { b, rng } = c, f0 = Math.min(...r.fl); let s = rng.chance(0.5), any = false;
    for (let y = f0 - 32; y > r.y0 + 24; y -= 34, s = !s) {
      const hole = s ? r.x0 + rng.int(14, 26) : r.x1 - rng.int(44, 56);
      for (let x = r.x0 - 2; x < r.x1 + 2; x++) { if (hash01(x >> 3, y, c.seed) < 0.1) continue; const h = (x >= hole && x < hole + 30) || shut(r, x, x + 1); for (let k = 0; k < (h ? 2 : 3); k++) if (b.get(x, y + k) === M.AIR) b.set(x, y + k, h ? M.PLANK : M.WOOD); }
      for (let k = 0; k < 3; k++) { const x = r.x0 + rng.int(18, width(r) - 18); if (b.get(x, y) === M.WOOD && b.allAir(x - 8, y - 24, x + 8, y)) deco(c, rng.pick(['bookshelf', 'bookshelf', 'pot', 'statue']), x, y, rng.chance(0.5) ? 0.8 : -0.8); }
      any = true;
    }
    return any;
  },
  acidVat(c, r) {
    const { b, rng } = c, w = rng.int(26, 36), x = span(c, r, w); if (x < 0) return false; const y = basin(c, r, x, w, 12, M.ACID); light(c, x + w / 2, y - 6, 64, ACIDG, 0.12);
    const f = y, t = b.ceilAt(x + w / 2, f - 36); // stalactite bulb of glass that would drip, if only someone cracked it
    if (f - t > 56) { b.ellipse(x + w / 2, t + 7, 9, 8, (i, j, d) => { if (!b.solid(i, j)) b.set(i, j, d > 0.62 ? M.GLASS : M.ACID); }); b.rectAir(x + w / 2 - 4, t, x + w / 2 + 4, t + 3, M.METAL); }
    put(c, 'barrel_acid', x + w + 9, fl(r, x + w + 9)); return true;
  },
  /** plated floor under a film of water */
  metalFloor(c, r) {
    const [x, w] = spanUpTo(c, r, c.rng.int(50, 90), 30); if (x < 0) return false;
    basin(c, r, x, w, 6, M.WATER, M.METAL); light(c, x + w / 2, fl(r, x) - 26, 60, CYAN, 0.5); return true;
  },
  pipes(c, r) {
    const { b, rng } = c, y = r.y0 + rng.int(24, 30), liq = c.biome === 'kiln' ? M.GAS : M.WATER, a = r.x0 - 8, z = r.x1 + 8;
    for (let x = a; x < z; x++) { if (shut(r, x, x + 1) || (!b.solid(x, y - 2) && !b.solid(x, y + 5) && hash01(x >> 4, y, 3) < 0.12)) continue; const cap = x < a + 2 || x >= z - 2, win = x % 44 < 12; for (let k = 0; k < 6; k++) { const m = b.get(x, y + k); if (m !== M.AIR && !b.solid(x, y + k)) continue; b.set(x, y + k, k === 0 || k === 5 || cap ? (win && !cap ? M.GLASS : M.METAL) : liq); } if (x % 44 === 20) b.rectAir(x, y - 2, x + 4, y + 8, M.METAL); }
    // broken ends: cap each run
    for (let x = a; x < z; x++) for (let k = 1; k < 5; k++) if (b.get(x, y + k) === liq && (b.get(x - 1, y + k) === M.AIR || b.get(x + 1, y + k) === M.AIR)) for (let q = 1; q < 5; q++) b.set(x, y + q, M.METAL);
    return true;
  },
  /** hanging islands */
  islands(c, r) {
    const { b, rng } = c; let n = 0;
    for (let i = 0; i < 3 + width(r) / 90; i++) { const w = rng.int(28, 46), x = rng.int(r.x0 + 14, r.x1 - 14 - w), y = fl(r, x + w / 2) - rng.int(34, 37) - (i % 2) * 30; if (shut(r, x, x + w) || !roomUnder(r, x, x + w, y + 12) || !b.allAir(x - 3, y - 26, x + w + 3, y + 14)) continue;
      for (let k = 0; k < w; k++) { const u = (2 * k) / w - 1, d = 3 + (1 - u * u) * 7 + hash01(x + k, 3) * 2; for (let j = 0; j < d; j++) b.set(x + k, y + j, j < 1 && c.biome === 'drowned' ? M.MOSS : j > 3 && hash01(k >> 2, j >> 2, x) < 0.15 ? M.CRYSTAL : c.rock); }
      deco(c, 'roots', x + w / 2, y + 12); n++; }
    return n > 0;
  },
  crystals(c, r) {
    const { b, rng } = c; let n = 0;
    for (let t = 0; t < 20 && n < 2; t++) {
      const x = rng.int(r.x0 + 6, r.x1 - 6), up = rng.chance(0.65), f = fl(r, x), y = up ? b.ceilAt(x, f - 30) : f; if ([-14, -7, 0, 7, 14].some((o) => f - b.ceilAt(x + o, f - 20) < 60) || shut(r, x - 12, x + 12)) continue; if (!up && r.resv.some((q) => x > q[0] - 12 && x < q[1] + 12)) continue;
      if (!b.solid(x, up ? y - 1 : y)) continue;
      const base = up ? 1.57 : -1.57; for (let k = -2; k <= 2; k++) { const a = base + k * 0.36, L = rng.int(6, 15) - Math.abs(k) * 2; for (let d = -3; d < L; d += 0.5) { const w = Math.max(0.6, (1 - d / L) * 2.4); for (let q = -w; q <= w; q += 0.7) b.set(x + k * 2 + dcos(a) * d - dsin(a) * q, y + dsin(a) * d + dcos(a) * q, M.CRYSTAL); } }
      if (!c.lights.some((q) => Math.abs(q.x - x) < 60 && Math.abs(q.y - y) < 60)) light(c, x, y + (up ? 14 : -14), 74, GLOW, 0.06); n++;
    }
    return n > 0;
  },
  chandeliers(c, r) { let n = 0; for (let x = r.x0 + 34; x < r.x1 - 30; x += 74) if (!r.resv.some((q) => x > q[0] - 4 && x < q[1] + 4 && q[1] - q[0] > 40) && hang(c, 'chandelier', x, r, c.rng.int(18, 34))) n++; return n > 0; },
  dunes(c, r) { let n = 0; for (let i = 0; i < 3; i++) { const R = c.rng.int(10, 20), x = r.x0 + c.rng.int(24, Math.max(25, width(r) - 24)); if (r.resv.some((q) => x + R > q[0] && x - R < q[1])) continue; n += c.b.heap(x, fl(r, x), R >> 1, M.SAND); } deco(c, 'bones', r.x0 + width(r) / 2, fl(r, r.x0 + width(r) / 2)); return n > 0; },
};

/** Every floor promises at least these toys. */
export const QUOTA: Record<string, [string, number][]> = {
  amber: [['oilPool', 2], ['powderStore', 1], ['sandCeiling', 2], ['tank', 1]],
  drowned: [['waterBasin', 2], ['tank', 2], ['iceBridge', 1], ['acidVat', 1], ['metalFloor', 1]],
  kiln: [['lavaLake', 2], ['powderStore', 2], ['tank', 2], ['metalFloor', 1], ['oilPool', 1]],
};

/** Room recipes. `built` rooms get masonry, arches and stairs; the others are caves. */
export const ARCHES: Record<string, { biomes: string; w: number; built: boolean; feats: string[]; minor: string[] }> = {
  gallery: { biomes: 'amber drowned kiln', w: 5, built: true, feats: ['oilPool', 'chandeliers'], minor: ['tank', 'sandCeiling'] },
  library: { biomes: 'amber', w: 6, built: true, feats: ['storeys'], minor: ['chandeliers'] },
  dunes: { biomes: 'amber', w: 6, built: false, feats: ['sandCeiling', 'dunes'], minor: ['oilPool', 'crystals'] },
  oilworks: { biomes: 'amber kiln', w: 5, built: true, feats: ['tank', 'oilPool'], minor: ['pipes'] },
  gearhall: { biomes: 'amber drowned kiln', w: 6, built: true, feats: ['gearWheel'], minor: ['metalFloor', 'chandeliers'] },
  cavern: { biomes: 'amber drowned kiln', w: 6, built: false, feats: ['islands', 'crystals'], minor: ['sandCeiling', 'dunes'] },
  powder: { biomes: 'amber kiln', w: 4, built: true, feats: ['powderStore'], minor: ['chandeliers', 'tank'] },
  cistern: { biomes: 'drowned', w: 7, built: true, feats: ['tank', 'waterBasin'], minor: ['pipes'] },
  flooded: { biomes: 'drowned', w: 7, built: false, feats: ['waterBasin', 'islands'], minor: ['crystals'] },
  icehall: { biomes: 'drowned', w: 5, built: false, feats: ['iceBridge', 'crystals'], minor: ['tank'] },
  pumproom: { biomes: 'drowned kiln', w: 5, built: true, feats: ['pipes', 'metalFloor'], minor: ['gearWheel'] },
  acidlab: { biomes: 'drowned', w: 4, built: true, feats: ['acidVat', 'acidVat'], minor: ['pipes'] },
  lavahall: { biomes: 'kiln', w: 9, built: false, feats: ['lavaLake', 'islands'], minor: ['chandeliers'] },
  furnace: { biomes: 'kiln', w: 7, built: true, feats: ['tank', 'lavaLake'], minor: ['pipes'] },
};
