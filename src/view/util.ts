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

/** Tints everything a rig draws: hit flash, status colours, ghost mode. Rigs draw through this instead of the raw batch, and it offers paths (bezier.ts) and prop sprites only: no circles, boxes or capsules for figures. */
export class Pen {
  b!: IBatch; flash = 0; tint = 0xffffff; tintK = 0; alpha = 1; layer = 5; add = 0; ghost = 0;
  begin(b: IBatch, layer: number): this { this.b = b; this.layer = layer; this.flash = 0; this.tintK = 0; this.alpha = 1; this.add = 0; this.ghost = 0; return this; }
  private o(c: number, glow: number, metal: number, flat: boolean, lay: number): ShapeOpts {
    if (this.ghost) return { color: mix(c, this.ghost, 0.85), alpha: this.alpha, glow: 0.55 + glow * 0.4, layer: this.layer + lay, flat: true };
    return { color: this.tintK ? mix(c, this.tint, this.tintK) : c, alpha: this.alpha, flash: this.flash, glow: glow + this.add, metal, flat, layer: this.layer + lay };
  }
  /** filled closed cubic path (see bezier.ts); n numbers of k are used */
  path(k: ArrayLike<number>, n: number, c: number, glow = 0, metal = 0, round = 1, lay = 0): void { this.b.path(k, this.o(c, glow, metal, false, lay), n, round); }
  sprite(id: string, x: number, y: number, rot = 0, sx = 1, sy = 1, tint = 0xffffff, glow = 1, lay = 0): void {
    if (this.ghost) tint = mix(tint, this.ghost, 0.85); else if (this.tintK) tint = mix(tint, this.tint, this.tintK);
    this.b.sprite(id, x, y, { rot, sx, sy, tint, glow: this.ghost ? 0.8 : glow + this.add, flash: this.flash, alpha: this.alpha, layer: this.layer + lay });
  }
  glow(x: number, y: number, r: number, c: number, i: number): void { this.b.glow(x, y, r, this.ghost ? this.ghost : c, i * this.alpha); }
}
