import { WORLD_H as H_, WORLD_W as W_ } from '../../core/constants';
import { clamp, dcos, dsin, hash01, lerp, PI, TAU } from '../../core/dmath';
import { IS_SOLID as IS_SOLID_, M as M_ } from '../../core/materials';
import type { Rng } from '../../core/rng';
import type { BiomeId, LevelInfo, PropSpec, SpawnSpec } from '../../core/types';
import { BORDER, Buf, Noise } from './buf';
import { CH, OY, type Layout, type Link, type Room } from './layout';
// module-local aliases keep the per-cell loops off live import bindings
const H = H_, W = W_, IS_SOLID = IS_SOLID_, M = M_;

export interface Ctx {
  b: Buf; rng: Rng; seed: number; biome: BiomeId; floor: number; loop: number; lay: Layout;
  lights: LevelInfo['lights']; decor: LevelInfo['decor']; props: PropSpec[]; enemies: SpawnSpec[];
  /** masonry of this biome */ wall: number; /** native rock */ rock: number;
}
export const smooth = (t: number): number => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/** Strata, soil lenses and buried masonry. */
export function fillBase(c: Ctx): void {
  const { STONE, DIRT, COAL, BRICK } = M, amber = c.biome === 'amber', drowned = c.biome === 'drowned', B = BORDER, w1 = W - B, h1 = H - B; // locals: this loop is hot
  const g = c.b.mat, warp = new Noise(c.seed + 1, 70, 40), big = new Noise(c.seed + 2, 46, 30), fine = new Noise(c.seed + 3, 9, 5);
  for (let y = B; y < h1; y++) for (let x = B; x < w1; x++) {
    const w = warp.at(x, y), n = big.at(x, y), f = fine.at(x, y); let v = (y + w * 60 + f * 5) / 34; v -= Math.floor(v);
    let m: number;
    if (amber) m = v < 0.2 || n > 0.8 ? STONE : DIRT;
    else if (drowned) m = n < 0.27 || (v > 0.86 && f > 0.4) ? DIRT : STONE;
    else m = v < 0.13 ? DIRT : v > 0.8 && f > 0.55 ? COAL : STONE;
    if (n > 0.74 && w > 0.42 && !amber) m = (y % 12 < 1 || (x + (((y / 12) | 0) % 2) * 9) % 18 < 1) ? STONE : BRICK; // swallowed walls with real courses
    g[y * 1024 + x] = m;
  }
}

