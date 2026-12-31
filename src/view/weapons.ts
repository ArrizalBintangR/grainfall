/** Held weapons: one painted sprite per item id (9 families × 6 tiers), pointing right, gripped at `grip`. */
import type { SpriteDef } from '../render/atlas';
import type { ItemDef } from '../core/types';
import { def, shade, type Painter } from './paint';

const TC = [0, 0xa9b4bd, 0xd9824e, 0xd8b84a, 0x86dcd2, 0xffc93c, 0x2c1c34], ACC = [0, 0x5c6470, 0x59b8d8, 0xff8a3c, 0xb8f0ff, 0xfff0b0, 0xff5fa0];
const GRIP = 0x5a3524, INK = 0x17121f;
/** emissive strength by tier */
const G = [0, 0, 0.12, 0.35, 0.55, 0.75, 1];
type Draw = (p: Painter, t: number, m: number, a: number, g: number, w: number, h: number) => void;
interface Fam { w: number[]; h: number[]; grip: number; draw: Draw }
const lin = (a: number, b: number): number[] => [0, 1, 2, 3, 4, 5].map((i) => Math.round((a + (b - a) * i / 5) * 4) / 4);
/** pistol-like stock + trigger used by the guns; y = barrel axis */
function stock(p: Painter, y: number, m: number): void { p.at(2.6, y + 0.6, 0.35, () => p.cyl(-0.8, 0, 1.7, 3, GRIP, 0.4, 0.9)); p.ring(4.6, y + 1.7, 0.8, 0.35, shade(m, 0.7), 0.7); }
function tank(p: Painter, x: number, y: number, rx: number, ry: number, m: number, liquid: number, g: number): void {
  p.dome(x, y, rx, ry, 0x9ac0c0, 0.3, 0.9, 0, 0.4); p.dome(x, y + 0.2, rx - 0.5, ry - 0.55, liquid, 0.5, 1, Math.max(0.25, g)); p.path((c) => c.ellipse(x - rx * 0.4, y - ry * 0.4, rx * 0.25, ry * 0.15, -0.5, 0, 7), 0xffffff, 1, 0.6);
  p.cyl(x - rx - 0.3, y - ry * 0.6, 0.8, ry * 1.2, m, 0.6, 1).cyl(x + rx - 0.5, y - ry * 0.6, 0.8, ry * 1.2, m, 0.6, 1);
}
function hose(p: Painter, t: number, m: number, liquid: number, g: number, w: number, h: number, hot: boolean, a: number): void {
  const y = h / 2 + 0.6, c0 = t === 6 ? 0x4a2450 : m; stock(p, y - 0.2, c0); p.cyl(1, y - 1.2, w * 0.55, 2.4, shade(c0, 0.8), 0.4, 0.9, true); p.cyl(w * 0.5, y - 0.8, w * 0.42, 1.6, c0, 0.45, 1, true);
  const nx = w - 2.4; p.poly([nx, y - 0.9, w - 0.3, y - (hot ? 2 : 1.5), w - 0.3, y + (hot ? 2 : 1.5), nx, y + 0.9], shade(c0, 1.15), 0.85); p.path((c) => c.ellipse(w - 0.5, y, 0.4, hot ? 1.5 : 1, 0, 0, 7), t === 1 && hot ? INK : liquid, 0.5, t === 1 ? 0 : 1);
  tank(p, 5.2 + t * 0.2, y - 2.1, 2.3 + t * 0.14, 1.9 + t * 0.16, c0, liquid, t === 1 && hot ? 0.01 : g); if (t >= 3) p.gear(w * 0.6, y - 0.2, 1.5, 7, shade(c0, 1.15), 1, 0); if (t >= 5) p.line(w * 0.5, y - 1.8, w - 1, y - 2.2, 0.5, t === 6 ? a : liquid, 1, 1);
}
const FAM: Record<string, Fam> = {
  blade: { w: [13, 15, 17, 21, 23, 27], h: [8, 7, 7, 14, 10, 12], grip: 2.6, draw: (p, t, m, a, _g, _w, h) => {
    const y = t === 4 ? 9 : h / 2;
    if (t === 1) { // shears
      p.at(6.5, y, -0.2, () => { p.poly([0, -0.9, 6.4, -0.2, 0, 0.6], m, 0.9); p.poly([0, -0.9, 6.4, -0.2, 0, -0.3], shade(m, 1.4), 1); }); p.at(6.5, y, 0.2, () => { p.poly([0, 0.9, 6.4, 0.2, 0, -0.6], shade(m, 0.85), 0.7); });
      p.line(6.6, y, 3.6, y - 1.5, 0.9, shade(m, 0.8), 0.7).line(6.6, y, 3.6, y + 1.5, 0.9, shade(m, 0.8), 0.7); p.ring(2.3, y - 1.9, 1.35, 0.75, GRIP, 0.8).ring(2.3, y + 1.9, 1.35, 0.75, GRIP, 0.8); p.rivet(6.6, y, m, 0.7); return;
    }
    p.cyl(0.4, y - 0.65, 4.4, 1.3, t === 6 ? 0x3a1830 : GRIP, 0.4, 0.9, true); p.dome(0.6, y, 0.8, 0.8, t === 6 ? a : m);
    if (t === 2) { p.path((c) => { c.moveTo(5, y - 0.9); c.quadraticCurveTo(10, y - 1.2, 14.8, y - 3); c.quadraticCurveTo(14, y + 1.8, 10, y + 2.4); c.quadraticCurveTo(7, y + 2.2, 5, y + 0.9); }, m, 0.6); p.path((c) => { c.moveTo(6, y + 1); c.quadraticCurveTo(11, y + 1.8, 14.4, y - 1.6); c.quadraticCurveTo(13.4, y + 1.8, 10, y + 2.4); c.quadraticCurveTo(7, y + 2.2, 6, y + 1); }, shade(m, 1.45), 1, 0.15); }
    if (t === 3) { p.poly([5, y - 1.5, 15, y - 1.1, 16.8, y, 15, y + 1.1, 5, y + 1.5], m, 0.6); p.poly([5.4, y - 0.5, 15.4, y - 0.35, 15.4, y + 0.35, 5.4, y + 0.5], a, 0.95, 1); for (let i = 0; i < 4; i++) p.poly([6.5 + i * 2.4, y - 1.4, 7.6 + i * 2.4, y - 2.6 + i * 0.2, 8 + i * 2.4, y - 1.3], a, 0.8, 0.9); }
    if (t === 4) { p.cyl(0.4, y - 0.5, 17, 1, 0x4a5a64, 0.4, 0.9, true); p.path((c) => { c.moveTo(15.6, y + 1); c.quadraticCurveTo(21, y - 4, 13, 0.4); c.quadraticCurveTo(9, 0.2, 7.4, 3.6); c.quadraticCurveTo(12, 1.8, 14, y - 1.6); }, m, 0.7, 0.35); p.path((c) => { c.moveTo(13, 0.8); c.quadraticCurveTo(9.4, 0.6, 7.6, 3.5); c.quadraticCurveTo(11.4, 1.6, 13.6, y - 3.4); c.quadraticCurveTo(14.4, 4, 13, 0.8); }, 0xe4fffa, 1, 0.8); }
    if (t === 5) { p.poly([5, y - 1.9, 12, y - 1.2, 22.8, y, 12, y + 1.2, 5, y + 1.9], m, 0.7, 0.35); p.poly([5, y - 0.1, 22.8, y, 12, y - 1.2, 5, y - 1.9], shade(m, 1.4), 0.95, 0.6); p.ring(9.5, y, 1.9, 0.8, m, 1, 0.5); p.path((c) => c.arc(9.5, y, 0.8, 0, 7), 0xfff8d8, 1, 1); p.line(4.8, y - 4, 4.8, y + 4, 1, m, 0.9, 0.3); p.dome(4.8, y - 4, 0.8, 0.8, m).dome(4.8, y + 4, 0.8, 0.8, m); return; }
    if (t === 6) { p.poly([5, y - 2.2, 11, y - 3.4, 15, y - 2, 21, y - 3, 26.8, y, 20, y + 2.6, 15, y + 1.8, 10, y + 3, 5, y + 2], 0x1c0c24, 0.4); p.path((c) => { c.moveTo(5, y); c.lineTo(9, y - 0.9); c.lineTo(12, y + 0.9); c.lineTo(16, y - 0.6); c.lineTo(20, y + 0.8); c.lineTo(26.6, y); }, a, 1, 1, 0.9); p.path((c) => { c.moveTo(5, y - 2.2); c.lineTo(11, y - 3.4); c.lineTo(15, y - 2); c.lineTo(21, y - 3); c.lineTo(26.8, y); }, 0xffb8d8, 0.9, 0.7, 0.4); for (let i = 0; i < 9; i++) p.rect(7 + p.rand() * 15, y - 2 + p.rand() * 4, 0.3, 0.3, 0xffffff, 1, 1); }
    p.cyl(4.4, y - 2.1, 1.1, 4.2, t === 6 ? 0x5a2a48 : shade(m, 0.8), 0.6, 1);
  } },
  bolt: { w: [13, 15, 15, 17, 18, 20], h: [8, 12, 10, 12, 12, 14], grip: 3, draw: (p, t, m, a, _g, _w, h) => {
    const y = h / 2 - 0.6; stock(p, y, m);
    const bow = (x: number, r: number, c0: number): void => { p.path((c) => { c.moveTo(x - 1.6, y - r); c.quadraticCurveTo(x + 2.6, y - r * 0.5, x + 1.6, y); c.quadraticCurveTo(x + 2.6, y + r * 0.5, x - 1.6, y + r); }, c0, 0.85, 0, 1); p.line(x - 1.6, y - r, x - 4, y, 0.25, 0xf0e8d0, 0.9, 0.4).line(x - 1.6, y + r, x - 4, y, 0.25, 0xf0e8d0, 0.9, 0.4); };
    if (t === 1) { p.cyl(1.4, y - 1.2, 6, 2.4, shade(m, 0.8), 0.4, 0.9, true); p.cyl(7, y - 0.8, 5.6, 1.6, m, 0.4, 1, true); p.cyl(11.4, y - 1.1, 1.4, 2.2, m, 0.5, 1); p.dome(4.4, y - 1.2, 1.6, 1.4, 0x59606a); p.rect(3, y + 0.2, 3.6, 0.3, INK, 0.2); }
    else if (t === 2) { bow(10.4, 5, m); p.cyl(1.2, y - 0.8, 12.6, 1.6, GRIP, 0.5, 0.95, true); p.cyl(10, y - 1, 1.6, 2, m, 0.6, 1); for (let i = 0; i < 4; i++) p.ring(5 + i * 1.2, y - 0.2, 0.9, 0.35, m, 1); p.dome(14, y, 0.9, 0.9, a, 0.6, 1, 1); }
    else if (t === 3) { p.cyl(1, y - 1.6, 6.4, 3.2, shade(m, 0.8), 0.4, 0.9, true); p.cyl(6.6, y - 2.6, 7.6, 5.2, m, 0.3, 1, true); p.cyl(12.6, y - 3.1, 1.8, 6.2, shade(m, 1.15), 0.6, 1); p.path((c) => c.ellipse(14.4, y, 0.5, 2.1, 0, 0, 7), a, 0.4, 0.8); p.cyl(7.6, y - 2.6, 0.9, 5.2, shade(m, 0.6), 0.6, 0.9); p.gear(4, y - 1.4, 1.8, 7, shade(m, 1.1), 0.9, 0); }
    else if (t === 4) { bow(12, 5, m); bow(9.8, 4, 0xc8fff4); p.cyl(1.2, y - 0.9, 14.6, 1.8, 0x4a6a70, 0.5, 0.95, true); p.poly([12, y - 1, 16.8, y, 12, y + 1], 0xe8fffa, 1, 0.9); p.dome(5, y - 0.8, 1.2, 1.2, m, 0.6, 1, 0.8); }
    else if (t === 5) { for (let i = 0; i < 7; i++) { const an = Math.PI - 1.2 + i * 0.4; p.line(8.6, y, 8.6 + Math.cos(an) * 5, y + Math.sin(an) * 5, 0.7, m, 0.9, 0.4); } p.cyl(1, y - 1.5, 9, 3, m, 0.4, 1, true); p.poly([9, y - 1.6, 16.4, y - 3.6, 17.6, y, 16.4, y + 3.6, 9, y + 1.6], shade(m, 0.95), 0.7, 0.15); p.poly([10, y - 1, 16.8, y - 2.2, 17.4, y, 16.8, y + 2.2, 10, y + 1], 0xfff0b0, 0.5, 1); p.dome(8.6, y, 2.1, 2.1, a, 0.6, 1, 0.9); }
    else { p.cyl(1, y - 1.4, 12, 2.8, 0x33203c, 0.4, 1, true); p.dome(12.6, y, 3.1, 3.1, a, 0.5, 1, 1, 0.8); p.dome(12.6, y, 1.6, 1.6, 0xffffff, 0.8, 1, 1); p.path((c) => c.ellipse(12.6, y, 6, 2.1, 0.5, 0, 7), 0xffc93c, 1, 0.8, 0.45); p.path((c) => c.ellipse(12.6, y, 6, 2.1, -0.7, 0, 7), 0x59f0d8, 1, 0.8, 0.45); p.dome(17.6, y + 3, 1, 1, 0xffc93c, 0.6, 1, 1).dome(8.4, y + 3.4, 0.8, 0.8, 0x59f0d8, 0.6, 1, 1); p.dome(16.6, y - 4, 0.7, 0.7, 0xff9040, 0.6, 1, 1); }
  } },
  lens: { w: lin(15, 21), h: [8, 8, 9, 10, 11, 13], grip: 4, draw: (p, t, m, a, g, w, h) => {
    const y = h / 2, r = h / 2 - 1, x = w - r - 1, L = [0, 0xffd9a0, 0x8ad8ff, 0xffb060, 0xd0fff4, 0xfff0a0, 0x59f0d8][t];
    p.cyl(0.6, y - 0.7, x - r, 1.4, t === 6 ? 0x3a1c40 : t === 4 ? 0x4a6a70 : GRIP, 0.4, 0.95, true); p.dome(0.9, y, 1, 1, t === 6 ? a : m); p.cyl(x - r - 2, y - 1.2, 2, 2.4, t === 6 ? 0x5a2a58 : m, 0.6, 1);
    if (t === 2) for (let i = 0; i < 5; i++) p.ring(3.4 + i * 1.1, y, 1.1, 0.4, m, 0.95);
    if (t === 3 || t === 5) p.gear(x, y, r + 0.9, t === 5 ? 16 : 12, m, 0.7, 0);
    if (t === 4) { p.poly([x - r, y, x, y - r - 0.6, x + r + 0.6, y, x, y + r + 0.6], 0x86dcd2, 0.5, 0.4); p.poly([x - r, y, x, y - r - 0.6, x, y], 0xf0fffc, 1, 0.7); p.poly([x + r + 0.6, y, x, y + r + 0.6, x, y], 0x4aa8a4, 0.3, 0.4); p.path((c) => c.arc(x, y, r * 0.4, 0, 7), 0xffffff, 1, 1); return; }
    p.dome(x, y, r - 0.3, r - 0.3, L, 0.4, 1, 0.5 + g * 0.5, 0.55); p.path((c) => c.ellipse(x - r * 0.3, y - r * 0.35, r * 0.28, r * 0.16, -0.6, 0, 7), 0xffffff, 1, 1); p.ring(x, y, r, t === 6 ? 1 : 0.95, t === 6 ? 0x5a2a58 : m, 0.95, t === 6 ? 0.2 : g * 0.3);
    if (t === 6) { p.path((c) => c.arc(x, y, r * 0.42, 0, 7), 0x0c0614, 0.2); p.ring(x, y, r * 0.45, 0.4, a, 1, 1); for (let i = 0; i < 8; i++) p.line(x + Math.cos(i * 0.785) * r, y + Math.sin(i * 0.785) * r, x + Math.cos(i * 0.785) * (r + 1), y + Math.sin(i * 0.785) * (r + 1), 0.5, a, 0.9, 1); }
  } },
  horn: { w: lin(13, 19), h: lin(8, 13), grip: 3, draw: (p, t, m, a, g, w, h) => {
    const y = h / 2, c0 = t === 6 ? 0x4a2450 : m; stock(p, y - 0.4, c0);
    const n = 14; for (let i = 0; i < n; i++) { const u = (i + 0.5) / n * 2 - 1, k = Math.sqrt(1 - u * u); p.path((c) => { c.moveTo(1.4, y + u * 1.1); c.quadraticCurveTo(w * 0.62, y + u * 1.2, w - 0.8, y + u * (h / 2 - 0.3)); c.lineTo(w - 0.8, y + (u + 0.16) * (h / 2 - 0.3)); c.quadraticCurveTo(w * 0.62, y + (u + 0.16) * 1.2, 1.4, y + (u + 0.16) * 1.1); }, shade(c0, 0.6 + 0.5 * k), 0.3 + 0.6 * k, t >= 5 ? 0.15 : 0); }
    p.path((c) => c.ellipse(w - 1, y, 0.9, h / 2 - 0.5, 0, 0, 7), t === 6 ? a : shade(c0, 1.25), 1, g * 0.8); p.path((c) => c.ellipse(w - 0.9, y, 0.5, h / 2 - 1.2, 0, 0, 7), t >= 3 ? a : INK, 0.2, t >= 3 ? 0.8 : 0);
    for (let i = 0; i < Math.min(3, t); i++) p.cyl(4 + i * 1.7, y - 1.5, 0.8, 3, shade(c0, 1.2), 0.7, 1);
    if (t === 2 || t === 5) for (let i = 0; i < 3; i++) p.rivet(8.5 + i * 1.4, y - 1.6 - i * 0.4, 0x8a92a0, 0.5);
    if (t === 4) for (let i = 0; i < 3; i++) p.poly([w - 4 + i, y - 2 + i * 2, w - 1.4 + i * 0.3, y - 3 + i * 3, w - 3 + i, y - 1 + i * 2], 0xe8fffa, 1, 0.7);
    if (t === 6) for (let i = 0; i < 7; i++) p.line(w - 4, y + (i - 3) * 0.7, w - 0.3, y + (i - 3) * 1.7, 0.3, 0xffd0e8, 1, 1);
  } },
  drill: { w: lin(14, 20), h: [12, 7, 8, 8, 9, 10], grip: 3, draw: (p, t, m, a, g, w, h) => {
    const y = h / 2, c0 = t === 6 ? 0x4a2450 : m;
    if (t === 1) { p.cyl(0.4, y - 0.6, 12, 1.2, GRIP, 0.4, 0.9, true); p.path((c) => { c.moveTo(9.6, 0.3); c.quadraticCurveTo(14.6, 3, 12.6, y); c.quadraticCurveTo(14.6, 9, 9.6, 11.7); c.quadraticCurveTo(12, 8.6, 11, y); c.quadraticCurveTo(12, 3.4, 9.6, 0.3); }, m, 0.8); p.cyl(10.4, y - 1.2, 2.4, 2.4, shade(m, 0.8), 0.6, 1); return; }
    stock(p, y - 0.2, c0); p.cyl(1, y - 1.9, 6.6, 3.8, shade(c0, 0.85), 0.35, 0.95, true); p.dome(3.2, y - 1.6, 1.4, 1.2, c0); p.cyl(7, y - 2.4, 1.6, 4.8, shade(c0, 1.15), 0.6, 1);
    const L = w - 9, steps = 22; for (let i = 0; i < steps; i++) { const u = i / steps, r = (h / 2 - 0.4) * (1 - u) + 0.15, tw = (i % 5) < 2; for (let k = -2; k <= 2; k++) p.rect(8.6 + u * L, y + (k - 0.5) * r * 0.42, L / steps + 0.06, r * 0.44, tw ? (t >= 4 ? a : shade(c0, 1.35)) : shade(c0, 0.7 + (2 - Math.abs(k)) * 0.12), (tw ? 0.95 : 0.4) - Math.abs(k) * 0.12, tw && t >= 3 ? 0.4 + g * 0.6 : 0); }
    if (t >= 5) p.dome(4.6, y, 1.2, 1.2, a, 0.7, 1, 1);
  } },
  bomb: { w: lin(7, 12), h: lin(8, 13), grip: 3.5, draw: (p, t, m, a, _g, w, h) => {
    const x = w / 2, r = w / 2 - 0.4, y = h - r - 0.3, c0 = t === 6 ? 0x1c0c24 : t === 1 ? 0x8a929c : m;
    if (t === 2) { p.cyl(0.6, 2, w - 1.2, h - 2.4, m, 0.3, 0.95, false, 0.4); p.cyl(0.4, 3.2, w - 0.8, 0.9, 0x5c6470, 0.6, 1).cyl(0.4, h - 2.4, w - 0.8, 0.9, 0x5c6470, 0.6, 1); } else p.dome(x, y, r, r, c0, 0.15, 1, t >= 4 ? 0.4 : 0, 0.5);
    if (t === 3) for (let i = -1; i < 2; i++) { p.line(x + i * 1.6, y - r * 0.8, x + i * 1.6, y + r * 0.8, 0.3, shade(m, 0.4), 0.3); p.line(x - r * 0.8, y + i * 1.6, x + r * 0.8, y + i * 1.6, 0.3, shade(m, 0.4), 0.3); }
    if (t === 4) p.path((c) => { c.arc(x, y, r * 0.6, 0, 4); c.arc(x, y, r * 0.3, 4, 0, true); }, 0xffffff, 1, 1, 0.5);
    if (t === 5) { p.ring(x, y, r * 0.7, 0.7, 0xfff0b0, 1, 0.8); p.line(x, y, x, y - r * 0.6, 0.6, INK, 1).line(x, y, x + r * 0.4, y + 0.3, 0.6, INK, 1); }
    if (t === 6) { p.dome(x, y, r * 0.6, r * 0.6, a, 0.6, 1, 1); p.dome(x, y, r * 0.3, r * 0.3, 0xffffff, 0.8, 1, 1); p.ring(x, y, r - 0.2, 0.5, 0xffb8d8, 1, 0.8); }
    p.cyl(x - 0.9, y - r - 0.8, 1.8, 1.5, 0x5c6470, 0.5, 1); p.line(x, y - r - 0.8, x + 1.4, 0.7, 0.45, 0xd8c090, 0.8); p.dome(x + 1.5, 0.7, 0.65, 0.65, 0xffd090, 0.7, 1, 1);
  } },
  pyre: { w: lin(12, 19), h: lin(8, 11), grip: 3, draw: (p, t, m, a, g, w, h) => hose(p, t, m, [0, 0x2b2430, 0xff9a40, 0xff8030, 0xff6a30, 0xffa030, 0xff4a20][t], g, w, h, true, a) },
  tide: { w: lin(12, 19), h: lin(8, 11), grip: 3, draw: (p, t, m, a, g, w, h) => hose(p, t, m, [0, 0x3a8fc0, 0x8ad0f0, 0xa0e0ff, 0x4ac0e0, 0xb0f0ff, 0xe0faff][t], g, w, h, false, a) },
  void: { w: [12, 7, 16, 10, 11, 13], h: [7, 9, 10, 10, 11, 13], grip: 3, draw: (p, t, m, a, _g, w) => {
    if (t === 1) { stock(p, 2.8, m); p.cyl(1, 1.6, 6, 2.6, GRIP, 0.4, 0.9, true); p.poly([6.6, 1.2, 11.8, 0.2, 11.8, 5.8, 6.6, 4.6], m, 0.7); p.path((c) => c.ellipse(11, 3, 0.8, 2.3, 0, 0, 7), 0xd9a860, 0.9); return; }
    if (t === 2) { p.cyl(2.5, 0.8, 2, 3, 0xb8d0d0, 0.4, 0.9); p.rect(2.2, 0, 2.6, 1.2, GRIP, 0.9); p.dome(3.5, 5.8, 3.2, 3, 0x9be22d, 0.3, 1, 0.8); p.cyl(0.4, 4.8, 6.2, 0.7, m, 0.7, 1, true); return; }
    if (t === 3) { stock(p, 5, m); p.cyl(1, 3, 9, 4, shade(m, 0.85), 0.3, 0.95, true); p.dome(5, 2.8, 2.6, 2.4, 0xd9a860, 0.4, 1); p.poly([9.6, 2.2, 15.4, 0.6, 15.4, 9.4, 9.6, 7.8], m, 0.75); p.path((c) => c.ellipse(15, 5, 0.8, 3.6, 0, 0, 7), 0x3a2418, 0.2); return; }
    const x = w / 2, r = w / 2 - 1.6; p.dome(x, x, r, r, t === 4 ? 0x2a4a58 : 0x140a20, 0.2, 0.8, 0, 0.4); p.ring(x, x, r * 0.72, 0.5, 0x59f0d8, 1, 1); p.path((c) => c.arc(x, x, r * 0.42, 0, 7), 0x05030a, 0.05);
    p.path((c) => c.ellipse(x, x, w / 2 - 0.5, w / 2 - 3, 0.5, 0, 7), t === 6 ? a : m, 1, t === 4 ? 0.5 : 0.8, 0.8); if (t >= 5) p.path((c) => c.ellipse(x, x, w / 2 - 0.5, w / 2 - 3.4, -0.9, 0, 7), t === 6 ? 0xffd0e8 : shade(m, 1.3), 1, 0.7, 0.55);
  } },
};
export const WEAPON_SPRITES: SpriteDef[] = Object.entries(FAM).flatMap(([id, f]) => [0, 1, 2, 3, 4, 5].map((i) => def('wp_' + id + (i + 1), f.w[i], f.h[i], (p, w, h) => f.draw(p, i + 1, TC[i + 1], ACC[i + 1], G[i + 1], w, h))));
const IDS = new Map(WEAPON_SPRITES.map((s) => [s.id, s]));
export interface HeldWeapon { id: string; fam: string; tier: number; w: number; h: number; grip: number; len: number; gy: number; two: boolean; accent: number; glow: number }
const KIND_FALLBACK: Record<string, string> = { melee: 'blade', gun: 'bolt', beam: 'lens', spray: 'pyre' };
const cache = new Map<string, HeldWeapon>();
export function heldWeapon(d: ItemDef | undefined): HeldWeapon {
  const key = d ? d.id : 'blade1'; const c = cache.get(key); if (c) return c;
  const t = d?.tier ?? 1; let s = IDS.get('wp_' + (d?.icon ?? 'blade1')); if (!s) s = IDS.get('wp_' + (KIND_FALLBACK[d?.weapon?.kind ?? 'melee'] ?? 'blade') + t)!;
  const fam = s.id.slice(3, -1), f = FAM[fam], ti = +s.id.slice(-1), el = d?.weapon?.element;
  const accent = d?.weapon?.proj?.color ?? (el === 'fire' ? 0xff8a3c : el === 'shock' ? 0x8ad8ff : el === 'frost' ? 0xb8f0ff : el === 'acid' ? 0xa8e83a : el === 'time' ? 0x59f0d8 : ACC[ti]);
  const o: HeldWeapon = { id: s.id, fam, tier: ti, w: s.w, h: s.h, grip: f.grip, len: s.w - f.grip, gy: fam === 'blade' && ti === 4 ? 2 : 0,
    two: fam === 'bolt' || fam === 'lens' || fam === 'horn' || fam === 'drill' || (fam === 'blade' && ti >= 4) || s.w > 14, accent, glow: G[ti] };
  cache.set(key, o); return o;
}
