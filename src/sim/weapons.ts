import { clamp, dcos, dsin, len } from '../core/dmath';
import { IS_LIQUID, M } from '../core/materials';
import type { Element, IWorld, PlayerEnt, ProjSpec, WeaponSpec } from '../core/types';
import { itemById } from '../data/items';
import { weaponDamageMul } from '../data/progression';
import { hasFlag, hurtEnemy, inSector, makeNoise, segEnemy, spawnProj } from './combat';
import { segBox } from './physics';
import { damageProp, targetable } from './props';
import { cutRopesSeg } from './ropes';

export const FISTS: WeaponSpec = { kind: 'melee', damage: 6, cooldown: 24, auto: true, knock: 1.5, recoil: 0, element: 'phys', hitstop: 2, range: 18, arc: 1.6, count: 1, spread: 0, dig: 6, mat: 0 };
/** the three swings of the combo average 1.0 */
export const COMBO_MUL = [0.85, 0.85, 1.3], COMBO_RESET = 45;
/** a swing/shot by a player or by his echo */
export interface Shot { x: number; y: number; aim: number; mul: number; echo: boolean }

export function specOf(p: PlayerEnt, slot: 'weapon' | 'tool'): { spec: WeaponSpec; mul: number } | null {
  const o = p.loadout[slot], s = o && itemById(o.id)?.weapon;
  if (s) return { spec: s, mul: weaponDamageMul(o) };
  return slot === 'weapon' ? { spec: FISTS, mul: 1 } : null;
}
/** element leaves its mark on terrain */
export function elementFx(w: IWorld, x: number, y: number, r: number, el: Element): void {
  if (el === 'fire') { if (w.grid.ignite(x, y, r) > 0) w.emit({ t: 'ignite', x, y, n: r }); }
  else if (el === 'shock') { if (w.grid.zap(x, y, r, 400) > 0) w.emit({ t: 'zap', x, y, x2: x, y2: y + r, n: r }); }
  else if (el === 'frost') { if (w.grid.freeze(x, y, r) > 0) w.emit({ t: 'freeze', x, y, n: r }); }
}
interface Roll { dmg: number; crit: boolean }
function roll(w: IWorld, p: PlayerEnt, base: number): Roll {
  const crit = p.stats.crit > 0 && w.rng.chance(p.stats.crit);
  return { dmg: base * (crit ? p.stats.critMul : 1), crit };
}

