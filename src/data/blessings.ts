import type { BlessingDef } from '../core/types';
import type { Rng } from '../core/rng';
/** STUB — owner: UI/META. Flags are contract; SIM implements their behaviour:
 *  fireTrail   dash leaves FIRE            | oilStrike  hits oil the target & 15% spill OIL
 *  stormDash   dash zaps nearby enemies & conductors | shatter   frozen enemies explode into ICE shards on death
 *  midas       kills drop extra GRAIN cells | sandArmor  every 6s absorb one hit, bursting SAND
 *  volatile    kills explode (r 22)         | ricochet   projectiles +2 bounce, +25% dmg per bounce
 *  glassCannon +80% dmg taken… also +100% dealt | secondWind once per floor: fatal hit rewinds 3 s for free
 *  chainShock  shock arcs to 3 enemies      | burrow     holding DOWN in the air digs through soft terrain
 *  moonwalk    hold JUMP to glide           | vampLamp   enemies inside lamp radius take dps
 *  timeEater   kills refund 30 chrono       | twin       every 4th attack fires twice */
export const BLESSING_FLAGS = ['fireTrail','oilStrike','stormDash','shatter','midas','sandArmor','volatile','ricochet','glassCannon','secondWind','chainShock','burrow','moonwalk','vampLamp','timeEater','twin'] as const;
export const BLESSINGS: BlessingDef[] = [];
export const blessingById = (id: string): BlessingDef | undefined => BLESSINGS.find((b) => b.id === id);
export function rollOffers(rng: Rng, have: string[], floor: number, n: number): string[] { throw new Error('stub'); }
