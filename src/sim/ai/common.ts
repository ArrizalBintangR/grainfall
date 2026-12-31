/** Senses, locomotion and attack helpers shared by all brains. */
import { datan2, dcos, dist, dsin, approach, angDiff, clamp, hash01, PI } from '../../core/dmath';
import { IS_SOLID, M } from '../../core/materials';
import type { Element, EnemyEnt, IWorld, PlayerEnt, ProjEnt, ProjSpec, RopeEnt, PropEnt } from '../../core/types';
import { ENEMIES, scaleDmg, type EnemyDef } from '../../data/enemies';
import { meleeBox, nearestPlayer, spawnProj } from '../combat';
import { moveBody } from '../physics';
import type { BTCtx } from './bt';
import { flowTarget } from './flowfield';

export const GRAV = 0.28;
/** Per-tick scratch context handed to a brain. Rebuilt for every enemy: nothing in it survives the tick except via e.bb. */
export interface Ctx extends BTCtx {
  w: IWorld; e: EnemyEnt; bb: Record<string, any>; def: EnemyDef;
  p: PlayerEnt | null; d: number; see: boolean; hurt: boolean;
  speed: number; dmg: number; el: Element;
  /** desired velocity; walkers only use wx */ wx: number; wy: number; acc: number;
  /** brain moved the body itself */ moved: boolean; /** chase() decides about jumps */ climb: boolean;
}

// ───────────── state & telegraphs ─────────────
export function setState(e: EnemyEnt, s: string): void { if (e.state !== s) { e.state = s; e.stT = 0; } }
export function faceTo(e: EnemyEnt, x: number): void { if (Math.abs(x - e.x) > 2) e.face = x > e.x ? 1 : -1; }
/** Announce a danger zone (circle, or lane when ang+len are given). */
export function telegraph(c: Ctx, x: number, y: number, r: number, t: number, ang?: number, len?: number): void {
  c.bb.tele = ang === undefined ? { x, y, r, t, T: t } : { x, y, r, t, T: t, ang, len: len ?? 60 };
  c.w.emit({ t: 'telegraph', x, y, n: r, ang, id: c.e.id, who: t });
}
/** Common start of an attack: windup state, its length for the view, and a name for the debugger. */
export function windup(c: Ctx, name: string, t: number, r: number, x = c.e.x, y = c.e.y, state = 'windup'): void {
  setState(c.e, state); c.e.stT = 0; c.bb.wT = t; c.bb.atk = name; telegraph(c, x, y, r, t);
}
export function calm(c: Ctx): void { c.bb.tele = null; c.bb.atk = ''; }

