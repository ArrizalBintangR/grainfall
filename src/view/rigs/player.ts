/** The Wick: a diver whose hair burns like a lamp wick. Every form is a filled closed cubic path (see ../bezier); forms part by value, never by outline. Local space: origin = hitbox centre, soles at +9, y down, x mirrored by facing. */
import type { PlayerEnt, Tier } from '../../core/types';
import { itemById } from '../../data/items';
import { clamp, clamp01, damp, dampAng, lerp, quadOut, Spring } from '../ease';
import { track } from '../tween';
import { cloth, chain, type Verlet } from '../verlet';
import { mix, shade, solidAt, TAU, type Pen } from '../util';
import { arm, drape, eye, Fr, lock, mass, reach, ribbon, skin, taper, tip } from '../bezier';
import { heldWeapon, type HeldWeapon } from '../weapons';
import { K } from '../particles';
import { Biped, blink, type Env } from './common';

interface Coat { coat: number; trim: number; hem: number; glow: number }
const COATS: Coat[] = [
  { coat: 0x3a4a66, trim: 0x8a7a5a, hem: 0x2c3850, glow: 0 }, { coat: 0x47586e, trim: 0xa9b4bd, hem: 0x37455a, glow: 0 }, { coat: 0x7a4634, trim: 0xe09058, hem: 0x5c3226, glow: 0 }, { coat: 0x7a4c2a, trim: 0xe8bc48, hem: 0x5a361e, glow: 0.1 },
  { coat: 0x2d6a70, trim: 0xa0f0e4, hem: 0x1f4c54, glow: 0.45 }, { coat: 0xa88428, trim: 0xfff0a0, hem: 0x7a5c1a, glow: 0.6 }, { coat: 0x2a1836, trim: 0xff5fa0, hem: 0x4a1f46, glow: 1 },
];
export const CAPE = [0xb8432f, 0x2f8f9a], FLAME = [0xffa53e, 0x6fdcff];
const LEG1 = 2.95, LEG2 = 3, ARM1 = 3.3, ARM2 = 3.3, HIP = 2.1, BOOT = 0x3a2620, TROUSER = 0x2b2838;
/** two divers, two heads: skin, hair at the root, and a different cut */
const SKIN = [0xe0a67c, 0x8f5c42], HAIR = [0x3a1c22, 0x16283a];
const ATK_SHOW = 14;

