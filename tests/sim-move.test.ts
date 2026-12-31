import { describe, expect, it } from 'vitest';
import { JUMP_REACH_X, JUMP_REACH_Y } from '../src/core/constants';
import { M } from '../src/core/materials';
import { Btn } from '../src/core/types';
import { arena, embedded, FLOOR, inp, run } from './sim-util';

const apex = (hold: number): number => { const w = arena(), y0 = w.s.players[0].y; let m = y0; run(w, 60, (t) => { m = Math.min(m, w.s.players[0].y); return inp(t < hold ? Btn.JUMP : 0); }); return y0 - m; };
describe('platforming', () => {
  it('stands on the floor', () => { const w = arena(), p = w.s.players[0]; expect(p.ground).toBe(true); expect(p.y).toBe(FLOOR - 9); expect(p.state).toBe('idle'); });
  it('base jump clears the level-gen guarantee, but not by much', () => { const h = apex(60); expect(h).toBeGreaterThanOrEqual(JUMP_REACH_Y + 1); expect(h).toBeLessThan(JUMP_REACH_Y + 6); });
  it('jump height is variable', () => { const a = apex(3), b = apex(9), c = apex(60); expect(a).toBeLessThan(b - 3); expect(b).toBeLessThan(c - 5); expect(a).toBeGreaterThan(6); });
  it('running jump crosses 80 units', () => {
    const w = arena(); run(w, 40, inp(Btn.RIGHT)); const x0 = w.s.players[0].x; let n = 0;
    do { run(w, 1, inp(Btn.RIGHT | Btn.JUMP)); n++; } while (!w.s.players[0].ground && n < 100);
    const d = w.s.players[0].x - x0; expect(d).toBeGreaterThanOrEqual(JUMP_REACH_X); expect(d).toBeLessThan(JUMP_REACH_X + 14);
  });
  it('coyote time: jump works 6 ticks after leaving a ledge, not 12', () => {
    for (const [wait, ok] of [[5, true], [12, false]] as const) {
      const w = arena(), p = (): any => w.s.players[0];
      for (let x = 200; x < 320; x++) for (let y = 330; y < 340; y++) w.grid.set(x, y, M.BEDROCK);
      p().x = 300; p().y = 321; run(w, 3);
      let n = 0; while (p().ground && n++ < 60) run(w, 1, inp(Btn.RIGHT));
      run(w, wait - 1, inp(Btn.RIGHT)); run(w, 1, inp(Btn.RIGHT | Btn.JUMP)); expect(p().vy < 0).toBe(ok);
    }
  });
  it('jump buffer: pressing shortly before landing still jumps', () => {
    for (const [early, ok] of [[5, true], [14, false]] as const) {
      const w = arena(); run(w, 10, inp(Btn.JUMP)); let air = 0; const c = w.save(); while (!w.s.players[0].ground) { run(w, 1); air++; }
      w.load(c); run(w, air - early); run(w, 1, inp(Btn.JUMP)); run(w, early + 1, inp(Btn.JUMP)); expect(w.s.players[0].vy < -1).toBe(ok);
    }
  });
  it('dash travels ~50 units with i-frames and uses a charge', () => {
    const w = arena(), x0 = w.s.players[0].x; run(w, 1, inp(Btn.RIGHT | Btn.DASH)); expect(w.s.players[0].invuln).toBeGreaterThan(8);
    run(w, 12); const p = w.s.players[0]; expect(p.x - x0).toBeGreaterThan(44); expect(p.x - x0).toBeLessThan(75); expect(p.dashes).toBe(0); run(w, 70); expect(w.s.players[0].dashes).toBe(1);
  });
  it('climbs small steps, is blocked by walls, slides and wall-jumps', () => {
    const w = arena(); for (let i = 0; i < 4; i++) for (let y = 0; y < 4 * (i + 1); y++) for (let x = 0; x < 12; x++) w.grid.set(330 + i * 12 + x, FLOOR - 1 - y, M.BEDROCK);
    for (let y = 200; y < FLOOR; y++) for (let x = 400; x < 410; x++) w.grid.set(x, y, M.BEDROCK);
    run(w, 34, inp(Btn.RIGHT)); expect(w.s.players[0].y).toBeLessThan(FLOOR - 15);
    run(w, 60, inp(Btn.RIGHT)); expect(w.s.players[0].x).toBeCloseTo(396, 0); expect(w.s.players[0].wall).toBe(1);
    run(w, 1); run(w, 30, inp(Btn.RIGHT | Btn.JUMP)); run(w, 8, inp(Btn.RIGHT)); expect(w.s.players[0].state).toBe('wallslide');
    run(w, 1, inp(Btn.RIGHT | Btn.JUMP)); expect(w.s.players[0].vx).toBeLessThan(-1.5); expect(w.s.players[0].vy).toBeLessThan(-3);
  });
  it('planks: jump up through, stand, drop with down+jump', () => {
    const w = arena(); for (let x = 280; x < 320; x++) for (let y = 370; y < 372; y++) w.grid.set(x, y, M.PLANK);
    run(w, 70, (t) => inp(t < 30 ? Btn.JUMP : 0)); expect(w.s.players[0].y).toBe(361);
    run(w, 1, inp(Btn.DOWN | Btn.JUMP)); run(w, 40, inp(Btn.DOWN)); expect(w.s.players[0].y).toBe(FLOOR - 9);
  });
  it('corner correction slips past a ceiling edge', () => {
    const w = arena(); for (let x = 302; x < 340; x++) for (let y = 360; y < 366; y++) w.grid.set(x, y, M.BEDROCK);
    let top = 999; run(w, 40, () => { top = Math.min(top, w.s.players[0].y); return inp(Btn.JUMP); }); expect(top).toBeLessThan(352);
  });
  it('digs out of a sand avalanche and is never stuck in new rock', () => {
    const w = arena(); for (let y = 280; y < FLOOR; y++) for (let x = 250; x < 350; x++) w.grid.set(x, y, M.SAND);
    run(w, 260, inp(Btn.JUMP)); expect(w.s.players[0].y).toBeLessThan(372); expect(w.s.players[0].buried ?? 0).toBe(0);
    const p = w.s.players[0]; for (let y = -20; y < 20; y++) for (let x = -20; x < 20; x++) w.grid.set(p.x + x, p.y + y, M.STONE);
    run(w, 5); expect(embedded(w)).toBe(0);
  });
  it('swims and vacuums grain', () => {
    const w = arena(); for (let y = 300; y < FLOOR; y++) { for (let x = 260; x < 340; x++) w.grid.set(x, y, M.WATER); for (let k = 0; k < 3; k++) { w.grid.set(259 - k, y, M.BEDROCK); w.grid.set(340 + k, y, M.BEDROCK); } }
    run(w, 5); expect(w.s.players[0].state).toBe('swim'); run(w, 100, inp(Btn.JUMP)); expect(w.s.players[0].y).toBeLessThan(312);
    const v = arena(); v.grid.fill(310, FLOOR - 5, 5, M.GRAIN, 1); run(v, 40); expect(v.s.players[0].grains).toBeGreaterThan(20);
  });
});
