/** Alchemist & Cinder Wisp: utility AI. */
import { MATS, M } from '../../core/materials';
import { dcos, dist, dsin } from '../../core/dmath';
import type { EnemyEnt, PlayerEnt } from '../../core/types';
import { hurtEnemy } from '../combat';
import { near } from './boids';
import { aimAt, calm, chase, contact, faceTo, findMat, findProp, flyChase, flyTo, lob, setState, shoot, spec, takeToken, turnAim, walkTo, windup, type Ctx } from './common';
import { choose, curve, use, type UAction } from './utility';

const RANGE = 220;
const hist = new Uint16Array(256);
/** What is lying around the player? (scratch histogram, only valid during a decision) */
function survey(c: Ctx, p: PlayerEnt): void {
  c.w.grid.sample(Math.floor(p.x - 26), Math.floor(p.y - 16), Math.floor(p.x + 26), Math.floor(p.y + 18), hist);
}
const F = { // facts used by considerations, refreshed for each decision (scratch)
  dist: 1, hp: 1, see: 0, oil: 0, water: 0, burning: 0, ally: 0, allyId: 0, potion: 0, lava: 0, prop: 0, cd: 0, close: 0,
};
type Facts = typeof F;
const D = (f: Facts): number => f.dist, HP = (f: Facts): number => f.hp;
const flag = (k: keyof Facts): ReturnType<typeof use<Facts>> => use((f: Facts) => f[k], curve.linear());

function gather(c: Ctx): void {
  const { e, p, bb } = c;
  F.dist = Math.min(1, c.d / RANGE); F.hp = e.hp / e.maxHp; F.see = c.see ? 1 : 0; F.cd = e.atkCd <= 0 ? 1 : 0; F.close = c.d < 34 ? 1 : 0;
  F.potion = bb.potions > 0 ? 1 : 0; F.oil = F.water = F.burning = F.ally = F.prop = 0; F.allyId = 0;
  if (p) { survey(c, p); F.oil = Math.min(1, hist[M.OIL] / 60 + hist[M.GUNPOWDER] / 60 + hist[M.GAS] / 200 + (p.st.oiled > 0 ? 0.6 : 0)); F.water = hist[M.WATER] > 160 ? 1 : 0; F.burning = hist[M.FIRE] > 12 || p.st.burn > 0 ? 1 : 0; }
}

// ───────────── Alchemist ─────────────
const lobRange = use(D, curve.bell(0.42, 0.55));
export const ALCHEMIST_ACTIONS: UAction<Facts>[] = [
  { name: 'ignite', weight: 1.1, when: [flag('see'), flag('cd'), use((f) => f.oil, curve.logistic(8, 0.3)), use((f) => f.burning, curve.inverse()), lobRange] },
  { name: 'throwAcid', weight: 0.85, when: [flag('see'), flag('cd'), lobRange] },
  { name: 'throwOil', weight: 0.8, when: [flag('see'), flag('cd'), use((f) => f.oil, curve.linear(-2, 1)), use((f) => f.water, curve.linear(-0.5, 1)), lobRange] },
  { name: 'throwFire', weight: 0.7, when: [flag('see'), flag('cd'), use((f) => f.water, curve.inverse()), use((f) => f.burning, curve.linear(-0.7, 1)), lobRange] },
  { name: 'healAlly', weight: 0.95, when: [flag('ally'), flag('cd'), use(D, curve.linear(1.5, 0.1))] },
  { name: 'drink', weight: 1, when: [flag('potion'), use(HP, curve.logistic(-12, 0.45)), use(D, curve.linear(2, 0))] },
  { name: 'flee', weight: 0.95, when: [use(D, curve.logistic(-14, 0.24)), use((f) => f.see, curve.linear(0.6, 0.4))] },
  { name: 'hide', weight: 0.6, when: [flag('see'), use(HP, curve.linear(-0.9, 1)), use(D, curve.bell(0.5, 0.5))] },
  { name: 'approach', weight: 0.42, when: [use(D, curve.linear(0.8, 0.35))] },
];
const FLASK: Record<string, number> = { ignite: M.FIRE, throwAcid: M.ACID, throwOil: M.OIL, throwFire: M.FIRE };
const FLASK_V = 3.4, FLASK_G = 0.07;

