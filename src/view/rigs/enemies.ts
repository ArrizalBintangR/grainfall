/** Procedural rigs for the rank and file. Each holds only cosmetic state and can be dropped/rebuilt at any time. */
import type { EnemyEnt } from '../../core/types';
import { ENEMIES } from '../../data/enemies';
import { M } from '../../core/materials';
import { backOut, clamp, clamp01, cubicOut, damp, dampAng, lerp, quadOut, Spring } from '../ease';
import { track } from '../tween';
import { dragChain, ik2 } from '../ik';
import { cloth, chain, type Verlet } from '../verlet';
import { drawCloth, hash, mix, noise1, ray, shade, TAU, Xf, type Pen } from '../util';
import { K, matColor } from '../particles';
import { Biped, end, limb, type Env } from './common';

export const ELITE_COLOR = [0, 0xff7a30, 0xff3a4a, 0x8ae0ff, 0xe8ff60, 0xb8c8e0];
export const WARN = 0xff4a3a, EYE = 0xff4f8a;
export abstract class EnemyRig {
  x = NaN; y = 0; vx = 0; vy = 0; squash = new Spring(1, 1, 5, 0.3); xf = new Xf(); face = 1; hurt = 0; age = 0; hpLag = 1; seen = 0; wind = 0; strike = 0; hop = 0;
  constructor(public seed: number) {}
  /** attack progress helpers: wind 0→1 while winding up, strike 1→0 right after */
  update(e: Env, n: EnemyEnt, x: number, y: number): void {
    if (Number.isNaN(this.x) || Math.hypot(x - this.x, y - this.y) > 40) { const dx = Number.isNaN(this.x) ? x : x - this.x, dy = Number.isNaN(this.x) ? y : y - this.y; this.x = x; this.y = y; this.vx = this.vy = 0; this.teleport(x, y, dx, dy, n); }
    const dt = e.dt; if (dt > 1e-5) { this.vx = damp(this.vx, clamp((x - this.x) / dt, -500, 500), 18, dt); this.vy = damp(this.vy, clamp((y - this.y) / dt, -500, 500), 18, dt); }
    this.x = x; this.y = y; this.age += dt; this.squash.update(dt); this.hurt = damp(this.hurt, 0, 7, dt); this.face = damp(this.face, n.face, 16, dt);
    const T = n.bb.wT || 30, w = n.state === 'windup' || n.state === 'throw' || n.state === 'cast' || n.state === 'plant'; this.wind = w ? clamp01((n.stT + e.a) / T) : damp(this.wind, 0, 14, dt);
    this.strike = n.state === 'attack' || n.state === 'pounce' || n.state === 'dive' ? Math.max(0, 1 - (n.stT + e.a) / 16) : damp(this.strike, 0, 12, dt);
    this.hpLag = damp(this.hpLag, clamp01(n.hp / n.maxHp), 3.2, dt);
  }
  teleport(_x: number, _y: number, _dx: number, _dy: number, _n: EnemyEnt): void {}
  hit(ang: number, big: boolean): void { this.hurt = 1; this.squash.kick(big ? -6 : -3.2); void ang; }
  get f(): number { return this.face >= 0 ? 1 : -1; }
  get turn(): number { return Math.max(0.4, Math.abs(this.face)); }
  abstract draw(e: Env, n: EnemyEnt, x: number, y: number): void;
}
/** common tinting; returns the pen */
export function enemyPen(e: Env, r: EnemyRig, n: EnemyEnt, layer = 5): Pen {
  const p = e.pen.begin(e.b, layer), t = e.t, st = n.st; p.flash = n.boss ? (n.flash > 5 ? 0.14 : 0) : n.flash > 0 ? 0.85 : 0;
  if (st.frozen > 0) { p.tint = 0xa8ecff; p.tintK = 0.62; p.add = 0.05; } else if (st.burn > 0) { p.tint = 0xff7a30; p.tintK = 0.26 + 0.1 * Math.sin(t * 23 + r.seed); } else if (st.acid > 0) { p.tint = 0x9be22d; p.tintK = 0.3; } else if (st.shock > 0) { p.tint = 0xd0f0ff; p.tintK = Math.sin(t * 70) > 0.2 ? 0.55 : 0; } else if (st.wet > 0) { p.tint = 0x2a5a78; p.tintK = 0.22; } else if (st.oiled > 0) { p.tint = 0x17121f; p.tintK = 0.5; } else if (st.slow > 0) { p.tint = 0x8ac8e0; p.tintK = 0.3; }
  if (n.elite === 5) { p.tint = 0x9fb0c8; p.tintK = Math.max(p.tintK, 0.45); }
  if (n.st.burn > 0 && Math.random() < e.dt * 30) e.parts.spawn(K.EMBER, n.x + (Math.random() - 0.5) * n.w, n.y + (Math.random() - 0.5) * n.h, 0, -26, 0.7, 0.8, 0xff8a30);
  return p;
}
/** glint on the striking part in the last moments of a windup */
function glint(e: Env, x: number, y: number, w: number, c = 0xffe0b0): void {
  if (w <= 0.02) return; const late = clamp01((w - 0.7) / 0.3), s = 1.5 + 2 * w + 4.5 * late, k = 0.25 + 0.75 * late, r = e.t * 3; e.b.glow(x, y, 4 + 7 * w, WARN, 0.55 * w);
  for (let i = 0; i < 4; i++) { const a = r + i * TAU / 4, l = i % 2 ? s : s * 0.6; e.b.line(x, y, x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5, 0.7, c, k); e.b.line(x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l, 0.3, c, k); }
}

