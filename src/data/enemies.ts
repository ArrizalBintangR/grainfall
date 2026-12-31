import type { BiomeId } from '../core/types';
/** owner: AI. Ids below are contract (GEN spawns them, VIEW draws them). Tune stats freely, add no ids without need. */
export interface EnemyDef {
  id: string; name: string; hp: number; dmg: number; w: number; h: number; speed: number; xp: number; grains: number;
  fly: boolean; brain: 'fsm' | 'bt' | 'utility' | 'goap' | 'boids' | 'boss'; biomes: BiomeId[]; minFloor: number; weight: number;
  knockRes: number; boss?: boolean; blood: number; /* material */ color: number;
}
export const ENEMIES: Record<string, EnemyDef> = {
  husk:      { id: 'husk', name: 'Husk', hp: 34, dmg: 10, w: 9, h: 17, speed: 0.9, xp: 6, grains: 6, fly: false, brain: 'bt', biomes: ['amber', 'drowned', 'kiln'], minFloor: 1, weight: 10, knockRes: 0, blood: 3, color: 0xb98a58 },
  moth:      { id: 'moth', name: 'Dust Moth', hp: 8, dmg: 5, w: 5, h: 5, speed: 1.7, xp: 2, grains: 1, fly: true, brain: 'boids', biomes: ['amber', 'drowned', 'kiln'], minFloor: 1, weight: 6, knockRes: 0, blood: 19, color: 0xd8c8a8 },
  skitter:   { id: 'skitter', name: 'Skitter', hp: 26, dmg: 9, w: 13, h: 9, speed: 1.5, xp: 7, grains: 6, fly: false, brain: 'fsm', biomes: ['amber', 'drowned', 'kiln'], minFloor: 1, weight: 8, knockRes: 0.2, blood: 22, color: 0x6a4a78 },
  alchemist: { id: 'alchemist', name: 'Alchemist', hp: 42, dmg: 12, w: 9, h: 18, speed: 0.8, xp: 12, grains: 12, fly: false, brain: 'utility', biomes: ['amber', 'drowned', 'kiln'], minFloor: 2, weight: 5, knockRes: 0.1, blood: 11, color: 0x5fae6a },
  sapper:    { id: 'sapper', name: 'Sapper', hp: 48, dmg: 14, w: 9, h: 16, speed: 1.0, xp: 14, grains: 14, fly: false, brain: 'goap', biomes: ['amber', 'drowned', 'kiln'], minFloor: 3, weight: 5, knockRes: 0.2, blood: 22, color: 0xc06a3a },
  eel:       { id: 'eel', name: 'Volt Eel', hp: 30, dmg: 11, w: 10, h: 6, speed: 1.6, xp: 9, grains: 8, fly: true, brain: 'fsm', biomes: ['drowned'], minFloor: 4, weight: 7, knockRes: 0.1, blood: 22, color: 0x58c8e8 },
  sentinel:  { id: 'sentinel', name: 'Brass Sentinel', hp: 110, dmg: 20, w: 15, h: 22, speed: 0.6, xp: 24, grains: 24, fly: false, brain: 'bt', biomes: ['drowned', 'kiln'], minFloor: 5, weight: 4, knockRes: 0.7, blood: 5, color: 0xb08a3c },
  cinder:    { id: 'cinder', name: 'Cinder Wisp', hp: 28, dmg: 12, w: 8, h: 8, speed: 1.3, xp: 10, grains: 9, fly: true, brain: 'utility', biomes: ['kiln'], minFloor: 7, weight: 8, knockRes: 0, blood: 8, color: 0xff7a30 },
  boss_moth: { id: 'boss_moth', name: 'Mother of Dust', hp: 900, dmg: 16, w: 40, h: 34, speed: 1.4, xp: 200, grains: 250, fly: true, brain: 'boss', biomes: ['amber'], minFloor: 3, weight: 0, knockRes: 1, boss: true, blood: 19, color: 0xe8c890 },
  boss_worm: { id: 'boss_worm', name: 'The Siltworm', hp: 1900, dmg: 22, w: 26, h: 26, speed: 2.4, xp: 420, grains: 500, fly: true, brain: 'boss', biomes: ['drowned'], minFloor: 6, weight: 0, knockRes: 1, boss: true, blood: 22, color: 0x4a7a88 },
  boss_clock:{ id: 'boss_clock', name: 'The Horologist', hp: 3600, dmg: 28, w: 34, h: 52, speed: 1.0, xp: 900, grains: 1200, fly: true, brain: 'boss', biomes: ['kiln'], minFloor: 9, weight: 0, knockRes: 1, boss: true, blood: 21, color: 0xd8a040 },
};
/** 1-based affix index = EnemyEnt.elite */
export const ELITES = ['', 'Burning', 'Volatile', 'Frozen', 'Hasted', 'Armoured'] as const;
export const scaleHp = (floor: number, loop: number): number => (1 + 0.28 * (floor - 1)) * (1 + loop * 2.2);
export const scaleDmg = (floor: number, loop: number): number => (1 + 0.13 * (floor - 1)) * (1 + loop * 0.8);
