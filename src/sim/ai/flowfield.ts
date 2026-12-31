/**
 * Flow fields over the coarse NAV grid: one Dijkstra from all living players, then any number of enemies just walk downhill.
 *  air    – 8-connected, for fliers
 *  ground – gravity-aware: solved backwards from the player over the moves a walker can really make
 *           (walk on support, fall anywhere, climb/jump only JUMP_CELLS above support, clumsy drifting across gaps)
 * Values are costs in half cells (STEP per straight cell); 65535 = unreachable.
 */
import { CHUNK, CHUNKS_X, NAV, NAV_H, NAV_W, WORLD_W } from '../../core/constants';
import { IS_SOLID, M } from '../../core/materials';
import type { FlowField, IWorld } from '../../core/types';
import type { Grid } from '../grid';

export const UNREACHABLE = 65535;
export const STEP = 2;
export const REBUILD = 20;
const JUMP_CELLS = 6, PER = CHUNK / NAV, N = NAV_W * NAV_H;
const OPEN = 1, FLOOR = 2, HAZARD = 4;

const cols = new Uint8Array(NAV); // scratch
/** Scan of one nav cell → flags. Pure function of the grid contents. Any (nearly) complete row or column of solids closes the
 *  cell, so thin ledges and walls that do not line up with the nav grid still separate their two sides. */
function scanCell(mat: Uint8Array, cx: number, cy: number): number {
  let solid = 0, plank = 0, haz = 0, closed = false;
  cols.fill(0);
  for (let y = 0; y < NAV; y++) {
    let i = (cy * NAV + y) * WORLD_W + cx * NAV, row = 0;
    for (let x = 0; x < NAV; x++, i++) {
      const m = mat[i];
      if (m === 0) continue;
      if (IS_SOLID[m]) { row++; cols[x]++; }
      else if (m === M.PLANK) plank++;
      else if (m === M.LAVA || m === M.ACID || m === M.FIRE) haz++;
    }
    if (row >= 6) closed = true;
    solid += row;
  }
  for (let x = 0; x < NAV; x++) if (cols[x] >= 6) closed = true;
  if (solid > 26) closed = true;
  return (closed ? FLOOR : OPEN) | (plank >= 4 ? FLOOR : 0) | (haz >= 6 ? HAZARD : 0);
}
interface Cache { ver: Uint32Array; flags: Uint8Array }
/** Memo only: entries are keyed by chunk version and are pure functions of the cells, so it can never change a result. */
const caches = new WeakMap<Uint8Array, Cache>();
export function navFlags(grid: Grid): Uint8Array {
  let c = caches.get(grid.mat);
  if (!c) { c = { ver: new Uint32Array(grid.chunkVer.length).fill(0xffffffff), flags: new Uint8Array(N) }; caches.set(grid.mat, c); }
  for (let k = 0; k < c.ver.length; k++) {
    if (c.ver[k] === grid.chunkVer[k]) continue;
    c.ver[k] = grid.chunkVer[k];
    const x0 = (k % CHUNKS_X) * PER, y0 = Math.floor(k / CHUNKS_X) * PER;
    for (let y = y0; y < y0 + PER; y++) for (let x = x0; x < x0 + PER; x++) c.flags[y * NAV_W + x] = scanCell(grid.mat, x, y);
  }
  return c.flags;
}

// scratch (fully rewritten on every use)
const height = new Uint8Array(N);
const BUCKETS = 32;
const buckets: number[][] = Array.from({ length: BUCKETS }, () => []);

/** Bucket-queue Dijkstra. `relax` pushes predecessors of a popped cell. */
function solve(seeds: number[], flags: Uint8Array, ground: boolean): Uint16Array {
  const d = new Uint16Array(N).fill(UNREACHABLE);
  for (const b of buckets) b.length = 0;
  let left = 0;
  for (const s of seeds) if (d[s] !== 0) { d[s] = 0; buckets[0].push(s); left++; }
  const put = (i: number, c: number): void => {
    if (flags[i] & HAZARD) c += 10;
    if (c < d[i]) { d[i] = c; buckets[c % BUCKETS].push(i); left++; }
  };
  for (let cost = 0; left > 0 && cost < 60000; cost++) {
    const b = buckets[cost % BUCKETS];
    for (let q = 0; q < b.length; q++) {
      const n = b[q]; left--;
      if (d[n] !== cost) continue;
      const x = n % NAV_W, y = (n - x) / NAV_W;
      const L = x > 0 && (flags[n - 1] & OPEN) !== 0, R = x < NAV_W - 1 && (flags[n + 1] & OPEN) !== 0;
      const U = y > 0 && (flags[n - NAV_W] & OPEN) !== 0, D = y < NAV_H - 1 && (flags[n + NAV_W] & OPEN) !== 0;
      if (!ground) {
        if (L) put(n - 1, cost + 2); if (R) put(n + 1, cost + 2);
        if (U) put(n - NAV_W, cost + 2); if (D) put(n + NAV_W, cost + 2);
        if (L && U && flags[n - NAV_W - 1] & OPEN) put(n - NAV_W - 1, cost + 3);
        if (R && U && flags[n - NAV_W + 1] & OPEN) put(n - NAV_W + 1, cost + 3);
        if (L && D && flags[n + NAV_W - 1] & OPEN) put(n + NAV_W - 1, cost + 3);
        if (R && D && flags[n + NAV_W + 1] & OPEN) put(n + NAV_W + 1, cost + 3);
      } else {
        // walkers are two cells high and slightly wider than one: demand headroom sideways and elbow room vertically
        if (L && U && flags[n - NAV_W - 1] & OPEN) put(n - 1, cost + side(height[n - 1]));
        if (R && U && flags[n - NAV_W + 1] & OPEN) put(n + 1, cost + side(height[n + 1]));
        if (U && (L && flags[n - NAV_W - 1] & OPEN || R && flags[n - NAV_W + 1] & OPEN)) put(n - NAV_W, cost + 2); // the cell above falls into n
        if (D && height[n] <= JUMP_CELLS && (L && flags[n + NAV_W - 1] & OPEN || R && flags[n + NAV_W + 1] & OPEN)) put(n + NAV_W, cost + 5); // the cell below jumps up into n
      }
    }
    b.length = 0;
  }
  return d;
}
const side = (h: number): number => (h <= 1 ? 2 : h <= JUMP_CELLS ? 4 : 14);

