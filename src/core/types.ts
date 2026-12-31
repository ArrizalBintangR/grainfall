import type { Grid } from '../sim/grid';
import type { Rng } from './rng';

// ───────────────────────── input ─────────────────────────
export const Btn = {
  LEFT: 1, RIGHT: 2, UP: 4, DOWN: 8, JUMP: 16, ATTACK: 32, ALT: 64, DASH: 128, REWIND: 256, INTERACT: 512, FLASK: 1024,
} as const;
/** b = button bitmask (held state), a = aim angle quantised 0..4095 (angle = a/4096*TAU),
 *  c = one-shot command: 0 none, 1..3 pick blessing offer, 4 reroll offers, 5 return-to-hub vote. */
export interface PInput { b: number; a: number; c: number }
export const NO_INPUT: PInput = { b: 0, a: 0, c: 0 };

// ───────────────────────── items / progression ─────────────────────────
export type Element = 'phys' | 'fire' | 'shock' | 'frost' | 'acid' | 'time';
export type Slot = 'weapon' | 'tool' | 'armor' | 'lamp' | 'hourglass' | 'charm';
export type Tier = 1 | 2 | 3 | 4 | 5 | 6;

export interface PlayerStats {
  maxHp: number; armor: number;          // armor = fraction of damage ignored 0..0.8
  damage: number; fireRate: number;      // multipliers (1 = base)
  crit: number; critMul: number; knock: number;
  moveSpeed: number;                     // multiplier
  jumps: number;                         // extra air jumps
  dashes: number; dashCd: number;        // charges, ticks per charge
  lampR: number; lampPow: number;        // light radius (units), brightness
  chronoMax: number; chronoRegen: number;// rewind fuel in ticks; regen per tick
  echo: number;                          // 0..n: damage fraction of time-echo after rewind (0 = none)
  rewindBlast: number;                   // damage of shockwave when rewind ends
  grainMul: number; xpMul: number; magnet: number; // pickup radius
  digMul: number; projCount: number; pierce: number; explodeMul: number;
  burn: number; shock: number; frost: number; // proc chance 0..1 on hit
  lifesteal: number; regen: number; thorns: number; // regen = hp per second
  flaskMax: number;
  immune: Element[];                     // immunities to elements AND their terrain
  flags: string[];                       // blessing hooks, see data/blessings.ts BlessingFlag
}
export interface ProjSpec {
  r: number; speed: number; grav: number; ttl: number;
  pierce: number; bounce: number; homing: number; // homing: rad/tick turn rate
  explodeR: number; explodePower: number;         // power compared with material hardness
  dig: number;                                    // terrain power on impact (radius = r+2) 0 = none
  trailMat: number; dropMat: number; dropN: number; // materials emitted while flying / on impact (0 = none)
  sprite: string;  color: number; light: number;  // sprite: see view; light: radius
}
export interface WeaponSpec {
  kind: 'melee' | 'gun' | 'beam' | 'spray';
  damage: number; cooldown: number; auto: boolean;
  knock: number; recoil: number; element: Element; hitstop: number;
  range: number; arc: number;            // melee reach / arc rad; beam length; spray reach
  count: number; spread: number;         // pellets, rad
  dig: number;                           // terrain destroying power for melee/beam
  mat: number;                           // spray material
  proj?: ProjSpec;
}
export interface ItemDef {
  id: string; name: string; slot: Slot; tier: Tier; power: number; price: number; reqLevel: number;
  desc: string; color: number; icon: string;
  weapon?: WeaponSpec;                   // slots weapon & tool (tool = ALT button)
  mods?: Partial<PlayerStats>;           // additive deltas on top of base stats
}
export interface BlessingDef {
  id: string; name: string; desc: string; rarity: 1 | 2 | 3 | 4; color: number; icon: string; max: number;
  mods?: Partial<PlayerStats>; flag?: string; tags: string[];
}
/** id + forge upgrade level (0..5, +12% power each) */
export interface OwnedItem { id: string; up: number }
export type Loadout = Partial<Record<Slot, OwnedItem>>;

