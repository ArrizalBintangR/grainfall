/** Three bosses. Each is a small move-set machine: idle → pick (weighted, never the same twice) → telegraph → act → recover. */
import { M } from '../../core/materials';
import { clamp, datan2, dcos, dist, dsin, lerp, PI, TAU } from '../../core/dmath';
import type { EnemyEnt } from '../../core/types';
import { hurtEnemy, hurtPlayer, meleeBox, spawnEnemy } from '../combat';
import { moveBody } from '../physics';
import { aimAt, calm, contact, flyTo, setState, shoot, spec, telegraph, turnAim, windup, type Ctx } from './common';
import { follow } from './skitter';
import { ENEMIES } from '../../data/enemies';

type Move = { w: (c: Ctx) => number; run: (c: Ctx, t: number) => boolean };
const ALWAYS = (n: number) => (): number => n;

// ───────────── shared machinery ─────────────
export function initBoss(c: Ctx): void {
  const { e, bb, w } = c;
  const r = w.s.info.rooms.filter((q) => e.x >= q.x && e.x <= q.x + q.w && e.y >= q.y && e.y <= q.y + q.h).sort((a, b) => (b.kind === 'boss' ? 1 : 0) - (a.kind === 'boss' ? 1 : 0) || b.w * b.h - a.w * a.h)[0];
  bb.room = r && r.w > 120 ? [r.x, r.y, r.w, r.h] : [e.x - 170, e.y - 80, 340, 160];
  bb.phase = 1; bb.awake = 0; bb.mv = 'idle'; bb.mt = 0; bb.last = ''; bb.rest = 60; e.state = 'dormant';
  if (e.type === 'boss_worm') { e.seg = []; for (let i = 0; i < 14; i++) e.seg.push(e.x, e.y + 13 * (i + 1)); }
  if (e.type === 'boss_clock') { bb.lx = e.x - 50; bb.rx = e.x + 50; bb.ly = bb.ry = e.y + 20; bb.beams = []; bb.beamOn = 0; bb.zones = []; bb.hist = []; bb.lg = bb.rg = 0; }
}
/** Sleeps until someone enters the arena (or hurts it). */
function waking(c: Ctx): boolean {
  const { e, bb, w, p } = c, [x, y, rw, rh] = bb.room;
  if (bb.awake) return true;
  e.alert = 0;
  const inside = p && p.x > x + 14 && p.x < x + rw - 14 && p.y > y && p.y < y + rh + 10;
  if (inside && c.d < 230 || e.hp < e.maxHp) { bb.awake = 1; e.alert = 1; bb.mv = 'idle'; bb.mt = 0; bb.rest = 80; w.emit({ t: 'bossIntro', x: e.x, y: e.y, s: c.def.name, id: e.id, shake: 0.5 }); }
  return false;
}
function phase(c: Ctx, n: number): void { c.bb.phase = n; c.w.emit({ t: 'bossPhase', x: c.e.x, y: c.e.y, n, id: c.e.id, s: c.def.name, shake: 0.7 }); }
/** Runs the current move; `idle` positions the boss between moves. */
function runMoves(c: Ctx, moves: Record<string, Move>, idle: (c: Ctx, t: number) => void, pause: number): void {
  const { bb, w } = c, t: number = bb.mt++;
  if (bb.mv === 'idle') {
    idle(c, t); c.trace = 'reposition';
    if (t < bb.rest || !c.p) return;
    const names = Object.keys(moves).filter((k) => k !== bb.last && moves[k].w(c) > 0);
    if (names.length) { bb.mv = w.rng.weighted(names, (k) => moves[k].w(c)); bb.last = bb.mv; }
    bb.mt = 0; return;
  }
  c.trace = bb.mv;
  if (moves[bb.mv].run(c, t)) { calm(c); bb.mv = 'idle'; bb.mt = 0; bb.rest = pause + Math.floor(w.rng.next() * 20); }
}
const cx = (c: Ctx): number => c.bb.room[0] + c.bb.room[2] / 2;
const keepIn = (c: Ctx, m: number): void => { const { e, bb } = c, [x, y, w, h] = bb.room; e.x = clamp(e.x, x + m, x + w - m); e.y = clamp(e.y, y + m, y + h - m); };
/** First solid cell at or below y. */
function floorY(c: Ctx, x: number, y: number): number { const r = c.w.grid.raycast(x, y, 0, 1, 300); return r.hit ? r.y : c.bb.room[1] + c.bb.room[3]; }
function countMinions(c: Ctx, type: string): number { let n = 0; for (const o of c.w.s.enemies) if (o.type === type && o.hp > 0) n++; return n; }
function minion(c: Ctx, type: string, x: number, y: number): EnemyEnt { const m = spawnEnemy(c.w, type, x, y); m.bb.sleep = 0; m.bb.summoned = 1; m.alert = 1; m.bb.sx = c.p?.x ?? x; m.bb.sy = c.p?.y ?? y; return m; }

