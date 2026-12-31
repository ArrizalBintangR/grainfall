/** Every painted sprite of the game. Hanging things: anchor at top; everything else is drawn with its base on the bottom edge. */
import type { SpriteDef } from '../render/atlas';
import { def, shade, type Painter } from './paint';
import { WEAPON_SPRITES } from './weapons';

const WOOD = 0x7a4e2c, WOOD_D = 0x4e3020, IRON = 0x5c6470, BRASS = 0xc2953f, BRASS_D = 0x7d5a26, STONE = 0x6e6878, SANDST = 0xa67d4e, BONE = 0xd8c9a4, TEAL = 0x59f0d8, AMBER = 0xffb45a, INK = 0x17121f;

function barrel(p: Painter, band: number, body: number, mark: (p: Painter) => void): void {
  p.cyl(0.6, 0.5, 8.8, 12, body, 0.25, 0.85, false, 0.7);
  for (const x of [2.1, 3.9, 6.0, 7.8]) p.rect(x, 1, 0.25, 11, shade(body, 0.45), 0.25);
  for (const y of [2.2, 9.4]) { p.cyl(0.3, y, 9.4, 1.3, band, 0.45, 1); p.rivet(2.4, y + 0.65, band, 0.35).rivet(7.6, y + 0.65, band, 0.35); }
  mark(p); p.wear(0, 0, 10, 13, 70);
}
function brickArch(p: Painter, cx: number, base: number, r: number, h: number, th: number, col: number): void {
  // legs + voussoirs
  for (const s of [-1, 1]) for (let y = 0, i = 0; y < h; y += 4, i++) { const w = th + (i % 2 ? 1 : 0); p.cyl(cx + s * (r + th / 2) - w / 2, base - y - 3.75, w, 3.75, shade(col, 0.85 + 0.25 * p.rand()), 0.45, 0.85); }
  const n = 11; for (let i = 0; i < n; i++) { const a = Math.PI + (i + 0.5) / n * Math.PI; p.at(cx + Math.cos(a) * (r + th / 2), base - h + Math.sin(a) * (r + th / 2), a, () => { p.cyl(-th / 2 - (i === 5 ? 1.5 : 0), -(r + th) * Math.PI / n / 2 + 0.2, th + (i === 5 ? 2.5 : 0), (r + th) * Math.PI / n - 0.5, shade(col, 0.85 + 0.25 * p.rand()), 0.45, i === 5 ? 1 : 0.8); }); }
}
function flame(p: Painter, x: number, y: number, s: number, col = AMBER): void {
  p.path((c) => { c.moveTo(x, y - 3.4 * s); c.quadraticCurveTo(x + 2 * s, y - 0.6 * s, x + 1 * s, y + 0.8 * s); c.quadraticCurveTo(x, y + 1.6 * s, x - 1 * s, y + 0.8 * s); c.quadraticCurveTo(x - 1.6 * s, y - 0.8 * s, x, y - 3.4 * s); }, col, 0.6, 1);
  p.path((c) => c.ellipse(x, y + 0.2 * s, 0.5 * s, 0.95 * s, 0, 0, 7), 0xfff2c8, 0.8, 1);
}
function hourglass(p: Painter, x: number, y: number, s: number, sand: number, glow: number, frame = BRASS): void {
  p.at(x, y, 0, () => {
    p.path((c) => { c.moveTo(-2.6, -4); c.lineTo(2.6, -4); c.quadraticCurveTo(2.6, -1.4, 0.4, 0); c.quadraticCurveTo(2.6, 1.4, 2.6, 4); c.lineTo(-2.6, 4); c.quadraticCurveTo(-2.6, 1.4, -0.4, 0); c.quadraticCurveTo(-2.6, -1.4, -2.6, -4); }, 0x3a4a58, 0.6, 0.12);
    p.path((c) => { c.moveTo(-1.8, -2.4); c.lineTo(1.8, -2.4); c.lineTo(0, -0.1); }, sand, 0.7, glow); p.path((c) => { c.moveTo(-2.2, 3.9); c.quadraticCurveTo(0, 0.4, 2.2, 3.9); }, sand, 0.75, glow);
    p.rect(-0.15, -0.3, 0.3, 3, sand, 0.7, glow);
    p.cyl(-3.4, -5, 6.8, 1.2, frame, 0.5, 1, true).cyl(-3.4, 3.8, 6.8, 1.2, frame, 0.5, 1, true); p.cyl(-3.2, -4, 0.7, 8, frame, 0.4, 0.9).cyl(2.5, -4, 0.7, 8, frame, 0.4, 0.9);
  }, s);
}
const PROPS: SpriteDef[] = [
  def('barrel_oil', 10, 13, (p) => barrel(p, IRON, 0x574037, (q) => { q.path((c) => { c.moveTo(5, 4.2); c.quadraticCurveTo(7.4, 7.4, 5, 8.6); c.quadraticCurveTo(2.6, 7.4, 5, 4.2); }, 0x140f18, 0.95); q.rect(5.4, 6.4, 0.5, 0.9, 0x8d7fa8, 1); })),
  def('barrel_powder', 10, 13, (p) => barrel(p, 0x3a3238, 0xa8402c, (q) => { q.poly([5, 4.1, 7.3, 8.5, 2.7, 8.5], 0xf0d8a0, 0.95); q.rect(4.75, 5.6, 0.5, 1.5, INK, 0.9).rect(4.75, 7.5, 0.5, 0.5, INK, 0.9); q.line(5, 0.6, 6.4, 0.2, 0.5, 0xd8c090, 0.9); })),
  def('barrel_acid', 10, 13, (p) => barrel(p, BRASS_D, 0x4b6152, (q) => { q.path((c) => c.ellipse(5, 6.4, 2, 2.4, 0, 0, 7), 0x1c2a1c, 0.6); q.path((c) => c.ellipse(5, 6.9, 1.5, 1.7, 0, 0, 7), 0x9be22d, 0.9, 0.9); q.path((c) => c.arc(4.5, 6.2, 0.35, 0, 7), 0xe8ffb0, 1, 1); })),
  def('crate', 12, 12, (p) => {
    p.rect(0, 0, 12, 12, WOOD_D, 0.3); for (let i = 0; i < 4; i++) p.cyl(1.2, 1.3 + i * 2.4, 9.6, 2.2, shade(WOOD, 0.85 + p.rand() * 0.3), 0.4, 0.55, true);
    p.at(6, 6, Math.PI / 4, () => p.cyl(-6.6, -0.8, 13.2, 1.6, WOOD, 0.6, 0.85, true));
    p.cyl(0, 0, 12, 1.6, WOOD, 0.6, 1, true).cyl(0, 10.4, 12, 1.6, WOOD, 0.6, 1, true).cyl(0, 0, 1.6, 12, WOOD, 0.6, 1).cyl(10.4, 0, 1.6, 12, WOOD, 0.6, 1);
    for (const x of [0.8, 11.2]) for (const y of [0.8, 11.2]) p.rivet(x, y, IRON, 0.45); p.wear(0, 0, 12, 12, 90);
  }),
  def('lantern', 8, 11, (p) => {
    p.ring(4, 1.3, 1, 0.5, BRASS); p.poly([1.2, 4, 4, 1.8, 6.8, 4], BRASS_D, 0.8); p.rect(1.6, 4, 4.8, 5, 0x5a3417, 0.35, 0.35); flame(p, 4, 7, 0.8);
    p.cyl(1, 3.8, 6, 0.8, BRASS, 0.5, 1, true).cyl(0.9, 8.8, 6.2, 1.4, BRASS, 0.5, 1, true); for (const x of [1.3, 3.8, 6.1]) p.cyl(x, 4.2, 0.45, 5, BRASS_D, 0.5, 0.9);
  }),
  def('chandelier', 44, 18, (p) => {
    p.cyl(21.3, 0, 1.4, 11, IRON, 0.4, 0.9); p.dome(22, 11.5, 2.6, 2.2, BRASS); p.line(22, 3, 4, 11.5, 0.45, IRON, 0.5).line(22, 3, 40, 11.5, 0.45, IRON, 0.5).line(22, 3, 13, 11, 0.45, IRON, 0.5).line(22, 3, 31, 11, 0.45, IRON, 0.5);
    p.cyl(2, 11, 40, 1.8, BRASS, 0.45, 1, true); for (let i = 0; i < 5; i++) { const x = 4 + i * 9; p.cyl(x - 1.6, 9.8, 3.2, 1.4, BRASS_D, 0.5, 1, true); p.cyl(x - 0.8, 7, 1.6, 3, 0xe8dcc0, 0.4, 0.9); flame(p, x, 5.2, 0.62); }
    for (let i = 0; i < 9; i++) p.poly([4 + i * 4.5 - 0.7, 12.8, 4 + i * 4.5 + 0.7, 12.8, 4 + i * 4.5, 15.6 - (i % 2)], 0x9fd8e8, 0.9, 0.15); p.dome(22, 15.2, 1.1, 1.4, 0xffd890, 0.4, 1, 0.4); p.wear(0, 0, 44, 18, 60);
  }),
  ...['chest', 'chest_open'].map((id, open) => def(id, 18, 16, (p) => {
    const lid = (): void => { p.path((c) => { c.moveTo(1, 7); c.quadraticCurveTo(1, 1.6, 9, 1.6); c.quadraticCurveTo(17, 1.6, 17, 7); }, shade(WOOD, 0.75), 0.5); p.path((c) => { c.moveTo(2.4, 6.4); c.quadraticCurveTo(2.4, 2.6, 9, 2.6); c.quadraticCurveTo(15.6, 2.6, 15.6, 6.4); }, shade(WOOD, 1.05), 0.8); for (const x of [2.2, 8, 13.8]) p.cyl(x, 2, 2, 5, BRASS, 0.6, 1); };
    if (open) { p.at(0, -1.2, 0, lid); p.poly([1.5, 8, 16.5, 8, 15, 4.6, 3, 4.6], 0x2a1622, 0.1); p.path((c) => c.ellipse(9, 8, 6, 2.2, 0, 0, 7), 0xffcf4a, 0.7, 0.9); for (let i = 0; i < 9; i++) p.rect(4 + p.rand() * 10, 6.2 + p.rand() * 1.4, 0.7, 0.7, 0xfff0b0, 0.9, 1); }
    p.cyl(1, 8, 16, 7.8, WOOD, 0.35, 0.7, true); for (const y of [10.4, 13]) p.rect(1, y, 16, 0.25, WOOD_D, 0.2);
    for (const x of [1.6, 14.4]) p.cyl(x, 8, 2, 7.8, BRASS, 0.6, 1); p.cyl(0.8, 7.4, 16.4, 1.4, BRASS, 0.6, 1, true);
    if (!open) { lid(); p.cyl(0.8, 6.8, 16.4, 1.3, BRASS, 0.6, 1, true); p.dome(9, 9, 1.9, 2.2, BRASS, 0.7, 1); p.rect(8.7, 8.6, 0.6, 1.5, INK, 0.1); }
    p.wear(0, 0, 18, 16, 90);
  })),
  ...([['shrine_hp', 0xd8404e], ['shrine_chrono', TEAL]] as const).map(([id, col]) => def(id, 22, 32, (p) => {
    p.cyl(1, 28, 20, 4, STONE, 0.5, 0.9, true).cyl(3, 25, 16, 3.2, shade(STONE, 1.1), 0.5, 0.9, true); p.cyl(7, 12, 8, 13.4, STONE, 0.35, 0.8); p.rect(9.4, 14, 3.2, 9, shade(STONE, 0.5), 0.3);
    for (let i = 0; i < 4; i++) p.rect(10.4, 15 + i * 2, 1.2, 0.8, col, 0.7, 0.8);
    p.poly([2, 9, 20, 9, 16, 13.4, 6, 13.4], shade(STONE, 1.05), 0.8); p.cyl(1.4, 8, 19.2, 1.6, shade(STONE, 1.2), 0.6, 1, true);
    if (id === 'shrine_hp') { p.path((c) => { c.moveTo(11, 8); c.bezierCurveTo(3.6, 3, 7.2, -1.4, 11, 2); c.bezierCurveTo(14.8, -1.4, 18.4, 3, 11, 8); }, col, 0.85, 0.75); p.path((c) => c.ellipse(9, 2.6, 0.8, 0.5, -0.6, 0, 7), 0xffc8c0, 1, 1); } else hourglass(p, 11, 4.2, 0.78, col, 1);
    p.wear(0, 8, 22, 24, 160, 0x120e1c, 0xe0d8f0); p.path((c) => { c.moveTo(3, 28); c.quadraticCurveTo(6, 24, 5, 20); c.quadraticCurveTo(8, 25, 6, 28); }, 0x4d7a3a, 0.8);
  })),
  def('exit', 44, 52, (p) => {
    brickArch(p, 22, 50, 14, 24, 5.5, SANDST); p.cyl(0, 49, 44, 3, shade(SANDST, 0.8), 0.4, 0.9, true); hourglass(p, 22, 7.4, 1.05, TEAL, 0.9); p.wear(0, 0, 44, 52, 280);
    for (const x of [4.6, 39.4]) for (let i = 0; i < 3; i++) p.poly([x, 28 + i * 6, x + 1, 30 + i * 6, x, 32 + i * 6, x - 1, 30 + i * 6], TEAL, 0.9, 0.7);
  }),
  def('gate', 56, 60, (p) => {
    brickArch(p, 28, 58, 18, 26, 7, 0x857488); p.cyl(0, 57, 56, 3, STONE, 0.4, 0.9, true); p.gear(28, 8, 7.4, 12, BRASS); p.gear(8, 16, 5, 9, BRASS_D); p.gear(48, 16, 5, 9, BRASS_D); hourglass(p, 28, 8, 0.72, AMBER, 1);
    for (const x of [5.6, 50.4]) { p.cyl(x - 1.6, 30, 3.2, 1.4, BRASS, 0.6, 1, true); flame(p, x, 28, 1.1); } p.wear(0, 0, 56, 60, 320, 0x120e1c, 0xe8d8f0);
  }),
  def('shop_back', 80, 52, (p) => {
    p.rect(8, 12, 64, 38, 0x3a2430, 0.25); for (let i = 0; i < 11; i++) p.cyl(8 + i * 5.85, 12, 5.6, 38, shade(0x4a2e34, 0.8 + p.rand() * 0.3), 0.25, 0.4);
    for (const y of [22, 32]) { p.cyl(10, y, 60, 1.5, WOOD, 0.5, 0.9, true); for (let i = 0; i < 14; i++) { const x = 12 + i * 4.2 + p.rand(); if (x > 32 && x < 48) continue; const t = p.rand(), h = 3 + p.rand() * 4.5, col = [0x8a3a34, 0x3f7f86, BRASS, 0x5fae6a, BONE, 0x6a4a78][(p.rand() * 6) | 0]; if (t < 0.45) { p.cyl(x, y - h, 2.4, h, col, 0.4, 0.9); p.rect(x + 0.7, y - h - 1.2, 1, 1.4, shade(col, 0.7), 0.7); } else if (t < 0.75) p.dome(x + 1.3, y - 1.9, 1.8, 1.9, col, 0.3, 0.9, t < 0.55 ? 0.6 : 0); else p.gear(x + 1.4, y - 2.1, 2, 8, BRASS); } }
  }),
  def('shop', 80, 52, (p) => {
    for (const x of [5, 72]) p.cyl(x, 8, 3, 42, WOOD, 0.4, 0.95);
    // counter
    p.cyl(3, 36, 74, 2.6, shade(WOOD, 1.25), 0.6, 1, true); p.rect(5, 38.6, 70, 12, WOOD_D, 0.35); for (let i = 0; i < 7; i++) { p.cyl(6 + i * 10, 39.4, 8.6, 10.6, shade(WOOD, 0.9 + p.rand() * 0.2), 0.45, 0.6); p.dome(10.3 + i * 10, 44.6, 1.7, 1.7, BRASS, 0.5, 0.95); }
    p.cyl(3, 50, 74, 2, WOOD, 0.5, 0.95, true);
    // goods
    hourglass(p, 14, 31.2, 0.85, 0xffcf4a, 0.7); p.dome(63, 33.6, 2.6, 2.6, TEAL, 0.3, 1, 0.8); p.cyl(61, 35, 4, 1.2, BRASS, 0.5, 1, true); p.cyl(24, 32.4, 5, 3.6, 0x8a3a34, 0.4, 0.9, true); p.rect(24.6, 33, 3.8, 0.4, 0xe8dcc0, 0.9); p.cyl(52, 31, 2.4, 5, 0x9be22d, 0.4, 0.9); p.rect(52.7, 29.8, 1, 1.4, WOOD, 0.8);
    // awning
    const n = 10; for (let i = 0; i < n; i++) { const x0 = 1 + i * 7.8, col = i % 2 ? 0xe0c89a : 0xa8402c; for (let k = 0; k < 6; k++) p.rect(x0 + k * 1.3, 3 + 0, 1.35, 11, shade(col, 0.72 + 0.32 * Math.sin((k + 0.5) / 6 * Math.PI)), 0.45 + 0.4 * Math.sin((k + 0.5) / 6 * Math.PI)); p.path((c) => c.ellipse(x0 + 3.9, 14, 3.9, 2.6, 0, 0, Math.PI), shade(col, 0.85), 0.75); }
    p.cyl(0, 1.4, 80, 2.4, WOOD, 0.6, 1, true); p.rect(2, 5.4, 76, 0.3, 0x5a2018, 0.4);
    p.poly([28, 5, 52, 5, 54, 8, 52, 11.5, 28, 11.5, 26, 8], shade(WOOD, 1.1), 0.85); p.poly([29, 6, 51, 6, 52.4, 8.2, 51, 10.5, 29, 10.5, 27.6, 8.2], 0x2a1a20, 0.7); hourglass(p, 40, 8.2, 0.42, AMBER, 1); for (const x of [32, 36, 44, 48]) p.dome(x, 8.2, 0.9, 0.9, 0xffcf4a, 0.7, 1, 0.5);
    p.wear(0, 0, 80, 52, 420);
  }),
  def('merchant', 18, 24, (p) => { // hooded moth-tailor with round spectacles
    p.path((c) => { c.moveTo(1, 24); c.quadraticCurveTo(1.5, 12, 9, 11); c.quadraticCurveTo(16.5, 12, 17, 24); }, 0x3f5f74, 0.55); p.path((c) => { c.moveTo(4, 24); c.quadraticCurveTo(5, 14, 9, 13); c.quadraticCurveTo(13, 14, 14, 24); }, 0x54788c, 0.75);
    p.path((c) => { c.moveTo(9, 0.6); c.quadraticCurveTo(16, 3, 15.4, 10); c.quadraticCurveTo(13, 14, 9, 14); c.quadraticCurveTo(5, 14, 2.6, 10); c.quadraticCurveTo(2, 3, 9, 0.6); }, 0x3f5f74, 0.8); p.path((c) => c.ellipse(9, 8.4, 5, 4.6, 0, 0, 7), 0x1a1420, 0.25);
    p.dome(9, 10.6, 3.4, 2.6, 0xe8dcc0, 0.4, 0.8); for (const x of [6.6, 11.4]) { p.path((c) => c.arc(x, 7.9, 1.9, 0, 7), 0xffd890, 0.9, 0.95); p.ring(x, 7.9, 1.95, 0.6, BRASS, 1); p.rect(x - 0.1, 7.3, 0.7, 1.3, 0x3a2010, 0.9); } p.line(8.4, 7.8, 9.6, 7.8, 0.4, BRASS, 1);
    p.line(6, 2.6, 3.4, -0.2, 0.6, BONE, 0.9).line(12, 2.6, 14.6, -0.2, 0.6, BONE, 0.9); p.ring(9, 15.6, 1.1, 0.7, BRASS, 1);
  }),
  def('forge', 48, 40, (p) => {
    for (let r = 0; r < 7; r++) for (let i = 0; i < 6; i++) p.cyl(4 + i * 5 + (r % 2) * 2.5 - 2, 14 + r * 3.6, 4.8, 3.4, shade(0x7a4a3c, 0.8 + p.rand() * 0.4), 0.45, 0.8, true);
    for (let r = 0; r < 4; r++) p.cyl(10 + (r % 2), r * 3.6, 10, 3.4, shade(0x7a4a3c, 0.85 + p.rand() * 0.3), 0.45, 0.8, true);
    p.path((c) => { c.moveTo(9, 34); c.lineTo(9, 26); c.arc(16, 26, 7, Math.PI, 0); c.lineTo(23, 34); }, 0x1a0c10, 0.05); p.path((c) => c.ellipse(16, 33, 6.4, 3.4, 0, Math.PI, 0), 0xff6a1f, 0.4, 1); for (let i = 0; i < 9; i++) p.dome(10.8 + i * 1.3, 33 - (i % 3) * 0.8, 1.1, 1, i % 2 ? 0x3a2024 : 0xffb050, 0.3, 0.8, i % 2 ? 0 : 1); flame(p, 14, 29, 0.9, 0xff8a30); flame(p, 18, 30, 0.7, 0xff8a30);
    p.cyl(2, 35, 30, 5, STONE, 0.4, 0.9, true);
    // anvil
    p.cyl(37, 33, 7, 7, WOOD, 0.35, 0.8); p.poly([33, 26, 48, 26, 48, 28.4, 44.4, 29.6, 43.4, 33, 37.6, 33, 37, 29.6, 31, 27], IRON, 0.8); p.cyl(34, 25.6, 14, 1.4, shade(IRON, 1.4), 0.8, 1, true); p.at(42, 24.6, -0.18, () => { p.cyl(-1, -0.5, 9, 1, WOOD, 0.6, 1, true); p.cyl(-3.4, -1.8, 3.4, 3.6, IRON, 0.6, 1); }); p.wear(0, 0, 48, 40, 260);
  }),
  def('net', 32, 34, (p) => { // twin-hourglass altar
    p.cyl(1, 30, 30, 4, STONE, 0.5, 0.9, true).cyl(4, 26.6, 24, 3.6, shade(STONE, 1.1), 0.5, 0.9, true); p.cyl(7, 18, 5, 9, STONE, 0.4, 0.8).cyl(20, 18, 5, 9, STONE, 0.4, 0.8); p.cyl(4.5, 16, 23, 2.4, shade(STONE, 1.15), 0.5, 1, true);
    hourglass(p, 9.5, 10.4, 1, AMBER, 1); hourglass(p, 22.5, 10.4, 1, TEAL, 1); p.path((c) => c.arc(16, 7, 6, Math.PI * 1.15, Math.PI * 1.85), BRASS, 0.9, 0.3, 0.8); p.dome(16, 1.8, 1.3, 1.3, 0xfff0d0, 0.5, 1, 1); p.wear(0, 14, 32, 20, 160);
  }),
  def('dummy', 14, 22, (p) => {
    p.cyl(6.2, 10, 1.8, 12, WOOD, 0.4, 0.9); p.cyl(3, 20.4, 8, 1.6, WOOD_D, 0.4, 0.9, true); p.cyl(0.5, 8.2, 13, 1.6, WOOD, 0.4, 0.9, true); p.dome(7, 11.4, 4, 5, 0xc8a468, 0.3, 0.9); for (const y of [9.4, 13.4]) p.line(3.4, y, 10.6, y, 0.45, 0x7a5a30, 0.6); p.dome(7, 3.8, 3.3, 3.5, 0xd8b678, 0.3, 0.9);
    p.path((c) => { c.arc(7, 11.4, 2.3, 0, 7); }, 0xa8402c, 0.85, 0, 0.6); p.path((c) => c.arc(7, 11.4, 0.8, 0, 7), 0xa8402c, 0.9); p.line(5, 3, 6, 4, 0.4, INK, 0.3).line(6, 3, 5, 4, 0.4, INK, 0.3).line(8, 3, 9, 4, 0.4, INK, 0.3).line(9, 3, 8, 4, 0.4, INK, 0.3).line(5.6, 5.7, 8.4, 5.7, 0.35, INK, 0.3); p.wear(0, 0, 14, 22, 80);
  }),
  def('crystal', 16, 20, (p) => { const s = (x: number, t: number, w: number, l: number): void => { p.poly([x, 20, x - w, 20 - l * 0.7, x + t, 20 - l], shade(0x6fb7ff, 0.65), 0.45, 0.35); p.poly([x, 20, x + w, 20 - l * 0.72, x + t, 20 - l], shade(0x8fd0ff, 1.05), 0.9, 0.6); }; s(5, -3, 2.2, 11); s(11.4, 3, 2.2, 10); s(8, 0.4, 3, 19); p.line(8.2, 5, 8.2, 17, 0.35, 0xe8f8ff, 1, 1); }),
  def('boulder', 24, 24, (p) => { p.dome(12, 12, 11.8, 11.8, 0x7a7078, 0.1, 1); p.atop(() => { for (let i = 0; i < 9; i++) { const a = p.rand() * 7, r = 3 + p.rand() * 7; p.path((c) => c.ellipse(12 + Math.cos(a) * r, 12 + Math.sin(a) * r, 1 + p.rand() * 2, 0.7 + p.rand(), a, 0, 7), 0x57505c, 0.35); } p.path((c) => { c.moveTo(4, 8); c.lineTo(9, 11); c.lineTo(11, 17); c.lineTo(16, 20); }, 0x3c3644, 0.1, 0, 0.6); }); p.wear(0, 0, 24, 24, 200); }),
];
const PICK: SpriteDef[] = [
  def('pk_heart', 8, 8, (p) => { p.path((c) => { c.moveTo(4, 7.6); c.bezierCurveTo(-1.4, 3.6, 0.8, -0.8, 4, 1.8); c.bezierCurveTo(7.2, -0.8, 9.4, 3.6, 4, 7.6); }, 0xd8303e, 0.7, 0.5); p.path((c) => c.ellipse(2.4, 2.6, 0.9, 0.6, -0.6, 0, 7), 0xffd0c8, 1, 0.9); }),
  def('pk_flask', 7, 9, (p) => { p.cyl(2.5, 0.4, 2, 3, 0xb8d0d0, 0.4, 0.9); p.rect(2.3, 0, 2.4, 1, WOOD, 0.9); p.dome(3.5, 5.8, 3.2, 3, 0xe04858, 0.3, 1, 0.6); p.path((c) => c.ellipse(2.3, 4.8, 0.5, 0.9, 0.4, 0, 7), 0xffe0d8, 1, 0.8); }),
  def('pk_chrono', 8, 10, (p) => hourglass(p, 4, 5, 0.95, TEAL, 1)),
  def('pk_xp', 5, 5, (p) => { p.poly([2.5, 0, 5, 2.5, 2.5, 5, 0, 2.5], 0x58b0ff, 0.5, 0.8); p.poly([2.5, 0.8, 2.5, 2.5, 0.8, 2.5], 0xe0f4ff, 0.9, 1); }),
  def('pk_grain', 4, 4, (p) => { p.dome(2, 2, 1.8, 1.8, 0xffcf4a, 0.3, 1, 0.8); p.rect(1.2, 0.9, 0.7, 0.7, 0xfff4c8, 1, 1); }),
];
/** projectiles point right */
const PROJ: SpriteDef[] = [
  def('pj_bolt', 9, 3, (p) => { p.path((c) => c.ellipse(5.5, 1.5, 3.4, 1.1, 0, 0, 7), 0xffffff, 0.8, 1); p.poly([0, 1.5, 5, 0.6, 5, 2.4], 0xd0d0d0, 0.6, 0.7); }),
  def('pj_ember', 6, 5, (p) => { p.path((c) => { c.moveTo(0, 2.5); c.quadraticCurveTo(3, 0, 4.4, 0.6); c.arc(4, 2.5, 1.9, -1.4, 1.4); c.quadraticCurveTo(3, 5, 0, 2.5); }, 0xffc890, 0.6, 1); p.dome(4, 2.5, 1.2, 1.2, 0xffffff, 0.6, 1, 1, 0.9); }),
  def('pj_shard', 7, 4, (p) => { p.poly([0, 2, 3, 0.2, 7, 2], 0xffffff, 0.9, 0.7); p.poly([0, 2, 3, 3.8, 7, 2], 0xb8c8d8, 0.4, 0.45); }),
  def('pj_bomb', 8, 8, (p) => { p.dome(4, 4.4, 3.5, 3.5, 0x3a3644, 0.2, 1); p.cyl(3, 0.4, 2, 1.4, IRON, 0.5, 1); p.path((c) => c.arc(4, 4.4, 3.5, 0.3, 2.8), 0xffffff, 0.9, 0.35, 0.6); p.path((c) => c.ellipse(2.8, 3, 0.8, 0.5, -0.6, 0, 7), 0xa8a0b8, 1); p.dome(4.9, 0.6, 0.6, 0.6, 0xffe0a0, 0.6, 1, 1); }),
  def('pj_orb', 7, 7, (p) => { p.dome(3.5, 3.5, 3.4, 3.4, 0xffffff, 0.2, 1, 0.9, 0.5); p.dome(3.5, 3.5, 1.5, 1.5, 0xffffff, 0.8, 1, 1, 1); }),
  def('pj_gear', 9, 9, (p) => { p.gear(4.5, 4.5, 4.4, 8, 0xe8e0d0, 0.7); }),
  def('pj_arrow', 12, 4, (p) => { p.cyl(1.5, 1.6, 8.5, 0.8, 0xb08a5a, 0.4, 0.9, true); p.poly([9, 0.6, 12, 2, 9, 3.4, 9.8, 2], 0xffffff, 0.9, 0.5); p.poly([0, 0.3, 2.6, 1.6, 2.6, 2.4, 0, 3.7, 0.9, 2], 0xd8d0c0, 0.7, 0.15); }),
  def('pj_drop', 5, 4, (p) => { p.path((c) => { c.moveTo(0, 2); c.quadraticCurveTo(2.4, 0.2, 3.4, 0.4); c.arc(3.3, 2, 1.6, -1.5, 1.5); c.quadraticCurveTo(2.4, 3.8, 0, 2); }, 0xffffff, 0.7, 0.55); p.rect(3.2, 1, 0.8, 0.5, 0xffffff, 1, 1); }),
  def('pj_star', 9, 9, (p) => { p.path((c) => { for (let i = 0; i < 10; i++) { const a = i / 10 * 6.2832, r = i % 2 ? 1.7 : 4.4; c.lineTo(4.5 + Math.cos(a) * r, 4.5 + Math.sin(a) * r); } c.closePath(); }, 0xffffff, 0.7, 0.8); p.dome(4.5, 4.5, 1.3, 1.3, 0xffffff, 0.6, 1, 1, 1); }),
  def('pj_needle', 10, 2, (p) => { p.poly([0, 0.5, 10, 1, 0, 1.5], 0xffffff, 0.8, 0.75); }),
  def('pj_disc', 10, 10, (p) => { p.path((c) => c.arc(5, 5, 4.9, 0, 7), 0xc8c8d0, 0.5, 0.2); p.path((c) => { for (let i = 0; i < 6; i++) { const a = i / 6 * 6.2832; c.moveTo(5 + Math.cos(a) * 3, 5 + Math.sin(a) * 3); c.arc(5, 5, 4.9, a, a + 0.55); } }, 0xffffff, 0.95, 0.9); p.path((c) => c.arc(5, 5, 2.9, 0, 7), 0x5a5660, 0.3); p.dome(5, 5, 1.5, 1.5, 0xffffff, 0.5, 1, 0.6); }),
  def('pj_flask', 7, 8, (p) => { p.cyl(2.6, 0.3, 1.8, 3, 0xd0e0e0, 0.4, 0.9); p.rect(2.4, 0, 2.2, 0.9, WOOD, 0.9); p.dome(3.5, 5, 2.9, 2.9, 0xffffff, 0.3, 1, 0.55); p.path((c) => c.ellipse(2.4, 4, 0.4, 0.8, 0.4, 0, 7), 0xffffff, 1, 1); }),
];
PROJ.push(
  def('pj_fireball', 9, 7, (p) => { p.path((c) => { c.moveTo(0, 3.5); c.quadraticCurveTo(4, 0, 6, 0.4); c.arc(5.6, 3.5, 3.1, -1.4, 1.4); c.quadraticCurveTo(4, 7, 0, 3.5); }, 0xff9a50, 0.5, 1); p.dome(5.8, 3.5, 2.1, 2.1, 0xffffff, 0.6, 1, 1, 0.9); }),
  def('pj_knife', 9, 3, (p) => { p.poly([3, 0.3, 7.6, 0.6, 9, 1.8, 3, 2.4], 0xffffff, 0.9, 0.3); p.cyl(0, 0.8, 3, 1.3, WOOD, 0.4, 0.9, true); }),
  def('pj_feather', 11, 4, (p) => { p.path((c) => { c.moveTo(0, 2); c.quadraticCurveTo(5, -1.4, 11, 2); c.quadraticCurveTo(5, 5.4, 0, 2); }, 0xffffff, 0.7, 0.35); p.line(0, 2, 11, 2, 0.35, 0xa08868, 0.95); for (let i = 0; i < 4; i++) p.line(2.5 + i * 2, 2, 1.5 + i * 2, 0.8, 0.2, 0xb8a080, 0.3).line(2.5 + i * 2, 2, 1.5 + i * 2, 3.2, 0.2, 0xb8a080, 0.3); }),
  def('pj_spit', 8, 6, (p) => { p.path((c) => { c.moveTo(0, 3); c.quadraticCurveTo(3.4, 0, 5.4, 0.4); c.arc(5.2, 3, 2.6, -1.4, 1.4); c.quadraticCurveTo(3.4, 6, 0, 3); }, 0xffffff, 0.6, 0.35); p.dome(1.6, 1, 0.7, 0.7, 0xffffff, 0.4, 0.9, 0.3); p.path((c) => c.ellipse(5.4, 1.9, 0.9, 0.5, 0, 0, 7), 0xffffff, 1, 1); }),
);
const DECOR: SpriteDef[] = [
  def('gear', 26, 26, (p) => { p.gear(13, 13, 12.6, 14, 0x8a6c38, 0.55); p.wear(0, 0, 26, 26, 160, 0x20161a, 0xffe0a0, 0.25); }),
  def('bigGear', 72, 72, (p) => { const c0 = 0x74603c; p.gear(36, 36, 35, 24, c0, 0.5, 0); p.path((c) => c.arc(36, 36, 20.5, 0, 7), shade(c0, 0.28), 0.1); for (let i = 0; i < 6; i++) p.at(36, 36, i * Math.PI / 3, () => p.cyl(3, -2.4, 19, 4.8, c0, 0.3, 0.7, true)); p.ring(36, 36, 23, 3.6, shade(c0, 1.1), 0.8); p.dome(36, 36, 7, 7, shade(c0, 1.15), 0.5, 1); for (let i = 0; i < 12; i++) p.rivet(36 + Math.cos(i * 0.5236) * 27.5, 36 + Math.sin(i * 0.5236) * 27.5, c0, 0.9); p.path((c) => c.arc(36, 36, 2.4, 0, 7), INK, 0.1); p.wear(0, 0, 72, 72, 700, 0x20161a, 0xffe0a0, 0.22); }),
  def('chain', 4, 48, (p) => { for (let i = 0; i < 12; i++) { if (i % 2) p.cyl(1.55, i * 4 - 0.5, 0.9, 5, shade(IRON, 0.9), 0.4, 0.9); else p.path((c) => c.ellipse(2, i * 4 + 2, 1.35, 2.3, 0, 0, 7), IRON, 0.8, 0, 0.8); } p.wear(0, 0, 4, 48, 50, 0x3a1c10, 0xffffff, 0.3); }),
  def('pipe', 48, 12, (p) => { p.cyl(0, 2.5, 48, 7, 0x6a5a48, 0.2, 0.85, true); for (const x of [2, 22.5, 42]) { p.cyl(x, 1.3, 3.6, 9.4, BRASS_D, 0.4, 1, true); p.rivet(x + 1.8, 3, BRASS, 0.5).rivet(x + 1.8, 9, BRASS, 0.5); } p.ring(33, 6, 2.6, 0.9, 0x9a3a2c, 0.95); p.dome(33, 6, 0.8, 0.8, 0x9a3a2c); p.wear(0, 0, 48, 12, 200, 0x2a4a3a, 0xffe0b0, 0.25); }),
  def('bones', 16, 8, (p) => { p.dome(11.6, 4.4, 3, 2.7, BONE, 0.3, 0.95); p.path((c) => c.ellipse(12.8, 4.2, 0.8, 0.9, 0, 0, 7), INK, 0.1); p.path((c) => c.ellipse(10.6, 4.2, 0.7, 0.9, 0, 0, 7), INK, 0.1); for (const x of [10.8, 11.6, 12.4]) p.rect(x, 6, 0.5, 1.3, shade(BONE, 0.9), 0.8); p.line(0.9, 7, 7.6, 5.6, 0.9, BONE, 0.7); p.dome(0.9, 6.6, 0.8, 0.8, BONE); p.dome(7.8, 5.4, 0.8, 0.8, BONE); for (let i = 0; i < 3; i++) p.path((c) => c.arc(4 + i * 1.6, 7.6, 2.6, Math.PI, Math.PI * 1.7), shade(BONE, 0.88), 0.6, 0, 0.6); }),
  def('pot', 10, 11, (p) => { p.path((c) => { c.moveTo(3, 1.6); c.quadraticCurveTo(-0.6, 5, 2.6, 10.8); c.lineTo(7.4, 10.8); c.quadraticCurveTo(10.6, 5, 7, 1.6); }, 0x8a4a34, 0.45); p.path((c) => c.ellipse(4.6, 6, 2.8, 4, 0, 0, 7), 0xa45c40, 0.75); p.cyl(2.2, 0.6, 5.6, 1.3, 0xb87050, 0.6, 1, true); p.atop(() => { p.rect(0, 4.4, 10, 0.5, 0xe0c090, 0.8); for (let i = 0; i < 6; i++) p.poly([i * 1.8, 7, i * 1.8 + 0.9, 5.6, i * 1.8 + 1.8, 7], 0xe0c090, 0.8); }); p.wear(0, 0, 10, 11, 40); }),
  def('banner', 16, 34, (p) => { p.cyl(0, 0.6, 16, 1.4, BRASS, 0.5, 1, true); p.dome(0.8, 1.3, 0.8, 1, BRASS).dome(15.2, 1.3, 0.8, 1, BRASS); for (let i = 0; i < 12; i++) { const u = i / 12, k = 0.5 + 0.5 * Math.sin(u * 14), x = 1.8 + i * 1.03; p.poly([x, 2, x + 1.1, 2, x + 1.1, 31 - Math.abs(u + 0.04 - 0.5) * -6 - 3, x, 31 + Math.abs(u - 0.5) * 6 - 3], shade(0x7d2a34, 0.7 + 0.35 * k), 0.3 + 0.35 * k); } p.atop(() => { p.rect(2.6, 3, 0.6, 30, BRASS, 0.7).rect(12.8, 3, 0.6, 30, BRASS, 0.7); hourglass(p, 8, 14, 0.8, 0xe0b050, 0, 0xd8a850); p.poly([0, 26, 16, 26, 16, 26.6, 0, 26.6], BRASS, 0.7); }); p.wear(0, 2, 16, 32, 90); }),
  def('mushroom', 12, 11, (p) => { const m = (x: number, y: number, r: number): void => { p.cyl(x - r * 0.22, y, r * 0.44, 11 - y, 0xc8bca0, 0.3, 0.8); p.path((c) => c.ellipse(x, y + 0.4, r, r * 0.8, 0, Math.PI, 0), 0x3f8f9a, 0.7, 0.4); p.path((c) => c.ellipse(x - r * 0.2, y, r * 0.6, r * 0.45, 0, Math.PI, 0), 0x6fd0c8, 0.95, 0.65); p.rect(x - r, y + 0.2, r * 2, 0.5, 0x9ff0e0, 0.6, 0.9); }; m(3, 7, 2.3); m(9.4, 7.8, 2); m(6.2, 4, 3.6); }),
  def('grass', 12, 7, (p) => { for (let i = 0; i < 16; i++) { const x = 0.8 + i * 0.7, t = (p.rand() - 0.5) * 3, h = 2.5 + p.rand() * 4; p.path((c) => { c.moveTo(x, 7); c.quadraticCurveTo(x, 7 - h * 0.6, x + t, 7 - h); }, shade(i % 3 ? 0x5c7a3c : 0x9a8a4a, 0.8 + p.rand() * 0.4), 0.4 + p.rand() * 0.5, 0, 0.5); } }),
  def('stalactite', 10, 20, (p) => { const s = (x: number, w: number, h: number): void => { for (let i = 0; i < 8; i++) { const u = i / 8 * 2 - 1, k = Math.sqrt(1 - u * u); p.poly([x + u * w, 0, x + (u + 0.27) * w, 0, x, h * (0.5 + k * 0.5)], shade(0x6a5f68, 0.65 + k * 0.45), 0.2 + k * 0.7); } }; s(2.6, 2.2, 10); s(7.6, 2.2, 13); s(5, 2.8, 20); p.wear(0, 0, 10, 20, 60); }),
  def('clockface', 40, 40, (p) => { p.path((c) => c.arc(20, 20, 19.6, 0, 7), BRASS_D, 0.5); p.ring(20, 20, 18, 2.6, BRASS, 0.95); p.path((c) => c.arc(20, 20, 16.2, 0, 7), 0xcbb98e, 0.4, 0.06); for (let i = 0; i < 12; i++) p.at(20, 20, i * Math.PI / 6, () => p.rect(i % 3 ? 13.2 : 11.6, -0.5, i % 3 ? 2 : 3.6, 1, 0x2a1c20, 0.25)); p.ring(20, 20, 8, 0.5, 0x8a7448, 0.5); p.wear(0, 0, 40, 40, 260, 0x3a2418, 0xffffff, 0.2); p.path((c) => { c.moveTo(27, 6); c.lineTo(24, 14); c.lineTo(28, 19); c.lineTo(25, 26); }, 0x5a4a34, 0.1, 0, 0.4); p.at(20, 20, -2.2, () => p.poly([-2, -0.8, 11, 0, -2, 0.8], INK, 0.9)); p.at(20, 20, 0.6, () => p.poly([-2, -0.9, 8, 0, -2, 0.9], INK, 0.9)); p.dome(20, 20, 1.6, 1.6, BRASS, 0.6, 1); }),
  def('bookshelf', 32, 36, (p) => { p.rect(0, 0, 32, 36, 0x261820, 0.15); for (let s = 0; s < 4; s++) { const y = 9.6 + s * 8.4; let x = 2.6; while (x < 28) { const w = 1 + p.rand() * 1.4, h = 4.6 + p.rand() * 2.6, col = [0x7d2a34, 0x35606a, 0x6a5a2c, 0x4a3a58, 0x94785a, 0x3f5a3a][(p.rand() * 6) | 0]; if (p.rand() < 0.14) { x += 2.4; continue; } p.cyl(x, y - h, w, h, col, 0.35, 0.75); p.rect(x, y - h + 1, w, 0.35, BRASS, 0.7); x += w + 0.15; } p.cyl(1, y, 30, 1.3, WOOD, 0.5, 0.95, true); } p.cyl(0, 0, 2, 36, WOOD, 0.4, 0.95).cyl(30, 0, 2, 36, WOOD, 0.4, 0.95).cyl(-1, 0, 34, 2, shade(WOOD, 1.15), 0.5, 1, true); p.wear(0, 0, 32, 36, 160); }),
  def('statue', 20, 40, (p) => { const S = 0x7d7684; p.cyl(1, 35, 18, 5, S, 0.4, 0.9, true).cyl(3, 32, 14, 3.2, shade(S, 1.1), 0.4, 0.9, true); p.path((c) => { c.moveTo(4, 32); c.quadraticCurveTo(5, 14, 10, 13); c.quadraticCurveTo(15, 14, 16, 32); }, shade(S, 0.85), 0.45); for (let i = 0; i < 5; i++) p.line(6 + i * 2, 31.6, 8 + i, 17, 0.8, shade(S, 1.05), 0.75); p.cyl(6, 3.6, 8, 9.4, S, 0.35, 0.85); p.poly([5, 4, 10, 0, 15, 4], shade(S, 1.1), 0.9); p.rect(7.6, 5.4, 4.8, 5.8, 0x2a2430, 0.1); p.cyl(8, 21, 4, 5, shade(S, 1.1), 0.6, 1); p.line(6, 16, 9, 23, 1.8, S, 0.8).line(14, 16, 11, 23, 1.8, S, 0.8); p.wear(0, 0, 20, 40, 260, 0x2a3a2a, 0xffffff, 0.2); p.path((c) => { c.moveTo(3, 33); c.quadraticCurveTo(5, 27, 4.6, 22); c.quadraticCurveTo(8, 28, 7, 33); }, 0x4d7a3a, 0.85); }),
  def('roots', 24, 24, (p) => { for (let i = 0; i < 8; i++) { let x = 3 + i * 2.6, y = 0, w = 1.3; const n = 5 + p.rand() * 4; for (let k = 0; k < n; k++) { const nx = x + (p.rand() - 0.5) * 3.4, ny = y + 2.6; p.line(x, y, nx, ny, w, shade(0x5a4030, 0.8 + (i % 3) * 0.15), 0.4 + w * 0.35); x = nx; y = ny; w *= 0.82; } } }),
];
const PARTS: SpriteDef[] = [
  // the Wick's head: glass is transparent so that the flame + face (drawn below) show through
  def('wick_frame', 11, 13, (p) => {
    p.ring(5.5, 1.5, 1.15, 0.5, BRASS, 0.9); p.poly([1.5, 4.6, 3.9, 2.4, 7.1, 2.4, 9.5, 4.6], BRASS, 0.85); p.rect(4.1, 2.6, 1.1, 1.8, shade(BRASS, 1.25), 1); p.cyl(1, 4.3, 9, 0.95, BRASS, 0.55, 1, true);
    p.cyl(1.3, 5, 0.6, 5.2, BRASS_D, 0.5, 0.9).cyl(9.1, 5, 0.6, 5.2, BRASS_D, 0.5, 0.9); p.cyl(1.2, 10, 8.6, 1, BRASS, 0.55, 1, true); p.poly([2, 11, 9, 11, 7.6, 12.6, 3.4, 12.6], BRASS_D, 0.7);
  }),
  def('husk_head', 9, 9, (p) => { p.path((c) => { c.moveTo(1, 4.6); c.quadraticCurveTo(1.2, 0.4, 5, 0.5); c.quadraticCurveTo(8.6, 0.8, 8.4, 4.4); c.lineTo(7.4, 8.2); c.lineTo(3.4, 8.6); }, 0xa67c50, 0.6); p.path((c) => c.ellipse(4.4, 3, 2.8, 2, 0, 0, 7), 0xc09868, 0.85); p.line(1.2, 3.2, 8.2, 2.2, 0.5, 0x7a5636, 0.4).line(1.4, 6.8, 7.6, 6, 0.5, 0x7a5636, 0.4); p.path((c) => c.ellipse(6.5, 4.5, 1.6, 1.15, 0.1, 0, 7), 0x1a0e14, 0.05); p.poly([4.6, 7.2, 7.8, 6.8, 7, 8.4, 5, 8.6], 0x1a0e14, 0.1); p.line(3, 0.7, 2.4, 2.6, 0.35, 0x5a3c28, 0.2); p.wear(0, 0, 9, 9, 40); }),
  def('alch_mask', 10, 8, (p) => { p.path((c) => { c.moveTo(0.4, 3.6); c.quadraticCurveTo(0.8, 0.2, 4, 0.4); c.quadraticCurveTo(6.4, 0.8, 6.6, 3); c.quadraticCurveTo(9.4, 4.4, 9.8, 7.8); c.quadraticCurveTo(6.6, 6.2, 4.4, 7); c.quadraticCurveTo(1, 7.2, 0.4, 3.6); }, 0xd2c39c, 0.6); p.path((c) => c.ellipse(3.6, 3, 2.4, 1.6, 0, 0, 7), 0xe8dcb8, 0.85); p.ring(4.6, 3.3, 1.35, 0.6, BRASS, 1); p.path((c) => c.arc(4.6, 3.3, 1, 0, 7), 0x9be22d, 0.8, 1); p.line(7, 4.4, 9.2, 7, 0.3, 0x8a7448, 0.3); }),
  def('sapper_head', 11, 9, (p) => { p.dome(5, 5, 4, 3.8, 0xa87858, 0.3, 0.8); p.path((c) => { c.moveTo(0.4, 4.4); c.quadraticCurveTo(0.8, 0, 5.2, 0); c.quadraticCurveTo(9.6, 0.2, 9.8, 4.4); }, IRON, 0.75); p.path((c) => c.ellipse(4.4, 1.9, 2.8, 1.2, 0, 0, 7), shade(IRON, 1.25), 0.95); p.cyl(0, 4, 10.6, 1, shade(IRON, 0.8), 0.6, 1, true); p.dome(8.6, 2.2, 1.4, 1.4, 0xffe0a0, 0.5, 1, 1); p.ring(8.6, 2.2, 1.4, 0.4, BRASS, 1); p.rect(6.6, 5.4, 1.2, 1, 0x1a0e14, 0.1); p.rect(6.9, 5.6, 0.5, 0.6, 0xffc060, 0.9, 1); p.poly([4, 6.8, 9.6, 6.6, 8.6, 9, 5, 9], 0x6a3a24, 0.7); }),
  def('sentinel_helm', 13, 12, (p) => { p.path((c) => { c.moveTo(1, 12); c.lineTo(1, 5.6); c.quadraticCurveTo(1.6, 0.8, 6.5, 0.6); c.quadraticCurveTo(11.4, 0.8, 12, 5.6); c.lineTo(12, 12); }, shade(BRASS, 0.85), 0.55); p.path((c) => c.ellipse(5.4, 4, 3.4, 2.6, 0, 0, 7), BRASS, 0.85); p.cyl(5.6, 0, 1.8, 6, shade(BRASS, 1.15), 0.7, 1); p.rect(3.4, 6, 8.6, 1.9, 0x1a0e10, 0.05); p.rect(8, 6.4, 3, 1.1, 0xff5a30, 0.6, 1); for (const x of [5, 7, 9]) p.rect(x, 9, 0.7, 2.4, 0x2a1a14, 0.1); p.rivet(2.2, 9.6, BRASS, 0.5).rivet(2.2, 6.4, BRASS, 0.5); p.wear(0, 0, 13, 12, 60); }),
  def('sentinel_shield', 9, 22, (p) => { p.path((c) => { c.moveTo(1, 2); c.quadraticCurveTo(4.5, -1, 8, 2); c.lineTo(8.6, 14); c.quadraticCurveTo(7, 20, 4.5, 21.8); c.quadraticCurveTo(2, 20, 0.4, 14); }, BRASS_D, 0.4); p.path((c) => { c.moveTo(2, 3); c.quadraticCurveTo(4.5, 0.6, 7, 3); c.lineTo(7.4, 13.8); c.quadraticCurveTo(6.4, 18.6, 4.5, 20.2); c.quadraticCurveTo(2.6, 18.6, 1.6, 13.8); }, BRASS, 0.75); p.cyl(3.9, 2, 1.2, 18, shade(BRASS, 1.2), 0.8, 1); p.gear(4.5, 9, 3, 8, shade(BRASS, 1.1), 0.95); p.wear(0, 0, 9, 22, 90); }),
  def('boss_clock_face', 34, 34, (p) => { p.path((c) => c.arc(17, 17, 16.8, 0, 7), BRASS_D, 0.45); p.ring(17, 17, 15.2, 2.8, BRASS, 0.95); for (let i = 0; i < 24; i++) p.rivet(17 + Math.cos(i * 0.2618) * 15.2, 17 + Math.sin(i * 0.2618) * 15.2, BRASS, 0.4); p.path((c) => c.arc(17, 17, 13.4, 0, 7), 0xf2e2b4, 0.5, 0.42); p.path((c) => c.arc(17, 17, 9.4, 0, 7), 0xe4cd92, 0.55, 0.3); for (let i = 0; i < 12; i++) p.at(17, 17, i * Math.PI / 6, () => { p.rect(i % 3 ? 10.8 : 10, -0.45, i % 3 ? 1.7 : 2.8, i % 3 ? 0.6 : 0.95, 0x2a1418, 0.2); }); p.path((c) => { c.moveTo(24, 4.6); c.lineTo(21.6, 9); c.lineTo(25, 13); c.lineTo(23, 17); }, 0x6a4a30, 0.1, 0, 0.35); p.wear(2, 2, 30, 30, 120, 0x5a3418, 0xffffff, 0.14); }),
  def('p_smoke', 12, 12, (p) => { if (p.mode === 2) return; const c = p.c; for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 1.1 + (i % 3) * 0.9, x = 6 + Math.cos(a) * r, y = 6 + Math.sin(a) * r, g = c.createRadialGradient(x, y, 0, x, y, 3.2); g.addColorStop(0, 'rgba(255,255,255,0.4)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 12, 12); } }),
  def('p_leaf', 4, 2, (p) => { p.path((c) => { c.moveTo(0, 1); c.quadraticCurveTo(2, -0.8, 4, 1); c.quadraticCurveTo(2, 2.8, 0, 1); }, 0xffffff, 0.6); p.line(0, 1, 4, 1, 0.25, 0xa0a0a0, 0.3); }),
  def('p_feather', 5, 2, (p) => { p.path((c) => { c.moveTo(0, 1); c.quadraticCurveTo(3, -0.6, 5, 0.9); c.quadraticCurveTo(3, 2.4, 0, 1); }, 0xffffff, 0.6, 0.1); }),
];
// 3×5 pixel digits with a dark outline. tint colours the fill; the outline stays near-black.
const BITS: Record<string, string[]> = {
  0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '011', '001', '111'], 4: ['101', '101', '111', '001', '001'],
  5: ['111', '100', '111', '001', '111'], 6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'], 8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'],
  '+': ['000', '010', '111', '010', '000'], '!': ['010', '010', '010', '000', '010'], '-': ['000', '000', '111', '000', '000'], k: ['100', '101', '110', '110', '101'],
};
export const GLYPHS = Object.keys(BITS);
const DIGITS: SpriteDef[] = GLYPHS.map((g) => def('d' + g, 5, 7, (p) => {
  BITS[g].forEach((row, y) => { for (let x = 0; x < 3; x++) if (row[x] === '1') p.rect(x + 0.4, y + 0.4, 2.2, 2.2, 0x0c0812, 0.4, 0); });
  BITS[g].forEach((row, y) => { for (let x = 0; x < 3; x++) if (row[x] === '1') p.rect(x + 1, y + 1, 1, 1, y < 2 ? 0xffffff : 0xd8d8d8, 0.8, 1); });
}));
export const SPRITES: SpriteDef[] = [...PROPS, ...PICK, ...PROJ, ...DECOR, ...PARTS, ...DIGITS, ...WEAPON_SPRITES];
export const SPRITE_IDS: Set<string> = new Set(SPRITES.map((s) => s.id));
const SIZE = new Map(SPRITES.map((s) => [s.id, s] as const));
export const spriteSize = (id: string): { w: number; h: number } => SIZE.get(id) ?? { w: 8, h: 8 };
