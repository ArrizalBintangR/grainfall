import { describe, expect, it } from 'vitest';
import { PLAYER_H, WORLD_H as H, WORLD_W as W } from '../src/core/constants';
import { IS_LIQUID, IS_SOLID, M } from '../src/core/materials';
import type { LevelData } from '../src/core/types';
import { ENEMIES } from '../src/data/enemies';
import { generateHub, generateLevel } from '../src/sim/gen';
import { enemyBudget, grainTarget } from '../src/sim/gen/level';
import { nodeAt, reach, RISE } from '../src/sim/gen/reach';
import { Grid } from '../src/sim/grid';
import { stepSand } from '../src/sim/sand';

const DECOR = ['gear', 'bigGear', 'chain', 'pipe', 'bones', 'pot', 'banner', 'mushroom', 'grass', 'stalactite', 'clockface', 'bookshelf', 'statue', 'roots'];
const SEEDS = Array.from({ length: 40 }, (_, i) => (i * 2654435761) >>> 0);
const tick = (): Promise<void> => new Promise((r) => setTimeout(r)); // let vitest's worker breathe
const count = (l: LevelData, t: (m: number) => boolean): number => { let n = 0; for (const m of l.mat) if (t(m)) n++; return n; };
const feet = (l: LevelData): ReturnType<typeof reach> => reach(l.mat, l.info.spawn.x, l.info.spawn.y + PLAYER_H / 2 - 1, l.info.exit.x, l.info.exit.y + PLAYER_H / 2 - 1);

function threshold(l: LevelData, p: { x: number; y: number }): void {
  const foot = p.y + PLAYER_H / 2;
  let bad = 0;
  for (let x = p.x - 6; x < p.x + 6; x++) {
    if (![M.STONE, M.BRICK, M.MOSS].includes(l.mat[foot * W + x] as 1)) bad++;
    for (let y = foot - 24; y < foot; y++) if (l.mat[y * W + x] !== M.AIR) bad++;
  }
  expect(bad).toBe(0);
}

