import type { Grid } from './grid';
import { CHUNKS_X, CHUNKS_Y, WORLD_H, WORLD_W } from '../core/constants';
import { IS_GAS, IS_LIQUID, IS_POWDER, IS_STATIC, M, MATS } from '../core/materials';
import { BURN, CONDUCTS, FIRE_FREE, FLAM, HARD, defaultAux, tint } from './grid';

const W = WORLD_W, H = WORLD_H, CN = CHUNKS_X * CHUNKS_Y;

/** Behaviour class per material; 0 = inert. */
const K_POWDER = 1, K_LIQUID = 2, K_LAVA = 3, K_ACID = 4, K_FIRE = 5, K_GAS = 6, K_TOXIC = 7, K_CHARGE = 8, K_WET = 9;
const KIND = new Uint8Array(256);
/** What a mover must out-weigh to swap with this cell. 255 = immovable (statics, powders, unknown). */
const DP = new Uint8Array(256).fill(255);
const DENS = new Uint8Array(256);
/** max horizontal cells per tick */
const SPREAD = new Uint8Array(256);
/** acid: chance per tick per contact */
const EAT = new Float32Array(256);
for (const m of MATS) {
  DENS[m.id] = m.density;
  if (m.phase === 'empty' || IS_LIQUID[m.id] || IS_GAS[m.id]) DP[m.id] = m.density;
  if (IS_POWDER[m.id]) KIND[m.id] = K_POWDER;
  if (IS_LIQUID[m.id]) KIND[m.id] = m.conducts ? K_WET : K_LIQUID;
  if ((IS_STATIC[m.id] || IS_POWDER[m.id]) && HARD[m.id] < 255 && m.id !== M.GLASS && m.id !== M.GRAIN)
    EAT[m.id] = 0.022 * (260 - m.hardness) / 260;
}
KIND[M.LAVA] = K_LAVA; KIND[M.ACID] = K_ACID; KIND[M.FIRE] = K_FIRE;
KIND[M.SMOKE] = K_GAS; KIND[M.STEAM] = K_GAS; KIND[M.GAS] = K_TOXIC; KIND[M.METAL] = K_CHARGE;
SPREAD[M.WATER] = 24; SPREAD[M.OIL] = 12; SPREAD[M.ACID] = 8; SPREAD[M.ICHOR] = 6; SPREAD[M.LAVA] = 4;

const REACH = 320;           // how far an exposed liquid cell looks for a lower spot
const FALL = 3;              // cells per tick through open air
const BOOMS_PER_TICK = 3, BOOM_CELLS = 48, BOOM_MIN = 4;

// ---- scratch: rebound on every call, never observable between calls ----
let mat: Uint8Array, aux: Uint8Array, ver: Uint32Array, awake: Uint8Array;
let R = 1;                   // xorshift32 state, mirrors g.rng during a step
let T = 0;                   // stamp id: a cell stamped T has already acted this tick
let booms = 0;
const stamp = new Uint8Array(W * H);
const cur = new Uint8Array(CN);
const list = new Int32Array(CHUNKS_X);
const stack = new Int32Array(BOOM_CELLS * 4 + 4);
const boomX = new Float64Array(BOOMS_PER_TICK), boomY = new Float64Array(BOOMS_PER_TICK), boomN = new Int32Array(BOOMS_PER_TICK);

/** true with probability p */
function chance(p: number): boolean {
  R ^= R << 13; R ^= R >>> 17; R ^= R << 5; return (R >>> 0) < p * 4294967296;
}
/** cell i changed in a way neighbours can react to */
function touch(i: number): void {
  const c = ((i >> 15) << 5) | ((i >> 5) & 31);
  ver[c]++; awake[c] = 1;
  const lx = i & 31, ly = (i >> 10) & 31;
  if (lx !== 0 && lx !== 31 && ly !== 0 && ly !== 31) return;
  const cx = c & 31, cy = c >> 5;
  const x0 = lx === 0 && cx > 0 ? -1 : 0, x1 = lx === 31 && cx < CHUNKS_X - 1 ? 1 : 0;
  const y0 = ly === 0 && cy > 0 ? -1 : 0, y1 = ly === 31 && cy < CHUNKS_Y - 1 ? 1 : 0;
  for (let dy = y0; dy <= y1; dy++) for (let dx = x0; dx <= x1; dx++) awake[c + dy * CHUNKS_X + dx] = 1;
}
/** only this cell's timer changed */
function touchSelf(i: number): void { const c = ((i >> 15) << 5) | ((i >> 5) & 31); ver[c]++; awake[c] = 1; }
/** something here may still happen: do not sleep */
function stay(i: number): void { awake[((i >> 15) << 5) | ((i >> 5) & 31)] = 1; }
function become(i: number, m: number, a: number): void { mat[i] = m; aux[i] = a; stamp[i] = T; touch(i); }
/** swap i into j. Powders and heavy liquids smother fire instead of lifting it. */
function move(i: number, j: number): void {
  const m = mat[i], b = mat[j], a = aux[j];
  mat[j] = m; aux[j] = aux[i]; stamp[j] = T;
  if (b === M.AIR || (b === M.FIRE && m !== M.OIL)) { mat[i] = M.AIR; aux[i] = 0; }
  else { mat[i] = b; aux[i] = a; stamp[i] = T; }
  touch(i); touch(j);
}

