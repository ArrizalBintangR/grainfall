/** Renderer playground. Query: biome, q(0-2), x,y, scene=cave|swatch|gen, floor, rewind, hurt, low, wet, crt, shock, slow, n(stress instances), rot, zoom, still, nofloat, bare */
import { CHUNK, CHUNKS_X, CHUNKS_Y, WORLD_H, WORLD_W } from '../src/core/constants';
import { M, MATS } from '../src/core/materials';
import type { BiomeId, LevelInfo, PostParams } from '../src/core/types';
import { createRenderer } from '../src/render/renderer';
import type { SpriteDef } from '../src/render/atlas';
import type { Grid } from '../src/sim/grid';

const Q = new URLSearchParams(location.search), num = (k: string, d: number): number => (Q.has(k) ? +Q.get(k)! : d);
const biome = (Q.get('biome') ?? 'amber') as BiomeId, scene = Q.get('scene') ?? 'cave';
const mat = new Uint8Array(WORLD_W * WORLD_H), aux = new Uint8Array(WORLD_W * WORLD_H), chunkVer = new Uint32Array(CHUNKS_X * CHUNKS_Y).fill(1);
let grid = { mat, aux, chunkVer } as unknown as Grid;
let info: LevelInfo = { biome, floor: 1, name: 'dev', boss: null, spawn: { x: 512, y: 380 }, exit: { x: 0, y: 0 }, rooms: [], lights: [], decor: [] };
const put = (x: number, y: number, m: number, a = (Math.random() * 255) | 0): void => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return; mat[y * WORLD_W + x] = m; aux[y * WORLD_W + x] = MATS[m]!.phase === 'powder' ? a : 0; };
const rect = (x: number, y: number, w: number, h: number, m: number): void => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, m); };
const rn = (x: number, y: number): number => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const vn = (x: number, y: number): number => { const a = Math.floor(x), b = Math.floor(y); let f = x - a, g = y - b; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); return (rn(a, b) * (1 - f) + rn(a + 1, b) * f) * (1 - g) + (rn(a, b + 1) * (1 - f) + rn(a + 1, b + 1) * f) * g; };
function cave(): void {
  const main = biome === 'amber' ? M.DIRT : biome === 'hub' ? M.STONE : M.BRICK, alt = biome === 'kiln' ? M.COAL : biome === 'amber' ? M.STONE : M.STONE;
  for (let y = 0; y < WORLD_H; y++) for (let x = 0; x < WORLD_W; x++) {
    const n = vn(x / 60, y / 38) * 0.6 + vn(x / 23 + 9, y / 17) * 0.3 + vn(x / 7, y / 7) * 0.1;
    if (n > 0.47) put(x, y, vn(x / 40 + 50, y / 30) > 0.62 ? alt : main);
  }
  // a designed room in the middle
  rect(360, 262, 310, 150, M.AIR);
  for (let x = 360; x < 670; x++) { const h = 404 - 10 * vn(x / 22, 1) - 4 * vn(x / 6, 3); for (let y = h | 0; y < 416; y++) put(x, y, main); const t = 262 + 14 * vn(x / 18, 7) + 5 * vn(x / 5, 4); for (let y = 256; y < t; y++) put(x, y, main); }
  rect(470, 340, 46, 5, M.PLANK); rect(566, 330, 60, 8, M.WOOD); rect(596, 338, 6, 62, M.WOOD);
  rect(420, 300, 26, 40, M.METAL); rect(360, 330, 34, 80, M.BRICK); rect(640, 280, 30, 60, M.CRYSTAL); rect(520, 262, 24, 30, M.GLASS);
  for (let i = 0; i < 26; i++) for (let j = 0; j < i; j++) put(530 + j - i / 2 + 6, 370 + i, M.SAND);
  for (let i = 0; i < 9; i++) for (let j = 0; j < i * 2; j++) put(490 + j - i, 386 + i, M.GRAIN);
  rect(394, 392, 60, 4, M.AIR); rect(394, 396, 60, 34, M.AIR); rect(394, 398, 60, 32, biome === 'kiln' ? M.LAVA : biome === 'amber' ? M.OIL : M.WATER);
  rect(606, 385, 44, 44, M.AIR); rect(606, 392, 44, 30, biome === 'kiln' ? M.LAVA : biome === 'amber' ? M.ACID : M.WATER);
  for (let x = 360; x < 470; x++) for (let k = 0; k < 3; k++) { let y = 398; while (y > 340 && mat[y * WORLD_W + x] === 0) y++; }
  for (let y = 256; y < 420; y++) for (let x = 360; x < 420; x++) if (mat[y * WORLD_W + x] === M.BRICK && mat[(y - 2) * WORLD_W + x] === 0) put(x, y, M.MOSS);
}
function swatch(): void {
  rect(0, 0, WORLD_W, WORLD_H, M.AIR);
  let k = 0; for (const m of MATS) { if (m.id === 0) continue; const i = k % 7, j = (k / 7) | 0; k++; const X = 325 + i * 54, Y = 222 + j * 52; if (m.phase === 'gas' || m.phase === 'fire') { for (let q = 0; q < 700; q++) put(X + 4 + Math.random() * 30, Y + 6 + Math.random() * 30, m.id); } else { rect(X, Y, 42, 38, m.id); } }
}
if (scene === 'gen') {
  const mod = await import('../src/sim/gen/index'); const g = await import('../src/sim/grid');
  const lv: { info: LevelInfo; mat: Uint8Array; aux: Uint8Array } = Q.has('hub') ? (mod as any).generateHub(num('seed', 7)) : (mod as any).generateLevel(num('seed', 7), num('floor', 1), 0);
  info = lv.info; grid = g.Grid.fromLevel(lv.mat, lv.aux);
} else if (scene === 'swatch') swatch(); else cave();

