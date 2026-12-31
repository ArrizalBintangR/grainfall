/** Art direction as a contract: figures are filled closed cubic paths, one connected solid shape, never mirror-symmetric. */
import { describe, expect, it } from 'vitest';
import { WORLD_H, WORLD_W } from '../src/core/constants';
import { M } from '../src/core/materials';
import type { EnemyEnt, IBatch, PlayerEnt } from '../src/core/types';
import { ENEMIES } from '../src/data/enemies';
import { computeStats } from '../src/data/progression';
import { Grid } from '../src/sim/grid';
import type { Env } from '../src/view/rigs/common';
import { RIGS } from '../src/view/rigs/enemies';
import '../src/view/rigs/bosses';
import { drawDummy, drawMerchant } from '../src/view/rigs/folk';
import { PlayerRig } from '../src/view/rigs/player';
import { Pen } from '../src/view/util';

const mat = new Uint8Array(WORLD_W * WORLD_H); for (let y = 400; y < WORLD_H; y++) mat.fill(M.DIRT, y * WORLD_W, (y + 1) * WORLD_W);
const grid = Grid.fromLevel(mat, new Uint8Array(WORLD_W * WORLD_H)), FLOOR = 400;
class Rec implements IBatch {
  paths: { k: number[]; a: number }[] = []; banned: string[] = []; sprites = new Set<string>();
  sprite(id: string): void { this.sprites.add(id); } capsule(): void { this.banned.push('capsule'); } circle(): void { this.banned.push('circle'); } box(): void { this.banned.push('box'); } tri(): void { this.banned.push('tri'); } glow(): void {} line(): void {}
  path(k: ArrayLike<number>, o: { alpha?: number }, n = k.length): void { this.paths.push({ k: Array.from(k).slice(0, n), a: o.alpha ?? 1 }); }
}
const env = (b: IBatch, t: number, dt = 1 / 60): Env => ({ b, pen: new Pen(), g: grid, s: { tick: Math.round(t * 60), players: [], enemies: [] } as never, dt, t, a: 1, parts: { spawn() {}, burst() {} } as never, wind: 0.1, rewind: false, light() {} });
const st = (): EnemyEnt['st'] => ({ burn: 0, wet: 0, oiled: 0, shock: 0, frozen: 0, slow: 0, acid: 0 });
const HELD = /^(wp_|pj_(flask|bomb|gear)|blade|bolt|lens|horn|drill|bomb|pyre|tide|void|gear$|barrel_powder|sentinel_shield)/; // things carried, not bodies

