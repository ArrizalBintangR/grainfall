import './ext';
import { angDiff, clamp, datan2, dcos as cosA, dist, dsin as sinA, len, PI } from '../core/dmath';
import { M } from '../core/materials';
import type { Element, EnemyEnt, IWorld, PlayerEnt, ProjEnt, ProjSpec, PropEnt, PropType, Status } from '../core/types';
import { ELITES, ENEMIES, scaleDmg, scaleHp } from '../data/enemies';
import { initEnemy, onEnemyDeath } from './ai/index';
import { overlap, segBox } from './physics';
import { dropGrains, dropPickup, dropXp } from './pickups';
import { damageProp, makeProp } from './props';
import { cutRopesCircle } from './ropes';

/** dmg is final attacker-side damage (crit already multiplied in; `crit` is only reported). kx,ky = velocity impulse.
 *  proc = true marks secondary damage (DoT, arcs, terrain): no procs, no hitstop, ignores i-frames, no flinch. */
export interface Hit { dmg: number; kx: number; ky: number; el: Element; team: 0 | 1 | 2; src?: PlayerEnt | EnemyEnt | null; crit?: boolean; hitstop?: number; proc?: boolean }

export const TUNE = {
  hurtInvuln: 45, elemInvuln: 30,
  burnT: 130, oiledT: 360, wetT: 150, slowT: 110, freezeT: 90, bossSlowT: 50, shockT: 30, shockStun: 12, acidT: 180,
  frozenPhysMul: 1.7, wetShockMul: 1.6, oiledFireMul: 1.5, wetFireMul: 0.7, acidMul: 1.25, armouredMul: 0.6, shieldMul: 0.15,
  eliteHp: 2.1, eliteLoot: 3, eliteXp: 2.5, coopHp: 1.5, heartChance: 0.05,
};
export const noStatus = (): Status => ({ burn: 0, wet: 0, oiled: 0, shock: 0, frozen: 0, slow: 0, acid: 0 });
export const isPlayer = (s: PlayerEnt | EnemyEnt | null | undefined): s is PlayerEnt => !!s && (s as PlayerEnt).loadout !== undefined;
export const hasFlag = (p: PlayerEnt, f: string): boolean => p.stats.flags.includes(f);
export const envDmg = (w: IWorld): number => scaleDmg(w.s.floor || 1, w.s.loop);
export const envHp = (w: IWorld): number => scaleHp(w.s.floor || 1, w.s.loop);

/** freeze-frames, rate limited so rapid fire never turns into a slideshow */
export function hitstop(w: IWorld, n: number): void {
  const s = w.s; if (n <= 0 || s.tick < (s.stopT ?? 0)) return;
  s.hitstop = Math.max(s.hitstop, Math.min(7, Math.floor(n))); s.stopT = s.tick + s.hitstop + 8;
}
export function makeNoise(w: IWorld, x: number, y: number, r: number): void {
  const n = w.s.noise;
  if (w.s.tick - n.t > 8 || r >= n.r) w.s.noise = { x, y, t: w.s.tick, r };
}
/** elemental immunity of an enemy */
export function enemyImmune(e: EnemyEnt, el: Element): boolean {
  if (el === 'fire') return e.type === 'cinder' || e.elite === 1 || (e.type === 'boss_moth' && (e.bb.phase ?? 1) >= 2);
  if (el === 'acid') return e.type === 'alchemist';
  if (el === 'shock') return e.type === 'eel';
  if (el === 'frost') return e.elite === 3;
  return false;
}

