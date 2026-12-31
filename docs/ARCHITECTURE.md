# GRAINFALL — architecture & design contract

**Pitch.** The world is the inside of a broken hourglass; its sand is time. You are **the Wick**, a small cloaked
diver whose head is a lantern. Buy gear at the Stall, dive 9 floors through collapsing, burnable, floodable,
diggable terrain, rewind time when it goes wrong, die, bank your Grains, come back stronger. Beat the Horologist
and *flip the hourglass* (loop +1: harder, richer).

**Stack.** TypeScript (strict), Vite, vitest. No runtime dependencies. WebGL2 + WebAudio + WebRTC. Static hosting (GitHub Pages).
All UI text is English. No external assets, fonts or network fetches: everything is generated in code.

## Core loop
Title → **Stall** (walkable hub: shop, forge, gate, co-op altar; gear can be tried live on dummies & terrain) → floor 1..9 (each: explore,
fight, loot GRAIN cells, optional chests/shrines, reach exit; blessing pick 1 of 3) → boss on 3/6/9 → death or win → summary (grains + XP banked,
100% kept) → Stall. After 150 s on a floor, sand pours from the ceiling and slowly floods the level.
Two clear progress tracks: **persistent** Level 1–30 (XP) + gear Tier I–VI with a visible POWER number + forge +0..+5;
**per-run** blessings. Tier VI gear is meant to be gloriously overpowered; loops give it something to chew on.

## The one big idea: determinism
`src/sim`, `src/core`, `src/data` form a pure deterministic simulation: fixed 60 Hz, plain-data state, cheap copy-on-write snapshots.
Time rewind (gameplay), rollback netcode, echoes and tests all use `World.save/load/step`. Rules for sim code:
- No Math.random/sin/cos/tan/atan2/pow/exp/log/hypot, `**`, Date, performance, DOM. Use core/dmath + `w.rng`. (sqrt/abs/floor/ceil/round/trunc/min/max/sign/imul ok.) `tests/determinism-lint.test.ts` greps for this.
- All mutable state lives in `w.s` (plain JSON-able) or `w.grid`. No module-level mutable state that affects results (scratch buffers ok).
- `w.s.info` and `w.s.flow` are immutable refs: replace, never mutate.
- Never import from render/view/audio/ui/app/net. Talk outward only via `w.emit(event)`.
- Iterate arrays in order; remove dead entities by filtering at the end of the tick.
- Entity ids via `w.newId()`.

## Coordinates
1 unit = 1 sand cell. y down. Entities' x,y = hitbox centre. View ≈ 384×216 units. World 1024×640. Velocities are units/tick, times ticks, angles rad (0 = right, +y down).

## Ownership (edit ONLY your files; others are being written in parallel right now)
| Agent | Files |
|---|---|
| SAND | src/sim/grid.ts, src/sim/sand.ts, tests/sand*.test.ts, tests/determinism-lint.test.ts, dev/sand.html/.ts |
| GEN | src/sim/gen/**, tests/gen*.test.ts |
| SIM | src/sim/{world,physics,combat,player,weapons,projectiles,props,ropes,pickups,status,echo}.ts, tests/sim*.test.ts |
| AI | src/sim/ai/**, src/data/enemies.ts, tests/ai*.test.ts |
| RENDER | src/render/**, dev/render.html/.ts |
| VIEW | src/view/**, dev/view.html/.ts, tests/view*.test.ts |
| AUDIO | src/audio/**, dev/audio.html/.ts |
| META | src/data/{items,blessings,progression}.ts, src/ui/**, index.html <style>/shell, tests/meta*.test.ts, dev/ui.html/.ts |
| NET | src/net/**, src/app/**, src/main.ts, tests/net*.test.ts |
`src/core/**`, `docs/**`, configs belong to the lead. If a contract is wrong or missing something, message the lead ("main") and work around it locally; additive private helpers are fine.
**No git commands that change anything** (no add/commit/stash/checkout/reset); the lead commits. No npm installs. Dev-server ports: SAND 5201, RENDER 5205, VIEW 5206, AUDIO 5207, META 5208, NET 5209.
Kill only processes you started, by pid. The machine has 4 cores shared by 9 agents: run only your own test files (`npx vitest run tests/yours.test.ts`), not the full suite repeatedly.
Stubs throw 'stub' until their owner lands them: test with small fakes first, then against the real thing if it has landed when you finish. `npx tsc --noEmit | grep <your path>` must be clean.

## Cross-module class contracts (exact signatures)
```ts
// src/render/renderer.ts
export function createRenderer(canvas: HTMLCanvasElement, sprites: SpriteDef[]): IRenderer;   // throws Error('webgl2') if unsupported
// src/render/atlas.ts
export interface SpriteDef { id: string; w: number; h: number; /* world units */
  paint(c: CanvasRenderingContext2D, w: number, h: number): void;   // albedo; ctx pre-scaled so 1 = 1 world unit (ATLAS_SCALE=4)
  bump?(c: CanvasRenderingContext2D, w: number, h: number): void;   // greyscale height; default: luminance × rounded alpha distance. Renderer turns it into a normal map (Sobel)
  glow?(c: CanvasRenderingContext2D, w: number, h: number): void }  // emissive mask (black = none)
