/** Procedural rigs for the rank and file. Each holds only cosmetic state and can be dropped/rebuilt at any time. */
import type { EnemyEnt } from '../../core/types';
import { ENEMIES } from '../../data/enemies';
import { M } from '../../core/materials';
import { backOut, clamp, clamp01, cubicOut, damp, dampAng, lerp, quadOut, Spring } from '../ease';
import { track } from '../tween';
import { dragChain } from '../ik';
import { cloth, chain, type Verlet } from '../verlet';
import { hash, mix, noise1, ray, shade, TAU, type Pen } from '../util';
import { arm, bead, chunk, drape, Fr, lock, mass, reach, ribbon, skin, taper, tip } from '../bezier';
import { K, matColor } from '../particles';
import { Biped, type Env } from './common';

export const ELITE_COLOR = [0, 0xff7a30, 0xff3a4a, 0x8ae0ff, 0xe8ff60, 0xb8c8e0];
export const WARN = 0xff4a3a, EYE = 0xff4f8a;
export abstract class EnemyRig {
  x = NaN; y = 0; vx = 0; vy = 0; squash = new Spring(1, 1, 5, 0.3); fr = new Fr(); hd = new Fr(); face = 1; hurt = 0; age = 0; hpLag = 1; seen = 0; wind = 0; strike = 0; hop = 0;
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
    const lean = f * (0.2 + 0.1 * run - quadOut(w) * 0.62 + quadOut(s) * 0.75) + this.sway * 0.09 - this.hurt * 0.35 * f, q = clamp(this.squash.x, 0.65, 1.3) * (1 - w * 0.1), F = this.fr.set(x, base, lean, f * tr / Math.sqrt(q), q), u = sh * 0.6, sd = Math.sin(this.seed * 5.1);
    if (n.ground) this.legs.ground(e.g, dt, x, base, this.vx, 1.9, 0.86, 1.9); else for (const i of [0, 1] as const) this.legs.air(dt, i, x + (i ? 2.4 : -2.6) * f, base + (i ? -1 : 0.5), 0.3 * f);
    const C = mix(0xa67c50, 0x9a6a5a, 0.5 + sd * 0.5), D = 0x6b4a34, W = 0xcdaa7c, hang = 6.6 + Math.sin(t * 2 + this.seed) * 0.4, sx = F.X(1.6, -11.6), sy = F.Y(1.6, -11.6) + u, bx = F.X(-1.6, -12.4), by = F.Y(-1.6, -12.4) + u;
    // far arm drags, withered and longer than it should be
    arm(p, bx, by, bx - f * (1.2 - this.sway * 2) + f * s * 8, by + lerp(hang + 1, -2.4, w) * (1 - s) + s * 2.6, 4.7, 5, f, 1.35, 0.8, 0.6, shade(D, 0.8), { fold: 1 }); claws(p, tip.x, tip.y, tip.a, f, 0.85, shade(D, 0.95));
    for (let i = 0; i < 2; i++) { const l = this.legs.f[i], k = i ? 1 : 0.62; arm(p, F.X(i ? 0.6 : -1.1, -6.4), F.Y(i ? 0.6 : -1.1, -6.4) + u * 0.5, l.x, l.y - 1, 3.5, 3.5, -f, i ? 1.7 : 1.5, 1, 0.62, shade(C, 0.72 * k), { fold: i ? 1 : 0 }); mass(p, G.set(l.x, l.y, l.ang, f), [-1.1, -1.5, 0, -1.2, -0.2, 0, 0.6, 0.1, 0, i ? 2.6 : 2.1, 0, 1, 1.6, -0.75, 0, 0.7, -1.5, 0], shade(D, 0.85 * k)); }
    this.rag.hold(0, F.X(-2.4, -12), F.Y(-2.4, -12)); this.rag.wind = -this.vx * 1.2 + e.wind * 50; this.rag.step(dt); ribbon(p, this.rag.x, this.rag.y, 5, (i) => [0.9, 0.6, 0.75, 0.4, 0][i], (i) => [0.6, 0.7, 0.35, 0.45, 0][i], shade(W, 0.7));
    // hunched trunk: hump high at the back, near shoulder slumped, caved-in belly, shredded hem
    const T = (k: number[]): number[] => k.map((v, i) => (i % 3 === 1 && v < -8 ? v + u : v));
    mass(p, F, T([0.8, -14, 0, -2, -13.9, 0, -3.7, -11.2, 0, -2.6, -7.2, 0, -3.8, -2.6, 1, -1.9, -3.9, 0, -0.8, -1.9, 1, 0.3, -4.1, 0, 1.9, -2.9, 1, 1.5, -6.6, 0, 0.7, -8.4, 0, 3, -10.2, 0, 3, -12.4, 0]), C);
    mass(p, F, T([-2.4, -13.4, 1, -1.6, -11, 0, -1.4, -7.8, 0, -1.9, -4.2, 1, -3.5, -3, 1, -2.4, -7.2, 0, -3.5, -11.2, 0]), shade(C, 0.58), 0, 0, 0.9);
    // ribs and wrappings, all tapering, none parallel
    taper(p, F, 2.7, -11.4 + u, 0.2, -10.3 + u, 0.34, 0.3, shade(C, 0.6)); taper(p, F, 2.6, -10.3 + u, 0.4, -9.3 + u, 0.28, 0.25, shade(C, 0.6));
    taper(p, F, -3.4, -11.5 + u, 2.6, -13 + u, 0.62, 0.5, W); taper(p, F, -2.9, -8.6 + u, 1, -7.6, 0.5, 0.35, shade(W, 0.86)); taper(p, F, -2.5, -7 + u, 1.5, -6.7, 0.68, 0.4, W); taper(p, F, -1.4, -6, -2.6, -3.2, 0.3, 0.2, shade(C, 0.5)); taper(p, F, 0.9, -6, 1.4, -3.4, 0.24, -0.15, shade(C, 0.6));
    // head: slack jaw, one burning socket, the other sewn shut, a few lank strands
    const nod = Math.sin(t * 1.7 + this.seed) * 0.08 + this.hurt * -0.3, H = this.hd.on(F, 1.4, -13.2 + u * 1.1, nod + (1 - w) * 0.1 - lean * f * 0.35), ec = mix(0xffa040, WARN, w), jaw = 0.5 + w * 1.1 + s * 0.8, str = -this.vx * f * 0.012;
    lock(p, H, -1.4, -3.6, 0.7, -3.6 + str, -3.4, -3.9 + str * 1.6, 0.9, 0x3a2a2c); lock(p, H, -1.1, -2.6, 0.5, -2.4 + str, -0.8, -2.2 + str, 2.4 + sd, 0x54403a);
    mass(p, H, [0.4, -1.4, 0, 2.6, -1.2, 0, 3.1 - jaw * 0.2, 0.2 + jaw, 0, 1.7, 0.9 + jaw, 0, 0.2, 0.2, 0], shade(C, 0.66)); mass(p, H, [0.9, -1.2, 1, 2.9, -1.4, 1, 2.6, 0.1 + jaw * 0.8, 0, 1.5, 0.1 + jaw * 0.6, 0], 0x1a0e14, 0, 0, 0.2);
    mass(p, H, [-2, -2.3, 0, -1.8, -4.3, 0, 0.6, -5.4, 0, 2.7, -4.3, 0, 3, -3, 0, 3.7, -2, 1, 3, -1.2, 0, 1.2, -0.9, 0, -0.6, -0.6, 0], C); mass(p, H, [-1.8, -3.8, 1, -0.6, -2.6, 0, 0.8, -1.4, 0, 1.2, -0.9, 0, -0.6, -0.6, 0, -1.9, -2.2, 0], shade(C, 0.62), 0, 0, 0.8);
    taper(p, H, -1.9, -3.2, 2.9, -4.1, 0.62, -0.35, W); taper(p, H, 2.5, -4.6, 3.3, -1.7, 0.24, -0.1, shade(W, 0.8));
    mass(p, H, [0.4, -2.7, 0, 1.2, -3.5, 0, 2.2, -2.9, 0, 1.8, -1.9, 0, 0.8, -1.9, 0], 0x1a0e14, 0, 0, 0.2); bead(p, H, 1.4, -2.65, 0.55 + w * 0.3, ec, 1.7); taper(p, H, 2.5, -2.9, 3.1, -2.5, 0.2, 0.08, 0x1a0e14);
    lock(p, H, 0.6, -5, 0.6, 2.4 + str * 0.6, -5.6, 3.4 + str, -3.6 + sd * 0.5, 0x3a2a2c); lock(p, H, -0.4, -5, 0.45, -2 + str, -6.4, -3.4 + str * 1.5, -5.4, 0x54403a);
    const ex = H.X(1.4, -2.65), ey = H.Y(1.4, -2.65); e.b.glow(ex, ey, 5 + 6 * w, ec, 0.35 + 0.5 * w);
    // striking arm
    const ax = sx + f * (lerp(2.4 - this.sway * 1.8, -5.4, quadOut(w)) + backOut(s) * 13), ay = sy + lerp(hang, -5.6, quadOut(w)) * (1 - s) + s * 3; arm(p, sx, sy, ax, ay, 4.9, 5.2, f * (w > 0.3 ? -1 : 1), 1.85, 1.1, 0.8, shade(C, 1.14), { fold: 2 }); const hx = tip.x, hy = tip.y, ja = tip.a, jx = tip.jx, jy = tip.jy; taper(p, null, lerp(jx, hx, 0.45) - Math.sin(ja) * 1, lerp(jy, hy, 0.45) + Math.cos(ja) * 1, lerp(jx, hx, 0.8) + Math.sin(ja) * 0.9, lerp(jy, hy, 0.8) - Math.cos(ja) * 0.9, 0.4, 0.2, W); claws(p, hx, hy, ja, f, 1.1, 0xe0c8a0); glint(e, hx, hy, w);
    if (dt > 0 && Math.random() < dt * 5) e.parts.spawn(K.BLOOD, F.X(0, -6) + (Math.random() - 0.5) * 3, F.Y(0, -6) - 3, 0, 6, 0.8, 0.45, 0xd9a860);
  }
}
const G = new Fr();
/** gaunt hand with three claws of different length and a hooked thumb */
function claws(p: Pen, x: number, y: number, a: number, f: number, k: number, c: number): void {
  const m = G.set(x, y, a, k, k * f); lock(p, m, 0.4, 0.5, 0.45, 1.9, 1.4, 3, 1, shade(c, 0.75)); mass(p, m, [-0.7, -0.7, 0, 0.5, -1.05, 0, 1.4, -0.4, 0, 1, 0.7, 0, -0.6, 0.65, 0], shade(c, 0.78));
  lock(p, m, 0.7, -0.6, 0.42, 2.2, -1.5, 3.5, -0.9, c, 0, 0.3); lock(p, m, 0.9, 0, 0.46, 2.6, -0.3, 4.2, 0.6, shade(c, 1.1), 0, 0.3); lock(p, m, 0, -0.7, 0.34, 0.7, -1.8, 1.7, -2.1, shade(c, 0.9), 0, 0.3);
}