/** Heightfield room: a floor profile and a ceiling profile. Always walkable, never a rectangle. */
export function carveRoom(c: Ctx, r: Room): void {
  const { b, rng } = c, w = r.x1 - r.x0, h = r.y1 - r.y0, s = c.seed + r.id * 131;
  const lo = new Noise(s, 34, 9), hi = new Noise(s + 1, 7, 9), side = new Noise(s + 2, 9, 11);
  r.fl = new Int16Array(w); r.ce = new Int16Array(w);
  const bay = rng.pick([38, 46, 56]), bays = Math.max(1, Math.round(w / bay)), kind = r.arch;
  const step1 = rng.int(Math.floor(w * 0.25), Math.floor(w * 0.45)), step2 = rng.int(Math.floor(w * 0.55), Math.floor(w * 0.8));
  const s1 = rng.pick([-10, -6, 0, 6, 10]), s2 = rng.pick([-10, -6, 0, 6, 10]);
  const roof = rng.int(0, 3); // vaults, one great span, corbelled steps, or a broken barrel
  for (let i = 0; i < w; i++) {
    const u = (2 * i) / (w - 1) - 1, au = Math.abs(u), n = lo.at(i, 0), f = hi.at(i, 0); let ce: number, fl: number;
    if (r.role === 'arena') {
      const arch = 1 - Math.sqrt(Math.max(0, 1 - u * u * 0.98));
      ce = r.y0 + arch * (c.biome === 'kiln' ? 60 : 84) + (c.biome === 'kiln' ? 0 : n * 16 + f * 4);
      fl = r.y1 - (c.biome === 'drowned' ? n * 10 : 0) - (au > 0.9 ? smooth((au - 0.9) * 10) * 10 : 0);
    } else if (r.built) {
      fl = r.y1 - 10;
      fl += s1 * clamp(Math.ceil((i - step1) / 4) / 3, 0, 1) + s2 * clamp(Math.ceil((i - step2) / 4) / 3, 0, 1); // stair flights
      if (kind === 'gearhall') ce = r.y0 + (1 - Math.sqrt(Math.max(0, 1 - u * u * 0.97))) * h * 0.55;
      else if (r.gh > 1 || kind === 'library') { const t = 1 - au; ce = r.y0 + clamp(26 - t * 70, 0, 26); }
      else if (roof === 1) ce = r.y0 + (1 - Math.sqrt(1 - u * u * 0.94)) * 40;
      else if (roof === 2) { const t = Math.abs(au - 0.45); ce = r.y0 + 24 - Math.min(24, Math.floor((0.55 - t) * 11) * 6); }
      else { const p = (i / w) * bays, q = 2 * (p - Math.floor(p)) - 1, a = 1 - Math.sqrt(Math.max(0, 1 - q * q)); ce = r.y0 + a * 24; if (Math.abs(q) > 0.86) ce += 7; }
      const ruin = hash01(Math.floor(i / 26), r.id, c.seed); if (ruin < 0.22) ce -= n * 10 + f * 4 - 4;
    } else {
      ce = r.y0 + au * au * au * h * (r.gh > 1 ? 0.25 : 0.42) + n * 22 + f * 5 - 6;
      const terr = lo.at(i * 0.7, 60) * 30; fl = r.y1 - Math.round(lerp(Math.floor(terr / 7) * 7, terr, 0.35)) + (f > 0.8 ? 1 : 0);
    }
    ce = clamp(ce, r.y0 - 4, fl - 32);
    r.ce[i] = Math.round(ce); r.fl[i] = Math.round(fl);
  }
  // masonry shell with bites taken out of it
  if (r.built) for (let x = r.x0 - 5; x < r.x1 + 5; x++) {
    const i = clamp(x - r.x0, 0, w - 1), er = lo.at(x - r.x0 + 40, 120) > 0.72 ? 0 : 1; if (!er) continue;
    for (let y = r.ce[i] - 5; y < r.fl[i] + 6; y++) if (b.solid(x, y)) b.set(x, y, y >= r.fl[i] && y < r.fl[i] + 2 && c.biome === 'kiln' ? M.METAL : c.wall);
  }
  const amp = r.built ? 0 : r.role === 'arena' ? 12 : 15;
  for (let i = 0; i < w; i++) for (let y = r.ce[i]; y < r.fl[i]; y++) {
    if (amp && (i < side.at(0, y) * amp || w - 1 - i < side.at(60, y) * amp)) continue;
    b.set(r.x0 + i, y, M.AIR);
  }
}

/** Foot height at which a door on grid row `row` meets room r near column x */
export function doorY(r: Room, row: number, x: number): number {
  return row === r.gy + r.gh - 1 ? r.fl[clamp(x - r.x0, 0, r.fl.length - 1)] : OY + (row + 1) * CH - 26;
}

/** Plank ladder: rungs alternate left and right so a base jump always reaches the next one. */
export function ladder(b: Buf, x: number, y0: number, y1: number, half = 11, off = 9): void {
  let s = 1; for (let y = y0; y < y1 - 14; y += 28, s = -s) for (let i = x + s * off - half; i < x + s * off + half; i++) for (let k = 0; k < 2; k++) if (b.get(i, y + k) === M.AIR) b.set(i, y + k, M.PLANK);
}