// ───────────────────────── damage to players ─────────────────────────
/** team = who dealt it; 2 = environment. Returns damage dealt. */
export function hurtPlayer(w: IWorld, p: PlayerEnt, h: Hit): number {
  if (p.hp <= 0 || p.state === 'rewind' || w.s.phase !== 'play') return 0;
  if (!h.proc && p.invuln > 0) return 0;
  if (h.el !== 'phys' && p.stats.immune.includes(h.el)) return 0;
  const src = h.src;
  if (!h.proc && hasFlag(p, 'sandArmor') && (p.sandT ?? 0) <= 0) {
    p.sandT = 360; p.invuln = TUNE.elemInvuln; w.grid.fill(p.x, p.y - 14, 9, M.SAND, 0.4);
    w.emit({ t: 'break', x: p.x, y: p.y, s: 'sandArmor', who: p.idx, mat: M.SAND, shake: 0.2 });
    return 0;
  }
  let d = h.dmg * (1 - p.stats.armor);
  if (hasFlag(p, 'glassCannon')) d *= 1.8;
  if (!h.proc && p.st.acid > 0) d *= TUNE.acidMul;
  if (!(d > 0)) return 0;
  p.hp -= d;
  if (!h.proc) {
    p.invuln = TUNE.hurtInvuln; p.flash = 10; p.flaskT = 0;
    p.vx = clamp(h.kx, -6, 6); p.vy = clamp(h.ky, -5, 5); p.lock = 10; p.ground = false; p.jumping = false; p.dashT = 0;
    if (p.state !== 'hurt') { p.state = 'hurt'; p.stT = 0; }
    if (h.el === 'fire') p.st.burn = Math.max(p.st.burn, 70);
    if (h.el === 'frost') { if (p.st.wet > 0) p.st.frozen = Math.max(p.st.frozen, 35); p.st.slow = Math.max(p.st.slow, 80); }
    if (h.el === 'shock') { p.st.shock = 24; if (p.st.wet > 0) p.hp -= d * 0.4; }
    if (h.el === 'acid') p.st.acid = Math.max(p.st.acid, 90);
    hitstop(w, h.hitstop ?? 4);
    if (src && !isPlayer(src) && p.stats.thorns > 0) hurtEnemy(w, src, { dmg: p.stats.thorns, kx: 0, ky: 0, el: 'phys', team: 0, src: p, proc: true });
  }
  w.emit({ t: 'hurt', x: p.x, y: p.y, n: d, who: p.idx, el: h.el, ang: datan2(h.ky, h.kx), s: h.proc ? 'dot' : 'hit',
    shake: h.proc ? 0 : clamp(0.2 + d / p.stats.maxHp, 0.2, 0.7) });
  if (p.hp <= 0) killPlayer(w, p);
  return d;
}
function killPlayer(w: IWorld, p: PlayerEnt): void {
  p.hp = 0;
  if (hasFlag(p, 'secondWind') && !p.second && w.s.floorTick > 60) { p.second = true; p.hp = 1; p.rewFree = 90; return; }
  p.state = 'dead'; p.stT = 0; p.deadT = 0; p.dashT = 0; p.flaskT = 0; p.st = noStatus();
  w.emit({ t: 'death', x: p.x, y: p.y, who: p.idx, shake: 0.7 });
}
export function healPlayer(w: IWorld, p: PlayerEnt, n: number, quiet = false): void {
  if (p.hp <= 0 || p.hp >= p.stats.maxHp) return;
  p.hp = Math.min(p.stats.maxHp, p.hp + n);
  if (!quiet) w.emit({ t: 'heal', x: p.x, y: p.y, n, who: p.idx });
}

