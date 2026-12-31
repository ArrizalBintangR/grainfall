/** Skitter & Volt Eel: finite state machines. */
import { M } from '../../core/materials';
import { approach, clamp, datan2, dcos, dist, dsin } from '../../core/dmath';
import type { EnemyEnt } from '../../core/types';
import { moveBody } from '../physics';
import { aimAt, calm, chase, contact, faceTo, findMat, flyChase, flyTo, GRAV, setState, solidBox, stuckFor, takeToken, windup, type Ctx } from './common';
import { flowTarget } from './flowfield';
import { fsmGo, fsmTick, type FsmHost, type FsmState } from './fsm';

const host = (e: EnemyEnt): FsmHost => e.bb as unknown as FsmHost;

// ───────────── Skitter: crawls on any surface. (nx,ny) = surface normal, (tx,ty) = crawl direction ─────────────
function orient(c: Ctx, nx: number, ny: number, tx: number, ty: number): void {
  const { e, bb, def } = c; bb.nx = nx; bb.ny = ny; bb.tx = tx; bb.ty = ty;
  const wall = nx !== 0, w = wall ? def.h : def.w, h = wall ? def.w : def.h;
  if (w !== e.w) { // swap the box around the surface it clings to
    e.x -= nx * (e.w - w) / 2; e.y -= ny * (e.h - h) / 2; e.w = w; e.h = h;
  }
}
/** Something solid right under its feet? */
const grip = (c: Ctx): boolean => {
  const { e, bb, w } = c, hx = e.w / 2, hy = e.h / 2;
  if (bb.ny < 0 && e.ground) return true;
  return solidBox(w, e.x - bb.nx * (hx + 2), e.y - bb.ny * (hy + 2), bb.nx ? 3 : e.w - 2, bb.nx ? e.h - 2 : 3);
};
function crawl(c: Ctx, v: number): void {
  const { e, bb, w } = c; c.moved = true;
  const { nx, ny, tx, ty } = bb as Record<string, number>;
  e.vx = approach(e.vx, tx * v - nx * 0.9, 0.5); e.vy = approach(e.vy, ty * v - ny * 0.9, 0.5);
  const ox = e.x, oy = e.y;
  moveBody(w, e, { step: 3, planks: ny < 0 });
  const along = (e.x - ox) * tx + (e.y - oy) * ty;
  if (along < v * 0.2) {
    bb.blk = (bb.blk ?? 0) + 1;
    if (bb.blk > 2) {
      const hx = e.w / 2, hy = e.h / 2; bb.blk = 0;
      // taller than a bump → inner corner: climb it. Otherwise hop over.
      const top = solidBox(w, e.x + tx * (hx + 2) + nx * hx * 0.6, e.y + ty * (hy + 2) + ny * hy * 0.6, 3, 3);
      if (top) orient(c, -tx, -ty, nx, ny); else { e.vx += nx * 1.8; e.vy += ny * 1.8; e.x += nx; e.y += ny; if (solidBox(w, e.x, e.y, e.w, e.h)) { e.x -= nx; e.y -= ny; orient(c, -tx, -ty, nx, ny); } }
    }
  } else bb.blk = 0;
  if (grip(c)) bb.air = 0;
  else if (++bb.air === 5) orient(c, tx, ty, -nx, -ny);    // outer corner: wrap around the edge
  else if (bb.air > 16) fsmGo(SKITTER_FSM, host(e), c, 'fall');
}
const steer = (c: Ctx, tx: number, ty: number): void => { // choose the crawl direction that brings it closer
  const { bb, e } = c, ax = bb.ny !== 0 ? 1 : 0, ay = 1 - ax;
  const s = (tx - e.x) * ax + (ty - e.y) * ay; if (Math.abs(s) < 6) return;
  bb.tx = ax * Math.sign(s); bb.ty = ay * Math.sign(s);
};
export const SKITTER_FSM: Record<string, FsmState<Ctx>> = {
  fall: {
    enter: (c) => { orient(c, 0, -1, c.bb.tx || c.e.face, 0); c.bb.ty = 0; c.bb.air = 0; setState(c.e, 'move'); if (c.bb.hop) { c.e.vx = c.bb.hop[0]; c.e.vy = c.bb.hop[1]; c.e.ground = false; } },
    exit: (c) => { c.bb.hop = null; },
    tick: (c, t) => { if (c.bb.hop) c.wx = c.bb.hop[0]; if (c.e.ground && t > 1) return c.bb.tired ? 'recover' : 'crawl'; if (t > 4 && c.e.liquid) c.wx = c.e.face * c.speed; },
  },
  run: { // out of sight: scurry along the ground field like everybody else; climbs when it sees the player or meets a wall that leads up
    enter: (c) => { setState(c.e, 'move'); orient(c, 0, -1, c.e.face, 0); },
    tick: (c, t) => {
      const { e, bb } = c; if (e.alert <= 0.2 || (c.see && t > 20)) return 'crawl';
      chase(c, c.speed); e.aim = e.face > 0 ? 0 : 3.14159;
      const up = e.wall && c.w.s.flow && t > 30 ? flowTarget(c.w.s.flow.air, e.x, e.y, 5) : null;
      if (up && up.y < e.y - 24 && bb.blk > 6) { bb.tx = e.wall; bb.ty = 0; return 'crawl'; }
      return undefined;
    },
  },
  crawl: {
    enter: (c) => { setState(c.e, 'crawl'); c.bb.air = 0; if (!c.bb.tx && !c.bb.ty) c.bb.tx = c.e.face; },
    tick: (c, t) => {
      const { e, bb, p } = c, hunt = !!p && (c.see || e.alert > 0.2);
      if (e.st.burn > 0 && bb.ny > 0) return 'fall';                                 // lets go of the ceiling
      if (hunt && !c.see && t > 60 && bb.ny < 0 && e.ground) return 'run';
      if (hunt && t % 24 === 23) {
        const f = !c.see && c.w.s.flow ? flowTarget(c.w.s.flow.air, e.x, e.y, 5) : null, gx = f ? f.x : c.see ? p!.x : bb.sx, gy = f ? f.y : c.see ? p!.y : bb.sy;
        const dx = gx - e.x, dy = gy - e.y, out = dx * bb.nx + dy * bb.ny, along = Math.abs(dx * bb.ny) + Math.abs(dy * bb.nx);
        if (f && out > -4 && (out > 16 && out > along || stuckFor(c) > 0)) { // the way leads off this surface: let go and hop
          const T = 24; bb.wpn = 0; bb.hop = [clamp(dx / T, -2.8, 2.8), clamp(dy / T - GRAV * T / 2, -5.4, 0)]; return 'fall';
        }
        steer(c, gx, gy);
      }
      else if (!hunt && t % 150 === 149) { bb.tx = -bb.tx; bb.ty = -bb.ty; }
      if (c.see && c.d < (bb.ny > 0 ? 110 : 74) && e.atkCd <= 0 && t > 20 && takeToken()) return 'windup';
      crawl(c, c.speed * (hunt ? 1 : 0.5));
      if (bb.tx) e.face = bb.tx > 0 ? 1 : -1;
      e.aim = p && hunt ? aimAt(e, p) : datan2(bb.ty, bb.tx);
      return undefined;
    },
  },
  windup: {
    enter: (c) => { const p = c.p!; windup(c, 'pounce', 22, 9, p.x, p.y); c.e.vx = c.e.vy = 0; },
    tick: (c, t) => {
      const { e, p, bb } = c; c.moved = true; if (!p) return 'crawl';
      faceTo(e, p.x); if (t < 14) { bb.ax = p.x + p.vx * 8; bb.ay = p.y; } e.aim = datan2(bb.ay - e.y, bb.ax - e.x);
      if (t >= 22) return 'pounce';
      return undefined;
    },
  },
  pounce: {
    enter: (c) => { // ballistic: solve the arc for a fixed flight time
      const { e, bb } = c, dx = bb.ax - e.x, dy = bb.ay - e.y, T = Math.max(14, Math.min(34, Math.abs(dx) / 3.4 + (dy < -10 ? 10 : 2)));
      orient(c, 0, -1, dx > 0 ? 1 : -1, 0); setState(e, 'pounce'); bb.tele = null; e.ground = false;
      e.vx = Math.max(-4, Math.min(4, dx / T)); e.vy = Math.max(-5.2, Math.min(4, dy / T - GRAV * T / 2)); e.face = dx > 0 ? 1 : -1;
    },
    tick: (c, t) => {
      const { e, bb } = c; c.wx = e.vx; e.aim = datan2(e.vy, e.vx);
      if (contact(c, 1, 2.2) || (t > 3 && e.ground) || t > 80) { bb.tired = 1; e.atkCd = 85; calm(c); if (!e.ground) { e.vx *= -0.5; e.vy = -1.5; return 'fall'; } return 'recover'; }
      return undefined;
    },
  },
  recover: {
    enter: (c) => { setState(c.e, 'recover'); },
    tick: (c, t) => { if (t >= 32) { c.bb.tired = 0; return 'crawl'; } return undefined; },
  },
  stunned: { enter: (c) => { orient(c, 0, -1, c.e.face, 0); setState(c.e, 'stunned'); calm(c); }, tick: (_c, t) => (t > 24 ? 'fall' : undefined) },
};
export function skitterBrain(c: Ctx): void {
  const h = host(c.e);
  if (c.bb.big && h.fsm !== 'stunned') fsmGo(SKITTER_FSM, h, c, 'stunned');
  fsmTick(SKITTER_FSM, h, c); c.trace = h.fsm;
}

