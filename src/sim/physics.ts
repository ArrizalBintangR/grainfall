import { WORLD_H, WORLD_W } from '../core/constants';
import { IS_LIQUID, IS_POWDER, IS_SOLID, M } from '../core/materials';
import type { Body, IWorld } from '../core/types';

const EPS = 1e-4;
export interface MoveOpts {
  /** max cells auto-climbed (default 4) */ step?: number;
  /** PLANKs hold the body when falling (default true) */ planks?: boolean;
  bounce?: number;
  /** ignores terrain */ ghost?: boolean;
  /** ceiling corner correction in cells (players) */ corner?: number;
}
/** buried = fraction of the hitbox filled with powder (0..1) */
export interface MoveResult { hitX: boolean; hitY: boolean; impact: number; buried: number }

const cell = (m: Uint8Array, x: number, y: number): number =>
  x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H ? M.BEDROCK : m[y * WORLD_W + x];
const isStat = (c: number): boolean => IS_SOLID[c] === 1 && IS_POWDER[c] === 0;

export const left = (b: Body): number => Math.floor(b.x - b.w / 2 + EPS);
export const right = (b: Body): number => Math.ceil(b.x + b.w / 2 - EPS) - 1;
export const top = (b: Body): number => Math.floor(b.y - b.h / 2 + EPS);
export const bottom = (b: Body): number => Math.ceil(b.y + b.h / 2 - EPS) - 1;

/** no static solids in inclusive cell rect */
export function staticFree(m: Uint8Array, x0: number, y0: number, x1: number, y1: number): boolean {
  if (x0 < 0 || y0 < 0 || x1 >= WORLD_W || y1 >= WORLD_H) return false;
  for (let y = y0; y <= y1; y++) for (let i = y * WORLD_W + x0, e = y * WORLD_W + x1; i <= e; i++) if (isStat(m[i])) return false;
  return true;
}
/** row can be entered by a body moving up: no statics, at most half powder */
function rowOpen(m: Uint8Array, y: number, x0: number, x1: number): boolean {
  let pow = 0;
  for (let x = x0; x <= x1; x++) { const c = cell(m, x, y); if (IS_SOLID[c]) { if (!IS_POWDER[c]) return false; pow++; } }
  return pow * 2 <= x1 - x0 + 1;
}
/** row carries a body falling into it. A loose falling grain (air below) does not. */
function rowHolds(m: Uint8Array, y: number, x0: number, x1: number, planks: boolean): boolean {
  for (let x = x0; x <= x1; x++) {
    const c = cell(m, x, y);
    if (IS_SOLID[c]) { if (!IS_POWDER[c] || IS_SOLID[cell(m, x, y + 1)]) return true; }
    else if (planks && c === M.PLANK && cell(m, x, y - 1) !== M.PLANK) return true;
  }
  return false;
}
/** How far a body must be lifted to enter column cx; 0 = free, 99 = wall. */
function colLift(m: Uint8Array, cx: number, y0: number, y1: number, step: number): number {
  let run = 0, contiguous = true, topStat = -1, pow = 0;
  for (let y = y1; y >= y0; y--) {
    const c = cell(m, cx, y);
    if (IS_SOLID[c]) {
      if (contiguous) run++;
      if (IS_POWDER[c]) pow++; else topStat = y;
    } else contiguous = false;
  }
  const lift = topStat >= 0 ? Math.max(run, y1 - topStat + 1) : run;
  if (lift > step) return 99;
  if ((pow - run) * 5 > (y1 - y0 + 1) * 2) return 99; // dense curtain of falling powder
  return lift;
}
function nearestFree(m: Uint8Array, b: Body): boolean {
  const x0 = left(b), y0 = top(b), wd = right(b) - x0, hg = bottom(b) - y0;
  const go = (dx: number, dy: number): boolean => {
    if (!staticFree(m, x0 + dx, y0 + dy, x0 + dx + wd, y0 + dy + hg)) return false;
    b.x = x0 + dx + b.w / 2; b.y = y0 + dy + b.h / 2; return true;
  };
  for (let d = 1; d <= 8; d++) if (go(0, -d) || go(-d, 0) || go(d, 0) || go(0, d)) return true;
  for (let r = 4; r <= 480; r += 4) for (let k = -r; k <= r; k += 4) if (go(k, -r) || go(-r, k) || go(r, k) || go(k, r)) return true;
  return false;
}
/** move powder about to be overlapped into the cell the body just vacated */
function swapCells(w: IWorld, x: number, y: number, tx: number, ty: number): void {
  const m = w.grid.mat, c = cell(m, x, y);
  if (!IS_POWDER[c]) return;
  const t = cell(m, tx, ty); if (IS_SOLID[t] || t === M.PLANK) return;
  const a = w.grid.getAux(x, y), ta = w.grid.getAux(tx, ty);
  w.grid.set(x, y, t, ta); w.grid.set(tx, ty, c, a);
}
/** Wriggle one cell through powder. Returns false when static terrain is in the way. */
export function wriggle(w: IWorld, b: Body, dx: number, dy: number): boolean {
  const m = w.grid.mat, x0 = left(b), x1 = right(b), y0 = top(b), y1 = bottom(b);
  if (dy) {
    const ny = dy < 0 ? y0 - 1 : y1 + 1, oy = dy < 0 ? y1 : y0;
    if (!staticFree(m, x0, ny, x1, ny)) return false;
    for (let x = x0; x <= x1; x++) swapCells(w, x, ny, x, oy);
    b.y += dy;
  } else if (dx) {
    const nx = dx < 0 ? x0 - 1 : x1 + 1, ox = dx < 0 ? x1 : x0;
    if (!staticFree(m, nx, y0, nx, y1)) return false;
    for (let y = y0; y <= y1; y++) swapCells(w, nx, y, ox, y);
    b.x += dx;
  }
  return true;
}

