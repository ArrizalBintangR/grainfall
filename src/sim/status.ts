import { WORLD_H, WORLD_W } from '../core/constants';
import { M } from '../core/materials';
import type { Body, EnemyEnt, IWorld, PlayerEnt } from '../core/types';
import { envDmg, envHp, enemyImmune, hurtEnemy, hurtPlayer } from './combat';
import { bottom, left, right, top } from './physics';

/** what the body touches, sampled over its hitbox plus the row under its feet */
const c = { fire: 0, lava: 0, water: 0, acid: 0, oil: 0, gas: 0, charge: 0, area: 1 };
function contact(w: IWorld, b: Body): void {
  c.fire = c.lava = c.water = c.acid = c.oil = c.gas = c.charge = 0;
  const x0 = Math.max(0, left(b)), x1 = Math.min(WORLD_W - 1, right(b)), y0 = Math.max(0, top(b)), y1 = Math.min(WORLD_H - 1, bottom(b) + 1);
  const m = w.grid.mat, a = w.grid.aux; c.area = Math.max(1, (x1 - x0 + 1) * (y1 - y0 + 1));
  for (let y = y0; y <= y1; y++) for (let i = y * WORLD_W + x0, e = y * WORLD_W + x1; i <= e; i++) {
    switch (m[i]) {
      case M.AIR: break;
      case M.FIRE: c.fire++; break;
      case M.LAVA: c.lava++; break;
      case M.ACID: c.acid++; break;
      case M.OIL: c.oil++; break;
      case M.GAS: c.gas++; break;
      case M.WATER: c.water++; if (a[i] > 8) c.charge++; break;
      case M.ICHOR: case M.METAL: if (a[i] > 8) c.charge++; break;
    }
  }
}
function decay(st: PlayerEnt['st']): void {
  if (st.burn > 0) st.burn--; if (st.wet > 0) st.wet--; if (st.oiled > 0) st.oiled--; if (st.shock > 0) st.shock--;
  if (st.slow > 0) st.slow--; if (st.acid > 0) st.acid--;
  if (st.frozen > 0 && --st.frozen === 0) st.slow = 40;
}
export function playerStatus(w: IWorld, p: PlayerEnt): void {
  const st = p.st, t = w.s.tick + p.idx * 7, im = p.stats.immune, k = envDmg(w);
  decay(st);
  const fire = !im.includes('fire'), acid = !im.includes('acid'), dashing = p.dashT > 0;
  if ((t & 1) === 0) {
    contact(w, p);
    if (c.water * 5 > c.area) { if (st.burn > 0) w.emit({ t: 'splash', x: p.x, y: p.y, n: 2, mat: M.STEAM }); st.wet = 120; st.burn = 0; st.oiled = 0; }
    if (c.oil > 6 && st.wet <= 0) st.oiled = 180;
    if (fire && !dashing) {
      if (c.fire >= 3 && st.wet <= 0) { if (st.burn <= 0) w.emit({ t: 'ignite', x: p.x, y: p.y, n: 6, who: p.idx }); st.burn = Math.max(st.burn, st.oiled > 0 ? 150 : 60); st.oiled = 0; }
      if (c.lava >= 3) { st.burn = 100; if (p.invuln <= 0) { hurtPlayer(w, p, { dmg: 16 * k, kx: p.vx * -0.5, ky: -3.6, el: 'fire', team: 2 }); if (p.hp <= 0) return; } }
    }
    if (acid && c.acid >= 3) st.acid = 50;
    if (c.charge >= 2 && !dashing && p.invuln <= 0 && !im.includes('shock')) {
      w.emit({ t: 'zap', x: p.x, y: p.y + 6, x2: p.x, y2: p.y - 6, n: 12 });
      hurtPlayer(w, p, { dmg: 8 * k, kx: -p.face * 0.8, ky: -1.4, el: 'shock', team: 2 }); if (p.hp <= 0) return;
    }
    if (c.gas * 3 > c.area && t % 30 === 0) hurtPlayer(w, p, { dmg: 1.5 * k, kx: 0, ky: 0, el: 'acid', team: 2, proc: true });
  }
  if (st.burn > 0 && fire && t % 20 === 0) hurtPlayer(w, p, { dmg: 2.5 * k, kx: 0, ky: 0, el: 'fire', team: 2, proc: true });
  if (st.acid > 0 && acid && t % 15 === 0) hurtPlayer(w, p, { dmg: 2.5 * k, kx: 0, ky: 0, el: 'acid', team: 2, proc: true });
}
export function enemyStatus(w: IWorld, e: EnemyEnt): void {
  const st = e.st, t = w.s.tick + e.id * 5, g = w.grid;
  decay(st);
  if (e.flash > 0) e.flash--; if (e.invuln > 0) e.invuln--;
  const hot = !enemyImmune(e, 'fire'), k = envHp(w), dot = (n: number, frac: number, el: 'fire' | 'acid'): void => {
    hurtEnemy(w, e, { dmg: n * k + e.maxHp * (e.boss ? frac * 0.12 : frac), kx: 0, ky: 0, el, team: 2, proc: true }); };
  if ((t & 3) === 0) {
    contact(w, e);
    if (c.water * 5 > c.area && e.type !== 'boss_worm') { st.wet = 150; st.burn = 0; if (st.oiled > 0 && w.rng.chance(0.1)) st.oiled = 0; }
    if (c.oil > 5) st.oiled = 360;
    if (hot) {
      if (c.fire >= 2 && st.wet <= 0 && !e.boss) { if (st.burn <= 0) w.emit({ t: 'ignite', x: e.x, y: e.y, n: 6, id: e.id }); st.burn = Math.max(st.burn, st.oiled > 0 ? 260 : 100); st.oiled = 0; if (st.frozen > 0) st.frozen = 1; }
      if (c.lava >= 3 && !e.boss) { st.burn = 160; if (t % 12 === 0) dot(9, 0.05, 'fire'); if (e.hp <= 0) return; }
    }
    if (c.acid >= 3 && !enemyImmune(e, 'acid')) st.acid = 90;
    if (c.charge >= 2 && st.shock <= 0 && !enemyImmune(e, 'shock') && !e.boss) {
      st.shock = 30; w.emit({ t: 'zap', x: e.x, y: e.y + e.h / 2, x2: e.x, y2: e.y - e.h / 2, n: e.h });
      hurtEnemy(w, e, { dmg: 9 * k + e.maxHp * 0.04, kx: 0, ky: -1, el: 'shock', team: 2, proc: true }); if (e.hp <= 0) return;
    }
  }
  if (st.burn > 0 && hot && t % 15 === 0) { dot(1.6, 0.02, 'fire'); if (e.hp <= 0) return; if (w.rng.chance(0.12)) g.fill(e.x, e.y, 2, M.FIRE, 0.3); }
  if (st.acid > 0 && t % 15 === 0 && !enemyImmune(e, 'acid')) { dot(1.4, 0.012, 'acid'); if (e.hp <= 0) return; }
  // elite auras
  if (e.elite === 1 && t % 14 === 0 && e.liquid !== M.WATER) g.fill(e.x, e.y + e.h / 2 - 2, 3, M.FIRE, 0.35);
  if (e.elite === 3 && t % 20 === 0) {
    g.freeze(e.x, e.y + e.h / 2, 9);
    for (const p of w.s.players) if (p.hp > 0 && Math.abs(p.x - e.x) < 34 && Math.abs(p.y - e.y) < 34 && !p.stats.immune.includes('frost')) p.st.slow = Math.max(p.st.slow, 30);
  }
}
