import { describe, expect, it } from 'vitest';
import { WORLD_H as H, WORLD_W as W } from '../src/core/constants';
import { M, MAT_COUNT } from '../src/core/materials';
import { Rng } from '../src/core/rng';
import { Grid } from '../src/sim/grid';
import { stepSand } from '../src/sim/sand';

const noBoom = (): void => {};
const empty = (): Grid => Grid.fromLevel(new Uint8Array(W * H), new Uint8Array(W * H));
function box(g: Grid, x0: number, y0: number, x1: number, y1: number, m: number, aux?: number): void {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g.set(x, y, m, aux);
}
/** open-topped container; interior is [x0,x1)×[y0,y1) */
function tub(g: Grid, x0: number, y0: number, x1: number, y1: number, m: number = M.BEDROCK): void {
  box(g, x0 - 3, y0, x0, y1 + 3, m); box(g, x1, y0, x1 + 3, y1 + 3, m); box(g, x0, y1, x1, y1 + 3, m);
}
function run(g: Grid, n: number, t0 = 0, boom: (x: number, y: number, n: number) => void = noBoom): void {
  for (let t = t0; t < t0 + n; t++) stepSand(g, t, boom);
}
function counts(g: Grid): number[] { const c = new Array<number>(MAT_COUNT).fill(0); for (const m of g.mat) c[m]++; return c; }
const awakeN = (g: Grid): number => g.awake.reduce((a, b) => a + b, 0);
/** ticks until nothing is awake (or max) */
function settle(g: Grid, max: number): number { let t = 0; while (t < max && awakeN(g) > 0) stepSand(g, t++, noBoom); return t; }
function meanY(g: Grid, m: number): number { let s = 0, n = 0; for (let i = 0; i < W * H; i++) if (g.mat[i] === m) { s += i >> 10; n++; } return s / n; }
/** busy world with every material */
function messy(seed: number): Grid {
  const r = new Rng(seed), mat = new Uint8Array(W * H), aux = new Uint8Array(W * H);
  mat.fill(M.STONE, W * 500);
  for (let k = 0; k < 90; k++) {
    const m = r.int(1, 25), x = r.int(0, W - 60), y = r.int(100, 480), w = r.int(6, 50), h = r.int(3, 24);
    for (let j = y; j < y + h; j++) mat.fill(m, j * W + x, j * W + x + w);
  }
  return Grid.fromLevel(mat, aux);
}

describe('sand: motion', () => {
  it('conserves mass of inert powders and liquids', () => {
    const g = empty(); tub(g, 100, 200, 220, 300);
    box(g, 110, 100, 160, 140, M.SAND); box(g, 160, 120, 210, 150, M.WATER); box(g, 130, 60, 150, 80, M.GRAIN); box(g, 160, 60, 200, 80, M.OIL);
    const a = counts(g); run(g, 900); expect(counts(g)).toEqual(a);
  });
  it('water settles flat and sleeps', () => {
    const g = empty(); tub(g, 100, 200, 260, 300); box(g, 100, 210, 140, 270, M.WATER);
    expect(settle(g, 3000)).toBeLessThan(3000);
    const top: number[] = [];
    for (let x = 100; x < 260; x++) { let y = 200; while (g.get(x, y) !== M.WATER && y < 300) y++; top.push(y); }
    expect(Math.max(...top) - Math.min(...top)).toBeLessThanOrEqual(1);
    const h = g.hash(); run(g, 50); expect(g.hash()).toBe(h);
  });
  it('sand piles, sleeps, and wakes when dug', () => {
    const g = empty(); box(g, 0, 300, W, 304, M.BEDROCK); box(g, 500, 200, 520, 260, M.SAND);
    expect(settle(g, 2000)).toBeLessThan(2000);
    let lo = W, hi = 0; for (let x = 0; x < W; x++) if (g.get(x, 299) === M.SAND) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
    expect(hi - lo).toBeGreaterThan(40);
    expect(Math.abs((lo + hi) / 2 - 509.5)).toBeLessThan(6); // no directional bias
    g.carve(510, 298, 5, 100, false); expect(awakeN(g)).toBeGreaterThan(0);
  });
  it('layers by density: oil over water over sand', () => {
    const g = empty(); tub(g, 100, 200, 160, 260);
    box(g, 100, 245, 160, 260, M.OIL); box(g, 100, 230, 160, 245, M.WATER); box(g, 100, 215, 160, 230, M.SAND);
    expect(settle(g, 4000)).toBeLessThan(4000);
    expect(meanY(g, M.OIL)).toBeLessThan(meanY(g, M.WATER)); expect(meanY(g, M.WATER)).toBeLessThan(meanY(g, M.SAND));
    for (let y = 201; y < 260; y++) for (let x = 100; x < 160; x++) if (g.get(x, y) === M.OIL) expect(g.get(x, y - 1)).not.toBe(M.WATER);
  });
  it('trapped toxic gas and calm lava sleep', () => {
    const g = empty(); box(g, 100, 100, 160, 160, M.BEDROCK); box(g, 105, 105, 155, 155, M.AIR); box(g, 110, 140, 150, 150, M.GAS);
    tub(g, 300, 200, 360, 240); box(g, 300, 210, 330, 230, M.LAVA);
    expect(settle(g, 6000)).toBeLessThan(6000);
    expect(counts(g)[M.GAS]).toBeGreaterThan(200); expect(counts(g)[M.LAVA]).toBe(600);
  });
  it('a uniform soup of liquids settles', () => {
    const g = empty(); tub(g, 100, 200, 300, 300); const r = new Rng(5);
    for (let y = 210; y < 300; y++) for (let x = 100; x < 300; x++) g.set(x, y, r.pick([M.WATER, M.OIL, M.ICHOR, M.SAND, M.ASH, 0]));
    expect(settle(g, 8000)).toBeLessThan(8000);
  });
});

