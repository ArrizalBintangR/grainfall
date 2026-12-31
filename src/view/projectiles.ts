import type { ProjEnt } from '../core/types';
import { mix, TAU } from './util';
import { K } from './particles';
import { SPRITE_IDS } from './sprites';
import { ring } from './rigs/bosses';
import type { Env } from './rigs/common';
const BASE: Record<string, number> = { bolt: 1.7, arrow: 2, bomb: 3, shard: 1.9, star: 3.6, orb: 2.6, needle: 1.6, disc: 4.4, flask: 2.4, gear: 4, fireball: 3, knife: 2, feather: 2, spit: 2.6, ember: 2, drop: 2 };
const SPIN = new Set(['bomb', 'star', 'disc', 'flask', 'gear', 'knife']);
export class ProjFx { h: number[] = []; age = 0; spin = Math.random() * 6; x = NaN; y = 0 }
export function drawProj(e: Env, p: ProjEnt, f: ProjFx, x: number, y: number): void {
  const { b, t, dt } = e, sp = p.spec, c = sp.color, id = SPRITE_IDS.has('pj_' + sp.sprite) ? sp.sprite : 'orb', foe = p.team === 1, k = Math.max(0.75, Math.min(3.2, sp.r / (BASE[id] ?? 2.5))), v = Math.hypot(p.vx, p.vy), ang = v > 0.05 ? Math.atan2(p.vy, p.vx) : p.rot; f.age += dt;
  if (!Number.isNaN(f.x) && Math.hypot(x - f.x, y - f.y) > 50) f.h.length = 0; f.x = x; f.y = y; if (dt > 0) { f.h.unshift(x, y); const L = 2 * (id === 'orb' ? 7 : 10); if (f.h.length > L) f.h.length = L; f.spin += dt * (id === 'disc' ? 26 : id === 'knife' ? 20 : 9) * (p.vx < 0 ? -1 : 1); }
  const w = Math.max(1, sp.r * 1.25), hot = foe ? mix(c, 0xff3a50, 0.35) : c, hole = p.element === 'time' && id === 'orb' && sp.r >= 6;
  for (let i = 0; i + 3 < f.h.length; i += 2) { const u = 1 - i / f.h.length; b.line(f.h[i], f.h[i + 1], f.h[i + 2], f.h[i + 3], w * 1.5 * u, hot, 0.5 * u * u); if (!foe && i < 8) b.line(f.h[i], f.h[i + 1], f.h[i + 2], f.h[i + 3], w * 0.55 * u, mix(c, 0xffffff, 0.6), 0.7 * u); }
  if (hole) { const R = sp.r * 1.25; b.circle(x, y, R, { color: 0x07040c, layer: 7, flat: true }); for (let i = 0; i < 3; i++) ring(e, x, y, R * (1.05 + i * 0.22) + Math.sin(t * 9 + i) * 0.6, 1.8 - i * 0.4, i ? c : 0xffffff, 0.9 - i * 0.25, i ? 0.4 : 0, t * (6 - i * 2)); b.glow(x, y, R * 3, c, 0.55); if (Math.random() < dt * 50) { const a = Math.random() * TAU; e.parts.spawn(K.STREAK, x + Math.cos(a) * R * 3, y + Math.sin(a) * R * 3, -Math.cos(a - 0.7) * R * 7, -Math.sin(a - 0.7) * R * 7, 0.35, 1.1, c); } e.light(x, y, Math.max(sp.light, 80), c, 1); return; }
  const blinkRed = id === 'bomb' && p.ttl < 45 && Math.sin(p.ttl * 0.9) > 0; const flip = Math.cos(ang) < 0 ? -1 : 1; b.sprite('pj_' + id, x, y, { rot: SPIN.has(id) ? f.spin : ang, sx: k * (SPIN.has(id) ? 1 : 1 + Math.min(0.25, v * 0.02)), sy: k * (SPIN.has(id) ? 1 : flip), tint: id === 'bomb' ? (blinkRed ? 0xff6050 : 0xffffff) : id === 'gear' ? mix(c, 0xc2953f, 0.5) : c, glow: blinkRed ? 2 : foe ? 1.3 : 1.1, layer: 7 });
  if (id === 'bomb') { const a = f.spin - 1.4, fx = x + Math.cos(a) * 3.6 * k, fy = y + Math.sin(a) * 3.6 * k; b.glow(fx, fy, 6, 0xffc070, 0.9); if (Math.random() < dt * 40) e.parts.spawn(K.SPARK, fx, fy, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, 0.25, 0.4, 0xffd080); }
  if (id === 'flask' && Math.random() < dt * 14) e.parts.spawn(K.BUBBLE, x, y, 0, 0, 0.5, 0.5, c); if ((id === 'fireball' || p.element === 'fire') && Math.random() < dt * 22) e.parts.spawn(K.EMBER, x, y, -p.vx * 6, -p.vy * 6, 0.6, 0.7, 0xff9040); if (id === 'star') { b.glow(x, y, 9 * k, c, 0.9); if (Math.random() < dt * 30) e.parts.spawn(K.MOTE, x, y, 0, 0, 0.6, 0.8, c); }
  if (id === 'spit' || id === 'drop') { if (Math.random() < dt * 24) e.parts.spawn(K.BLOOD, x, y, -p.vx * 8, -p.vy * 8, 0.5, 0.7, c); }
  // hostile shots carry a pulsing red rim, friendly ones a soft halo
  if (foe) ring(e, x, y, sp.r + 2 + 0.6 * Math.sin(t * 18), 0.55, 0xff4a4a, 0.55); b.glow(x, y, sp.r * 3 + 5, hot, foe ? 0.42 : 0.38); if (sp.light > 0 || foe) e.light(x, y, Math.max(26, sp.light * 1.4), hot, foe ? 0.6 : 0.8);
}