/** solid-black raster at `res` units per pixel */
function raster(p: Rec['paths'], res: number): { w: number; h: number; m: Uint8Array } {
  const polys = p.map(({ k }) => { const q = [k[0], k[1]]; for (let i = 2; i + 5 < k.length; i += 6) { const x = q[q.length - 2], y = q[q.length - 1]; for (let j = 1; j <= 6; j++) { const t = j / 6, u = 1 - t; q.push(u * u * u * x + 3 * u * u * t * k[i] + 3 * u * t * t * k[i + 2] + t * t * t * k[i + 4], u * u * u * y + 3 * u * u * t * k[i + 1] + 3 * u * t * t * k[i + 3] + t * t * t * k[i + 5]); } } return q; });
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const q of polys) for (let i = 0; i < q.length; i += 2) { x0 = Math.min(x0, q[i]); x1 = Math.max(x1, q[i]); y0 = Math.min(y0, q[i + 1]); y1 = Math.max(y1, q[i + 1]); }
  const w = Math.ceil((x1 - x0) / res) + 2, h = Math.ceil((y1 - y0) / res) + 2, m = new Uint8Array(w * h), wn = new Int16Array(w + 1);
  for (const q of polys) for (let r = 0; r < h; r++) { const y = y0 + (r - 0.5) * res; let hit = false; wn.fill(0); for (let i = 0; i < q.length; i += 2) { const j = (i + 2) % q.length, a = q[i + 1], b = q[j + 1]; if ((a <= y) === (b <= y)) continue; const x = q[i] + (y - a) / (b - a) * (q[j] - q[i]); wn[Math.max(0, Math.min(w, Math.ceil((x - x0) / res + 0.5)))] += a <= y ? 1 : -1; hit = true; } if (hit) for (let c = 0, s = 0; c < w; c++) { s += wn[c]; if (s) m[r * w + c] = 1; } }
  return { w, h, m };
}
/** share of the figure that belongs to its largest connected piece (8-neighbour) */
function solid({ w, h, m }: ReturnType<typeof raster>): number {
  const s = m.slice(); let best = 0, all = 0; for (let i = 0; i < s.length; i++) if (s[i]) { const q = [i]; s[i] = 0; let n = 0; while (q.length) { const c = q.pop()!; n++; const x = c % w, y = (c / w) | 0; for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && s[Y * w + X]) { s[Y * w + X] = 0; q.push(Y * w + X); } } } all += n; best = Math.max(best, n); } return best / all;
}
/** best overlap with its own mirror image over every axis */
function mirror({ w, h, m }: ReturnType<typeof raster>): number {
  let best = 0; for (let ax = Math.floor(w * 0.6); ax < w * 1.4; ax++) { let i = 0, u = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = ax - x, a = m[y * w + x], b = X >= 0 && X < w ? m[y * w + X] : 0; if (a & b) i++; if (a | b) u++; } best = Math.max(best, i / u); } return best;
}
function check(name: string, r: Rec, o: { solid?: number } = {}): void {
  expect(r.banned, name).toEqual([]); expect(r.paths.length, name).toBeGreaterThan(8); for (const s of r.sprites) expect(s, name).toMatch(HELD);
  const bad = r.paths.filter(({ k }) => k.length % 6 !== 2 || !k.every(Number.isFinite) || Math.hypot(k[0] - k[k.length - 2], k[1] - k[k.length - 1]) > 1e-6); expect(bad.length, name + ': open or broken paths').toBe(0);
  const P = r.paths.filter((p) => p.a > 0.3), R = raster(P, 0.33); expect(solid(R), name + ' in one piece').toBeGreaterThan(o.solid ?? 0.985); expect(mirror(raster(P, Math.max(0.5, R.w * 0.33 / 90))), name + ' asymmetry').toBeLessThan(0.9);
}
function foe(type: string, state: string, face: 1 | -1): EnemyEnt {
  const d = ENEMIES[type], y = FLOOR - d.h / 2 - (d.boss || ['eel', 'moth', 'cinder'].includes(type) ? 80 : 0), e = { id: 3, type, x: 500, y, px: 500, py: y, vx: 0, vy: 0, w: d.w, h: d.h, face, ground: true, wall: 0, liquid: 0, drop: 0, hp: d.hp * 0.7, maxHp: d.hp, state, stT: 20, flash: 0, invuln: 0, aim: face > 0 ? 0 : Math.PI, atkCd: 0, elite: 0, boss: !!d.boss, st: st(), target: 0, alert: 1, bb: { awake: 1, wT: 30, nx: 0, ny: -1 }, seg: null } as unknown as EnemyEnt;
  if (type === 'boss_worm') { e.seg = []; for (let i = 0; i < 14; i++) e.seg.push(e.x - 13 * (i + 1), e.y + Math.sin(i) * 3); } return e;
}
describe('figures', { timeout: 30000 }, () => {
  for (const type of Object.keys(RIGS)) it(`${type}: closed cubic paths, one piece, asymmetric`, () => {
    for (const face of [1, -1] as const) for (const state of ['idle', 'windup', 'attack']) { const e = foe(type, state, face), rig = new RIGS[type](4.1); let r = new Rec(); for (let i = 0; i < 40; i++) { r = new Rec(); const v = env(r, i / 60); rig.update(v, e, e.x, e.y); rig.draw(v, e, e.x, e.y); } check(`${type}/${state}/${face}`, r, { solid: type === 'cinder' ? 0.7 : undefined }); } // cinder: orbiting rocks are meant to float
  });
  it('player: every state, tier and both divers', () => {
    const S = ['idle', 'run', 'jump', 'fall', 'wallslide', 'dash', 'hurt', 'rewind', 'swim', 'dead']; let n = 0;
    for (const state of S) for (const idx of [0, 1]) { const tier = n++ % 7, it2 = (f: string) => ({ id: f + Math.max(1, tier), up: 0 }), loadout = { weapon: it2(['blade', 'bolt', 'horn'][n % 3]), tool: it2('bomb'), armor: tier ? it2('coat') : undefined, lamp: undefined, hourglass: undefined } as PlayerEnt['loadout'], ground = ['idle', 'run', 'hurt', 'dead'].includes(state);
      const p = { id: 1, idx, x: 500, y: FLOOR - 9 - (ground ? 0 : 40), vx: 0, vy: 0, w: 8, h: 18, face: idx ? -1 : 1, ground, wall: 0, state, stT: 0, aim: idx ? 2.9 : 0.2, hp: 60, invuln: 0, flash: 0, atkT: 99, combo: 0, toolCd: 0, dashAng: 0, loadout, blessings: [], stats: computeStats(loadout, 1, []), st: st() } as unknown as PlayerEnt, rig = new PlayerRig(); let r = new Rec();
      for (let i = 0; i < 60; i++) { r = new Rec(); if (state === 'run') p.x += idx ? -1.4 : 1.4; rig.draw(env(r, i / 60), p, p.x, p.y, { idx }); } check(`player/${state}/${idx}`, r); }
  });
  it('hub folk', () => { let r = new Rec(); drawMerchant(env(r, 1), 500, 300, true); check('merchant', r); r = new Rec(); drawDummy(env(r, 1), 500, 300, 0, 1, 0); check('dummy', r); });
});
