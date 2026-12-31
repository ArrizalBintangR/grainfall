import type { EnemyEnt, FlowField, IWorld } from '../../core/types';
/** STUBS — owner: AI. */
/** called once per tick per living enemy (not during hitstop / frozen). Must do all movement through physics.moveBody */
export function updateEnemy(w: IWorld, e: EnemyEnt): void { throw new Error('stub'); }
/** called once per tick before enemies: swarm (boids) neighbour data, flow fields every N ticks (assign new w.s.flow object) */
export function updateAIGlobal(w: IWorld): void { throw new Error('stub'); }
/** fill e.bb / e.seg after spawnEnemy created the entity */
export function initEnemy(w: IWorld, e: EnemyEnt): void { throw new Error('stub'); }
/** called when an enemy dies (split, drop material, boss phase, etc.) */
export function onEnemyDeath(w: IWorld, e: EnemyEnt): void { throw new Error('stub'); }
/** debug string: which AI architecture + current decision, shown in the debug overlay */
export function describeAI(e: EnemyEnt): string { return e.type; }
export function computeFlow(w: IWorld): FlowField { throw new Error('stub'); }
