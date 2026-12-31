import { dist } from '../core/dmath';
import { IS_GAS, M } from '../core/materials';
import type { IWorld, PickupEnt, PlayerEnt } from '../core/types';
import { addXp, computeStats } from '../data/progression';
import { healPlayer } from './combat';
import { moveBody } from './physics';

export function dropPickup(w: IWorld, type: PickupEnt['type'], x: number, y: number, value: number): void {
  const r = w.rng;
  w.s.pickups.push({ id: w.newId(), type, value, ttl: 60 * 45, x, y, px: x, py: y, vx: r.range(-1.2, 1.2), vy: r.range(-2.6, -1), w: 4, h: 4, face: 1, ground: false, wall: 0, liquid: 0, drop: 0 });
}
/** Grains fall out as real GRAIN cells; what does not fit becomes a coin purse pickup. */
export function dropGrains(w: IWorld, x: number, y: number, n: number, rad: number): void {
  const g = w.grid, r = w.rng, cells = Math.min(n, 260); let left = n;
  for (let i = 0; i < cells; i++) {
    const cx = Math.floor(x + r.range(-rad, rad)), cy = Math.floor(y - r.range(-0.4, 1) * rad), m = g.get(cx, cy);
    if (m === M.AIR || IS_GAS[m]) { g.set(cx, cy, M.GRAIN); left--; }
  }
  if (left > 0) { const k = left > 60 ? 4 : 1; for (let i = 0; i < k; i++) dropPickup(w, 'grain', x, y, i === 0 ? left - Math.floor(left / k) * (k - 1) : Math.floor(left / k)); }
}
export function dropXp(w: IWorld, x: number, y: number, xp: number): void {
  const v = Math.round(xp); if (v <= 0) return;
  const p = w.s.pickups; let n = Math.min(v, v > 100 ? 12 : v > 14 ? 4 : v > 5 ? 2 : 1);
  if (p.length > 90) { for (const o of p) if (o.type === 'xp') { o.value += v; return; } n = 1; }
  const each = Math.floor(v / n);
  for (let i = 0; i < n; i++) dropPickup(w, 'xp', x, y, i === 0 ? v - each * (n - 1) : each);
}
export function recompute(p: PlayerEnt): void {
  p.stats = computeStats(p.loadout, p.level, p.blessings);
  p.hp = Math.min(p.hp, p.stats.maxHp); p.chrono = Math.min(p.chrono, p.stats.chronoMax); p.flasks = Math.min(p.flasks, p.stats.flaskMax);
}
export function gainXp(w: IWorld, p: PlayerEnt, n: number): void {
  const before = p.level, r = addXp(p.level, p.xp, Math.max(1, Math.round(n * p.stats.xpMul)));
  p.level = r.level; p.xp = r.xp;
  if (p.level > before) {
    const mh = p.stats.maxHp; recompute(p);
    if (p.hp > 0) p.hp = Math.min(p.stats.maxHp, p.hp + (p.stats.maxHp - mh) + p.stats.maxHp * 0.3);
    w.emit({ t: 'levelup', x: p.x, y: p.y, n: p.level, who: p.idx, shake: 0.15 });
  }
}
export function gainGrains(w: IWorld, p: PlayerEnt, n: number, x: number, y: number): void {
  const v = Math.floor(n * p.stats.grainMul + w.rng.next()); if (v <= 0) return;
  p.grains += v; w.emit({ t: 'pickup', x, y, x2: p.x, y2: p.y, n: v, s: 'grain', who: p.idx });
}
/** sucks GRAIN cells around the player into the purse */
export function vacuum(w: IWorld, p: PlayerEnt): void {
  const r = p.stats.magnet, every = r > 60 ? 4 : 2;
  if ((w.s.tick + p.idx) % every !== 0) return;
  // inner circle first so nearby grains go before distant ones
  let n = w.grid.take(p.x, p.y, Math.min(r, 14), M.GRAIN, 4 * every);
  if (n < 4 * every) n += w.grid.take(p.x, p.y, r, M.GRAIN, 3 * every);
  if (n > 0) gainGrains(w, p, n, p.x, p.y);
}
export function stepPickups(w: IWorld): void {
  const s = w.s; let gone = false;
  for (const o of s.pickups) {
    o.ttl--; if (o.ttl <= 0) { gone = true; continue; }
    let best: PlayerEnt | null = null, bd = 1e9;
    for (const p of s.players) if (p.hp > 0) { const d = dist(o.x, o.y, p.x, p.y); if (d < bd) { bd = d; best = p; } }
    const age = 60 * 45 - o.ttl, reach = best ? (o.type === 'xp' ? 70 + best.stats.magnet : best.stats.magnet + 8) : 0;
    const want = best !== null && (o.type !== 'heart' || best.hp < best.stats.maxHp) && (o.type !== 'flask' || best.flasks < best.stats.flaskMax);
    if (best && want && age > 18 && bd < reach) {
      const k = Math.min(5.5, 1.5 + (reach - bd) * 0.06) / Math.max(bd, 1);
      o.vx += ((best.x - o.x) * k - o.vx) * 0.25; o.vy += ((best.y - o.y) * k - o.vy) * 0.25; o.x += o.vx; o.y += o.vy;
      if (bd < 11) { o.ttl = 0; gone = true; collect(w, best, o); }
      continue;
    }
    o.vy = Math.min(3.5, o.vy + 0.15) * (o.liquid ? 0.85 : 1);
    moveBody(w, o, { step: 2, bounce: 0.35 });
    if (o.ground) o.vx *= 0.8;
  }
  if (gone) s.pickups = s.pickups.filter((o) => o.ttl > 0);
}
function collect(w: IWorld, p: PlayerEnt, o: PickupEnt): void {
  if (o.type === 'grain') { gainGrains(w, p, o.value, o.x, o.y); return; }
  w.emit({ t: 'pickup', x: o.x, y: o.y, n: o.value, s: o.type, who: p.idx });
  if (o.type === 'xp') { for (const q of w.s.players) gainXp(w, q, o.value); }
  else if (o.type === 'heart') healPlayer(w, p, p.stats.maxHp * 0.15);
  else if (o.type === 'flask') p.flasks = Math.min(p.stats.flaskMax, p.flasks + 1);
  else p.chrono = Math.min(p.stats.chronoMax, p.chrono + 60);
}