// src/view/sprites.ts
export const SPRITES: SpriteDef[];
// src/view/view.ts
export class View {
  constructor(r: IRenderer);
  reset(world: World, localIdx: number): void;                  // new world/level: snap camera, clear particles, renderer.setLevel. Also self-detects w.s.info change
  onEvents(ev: SimEvent[], world: World, localIdx: number): void;
  render(world: World, alpha: number, dtMs: number, localIdx: number, settings: Settings): void; // interpolates px,py→x,y by alpha
  screenToWorld(cssX: number, cssY: number): Pt;
  readonly cam: CameraView;
}
// src/audio/audio.ts
export class AudioEngine {
  unlock(): void;                                               // on first gesture
  setVolumes(master: number, music: number, sfx: number): void;
  setScene(s: 'title' | 'hub' | 'run' | 'dead' | 'win'): void;
  onEvents(ev: SimEvent[], world: World, localIdx: number): void;
  update(world: World | null, localIdx: number, dtMs: number): void;
  ui(name: 'hover' | 'click' | 'buy' | 'equip' | 'deny' | 'forge' | 'open' | 'close' | 'pick'): void;
}
// src/ui/ui.ts   (DOM overlay in <div id="ui">, canvas is <canvas id="game">)
export type Screen = 'none' | 'title' | 'shop' | 'forge' | 'reward' | 'summary' | 'pause' | 'settings' | 'net' | 'codex' | 'help' | 'unsupported';
export interface UIHooks {
  play(): void;                       // title → hub
  save(): SaveData; commit(s: SaveData): void; // get / persist+apply (hub loadout refresh)
  startRun(loop: number): void; pickOffer(n: 1|2|3): void; reroll(): void;
  toHub(): void; resume(): void; sfx(n: Parameters<AudioEngine['ui']>[0]): void;
  net: { hostCreate(): Promise<string>; hostAccept(answer: string): Promise<void>; join(offer: string): Promise<string>;
         tabHost(): void; tabJoin(): void; lab(latencyMs: number, jitterMs: number, lossPct: number): void; leave(): void; status(): NetStatus };
}
export interface NetStatus { mode: 'off'|'waiting'|'connected'|'lab'|'error'|'desync'; ping: number; rollbacks: number; maxDepth: number; delay: number; ahead: number; msg: string }
export interface RunSummary { won: boolean; floor: number; loop: number; ticks: number; kills: number; grains: number; xp: number; dmg: number; levelBefore: number; levelAfter: number; blessings: string[] }
export class UI {
  constructor(root: HTMLElement, hooks: UIHooks);
  screen: Screen; show(s: Screen, data?: any): void;  // summary takes RunSummary; reward takes PlayerEnt offers from updateHud's world
  updateHud(world: World | null, localIdx: number, x: { fps: number; simMs: number; prompt: string | null; net: NetStatus; debug: string[] }): void; // called every frame; diff DOM cheaply
  toast(msg: string, color?: string): void;
  /** touch controls: reads into this struct, NET merges it into PInput */
  touch: { active: boolean; b: number; aimX: number; aimY: number };
}
```
Prop semantics: INTERACT on `shop`/`forge`/`gate`/`net` (hub) emits event {t:'interact', s:<type>, who:idx}; app opens the matching screen. `exit` when `s.exitOpen` moves to `phase:'reward'` handled inside World.
World handles the full run itself: reward phase offers → all players picked → generateLevel(floor+1) → play. `phase:'dead'` when every player is dead, `phase:'won'` after floor 9 boss + exit. App reads phase and shows UI.

## Art direction
Dark, warm-vs-cool. Lamp amber `#ffb45a` against deep blue-violet dark `#120e1c`; sand gold; teal for time magic `#59f0d8`; ichor magenta `#c2386e`.
Silhouettes read first; light reveals normal-mapped detail. Biomes: *amber* (Amber Galleries: sandstone, wood, oil), *drowned* (Drowned Works: brick, metal, water, moss, ice), *kiln* (The Kiln: brick, metal, coal, lava, gunpowder).
UI: engraved brass & parchment-on-ink, crisp, no emoji, no purple-gradient clichés; icons are inline SVG or canvas.
Characters are procedural skeletons (IK, Verlet cloth, springs), not frame animation.

### Figure drawing rules (enforced by `tests/figures.test.ts`)
- Anatomy and clothing are filled, closed cubic Bezier paths only, built with `src/view/bezier.ts` (`mass`, `taper`, `lock`, `arm`/`skin`, `ribbon`, `drape`, `eye`, `bead`). `Pen` has no circle, box, capsule or line. Held items may be sprites; additive glows and trails are effects.
- Limbs are one tapered skin across both bones and start inside the torso. The whole figure must be one connected shape (cinder's orbiting rocks are the exception).
- No mirrored halves: hair, folds, eyes and shoulders differ side to side.
- No outline. Forms separate by value; where a line is needed it is a filled `taper`.
- Check in `dev/view.html`: `?scene=player|tiers|enemies|bosses`, `&flat=1` for unlit colour, `&sil=1` for solid black.

`IBatch.path` takes `[x0,y0, c1x,c1y,c2x,c2y,x,y, ...]`. The batch flattens it into segments in a float texture and the fragment shader does the non-zero fill, edge AA and a rounded normal, so paths are lit like sprites.

## Story text
All in-game story text is in `src/data/story.ts`. It is UI only and never enters the simulation. `BossNarrator` reads boss state instead of events, so rewind and rollback cannot repeat a line.
