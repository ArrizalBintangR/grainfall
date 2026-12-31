import type { Loadout, OwnedItem, PlayerStats, SaveData } from '../core/types';
/** STUB — owner: UI/META. Pure functions, no Math.pow (deterministic: used by sim). */
export const MAX_LEVEL = 30;
export function xpForNext(level: number): number { throw new Error('stub'); }
/** base + level + items×(1+0.12*up) + blessings, clamped */
export function computeStats(loadout: Loadout, level: number, blessings: string[]): PlayerStats { throw new Error('stub'); }
/** single headline number shown everywhere */
export function powerOf(loadout: Loadout, level: number): number { throw new Error('stub'); }
export function weaponDamageMul(it: OwnedItem | undefined): number { return it ? 1 + it.up * 0.12 : 1; }
export function newSave(): SaveData { throw new Error('stub'); }