// ───────────── senses ─────────────
const lampOf = (p: PlayerEnt): number => p.stats?.lampR ?? 80;
/** A bright lamp gives you away. */
export const sightRange = (p: PlayerEnt): number => 110 + Math.min(110, lampOf(p) * 0.6);
export function sense(c: Ctx): void {
  const { w, e, bb } = c, s = w.s, p = c.p;
  c.hurt = e.hp < bb.hp0; bb.hp0 = e.hp;
  if ((s.tick + e.id) % 6 === 0) {
    bb.see = p && c.d < sightRange(p) * (e.alert > 0 ? 1.35 : 1) && w.grid.los(e.x, e.y - e.h * 0.3, p.x, p.y - 4) ? 1 : 0;
  }
  if (p && (bb.see || c.hurt)) { bb.sx = p.x; bb.sy = p.y; e.alert = 1; e.target = p.idx; }
  else e.alert = Math.max(0, e.alert - 0.003);
  c.see = !!bb.see && !!p;
  if (heard(c)) { bb.hx = s.noise.x; bb.hy = s.noise.y; bb.hT = s.tick; }
}
export function heard(c: Ctx): boolean {
  const n = c.w.s.noise, age = c.w.s.tick - n.t;
  return n.r > 0 && age >= 0 && age <= 10 && dist(c.e.x, c.e.y, n.x, n.y) < n.r;
}
/** Asleep enemies only look around every 8th tick. Returns true while asleep. */
export function asleep(c: Ctx): boolean {
  const { w, e, bb } = c;
  if (!bb.sleep) {
    if (e.alert <= 0 && c.d > 430 && (w.s.tick + e.id) % 64 === 0 && (e.ground || c.def.fly)) { bb.sleep = 1; setState(e, 'idle'); }
    return !!bb.sleep;
  }
  if (e.hp < bb.hp0) { bb.sleep = 0; return false; }
  if ((w.s.tick + e.id) % 8 !== 0) return true;
  if (heard(c)) { bb.sleep = 0; return false; }
  if (c.p && c.d < sightRange(c.p) && (c.d < 40 || w.grid.los(e.x, e.y - e.h * 0.3, c.p.x, c.p.y - 4))) { bb.sleep = 0; return false; }
  return true;
}
export function newCtx(): Ctx {
  return { mem: {}, tick: 0, trace: '', w: null!, e: null!, bb: null!, def: null!, p: null, d: 9999, see: false, hurt: false, speed: 0, dmg: 0, el: 'phys', wx: 0, wy: 0, acc: 0, moved: false, climb: false };
}
export function fillCtx(c: Ctx, w: IWorld, e: EnemyEnt): Ctx {
  c.w = w; c.e = e; c.bb = e.bb; c.def = ENEMIES[e.type]; c.tick = w.s.tick; c.trace = '';
  c.p = nearestPlayer(w, e.x, e.y); c.d = c.p ? dist(e.x, e.y, c.p.x, c.p.y) : 9999;
  c.see = false; c.hurt = false; c.moved = false; c.wx = c.wy = 0; c.acc = 0.14;
  c.speed = c.def.speed * (e.elite === 4 ? 1.35 : 1) * (e.st.slow > 0 ? 0.55 : 1) * (e.liquid && !c.def.fly ? 0.6 : 1);
  c.dmg = c.def.dmg * scaleDmg(w.s.floor, w.s.loop);
  c.el = e.elite === 1 ? 'fire' : e.elite === 3 ? 'frost' : 'phys';
  return c;
}

// ───────────── attack tokens: only a few enemies may start an attack at the same time ─────────────
let tokens = 0; // recounted by updateAIGlobal at the start of every tick
const BUSY: Record<string, 1> = { windup: 1, attack: 1, pounce: 1, dive: 1, throw: 1 };
export function countTokens(w: IWorld): void {
  tokens = 1 + 2 * Math.max(1, w.s.players.length);
  for (const e of w.s.enemies) if (!e.boss && BUSY[e.state]) tokens--;
}
export function takeToken(): boolean { if (tokens <= 0) return false; tokens--; return true; }