// ───────────────────────── damage to enemies ─────────────────────────
export function hurtEnemy(w: IWorld, e: EnemyEnt, h: Hit): number {
  if (e.hp <= 0 || e.dead) return 0;
  if (!h.proc && e.invuln > 0) return 0;
  const immune = h.el !== 'phys' && enemyImmune(e, h.el), st = e.st, src = isPlayer(h.src) ? h.src : null;
  let d = immune ? h.dmg * 0.1 : h.dmg, shattered = false;
  if (!h.proc) {
    if (e.bb.shield === 1 && h.kx * e.face < 0) d *= TUNE.shieldMul;
    if (e.elite === 5) d *= TUNE.armouredMul;
    if (st.acid > 0) d *= TUNE.acidMul;
    if (h.el === 'phys' && st.frozen > 0) { d *= TUNE.frozenPhysMul; st.frozen = 0; shattered = true; w.emit({ t: 'break', x: e.x, y: e.y, s: 'ice', id: e.id, mat: M.ICE, shake: 0.1 }); }
    if (h.el === 'fire' && !immune) {
      if (st.oiled > 0) { d *= TUNE.oiledFireMul; st.oiled = 0; st.burn = 260; w.emit({ t: 'ignite', x: e.x, y: e.y, n: 14, id: e.id }); }
      else if (st.wet > 0) { d *= TUNE.wetFireMul; st.wet = 0; } else st.burn = Math.max(st.burn, TUNE.burnT);
      if (st.frozen > 0) { st.frozen = 0; st.wet = 60; }
    }
    if (h.el === 'frost' && !immune) chill(w, e);
    if (h.el === 'acid' && !immune) st.acid = TUNE.acidT;
    if (h.el === 'time') st.slow = Math.max(st.slow, 60);
    if (h.el === 'shock' && !immune) { if (st.wet > 0) d *= TUNE.wetShockMul; shockFx(w, e, d, src, st.wet > 0); }
  }
  if (!(d > 0)) return 0;
  e.hp -= d; e.flash = h.proc ? Math.max(e.flash, 3) : 7;
  const kr = 1 - ENEMIES[e.type].knockRes;
  e.vx = clamp(e.vx + h.kx * kr, -9, 9); e.vy = clamp(e.vy + h.ky * kr, -8, 8);
  if (e.alert < 1 && h.team !== 2) e.alert = 1;
  if (src) { src.dmgDealt += d; if (src.stats.lifesteal > 0) healPlayer(w, src, Math.min(d, e.maxHp) * src.stats.lifesteal, true); }
  w.emit({ t: 'hit', x: e.x, y: e.y, n: d, crit: !!h.crit, s: 'enemy', id: e.id, el: h.el, who: src ? src.idx : -1, ang: datan2(h.ky, h.kx),
    shake: h.proc ? 0 : clamp(d / 400, 0.02, 0.2) + (h.crit ? 0.06 : 0) });
  if (!h.proc) {
    hitstop(w, (h.hitstop ?? 0) + (h.crit && h.hitstop ? 1 : 0));
    if (src && e.hp > 0) procs(w, src, e, d);
  }
  if (e.hp <= 0) killEnemy(w, e, src, shattered || st.frozen > 0, h);
  return d;
}
/** slow, then freeze when wet or already chilled */
export function chill(w: IWorld, e: EnemyEnt): void {
  const st = e.st;
  if (st.burn > 0) { st.burn = 0; st.wet = 30; return; }
  if (e.boss) { st.slow = Math.max(st.slow, TUNE.bossSlowT); return; }
  if (st.frozen <= 0 && (st.wet > 0 || st.slow > 40)) { st.frozen = TUNE.freezeT; st.wet = 0; st.slow = 0; w.emit({ t: 'freeze', x: e.x, y: e.y, id: e.id, n: e.w }); }
  else if (st.frozen <= 0) st.slow = TUNE.slowT;
}
function shockFx(w: IWorld, e: EnemyEnt, d: number, src: PlayerEnt | null, wet: boolean): void {
  if (e.st.shock <= 0) e.st.shock = TUNE.shockT;
  const arcs = src && hasFlag(src, 'chainShock') ? 3 : wet ? 2 : 0;
  if (!arcs) return;
  const hit: EnemyEnt[] = [e]; let from = e;
  for (let k = 0; k < arcs; k++) {
    let best: EnemyEnt | null = null, bd = 80;
    for (const o of w.s.enemies) if (o.hp > 0 && !hit.includes(o) && !enemyImmune(o, 'shock')) { const q = dist(from.x, from.y, o.x, o.y); if (q < bd) { bd = q; best = o; } }
    if (!best) break;
    hit.push(best); w.emit({ t: 'zap', x: from.x, y: from.y, x2: best.x, y2: best.y, n: bd });
    if (best.st.shock <= 0) best.st.shock = TUNE.shockT;
    hurtEnemy(w, best, { dmg: d * 0.5, kx: 0, ky: -0.5, el: 'shock', team: 0, src, proc: true }); from = best;
  }
}
function procs(w: IWorld, p: PlayerEnt, e: EnemyEnt, d: number): void {
  const s = p.stats, r = w.rng;
  if (s.burn > 0 && r.chance(s.burn) && !enemyImmune(e, 'fire')) {
    if (e.st.oiled > 0) { e.st.oiled = 0; e.st.burn = 260; } else e.st.burn = Math.max(e.st.burn, TUNE.burnT);
    w.emit({ t: 'ignite', x: e.x, y: e.y, n: 6, id: e.id });
  }
  if (s.shock > 0 && r.chance(s.shock) && !enemyImmune(e, 'shock')) {
    w.emit({ t: 'zap', x: e.x, y: e.y - 20, x2: e.x, y2: e.y, n: 20 }); shockFx(w, e, d * 0.6, p, e.st.wet > 0);
    if (e.hp > 0) hurtEnemy(w, e, { dmg: d * 0.35, kx: 0, ky: 0, el: 'shock', team: 0, src: p, proc: true });
  }
  if (e.hp > 0 && s.frost > 0 && r.chance(s.frost) && !enemyImmune(e, 'frost')) { e.st.slow = Math.max(e.st.slow, 41); chill(w, e); }
  if (hasFlag(p, 'oilStrike')) { if (e.st.burn <= 0) e.st.oiled = TUNE.oiledT; if (r.chance(0.15)) w.grid.fill(e.x, e.y, 4, M.OIL, 0.7); }
}
function killEnemy(w: IWorld, e: EnemyEnt, by: PlayerEnt | null, frozen: boolean, h: Hit): void {
  e.hp = 0; e.dead = true;
  const s = w.s, def = ENEMIES[e.type], r = w.rng;
  if (by) { by.kills++; hitstop(w, h.proc ? 0 : 3); }
  else { const n = nearestPlayer(w, e.x, e.y); if (n) n.kills++; }
  w.emit({ t: 'kill', x: e.x, y: e.y, n: e.maxHp, s: e.type, id: e.id, who: by ? by.idx : -1, mat: def.blood, ang: datan2(h.ky, h.kx), el: h.el, color: def.color,
    shake: e.boss ? 0.8 : clamp(0.08 + e.maxHp / 900, 0.08, 0.3) });
  const child = !!e.bb.child, el = e.elite > 0;
  const mul = (el ? TUNE.eliteLoot : 1) * (1 + 0.12 * (s.floor - 1)) * (1 + 0.8 * s.loop) * (child ? 0.3 : 1) * (e.bb.summoned ? 0.2 : 1);
  let g = def.grains * mul; if (by && hasFlag(by, 'midas')) g = g * 1.6 + 4;
  dropGrains(w, e.x, e.y, Math.round(g), e.boss ? 40 : 7);
  dropXp(w, e.x, e.y, def.xp * (el ? TUNE.eliteXp : 1) * (1 + 0.1 * (s.floor - 1)) * (1 + 0.5 * s.loop) * (child ? 0.3 : 1));
  if (e.boss && !child) { for (let k = 0; k < 3; k++) dropPickup(w, 'heart', e.x + (k - 1) * 14, e.y, 1); dropPickup(w, 'flask', e.x, e.y - 8, 1); }
  else if (r.chance(el ? 0.5 : TUNE.heartChance)) dropPickup(w, 'heart', e.x, e.y, 1);
  if (def.blood) w.grid.fill(e.x, e.y, Math.min(8, 2 + e.w * 0.25), def.blood, 0.35);
  if (by && hasFlag(by, 'timeEater')) by.chrono = Math.min(by.stats.chronoMax, by.chrono + 30);
  if (frozen && by && hasFlag(by, 'shatter')) for (let k = 0; k < 8; k++)
    spawnProj(w, 0, by.idx, e.x, e.y, k * PI / 4 + 0.2, SHARD, 8 + e.maxHp * 0.12, 'frost', 1);
  if (by && hasFlag(by, 'volatile') && h.el !== 'time') explode(w, e.x, e.y, 22 * Math.min(2, by.stats.explodeMul), 40, 6 + e.maxHp * 0.25, 'fire', 0, by);
  if (e.elite === 2) explode(w, e.x, e.y, 30, 50, 14, 'fire', 2);
  if (e.elite === 3) { w.grid.freeze(e.x, e.y, 26); w.emit({ t: 'freeze', x: e.x, y: e.y, n: 26 }); }
  onEnemyDeath(w, e);
}
const SHARD: ProjSpec = { r: 2, speed: 4.5, grav: 0.05, ttl: 40, pierce: 1, bounce: 0, homing: 0, explodeR: 0, explodePower: 0, dig: 0, trailMat: 0, dropMat: M.ICE, dropN: 2, sprite: 'shard', color: 0xb8f0ff, light: 14 };

