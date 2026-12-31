import type { GridSnap } from '../core/types';
import { CHUNK, CHUNKS_X, CHUNKS_Y, WORLD_H, WORLD_W } from '../core/constants';
import { IS_GAS, IS_POWDER, IS_SOLID, M, MATS, MAT_COUNT } from '../core/materials';

// Index maths relies on power-of-two sizes: i = y<<10 | x, chunk = (i>>15)<<5 | (i>>5)&31.
if (WORLD_W !== 1024 || CHUNK !== 32) throw new Error('grid.ts assumes WORLD_W=1024, CHUNK=32');
const W = WORLD_W, H = WORLD_H, CN = CHUNKS_X * CHUNKS_Y;

export const HARD = new Uint8Array(256).fill(255);
export const FLAM = new Float32Array(256);
export const CONDUCTS = new Uint8Array(256);
/** FIRE life given to a burning cell. Above FIRE_FREE a fire is "anchored" (it is burning fuel and stays put). */
export const BURN = new Uint8Array(256);
export const FIRE_FREE = 30;
for (const m of MATS) {
  HARD[m.id] = m.hardness; FLAM[m.id] = m.flammable; CONDUCTS[m.id] = m.conducts ? 1 : 0;
  BURN[m.id] = Math.min(255, m.burnLife);
}
/** cells of smoke along a sight line that make it opaque */
const SMOKE_BLOCK = 10;

// Scratch (never observable between calls).
const mark = new Uint32Array(W * H); let markId = 0;
const queue = new Int32Array(W * H);
const count = new Int32Array(MAT_COUNT);

/** position-stable cheap hash → 0..255 */
export function tint(i: number): number {
  let h = Math.imul(i, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); return (h >>> 21) & 255;
}
/** sensible aux for a freshly created cell */
export function defaultAux(m: number, i: number): number {
  if (IS_POWDER[m]) return tint(i);
  if (m === M.FIRE) return 14 + (tint(i) & 15);
  if (m === M.SMOKE) return 80 + (tint(i) & 63);
  if (m === M.STEAM) return 130 + (tint(i) & 63);
  if (m === M.GAS) return 255;
  return 0;
}

export class Grid {
  mat: Uint8Array;            // WORLD_W*WORLD_H row-major
  /** powders: tint 0..255; gas/fire: life ticks; conductors(liquid/metal): charge ticks; other static: accumulated damage */
  aux: Uint8Array;
  /** bumped whenever any cell in chunk changes. Used for snapshots (CoW), GPU uploads, nav. */
  chunkVer = new Uint32Array(CN);
  /** chunk needs simulation */
  awake = new Uint8Array(CN);
  rng = 1;

  private readonly mat32: Uint32Array;
  private readonly aux32: Uint32Array;
  /** snapshot arrays holding the live contents of chunk c, valid while refVer[c] === chunkVer[c] */
  private readonly refMat: Uint8Array[] = new Array(CN);
  private readonly refAux: Uint8Array[] = new Array(CN);
  private readonly refVer = new Uint32Array(CN);
  private readonly chHash = new Uint32Array(CN);
  private readonly chHashVer = new Uint32Array(CN);

  constructor() {
    this.mat = new Uint8Array(W * H); this.aux = new Uint8Array(W * H);
    this.mat32 = new Uint32Array(this.mat.buffer); this.aux32 = new Uint32Array(this.aux.buffer);
    this.chunkVer.fill(1); // 0 in refVer/chHashVer means "no cache"
  }

  /** copies the arrays; everything starts awake and settles by itself */
  static fromLevel(mat: Uint8Array, aux: Uint8Array): Grid {
    const g = new Grid();
    g.mat.set(mat); g.aux.set(aux); g.awake.fill(1);
    let h = 0x1234567;
    for (let i = 0; i < g.mat32.length; i += 7) h = Math.imul(h ^ g.mat32[i], 0x01000193);
    g.rng = (h >>> 0) || 1;
    // gas/fire without a life would vanish on the first tick
    for (let i = 0; i < W * H; i++) if (IS_GAS[g.mat[i]] && g.aux[i] === 0) g.aux[i] = defaultAux(g.mat[i], i);
    return g;
  }