export function alchemistBrain(c: Ctx): void {
  const { e, bb, p, w } = c;
  if (bb.big) { bb.act = 'stunned'; bb.at = 0; setState(e, 'stunned'); calm(c); }
  const awake = !!p && (c.see || e.alert > 0.1);
  if (!awake && bb.busy !== 1) { setState(e, 'idle'); bb.act = 'idle'; bb.busy = 0; c.trace = 'idle'; if (bb.hx !== undefined && c.tick - bb.hT < 300) { setState(e, 'move'); walkTo(c, bb.hx, bb.hy, c.speed * 0.6); } return; }
  if (!bb.busy && bb.act !== 'stunned' && (c.tick + e.id) % 12 === 0) {
    gather(c); bb.heal = 0;
    if (e.atkCd <= 0) {
      let best = 0.75; // most wounded friend within reach
      near(e.x, e.y, 32, (o) => { const k = o.hp / o.maxHp; if (o !== e && !o.boss && k < best) { best = k; F.ally = 1 - k * 0.5; F.allyId = o.id; } });
    }
    const r = choose(ALCHEMIST_ACTIONS, F, bb.act);
    if (r.name !== bb.act) { bb.at = 0; bb.act = r.name || 'approach'; }
    bb.score = Math.round(r.score * 100);
    if (FLASK[bb.act] !== undefined && !takeToken()) bb.act = 'hide';
    if (bb.act === 'healAlly') bb.heal = F.allyId;
  }
  const t: number = bb.at++; c.trace = bb.act;
  if (p) { faceTo(e, p.x); turnAim(e, aimAt(e, p), 0.15); }
  switch (bb.act) {
    case 'ignite': case 'throwAcid': case 'throwOil': case 'throwFire': {
      const T = 26;
      if (t === 0) { bb.busy = 1; bb.flask = FLASK[bb.act]; windup(c, bb.act, T, 14, p!.x, p!.y, 'throw'); }
      if (t < 16 && p) { bb.ax = p.x + p.vx * 12; bb.ay = p.y + 4; if (bb.tele) { bb.tele.x = bb.ax; bb.tele.y = bb.ay; } }
      if (t === T) {
        const m: number = bb.flask, a = lob(bb.ax - e.x, bb.ay - e.y + 6, FLASK_V, FLASK_G); e.aim = a; bb.tele = null;
        shoot(c, a, spec({ r: 3, speed: FLASK_V, grav: FLASK_G, ttl: 200, dropMat: m, dropN: m === M.FIRE ? 34 : 44, sprite: 'flask',
          color: m === M.OIL ? 0x6a4a70 : m === M.ACID ? 0x9be22d : 0xffa040, light: m === M.OIL ? 0 : 26 }), 0.6, m === M.FIRE ? 'fire' : m === M.ACID ? 'acid' : 'phys', 1, e.x, e.y - 6);
        bb.flask = 0;
      }
      if (t >= T + 16) { e.atkCd = bb.act === 'throwOil' ? 34 : 80; done(c); } // oil is only the first half of the trick
      break;
    }
    case 'healAlly': {
      const a = w.s.enemies.find((o) => o.id === bb.heal && o.hp > 0);
      if (!a || dist(a.x, a.y, e.x, e.y) > 60) { done(c); break; }
      if (t === 0) { bb.busy = 1; setState(e, 'cast'); bb.wT = 40; bb.atk = 'heal'; }
      faceTo(e, a.x);
      if (t === 40) { const n = Math.min(a.maxHp - a.hp, a.maxHp * 0.35); a.hp += n; if (a.bb.hp0 !== undefined) a.bb.hp0 = a.hp; w.emit({ t: 'heal', x: a.x, y: a.y, n, id: a.id, s: 'enemy' }); }
      if (t >= 52) { e.atkCd = 110; done(c); }
      break;
    }
    case 'drink':
      if (t === 0) { bb.busy = 1; setState(e, 'cast'); bb.wT = 40; bb.atk = 'drink'; bb.heal = 0; }
      if (t === 40) { bb.potions--; const n = e.maxHp * 0.4; e.hp = Math.min(e.maxHp, e.hp + n); bb.hp0 = e.hp; w.emit({ t: 'heal', x: e.x, y: e.y, n, id: e.id, s: 'enemy' }); }
      if (t >= 50) done(c);
      break;
    case 'flee': case 'hide': {
      setState(e, 'flee');
      if (t % 30 === 0) bb.fx = retreat(e, p!, w, bb.act === 'hide');
      const dir = Math.sign(bb.fx - e.x); walkTo(c, bb.fx, e.y, c.speed * 1.35); if (dir && Math.abs(bb.fx - e.x) > 4) e.face = dir as 1 | -1;
      if (Math.abs(bb.fx - e.x) < 6 || bb.blk > 20) { setState(e, 'cover'); }
      break;
    }
    case 'stunned': if (t > 22) done(c); break;
    default: setState(e, 'move'); if (c.d > 96 || !c.see) chase(c, c.speed);
  }
}
const done = (c: Ctx): void => { c.bb.busy = 0; c.bb.act = 'think'; c.bb.at = 0; c.bb.flask = 0; calm(c); setState(c.e, 'idle'); };
/** x to run to: tries a few spots away from the player, prefers one he cannot see. */
function retreat(e: EnemyEnt, p: PlayerEnt, w: Ctx['w'], cover: boolean): number {
  const away = e.x > p.x ? 1 : -1;
  let best = e.x + away * 60, bs = -1;
  for (const d of [60, 100, 36, -50, -90]) {
    const x = e.x + away * d; if (w.grid.solid(x, e.y)) continue;
    const s = (w.grid.los(x, e.y - 4, p.x, p.y - 4) ? 0 : cover ? 3 : 1) + Math.min(1.5, Math.abs(x - p.x) / 100) + (d > 0 ? 0.6 : 0);
    if (s > bs) { bs = s; best = x; }
  }
  return best;
}