/** Set fuel alight. Explosive fuel goes off in connected clumps, a few per tick, so big stashes chain. */
function burn(i: number): void {
  const m = mat[i];
  if (m !== M.GUNPOWDER && m !== M.GAS) { become(i, M.FIRE, BURN[m]); return; }
  if (booms >= BOOMS_PER_TICK) { stay(i); return; }
  let top = 0, n = 0, sx = 0, sy = 0; stack[top++] = i;
  while (top > 0 && n < BOOM_CELLS) {
    const k = stack[--top]; if (mat[k] !== m) continue;
    const x = k & 1023, y = k >> 10;
    become(k, M.FIRE, BURN[m] + (tint(k) & 7)); n++; sx += x; sy += y;
    if (x > 0) stack[top++] = k - 1;
    if (x < W - 1) stack[top++] = k + 1;
    if (y > 0) stack[top++] = k - W;
    if (y < H - 1) stack[top++] = k + W;
  }
  const power = m === M.GAS ? n >> 2 : n; // gas is a softer bang
  if (power >= BOOM_MIN) { boomX[booms] = sx / n + 0.5; boomY[booms] = sy / n + 0.5; boomN[booms++] = power; }
}

function powder(i: number, x: number, y: number, m: number): void {
  if (y === H - 1) return;
  const d = DENS[m]; let j = i + W; const b = mat[j];
  if (b === M.AIR) {
    for (let k = 1; k < FALL && j + W < W * H && mat[j + W] === M.AIR; k++) j += W;
    move(i, j); return;
  }
  if (DP[b] < d) {
    if (stamp[j] === T || (IS_LIQUID[b] && chance(0.5))) { stay(i); return; }
    move(i, j); return;
  }
  let s = chance(0.5) ? 1 : -1;
  for (let k = 0; k < 2; k++, s = -s) {
    if (s < 0 ? x === 0 : x === W - 1) continue;
    if (DP[mat[i + s]] >= d) continue;
    j = i + W + s; if (DP[mat[j]] >= d) continue;
    if (mat[j] !== M.AIR && (stamp[j] === T || (IS_LIQUID[mat[j]] && chance(0.5)))) { stay(i); return; }
    move(i, j); return;
  }
}

/** Every move either lowers the liquid's potential energy or opens a hole that the liquid above falls into, so pools always settle.
 *  speed < 1 makes it viscous. */
function liquid(i: number, x: number, y: number, m: number, speed: number): void {
  const d = DENS[m]; let j = -1;
  const floor = y === H - 1;
  if (!floor && DP[mat[i + W]] < d) {
    j = i + W;
    if (mat[j] === M.AIR) { if (speed === 1) for (let k = 1; k < FALL && j + W < W * H && mat[j + W] === M.AIR; k++) j += W; }
    else if (IS_LIQUID[mat[j]] && chance(0.4)) { stay(i); return; }
  } else {
    const l = x > 0 && DP[mat[i - 1]] < d, r = x < W - 1 && DP[mat[i + 1]] < d;
    if (!l && !r) return;
    const D = SPREAD[m]; // travel per tick; the search for a lower spot looks REACH cells away so pools end up level
    let s = chance(0.5) ? 1 : -1, far = 0, drop = REACH + 1, dropS = 0;
    for (let q = 0; q < 2; q++, s = -s) {
      const lim = Math.min(drop - 1, s < 0 ? x : W - 1 - x);
      let k = 1;
      for (; k <= lim; k++) {
        const n = i + s * k; if (DP[mat[n]] >= d) break;
        if (!floor && DP[mat[n + W]] < d) { drop = k; dropS = s; break; }
      }
      if (k - 1 > Math.abs(far)) far = s * Math.min(D, k - 1);
    }
    if (dropS !== 0) j = drop <= D ? i + dropS * drop + W : i + dropS * D;
    if (j < 0) { if (far === 0 || y === 0 || mat[i - W] !== m || mat[i + far] !== M.AIR) return; j = i + far; } // no drop in reach: only spread into air, under pressure
  }
  if ((mat[j] !== M.AIR && stamp[j] === T) || (speed < 1 && !chance(speed))) { stay(i); return; }
  if (((j - i) & 1023) !== 0) { // sideways: surface cells further along may now see a lower spot
    const c = ((i >> 15) << 5) | ((i >> 5) & 31), cx = c & 31, up = c >= CHUNKS_X && ((i >> 10) & 31) < 2;
    for (let k = -Math.min(cx, 4), e = Math.min(CHUNKS_X - 1 - cx, 4); k <= e; k++) { awake[c + k] = 1; if (up) awake[c + k - CHUNKS_X] = 1; }
  }
  move(i, j);
}

