import { WORLD_H as H_, WORLD_W as W_ } from '../../core/constants';
import { hash01 } from '../../core/dmath';
import { IS_LIQUID as IS_LIQUID_, IS_POWDER as IS_POWDER_, IS_SOLID as IS_SOLID_, M as M_ } from '../../core/materials';
// module-local aliases keep the per-cell loops off live import bindings
const H = H_, W = W_, IS_LIQUID = IS_LIQUID_, IS_POWDER = IS_POWDER_, IS_SOLID = IS_SOLID_, M = M_;

export const BORDER = 6;

/** Value noise on a precomputed lattice: cheap enough to sample for every cell of the world. 0..1 */
export class Noise {
  private l: Float32Array; private nx: number;
  constructor(seed: number, private sx: number, private sy = sx) {
    this.nx = Math.ceil(W / sx) + 3; const ny = Math.ceil(H / sy) + 3;
    this.l = new Float32Array(this.nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < this.nx; i++) this.l[j * this.nx + i] = hash01(i, j, seed);
  }
  at(x: number, y: number): number {
    const fx = x / this.sx, fy = y / this.sy, ix = Math.floor(fx), iy = Math.floor(fy);
    let u = fx - ix, v = fy - iy; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const i = iy * this.nx + ix, l = this.l, a = l[i], b = l[i + 1], c = l[i + this.nx], d = l[i + this.nx + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
}

/** Material canvas. Writes to the bedrock border are ignored, so painters never need clipping. */
export class Buf {
  mat = new Uint8Array(W * H);
  constructor() { this.mat.fill(M.BEDROCK); }
  in(x: number, y: number): boolean { return x >= BORDER && y >= BORDER && x < W - BORDER && y < H - BORDER; }
  get(x: number, y: number): number { return x < 0 || y < 0 || x >= W || y >= H ? M.BEDROCK : this.mat[y * W + x]; }
  set(x: number, y: number, m: number): void { x = Math.floor(x); y = Math.floor(y); if (this.in(x, y)) this.mat[y * W + x] = m; }
  solid(x: number, y: number): boolean { return IS_SOLID[this.get(x, y)] === 1; }
  /** [x0,x1) × [y0,y1) */
  rect(x0: number, y0: number, x1: number, y1: number, m: number): void {
    x0 = Math.max(BORDER, Math.floor(x0)); y0 = Math.max(BORDER, Math.floor(y0)); x1 = Math.min(W - BORDER, Math.floor(x1)); y1 = Math.min(H - BORDER, Math.floor(y1));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.mat[y * W + x] = m;
  }
  /** like rect, but only into empty space */
  rectAir(x0: number, y0: number, x1: number, y1: number, m: number): void {
    for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) if (this.get(x, y) === M.AIR) this.set(x, y, m);
  }
  /** like rect, but only replaces solids: thickens or relines walls without closing rooms */
  rectWall(x0: number, y0: number, x1: number, y1: number, m: number): void {
    for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) if (this.solid(x, y)) this.set(x, y, m);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, f: (x: number, y: number, d: number) => void): void {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const u = (x - cx) / rx, v = (y - cy) / ry, d = u * u + v * v; if (d <= 1) f(x, y, d);
    }
  }
  /** first supporting row (solid or plank) at or below y */
  floorAt(x: number, y: number): number {
    x = Math.floor(x); y = Math.floor(y);
    while (y < H) { const m = this.get(x, y); if (IS_SOLID[m] || m === M.PLANK) return y; y++; }
    return H;
  }
  /** first solid-or-liquid row at or below y, ignoring planks */
  groundAt(x: number, y: number): number {
    x = Math.floor(x); y = Math.floor(y);
    while (y < H) { const m = this.get(x, y); if (IS_SOLID[m] || IS_LIQUID[m]) return y; y++; }
    return H;
  }
  /** last free row below the ceiling above y */
  ceilAt(x: number, y: number): number {
    x = Math.floor(x); y = Math.floor(y);
    while (y > 0 && !this.solid(x, y - 1)) y--;
    return y;
  }
  /** true when no cell of the rect is `open` (air, liquid, gas, plank) */
  allSolid(x0: number, y0: number, x1: number, y1: number): boolean {
    for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) if (!this.solid(x, y)) return false;
    return true;
  }
  allAir(x0: number, y0: number, x1: number, y1: number): boolean {
    for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) if (this.get(x, y) !== M.AIR) return false;
    return true;
  }
  /** Powder pile that is at rest from tick 0: a cell is only laid when the three cells below it hold it up. Returns cells laid. */
  heap(cx: number, fy: number, r: number, m: number, max = 9999, mix = 0, mixP = 0): number {
    let n = 0; cx = Math.floor(cx);
    const holds = (x: number, y: number): boolean => { const k = this.get(x, y); return IS_SOLID[k] === 1 || IS_POWDER[k] === 1; };
    for (let y = fy + 4; y > fy - r; y--) for (let x = cx - r; x <= cx + r; x++) {
      if (n >= max) return n;
      if (Math.abs(x - cx) > r - (fy - y) - 1) continue;
      if (this.get(x, y) !== M.AIR || !holds(x, y + 1) || !holds(x - 1, y + 1) || !holds(x + 1, y + 1)) continue;
      if (IS_LIQUID[this.get(x - 1, y)] || IS_LIQUID[this.get(x + 1, y)]) continue;
      this.set(x, y, mixP > 0 && hash01(x, y, 91) < mixP ? mix : m); n++;
    }
    return n;
  }
  count(m: number): number { let n = 0; for (let i = 0; i < this.mat.length; i++) if (this.mat[i] === m) n++; return n; }
}

