/** The Wick: a lantern-headed diver. Local space: origin = hitbox centre, soles at +9, y down, x mirrored by facing. */
import type { PlayerEnt, Tier } from '../../core/types';
import { itemById } from '../../data/items';
import { clamp, clamp01, damp, dampAng, lerp, quadOut, Spring } from '../ease';
import { track } from '../tween';
import { cloth, chain, type Verlet } from '../verlet';
import { drawCloth, mix, shade, solidAt, TAU, Xf } from '../util';
import { heldWeapon, type HeldWeapon } from '../weapons';
import { K } from '../particles';
import { Biped, blink, end, limb, type Env } from './common';

interface Coat { coat: number; trim: number; hem: number; glow: number }
const COATS: Coat[] = [
  { coat: 0x3a4a66, trim: 0x8a7a5a, hem: 0x2c3850, glow: 0 }, { coat: 0x47586e, trim: 0xa9b4bd, hem: 0x37455a, glow: 0 }, { coat: 0x7a4634, trim: 0xe09058, hem: 0x5c3226, glow: 0 }, { coat: 0x7a4c2a, trim: 0xe8bc48, hem: 0x5a361e, glow: 0.1 },
  { coat: 0x2d6a70, trim: 0xa0f0e4, hem: 0x1f4c54, glow: 0.45 }, { coat: 0xa88428, trim: 0xfff0a0, hem: 0x7a5c1a, glow: 0.6 }, { coat: 0x2a1836, trim: 0xff5fa0, hem: 0x4a1f46, glow: 1 },
];
export const CAPE = [0xb8432f, 0x2f8f9a], FLAME = [0xffa53e, 0x6fdcff];
const LEG1 = 2.95, LEG2 = 3, ARM1 = 3.3, ARM2 = 3.3, HIP = 2.5, BOOT = 0x4a3226, GLOVE = 0xd0a878, SLEEVE_K = 0.86;
const ATK_SHOW = 14;