// ───────────── Cinder Wisp ─────────────
export const CINDER_ACTIONS: UAction<Facts>[] = [
  { name: 'ignite', weight: 1.15, when: [flag('cd'), flag('see'), use((f) => Math.max(f.oil, f.prop), curve.logistic(8, 0.25)), use((f) => f.burning, curve.inverse())] },
  { name: 'shoot', weight: 0.72, when: [flag('cd'), flag('see'), use(D, curve.bell(0.45, 0.6))] },
  { name: 'dive', weight: 0.8, when: [flag('cd'), flag('see'), use(D, curve.bell(0.25, 0.25)), use(HP, curve.linear(0.8, 0.2)), use((f) => f.water, curve.inverse())] },
  { name: 'restLava', weight: 1.05, when: [flag('lava'), use(HP, curve.logistic(-12, 0.5))] },
  { name: 'kite', weight: 0.4, when: [use(D, curve.linear(-0.2, 1))] },
];
export function cinderBrain(c: Ctx): void {
  const { e, bb, p, w } = c; c.acc = 0.09;
  // water is death, lava is home
  if (e.liquid === M.WATER) { bb.heat = Math.max(0, bb.heat - 0.05); c.wy = -c.speed * 1.4; if (c.tick % 6 === 0) { hurtEnemy(w, e, { dmg: e.maxHp * 0.08, kx: 0, ky: 0, el: 'frost', team: 2 }); w.grid.fill(e.x, e.y, 3, M.STEAM, 0.7); } setState(e, 'flee'); c.trace = 'drowning'; bb.act = 'kite'; bb.busy = 0; calm(c); return; }
  if (e.liquid === M.LAVA) { bb.heat = Math.min(1, bb.heat + 0.03); if (c.tick % 10 === 0 && e.hp < e.maxHp) { e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.05); bb.hp0 = e.hp; } }
  else bb.heat += (0.5 - bb.heat) * 0.01;
  if (!p || !(c.see || e.alert > 0.1)) { setState(e, 'idle'); c.wx = (bb.ox - e.x) * 0.01; c.wy = (bb.oy - e.y) * 0.01 + dsin(c.tick * 0.06 + e.id) * 0.25; c.trace = 'drift'; bb.act = 'kite'; bb.busy = 0; return; }
  if (!bb.busy && (c.tick + e.id) % 12 === 0) {
    gather(c);
    if ((c.tick + e.id) % 48 === 0) { const f = findMat(w, e.x, e.y, M.LAVA, 160); bb.lava = f ? [f.x, f.y] : null; }
    F.lava = bb.lava ? 1 : 0;
    const b = findProp(w, p.x, p.y, 40, (o) => o.type === 'barrel_oil' || o.type === 'barrel_powder'); F.prop = b ? 1 : 0;
    const r = choose(CINDER_ACTIONS, F, bb.act);
    if (r.name !== bb.act) { bb.at = 0; bb.act = r.name || 'kite'; }
    bb.score = Math.round(r.score * 100);
    if (bb.act === 'ignite' || bb.act === 'shoot' || bb.act === 'dive') { if (!takeToken()) bb.act = 'kite'; else { const g = b ?? (bb.act === 'ignite' ? flammableNear(c, p) : null); bb.ax = g ? g.x : null; bb.ay = g ? g.y : 0; } }
  }
  const t: number = bb.at++; c.trace = bb.act; faceTo(e, p.x);
  if (bb.act !== 'dive') turnAim(e, aimAt(e, p), 0.12);
  const flee = (): void => { setState(e, 'recover'); if (t > 60) { bb.busy = 0; bb.act = 'kite'; bb.at = 0; calm(c); } };
  switch (bb.act) {
    case 'ignite': case 'shoot': {
      const T = 24, n = bb.act === 'shoot' ? 3 : 1;
      if (t === 0) { bb.busy = 1; windup(c, bb.act, T, 6, bb.ax ?? p.x, bb.ay || p.y); }
      hover(c, p, 80, 0.4);
      if (t >= T && t < T + n * 8 && (t - T) % 8 === 0) {
        setState(e, 'attack'); bb.tele = null;
        const a = bb.ax != null ? aimAt(e, { x: bb.ax, y: bb.ay }) : aimAt(e, p) + ((t - T) / 8 - 1) * 0.16;
        shoot(c, a, spec({ r: 2.5, speed: 2.2, ttl: 150, trailMat: M.FIRE, dropMat: M.FIRE, dropN: 9, sprite: 'fireball', color: 0xff8a30, light: 34 }), 0.75, 'fire');
      }
      if (t >= T + n * 8 + 8) { e.atkCd = 85; bb.busy = 0; bb.act = 'kite'; bb.at = 0; calm(c); }
      break;
    }
    case 'dive':
      if (t === 0) { bb.busy = 1; windup(c, 'dive', 26, 9, p.x, p.y); bb.ax = p.x; bb.ay = p.y; }
      if (t < 26) { if (t < 20) { bb.ax = p.x; bb.ay = p.y; e.aim = aimAt(e, p); } c.wx = -dcos(e.aim) * 0.7; c.wy = -dsin(e.aim) * 0.7; }
      else if (t < 50) {
        if (t === 26) { setState(e, 'dive'); bb.tele = null; e.vx = dcos(e.aim) * 3.8; e.vy = dsin(e.aim) * 3.8; }
        c.wx = dcos(e.aim) * 3.8; c.wy = dsin(e.aim) * 3.8; c.acc = 0.4;
        if (t % 3 === 0) w.grid.fill(e.x, e.y, 2, M.FIRE, 0.5);
        if (contact(c, 1, 2, 2, 'fire') || bb.blk > 1) bb.at = 50;
      } else { e.atkCd = 90; hover(c, p, 90, 1); flee(); }
      break;
    case 'restLava': setState(e, 'flee'); if (bb.lava) flyTo(c, bb.lava[0], bb.lava[1] + 4, c.speed * 1.3, 8); if (e.hp >= e.maxHp * 0.95) bb.act = 'kite'; break;
    default: setState(e, 'fly'); if (!c.see) flyChase(c, c.speed); else hover(c, p, 96, 1);
  }
  if (w.grid.get(e.x, e.y + 14) === M.WATER) c.wy -= 0.8;
}
function hover(c: Ctx, p: PlayerEnt, r: number, k: number): void {
  const { e } = c, side = e.x > p.x ? 1 : -1; flyTo(c, p.x + side * r, p.y - 34 + dsin(c.tick * 0.05 + e.id) * 14, c.speed * k, 24);
}
function flammableNear(c: Ctx, p: PlayerEnt): { x: number; y: number } | null {
  let b: { x: number; y: number } | null = null, bd = 99;
  for (let y = -14; y <= 16; y += 3) for (let x = -26; x <= 26; x += 3) {
    const d = Math.abs(x) + Math.abs(y); if (d < bd && MATS[c.w.grid.get(p.x + x, p.y + y)].flammable >= 0.3) { bd = d; b = { x: p.x + x, y: p.y + y }; }
  }
  return b;
}