export function carveLink(c: Ctx, l: Link): void {
  const { b, rng } = c, { a, b: z } = l, n = new Noise(c.seed + a.id * 77 + z.id * 991, 11, 11);
  if (l.dir === 'h') {
    const xa = a.x1 - 20, xb = z.x0 + 20, ya = doorY(a, l.at, xa), yb = doorY(z, l.at, xb), built = a.built && z.built;
    for (let x = xa; x <= xb; x++) {
      const t = smooth((x - xa - 14) / (xb - xa - 28)), f = Math.round(lerp(ya, yb, t)), top = f - 30 - Math.round(built ? 0 : n.at(x, 0) * 10);
      if (built) for (let y = top - 4; y < f + 5; y++) if (b.solid(x, y)) b.set(x, y, c.wall);
      for (let y = top; y < f; y++) b.set(x, y, M.AIR);
      for (let y = f; y < f + 4; y++) if (b.get(x, y) === M.AIR && x > a.x1 - 14 && x < z.x0 + 14) b.set(x, y, c.wall);
    }
    // pit-prop frames
    if (!built) for (let x = a.x1 - 4; x < z.x0 + 6; x += 17) { const f = b.floorAt(x, lerp(ya, yb, 0.5) - 14), t = b.ceilAt(x, f - 4); for (let i = x - 5; i < x + 6; i++) for (let y = t; y < t + 3; y++) if (b.get(i, y) === M.AIR && f - t > 27) b.set(i, y, M.WOOD); }
    for (const [r, x, y] of [[a, xa, ya], [z, xb, yb]] as [Room, number, number][]) {
      r.resv.push([x - 8, x + 8]);
      if (l.at !== r.gy + r.gh - 1) { // door high in the wall: balcony and a way down
        const d = r === a ? -1 : 1; for (let i = 0; i < 22; i++) for (let k = 0; k < 4; k++) { const xx = x + d * (i - 6); if (b.get(xx, y + k) === M.AIR) b.set(xx, y + k, k < 2 || i % 9 < 2 ? c.wall : M.AIR); }
        const lx = x + d * 24; ladder(b, lx, y, r.fl[clamp(lx - r.x0, 0, r.fl.length - 1)]); r.resv.push([lx - 24, lx + 24]); r.shafts.push([lx - 21, lx + 21]);
      }
    }
  } else {
    const x0 = Math.max(a.x0 + (l.at - a.gx) * 168 * (a.gw > 1 ? 1 : 0), z.x0, a.x0) + 34, x1 = Math.min(a.x1, z.x1, a.x0 + (l.at - a.gx + 1) * 168) - 34;
    let x = Math.floor((x0 + x1) / 2); for (let i = 0; i < 24; i++) { const t = rng.int(Math.min(x0, x1), Math.max(x0, x1)); if (![...a.resv, ...z.resv].some((q) => t + 22 > q[0] && t - 22 < q[1])) { x = t; break; } }
    l.x = x; const ya = doorY(a, a.gy + a.gh - 1, x), yb = z.ce[clamp(x - z.x0, 0, z.ce.length - 1)] + 6, fl = z.fl[clamp(x - z.x0, 0, z.fl.length - 1)];
    b.rect(x - 24, ya - 30, x + 24, ya, M.AIR); b.rectAir(x - 24, ya, x + 24, ya + 4, c.wall);
    for (let y = ya; y < yb; y++) { const e = Math.round(n.at(0, y) * 5), f = Math.round(n.at(40, y) * 5); for (let i = x - 19; i < x + 19; i++) if (b.solid(i, y)) b.set(i, y, c.wall); b.rect(x - 11 - e, y, x + 11 + f, y + 1, M.AIR); }
    b.rectAir(x - 17, ya, x + 17, ya + 2, M.PLANK); ladder(b, x, ya + 26, fl, 9, 6);
    for (const r of [a, z]) r.resv.push([x - 22, x + 22]); z.shafts.push([x - 20, x + 20]);
  }
}

/** Water, wind and age: gnaw natural walls and ceilings (never floors), then smooth. */
export function erode(c: Ctx): void {
  const { STONE, DIRT, COAL, AIR, PLANK } = M, S = W, g = c.b.mat, n = new Noise(c.seed + 9, 8, 7), y1 = H - BORDER - 4, x0 = BORDER + 4, x1 = W - BORDER - 4;
  // only rock that touches air can go, and air only grows by one cell per pass: after the first sweep, look around the last bites
  let edge: number[] = [];
  for (let y = x0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * S + x; if (g[i] !== AIR && (g[i - 1] === AIR || g[i + 1] === AIR || g[i + S] === AIR)) edge.push(i); }
  for (let it = 0; it < 4; it++) {
    const hit: number[] = [], next: number[] = [];
    for (const i of edge) { const m = g[i], up = g[i - S]; if ((m === STONE || m === DIRT || m === COAL) && up !== AIR && up !== PLANK && n.at(i % S, Math.floor(i / S)) > 0.6) hit.push(i); }
    for (const i of hit) g[i] = AIR;
    for (const i of hit) for (const j of [i - 1, i + 1, i - S]) { const x = j % S, y = Math.floor(j / S); if (g[j] !== AIR && x >= x0 && x < x1 && y >= x0 && y < y1) next.push(j); }
    edge = edge.concat(next);
  }
  for (const i of edge) { const m = g[i]; if ((m === STONE || m === DIRT || m === COAL) && (g[i - 1] === AIR ? 1 : 0) + (g[i + 1] === AIR ? 1 : 0) + (g[i - S] === AIR ? 1 : 0) + (g[i + S] === AIR ? 1 : 0) >= 3) g[i] = AIR; }
}