export class PlayerRig {
  biped = new Biped(); cape: Verlet; scarf: Verlet; fr = new Fr(); hd = new Fr();
  squash = new Spring(1, 1, 5.2, 0.32); lean = 0; recoil = new Spring(0, 0, 7, 0.45); headX = new Spring(0, 0, 4.5, 0.35); headY = new Spring(0, 0, 5, 0.35);
  flameLean = new Spring(0, 0, 2.6, 0.3); face = 1; faceT = 1; lx = NaN; ly = 0; vx = 0; vy = 0; aim = 0; toolT = 99; prevTool = 0; prevAtk = 0; bob = 0; deadT = 0; spin = 0; hop = 0; low = 1;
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
    if (!alive) this.deadT += dt; else this.deadT = 0;
    const dk = quadOut(clamp01(this.deadT / 0.5)); if (dk > 0) rot = lerp(rot, -1.42 * f, dk) + Math.sin(clamp01(this.deadT / 0.75) * Math.PI) * 0.1 * f * (this.deadT > 0.5 ? 1 : 0);
    const run = this.biped.moving * (p.ground ? 1 : 0), bobv = Math.abs(Math.sin(this.biped.phase * TAU + 0.6)); this.bob = run * bobv * 1.25 + (1 - run) * (Math.sin(t * 2.4 + o.idx) * 0.28 + 0.1);
    const X = this.fr.set(x + f * 7 * dk, y + 9 - 2.5 * dk, rot, sx * lerp(1, 0.95, run) * turn * f, sy); X.e -= X.c * 9; X.f -= X.d * 9; // origin = hitbox centre, pivot = soles
    const LX = (lx: number, ly: number): number => X.X(lx, ly), LY = (lx: number, ly: number): number => X.Y(lx, ly);
    const crouch = Math.max(0, 1 - sq) * 5, hipY = HIP + this.bob * 0.55 + crouch * 0.2, top = this.bob + crouch * 0.5, chX = 0.35 * run;
    // ── feet
    const B = this.biped, base = y + 9; B.onStep = undefined;
    if (alive && p.ground && !dash && !rew) B.ground(e.g, dt, x, base, vx, 1.7, 1, 3);
    else if (!alive) { B.air(dt, 0, LX(-1.6, 8.2), LY(-1.6, 8.2), rot * 0.8, 30); B.air(dt, 1, LX(1.5, 8.9), LY(1.5, 8.9), rot * 1.05, 30); }
    else if (wall) { const w = -f; B.air(dt, 0, x + w * 3.4, y + 8.4 + Math.sin(t * 20) * 0.2, -w * 1.1); B.air(dt, 1, x + w * 3.4, y + 4.6, -w * 1.1); }
    else if (swim) { const k = Math.sin(t * 11) * 2.4; B.air(dt, 0, LX(-0.6 + k * 0.4, 8.6), LY(-0.6 + k * 0.4, 8.6), 0.9 * f, 22); B.air(dt, 1, LX(-0.4 - k * 0.5, 8), LY(-0.4 - k * 0.5, 8), 0.7 * f, 22); }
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
    const cp = this.cape, neckY = -3.7 + top * 0.95; cp.wind = -vx * 0.95 - f * 46 + e.wind * 60 + Math.sin(t * 1.7) * 18; if (dt > 0) {
      for (let c = 0; c < 4; c++) { const lx = lerp(-3.1, 0.9, c / 3), ly = neckY + [0.5, -0.35, -0.5, 0.1][c]; cp.hold(c, LX(lx, ly), Math.min(LY(lx, ly), y + 7.5)); } cp.step(dt, (qx, qy) => solidAt(e.g, qx, qy + 0.6));
      const s = this.scarf; s.hold(0, LX(-1.5, neckY - 0.3), LY(-1.5, neckY - 0.3)); s.wind = -vx * 1.7 + e.wind * 90 - f * 34 + Math.sin(t * 5) * 30; s.step(dt); }
    if (dash || (st0 === 'jump' && this.trail.length)) { this.trail.unshift(x, y); if (this.trail.length > 16) this.trail.length = 16; } else if (this.trail.length && dt > 0) this.trail.length = Math.max(0, this.trail.length - 2);
    for (let i = 0; i + 3 < this.trail.length; i += 2) { const k = 1 - i / this.trail.length; e.b.line(this.trail[i], this.trail[i + 1], this.trail[i + 2], this.trail[i + 3], 13 * k, mix(flameC, 0xff5a30, i / 16), 0.34 * k * k); }
    const coat = co.coat, capeC = tier === 6 ? 0x7a1f5a : cape;
    drape(pen, cp, 4, 7, shade(capeC, 0.72), tier >= 3 ? shade(co.trim, 0.8) : shade(capeC, 0.5), { jag: tier < 3 ? 0.55 : 0.25, glow: co.glow * 0.4 });
    { const sc = this.scarf, sn = sc.n; ribbon(pen, sc.x, sc.y, sn, (i) => [0.75, 0.95, 0.7, 0.85, 0.5, 0][i] ?? 0.4, (i) => [0.6, 0.45, 0.65, 0.4, 0.45, 0][i] ?? 0.4, shade(cape, 1.12)); taper(pen, null, sc.x[0], sc.y[0], sc.x[4], sc.y[4], 0.24, 0.3 * f, shade(cape, 0.66)); }
    // ── back arm
    const w = this.pickWeapon(p, dt); this.weapon = w; const aim = this.aim;
    const shx = LX(chX + 0.9, -2.5 + top), shy = LY(chX + 0.9, -2.5 + top), bkx = LX(chX - 1.3, -2.9 + top), bky = LY(chX - 1.3, -2.9 + top); // near shoulder sits lower than the far one
    const melee = w.fam === 'blade', cd = Math.max(8, itemById(p.loadout.weapon?.id ?? '')?.weapon?.cooldown ?? 20), at = p.atkT, usingTool = this.toolT < ATK_SHOW, swinging = melee && at < Math.min(cd, 16) && !usingTool;
    let wa = aim, reach0 = 5 - this.recoil.x * 0.35, wy = 1.3;
    if (melee) { const arc = Math.min(itemById(p.loadout.weapon?.id ?? '')?.weapon?.arc ?? 2, 3.4), dir = (p.combo % 2 ? -1 : 1) * f; const D = Math.min(cd, 16);
      if (swinging) { const u = track([[0, -0.62], [1.2, -0.7], [5.5, 0.56, quadOut], [D, 0.42]], at); wa = aim + arc * u * dir; reach0 = track([[0, 3.2], [3, 6.2, quadOut], [D, 4.4]], at); } else { wa = aim + (-0.5 + Math.sin(t * 2.4) * 0.05) * f; reach0 = 4.6; wy = 2.6 + Math.sin(aim) * 0.6; } }
    if (w.fam === 'bomb') { if (usingTool) { const u = clamp01(this.toolT / 8); wa = aim - (1 - quadOut(u)) * 2.4 * f; reach0 = lerp(3, 6.4, quadOut(u)); } else reach0 = 4; }
    if (!alive) { wa = lerp(aim, f > 0 ? -2.7 : -0.44, dk); reach0 = lerp(reach0, 6, dk); wy = lerp(wy, 2.2, dk); }
    if (rew) { wa = aim + Math.sin(t * 4) * 0.5; }
    const twoOff = w.two ? Math.min(4.2, w.len * 0.32) : 0, kick = this.recoil.x * 0.05 * f;
    const gx = shx + Math.cos(wa) * reach0, gy = shy + Math.sin(wa) * reach0 + 0.7 + wy, wrot = wa - kick * 1.4;
    const cw = Math.cos(wrot), sw = Math.sin(wrot), bend = f, far = shade(coat, 0.62), skinC = SKIN[o.idx % 2];
    // far arm: sleeve in one skin, wide loose cuff, bare hand
    { let ax: number, ay: number, ha: number; if (wall) { ax = x - f * 4.2; ay = y - 6.5; ha = -Math.PI / 2; } else if (w.two && alive) { ax = gx + cw * twoOff; ay = gy + sw * twoOff; ha = wrot; }
      else { const s = run ? Math.sin(this.biped.phase * TAU) * 3.4 : Math.sin(t * 2.4) * 0.3, up = air && vy > 60 ? -5 : 0; ax = LX(-2.2 + s * 0.7 + (swim ? Math.sin(t * 6) * 4 : 0) - (up ? 2 : 0), 2 + top + up - Math.abs(s) * 0.3); ay = LY(-2.2 + s * 0.7 - (up ? 2 : 0), 2 + top + up - Math.abs(s) * 0.3); ha = NaN; }
      reach(bkx, bky, ax, ay, ARM1, ARM2, bend); hand(pen, tip.x, tip.y, Number.isNaN(ha) ? tip.a : ha, f, 0.92, shade(skinC, 0.7), !Number.isNaN(ha)); skin(pen, bkx, bky, tip.jx, tip.jy, tip.x, tip.y, 1.35, 0.95, 0.85, far, { flare: 1.25, fold: 1 }); }
    // legs: one skin from inside the coat to inside the boot
    for (let i = 0; i < 2; i++) { const ft = B.f[i], k = i ? 1 : 0.62, hx = LX(i ? 0.75 : -0.85, hipY), hy = LY(i ? 0.75 : -0.85, hipY), an = Math.cos(ft.ang) * 1.5, as = Math.sin(ft.ang) * 1.5; reach(hx, hy, ft.x + as, ft.y - an, LEG1, LEG2, -f); skin(pen, hx, hy, tip.jx, tip.jy, tip.x, tip.y, i ? 1.7 : 1.55, 1.12, 0.85, shade(TROUSER, k * 1.12), { fold: i ? 2 : 1 }); this.boot(pen, tip.x - as, tip.y + an, ft.ang, f, i ? 1 : 0.94, shade(BOOT, k * 1.15), i, tier); }
    this.torso(e, X, top, hipY, co, coat, tier, f);
    this.head(e, p, X, chX, top, f, flameC, dk, alive, o.idx, st?.maxHp ?? 100, !!o.ghost);
    // ── weapon + front arm
    const mx = gx + cw * (w.len), my = gy + sw * (w.len); this.muzzle.x = mx; this.muzzle.y = my;
    {
      const o0 = w.w / 2 - w.grip, fl = Math.cos(wrot) < 0 ? -1 : 1; if (w.fam === 'bomb') pen.sprite(w.id, gx + cw * 1.8, gy + sw * 1.8, 0, 1, 1, 0xffffff, 1); else pen.sprite(w.id, gx + cw * o0 + sw * w.gy * fl, gy + sw * o0 - cw * w.gy * fl, wrot, 1, fl, 0xffffff, 1);
      if (w.glow > 0 && alive && !o.ghost) { e.b.glow(gx + cw * w.len * 0.65, gy + sw * w.len * 0.65, 5 + w.len * 0.5, w.accent, w.glow * (0.26 + 0.05 * Math.sin(t * 9))); if (w.tier >= 5 && dt > 0 && Math.random() < dt * 14 * (w.tier - 3)) e.parts.spawn(K.MOTE, gx + cw * w.len * Math.random(), gy + sw * w.len * Math.random(), (Math.random() - 0.5) * 14, -10 - Math.random() * 14, 0.6, 0.5, w.accent); }
    }
    reach(shx, shy, gx, gy, ARM1, ARM2, bend); hand(pen, tip.x, tip.y, wrot, f, 1, skinC, true); const ex = tip.x, ey = tip.y, jx = tip.jx, jy = tip.jy, ea = tip.a, ec = Math.cos(ea), es = Math.sin(ea);
    skin(pen, shx, shy, jx, jy, ex, ey, 1.75, 1.15, 0.95, shade(coat, 1.12), { flare: 1.3, fold: 2, shade: 0.74 });
    // turned-back cuff: deeper on the outside of the wrist
    mass(pen, null, [ex - es * 1.35 - ec * 0.1, ey + ec * 1.35 - es * 0.1, 1, ex + ec * 0.35, ey + es * 0.35, 0, ex + es * 1.2, ey - ec * 1.2, 1, ex + es * 1.05 - ec * 1.5, ey - ec * 1.05 - es * 1.5, 0, ex - es * 1.05 - ec * 0.95, ey + ec * 1.05 - es * 0.95, 0], co.trim, co.glow * 0.6, 0.3, 0.8);
    this.pauldron(pen, X, chX, top, tier, co);
    if (alive) this.crescent(e, w, p, swinging, at, shx, shy, aim, f);
  }
  private pickWeapon(p: PlayerEnt, dt: number): HeldWeapon {
    if (p.toolCd > this.prevTool + 1 && p.toolCd > 2) { this.toolT = 0; this.kick(0.35); } this.toolT += dt * 60; this.prevTool = p.toolCd;
    if (p.atkT < this.prevAtk && p.atkT < 3) this.toolT = 99; this.prevAtk = p.atkT;
    const id = this.toolT < ATK_SHOW + 6 && p.loadout.tool ? p.loadout.tool.id : p.loadout.weapon?.id ?? 'blade1'; return heldWeapon(itemById(id) ?? ({ id, icon: id, tier: 1 } as never));
  }
  /** boot in its own frame: origin under the ankle on the ground, toe to +x */
  private boot(p: Pen, x: number, y: number, ang: number, f: number, k: number, c: number, near: number, tier: number): void {
    const m = B0.set(x, y, ang, f * k, k), h = tier >= 4 ? 0.5 : 0; mass(p, m, [-1.25, -3 - h, 1, -1.05, -1.5, 0, -1.45, -0.5, 0, -1.2, 0.05, 1, 0.5, -0.1, 0, 2.3, 0.05, 1, 2.65, -0.75, 0, 1.5, -1.45, 0, 0.95, -2.2, 0, 1.25, -3.3 - h, 1], c);
    mass(p, m, [-1.2, -0.3, 1, 0.4, -0.45, 0, 2.6, -0.3, 1, 2.35, 0.12, 0, -1.25, 0.12, 0], shade(c, 0.5), 0, 0, 0.4); taper(p, m, -1.15, -2.3, 1.15, -2.5, near ? 0.3 : 0.2, -0.2, shade(c, 1.35)); if (near) taper(p, m, 0.9, -1.8, -0.4, -0.8, 0.2, 0.15, shade(c, 0.55));
  }
  private torso(e: Env, X: Fr, u: number, hip: number, co: Coat, coat: number, tier: number, f: number): void {
    const p = e.pen, sw = clamp(-this.vx * 0.008 * f, -1.6, 1.6), lift = clamp(-this.vy * 0.006, -0.8, 1.4), h = hip - HIP, tail = (tier >= 4 ? 0.9 : 0) - lift * 0.5, t = e.t, br = Math.sin(t * 2.4) * 0.12, dark = shade(coat, 0.6), mid = shade(coat, 0.8);
    // lining seen through the front split, behind everything
    mass(p, X, [-2.3, 1 + h, 0, 1.9, 1 + h, 0, 2.2 + sw * 0.7, 4.4 + h, 1, -0.4 + sw, 5 + h, 0, -2.6 + sw, 4.6 + h, 1], shade(coat, 0.38));
    // coat: one mass, collar to hem. far shoulder is high and square, near shoulder drops; the tail is longer behind
    mass(p, X, [-0.9, -4.7 + u, 0, -2.75, -3.75 + u, 0, -2.75, -1.6 + u, 0, -1.95, 0.4 + u * 0.6, 0, -2.7 + sw * 0.4, 3 + h, 0, -3.7 + sw * 1.2, 5.6 + tail + h, 1, -2.2 + sw * 1.1, 5.3 + tail + h, 0, -0.9 + sw, 6.2 + tail * 0.7 + h, 1, 0.1 + sw * 0.6, 3.4 + h, 0, 0.75, 1.5 + h, 1, 1.3 + sw * 0.5, 3.2 + h, 0, 2.7 + sw * 0.7, 4.7 + h, 1, 2.75 + sw * 0.4, 2.6 + h, 0, 1.95, 0.5 + u * 0.6, 0, 2.55 + br, -1.5 + u, 0, 2.25 + br, -3.3 + u, 0, 0.9, -4.5 + u, 0], coat, tier === 6 ? 0.04 : 0);
    // core shadow down the back, so the body turns by value
    mass(p, X, [-2.7, -3.4 + u, 1, -1.5, -2.6 + u, 0, -1.25, -0.4 + u, 0, -1.35 + sw * 0.4, 2.4 + h, 0, -2 + sw * 1.1, 5.2 + tail + h, 1, -3.45 + sw * 1.2, 5.4 + tail + h, 1, -2.55 + sw * 0.4, 3 + h, 0, -1.85, 0.4 + u * 0.6, 0, -2.6, -1.6 + u, 0], dark, 0, 0, 0.9);
    // folds: pulled from the belt and the near armpit, no two alike
    taper(p, X, -0.7, 1.3 + h, -1.1 + sw, 5.6 + h, 0.42, 0.25, dark); taper(p, X, 1.75, 1.2 + h, 2.2 + sw * 0.6, 4.1 + h, 0.3, -0.2, mid); taper(p, X, 0.1, -0.6 + u, -1.5, 0.3 + u, 0.26, 0.2, dark); taper(p, X, 2.2, -1.5 + u, 0.5, -0.2 + u, 0.34, 0.3, mid); taper(p, X, -0.2, 1.6 + h, -0.35 + sw * 0.8, 3.7 + h, 0.24, -0.15, shade(coat, 1.25));
    // facing: a tapering trim that follows the opening
    mass(p, X, [0.75, -4.4 + u, 1, 1.55, -2.6 + u, 0, 1.25, -0.6 + u, 0, 0.95, 1.3 + h, 1, 0.75, -0.7 + u, 0, 0.95, -2.5 + u, 0], co.trim, co.glow, 0.4, 0.5); mass(p, X, [-3.7 + sw * 1.2, 5.6 + tail + h, 1, -2.2 + sw * 1.1, 5.3 + tail + h, 0, -0.9 + sw, 6.2 + tail * 0.7 + h, 1, -2.2 + sw * 1.1, 4.75 + tail + h, 0], co.trim, co.glow, 0.3, 0.5);
    // belt slung low on one hip, loose end hanging
    mass(p, X, [-2.05, 0.15 + h, 1, 0, 0.75 + h, 0, 2.05, 0.35 + h, 1, 2.1, 1.15 + h, 0, 0.2, 1.75 + h, 0, -2.1, 0.8 + h, 0], 0x3c241c, 0, 0, 0.6); lock(p, X, 1.35, 1.2 + h, 0.4, 1.9, 2.4 + h, 1.5 + sw * 0.5, 3.6 + h, 0x54342a, 0, 0, 0.5); mass(p, X, [0.85, 0.55 + h, 1, 1.75, 0.4 + h, 0, 1.85, 1.35 + h, 1, 0.95, 1.6 + h, 0], 0xe0b858, 0.1, 0.8);
    if (tier >= 4) { mass(p, X, [1.75, -2.9 + u, 1, 2.2, -2.1 + u, 0, 1.85, -1.3 + u, 1, 1.35, -2 + u, 0], co.trim, 1.2, 0, 0.6); e.b.glow(X.X(1.8, -2.1 + u), X.Y(1.8, -2.1 + u), 7, co.trim, 0.12 * co.glow); }
  }
  /** near-shoulder piece only: armour is worn lopsided on purpose; each tier has its own shape */
  private pauldron(p: Pen, X: Fr, x: number, u: number, tier: number, co: Coat): void {
    if (tier < 2) return; const c = tier === 2 ? shade(co.coat, 1.35) : co.trim, g = co.glow * 0.4, M = tier >= 3 ? 0.7 : 0;
    if (tier >= 5) { lock(p, X, x + 0.3, -3.6 + u, 0.75, x - 0.9, -5 + u, x - 2.6, tier === 6 ? -7.2 + u : -6 + u, shade(c, 0.75), g, M); if (tier === 6) lock(p, X, x + 1.4, -3.6 + u, 0.6, x + 1.8, -4.8 + u, x + 1.2, -6.2 + u, shade(c, 0.9), g, M); }
    mass(p, X, [x - 0.9, -3.2 + u, 0, x + 0.5, -4.35 + u, 0, x + 2.2, -3.6 + u, 0, x + (tier >= 4 ? 3.3 : 2.7), -1.9 + u, 1, x + 1.5, -2.1 + u, 0, x + 0.6, -1.35 + u, tier >= 3 ? 1 : 0, x - 0.4, -2.1 + u, 0], c, g, M);
    mass(p, X, [x - 0.8, -2.9 + u, 1, x + 0.7, -2.7 + u, 0, x + 2.7, -2.1 + u, 1, x + 1.5, -2.1 + u, 0, x + 0.6, -1.45 + u, 0, x - 0.35, -2.1 + u, 0], shade(c, 0.62), g, M, 0.6);
  }
  private head(e: Env, p: PlayerEnt, X: Fr, chX: number, u: number, f: number, col: number, dk: number, alive: boolean, idx: number, maxHp: number, ghost: boolean): void {
    const { pen, t, dt } = e, v = idx % 2, sk = SKIN[v], hair = HAIR[v], sc = CAPE[v], hurt = p.state === 'hurt', nod = this.headX.x * 0.12 + clamp(Math.sin(this.aim) * 0.22, -0.2, 0.2) + (alive ? 0 : -0.25 * dk);
    const H = this.hd.on(X, chX + 0.25 + this.headX.x * 0.5, -4.3 + u * 1.1 + this.headY.x * 0.45, nod);
    const hpK = clamp01(p.hp / maxHp); this.low = damp(this.low, alive ? 0.5 + 0.5 * Math.min(1, hpK * 1.5) : 0, alive ? 5 : 3.5, dt); const k = this.low, fl = 1 + 0.06 * Math.sin(t * 13 + idx) + 0.05 * Math.sin(t * 23.7) + (hpK < 0.3 ? 0.18 * Math.sin(t * 9) : 0);
    // wind on the hair, in head space: + = towards the face
    const L = this.flameLean.x * f * 1.5, up = clamp(this.vy * 0.006, -1.4, 2.2), W = (i: number): number => Math.sin(t * (3.1 + i * 0.37) + i * 1.9) * 0.35;
    /** one lock: dark at the root, burning towards the tip */
    const burn = (i: number, rx: number, ry: number, w: number, cx: number, cy: number, tx: number, ty: number, hot: number): void => {
      const qx = cx + L * 0.35 + W(i) * 0.4, qy = cy - up * 0.3, ex = tx + L + W(i), ey = ty - up + W(i + 5) * 0.5; lock(pen, H, rx, ry, w, qx, qy, ex, ey, i % 2 ? shade(hair, 1.12) : hair, 0.1 * k);
      if (hot > 0) { const at = (z: number, a: number, b: number, c: number): number => lerp(lerp(a, b, z), lerp(b, c, z), z), a = 1 - hot, sx = at(a, rx, qx, ex), sy = at(a, ry, qy, ey), mx = at(a + hot * 0.5, rx, qx, ex), my = at(a + hot * 0.5, ry, qy, ey), dx = ex - sx, dy = ey - sy, l = Math.hypot(dx, dy) || 1, bow = ((mx - (sx + ex) / 2) * -dy + (my - (sy + ey) / 2) * dx) / l;
        taper(pen, H, sx, sy, ex, ey, w * 0.46, bow, mix(shade(hair, 1.2), shade(col, 0.86), k), (0.3 + 0.7 * k) * k * fl); taper(pen, H, lerp(sx, ex, 0.42), lerp(sy, ey, 0.42) + 0.02, ex, ey, w * 0.2, bow * 0.45, mix(hair, mix(col, 0xfff4d0, 0.6), k), 1.1 * k * fl); }
    };
    // hair behind the head
    if (v === 0) { burn(0, -1.4, -1.9, 0.9, -3.2, -0.9, -4.1, 0.9, 0); burn(1, -1.6, -3.3, 1.6, -5.6, -3.2, -8.6, -0.9, 0.62); burn(2, -2.1, -4.3, 0.85, -4.6, -5.4, -5.9, -5, 0.3); burn(3, -1, -4.9, 1.75, -4.6, -8, -8, -7.7, 0.6); }
    else { burn(0, -1.5, -3.2, 1.5, -5, -3.4, -4.6, 0.6, 0); burn(1, -3.6, -1.9, 1.1, -5.4, 0.9, -4.1, 4.6, 0.5); burn(2, -0.7, -5, 1.2, -3, -6.8, -4.9, -6.4, 0.5); }
    // neck runs up into the jaw and down into the collar
    mass(pen, H, [-1.15, -1.6, 0, 0.95, -1.4, 0, 1.05, 0.6, 0, 0.6, 1.5, 0, -1.2, 1.3, 0, -1.1, 0, 0], shade(sk, 0.62));
    // skull and face in one contour: brow, nose, lip, chin
    mass(pen, H, [-2.1, -3.2, 0, -1.2, -5.2, 0, 0.9, -5.5, 0, 2.3, -4.4, 0, 2.45, -3.35, 0, 3.05, -2.35, 1, 2.45, -1.95, 0, 2.5, -1.35, 0, 1.75, -0.55, 0, 0.4, -0.65, 0, -1, -1.6, 0], sk, k * 0.05);
    mass(pen, H, [-1.6, -3.4, 1, -0.5, -2.6, 0, 0.1, -1.4, 0, 1.6, -0.95, 0, 1.75, -0.55, 0, 0.4, -0.65, 0, -1, -1.6, 0], shade(sk, 0.74), 0, 0, 0.7); mass(pen, H, [2.35, -2.45, 1, 3, -2.3, 1, 2.45, -1.95, 0], shade(sk, 0.72), 0, 0, 0.3);
    // eyes: the near one is wide, the far one narrow and tilted; they follow the aim
    const lx = Math.cos(this.aim) * f, ly = Math.sin(this.aim), bl = hurt ? 0.2 : !alive ? 1 - dk : blink(t, idx + 1), ir = mix(0x6a5a60, mix(col, 0xfff0c0, 0.35), k), nx = v ? 0.95 : 0.85;
    eye(pen, H, nx, -2.75, 0.66, 0.72, v ? -0.1 : 0.12, bl, 0x1c0e18, ir, 0.7 * k, lx, ly); eye(pen, H, 2.2, -2.85, 0.36, 0.58, -0.25, bl * (v ? 0.7 : 0.88), 0x1c0e18, ir, 0.7 * k, lx * 0.6, ly);
    const ang = hurt ? 0.5 : p.atkT < 12 ? 0.35 : 0; taper(pen, H, nx - 0.95, -3.95 + ang * 0.2, nx + 0.85, -3.75 + ang, 0.24, -0.18, shade(hair, 0.8)); taper(pen, H, 1.85, -3.85 + ang * 0.8, 2.6, -4.15, 0.18, -0.08, shade(hair, 0.8)); taper(pen, H, 1.55, -1.35, 2.35, -1.45 - (hurt ? 0.25 : 0), hurt ? 0.3 : 0.14, 0.12, shade(sk, 0.42));
    // ear, then the hair mass in front: parted off-centre, one side falls over the temple
    mass(pen, H, [-0.95, -3.1, 0, -0.35, -3.2, 0, -0.35, -2.2, 0, -0.85, -1.75, 0], shade(sk, 0.86)); taper(pen, H, -0.75, -2.9, -0.65, -2.1, 0.14, 0.1, shade(sk, 0.55));
    if (v === 0) mass(pen, H, [-2.5, -1.5, 1, -2.9, -3.8, 0, -1.7, -6, 0, 0.7, -6.6, 0, 2.7, -5.6, 0, 3.1, -4.2, 1, 1.9, -4.7, 0, 1.5, -3.7, 1, 0.6, -4.5, 0, -0.1, -4.2, 0, -0.4, -2.5, 1, -1.1, -3.4, 0, -1.4, -2.4, 0], hair, 0.05 * k);
    else mass(pen, H, [-2.1, -0.4, 1, -3, -3.4, 0, -1.9, -5.9, 0, 0.5, -6.5, 0, 2.6, -5.7, 0, 3.2, -3.7, 1, 2.2, -4.5, 0, 0.6, -4.7, 0, -0.5, -3.6, 0, -0.3, -1.1, 1, -1.2, -1.9, 0], hair, 0.05 * k);
    taper(pen, H, -2, -4.6, 0.9, -5.9, 0.42, -0.45, mix(shade(hair, 1.3), col, 0.25 * k), 0.12 * k); taper(pen, H, -2.2, -2.4, -1.3, -4.5, 0.26, 0.2, shade(hair, 0.55));
    if (v === 0) { burn(4, 0, -5.6, 1.35, -0.6, -8.6, -4, -10.4, 0.62); burn(6, 1.5, -5.7, 0.7, 2, -7.6, 3.6, -7.5, 0.4); burn(8, 1.9, -5.4, 0.8, 3.6, -5.2, 3.2, -3.2, 0); } else { burn(4, 0.6, -6, 0.9, 2.9, -7.6, 4.5, -6.4, 0.5); burn(8, 1.6, -5.6, 1, 3.7, -4.8, 3.3, -1.9, 0); }
    // scarf: wound once, bunched on one side
    const Q = (a: number, b: number, c: number): number[] => [a, b + u, c]; mass(pen, X, [...Q(chX - 2.35, -4.2, 0), ...Q(chX - 1.1, -5.3, 0), ...Q(chX + 0.9, -4.9, 0), ...Q(chX + 2.1, -4.2, 0), ...Q(chX + 1.9, -3, 0), ...Q(chX + 0.5, -2.6, 0), ...Q(chX - 1.3, -3.1, 0)], shade(sc, 1.1)); taper(pen, X, chX - 1.9, -3.9 + u, chX + 1.8, -3.6 + u, 0.32, 0.5, shade(sc, 0.62)); taper(pen, X, chX - 0.8, -4.7 + u, chX + 1.4, -4.3 + u, 0.18, 0.25, shade(sc, 0.72));
    const gx = H.X(-1.2 + L * 0.4, -6), gy = H.Y(-1.2 + L * 0.4, -6); this.lamp.x = H.X(-1.6, -6.4); this.lamp.y = H.Y(-1.6, -6.4);
    if (!ghost) { e.b.glow(gx, gy, 14 * k + 2, col, 0.18 * k * fl); if (p.st.burn > 0 && Math.random() < dt * 40) e.parts.spawn(K.EMBER, gx, gy + 6, 0, -20, 0.7, 0.7, 0xff8030); else if (alive && Math.random() < dt * 2.5 * k) e.parts.spawn(K.EMBER, H.X(-3.5 + L, -8), H.Y(-3.5 + L, -8), 0, -14, 0.6, 0.35, col); }
    if (!alive && this.deadT > 0.35 && this.deadT < 2.4 && Math.random() < dt * 16) e.parts.spawn(K.SMOKE, gx, gy - 2, 0, -12, 1.4, 3, 0x5a5460);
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
const B0 = new Fr();
/** hand at the wrist, fingers along `a`: a fist wrapped round a grip, or a loose open hand. Thumb always on top, fingers of unequal reach */
function hand(p: Pen, x: number, y: number, a: number, f: number, k: number, c: number, fist: boolean): void {
  const m = B0.set(x, y, a, k, k * f); if (fist) { mass(p, m, [-0.6, -0.75, 0, 0.7, -1.15, 0, 1.75, -0.65, 0, 1.6, 0.55, 0, 0.75, 1.05, 0, -0.6, 0.7, 0], c); mass(p, m, [0.1, -0.95, 0, 1.2, -1.3, 0, 1.75, -0.7, 0, 0.9, -0.5, 0], shade(c, 1.15), 0, 0, 0.7); taper(p, m, 0.75, 0.75, 1.5, -0.1, 0.16, 0.1, shade(c, 0.6)); }
  else { mass(p, m, [-0.6, -0.7, 0, 0.6, -0.95, 0, 1.9, -0.7, 0, 2.55, -0.05, 1, 1.7, 0.35, 0, 1.35, 0.8, 0, -0.6, 0.65, 0], c); lock(p, m, 0.3, -0.6, 0.38, 1, -1.3, 1.6, -1.35, shade(c, 1.12)); }
}