// ───────────── Volt Eel ─────────────
const inWater = (e: EnemyEnt): boolean => e.liquid === M.WATER || e.liquid === M.ICHOR;
export const EEL_FSM: Record<string, FsmState<Ctx>> = {
  swim: {
    enter: (c) => setState(c.e, 'fly'),
    tick: (c, t) => {
      const { e, bb, p } = c, d = e.id % 2 ? 1 : -1; if (!inWater(e)) return t > 3 ? 'air' : undefined;
      if (!p || !(c.see || e.alert > 0.2)) { // lazy laps
        const a = c.tick * 0.02 * d + e.id; c.wx = dcos(a) * c.speed * 0.5; c.wy = dsin(a * 1.7) * 0.25; keepWet(c); return undefined;
      }
      const wet = p.liquid === M.WATER || c.w.grid.get(p.x, p.y + 8) === M.WATER;
      if (e.atkCd <= 0 && t > 20) {
        if (wet && c.d < 80 && takeToken()) return 'charge';
        if (c.see && c.d < 84 && takeToken()) return 'windup';
      }
      const near = c.d < 34; flyTo(c, near ? p.x + d * 50 : p.x, p.y + 6, c.speed); keepWet(c); return undefined;
    },
  },
  charge: { // electrifies the pool it swims in
    enter: (c) => windup(c, 'zap', 32, 54),
    tick: (c, t) => {
      const { e, bb, w, p } = c; bb.charge = t / 32; c.wx = c.wy = 0; if (bb.tele) { bb.tele.x = e.x; bb.tele.y = e.y; }
      if (t < 32) return undefined;
      bb.charge = 0; setState(e, 'attack'); w.grid.zap(e.x, e.y, 6, 420); w.emit({ t: 'zap', x: e.x, y: e.y, n: 54, el: 'shock', id: e.id });
      if (p && inWater(e) && p.liquid && c.d < 58) contact(c, 1, 1, 116, 'shock');
      return 'rest';
    },
    exit: (c) => { c.bb.charge = 0; },
  },
  windup: { enter: (c) => windup(c, 'leap', 24, 8, c.p!.x, c.p!.y), tick: (c, t) => { const { e, p } = c; if (p && t < 18) e.aim = aimAt(e, p); c.wx = -dcos(e.aim) * 0.5; c.wy = -dsin(e.aim) * 0.5; return t >= 24 ? 'leap' : undefined; } },
  leap: {
    enter: (c) => { const { e } = c; setState(e, 'dive'); c.bb.tele = null; e.vx = dcos(e.aim) * 4.4; e.vy = dsin(e.aim) * 4.4 - 0.9; },
    tick: (c, t) => {
      const { e } = c; c.wx = e.vx * 0.99; c.wy = e.vy + 0.11; c.acc = 1; e.aim = datan2(e.vy, e.vx); e.face = e.vx > 0 ? 1 : -1;
      return contact(c, 1, 2, 3, 'shock') || t > 46 || c.bb.blk > 1 || (t > 12 && inWater(e)) ? 'rest' : undefined;
    },
  },
  rest: { enter: (c) => { calm(c); setState(c.e, 'recover'); c.e.atkCd = 75; }, tick: (c, t) => { if (!inWater(c.e)) c.wy = 0.5; return t > 26 ? (inWater(c.e) ? 'swim' : 'air') : undefined; } },
  air: { // out of its element: hovers slowly towards the nearest water
    enter: (c) => setState(c.e, 'move'),
    tick: (c, t) => {
      const { e, bb, p, w } = c; if (inWater(e) && t > 4) return 'swim';
      if (t % 60 === 0) { const f = findMat(w, e.x, e.y, M.WATER, 200, 4); bb.wx = f ? f.x : null; bb.wy = f ? f.y + 5 : 0; }
      if (c.see && c.d < 70 && e.atkCd <= 0 && t > 30 && takeToken()) return 'windup';
      if (bb.wx != null) flyTo(c, bb.wx, bb.wy, c.speed * 0.55, 4);
      else if (p && e.alert > 0.2) flyChase(c, c.speed * 0.5);
      else { c.wy = dsin(c.tick * 0.05 + e.id) * 0.2; }
      return undefined;
    },
  },
};
/** Do not leave the pool while swimming about. */
function keepWet(c: Ctx): void {
  const g = c.w.grid, { e } = c;
  if (c.wy < 0 && g.get(e.x, e.y - 7) !== M.WATER) c.wy = 0.25;
  if (c.wx && g.get(e.x + Math.sign(c.wx) * 9, e.y) !== M.WATER) c.wx = 0;
}
export function eelBrain(c: Ctx): void {
  const { e } = c, h = host(e); c.acc = 0.12;
  fsmTick(EEL_FSM, h, c); c.trace = h.fsm;
  if (Math.abs(c.wx) > 0.3 && h.fsm !== 'leap') e.face = c.wx > 0 ? 1 : -1;
  if (h.fsm === 'swim' || h.fsm === 'air') e.aim = datan2(e.vy, e.vx || e.face * 0.1);
}
/** Drag a chain of points behind the head, `gap` apart. */
export function follow(e: EnemyEnt, gap: number): void {
  const s = e.seg; if (!s) return;
  let x = e.x, y = e.y;
  for (let i = 0; i < s.length; i += 2) {
    const d = dist(x, y, s[i], s[i + 1]);
    if (d > gap) { s[i] = x + (s[i] - x) * gap / d; s[i + 1] = y + (s[i + 1] - y) * gap / d; }
    x = s[i]; y = s[i + 1];
  }
}