// ───────────────────────── husk: a dried-out diver, wrapped, dribbling sand ─────────────────────────
class Husk extends EnemyRig {
  legs = new Biped(); rag = chain(5, 1.6, 0, 0); sway = 0;
  override teleport(x: number, y: number, dx: number, dy: number, n: EnemyEnt): void { this.legs.reset(x, y + n.h / 2); this.rag.shift(dx, dy); }
  draw(e: Env, n: EnemyEnt, x: number, y: number): void {
    const p = enemyPen(e, this, n), { t, dt } = e, f = this.f, w = this.wind, s = this.strike, base = y + n.h / 2, tr = this.turn;
    const run = Math.min(1, Math.abs(this.vx) / 40), sh = Math.sin(this.legs.phase * TAU * 2) * run; this.sway = Math.sin(this.legs.phase * TAU) * run;
    const lean = f * (0.2 + 0.1 * run - quadOut(w) * 0.62 + quadOut(s) * 0.75) + this.sway * 0.09 - this.hurt * 0.35 * f, sq = clamp(this.squash.x, 0.65, 1.3) * (1 - w * 0.1);
    const X = this.xf.set(x, base, lean, 1 / Math.sqrt(sq), sq, f), PX = (a: number, b: number): number => X.X(a * tr, b), PY = (a: number, b: number): number => X.Y(a * tr, b);
    if (n.ground) this.legs.ground(e.g, dt, x, base, this.vx, 1.9, 0.86, 1.9); else for (const i of [0, 1] as const) this.legs.air(dt, i, x + (i ? 2.4 : -2.6) * f, base + (i ? -1 : 0.5), 0.3 * f);
    const C = 0xa67c50, D = 0x6b4a34, hx = PX(-0.4, -6), hy = PY(-0.4, -6) + sh * 0.3, cx = PX(1, -11.4), cy = PY(1, -11.4) + sh * 0.6, sx = PX(1.2, -12), sy = PY(1.2, -12) + sh * 0.6;
    // arms hang and drag; the front one is the weapon
    const reachA = track([[0, 0], [1, 1]], w), up = -2.2 * reachA; const hang = 6.6 + Math.sin(t * 2 + this.seed) * 0.4;
    const tx0 = sx - f * (1.5 - this.sway * 2) + f * s * 8, ty0 = sy + lerp(hang, -3, w) * (1 - s) + s * 2; limb(p, sx - f * 0.8, sy, tx0, ty0, 4.6, 4.8, f, 1.3, 1, 0.9, shade(D, 0.9), shade(D, 0.8)); claws(p, end.x, end.y, end.jx, end.jy, shade(D, 1.2));
    for (let i = 0; i < 2; i++) { const l = this.legs.f[i], k = i ? 1 : 0.7; limb(p, hx + (i ? 0.7 : -0.7) * f, hy, l.x, l.y - 0.9, 3.4, 3.5, -f, 1.5, 1.15, 0.95, shade(C, 0.72 * k), shade(D, k)); p.cap(end.x - 0.3 * f, end.y + 0.1, 0.95, end.x + 1.7 * f, end.y + 0.3, 0.65, shade(D, 0.85 * k)); }
    // torso: ribs of wrapping
    p.cap(hx, hy, 2.1, cx, cy, 2.9, C); for (let i = 0; i < 4; i++) { const u = i / 3.4 + 0.06, q = lerp(hx, cx, u), r = lerp(hy, cy, u), wd = lerp(2.1, 2.7, u), a = lean + (i % 2 ? 0.28 : -0.3) * f; p.cap(q - Math.cos(a) * wd, r - Math.sin(a) * wd, 0.42, q + Math.cos(a) * wd, r + Math.sin(a) * wd, 0.42, i % 2 ? 0xc8a070 : D); }
    this.rag.hold(0, PX(-2.2, -11), PY(-2.2, -11)); this.rag.wind = -this.vx * 1.2 + e.wind * 50; this.rag.step(dt); for (let i = 1; i < 5; i++) p.cap(this.rag.x[i - 1], this.rag.y[i - 1], 0.6, this.rag.x[i], this.rag.y[i], 0.5, i % 2 ? 0xc8a070 : 0xa88458);
    const nod = Math.sin(t * 1.7 + this.seed) * 0.08, hr = lean * 0.7 + nod + (1 - w) * 0.1 * f, qx = PX(2.4, -15.4) + this.hurt * -1.5 * f, qy = PY(2.4, -15.4) + sh * 0.7; p.sprite('husk_head', qx, qy, hr, f * tr, 1);
    const ex = qx + Math.cos(hr) * 2 * f, ey = qy + 0.1 + Math.sin(hr) * 2 * f, ec = mix(0xffa040, WARN, w); p.dot(ex, ey, 0.75 + w * 0.35, ec, 1.7); e.b.glow(ex, ey, 5 + 6 * w, ec, 0.35 + 0.5 * w);
    // striking arm
    const ax = sx + f * (lerp(2.4 - this.sway * 1.8, -5.4, quadOut(w)) + backOut(s) * 13), ay = sy + lerp(hang, -5.6, quadOut(w)) * (1 - s) + s * 3; limb(p, sx + f * 0.6, sy, ax, ay, 4.8, 5.2, f * (w > 0.3 ? -1 : 1), 1.45, 1.15, 1, shade(C, 1.05), C); claws(p, end.x, end.y, end.jx, end.jy, 0xe0c8a0); glint(e, end.x, end.y, w); void up;
    if (dt > 0 && Math.random() < dt * 5) e.parts.spawn(K.BLOOD, hx + (Math.random() - 0.5) * 3, hy - 3, 0, 6, 0.8, 0.45, 0xd9a860);
  }
}
function claws(p: Pen, x: number, y: number, jx: number, jy: number, c: number): void { const a = Math.atan2(y - jy, x - jx); p.dot(x, y, 1.15, shade(c, 0.8)); for (const o of [-0.5, 0, 0.5]) p.cap(x, y, 0.5, x + Math.cos(a + o) * 2.5, y + Math.sin(a + o) * 2.5, 0.16, c, 0, 0.3); }