// ═════════════ Mother of Dust ═════════════
const MOTH: Record<string, Move> = {
  dive: { w: ALWAYS(3), run: (c, t) => {
    const { e, bb, p, w } = c, T = bb.phase > 1 ? 32 : 42;
    if (t === 0) windup(c, 'dive', T, 24, p!.x, p!.y);
    if (t < T) {
      if (t < T - 14 && p) { bb.ax = p.x + p.vx * 10; bb.ay = p.y; if (bb.tele) { bb.tele.x = bb.ax; bb.tele.y = bb.ay; } e.aim = datan2(bb.ay - e.y, bb.ax - e.x); }
      c.wx = -dcos(e.aim) * 0.8; c.wy = -dsin(e.aim) * 0.8 - 0.2; return false;
    }
    if (t === T) { setState(e, 'dive'); bb.tele = null; e.vx = dcos(e.aim) * 4.6; e.vy = dsin(e.aim) * 4.6; bb.landed = 0; }
    if (!bb.landed) {
      c.wx = dcos(e.aim) * 4.6; c.wy = dsin(e.aim) * 4.6; c.acc = 0.5; contact(c, 1, 3.5, -8);
      if (bb.lit && t % 2 === 0) w.grid.fill(e.x, e.y + 8, 4, M.FIRE, 0.4);
      if (bb.blk > 0 || e.ground || t > T + 44) {
        bb.landed = t; setState(e, 'recover'); const y = e.y + e.h / 2;
        w.grid.carve(e.x, y, 12, 50, false); w.grid.fill(e.x, y - 6, 16, M.SMOKE, 0.35); w.emit({ t: 'impact', x: e.x, y, n: 24, shake: 0.6, id: e.id });
        if (bb.phase > 1) for (const a of [-0.35, -0.8, -2.34, -2.79]) shoot(c, a, spec({ r: 2.5, speed: 2, grav: 0.05, ttl: 90, dropMat: M.FIRE, dropN: 10, sprite: 'fireball', color: 0xffa040, light: 30 }), 0.6, 'fire');
      }
      return false;
    }
    c.wx = 0; c.wy = 0.4; return t > bb.landed + (bb.phase > 1 ? 40 : 58); // grounded: hit her now
  } },
  gust: { w: ALWAYS(2), run: (c, t) => {
    const { e, bb, p, w } = c, [rx, ry, rw, rh] = bb.room;
    if (t < 60) { // first take a side
      const s = e.x < cx(c) ? -1 : 1; if (t === 0) { bb.side = s; setState(e, 'fly'); }
      flyTo(c, bb.side < 0 ? rx + 34 : rx + rw - 34, p ? clamp(p.y - 14, ry + 30, ry + rh - 24) : e.y, 2.6);
      if (t === 24) { windup(c, 'gust', 36, 40); telegraph(c, e.x, e.y, 40, 36, bb.side < 0 ? 0 : PI, rw - 40); }
      return false;
    }
    const dir = -bb.side; if (t === 60) { setState(e, 'sweep'); bb.tele = null; bb.gust = dir; e.face = dir > 0 ? 1 : -1; }
    for (const q of w.s.players) if (q.hp > 0 && (q.x - e.x) * dir > 0 && Math.abs(q.y - e.y) < 70 && w.grid.los(e.x, e.y, q.x, q.y)) q.vx += dir * 0.2;
    for (const o of w.s.enemies) if (o !== e && !o.boss && (o.x - e.x) * dir > 0 && Math.abs(o.y - e.y) < 70) o.vx += dir * 0.1;
    for (let k = 0; k < 48; k++) { // blow loose grains off the ground
      const x = Math.floor(e.x + dir * w.rng.next() * Math.min(260, rw)), y = Math.floor(e.y - 50 + w.rng.next() * 110), m = w.grid.get(x, y);
      if ((m === M.SAND || m === M.ASH || m === M.SMOKE || m === M.FIRE) && w.grid.get(x + dir * 5, y - 3) === M.AIR && w.grid.get(x, y - 1) !== m) { w.grid.set(x, y, M.AIR); w.grid.set(x + dir * 5, y - 3, m); }
    }
    if ((t - 60) % 22 === 10) for (let k = -1; k <= 1; k++) shoot(c, datan2(k * 0.28 + ((t - 60) % 44 < 22 ? 0.14 : -0.08), dir), spec({ r: 2, speed: 2.5, ttl: 160, sprite: 'feather', color: 0xe8c890, light: bb.lit ? 20 : 0, trailMat: bb.lit ? M.FIRE : 0 }), 0.55, bb.lit ? 'fire' : 'phys', 2);
    if (t > 144) { bb.gust = 0; return true; } return false;
  } },
  brood: { w: (c) => (countMinions(c, 'moth') < 5 ? 2 : 0), run: (c, t) => {
    const { e, bb } = c; if (t === 0) { setState(e, 'cast'); bb.wT = 44; bb.atk = 'brood'; telegraph(c, e.x, e.y, 40, 44); }
    c.wy = -0.3; const n = bb.phase > 1 ? 7 : 5;
    if (t >= 44 && t < 44 + n * 4 && (t - 44) % 4 === 0) { const k = (t - 44) / 4, a = k / n * TAU, m = minion(c, 'moth', e.x + dcos(a) * 20, e.y + dsin(a) * 14); m.bb.form = { o: e.id, k, n, r: 38, t: 100 + k * 18 }; }
    return t > 44 + n * 4 + 10;
  } },
  dust: { w: ALWAYS(1.3), run: (c, t) => { // hides in her own dust, comes out somewhere else
    const { e, bb, p, w } = c; if (t === 0) { setState(e, 'cast'); bb.wT = 30; bb.atk = 'dust'; bb.ax = p && p.x > cx(c) ? bb.room[0] + 60 : bb.room[0] + bb.room[2] - 60; }
    if (t < 30 && t % 3 === 0) w.grid.fill(e.x + (w.rng.next() - 0.5) * 60, e.y + (w.rng.next() - 0.5) * 40, 11, M.SMOKE, 0.6);
    if (t === 30) setState(e, 'fly');
    if (t >= 30) { flyTo(c, bb.ax, bb.room[1] + bb.room[3] * 0.35, 3.6); if (t % 6 === 0) w.grid.fill(e.x, e.y, 9, M.SMOKE, 0.4); }
    return t > 84;
  } },
};
function motherBrain(c: Ctx): void {
  const { e, bb, w } = c, [x, y, rw, rh] = bb.room; c.acc = 0.1;
  if (bb.phase === 1 && e.hp < e.maxHp * 0.5) { phase(c, 2); bb.mv = 'idle'; bb.mt = 0; bb.rest = 70; bb.gust = 0; calm(c); bb.lit = 1; setState(e, 'cast'); w.grid.ignite(e.x, e.y, 30); }
  if (bb.lit && c.tick % 5 === 0) w.grid.fill(e.x + (w.rng.next() - 0.5) * 30, e.y + 6, 2, M.FIRE, 0.7); // embers rain; her own children fly into them
  runMoves(c, MOTH, (k, t) => { if (t > 20) setState(e, 'fly'); const a = k.tick * 0.018; flyTo(k, x + rw / 2 + dcos(a) * rw * 0.28, y + rh * 0.36 + dsin(a * 2) * rh * 0.12, k.speed * (bb.phase > 1 ? 1.5 : 1.15), 40); }, bb.phase > 1 ? 34 : 56);
  if (Math.abs(c.wx) > 0.3 && e.state === 'fly') e.face = c.wx > 0 ? 1 : -1;
  if (c.p && e.state !== 'dive' && e.state !== 'windup') turnAim(e, aimAt(e, c.p), 0.06);
}

