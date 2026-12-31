import { clamp, datan2 } from '../core/dmath';
import { IS_SOLID, M } from '../core/materials';
import type { IWorld, PlayerEnt, PropEnt, PropType } from '../core/types';
import { rollOffers } from '../data/blessings';
import { envDmg, envHp, explode, healPlayer, hurtEnemy, hurtPlayer, noStatus, type Hit } from './combat';
import { bottom, left, moveBody, overlap, right } from './physics';
import { dropGrains, dropPickup, dropXp, recompute } from './pickups';
import { makeRope } from './ropes';

interface PropDef { w: number; h: number; hp: number; /** immovable, no physics */ fixed?: boolean; /** can be shot/broken */ solid?: boolean; use?: boolean }
export const PROPS: Record<PropType, PropDef> = {
  barrel_oil: { w: 10, h: 12, hp: 14, solid: true }, barrel_powder: { w: 10, h: 12, hp: 14, solid: true }, barrel_acid: { w: 10, h: 12, hp: 14, solid: true },
  crate: { w: 12, h: 12, hp: 12, solid: true }, lantern: { w: 6, h: 8, hp: 1, solid: true }, chandelier: { w: 26, h: 10, hp: 20, solid: true },
  chest: { w: 14, h: 10, hp: 1, use: true }, dummy: { w: 10, h: 18, hp: 1e6, solid: true },
  shrine_hp: { w: 16, h: 24, hp: 1, fixed: true, use: true }, shrine_chrono: { w: 16, h: 24, hp: 1, fixed: true, use: true },
  exit: { w: 22, h: 30, hp: 1, fixed: true, use: true }, shop: { w: 30, h: 30, hp: 1, fixed: true, use: true }, forge: { w: 28, h: 26, hp: 1, fixed: true, use: true },
  gate: { w: 34, h: 40, hp: 1, fixed: true, use: true }, net: { w: 20, h: 28, hp: 1, fixed: true, use: true },
  crystal: { w: 10, h: 14, hp: 10, solid: true }, boulder: { w: 16, h: 16, hp: 160, solid: true },
};
export const targetable = (p: PropEnt): boolean => p.hp > 0 && PROPS[p.type].solid === true;

