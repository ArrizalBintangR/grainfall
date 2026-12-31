import { beforeEach, describe, expect, it } from 'vitest';
import { newSave } from '../src/data/progression';
import { exportCode, importCode, loadSave, persist, sanitize } from '../src/ui/save';
const store = new Map<string, string>();
beforeEach(() => { store.clear(); (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } }; });
describe('save', () => {
  it('round-trips through storage and codes', () => {
    const s = newSave(); s.grains = 1234; s.level = 9; s.owned.bolt3 = 4; s.loadout.weapon = { id: 'bolt3', up: 4 };
    persist(s); expect(loadSave()).toEqual(s); expect(importCode(` ${exportCode(s)}\n`)).toEqual(s);
  });
  it('survives corruption', () => {
    for (const bad of ['{', 'null', '[]', '"x"', '42']) { store.set('grainfall.save', bad); expect(loadSave()).toEqual(newSave()); expect(store.get('grainfall.save.bad')).toBe(bad); }
    const c = exportCode(newSave()); expect(importCode(c.slice(0, -5))).toBeNull(); expect(importCode('hello')).toBeNull();
  });
  it('repairs invalid fields', () => {
    const s = sanitize({ grains: -5, level: 99, xp: NaN, owned: { ghost9: 1, coat2: 77 }, loadout: { weapon: { id: 'bolt6', up: 5 }, armor: { id: 'coat2', up: 0 }, tool: 3 }, settings: { master: 9, quality: 'x' } });
    expect(s.grains).toBe(0); expect(s.level).toBe(30); expect(s.owned).toEqual({ coat2: 5, blade1: 0, glass1: 0 });
    expect(s.loadout).toEqual({ weapon: { id: 'blade1', up: 0 }, armor: { id: 'coat2', up: 5 }, hourglass: { id: 'glass1', up: 0 } }); expect(s.settings.master).toBe(1); expect(s.settings.quality).toBe(2);
  });
});