// ───────────────────────── entities (plain data only! cloned for snapshots) ─────────────────────────
/** x,y = CENTRE of the hitbox w×h. px,py = position at the previous tick for render interpolation. */
export interface Body {
  id: number; x: number; y: number; px: number; py: number; vx: number; vy: number; w: number; h: number;
  face: 1 | -1; ground: boolean; wall: -1 | 0 | 1; liquid: number; /* material submerged in or 0 */
  drop: number; /* ticks ignoring PLANK */
}
/** remaining ticks */
export interface Status { burn: number; wet: number; oiled: number; shock: number; frozen: number; slow: number; acid: number }
export type PlayerFsm = 'idle' | 'run' | 'jump' | 'fall' | 'wallslide' | 'dash' | 'hurt' | 'rewind' | 'dead' | 'swim';
export interface PlayerEnt extends Body {
  idx: number; state: PlayerFsm; stT: number; prevB: number; aim: number; // aim in radians
  hp: number; invuln: number; flash: number;
  coyote: number; jumpBuf: number; atkBuf: number; jumpsLeft: number; jumping: boolean;
  dashes: number; dashCdT: number; dashT: number; dashAng: number;
  atkCd: number; toolCd: number; atkT: number; /* ticks since last attack, for anims */ combo: number;
  chrono: number; flasks: number;
  level: number; xp: number; grains: number; kills: number; dmgDealt: number;
  loadout: Loadout; blessings: string[]; stats: PlayerStats; st: Status;
  offers: string[]; picked: boolean; rerolls: number;
}
/** Replays the path you just rewound, attacking as it goes. */
export interface EchoEnt { id: number; owner: number; path: number[]; /* x,y,aim,b per HISTORY_STEP */ t: number; dmg: number; x: number; y: number; px: number; py: number; aim: number; cd: number }
export interface EnemyEnt extends Body {
  type: string; hp: number; maxHp: number; state: string; stT: number; flash: number; invuln: number;
  aim: number; atkCd: number; elite: number; /* 0 or affix index */ boss: boolean; st: Status;
  target: number; /* player idx */ alert: number; /* 0..1 */
  /** AI blackboard: plain JSON-able data only. */
  bb: Record<string, any>;
  /** optional chain segments (worms, tentacles): [x0,y0,x1,y1…] */
  seg: number[] | null;
}
export interface ProjEnt extends Body {
  team: 0 | 1; owner: number; dmg: number; element: Element; knock: number; crit: boolean;
  spec: ProjSpec; ttl: number; pierce: number; bounce: number; hit: number[]; rot: number; critP: number;
}
export type PropType = 'barrel_oil' | 'barrel_powder' | 'barrel_acid' | 'crate' | 'lantern' | 'chandelier' | 'chest' | 'dummy'
  | 'shrine_hp' | 'shrine_chrono' | 'exit' | 'shop' | 'forge' | 'gate' | 'net' | 'crystal' | 'boulder';
export interface PropEnt extends Body { type: PropType; hp: number; st: Status; used: boolean; rope: number; /* rope id or 0 */ rot: number; vr: number; data: number }
export interface PickupEnt extends Body { type: 'grain' | 'xp' | 'heart' | 'flask' | 'chrono'; value: number; ttl: number }
/** Verlet rope inside the sim: pts=[x,y,ox,oy]*n; pts[0] is the anchor. Burnable and cuttable. */
export interface RopeEnt { id: number; pts: number[]; seg: number; prop: number; burning: number; cut: boolean }

// ───────────────────────── events: sim → view/audio (cosmetic only) ─────────────────────────
export interface SimEvent {
  t: 'jump' | 'land' | 'dash' | 'swing' | 'shoot' | 'beam' | 'spray' | 'hit' | 'kill' | 'hurt' | 'death' | 'explode' | 'dig' | 'impact'
  | 'pickup' | 'levelup' | 'rewindStart' | 'rewindEnd' | 'echo' | 'splash' | 'ignite' | 'zap' | 'break' | 'chest' | 'interact'
  | 'floor' | 'bossIntro' | 'bossPhase' | 'bossDead' | 'sandfall' | 'telegraph' | 'enemyShoot' | 'step' | 'heal' | 'nope' | 'wallslide' | 'freeze' | 'blessing' | 'win';
  x: number; y: number;
  /** meaning by type: amount/power/radius */ n?: number; ang?: number; mat?: number; el?: Element; crit?: boolean;
  /** entity id / player idx / def id */ id?: number; who?: number; s?: string;
  /** suggested camera trauma 0..1 */ shake?: number; x2?: number; y2?: number; color?: number;
}

// ───────────────────────── level ─────────────────────────
export type BiomeId = 'amber' | 'drowned' | 'kiln' | 'hub';
export interface Pt { x: number; y: number }
export interface SpawnSpec extends Pt { type: string; elite?: number }
export interface PropSpec extends Pt { type: PropType; rope?: number; /* rope length, hangs from y */ data?: number }
export interface LevelInfo {
  biome: BiomeId; floor: number; name: string; boss: string | null;
  spawn: Pt; exit: Pt;
  /** room rects in world units, for camera hints / minimap / AI patrols */
  rooms: { x: number; y: number; w: number; h: number; kind: string }[];
  /** static cosmetic lights (torches, crystals). r=radius, hex colour */
  lights: { x: number; y: number; r: number; color: number; flicker: number; cone?: number; ang?: number }[];
  /** cosmetic decorations for view (sprite id, pos) */
  decor: { s: string; x: number; y: number; f: number }[];
}
export interface LevelData { mat: Uint8Array; aux: Uint8Array; info: LevelInfo; enemies: SpawnSpec[]; props: PropSpec[] }

