/** Canvas2D stand-in for the renderer: unlit colours (?flat) or solid black on paper (?sil). For judging drawing and silhouettes, not lighting. */
import type { IBatch, IRenderer, ShapeOpts } from '../src/core/types';
import type { SpriteDef } from '../src/render/atlas';
export function flatRenderer(cv: HTMLCanvasElement, defs: SpriteDef[], sil: boolean): IRenderer {
  const g = cv.getContext('2d')!, D = new Map(defs.map((d) => [d.id, d])), q: { l: number; f: () => void }[] = []; let cam = { x: 0, y: 0, w: 384, h: 216, zoom: 1 };
  const hex = (c: number): string => (sil ? '#000' : '#' + c.toString(16).padStart(6, '0')), put = (l: number | undefined, a: number | undefined, f: () => void): void => { if ((l ?? 5) >= 8 || (l ?? 5) < 2.7) return; q.push({ l: l ?? 5, f: () => { g.globalAlpha = sil ? 1 : a ?? 1; f(); } }); };
  const fill = (o: ShapeOpts, d: () => void): void => put(o.layer, o.alpha, () => { g.fillStyle = hex(o.color); g.beginPath(); d(); g.fill('nonzero'); });
  const batch: IBatch = {
    sprite(id, x, y, o = {}) { const d = D.get(id); if (!d || id === 'd!') return; put(o.layer, o.alpha, () => { g.save(); g.translate(x, y); g.rotate(o.rot ?? 0); g.scale(o.sx ?? 1, o.sy ?? 1); g.translate(-d.w / 2, -d.h / 2); if (sil) g.filter = 'brightness(0)'; d.paint(g, d.w, d.h); g.restore(); }); },
    capsule(x1, y1, r1, x2, y2, r2, o) { fill(o, () => { const a = Math.atan2(y2 - y1, x2 - x1); g.arc(x1, y1, r1, a + 1.57, a + 4.71); g.arc(x2, y2, r2, a - 1.57, a + 1.57); }); },
    circle(x, y, r, o) { fill(o, () => g.arc(x, y, r, 0, 7)); },
    box(x, y, w, h, rot, _r, o) { put(o.layer, o.alpha, () => { g.save(); g.translate(x, y); g.rotate(rot); g.fillStyle = hex(o.color); g.fillRect(-w / 2, -h / 2, w, h); g.restore(); }); },
    tri(a, b, c, d, e, f, o) { fill(o, () => { g.moveTo(a, b); g.lineTo(c, d); g.lineTo(e, f); }); },
    path(k0, o, n = k0.length) { const k = Array.from(k0).slice(0, n); fill(o, () => { g.moveTo(k[0], k[1]); for (let i = 2; i + 5 < n; i += 6) g.bezierCurveTo(k[i], k[i + 1], k[i + 2], k[i + 3], k[i + 4], k[i + 5]); g.closePath(); }); },
    glow() {}, line() {},
  };
  return { canvas: cv, batch, stats: { draws: 0, lights: 0, chunks: 0 }, setQuality() {}, resize(w: number, h: number) { cv.width = w; cv.height = h; }, setLevel() {}, light() {}, begin(c: typeof cam) { cam = c; q.length = 0; },
    end() { const k = cv.width / cam.w * cam.zoom; g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = sil ? '#efe9dc' : '#6d6a78'; g.fillRect(0, 0, cv.width, cv.height); g.setTransform(k, 0, 0, k, cv.width / 2 - cam.x * k, cv.height / 2 - cam.y * k); q.map((o, i) => ({ ...o, i })).sort((a, b) => a.l - b.l || a.i - b.i).forEach((o) => o.f()); } } as unknown as IRenderer;
}