/** closed fist round a haft */
export function fist(p: Pen, x: number, y: number, a: number, f: number, k: number, c: number, metal = 0): void { const m = G.set(x, y, a, k, k * f); mass(p, m, [-0.8, -0.8, 0, 0.5, -1.2, 0, 1.4, -0.5, 0, 1.2, 0.7, 0, 0.3, 1.05, 0, -0.8, 0.7, 0], c, 0, metal); taper(p, m, 0.4, 0.8, 1.2, -0.3, 0.2, 0.1, shade(c, 0.55), 0, metal); }
// ───────────────────────── moth ─────────────────────────
class Moth extends EnemyRig {
  rot = 0; flap = Math.random() * 6;
  draw(e: Env, n: EnemyEnt, x: number, y: number): void {
    const p = enemyPen(e, this, n), { dt } = e, dive = n.state === 'dive' || n.state === 'attack', w = this.wind; this.flap += dt * (dive ? 14 : 30 + Math.abs(this.vy) * 0.08); const f = this.f;
    this.rot = dampAng(this.rot, dive ? n.aim - (f < 0 ? Math.PI : 0) : clamp(this.vx * 0.004, -0.5, 0.5) + 0.2 * f, 10, dt); const X = this.fr.set(x, y, this.rot, clamp(this.squash.x, 0.7, 1.3) * f, 1), A = 0xd8c8a8, B = 0x8a6a4a, tone = 0xc8b48c, fl = dive ? -0.9 : Math.sin(this.flap);
    // wings: forewing long and hooked, hindwing short and scalloped; the far pair is smaller, darker and a beat late
    for (const far of [1, 0]) { const k = far ? 0.6 : 1, u = (far ? Math.sin(this.flap - 0.5) * 0.85 * (dive ? 0 : 1) + (dive ? -0.8 : 0) : fl) * 6.6, z = far ? 1.3 : 0, tn = shade(tone, k), bn = shade(B, k * 1.05);
      mass(p, X, [-0.4 + z, 0.2, 0, -2.6 + z, 0.2 - u * 0.5, 0, -6.2 + z, 0.6 - u * 0.62, 1, -5.4 + z, 1.6 - u * 0.3, 0, -5.9 + z, 2.7 - u * 0.12, 1, -3 + z, 2, 0], bn);
      mass(p, X, [0.9 + z, -0.7, 0, 0.7 + z, -1.2 - u * 0.62, 0, -0.9 + z, -1.6 - u * 1.12, 1, -3 + z, -1.1 - u * 0.95, 0, -5.8 + z * 1.4, -0.9 - u * 0.82, 1, -4.3 + z, -0.2 - u * 0.5, 0, -2.6 + z, 0.4, 0], tn);
      taper(p, X, 0.5 + z, -0.9, -1.2 + z, -1.4 - u * 1.02, 0.3, -0.3, shade(tn, 0.6)); taper(p, X, -0.4 + z, -0.6, -4.4 + z, -0.8 - u * 0.72, 0.22, 0.2, shade(tn, 0.7)); bead(p, X, -1.7 + z, -0.8 - u * 0.62, far ? 0.6 : 0.85, far ? shade(EYE, 0.6) : EYE, 0.6); }
    // body: segmented abdomen as one tapering mass, ruff of uneven fur, small head
    mass(p, X, [0.8, -1.3, 0, -1.6, -0.9, 0, -3.4, 0.5, 0, -4.7, 1.9, 1, -2.6, 2, 0, -0.4, 1.4, 0], B); taper(p, X, -1.2, -0.9, -1.6, 1.6, 0.24, 0.2, shade(B, 0.6)); taper(p, X, -2.5, -0.2, -2.7, 1.8, 0.2, 0.15, shade(B, 0.6));
    mass(p, X, [1.5, -1.7, 0, 0.2, -2.1, 0, -1, -1.2, 0, -1.7, 0.4, 1, -0.7, 0.6, 0, -0.6, 2, 1, 0.3, 1.4, 0, 0.9, 2.4, 1, 1.6, 1, 0, 2, -0.4, 0], A); mass(p, X, [-0.9, -0.2, 1, 0.4, 0.4, 0, 1.6, 0.5, 0, 0.9, 2.2, 1, 0.3, 1.3, 0, -0.5, 1.8, 1, -0.7, 0.6, 0], shade(A, 0.68), 0, 0, 0.7);
    mass(p, X, [1.1, -0.9, 0, 2.3, -1.5, 0, 3.3, -0.5, 0, 3.2, 0.7, 1, 2, 1, 0, 1.2, 0.5, 0], shade(A, 0.84)); const wv = Math.sin(this.flap * 0.4) * 0.3; lock(p, X, 2.5, -1, 0.3, 4.4, -2.3, 4.6, -4 + wv, A); lock(p, X, 2, -1.2, 0.26, 3, -3, 2.6, -4.6 - wv, shade(A, 0.7));
    const ex = X.X(2.6, -0.15), ey = X.Y(2.6, -0.15), ec = w > 0.05 ? WARN : EYE; bead(p, X, 2.6, -0.15, 0.68, ec, 1.6); bead(p, X, 3.15, -0.35, 0.3, ec, 1.3); e.b.glow(ex, ey, 3.5 + 5 * w, ec, 0.35 + w * 0.6);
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
      const hipx = bx + tx * off * 0.27, hipy = by + ty * off * 0.27, dark = side ? 1 : 0.55; reach(hipx, hipy, l.x, l.y, 6, 7.4, off > 0 ? -1 : 1); { const { x: qx, y: qy, jx, jy } = tip; skin(p, hipx, hipy, jx, jy, qx, qy, 1.15, 0.72, 0.16, shade(0x7a5a8a, dark), { metal: 0.2, shade: 0.62 }); lock(p, null, jx, jy, 0.36, jx + nx * 1 - tx * Math.sign(off) * 0.2, jy + ny * 1 - ty * Math.sign(off) * 0.2, jx + nx * (1.7 + (i % 3) * 0.5) + tx * Math.sign(off) * 0.8, jy + ny * (1.7 + (i % 3) * 0.5) + ty * Math.sign(off) * 0.8, shade(0xa888b0, dark), 0, 0.3); }
      if (i === 3) { // body between the two leg rows
        const ab = (1 + 0.08 * Math.sin(t * 5 + this.seed) + w * 0.12) * clamp(this.squash.x, 0.7, 1.3), B = this.fr; B.a = tx * f; B.b = ty * f; B.c = -nx; B.d = -ny; B.e = bx; B.f = by; const P = (a: number, b: number): [number, number] => [B.X(a, b), B.Y(a, b)], z = ab, eg = mix(EYE, WARN, w); // +y points at the surface
        for (const [a, b, l, g] of [[-6.6, -3.2, 2.4, -1], [-4.6, -4.6, 1.7, 0.2], [-2.6, -4.2, 2.2, 0.8]]) lock(p, B, a * z, b * z + 0.8, 0.42, a * z + g * 0.3, b * z - l * 0.6, a * z + g * 1.4 - 0.5, b * z - l, shade(C, 0.75));
        mass(p, B, [-1, 0.6, 0, -1.4, -2.4 * z, 0, -4.4, -4.7 * z - w, 0, -7.6 * z, -3.4 * z - w, 0, -8.7 * z, -0.6, 0, -6.4 * z, 1.7 * z, 0, -3.4, 1.9 * z, 0], C, 0, 0.1); mass(p, B, [-1.2, 0.6, 1, -3.6, -0.2, 0, -6.6 * z, 0.2, 0, -8.5 * z, -0.8, 1, -6.4 * z, 1.6 * z, 0, -3.4, 1.8 * z, 0], shade(C, 0.55), 0, 0, 0.8);
        mass(p, B, [-6 * z, -3.6 * z, 1, -4.4, -3.9 * z, 0, -4.5, -2.6 * z, 0, -3.7, -1.3 * z, 1, -5.2, -1.2 * z, 0, -5.9 * z, -1.7 * z, 1, -5.1, -2.5 * z, 0], 0xffb45a, 0.7, 0, 0.5); taper(p, B, -7.6 * z, -2.6 * z, -7.2 * z, 0.4, 0.3, 0.3, shade(C, 1.3)); taper(p, B, -3, -3.4 * z, -2.8, -0.6, 0.26, -0.3, shade(C, 0.6));
        mass(p, B, [-2, -1.9, 0, 0.6, -2.9, 0, 3.2, -2.6 - w * 0.5, 0, 5.2, -1.4 - w * 0.6, 0, 5.4, 0.4, 0, 3.4, 1.3, 0, -0.6, 1.4, 0], shade(C, 0.84)); mass(p, B, [-1.6, 0.4, 1, 1.4, 0.1, 0, 5.2, 0.2, 1, 3.4, 1.25, 0, -0.6, 1.35, 0], shade(C, 0.48), 0, 0, 0.7); lock(p, B, 1.6, -2.4, 0.5, 2.4, -4, 1.2, -4.9, shade(C, 0.7));
        for (const [a, b, r0] of [[4.5, -1, 0.72], [3.5, -1.9, 0.5], [5.1, -0.1, 0.42], [2.5, -2.2, 0.3], [4.2, 0, 0.26]]) bead(p, B, a, b - w * 0.5, r0 * (1 + w * 0.5), eg, 1.7); const g = P(4.5, -0.9); e.b.glow(g[0], g[1], 6 + 7 * w, eg, 0.4 + 0.5 * w);
        const open = 0.5 + w * 1.4 + this.strike; lock(p, B, 4.6, 0.5, 0.65, 6.4, 0.2 - open * 0.5, 7.7, 1 - open * 0.5, 0xe8d8c8, 0, 0.2); lock(p, B, 4.1, 0.8, 0.55, 5, 1.6 + open * 0.5, 6.7, 1.7 + open * 0.7, shade(0xe8d8c8, 0.72), 0, 0.2);
        if (w > 0) { const g2 = P(5.6, 0); glint(e, g2[0], g2[1], w); }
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
    const lean = f * (0.05 - thr * 0.35 + (n.state === 'recover' || n.state === 'attack' ? 0.22 : 0)) - this.hurt * 0.3 * f + this.vx * 0.0015, q = clamp(this.squash.x, 0.7, 1.25), X = this.fr.set(x, base, lean, f * tr / Math.sqrt(q), q), PX = (a: number, b: number): number => X.X(a, b), PY = (a: number, b: number): number => X.Y(a, b) + bob; const R = 0x3f6b48, RD = 0x2a4634, TR = 0xc2953f; X.f += bob;
    if (n.ground) this.legs.ground(e.g, dt, x, base, this.vx, 1.6, 0.7, 1.2); else for (const i of [0, 1] as const) this.legs.air(dt, i, x + (i ? 1.4 : -1.8) * f, base + 0.4, 0.3);
    for (let i = 0; i < 2; i++) { const l = this.legs.f[i]; arm(p, X.X(i ? 0.8 : -1, -8), X.Y(i ? 0.8 : -1, -8), l.x, l.y - 1.4, 3.7, 3.7, -f, 1.7, 1.25, 0.95, i ? 0x33402f : 0x212b22, { fold: i ? 2 : 1 }); mass(p, G.set(l.x, l.y, l.ang, f), [-1.4, -2.4, 0, -1.4, -0.1, 0, 1, 0.1, 0, i ? 3 : 2.5, -0.5, 1, 1.6, -1.3, 0, 0.9, -2.6, 0], i ? 0x3a2a34 : 0x241a24); }
    const sx = X.X(0.9, -12.4), sy = X.Y(0.9, -12.4), bx = X.X(-1.6, -13), by = X.Y(-1.6, -13); arm(p, bx, by, bx - f * 1.7, by + 5.6, 3.6, 3.6, f, 1.6, 1.4, 1.1, shade(RD, 0.8), { flare: 1.5, fold: 1 }); mass(p, G.set(tip.x, tip.y, 1.57, 1, f), [-0.5, -0.6, 0, 0.9, -0.9, 0, 1.9, -0.2, 1, 1, 0.7, 0, -0.5, 0.6, 0], 0x241a20);
    for (let c = 0; c < 6; c++) { const u = c / 5; this.robe.hold(c, X.X(lerp(-3.1, 2.7, u), -9.4 - Math.sin(u * Math.PI) * 0.4), X.Y(lerp(-3.1, 2.7, u), -9.4 + (1 - u) * 0.5)); } this.robe.wind = -this.vx * 1.5 + e.wind * 30; this.robe.step(dt); drape(p, this.robe, 6, 5, R, shade(TR, 0.85), { jag: 0.3 });
    // trunk: a stoop with a satchel hump behind, near shoulder pushed up, a sash that never sits level
    mass(p, X, [-0.8, -14.8, 0, -3.1, -14, 0, -4, -11.6, 0, -3.4, -9, 0, -0.4, -7.9, 0, 2.8, -8.8, 0, 3.2, -11, 0, 2.7, -13.4, 0, 1.2, -14.6, 0], R); mass(p, X, [-3, -13.8, 1, -1.9, -12, 0, -1.7, -9.6, 0, -2, -8.2, 1, -3.3, -9, 0, -3.8, -11.6, 0], shade(R, 0.55), 0, 0, 0.8);
    taper(p, X, 2.4, -12.2, -0.2, -10.2, 0.34, 0.35, shade(R, 0.62)); taper(p, X, 2.8, -10.6, 1, -9.4, 0.26, 0.2, shade(R, 0.68)); mass(p, X, [-3.3, -9.9, 1, -0.4, -8.9, 0, 3, -9.7, 1, 2.9, -8.6, 0, -0.2, -7.6, 0, -3.5, -8.6, 0], 0x5a3524, 0, 0, 0.6); taper(p, X, -3.2, -13.6, 2.4, -9, 0.5, -0.35, 0x6e4430);
    { const V = [0x9be22d, 0xff7a40, 0x59b8e8]; for (let i = 0; i < 3; i++) { const a = [-1.5, 0.3, 1.8][i], b = [-11.9, -10.7, -9.6][i], h = [1.7, 2.3, 1.4][i]; mass(p, X, [a - 0.35, b, 1, a + 0.35, b - 0.05, 1, a + 0.75, b + h * 0.6, 0, a + 0.2, b + h, 0, a - 0.65, b + h * 0.75, 0], V[i], 0.9); } }
    // hood with a fallen tip, grey hair escaping one side, beaked mask with one big lens and one pinhole
    const H = this.hd.on(X, 0.4, -13.8, Math.sin(t * 1.3 + this.seed) * 0.05 + (n.state === 'flee' ? 0.15 : 0)), dr = -this.vx * f * 0.012 + Math.sin(t * 2.3 + this.seed) * 0.2;
    lock(p, H, -2, -5.2, 1.7, -4.6 + dr, -6.4, -6.4 + dr * 2, -2.6, RD); mass(p, H, [1.4, 0.6, 0, -1.4, 0.8, 0, -3.2, -1.2, 0, -3.1, -4.2, 0, -1, -6.8, 0, 1.6, -6.7, 0, 3.4, -4.7, 1, 2.6, -2.4, 0, 2.6, -0.6, 0], RD); mass(p, H, [0.3, -5.4, 0, 2.6, -5, 0, 2.8, -1.4, 0, 1, -0.2, 0, -0.6, -2.4, 0], shade(RD, 0.42), 0, 0, 0.3); taper(p, H, -2.2, -4.6, -0.8, -0.2, 0.42, 0.5, shade(RD, 0.6)); taper(p, H, -1.6, -5.8, 1.8, -6.2, 0.36, -0.3, shade(RD, 1.35));
    lock(p, H, 0.3, -1.4, 0.7, -0.2 + dr, 0.8, 1 + dr * 2, 3.4, 0xb8b0a4); lock(p, H, 0.9, -1.2, 0.5, 1.4 + dr, 0.8, 2.1 + dr * 2, 2.3, 0x8e8680);
    const lens = 0x9be22d; mass(p, H, [0.3, -4.3, 0, 1.9, -5, 0, 3.4, -3.9, 0, 5.2, -2.7, 0, 6.9, 0.7, 1, 4.6, -0.6, 0, 2.4, -0.4, 0, 0.6, -1.3, 0], 0xdccca4); mass(p, H, [0.5, -1.6, 1, 2.8, -1.7, 0, 5, -1.6, 0, 6.8, 0.6, 1, 4.6, -0.6, 0, 2.4, -0.4, 0], 0x9a8860, 0, 0, 0.7); taper(p, H, 3.6, -2.7, 6, -0.6, 0.2, -0.2, 0x7a6844);
    bead(p, H, 1.9, -3.2, 1.25, TR, 0, 0.8); bead(p, H, 2, -3.2, 0.82, lens, 1); bead(p, H, 3.6, -3.5, 0.4, 0x3a2a20); bead(p, H, 3.65, -3.5, 0.2, lens, 1); e.b.glow(H.X(2, -3.2), H.Y(2, -3.2), 5, lens, 0.3);
    // flask arm
    const mat = n.bb.flask ?? M.ACID, fc = cast ? 0xff8ac0 : mat === M.OIL ? 0x8a6aa8 : mat ? matColor(mat) : 0x9be22d, k = Math.max(thr, cast); let ax = sx + f * lerp(3.6, -4.4, quadOut(thr)), ay = sy + lerp(3.4, -5.6, quadOut(thr)); if (cast) { ax = sx + f * 2.4; ay = sy + lerp(3, -4, quadOut(cast)); } if (n.state === 'recover' && n.stT < 14) { const u = cubicOut(n.stT / 14); ax = sx + f * lerp(-4, 6.4, u); ay = sy + lerp(-5, 2.2, u); }
    reach(sx, sy, ax, ay, 3.7, 3.7, f * (thr > 0.2 ? -1 : 1)); const end = { x: tip.x, y: tip.y }; { const { jx, jy, a } = tip; mass(p, G.set(end.x, end.y, a, 1, f), [-0.6, -0.7, 0, 0.9, -1.15, 0, 1.9, -0.3, 0, 1.1, 0.85, 0, -0.6, 0.7, 0], 0x4a3634); skin(p, sx, sy, jx, jy, end.x, end.y, 1.95, 1.45, 1.1, shade(R, 1.16), { flare: 1.6, fold: 2 }); mass(p, X, [-0.7, -13.5, 0, 0.9, -14.9, 0, 3.1, -13.7, 0, 3.4, -11.6, 1, 1.9, -12.2, 0, 0.6, -11.3, 1, -0.2, -12.2, 0], shade(TR, 0.8), 0, 0.2); }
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
    const lean = f * (0.14 + (carry ? 0.2 : 0) - w * 0.4 + s * 0.5 + plant * 0.6 - thr * 0.3) - this.hurt * 0.3 * f, q = clamp(this.squash.x, 0.7, 1.25) * (1 - plant * 0.2), X = this.fr.set(x, base + bob, lean, f * tr / Math.sqrt(q), q), PX = (a: number, b: number): number => X.X(a, b), PY = (a: number, b: number): number => X.Y(a, b); const C = 0x9a4f30, D = 0x5e3526;
    if (n.ground) this.legs.ground(e.g, dt, x, base, this.vx, 2.1, 0.8, 2); else for (const i of [0, 1] as const) this.legs.air(dt, i, x + (i ? 2.4 : -2.4) * f, base - (i ? 1.4 : 0), 0.3 * f);
    // pack
    if (carry) { const bx = PX(-5.6, -11.4), by = PY(-5.6, -11.4); p.sprite('barrel_powder', bx, by, lean + 0.12 * f, 0.92, 0.92); const fx = PX(-4.6, -17.4), fy = PY(-4.6, -17.4); bead(p, null, fx, fy, 0.7, 0xfff0c0, 2); e.b.glow(fx, fy, 9 + 2 * Math.sin(t * 40), 0xffb050, 0.8); if (Math.random() < dt * 40) e.parts.spawn(K.SPARK, fx, fy, (Math.random() - 0.5) * 70, -40 - Math.random() * 40, 0.3, 0.45, 0xffd080); }
    else { lock(p, X, -4.6, -12, 0.5, -6.4, -14.6, -8.2, -14.8, 0x76543a); mass(p, X, [-1.2, -13, 0, -4.4, -13.9, 0, -6.6, -12.2, 0, -6.4, -8.2, 0, -5.2, -5.7, 0, -1.8, -6, 0], 0x5a4030); mass(p, X, [-1.4, -13.2, 0, -4.6, -14.1, 0, -7, -11.6, 1, -5.2, -11, 0, -3.8, -10, 1, -1.6, -11.2, 0], 0x7a583c); taper(p, X, -5.6, -10.6, -5.2, -6.4, 0.34, 0.3, 0x3a2820); for (let i = 0; i < 3; i++) { const a = [-5.6, -3.9, -2.6][i], b = [-14.1, -15.1, -14.3][i], r = [1.25, 1.5, 1][i]; bead(p, X, a, b, r, 0x34303e, 0, 0.5); taper(p, X, a + 0.2, b - r * 0.7, a + 1, b - r - 1.2, 0.2, 0.2, 0xffc070, 1.2); } }
    const sx = PX(1, -10.8), sy = PY(1, -10.8), bx = PX(-1.7, -11.6), by = PY(-1.7, -11.6);
    // back hand steadies the pick
    let a = f > 0 ? -0.5 : Math.PI + 0.5; const rest = f > 0 ? -1 : Math.PI + 1; a = rest - f * 1.3 * quadOut(w) + f * 2.6 * backOut(s) * (s > 0 ? 1 : 0); const gx = sx + f * (2.4 - w * 2.4 + s * 3.2), gy = sy + 2.4 - w * 5 + s * 1.4, gl = 5; arm(p, bx, by, gx - Math.cos(a) * 2, gy - Math.sin(a) * 2, 3.6, 3.7, f, 1.7, 1.3, 1, shade(D, 0.8), { fold: 1 }); fist(p, tip.x, tip.y, a, f, 0.95, 0x8a5a44);
    for (let i = 0; i < 2; i++) { const l = this.legs.f[i], k = i ? 1 : 0.62; arm(p, PX(i ? 1 : -1.3, -5.8), PY(i ? 1 : -1.3, -5.8), l.x, l.y - 1.5, 3.1, 3.1, -f, i ? 2.2 : 2, 1.6, 1.25, shade(0x54424a, k), { fold: i ? 2 : 1 }); mass(p, G.set(l.x, l.y, l.ang, f), [-1.6, -2.6, 1, -1.8, -0.8, 0, -1.6, 0.05, 1, 1, -0.05, 0, i ? 3.3 : 2.9, 0.05, 1, 3.2, -1.2, 0, 1.6, -1.8, 0, 1.4, -2.9, 1], shade(0x33262c, k * 1.2)); taper(p, null, l.x - f * 1.4, l.y - 0.2, l.x + f * 2.8, l.y - 0.25, 0.22, 0, shade(0x33262c, k * 0.5)); }
    // barrel trunk in a quilted jerkin: near shoulder rolled forward, far one hiked by the pack strap
    mass(p, X, [-0.6, -13.6, 0, -3, -13, 0, -3.9, -10.4, 0, -3.5, -6.6, 0, -4, -3.6, 1, -1.6, -4.3, 0, 0.4, -3, 1, 1.4, -4.4, 0, 3.7, -4, 1, 4, -7.4, 0, 3.4, -10.6, 0, 2.6, -12.8, 0], C); mass(p, X, [-2.9, -12.8, 1, -1.8, -10.4, 0, -1.6, -6.8, 0, -1.9, -4.3, 1, -3.8, -3.9, 1, -3.3, -6.6, 0, -3.7, -10.4, 0], shade(C, 0.55), 0, 0, 0.8);
    taper(p, X, 3.6, -8.6, 0.9, -7.2, 0.34, 0.3, shade(C, 0.62)); taper(p, X, 3.4, -10.2, 1.6, -9.4, 0.24, 0.2, shade(C, 0.7)); taper(p, X, 1.9, -5.2, 2.4, -3.8, 0.28, 0.1, shade(C, 0.55)); taper(p, X, -0.8, -5, -1, -3.9, 0.24, 0.1, shade(C, 0.5)); taper(p, X, -1.6, -13, 1.4, -5.6, 0.55, -0.6, 0x3a2620);
    mass(p, X, [-3.7, -6.2, 1, 0.4, -5.2, 0, 4, -6.3, 1, 4, -5, 0, 0.6, -3.9, 0, -3.8, -4.9, 0], 0x3a2620, 0, 0, 0.6); mass(p, X, [1.1, -5.9, 1, 2.7, -6.1, 0, 2.8, -4.5, 1, 1.3, -4.2, 0], 0xd8b050, 0, 0.8);
    // head: dented helmet on a slant, a beard blown to one side, squint and stare
    const H = this.hd.on(X, 1, -12.2, Math.sin(t * 2 + this.seed) * 0.04 - lean * f * 0.4), bd = -this.vx * f * 0.012 + Math.sin(t * 2.6 + this.seed) * 0.2, BR = 0xb8622c;
    mass(p, H, [-2.3, -3.2, 0, 0.4, -4.4, 0, 3.4, -3.2, 0, 3.4, -2.3, 0, 4.4, -1.5, 0, 4, -0.7, 0, 3, -0.4, 0, 0.6, 0.8, 0, -1.8, -0.2, 0], 0xb8805c); mass(p, H, [-2.2, -3, 1, -0.7, -1.8, 0, 0, 0.5, 1, -1.8, -0.2, 0], 0x7a4e3a, 0, 0, 0.7);
    lock(p, H, 0.6, -0.6, 1.3, 0.2 + bd, 1.9, -0.8 + bd * 2, 3.4, shade(BR, 0.7)); lock(p, H, 1.6, -0.6, 1.35, 1.8 + bd, 2, 1.1 + bd * 2, 4.6, BR); lock(p, H, 2.8, -0.7, 0.95, 3.4 + bd, 1.2, 2.9 + bd * 2, 3, shade(BR, 1.15)); lock(p, H, 3.2, -0.9, 0.62, 1.8, -0.3, -0.4, 0.4 + bd * 0.3, shade(BR, 1.3)); lock(p, H, 3.4, -0.9, 0.42, 4.6, -0.2, 5, 0.9, shade(BR, 0.85));
    mass(p, H, [1.1, -2.4, 0, 1.9, -2.9, 0, 2.6, -2.3, 0, 1.8, -1.8, 0], 0x1c1014, 0, 0, 0.2); bead(p, H, 2, -2.35, 0.3, 0xffd890, 1.2); taper(p, H, 2.95, -2.5, 3.6, -2.3, 0.24, 0.05, 0x1c1014); taper(p, H, 0.7, -3.1, 2.7, -2.9, 0.34, -0.2, shade(BR, 0.8));
    const IRN = 0x6a6672; mass(p, H, [-3.4, -2.5, 1, -2.9, -4.7, 0, -1, -6.6, 0, 1.6, -6.8, 0, 3.4, -5, 0, 4.7, -3.2, 1, 2, -3.7, 0, -0.8, -3.2, 0], IRN, 0, 0.7); mass(p, H, [-3.2, -2.6, 1, -2.3, -4.4, 0, -0.9, -4.4, 0, 0.4, -3.4, 1, -0.8, -3.2, 0], shade(IRN, 0.5), 0, 0.5, 0.7); taper(p, H, -1.6, -5.8, 1.2, -4.6, 0.36, -0.2, shade(IRN, 0.55)); mass(p, H, [2, -5.9, 0, 3.7, -6.6, 0, 4.5, -5.3, 0, 3.4, -4.4, 0], 0x7d5a26, 0, 0.7); bead(p, H, 3.6, -5.5, 0.75, 0xfff0c0, 1.6);
    const lx = H.X(3.6, -5.5), ly = H.Y(3.6, -5.5); e.b.glow(lx, ly, 8, 0xffe0a0, 0.45); e.light(lx + f * 8, ly, 46, 0xffd8a0, 0.35);
    // pick + front arm (or the charge in hand)
    if (plant || thr) { const ax = sx + f * (thr ? lerp(3, -4, quadOut(thr)) : 5), ay = sy + (thr ? lerp(2, -6, quadOut(thr)) : 6.5); arm(p, sx, sy, ax, ay, 3.8, 3.8, f, 2.1, 1.6, 1.15, shade(C, 1.15), { fold: 2 }); const end = { x: tip.x, y: tip.y }; fist(p, end.x, end.y, tip.a, f, 1.05, 0xc89070); p.sprite('pj_bomb', end.x + f * 0.8, end.y - 1, t * 0, 0.85, 0.85, 0xff8050, 1); e.b.glow(end.x + f * 1.2, end.y - 4, 6 + 4 * Math.sin(t * 40), 0xffb050, 0.8); glint(e, end.x, end.y - 1, Math.max(thr, plant * 0.6)); }
    else { p.sprite('wp_drill1', gx + Math.cos(a) * gl, gy + Math.sin(a) * gl, a, 1, f, 0xc8c0c0, 0); arm(p, sx, sy, gx + Math.cos(a) * 1.4, gy + Math.sin(a) * 1.4, 3.8, 3.8, f, 2.1, 1.6, 1.15, shade(C, 1.15), { fold: 2 }); fist(p, tip.x, tip.y, a, f, 1.05, 0xc89070); glint(e, gx + Math.cos(a) * 9, gy + Math.sin(a) * 9, w); }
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
    const c = Math.cos(this.dir), s = Math.sin(this.dir), s1 = c < 0 ? -1 : 1, tl = N - 1, out = (i: number, h: number, fw = 0): [number, number] => { const a = Math.atan2(jy[Math.min(tl, i + 1)] - jy[Math.max(0, i - 1)], jx[Math.min(tl, i + 1)] - jx[Math.max(0, i - 1)]), g = Math.cos(a) > 0 ? 1 : -1; return [jx[i] + Math.sin(a) * g * h + Math.cos(a) * fw, jy[i] - Math.cos(a) * g * h + Math.sin(a) * fw]; };
    // dorsal frill: one torn crest, spines of unequal length
    { const k: number[] = []; for (let i = 1; i < N - 1; i++) { const h = rad(i) + 0.5 + 2.6 * Math.sin(i / N * Math.PI) * [0.75, 1.15, 0.9, 1.35][i % 4], q = out(i, h, 1.6), z = out(i, rad(i) + 0.5 + Math.sin(i / N * Math.PI) * 0.7, 2.3); k.push(q[0], q[1], 1, z[0], z[1], 0); } for (let i = N - 2; i > 0; i--) k.push(jx[i], jy[i], 0); mass(p, null, k, 0x59c8d8, 0.25 + ch * 0.6, 0, 0.5); }
    { const dx = jx[tl] - jx[tl - 1], dy = jy[tl] - jy[tl - 1]; lock(p, null, jx[tl - 1], jy[tl - 1], 0.8, jx[tl] + dx + dy * 0.6, jy[tl] + dy - dx * 0.6, jx[tl] + dx * 2.2 + dy * 1.6, jy[tl] + dy * 2.2 - dx * 1.6, 0x59c8d8, 0.3); lock(p, null, jx[tl - 1], jy[tl - 1], 0.7, jx[tl] + dx * 0.6 - dy * 0.4, jy[tl] + dy * 0.6 + dx * 0.4, jx[tl] + dx * 1.5 - dy * 0.9, jy[tl] + dy * 1.5 + dx * 0.9, 0x3a98ac, 0.3); }
    ribbon(p, jx, jy, N, (i) => rad(i) * 1.02, (i) => rad(i) * 0.96, C, 0.05, 0.4); // belly in shadow, bands as tapers
    { const k: number[] = []; for (let i = 0; i < N - 1; i++) { const q = out(i, -rad(i) * 0.94); k.push(q[0], q[1], i === 0 ? 1 : 0); } for (let i = N - 2; i >= 0; i--) { const q = out(i, -rad(i) * 0.25); k.push(q[0], q[1], i === N - 2 ? 1 : 0); } mass(p, null, k, shade(C, 0.55), 0, 0.3, 0.8); } for (let i = 2; i < N - 1; i += 2) { const a = out(i, rad(i) * 0.9), b = out(i, -rad(i) * 0.5, 1.1); taper(p, null, a[0], a[1], b[0], b[1], 0.42 - i * 0.02, 0.3, shade(C, 0.5)); }
    for (let i = 2; i < N - 1; i += 2) { const k = 0.5 + 0.5 * Math.sin(t * 6 - i) + ch * 1.4; bead(p, null, jx[i], jy[i], 0.75 - i * 0.03, L, k); if (ch > 0.1) e.b.glow(jx[i], jy[i], 5 + 5 * ch, L, 0.35 * ch); }
    // head: long upper jaw with a hooked snout, short lower jaw, whisker
    const jaw = 0.25 + this.strike * 0.5 + ch * 0.35, M = this.fr.set(jx[0], jy[0], this.dir, 1, s1), lw = this.hd.on(M, 0.2, 0.8, jaw); lock(p, lw, 0, 0, 1.6, 2.4, 0.9, 4.2, -0.1, shade(C, 0.7), 0, 0.4); mass(p, M, [0.5, 0.6, 1, 3.6, 0.2, 0, 3.2, 1 + jaw * 2, 1, 1, 1.3, 0], 0x1a1424, 0, 0, 0.2); lock(p, M, 2.6, 0.6, 0.3, 2.9, 1.3, 2.7, 1.9, 0xe8f0e0); lock(p, M, 3.8, 0.4, 0.25, 4, 1, 3.7, 1.4, 0xe8f0e0);
    mass(p, M, [-2.6, -2.3, 0, 0.4, -2.7, 0, 3, -1.7, 0, 5.2, -0.7, 0, 5.1, 0.9, 1, 3.4, 0.6, 0, 0.6, 0.9, 0, -2.4, 2, 0], C, 0, 0.4); taper(p, M, -0.4, 0.4, 4.6, 0.2, 0.3, 0.2, shade(C, 0.5)); lock(p, M, 4, 0.2, 0.3, 4.6, 2 + jaw, 2.8, 3.4 + jaw, 0x59c8d8, 0.3); lock(p, M, -0.8, -2.2, 0.7, -2, -4, -4.2, -4.4, 0x59c8d8, 0.3);
    const ex = jx[0] + c * 1.4 + s * s1, ey = jy[0] + s * 1.4 - c * s1; bead(p, M, 1.4, -1, 1, 0x1a1424, 0, 0, 0.2); bead(p, M, 1.5, -1, 0.66, ch > 0.05 ? 0xffffff : 0xffe070, 1.8); e.b.glow(ex, ey, 5, 0xffe070, 0.4); if (ch > 0.15) { if (Math.random() < dt * 60 * ch) { const i = 1 + ((Math.random() * 11) | 0), a = Math.random() * 6.28, r = 5 + 9 * ch; bolt(e, jx[i], jy[i], jx[i] + Math.cos(a) * r, jy[i] + Math.sin(a) * r, 0.6, L, 1.2); } e.light(x, y, 60 * ch, L, 0.8 * ch); } else e.light(x, y, 34, L, 0.35);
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
    const run = Math.min(1, Math.abs(this.vx) / 25), bob = Math.abs(Math.sin(this.legs.phase * TAU)) * 1.1 * run, lean = f * (0.04 - w * 0.22 + s * 0.4) - this.hurt * 0.06 * f + (vent ? 0.12 * f : 0), q = clamp(this.squash.x, 0.85, 1.1), X = this.fr.set(x, base, lean, f * tr / Math.sqrt(q), q), PX = (a: number, b: number): number => X.X(a, b + bob), PY = (a: number, b: number): number => X.Y(a, b + bob), U = (k: number[]): number[] => k.map((v, i) => (i % 3 === 1 ? v + bob : v)), M = 0.7;
    if (n.ground) this.legs.ground(e.g, dt, x, base, this.vx, 3.4, 1.05, 2.8); else for (const i of [0, 1] as const) this.legs.air(dt, i, x + (i ? 3.4 : -3.4) * f, base + 0.5, 0.2);
    const sx = PX(2.4, -16), sy = PY(2.4, -16), bx = PX(-3.6, -17), by = PY(-3.6, -17), heat = vent ? 1 : 0.35 + w * 0.65, hot = mix(0xff8a30, 0xffe0a0, w * 0.5);
    mass(p, X, U([-3.8, -16.6, 0, -6.4, -17, 0, -6.6, -21.6, 0, -7.8, -24.6, 1, -5.8, -24.1, 0, -4, -25, 1, -4.6, -21.4, 0]), IR, 0, M); taper(p, X, -6.3, -22.6 + bob, -4.3, -21.9 + bob, 0.45, 0.2, D, 0, M); // bent chimney
    if (Math.random() < dt * (vent ? 60 : 4 + w * 26)) e.parts.spawn(K.SMOKE, PX(-5.6, -25), PY(-5.6, -25), (Math.random() - 0.5) * 16 - f * 6, vent ? -60 : -22, vent ? 1 : 0.8, vent ? 5 : 3, vent ? 0xd8d8e0 : 0x6a6470);
    // mace arm (behind): raised high in the windup, then slams
    const ma = f > 0 ? lerp(0.9, -2.2, quadOut(w)) * (1 - s) + s * 0.55 : Math.PI - (lerp(0.9, -2.2, quadOut(w)) * (1 - s) + s * 0.55), r = 8.6 + s * 3.4, mx = sx + Math.cos(ma) * r, my = sy + Math.sin(ma) * r; arm(p, bx, by, mx, my, 6, 6.4, f, 2.8, 2, 1.7, shade(D, 1.05), { metal: M, fold: 1 }); const end = { x: tip.x, y: tip.y }; const hxx = end.x + Math.cos(ma) * 6, hyy = end.y + Math.sin(ma) * 6; taper(p, null, end.x - Math.cos(ma) * 3.4, end.y - Math.sin(ma) * 3.4, hxx + Math.cos(ma), hyy + Math.sin(ma), 1.3, 0.2, IR, 0, 0.6, 1); fist(p, end.x, end.y, ma, f, 1.6, shade(B, 0.6), 0.7); p.sprite('pj_gear', hxx, hyy, ma + s * 2, 1.15, 1.15, mix(B, hot, w * 0.6), w); bead(p, null, hxx, hyy, 2.2, D, 0, 0.7); bead(p, null, hxx, hyy, 1.1, hot, 0.5 + w * 1.4); glint(e, hxx, hyy, w);
    for (let i = 0; i < 2; i++) { const l = this.legs.f[i], k = i ? 1 : 0.6, lx = PX(i ? 2 : -2.3, -8.4), ly = PY(i ? 2 : -2.3, -8.4); arm(p, lx, ly, l.x, l.y - 2, 4.4, 4.4, -f, i ? 3 : 2.7, 1.9, 1.6, shade(D, k * 1.05), { metal: M, fold: 1 }); const { jx, jy } = tip;
      mass(p, G.set(l.x, l.y, l.ang, f), [-2.2, -2.9, 1, -2.7, -1, 0, -2.4, 0.1, 1, 1.4, -0.1, 0, i ? 5 : 4.4, 0.1, 1, 4.2, -1.7, 0, 1.9, -2.5, 0, 1.7, -4, 1], shade(B, k * 0.85), 0, M); taper(p, null, l.x - f * 2.2, l.y - 0.4, l.x + f * 4.2, l.y - 0.4, 0.3, 0.1, shade(B, k * 0.45), 0, M); mass(p, G.set(jx, jy, 0, f), [-1.5, -1.3, 0, 0.6, -2.3, 0, 2.6, -0.5, 1, 1.4, 0.8, 0, 1, 2.6, 1, -0.7, 1.3, 0], shade(B, k), 0, 0.8); }
    // boiler cuirass: one swollen mass, seam plates by value, far shoulder small and high, near one a slab
    mass(p, X, U([-4.4, -20, 0, -7, -17.6, 0, -6.6, -13, 0, -4.6, -9, 0, -5.4, -5.6, 1, -2, -6.6, 0, 0.6, -4.8, 1, 2.6, -6.6, 0, 5.4, -6.2, 1, 5, -9.4, 0, 6.8, -13.4, 0, 6.2, -18, 0, 2.6, -20.4, 0]), shade(B, 0.86), 0, M); mass(p, X, U([-6.6, -17.4, 1, -4.4, -15, 0, -3.4, -10.6, 0, -3, -6.8, 1, -5.1, -6, 1, -4.3, -9, 0, -6.3, -13, 0]), shade(B, 0.42), 0, M, 0.8);
    mass(p, X, U([-5.2, -10.2, 1, 0, -8.8, 0, 5.4, -10.4, 1, 5.1, -8.8, 0, 0.2, -7, 0, -4.8, -8.6, 0]), D, 0, 0.6); taper(p, X, -6.4, -16.6 + bob, 6.2, -17.4 + bob, 0.55, 0.9, shade(B, 1.2), 0, 0.8); taper(p, X, 5.6, -12 + bob, 3.6, -9.8 + bob, 0.4, 0.3, shade(B, 0.5)); taper(p, X, -2.8, -17.8 + bob, -3.2, -12.4 + bob, 0.34, 0.5, shade(B, 0.5)); taper(p, X, -1.6, -8.2 + bob, -2.2, -6.2 + bob, 0.3, 0.1, shade(B, 0.4)); taper(p, X, 3, -8 + bob, 3.8, -6.4 + bob, 0.34, 0.1, shade(B, 0.45));
    // firebox: a crooked mouth with uneven teeth
    const gx = PX(1.4, -13.2), gy = PY(1.4, -13.2); mass(p, X, U([-1.9, -14.8, 0, 0.6, -16.4, 0, 3.8, -15.6, 0, 4.9, -13, 0, 3.4, -10.5, 0, 0.4, -10.2, 0, -1.8, -12, 0]), IR, 0, 0.8); mass(p, X, U([-1, -14.1, 1, 0.8, -15.4, 0, 3.3, -14.8, 0, 4.1, -13, 1, 2.9, -11.3, 0, 0.6, -11.1, 0, -0.9, -12.3, 0]), mix(0x802810, hot, heat), 0.5 + heat, 0, 0.3); lock(p, X, 0.2, -15.6 + bob, 0.5, 0.3, -14, 0.5, -12.6 + bob, IR, 0, 0.6); lock(p, X, 2.6, -15.4 + bob, 0.45, 2.6, -14.4, 2.3, -13.3 + bob, IR, 0, 0.6); lock(p, X, 1.7, -10.8 + bob, 0.55, 1.6, -12, 1.4, -13.2 + bob, IR, 0, 0.6);
    e.b.glow(gx, gy, 9 + 7 * heat, hot, 0.3 + 0.35 * heat); e.light(gx + f * 5, gy, 44 + 26 * heat, hot, 0.35 + 0.4 * heat); mass(p, X, U([-7.6, -17.2, 0, -5.8, -20, 0, -3.2, -19.6, 0, -3.4, -17, 0, -5.6, -15.6, 1]), shade(B, 0.62), 0, 0.8);
    // helm: visor slit cut on a slant, one eye wider, a horsehair plume thrown back
    const H = this.hd.on(X, 1, -19.4 + bob, lean * f * -0.2 + Math.sin(t * 0.9 + this.seed) * 0.03), pl = -this.vx * f * 0.03 + Math.sin(t * 1.8 + this.seed) * 0.4; lock(p, H, -0.6, -7.2, 1.3, -4.4 + pl, -10.6, -8.6 + pl * 2, -5.2, 0x8a2a24); lock(p, H, 0.4, -7.4, 1.1, -2.2 + pl, -11.6, -6.6 + pl * 2, -10, 0xb83a2c); lock(p, H, -1.4, -6.2, 0.9, -4.6 + pl, -7, -6.4 + pl * 2, -2.4, 0x5e1c1e);
    mass(p, H, [-3.6, 0.6, 1, -3.9, -4, 0, -1.8, -7.4, 0, 1.6, -7.9, 0, 4.2, -5.6, 0, 5.4, -2.6, 1, 4.2, 0.4, 0, 2.4, 1.6, 1, -0.6, 0.6, 0], B, 0, 0.8); mass(p, H, [-3.4, 0.3, 1, -2.4, -3.2, 0, -0.6, -5.4, 0, -0.4, -1.4, 0, -0.6, 0.5, 1], shade(B, 0.48), 0, 0.7, 0.8); mass(p, H, [0, -4.4, 1, 2.4, -4.5, 0, 5, -3.5, 1, 4.6, -2.3, 0, 2.2, -2.9, 0, 0.3, -2.6, 0], 0x1c1014, 0, 0, 0.2);
    bead(p, H, 1.6, -3.6, 0.66, 0xff5a30, 1.4 + w); bead(p, H, 3.8, -3.2, 0.42, 0xff5a30, 1.2 + w); taper(p, H, 2.9, -2.2, 2.6, 1, 0.34, 0.1, shade(B, 0.45)); taper(p, H, -1.4, -6.8, 3.8, -5.4, 0.5, -0.5, shade(B, 1.35), 0, 0.8); taper(p, H, 0.4, -1.6, 1.4, -0.2, 0.24, 0.1, shade(B, 0.45)); e.b.glow(H.X(2.6, -3.4), H.Y(2.6, -3.4), 6 + 4 * w, 0xff5a30, 0.4 + w * 0.5);
    // shield arm
    const k = this.sh, ax = sx + f * lerp(3.4, 8.2, k), ay = sy + lerp(8.2, 4.6, k); arm(p, PX(4.2, -16.6), PY(4.2, -16.6), ax, ay, 4.6, 4.6, f, 2.7, 1.9, 1.6, shade(B, 1.05), { metal: M, fold: 1 }); fist(p, tip.x, tip.y, tip.a, f, 1.4, shade(B, 0.7), 0.7); mass(p, X, U([1.6, -17.6, 0, 3.6, -20.8, 0, 7.2, -20.2, 0, 9, -16.8, 1, 6.8, -16.8, 0, 5.6, -14, 1, 3.4, -15.4, 0]), shade(B, 1.12), 0, 0.8); mass(p, X, U([1.8, -17.2, 1, 4.8, -17.8, 0, 8.8, -16.8, 1, 6.8, -16.7, 0, 5.6, -14.2, 1, 3.4, -15.5, 0]), shade(B, 0.55), 0, 0.7, 0.7); p.sprite('sentinel_shield', ax + f * (0.6 + k * 1.6), ay + 0.6, f * lerp(1.1, 0.06, k), f * lerp(0.85, 0.6, k), 1); if (k > 0.8) e.b.line(ax + f * 4.6, ay - 9, ax + f * 4.6, ay + 10, 0.8, 0xffe0a0, 0.16 + 0.08 * Math.sin(t * 5));
  }
}
// ───────────────────────── cinder ─────────────────────────
class Cinder extends EnemyRig {
  draw(e: Env, n: EnemyEnt, x: number, y: number): void {
    const p = enemyPen(e, this, n), { t, dt } = e, h = n.bb.heat ?? 0.5, w = this.wind, q = clamp(this.squash.x, 0.6, 1.4), R = (3 + 1.5 * h + w * 1.6) * q, C = mix(0xff6a20, 0xffe08a, h * 0.6 + w * 0.3), lx = clamp(-this.vx * 0.045, -7, 7), ly = clamp(-this.vy * 0.03, -4, 4) - 5 - h * 2.4;
    const f = this.f, rock = (front: boolean): void => { for (let i = 0; i < 5; i++) { const a = t * (1.6 + w * 5) + i * TAU / 5, rr = R + 3.4 + Math.sin(t * 2 + i) * 0.7 - w * 2; if ((Math.sin(a + 0.8) >= 0) === front) chunk(p, x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.42, a, [1.7, 1.2, 1.9, 1, 1.45][i], this.seed + i, front ? 0x3a2c30 : 0x2a2228, 0.18); } }; rock(false);
    // flame body: a teardrop with tongues for hair, each its own length and lag
    const nz = (i: number): number => noise1(t * 6 + i * 3, this.seed) * 1.6; for (const [a, l, wd, i] of [[-0.85, 0.55, 0.42, 0], [0.8, 0.42, 0.36, 1], [-0.35, 1.2, 0.62, 2], [0.4, 0.8, 0.46, 3]]) lock(p, null, x + a * R * 0.75, y - R * 0.2, R * wd, x + a * R * 1.5 + lx * 0.45 * l, y + ly * 0.75 * l - R * 0.2, x + a * R * (i === 2 ? -0.4 : 1.35) + lx * l + nz(i), y + ly * 1.55 * l - 1.5, mix(C, 0xc83010, i < 2 ? 0.75 : 0.45), 0.8 + (i > 1 ? 0.15 : 0));
    const B = this.fr.set(x, y, clamp(this.vx * 0.003, -0.3, 0.3), R * f, R); mass(p, B, [-1.2, 0.35, 0, -0.95, -0.55, 0, -0.5, -1.5, 1, 0.15, -1.05, 0, 0.8, -1.25, 1, 1, -0.35, 0, 1.2, 0.45, 1, 0.6, 0.95, 0, -0.35, 1.12, 0], C, 1); mass(p, B, [-0.6, 0.4, 0, -0.4, -0.45, 0, -0.1, -0.85, 1, 0.5, -0.45, 0, 0.92, -0.15, 0, 0.75, 0.5, 0, 0.1, 0.85, 0], mix(C, 0xffffff, 0.55), 1.7, 0, 0.5);
    const cy = blinkless(w); mass(p, B, [-0.12, -0.35, 1, 0.16, -0.28 - cy, 0, 0.32, 0.02, 0, 0.1, 0.26, 0, -0.1, 0.05, 0], 0x2a0c08, 0, 0, 0.2); mass(p, B, [0.58, -0.22 - cy, 0, 0.82, -0.36, 1, 0.84, 0.02, 0, 0.66, 0.14, 0], 0x2a0c08, 0, 0, 0.2); mass(p, B, [-0.05, 0.46, 1, 0.35, 0.42, 0, 0.72, 0.36, 1, 0.45, 0.58 + w * 0.3, 0, 0.12, 0.6 + w * 0.2, 0], 0x2a0c08, 0, 0, 0.2); rock(true);
    e.b.glow(x, y, 15 + 8 * h + 10 * w, C, 0.45 + 0.3 * w); e.light(x, y, 62 + 36 * h + 30 * w, 0xff8a40, 0.75 + 0.4 * w); if (w > 0) glint(e, x, y, w); if (Math.random() < dt * (14 + 30 * w)) e.parts.spawn(K.EMBER, x + (Math.random() - 0.5) * R * 2, y, (Math.random() - 0.5) * 16, -20, 0.8, 0.7, C);
  }
}
const blinkless = (w: number): number => w * 0.12;
class Generic extends EnemyRig { draw(e: Env, n: EnemyEnt, x: number, y: number): void { const p = enemyPen(e, this, n), F = this.fr.set(x, y, 0, n.w * 0.5 * n.face, n.h * 0.5); mass(p, F, [-0.9, 0.9, 1, -1, -0.2, 0, -0.4, -1, 0, 0.6, -0.8, 0, 1, 0.1, 0, 0.7, 1, 1], ENEMIES[n.type]?.color ?? 0xb04060); bead(p, null, x + n.face * n.w * 0.2, y - n.h * 0.2, 1, EYE, 1.6); } }
export const RIGS: Record<string, new (seed: number) => EnemyRig> = { husk: Husk, moth: Moth, skitter: Skitter, alchemist: Alchemist, sapper: Sapper, eel: Eel, sentinel: Sentinel, cinder: Cinder };
export { Generic };
export function eliteAura(e: Env, n: EnemyEnt, x: number, y: number): void {
  const c = ELITE_COLOR[n.elite]; if (!c) return; const t = e.t, r = Math.max(n.w, n.h) * 0.75; e.b.glow(x, y, r * 2.1, c, 0.2 + 0.05 * Math.sin(t * 4)); const cy = y - n.h / 2 - 7; // crown pip
  for (const s of [-1, 0, 1]) e.b.line(x + s * 2.2, cy + 1.6, x + s * 2.9, cy - 1.8 - (s ? 0 : 1), 0.9, c, 0.95); e.b.line(x - 2.6, cy + 1.8, x + 2.6, cy + 1.8, 0.9, c, 0.95);
  if (Math.random() < e.dt * 9) { const a = Math.random() * 6.28; e.parts.spawn(n.elite === 1 ? K.EMBER : K.MOTE, x + Math.cos(a) * r, y + Math.sin(a) * r, 0, -14, 0.9, 0.65, c); }
}
