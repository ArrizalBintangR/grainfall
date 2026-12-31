import { describe, expect, it } from 'vitest';
import { Camera, DEAD_X, type CamTarget } from '../src/view/camera';
const T = (o: Partial<CamTarget> = {}): CamTarget => ({ x: 500, y: 300, vx: 0, vy: 0, ground: true, aim: Math.PI / 2, ...o });
const run = (c: Camera, p: CamTarget, n: number, b: Parameters<Camera['update']>[2] = null, boss: { x: number; y: number } | null = null): void => { for (let i = 0; i < n; i++) c.update(1 / 60, p, b, boss); };
const make = (): Camera => { const c = new Camera(); c.snap(500, 300); run(c, T(), 300); return c; };
describe('camera', () => {
  it('ignores movement inside the dead zone', () => { const c = make(), x = c.x; run(c, T({ x: 500 + DEAD_X - 1 }), 200); expect(Math.abs(c.x - x)).toBeLessThan(0.1); run(c, T({ x: 540 }), 300); expect(c.x - x).toBeCloseTo(40 - DEAD_X, 0); });
  it('looks ahead in the direction of travel', () => { const r = make(), l = make(); run(r, T({ vx: 1.75 }), 200); run(l, T({ vx: -1.75 }), 200); expect(r.x).toBeGreaterThan(520); expect(l.x).toBeLessThan(480); });
  it('follows smoothly without overshoot', () => { const c = make(); let prev = c.x; for (let i = 0; i < 300; i++) { c.update(1 / 60, T({ x: 600 }), null, null); expect(c.x).toBeGreaterThanOrEqual(prev - 1e-6); expect(c.x).toBeLessThanOrEqual(600); prev = c.x; } });
  it('does not bob with a short hop but does after landing higher', () => { const c = make(), y = c.y; run(c, T({ y: 280, ground: false }), 60); expect(Math.abs(c.y - y)).toBeLessThan(0.5); run(c, T({ y: 280 }), 300); expect(y - c.y).toBeCloseTo(20, 0); });
  it('stays inside level bounds and centres a level smaller than the view', () => { const c = make(); run(c, T({ x: 110 }), 300, { x: 100, y: 0, w: 600, h: 600 }); expect(c.x).toBeGreaterThanOrEqual(100 + 192 - 1); run(c, T(), 60, { x: 400, y: 200, w: 200, h: 100 }); expect(c.x).toBe(500); expect(c.y).toBe(250); });
  it('snaps on teleports (rewind, new floor)', () => { const c = make(); c.update(1 / 60, T({ x: 900, y: 500 }), null, null); expect(Math.abs(c.x - 900)).toBeLessThan(5); });
  it('shake decays to nothing and honours shakeK = 0', () => { const c = make(); c.shake(1); c.shakeK = 0; c.update(1 / 60, T(), null, null); expect(c.view.x).toBe(c.x); expect(Math.abs(c.view.rot)).toBe(0); c.shakeK = 1; run(c, T(), 120); expect(c.trauma).toBe(0); expect(Math.abs(c.view.x - c.x)).toBeLessThan(0.01); });
  it('zooms out to frame a boss, and is frame-rate independent', () => { const a = make(), b = make(), boss = { x: 640, y: 300 }; run(a, T(), 120, null, boss); for (let i = 0; i < 60; i++) b.update(1 / 30, T(), null, boss); expect(a.view.zoom).toBeLessThan(0.95); expect(Math.abs(a.x - b.x)).toBeLessThan(2.5); });
});
