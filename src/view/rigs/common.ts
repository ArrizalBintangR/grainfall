import type { IBatch, WorldState } from '../../core/types';
import type { Grid } from '../../sim/grid';
import type { Particles } from '../particles';
import { damp, quadInOut } from '../ease';
import { ik2, type IK2 } from '../ik';
import { groundY, type Pen } from '../util';
/** Everything a rig may read or draw with. dt/t in seconds (dt is ~0 during hitstop so poses freeze with the sim). */
export interface Env {
  b: IBatch; pen: Pen; g: Grid; s: WorldState; dt: number; t: number; a: number; parts: Particles; wind: number; rewind: boolean;
  /** cosmetic light */ light(x: number, y: number, r: number, color: number, i: number, shadow?: boolean): void;
}
const J: IK2 = { jx: 0, jy: 0, ex: 0, ey: 0 };
/** draws a two-bone limb from a to t; returns the reached end in `end` */
export const end = { x: 0, y: 0, jx: 0, jy: 0 };
export function limb(p: Pen, ax: number, ay: number, tx: number, ty: number, l1: number, l2: number, bend: number, r0: number, r1: number, r2: number, c1: number, c2: number, glow = 0, metal = 0): void {
  ik2(ax, ay, tx, ty, l1, l2, bend, J); p.cap(J.jx, J.jy, r1, J.ex, J.ey, r2, c2, glow, metal); p.cap(ax, ay, r0, J.jx, J.jy, r1, c1, glow, metal);
  end.x = J.ex; end.y = J.ey; end.jx = J.jx; end.jy = J.jy;
}
export interface Foot { x: number; y: number; lx: number; ly: number; planted: boolean; u: number; ang: number }
const foot = (): Foot => ({ x: 0, y: 0, lx: 0, ly: 0, planted: false, u: 1, ang: 0 });
/** Procedural two-legged gait: stance feet stay glued to the terrain they were raycast onto, swing feet arc to the predicted landing spot. */
export class Biped {
  f: [Foot, Foot] = [foot(), foot()]; phase = 0; moving = 0; /** fires when a foot lands */ onStep?: (x: number, y: number) => void;
  reset(x: number, base: number): void { for (let i = 0; i < 2; i++) { const f = this.f[i]; f.x = f.lx = x + (i ? 1.6 : -1.6); f.y = f.ly = base; f.planted = true; f.u = 1; } }
  /** x = body x, base = sole height, v = units/s along x */
  ground(g: Grid, dt: number, x: number, base: number, v: number, stance: number, strideK: number, lift: number): void {
    const sp = Math.abs(v), dir = v < 0 ? -1 : 1; this.moving = damp(this.moving, sp > 5 ? 1 : 0, 12, dt);
    const at = (fx: number): number => { const y = groundY(g, fx, base - 6, base + 8); return Number.isNaN(y) ? base : y; };
    if (sp > 5) {
      const stride = (11 + sp * 0.085) * strideK, duty = sp > 70 ? 0.42 : 0.58; this.phase = (this.phase + sp * dt / stride) % 1;
      for (let i = 0; i < 2; i++) {
        const f = this.f[i], ph = (this.phase + i * 0.5) % 1, land = x + dir * stride * duty * 0.5;
        if (ph < duty) { if (!f.planted) { f.planted = true; f.x = land - dir * stride * ph; f.y = at(f.x); f.u = 1; this.onStep?.(f.x, f.y); } f.ang = damp(f.ang, 0, 20, dt); }
        else { if (f.planted) { f.planted = false; f.lx = f.x; f.ly = f.y; } const u = (ph - duty) / (1 - duty), e = quadInOut(u); f.u = u; f.x = f.lx + (land - f.lx) * e; f.y = f.ly + (at(land) - f.ly) * u - Math.sin(u * Math.PI) * lift * Math.min(1, sp / 50); f.ang = (u < 0.5 ? 0.8 : -0.35) * dir * Math.sin(u * Math.PI); }
      }
    } else for (let i = 0; i < 2; i++) {
      const f = this.f[i], o = this.f[1 - i], tx = x + (i ? stance : -stance);
      if (f.planted) { if (Math.abs(f.x - tx) > 2.4 && o.planted) { f.planted = false; f.lx = f.x; f.ly = f.y; f.u = 0; } else f.y = damp(f.y, at(f.x), 25, dt); f.ang = damp(f.ang, 0, 20, dt); }
      else { if (f.u >= 1) { f.u = 0; f.lx = f.x; f.ly = f.y; } f.u = Math.min(1, f.u + dt / 0.13); f.x = f.lx + (tx - f.lx) * quadInOut(f.u); f.y = f.ly + (at(tx) - f.ly) * f.u - Math.sin(f.u * Math.PI) * 1.6; if (f.u >= 1) { f.planted = true; f.x = tx; f.y = at(tx); } }
    }
  }
  /** airborne: feet chase given targets */
  air(dt: number, i: 0 | 1, x: number, y: number, ang: number, rate = 16): void { const f = this.f[i]; f.planted = false; f.u = 1; f.x = damp(f.x, x, rate, dt); f.y = damp(f.y, y, rate, dt); f.ang = damp(f.ang, ang, rate, dt); }
  shift(dx: number, dy: number): void { for (const f of this.f) { f.x += dx; f.y += dy; } }
}
/** small pseudo-random blink: 1 open … 0 closed */
export function blink(t: number, seed: number): number { const c = (t * 0.31 + seed * 0.37) % 1; return c < 0.035 ? Math.abs(c / 0.0175 - 1) : 1; }
