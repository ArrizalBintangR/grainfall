/** Small deterministic arena on the real grid/physics/combat, without the full World: enough to exercise every brain. */
import { WORLD_H, WORLD_W } from '../src/core/constants';
import { M } from '../src/core/materials';
import { Rng } from '../src/core/rng';
import type { BiomeId, IWorld, PInput, PlayerEnt, SimEvent } from '../src/core/types';
import { updateAIGlobal, updateEnemy } from '../src/sim/ai';
import { noStatus } from '../src/sim/combat';
import { Grid } from '../src/sim/grid';
import { moveBody } from '../src/sim/physics';
import { stepProjs } from '../src/sim/projectiles';
import { stepProps } from '../src/sim/props';
import { stepRopes } from '../src/sim/ropes';
import { stepSand } from '../src/sim/sand';

export const FLOOR = 400, X0 = 300, X1 = 700, Y0 = 220;
export function arena(biome: BiomeId = 'amber', floor = 1, build?: (g: Grid) => void): IWorld {
  const mat = new Uint8Array(WORLD_W * WORLD_H).fill(M.STONE), aux = new Uint8Array(mat.length);
  for (let y = Y0; y < FLOOR; y++) for (let x = X0; x < X1; x++) mat[y * WORLD_W + x] = 0;
  const grid = Grid.fromLevel(mat, aux); build?.(grid);
  const events: SimEvent[] = [];
  const w = {
    grid, rng: new Rng(7), events,
    s: { tick: 0, seed: 1, rng: 7, mode: 'run', loop: 0, floor, floorTick: 0, phase: 'play', phaseT: 0, hitstop: 0, nextId: 1, exitOpen: false, sandfall: 0, rewinding: 0,
      players: [], enemies: [], projs: [], props: [], pickups: [], ropes: [], echoes: [], noise: { x: 0, y: 0, t: -999, r: 0 }, flow: null,
      info: { biome, floor, name: '', boss: null, spawn: { x: 0, y: 0 }, exit: { x: 0, y: 0 }, rooms: [{ x: X0, y: Y0, w: X1 - X0, h: FLOOR - Y0, kind: 'boss' }], lights: [], decor: [] } },
    emit(e: SimEvent) { events.push(e); }, newId() { return w.s.nextId++; },
  } as unknown as IWorld;
  return w;
}
export function addPlayer(w: IWorld, x: number, y = FLOOR - 9): PlayerEnt {
  const p = { id: w.newId(), idx: w.s.players.length, x, y, px: x, py: y, vx: 0, vy: 0, w: 8, h: 18, face: 1, ground: true, wall: 0, liquid: 0, drop: 0, state: 'idle', stT: 0, prevB: 0, aim: 0,
    hp: 1e6, invuln: 0, flash: 0, dashT: 0, chrono: 0, kills: 0, dmgDealt: 0, loadout: {}, blessings: [], st: noStatus(), flasks: 0,
    stats: { maxHp: 1e6, armor: 0, lampR: 90, thorns: 0, immune: [], flags: [], lifesteal: 0, burn: 0, shock: 0, frost: 0, explodeMul: 1, digMul: 1 } } as unknown as PlayerEnt;
  w.s.players.push(p); return p;
}
export function step(w: IWorld, input?: Partial<PInput> & { vx?: number; jump?: boolean }): void {
  const s = w.s; w.events.length = 0; s.tick++; s.floorTick++;
  for (const p of s.players) {
    p.px = p.x; p.py = p.y; if (p.invuln > 0) p.invuln--;
    p.vx += ((input?.vx ?? 0) - p.vx) * 0.3; if (input?.jump && p.ground) p.vy = -4.5; p.vy = Math.min(6, p.vy + 0.25); moveBody(w, p, { step: 4 });
  }
  updateAIGlobal(w);
  for (const e of s.enemies) { e.px = e.x; e.py = e.y; if (e.invuln > 0) e.invuln--; if (e.hp > 0) updateEnemy(w, e); }
  stepProjs(w); stepProps(w); stepRopes(w);
  s.enemies = s.enemies.filter((e) => e.hp > 0);
  stepSand(w.grid, s.tick, () => {});
}
/** order-sensitive digest of everything the AI touches */
export function digest(w: IWorld): string { return JSON.stringify([w.s.enemies, w.s.projs, w.s.players.map((p) => [p.x, p.y, p.hp]), w.rng.s]) + w.grid.hash(); }