  /** xorshift32 → [0,1). State lives in this.rng (never 0). */
  private rnd(): number {
    let r = this.rng | 0 || 1; r ^= r << 13; r ^= r >>> 17; r ^= r << 5; this.rng = r >>> 0;
    return this.rng / 4294967296;
  }

  /** content at index i changed: bump version, wake chunk and any chunk it borders */
  touch(i: number): void {
    const c = ((i >> 15) << 5) | ((i >> 5) & 31), aw = this.awake;
    this.chunkVer[c]++; aw[c] = 1;
    const lx = i & 31, ly = (i >> 10) & 31;
    if (lx !== 0 && lx !== 31 && ly !== 0 && ly !== 31) return;
    const cx = c & 31, cy = c >> 5;
    const x0 = lx === 0 && cx > 0 ? -1 : 0, x1 = lx === 31 && cx < CHUNKS_X - 1 ? 1 : 0;
    const y0 = ly === 0 && cy > 0 ? -1 : 0, y1 = ly === 31 && cy < CHUNKS_Y - 1 ? 1 : 0;
    for (let dy = y0; dy <= y1; dy++) for (let dx = x0; dx <= x1; dx++) aw[c + dy * CHUNKS_X + dx] = 1;
  }
  private put(i: number, m: number, a: number): void { this.mat[i] = m; this.aux[i] = a; this.touch(i); }

  /** out of bounds reads return BEDROCK */
  get(x: number, y: number): number {
    x = Math.floor(x); y = Math.floor(y);
    return x < 0 || y < 0 || x >= W || y >= H ? M.BEDROCK : this.mat[y * W + x];
  }
  getAux(x: number, y: number): number {
    x = Math.floor(x); y = Math.floor(y);
    return x < 0 || y < 0 || x >= W || y >= H ? 0 : this.aux[y * W + x];
  }
  /** writes cell, wakes chunk + neighbours, bumps version. x,y are floored. aux default: sensible per material. No-op out of bounds. */
  set(x: number, y: number, m: number, aux?: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (!(x >= 0 && y >= 0 && x < W && y < H)) return;
    const i = y * W + x, a = aux === undefined ? defaultAux(m, i) : aux;
    if (this.mat[i] === m && this.aux[i] === a) return;
    this.put(i, m, a);
  }
  solid(x: number, y: number): boolean {
    x = Math.floor(x); y = Math.floor(y);
    return x < 0 || y < 0 || x >= W || y >= H || IS_SOLID[this.mat[y * W + x]] === 1;
  }
  /** any solid cell in the rect [x0,x1)×[y0,y1) */
  rectSolid(x0: number, y0: number, x1: number, y1: number): boolean {
    const ax = Math.floor(x0), ay = Math.floor(y0), bx = Math.ceil(x1), by = Math.ceil(y1);
    if (bx <= ax || by <= ay) return false;
    if (ax < 0 || ay < 0 || bx > W || by > H) return true;
    const mat = this.mat;
    for (let y = ay; y < by; y++) for (let i = y * W + ax, e = y * W + bx; i < e; i++) if (IS_SOLID[mat[i]]) return true;
    return false;
  }

  /** DDA ray through solids. (dx,dy) need not be normalised; t=distance (maxDist if none). (nx,ny)=surface normal */
  raycast(x: number, y: number, dx: number, dy: number, maxDist: number): { hit: boolean; x: number; y: number; t: number; nx: number; ny: number; mat: number } {
    const l = Math.sqrt(dx * dx + dy * dy);
    if (!(l > 0)) {
      const m = this.get(x, y), hit = IS_SOLID[m] === 1;
      return { hit, x, y, t: hit ? 0 : maxDist, nx: 0, ny: hit ? -1 : 0, mat: hit ? m : 0 };
    }
    dx /= l; dy /= l;
    let cx = Math.floor(x), cy = Math.floor(y), t = 0, nx = 0, ny = 0;
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    const ix = dx === 0 ? Infinity : Math.abs(1 / dx), iy = dy === 0 ? Infinity : Math.abs(1 / dy);
    let tx = dx === 0 ? Infinity : (dx > 0 ? cx + 1 - x : x - cx) * ix;
    let ty = dy === 0 ? Infinity : (dy > 0 ? cy + 1 - y : y - cy) * iy;
    const mat = this.mat;
    if (Math.abs(dx) > Math.abs(dy)) nx = -sx; else ny = -sy; // used only when starting inside a solid
    for (;;) {
      const m = cx < 0 || cy < 0 || cx >= W || cy >= H ? M.BEDROCK : mat[cy * W + cx];
      if (IS_SOLID[m]) return { hit: true, x: x + dx * t, y: y + dy * t, t, nx, ny, mat: m };
      if (tx < ty) { t = tx; tx += ix; cx += sx; nx = -sx; ny = 0; }
      else { t = ty; ty += iy; cy += sy; nx = 0; ny = -sy; }
      if (!(t < maxDist)) return { hit: false, x: x + dx * maxDist, y: y + dy * maxDist, t: maxDist, nx: 0, ny: 0, mat: 0 };
    }
  }