function seedsOf(w: IWorld, flags: Uint8Array): number[] {
  const out: number[] = [];
  for (const p of w.s.players) {
    if (p.hp <= 0 || p.state === 'dead') continue;
    const cx = Math.floor(p.x / NAV), cy = Math.floor(p.y / NAV);
    if (cx < 0 || cy < 0 || cx >= NAV_W || cy >= NAV_H) continue;
    for (let r = 0, found = false; r < 4 && !found; r++)
      for (let y = Math.max(0, cy - r); y <= Math.min(NAV_H - 1, cy + r); y++)
        for (let x = Math.max(0, cx - r); x <= Math.min(NAV_W - 1, cx + r); x++)
          if (flags[y * NAV_W + x] & OPEN) { out.push(y * NAV_W + x); found = true; }
  }
  return out;
}
export function solveAir(w: IWorld): Uint16Array { const f = navFlags(w.grid); return solve(seedsOf(w, f), f, false); }
export function solveGround(w: IWorld): Uint16Array {
  const f = navFlags(w.grid);
  for (let x = 0; x < NAV_W; x++) { // cells above the nearest support, 1 = standing
    let h = 255;
    for (let y = NAV_H - 1; y >= 0; y--) {
      const i = y * NAV_W + x;
      if (!(f[i] & OPEN)) h = 0;
      else if (f[i] & FLOOR) h = 1;
      else if (h < 255) h++;
      height[i] = h;
    }
  }
  return solve(seedsOf(w, f), f, true);
}
export const computeFlow = (w: IWorld): FlowField => ({ air: solveAir(w), ground: solveGround(w) });

/** Staggered refresh: each field once every REBUILD ticks. The flow object is replaced, never mutated (snapshots share it). */
export function updateFlow(w: IWorld): void {
  const s = w.s, k = s.tick % REBUILD;
  if (!s.flow) s.flow = computeFlow(w);
  else if (k === 0) s.flow = { air: solveAir(w), ground: s.flow.ground };
  else if (k === REBUILD / 2) s.flow = { air: s.flow.air, ground: solveGround(w) };
}

export function flowAt(f: Uint16Array, x: number, y: number): number {
  const cx = Math.floor(x / NAV), cy = Math.floor(y / NAV);
  return cx < 0 || cy < 0 || cx >= NAV_W || cy >= NAV_H ? UNREACHABLE : f[cy * NAV_W + cx];
}
/** Steepest descent `steps` cells ahead; returns the world point reached, or null when unreachable. */
export function flowTarget(f: Uint16Array, x: number, y: number, steps: number): { x: number; y: number } | null {
  let cx = Math.floor(x / NAV), cy = Math.floor(y / NAV);
  if (cx < 1 || cy < 1 || cx >= NAV_W - 1 || cy >= NAV_H - 1) return null;
  if (f[cy * NAV_W + cx] === UNREACHABLE) { // body overlaps a closed cell (uneven floor): start from an open one beside it, never from below
    if (f[(cy - 1) * NAV_W + cx] !== UNREACHABLE) cy--;
    else if (f[cy * NAV_W + cx - 1] !== UNREACHABLE) cx--; else if (f[cy * NAV_W + cx + 1] !== UNREACHABLE) cx++;
    else if (cy > 1 && f[(cy - 2) * NAV_W + cx] !== UNREACHABLE) cy -= 2; else return null;
    steps--;
  }
  let best = f[cy * NAV_W + cx];
  for (let s = 0; s < steps; s++) {
    let bx = cx, by = cy;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= NAV_W || ny >= NAV_H) continue;
      const i = ny * NAV_W + nx;
      if (dx && dy && (f[cy * NAV_W + nx] === UNREACHABLE || f[ny * NAV_W + cx] === UNREACHABLE)) continue; // no corner cutting
      if (f[i] < best) { best = f[i]; bx = nx; by = ny; }
    }
    if (bx === cx && by === cy) break;
    cx = bx; cy = by;
  }
  return best === UNREACHABLE ? null : { x: cx * NAV + NAV / 2, y: cy * NAV + NAV / 2 };
}
