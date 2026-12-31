import { WORLD_H, WORLD_W } from '../src/core/constants';
import { IS_POWDER, IS_SOLID, M } from '../src/core/materials';
import { Rng } from '../src/core/rng';
import { NO_INPUT, type Loadout, type PInput } from '../src/core/types';
import { World } from '../src/sim/world';

export const W = WORLD_W;
export const inp = (b = 0, ang = 0, c = 0): PInput => ({ b, a: Math.round((((ang % 6.283185) + 6.283185) % 6.283185) / 6.283185 * 4096) & 4095, c });
/** hub world stripped to a flat arena: floor at y=400, everything else air */
export const FLOOR = 400;
export function arena(loadout: Loadout = {}, n = 1, lvl = 1): World {
  const w = new World({ seed: 7, mode: 'hub', loop: 0, floor: 0, players: Array.from({ length: n }, () => ({ loadout, level: lvl, xp: 0 })) });
  for (let y = 0; y < WORLD_H; y++) for (let x = 0; x < WORLD_W; x++) { const m = y >= FLOOR || x < 4 || x >= WORLD_W - 4 || y < 4 ? M.BEDROCK : M.AIR; if (w.grid.get(x, y) !== m) w.grid.set(x, y, m); }
  w.s.props = []; w.s.ropes = []; w.s.enemies = []; w.hist = []; w.s.floor = 1;
  w.s.players.forEach((p, i) => { p.x = p.px = 300 + i * 30; p.y = p.py = FLOOR - 9; p.vx = p.vy = 0; p.liquid = 0; p.invuln = 0; });
  run(w, 5); return w;
}
export function run(w: World, n: number, i: PInput | ((t: number) => PInput) = NO_INPUT): void {
  for (let t = 0; t < n; t++) { const q = typeof i === 'function' ? i(t) : i; w.step(w.s.players.map(() => q)); }
}
export function embedded(w: World, idx = 0): number { // static solid cells inside the hitbox
  const p = w.s.players[idx]; let n = 0;
  for (let y = Math.floor(p.y - p.h / 2 + 0.001); y < Math.ceil(p.y + p.h / 2 - 0.001); y++) for (let x = Math.floor(p.x - p.w / 2 + 0.001); x < Math.ceil(p.x + p.w / 2 - 0.001); x++) { const m = w.grid.get(x, y); if (IS_SOLID[m] && !IS_POWDER[m]) n++; }
  return n;
}
/** plausible frantic player: held keys change every few ticks */
export function monkey(seed: number, rewind = true): (t: number) => PInput {
  const r = new Rng(seed); let b = 0, a = 0, left = 0;
  return () => {
    if (left-- <= 0) {
      left = r.int(2, 26); b = 0;
      b |= r.chance(0.6) ? 2 : r.chance(0.6) ? 1 : 0;
      if (r.chance(0.35)) b |= 16; if (r.chance(0.12)) b |= 4; if (r.chance(0.12)) b |= 8; if (r.chance(0.55)) b |= 32; if (r.chance(0.25)) b |= 64;
      if (r.chance(0.2)) b |= 128; if (rewind && r.chance(0.05)) b |= 256; if (r.chance(0.1)) b |= 512; if (r.chance(0.05)) b |= 1024; a = r.int(0, 4095);
    }
    return { b, a, c: r.chance(0.1) ? r.int(1, 4) : 0 };
  };
}
export function finite(w: World): string | null {
  const s = w.s;
  for (const [k, l] of Object.entries({ players: s.players, enemies: s.enemies, projs: s.projs, props: s.props, pickups: s.pickups }))
    for (const e of l as any[]) for (const f of ['x', 'y', 'vx', 'vy', 'hp', 'px', 'py', 'chrono', 'grains', 'xp']) if (f in e && !Number.isFinite(e[f])) return `${k} ${e.type ?? e.idx} ${f}=${e[f]}`;
  for (const r of s.ropes) for (const v of r.pts) if (!Number.isFinite(v)) return 'rope';
  return null;
}
