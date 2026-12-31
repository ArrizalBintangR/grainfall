import type { CameraView } from '../core/types';
import { WORLD_H, WORLD_W } from '../core/constants';
import { clamp, Critical, damp, smoothstep, Spring } from './ease';
import { noise1 } from './util';
export interface CamTarget { x: number; y: number; vx: number; vy: number; ground: boolean; aim: number }
export interface CamRect { x: number; y: number; w: number; h: number }
export const DEAD_X = 12, DEAD_UP = 34, DEAD_DOWN = 12, LOOK_V = 44, LOOK_AIM = 20;
/** Dead zone → look-ahead → critically damped follow → clamp → trauma² shake. Units: world units and seconds. */
export class Camera {
  readonly view: CameraView = { x: 0, y: 0, w: 384, h: 216, rot: 0, zoom: 1 };
  /** unshaken position */ x = 0; y = 0;
  trauma = 0; t = 0; shakeK = 1; zoomTo = 1;
  private fx = 0; private fy = 0; private lead = new Critical(0, 3.2); private aimX = 0; private aimY = 0;
  private sx = new Critical(0, 7.5); private sy = new Critical(0, 6.5); private zoom = new Critical(1, 5); private dip = new Spring(0, 0, 3.2, 0.55); private kx = new Spring(0, 0, 6, 0.6); private ky = new Spring(0, 0, 6, 0.6); private punch = new Spring(0, 0, 4, 0.6);
  private bossK = 0;
  baseW = 384; baseH = 216;
  setSize(w: number, h: number): void { this.baseW = w; this.baseH = h; }
  snap(x: number, y: number): void { this.fx = x; this.fy = y; this.sx.snap(x); this.sy.snap(y); this.lead.snap(0); this.aimX = this.aimY = 0; this.x = this.view.x = x; this.y = this.view.y = y; this.trauma = 0; this.dip.x = this.dip.v = 0; }
  shake(k: number): void { this.trauma = Math.min(1, this.trauma + k); }
  kick(x: number, y: number): void { this.kx.kick(x * 22); this.ky.kick(y * 22); }
  land(v: number): void { this.dip.kick(clamp(v, 0, 9) * 11); }
  punchZoom(k: number): void { this.punch.kick(k); }
  update(dt: number, p: CamTarget, bounds: CamRect | null, boss: { x: number; y: number } | null, dead = false): CameraView {
    this.t += dt;
    if (Math.hypot(p.x - this.fx, p.y - this.fy) > 170) this.snap(p.x, p.y);
    // dead zone
    if (p.x > this.fx + DEAD_X) this.fx = p.x - DEAD_X; else if (p.x < this.fx - DEAD_X) this.fx = p.x + DEAD_X;
    if (p.ground) this.fy = damp(this.fy, p.y, 7, dt); // platform snap: vertical follow only commits once standing
    else if (p.y < this.fy - DEAD_UP) this.fy = p.y + DEAD_UP; else if (p.y > this.fy + DEAD_DOWN) this.fy = p.y - DEAD_DOWN;
    // look-ahead
    const lead = this.lead.update(clamp(p.vx * 26, -LOOK_V, LOOK_V), dt);
    this.aimX = damp(this.aimX, Math.cos(p.aim) * LOOK_AIM, 4, dt); this.aimY = damp(this.aimY, Math.sin(p.aim) * LOOK_AIM * 0.8, 4, dt);
    const fall = clamp((p.vy - 2.5) * 12, 0, 46);
    let tx = this.fx + lead + this.aimX, ty = this.fy + this.aimY - 10 + fall, z = this.zoomTo;
    // boss framing
    this.bossK = damp(this.bossK, boss ? 1 : 0, 2.2, dt);
    if (boss) { const d = Math.hypot(boss.x - p.x, boss.y - p.y); const k = 0.42 * this.bossK * (1 - smoothstep(260, 420, d)); tx += (boss.x - tx) * k; ty += (boss.y - ty) * k; z *= 1 - 0.17 * this.bossK * smoothstep(60, 190, d); }
    if (dead) z *= 1.35;
    z = this.zoom.update(z, dt); z *= 1 + this.punch.update(dt);
    const v = this.view, vw = this.baseW / z, vh = this.baseH / z; v.w = this.baseW; v.h = this.baseH; v.zoom = z; // renderer shows w/zoom × h/zoom
    let x = this.sx.update(tx, dt), y = this.sy.update(ty, dt) + this.dip.update(dt);
    // never let the player leave the frame
    const mx = vw * 0.36, my = vh * 0.34; x = clamp(x, p.x - mx, p.x + mx); y = clamp(y, p.y - my, p.y + my);
    const b = bounds ?? { x: 0, y: 0, w: WORLD_W, h: WORLD_H };
    x = b.w <= vw ? b.x + b.w / 2 : clamp(x, b.x + vw / 2, b.x + b.w - vw / 2); y = b.h <= vh ? b.y + b.h / 2 : clamp(y, b.y + vh / 2, b.y + b.h - vh / 2);
    this.x = x; this.y = y;
    // trauma² shake
    this.trauma = Math.max(0, this.trauma - dt * 1.5); const s = this.trauma * this.trauma * this.shakeK, f = this.t * 24;
    v.x = x + noise1(f, 1) * 11 * s + this.kx.update(dt) * this.shakeK; v.y = y + noise1(f, 2) * 9 * s + this.ky.update(dt) * this.shakeK; v.rot = noise1(f * 0.8, 3) * 0.045 * s;
    return v;
  }
}