/** With rope > 0, (x,y) is the anchor and the prop hangs `rope` units below it. */
export function makeProp(w: IWorld, type: PropType, x: number, y: number, rope: number, data: number): PropEnt {
  const d = PROPS[type];
  const p: PropEnt = { id: w.newId(), type, x, y: y + rope, px: x, py: y + rope, vx: 0, vy: 0, w: d.w, h: d.h, face: 1, ground: false, wall: 0, liquid: 0, drop: 0,
    hp: d.hp, st: noStatus(), used: false, rope: 0, rot: 0, vr: 0, data };
  w.s.props.push(p);
  if (rope > 0) p.rope = makeRope(w, x, y, rope, p.id).id;
  return p;
}
export function damageProp(w: IWorld, p: PropEnt, h: Hit): void {
  if (p.hp <= 0 || !PROPS[p.type].solid) return;
  if (!(h.dmg > 0) && h.el === 'phys') return;
  w.emit({ t: 'hit', x: p.x, y: p.y, n: h.dmg, crit: !!h.crit, s: 'prop', id: p.id, el: h.el, ang: datan2(h.ky, h.kx) });
  if (p.type === 'dummy') { p.vr = clamp(p.vr + h.kx * 0.05, -0.4, 0.4); if (h.el === 'fire') p.st.burn = 60; if (h.el === 'frost') p.st.slow = 60; return; }
  const light = p.type === 'boulder' ? 0.35 : 0.8;
  if (p.rope === 0) { p.vx = clamp(p.vx + h.kx * light, -5, 5); p.vy = clamp(p.vy + h.ky * light, -5, 5); p.ground = false; }
  else { const r = w.s.ropes.find((q) => q.id === p.rope); if (r) { const n = r.pts.length; r.pts[n - 2] -= clamp(h.kx, -4, 4); r.pts[n - 1] -= clamp(h.ky, -3, 3); } }
  if (h.el === 'fire' && p.type !== 'boulder' && p.type !== 'crystal') p.st.burn = 90;
  p.hp -= h.dmg;
  if (p.hp <= 0) breakProp(w, p, h);
}
export function breakProp(w: IWorld, p: PropEnt, h: Hit): void {
  p.hp = 0; const { x, y } = p, g = w.grid, r = w.rng;
  const ev = (mat: number, shake: number): void => w.emit({ t: 'break', x, y, s: p.type, id: p.id, mat, shake, ang: datan2(h.ky, h.kx) });
  if (p.rope) { const o = w.s.ropes.find((q) => q.id === p.rope); if (o) { o.prop = 0; o.cut = true; } p.rope = 0; }
  switch (p.type) {
    case 'barrel_oil': {
      ev(M.OIL, 0.1); const hot = h.el === 'fire' || p.st.burn > 0;
      g.fill(x, y, 10, M.OIL, 0.85);
      for (const e of w.s.enemies) if (Math.abs(e.x - x) < 22 && Math.abs(e.y - y) < 22) e.st.oiled = 360;
      for (const q of w.s.players) if (Math.abs(q.x - x) < 18 && Math.abs(q.y - y) < 20) q.st.oiled = 200;
      if (hot) { g.ignite(x, y, 7); explode(w, x, y, 20, 20, 12, 'fire', 2, h.src); }
      break;
    }
    case 'barrel_powder': ev(M.WOOD, 0.2); g.fill(x, y, 6, M.GUNPOWDER, 0.25); explode(w, x, y, 36, 80, 42, 'fire', 2, h.src); break;
    case 'barrel_acid': ev(M.ACID, 0.1); g.fill(x, y, 10, M.ACID, 0.85); break;
    case 'crate':
      ev(M.WOOD, 0.05); dropGrains(w, x, y, r.int(2, 6) + w.s.floor, 5);
      if (r.chance(0.08)) dropPickup(w, 'heart', x, y, 1); else if (r.chance(0.04)) dropPickup(w, 'flask', x, y, 1);
      if (p.st.burn > 0) g.fill(x, y, 5, M.FIRE, 0.4);
      break;
    case 'lantern': case 'chandelier': {
      const big = p.type === 'chandelier';
      ev(big ? M.METAL : M.GLASS, big ? 0.3 : 0.08);
      g.fill(x, y + 2, big ? 7 : 4, M.OIL, 0.35); g.ignite(x, y, big ? 12 : 8); g.fill(x, y, big ? 9 : 5, M.FIRE, 0.45);
      w.emit({ t: 'ignite', x, y, n: big ? 14 : 8 });
      if (big) for (const e of w.s.enemies) if (e.hp > 0 && Math.abs(e.x - x) < 20 + e.w / 2 && Math.abs(e.y - y) < 16 + e.h / 2) hurtEnemy(w, e, { dmg: 10 * envHp(w), kx: 0, ky: -1, el: 'fire', team: 2 });
      break;
    }
    case 'crystal': ev(M.CRYSTAL, 0.06); dropPickup(w, 'chrono', x, y, 60); break;
    case 'boulder': ev(M.STONE, 0.3); g.fill(x, y, 7, M.SAND, 0.4); break;
    default: ev(M.WOOD, 0.05);
  }
}
/** crushing / falling-on-heads damage */
function slam(w: IWorld, p: PropEnt, dmg: number): boolean {
  let any = false; const k = p.vx * 1.2;
  for (const e of w.s.enemies) if (e.hp > 0 && overlap(p, e)) { hurtEnemy(w, e, { dmg: dmg * envHp(w), kx: k, ky: -1.5, el: 'phys', team: 2, hitstop: 3 }); any = true; }
  for (const q of w.s.players) if (q.hp > 0 && q.invuln <= 0 && overlap(p, q)) { hurtPlayer(w, q, { dmg: dmg * 0.45 * envDmg(w), kx: k, ky: -2, el: 'phys', team: 2 }); any = true; }
  return any;
}
export function stepProps(w: IWorld): void {
  const s = w.s, g = w.grid; let gone = false;
  for (let i = 0, c = s.props.length; i < c; i++) {
    const p = s.props[i], d = PROPS[p.type];
    if (p.hp <= 0) { gone = true; continue; }
    if (d.fixed) continue;
    if (p.type === 'dummy') { p.hp = d.hp; p.vr -= p.rot * 0.12; p.vr *= 0.9; p.rot = clamp(p.rot + p.vr, -0.9, 0.9); }
    if (p.rope !== 0) {
      const r = s.ropes.find((q) => q.id === p.rope);
      if (!r || r.cut) { p.rope = 0; p.data = Math.max(1, p.data); }
      else {
        const n = r.pts.length, x = r.pts[n - 4], y = r.pts[n - 3];
        p.x = x; p.y = y + p.h / 2; p.vx = x - r.pts[n - 2]; p.vy = y - r.pts[n - 1];
        p.rot = clamp((r.pts[n - 8] - x) / r.seg, -1, 1) * -0.9;
      }
    }
    const rest = p.ground && Math.abs(p.vx) < 0.03 && Math.abs(p.vy) < 0.03, phase = s.tick + p.id;
    if (p.rope === 0 && (!rest || phase % 8 === 0)) {
      const ball = p.type === 'boulder', vy0 = p.vy;
      p.vy = Math.min(6.5, p.vy + (p.liquid ? 0.1 : 0.26));
      if (p.liquid) { p.vx *= 0.93; if (p.type.startsWith('barrel') || p.type === 'crate') p.vy = Math.max(-1, p.vy - 0.22); else p.vy = Math.min(p.vy, 1.5); }
      if (vy0 > 2.4 && (p.type === 'boulder' || p.data === 1) && slam(w, p, p.type === 'boulder' ? 40 : p.type === 'chandelier' ? 34 : 8) && !ball) p.data = 2;
      if (ball && p.ground) {
        const sl = slope(w, p); p.vx = clamp(p.vx + sl * 0.09, -4.5, 4.5); if (sl === 0) p.vx *= 0.985;
        if (Math.abs(p.vx) > 1.3 && phase % 10 === 0) slam(w, p, 14 * Math.abs(p.vx));
      } else if (p.ground) p.vx *= p.type === 'dummy' ? 0.6 : 0.82;
      if (Math.abs(p.vx) < 0.02) p.vx = 0;
      const m = moveBody(w, p, { step: ball ? 3 : 2, bounce: ball ? 0.2 : 0 });
      if (ball) p.rot += p.vx / (p.w / 2); else if (p.type !== 'dummy' && p.data === 0) p.rot *= 0.8;
      if (m.impact > 3 && ball) w.emit({ t: 'land', x: p.x, y: p.y + p.h / 2, n: m.impact, s: 'boulder', shake: Math.min(0.35, m.impact * 0.06) });
      const brittle = p.type !== 'boulder' && p.type !== 'dummy' && p.type !== 'chest';
      if ((p.data >= 1 && (p.type === 'lantern' || p.type === 'chandelier') && (p.ground || m.hitX || p.liquid)) || (brittle && m.impact > 4.2)) {
        breakProp(w, p, { dmg: 0, kx: 0, ky: 1, el: 'phys', team: 2 }); gone = true; continue;
      }
    }
    if (phase % 6 === 0 && d.solid && p.type !== 'boulder' && p.type !== 'crystal') {
      const x0 = left(p) - 1, x1 = right(p) + 1, y0 = Math.floor(p.y - p.h / 2), y1 = bottom(p) + 1; let hot = 0, wet = 0;
      for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) { const m = g.get(x, y); if (m === M.FIRE || m === M.LAVA) hot++; else if (m === M.WATER) wet++; }
      if (wet > 3) p.st.burn = 0; else if (hot > 0 && p.type !== 'lantern') p.st.burn = Math.max(p.st.burn, 60);
      if (p.st.slow > 0) p.st.slow -= 6;
      if (p.st.burn > 0) {
        p.st.burn -= 6;
        if (p.type !== 'dummy') { p.hp -= 1.6; if (w.rng.chance(0.4)) g.fill(p.x + w.rng.range(-5, 5), p.y - p.h / 2 - 1, 1, M.FIRE, 1); if (p.hp <= 0) { breakProp(w, p, { dmg: 0, kx: 0, ky: -1, el: 'fire', team: 2 }); gone = true; } }
      }
    }
  }
  if (gone) s.props = s.props.filter((p) => p.hp > 0);
}
function slope(w: IWorld, p: PropEnt): number {
  const y = bottom(p) + 1, probe = (x: number): number => { for (let k = -5; k <= 6; k++) if (IS_SOLID[w.grid.get(x, y + k)]) return k; return 7; };
  const a = probe(p.x - 6), b = probe(p.x + 6); return a === b ? 0 : clamp((b - a) / 4, -1, 1);
}

