/** Sapper: plans with GOAP. The planner knows nothing about sappers; this file defines the facts, actions and how each is carried out. */
import { M } from '../../core/materials';
import { datan2, dist } from '../../core/dmath';
import { explode, makeNoise } from '../combat';
import { aimAt, calm, chase, faceTo, findProp, lob, ropeAbove, setState, shoot, solidBox, spec, strike, takeToken, walkTo, windup, type Ctx } from './common';
import { flowAt, UNREACHABLE } from './flowfield';
import { plan, type Goal, type GoapAction } from './goap';

/** World-state facts */
export const Fact = { BARREL_NEAR: 1, HAS_POWDER: 2, ROUTE: 4, LOS: 8, ADJACENT: 16, LANTERN: 32, FLANKED: 64, SAFE: 128, ALLIES: 256, RALLIED: 512, TARGET_DEAD: 1024, HAS_BOMB: 2048 } as const;
const A = (name: string, need: number, not: number, set: number, clear: number, cost: (c: Ctx) => number): GoapAction<Ctx> => ({ name, need, not, set, clear, cost });
const K = (n: number) => (): number => n;
export const SAPPER_ACTIONS: GoapAction<Ctx>[] = [
  A('CutLanternRope', Fact.LOS | Fact.LANTERN, 0, Fact.TARGET_DEAD, Fact.LANTERN, K(2)),
  A('ThrowBomb', Fact.LOS | Fact.HAS_BOMB, 0, Fact.TARGET_DEAD, Fact.HAS_BOMB, (c) => (c.d < 44 ? 9 : c.d < 170 ? 3.2 : 6)),
  A('MeleeAttack', Fact.ADJACENT, 0, Fact.TARGET_DEAD, 0, K(3)),
  A('Approach', Fact.ROUTE, Fact.ADJACENT, Fact.ADJACENT | Fact.LOS, 0, (c) => 1 + c.d / 60),
  A('Flank', Fact.ROUTE, Fact.FLANKED, Fact.FLANKED | Fact.LOS, 0, K(2.5)),
  A('GetBarrel', Fact.BARREL_NEAR, Fact.HAS_POWDER, Fact.HAS_POWDER, Fact.BARREL_NEAR, K(2)),
  A('PlantBomb', Fact.HAS_POWDER, Fact.ROUTE, Fact.ROUTE | Fact.LOS, Fact.HAS_POWDER, K(2)),
  A('BarrelThrow', Fact.HAS_POWDER | Fact.LOS, 0, Fact.TARGET_DEAD, Fact.HAS_POWDER, K(1)),
  A('DigThrough', 0, Fact.ROUTE, Fact.ROUTE | Fact.LOS, 0, K(7)),
  A('TakeCover', 0, Fact.SAFE, Fact.SAFE, 0, K(1)),
  A('CallAllies', Fact.ALLIES, Fact.RALLIED, Fact.RALLIED, 0, K(1)),
];
const KILL: Goal = { name: 'Kill', mask: Fact.TARGET_DEAD }, LIVE: Goal = { name: 'StayAlive', mask: Fact.SAFE }, RALLY: Goal = { name: 'Rally', mask: Fact.RALLIED };
const barrelNear = (c: Ctx): ReturnType<typeof findProp> => findProp(c.w, c.e.x, c.e.y, 130, (p) => p.type === 'barrel_powder' && !p.used);

