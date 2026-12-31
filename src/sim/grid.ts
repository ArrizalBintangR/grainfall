import type { GridSnap } from '../core/types';
/** STUB — owner: SAND agent. Signatures are contract; implement fully. */
export class Grid {
  mat!: Uint8Array;            // WORLD_W*WORLD_H row-major
  /** powders: tint 0..255; gas/fire: life ticks; conductors(liquid/metal): charge ticks; other static: accumulated damage */
  aux!: Uint8Array;
  /** bumped whenever any cell in chunk changes. Used for snapshots (CoW), GPU uploads, nav. */
  chunkVer!: Uint32Array;
  /** chunk needs simulation */
  awake!: Uint8Array;
  rng = 1;
  static fromLevel(mat: Uint8Array, aux: Uint8Array): Grid { throw new Error('stub'); }
  /** out of bounds reads return BEDROCK */
  get(x: number, y: number): number { throw new Error('stub'); }
  getAux(x: number, y: number): number { throw new Error('stub'); }
  /** writes cell, wakes chunk + neighbours, bumps version. x,y are floored. aux default: sensible per material */
  set(x: number, y: number, m: number, aux?: number): void { throw new Error('stub'); }
  solid(x: number, y: number): boolean { throw new Error('stub'); }
  /** any solid cell in the rect [x0,x1)×[y0,y1) */
  rectSolid(x0: number, y0: number, x1: number, y1: number): boolean { throw new Error('stub'); }
  /** DDA ray through solids. Returns hit info; t=distance (maxDist if none). (nx,ny)=surface normal */
  raycast(x: number, y: number, dx: number, dy: number, maxDist: number): { hit: boolean; x: number; y: number; t: number; nx: number; ny: number; mat: number } { throw new Error('stub'); }
  /** line of sight between points: solids block; dense smoke also blocks */
  los(x0: number, y0: number, x1: number, y1: number): boolean { throw new Error('stub'); }
  /** remove destructible cells with hardness < power (falls off to edge). Part turns to SAND/rubble powder. GUNPOWDER/oil/gas ignite when fire=true. returns cells removed & dominant material */
  carve(x: number, y: number, r: number, power: number, fire: boolean): { n: number; mat: number } { throw new Error('stub'); }
  /** place material into AIR (or replace gas/fire) cells in circle; p=fill probability */
  fill(x: number, y: number, r: number, m: number, p: number): number { throw new Error('stub'); }
  /** remove all cells of material m in circle, returning count (grain vacuum, drinking) */
  take(x: number, y: number, r: number, m: number, max: number): number { throw new Error('stub'); }
  /** electrify connected conductors near point; energy = flood size */
  zap(x: number, y: number, r: number, energy: number): number { throw new Error('stub'); }
  /** ignite flammables in circle, boil/melt water/ice; returns ignited count */
  ignite(x: number, y: number, r: number): number { throw new Error('stub'); }
  /** freeze water→ice, lava→stone, extinguish fire in circle */
  freeze(x: number, y: number, r: number): number { throw new Error('stub'); }
  /** material histogram of a rect: calls cb(mat, count) — used for hazards touching a body */
  sample(x0: number, y0: number, x1: number, y1: number, out: Uint16Array /* len MAT_COUNT, zeroed by callee */): void { throw new Error('stub'); }
  /** copy-on-write per chunk: unchanged chunks share the previous snapshot's arrays */
  save(): GridSnap { throw new Error('stub'); }
  /** only rewrites chunks that differ; bumps their chunkVer */
  load(s: GridSnap): void { throw new Error('stub'); }
  hash(): number { throw new Error('stub'); }
}
