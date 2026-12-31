/** Two-bone analytic IK. Returns joint (jx,jy) and reached end (ex,ey). bend=±1 picks the side: +1 bends clockwise (screen space, y down). */
export interface IK2 { jx: number; jy: number; ex: number; ey: number }
export function ik2(ax: number, ay: number, tx: number, ty: number, l1: number, l2: number, bend: number, out: IK2 = { jx: 0, jy: 0, ex: 0, ey: 0 }): IK2 {
  let dx = tx - ax, dy = ty - ay, d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1e-5) { dx = 0; dy = 1; d = 1e-5; } else { dx /= d; dy /= d; }
  const r = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.9995);
  const a = (l1 * l1 - l2 * l2 + r * r) / (2 * r), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)) * (bend < 0 ? -1 : 1);
  out.ex = ax + dx * r; out.ey = ay + dy * r;
  out.jx = ax + dx * a - dy * h; out.jy = ay + dy * a + dx * h;
  return out;
}
/** Pole-vector variant: joint bends toward point (px,py). */
export function ik2Pole(ax: number, ay: number, tx: number, ty: number, l1: number, l2: number, px: number, py: number, out?: IK2): IK2 {
  const side = (tx - ax) * (py - ay) - (ty - ay) * (px - ax);
  return ik2(ax, ay, tx, ty, l1, l2, side >= 0 ? 1 : -1, out);
}
/** FABRIK over flat pts [x0,y0,x1,y1…]; root pinned at pts[0..1]; lens[i] = distance i→i+1. Mutates pts, returns end error. */
export function fabrik(pts: number[], lens: readonly number[], tx: number, ty: number, iters = 4): number {
  const n = pts.length / 2, rx = pts[0], ry = pts[1], e = (n - 1) * 2;
  for (let it = 0; it < iters; it++) {
    pts[e] = tx; pts[e + 1] = ty;
    for (let i = n - 2; i >= 0; i--) pull(pts, i, i + 1, lens[i]);
    pts[0] = rx; pts[1] = ry;
    for (let i = 1; i < n; i++) pull(pts, i, i - 1, lens[i - 1]);
    if (Math.hypot(pts[e] - tx, pts[e + 1] - ty) < 0.01) break;
  }
  return Math.hypot(pts[e] - tx, pts[e + 1] - ty);
}
/** head at (x,y), body follows keeping link lengths (FABRIK's forward pass alone: snakes, eels, tails) */
export function dragChain(pts: number[], lens: readonly number[], x: number, y: number): void {
  pts[0] = x; pts[1] = y;
  for (let i = 1; i < pts.length / 2; i++) pull(pts, i, i - 1, lens[i - 1]);
}
function pull(p: number[], i: number, to: number, len: number): void {
  const bx = p[to * 2], by = p[to * 2 + 1]; let dx = p[i * 2] - bx, dy = p[i * 2 + 1] - by; let d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1e-6) { dx = 0; dy = 1; d = 1; }
  p[i * 2] = bx + dx / d * len; p[i * 2 + 1] = by + dy / d * len;
}
