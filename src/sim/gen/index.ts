import type { LevelData } from '../../core/types';
import { buildHub } from './hub';
import { buildLevel } from './level';
/** Pure & deterministic. Spec coordinates are hitbox centres; decor is base-point (standing), top-point (hanging) or centre (gear, bigGear, clockface). */
export function generateLevel(seed: number, floor: number, loop: number): LevelData { return buildLevel(seed, floor, loop); }
export function generateHub(): LevelData { return buildHub(); }