// ═════════════ The Siltworm ═════════════
function swim(c: Ctx, tx: number, ty: number, v: number, turn: number): void { // steers like a snake: constant speed, limited turning
  const { e } = c; turnAim(e, datan2(ty - e.y, tx - e.x), turn);
  e.vx += (dcos(e.aim) * v - e.vx) * 0.2; e.vy += (dsin(e.aim) * v - e.vy) * 0.2;
}
const WORM: Record<string, Move> = {
  erupt: { w: ALWAYS(3), run: (c, t) => {
    const { e, bb, p, w } = c, [, ry, , rh] = bb.room, v = bb.phase > 1 ? 5.4 : 4.7;
    if (t === 0) { setState(e, 'burrow'); bb.er = 0; }
    if (bb.er === 0) { // dive below the player
      if (p) bb.ax = p.x; swim(c, bb.ax, ry + rh + 24, 3.4, 0.12);
      if (e.y > ry + rh - 4 && Math.abs(e.x - bb.ax) < 50 || t > 130) { bb.er = t; if (p) bb.ax = clamp(p.x + p.vx * 14, bb.room[0] + 20, bb.room[0] + bb.room[2] - 20); const fy = p ? floorY(c, bb.ax, p.y) : e.y; const T = bb.phase > 1 ? 34 : 46; bb.wT = T; bb.atk = 'erupt'; telegraph(c, bb.ax, fy, 20, T); bb.ay = fy; }
      return false;
    }
    const u = t - bb.er;
    if (u < bb.wT) { swim(c, bb.ax, ry + rh + 30, 1.6, 0.2); if (u % 4 === 0) { w.grid.carve(bb.ax + (w.rng.next() - 0.5) * 24, bb.ay + 2, 3, 60, false); w.emit({ t: 'dig', x: bb.ax, y: bb.ay, n: 6, mat: M.SAND, shake: 0.06 }); } return false; }
    if (u === bb.wT) { setState(e, 'erupt'); bb.tele = null; e.aim = datan2(bb.ay - 60 - e.y, bb.ax - e.x); e.vx = dcos(e.aim) * v; e.vy = dsin(e.aim) * v; w.emit({ t: 'impact', x: bb.ax, y: bb.ay, n: 30, shake: 0.6, id: e.id }); }
    if (u < bb.wT + 34) { e.aim = datan2(e.vy, e.vx); return false; }
    e.vy += 0.13; e.vx += (p ? Math.sign(p.x - e.x) : 1) * 0.02; e.aim = datan2(e.vy, e.vx);
    return u > bb.wT + 60 && e.y > ry + rh * 0.8 || u > bb.wT + 140;
  } },
  lunge: { w: ALWAYS(2.2), run: (c, t) => { // crosses the arena through the player's position
    const { e, bb, p } = c, T = bb.phase > 1 ? 34 : 44;
    if (t < 50) { setState(e, 'burrow'); const s = p && p.x > cx(c) ? bb.room[0] + 10 : bb.room[0] + bb.room[2] - 10; swim(c, s, p ? p.y + 10 : e.y, 3.2, 0.14); return false; }
    if (t === 50) { bb.wT = T; bb.atk = 'lunge'; setState(e, 'windup'); e.aim = p ? aimAt(e, p) : e.aim; telegraph(c, e.x, e.y, 14, T, e.aim, 280); }
    if (t < 50 + T) { e.vx *= 0.85; e.vy *= 0.85; if (bb.tele) { bb.tele.x = e.x; bb.tele.y = e.y; } return false; }
    if (t === 50 + T) { setState(e, 'attack'); bb.tele = null; e.vx = dcos(e.aim) * 5; e.vy = dsin(e.aim) * 5; }
    return t > 50 + T + 60;
  } },
  spit: { w: ALWAYS(1.8), run: (c, t) => {
    const { e, bb, p } = c, up = bb.room[1] + bb.room[3] * 0.4;
    if (t < 50) { setState(e, 'burrow'); swim(c, cx(c), up, 2.8, 0.12); return false; }
    if (t === 50) windup(c, 'volley', 30, 18, e.x, e.y);
    e.vx *= 0.88; e.vy *= 0.88; if (p) turnAim(e, aimAt(e, p), 0.08);
    const n = bb.phase > 1 ? 4 : 3;
    if (t >= 80 && t < 80 + n * 16 && (t - 80) % 16 === 0) { if (t === 80) { setState(e, 'volley'); bb.tele = null; } for (let k = -1; k <= 1; k++) shoot(c, e.aim + k * 0.24, spec({ r: 3, speed: 2.7, grav: 0.02, ttl: 170, dropMat: bb.phase > 1 && k === 0 ? M.ACID : M.SAND, dropN: 26, sprite: 'spit', color: bb.phase > 1 && k === 0 ? 0x9be22d : 0xc8a060 }), 0.55, 'phys', 2, e.x + dcos(e.aim) * 12, e.y + dsin(e.aim) * 12); }
    return t > 80 + n * 16 + 24;
  } },
  flood: { w: (c) => (c.bb.floods > 3 ? 0 : 1.2), run: (c, t) => { // bursts the pipes: water pours in — conductive, and it puts out fires
    const { e, bb, w } = c, [x, y, rw] = bb.room; if (t === 0) { setState(e, 'cast'); bb.atk = 'flood'; bb.wT = 40; bb.floods = (bb.floods ?? 0) + 1; bb.ax = x + rw * (0.2 + 0.6 * w.rng.next()); telegraph(c, bb.ax, y + 20, 16, 40); }
    swim(c, cx(c) + dcos(t * 0.04) * rw * 0.3, bb.room[1] + bb.room[3] + 16, 2.2, 0.1);
    if (t > 40 && t % 2 === 0) { w.grid.fill(bb.ax, y + 10, 4, M.WATER, 0.9); w.grid.fill(x + rw - (bb.ax - x), y + 10, 4, M.WATER, 0.9); }
    if (t === 40) w.emit({ t: 'splash', x: bb.ax, y: y + 10, n: 30, mat: M.WATER, shake: 0.4 });
    return t > 150;
  } },
};
function wormBrain(c: Ctx): void {
  const { e, bb, w } = c, [x, y, rw, rh] = bb.room; c.moved = true;
  if (bb.phase === 1 && !bb.child && e.hp < e.maxHp * 0.5) {
    phase(c, 2); calm(c); bb.mv = 'idle'; bb.mt = 0; bb.rest = 50;
    if (e.seg && e.seg.length === 28) { // the tail tears off and lives on
      const tx = e.seg[26], ty = e.seg[27], tail = e.seg.slice(14), k = spawnEnemy(w, 'boss_worm', tx, ty);
      k.maxHp = k.hp = Math.ceil(e.maxHp * 0.18); k.boss = false; k.w = k.h = 17; k.seg = tail.slice(0, 14); k.bb.child = 1; k.bb.awake = 1; k.bb.room = bb.room.slice(); k.bb.hp0 = k.hp; k.bb.rest = 90; k.alert = 1; k.state = 'burrow';
      e.seg = e.seg.slice(0, 20); w.emit({ t: 'break', x: e.seg[18], y: e.seg[19], n: 30, s: 'worm', shake: 0.5 });
    }
  }
  if (bb.child) c.dmg *= 0.6;
  runMoves(c, WORM, (k, t) => { setState(e, 'burrow'); const a = t * 0.03 + e.id; swim(k, x + rw / 2 + dcos(a) * rw * 0.4, y + rh + 6 + dsin(a * 2) * 14, k.speed, 0.08); }, bb.child ? 70 : bb.phase > 1 ? 24 : 48);
  // body: passes through everything but leaves collapsing tunnels behind
  const v = Math.sqrt(e.vx * e.vx + e.vy * e.vy); if (v > 5.6) { e.vx *= 5.6 / v; e.vy *= 5.6 / v; }
  moveBody(w, e, { ghost: true });
  e.x = clamp(e.x, x - 6, x + rw + 6); e.y = clamp(e.y, y + 6, y + rh + 34);
  const fast = e.state === 'erupt' || e.state === 'attack';
  if (c.tick % 3 === 0) { const r = w.grid.carve(e.x, e.y, e.w * 0.5, 100, false); if (r.n > 20) w.emit({ t: 'dig', x: e.x, y: e.y, n: r.n, mat: r.mat, shake: fast ? 0.15 : 0.04 }); }
  if (e.seg && c.tick % 6 === 0 && e.seg.length > 4) { const n = e.seg.length, sx = e.seg[n - 2], sy = e.seg[n - 1]; if (sy > y + rh - 6) w.grid.fill(sx, sy, e.w * 0.45, M.SAND, 0.75); } // refill the tunnels below the floor
  follow(e, e.w * 0.5);
  e.face = dcos(e.aim) >= 0 ? 1 : -1;
  contact(c, fast ? 1 : 0.6, 3, -4);
  if (e.seg) for (let i = 2; i < e.seg.length; i += 4) meleeBox(w, e, e.seg[i], e.seg[i + 1], e.w * 0.6, e.w * 0.6, c.dmg * 0.45, 2);
}

