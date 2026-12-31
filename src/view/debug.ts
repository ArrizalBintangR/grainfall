import type { CameraView, IBatch, IWorld } from '../core/types';
import { NAV, NAV_H, NAV_W } from '../core/constants';
/** flow-field arrows (blue = air, green = ground), hitboxes, velocity, line of sight */
export function drawDebug(b: IBatch, w: Pick<IWorld, 's' | 'grid'>, cam: CameraView): void {
  const s = w.s, hw = cam.w / cam.zoom / 2 + 8, hh = cam.h / cam.zoom / 2 + 8, x0 = cam.x - hw, x1 = cam.x + hw, y0 = cam.y - hh, y1 = cam.y + hh;
  const F = s.flow; if (F) for (let ny = Math.max(1, (y0 / NAV) | 0); ny < Math.min(NAV_H - 1, y1 / NAV); ny++) for (let nx = Math.max(1, (x0 / NAV) | 0); nx < Math.min(NAV_W - 1, x1 / NAV); nx++) {
    const i = ny * NAV_W + nx; for (const [f, c, o] of [[F.air, 0x4a90ff, -1], [F.ground, 0x50e080, 1]] as const) { const d = f[i]; if (d === 65535) continue; let best = d, bx = 0, by = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = f[i + dy * NAV_W + dx]; if (v < best) { best = v; bx = dx; by = dy; } } if (!bx && !by) continue; const l = Math.hypot(bx, by), cx = nx * NAV + NAV / 2, cy = ny * NAV + NAV / 2 + o; const ex = cx + bx / l * 3, ey = cy + by / l * 3; b.line(cx - bx / l * 2, cy - by / l * 2, ex, ey, 0.45, c, 0.4); b.glow(ex, ey, 1.4, c, 0.6); }
  }
  const box = (e: { x: number; y: number; w: number; h: number; vx: number; vy: number }, c: number): void => { if (e.x < x0 || e.x > x1 || e.y < y0 || e.y > y1) return; const l = e.x - e.w / 2, r = e.x + e.w / 2, t = e.y - e.h / 2, d = e.y + e.h / 2; b.line(l, t, r, t, 0.5, c, 0.9); b.line(l, d, r, d, 0.5, c, 0.9); b.line(l, t, l, d, 0.5, c, 0.9); b.line(r, t, r, d, 0.5, c, 0.9); b.line(e.x, e.y, e.x + e.vx * 6, e.y + e.vy * 6, 0.5, 0xffffff, 0.7); };
  for (const p of s.players) box(p, 0x59f0d8); for (const p of s.props) box(p, 0x8a8a9a); for (const p of s.pickups) box(p, 0xffcf4a); for (const p of s.projs) box(p, p.team ? 0xff4a4a : 0xffffff);
  for (const e of s.enemies) { box(e, 0xff5050); if (e.seg) for (let i = 0; i + 1 < e.seg.length; i += 2) b.line(e.seg[i] - 1, e.seg[i + 1], e.seg[i] + 1, e.seg[i + 1], 2, 0xff5050, 0.7); const p = s.players[e.target] ?? s.players[0]; if (p && Math.hypot(p.x - e.x, p.y - e.y) < 260) { const los = w.grid.los(e.x, e.y, p.x, p.y); b.line(e.x, e.y, p.x, p.y, 0.4, los ? 0x50ff70 : 0xff4040, los ? 0.5 : 0.22); } }
}