// ───────────────────────── queries ─────────────────────────
/** segment vs enemy (body box + chain segments), grown by r. entry t 0..1 or -1 */
export function segEnemy(e: EnemyEnt, x: number, y: number, dx: number, dy: number, r: number): number {
  let t = segBox(x, y, dx, dy, e.x, e.y, e.w, e.h, r);
  const s = e.seg;
  if (s && t !== 0) { const d = e.w / 1.2; for (let i = 0; i + 1 < s.length; i += 2) { const q = segBox(x, y, dx, dy, s[i], s[i + 1], d, d, r); if (q >= 0 && (t < 0 || q < t)) t = q; } }
  return t;
}
/** distance from a point to the enemy's surface (0 inside) */
export function distEnemy(e: EnemyEnt, x: number, y: number): number {
  const bx = Math.max(0, Math.abs(x - e.x) - e.w / 2), by = Math.max(0, Math.abs(y - e.y) - e.h / 2);
  let d = Math.sqrt(bx * bx + by * by);
  const s = e.seg; if (s) for (let i = 0; i + 1 < s.length; i += 2) d = Math.min(d, Math.max(0, dist(x, y, s[i], s[i + 1]) - e.w / 2.4));
  return d;
}
/** is any part of the box inside the sector? */
export function inSector(x: number, y: number, ang: number, arc: number, range: number, bx: number, by: number, bw: number, bh: number): boolean {
  const nx = clamp(x, bx - bw / 2, bx + bw / 2), ny = clamp(y, by - bh / 2, by + bh / 2), d = len(nx - x, ny - y);
  if (d > range) return false;
  if (d < 6 || arc >= 6.2) return true;
  if (Math.abs(angDiff(ang, datan2(ny - y, nx - x))) <= arc / 2) return true;
  const cd = len(bx - x, by - y);
  return Math.abs(angDiff(ang, datan2(by - y, bx - x))) <= arc / 2 + Math.min(1, (Math.min(bw, bh) * 0.5) / Math.max(cd, 1));
}
/** nearest living player or null */
export function nearestPlayer(w: IWorld, x: number, y: number): PlayerEnt | null {
  let best: PlayerEnt | null = null, bd = Infinity;
  for (const p of w.s.players) if (p.hp > 0) { const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y); if (d < bd) { bd = d; best = p; } }
  return best;
}
/** damage a melee/contact box deals to players; returns true on hit */
export function meleeBox(w: IWorld, e: EnemyEnt, x: number, y: number, bw: number, bh: number, dmg: number, knock: number, el: Element = 'phys'): boolean {
  let any = false; const box = { x, y, w: bw, h: bh };
  for (const p of w.s.players) {
    if (p.hp <= 0 || !overlap(box, p)) continue;
    const dir = p.x === e.x ? e.face : p.x > e.x ? 1 : -1;
    if (hurtPlayer(w, p, { dmg, kx: dir * knock, ky: -Math.min(3, 1 + knock * 0.45), el, team: 1, src: e }) > 0) any = true;
  }
  return any;
}
export function hurtProp(w: IWorld, p: PropEnt, h: Hit): void { damageProp(w, p, h); }

