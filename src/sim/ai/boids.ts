/** Reynolds flocking for Dust Moths on a uniform spatial hash, plus phototaxis: they love lamps — and open fire, which kills them. */
import { WORLD_H, WORLD_W } from '../../core/constants';
import { dcos, dist, dsin, hash01, TAU } from '../../core/dmath';
import { M } from '../../core/materials';
import type { EnemyEnt, IWorld } from '../../core/types';
import { aimAt, contact, faceTo, setState, takeToken, windup, calm, type Ctx } from './common';
import { flowTarget } from './flowfield';

const CELL = 32, HW = WORLD_W / CELL, HH = WORLD_H / CELL;
const head = new Int32Array(HW * HH), next = new Int32Array(1024); // scratch, rebuilt every tick
let list: EnemyEnt[] = [];
const at = (v: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor(v / CELL)));

/** Bin all enemies. Called once per tick before any brain runs. */
export function buildHash(w: IWorld): void {
  list = w.s.enemies; head.fill(-1);
  for (let i = 0; i < list.length && i < next.length; i++) {
    const k = at(list[i].y, HH) * HW + at(list[i].x, HW); next[i] = head[k]; head[k] = i;
  }
}
/** Visit enemies within r (r ≤ CELL). */
export function near(x: number, y: number, r: number, f: (e: EnemyEnt, d: number) => void): void {
  for (let cy = at(y - r, HH); cy <= at(y + r, HH); cy++) for (let cx = at(x - r, HW); cx <= at(x + r, HW); cx++)
    for (let i = head[cy * HW + cx]; i >= 0; i = next[i]) {
      const o = list[i]; if (o.hp <= 0) continue;
      const d = dist(x, y, o.x, o.y); if (d < r) f(o, d);
    }
}
/** Classic three rules. Returns a steering vector. */
export function flock(e: EnemyEnt, r = 30): { x: number; y: number; n: number } {
  let sx = 0, sy = 0, ax = 0, ay = 0, cx = 0, cy = 0, n = 0;
  near(e.x, e.y, r, (o, d) => {
    if (o === e || o.type !== e.type) return;
    n++; ax += o.vx; ay += o.vy; cx += o.x; cy += o.y;
    if (d < 11) { const k = (11 - d) / 11 / (d || 1); sx += (e.x - o.x) * k; sy += (e.y - o.y) * k; }
  });
  if (!n) return { x: 0, y: 0, n };
  return {
    x: sx * 0.9 + (ax / n - e.vx) * 0.12 + (cx / n - e.x) * 0.008,
    y: sy * 0.9 + (ay / n - e.vy) * 0.12 + (cy / n - e.y) * 0.008, n,
  };
}
/** Ground crowds must not stack into one enemy. */
export function spread(e: EnemyEnt): number {
  let k = 0;
  near(e.x, e.y, 9, (o) => { if (o !== e && !o.boss) k += o.x === e.x ? (o.id > e.id ? -0.05 : 0.05) : o.x > e.x ? -0.05 : 0.05; });
  return k;
}

const LURE = 96;
/** Sample a rotating set of rays for burning cells; remembers the closest in bb.fire. */
function lookForFire(c: Ctx): void {
  const { w, e, bb } = c, a = hash01(e.id, c.tick) * TAU;
  let best = bb.fire && w.grid.get(bb.fire[0], bb.fire[1]) === M.FIRE ? dist(e.x, e.y, bb.fire[0], bb.fire[1]) : LURE;
  if (best >= LURE) bb.fire = null;
  for (let k = 0; k < 6; k++) for (let r = 6; r < best; r += 5) {
    const x = Math.floor(e.x + dcos(a + k * TAU / 6) * r), y = Math.floor(e.y + dsin(a + k * TAU / 6) * r), m = w.grid.get(x, y);
    if (m === M.FIRE || m === M.LAVA) { best = r; bb.fire = [x, y]; break; }
    if (w.grid.solid(x, y)) break;
  }
}

export function mothBrain(c: Ctx): void {
  const { w, e, bb, p } = c, s = w.s;
  c.acc = 0.12;
  if (bb.form) { // flying in formation around the Mother
    const f = bb.form, m = s.enemies.find((o) => o.id === f.o);
    if (!m || --f.t <= 0) { bb.form = null; e.alert = 1; }
    else {
      const a = f.k / f.n * TAU + s.tick * 0.05, x = m.x + dcos(a) * f.r, y = m.y + dsin(a) * f.r * 0.7;
      setState(e, 'fly'); c.acc = 0.4; c.wx = (x - e.x) * 0.15; c.wy = (y - e.y) * 0.15; c.trace = 'formation'; faceTo(e, m.x); return;
    }
  }
  if (e.state === 'windup') { // hangs in the air, wings wide
    if (p) e.aim = aimAt(e, p);
    c.wx = -dcos(e.aim) * 0.3; c.wy = -dsin(e.aim) * 0.3; c.trace = 'dive';
    if (e.stT >= bb.wT) { setState(e, 'dive'); e.vx = dcos(e.aim) * 3; e.vy = dsin(e.aim) * 3; bb.tele = null; }
    return;
  }
  if (e.state === 'dive') {
    c.wx = dcos(e.aim) * 3; c.wy = dsin(e.aim) * 3; c.trace = 'dive';
    if (contact(c, 1, 1) || e.stT > 26 || bb.blk > 0) { setState(e, 'fly'); calm(c); e.atkCd = 90 + Math.floor(w.rng.next() * 60); e.vx *= -0.4; e.vy = -1.2; }
    return;
  }
  if ((c.tick + e.id) % 6 === 0) lookForFire(c);
  const b = flock(e); let ax = b.x, ay = b.y;
  c.trace = b.n > 1 ? `flock ${b.n + 1}` : 'wander';
  if (bb.fire) { // phototaxis beats caution
    const dx = bb.fire[0] - e.x, dy = bb.fire[1] - e.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    ax += dx / d * 0.5; ay += dy / d * 0.5; c.trace = 'to the flame';
  } else if (p && (c.see || e.alert > 0)) {
    const t = c.see || !s.flow ? null : flowTarget(s.flow.air, e.x, e.y, 3);
    const tx = t ? t.x : p.x, ty = t ? t.y : p.y - 14, dx = tx - e.x, dy = ty - e.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    const pull = t || d > 46 ? 0.22 : d < 26 ? -0.15 : 0.02, spin = t || d > 60 ? 0 : (e.id & 1 ? 0.12 : -0.12); // circle the lamp
    ax += dx / d * pull - dy / d * spin; ay += dy / d * pull + dx / d * spin;
    if (c.see && c.d < 72 && e.atkCd <= 0 && takeToken()) { windup(c, 'dive', 20, 5); e.aim = aimAt(e, p); return; }
  } else { ax += ((bb.ox - e.x) * 0.002); ay += ((bb.oy - e.y) * 0.002); }
  const a = hash01(e.id, c.tick >> 4) * TAU; ax += dcos(a) * 0.09; ay += dsin(a) * 0.09;
  if (e.liquid) ay -= 0.3;
  let vx = e.vx + ax, vy = e.vy + ay; const v = Math.sqrt(vx * vx + vy * vy), m = c.speed;
  if (v > m) { vx *= m / v; vy *= m / v; }
  c.wx = vx; c.wy = vy; c.acc = 0.5; setState(e, 'fly'); if (Math.abs(vx) > 0.2) e.face = vx > 0 ? 1 : -1;
  e.aim = p ? aimAt(e, p) : 0;
}
