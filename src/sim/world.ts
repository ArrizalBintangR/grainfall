import { Rng } from '../core/rng';
import type { IWorld, Loadout, PInput, RunConfig, SimEvent, Snapshot, WorldState } from '../core/types';
import type { Grid } from './grid';
/** STUB — owner: SIM. The whole game simulation. Deterministic: same config + same inputs ⇒ same hash on every machine. */
export class World implements IWorld {
  s!: WorldState; grid!: Grid; rng!: Rng; events: SimEvent[] = [];
  constructor(cfg: RunConfig) { throw new Error('stub'); }
  emit(e: SimEvent): void { this.events.push(e); }
  newId(): number { return this.s.nextId++; }
  /** advance exactly one tick. events is cleared at the start. inputs.length === players.length */
  step(inputs: PInput[]): void { throw new Error('stub'); }
  /** hub only: swap gear live */
  setLoadout(idx: number, l: Loadout, level: number): void { throw new Error('stub'); }
  /** cheap (copy-on-write grid) */
  save(): Snapshot { throw new Error('stub'); }
  load(s: Snapshot): void { throw new Error('stub'); }
  hash(): number { throw new Error('stub'); }
  /** prop the player idx can press INTERACT on now (for UI prompt) */
  nearInteract(idx: number): { type: string; x: number; y: number } | null { throw new Error('stub'); }
}