  /** line of sight between points: solids block; dense smoke also blocks */
  los(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = x1 - x0, dy = y1 - y0, mat = this.mat;
    let cx = Math.floor(x0), cy = Math.floor(y0);
    const ex = Math.floor(x1), ey = Math.floor(y1), sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    const ix = dx === 0 ? Infinity : Math.abs(1 / dx), iy = dy === 0 ? Infinity : Math.abs(1 / dy);
    let tx = dx === 0 ? Infinity : (dx > 0 ? cx + 1 - x0 : x0 - cx) * ix;
    let ty = dy === 0 ? Infinity : (dy > 0 ? cy + 1 - y0 : y0 - cy) * iy;
    let smoke = 0;
    for (let n = Math.abs(ex - cx) + Math.abs(ey - cy); n >= 0; n--) {
      if (cx < 0 || cy < 0 || cx >= W || cy >= H) return false;
      const m = mat[cy * W + cx];
      if (IS_SOLID[m]) return false;
      if (m === M.SMOKE && ++smoke >= SMOKE_BLOCK) return false;
      if (tx < ty) { tx += ix; cx += sx; } else { ty += iy; cy += sy; }
    }
    return true;
  }

  /** Remove destructible cells with hardness < power (power falls to 60% at the rim, slightly ragged). ~30% of dug
   *  stone/sandstone/brick stays behind as SAND/ASH powder. Cells that resist by less than 2x crack instead (aux) and
   *  break after a few hits. Liquids, gases and GRAIN are untouched. fire=true ignites fuel and scatters flames.
   *  Returns cells removed & dominant material. */
  carve(x: number, y: number, r: number, power: number, fire: boolean): { n: number; mat: number } {
    const { mat, aux } = this, r2 = r * r;
    const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(W - 1, Math.floor(x + r));
    const y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(H - 1, Math.floor(y + r));
    count.fill(0); let n = 0;
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const ox = cx + 0.5 - x, oy = cy + 0.5 - y, d2 = ox * ox + oy * oy;
      if (d2 > r2) continue;
      const i = cy * W + cx, m = mat[i];
      if (m === M.AIR) { if (fire && this.rnd() < 0.05) this.put(i, M.FIRE, defaultAux(M.FIRE, i)); continue; }
      if (fire && FLAM[m] > 0) {
        if (m === M.GUNPOWDER || m === M.GAS) { this.kindle(i); continue; } // sparse: the CA turns the rest into a chain of booms
        if (m === M.OIL) { if (this.rnd() < 0.5) this.put(i, M.FIRE, BURN[m]); continue; }
      }
      const h = HARD[m];
      if (h === 255 || m === M.GRAIN || (!IS_SOLID[m] && m !== M.PLANK)) continue;
      const eff = power * (1 - 0.4 * d2 / r2) * (0.9 + 0.2 * this.rnd());
      if (eff <= h) {
        if (IS_POWDER[m] || CONDUCTS[m] || eff * 2 <= h) continue;
        const dmg = aux[i] + Math.max(1, Math.floor(eff / 4));
        if (dmg < h) { aux[i] = dmg; this.touch(i); continue; }
      }
      n++; count[m]++;
      const q = this.rnd();
      if (fire && FLAM[m] > 0 && q < 0.4) this.put(i, M.FIRE, BURN[m]);
      else if (m === M.STONE || m === M.BRICK || m === M.DIRT) {
        if (q < 0.24) this.put(i, M.SAND, tint(i)); else if (q < 0.31) this.put(i, M.ASH, tint(i)); else this.put(i, 0, 0);
      } else if (m === M.WOOD || m === M.PLANK) { if (q > 0.92) this.put(i, M.ASH, tint(i)); else this.put(i, 0, 0); }
      else if (m === M.SAND && q < 0.3) this.touch(i);
      else if (m === M.ICE && q < 0.2) this.put(i, M.WATER, 0);
      else this.put(i, 0, 0);
    }
    let best = 0; for (let m = 1; m < MAT_COUNT; m++) if (count[m] > count[best]) best = m;
    return { n, mat: best };
  }
  /** explosive fuel: light about one cell in four */
  private kindle(i: number): boolean {
    if (this.rnd() < 0.25) { this.put(i, M.FIRE, BURN[this.mat[i]]); return true; }
    this.touch(i); return false;
  }

  /** place material into AIR (or replace gas/fire) cells in circle; p=fill probability */
  fill(x: number, y: number, r: number, m: number, p: number): number {
    let n = 0;
    this.circle(x, y, r, (i, o) => {
      if (o !== M.AIR && !IS_GAS[o]) return;
      if (o === m || (p < 1 && this.rnd() >= p)) return;
      this.put(i, m, defaultAux(m, i)); n++;
    });
    return n;
  }
  /** remove up to max cells of material m in circle (top rows first), returning count (grain vacuum, drinking) */
  take(x: number, y: number, r: number, m: number, max: number): number {
    let n = 0;
    this.circle(x, y, r, (i, o) => { if (o === m && n < max) { this.put(i, 0, 0); n++; } });
    return n;
  }
  private circle(x: number, y: number, r: number, f: (i: number, m: number) => void): void {
    const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(W - 1, Math.floor(x + r));
    const y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(H - 1, Math.floor(y + r));
    // the cell containing the centre always counts, so tiny radii work
    const fx = Math.floor(x), fy = Math.floor(y), r2 = r * r;
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const ox = cx + 0.5 - x, oy = cy + 0.5 - y;
      if (ox * ox + oy * oy <= r2 || (cx === fx && cy === fy)) { const i = cy * W + cx; f(i, this.mat[i]); }
    }
  }

  /** electrify connected conductors near point; energy = max cells flooded. Also sparks explosive fuel in range. Returns cells charged */
  zap(x: number, y: number, r: number, energy: number): number {
    const { mat, aux } = this, id = ++markId;
    let tail = 0; const cap = Math.min(queue.length, Math.floor(energy));
    this.circle(x, y, r, (i, m) => {
      if (CONDUCTS[m]) { if (tail < cap) { mark[i] = id; queue[tail++] = i; } }
      else if (m === M.GAS || m === M.GUNPOWDER) this.kindle(i);
    });
    const push = (j: number): void => { if (tail < cap && mark[j] !== id && CONDUCTS[mat[j]]) { mark[j] = id; queue[tail++] = j; } };
    for (let head = 0; head < tail; head++) {
      const i = queue[head], cx = i & 1023;
      const q = 80 - Math.floor(40 * head / cap); // charge ticks, fading with flood distance
      if (aux[i] < q) { aux[i] = q; this.touch(i); }
      if (cx > 0) push(i - 1); if (cx < W - 1) push(i + 1);
      if (i >= W) push(i - W); if (i < W * (H - 1)) push(i + W);
    }
    return tail;
  }
  /** ignite flammables in circle, boil/melt water/ice; returns ignited count */
  ignite(x: number, y: number, r: number): number {
    let n = 0;
    this.circle(x, y, r, (i, m) => {
      if (m === M.GUNPOWDER || m === M.GAS) { if (this.kindle(i)) n++; }
      else if (FLAM[m] > 0) { this.put(i, M.FIRE, BURN[m]); n++; }
      else if (m === M.WATER) { if (this.rnd() < 0.25) this.put(i, M.STEAM, defaultAux(M.STEAM, i)); }
      else if (m === M.ICE) this.put(i, M.WATER, 0);
    });
    return n;
  }
  /** freeze water→ice, lava→stone, extinguish fire in circle; returns cells changed */
  freeze(x: number, y: number, r: number): number {
    let n = 0;
    this.circle(x, y, r, (i, m) => {
      const to = m === M.WATER ? M.ICE : m === M.LAVA ? M.STONE : m === M.FIRE || m === M.STEAM ? M.AIR : -1;
      if (to >= 0) { this.put(i, to, 0); n++; }
    });
    return n;
  }
  /** material histogram of the rect [x0,x1)×[y0,y1); out-of-bounds cells count as BEDROCK */
  sample(x0: number, y0: number, x1: number, y1: number, out: Uint16Array /* len MAT_COUNT, zeroed by callee */): void {
    out.fill(0);
    const ax = Math.floor(x0), ay = Math.floor(y0), bx = Math.ceil(x1), by = Math.ceil(y1), mat = this.mat;
    for (let y = ay; y < by; y++) for (let x = ax; x < bx; x++)
      out[x < 0 || y < 0 || x >= W || y >= H ? M.BEDROCK : mat[y * W + x]]++;
  }

  /** copy-on-write per chunk: unchanged chunks share the previous snapshot's arrays. Snapshots are immutable. */
  save(): GridSnap {
    const { chunkVer, refVer, refMat, refAux, mat32, aux32 } = this;
    for (let c = 0; c < CN; c++) {
      if (refVer[c] === chunkVer[c]) continue;
      const buf = new ArrayBuffer(2048), out = new Uint32Array(buf);
      let s = ((c >> 5) << 13) | ((c & 31) << 3), o = 0; // word index of chunk's top-left
      for (let y = 0; y < 32; y++, s += 256) for (let k = 0; k < 8; k++, o++) { out[o] = mat32[s + k]; out[o + 256] = aux32[s + k]; }
      refMat[c] = new Uint8Array(buf, 0, 1024); refAux[c] = new Uint8Array(buf, 1024, 1024); refVer[c] = chunkVer[c];
    }
    return { mat: refMat.slice(), aux: refAux.slice(), awake: this.awake.slice(), rng: this.rng };
  }
  /** only rewrites chunks that differ; bumps their chunkVer */
  load(s: GridSnap): void {
    const { chunkVer, refVer, refMat, refAux, mat32, aux32 } = this;
    for (let c = 0; c < CN; c++) {
      const sm = s.mat[c], sa = s.aux[c];
      if (refVer[c] === chunkVer[c] && refMat[c] === sm && refAux[c] === sa) continue;
      const m = new Uint32Array(sm.buffer, sm.byteOffset, 256), a = new Uint32Array(sa.buffer, sa.byteOffset, 256);
      let d = ((c >> 5) << 13) | ((c & 31) << 3), o = 0;
      for (let y = 0; y < 32; y++, d += 256) for (let k = 0; k < 8; k++, o++) { mat32[d + k] = m[o]; aux32[d + k] = a[o]; }
      refMat[c] = sm; refAux[c] = sa; refVer[c] = ++chunkVer[c];
    }
    this.awake.set(s.awake); this.rng = s.rng;
  }
  /** covers mat, aux, awake and rng. Per-chunk hashes are cached, so cost scales with changed chunks. */
  hash(): number {
    const { chunkVer, chHash, chHashVer, mat32, aux32, awake } = this;
    let h = this.rng | 0;
    for (let c = 0; c < CN; c++) {
      if (chHashVer[c] !== chunkVer[c]) {
        let k = c + 1, s = ((c >> 5) << 13) | ((c & 31) << 3);
        for (let y = 0; y < 32; y++, s += 256) for (let j = 0; j < 8; j++) {
          k = Math.imul(k ^ mat32[s + j], 0x5bd1e995); k ^= k >>> 15;
          k = Math.imul(k ^ aux32[s + j], 0x1b873593); k ^= k >>> 13;
        }
        chHash[c] = k; chHashVer[c] = chunkVer[c];
      }
      h = Math.imul(h ^ chHash[c] ^ awake[c], 0x01000193); h ^= h >>> 16;
    }
    return h >>> 0;
  }
}