describe('sand: reactions', () => {
  it('fire burns wood away and goes out', () => {
    const g = empty(); box(g, 200, 200, 230, 210, M.WOOD); g.ignite(200, 205, 3);
    expect(settle(g, 6000)).toBeLessThan(6000);
    const c = counts(g); expect(c[M.WOOD]).toBeLessThan(60); expect(c[M.FIRE]).toBe(0); expect(c[M.ASH]).toBeGreaterThan(0);
  });
  it('water douses fire', () => {
    const g = empty(); tub(g, 200, 200, 230, 230); box(g, 200, 226, 230, 230, M.WOOD); box(g, 200, 224, 230, 226, M.FIRE, 200);
    box(g, 200, 205, 230, 220, M.WATER); run(g, 240); expect(counts(g)[M.WOOD]).toBeGreaterThan(80); expect(counts(g)[M.WATER]).toBeGreaterThan(150);
  });
  it('lava + water makes stone and steam; lava melts ice and lights wood', () => {
    const g = empty(); tub(g, 200, 200, 230, 230); box(g, 200, 220, 230, 230, M.LAVA); box(g, 200, 205, 230, 212, M.WATER);
    let steam = 0; for (let t = 0; t < 200; t++) { stepSand(g, t, noBoom); steam = Math.max(steam, counts(g)[M.STEAM]); }
    expect(counts(g)[M.STONE]).toBeGreaterThan(20); expect(steam).toBeGreaterThan(10);
    const k = empty(); tub(k, 200, 200, 230, 230); box(k, 200, 220, 230, 230, M.LAVA); box(k, 200, 217, 210, 220, M.ICE); box(k, 220, 217, 230, 220, M.WOOD);
    run(k, 600); expect(counts(k)[M.ICE]).toBeLessThan(30); expect(counts(k)[M.WOOD]).toBeLessThan(10);
  });
  it('acid eats stone, is consumed, spares glass and bedrock', () => {
    const g = empty(); tub(g, 200, 200, 230, 230, M.GLASS); box(g, 200, 222, 230, 230, M.STONE); box(g, 200, 215, 230, 222, M.ACID);
    const gl = counts(g)[M.GLASS]; expect(settle(g, 20000)).toBeLessThan(20000);
    const c = counts(g); expect(c[M.GLASS]).toBe(gl); expect(c[M.STONE]).toBeLessThan(200); expect(c[M.ACID]).toBeLessThan(210);
  });
  it('gunpowder chains in batches; gas goes off too', () => {
    const g = empty(); tub(g, 200, 200, 260, 230); box(g, 200, 210, 260, 230, M.GUNPOWDER); run(g, 60);
    g.ignite(230, 211, 3); let total = 0, worst = 0, ticks = 0;
    for (let t = 0; t < 200; t++) { let k = 0; stepSand(g, t, (_x, _y, n) => { k++; total += n; }); worst = Math.max(worst, k); if (k) ticks++; }
    expect(counts(g)[M.GUNPOWDER]).toBeLessThan(40); expect(total).toBeGreaterThan(700); expect(worst).toBeLessThanOrEqual(3); expect(ticks).toBeGreaterThan(4);
    const b = empty(); box(b, 300, 300, 340, 330, M.GAS); b.ignite(320, 315, 3); let n = 0; run(b, 60, 0, (_x, _y, k) => { n += k; }); expect(n).toBeGreaterThan(30);
  });
  it('charge floods conductors, terminates and sparks gunpowder', () => {
    const g = empty(); tub(g, 100, 200, 200, 230); box(g, 100, 210, 200, 230, M.WATER); settle(g, 2000);
    const n = g.zap(110, 212, 3, 500); expect(n).toBe(500); expect(g.zap(400, 50, 5, 100)).toBe(0);
    expect(settle(g, 2000)).toBeLessThan(200); expect(g.getAux(110, 220)).toBe(0);
    box(g, 300, 200, 360, 202, M.METAL); box(g, 340, 198, 360, 200, M.GUNPOWDER); box(g, 300, 202, 361, 203, M.BEDROCK);
    g.zap(302, 201, 2, 400); run(g, 60); expect(counts(g)[M.GUNPOWDER]).toBeLessThan(20);
  });
});

