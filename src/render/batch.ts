import type { IBatch, ShapeOpts, SpriteOpts } from '../core/types';
import type { AtlasEntry } from './atlas';

/** words per instance: a0(4f) a1(4f) rot(f) type(f) color(4ub) params(4ub) */
export const INST_WORDS = 12;
export const INST_BYTES = INST_WORDS * 4;
const LAYERS = 41; // 0..10 in quarter steps
export const T_SPRITE = 0, T_CAPSULE = 1, T_BOX = 2, T_TRI = 3, T_GLOW = 4, T_LINE = 5;
const EMPTY: SpriteOpts = {};

class Stream {
  cap = 1024; n = 0;
  buf = new ArrayBuffer(this.cap * INST_BYTES);
  f = new Float32Array(this.buf); u = new Uint32Array(this.buf);
  layer = new Uint8Array(this.cap);
  next(): number {
    if (this.n >= this.cap) {
      const old = this.u, ol = this.layer;
      this.cap *= 2; this.buf = new ArrayBuffer(this.cap * INST_BYTES);
      this.f = new Float32Array(this.buf); this.u = new Uint32Array(this.buf); this.u.set(old);
      this.layer = new Uint8Array(this.cap); this.layer.set(ol);
    }
    return this.n++ * INST_WORDS;
  }
}
const u8 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0);
/** 0xRRGGBB + alpha → little-endian RGBA8 */
const pack = (c: number, a: number): number => (((c >> 16) & 255) | (c & 0xff00) | ((c & 255) << 16) | (u8(a) << 24)) >>> 0;

/** Collects one frame of draw commands; Renderer sorts by layer (stable) and uploads once. */
export class Batch implements IBatch {
  readonly main = new Stream();
  readonly add = new Stream();
  private sorted = new Uint32Array(0);
  private counts = new Uint32Array(LAYERS + 1);
  private missing = new Set<string>();
  constructor(private sprites: Map<string, AtlasEntry>) {}
  setSprites(m: Map<string, AtlasEntry>): void { this.sprites = m; }
  clear(): void { this.main.n = 0; this.add.n = 0; }

  private put(type: number, a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, rot: number,
    color: number, alpha: number, flash: number, glow: number, metal: number, flat: number, layer: number): void {
    const s = this.main, o = s.next(), F = s.f;
    F[o] = a; F[o + 1] = b; F[o + 2] = c; F[o + 3] = d; F[o + 4] = e; F[o + 5] = f; F[o + 6] = g; F[o + 7] = h;
    F[o + 8] = rot; F[o + 9] = type;
    s.u[o + 10] = pack(color, alpha);
    s.u[o + 11] = (u8(flash) | (u8(glow * 0.5) << 8) | (u8(metal) << 16) | (u8(flat) << 24)) >>> 0;
    s.layer[s.n - 1] = layer <= 0 ? 0 : layer >= 10 ? 40 : (layer * 4 + 0.5) | 0;
  }
  sprite(id: string, x: number, y: number, o: SpriteOpts = EMPTY): void {
    const e = this.sprites.get(id);
    if (!e) { if (!this.missing.has(id)) { this.missing.add(id); console.warn('render: unknown sprite', id); } return; }
    const a = o.alpha ?? 1; if (a <= 0.003) return;
    this.put(T_SPRITE, x, y, e.w * 0.5 * (o.sx ?? 1), e.h * 0.5 * (o.sy ?? 1), e.u0, e.v0, e.u1, e.v1, o.rot ?? 0,
      o.tint ?? 0xffffff, a, o.flash ?? 0, o.glow ?? 1, 0, 0, o.layer ?? 5);
  }
  capsule(x1: number, y1: number, r1: number, x2: number, y2: number, r2: number, o: ShapeOpts): void {
    const a = o.alpha ?? 1; if (a <= 0.003) return;
    this.put(T_CAPSULE, x1, y1, x2, y2, r1, r2, 0, 0, 0, o.color, a, o.flash ?? 0, o.glow ?? 0, o.metal ?? 0, o.flat ? 1 : 0, o.layer ?? 5);
  }
  circle(x: number, y: number, r: number, o: ShapeOpts): void { this.capsule(x, y, r, x, y, r, o); }
  box(x: number, y: number, w: number, h: number, rot: number, round: number, o: ShapeOpts): void {
    const a = o.alpha ?? 1; if (a <= 0.003) return;
    this.put(T_BOX, x, y, Math.abs(w) * 0.5, Math.abs(h) * 0.5, round, 0, 0, 0, rot, o.color, a, o.flash ?? 0, o.glow ?? 0, o.metal ?? 0, o.flat ? 1 : 0, o.layer ?? 5);
  }
  tri(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, o: ShapeOpts): void {
    const a = o.alpha ?? 1; if (a <= 0.003) return;
    this.put(T_TRI, x1, y1, x2, y2, x3, y3, 0, 0, 0, o.color, a, o.flash ?? 0, o.glow ?? 0, o.metal ?? 0, o.flat ? 1 : 0, o.layer ?? 5);
  }
  private addPut(type: number, a: number, b: number, c: number, d: number, w: number, color: number, i: number): void {
    if (i <= 0.002) return;
    const s = this.add, o = s.next(), F = s.f;
    F[o] = a; F[o + 1] = b; F[o + 2] = c; F[o + 3] = d; F[o + 4] = w; F[o + 5] = i; F[o + 6] = 0; F[o + 7] = 0; F[o + 8] = 0; F[o + 9] = type;
    s.u[o + 10] = pack(color, 1); s.u[o + 11] = 0;
  }
  glow(x: number, y: number, r: number, color: number, i: number): void { this.addPut(T_GLOW, x, y, x, y, r, color, i); }
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, i: number): void { this.addPut(T_LINE, x1, y1, x2, y2, width, color, i); }

  /** counting sort by layer; returns a words view ready for upload */
  sortMain(): Uint32Array {
    const { n, u, layer } = this.main, c = this.counts;
    if (this.sorted.length < n * INST_WORDS) this.sorted = new Uint32Array(this.main.cap * INST_WORDS);
    c.fill(0);
    for (let i = 0; i < n; i++) c[layer[i]! + 1]!++;
    for (let i = 1; i <= LAYERS; i++) c[i]! += c[i - 1]!;
    const out = this.sorted;
    for (let i = 0; i < n; i++) {
      let d = c[layer[i]!]!++ * INST_WORDS, s = i * INST_WORDS;
      for (let k = 0; k < INST_WORDS; k++) out[d++] = u[s++]!;
    }
    return out;
  }
  layerOf(): Uint8Array { return this.main.layer; }
}
