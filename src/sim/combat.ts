import type { Element, EnemyEnt, IWorld, PlayerEnt, ProjEnt, ProjSpec, PropEnt, PropType, Status } from '../core/types';
/** STUBS — owner: SIM. */
export interface Hit { dmg: number; kx: number; ky: number; el: Element; team: 0 | 1 | 2; src?: PlayerEnt | EnemyEnt | null; crit?: boolean; hitstop?: number; proc?: boolean }
export const noStatus = (): Status => ({ burn: 0, wet: 0, oiled: 0, shock: 0, frozen: 0, slow: 0, acid: 0 });
/** team = who dealt it; 2 = environment. Returns damage dealt. */
export function hurtPlayer(w: IWorld, p: PlayerEnt, h: Hit): number { throw new Error('stub'); }
export function hurtEnemy(w: IWorld, e: EnemyEnt, h: Hit): number { throw new Error('stub'); }
export function hurtProp(w: IWorld, p: PropEnt, h: Hit): void { throw new Error('stub'); }
/** damages everything in radius (team rules: hurts enemies of `team`; env hurts all), carves terrain, pushes bodies, emits */
export function explode(w: IWorld, x: number, y: number, r: number, power: number, dmg: number, el: Element, team: 0 | 1 | 2, src?: PlayerEnt | EnemyEnt | null): void { throw new Error('stub'); }
export function spawnProj(w: IWorld, team: 0 | 1, owner: number, x: number, y: number, ang: number, spec: ProjSpec, dmg: number, el: Element, knock: number): ProjEnt { throw new Error('stub'); }
/** scales hp/dmg with floor & loop from data/enemies.ts */
export function spawnEnemy(w: IWorld, type: string, x: number, y: number, elite?: number): EnemyEnt { throw new Error('stub'); }
export function spawnProp(w: IWorld, type: PropType, x: number, y: number, rope?: number, data?: number): PropEnt { throw new Error('stub'); }
/** nearest living player or null */
export function nearestPlayer(w: IWorld, x: number, y: number): PlayerEnt | null { throw new Error('stub'); }
/** damage a melee/contact box deals to players; returns true on hit */
export function meleeBox(w: IWorld, e: EnemyEnt, x: number, y: number, bw: number, bh: number, dmg: number, knock: number, el?: Element): boolean { throw new Error('stub'); }
export function makeNoise(w: IWorld, x: number, y: number, r: number): void { throw new Error('stub'); }
