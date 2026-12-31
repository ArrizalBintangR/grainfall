import { describe, expect, it } from 'vitest';
import { FLOORS } from '../src/core/constants';
import { ENEMIES } from '../src/data/enemies';
import { BOSS_STORY, BossNarrator, CODEX_BOSSES, FLOOR_LINES, tailorLine } from '../src/data/story';
const st = (floor: number, type?: string, bb: Record<string, unknown> = {}, seed = 1) => ({ seed, loop: 0, floor, enemies: type ? [{ type, boss: true, hp: 10, bb }] : [] });
describe('story', () => {
  it('covers every floor and boss', () => {
    expect(FLOOR_LINES.length).toBe(FLOORS + 1); expect(FLOOR_LINES.slice(1).every((t) => t.length > 0 && t.length < 80)).toBe(true);
    const bosses = Object.values(ENEMIES).filter((e) => e.boss); expect(Object.keys(BOSS_STORY).sort()).toEqual(bosses.map((b) => b.id).sort());
    for (const [id, name, floor] of CODEX_BOSSES) { expect(ENEMIES[id].name).toBe(name); expect(ENEMIES[id].minFloor).toBe(floor); }
  });
  it('says each line once, even when time runs backwards', () => {
    const n = new BossNarrator(), b = BOSS_STORY.boss_clock, C = 'boss_clock';
    expect(n.next(st(9, C, { awake: 0, phase: 1 }))).toBeNull(); expect(n.next(st(9, C, { awake: 1, phase: 1 }))).toBe(b.intro); expect(n.next(st(9, C, { awake: 1, phase: 1 }))).toBeNull();
    expect(n.next(st(9, C, { awake: 1, phase: 2, rew: 0 }))).toBe(b.phase[2]); expect(n.next(st(9, C, { awake: 1, phase: 1 }))).toBeNull(); expect(n.next(st(9, C, { awake: 1, phase: 2 }))).toBeNull();
    expect(n.next(st(9, C, { awake: 1, phase: 2, rew: 60 }))).toBe(b.rewind); expect(n.next(st(9, C, { awake: 1, phase: 3 }))).toBe(b.phase[3]);
    expect(n.next(st(9))).toBe(b.dead); expect(n.next(st(9, C, { awake: 1, phase: 3 }))).toBeNull(); expect(n.next(st(9))).toBeNull();
  });
  it('starts fresh on a new floor or run, and is silent without a boss', () => {
    const n = new BossNarrator(); expect(n.next(st(3, 'boss_moth', { awake: 1, phase: 1 }))).toBe(BOSS_STORY.boss_moth.intro); expect(n.next(st(4))).toBeNull(); expect(n.next(st(3, 'boss_moth', { awake: 1, phase: 1 }, 2))).toBe(BOSS_STORY.boss_moth.intro);
  });
  it('the tailor always has something to say', () => { for (const wins of [0, 1]) for (const bestFloor of [0, 3, 4, 7, 9]) for (let runs = 0; runs < 7; runs++) expect(tailorLine({ runs, bestFloor, wins })).toMatch(/^".+"$/); });
});