// ───────────────────────── explosions ─────────────────────────
/** damages everything in radius (team rules: hurts enemies of `team`; env hurts all), carves terrain, pushes bodies, emits.
 *  Team 2 damage is given for floor 1 and is scaled here for the victim (scaleHp for enemies, scaleDmg for players). */
export function explode(w: IWorld, x: number, y: number, r: number, power: number, dmg: number, el: Element, team: 0 | 1 | 2, src?: PlayerEnt | EnemyEnt | null, knock = 1, crit = false): void {
  const fire = el === 'fire', s = w.s;
  if (power > 0) w.grid.carve(x, y, r, power, fire);
  if (el === 'frost') w.grid.freeze(x, y, r); else if (el === 'shock') w.grid.zap(x, y, r, 400);
  let n = 0;
  if (team !== 1) for (let i = 0, c = s.enemies.length; i < c; i++) {
    const e = s.enemies[i]; if (e.hp <= 0) continue;
    const d = distEnemy(e, x, y); if (d >= r) continue;
    const f = 1 - 0.6 * d / r, los = d < 6 || w.grid.los(x, y, e.x, e.y) ? 1 : 0.4, c2 = Math.max(1, dist(x, y, e.x, e.y));
    n++;
    hurtEnemy(w, e, { dmg: dmg * f * los * (team === 2 ? envHp(w) : 1), kx: (e.x - x) / c2 * 4 * f * knock, ky: (e.y - y) / c2 * 3 * f * knock - 1.2, el, team, src: src ?? null, crit, hitstop: team === 0 ? 2 : 0 });
  }
  for (const p of s.players) {
    const c2 = Math.max(1, dist(x, y, p.x, p.y)), d = Math.max(0, c2 - 7); if (d >= r || p.hp <= 0) continue;
    const f = 1 - 0.6 * d / r;
    if (team === 0) { if (d < r * 0.8 && p.dashT <= 0 && r >= 14) { p.vx = clamp(p.vx + (p.x - x) / c2 * 2.2 * f, -6, 6); if (p.y < y) p.vy = Math.min(p.vy, -3.2 * f); } }
    else {
      const los = d < 6 || w.grid.los(x, y, p.x, p.y) ? 1 : 0.35;
      hurtPlayer(w, p, { dmg: dmg * f * los * (team === 2 ? envDmg(w) : 1), kx: (p.x - x) / c2 * 4 * f, ky: (p.y - y) / c2 * 3 * f - 1.5, el, team, src: src ?? null });
    }
  }
  for (let i = 0, c = s.props.length; i < c; i++) {
    const p = s.props[i]; if (p.hp <= 0) continue;
    const c2 = Math.max(1, dist(x, y, p.x, p.y)), d = Math.max(0, c2 - p.w / 2); if (d >= r) continue;
    damageProp(w, p, { dmg: dmg * (1 - 0.6 * d / r), kx: (p.x - x) / c2 * 3, ky: (p.y - y) / c2 * 2 - 1.5, el, team, src: src ?? null });
  }
  for (const o of s.pickups) { const d = dist(x, y, o.x, o.y); if (d < r) { o.vx += (o.x - x) / Math.max(d, 1) * 2; o.vy -= 1.5; } }
  cutRopesCircle(w, x, y, r, el === 'fire');
  makeNoise(w, x, y, 120 + r * 5);
  w.emit({ t: 'explode', x, y, n: r, el, who: isPlayer(src) ? src.idx : -1, id: n, shake: clamp(r / 70, 0.1, 0.8) });
}

