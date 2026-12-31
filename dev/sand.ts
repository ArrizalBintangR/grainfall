/** Paint toy for the falling-sand sim. Left = paint, right = erase, wheel = brush, space = pause, S/L = save/load. */
import { WORLD_H as H, WORLD_W as W } from '../src/core/constants';
import { M, MATS } from '../src/core/materials';
import { Rng } from '../src/core/rng';
import type { GridSnap } from '../src/core/types';
import { Grid } from '../src/sim/grid';
import { stepSand } from '../src/sim/sand';

const cv = document.getElementById('c') as HTMLCanvasElement, cx = cv.getContext('2d')!, info = document.getElementById('info')!, bar = document.getElementById('bar')!;
const img = cx.createImageData(W, H), px = new Uint32Array(img.data.buffer);
let g = new Grid(), tick = 0, tool = 'sand', size = 8, paused = false, ms = 0, down = 0, mx = 0, my = 0, snap: GridSnap | null = null, booms = 0;

const box = (x0: number, y0: number, x1: number, y1: number, m: number): void => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g.set(x, y, m); };
function room(x: number, y: number, w: number, h: number, m: number): void { box(x, y, x + w, y + h, m); box(x + 6, y, x + w - 6, y + h - 6, M.AIR); }
function demo(): void {
  g = new Grid(); tick = 0; const r = new Rng(4);
  box(0, 610, W, H, M.BEDROCK);
  room(20, 440, 200, 170, M.BRICK); box(30, 460, 80, 560, M.SAND); box(90, 470, 140, 560, M.WATER); box(150, 480, 200, 540, M.OIL);
  room(240, 440, 160, 170, M.STONE); box(246, 570, 394, 604, M.LAVA); box(300, 450, 340, 480, M.WATER);
  room(420, 440, 180, 170, M.METAL); box(426, 540, 594, 604, M.WATER); box(426, 528, 594, 540, M.OIL); g.ignite(500, 529, 6);
  room(620, 440, 160, 170, M.BRICK); for (let k = 0; k < 7; k++) box(630 + k * 20, 480, 636 + k * 20, 604, M.WOOD); box(626, 470, 774, 480, M.PLANK); g.ignite(640, 590, 8);
  room(800, 440, 200, 170, M.STONE); box(806, 575, 994, 604, M.GUNPOWDER); box(830, 520, 860, 560, M.COAL); box(900, 500, 990, 540, M.GAS);
  box(40, 200, 300, 260, M.DIRT); for (let k = 0; k < 6; k++) g.carve(70 + k * 40, 215 + r.int(0, 20), 14, 120, false);
  room(340, 180, 140, 90, M.STONE); box(346, 220, 474, 264, M.ACID); room(520, 180, 140, 90, M.GLASS); box(526, 220, 654, 264, M.ACID); box(560, 215, 610, 220, M.STONE);
  room(720, 180, 200, 90, M.BRICK); box(726, 230, 914, 264, M.WATER); box(760, 226, 820, 234, M.ICE); box(880, 180, 900, 220, M.GRAIN); g.zap(740, 240, 4, 1500);
  setTimeout(() => g.ignite(815, 574, 5), 1200);
}
const TOOLS: Record<string, () => void> = {
  boom: () => { g.carve(mx, my, size * 2, 160, true); }, dig: () => { g.carve(mx, my, size, 60, false); },
  zap: () => { g.zap(mx, my, size, 1200); }, ignite: () => { g.ignite(mx, my, size); }, freeze: () => { g.freeze(mx, my, size); },
  vacuum: () => { g.take(mx, my, size, M.GRAIN, 99); },
};
for (const n of [...MATS.slice(1).map((m) => m.name), ...Object.keys(TOOLS)]) {
  const b = document.createElement('button'); b.textContent = n; b.onclick = () => { tool = n; bar.querySelectorAll('button').forEach((e) => e.classList.toggle('on', e === b)); }; bar.append(b);
}
{ const b = document.createElement('button'); b.textContent = 'reset demo'; b.onclick = demo; bar.append(b); }
function use(): void {
  if (down === 2) { for (let y = -size; y <= size; y++) for (let x = -size; x <= size; x++) if (x * x + y * y <= size * size) g.set(mx + x, my + y, 0); return; }
  if (TOOLS[tool]) TOOLS[tool](); else { const m = MATS.find((d) => d.name === tool)!; g.fill(mx, my, size, m.id, m.phase === 'static' ? 1 : 0.4); }
}
const pos = (e: PointerEvent): void => { const r = cv.getBoundingClientRect(); mx = (e.clientX - r.left) * W / r.width; my = (e.clientY - r.top) * H / r.height; };
cv.onpointerdown = (e) => { pos(e); down = e.button === 2 ? 2 : 1; }; onpointerup = () => { down = 0; }; cv.onpointermove = pos; cv.oncontextmenu = (e) => e.preventDefault();
cv.onwheel = (e) => { e.preventDefault(); size = Math.max(1, Math.min(60, size - Math.sign(e.deltaY))); };
onkeydown = (e) => { if (e.key === ' ') paused = !paused; if (e.key === 's') snap = g.save(); if (e.key === 'l' && snap) g.load(snap); };

function draw(): void {
  for (let i = 0; i < W * H; i++) {
    const m = g.mat[i], a = g.aux[i], d = MATS[m]; let [r, gr, b] = d.color;
    if (m === 0) { r = 0.05; gr = 0.04; b = 0.09; }
    else if (d.phase === 'powder') { const k = 0.8 + a / 640; r *= k; gr *= k; b *= k; }
    else if (m === M.FIRE) { gr *= 0.5 + (a & 15) / 20; }
    else if (d.conducts && a > 0) { const k = Math.min(1, a / 40); r += k * 0.5; gr += k * 0.7; b += k; }
    px[i] = 0xff000000 | (Math.min(255, b * 255) << 16) | (Math.min(255, gr * 255) << 8) | Math.min(255, r * 255);
  }
  cx.putImageData(img, 0, 0);
}
function frame(): void {
  if (down) use();
  if (!paused) { const t = performance.now(); stepSand(g, tick++, (x, y, n) => { booms++; g.carve(x, y, Math.min(24, 5 + n / 4), 100, true); }); ms += (performance.now() - t - ms) * 0.05; }
  draw(); let aw = 0; for (const a of g.awake) aw += a;
  info.textContent = `tick ${tick}  step ${ms.toFixed(2)} ms  awake ${aw}  booms ${booms}  brush ${size}  tool ${tool}  hash ${g.hash().toString(16)}`;
  requestAnimationFrame(frame);
}
demo(); frame();