if (Q.has('sim')) { // run the real sand automaton: burning wood, steam over lava, live current
  const g = await import('../src/sim/grid'), sd = await import('../src/sim/sand');
  if (scene !== 'gen') grid = g.Grid.fromLevel(mat, aux);
  let tick = 0; const step = (n: number): void => { for (let i = 0; i < n; i++) sd.stepSand(grid, tick++, () => {}); };
  if (scene === 'cave') { grid.ignite(580, 328, 6); grid.ignite(598, 360, 5); grid.fill(630, 300, 10, M.GAS, 0.6); grid.fill(420, 380, 9, M.STEAM, 0.8); grid.fill(505, 300, 8, M.WATER, 1); grid.fill(560, 290, 9, M.ICHOR, 1); }
  step(num('sim', 50)); if (scene === 'cave') grid.zap(620, 395, 6, 900);
  (window as any).__step = () => step(1);
}
const sprites: SpriteDef[] = [
  { id: 'lamp', w: 12, h: 16, paint(c, w) { c.fillStyle = '#b08a4a'; c.fillRect(3, 1, 6, 2); c.fillRect(2, 12, 8, 3); c.fillStyle = '#ffd890'; c.beginPath(); c.ellipse(w / 2, 7.5, 3.6, 4.5, 0, 0, 7); c.fill(); }, glow(c, w) { c.fillStyle = '#ffb45a'; c.beginPath(); c.ellipse(w / 2, 7.5, 3.4, 4.2, 0, 0, 7); c.fill(); } },
  { id: 'skull', w: 20, h: 20, paint(c) { c.fillStyle = '#d8ccb4'; c.beginPath(); c.arc(10, 9, 8, 0, 7); c.fill(); c.fillRect(6, 14, 8, 5); c.fillStyle = '#1a1420'; c.beginPath(); c.arc(7, 9, 2.4, 0, 7); c.arc(13, 9, 2.4, 0, 7); c.fill(); } },
  { id: 'crate', w: 18, h: 18, paint(c) { c.fillStyle = '#7a5232'; c.fillRect(0, 0, 18, 18); c.fillStyle = '#5a3a22'; for (let i = 0; i < 4; i++) c.fillRect(0, 4 + i * 4, 18, 0.7); c.fillStyle = '#8f9aa0'; c.fillRect(0, 0, 18, 2.5); c.fillRect(0, 15.5, 18, 2.5); } },
];
const canvas = document.getElementById('game') as HTMLCanvasElement, S = document.getElementById('s')!;
const tInit = performance.now();
const r = createRenderer(canvas, sprites);
const gl = canvas.getContext('webgl2')!;
const prof = new Map<string, number>(); let curP: WebGLProgram | null = null; const names = new Map<WebGLProgram, string>();
if (Q.has('prof')) {
  for (const o of [(r as any).p, (r as any).par]) for (const k of Object.keys(o)) names.set(o[k].p, k);
  const px = new Uint8Array(4), up0 = gl.useProgram.bind(gl); gl.useProgram = (p) => { curP = p; up0(p); };
  for (const fn of ['drawArrays', 'drawArraysInstanced'] as const) { const f0 = (gl[fn] as any).bind(gl); (gl as any)[fn] = (...a: unknown[]) => { const t = performance.now(); f0(...a); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER)) { const ty = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE); if (ty === gl.UNSIGNED_BYTE) gl.readPixels(0, 0, 1, 1, gl.RGBA, ty, px); else gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4)); } const k = names.get(curP!) ?? '?'; prof.set(k, (prof.get(k) ?? 0) + performance.now() - t); }; }
  (window as any).__prof = () => [...prof].map(([k, v]) => `${k}:${(v / frame).toFixed(1)}`).join(' ');
}
r.setQuality(num('q', 1) as 0 | 1 | 2);
const fit = (): void => r.resize(innerWidth, innerHeight, devicePixelRatio); fit(); addEventListener('resize', fit);
r.setLevel(info); (window as any).__r = r; (window as any).__gl = gl;
const asp = innerWidth / innerHeight, area = 384 * 216;
const vw = asp >= 1 ? 216 * asp : Math.sqrt(area * asp), vh = vw / asp;
const defX = scene === 'gen' ? info.spawn.x : 512, defY = scene === 'gen' ? info.spawn.y - 20 : 332;
let mx = 0, my = 0, frame = 0, tPrev = performance.now(); addEventListener('mousemove', (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; });
const N = num('n', 0), ms: number[] = [];
function churn(): void { // flicker fire/smoke so gases look alive
  if (scene === 'gen' || Q.has('still')) return;
  for (let i = 0; i < 3; i++) { const cx = (Math.random() * 6) | 0; void cx; }
  const X = 574, Y = 329;
  for (let y = Y - 46; y < Y; y++) for (let x = X - 10; x < X + 50; x++) { const i = y * WORLD_W + x; const m = mat[i]!; if (m === M.FIRE || m === M.SMOKE) { mat[i] = 0; } }
  for (let k = 0; k < 90; k++) { const h = Math.random() ** 2 * 13; put(X + Math.random() * 34, Y - h, M.FIRE); }
  for (let k = 0; k < 150; k++) { const h = 12 + Math.random() * 32; put(X + 8 + Math.random() * 18 + (h - 12) * 0.4, Y - h, M.SMOKE); }
  for (let cy = 8; cy < 12; cy++) for (let cx = 16; cx < 21; cx++) chunkVer[cy * CHUNKS_X + cx]!++;
}
function frameFn(): void {
  const now = performance.now(), dt = now - tPrev; tPrev = now; frame++; const t = Q.has('still') ? 3 : now / 1000;
  if (Q.has('sim')) (window as any).__step(); else if (scene === 'cave' && frame % 3 === 1) churn();
  const cx = num('x', defX) + mx * 120, cy = num('y', defY) + my * 80, b = r.batch;
  r.begin({ x: cx, y: cy, w: vw, h: vh, rot: num('rot', 0), zoom: num('zoom', 1) });
  if (!Q.has('bare')) {
    const px = cx - 4 + Math.sin(t * 0.7) * 26, py = cy + (scene === 'gen' ? 14 : 42);
    // a cloaked stand-in
    b.tri(px - 5, py - 8, px + 5, py - 8, px - 11, py + 9, { color: 0x3b4a7a }); b.tri(px + 5, py - 8, px + 6, py + 9, px - 11, py + 9, { color: 0x34416e });
    b.capsule(px - 2, py + 3, 1.7, px - 3, py + 11, 1.3, { color: 0x2a2436 }); b.capsule(px + 2, py + 3, 1.7, px + 4, py + 11, 1.3, { color: 0x2a2436 });
    b.capsule(px, py - 6, 3.6, px, py + 3, 3, { color: 0x4a5a8c }); b.capsule(px + 1, py - 4, 1.5, px + 10, py - 2, 1.2, { color: 0x4a5a8c, layer: 6 }); b.box(px + 15, py - 3, 13, 2.4, -0.1, 0.6, { color: 0xaab4bc, metal: 1, layer: 6 });
    b.sprite('lamp', px, py - 14, { glow: 1.2, layer: 7 }); r.light({ x: px, y: py - 14, r: 165, color: 0xffb45a, i: 1.7, shadow: true, z: 16 });
    b.sprite('crate', cx + 36, cy + 44, {}); b.sprite('crate', cx - 40, cy + 46, { rot: 0.4 }); b.sprite('skull', cx - 60, cy + 10 + Math.sin(t * 2) * 5, { sx: -1, rot: 0.15 }); b.circle(cx + 70, cy + 20, 11, { color: 0x9c3050 }); b.circle(cx + 74, cy + 18, 3, { color: 0xffe0a0, glow: 1.4, layer: 6 });
    r.light({ x: cx + 74, y: cy + 18, r: 60, color: 0xff5a7a, i: 0.9, shadow: true, z: 10 });
    r.light({ x: cx - 90 + Math.sin(t) * 20, y: cy - 30, r: 90, color: 0x59f0d8, i: 1.1, shadow: true, z: 14 }); b.glow(cx - 90 + Math.sin(t) * 20, cy - 30, 12, 0x59f0d8, 0.8);
    b.line(cx + 10, cy - 30, cx + 80, cy - 44, 1.6, 0x9fe8ff, 1.2);
    r.light({ x: cx + 120, y: cy - 60, r: 150, color: 0xaecbff, i: 1.3, shadow: true, cone: 0.35, ang: 1.9, z: 18 });
  }
  for (const l of info.lights) { r.light({ x: l.x, y: l.y, r: l.r, color: l.color, i: 1, shadow: true, cone: l.cone, ang: l.ang }); }
  for (let i = 0; i < N; i++) b.circle(cx - vw / 2 + rn(i, 1) * vw, cy - vh / 2 + rn(i, 2) * vh, 1.5, { color: 0xd8a040, layer: (i % 11) });
  for (let i = 0; i < num('l', 0); i++) r.light({ x: cx - vw / 2 + rn(i, 5) * vw, y: cy - vh / 2 + rn(i, 6) * vh, r: 70, color: i % 2 ? 0xff9040 : 0x60c0ff, i: 0.7, shadow: true });
  const post: PostParams = { time: t, rewind: num('rewind', 0), hurt: num('hurt', 0), lowHp: num('low', 0), chroma: num('chroma', 0), flash: 0, flashColor: 0xffffff, desat: 0, biome: scene === 'gen' ? info.biome : biome, bossTint: num('boss', 0), underwater: num('wet', 0), crt: Q.has('crt'), fade: 0, slow: num('slow', 0),
    shocks: Q.has('shock') ? [{ x: cx + 20, y: cy, r: 46, str: 1 }] : [] };
  r.end(grid, post);
  if (Q.has('par')) { // raw parallax layer (upside down buffer, hence the CSS flip)
    const R = r as any, p = R.par[info.biome].use(); p.tex('uN', 0, R.noise); gl.bindVertexArray(R.vaoEmpty); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null); canvas.style.transform = 'scaleY(-1)';
  }
  const e = gl.getError(); if (e) console.error('GL error', e);
  ms.push(dt); if (ms.length > 20) ms.shift();
  S.textContent = Q.has('hud') ? `${(ms.reduce((a, v) => a + v, 0) / ms.length).toFixed(1)}ms cpu ${r.stats.ms.toFixed(1)} draws ${r.stats.draws} lights ${r.stats.lights} chunks ${r.stats.chunks}` : '';
  (window as any).__frame = frame; (window as any).__ft = ms.reduce((a, v) => a + v, 0) / ms.length;
  if (frame === 1) console.log('init+first frame ms', Math.round(performance.now() - tInit));
  requestAnimationFrame(frameFn);
}
requestAnimationFrame(frameFn);
