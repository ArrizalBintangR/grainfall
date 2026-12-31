/** Private extra state the SIM keeps on shared entity types (always initialised by the sim; optional for everybody else). */
export {};
declare module '../core/types' {
  interface PlayerEnt {
    wallC?: number; wallDir?: number;   // wall-jump coyote
    lock?: number;                      // ticks of reduced air control (wall jump, knockback)
    flaskT?: number;                    // ticks of flask healing left
    rewFree?: number;                   // free rewind ticks left (secondWind)
    second?: boolean;                   // secondWind used this floor
    deadT?: number;                     // ticks since fatal hit
    trail?: number[];                   // x,y,aim,b path being undone, oldest first (immutable: replaced)
    sandT?: number;                     // sandArmor recharge
    atkN?: number;                      // attack counter for `twin`
    stepAcc?: number;                   // footstep distance
    buried?: number;                    // ticks buried in sand
    toolBuf?: number;                   // press buffer of the ALT slot
    vote?: boolean;                     // return-to-hub vote
  }
  interface WorldState { /** tick before which no new hitstop may start */ stopT?: number }
  interface ProjEnt { /** hitstop ticks on hit */ hs?: number }
  interface EnemyEnt { /** was slain (guards double death) */ dead?: boolean }
}