// ───────────── locomotion ─────────────
export const hazardAt = (w: IWorld, x: number, y: number): boolean => {
  const m = w.grid.get(x, y); return m === M.LAVA || m === M.FIRE || m === M.ACID;
};
const fireproof = (e: EnemyEnt): boolean => e.type === 'cinder' || e.elite === 1;
/** Is there something nasty on the floor just ahead? */
export function dangerAhead(c: Ctx, dir: number): boolean {
  if (fireproof(c.e)) return false;
  const { w, e } = c, x = e.x + dir * (e.w / 2 + 5), y = e.y + e.h / 2;
  return hazardAt(w, x, y - 3) || hazardAt(w, x, y + 2) || (!w.grid.solid(x, y + 2) && (hazardAt(w, x, y + 12) || hazardAt(w, x, y + 24)));
}
export function jump(e: EnemyEnt, height: number): void {
  if (!e.ground) return;
  e.vy = -Math.sqrt(2 * GRAV * clamp(height, 10, 52)); e.ground = false;
}
/** Which way is the shorter one off whatever solid bit is holding the body up? */
function offRim(c: Ctx): number {
  const { e, w } = c, fy = e.y + e.h / 2 + 2, x0 = Math.floor(e.x - e.w / 2), x1 = Math.ceil(e.x + e.w / 2);
  let l = 0, r = 0;
  for (let x = x0; x < x1; x++) if (w.grid.solid(x, fy) || w.grid.solid(x, fy - 1)) { if (!l) l = x; r = x; }
  return !l ? 0 : r + 1 - x0 <= x1 - l ? 1 : -1;
}
/** Jump only with free air above; otherwise step aside from under the overhang first. */
function leapUp(c: Ctx, height: number, speed: number): void {
  const { e, w } = c, x0 = Math.floor(e.x - e.w / 2), x1 = Math.ceil(e.x + e.w / 2), top = e.y - e.h / 2;
  let l = -1, r = -1;
  for (let x = x0; x < x1; x++) for (let y = top - 1; y > top - Math.min(52, height); y -= 2) if (w.grid.solid(x, y)) { if (l < 0) l = x; r = x; break; }
  if (l < 0) { jump(e, height); return; }
  c.wx = r + 1 - x0 <= x1 - l ? speed : -speed;
}
/** Nothing holds a hungry thing for long: whoever is stuck claws the terrain away. */
function claw(c: Ctx, ux: number, uy: number): void {
  const { e, w, bb } = c, x = e.x + ux * 7, y = e.y - 4 + uy * 9, r = w.grid.carve(x, y, e.h * 0.7, 100, false);
  if (r.n) w.emit({ t: 'dig', x, y, n: r.n, mat: r.mat, id: e.id }); bb.blk = 0; if (uy < 0.5) jump(e, 30);
}
/** Walk towards a point: jumps over obstacles and up ledges, drops through planks, refuses to walk into fire. Returns true on arrival. */
export function walkTo(c: Ctx, x: number, y: number, speed: number, brave = false, reach = 24): boolean {
  const { e, bb } = c, dx = x - e.x, dy = y - e.y, dir = dx > 0 ? 1 : -1;
  if (Math.abs(dx) < 5 && Math.abs(dy) < reach) return true;
  if (Math.abs(dx) > 3) { c.wx = dir * speed; e.face = dir; }
  if (e.ground) {
    const danger = !brave && dangerAhead(c, dir);
    if (danger) { if (dy < 20 && c.tick % 40 < 2) jump(e, 34); else c.wx = 0; }
    else if (dy > 12 && Math.abs(dx) < 14) {
      e.drop = 8;
      if (Math.abs(dx) < 9) c.wx = speed * offRim(c); // standing on the rim of a shaft
    }
    else if (bb.blk > 1) { if (bb.blk > 90) claw(c, dir, 0); else jump(e, bb.blk % 40 > 20 ? 52 : 30); }
    else if (dy < -14 && Math.abs(dx) < 28 && !c.climb) leapUp(c, -dy + 14, speed);
  } else if (e.liquid && dy < 4 && e.vy > -1) e.vy -= 0.3;
  return false;
}
/** Counts how many windows of 60 ticks in a row it failed to get anywhere (0 = fine). */
export function stuckFor(c: Ctx): number {
  const { e, bb, tick } = c;
  if (bb.wpT === undefined || tick - bb.wpT > 140) { bb.wpT = tick; bb.wpx = e.x; bb.wpy = e.y; bb.wpn = 0; }
  else if (tick - bb.wpT >= 60) { bb.wpn = dist(e.x, e.y, bb.wpx, bb.wpy) < 18 ? bb.wpn + 1 : 0; bb.wpT = tick; bb.wpx = e.x; bb.wpy = e.y; }
  return bb.wpn;
}
/** Chase the nearest player: straight when he is level with us, otherwise downhill on the ground flow field. */
export function chase(c: Ctx, speed: number): void {
  const { w, e, p, bb } = c;
  const tx = c.see && p ? p.x : bb.sx ?? e.x, ty = c.see && p ? p.y : bb.sy ?? e.y;
  const stuck = c.see || c.d < 40 ? 0 : stuckFor(c);
  if (stuck) { // try the other way for a second; if that did not help either, dig towards the player
    const n = c.tick - bb.wpT, dir = (stuck + e.id) & 1 ? 1 : -1;
    if (stuck > 1 && n === 1) { const a = datan2(ty - e.y, tx - e.x); claw(c, dcos(a), dsin(a)); }
    if (stuck === 1 || n < 20) { c.wx = dir * speed; e.face = dir; if (bb.blk > 1) jump(e, 34); return; }
  }
  if (!(c.see && Math.abs(ty - e.y) < 18) && w.s.flow) {
    const t = flowTarget(w.s.flow.ground, e.x, e.y + e.h / 2 - 3, 3);
    if (t) {
      const up = e.ground;
      c.climb = true; walkTo(c, t.x, t.y - e.h / 2 + 4, speed, false, 0); c.climb = false;
      if (up && e.ground) { // the way leads up: jump high enough for the whole climb
        const feet = e.y + e.h / 2, far = flowTarget(w.s.flow.ground, e.x, feet - 3, 8)!;
        if (far.y < feet - 14 && Math.abs(far.x - e.x) < 44 && t.y < feet - 6) leapUp(c, feet - far.y + 10, speed);
      }
      return;
    }
  }
  walkTo(c, tx, ty, speed);
}
/** Fliers: accelerate towards a point, slowing down on arrival. */
export function flyTo(c: Ctx, x: number, y: number, speed: number, arrive = 20): void {
  const dx = x - c.e.x, dy = y - c.e.y, d = Math.sqrt(dx * dx + dy * dy) || 1, k = speed * Math.min(1, d / arrive) / d;
  c.wx = dx * k; c.wy = dy * k;
}
/** Fliers without line of sight follow the air flow field. */
export function flyChase(c: Ctx, speed: number): void {
  const t = !c.see && c.w.s.flow ? flowTarget(c.w.s.flow.air, c.e.x, c.e.y, 3) : null;
  if (t) flyTo(c, t.x, t.y, speed, 1); else if (c.p && c.see) flyTo(c, c.p.x, c.p.y - 8, speed); else flyTo(c, c.bb.sx ?? c.e.x, c.bb.sy ?? c.e.y, speed);
}
/** Gravity / drag / collision. The brain only sets c.wx, c.wy. */
export function integrate(c: Ctx): void {
  const { w, e, bb } = c;
  if (c.def.fly) { e.vx = approach(e.vx, c.wx, c.acc); e.vy = approach(e.vy, c.wy, c.acc); }
  else {
    e.vx = approach(e.vx, c.wx, e.ground ? c.acc : c.acc * 0.6);
    e.vy = Math.min(e.vy + (e.liquid ? GRAV * 0.45 : GRAV), e.liquid ? 1.4 : 6);
  }
  const r = moveBody(w, e, { step: 4, planks: !c.def.fly });
  if (e.drop > 0) e.drop--;
  bb.blk = r.hitX && c.wx !== 0 ? (bb.blk ?? 0) + 1 : Math.abs(e.vx) > 0.3 ? 0 : bb.blk ?? 0;
}
export function turnAim(e: EnemyEnt, a: number, rate: number): void { const d = angDiff(e.aim, a); e.aim += clamp(d, -rate, rate); if (e.aim > PI) e.aim -= 2 * PI; else if (e.aim < -PI) e.aim += 2 * PI; }
export const aimAt = (e: EnemyEnt, p: { x: number; y: number }): number => datan2(p.y - e.y, p.x - e.x);

