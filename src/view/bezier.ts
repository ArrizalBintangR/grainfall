/** Character drawing vocabulary. Everything here ends up as a FILLED, CLOSED path of cubic Beziers: masses, limbs, folds, hair, even "lines" (tapers). */
import type { Pen } from './util';
import { shade } from './util';
import { ik2, type IK2 } from './ik';

export interface Map2 { X(x: number, y: number): number; Y(x: number, y: number): number }
/** affine figure frame: x mirrored by facing, squash, lean; frames nest (body → head) */
export class Fr implements Map2 {
  a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
  set(x: number, y: number, rot: number, sx = 1, sy = 1): this { const c = Math.cos(rot), s = Math.sin(rot); this.a = c * sx; this.b = s * sx; this.c = -s * sy; this.d = c * sy; this.e = x; this.f = y; return this; }
  /** frame placed at (x,y) of `p`; rot is in p's own (already mirrored) sense: + leans forward/clockwise when facing right */
  on(p: Fr, x: number, y: number, rot = 0, sx = 1, sy = 1): this {
    const c = Math.cos(rot), s = Math.sin(rot), a = c * sx, b = s * sx, u = -s * sy, v = c * sy, e = p.X(x, y), f = p.Y(x, y);
    const A = p.a * a + p.c * b, B = p.b * a + p.d * b, C = p.a * u + p.c * v, D = p.b * u + p.d * v; this.a = A; this.b = B; this.c = C; this.d = D; this.e = e; this.f = f; return this;
  }
  X(x: number, y: number): number { return this.a * x + this.c * y + this.e; }
  Y(x: number, y: number): number { return this.b * x + this.d * y + this.f; }
}
const P = new Float64Array(1024), K = new Float64Array(4096);
/** Closed outline through knots [x, y, corner, …] → cubic path in K. corner 0 = smooth, 1 = sharp point. Returns the number count. */
function fit(n: number, corner: (i: number) => number): number {
  let o = 2; K[0] = P[0]; K[1] = P[1];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, h = (i + n - 1) % n, g = (j + 1) % n, x0 = P[i * 2], y0 = P[i * 2 + 1], x1 = P[j * 2], y1 = P[j * 2 + 1], dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
    let ax = dx * 0.32, ay = dy * 0.32, bx = -ax, by = -ay;
    if (!corner(i)) { const tx = x1 - P[h * 2], ty = y1 - P[h * 2 + 1], l = Math.hypot(tx, ty); if (l > 1e-6) { ax = tx / l * d * 0.37; ay = ty / l * d * 0.37; } }
    if (!corner(j)) { const tx = P[g * 2] - x0, ty = P[g * 2 + 1] - y0, l = Math.hypot(tx, ty); if (l > 1e-6) { bx = -tx / l * d * 0.37; by = -ty / l * d * 0.37; } }
    K[o++] = x0 + ax; K[o++] = y0 + ay; K[o++] = x1 + bx; K[o++] = y1 + by; K[o++] = x1; K[o++] = y1;
  }
  return o;
}
/** body mass / garment panel / eye / highlight: closed outline through knots [x,y,corner]*, in frame m (null = world) */
export function mass(p: Pen, m: Map2 | null, k: number[], c: number, glow = 0, metal = 0, round = 1, lay = 0): void {
  const n = k.length / 3; for (let i = 0; i < n; i++) { const x = k[i * 3], y = k[i * 3 + 1]; P[i * 2] = m ? m.X(x, y) : x; P[i * 2 + 1] = m ? m.Y(x, y) : y; }
  p.path(K, fit(n, (i) => k[i * 3 + 2]), c, glow, metal, round, lay);
}
/** a drawn line: spindle from a to b, pointed at both ends, fattest ~40% along, bowed sideways by `bow` */
export function taper(p: Pen, m: Map2 | null, x0: number, y0: number, x1: number, y1: number, w: number, bow: number, c: number, glow = 0, metal = 0, round = 0.35, lay = 0): void {
  if (m) { const a = m.X(x0, y0), b = m.X(x1, y1); y0 = m.Y(x0, y0); y1 = m.Y(x1, y1); x0 = a; x1 = b; }
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, s = m && m instanceof Fr && m.a * m.d - m.b * m.c < 0 ? -1 : 1, nx = -dy / l * s, ny = dx / l * s, u = bow * 1.33 + w * 0.9, v = bow * 1.33 - w * 0.9, u2 = bow * 1.33 + w * 0.45, v2 = bow * 1.33 - w * 0.45;
  K[0] = x0; K[1] = y0; K[2] = x0 + dx * 0.28 + nx * u; K[3] = y0 + dy * 0.28 + ny * u; K[4] = x0 + dx * 0.68 + nx * u2; K[5] = y0 + dy * 0.68 + ny * u2; K[6] = x1; K[7] = y1;
  K[8] = x0 + dx * 0.68 + nx * v2; K[9] = y0 + dy * 0.68 + ny * v2; K[10] = x0 + dx * 0.28 + nx * v; K[11] = y0 + dy * 0.28 + ny * v; K[12] = x0; K[13] = y0; p.path(K, 14, c, glow, metal, round, lay);
}
/** hair lock / horn / claw / feather: rooted wide at r (rounded root buried in the mass), bends through c, ends in a point at t. One edge is fuller than the other. */
export function lock(p: Pen, m: Map2 | null, rx: number, ry: number, w: number, cx: number, cy: number, tx: number, ty: number, c: number, glow = 0, metal = 0, round = 0.9, lay = 0): void {
  if (m) { const a = m.X(rx, ry), b = m.X(cx, cy), d = m.X(tx, ty); ry = m.Y(rx, ry); cy = m.Y(cx, cy); ty = m.Y(tx, ty); rx = a; cx = b; tx = d; }
  let ux = cx - rx, uy = cy - ry, l = Math.hypot(ux, uy); if (l < 1e-4) { ux = tx - rx; uy = ty - ry; l = Math.hypot(ux, uy) || 1; } ux /= l; uy /= l; const nx = -uy, ny = ux;
  const ax = rx + nx * w, ay = ry + ny * w, bx = rx - nx * w * 0.86, by = ry - ny * w * 0.86;
  K[0] = ax; K[1] = ay; K[2] = ax + (cx - rx) * 0.62 + nx * w * 0.25; K[3] = ay + (cy - ry) * 0.62 + ny * w * 0.25; K[4] = cx + (tx - cx) * 0.3 + nx * w * 0.62; K[5] = cy + (ty - cy) * 0.3 + ny * w * 0.62; K[6] = tx; K[7] = ty;
  K[8] = cx + (tx - cx) * 0.22 - nx * w * 0.3; K[9] = cy + (ty - cy) * 0.22 - ny * w * 0.3; K[10] = bx + (cx - rx) * 0.5; K[11] = by + (cy - ry) * 0.5; K[12] = bx; K[13] = by;
  K[14] = bx - ux * w * 0.9; K[15] = by - uy * w * 0.9; K[16] = ax - ux * w * 1.1; K[17] = ay - uy * w * 1.1; K[18] = ax; K[19] = ay; p.path(K, 20, c, glow, metal, round, lay);
}
/** One continuous skin around a bent two-bone limb: root (buried in the body) → muscle → joint → muscle → end. No joint is ever a separate form.
 *  Outer and inner contours swell at different places, so it is never a symmetric tube. */