/** Moves body by vx,vy with sub-stepped collision against the grid; auto step-up ≤ `step` cells; sets ground/wall/liquid;
 *  rises out of settling sand, squeezes out of new statics. Never leaves the body inside static terrain. */
export function moveBody(w: IWorld, b: Body, o?: MoveOpts): MoveResult {
  const res: MoveResult = { hitX: false, hitY: false, impact: 0, buried: 0 };
  const m = w.grid.mat;
  if (o && o.ghost) {
    b.x += b.vx; b.y += b.vy; clampWorld(b); b.ground = false; b.wall = 0;
    setLiquid(m, b); return res;
  }
  const step = o?.step ?? 4, bounce = o?.bounce ?? 0, corner = o?.corner ?? 0;
  const planks = (o?.planks ?? true) && b.drop <= 0;
  const wasGround = b.ground;
  clampWorld(b);

  // ── overlap at start: statics squeeze us out, settled powder lifts us ──
  let x0 = left(b), x1 = right(b), y0 = top(b), y1 = bottom(b), stat = false, pow = 0;
  for (let y = y0; y <= y1 && !stat; y++) for (let i = y * WORLD_W + x0, e = y * WORLD_W + x1; i <= e; i++) {
    const c = m[i]; if (IS_SOLID[c]) { if (IS_POWDER[c]) pow++; else { stat = true; break; } }
  }
  if (stat) nearestFree(m, b);
  else if (pow) {
    res.buried = pow / ((x1 - x0 + 1) * (y1 - y0 + 1));
    const need = x1 - x0 < 4 ? 1 : 2;
    for (let k = 0; k < 3; k++) {
      let n = 0;
      for (let x = x0; x <= x1; x++) if (IS_SOLID[cell(m, x, y1)] && IS_SOLID[cell(m, x, y1 + 1)]) n++;
      if (n < need || !rowOpen(m, y0 - 1, x0, x1)) break;
      b.y = y1 - b.h / 2; if (b.vy > 0) b.vy = 0; y0 = top(b); y1 = bottom(b);
    }
    if (res.buried > 0.5) { // swallowed: crawl up on our own, slowly
      b.vx = Math.max(-0.35, Math.min(0.35, b.vx)); if (b.vy > 0) b.vy = 0; if (b.vy < -1) b.vy = -1;
      if ((w.s.tick + b.id) % 4 === 0) wriggle(w, b, 0, -1);
    }
  }

  // ── horizontal ──
  let rem = Math.abs(b.vx);
  const sx = b.vx < 0 ? -1 : 1;
  while (rem > 0) {
    const s = rem > 1 ? 1 : rem; rem -= s;
    const nx = b.x + sx * s;
    const oc = sx > 0 ? right(b) : left(b);
    const nc = sx > 0 ? Math.ceil(nx + b.w / 2 - EPS) - 1 : Math.floor(nx - b.w / 2 + EPS);
    if (nc === oc) { b.x = nx; continue; }
    y0 = top(b); y1 = bottom(b);
    let lift = colLift(m, nc, y0, y1, step);
    if (lift > 0 && lift < 99) {
      const a = Math.min(left(b), nc), z = Math.max(right(b), nc);
      for (let k = 1; k <= lift; k++) if (!rowOpen(m, y0 - k, a, z)) { lift = 99; break; }
    }
    if (lift === 99) {
      b.x = sx > 0 ? nc - b.w / 2 : nc + 1 + b.w / 2;
      res.hitX = true; res.impact = Math.max(res.impact, Math.abs(b.vx)); b.vx = -b.vx * bounce; break;
    }
    b.x = nx;
    if (lift > 0) { b.y = y1 + 1 - lift - b.h / 2; if (b.vy > 0) b.vy = 0; }
  }

  // ── vertical ──
  rem = Math.abs(b.vy);
  if (b.vy < 0) while (rem > 0) {
    const s = rem > 1 ? 1 : rem; rem -= s;
    const ny = b.y - s, nr = Math.floor(ny - b.h / 2 + EPS);
    if (nr === top(b) || rowOpen(m, nr, left(b), right(b))) { b.y = ny; continue; }
    let ok = false;
    for (let k = 1; k <= corner && !ok; k++) for (let q = 1; q >= -1; q -= 2) {
      const d = k * q;
      if (sx * d < 0 && Math.abs(b.vx) > 0.3) continue; // never correct against motion
      const l = left(b) + d, r = right(b) + d;
      if (rowOpen(m, nr, l, r) && staticFree(m, l, nr, r, bottom(b))) { b.x += d; b.y = ny; ok = true; break; }
    }
    if (ok) continue;
    b.y = nr + 1 + b.h / 2; res.hitY = true; res.impact = Math.max(res.impact, -b.vy); b.vy = -b.vy * bounce; break;
  } else while (rem > 0) {
    const s = rem > 1 ? 1 : rem; rem -= s;
    const ny = b.y + s, nr = Math.ceil(ny + b.h / 2 - EPS) - 1;
    if (nr === bottom(b) || !rowHolds(m, nr, left(b), right(b), planks)) { b.y = ny; continue; }
    b.y = nr - b.h / 2; res.hitY = true; res.impact = Math.max(res.impact, b.vy);
    b.vy = bounce > 0 && b.vy > 0.8 ? -b.vy * bounce : 0; break;
  }

  // ── contacts ──
  x0 = left(b); x1 = right(b); y1 = bottom(b);
  b.ground = false;
  if (b.vy >= 0) {
    const flush = b.y + b.h / 2 >= y1 + 1 - 0.02;
    if (flush && rowHolds(m, y1 + 1, x0, x1, planks)) b.ground = true;
    else if (wasGround && step > 0) { // hug slopes when walking downhill
      for (let d = 0; d <= step; d++) {
        if (rowHolds(m, y1 + 1 + d, x0, x1, planks)) { b.y = y1 + 1 + d - b.h / 2; b.vy = 0; b.ground = true; break; }
        if (!staticFree(m, x0, y1 + 1 + d, x1, y1 + 1 + d)) break;
      }
    }
  }
  b.wall = 0;
  y0 = top(b); y1 = bottom(b);
  for (let k = 0; k < 2; k++) {
    const d = k ? -1 : 1;
    const c = d > 0 ? Math.floor(b.x + b.w / 2 + 0.55) : Math.ceil(b.x - b.w / 2 - 0.55) - 1; let n = 0;
    for (let y = y0 + 1; y <= y1 - 2; y++) if (isStat(cell(m, c, y))) n++;
    if (n > 0 && n * 2 >= y1 - y0 - 2 && (b.wall === 0 || sx === d)) b.wall = d as 1 | -1;
  }
  setLiquid(m, b);
  return res;
}
function clampWorld(b: Body): void {
  const hw = b.w / 2, hh = b.h / 2;
  if (!(b.x >= hw)) { b.x = hw; if (!(b.vx > 0)) b.vx = 0; } else if (b.x > WORLD_W - hw) { b.x = WORLD_W - hw; b.vx = 0; }
  if (!(b.y >= hh)) { b.y = hh; if (!(b.vy > 0)) b.vy = 0; } else if (b.y > WORLD_H - hh) { b.y = WORLD_H - hh; b.vy = 0; }
}
function setLiquid(m: Uint8Array, b: Body): void {
  const c = cell(m, Math.floor(b.x), Math.floor(b.y)); b.liquid = IS_LIQUID[c] ? c : 0;
}
/** material right under the feet (AIR when airborne) */
export function matBelow(w: IWorld, b: Body): number {
  const y = bottom(b) + 1, m = w.grid.mat;
  let c = cell(m, Math.floor(b.x), y); if (IS_SOLID[c] || c === M.PLANK) return c;
  for (let x = left(b); x <= right(b); x++) { c = cell(m, x, y); if (IS_SOLID[c] || c === M.PLANK) return c; }
  return M.AIR;
}
export function overlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;
}
/** segment (x,y)+(dx,dy)*t vs box grown by r. Returns entry t in 0..1 or -1. */
export function segBox(x: number, y: number, dx: number, dy: number, bx: number, by: number, bw: number, bh: number, r: number): number {
  let t0 = 0, t1 = 1;
  const hx = bw / 2 + r, hy = bh / 2 + r;
  if (Math.abs(dx) < 1e-9) { if (Math.abs(x - bx) > hx) return -1; }
  else { let a = (bx - hx - x) / dx, c = (bx + hx - x) / dx; if (a > c) { const q = a; a = c; c = q; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) return -1; }
  if (Math.abs(dy) < 1e-9) { if (Math.abs(y - by) > hy) return -1; }
  else { let a = (by - hy - y) / dy, c = (by + hy - y) / dy; if (a > c) { const q = a; a = c; c = q; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) return -1; }
  return t0;
}