// ───────────── attacks ─────────────
export function strike(c: Ctx, reach: number, h: number, mul = 1, knock = 2.2, el = c.el): boolean {
  const { e } = c; return meleeBox(c.w, e, e.x + e.face * reach / 2, e.y, reach + e.w / 2, h, c.dmg * mul, knock, el);
}
export function contact(c: Ctx, mul = 1, knock = 2, grow = 2, el = c.el): boolean {
  const { e } = c; return meleeBox(c.w, e, e.x, e.y, e.w + grow, e.h + grow, c.dmg * mul, knock, el);
}
export const spec = (o: Partial<ProjSpec>): ProjSpec => ({
  r: 2, speed: 2.4, grav: 0, ttl: 180, pierce: 0, bounce: 0, homing: 0, explodeR: 0, explodePower: 0, dig: 0,
  trailMat: 0, dropMat: 0, dropN: 0, sprite: 'spit', color: 0xffffff, light: 0, ...o });
export function shoot(c: Ctx, ang: number, sp: ProjSpec, mul: number, el: Element = c.el, knock = 1.5, x = c.e.x, y = c.e.y): ProjEnt {
  c.w.emit({ t: 'enemyShoot', x, y, ang, s: sp.sprite, id: c.e.id, el });
  return spawnProj(c.w, 1, c.e.id, x, y, ang, sp, c.dmg * mul, el, knock);
}
/** Launch angle that lands a projectile on (dx,dy); low arc, or a 45° lob when out of range. */
export function lob(dx: number, dy: number, v: number, g: number): number {
  const x = Math.abs(dx) || 0.01, y = -dy, v2 = v * v, q = v2 * v2 - g * (g * x * x + 2 * y * v2);
  const t = q < 0 ? 1 : (v2 - Math.sqrt(q)) / (g * x);
  return datan2(-t * x, dx || 0.01);
}
export const ray = (a: number, r: number): { x: number; y: number } => ({ x: dcos(a) * r, y: dsin(a) * r });
/** Deterministic per-entity noise that does not consume the world RNG. */
export const jitter = (e: EnemyEnt, k: number): number => hash01(e.id, k, 77);
export const solidBox = (w: IWorld, x: number, y: number, bw: number, bh: number): boolean => w.grid.rectSolid(Math.floor(x - bw / 2), Math.floor(y - bh / 2), Math.ceil(x + bw / 2), Math.ceil(y + bh / 2));