// ───────────────────────── spawning ─────────────────────────
export const MAX_PROJS = 420;
export function spawnProj(w: IWorld, team: 0 | 1, owner: number, x: number, y: number, ang: number, spec: ProjSpec, dmg: number, el: Element, knock: number): ProjEnt {
  const vx = cosA(ang) * spec.speed, vy = sinA(ang) * spec.speed;
  const p: ProjEnt = { id: w.newId(), x, y, px: x, py: y, vx, vy, w: spec.r * 2, h: spec.r * 2, face: vx < 0 ? -1 : 1, ground: false, wall: 0, liquid: 0, drop: 0,
    team, owner, dmg, element: el, knock, crit: false, spec, ttl: spec.ttl, pierce: spec.pierce, bounce: spec.bounce, hit: [], rot: ang, critP: 0 };
  if (w.s.projs.length < MAX_PROJS) w.s.projs.push(p);
  return p;
}
/** scales hp/dmg with floor & loop from data/enemies.ts */
export function spawnEnemy(w: IWorld, type: string, x: number, y: number, elite = 0): EnemyEnt {
  const d = ENEMIES[type] ?? ENEMIES.husk, s = w.s;
  elite = d.boss ? 0 : clamp(elite | 0, 0, ELITES.length - 1);
  const hp = Math.round(d.hp * scaleHp(s.floor || 1, s.loop) * (elite ? TUNE.eliteHp : 1) * (s.players.length > 1 ? TUNE.coopHp : 1));
  const e: EnemyEnt = { id: w.newId(), x, y, px: x, py: y, vx: 0, vy: 0, w: d.w, h: d.h, face: 1, ground: false, wall: 0, liquid: 0, drop: 0,
    type: d.id, hp, maxHp: hp, state: 'idle', stT: 0, flash: 0, invuln: 0, aim: 0, atkCd: 0, elite, boss: !!d.boss, st: noStatus(), target: 0, alert: 0, bb: {}, seg: null, dead: false };
  s.enemies.push(e); initEnemy(w, e); return e;
}
export function spawnProp(w: IWorld, type: PropType, x: number, y: number, rope?: number, data?: number): PropEnt { return makeProp(w, type, x, y, rope ?? 0, data ?? 0); }
