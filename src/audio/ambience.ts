/** Samples the sand grid around the listener at ~4 Hz: ambient bed levels + how open the space is (reverb). */
import { IS_POWDER, M } from '../core/materials';
import type { BiomeId } from '../core/types';
import type { World } from '../sim/world';
import type { Mixer } from './graph';
import type { Sfx } from './sfx';

const DIRS = Array.from({ length: 8 }, (_, i) => [Math.cos((i / 8) * Math.PI * 2 + 0.2), Math.sin((i / 8) * Math.PI * 2 + 0.2)]);
/** WorldState.sandfall counts ticks since the pour began → 0..1 strength (a clear step at first, then swelling for ~40 s) */
export const pour = (ticks: number): number => (ticks > 0 ? Math.min(1, 0.35 + ticks / 3600) : 0);
interface Bed { v: number; pan: number }
export class Ambience {
  private acc = 999; open = 0.3; readonly fire: Bed = { v: 0, pan: 0 }; readonly water: Bed = { v: 0, pan: 0 }; readonly lava: Bed = { v: 0, pan: 0 }; readonly sand: Bed = { v: 0, pan: 0 };
  constructor(private mix: Mixer, private sfx: Sfx) {}
  update(w: World, x: number, y: number, dt: number): void {
    this.acc += dt; if (this.acc > 240 && w.grid) { this.acc = 0; this.probe(w, x, y); }
    const sf = pour(w.s.sandfall), b: BiomeId = w.s.info?.biome ?? 'hub';
    const bed = (k: string, name: string, q: Bed, max: number, rate = 1): void => { if (q.v > 0.01) this.sfx.loop('amb_' + k, name, q.v * max, { raw: true, pan: q.pan, keep: 0.4, tau: 0.35, rate }); };
    bed('fire', 'lp_fire', this.fire, 0.5); bed('water', 'lp_water', this.water, 0.3); bed('lava', 'lp_lava', this.lava, 0.5);
    bed('sand', 'lp_sand', { v: Math.max(this.sand.v, sf * 0.8), pan: this.sand.pan * (1 - sf) }, 0.42);
    this.sfx.loop('amb_wind', 'lp_wind', b === 'hub' ? 0.03 : 0.045 + 0.055 * this.open, { raw: true, keep: 0.4, tau: 1, rate: b === 'drowned' ? 0.75 : b === 'kiln' ? 0.6 : 1 });
    if (b === 'kiln' || b === 'drowned') this.sfx.loop('amb_hum', 'lp_hum', b === 'kiln' ? 0.05 : 0.03, { raw: true, keep: 0.4, tau: 1, rate: b === 'kiln' ? 1 : 0.75 });
  }
  private probe(w: World, x: number, y: number): void {
    const g = w.grid, sum = [0, 0, 0, 0], mx = [0, 0, 0, 0];
    for (let dy = -112; dy <= 112; dy += 14) for (let dx = -196; dx <= 196; dx += 14) {
      const px = Math.floor(x + dx + ((dy / 14) & 1) * 7), py = Math.floor(y + dy), m = g.get(px, py); let k = -1;
      if (m === M.FIRE) k = 0; else if (m === M.WATER && g.get(px, py - 9) === M.AIR) k = 1; else if (m === M.LAVA) k = 2; else if (IS_POWDER[m] && g.get(px, py + 2) === M.AIR && g.get(px, py - 6) !== M.STONE) k = 3;
      if (k < 0) continue; const f = 1 / (1 + (dx * dx + dy * dy) / 9000); sum[k] += f; mx[k] += f * dx;
    }
    const set = (b: Bed, i: number, full: number): void => { b.v = Math.min(1, Math.sqrt(sum[i] / full)); b.pan = sum[i] ? Math.max(-0.7, Math.min(0.7, mx[i] / sum[i] / 170)) : 0; };
    set(this.fire, 0, 7); set(this.water, 1, 5); set(this.lava, 2, 14); set(this.sand, 3, 9);
    let o = 0; for (const [dx, dy] of DIRS) o += Math.min(1, g.raycast(x, y, dx, dy, 220).t / 220); this.open += (o / 8 - this.open) * 0.5;
    const t = this.mix.ctx.currentTime; this.mix.caveRet.to(0.12 + 0.62 * this.open, t, 0.5); this.mix.roomRet.to(0.62 - 0.4 * this.open, t, 0.5);
  }
}