/** Executes one use of the weapon. Returns ticks of cooldown. */
export function fire(w: IWorld, p: PlayerEnt, slot: 'weapon' | 'tool', spec: WeaponSpec, mul: number, sh: Shot): number {
  const st = p.stats, dmg = spec.damage * st.damage * mul * sh.mul;
  const cd = Math.max(2, Math.round(spec.cooldown / st.fireRate));
  switch (spec.kind) {
    case 'melee': melee(w, p, slot, spec, dmg, sh); break;
    case 'gun': gun(w, p, slot, spec, dmg, sh, spec.count + st.projCount); break;
    case 'beam': beam(w, p, spec, dmg, sh); break;
    case 'spray': spray(w, p, spec, dmg, sh); break;
  }
  if (spec.recoil > 0 && !sh.echo) {
    p.vx = clamp(p.vx - dcos(sh.aim) * spec.recoil, -6, 6);
    if (!p.ground || dsin(sh.aim) > 0.3) p.vy = clamp(p.vy - dsin(sh.aim) * spec.recoil * 1.3, -5, 5);
  }
  return cd;
}
function melee(w: IWorld, p: PlayerEnt, slot: 'weapon' | 'tool', spec: WeaponSpec, dmg0: number, sh: Shot): void {
  const s = w.s, combo = slot === 'weapon' && !sh.echo ? p.combo % 3 : 1, last = combo === 2, dig = slot === 'tool';
  const range = spec.range * (last ? 1.2 : 1) + 4, arc = spec.arc, a = sh.aim, ca = dcos(a), sa = dsin(a), { x, y } = sh;
  const dmg = dig ? dmg0 : dmg0 * COMBO_MUL[combo], kn = spec.knock * p.stats.knock * (last ? 1.6 : 1), hs = sh.echo ? 0 : spec.hitstop + (last ? 2 : 0);
  if (!sh.echo && !dig && p.ground && Math.abs(ca) > 0.4) p.vx += (ca > 0 ? 1 : -1) * (last ? 1.5 : 0.7);
  w.emit({ t: 'swing', x, y, ang: a, n: range, id: combo, who: p.idx, el: spec.element, s: dig ? 'tool' : sh.echo ? 'echo' : 'weapon', x2: arc, shake: last ? 0.06 : 0 });
  let hit = false;
  for (let i = 0, c = s.enemies.length; i < c; i++) {
    const e = s.enemies[i]; if (e.hp <= 0) continue;
    let ok = inSector(x, y, a, arc, range, e.x, e.y, e.w, e.h);
    if (!ok && e.seg) for (let k = 0; k + 1 < e.seg.length && !ok; k += 2) ok = inSector(x, y, a, arc, range, e.seg[k], e.seg[k + 1], e.w / 1.2, e.w / 1.2);
    if (!ok) continue;
    if (!e.seg && spec.dig < 90 && len(e.x - x, e.y - y) > 14 && !w.grid.los(x, y, e.x, e.y) && !w.grid.los(x, y, e.x, e.y - e.h * 0.4)) continue;
    const r = roll(w, p, dmg), d = Math.max(1, len(e.x - x, e.y - y)), dir = Math.abs(ca) > 0.35 ? (ca > 0 ? 1 : -1) : e.x > x ? 1 : -1;
    if (hurtEnemy(w, e, { dmg: r.dmg, crit: r.crit, kx: (dir * 0.7 + (e.x - x) / d * 0.3) * kn, ky: -0.45 * kn + sa * kn * 0.6, el: spec.element, team: 0, src: p, hitstop: hs }) > 0) hit = true;
  }
  for (let i = 0, c = s.props.length; i < c; i++) {
    const o = s.props[i]; if (!targetable(o) || !inSector(x, y, a, arc, range, o.x, o.y, o.w, o.h)) continue;
    const r = roll(w, p, dmg);
    damageProp(w, o, { dmg: r.dmg, crit: r.crit, kx: ca * kn, ky: sa * kn - 0.8, el: spec.element, team: 0, src: p }); hit = true;
  }
  // parry: a blade sends projectiles back where you aim
  if (!dig) for (const b of s.projs) if (b.team === 1 && b.ttl > 0 && inSector(x, y, a, arc + 0.4, range + 6, b.x, b.y, 6, 6)) {
    const v = Math.max(3, len(b.vx, b.vy) * 1.4); b.vx = ca * v; b.vy = sa * v; b.team = 0; b.owner = p.idx; b.dmg = Math.max(b.dmg * 2, dmg); b.ttl = Math.max(b.ttl, 60); b.hit = [];
    w.emit({ t: 'impact', x: b.x, y: b.y, s: 'parry', n: b.dmg, ang: a, el: b.element, shake: 0.1 });
  }
  const steps = Math.max(1, Math.ceil(arc / 0.5));
  for (let k = 0; k <= steps; k++) { const q = a + (k / steps - 0.5) * arc; if (cutRopesSeg(w, x, y, dcos(q) * range, dsin(q) * range, 3)) break; }
  if (spec.dig > 0) {
    const pow = spec.dig * p.stats.digMul; let n = 0, mat = 0;
    if (dig) { const r = Math.max(10.5, spec.range * 0.55); const c = w.grid.carve(x + ca * spec.range * 0.6, y + 2 + sa * spec.range * 0.6, r, pow, false); n = c.n; mat = c.mat; }
    else {
      const A = Math.min(arc, 2.4) * 0.8, m = Math.max(1, Math.ceil(A * spec.range / 20)), r = spec.range * 0.36;
      for (let k = 0; k <= m; k++) { const q = a + (k / m - 0.5) * A; const c = w.grid.carve(x + dcos(q) * spec.range * 0.68, y + dsin(q) * spec.range * 0.68, r, pow, false); if (c.n > 0) { n += c.n; mat = c.mat; } }
    }
    if (n > 2) w.emit({ t: 'dig', x: x + ca * spec.range * 0.7, y: y + sa * spec.range * 0.7, n, mat, ang: a, who: p.idx, shake: dig ? 0.05 : 0 });
  }
  if (!hit) { const rc = w.grid.raycast(x, y, ca, sa, range * 0.9); if (rc.hit) w.emit({ t: 'impact', x: rc.x, y: rc.y, mat: rc.mat, el: spec.element, n: 0, ang: a, s: 'melee' }); }
  if (spec.element !== 'phys') elementFx(w, x + ca * range * 0.7, y + sa * range * 0.7, range * 0.4, spec.element);
  if (spec.proj) launch(w, p, spec, spec.proj, dmg0 * 0.5, sh, spec.count);
  makeNoise(w, x, y, dig ? 90 : 70);
}
function launch(w: IWorld, p: PlayerEnt, spec: WeaponSpec, base: ProjSpec, dmg: number, sh: Shot, n: number): void {
  const st = p.stats, ca = dcos(sh.aim), sa = dsin(sh.aim), reach = 9 + Math.min(6, base.r * 0.3);
  const rc = w.grid.raycast(sh.x, sh.y, ca, sa, reach), t = base.pierce >= 50 && base.dig > 0 ? reach : Math.max(0, rc.t - (rc.hit ? 0.6 : 0)), mx = sh.x + ca * t, my = sh.y + sa * t;
  const spread = Math.max(spec.spread, n > spec.count ? 0.09 * (n - 1) : 0), gap = n > 1 ? spread / (n - 1) : spread;
  for (let i = 0; i < n; i++) {
    const f = n > 1 ? i / (n - 1) - 0.5 : 0, a = sh.aim + f * spread + (n > 3 || n === 1 ? w.rng.range(-0.5, 0.5) * Math.min(0.15, gap) : 0);
    const b = spawnProj(w, 0, p.idx, mx, my, a, base, dmg, spec.element, spec.knock * st.knock);
    if (n > 4) { const v = w.rng.range(0.85, 1.1); b.vx *= v; b.vy *= v; }
    if (base.grav > 0 && !sh.echo) { b.vx += p.vx * 0.4; b.vy += Math.min(0, p.vy * 0.3); }
    b.critP = st.crit; b.pierce += st.pierce; b.hs = sh.echo ? 0 : spec.hitstop; if (hasFlag(p, 'ricochet')) b.bounce += 2;
  }
}
function gun(w: IWorld, p: PlayerEnt, slot: string, spec: WeaponSpec, dmg: number, sh: Shot, n: number): void {
  if (!spec.proj) return;
  launch(w, p, spec, spec.proj, dmg, sh, n);
  w.emit({ t: 'shoot', x: sh.x + dcos(sh.aim) * 10, y: sh.y + dsin(sh.aim) * 10, ang: sh.aim, n, who: p.idx, el: spec.element, s: spec.proj.sprite, id: slot === 'tool' ? 1 : 0, color: spec.proj.color, shake: sh.echo ? 0 : clamp(spec.recoil * 0.06, 0.01, 0.12) });
  makeNoise(w, sh.x, sh.y, 150);
}
function beam(w: IWorld, p: PlayerEnt, spec: WeaponSpec, dmg: number, sh: Shot): void {
  const s = w.s, ca = dcos(sh.aim), sa = dsin(sh.aim), { x, y } = sh, pow = spec.dig * p.stats.digMul, rad = Math.max(1, spec.arc), g = w.grid;
  let L = spec.range, mat = 0, end = false;
  if (spec.dig >= 200) { // bores its whole length
    for (let t = 12; t < L; t += rad * 1.3) { const c = g.carve(x + ca * t, y + sa * t, rad, pow, false); if (c.n) mat = c.mat; if (g.get(x + ca * t, y + sa * t) === M.BEDROCK) { L = t; end = true; break; } }
  } else {
    const rc = g.raycast(x, y, ca, sa, L); L = rc.t; end = rc.hit; mat = rc.mat;
    if (rc.hit && spec.dig > 0) { const c = g.carve(rc.x + ca, rc.y + sa, rad + 2.5, pow, false); if (c.n > 0 && s.tick % 3 === 0) w.emit({ t: 'dig', x: rc.x, y: rc.y, n: c.n, mat: c.mat, ang: sh.aim }); }
  }
  // liquids drink the light: act on the first liquid cell
  for (let t = 4; t < L; t += 3) { const m = g.get(x + ca * t, y + sa * t); if (IS_LIQUID[m] || m === M.GAS) { elementFx(w, x + ca * t, y + sa * t, 3, spec.element); break; } }
  const dx = ca * L, dy = sa * L;
  if (end) elementFx(w, x + dx + ca, y + dy + sa, 3 + rad * 0.4, spec.element);
  for (let i = 0, c = s.enemies.length; i < c; i++) {
    const e = s.enemies[i]; if (e.hp <= 0 || segEnemy(e, x, y, dx, dy, rad) < 0) continue;
    const r = roll(w, p, dmg); hurtEnemy(w, e, { dmg: r.dmg, crit: r.crit, kx: ca * spec.knock * p.stats.knock, ky: sa * spec.knock * p.stats.knock, el: spec.element, team: 0, src: p, hitstop: 0 });
  }
  for (let i = 0, c = s.props.length; i < c; i++) { const o = s.props[i]; if (targetable(o) && segBox(x, y, dx, dy, o.x, o.y, o.w, o.h, rad) >= 0) damageProp(w, o, { dmg, kx: ca * 0.3, ky: sa * 0.3, el: spec.element, team: 0, src: p }); }
  cutRopesSeg(w, x, y, dx, dy, rad + 1);
  w.emit({ t: 'beam', x: x + ca * 9, y: y + sa * 9, x2: x + dx, y2: y + dy, n: rad, el: spec.element, who: p.idx, ang: sh.aim, mat: end ? mat : 0, s: sh.echo ? 'echo' : 'weapon' });
  if (s.tick % 5 === 0) makeNoise(w, x, y, 130);
}
/** invisible carriers that deliver liquids and ice down-range (cache of immutable specs) */
const carriers = new Map<number, ProjSpec>();
function carrier(mat: number, range: number): ProjSpec {
  const k = mat * 4096 + range; let c = carriers.get(k);
  if (!c) { c = { r: 1, speed: range / 16, grav: 0.055, ttl: 22, pierce: 0, bounce: 0, homing: 0, explodeR: 0, explodePower: 0, dig: 0, trailMat: 0, dropMat: mat, dropN: mat === M.LAVA ? 3 : 5, sprite: 'spray', color: 0, light: mat === M.LAVA ? 20 : 0 }; carriers.set(k, c); }
  return c;
}
function spray(w: IWorld, p: PlayerEnt, spec: WeaponSpec, dmg: number, sh: Shot): void {
  const s = w.s, r = w.rng, g = w.grid, { x, y } = sh, a = sh.aim, range = spec.range;
  if (spec.mat === M.FIRE) for (let i = 0; i < spec.count * 3; i++) {
    const q = a + r.range(-0.5, 0.5) * spec.arc, rc = g.raycast(x, y, dcos(q), dsin(q), range), d = r.range(10, Math.max(11, rc.t));
    const cx = x + dcos(q) * d, cy = y + dsin(q) * d; if (d <= rc.t && g.get(cx, cy) === M.AIR) g.set(cx, cy, M.FIRE, 8 + r.int(0, 10));
  } else if (spec.mat) for (let i = 0; i < spec.count; i++) {
    const b = spawnProj(w, 0, p.idx, x + dcos(a) * 7, y + dsin(a) * 7, a + r.range(-0.5, 0.5) * spec.arc, carrier(spec.mat, range), 0, 'phys', 0);
    const v = r.range(0.7, 1.1); b.vx *= v; b.vy *= v;
  }
  if (spec.element !== 'phys') { const rc = g.raycast(x, y, dcos(a), dsin(a), range); elementFx(w, x + dcos(a) * (rc.t + 1), y + dsin(a) * (rc.t + 1), 4 + range * 0.04, spec.element); }
  for (let i = 0, c = s.enemies.length; i < c; i++) {
    const e = s.enemies[i]; if (e.hp <= 0 || !inSector(x, y, a, spec.arc, range, e.x, e.y, e.w, e.h) || !g.los(x, y, e.x, e.y)) continue;
    if (spec.mat === M.OIL) e.st.oiled = 360; else if (spec.mat === M.WATER) { e.st.wet = 150; e.st.burn = 0; }
    const q = roll(w, p, dmg); hurtEnemy(w, e, { dmg: q.dmg, crit: q.crit, kx: dcos(a) * spec.knock, ky: dsin(a) * spec.knock, el: spec.element, team: 0, src: p, hitstop: 0 });
  }
  if (spec.element === 'fire' || dmg > 1) for (let i = 0, c = s.props.length; i < c; i++) { const o = s.props[i]; if (targetable(o) && inSector(x, y, a, spec.arc, range, o.x, o.y, o.w, o.h) && g.los(x, y, o.x, o.y)) damageProp(w, o, { dmg, kx: dcos(a) * 0.2, ky: 0, el: spec.element, team: 0, src: p }); }
  w.emit({ t: 'spray', x: x + dcos(a) * 8, y: y + dsin(a) * 8, ang: a, n: range, x2: spec.arc, mat: spec.mat, el: spec.element, who: p.idx });
  if (s.tick % 5 === 0) makeNoise(w, x, y, 100);
}