// ═════════════ The Horologist ═════════════
const hand = (c: Ctx, s: 'l' | 'r', x: number, y: number, k: number): void => { const b = c.bb; b[s + 'x'] += (x - b[s + 'x']) * k; b[s + 'y'] += (y - b[s + 'y']) * k; };
const handHit = (c: Ctx, s: 'l' | 'r', mul: number): void => { meleeBox(c.w, c.e, c.bb[s + 'x'], c.bb[s + 'y'], 20, 20, c.dmg * mul, 4); };
const CLOCK: Record<string, Move> = {
  pendulum: { w: ALWAYS(2.4), run: (c, t) => { // one long arm swings through the room: jump it at the bottom
    const { e, bb, p } = c, T = 38, D = bb.phase > 1 ? 46 : 58;
    if (t === 0) { bb.side = p && p.x > e.x ? 1 : -1; bb.rad = clamp(floorY(c, e.x, e.y) - e.y - 10, 60, 130); windup(c, 'pendulum', T, 16, e.x, e.y + bb.rad); setState(e, 'windup'); bb.sw = 0; }
    c.wx = c.wy = 0; const s = bb.side > 0 ? 'r' : 'l', A0 = 1.35;
    const u = clamp((t - T) / D, 0, 1), a = PI / 2 - bb.side * lerp(A0, -A0, u * u * (3 - 2 * u));
    hand(c, s, e.x + dcos(a) * bb.rad * (Math.abs(dcos(a)) > 0.6 ? 1.15 : 1.05), e.y + dsin(a) * bb.rad, t < T ? 0.14 : 1);
    if (t === T) { setState(e, 'sweep'); bb.tele = null; bb[s + 'g'] = 1; }
    if (t > T && t < T + D) { handHit(c, s, 1); if ((t - T) % 4 === 0) c.w.grid.carve(bb[s + 'x'], bb[s + 'y'], 6, 45, false); }
    if (t === T + D) { bb[s + 'g'] = 0; if (bb.phase > 1 && !bb.sw) { bb.sw = 1; bb.side = -bb.side; bb.mt = T - 14; bb[(s === 'r' ? 'l' : 'r') + 'g'] = 0; setState(e, 'windup'); } }
    return t > T + D + 16;
  } },
  volley: { w: ALWAYS(2), run: (c, t) => {
    const { e, bb, p } = c; if (t === 0) windup(c, 'volley', 30, 24); hand(c, 'l', e.x - 26, e.y - 22, 0.1); hand(c, 'r', e.x + 26, e.y - 22, 0.1);
    const n = bb.phase + 2;
    if (t >= 30 && t < 30 + n * 20 && (t - 30) % 20 === 0 && p) {
      if (t === 30) { setState(e, 'volley'); bb.tele = null; } const k = (t - 30) / 20, a = aimAt(e, p);
      if (k % 2 === 0) for (let i = -2; i <= 2; i++) shoot(c, a + i * 0.3, spec({ r: 4, speed: 2.1, ttl: 260, bounce: 2, sprite: 'gear', color: 0xd8a040, light: 12 }), 0.5, 'phys', 2);
      else for (let i = 0; i < 9; i++) shoot(c, i / 9 * TAU + k * 0.3, spec({ r: 3, speed: 1.7, ttl: 200, sprite: 'gear', color: 0xffcf4a, light: 12 }), 0.45, 'phys', 2);
    }
    return t > 30 + n * 20 + 20;
  } },
  slam: { w: ALWAYS(2.2), run: (c, t) => {
    const { e, bb, p, w } = c, T = 40, R = 26, n = bb.phase + 1, i = Math.floor(t / (T + R)), u = t % (T + R); if (i >= n) return true;
    const s = i % 2 ? 'l' : 'r';
    if (u === 0) { windup(c, 'slam', T, 18, p!.x, p!.y); bb.ax = p!.x; bb.ay = floorY(c, p!.x, p!.y); }
    if (u < T) { if (u < T - 16 && p) { bb.ax = p.x + p.vx * 6; bb.ay = floorY(c, bb.ax, p.y); } if (bb.tele) { bb.tele.x = bb.ax; bb.tele.y = bb.ay - 6; } hand(c, s, bb.ax, bb.ay - 78, 0.18); }
    else {
      if (u === T) { setState(e, 'slam'); bb[s + 'g'] = 1; bb.tele = null; }
      if (u < T + 7) { hand(c, s, bb.ax, bb.ay - 8, 0.5); handHit(c, s, 1.1); }
      if (u === T + 7) { bb[s + 'y'] = bb.ay - 8; bb[s + 'g'] = 0; w.grid.carve(bb.ax, bb.ay, 12, 75, false); w.emit({ t: 'impact', x: bb.ax, y: bb.ay, n: 26, shake: 0.55, id: e.id }); if (bb.phase > 1) for (const a of [-0.12, PI + 0.12]) shoot(c, a, spec({ r: 3, speed: 2.4, ttl: 70, sprite: 'gear', color: 0xd8a040, light: 12 }), 0.5, 'phys', 2, bb.ax, bb.ay - 8); }
    }
    return false;
  } },
  hourglass: { w: (c) => (c.bb.phase > 1 ? 1.4 : 1.1), run: (c, t) => { // turns the glass over: sand rains everywhere except a safe column
    const { e, bb, w, p } = c, [x, y, rw] = bb.room; if (t === 0) { setState(e, 'cast'); bb.atk = 'hourglass'; bb.wT = 50; const s = w.rng.next(); bb.ax = x + 40 + s * (rw - 80); telegraph(c, bb.ax, p ? p.y : e.y, 26, 50); }
    bb.flip = clamp(t / 50, 0, 1); hand(c, 'l', e.x - 30, e.y - 30 + 20 * dsin(t * 0.12), 0.1); hand(c, 'r', e.x + 30, e.y - 30 - 20 * dsin(t * 0.12), 0.1);
    if (t > 50 && t < 170) {
      for (let k = 0; k < 5; k++) { const sx = Math.floor(x + 6 + w.rng.next() * (rw - 12)); if (Math.abs(sx - bb.ax) > 26) for (let q = 0; q < 3; q++) if (w.grid.get(sx, y + 8 + q) === M.AIR) w.grid.set(sx, y + 8 + q, M.SAND); }
      if (t % 12 === 0) { let sx = x + 10 + w.rng.next() * (rw - 20); if (Math.abs(sx - bb.ax) < 26) sx = bb.ax + 40; shoot(c, PI / 2, spec({ r: 3, speed: 2.4, grav: 0.03, ttl: 160, dropMat: M.SAND, dropN: 30, sprite: 'spit', color: 0xd9a860 }), 0.55, 'phys', 1, clamp(sx, x + 8, x + rw - 8), y + 12); }
    }
    if (t > 190) { bb.flip = 0; return true; } return false;
  } },
  beams: { w: (c) => (c.bb.phase > 1 ? 2 : 0.8), run: (c, t) => { // the clock hands become blades of light; the minute hand is faster
    const { e, bb, p, w } = c, T = 48, D = 130;
    if (t === 0) { windup(c, 'beams', T, 20); const a = p ? aimAt(e, p) : 0; bb.dir = w.rng.next() < 0.5 ? 1 : -1; bb.beams = [a - bb.dir * 0.9, 0, a + bb.dir * 1.9, 0]; bb.beamOn = 0; }
    const on = t >= T && t < T + D; if (t === T) { setState(e, 'attack'); bb.tele = null; bb.beamOn = 1; }
    for (let i = 0; i < bb.beams.length; i += 2) {
      if (on) bb.beams[i] += bb.dir * (i ? 0.007 : 0.018) * (bb.phase > 2 ? 1.2 : 1);
      const a: number = bb.beams[i], ux = dcos(a), uy = dsin(a), L = i ? 105 : 210, r = w.grid.raycast(e.x, e.y, ux, uy, L); bb.beams[i + 1] = r.t;
      if (on) for (const q of w.s.players) {
        if (q.hp <= 0) continue; const dx = q.x - e.x, dy = q.y - e.y, k = dx * ux + dy * uy;
        if (k > 12 && k < r.t + 4 && Math.abs(dx * uy - dy * ux) < 6) hurtPlayer(w, q, { dmg: c.dmg * 0.7, kx: -uy * bb.dir * 2, ky: -1, el: 'time', team: 1, src: e });
      }
      if (on && t % 10 === 0 && r.hit) w.grid.carve(r.x, r.y, 3, 50, true);
    }
    hand(c, 'l', e.x + dcos(bb.beams[0]) * 30, e.y + dsin(bb.beams[0]) * 30, 0.2); hand(c, 'r', e.x + dcos(bb.beams[2]) * 24, e.y + dsin(bb.beams[2]) * 24, 0.2);
    if (t >= T + D) { bb.beamOn = 0; bb.beams = []; } return t >= T + D + 20 || !bb.beams.length;
  } },
  summon: { w: (c) => (countMinions(c, 'cinder') + countMinions(c, 'husk') < 2 ? 1 : 0), run: (c, t) => {
    const { e, bb } = c; if (t === 0) { setState(e, 'cast'); bb.atk = 'summon'; bb.wT = 44; for (const s of [-60, 60]) telegraph(c, e.x + s, e.y + 10, 12, 44); }
    hand(c, 'l', e.x - 60, e.y + 10, 0.12); hand(c, 'r', e.x + 60, e.y + 10, 0.12);
    if (t === 44) for (const s of [-1, 1]) { const x = e.x + s * 60; if (!c.w.grid.solid(x, e.y + 10)) minion(c, bb.phase > 1 && s > 0 ? 'cinder' : 'husk', x, e.y + 10); }
    return t > 64;
  } },
  timestop: { w: (c) => (c.bb.phase > 2 && !c.bb.zones.length ? 3 : 0), run: (c, t) => {
    const { e, bb, p, w } = c, [x, y, rw, rh] = bb.room; if (t === 0) {
      setState(e, 'cast'); bb.atk = 'timestop'; bb.wT = 50; const px = p ? p.x : cx(c), py = p ? p.y : e.y;
      for (const [dx, dy] of [[0, 0], [w.rng.range(70, 120), -20], [-w.rng.range(70, 120), -20]]) { const zx = clamp(px + dx, x + 30, x + rw - 30), zy = clamp(py + dy, y + 30, y + rh - 20); bb.zones.push({ x: zx, y: zy, r: 32, t: 420, on: 0 }); telegraph(c, zx, zy, 32, 50); }
      w.emit({ t: 'telegraph', x: e.x, y: e.y, n: 32, s: 'timestop', id: e.id });
    }
    return t > 60;
  } },
};
/** Inside an active zone time has almost stopped — for the player and for his bullets. */
function runZones(c: Ctx): void {
  const { bb, w } = c; if (!bb.zones.length) return;
  for (const z of bb.zones) {
    z.t--; if (z.t < 368) z.on = 1; if (!z.on) continue;
    for (const p of w.s.players) if (p.hp > 0 && dist(p.x, p.y, z.x, z.y) < z.r) { p.vx *= 0.72; p.vy *= p.vy > 0 ? 0.8 : 0.93; p.st.slow = Math.max(p.st.slow, 4); }
    for (const q of w.s.projs) if (q.team === 0 && dist(q.x, q.y, z.x, z.y) < z.r) { q.vx *= 0.8; q.vy *= 0.8; }
  }
  bb.zones = bb.zones.filter((z: { t: number }) => z.t > 0);
}
function clockBrain(c: Ctx): void {
  const { e, bb, w, p } = c, [x, y, rw, rh] = bb.room; c.acc = 0.06;
  if (c.tick % 30 === 0) { bb.hist.push([e.hp, e.x, e.y]); if (bb.hist.length > 10) bb.hist.shift(); } // 5 seconds of memory
  runZones(c);
  if (bb.rew > 0) { // rewinds himself along his own past
    const h = bb.hist, k = Math.min(h.length - 1, Math.floor((bb.rew - 1) / 90 * h.length)), q = h[k]; bb.rew--; c.moved = true; c.trace = 'REWIND';
    e.vx = (q[1] - e.x) * 0.15; e.vy = (q[2] - e.y) * 0.15; moveBody(w, e, { ghost: true }); e.hp = Math.min(e.maxHp, Math.max(e.hp, lerp(e.hp, h[0][0], 0.08))); e.invuln = Math.max(e.invuln, 2);
    hand(c, 'l', e.x - 40 - dcos(bb.rew * 0.3) * 14, e.y - dsin(bb.rew * 0.3) * 14, 0.4); hand(c, 'r', e.x + 40 + dcos(bb.rew * 0.3) * 14, e.y - dsin(bb.rew * 0.3) * 14, 0.4);
    if (bb.rew === 0) { e.hp = Math.max(e.hp, h[0][0]); bb.hist = []; w.emit({ t: 'rewindEnd', x: e.x, y: e.y, id: e.id, s: 'boss', shake: 0.5 }); }
    bb.hp0 = e.hp; return;
  }
  const reset = (): void => { calm(c); bb.mv = 'idle'; bb.mt = 0; bb.rest = 60; bb.beams = []; bb.beamOn = 0; bb.lg = bb.rg = 0; bb.flip = 0; };
  if (bb.phase === 1 && e.hp < e.maxHp * 0.66) { reset(); phase(c, 2); }
  else if (bb.phase === 2 && !bb.rewound && e.hp < e.maxHp * 0.42 && bb.hist.length) { reset(); bb.rewound = 1; bb.rew = 90; setState(e, 'cast'); bb.atk = 'rewind'; bb.wT = 90; w.emit({ t: 'rewindStart', x: e.x, y: e.y, id: e.id, s: 'boss', shake: 0.4 }); return; }
  else if (bb.phase === 2 && bb.rewound && e.hp < e.maxHp * 0.34) { reset(); phase(c, 3); }
  runMoves(c, CLOCK, (k, t) => {
    setState(e, 'fly'); const s = dsin(k.tick * 0.012);
    flyTo(k, x + rw / 2 + s * rw * 0.26, y + rh * 0.42 + dsin(k.tick * 0.03) * 8, k.speed * (1 + 0.25 * (bb.phase - 1)), 30);
    hand(k, 'l', e.x - 42, e.y + 16 + dsin(k.tick * 0.05) * 6, 0.12); hand(k, 'r', e.x + 42, e.y + 16 - dsin(k.tick * 0.05) * 6, 0.12); if (t === 0) calm(k);
  }, bb.phase > 2 ? 22 : bb.phase > 1 ? 32 : 46);
  if (p) { turnAim(e, aimAt(e, p), 0.05); e.face = p.x > e.x ? 1 : -1; }
}

