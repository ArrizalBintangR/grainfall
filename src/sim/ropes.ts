import { WORLD_W } from '../core/constants';
import { M } from '../core/materials';
import type { IWorld, RopeEnt } from '../core/types';

const SEG = 7, ITER = 4;
export function makeRope(w: IWorld, x: number, y: number, length: number, prop: number): RopeEnt {
  const n = Math.max(2, Math.round(length / SEG)) + 1, seg = length / (n - 1), pts: number[] = [];
  for (let i = 0; i < n; i++) pts.push(x, y + i * seg, x, y + i * seg);
  const r: RopeEnt = { id: w.newId(), pts, seg, prop, burning: 0, cut: false };
  w.s.ropes.push(r); return r;
}
/** Cut at point k: the stub stays, everything below (and the load) falls. */
export function cutRope(w: IWorld, r: RopeEnt, k: number): void {
  if (r.cut) return;
  r.cut = true;
  const i = Math.max(1, Math.min(k, r.pts.length / 4 - 1)) * 4;
  w.emit({ t: 'break', x: r.pts[i], y: r.pts[i + 1], s: 'rope', id: r.id });
  release(w, r); r.pts.length = Math.max(8, i);
}
function release(w: IWorld, r: RopeEnt): void {
  if (!r.prop) return;
  for (const p of w.s.props) if (p.id === r.prop) { p.rope = 0; p.data = Math.max(p.data, 1); break; }
  r.prop = 0;
}
/** cuts ropes crossing the segment; returns true if any was cut */
export function cutRopesSeg(w: IWorld, x: number, y: number, dx: number, dy: number, rad: number): boolean {
  let any = false; const l2 = dx * dx + dy * dy || 1;
  for (const r of w.s.ropes) {
    if (r.cut) continue;
    const p = r.pts;
    for (let i = 4; i < p.length; i += 4) for (let h = 0; h < 2; h++) { // point and midpoint
      const px = h ? (p[i] + p[i - 4]) / 2 : p[i], py = h ? (p[i + 1] + p[i - 3]) / 2 : p[i + 1];
      let t = ((px - x) * dx + (py - y) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ox = x + dx * t - px, oy = y + dy * t - py;
      if (ox * ox + oy * oy < rad * rad) { cutRope(w, r, i / 4); any = true; i = 1e9; break; }
    }
  }
  return any;
}
export function cutRopesCircle(w: IWorld, x: number, y: number, r: number, fire: boolean): void {
  for (const o of w.s.ropes) for (let i = 4; i < o.pts.length; i += 4) {
    const dx = o.pts[i] - x, dy = o.pts[i + 1] - y, d2 = dx * dx + dy * dy;
    if (d2 > r * r * 2.5) continue;
    if (d2 < r * r && !o.cut) { cutRope(w, o, i / 4); break; }
    if (fire && o.burning === 0 && d2 < r * r) o.burning = 1;
    const d = Math.sqrt(d2) || 1; o.pts[i + 2] -= dx / d * 1.5; o.pts[i + 3] -= dy / d;
  }
}
export function stepRopes(w: IWorld): void {
  const s = w.s, g = w.grid, mat = g.mat;
  for (const r of s.ropes) {
    const p = r.pts;
    if (r.cut && r.prop) release(w, r); // someone else (AI) flagged it
    // anchor lost?
    if (!r.cut && (s.tick + r.id) % 16 === 0 && !g.solid(p[0], p[1] - 1) && !g.solid(p[0], p[1]) && !g.solid(p[0], p[1] - 3)) cutRope(w, r, 1);
    for (let i = 4; i < p.length; i += 4) {
      const x = p[i], y = p[i + 1];
      p[i] = x + (x - p[i + 2]) * 0.985; p[i + 1] = y + (y - p[i + 3]) * 0.985 + 0.16; p[i + 2] = x; p[i + 3] = y;
    }
    for (const b of s.players) { // brushing past makes it swing
      if (Math.abs(b.vx) < 0.4 || Math.abs(b.x - p[0]) > 60 || b.y < p[1] - 10 || b.y > p[p.length - 3] + 14) continue;
      for (let i = 4; i < p.length; i += 4) if (Math.abs(p[i] - b.x) < 6 && Math.abs(p[i + 1] - b.y) < 11) p[i + 2] -= b.vx * 0.12;
    }
    for (let k = 0; k < ITER; k++) for (let i = 4; i < p.length; i += 4) {
      const dx = p[i] - p[i - 4], dy = p[i + 1] - p[i - 3], d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - r.seg) / d;
      if (i === 4) { p[i] -= dx * f; p[i + 1] -= dy * f; }
      else { p[i] -= dx * f * 0.5; p[i + 1] -= dy * f * 0.5; p[i - 4] += dx * f * 0.5; p[i - 3] += dy * f * 0.5; }
    }
    // fire
    if ((s.tick + r.id) % 4 === 0 && r.burning === 0) for (let i = 4; i < p.length; i += 4) {
      const x = Math.floor(p[i]), y = Math.floor(p[i + 1]); if (x < 1 || y < 1 || x >= WORLD_W - 1 || y >= 638) continue;
      const m = mat[y * WORLD_W + x];
      if (m === M.FIRE || m === M.LAVA) { r.burning = 1; w.emit({ t: 'ignite', x: p[i], y: p[i + 1], s: 'rope', id: r.id, n: 3 }); break; }
    }
    if (r.burning > 0) {
      r.burning++;
      const m = p.length / 4, k = 1 + ((r.burning >> 2) % (m - 1));
      if (r.burning % 5 === 0 && g.get(p[k * 4], p[k * 4 + 1]) === M.AIR) g.set(p[k * 4], p[k * 4 + 1], M.FIRE);
      if (r.burning > 100 && !r.cut) cutRope(w, r, k);
      if (r.burning > 170) p.length = 8;
    }
  }
  s.ropes = s.ropes.filter((r) => !(r.cut && r.burning > 170));
}
