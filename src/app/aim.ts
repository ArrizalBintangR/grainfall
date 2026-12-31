import { Btn, type PInput, type PlayerEnt, type ProjSpec, type WorldState } from '../core/types';
import { itemById } from '../data/items';
import type { Grid } from '../sim/grid';
import { quantAim } from './input';

const RANGE = 230;
/** Aim for people without a mouse: S / W point down / up, otherwise the nearest visible enemy, otherwise straight ahead.
 *  Runs on the local input only, so co-op peers just receive the resulting angle. */
export class AimAssist {
  private target = 0;
  aim(s: WorldState, grid: Grid, p: PlayerEnt, inp: PInput): number {
    const b = inp.b, oy = p.y - 3;
    const side = b & Btn.LEFT ? -1 : b & Btn.RIGHT ? 1 : 0;
    if (b & Btn.DOWN) return quantAim(side, 1); // digging and shooting down is always deliberate
    if (b & Btn.DASH && !side && !(b & Btn.UP)) return quantAim(p.face, 0); // a plain dash goes forward, not into the enemy
    let best = Infinity, tx = 0, ty = 0, id = 0;
    const look = (i: number, x: number, y: number, bias: number): void => {
      const d = Math.hypot(x - p.x, y - oy) * (i === this.target ? 0.7 : 1) * bias; // stick to the current target
      if (d < best && d < RANGE && grid.los(p.x, oy, x, y)) { best = d; tx = x; ty = y; id = i; }
    };
    for (const e of s.enemies) if (e.hp > 0) {
      look(e.id, e.x, e.y, (e.x - p.x) * p.face < 0 ? 1.25 : 1);
      if (e.seg) for (let k = 0; k + 1 < e.seg.length; k += 4) look(e.id, e.seg[k], e.seg[k + 1], 1);
    }
    this.target = id;
    if (!id) return b & Btn.UP ? quantAim(side, -1) : quantAim(side || p.face, 0);
    const it = p.loadout[b & Btn.ALT && !(b & Btn.ATTACK) ? 'tool' : 'weapon'], pr = it && itemById(it.id)?.weapon?.proj;
    return quantAim(tx - p.x, ty - oy - (pr ? lob(pr, Math.hypot(tx - p.x, ty - oy)) : 0));
  }
}
/** how far above the target to aim so that an arcing shot lands on it */
export function lob(pr: ProjSpec, d: number): number {
  const t = d / Math.max(0.5, pr.speed);
  return Math.min(0.8 * d, 0.5 * pr.grav * t * t);
}