describe('sand: grid api', () => {
  it('bounds, rects, rays and los', () => {
    const g = empty(); box(g, 100, 100, 110, 110, M.STONE);
    expect(g.get(-1, 5)).toBe(M.BEDROCK); g.set(-1, 5, M.SAND); g.set(W, 0, M.SAND); expect(counts(g)[M.SAND]).toBe(0);
    expect(g.rectSolid(90, 90, 100, 100)).toBe(false); expect(g.rectSolid(90, 90, 100.5, 100.5)).toBe(true); expect(g.rectSolid(-1, 0, 2, 2)).toBe(true);
    const h = g.raycast(90.5, 105.5, 1, 0, 50); expect(h.hit).toBe(true); expect(h.t).toBeCloseTo(9.5); expect([h.nx, h.ny, h.mat]).toEqual([-1, 0, M.STONE]);
    expect(g.raycast(90.5, 105.5, 1, 0, 9)).toMatchObject({ hit: false, t: 9 });
    const d = g.raycast(105.5, 90, 0, 3, 50); expect(d.t).toBeCloseTo(10); expect(d.ny).toBe(-1);
    expect(g.raycast(5, 5, -1, -1, 99)).toMatchObject({ hit: true, mat: M.BEDROCK });
    expect(g.los(90, 105, 120, 105)).toBe(false); expect(g.los(90, 95, 120, 95)).toBe(true);
    box(g, 95, 80, 115, 98, M.SMOKE); expect(g.los(90, 95, 120, 95)).toBe(false);
  });
  it('carve respects power, leaves rubble, cracks, spares bedrock and grain', () => {
    const g = empty(); box(g, 0, 300, W, 400, M.STONE); box(g, 480, 300, 490, 400, M.BEDROCK); box(g, 500, 330, 505, 335, M.GRAIN);
    expect(g.carve(500, 340, 12, 30, false).n).toBe(0);
    const r = g.carve(500, 340, 20, 255, false); expect(r.mat).toBe(M.STONE); expect(r.n).toBeGreaterThan(700);
    const c = counts(g), f = (c[M.SAND] + c[M.ASH]) / r.n; expect(f).toBeGreaterThan(0.25); expect(f).toBeLessThan(0.36);
    expect(c[M.BEDROCK]).toBe(1000); expect(c[M.GRAIN]).toBe(25);
    let hits = 0; while (g.get(200, 350) === M.STONE && hits < 50) { g.carve(200.5, 350.5, 4, 70, false); hits++; } expect(hits).toBeGreaterThan(1); expect(hits).toBeLessThan(10);
  });
  it('fill, take, freeze, sample', () => {
    const g = empty(); const n = g.fill(300, 300, 8, M.WATER, 1); expect(n).toBeGreaterThan(180); expect(g.take(300, 300, 8, M.WATER, 50)).toBe(50);
    expect(g.freeze(300, 300, 9)).toBe(n - 50); const out = new Uint16Array(MAT_COUNT); g.sample(290, 290, 310, 310, out);
    expect(out[M.ICE]).toBe(n - 50); expect(out.reduce((a, b) => a + b, 0)).toBe(400);
  });
});

describe('sand: snapshots & determinism', () => {
  it('save shares unchanged chunks; load restores exactly and touches only what differs', () => {
    const g = messy(3); run(g, 1200); for (let t = 0; t < 20000 && awakeN(g) > 0; t++) stepSand(g, t, noBoom);
    const a = g.save(), h = g.hash(), b = g.save(); expect(b.mat.every((m, i) => m === a.mat[i])).toBe(true);
    g.set(40, 40, M.STONE); const c = g.save();
    expect(c.mat.filter((m, i) => m !== a.mat[i]).length).toBe(1); expect(c.mat[33]).not.toBe(a.mat[33]);
    const v = g.chunkVer.slice(); g.load(a); expect(g.hash()).toBe(h); expect(g.get(40, 40)).toBe(0);
    expect(g.chunkVer.reduce((n, x, i) => n + (x !== v[i] ? 1 : 0), 0)).toBe(1);
    g.set(40, 40, M.METAL, 0); const s = g.save(); g.set(40, 40, M.METAL, 9); expect(g.save().aux[33]).not.toBe(s.aux[33]); // aux-only change
  });
  it('same input, same hash; and replay after load matches', () => {
    const boom = (g: Grid) => (x: number, y: number, n: number): void => { g.carve(x, y, 4 + n / 8, 120, true); };
    const a = messy(11), b = messy(11); run(a, 300, 0, boom(a)); run(b, 300, 0, boom(b)); expect(a.hash()).toBe(b.hash());
    const s = a.save(); run(a, 300, 300, boom(a)); const h = a.hash();
    run(b, 300, 300, boom(b)); expect(b.hash()).toBe(h);
    const before = a.save(); a.load(s); run(a, 300, 300, boom(a)); expect(a.hash()).toBe(h);
    expect(Buffer.compare(Buffer.from(before.mat[400]), Buffer.from(a.save().mat[400]))).toBe(0);
    const c = messy(99); run(c, 7); c.load(s); run(c, 300, 300, boom(c)); expect(c.hash()).toBe(h); // a peer with another history
  });
});
