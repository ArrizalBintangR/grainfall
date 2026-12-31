/** Props, decor, ropes, pickups, echoes. */
import type { EchoEnt, LevelInfo, PickupEnt, PropEnt, RopeEnt } from '../core/types';
import { clamp, damp, lerp, Spring } from './ease';
import { mix, noise1, solidAt, TAU, walkAt } from './util';
import { spriteSize } from './sprites';
import { K } from './particles';
import { ring } from './rigs/bosses';
import type { Env } from './rigs/common';

const TEAL = 0x59f0d8, AMBER = 0xffb45a;
export class PropFx { squash = new Spring(1, 1, 5, 0.28); sway = 0; hit = 0; x = NaN; vx = 0; used = 0; wob = new Spring(0, 0, 3.4, 0.16); }
export function drawProp(e: Env, p: PropEnt, r: PropFx, x: number, y: number, near: boolean): void {
  const { b, t, dt, s } = e; if (Number.isNaN(r.x)) { r.x = x; r.used = p.used ? 1 : 0; } r.vx = damp(r.vx, dt > 0 ? clamp((x - r.x) / dt, -300, 300) : r.vx, 12, dt); r.x = x; r.squash.update(dt); r.wob.update(dt); r.hit = damp(r.hit, 0, 9, dt); r.used = damp(r.used, p.used ? 1 : 0, 5, dt);
  const base = y + p.h / 2, q = clamp(r.squash.x, 0.6, 1.4), fl = r.hit > 0.4 ? 0.7 : 0; const put = (id: string, k = 1, rot = 0, layer = 3, glow = 1, dy = 0, tint = 0xffffff): void => { const z = spriteSize(id); b.sprite(id, x, base - z.h * k * q / 2 + dy, { rot, sx: k / Math.sqrt(q), sy: k * q, layer, glow, flash: fl, tint }); };
  const spin = (id: string, k = 1, layer = 4): void => b.sprite(id, x, y, { rot: p.rot + r.wob.x, sx: k / Math.sqrt(q), sy: k * q, layer, flash: fl });
  if (p.st.burn > 0 && Math.random() < dt * 26) e.parts.spawn(K.EMBER, x + (Math.random() - 0.5) * p.w, y, 0, -24, 0.8, 0.8, 0xff8a30);
  switch (p.type) {
    case 'barrel_oil': case 'barrel_acid': case 'barrel_powder': spin(p.type); if (p.type === 'barrel_acid') { b.glow(x, y, 11, 0x9be22d, 0.2); } break;
    case 'crate': spin('crate'); break;
    case 'boulder': b.sprite('boulder', x, y, { rot: p.rot, sx: p.w / 22, sy: p.w / 22, layer: 4, flash: fl }); break;
    case 'crystal': put('crystal', 0.9, r.wob.x, 4); b.glow(x, y, 20, 0x6fb7ff, 0.28 + 0.06 * Math.sin(t * 2 + p.id)); e.light(x, y - 3, 62, 0x6fb7ff, 0.6); break;
    case 'lantern': { const f = 1 + 0.08 * noise1(t * 9, p.id); b.sprite('lantern', x, y, { rot: clamp(-r.vx * 0.004, -0.5, 0.5) + r.wob.x, layer: 4 }); if (!p.used) { b.glow(x, y + 1, 14 * f, AMBER, 0.55); e.light(x, y + 1, 96 * f, AMBER, 1, true); } break; }
    case 'chandelier': { const rot = clamp(-r.vx * 0.0035, -0.4, 0.4) + r.wob.x; b.sprite('chandelier', x, y, { rot, sx: 0.8, sy: 0.8, layer: 4 }); for (let i = -2; i <= 2; i++) { const k = 1 + 0.1 * noise1(t * 10, i + p.id); b.glow(x + i * 7.2 * Math.cos(rot) + 4 * Math.sin(rot), y - 4 + i * 7.2 * Math.sin(rot), 7 * k, AMBER, 0.4); } e.light(x, y - 4, 130, AMBER, 1, true); break; }
    case 'chest': put(p.used ? 'chest_open' : 'chest', 1, 0, 3); if (!p.used) { const k = (t * 0.45 + p.id * 0.3) % 1; if (k < 0.22) { const u = k / 0.22; b.line(x - 7 + u * 14, base - 13, x - 9 + u * 14, base - 3, 1.4, 0xfff0c0, 0.5 * Math.sin(u * 3.14)); } } else if (r.used < 0.96) b.glow(x, base - 10, 30, 0xffcf4a, 1 - r.used); e.light(x, y - 4, 40, 0xffcf4a, p.used ? 0.5 : 0.35); break;
    case 'shrine_hp': case 'shrine_chrono': { const c = p.type === 'shrine_hp' ? 0xff5a68 : TEAL, k = p.used ? 0.12 : 1; put(p.type, 1, 0, 3, p.used ? 0.1 : 1.2, 0, p.used ? 0x9a94a4 : 0xffffff); if (!p.used) { b.glow(x, base - 27, 17 + Math.sin(t * 2) * 2, c, 0.55); if (Math.random() < dt * 7) e.parts.spawn(K.MOTE, x + (Math.random() - 0.5) * 18, base - 14, 0, -12, 1.6, 0.6, c); } e.light(x, base - 26, 80, c, 0.8 * k + 0.05); break; }
    case 'dummy': b.sprite('dummy', x + Math.sin(r.wob.x) * 7, base - 11 * q, { rot: r.wob.x, sx: 1 / Math.sqrt(q), sy: q, layer: 4, flash: fl }); break;
    case 'exit': { const o = s.exitOpen, cy = base - 21; r.sway = damp(r.sway, o ? 1 : 0, 2.5, dt); const k = r.sway; b.box(x, base - 17, 25, 32, 0, 0, { color: mix(0x120e1c, 0x0f4a4c, k), layer: 2.5, glow: k * 0.5, flat: true }); b.circle(x, base - 32, 12.6, { color: mix(0x120e1c, 0x0f4a4c, k), layer: 2.5, glow: k * 0.5, flat: true });
      put('exit', 1, 0, 3, 0.25 + k); if (k > 0.02) { for (let i = 0; i < 3; i++) for (let j = 0; j < 14; j++) { const a = j * 0.34 + t * (1.4 + i * 0.3) + i * TAU / 3, rr = 1 + j * 0.86, a2 = a + 0.34, r2 = rr + 0.86; b.line(x + Math.cos(a) * rr, cy + Math.sin(a) * rr * 1.25, x + Math.cos(a2) * r2, cy + Math.sin(a2) * r2 * 1.25, 1.1 + j * 0.06, mix(0xe0fff8, TEAL, j / 9), k * (0.85 - j * 0.045)); } b.glow(x, cy, 30, TEAL, 0.45 * k); if (Math.random() < dt * 24 * k) { const a = Math.random() * TAU; e.parts.spawn(K.MOTE, x + Math.cos(a) * 26, cy + Math.sin(a) * 26, -Math.cos(a) * 30, -Math.sin(a) * 30, 0.8, 0.8, TEAL); } } e.light(x, cy, 70 + 80 * k, mix(0x35606a, TEAL, k), 0.25 + 0.9 * k); break; }
    case 'shop': { const z = spriteSize('shop'), k = 1, cy = base - z.h / 2; b.sprite('shop_back', x, cy, { layer: 2.5, sx: k, sy: k }); const bob = Math.sin(t * 1.8) * 0.7, look = near ? 0 : Math.sin(t * 0.5) * 2.2; b.sprite('merchant', x + look, base - 26 + bob, { layer: 2.75, rot: Math.sin(t * 0.9) * 0.04, sy: 1 + Math.sin(t * 1.8) * 0.012, glow: near ? 1.3 : 0.9 }); b.sprite('shop', x, cy, { layer: 3 }); b.glow(x, base - 44, 12, AMBER, 0.35); b.glow(x - 26, base - 21, 9, 0xffcf4a, 0.35); b.glow(x + 23, base - 18, 9, TEAL, 0.35); e.light(x, base - 32, 120, AMBER, 1); e.light(x + 23, base - 22, 36, TEAL, 0.5); break; }
    case 'forge': { put('forge'); const k = 1 + 0.12 * noise1(t * 8, 5); b.glow(x - 8, base - 9, 19 * k, 0xff7a30, 0.7); e.light(x - 8, base - 12, 120 * k, 0xff8a40, 1.2); if (Math.random() < dt * 16) e.parts.spawn(K.EMBER, x - 8 + (Math.random() - 0.5) * 8, base - 12, 0, -24, 1.2, 0.6, 0xffa040); if (Math.random() < dt * 4) e.parts.spawn(K.SMOKE, x - 9, base - 41, 2, -14, 2, 4, 0x4a4450); break; }
    case 'gate': { const cy = base - 26; b.box(x, base - 20, 33, 40, 0, 0, { color: 0x1a1024, layer: 2.5, flat: true, glow: 0.2 }); b.circle(x, base - 34, 17, { color: 0x1a1024, layer: 2.5, flat: true, glow: 0.2 }); for (let i = 0; i < 9; i++) { const u = (t * 0.5 + i / 9) % 1; b.line(x - 14 + i * 3.5, cy - 20 + u * 44, x - 14 + i * 3.5, cy - 14 + u * 44, 0.8, 0xffcf70, 0.7 * Math.sin(u * 3.14)); } b.glow(x, cy + 6, 28, 0xffa040, 0.35 + 0.05 * Math.sin(t * 2)); put('gate'); for (const k of [-22.4, 22.4]) { b.glow(x + k, base - 34, 10, AMBER, 0.6); e.light(x + k, base - 34, 86 + 5 * noise1(t * 9, k), AMBER, 0.9); } e.light(x, cy, 90, 0xffa040, 0.7); break; }
    case 'net': { put('net'); b.glow(x - 6.5, base - 23.6, 11, AMBER, 0.45); b.glow(x + 6.5, base - 23.6, 11, TEAL, 0.45); const u = (t * 0.6) % 1, a = Math.PI * (1.15 + 0.7 * u); b.glow(x + Math.cos(a) * 6, base - 27 + Math.sin(a) * 6, 4, 0xffffff, 0.9); e.light(x, base - 24, 80, 0xc0e0c0, 0.7); break; }
  }
  if (near && ['chest', 'shrine_hp', 'shrine_chrono', 'exit', 'shop', 'forge', 'gate', 'net'].includes(p.type) && !p.used) { const top = base - ({ chest: 24, exit: 60, shop: 60, forge: 48, gate: 68 } as Record<string, number>)[p.type] || base - 42, k = Math.sin(t * 5) * 1.4; for (const sd of [-1, 1]) b.line(x + sd * 3, top - 3 + k, x, top + k, 1.1, 0xfff0d0, 0.9); }
}
const FLOOR = new Set(['bones', 'pot', 'mushroom', 'grass', 'statue', 'bookshelf', 'crystal']), HANG = new Set(['chain', 'banner', 'stalactite', 'roots']);
export function drawDecor(e: Env, info: LevelInfo, x0: number, y0: number, x1: number, y1: number, gone: Set<number>): void {
  const { b, t, g } = e; const D = info.decor;
  for (let i = 0; i < D.length; i++) {
    const d = D[i]; if (d.x < x0 - 40 || d.x > x1 + 40 || d.y < y0 - 50 || d.y > y1 + 50) continue; const z = spriteSize(d.s), sd = d.f < 0 ? -1 : 1, seed = i * 1.7;
    if (HANG.has(d.s)) { // needs its ceiling; swings from the top
      const lost = !solidAt(g, d.x, d.y - 2) && !solidAt(g, d.x, d.y - 4) && !solidAt(g, d.x, d.y); if (track(e, gone, i, lost, d.x, d.y + z.h / 2, z.h)) continue; const rot = d.s === 'stalactite' ? 0 : Math.sin(t * 1.1 + seed) * 0.035 + e.wind * 0.05; b.sprite(d.s, d.x - Math.sin(rot) * z.h / 2, d.y + Math.cos(rot) * z.h / 2, { rot, sx: sd, layer: 1 }); continue;
    }
    if (FLOOR.has(d.s)) { const lost = !walkAt(g, d.x, d.y + 1) && !walkAt(g, d.x, d.y + 3) && !walkAt(g, d.x, d.y) || solidAt(g, d.x, d.y - Math.min(6, z.h * 0.6)); if (track(e, gone, i, lost, d.x, d.y - z.h / 2, z.h)) continue; const rot = d.s === 'grass' ? Math.sin(t * 1.7 + d.x * 0.08) * 0.09 : 0; b.sprite(d.s, d.x + Math.sin(rot) * z.h / 2, d.y - z.h / 2 + 0.4, { sx: sd, rot, layer: d.s === 'grass' ? 7 : 1.5 }); if (d.s === 'mushroom') { b.glow(d.x, d.y - 6, 12, TEAL, 0.22 + 0.05 * Math.sin(t * 1.4 + seed)); e.light(d.x, d.y - 7, 38, 0x4ad0c8, 0.4); } continue; }
    const rot = d.s === 'gear' ? t * 0.35 * sd + seed : d.s === 'bigGear' ? t * 0.09 * sd + seed : 0; const cy = d.s === 'gear' || d.s === 'bigGear' || d.s === 'clockface' ? d.y : d.y - z.h / 2; b.sprite(d.s, d.x, cy, { rot, sx: rot ? 1 : sd, layer: d.s === 'bigGear' ? 0.25 : 0.75, tint: 0xb8b0c0 });
  }
}
function track(e: Env, gone: Set<number>, i: number, lost: boolean, x: number, y: number, h: number): boolean {
  if (lost && !gone.has(i)) { gone.add(i); if (!e.rewind && e.t > 1) { e.parts.burst(K.DUST, x, y, 4, 0, 3.1, 5, 30, 0.7, 3, 0x8a7a68, h * 0.3); e.parts.burst(K.DEBRIS, x, y, 5, 0, 3.1, 20, 90, 0.8, 0.8, 0x8a7a68, h * 0.3); } } else if (!lost && gone.has(i)) gone.delete(i); return lost;
}
export function drawRope(e: Env, r: RopeEnt): void {
  const P = r.pts, n = P.length / 4; for (let i = 1; i < n; i++) { const a = (i - 1) * 4, k = i * 4, L = (q: number): number => lerp(P[q + 2] ?? P[q], P[q], e.a), M2 = (q: number): number => lerp(P[q + 3] ?? P[q + 1], P[q + 1], e.a); const ax = L(a), ay = M2(a), bx = L(k), by = M2(k), hot = r.burning > 0 && Math.abs(noise1(e.t * 3 + i, r.id)) > 0.2; e.b.capsule(ax, ay, 0.65, bx, by, 0.65, { color: hot ? 0x8a4020 : i % 2 ? 0x9a7a4e : 0x7a5c38, layer: 3, glow: hot ? 0.6 : 0 }); if (hot && Math.random() < e.dt * 12) e.parts.spawn(K.EMBER, bx, by, 0, -16, 0.7, 0.7, 0xff8a30); }
  if (n && !r.cut) e.b.circle(P[0], P[1], 1.4, { color: 0x5c6470, layer: 3, metal: 0.7 });
}
const PK: Record<PickupEnt['type'], { id: string; c: number; k: number }> = { grain: { id: 'pk_grain', c: 0xffcf4a, k: 1 }, xp: { id: 'pk_xp', c: 0x58b0ff, k: 0.9 }, heart: { id: 'pk_heart', c: 0xff5060, k: 1 }, flask: { id: 'pk_flask', c: 0xff6070, k: 1 }, chrono: { id: 'pk_chrono', c: TEAL, k: 1 } };
export function drawPickup(e: Env, p: PickupEnt, x: number, y: number): void {
  const d = PK[p.type], t = e.t + p.id * 0.37, sp = Math.hypot(p.vx, p.vy), bob = p.ground ? Math.sin(t * 3.2) * 1.1 - 1.4 : 0; if (p.ttl < 300 && Math.sin(t * 24) > 0.3) return; const k = d.k * (1 + Math.min(0.5, Math.log2(1 + p.value) * 0.05)); if (sp > 2) e.b.line(x, y, x - p.vx * 3, y - p.vy * 3, 1.6, d.c, 0.5);
  e.b.sprite(d.id, x, y + bob, { sx: k * (p.type === 'xp' || p.type === 'grain' ? Math.max(0.25, Math.abs(Math.cos(t * 2.6))) : 1), sy: k, layer: 6.5, glow: 1.2, rot: sp > 2 ? 0 : Math.sin(t * 2) * 0.08 }); e.b.glow(x, y + bob, 8 * k, d.c, 0.34); if (p.type !== 'xp' && p.type !== 'grain') e.light(x, y, 34, d.c, 0.4);
}
export function drawEcho(e: Env, _o: EchoEnt, x: number, y: number): void { ring(e, x, y, 13 + Math.sin(e.t * 6), 0.7, TEAL, 0.35, 0.5, e.t); e.b.glow(x, y, 26, TEAL, 0.24); e.light(x, y, 70, TEAL, 0.6); if (Math.random() < e.dt * 22) e.parts.spawn(K.MOTE, x + (Math.random() - 0.5) * 9, y + (Math.random() - 0.5) * 16, 0, 0, 0.7, 0.6, TEAL); }