// ───────────────────────── interaction ─────────────────────────
export function findInteract(w: IWorld, p: PlayerEnt): PropEnt | null {
  let best: PropEnt | null = null, bd = 1e9;
  if (p.hp <= 0) return null;
  for (const o of w.s.props) {
    const d = PROPS[o.type];
    if (!d.use || (o.used && o.type !== 'exit') || (o.type === 'exit' && !w.s.exitOpen)) continue;
    const dx = Math.abs(o.x - p.x), dy = Math.abs(o.y - p.y);
    if (dx > o.w / 2 + 12 || dy > o.h / 2 + 14) continue;
    if (dx + dy < bd) { bd = dx + dy; best = o; }
  }
  return best;
}
/** Runs the prop's effect. Returns true when the exit was taken. */
export function interact(w: IWorld, p: PlayerEnt): boolean {
  const o = findInteract(w, p), s = w.s; if (!o) return false;
  w.emit({ t: 'interact', x: o.x, y: o.y, s: o.type, who: p.idx, id: o.id });
  switch (o.type) {
    case 'chest': {
      o.used = true; const rich = o.data >= 1 ? 2.5 : 1;
      w.emit({ t: 'chest', x: o.x, y: o.y, who: p.idx, id: o.id, n: rich, shake: 0.1 });
      dropGrains(w, o.x, o.y - 6, Math.round((26 + 7 * s.floor) * rich * (1 + 0.8 * s.loop)), 9);
      dropXp(w, o.x, o.y - 6, (8 + 3 * s.floor) * rich * (1 + 0.5 * s.loop));
      if (w.rng.chance(0.35 * rich)) dropPickup(w, 'heart', o.x, o.y - 6, 1);
      if (w.rng.chance(0.25 * rich)) dropPickup(w, 'flask', o.x, o.y - 6, 1);
      if (w.rng.chance(0.14 * rich)) {
        const b = rollOffers(w.rng, p.blessings, s.floor, 1)[0];
        if (b) { p.blessings = [...p.blessings, b]; recompute(p); w.emit({ t: 'blessing', x: o.x, y: o.y, s: b, who: p.idx }); }
      }
      return false;
    }
    case 'shrine_hp': o.used = true; healPlayer(w, p, p.stats.maxHp * 0.5); p.flasks = p.stats.flaskMax; return false;
    case 'shrine_chrono': o.used = true; p.chrono = p.stats.chronoMax; p.rerolls++; w.emit({ t: 'pickup', x: o.x, y: o.y, s: 'chrono', n: p.chrono, who: p.idx }); return false;
    case 'exit': return true;
    default: return false;
  }
}
