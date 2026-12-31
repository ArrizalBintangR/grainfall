# GRAINFALL

A 2D action roguelike inside a broken hourglass, where the sand is time. Buy gear, dive nine floors, rewind your mistakes.

**Play:** https://arrizalbintangr.github.io/grainfall/

## Controls

| | Keyboard and mouse | Gamepad |
|---|---|---|
| Move / drop through planks | A D / S + jump | Left stick |
| Jump (hold for higher) | W or Space | A |
| Attack / tool | J / K, or left / right mouse | X or RT / LT |
| Dash | L or Shift | B or RB |
| Rewind time (hold) | R or Q | LB |
| Interact / flask | F / E | Y / D-pad up |
| Debug overlay | F3 or ` | |

**Mac trackpad:** trackpad mode is on by default on Macs (Settings → Controls). J attacks the nearest visible enemy with no pointer needed, S aims down, W aims up when no enemy is near, and gliding a finger takes over the aim. Two-finger tap and Control-click also use the tool.

Touch controls appear on touch devices.

## Loop

Stall (shop and forge) → dive → pick 1 of 3 blessings per floor → bosses on floors 3, 6 and 9 → keep all grains and XP → Stall.
Permanent progress: level 1-30 and six gear tiers (Tin to Singular), each forgeable to +5. Winning unlocks harder, richer loops.

## What is inside

- **Feel:** fixed 60 Hz step with interpolation, coyote time, input buffering, variable jump, hitstop, trauma shake, knockback, squash and stretch, tweens and easing, camera dead zone, look-ahead and smoothing.
- **Graphics (WebGL2, no libraries, no asset files):** deferred normal-mapped lighting, ray-marched shadow maps, parallax, bloom, heat haze and other post effects, procedural skeletons, two-bone and FABRIK inverse kinematics, Verlet cloth and ropes.
- **World:** procedural levels with a reachability check, falling-sand simulation, destructible terrain, reactions between oil, fire, water, electricity, acid, gas and gunpowder.
- **AI:** state machines, behaviour trees, utility AI, GOAP, boids and flow fields.
- **Time and netcode:** the simulation is deterministic with copy-on-write snapshots, which power time rewind, echoes and rollback co-op (WebRTC with copy-paste invite codes, or two tabs). Try the Rollback lab in the Co-op menu.
- **Audio:** adaptive music and all effects synthesised with WebAudio.

## Development

```bash
npm ci && npm run dev
```

`npm test` runs the suite and `npm run build` makes the static site. Pushing to `main` deploys to GitHub Pages.
Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