/** Remove crumbs that erosion left hanging in mid-air. */
export function dropCrumbs(c: Ctx, max = 60): void {
  const g = c.b.mat, seen = new Uint8Array(W * H), q = new Int32Array(max * 4 + 8);
  for (let s = W; s < W * H - W; s++) {
    if (seen[s] || g[s] === M.AIR || g[s - W] !== M.AIR) continue; // every crumb has a cell with air above
    let n = 0, top = 0, big = false; q[top++] = s; seen[s] = 1;
    while (n < top) { const i = q[n++]; if (n > max) { big = true; break; } for (const j of [i - 1, i + 1, i - W, i + W]) if (g[j] !== M.AIR && !seen[j]) { seen[j] = 1; q[top++] = j; } else if (g[j] !== M.AIR && seen[j] === 2) big = true; if (big) break; }
    for (let k = 0; k < top; k++) { if (big) seen[q[k]] = 2; else if (g[q[k]] !== M.PLANK) g[q[k]] = M.AIR; }
  }
}

/** Seams of ore: random walks that only ever replace buried native rock. Returns cells laid. */
export function vein(c: Ctx, x: number, y: number, len: number, r: number, m: number, max = 1e9): number {
  const { b, rng } = c; let a = rng.range(0, TAU), n = 0;
  const lone = m === M.SAND || m === M.GUNPOWDER || m === M.GRAIN;
  for (let i = 0; i < len; i++) {
    const rr = r * (0.6 + 0.6 * rng.next());
    for (let yy = Math.floor(y - rr); yy <= y + rr; yy++) for (let xx = Math.floor(x - rr); xx <= x + rr; xx++) {
      if ((xx - x) * (xx - x) + (yy - y) * (yy - y) > rr * rr) continue; const k = b.get(xx, yy);
      if (k !== M.STONE && k !== M.DIRT) continue;
      if (lone && !(b.solid(xx - 1, yy) && b.solid(xx + 1, yy) && b.solid(xx, yy + 1) && b.solid(xx - 1, yy + 1) && b.solid(xx + 1, yy + 1) && b.solid(xx, yy - 1)) && !(m === M.GRAIN && buried(b, xx, yy))) continue;
      if (n >= max) return n; b.set(xx, yy, m); n++;
    }
    a += rng.range(-0.6, 0.6); x += dcos(a) * r * 1.3; y += dsin(a) * r * 0.8;
  }
  return n;
}
/** all 8 neighbours are solid or grain */
function buried(b: Buf, x: number, y: number): boolean {
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const m = b.get(x + i, y + j); if (!IS_SOLID[m] && m !== M.GRAIN) return false; }
  return true;
}

/** Toothed wheel. mode 'embed' only draws over rock and air; holes between spokes keep what was there unless hollow. */
export function gear(b: Buf, cx: number, cy: number, r: number, m: number, rot = 0, hollow = true): void {
  const teeth = Math.max(8, Math.round(r / 2.2)), inner = r * 0.68, hub = Math.max(2.5, r * 0.22);
  for (let y = Math.floor(cy - r - 4); y <= cy + r + 4; y++) for (let x = Math.floor(cx - r - 4); x <= cx + r + 4; x++) {
    const dx = x - cx, dy = y - cy, d = Math.sqrt(dx * dx + dy * dy); if (d > r + 3.5) continue;
    let on = d <= r;
    if (d > r) { for (let k = 0; k < teeth && !on; k++) { const a = rot + (k / teeth) * TAU, px = dcos(a), py = dsin(a); on = dx * px + dy * py > 0 && Math.abs(dx * py - dy * px) < Math.max(1.4, (r * PI) / teeth / 2.1); } if (!on) continue; }
    if (d < inner && d > hub) { let sp = false; for (let k = 0; k < 3 && !sp; k++) { const a = rot + (k / 3) * PI; sp = Math.abs(dx * dsin(a) - dy * dcos(a)) < Math.max(1.2, r * 0.07); } if (!sp) { if (hollow) b.set(x, y, M.AIR); continue; } }
    if (d < hub * 0.4) { if (hollow) b.set(x, y, M.AIR); continue; }
    b.set(x, y, m);
  }
}
