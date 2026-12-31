import type { IBatch, ShapeOpts } from '../core/types';
import { IS_SOLID, M } from '../core/materials';
import { WORLD_H, WORLD_W } from '../core/constants';
export const TAU = Math.PI * 2;
export function mix(a: number, b: number, t: number): number {
  t = t < 0 ? 0 : t > 1 ? 1 : t; const u = 1 - t;
  return (((a >> 16 & 255) * u + (b >> 16 & 255) * t) << 16) | (((a >> 8 & 255) * u + (b >> 8 & 255) * t) << 8) | ((a & 255) * u + (b & 255) * t);
}
export const shade = (c: number, k: number): number => (k <= 1 ? mix(0, c, k) : mix(c, 0xffffff, k - 1));
export const css = (c: number, a = 1): string => `rgba(${c >> 16 & 255},${c >> 8 & 255},${c & 255},${a})`;
export const rgb = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;
/** cheap smooth value noise, -1..1 */
export function noise1(t: number, seed = 0): number {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return hash(i, seed) * (1 - u) + hash(i + 1, seed) * u;
}
export function hash(i: number, s = 0): number { let h = Math.imul(i ^ 0x27d4eb2d, 0x9e3779b1) ^ Math.imul(s + 13, 0x85ebca6b); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 13; return (h >>> 0) / 2147483648 - 1; }
export const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

export interface GridLike { mat: Uint8Array }
export function matAt(g: GridLike, x: number, y: number): number {
  x |= 0; y |= 0; return x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H ? M.BEDROCK : g.mat[y * WORLD_W + x];
}
export const solidAt = (g: GridLike, x: number, y: number): boolean => IS_SOLID[matAt(g, x, y)] === 1;
export const walkAt = (g: GridLike, x: number, y: number): boolean => { const m = matAt(g, x, y); return IS_SOLID[m] === 1 || m === M.PLANK; };
/** y of the first standable surface scanning from y0 down to y1 (climbs out if it starts inside), or NaN */
export function groundY(g: GridLike, x: number, y0: number, y1: number): number {
  let y = Math.floor(y0);
  if (solidAt(g, x, y)) { for (let k = 0; k < 7; k++) { y--; if (!solidAt(g, x, y)) return y + 1; } return NaN; }
  for (; y <= y1; y++) if (walkAt(g, x, y)) return y;
  return NaN;
}
/** short ray; returns distance or -1 */
export function ray(g: GridLike, x: number, y: number, dx: number, dy: number, max: number): number {
  for (let d = 0; d <= max; d += 0.75) if (solidAt(g, x + dx * d, y + dy * d)) return d;
  return -1;
}

/** Local→world body transform: squash (about pivot), lean, facing. */
export class Xf {
  x = 0; y = 0; c = 1; s = 0; sx = 1; sy = 1; f = 1; rot = 0;
  set(x: number, y: number, rot: number, sx: number, sy: number, f: number): this {
    this.x = x; this.y = y; this.rot = rot; this.c = Math.cos(rot); this.s = Math.sin(rot); this.sx = sx; this.sy = sy; this.f = f; return this;
  }
  X(lx: number, ly: number): number { return this.x + (lx * this.f * this.sx) * this.c - ly * this.sy * this.s; }
  Y(lx: number, ly: number): number { return this.y + (lx * this.f * this.sx) * this.s + ly * this.sy * this.c; }
}
/** Tints everything a rig draws: hit flash, status colours, ghost mode. Rigs draw through this instead of the raw batch. */
export class Pen {
  b!: IBatch; flash = 0; tint = 0xffffff; tintK = 0; alpha = 1; layer = 5; add = 0; ghost = 0;
  begin(b: IBatch, layer: number): this { this.b = b; this.layer = layer; this.flash = 0; this.tintK = 0; this.alpha = 1; this.add = 0; this.ghost = 0; return this; }
  private o(c: number, glow: number, metal: number, flat: boolean, lay: number): ShapeOpts {
    if (this.ghost) return { color: mix(c, this.ghost, 0.85), alpha: this.alpha, glow: 0.55 + glow * 0.4, layer: this.layer + lay, flat: true };
    return { color: this.tintK ? mix(c, this.tint, this.tintK) : c, alpha: this.alpha, flash: this.flash, glow: glow + this.add, metal, flat, layer: this.layer + lay };
  }
  cap(x1: number, y1: number, r1: number, x2: number, y2: number, r2: number, c: number, glow = 0, metal = 0, lay = 0): void { this.b.capsule(x1, y1, r1, x2, y2, r2, this.o(c, glow, metal, false, lay)); }
  dot(x: number, y: number, r: number, c: number, glow = 0, metal = 0, lay = 0): void { this.b.circle(x, y, r, this.o(c, glow, metal, false, lay)); }
  disc(x: number, y: number, r: number, c: number, glow = 0, lay = 0): void { this.b.circle(x, y, r, this.o(c, glow, 0, true, lay)); }
  box(x: number, y: number, w: number, h: number, rot: number, round: number, c: number, glow = 0, metal = 0, lay = 0): void { this.b.box(x, y, w, h, rot, round, this.o(c, glow, metal, false, lay)); }
  tri(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, c: number, glow = 0, lay = 0): void { this.b.tri(x1, y1, x2, y2, x3, y3, this.o(c, glow, 0, false, lay)); }
  quad(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number, c: number, glow = 0, lay = 0): void {
    this.tri(x1, y1, x2, y2, x3, y3, c, glow, lay); this.tri(x1, y1, x3, y3, x4, y4, c, glow, lay);
  }
  sprite(id: string, x: number, y: number, rot = 0, sx = 1, sy = 1, tint = 0xffffff, glow = 1, lay = 0): void {
    if (this.ghost) tint = mix(tint, this.ghost, 0.85); else if (this.tintK) tint = mix(tint, this.tint, this.tintK);
    this.b.sprite(id, x, y, { rot, sx, sy, tint, glow: this.ghost ? 0.8 : glow + this.add, flash: this.flash, alpha: this.alpha, layer: this.layer + lay });
  }
  glow(x: number, y: number, r: number, c: number, i: number): void { this.b.glow(x, y, r, this.ghost ? this.ghost : c, i * this.alpha); }
}
/** draw cloth strip shaded by fold direction */
export function drawCloth(p: Pen, v: { x: Float32Array; y: Float32Array }, cols: number, rows: number, color: number, hem: number, lay = 0): void {
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
    const w = Math.hypot(v.x[b] - v.x[a], v.y[b] - v.y[a]) + Math.hypot(v.x[e] - v.x[d], v.y[e] - v.y[d]);
    const k = 0.72 + Math.min(0.4, w * 0.045) + (c % 2 ? -0.09 : 0.05);
    const col = r === rows - 2 ? hem : shade(color, k);
    p.quad(v.x[a], v.y[a], v.x[b], v.y[b], v.x[e], v.y[e], v.x[d], v.y[d], col, 0, lay);
  }
}
