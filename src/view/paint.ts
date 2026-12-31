/** One drawing routine → three channels (albedo / height / emissive), so silhouettes always line up. */
import type { SpriteDef } from '../render/atlas';
import { mix, shade } from './util';
type Mode = 0 | 1 | 2;
const hex = (c: number): string => '#' + c.toString(16).padStart(6, '0');
export class Painter {
  private seed = 7;
  constructor(public c: CanvasRenderingContext2D, public mode: Mode) { c.lineCap = 'round'; c.lineJoin = 'round'; }
  rand(): number { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }
  ink(col: number, h: number, glow = 0): string {
    if (this.mode === 0) return hex(col);
    if (this.mode === 1) { const v = Math.max(0, Math.min(255, h * 255)) | 0; return `rgb(${v},${v},${v})`; }
    return glow > 0 ? hex(shade(col, Math.min(1, glow))) : '#000';
  }
  rect(x: number, y: number, w: number, h: number, col: number, ht = 0.5, glow = 0): this { this.c.fillStyle = this.ink(col, ht, glow); this.c.fillRect(x, y, w, h); return this; }
  poly(p: number[], col: number, ht = 0.5, glow = 0): this {
    const c = this.c; c.fillStyle = this.ink(col, ht, glow); c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath(); c.fill(); return this;
  }
  path(fn: (c: CanvasRenderingContext2D) => void, col: number, ht = 0.5, glow = 0, stroke = 0): this {
    const c = this.c; c.beginPath(); fn(c); if (stroke) { c.lineWidth = stroke; c.strokeStyle = this.ink(col, ht, glow); c.stroke(); } else { c.fillStyle = this.ink(col, ht, glow); c.fill(); } return this;
  }
  line(x1: number, y1: number, x2: number, y2: number, w: number, col: number, ht = 0.5, glow = 0): this { return this.path((c) => { c.moveTo(x1, y1); c.lineTo(x2, y2); }, col, ht, glow, w); }
  /** cylinder shaded across its width (vert) or height */
  cyl(x: number, y: number, w: number, h: number, col: number, h0 = 0.25, h1 = 0.8, horiz = false, bulge = 0): this {
    const n = Math.max(3, Math.round((horiz ? h : w) * 4));
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n * 2 - 1, k = Math.sqrt(1 - u * u), c = shade(col, 0.62 + 0.42 * k), ht = h0 + (h1 - h0) * k;
      if (horiz) this.rect(x + bulge * (1 - k), y + i * h / n, w - 2 * bulge * (1 - k), h / n + 0.05, c, ht);
      else this.rect(x + i * w / n, y + bulge * (1 - k), w / n + 0.05, h - 2 * bulge * (1 - k), c, ht);
    }
    return this;
  }
  dome(x: number, y: number, rx: number, ry: number, col: number, h0 = 0.2, h1 = 0.9, glow = 0, rim = 0.6): this {
    const n = Math.max(3, Math.round(Math.max(rx, ry) * 3));
    for (let i = 0; i < n; i++) { const u = 1 - i / n, k = Math.sqrt(1 - u * u); this.path((c) => c.ellipse(x, y, rx * u, ry * u, 0, 0, 7), shade(col, rim + (1.05 - rim) * k), h0 + (h1 - h0) * k, glow * (0.4 + 0.6 * k)); }
    return this;
  }
  ring(x: number, y: number, r: number, w: number, col: number, ht = 0.6, glow = 0): this {
    this.path((c) => c.arc(x, y, r, 0, 7), shade(col, 0.7), ht * 0.7, glow, w); return this.path((c) => c.arc(x, y, r, 0, 7), col, ht, glow, w * 0.45);
  }
  gear(x: number, y: number, r: number, teeth: number, col: number, ht = 0.6, hole = 0.3): this {
    this.path((c) => { for (let i = 0; i < teeth; i++) { const a = i / teeth * Math.PI * 2, s = Math.PI / teeth;
      c.lineTo(x + Math.cos(a - s * 0.9) * r * 0.82, y + Math.sin(a - s * 0.9) * r * 0.82); c.lineTo(x + Math.cos(a - s * 0.45) * r, y + Math.sin(a - s * 0.45) * r);
      c.lineTo(x + Math.cos(a + s * 0.45) * r, y + Math.sin(a + s * 0.45) * r); c.lineTo(x + Math.cos(a + s * 0.9) * r * 0.82, y + Math.sin(a + s * 0.9) * r * 0.82); } c.closePath(); }, shade(col, 0.8), ht * 0.8);
    this.path((c) => c.arc(x, y, r * 0.72, 0, 7), col, ht);
    this.ring(x, y, r * 0.62, r * 0.09, shade(col, 1.15), ht * 1.15);
    if (hole) {
      const n = 5; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + 0.3; this.path((c) => c.arc(x + Math.cos(a) * r * 0.42, y + Math.sin(a) * r * 0.42, r * 0.13, 0, 7), shade(col, 0.22), 0.05); }
      this.dome(x, y, r * 0.17, r * 0.17, shade(col, 1.1), ht, 1); this.path((c) => c.arc(x, y, r * 0.06, 0, 7), shade(col, 0.2), 0.1);
    }
    return this;
  }
  /** chips, dirt and wear over what is already painted */
  wear(x: number, y: number, w: number, h: number, n: number, dark = 0x1a1418, light = 0xfff0d0, amt = 0.16): this {
    const c = this.c; c.save(); c.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < n; i++) { const px = x + this.rand() * w, py = y + this.rand() * h, s = 0.25 + this.rand() * 0.75, d = this.rand() < 0.62; if (this.mode === 2) continue; c.globalAlpha = amt * (0.5 + this.rand()); c.fillStyle = this.mode === 1 ? (d ? '#000' : '#fff') : hex(d ? dark : light); c.fillRect(Math.round(px * 4) / 4, Math.round(py * 4) / 4, s * (this.rand() < 0.5 ? 2 : 1), s); }
    c.restore(); return this;
  }
  rivet(x: number, y: number, col: number, r = 0.5): this { return this.dome(x, y, r, r, shade(col, 1.2), 0.6, 1); }
  /** clip following drawing to the already painted alpha */
  atop(fn: () => void): this { const c = this.c; c.save(); c.globalCompositeOperation = 'source-atop'; fn(); c.restore(); return this; }
  at(x: number, y: number, rot: number, fn: () => void, sx = 1, sy = sx): this { const c = this.c; c.save(); c.translate(x, y); c.rotate(rot); c.scale(sx, sy); fn(); c.restore(); return this; }
}
export function def(id: string, w: number, h: number, draw: (p: Painter, w: number, h: number) => void): SpriteDef {
  const run = (m: Mode) => (c: CanvasRenderingContext2D, ww: number, hh: number): void => { c.save(); draw(new Painter(c, m), ww, hh); c.restore(); };
  return { id, w, h, paint: run(0), bump: run(1), glow: run(2) };
}
export { mix, shade };