export function bossBrain(c: Ctx): void {
  const { e } = c;
  if (!waking(c)) { c.trace = 'dormant'; setState(e, 'dormant'); if (e.type !== 'boss_worm') c.wy = dsin(c.tick * 0.03) * 0.08; else c.moved = true; return; }
  const { bb } = c;
  if (!c.p && bb.mv !== 'idle') { calm(c); bb.mv = 'idle'; bb.mt = 0; bb.gust = 0; bb.lg = bb.rg = 0; bb.beams = []; bb.beamOn = 0; bb.flip = 0; } // nobody left to fight
  if (e.type === 'boss_moth') motherBrain(c); else if (e.type === 'boss_worm') wormBrain(c); else clockBrain(c);
}
/** Only for the two that collide with terrain. */
export const afterMove = (c: Ctx): void => { if (c.e.type !== 'boss_worm') keepIn(c, 18); };
export function bossDeath(c: Ctx): void {
  const { e, bb, w } = c; if (bb.child) return;
  for (const p of w.s.projs) if (p.team === 1) p.ttl = Math.min(p.ttl, 1);
  for (const o of w.s.enemies) if (o !== e && o.hp > 0 && (o.bb.child || o.bb.summoned)) hurtEnemy(w, o, { dmg: o.maxHp * 9, kx: 0, ky: 0, el: 'phys', team: 2, proc: true });
  w.emit({ t: 'bossDead', x: e.x, y: e.y, s: ENEMIES[e.type].name, id: e.id, shake: 1 });
}
