/** Pooled cosmetic particles (struct of arrays) with cheap grid collision, plus damage numbers. */
import type { BiomeId, IBatch, ShapeOpts, SpriteOpts } from '../core/types';
import { MATS, IS_GAS, IS_LIQUID, M } from '../core/materials';
import { backOut, clamp01 } from './ease';
import { matAt, rgb, rnd, solidAt, type GridLike } from './util';
export const MAX_P = 4000;
export const enum K { SPARK, DUST, EMBER, DEBRIS, BLOOD, SMOKE, MOTE, LEAF, FEATHER, GLOW, STREAK, BUBBLE }
interface KDef { grav: number; drag: number; collide: boolean; bounce: number; layer: number }
const D: Record<number, KDef> = {
  [K.SPARK]: { grav: 300, drag: 1.4, collide: true, bounce: 0.45, layer: 8 }, [K.DUST]: { grav: -6, drag: 3.2, collide: false, bounce: 0, layer: 7 }, [K.EMBER]: { grav: -34, drag: 1.1, collide: true, bounce: 0.2, layer: 8 },
  [K.DEBRIS]: { grav: 420, drag: 0.4, collide: true, bounce: 0.35, layer: 7 }, [K.BLOOD]: { grav: 380, drag: 0.8, collide: true, bounce: 0, layer: 7 }, [K.SMOKE]: { grav: -26, drag: 1.8, collide: false, bounce: 0, layer: 7 },
  [K.MOTE]: { grav: 0, drag: 0.6, collide: false, bounce: 0, layer: 8 }, [K.LEAF]: { grav: 22, drag: 1.6, collide: true, bounce: 0, layer: 7 }, [K.FEATHER]: { grav: 26, drag: 2.2, collide: true, bounce: 0, layer: 7 },
  [K.GLOW]: { grav: 0, drag: 2.5, collide: false, bounce: 0, layer: 8 }, [K.STREAK]: { grav: 0, drag: 1.2, collide: false, bounce: 0, layer: 8 }, [K.BUBBLE]: { grav: -60, drag: 3, collide: false, bounce: 0, layer: 7 },
};
interface Num { x: number; y: number; vx: number; vy: number; t: number; life: number; s: string; size: number; color: number; id: number; v: number }
export class Particles {
  n = 0;
  private x = new Float32Array(MAX_P); private y = new Float32Array(MAX_P); private vx = new Float32Array(MAX_P); private vy = new Float32Array(MAX_P);
  private t = new Float32Array(MAX_P); private life = new Float32Array(MAX_P); private r = new Float32Array(MAX_P); private rot = new Float32Array(MAX_P); private c = new Uint32Array(MAX_P); private k = new Uint8Array(MAX_P);
  private nums: Num[] = [];
  density = 1;
  clear(): void { this.n = 0; this.nums.length = 0; }
  spawn(k: K, x: number, y: number, vx: number, vy: number, life: number, r: number, color: number): void {
    let i = this.n; if (i >= MAX_P) i = (Math.random() * MAX_P) | 0; else this.n++;
    this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy; this.t[i] = 0; this.life[i] = life; this.r[i] = r; this.c[i] = color; this.k[i] = k; this.rot[i] = Math.random() * 6.28;
  }
  /** cone burst; speed in units/s */
  burst(k: K, x: number, y: number, n: number, ang: number, spread: number, v0: number, v1: number, life: number, r: number, color: number, jitter = 1): void {
    n = Math.round(n * this.density); for (let i = 0; i < n; i++) { const a = ang + rnd(-spread, spread), v = rnd(v0, v1); this.spawn(k, x + rnd(-jitter, jitter), y + rnd(-jitter, jitter), Math.cos(a) * v, Math.sin(a) * v, life * rnd(0.55, 1.2), r * rnd(0.6, 1.3), color); }
  }
  number(x: number, y: number, v: number, crit: boolean, color: number, id = 0, prefix = ''): void {
    // rapid hits on the same target merge into one growing number, so beams stay readable
    const m = id ? this.nums.find((q) => q.id === id && q.t < 0.22) : undefined;
    if (m) { m.v += v; m.s = prefix + fmt(m.v); m.t = Math.min(m.t, 0.06); if (crit) { m.size = 1.5; m.color = color; } return; }
    if (this.nums.length > 60) this.nums.shift();
    this.nums.push({ x: x + rnd(-3, 3), y, vx: rnd(-14, 14), vy: crit ? -62 : -46, t: 0, life: crit ? 0.95 : 0.7, s: prefix + fmt(v) + (crit ? '!' : ''), size: crit ? 1.5 : 1, color, id, v });
  }
  update(dt: number, g: GridLike): void {
    const { x, y, vx, vy, t, life, k, rot } = this;
    for (let i = 0; i < this.n; i++) {
      t[i] += dt; if (t[i] >= life[i]) { this.kill(i); i--; continue; }
      const d = D[k[i]]; const dr = Math.exp(-d.drag * dt); vx[i] *= dr; vy[i] = vy[i] * dr + d.grav * dt;
      if (k[i] === K.LEAF || k[i] === K.FEATHER) { vx[i] += Math.sin(t[i] * 3.1 + rot[i]) * 40 * dt; rot[i] += Math.sin(t[i] * 2 + i) * dt * 2; }
      else if (k[i] === K.EMBER || k[i] === K.MOTE) { vx[i] += Math.sin(t[i] * 4 + i) * 30 * dt; } else if (k[i] === K.DEBRIS) rot[i] += vx[i] * dt * 0.2;
      const nx = x[i] + vx[i] * dt, ny = y[i] + vy[i] * dt;
      if (d.collide && solidAt(g, nx, ny)) {
        if (k[i] === K.BLOOD) { this.kill(i); i--; continue; }
        const hx = solidAt(g, nx, y[i]), hy = solidAt(g, x[i], ny); if (hx) vx[i] *= -d.bounce; if (hy || !hx) { vy[i] *= -d.bounce; vx[i] *= 0.7; }
        if (k[i] === K.LEAF || k[i] === K.FEATHER) { vx[i] = vy[i] = 0; }
      } else { x[i] = nx; y[i] = ny; }
    }
    let m = 0; for (const q of this.nums) { q.t += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 95 * dt; q.vx *= Math.exp(-2 * dt); if (q.t < q.life) this.nums[m++] = q; } this.nums.length = m;
  }
  private kill(i: number): void {
    const j = --this.n; if (i === j) return;
    for (const a of [this.x, this.y, this.vx, this.vy, this.t, this.life, this.r, this.rot]) a[i] = a[j]; this.c[i] = this.c[j]; this.k[i] = this.k[j];
  }
  draw(b: IBatch, x0: number, y0: number, x1: number, y1: number): void {
    const o: ShapeOpts = { color: 0, layer: 8, alpha: 1, glow: 0, flat: false, metal: 0 }, so: SpriteOpts = { rot: 0, tint: 0, alpha: 1, sx: 1, sy: 1, layer: 7, glow: 0 };
    for (let i = 0; i < this.n; i++) {
      const x = this.x[i], y = this.y[i]; if (x < x0 || y < y0 || x > x1 || y > y1) continue;
      const u = this.t[i] / this.life[i], r = this.r[i], c = this.c[i], vx = this.vx[i], vy = this.vy[i]; o.color = c; o.layer = D[this.k[i]].layer; o.alpha = 1; o.glow = 0; o.flat = false;
      switch (this.k[i]) {
        case K.SPARK: b.line(x, y, x - vx * 0.03, y - vy * 0.03, r * (1 - u * 0.6), c, 1.5 * (1 - u)); break;
        case K.STREAK: b.line(x, y, x - vx * 0.05, y - vy * 0.05, r * (1 - u), c, 1.1 * (1 - u)); break;
        case K.EMBER: b.glow(x, y, r * 2.6 * (1 - u * 0.5), c, 0.5 * (1 - u)); o.glow = 1.6 * (1 - u); b.circle(x, y, r * (1 - u * 0.7), o); break;
        case K.MOTE: b.glow(x, y, r * 2.4, c, 0.55 * Math.sin(u * 3.14)); break;
        case K.GLOW: b.glow(x, y, r * (1 + u), c, 0.8 * (1 - u) * (1 - u)); break;
        case K.DEBRIS: o.alpha = u > 0.8 ? (1 - u) * 5 : 1; b.box(x, y, r * 2, r * 1.5, this.rot[i], r * 0.3, o); break;
        case K.BLOOD: o.metal = 0.4; b.capsule(x, y, r * (1 - u * 0.5), x - vx * 0.018, y - vy * 0.018, r * 0.35, o); o.metal = 0; break;
        case K.BUBBLE: o.alpha = 0.5; b.circle(x, y, r, o); break;
        case K.LEAF: case K.FEATHER: so.rot = this.rot[i]; so.tint = c; so.alpha = u > 0.8 ? (1 - u) * 5 : 1; so.sx = r; so.sy = r * (0.5 + 0.5 * Math.abs(Math.sin(this.t[i] * 5 + i))); so.layer = 7; b.sprite(this.k[i] === K.LEAF ? 'p_leaf' : 'p_feather', x, y, so); break;
        default: { const s = r * (0.45 + 1.1 * Math.sqrt(u)); so.rot = this.rot[i]; so.tint = c; so.alpha = 0.62 * (1 - u) * Math.min(1, u * 9 + 0.35); so.sx = so.sy = s / 4; so.layer = D[this.k[i]].layer; b.sprite('p_smoke', x, y, so); }
      }
    }
    for (const q of this.nums) {
      const u = q.t / q.life, pop = q.size * backOut(clamp01(q.t / 0.13)) * (1 + 0.35 * Math.max(0, 1 - q.t / 0.1)), al = u > 0.7 ? (1 - u) / 0.3 : 1, w = 3.7 * pop, x = q.x - (q.s.length - 1) * w / 2;
      for (let j = 0; j < q.s.length; j++) b.sprite('d' + q.s[j], x + j * w, q.y, { sx: pop, sy: pop, tint: q.color, alpha: al, glow: 1, layer: 9.75, rot: q.size > 1 ? Math.sin(q.t * 30) * 0.12 * (1 - u) : 0 });
    }
  }
  // ───────────── recipes ─────────────
  debris(x: number, y: number, mat: number, n: number, ang = -Math.PI / 2, spread = Math.PI, v = 130): void {
    const c = matColor(mat); if (IS_LIQUID[mat]) return this.burst(K.BLOOD, x, y, n, ang, spread, v * 0.3, v, 0.7, 0.8, c);
    this.burst(K.DEBRIS, x, y, n, ang, spread, v * 0.25, v, 0.9, 0.75, c, 2); this.burst(K.DUST, x, y, n * 0.35, ang, spread, 5, v * 0.3, 0.8, 4, c, 2);
    if (mat === M.METAL) this.burst(K.SPARK, x, y, n * 0.6, ang, spread, v * 0.5, v * 1.6, 0.35, 0.5, 0xffd890);
  }
  explosion(x: number, y: number, r: number, color: number, k = 1): void {
    this.burst(K.SPARK, x, y, (10 + r * 0.5) * (0.4 + 0.6 * k), 0, Math.PI, r * 3, r * 9, 0.5, 0.7, color, r * 0.15); this.burst(K.EMBER, x, y, 6 + r * 0.4, 0, Math.PI, r, r * 4, 1.2, 0.8, color, r * 0.3);
    this.burst(K.SMOKE, x, y, 5 + r * 0.25, 0, Math.PI, r * 0.4, r * 2, 1.3, 4 + r * 0.16, 0x4a4048, r * 0.3); this.burst(K.GLOW, x, y, k > 0.5 ? 2 : 1, 0, 3, 0, r, 0.18, r * 0.4, color, r * 0.3);
  }
  /** biome atmosphere, spawned around the camera */
  ambient(dt: number, biome: BiomeId, x0: number, y0: number, x1: number, y1: number, g: GridLike, tick: number): void {
    const n = dt * 26 * this.density; let c = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
    while (c-- > 0) {
      const x = rnd(x0, x1), y = rnd(y0, y1), m = matAt(g, x, y); if (m === M.WATER) { this.spawn(K.BUBBLE, x, y, 0, -8, 1.2, rnd(0.3, 0.8), 0x9fd8e8); continue; } if (m !== M.AIR && !IS_GAS[m]) continue;
      const roof = solidAt(g, x, y - 4);
      if (biome === 'amber' || biome === 'hub') { if (roof) this.spawn(K.BLOOD, x, y, rnd(-3, 3), 4, 1.5, 0.4, 0xd9a860); else this.spawn(K.MOTE, x, y, rnd(-6, 6), rnd(-4, 5), rnd(2, 4.5), rnd(0.35, 0.75), Math.random() < 0.8 ? 0xffc070 : 0x59f0d8); }
      else if (biome === 'drowned') { if (roof) this.spawn(K.BLOOD, x, y, 0, 10, 2, 0.5, 0x6fb0c8); else this.spawn(K.MOTE, x, y, rnd(-4, 4), rnd(-7, 2), rnd(2, 4), rnd(0.3, 0.7), 0x7ad8c8); }
      else { if (Math.random() < 0.7) this.spawn(K.EMBER, x, y, rnd(-10, 10), rnd(-26, -6), rnd(1.5, 3.4), rnd(0.25, 0.6), 0xff8a40); else this.spawn(K.DUST, x, y, rnd(-6, 6), 5, 2.4, rnd(1.5, 3), 0x57505c); }
    }
    void tick;
  }
}
export function matColor(m: number): number { const c = (MATS[m] ?? MATS[1]).color; return rgb((c[0] * 255) | 0, (c[1] * 255) | 0, (c[2] * 255) | 0); }
export const fmt = (v: number): string => (v >= 1000 ? Math.round(v / 1000) + 'k' : v >= 100 ? String(Math.round(v)) : String(Math.max(1, Math.round(v))));