// ───────────────────────── world ─────────────────────────
export type RunPhase = 'play' | 'reward' | 'dead' | 'won';
export interface RunConfig {
  seed: number; mode: 'hub' | 'run'; loop: number; /* hourglass flips (NG+) */ floor: number;
  players: { loadout: Loadout; level: number; xp: number }[];
}
export interface FlowField { /** per NAV cell: distance (65535 unreachable) to nearest player */ air: Uint16Array; ground: Uint16Array }
export interface WorldState {
  tick: number; seed: number; rng: number; mode: 'hub' | 'run'; loop: number; floor: number; floorTick: number;
  phase: RunPhase; phaseT: number; hitstop: number; nextId: number; exitOpen: boolean; sandfall: number;
  rewinding: number; /* player idx + 1 that is rewinding, or 0 */
  players: PlayerEnt[]; enemies: EnemyEnt[]; projs: ProjEnt[]; props: PropEnt[]; pickups: PickupEnt[]; ropes: RopeEnt[]; echoes: EchoEnt[];
  /** last known noise (gunfire, explosions) AI may investigate */ noise: { x: number; y: number; t: number; r: number };
  /** immutable refs (replaced, never mutated): shared between snapshots */
  info: LevelInfo; flow: FlowField | null;
}
export interface GridSnap { mat: Uint8Array[]; aux: Uint8Array[]; awake: Uint8Array; rng: number }
export interface Snapshot { s: WorldState; g: GridSnap; hist: HistEntry[] }
export interface HistEntry { s: WorldState; g: GridSnap }

/** What sim modules receive. Implemented by sim/world.ts World. */
export interface IWorld {
  s: WorldState; grid: Grid; rng: Rng; events: SimEvent[];
  emit(e: SimEvent): void; newId(): number;
}

// ───────────────────────── save ─────────────────────────
export interface SaveData {
  v: number; grains: number; level: number; xp: number; owned: Record<string, number>; /* id → forge level */
  loadout: Loadout; bestFloor: number; loop: number; maxLoop: number; runs: number; wins: number; kills: number;
  settings: Settings; seenIntro: boolean;
}
export interface Settings { master: number; music: number; sfx: number; shake: number; quality: 0 | 1 | 2; crt: boolean; flashes: boolean; showDebug: boolean; /* keyboard attack + aim assist; undefined = on for Macs */ trackpad?: boolean }

// ───────────────────────── rendering contract (render/ implements, view/ consumes) ─────────────────────────
export interface CameraView { x: number; y: number; /* centre, world units */ w: number; h: number; rot: number; zoom: number }
export interface Light { x: number; y: number; r: number; color: number; i: number; shadow: boolean; cone?: number; ang?: number; /* cone half-angle rad */ z?: number }
export interface SpriteOpts { rot?: number; sx?: number; sy?: number; tint?: number; alpha?: number; flash?: number; /*0..1 white*/ glow?: number; /* emissive 0..2 */ layer?: number; /* 0 back … 10 front, default 5 */ }
export interface ShapeOpts { color: number; alpha?: number; flash?: number; glow?: number; layer?: number; metal?: number; flat?: boolean /* no volume normal */ }
/** Everything goes to a deferred G-buffer: albedo + normal + emissive. Shapes get analytic volume normals. */
export interface IBatch {
  /** normal-mapped atlas sprite centred at x,y; size from atlas (1 texel = 1/ATLAS_SCALE unit) × sx,sy. Negative sx mirrors (normals fixed up). */
  sprite(id: string, x: number, y: number, o?: SpriteOpts): void;
  /** tapered capsule from (x1,y1,r1) to (x2,y2,r2) */
  capsule(x1: number, y1: number, r1: number, x2: number, y2: number, r2: number, o: ShapeOpts): void;
  circle(x: number, y: number, r: number, o: ShapeOpts): void;
  /** rounded box, rotated */
  box(x: number, y: number, w: number, h: number, rot: number, round: number, o: ShapeOpts): void;
  /** filled triangle (cloth) with flat-ish normal */
  tri(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, o: ShapeOpts): void;
  /** filled closed path of cubic Beziers: k = [x0,y0, c1x,c1y,c2x,c2y,x,y, …], n numbers used (default all). Non-zero winding; the last point joins the first. round 0..1 = how much volume the normal gets */
  path(k: ArrayLike<number>, o: ShapeOpts, n?: number, round?: number): void;
  /** additive unlit glow drawn after lighting */
  glow(x: number, y: number, r: number, color: number, i: number): void;
  /** additive unlit line (beams, lightning, tracers) */
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, i: number): void;
}
export interface PostParams {
  time: number; rewind: number; /*0..1*/ hurt: number; lowHp: number; chroma: number; flash: number; flashColor: number;
  desat: number; biome: BiomeId; bossTint: number; underwater: number; crt: boolean; fade: number; /* 0..1 to black */ slow: number;
  shocks: { x: number; y: number; r: number; str: number }[]; // distortion rings in world units, max 6
}
export interface IRenderer {
  batch: IBatch;
  resize(cssW: number, cssH: number, dpr: number): void;
  setQuality(q: 0 | 1 | 2): void;
  /** call once when a new level/grid is shown (reupload all, pick parallax set) */
  setLevel(info: LevelInfo): void;
  begin(cam: CameraView): void;
  light(l: Light): void;
  /** heat/refraction sources handled internally from grid */
  end(grid: Grid, post: PostParams): void;
  stats: { draws: number; lights: number; chunks: number; ms: number };
}