// ───────────────────────── moth ─────────────────────────
class Moth extends EnemyRig {
  rot = 0; flap = Math.random() * 6;
  draw(e: Env, n: EnemyEnt, x: number, y: number): void {
    const p = enemyPen(e, this, n), { dt } = e, dive = n.state === 'dive' || n.state === 'attack', w = this.wind; this.flap += dt * (dive ? 14 : 30 + Math.abs(this.vy) * 0.08); const f = this.f;
    this.rot = dampAng(this.rot, dive ? n.aim - (f < 0 ? Math.PI : 0) : clamp(this.vx * 0.004, -0.5, 0.5) + 0.2 * f, 10, dt); const X = this.xf.set(x, y, this.rot, clamp(this.squash.x, 0.7, 1.3), 1, f), A = 0xd8c8a8, B = 0x8a6a4a;
    const fl = dive ? -0.9 : Math.sin(this.flap), tone = 0xc8b48c; // wings: fore and hind, both sides
    for (const s of [-1, 1]) { const back = s < 0, k = back ? 0.72 : 1, rx = X.X(-0.2, -0.8), ry = X.Y(-0.2, -0.8), up = fl * (back ? 0.92 : 1), tx = X.X(-1.6 - 2 * s * 0.4, -1 - up * 6.4), ty = X.Y(-1.6 - 2 * s * 0.4, -1 - up * 6.4), ux = X.X(-5.2 + s * 0.5, -0.6 - up * 4), uy = X.Y(-5.2 + s * 0.5, -0.6 - up * 4), hx = X.X(-4.6, 1.6 - up * 1.2), hy = X.Y(-4.6, 1.6 - up * 1.2);
      p.tri(rx, ry, tx, ty, ux, uy, shade(tone, k)); p.tri(rx, ry, ux, uy, hx, hy, shade(B, 1.1 * k)); p.dot((tx + ux + rx) / 3, (ty + uy + ry) / 3, 0.75, back ? shade(EYE, 0.6) : EYE, 0.6); }
    p.cap(X.X(-3.2, 0.9), X.Y(-3.2, 0.9), 0.8, X.X(-0.4, 0), X.Y(-0.4, 0), 1.5, B); p.dot(X.X(0.6, -0.1), X.Y(0.6, -0.1), 1.75, A); p.dot(X.X(2, 0), X.Y(2, 0), 1.25, shade(A, 0.85));
    for (const s of [-0.5, 0.5]) p.cap(X.X(2.6, -0.8), X.Y(2.6, -0.8), 0.22, X.X(4.6 + s, -2.8 + Math.sin(this.flap * 0.4) * 0.3), X.Y(4.6 + s, -2.8), 0.32, A); const ex = X.X(2.7, 0), ey = X.Y(2.7, 0); p.dot(ex, ey, 0.6, w > 0.05 ? WARN : EYE, 1.6); e.b.glow(ex, ey, 3.5 + 5 * w, w > 0.05 ? WARN : EYE, 0.35 + w * 0.6);
    if (dt > 0 && Math.random() < dt * (dive ? 18 : 3)) e.parts.spawn(K.DUST, x, y, 0, 4, 0.7, 1.6, 0xb8a888);
  }
}
// ───────────────────────── skitter: eight planted IK legs ─────────────────────────
interface SLeg { x: number; y: number; sx: number; sy: number; u: number; ok: boolean }
class Skitter extends EnemyRig {
  legs: SLeg[] = Array.from({ length: 8 }, () => ({ x: 0, y: 0, sx: 0, sy: 0, u: 1, ok: false })); rot = NaN; low = 0;
  override teleport(x: number, y: number): void { for (const l of this.legs) { l.x = l.sx = x; l.y = l.sy = y; l.u = 1; l.ok = false; } this.rot = NaN; }
  draw(e: Env, n: EnemyEnt, x: number, y: number): void {
    const p = enemyPen(e, this, n), { dt, t } = e, nx0 = n.bb.nx ?? 0, ny0 = n.bb.ny ?? -1, pounce = n.state === 'pounce' || (!n.ground && n.state !== 'crawl' && !n.bb.nx), want = pounce ? Math.atan2(this.vy, this.vx) * 0.4 * (this.vx < 0 ? 0 : 1) : Math.atan2(ny0, nx0) + Math.PI / 2;
    if (Number.isNaN(this.rot)) this.rot = want; this.rot = dampAng(this.rot, want, 11, dt); const w = this.wind; this.low = damp(this.low, n.state === 'windup' ? 1 : 0, 12, dt);
    const c = Math.cos(this.rot), s = Math.sin(this.rot), nx = s, ny = -c, tx = c, ty = s; // tangent, normal (away from the surface)
    // travel direction along the tangent decides which end is the head
    const along = this.vx * tx + this.vy * ty; if (Math.abs(along) > 6 && w < 0.05) this.hop = Math.sign(along); else if (!this.hop) this.hop = 1; if (w > 0.05 || pounce) { const d = Math.cos(n.aim) * tx + Math.sin(n.aim) * ty; if (Math.abs(d) > 0.15) this.hop = Math.sign(d); } const f = this.hop;
    const br = Math.sin(t * 3 + this.seed) * 0.3, half = 4, dip = this.low * 2.2, bx = x + nx * (0.4 + br - dip) - tx * f * this.low * 1.6, by = y + ny * (0.4 + br - dip) - ty * f * this.low * 1.6; const C = 0x6a4a78, D = 0x3c2a48;
    for (let i = 0; i < 8; i++) {
      const l = this.legs[i], side = i % 2, k = i >> 1, off = [-9.6, -3.8, 3.8, 9.6][k] + (side ? 1.1 : -0.9), lead = clamp(along * 0.045, -4, 4); let gx = x + tx * (off + lead), gy = y + ty * (off + lead), found = false;
      if (!pounce) { // probe the terrain under (then inward, around edges)
        const d = ray(e.g, gx + nx * 5, gy + ny * 5, -nx, -ny, 17); if (d > 0) { gx += nx * (5 - d); gy += ny * (5 - d); found = true; } else { const sgn = Math.sign(off), ix = -nx * 0.75 - tx * sgn * 0.66, iy = -ny * 0.75 - ty * sgn * 0.66, d2 = ray(e.g, gx, gy, ix, iy, 16); if (d2 > 0) { gx += ix * d2; gy += iy * d2; found = true; } else { const d3 = ray(e.g, x, y, tx * sgn, ty * sgn, 12); if (d3 > 0) { gx = x + tx * sgn * d3; gy = y + ty * sgn * d3; found = true; } } }
      }
      if (!found) { const sp = pounce ? 0.75 : 1; gx = x + tx * off * sp - nx * (pounce ? -1 + Math.abs(off) * 0.15 : 5) - this.vx * 0.012; gy = y + ty * off * sp - ny * (pounce ? -1 + Math.abs(off) * 0.15 : 5) - this.vy * 0.012; l.x = damp(l.x, gx, 24, dt); l.y = damp(l.y, gy, 24, dt); l.u = 1; l.ok = true; }
      else if (l.u < 1) { l.u = Math.min(1, l.u + dt / clamp(0.12 - Math.abs(along) * 0.0004, 0.05, 0.12)); const q = l.u, h = Math.sin(q * Math.PI) * 3.4; l.x = lerp(l.sx, gx, q) + nx * h; l.y = lerp(l.sy, gy, q) + ny * h; }
      else { const err = Math.hypot(l.x - gx, l.y - gy), grp = (k + side) % 2; let busy = false; for (let j = 0; j < 8; j++) if (((j >> 1) + (j % 2)) % 2 !== grp && this.legs[j].u < 0.75) busy = true; if (!l.ok) { l.x = gx; l.y = gy; l.ok = true; } else if ((err > 4.4 && !busy) || err > 9) { l.sx = l.x; l.sy = l.y; l.u = 0; } }
      const hipx = bx + tx * off * 0.27, hipy = by + ty * off * 0.27, r = ik2(hipx, hipy, l.x, l.y, 6, 7.4, (off > 0 ? -1 : 1)), dark = side ? 1 : 0.6; p.cap(r.jx, r.jy, 0.75, r.ex, r.ey, 0.3, shade(0x8a6898, dark), 0, 0.2); p.cap(hipx, hipy, 0.95, r.jx, r.jy, 0.75, shade(D, dark * 1.3), 0, 0.2); p.dot(r.jx, r.jy, 0.8, shade(0xa888b0, dark), 0, 0.3);
      if (i === 3) { // body between the two leg rows
        const ab = 1 + 0.08 * Math.sin(t * 5 + this.seed) + w * 0.12, q = clamp(this.squash.x, 0.7, 1.3), P = (a: number, b: number): [number, number] => [bx + tx * a * f + nx * b, by + ty * a * f + ny * b]; const A = P(-half - 0.6, 1.4 + w), B = P(-1.2, 0.9), H = P(3.2, 0.2 + w * 0.6);
        p.cap(A[0], A[1], 3.5 * ab * q, B[0], B[1], 2.6, C); p.dot(A[0] + nx * 0.8, A[1] + ny * 0.8, 2.2 * ab, shade(C, 1.15)); const m1 = P(-half - 1.6, 3.4), m2 = P(-half + 0.8, 3.4), m0 = P(-half - 0.4, 2.6), m3 = P(-half - 1.6, 1.8), m4 = P(-half + 0.8, 1.8); p.tri(m1[0], m1[1], m2[0], m2[1], m0[0], m0[1], 0xffb45a, 0.7); p.tri(m3[0], m3[1], m4[0], m4[1], m0[0], m0[1], 0xffb45a, 0.7);
        p.cap(B[0], B[1], 2.4, H[0], H[1], 2.1, shade(C, 0.85)); const eg = mix(EYE, WARN, w); for (const [a, b, r0] of [[4.6, 0.9, 0.62], [4.1, 1.7, 0.45], [5, 0, 0.45], [3.4, 2.1, 0.35]]) { const q2 = P(a, b); p.dot(q2[0], q2[1], r0 * (1 + w * 0.5), eg, 1.7); } const g = P(4.5, 0.8); e.b.glow(g[0], g[1], 6 + 7 * w, eg, 0.4 + 0.5 * w);
        const open = 0.5 + w * 1.4 + this.strike; for (const s2 of [-1, 1]) { const m = P(4.8, -0.7), d = P(6.8, -0.8 + s2 * open * 0.9); p.cap(m[0], m[1], 0.6, d[0], d[1], 0.2, 0xe8d8c8, 0, 0.2); }
        if (w > 0) { const g2 = P(5.4, 0); glint(e, g2[0], g2[1], w); }
      }
    }
  }
}
// ───────────────────────── alchemist ─────────────────────────
class Alchemist extends EnemyRig {
  legs = new Biped(); robe: Verlet = cloth(6, 5, 1.5, 2.1, 0, 0, 0.14);
  constructor(seed: number) { super(seed); this.robe.gy = 300; this.robe.drag = 0.93; }
  override teleport(x: number, y: number, dx: number, dy: number, n: EnemyEnt): void { this.legs.reset(x, y + n.h / 2); this.robe.shift(dx, dy); }
  draw(e: Env, n: EnemyEnt, x: number, y: number): void {
    const p = enemyPen(e, this, n), { t, dt } = e, f = this.f, tr = this.turn, base = y + n.h / 2, thr = n.state === 'throw' ? this.wind : 0, cast = n.state === 'cast' ? this.wind : 0, s = this.strike, bob = Math.sin(this.legs.phase * TAU * 2) * 0.4 + Math.sin(t * 2.2 + this.seed) * 0.25;
    const lean = f * (0.05 - thr * 0.35 + (n.state === 'recover' || n.state === 'attack' ? 0.22 : 0)) - this.hurt * 0.3 * f + this.vx * 0.0015, q = clamp(this.squash.x, 0.7, 1.25), X = this.xf.set(x, base, lean, 1 / Math.sqrt(q), q, f), PX = (a: number, b: number): number => X.X(a * tr, b), PY = (a: number, b: number): number => X.Y(a * tr, b) + bob; const R = 0x3f6b48, RD = 0x2a4634, TR = 0xc2953f;
    if (n.ground) this.legs.ground(e.g, dt, x, base, this.vx, 1.6, 0.7, 1.2); else for (const i of [0, 1] as const) this.legs.air(dt, i, x + (i ? 1.4 : -1.8) * f, base + 0.4, 0.3);
    for (const l of this.legs.f) p.cap(l.x - 0.5 * f, l.y - 0.8, 1, l.x + 1.2 * f, l.y - 0.6, 0.75, 0x2c2028);
    for (let c = 0; c < 6; c++) { const u = c / 5; this.robe.hold(c, PX(lerp(-2.9, 2.9, u), -9.6 - Math.sin(u * Math.PI) * 0.4), PY(lerp(-2.9, 2.9, u), -9.6)); } this.robe.wind = -this.vx * 1.5 + e.wind * 30; this.robe.step(dt); drawCloth(p, this.robe, 6, 5, R, TR);
    const sx = PX(0.2, -13), sy = PY(0.2, -13); limb(p, sx - f, sy, sx - f * 2.4, sy + 5.4, 3.6, 3.6, f, 1.6, 1.4, 1.5, RD, RD); // satchel arm
    p.cap(PX(0, -9.8), PY(0, -9.8), 3, PX(0.3, -13.4), PY(0.3, -13.4), 2.7, R); p.cap(PX(-2.6, -13.6), PY(-2.6, -13.6), 0.5, PX(2.6, -9), PY(2.6, -9), 0.5, 0x5a3524); for (let i = 0; i < 3; i++) { const u = i / 2, q0 = PX(lerp(-1.8, 1.9, u), lerp(-12.2, -9.6, u)), q1 = PY(lerp(-1.8, 1.9, u), lerp(-12.2, -9.6, u)); p.cap(q0, q1, 0.6, q0, q1 + 1.4, 0.75, [0x9be22d, 0xff7a40, 0x59b8e8][i], 0.9); }
    // hood + beak mask
    const hx = PX(0.9, -16.6), hy = PY(0.9, -16.6), hr = lean + Math.sin(t * 1.3 + this.seed) * 0.05 + (n.state === 'flee' ? 0.15 * f : 0); p.cap(PX(-1.6, -15), PY(-1.6, -15), 2.8, PX(0, -17.8), PY(0, -17.8), 2.9, RD); p.cap(PX(-2, -18), PY(-2, -18), 1.7, PX(-4.8, -16.8 + bob), PY(-4.8, -16.8), 0.5, RD); p.sprite('alch_mask', hx + 1.4 * f, hy + 0.2, hr, 0.95 * f * tr, 0.95); e.b.glow(hx + f * 1.6, hy, 5, 0x9be22d, 0.3);
    // flask arm
    const mat = n.bb.flask ?? M.ACID, fc = cast ? 0xff8ac0 : mat === M.OIL ? 0x8a6aa8 : mat ? matColor(mat) : 0x9be22d, k = Math.max(thr, cast); let ax = sx + f * lerp(3.6, -4.4, quadOut(thr)), ay = sy + lerp(3.4, -5.6, quadOut(thr)); if (cast) { ax = sx + f * 2.4; ay = sy + lerp(3, -4, quadOut(cast)); } if (n.state === 'recover' && n.stT < 14) { const u = cubicOut(n.stT / 14); ax = sx + f * lerp(-4, 6.4, u); ay = sy + lerp(-5, 2.2, u); }
    limb(p, sx + f * 0.8, sy, ax, ay, 3.7, 3.7, f * (thr > 0.2 ? -1 : 1), 1.7, 1.5, 1.5, shade(R, 1.1), shade(R, 1.1)); p.dot(end.x, end.y, 1.1, 0x3a2a28);
    if (k > 0 || n.state === 'move' || n.state === 'chase' || n.state === 'idle') { const g = 1 + k * 0.35, ox = end.x, oy = end.y - 1.8; p.sprite('pj_flask', ox, oy, thr ? -0.5 * f : Math.sin(t * 3) * 0.1, 0.72 * g, 0.72 * g, fc, 1.2); e.b.glow(ox, oy, 6 + 9 * k, fc, 0.3 + 0.6 * k); if (k > 0) { glint(e, ox, oy, k, fc); if (Math.random() < dt * 24) e.parts.spawn(K.BUBBLE, ox, oy - 2, (Math.random() - 0.5) * 10, -10, 0.5, 0.5, fc); } }
    void s;
  }
}
// ───────────────────────── sapper ─────────────────────────
class Sapper extends EnemyRig {
  legs = new Biped();
  override teleport(x: number, y: number, _dx: number, _dy: number, n: EnemyEnt): void { this.legs.reset(x, y + n.h / 2); }
  draw(e: Env, n: EnemyEnt, x: number, y: number): void {
    const p = enemyPen(e, this, n), { t, dt } = e, f = this.f, tr = this.turn, base = y + n.h / 2, w = n.state === 'windup' || n.state === 'attack' ? this.wind : 0, thr = n.state === 'throw' ? this.wind : 0, plant = n.state === 'plant' ? Math.min(1, n.stT / 10) : 0, s = this.strike, carry = !!n.bb.carry, bob = Math.sin(this.legs.phase * TAU * 2) * 0.5 * Math.min(1, Math.abs(this.vx) / 40);
    const lean = f * (0.14 + (carry ? 0.2 : 0) - w * 0.4 + s * 0.5 + plant * 0.6 - thr * 0.3) - this.hurt * 0.3 * f, q = clamp(this.squash.x, 0.7, 1.25) * (1 - plant * 0.2), X = this.xf.set(x, base, lean, 1 / Math.sqrt(q), q, f), PX = (a: number, b: number): number => X.X(a * tr, b), PY = (a: number, b: number): number => X.Y(a * tr, b) + bob; const C = 0x9a4f30, D = 0x5e3526;
    if (n.ground) this.legs.ground(e.g, dt, x, base, this.vx, 2.1, 0.8, 2); else for (const i of [0, 1] as const) this.legs.air(dt, i, x + (i ? 2.4 : -2.4) * f, base - (i ? 1.4 : 0), 0.3 * f);
    // pack
    if (carry) { const bx = PX(-5.6, -11.4), by = PY(-5.6, -11.4); p.sprite('barrel_powder', bx, by, lean + 0.12 * f, 0.92, 0.92); const fx = PX(-4.6, -17.4), fy = PY(-4.6, -17.4); p.dot(fx, fy, 0.6, 0xfff0c0, 2); e.b.glow(fx, fy, 9 + 2 * Math.sin(t * 40), 0xffb050, 0.8); if (Math.random() < dt * 40) e.parts.spawn(K.SPARK, fx, fy, (Math.random() - 0.5) * 70, -40 - Math.random() * 40, 0.3, 0.45, 0xffd080); }
    else { p.box(PX(-3.6, -9.6), PY(-3.6, -9.6), 4.6, 7.4, lean, 1.2, 0x5a4030); p.box(PX(-3.7, -12.4), PY(-3.7, -12.4), 5, 2, lean, 0.8, 0x76543a); for (let i = 0; i < 3; i++) { const bx = PX(-5.4 + i * 1.5, -14.2 - (i % 2) * 0.8), by = PY(-5.4 + i * 1.5, -14.2 - (i % 2) * 0.8); p.dot(bx, by, 1.35, 0x34303e, 0, 0.5); p.dot(bx + 0.4, by - 1.4, 0.35, 0xffc070, 1.4); } }
    const sx = PX(0.3, -11.2), sy = PY(0.3, -11.2), hx = PX(0, -5.6), hy = PY(0, -5.6);
    // back hand steadies the pick
    let a = f > 0 ? -0.5 : Math.PI + 0.5; const rest = f > 0 ? -1 : Math.PI + 1; a = rest - f * 1.3 * quadOut(w) + f * 2.6 * backOut(s) * (s > 0 ? 1 : 0); const gx = sx + f * (2.4 - w * 2.4 + s * 3.2), gy = sy + 2.4 - w * 5 + s * 1.4, gl = 5; limb(p, sx - f, sy, gx - Math.cos(a) * 2, gy - Math.sin(a) * 2, 3.4, 3.5, f, 1.6, 1.4, 1.1, D, D);
    for (let i = 0; i < 2; i++) { const l = this.legs.f[i], k = i ? 1 : 0.7; limb(p, hx + (i ? 0.9 : -0.9) * f, hy, l.x, l.y - 1.1, 3.1, 3.1, -f, 1.8, 1.5, 1.2, shade(0x4a3a3c, k), shade(0x4a3a3c, k)); p.cap(end.x - 0.3 * f, end.y + 0.2, 1.2, end.x + 1.6 * f, end.y + 0.3, 0.95, shade(0x2c2228, k * 1.2)); }
    p.cap(hx, hy, 3, sx, sy + 0.8, 3.1, C); p.cap(PX(-2.8, -5.4), PY(-2.8, -5.4), 0.8, PX(2.8, -5.4), PY(2.8, -5.4), 0.8, 0x3a2620); p.dot(PX(1.4, -5.4), PY(1.4, -5.4), 0.9, 0xd8b050, 0, 0.8); p.cap(PX(1.8, -11.6), PY(1.8, -11.6), 0.45, PX(-1, -6), PY(-1, -6), 0.45, 0x3a2620);
    const hr = lean * 0.5 + Math.sin(t * 2 + this.seed) * 0.04, qx = PX(1.4, -14.6), qy = PY(1.4, -14.6); p.sprite('sapper_head', qx, qy, hr, f * tr, 1); const lx = qx + Math.cos(hr) * 3.2 * f, ly = qy - 2.2; e.b.glow(lx, ly, 8, 0xffe0a0, 0.45); e.light(lx + f * 8, ly, 46, 0xffd8a0, 0.35);
    // pick + front arm (or the charge in hand)
    if (plant || thr) { const ax = sx + f * (thr ? lerp(3, -4, quadOut(thr)) : 5), ay = sy + (thr ? lerp(2, -6, quadOut(thr)) : 6.5); limb(p, sx + f, sy, ax, ay, 3.7, 3.7, f, 1.7, 1.5, 1.2, C, C); p.sprite('pj_bomb', end.x + f * 0.8, end.y - 1, t * 0, 0.85, 0.85, 0xff8050, 1); e.b.glow(end.x + f * 1.2, end.y - 4, 6 + 4 * Math.sin(t * 40), 0xffb050, 0.8); glint(e, end.x, end.y - 1, Math.max(thr, plant * 0.6)); }
    else { p.sprite('wp_drill1', gx + Math.cos(a) * gl, gy + Math.sin(a) * gl, a, 1, f, 0xc8c0c0, 0); limb(p, sx + f, sy, gx + Math.cos(a) * 1.4, gy + Math.sin(a) * 1.4, 3.6, 3.6, f, 1.75, 1.5, 1.2, C, shade(C, 0.9)); p.dot(end.x, end.y, 1.25, 0xc89070); glint(e, gx + Math.cos(a) * 9, gy + Math.sin(a) * 9, w); }
  }
}
// ───────────────────────── eel: FABRIK-dragged ribbon ─────────────────────────
class Eel extends EnemyRig {
  pts: number[] = new Array(26).fill(0); lens: number[] = new Array(12).fill(2.5); ph = 0; dir = 0;
  override teleport(x: number, y: number, _dx: number, _dy: number, n: EnemyEnt): void { for (let i = 0; i < 13; i++) { this.pts[i * 2] = x - n.face * i * 2.5; this.pts[i * 2 + 1] = y; } }
  draw(e: Env, n: EnemyEnt, x: number, y: number): void {
    const p = enemyPen(e, this, n), { t, dt } = e, sp = Math.hypot(this.vx, this.vy); this.ph += dt * (5 + sp * 0.09); const ch = n.bb.charge ?? 0, C = 0x2f8fb0, L = 0x8ae8ff;
    this.dir = dampAng(this.dir, sp > 8 ? Math.atan2(this.vy, this.vx) : n.aim, 9, dt); const wob = Math.sin(this.ph) * 0.8; const hx = x - Math.sin(this.dir) * wob, hy = y + Math.cos(this.dir) * wob; if (dt > 0) dragChain(this.pts, this.lens, hx, hy); else { this.pts[0] = hx; this.pts[1] = hy; }
    const P = this.pts, N = 13, jx: number[] = [], jy: number[] = [], shk = ch * 0.8; for (let i = 0; i < N; i++) { const a = i ? Math.atan2(P[i * 2 + 1] - P[i * 2 - 1], P[i * 2] - P[i * 2 - 2]) : this.dir + Math.PI, wv = Math.sin(this.ph - i * 0.75) * Math.min(2.1, i * 0.32); jx.push(P[i * 2] - Math.sin(a) * wv + noise1(t * 40 + i, 3) * shk); jy.push(P[i * 2 + 1] + Math.cos(a) * wv + noise1(t * 40 + i, 4) * shk); }
    const rad = (i: number): number => (i === 0 ? 2.5 : 2.75 * Math.sin(Math.min(1, (i + 3.4) / 6) * Math.PI * 0.5) * (1 - (i / N) ** 1.7) + 0.35);
    for (let i = N - 2; i >= 1; i--) { const a = Math.atan2(jy[i + 1] - jy[i], jx[i + 1] - jx[i]), s = Math.cos(a) > 0 ? 1 : -1, fx = Math.sin(a) * s, fy = -Math.cos(a) * s, h = rad(i) + 2.2 * Math.sin(i / N * Math.PI) + 0.4; p.tri(jx[i], jy[i], jx[i + 1], jy[i + 1], jx[i] + fx * h + Math.cos(a), jy[i] + fy * h + Math.sin(a), 0x59c8d8, 0.25 + ch * 0.6); }
    for (let i = N - 1; i > 0; i--) p.cap(jx[i], jy[i], rad(i), jx[i - 1], jy[i - 1], rad(i - 1), i % 3 === 0 ? shade(C, 0.7) : C, 0.05, 0.4); const tl = N - 1; p.tri(jx[tl], jy[tl], jx[tl] * 2 - jx[tl - 1] + 1, jy[tl] * 2 - jy[tl - 1] - 2.4, jx[tl] * 2 - jx[tl - 1] - 0.4, jy[tl] * 2 - jy[tl - 1] + 2.4, 0x59c8d8, 0.3);
    for (let i = 2; i < N - 1; i += 2) { const k = 0.5 + 0.5 * Math.sin(t * 6 - i) + ch * 1.4; p.dot(jx[i], jy[i], 0.6, L, k); if (ch > 0.1) e.b.glow(jx[i], jy[i], 5 + 5 * ch, L, 0.35 * ch); }
    const c = Math.cos(this.dir), s = Math.sin(this.dir), s1 = c < 0 ? -1 : 1, jaw = 0.25 + this.strike * 0.5 + ch * 0.35; p.cap(jx[0], jy[0], 2.4, jx[0] + Math.cos(this.dir - jaw * 0.3 * s1) * 4, jy[0] + Math.sin(this.dir - jaw * 0.3 * s1) * 4, 1, C, 0, 0.4); p.cap(jx[0], jy[0], 1.7, jx[0] + Math.cos(this.dir + jaw * s1) * 3.7, jy[0] + Math.sin(this.dir + jaw * s1) * 3.7, 0.6, shade(C, 0.75), 0, 0.4);
    const ex = jx[0] + c * 1.4 + s * s1, ey = jy[0] + s * 1.4 - c * s1; p.dot(ex, ey, 0.75, ch > 0.05 ? 0xffffff : 0xffe070, 1.8); e.b.glow(ex, ey, 5, 0xffe070, 0.4); if (ch > 0.15) { if (Math.random() < dt * 60 * ch) { const i = 1 + ((Math.random() * 11) | 0), a = Math.random() * 6.28, r = 5 + 9 * ch; bolt(e, jx[i], jy[i], jx[i] + Math.cos(a) * r, jy[i] + Math.sin(a) * r, 0.6, L, 1.2); } e.light(x, y, 60 * ch, L, 0.8 * ch); } else e.light(x, y, 34, L, 0.35);
  }
}
/** jagged additive lightning */
export function bolt(e: Env, x0: number, y0: number, x1: number, y1: number, w: number, c: number, i: number, seed = Math.random() * 1e4): void {
  const d = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.ceil(d / 6)), nx = -(y1 - y0) / (d || 1), ny = (x1 - x0) / (d || 1); let ox = x0, oy = y0;
  for (let k = 1; k <= n; k++) { const u = k / n, j = k < n ? hash(k, seed | 0) * Math.min(6, d * 0.14) : 0, qx = lerp(x0, x1, u) + nx * j, qy = lerp(y0, y1, u) + ny * j; e.b.line(ox, oy, qx, qy, w * 3.2, c, i * 0.35); e.b.line(ox, oy, qx, qy, w, mix(c, 0xffffff, 0.7), i); if (k < n && hash(k, (seed | 0) + 9) > 0.35) e.b.line(qx, qy, qx + nx * j * 1.6 + (x1 - x0) / n * 0.8, qy + ny * j * 1.6 + (y1 - y0) / n * 0.8, w * 0.6, c, i * 0.7); ox = qx; oy = qy; }
}
// ───────────────────────── sentinel ─────────────────────────
class Sentinel extends EnemyRig {
  legs = new Biped(); sh = 1;
  override teleport(x: number, y: number, _dx: number, _dy: number, n: EnemyEnt): void { this.legs.reset(x, y + n.h / 2); }
  draw(e: Env, n: EnemyEnt, x: number, y: number): void {
    const p = enemyPen(e, this, n), { t, dt } = e, f = this.f, tr = this.turn, base = y + n.h / 2, w = this.wind, s = this.strike, B = 0xa8822f, D = 0x5e4824, IR = 0x4c4a54, vent = n.bb.vent > 0; this.sh = damp(this.sh, n.bb.shield ? 1 : 0, 10, dt);
    const run = Math.min(1, Math.abs(this.vx) / 25), bob = Math.abs(Math.sin(this.legs.phase * TAU)) * 1.1 * run, lean = f * (0.04 - w * 0.22 + s * 0.4) - this.hurt * 0.06 * f + (vent ? 0.12 * f : 0), q = clamp(this.squash.x, 0.85, 1.1), X = this.xf.set(x, base, lean, 1 / Math.sqrt(q), q, f), PX = (a: number, b: number): number => X.X(a * tr, b + bob), PY = (a: number, b: number): number => X.Y(a * tr, b + bob);
    if (n.ground) this.legs.ground(e.g, dt, x, base, this.vx, 3.4, 1.05, 2.8); else for (const i of [0, 1] as const) this.legs.air(dt, i, x + (i ? 3.4 : -3.4) * f, base + 0.5, 0.2);
    const sx = PX(0.4, -16.8), sy = PY(0.4, -16.8), hx = PX(0, -8), hy = PY(0, -8), heat = vent ? 1 : 0.35 + w * 0.65, hot = mix(0xff8a30, 0xffe0a0, w * 0.5);
    p.cap(PX(-5, -18), PY(-5, -18), 1.3, PX(-5.6, -24), PY(-5.6, -24), 1.1, IR, 0, 0.7); p.cap(PX(-5.5, -23.6), PY(-5.5, -23.6), 1.6, PX(-5.6, -24.4), PY(-5.6, -24.4), 1.6, D, 0, 0.7); // chimney
    if (Math.random() < dt * (vent ? 60 : 4 + w * 26)) e.parts.spawn(K.SMOKE, PX(-5.6, -25), PY(-5.6, -25), (Math.random() - 0.5) * 16 - f * 6, vent ? -60 : -22, vent ? 1 : 0.8, vent ? 5 : 3, vent ? 0xd8d8e0 : 0x6a6470);
    // mace arm (behind): raised high in the windup, then slams
    const ma = f > 0 ? lerp(0.9, -2.2, quadOut(w)) * (1 - s) + s * 0.55 : Math.PI - (lerp(0.9, -2.2, quadOut(w)) * (1 - s) + s * 0.55), r = 8.6 + s * 3.4, mx = sx + Math.cos(ma) * r, my = sy + Math.sin(ma) * r; limb(p, sx - f * 2.6, sy, mx, my, 6, 6.4, f, 2.6, 2, 1.9, D, shade(B, 0.75), 0, 0.7); const hxx = end.x + Math.cos(ma) * 6, hyy = end.y + Math.sin(ma) * 6; p.cap(end.x - Math.cos(ma) * 2, end.y - Math.sin(ma) * 2, 0.8, hxx, hyy, 0.8, IR, 0, 0.6); p.sprite('pj_gear', hxx, hyy, ma + s * 2, 1.15, 1.15, mix(B, hot, w * 0.6), w); p.dot(hxx, hyy, 2.2, D, 0, 0.7); p.dot(hxx, hyy, 1.1, hot, 0.5 + w * 1.4); glint(e, hxx, hyy, w);
    for (let i = 0; i < 2; i++) { const l = this.legs.f[i], k = i ? 1 : 0.68; limb(p, hx + (i ? 2.1 : -2.1) * f, hy, l.x, l.y - 1.6, 4.4, 4.4, -f, 2.3, 1.7, 1.7, shade(D, k), shade(IR, k), 0, 0.7); p.dot(end.jx, end.jy, 1.8, shade(B, k), 0, 0.8); p.box(end.x + 0.9 * f, end.y + 0.4, 6.4, 2.6, 0, 0.9, shade(B, k * 0.9), 0, 0.7); }
    // boiler torso
    p.cap(hx, hy, 4.4, sx, sy + 2.4, 6.3, shade(B, 0.8), 0, 0.7); p.cap(PX(-5, -9.4), PY(-5, -9.4), 0.7, PX(5, -9.4), PY(5, -9.4), 0.7, B, 0, 0.8); p.cap(PX(-5.6, -17.4), PY(-5.6, -17.4), 0.7, PX(5.8, -17.4), PY(5.8, -17.4), 0.7, B, 0, 0.8); const gx = PX(1, -13.2), gy = PY(1, -13.2); p.dot(gx, gy, 3.1, IR, 0, 0.8); p.disc(gx, gy, 2.3, mix(0x802810, hot, heat), 0.5 + heat); for (let i = -1; i < 2; i++) p.cap(gx + i * 1.2, gy - 2, 0.28, gx + i * 1.2, gy + 2, 0.28, IR, 0, 0.6); e.b.glow(gx, gy, 9 + 7 * heat, hot, 0.3 + 0.35 * heat); e.light(gx + f * 5, gy, 44 + 26 * heat, hot, 0.35 + 0.4 * heat); for (const k of [-1, 1]) p.dot(PX(k * 5.4, -18.4), PY(k * 5.4, -18.4), 2.7, k > 0 ? B : shade(B, 0.75), 0, 0.8);
    p.sprite('sentinel_helm', PX(1.2, -23.4), PY(1.2, -23.4), lean * 0.8 + Math.sin(t * 0.9 + this.seed) * 0.03, 0.88 * f * tr, 0.88, 0xffffff, 1 + w); e.b.glow(PX(4, -23), PY(4, -23), 6 + 4 * w, 0xff5a30, 0.4 + w * 0.5);
    // shield arm
    const k = this.sh, ax = sx + f * lerp(3.4, 8.2, k), ay = sy + lerp(8.2, 4.6, k); limb(p, sx + f * 4.4, sy - 0.8, ax, ay, 4.6, 4.6, f, 2.2, 1.8, 1.7, B, shade(B, 0.85), 0, 0.7); p.sprite('sentinel_shield', ax + f * (0.6 + k * 1.6), ay + 0.6, f * lerp(1.1, 0.06, k), f * lerp(0.85, 0.6, k), 1); if (k > 0.8) e.b.line(ax + f * 4.6, ay - 9, ax + f * 4.6, ay + 10, 0.8, 0xffe0a0, 0.16 + 0.08 * Math.sin(t * 5));
  }
}
// ───────────────────────── cinder ─────────────────────────
class Cinder extends EnemyRig {
  draw(e: Env, n: EnemyEnt, x: number, y: number): void {
    const p = enemyPen(e, this, n), { t, dt } = e, h = n.bb.heat ?? 0.5, w = this.wind, q = clamp(this.squash.x, 0.6, 1.4), R = (3 + 1.5 * h + w * 1.6) * q, C = mix(0xff6a20, 0xffe08a, h * 0.6 + w * 0.3), lx = clamp(-this.vx * 0.045, -7, 7), ly = clamp(-this.vy * 0.03, -4, 4) - 5 - h * 2.4;
    for (let i = 0; i < 5; i++) { const a = t * (1.6 + w * 5) + i * TAU / 5, rr = R + 3.4 + Math.sin(t * 2 + i) * 0.7 - w * 2, z = Math.sin(a + 0.8); if (z < 0) p.box(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.42, 2.6, 2, a, 0.5, 0x2a2228, 0.15); }
    for (let i = 3; i >= 0; i--) { const u = i / 3, s = noise1(t * 6 + i * 3, this.seed) * 1.5 * u; p.cap(x + lx * u * 0.5, y + ly * u * 0.4, R * (1 - u * 0.45), x + lx * u + s, y + ly * u - 0.6, R * (0.72 - u * 0.62), mix(C, 0xc83010, u * 0.75), 1 - u * 0.2); }
    p.dot(x, y + 0.4, R * 0.62, mix(C, 0xffffff, 0.55), 1.8); const f = this.f, ex = f * 0.9; for (const s of [-1, 1]) p.cap(x + ex + s * 1.35, y - 0.6 + s * 0.12 * f, 0.55, x + ex + s * 1.35, y + 0.5, 0.45, 0x2a0c08); p.cap(x + ex - 0.9, y + 1.8, 0.3, x + ex + 0.9, y + 1.8, 0.3 + w, 0x2a0c08);
    for (let i = 0; i < 5; i++) { const a = t * (1.6 + w * 5) + i * TAU / 5, rr = R + 3.4 + Math.sin(t * 2 + i) * 0.7 - w * 2; if (Math.sin(a + 0.8) >= 0) p.box(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.42, 2.8, 2.2, a, 0.5, 0x3a2c30, 0.2); }
    e.b.glow(x, y, 15 + 8 * h + 10 * w, C, 0.45 + 0.3 * w); e.light(x, y, 62 + 36 * h + 30 * w, 0xff8a40, 0.75 + 0.4 * w); if (w > 0) glint(e, x, y, w); if (Math.random() < dt * (14 + 30 * w)) e.parts.spawn(K.EMBER, x + (Math.random() - 0.5) * R * 2, y, (Math.random() - 0.5) * 16, -20, 0.8, 0.7, C);
  }
}
class Generic extends EnemyRig { draw(e: Env, n: EnemyEnt, x: number, y: number): void { const p = enemyPen(e, this, n); p.cap(x, y - n.h * 0.2, n.w * 0.45, x, y + n.h * 0.2, n.w * 0.45, ENEMIES[n.type]?.color ?? 0xb04060); p.dot(x + n.face * n.w * 0.2, y - n.h * 0.2, 1, EYE, 1.6); } }
export const RIGS: Record<string, new (seed: number) => EnemyRig> = { husk: Husk, moth: Moth, skitter: Skitter, alchemist: Alchemist, sapper: Sapper, eel: Eel, sentinel: Sentinel, cinder: Cinder };
export { Generic };
export function eliteAura(e: Env, n: EnemyEnt, x: number, y: number): void {
  const c = ELITE_COLOR[n.elite]; if (!c) return; const t = e.t, r = Math.max(n.w, n.h) * 0.75; e.b.glow(x, y, r * 2.1, c, 0.2 + 0.05 * Math.sin(t * 4)); const cy = y - n.h / 2 - 7; // crown pip
  for (const s of [-1, 0, 1]) e.b.line(x + s * 2.2, cy + 1.6, x + s * 2.9, cy - 1.8 - (s ? 0 : 1), 0.9, c, 0.95); e.b.line(x - 2.6, cy + 1.8, x + 2.6, cy + 1.8, 0.9, c, 0.95);
  if (Math.random() < e.dt * 9) { const a = Math.random() * 6.28; e.parts.spawn(n.elite === 1 ? K.EMBER : K.MOTE, x + Math.cos(a) * r, y + Math.sin(a) * r, 0, -14, 0.9, 0.65, c); }
}
