import { angDiff, clamp, datan2, dcos, dist, dsin } from '../core/dmath';
import { M } from '../core/materials';
import type { EnemyEnt, IWorld, PlayerEnt, ProjEnt } from '../core/types';
import { hasFlag, hurtEnemy, hurtPlayer, explode, segEnemy } from './combat';
import { segBox } from './physics';
import { damageProp, targetable } from './props';
import { cutRopesSeg } from './ropes';

const ownerOf = (w: IWorld, p: ProjEnt): PlayerEnt | null => (p.team === 0 ? w.s.players[p.owner] ?? null : null);
const crits = (w: IWorld, p: ProjEnt): boolean => p.critP > 0 && w.rng.chance(p.critP);

function boom(w: IWorld, p: ProjEnt): void {
  const o = ownerOf(w, p), k = o ? o.stats.explodeMul : 1, c = crits(w, p);
  explode(w, p.x, p.y, Math.min(120, p.spec.explodeR * k), p.spec.explodePower * (o ? Math.min(2, o.stats.digMul) : 1), p.dmg * (c && o ? o.stats.critMul : 1), p.element, p.team,
    o ?? w.s.enemies.find((e) => e.id === p.owner) ?? null, Math.min(2, p.knock / 2.5), c);
}
function impact(w: IWorld, p: ProjEnt, nx: number, ny: number, mat: number): void {
  const s = p.spec, g = w.grid, o = ownerOf(w, p);
  if (s.dig > 0 && s.explodeR <= 0) g.carve(p.x, p.y, s.r + 2, s.dig * (o ? o.stats.digMul : 1), p.element === 'fire');
  if (p.element === 'fire') g.ignite(p.x, p.y, s.r + 3); else if (p.element === 'shock') g.zap(p.x, p.y, s.r + 3, 300);
  else if (p.element === 'frost') g.freeze(p.x, p.y, s.r + 3);
  if (s.explodeR > 0) boom(w, p);
  if (s.dropMat && s.dropN > 0) {
    const r = Math.sqrt(s.dropN / 3) + 0.5; let left = s.dropN;
    for (let k = 0; k < 3 && left > 0; k++) left -= g.fill(p.x + nx * (r + k * 3), p.y + ny * (r + k * 3), r + k, s.dropMat, Math.min(1, left / (r * r * 2.6)));
    w.emit({ t: 'splash', x: p.x, y: p.y, n: s.dropN, mat: s.dropMat });
  }
  if (p.dmg > 0) w.emit({ t: 'impact', x: p.x, y: p.y, mat, el: p.element, n: p.dmg, ang: datan2(p.vy, p.vx), color: s.color, s: s.sprite });
}
function hitEnemy(w: IWorld, p: ProjEnt, e: EnemyEnt): void {
  const o = ownerOf(w, p), c = crits(w, p), v = Math.max(0.5, Math.sqrt(p.vx * p.vx + p.vy * p.vy));
  hurtEnemy(w, e, { dmg: p.dmg * (c && o ? o.stats.critMul : 1), kx: p.vx / v * p.knock, ky: p.vy / v * p.knock - 0.3, el: p.element, team: 0, src: o, crit: c, hitstop: p.hs ?? 0 });
}
interface Cand { t: number; k: 0 | 1 | 2; i: number }
const cands: Cand[] = [];
export function stepProjs(w: IWorld): void {
  const s = w.s, g = w.grid; let gone = false;
  for (let i = 0, cnt = s.projs.length; i < cnt; i++) {
    const p = s.projs[i], sp = p.spec, bore = sp.dig > 0 && sp.pierce >= 50;
    if (p.ttl <= 0) { gone = true; continue; }
    p.ttl--;
    if (p.ttl <= 0) { gone = true; if (sp.explodeR > 0) boom(w, p); if (sp.dropMat && sp.dropN) g.fill(p.x, p.y, Math.sqrt(sp.dropN / 3), sp.dropMat, 0.7); continue; }
    if (sp.homing > 0) steer(w, p);
    p.vy += sp.grav;
    if (sp.sprite === 'orb' && sp.explodeR > 0 && p.team === 0) for (const e of s.enemies) { // gravity wells drag everything in
      if (e.boss || e.hp <= 0) continue; const d = dist(p.x, p.y, e.x, e.y); if (d > sp.explodeR * 1.6 || d < 4) continue;
      e.vx += (p.x - e.x) / d * 0.3; e.vy += (p.y - e.y) / d * 0.35;
    }
    const here = g.get(p.x, p.y);
    if (here === M.WATER) {
      if (p.element === 'fire' && sp.explodeR <= 0) { g.fill(p.x, p.y - 2, 3, M.STEAM, 0.6); g.take(p.x, p.y, 1, M.WATER, 2); w.emit({ t: 'splash', x: p.x, y: p.y, n: 3, mat: M.STEAM }); p.ttl = 0; gone = true; continue; }
      if (p.element === 'shock' && p.dmg > 0) { g.zap(p.x, p.y, 3, 500); w.emit({ t: 'zap', x: p.x, y: p.y, x2: p.x, y2: p.y + 4, n: 20 }); }
      if (p.element === 'frost' && p.dmg > 0) { g.freeze(p.x, p.y, sp.r + 3); p.ttl = 0; gone = true; continue; }
      p.vx *= 0.97; p.vy *= 0.97;
    }
    if (bore) {
      const o = ownerOf(w, p), pow = sp.dig * (o ? o.stats.digMul : 1);
      const c = g.carve(p.x + p.vx, p.y + p.vy, sp.r, pow, false);
      if (c.n > 20 && p.ttl % 6 === 0) w.emit({ t: 'dig', x: p.x, y: p.y, n: c.n, mat: c.mat });
    }
    let rem = Math.sqrt(p.vx * p.vx + p.vy * p.vy); p.rot = sp.sprite === 'disc' || sp.bounce > 1 ? p.rot + 0.3 : datan2(p.vy, p.vx);
    for (let b = 0; b < 4 && rem > 0.01 && p.ttl > 0; b++) {
      const v = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || 1, ux = p.vx / v, uy = p.vy / v;
      const rc = g.raycast(p.x, p.y, ux, uy, rem), dl = Math.max(0, rc.t), dx = ux * dl, dy = uy * dl;
      if (p.dmg > 0) {
        cands.length = 0;
        if (p.team === 0) { for (let k = 0; k < s.enemies.length; k++) { const e = s.enemies[k]; if (e.hp <= 0 || p.hit.includes(e.id)) continue; const t = segEnemy(e, p.x, p.y, dx, dy, sp.r); if (t >= 0) cands.push({ t, k: 0, i: k }); } }
        else for (let k = 0; k < s.players.length; k++) { const e = s.players[k]; if (e.hp <= 0 || p.hit.includes(e.id)) continue; const t = segBox(p.x, p.y, dx, dy, e.x, e.y, e.w - 2, e.h - 2, sp.r * 0.7); if (t >= 0) cands.push({ t, k: 1, i: k }); }
        for (let k = 0; k < s.props.length; k++) { const e = s.props[k]; if (!targetable(e) || p.hit.includes(e.id)) continue; const t = segBox(p.x, p.y, dx, dy, e.x, e.y, e.w, e.h, sp.r * 0.5); if (t >= 0) cands.push({ t, k: 2, i: k }); }
        if (cands.length > 1) cands.sort((a, z) => a.t - z.t || a.k - z.k || a.i - z.i);
        const list = cands.length ? cands.slice() : null; // damage may recurse into other projectile code
        if (list) for (const c of list) {
          const x = p.x + dx * c.t, y = p.y + dy * c.t, single = sp.explodeR > 0 && sp.pierce < 50;
          if (c.k === 1) { // players may dodge through
            const q = s.players[c.i]; if (q.invuln > 0) continue;
            p.hit.push(q.id);
            if (!single) hurtPlayer(w, q, { dmg: p.dmg, kx: ux * p.knock, ky: uy * p.knock - 1, el: p.element, team: 1, src: s.enemies.find((e) => e.id === p.owner) ?? null });
          } else if (c.k === 0) { const e = s.enemies[c.i]; if (!e || e.hp <= 0) continue; p.hit.push(e.id); if (!single) hitEnemy(w, p, e); }
          else { const o = s.props[c.i]; if (!o || o.hp <= 0) continue; p.hit.push(o.id); if (!single) damageProp(w, o, { dmg: p.dmg, kx: ux * p.knock, ky: uy * p.knock, el: p.element, team: p.team, src: ownerOf(w, p) }); }
          if (single) { const ox = p.x, oy = p.y; p.x = x; p.y = y; boom(w, p); if (p.pierce > 0) { p.x = ox; p.y = oy; } }
          if (p.pierce-- <= 0) { p.x = x; p.y = y; if (!single) impact(w, p, -ux, -uy, 0); else dropOnly(w, p); p.ttl = 0; gone = true; break; }
        }
        if (p.ttl > 0 && s.ropes.length) cutRopesSeg(w, p.x, p.y, dx, dy, 1.6 + Math.min(6, sp.r * 0.5));
        if (p.ttl <= 0) break;
      }
      p.x += dx; p.y += dy; rem -= dl;
      if (!rc.hit) break;
      if (bore && g.get(p.x + ux, p.y + uy) !== M.BEDROCK && !g.solid(p.x + ux, p.y + uy)) { rem -= 1; continue; }
      if (p.bounce > 0 && dl + 1 > 0 && !(rc.t === 0 && b > 0)) {
        p.bounce--; const d = p.vx * rc.nx + p.vy * rc.ny, e = sp.grav > 0 ? 0.62 : 1;
        p.vx = (p.vx - 2 * d * rc.nx) * (rc.nx ? e : sp.grav > 0 ? 0.85 : 1); p.vy = (p.vy - 2 * d * rc.ny) * (rc.ny ? e : 1);
        p.x += rc.nx * 0.05; p.y += rc.ny * 0.05; rem *= 0.8;
        const o = ownerOf(w, p); if (o && hasFlag(o, 'ricochet')) p.dmg *= 1.25;
        if (sp.pierce < 50) p.hit.length = 0;
        w.emit({ t: 'impact', x: p.x, y: p.y, mat: rc.mat, el: p.element, n: 0, ang: datan2(p.vy, p.vx), color: sp.color, s: 'bounce' });
        continue;
      }
      impact(w, p, rc.nx, rc.ny, rc.mat); p.ttl = 0; gone = true;
    }
    if (p.ttl > 0 && sp.trailMat && (p.ttl & 1) === 0) { const m = g.get(p.x - p.vx, p.y - p.vy); if (m === M.AIR) g.set(p.x - p.vx, p.y - p.vy, sp.trailMat); }
    if (p.x < -8 || p.y < -8 || p.x > 1032 || p.y > 648) { p.ttl = 0; gone = true; }
  }
  if (gone) s.projs = s.projs.filter((p) => p.ttl > 0);
}
function dropOnly(w: IWorld, p: ProjEnt): void {
  if (p.spec.dropMat && p.spec.dropN) w.grid.fill(p.x, p.y, Math.sqrt(p.spec.dropN / 3), p.spec.dropMat, 0.8);
}
function steer(w: IWorld, p: ProjEnt): void {
  let bx = 0, by = 0, bd = 170;
  if (p.team === 0) for (const e of w.s.enemies) { if (e.hp <= 0 || p.hit.includes(e.id)) continue; const d = dist(p.x, p.y, e.x, e.y); if (d < bd && ((w.s.tick + p.id) % 4 !== 0 || w.grid.los(p.x, p.y, e.x, e.y))) { bd = d; bx = e.x; by = e.y; } }
  else for (const e of w.s.players) { if (e.hp <= 0) continue; const d = dist(p.x, p.y, e.x, e.y); if (d < bd) { bd = d; bx = e.x; by = e.y; } }
  if (bd >= 170) return;
  const v = Math.sqrt(p.vx * p.vx + p.vy * p.vy), a = datan2(p.vy, p.vx), n = a + clamp(angDiff(a, datan2(by - p.y, bx - p.x)), -p.spec.homing, p.spec.homing);
  p.vx = dcos(n) * v; p.vy = dsin(n) * v;
}
