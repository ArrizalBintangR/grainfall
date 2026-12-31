# Sim notes
- `w.events` is a fresh array each tick; constructor events (`floor`) exist before the first step. Boss death emits `interact` s:'exitOpen' who:-1.
- `w.s` is replaced on load/rewind: never hold entity refs across ticks. `w.grid` object persists across floors.
- Rewind: 2 chrono per real tick, fresh press and ≥6 chrono. Death: phase stays 'play' up to 90 ticks when chrono ≥60 (last chance).
- `Hit.proc:true` = secondary damage. `explode(team 2)` scales floor-1 damage itself.
- `hurt.s`='hit'|'dot'; `swing`: id=combo step, x2=arc, s='weapon'|'tool'|'echo'; parry = `impact` s:'parry'. `c:5` from all players ends the run.
- Level cache: `preloadLevel(seed,floor,loop)`, `primeLevel(seed,floor,loop,lvl)` (worker).
- Tuning: MOVE (player.ts), TUNE (combat.ts), PROPS (props.ts), COMBO_MUL (weapons.ts).
- Rewind undoes XP, level and grains (otherwise re-killing farms XP); chrono stays spent.