export function facts(c: Ctx): number {
  const { w, e, bb, p } = c; let f = 0;
  if (bb.carry) f |= Fact.HAS_POWDER; else if (barrelNear(c)) f |= Fact.BARREL_NEAR;
  if (c.see) f |= Fact.LOS;
  if (c.d < 26) f |= Fact.ADJACENT;
  if (c.see || (w.s.flow && flowAt(w.s.flow.ground, e.x, e.y + e.h / 2 - 3) !== UNREACHABLE)) f |= Fact.ROUTE;
  if (p && ropeAbove(w, p)) f |= Fact.LANTERN;
  if (bb.bombs > 0) f |= Fact.HAS_BOMB;
  if (bb.flank) f |= Fact.FLANKED;
  if (bb.rally) f |= Fact.RALLIED;
  else { let n = 0; for (const o of w.s.enemies) if (o !== e && o.bb.sleep && dist(o.x, o.y, e.x, e.y) < 200) n++; if (n > 0) f |= Fact.ALLIES; }
  if (!(e.hp < e.maxHp * 0.4 && !bb.rested)) f |= Fact.SAFE;
  return f;
}
export function makePlan(c: Ctx, f: number): void {
  const { bb } = c;
  const goals = !(f & Fact.SAFE) ? [LIVE, KILL] : (f & Fact.ALLIES) && !(f & Fact.RALLIED) ? [RALLY, KILL] : [KILL];
  bb.plan = []; bb.pi = 0; bb.pt = 0; bb.goal = '';
  for (const g of goals) { const r = plan(SAPPER_ACTIONS, f, g, c); if (r && r.steps.length) { bb.plan = r.steps; bb.goal = r.goal; break; } }
  bb.facts = f; bb.planT = c.tick;
}
const BOMB = { r: 3, speed: 3, grav: 0.1, ttl: 74, bounce: 3, explodeR: 20, explodePower: 95, sprite: 'bomb', color: 0xff6a3a, light: 14 };