/** Loose powders inside walls must be boxed in, or the level would start to trickle on tick 0. */
export function settlePowders(b: Buf): void {
  const g = b.mat;
  const open = (m: number): boolean => m === M.AIR || m === M.PLANK || m === M.GAS || IS_LIQUID[m] === 1;
  for (let y = H - BORDER - 1; y >= BORDER; y--) for (let x = BORDER; x < W - BORDER; x++) {
    const i = y * W + x, m = g[i]; if (!IS_POWDER[m]) continue;
    if (open(g[i + W]) || open(g[i + W - 1]) || open(g[i + W + 1]) || IS_LIQUID[g[i - 1]] || IS_LIQUID[g[i + 1]] || IS_LIQUID[g[i - W]])
      g[i] = m === M.GRAIN ? M.STONE : m === M.GUNPOWDER ? M.COAL : M.DIRT;
  }
}

const BURNS = new Uint8Array(256); for (const m of [M.WOOD, M.PLANK, M.COAL, M.GUNPOWDER, M.MOSS, M.OIL, M.GAS, M.ICE, M.WATER]) BURNS[m] = 1;
/** Every liquid cell gets a floor and walls; lava and acid get walls they cannot eat. Nothing flows until a player breaks something. */
export function sealLiquids(b: Buf, wall: number): void {
  const g = b.mat;
  for (let y = H - BORDER - 1; y >= BORDER; y--) for (let x = BORDER; x < W - BORDER; x++) {
    const i = y * W + x, m = g[i];
    if (m === M.GAS) { for (const j of [i - 1, i + 1, i - W, i + W]) if (g[j] === M.AIR || g[j] === M.PLANK) { g[i] = M.STONE; break; } continue; }
    if (!IS_LIQUID[m]) continue;
    const fix = m === M.ACID ? M.GLASS : wall;
    for (const j of [i - 1, i + 1, i + W, i + W - 1, i + W + 1]) {
      const n = g[j]; if (n === m || n === M.BEDROCK) continue;
      if (n === M.AIR || n === M.PLANK || n === M.GAS || IS_POWDER[n] || IS_LIQUID[n]) g[j] = fix;
      else if (m === M.LAVA && BURNS[n]) g[j] = wall;
      else if (m === M.ACID && n !== M.GLASS) g[j] = M.GLASS;
    }
    const up = g[i - W]; if (m === M.LAVA && BURNS[up]) g[i - W] = M.AIR;
    else if (m === M.ACID && up !== M.AIR && up !== M.ACID && up !== M.BEDROCK) g[i - W] = M.GLASS;
    else if (up !== m && IS_LIQUID[up]) g[i - W] = fix;
  }
}
