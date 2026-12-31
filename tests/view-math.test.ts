import { describe, expect, it } from 'vitest';
import * as E from '../src/view/ease';
import { Tween, Timeline, track } from '../src/view/tween';
import { dragChain, fabrik, ik2, ik2Pole } from '../src/view/ik';
import { chain, cloth } from '../src/view/verlet';

describe('ease', () => {
  it('curves start at 0 and end at 1', () => {
    for (const k of ['linear', 'quadIn', 'quadOut', 'quadInOut', 'cubicIn', 'cubicOut', 'cubicInOut', 'expoIn', 'expoOut', 'sineInOut', 'backIn', 'backOut', 'elasticIn', 'elasticOut', 'bounceIn', 'bounceOut', 'springOut'] as const) {
      expect(E[k](0), k).toBeCloseTo(0, 5); expect(E[k](1), k).toBeCloseTo(1, 5);
    }
  });
  it('back overshoots', () => { expect(Math.max(...Array.from({ length: 50 }, (_, i) => E.backOut(i / 49)))).toBeGreaterThan(1.05); });
  it('critical spring is framerate independent and does not overshoot', () => {
    const a = new E.Critical(0, 9), b = new E.Critical(0, 9); let peak = 0;
    for (let i = 0; i < 30; i++) a.update(100, 1 / 30);
    for (let i = 0; i < 240; i++) peak = Math.max(peak, b.update(100, 1 / 240));
    expect(a.x).toBeCloseTo(b.x, 4); expect(peak).toBeLessThanOrEqual(100);
  });
  it('underdamped spring is framerate independent, overshoots, settles', () => {
    const a = new E.Spring(0, 1, 3, 0.3), b = new E.Spring(0, 1, 3, 0.3); let peak = 0;
    for (let i = 0; i < 10; i++) a.update(1 / 20);
    for (let i = 0; i < 100; i++) peak = Math.max(peak, b.update(1 / 200));
    expect(a.x).toBeCloseTo(b.x, 4); expect(peak).toBeGreaterThan(1.2);
    for (let i = 0; i < 400; i++) b.update(1 / 60); expect(b.x).toBeCloseTo(1, 3);
  });
});
describe('tween', () => {
  it('runs, delays, yoyos', () => {
    const t = new Tween(0, 10, 1, E.linear, 0.5); t.update(0.5); expect(t.value).toBe(0); t.update(0.5); expect(t.value).toBeCloseTo(5); t.update(1); expect(t.done).toBe(true); expect(t.value).toBe(10);
    const y = new Tween(0, 10, 1, E.linear, 0, true); y.update(1.5); expect(y.value).toBeCloseTo(5); y.update(1); expect(y.value).toBe(0);
  });
  it('timeline sequences and track scrubs', () => {
    const o: number[] = []; const tl = new Timeline().to(0, 1, 1, E.linear, (v) => { o[0] = v; }).to(5, 6, 1, E.linear, (v) => { o[1] = v; });
    tl.update(1.5); expect(o[0]).toBe(1); expect(o[1]).toBeCloseTo(5.5); tl.update(1); expect(tl.done).toBe(true);
    expect(track([[0, 0], [1, 10], [2, 0]], 1.5)).toBe(5); expect(track([[0, 3], [1, 10]], 9)).toBe(10);
  });
});
describe('ik', () => {
  it('two-bone keeps lengths, reaches, clamps, mirrors', () => {
    for (const [x, y] of [[5, 3], [-4, 6], [0, 0.1], [40, 0]]) {
      const r = ik2(0, 0, x, y, 5, 4, 1), m = ik2(0, 0, x, y, 5, 4, -1);
      expect(Math.hypot(r.jx, r.jy)).toBeCloseTo(5, 3); expect(Math.hypot(r.ex - r.jx, r.ey - r.jy)).toBeCloseTo(4, 3);
      const d = Math.hypot(x, y); if (d < 9 && d > 1) { expect(r.ex).toBeCloseTo(x, 3); expect(r.ey).toBeCloseTo(y, 3); expect(Math.hypot(r.jx - m.jx, r.jy - m.jy)).toBeGreaterThan(0.5); }
    }
  });
  it('pole picks the side', () => { expect(ik2Pole(0, 0, 6, 0, 5, 4, 3, -9).jy).toBeLessThan(0); expect(ik2Pole(0, 0, 6, 0, 5, 4, 3, 9).jy).toBeGreaterThan(0); });
  it('fabrik converges and preserves links; dragChain follows', () => {
    const p = [0, 0, 4, 0, 8, 0, 12, 0], l = [4, 4, 4]; expect(fabrik(p, l, 3, 7, 24)).toBeLessThan(0.05);
    for (let i = 0; i < 3; i++) expect(Math.hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1])).toBeCloseTo(4, 3);
    dragChain(p, l, 100, 0); expect(p[0]).toBe(100); expect(Math.hypot(p[6] - 100, p[7])).toBeLessThanOrEqual(12.01);
  });
});
describe('verlet', () => {
  it('chain settles hanging with the right length and pinned anchor', () => {
    const c = chain(6, 3, 10, 10, 1, 0); for (let i = 0; i < 1200; i++) c.step(1 / 60);
    expect(c.x[0]).toBe(10); expect(c.x[5]).toBeCloseTo(10, 0); expect(c.y[5]).toBeGreaterThan(24.5); expect(c.y[5]).toBeLessThan(27);
  });
  it('cloth never explodes when yanked, and collides', () => {
    const c = cloth(3, 5, 2, 2, 0, 0); for (let i = 0; i < 300; i++) { const x = Math.sin(i) * 30; for (let k = 0; k < 3; k++) c.hold(k, x + k * 2, 0); c.step(1 / 60, (_x, y) => y > 6); }
    for (let i = 0; i < 15; i++) { expect(Number.isFinite(c.x[i])).toBe(true); expect(Math.abs(c.x[i])).toBeLessThan(60); }
  });
  it('is stable for huge dt', () => { const c = chain(4, 2, 0, 0); c.step(5); expect(c.y[3]).toBeLessThan(20); });
});