describe('level generator', () => {
  for (let floor = 1; floor <= 9; floor++) it(`floor ${floor}: 40 seeds are fair, populated and traversable`, async () => {
    for (const seed of SEEDS) {
      await tick();
      const l = generateLevel(seed, floor, 0), { info } = l, boss = floor % 3 === 0;
      const r = feet(l);
      expect(r.from[nodeAt(info.exit.x, info.exit.y + PLAYER_H / 2 - 1)]).toBeGreaterThanOrEqual(0);
      expect(r.need[nodeAt(info.spawn.x, info.spawn.y + PLAYER_H / 2 - 1)]).toBeLessThanOrEqual(RISE);
      threshold(l, info.spawn); threshold(l, info.exit);
      for (let x = 0; x < W; x++) for (const y of [0, 5, H - 6, H - 1]) if (l.mat[y * W + x] !== M.BEDROCK) throw new Error(`border hole at ${x},${y}`);
      expect(count(l, (m) => m === M.GRAIN)).toBe(grainTarget(floor, 0));
      const mob = l.enemies.filter((e) => !ENEMIES[e.type].boss), pts = mob.reduce((a, e) => a + (e.type === 'moth' ? 0.25 : 1), 0), want = enemyBudget(floor, 0);
      expect(pts).toBeGreaterThan(want - 1.01); expect(pts).toBeLessThanOrEqual(want + 0.01);
      expect(l.enemies.filter((e) => ENEMIES[e.type].boss).map((e) => e.type)).toEqual(boss ? [info.boss] : []);
      for (const e of mob) {
        const d = ENEMIES[e.type]; expect(d.minFloor).toBeLessThanOrEqual(floor); expect(d.biomes).toContain(info.biome);
        expect((e.x - info.spawn.x) ** 2 + (e.y - info.spawn.y) ** 2).toBeGreaterThan(140 ** 2); expect(IS_SOLID[l.mat[Math.floor(e.y) * W + Math.floor(e.x)]]).toBe(0);
      }
      const n = (t: string): number => l.props.filter((p) => p.type === t).length;
      expect(n('exit')).toBe(1); expect(n('chest')).toBeGreaterThanOrEqual(2); expect(n('chest')).toBeLessThanOrEqual(4); expect(n('shrine_hp') + n('shrine_chrono')).toBe(1);
      for (const p of l.props) if (p.rope) expect(IS_SOLID[l.mat[(p.y - 1) * W + Math.floor(p.x)]]).toBe(1);
      expect(info.lights.length).toBeGreaterThanOrEqual(20); expect(info.lights.length).toBeLessThanOrEqual(48);
      for (const d of info.decor) expect(DECOR).toContain(d.s);
    }
  }, 120000);

  it('is deterministic, and sensitive to seed, floor and loop', () => {
    for (let f = 1; f <= 9; f++) { const a = generateLevel(99, f, 1), b = generateLevel(99, f, 1); expect(Buffer.compare(a.mat, b.mat)).toBe(0); expect(Buffer.compare(a.aux, b.aux)).toBe(0); expect(JSON.stringify([a.info, a.enemies, a.props])).toBe(JSON.stringify([b.info, b.enemies, b.props])); }
    const a = generateLevel(1, 2, 0); for (const b of [generateLevel(2, 2, 0), generateLevel(1, 1, 0), generateLevel(1, 2, 1)]) expect(Buffer.compare(a.mat, b.mat)).not.toBe(0);
  }, 60000);

  it('is at rest: 300 ticks of sand simulation move next to nothing', async () => {
    const levels = [generateHub()]; for (let f = 1; f <= 9; f++) for (const s of SEEDS.slice(1, 4)) levels.push(generateLevel(s, f, 0));
    for (const l of levels) {
      await tick();
      const g = Grid.fromLevel(l.mat.slice(), l.aux.slice()); let booms = 0; for (let t = 0; t < 300; t++) stepSand(g, t, () => { booms++; });
      let moved = 0; for (let i = 0; i < l.mat.length; i++) if (IS_LIQUID[l.mat[i]] && g.mat[i] !== l.mat[i]) moved++;
      const liquid = count(l, (m) => IS_LIQUID[m] === 1);
      expect(booms).toBe(0); expect(moved).toBeLessThanOrEqual(Math.max(10, liquid * 0.02));
    }
  }, 120000);

  it('is fast', () => {
    // CPU time, best of three: the machine may be shared
    let sum = 0;
    for (let f = 1; f <= 9; f++) { let best = 1e9; for (let i = 0; i < 3; i++) { const t = process.cpuUsage(); generateLevel(1000 + f, f, 0); best = Math.min(best, process.cpuUsage(t).user / 1000); } sum += best; }
    expect(sum / 9).toBeLessThan(250);
  }, 60000);
});

describe('hub', () => {
  it('has every station in order on one walkable street, plus a yard', () => {
    const l = generateHub(), xs = ['shop', 'forge', 'net', 'gate'].map((t) => l.props.find((p) => p.type === t)!.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b)); expect(l.props.filter((p) => p.type === 'dummy').length).toBe(3); expect(l.props.some((p) => p.type === 'barrel_oil')).toBe(true);
    threshold(l, l.info.spawn); threshold(l, l.info.exit); const r = feet(l), foot = l.info.spawn.y + PLAYER_H / 2;
    for (const x of xs) expect(r.from[nodeAt(x, foot - 1)]).toBeGreaterThanOrEqual(0);
    for (let x = 380; x < 750; x++) for (let y = foot - 26; y < foot; y++) expect(IS_SOLID[l.mat[y * W + x]]).toBe(0);
    for (const m of [M.SAND, M.WATER, M.WOOD]) expect(count(l, (k) => k === m)).toBeGreaterThan(80);
    for (const d of l.info.decor) expect(DECOR).toContain(d.s);
  });
});