type Res = 'run' | 'done' | 'fail';
const EXEC: Record<string, (c: Ctx, t: number) => Res> = {
  Approach: (c, t) => { setState(c.e, c.bb.carry ? 'carry' : 'chase'); chase(c, c.speed * 1.1); return c.d < 24 ? 'done' : t > 420 ? 'fail' : 'run'; },
  MeleeAttack: (c, t) => {
    const { e, bb } = c;
    if (t === 0) { if (e.atkCd > 0 || !takeToken()) { setState(e, 'idle'); bb.pt = 0; return c.d > 34 ? 'fail' : 'run'; } faceTo(e, c.p!.x); windup(c, 'pick', 20, 12, e.x + e.face * 14, e.y); }
    if (t === 20) { setState(e, 'attack'); bb.tele = null; e.vx = e.face * 1.6; }
    if (t >= 20 && t < 27) strike(c, 20, 18);
    if (t === 32) { setState(e, 'recover'); calm(c); e.atkCd = 40; }
    return t > 54 ? 'done' : 'run';
  },
  ThrowBomb: (c, t) => {
    const { e, bb, p } = c;
    if (t === 0) { if (e.atkCd > 0 || !takeToken()) { bb.pt = 0; chase(c, c.speed * 0.5); setState(e, 'move'); return c.see ? 'run' : 'fail'; } windup(c, 'bomb', 26, 20, p!.x, p!.y, 'throw'); }
    if (p && t < 18) { bb.ax = p.x + p.vx * 14; bb.ay = p.y + 6; faceTo(e, p.x); }
    if (t === 26) {
      e.aim = lob(bb.ax - e.x, bb.ay - e.y + 6, BOMB.speed, BOMB.grav); shoot(c, e.aim, spec(BOMB), 1.2, 'fire', 3, e.x, e.y - 6);
      bb.bombs--; bb.bombT = c.tick; bb.tele = null; e.atkCd = 70;
    }
    return t > 42 ? 'done' : 'run';
  },
  GetBarrel: (c, t) => {
    const { e, bb } = c, b = barrelNear(c); if (!b || t > 360) return 'fail';
    setState(e, 'move'); walkTo(c, b.x, b.y, c.speed * 1.2);
    if (dist(b.x, b.y, e.x, e.y) < 16) { b.hp = 0; b.used = true; b.data = -1; b.x = -999; b.y = -999; b.px = -999; b.py = -999; bb.carry = 1; c.w.emit({ t: 'pickup', x: e.x, y: e.y, s: 'barrel', id: e.id }); return 'done'; }
    return 'run';
  },
  BarrelThrow: (c, t) => {
    const { e, bb, p } = c;
    if (t === 0) { if (e.atkCd > 0 || !takeToken()) { bb.pt = 0; setState(e, 'carry'); chase(c, c.speed * 0.7); return c.see ? 'run' : 'fail'; } windup(c, 'barrel', 32, 32, p!.x, p!.y, 'throw'); }
    if (p && t < 22) { bb.ax = p.x + p.vx * 14; bb.ay = p.y + 4; faceTo(e, p.x); }
    if (t === 32) { e.aim = lob(bb.ax - e.x, bb.ay - e.y + 8, 3.1, 0.1); shoot(c, e.aim, spec({ ...BOMB, speed: 3.1, r: 4, bounce: 1, explodeR: 32, explodePower: 130, dropMat: M.GUNPOWDER, dropN: 20 }), 1.7, 'fire', 4, e.x, e.y - 8); bb.carry = 0; bb.tele = null; e.atkCd = 90; }
    return t > 48 ? 'done' : 'run';
  },
  /** walk up to whatever blocks the way, leave the charge, back off */
  PlantBomb: (c, t) => {
    const { e, bb } = c;
    if (!bb.plT) {
      const dir = c.p && c.p.x < e.x ? -1 : 1; setState(e, 'carry'); c.wx = dir * c.speed; e.face = dir;
      const wall = solidBox(c.w, e.x + dir * (e.w / 2 + 4), e.y - 2, 5, 8), below = c.p && c.p.y > e.y + 20 && Math.abs(c.p.x - e.x) < 14;
      if ((wall && e.ground) || below) { bb.plT = 1; windup(c, 'charge', 26, 32, e.x + e.face * 8, e.y + (below ? 8 : 0), 'plant'); }
      return t > 240 ? 'fail' : 'run';
    }
    bb.plT++;
    if (bb.plT === 27) {
      shoot(c, 1.57, spec({ ...BOMB, speed: 0.2, grav: 0.15, ttl: 80, bounce: 200, explodeR: 30, explodePower: 135 }), 1.6, 'fire', 4, e.x + e.face * 5, e.y); bb.carry = 0; bb.tele = null;
    }
    if (bb.plT > 27) { setState(e, 'flee'); c.wx = -e.face * c.speed * 1.5; if (bb.blk > 1) c.wx = 0; }
    if (bb.plT > 112) { bb.plT = 0; return 'done'; }
    return 'run';
  },
  DigThrough: (c, t) => {
    const { e, bb, w, p } = c; if (!p) return 'fail';
    setState(e, 'attack'); bb.atk = 'dig'; const a = aimAt(e, p); e.aim = a; faceTo(e, p.x);
    if (t % 14 === 13) {
      const dx = p.x - e.x, dy = p.y - e.y, d = dist(0, 0, dx, dy) || 1, x = e.x + dx / d * 9, y = e.y + dy / d * 11;
      const r = w.grid.carve(x, y, 9, 85, false); w.emit({ t: 'dig', x, y, n: r.n, mat: r.mat }); makeNoise(w, x, y, 90);
    }
    if (dist(0, 0, p.x - e.x, p.y - e.y) > 20) c.wx = Math.sign(p.x - e.x) * c.speed * 0.6;
    return c.see ? 'done' : t > 300 ? 'fail' : 'run';
  },
  Flank: (c, t) => { // go round to the side the player is not looking at
    const { e, p, bb } = c; if (!p) return 'fail'; setState(e, 'move');
    if (t === 0) bb.fx = p.x - p.face * 90; walkTo(c, bb.fx, e.y, c.speed * 1.25);
    if (Math.abs(e.x - bb.fx) < 12 || t > 130) { bb.flank = 1; return 'done'; } return 'run';
  },
  TakeCover: (c, t) => {
    const { e, p, bb } = c; if (!p) return 'done';
    if (!c.see && t > 10 || bb.blk > 25) { setState(e, 'cover'); if (e.hp < e.maxHp * 0.6) e.hp += e.maxHp * 0.0012; bb.hp0 = e.hp; }
    else { setState(e, 'flee'); const dir = e.x > p.x ? 1 : -1; walkTo(c, e.x + dir * 40, e.y, c.speed * 1.35); }
    if (t > 200) { bb.rested = 1; return 'done'; } return 'run';
  },
  CallAllies: (c, t) => {
    const { e, w, bb } = c; if (t === 0) { setState(e, 'cast'); bb.wT = 34; bb.atk = 'whistle'; }
    if (t === 34) { bb.rally = 1; makeNoise(w, e.x, e.y, 220); w.emit({ t: 'telegraph', x: e.x, y: e.y, n: 40, s: 'whistle', id: e.id }); for (const o of w.s.enemies) if (o !== e && !o.boss && dist(o.x, o.y, e.x, e.y) < 200) { o.bb.sleep = 0; o.alert = 1; o.bb.sx = bb.sx; o.bb.sy = bb.sy; } }
    return t > 44 ? 'done' : 'run';
  },
  CutLanternRope: (c, t) => {
    const { e, w, bb, p } = c;
    if (t === 0) { const r = p && ropeAbove(w, p); if (!r) return 'fail'; bb.rope = r.id; const n = r.pts.length; bb.ax = r.pts[n - 4]; bb.ay = r.pts[n - 3]; windup(c, 'knife', 22, 14, bb.ax, p!.y, 'throw'); faceTo(e, bb.ax); }
    const r = w.s.ropes.find((o) => o.id === bb.rope);
    if (t === 22) { const a = datan2(bb.ay - 8 - e.y, bb.ax - e.x); e.aim = a; shoot(c, a, spec({ r: 1, speed: 3, ttl: Math.ceil(dist(e.x, e.y, bb.ax, bb.ay) / 3) + 2, sprite: 'knife', color: 0xd8d0c0 }), 0.3); }
    if (t > 22 && r && !r.cut && t >= 22 + dist(e.x, e.y, bb.ax, bb.ay) / 3) { if (w.grid.los(e.x, e.y - 4, bb.ax, bb.ay - 10)) { r.cut = true; w.emit({ t: 'break', x: bb.ax, y: bb.ay - 8, s: 'rope' }); } return 'done'; }
    return !r || t > 110 ? 'fail' : 'run';
  },
};