export class PlayerRig {
  biped = new Biped(); cape: Verlet; scarf: Verlet; xf = new Xf();
  squash = new Spring(1, 1, 5.2, 0.32); lean = 0; recoil = new Spring(0, 0, 7, 0.45); headX = new Spring(0, 0, 4.5, 0.35); headY = new Spring(0, 0, 5, 0.35);
  flameLean = new Spring(0, 0, 2.6, 0.3); face = 1; faceT = 1; lx = NaN; ly = 0; vx = 0; vy = 0; aim = 0; toolT = 99; prevTool = 0; prevAtk = 0; bob = 0; deadT = 0; headFall = 0; headV = 0; headRoll = 0; spin = 0; hop = 0; low = 1;
  trail: number[] = []; crescT = 99;
  /** muzzle & lamp positions in world space for lights and effects */ muzzle = { x: 0, y: 0 }; lamp = { x: 0, y: 0 }; weapon: HeldWeapon = heldWeapon(undefined);
  constructor() { this.cape = cloth(4, 7, 1.25, 1.75, 0, 0, 0.12); this.cape.gy = 210; this.cape.drag = 0.955; this.scarf = chain(6, 1.5, 0, 0); this.scarf.gy = 60; this.scarf.drag = 0.93; }
  reset(x: number, y: number): void {
    const dx = x - (Number.isNaN(this.lx) ? 0 : this.lx), dy = y - (Number.isNaN(this.lx) ? 0 : this.ly);
    this.cape.shift(dx, dy); this.scarf.shift(dx, dy); this.biped.reset(x, y + 9); this.lx = x; this.ly = y; this.vx = this.vy = 0; this.trail.length = 0;
  }
  /** event hooks from juice */
  land(v: number): void { this.squash.kick(-clamp(v, 1, 8) * 1.5); this.headY.kick(clamp(v, 1, 8) * 9); }
  jump(): void { this.squash.kick(5.5); this.headY.kick(26); }
  kick(k: number): void { this.recoil.kick(k * 34); }
  draw(e: Env, p: PlayerEnt, x: number, y: number, o: { ghost?: number; alpha?: number; idx: number; loadout?: boolean }): void {
    const { dt, t, pen } = e; const st = p.stats; const alive = p.state !== 'dead';
    if (Number.isNaN(this.lx) || Math.hypot(x - this.lx, y - this.ly) > 40) this.reset(x, y);
    if (dt > 1e-5) { this.vx = damp(this.vx, (x - this.lx) / dt, 24, dt); this.vy = damp(this.vy, (y - this.ly) / dt, 24, dt); }
    this.lx = x; this.ly = y; const vx = clamp(this.vx, -420, 420), vy = clamp(this.vy, -520, 520);
    // ── facing & aim
    this.aim = dampAng(this.aim, p.aim, 40, dt); const ca = Math.cos(p.aim);
    const st0 = p.state; if (alive) this.faceT = st0 === 'wallslide' ? -(p.wall || -p.face) : Math.abs(ca) > 0.12 ? Math.sign(ca) : p.face;
    this.face = damp(this.face, this.faceT, 20, dt); const f = this.face >= 0 ? 1 : -1, turn = Math.max(0.35, Math.abs(this.face));
    // ── springs
    this.squash.update(dt); this.recoil.update(dt); this.headX.to = clamp(-vx * 0.006, -1, 1) * f; this.headX.update(dt); this.headY.to = clamp(-vy * 0.0025, -0.8, 0.8); this.headY.update(dt);
    this.flameLean.to = clamp(-vx * 0.011, -1.7, 1.7) + Math.sin(t * 7) * 0.12; this.flameLean.update(dt);
    const air = !p.ground && !['dash', 'swim', 'dead', 'wallslide'].includes(st0), swim = st0 === 'swim', dash = st0 === 'dash', wall = st0 === 'wallslide', hurt = st0 === 'hurt', rew = st0 === 'rewind';
    let sq = clamp(this.squash.x, 0.62, 1.4); if (air) sq *= 1 + clamp(Math.abs(vy) * 0.00045, 0, 0.13); 
    let rot = 0, wantLean = clamp(vx * 0.0017, -0.24, 0.24); if (hurt) wantLean = -0.42 * f; if (swim) wantLean = clamp(vx * 0.006, -0.95, 0.95); if (wall) wantLean = -0.1 * f; if (air) wantLean = clamp(vx * 0.0012, -0.18, 0.18) * (vy < 0 ? 1 : -0.7); if (rew) wantLean = Math.sin(t * 5) * 0.25;
    this.lean = damp(this.lean, wantLean, 12, dt); rot = this.lean;
    let sx = 1 / Math.sqrt(sq), sy = sq;
    if (dash) { const a = p.dashAng; rot = Math.cos(a) >= 0 ? a * 0.55 + 0.5 : (a - Math.PI) * 0.55 - 0.5; rot = Math.atan2(Math.sin(rot), Math.cos(rot)); sx = 1.28; sy = 0.8; }
    // ── death collapse
    if (!alive) { this.deadT += dt; this.headV += 420 * dt; this.headFall += this.headV * dt; if (this.headFall > 11.5) { this.headFall = 11.5; this.headV *= -0.42; if (Math.abs(this.headV) < 14) this.headV = 0; } this.headRoll += dt * 5 * Math.max(0, 1 - this.deadT * 0.9); } else { this.deadT = 0; this.headFall = 0; this.headV = -90; this.headRoll = 0; }
    const dk = quadOut(clamp01(this.deadT / 0.45));
    const run = this.biped.moving * (p.ground ? 1 : 0), bobv = Math.abs(Math.sin(this.biped.phase * TAU + 0.6)); this.bob = run * bobv * 1.25 + (1 - run) * (Math.sin(t * 2.4 + o.idx) * 0.28 + 0.1);
    const X = this.xf.set(x, y + 9, rot, sx * lerp(1, 0.94, run), sy, f); // pivot at the soles
    const LX = (lx: number, ly: number): number => X.X(lx * turn, ly - 9), LY = (lx: number, ly: number): number => X.Y(lx * turn, ly - 9);
    const crouch = Math.max(0, 1 - sq) * 5, hipY = HIP + this.bob * 0.55 + crouch * 0.2 + dk * 3.6, chY = -2.4 + this.bob + crouch * 0.5 + dk * 7.2, chX = lerp(0.35 * run, -4.5, dk);
    const hx = LX(lerp(-0.2, 0.6, dk), hipY), hy = LY(lerp(-0.2, 0.6, dk), hipY), cx = LX(chX, chY), cy = LY(chX, chY);
    // ── feet
    const B = this.biped, base = y + 9; B.onStep = undefined;
    if (alive && p.ground && !dash && !rew) B.ground(e.g, dt, x, base, vx, 1.7, 1, 3);
    else if (!alive) { B.air(dt, 0, x + f * 6.2, base, 0, 9); B.air(dt, 1, x + f * 4.4, base, 0, 9); }
    else if (wall) { const w = -f; B.air(dt, 0, x + w * 3.4, y + 8.4 + Math.sin(t * 20) * 0.2, -w * 1.1); B.air(dt, 1, x + w * 3.4, y + 4.6, -w * 1.1); }
    else if (swim) { const k = Math.sin(t * 11) * 2.4; B.air(dt, 0, hx - Math.sin(rot) * 6 + Math.cos(rot) * k * 0.4 - vx * 0.012, hy + 6 + k * 0.4, 0.9 * f, 22); B.air(dt, 1, hx - Math.sin(rot) * 6 - Math.cos(rot) * k * 0.4 - vx * 0.012, hy + 6 - k * 0.4, 0.9 * f, 22); }
    else if (dash) { B.air(dt, 0, LX(-3, 9.6), LY(-3, 9.6), rot, 60); B.air(dt, 1, LX(-1, 8.2), LY(-1, 8.2), rot, 60); }
    else { // jump: front knee tucked, back leg trails; fall: reach for the floor
      const u = clamp01((vy + 90) / 220), k = rew ? 0.2 : u; B.air(dt, 0, LX(lerp(-2.6, -2.9, k), lerp(9.4, 8.2, k)), LY(lerp(-2.6, -2.9, k), lerp(9.4, 8.2, k)), 0.6 * f * (1 - k)); B.air(dt, 1, LX(lerp(2.8, 2.2, k), lerp(5.8, 9.2, k)), LY(lerp(2.8, 2.2, k), lerp(5.8, 9.2, k)), 0.2 * f);
    }
    // ── appearance
    const tier = (p.loadout.armor ? itemById(p.loadout.armor.id)?.tier ?? 1 : 0) as Tier | 0, co = COATS[tier], cape = CAPE[o.idx % 2], flameC = FLAME[o.idx % 2];
    pen.begin(e.b, 6); pen.flash = Math.max(p.flash > 0 ? 0.85 : 0, 0); pen.alpha = o.alpha ?? 1; pen.ghost = o.ghost ?? 0;
    if (p.invuln > 0 && !dash && alive && !o.ghost) pen.alpha = 0.55 + 0.45 * Math.sin(t * 38);
    if (rew) { pen.tint = 0x59f0d8; pen.tintK = 0.4; pen.add = 0.12; } else if (p.st.frozen > 0) { pen.tint = 0xa0e8ff; pen.tintK = 0.55; } else if (p.st.burn > 0) { pen.tint = 0xff7a30; pen.tintK = 0.3 + 0.12 * Math.sin(t * 26); } else if (p.st.acid > 0) { pen.tint = 0x9be22d; pen.tintK = 0.25; } else if (p.st.shock > 0) { pen.tint = 0xc0ecff; pen.tintK = Math.sin(t * 60) > 0 ? 0.5 : 0; }
    // ── cloth
    const cp = this.cape, neckY = -4 + this.bob * 0.9 + crouch * 0.5 + dk * 7; cp.wind = -vx * 0.95 - f * 46 + e.wind * 60 + Math.sin(t * 1.7) * 18; if (dt > 0) {
      for (let c = 0; c < 4; c++) { const lx = lerp(-3.5, 0.6, c / 3) + chX * dk; cp.hold(c, LX(lx, neckY + 0.4 - Math.sin(c / 3 * Math.PI) * 0.5) - (dk > 0 ? dk * f * (3 - c) * 1.2 : 0), Math.min(LY(lx, neckY + 0.4 - Math.sin(c / 3 * Math.PI) * 0.5), y + 7.5)); } cp.step(dt, (qx, qy) => solidAt(e.g, qx, qy + 0.6));
      const s = this.scarf; s.hold(0, LX(-1.6 + chX * dk, neckY), LY(-1.6 + chX * dk, neckY)); s.wind = -vx * 1.7 + e.wind * 90 - f * 34 + Math.sin(t * 5) * 30; s.step(dt); }
    if (dash || (st0 === 'jump' && this.trail.length)) { this.trail.unshift(x, y); if (this.trail.length > 16) this.trail.length = 16; } else if (this.trail.length && dt > 0) this.trail.length = Math.max(0, this.trail.length - 2);
    for (let i = 0; i + 3 < this.trail.length; i += 2) { const k = 1 - i / this.trail.length; e.b.line(this.trail[i], this.trail[i + 1], this.trail[i + 2], this.trail[i + 3], 13 * k, mix(flameC, 0xff5a30, i / 16), 0.34 * k * k); }
    const coat = co.coat, capeC = tier === 6 ? 0x7a1f5a : cape;
    drawCloth(pen, cp, 4, 7, capeC, tier >= 3 ? co.trim : shade(capeC, 1.18), 0);
    // ── back arm
    const w = this.pickWeapon(p, dt); this.weapon = w; const aim = this.aim;
    const shx = LX(chX - 0.2, chY - 0.5), shy = LY(chX - 0.2, chY - 0.5);
    const melee = w.fam === 'blade', cd = Math.max(8, itemById(p.loadout.weapon?.id ?? '')?.weapon?.cooldown ?? 20), at = p.atkT, usingTool = this.toolT < ATK_SHOW, swinging = melee && at < Math.min(cd, 16) && !usingTool;
    let wa = aim, reach = 5 - this.recoil.x * 0.35, wy = 1.3;
    if (melee) { const arc = Math.min(itemById(p.loadout.weapon?.id ?? '')?.weapon?.arc ?? 2, 3.4), dir = (p.combo % 2 ? -1 : 1) * f; const D = Math.min(cd, 16);
      if (swinging) { const u = track([[0, -0.62], [1.2, -0.7], [5.5, 0.56, quadOut], [D, 0.42]], at); wa = aim + arc * u * dir; reach = track([[0, 3.2], [3, 6.2, quadOut], [D, 4.4]], at); } else { wa = aim + (-0.5 + Math.sin(t * 2.4) * 0.05) * f; reach = 4.6; wy = 2.6 + Math.sin(aim) * 0.6; } }
    if (w.fam === 'bomb') { if (usingTool) { const u = clamp01(this.toolT / 8); wa = aim - (1 - quadOut(u)) * 2.4 * f; reach = lerp(3, 6.4, quadOut(u)); } else reach = 4; }
    if (!alive) { wa = lerp(aim, f > 0 ? 0.05 : Math.PI - 0.05, dk); }
    if (rew) { wa = aim + Math.sin(t * 4) * 0.5; }
    const twoOff = w.two ? Math.min(4.2, w.len * 0.32) : 0, kick = this.recoil.x * 0.05 * f;
    const gx = shx + Math.cos(wa) * reach + (alive ? 0 : f * 2), gy = shy + Math.sin(wa) * reach + 0.7 + wy + (alive ? 0 : -0.6 * dk), wrot = wa - kick * 1.4;
    const cw = Math.cos(wrot), sw = Math.sin(wrot), bend = f, sleeve = shade(coat, SLEEVE_K);
    const armR = 1.15;
    if (wall) limb(pen, shx, shy, x - f * 4.2, y - 6.5, ARM1, ARM2, bend, armR, 1, 0.9, shade(coat, 0.7), shade(coat, 0.7));
    else if (w.two && alive) limb(pen, shx + f * 0.8, shy, gx + cw * twoOff, gy + sw * twoOff, ARM1, ARM2, bend, armR, 1, 0.9, shade(coat, 0.7), shade(coat, 0.7));
    else { const s = run ? Math.sin(this.biped.phase * TAU) * 3.4 : Math.sin(t * 2.4) * 0.3, up = air && vy > 60 ? -5 : 0; limb(pen, shx - f * 0.6, shy, shx - f * (1.6 - s * 0.5) + (swim ? Math.sin(t * 6) * 4 : 0) + (up ? -f * 3 : 0), shy + 5.2 + up - Math.abs(s) * 0.3, ARM1, ARM2, bend, armR, 1, 0.9, shade(coat, 0.7), shade(coat, 0.7)); }
    pen.dot(end.x, end.y, 1.05, shade(GLOVE, 0.75));
    // ── legs (back, then front)
    for (let i = 0; i < 2; i++) { const ft = B.f[i], dark = i ? 1 : 0.68, bx = hx + (i ? 0.8 : -0.8) * f; const ax = ft.x - Math.sin(ft.ang) * 0.2, ay = ft.y - 1.1; limb(pen, bx, hy, ax, ay, LEG1, LEG2, -f, 1.35, 1.1, 0.95, shade(0x3a3444, dark), shade(0x3a3444, dark)); const a = ft.ang; pen.cap(end.x, end.y - 0.4, 1.15, end.x, end.y + 0.1, 1.15, shade(BOOT, dark)); pen.cap(end.x - Math.cos(a) * 0.5 * f, end.y + 0.25 - Math.sin(a) * 0.5 * f, 0.95, end.x + Math.cos(a) * 1.7 * f, end.y + 0.35 + Math.sin(a) * 1.7 * f, 0.72, shade(BOOT, dark * 1.12)); if (i === 0) this.torso(e, X, turn, hx, hy, cx, cy, co, coat, tier, dk); }
    // ── head
    this.head(e, p, X, turn, chX, chY, f, flameC, dk, alive, o.idx, st?.maxHp ?? 100, !!o.ghost);
    // ── weapon + front arm
    const mx = gx + cw * (w.len), my = gy + sw * (w.len); this.muzzle.x = mx; this.muzzle.y = my;
    {
      const o0 = w.w / 2 - w.grip, fl = Math.cos(wrot) < 0 ? -1 : 1; if (w.fam === 'bomb') pen.sprite(w.id, gx + cw * 1.8, gy + sw * 1.8, 0, 1, 1, 0xffffff, 1); else pen.sprite(w.id, gx + cw * o0 + sw * w.gy * fl, gy + sw * o0 - cw * w.gy * fl, wrot, 1, fl, 0xffffff, 1);
      if (w.glow > 0 && alive && !o.ghost) { e.b.glow(gx + cw * w.len * 0.65, gy + sw * w.len * 0.65, 5 + w.len * 0.5, w.accent, w.glow * (0.26 + 0.05 * Math.sin(t * 9))); if (w.tier >= 5 && dt > 0 && Math.random() < dt * 14 * (w.tier - 3)) e.parts.spawn(K.MOTE, gx + cw * w.len * Math.random(), gy + sw * w.len * Math.random(), (Math.random() - 0.5) * 14, -10 - Math.random() * 14, 0.6, 0.5, w.accent); }
    }
    limb(pen, shx, shy, gx, gy, ARM1, ARM2, bend, armR + 0.05, 1.05, 0.95, sleeve, sleeve); pen.cap(lerp(end.jx, end.x, 0.7), lerp(end.jy, end.y, 0.7), 1.12, end.x, end.y, 1.05, co.trim, co.glow * 0.6, 0.3); pen.dot(end.x + cw * 0.5, end.y + sw * 0.5, 1.15, GLOVE);
    if (alive) this.crescent(e, w, p, swinging, at, shx, shy, aim, f);
  }
  private pickWeapon(p: PlayerEnt, dt: number): HeldWeapon {
    if (p.toolCd > this.prevTool + 1 && p.toolCd > 2) { this.toolT = 0; this.kick(0.35); } this.toolT += dt * 60; this.prevTool = p.toolCd;
    if (p.atkT < this.prevAtk && p.atkT < 3) this.toolT = 99; this.prevAtk = p.atkT;
    const id = this.toolT < ATK_SHOW + 6 && p.loadout.tool ? p.loadout.tool.id : p.loadout.weapon?.id ?? 'blade1'; return heldWeapon(itemById(id) ?? ({ id, icon: id, tier: 1 } as never));
  }
  private torso(e: Env, X: Xf, turn: number, hx: number, hy: number, cx: number, cy: number, co: Coat, coat: number, tier: number, dk: number): void {
    const { pen } = e, f = X.f, P = (lx: number, ly: number): [number, number] => [X.X(lx * turn, ly - 9), X.Y(lx * turn, ly - 9)];
    // skirt flares with speed
    const sw = clamp(-this.vx * 0.008 * f, -1.6, 1.6), lift = clamp(-this.vy * 0.006, -0.8, 1.4), hem = 5.6 - Math.abs(sw) * 0.25 + lift * -0.5 + this.bob * 0.4;
    if (dk < 0.3) { const a = P(-2.1, 0.8 + this.bob * 0.7), b = P(2.1, 0.8 + this.bob * 0.7), c = P(3.1 + sw * 0.7, hem), d = P(0.1 + sw, hem + 0.7), g = P(-3 + sw * 1.2, hem);
      pen.tri(a[0], a[1], d[0], d[1], g[0], g[1], shade(coat, 0.78)); pen.tri(a[0], a[1], b[0], b[1], d[0], d[1], shade(coat, 0.98)); pen.tri(b[0], b[1], c[0], c[1], d[0], d[1], shade(coat, 0.9)); pen.cap(g[0], g[1], 0.42, d[0], d[1], 0.42, co.trim, co.glow, 0.3); pen.cap(d[0], d[1], 0.42, c[0], c[1], 0.42, co.trim, co.glow, 0.3); }
    pen.cap(hx, hy, 2.3, cx, cy, 2.55, coat); const m = P(0.9, 0.3 + this.bob * 0.8), n = P(1.1, -2.6 + this.bob);
    if (dk < 0.3) { pen.cap(m[0], m[1], 0.4, n[0], n[1], 0.4, co.trim, co.glow, 0.4); const b1 = P(-2.3, 1.2 + this.bob * 0.7), b2 = P(2.3, 1.2 + this.bob * 0.7); pen.cap(b1[0], b1[1], 0.55, b2[0], b2[1], 0.55, 0x4a3024); const k = P(1, 1.2 + this.bob * 0.7); pen.dot(k[0], k[1], 0.75, 0xd8b050, 0.1, 0.8);
      if (tier >= 3) for (const s of [-1, 1]) { const q = P(s * 2.5, -3.2 + this.bob); pen.dot(q[0], q[1], 1.45, co.trim, co.glow * 0.5, 0.7); }
      if (tier >= 4) { const q = P(0.2, -1.4 + this.bob); pen.dot(q[0], q[1], 0.8, co.trim, 1.2); e.b.glow(q[0], q[1], 7, co.trim, 0.12 * co.glow); } }
  }
  private head(e: Env, p: PlayerEnt, X: Xf, turn: number, chX: number, chY: number, f: number, col: number, dk: number, alive: boolean, idx: number, maxHp: number, ghost: boolean): void {
    const { pen, t, dt } = e; let lx = chX * 0.3 + 0.5 + this.headX.x, ly = -6.7 + this.bob * 1.15 + this.headY.x * 0.6 + (chY + 2.4 - this.bob) * 0.8 * (1 - dk); let hrot = X.rot * 0.6 + this.headX.x * 0.09 * f;
    if (!alive) { lx = lerp(lx, 5.4, dk); ly = -6.7 + this.headFall; hrot += this.headRoll * f; }
    // scarf + collar
    const s = this.scarf, sc = CAPE[idx % 2]; for (let i = s.n - 1; i > 0; i--) pen.cap(s.x[i], s.y[i], 0.55 + (i === s.n - 1 ? 0.25 : 0), s.x[i - 1], s.y[i - 1], 0.75, shade(sc, i % 2 ? 1.25 : 1.05));
    const c0x = X.X((chX - 1.8) * turn, chY - 1.8 - 9), c0y = X.Y((chX - 1.8) * turn, chY - 1.8 - 9), c1x = X.X((chX + 1.8) * turn, chY - 1.6 - 9), c1y = X.Y((chX + 1.8) * turn, chY - 1.6 - 9); pen.cap(c0x, c0y, 1.05, c1x, c1y, 1.05, shade(sc, 1.12));
    const hx = X.X(lx * turn, ly - 9), hy = X.Y(lx * turn, ly - 9), c = Math.cos(hrot), sn = Math.sin(hrot); this.lamp.x = hx; this.lamp.y = hy;
    const hpK = clamp01(p.hp / maxHp); this.low = damp(this.low, alive ? 0.5 + 0.5 * Math.min(1, hpK * 1.5) : 0, alive ? 5 : 3.5, dt); const k = this.low, fl = 1 + 0.06 * Math.sin(t * 13 + idx) + 0.05 * Math.sin(t * 23.7) + (hpK < 0.3 ? 0.18 * Math.sin(t * 9) : 0);
    // glass (glows), flame (three blobs, tip lags), face
    pen.box(hx, hy + 0.4, 7.2 * (0.55 + 0.45 * turn), 6, hrot, 0.8, mix(0x2a1a1c, shade(col, 0.55), k), 0.35 * k); const tip = this.flameLean.x;
    if (k > 0.05) { const px = (u: number, v: number): number => hx + u * c - v * sn, py = (u: number, v: number): number => hy + u * sn + v * c;
      pen.cap(px(0, 1.7), py(0, 1.7), 2.35 * k * fl, px(tip * 0.4, -0.8), py(tip * 0.4, -0.8), 1.55 * k * fl, col, 0.9); pen.cap(px(tip * 0.4, -0.8), py(tip * 0.4, -0.8), 1.5 * k, px(tip, -2.9 * fl), py(tip, -2.9 * fl), 0.3, shade(col, 1.1), 1); pen.cap(px(0, 2), py(0, 2), 1.6 * k, px(tip * 0.3, 0.1), py(tip * 0.3, 0.1), 1.05 * k, mix(col, 0xfff4d0, 0.6), 1.1);
      // eyes look where you aim
      const ax = Math.cos(this.aim) * 0.85, ay = Math.sin(this.aim) * 0.6, bl = p.state === 'hurt' ? 0.25 : blink(t, idx + 1); for (const s1 of [-1, 1]) pen.cap(px(s1 * 1.05 * turn + ax, 0.7 + ay - 0.55 * bl), py(s1 * 1.05 * turn + ax, 0.7 + ay - 0.55 * bl), 0.46, px(s1 * 1.05 * turn + ax, 0.7 + ay + 0.5 * bl), py(s1 * 1.05 * turn + ax, 0.7 + ay + 0.5 * bl), 0.46, 0x24101a); }
    pen.sprite('wick_frame', hx, hy, hrot, 0.9 * (0.55 + 0.45 * turn) * f, 0.9, 0xffffff, 1);
    // glass highlight + corona
    pen.cap(hx - 1.9, hy - 0.9, 0.28, hx - 2.1, hy + 0.7, 0.24, 0xffffff, 0.5); if (!ghost) { e.b.glow(hx, hy, 14 * k + 2, col, 0.2 * k * fl); if (p.st.burn > 0 && Math.random() < dt * 40) e.parts.spawn(K.EMBER, hx, hy + 6, 0, -20, 0.7, 0.7, 0xff8030); }
    if (!alive && this.deadT > 0.35 && this.deadT < 2.4 && Math.random() < dt * 16) e.parts.spawn(K.SMOKE, hx, hy - 3, 0, -12, 1.4, 3, 0x5a5460);
  }
  /** melee sweep mesh: additive crescent that eats its own tail */
  private crescent(e: Env, w: HeldWeapon, p: PlayerEnt, on: boolean, at: number, x: number, y: number, aim: number, f: number): void {
    if (!on || at > 11) return; const it = itemById(p.loadout.weapon?.id ?? '')?.weapon; const range = it?.range ?? 24, arc = Math.min(it?.arc ?? 2, 5.8), dir = (p.combo % 2 ? -1 : 1) * f;
    const h = track([[0, -0.6], [5, 0.55, quadOut], [11, 0.6]], at), tl = track([[0, -0.6], [2.5, -0.5], [11, 0.58, quadOut]], at), a0 = aim + arc * tl * dir, a1 = aim + arc * h * dir, k = 1 - clamp01((at - 4) / 7); if (Math.abs(a1 - a0) < 0.04) return;
    const n = Math.max(6, Math.ceil(Math.abs(a1 - a0) * 5)); const lum = 0.55 + w.glow * 0.5; let ox = 0, oy = 0;
    for (let i = 0; i <= n; i++) { const u = i / n, a = lerp(a0, a1, u), r = range * (0.93 + 0.07 * Math.sin(u * Math.PI)), qx = x + Math.cos(a) * r, qy = y + Math.sin(a) * r;
      if (i) { const v = u * u; e.b.line(ox, oy, qx, qy, 1 + 2.2 * v, 0xffffff, 0.9 * v * k * lum); for (let j = 1; j < 4; j++) { const s = 1 - j * 0.085 * (0.4 + v), ix = x + (ox - x) * s, iy = y + (oy - y) * s, jx = x + (qx - x) * s, jy = y + (qy - y) * s; e.b.line(ix, iy, jx, jy, range * 0.11, w.accent === 0x5c6470 ? 0xffd9a0 : w.accent, (0.4 - j * 0.08) * v * k * lum); } } ox = qx; oy = qy; }
    if (w.tier >= 3 && Math.random() < 0.7) { const a = a1, r = range * (0.6 + Math.random() * 0.4); e.parts.spawn(K.SPARK, x + Math.cos(a) * r, y + Math.sin(a) * r, -Math.sin(a) * dir * 90, Math.cos(a) * dir * 90, 0.4, 0.5, w.accent); }
  }
}