function charge(i: number, x: number, y: number): void {
  const c = aux[i];
  for (let k = 0; k < 4; k++) {
    const j = nb(i, x, y, k); if (j < 0) continue;
    const n = mat[j];
    if (CONDUCTS[n]) { if (aux[j] < c - 8) { aux[j] = c - 8; stamp[j] = T; touch(j); } }
    else if ((n === M.GAS || n === M.GUNPOWDER || n === M.OIL) && chance(0.1)) burn(j);
  }
  aux[i] = c - 1; touchSelf(i);
}
/** neighbour k: 0 up, 1 left, 2 right, 3 down; -1 outside */
function nb(i: number, x: number, y: number, k: number): number {
  return k === 0 ? (y > 0 ? i - W : -1) : k === 1 ? (x > 0 ? i - 1 : -1) : k === 2 ? (x < W - 1 ? i + 1 : -1) : y < H - 1 ? i + W : -1;
}

function lava(i: number, x: number, y: number): void {
  for (let k = 0; k < 4; k++) {
    const j = nb(i, x, y, k); if (j < 0) continue;
    const n = mat[j];
    if (n === M.WATER) {
      if (chance(0.3)) { become(j, M.STEAM, defaultAux(M.STEAM, j)); if (chance(0.5)) { become(i, M.STONE, 0); return; } }
      stay(i);
    } else if (n === M.ICE) { if (chance(0.15)) become(j, M.WATER, 0); stay(i); }
    else if (n === M.SAND) { if (chance(0.0015)) become(j, M.GLASS, 0); stay(i); }
    else if (FLAM[n] > 0) { if (chance(FLAM[n] * 0.5)) burn(j); stay(i); }
  }
  liquid(i, x, y, M.LAVA, 0.25);
}

function acid(i: number, x: number, y: number): void {
  for (let k = 0; k < 4; k++) {
    const j = nb(i, x, y, k); if (j < 0) continue;
    const e = EAT[mat[j]]; if (e === 0) continue;
    stay(i);
    if (!chance(e)) continue;
    become(j, M.AIR, 0);
    if (chance(0.45)) { if (chance(0.3)) become(i, M.SMOKE, 40); else become(i, M.AIR, 0); return; }
  }
  liquid(i, x, y, M.ACID, 1);
}

function fire(i: number, x: number, y: number): void {
  let life = aux[i], held = false;
  for (let k = 0; k < 4; k++) {
    const j = nb(i, x, y, k); if (j < 0) { held = true; continue; }
    const n = mat[j];
    if (n === M.AIR) continue;
    if (n === M.WATER) {
      // a slick burning on top of water survives a while; anything else is doused
      if (chance(k === 3 ? 0.05 : 0.6)) {
        if (chance(0.35)) become(j, M.STEAM, defaultAux(M.STEAM, j));
        become(i, chance(0.4) ? M.SMOKE : M.AIR, 0); if (mat[i] === M.SMOKE) aux[i] = 50; return;
      }
      held = true;
    } else if (n === M.ICE) { if (chance(0.04)) become(j, M.WATER, 0); held = true; }
    else if (FLAM[n] > 0) { if (chance(FLAM[n] * (n === M.OIL && k === 3 ? 0.1 : k === 0 ? 1.2 : 0.5))) burn(j); held = true; }
    else if (n === M.FIRE || !IS_GAS[n]) held = true;
  }
  if (life > FIRE_FREE) {
    if (!held) life = FIRE_FREE;                       // its fuel is gone: become a free flame
    else if (life <= 140 || chance(0.33)) life--;      // long-burning fuels tick slower than a byte allows
    if (life === FIRE_FREE && chance(0.15)) { become(i, M.ASH, tint(i)); return; }
    if (y > 0 && mat[i - W] === M.AIR) {
      if (chance(0.1)) become(i - W, M.FIRE, 8 + (R & 15));
      else if (chance(0.012)) become(i - W, M.SMOKE, 80 + (R & 63));
    }
    aux[i] = life; touchSelf(i); return;
  }
  if (life <= 1) { if (chance(0.2)) become(i, M.SMOKE, 50 + (R & 63)); else become(i, M.AIR, 0); return; }
  aux[i] = life - 1; touchSelf(i);
  if (y > 0 && chance(0.5)) {
    const j = i - W + ((R >>> 8) % 3) - 1;
    if ((j & 1023) - x <= 1 && x - (j & 1023) <= 1 && mat[j] === M.AIR) move(i, j);
  }
}