export function sapperBrain(c: Ctx): void {
  const { e, bb, p, tick } = c;
  if (bb.big) { bb.stun = 22; setState(e, 'stunned'); calm(c); bb.plan = []; bb.plT = 0; }
  if (bb.stun > 0) { bb.stun--; c.trace = 'stunned'; return; }
  if (bb.bombs < 2 && tick - bb.bombT > 260) { bb.bombs++; bb.bombT = tick; }
  if (!p || !(c.see || e.alert > 0.08 || bb.plT)) {
    bb.plan = []; bb.goal = ''; setState(e, 'idle'); c.trace = 'Idle';
    if (bb.hx !== undefined && tick - bb.hT < 300) { setState(e, 'move'); walkTo(c, bb.hx, bb.hy, c.speed * 0.7); }
    return;
  }
  const busy = !!bb.tele || bb.plT > 0 || (bb.pt > 0 && /Bomb|Melee|Throw|Cut|Call/.test(bb.plan[bb.pi] ?? ''));
  if (!busy && ((tick + e.id) % 15 === 0 || !bb.plan.length || bb.pi >= bb.plan.length)) {
    const f = facts(c); // replan when a fact the plan relied on changed, when it ran out, or now and then
    if (f !== bb.facts || bb.pi >= bb.plan.length || tick - bb.planT > 240) {
      const old = bb.plan[bb.pi], pt = bb.pt; makePlan(c, f); if (old === bb.plan[0]) bb.pt = pt; // same action: keep going
    }
  }
  const name: string | undefined = bb.plan[bb.pi]; c.trace = name ?? 'Think';
  if (!name) { setState(e, 'chase'); chase(c, c.speed); return; }
  const r = EXEC[name](c, bb.pt++);
  if (r === 'done') { bb.pi++; bb.pt = 0; if (name !== 'Flank' && name !== 'CallAllies' && bb.pi >= bb.plan.length) bb.flank = 0; }
  else if (r === 'fail') { bb.plan = []; bb.pi = 0; bb.pt = 0; bb.plT = 0; calm(c); }
}
/** Carried powder goes off with its carrier. */
export function sapperDeath(c: Ctx): void {
  if (c.bb.carry) explode(c.w, c.e.x, c.e.y, 28, 120, c.def.dmg * 1.5, 'fire', 2);
  else c.w.grid.fill(c.e.x, c.e.y, 4, M.GUNPOWDER, 0.5);
}
