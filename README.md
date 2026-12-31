# GRAINFALL

A 2D action roguelike inside a broken hourglass, where the sand is time. Buy gear, dive nine floors, rewind your mistakes.

**Play:** https://arrizalbintangr.github.io/grainfall/

## Story

*Spoilers for all three bosses.* The game tells a shorter version as you play, and the Codex keeps it once you have earned it.

The great hourglass kept time for a whole city. A clockmaker built it, and he could not stand to see the last grain fall. So one night, with a single grain left, he reached in to stop it. The glass cracked, the city slid inside, and the grain never landed.

Now it is always the last second. The sand still falls, but it falls on streets, archives and furnaces, and it buries whoever stands still. People who gave up walking dried out into Husks. Everyone else lives in the Stall, a lit shop at the top of the glass, and pays for things in grains, because a grain is a moment and moments are all anyone has left.

### The divers

Divers are wicks: people whose hair burns slowly instead of their years. While it burns, they remember what the glass has undone, so they can pull a moment back and try it again. When it goes out, the sand carries them up to the Stall and somebody lights them again.

- **Tallow** burns orange and burns fast. They were the city's lamplighter, and the night the glass cracked they were one lamp short of finishing the round. They dive to light it. They talk to the lamps, and they count their steps out loud when they think nobody is listening.
- **Rill** burns blue and burns cold. They kept the water clocks in the lower cisterns and heard the crack before anyone else did. They reported it and nobody came. They dive to find out who read the report.

In co-op they go down together. Rill still says it is not a rescue.

### The tailor at the Stall

The merchant is a moth who chose thread over flame. They sew coats for divers, charge full price, and never ask what happened to the last coat. They hatched in the loft on the third floor and do not talk about their mother.

### Mother of Dust: floor 3, the Mother's Loft

She was an ordinary moth in the loft above the archive when time stopped. Her eggs could not hatch in a second that would not end, so she wrapped them in the only thing that still moved, which was dust. They hatched as dust. She has raised thousands of them and none has ever grown up.

She takes your lamp for a fire and believes you came to burn her children. Hurt her badly enough and she catches fire herself. The little ones fly to her, because she is the brightest thing they have ever seen.

### The Siltworm: floor 6, the Siltworm's Bed

The clockmaker bred it as a small, blind thing to eat the silt out of the pipes. Then the sand stopped running out, and there was no end to the meal. It ate the silt, then the pipes, then the lower city, and it grew around all of it. The lights along its body are the lamps of streets it swallowed.

It is not angry. It is still doing its job, and you are something in the pipe. Cut it in half and the tail goes on working without the head.

### The Horologist: floor 9, the Last Second

He is the clockmaker. He went to the bottom of the glass to mend it and has been mending himself instead, one part at a time. The left arm is brass now. The right still wears the sleeve of the coat he had on that night. His face is the dial he was proudest of, and his heart is a small hourglass he turns over whenever it runs low.

He never meant harm and will not hear that he did any. He knows every way you can lose, because he has watched them all, and when you finally hurt him he does what you do: he takes the moment back. He can do it only once.

Beat him and the last grain lands. For one breath the city hears a clock strike. Then the glass turns over, as an hourglass does, and the sand starts again, heavier than before. Rill read the name on the unopened report on the way out. It was his.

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