// ───────────── looking for things ─────────────
/** Nearest cell of a material, probing a coarse square spiral (step 8). */
export function findMat(w: IWorld, x: number, y: number, m: number, maxR: number, minDepth = 1): { x: number; y: number } | null {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  for (let r = 0; r <= maxR; r += 8) for (let i = -r; i <= r; i += 8) {
    const c = r === 0 ? 1 : 4;
    for (let k = 0; k < c; k++) {
      const px = x0 + (k === 0 ? i : k === 1 ? i : k === 2 ? -r : r), py = y0 + (k === 0 ? -r : k === 1 ? r : i);
      if (w.grid.get(px, py) === m && w.grid.get(px, py + minDepth) === m) return { x: px, y: py };
    }
  }
  return null;
}
export function findProp(w: IWorld, x: number, y: number, r: number, ok: (p: PropEnt) => boolean): PropEnt | null {
  let best: PropEnt | null = null, bd = r;
  for (const p of w.s.props) if (p.hp > 0 && ok(p)) { const d = dist(x, y, p.x, p.y); if (d < bd) { bd = d; best = p; } }
  return best;
}
/** A rope whose load hangs above the player. */
export function ropeAbove(w: IWorld, p: PlayerEnt): RopeEnt | null {
  for (const r of w.s.ropes) {
    if (r.cut || !r.prop) continue;
    const n = r.pts.length; if (n < 8) continue;
    if (Math.abs(r.pts[n - 4] - p.x) < 12 && r.pts[n - 3] < p.y - 24 && r.pts[n - 3] > p.y - 170) return r;
  }
  return null;
}
export const isSolidMat = (m: number): boolean => IS_SOLID[m] === 1;