/** smoke & steam: wander upwards until their life runs out */
function gas(i: number, x: number, y: number, m: number): void {
  const life = aux[i];
  if (life <= 1) { if (m === M.STEAM && chance(0.12)) become(i, M.WATER, 0); else become(i, M.AIR, 0); return; }
  aux[i] = life - 1; touchSelf(i);
  if (!chance(m === M.STEAM ? 0.75 : 0.5)) return;
  const s = (R & 256) !== 0 ? 1 : -1, side = s < 0 ? x > 0 : x < W - 1;
  if (y > 0) {
    const drift = (R & 0x600) === 0;
    if (!drift && mat[i - W] === M.AIR) { move(i, i - W); return; }
    if (side && mat[i + s] === M.AIR && mat[i - W + s] === M.AIR) { move(i, i - W + s); return; }
  }
  if (side && mat[i + s] === M.AIR) move(i, i + s);
}

/** toxic gas: a liquid that falls upwards. It thins out while moving and sleeps when trapped. */
function toxic(i: number, x: number, y: number): void {
  let j = -1;
  if (y > 0 && mat[i - W] === M.AIR) j = i - W;
  else {
    let s = chance(0.5) ? 1 : -1, far = 0;
    for (let q = 0; q < 2 && j < 0; q++, s = -s) {
      const lim = s < 0 ? Math.min(6, x) : Math.min(6, W - 1 - x);
      let k = 1;
      for (; k <= lim; k++) {
        const n = i + s * k; if (mat[n] !== M.AIR) break;
        if (y > 0 && mat[n - W] === M.AIR) { j = n - W; break; }
      }
      if (j < 0 && k - 1 > Math.abs(far)) far = s * (k - 1);
    }
    if (j < 0) { if (far === 0 || y === H - 1 || mat[i + W] !== M.GAS) return; j = i + far; }
  }
  if (!chance(0.4)) { stay(i); return; }
  if (chance(0.12)) { if (aux[i] <= 1) { become(i, M.AIR, 0); return; } aux[i]--; }
  move(i, j);
}

/** One cellular-automaton step over awake chunks. Deterministic: depends only on grid contents, awake flags, g.rng and tick parity.
 *  onBoom(x, y, n) reports exploding clumps (n ≈ cells of gunpowder) after the scan, so it may freely edit the grid. */
export function stepSand(g: Grid, tick: number, onBoom: (x: number, y: number, n: number) => void): void {
  awake = g.awake;
  let any = 0; for (let c = 0; c < CN; c++) any |= awake[c];
  if (!any) return;
  cur.set(awake); awake.fill(0);
  mat = g.mat; aux = g.aux; ver = g.chunkVer; R = g.rng | 0 || 1; booms = 0;
  if (++T > 255) { stamp.fill(0); T = 1; }
  const right = (tick & 1) === 0, step = right ? 1 : -1;
  const cells = mat;
  for (let cy = CHUNKS_Y - 1; cy >= 0; cy--) {
    let n = 0;
    for (let k = 0; k < CHUNKS_X; k++) { const cx = right ? k : CHUNKS_X - 1 - k; if (cur[cy * CHUNKS_X + cx]) list[n++] = cx; }
    if (n === 0) continue;
    for (let y = cy * 32 + 31; y >= cy * 32; y--) for (let q = 0; q < n; q++) {
      const x0 = list[q] * 32, row = y * W;
      for (let k = 0, x = right ? x0 : x0 + 31; k < 32; k++, x += step) {
        const i = row + x, m = cells[i], kind = KIND[m];
        if (kind === 0 || stamp[i] === T) continue;
        switch (kind) {
          case K_POWDER: powder(i, x, y, m); break;
          case K_WET: if (aux[i] !== 0) charge(i, x, y); liquid(i, x, y, m, 1); break;
          case K_LIQUID: liquid(i, x, y, m, 1); break;
          case K_CHARGE: if (aux[i] !== 0) charge(i, x, y); break;
          case K_LAVA: lava(i, x, y); break;
          case K_ACID: acid(i, x, y); break;
          case K_FIRE: fire(i, x, y); break;
          case K_GAS: gas(i, x, y, m); break;
          case K_TOXIC: toxic(i, x, y); break;
        }
      }
    }
  }
  g.rng = R >>> 0;
  // read the scratch before calling out: a callback could in principle step another grid
  const nb0 = booms;
  if (nb0 > 0) {
    const out: number[] = []; for (let k = 0; k < nb0; k++) out.push(boomX[k], boomY[k], boomN[k]);
    for (let k = 0; k < out.length; k += 3) onBoom(out[k], out[k + 1], out[k + 2]);
  }
}