export function skin(p: Pen, ax: number, ay: number, jx: number, jy: number, ex: number, ey: number, r0: number, r1: number, r2: number, c: number, o: { glow?: number; metal?: number; lay?: number; side?: number; shade?: number; fold?: number; flare?: number } = {}): void {
  let ux = jx - ax, uy = jy - ay, vx = ex - jx, vy = ey - jy; const l1 = Math.hypot(ux, uy) || 1, l2 = Math.hypot(vx, vy) || 1; ux /= l1; uy /= l1; vx /= l2; vy /= l2;
  const cr = ux * vy - uy * vx, s = o.side ?? (cr < 0 ? 1 : -1); // s points to the outside of the bend
  const nx = -uy * s, ny = ux * s, mx = -vy * s, my = vx * s; let bx = nx + mx, by = ny + my; const bl = Math.hypot(bx, by); if (bl > 0.2) { bx /= bl; by /= bl; } else { bx = nx; by = ny; }
  const m1 = (r0 + r1) * 0.5, m2 = (r1 + r2) * 0.5, cosb = ux * vx + uy * vy, inn = Math.max(0.35, 0.62 + 0.38 * cosb), fl = o.flare ?? 1; let n = 0;
  const q = (x: number, y: number): void => { P[n++] = x; P[n++] = y; };
  q(ax - ux * r0 * 0.75, ay - uy * r0 * 0.75); q(ax + nx * r0, ay + ny * r0); q(ax + ux * l1 * 0.42 + nx * m1 * 1.12, ay + uy * l1 * 0.42 + ny * m1 * 1.12); q(jx + bx * r1 * 1.05, jy + by * r1 * 1.05);
  q(jx + vx * l2 * 0.4 + mx * m2 * 1.04, jy + vy * l2 * 0.4 + my * m2 * 1.04); q(ex + mx * r2 * fl, ey + my * r2 * fl); q(ex + vx * r2 * 0.7, ey + vy * r2 * 0.7); q(ex - mx * r2 * 0.92 * fl, ey - my * r2 * 0.92 * fl);
  q(jx + vx * l2 * 0.52 - mx * m2 * 0.98, jy + vy * l2 * 0.52 - my * m2 * 0.98); q(jx - bx * r1 * inn, jy - by * r1 * inn); q(ax + ux * l1 * 0.55 - nx * m1 * 0.92, ay + uy * l1 * 0.55 - ny * m1 * 0.92); q(ax - nx * r0 * 0.95, ay - ny * r0 * 0.95);
  p.path(K, fit(12, () => 0), c, o.glow ?? 0, o.metal ?? 0, 1, o.lay ?? 0);
  // form shadow under the limb and a crease in the bend: values, not outlines
  const w = o.shade ?? 0.7; if (w < 1) {
    const d = shade(c, w); n = 0; q(ax - nx * r0 * 0.8, ay - ny * r0 * 0.8); q(ax + ux * l1 * 0.5 - nx * m1 * 0.1, ay + uy * l1 * 0.5 - ny * m1 * 0.1); q(jx - bx * r1 * 0.05, jy - by * r1 * 0.05); q(ex - mx * r2 * 0.15, ey - my * r2 * 0.15); q(ex - mx * r2 * 0.85 * fl, ey - my * r2 * 0.85 * fl); q(jx + vx * l2 * 0.52 - mx * m2 * 0.92, jy + vy * l2 * 0.52 - my * m2 * 0.92); q(jx - bx * r1 * inn * 0.95, jy - by * r1 * inn * 0.95); q(ax + ux * l1 * 0.55 - nx * m1 * 0.86, ay + uy * l1 * 0.55 - ny * m1 * 0.86);
    p.path(K, fit(8, (i) => (i === 0 || i === 3 ? 1 : 0)), d, o.glow ?? 0, o.metal ?? 0, 0.8, o.lay ?? 0);
    if (o.fold) for (let i = 0; i < o.fold; i++) { const u = (i - 0.3) * 0.75, w2 = r1 * (0.34 - i * 0.07); taper(p, null, jx - bx * r1 * inn * 0.9 + vx * u, jy - by * r1 * inn * 0.9 + vy * u, jx + bx * r1 * (0.62 - i * 0.3) + vx * (u + 0.5) * 1.1, jy + by * r1 * (0.62 - i * 0.3) + vy * (u + 0.5) * 1.1, w2, r1 * 0.12, shade(c, w * 0.72)); }
  }
}
const J: IK2 = { jx: 0, jy: 0, ex: 0, ey: 0 };
/** reached end of the last limb: position, joint, direction of the lower bone */
export const tip = { x: 0, y: 0, jx: 0, jy: 0, a: 0 };
/** solve only, so that things can be layered under the skin */
export function reach(ax: number, ay: number, tx: number, ty: number, l1: number, l2: number, bend: number): void { ik2(ax, ay, tx, ty, l1, l2, bend, J); tip.x = J.ex; tip.y = J.ey; tip.jx = J.jx; tip.jy = J.jy; tip.a = Math.atan2(J.ey - J.jy, J.ex - J.jx); }
export function arm(p: Pen, ax: number, ay: number, tx: number, ty: number, l1: number, l2: number, bend: number, r0: number, r1: number, r2: number, c: number, o?: Parameters<typeof skin>[11]): void { reach(ax, ay, tx, ty, l1, l2, bend); skin(p, ax, ay, tip.jx, tip.jy, tip.x, tip.y, r0, r1, r2, c, o); }
/** ribbon / tail / tentacle / worm: one outline around a spine. l/r give the half width on either side; a zero-width end becomes a point */
export function ribbon(p: Pen, xs: ArrayLike<number>, ys: ArrayLike<number>, n: number, l: (i: number) => number, r: (i: number) => number, c: number, glow = 0, metal = 0, round = 1, lay = 0): void {
  if (n < 2) return; let o = 0; const nrm = (i: number): [number, number] => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = xs[b] - xs[a], dy = ys[b] - ys[a], d = Math.hypot(dx, dy) || 1; return [-dy / d, dx / d]; }; const cor: number[] = [];
  const cap = (i: number, k: number): void => { const [nx, ny] = nrm(i), w = (l(i) + r(i)) * 0.5; if (w > 0.12) { P[o++] = xs[i] + ny * k * w * 0.8; P[o++] = ys[i] - nx * k * w * 0.8; cor.push(0); } };
  cap(0, -1); for (let i = 0; i < n; i++) { const [nx, ny] = nrm(i), w = l(i); if (l(i) + r(i) < 0.24 && i === n - 1) { P[o++] = xs[i]; P[o++] = ys[i]; cor.push(1); } else { P[o++] = xs[i] + nx * w; P[o++] = ys[i] + ny * w; cor.push(0); } }
  cap(n - 1, 1); for (let i = n - 1; i >= 0; i--) { const w = r(i); if (l(i) + w < 0.24 && i === n - 1) continue; const [nx, ny] = nrm(i); P[o++] = xs[i] - nx * w; P[o++] = ys[i] - ny * w; cor.push(0); }
  p.path(K, fit(o / 2, (i) => cor[i]), c, glow, metal, round, lay);
}
/** Hanging garment from a verlet cloth: one silhouette outline, an uneven darker hem band, then tapering folds of different lengths */
export function drape(p: Pen, v: { x: Float32Array; y: Float32Array }, cols: number, rows: number, c: number, hem: number, o: { glow?: number; lay?: number; folds?: number; jag?: number } = {}): void {
  const at = (r: number, k: number): number => r * cols + k, lay = o.lay ?? 0, jag = o.jag ?? 0, cor: number[] = []; let n = 0; const q = (x: number, y: number, s: number): void => { P[n++] = x; P[n++] = y; cor.push(s); };
  const bottom = (r: number, k: number, up: number): void => { const i = at(r, k), h = i - cols; q(v.x[i] + (v.x[i] - v.x[h]) * up, v.y[i] + (v.y[i] - v.y[h]) * up, 0); };
  for (let k = 0; k < cols; k++) q(v.x[k], v.y[k], k === 0 || k === cols - 1 ? 1 : 0); for (let r = 1; r < rows - 1; r++) q(v.x[at(r, cols - 1)], v.y[at(r, cols - 1)], 0);
  for (let k = cols - 1; k >= 0; k--) { bottom(rows - 1, k, jag * [0.5, -0.7, 0.15, 0.9, -0.35, 0.6][k % 6]); cor[cor.length - 1] = k === 0 || k === cols - 1 || (jag > 0 && k % 2 === 0) ? 1 : 0; } for (let r = rows - 2; r > 0; r--) q(v.x[at(r, 0)], v.y[at(r, 0)], 0);
  p.path(K, fit(n / 2, (i) => cor[i]), c, 0, 0, 0.9, lay);
  // hem: a band that is thick at one side and dies out at the other
  { n = 0; cor.length = 0; for (let k = 0; k < cols; k++) { const i = at(rows - 1, k), h = i - cols, u = 0.55 - 0.42 * k / (cols - 1), j = jag * [0.5, -0.7, 0.15, 0.9, -0.35, 0.6][k % 6]; q(v.x[i] + (v.x[h] - v.x[i]) * (u - j), v.y[i] + (v.y[h] - v.y[i]) * (u - j), k === 0 || k === cols - 1 ? 1 : 0); } for (let k = cols - 1; k >= 0; k--) { bottom(rows - 1, k, jag * [0.5, -0.7, 0.15, 0.9, -0.35, 0.6][k % 6]); cor[cor.length - 1] = k === 0 || k === cols - 1 || (jag > 0 && k % 2 === 0) ? 1 : 0; } p.path(K, fit(n / 2, (i) => cor[i]), hem, o.glow ?? 0, 0, 0.5, lay); }
  const bent = (k: number): boolean => { let l = 0; for (let r = 1; r < rows; r++) l += Math.hypot(v.x[at(r, k)] - v.x[at(r - 1, k)], v.y[at(r, k)] - v.y[at(r - 1, k)]); return Math.hypot(v.x[at(rows - 1, k)] - v.x[k], v.y[at(rows - 1, k)] - v.y[k]) < l * 0.86; }; // doubled over: a fold would land outside the silhouette
  for (let k = 1; k < cols - (o.folds === 0 ? cols : 0); k++) { if (bent(k) || bent(k - 1)) continue; const a = [0.05, 0.35, 0.12, 0.45, 0.2][k % 5], b = [0.95, 0.8, 1, 0.7, 0.9][k % 5], t = (u: number, g: Float32Array): number => { const f = u * (rows - 1), r = Math.min(rows - 2, f | 0), z = f - r; return (g[at(r, k)] * (1 - z) + g[at(r + 1, k)] * z) * 0.62 + (g[at(r, k - 1)] * (1 - z) + g[at(r + 1, k - 1)] * z) * 0.38; };
    const x0 = t(a, v.x), y0 = t(a, v.y), xm = t((a + b) / 2, v.x), ym = t((a + b) / 2, v.y), x1 = t(b, v.x), y1 = t(b, v.y), wd = Math.hypot(v.x[at(rows - 1, k)] - v.x[at(rows - 1, k - 1)], v.y[at(rows - 1, k)] - v.y[at(rows - 1, k - 1)]), dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, bow = ((xm - (x0 + x1) / 2) * -dy + (ym - (y0 + y1) / 2) * dx) / l; taper(p, null, x0, y0, x1, y1, Math.min(1.1, 0.16 + wd * (k % 2 ? 0.2 : 0.12)), bow, k % 2 ? shade(c, 0.62) : shade(c, 1.12), 0, 0, 0.4, lay); }
}
/** closed almond eye with its own tilt; `open` 0..1 squeezes the lids together */
export function eye(p: Pen, m: Map2, x: number, y: number, w: number, h: number, tilt: number, open: number, dark: number, iris: number, glow: number, lx: number, ly: number): void {
  const o = Math.max(0.14, open); mass(p, m, [x - w, y + tilt * w, 1, x - w * 0.25, y - h * o, 0, x + w * 0.8, y - h * 0.72 * o, 0, x + w, y - tilt * w * 0.6, 1, x + w * 0.3, y + h * 0.95 * o, 0, x - w * 0.55, y + h * 0.6 * o, 0], dark, 0, 0, 0.2);
  if (open > 0.3) { const ix = x + lx * w * 0.38, iy = y + ly * h * 0.3, r = Math.min(w, h) * 0.5; mass(p, m, [ix - r * 0.8, iy, 0, ix - r * 0.1, iy - r * o, 0, ix + r * 0.85, iy - r * 0.15, 0, ix + r * 0.1, iy + r * 1.05 * o, 0], iris, glow, 0, 0.2); }
}
/** small lopsided bead: glowing eyes, embers, rivets */
export function bead(p: Pen, m: Map2 | null, x: number, y: number, r: number, c: number, glow = 0, metal = 0, round = 0.6, lay = 0): void { mass(p, m, [x - r, y + r * 0.12, 0, x - r * 0.25, y - r * 1.02, 0, x + r * 0.98, y - r * 0.28, 0, x + r * 0.3, y + r * 0.94, 0], c, glow, metal, round, lay); }
/** irregular broken lump; seed picks the shape */
export function chunk(p: Pen, x: number, y: number, a: number, r: number, seed: number, c: number, glow = 0, metal = 0, lay = 0): void { const k: number[] = [], z = Math.cos(a), w = Math.sin(a); for (let i = 0; i < 6; i++) { const q = i / 6 * 6.283 + 0.35 * Math.sin(seed * 7.3 + i * 2.7), l = r * (0.82 + 0.3 * Math.sin(seed * 3.1 + i * 4.9)), u = Math.cos(q) * l, v = Math.sin(q) * l * 0.8; k.push(x + u * z - v * w, y + u * w + v * z, i % 3 === 0 ? 1 : 0); } mass(p, null, k, c, glow, metal, 1, lay); }
