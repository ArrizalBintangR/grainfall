import { describe, expect, it } from 'vitest';
import { AimAssist } from '../src/app/aim';
import { Input } from '../src/app/input';
import { Btn } from '../src/core/types';
import { World } from '../src/sim/world';
import { spawnEnemy } from '../src/sim/combat';
import { sanitize } from '../src/ui/save';

const w2 = (x: number, y: number) => ({ x, y });
const world = (weapon = 'blade1'): World => new World({ seed: 1, mode: 'hub', loop: 0, floor: 0, players: [{ loadout: { weapon: { id: weapon, up: 0 } }, level: 1, xp: 0 }] });
const inp = (b: number) => ({ b, a: 0, c: 0 });
describe('trackpad mode', () => {
  it('J, K and L attack, use the tool and dash', () => {
    const i = new Input(); for (const k of ['KeyJ', 'KeyK', 'KeyL']) i.press(k);
    expect(i.sample(null, w2, true).b).toBe(Btn.ATTACK | Btn.ALT | Btn.DASH);
  });
  it('a resting finger does not steal the aim, a glide does for a moment', () => {
    const i = new Input(); i.trackpad = true; expect(i.assisted).toBe(true);
    for (let t = 0; t < 100; t++) { if (t % 10 === 0) i.moved(1); i.sample(null, w2, true); } expect(i.assisted).toBe(true);
    i.moved(30); expect(i.assisted).toBe(false);
    for (let t = 0; t < 95; t++) i.sample(null, w2, true); expect(i.assisted).toBe(true);
    i.trackpad = false; expect(i.assisted).toBe(false);
  });
  it('aims at the visible enemy, down with S, forward otherwise', () => {
    const w = world(), a = new AimAssist(), p = w.s.players[0]; for (let i = 0; i < 60; i++) w.step([inp(0)]);
    const q = w.s.players[0]; q.face = 1;
    expect(a.aim(w.s, w.grid, q, inp(0))).toBe(0);
    expect(a.aim(w.s, w.grid, q, inp(Btn.DOWN))).toBe(1024);
    const e = spawnEnemy(w, 'husk', q.x - 30, q.y - 3); w.s.enemies = [e];
    expect(Math.abs(a.aim(w.s, w.grid, q, inp(Btn.ATTACK)) - 2048)).toBeLessThan(40);
    expect(a.aim(w.s, w.grid, q, inp(Btn.DASH))).toBe(0);
    expect(p).toBeDefined();
  });
  it('the choice survives saving; saves without it stay on automatic', () => {
    expect(sanitize({ settings: { trackpad: false } }).settings.trackpad).toBe(false);
    expect(sanitize({ settings: {} }).settings.trackpad).toBeUndefined();
  });
});
