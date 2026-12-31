# Sand engine notes
- Never write `grid.mat/aux` directly; use `set`/helpers, or call `g.touch(y*1024+x)` afterwards (snapshots, hashes, GPU uploads depend on it).
- `carve/fill/ignite/zap` consume `g.rng` (sim code only). `set/take/freeze`/reads do not.
- `chunkVer` only increases; `load()` bumps rewritten chunks. Snapshot arrays are immutable.
- `onBoom(x,y,n)` fires after the scan (safe to edit grid): max 3/tick, n 4..48. Good radius: `5+n/4`, `carve(...,100,true)`.
- `carve`: 60% power at the rim; statics crack over several hits (not metal); below half hardness nothing happens; leaves GRAIN/liquids; returned n counts dug cells.
- `zap`: charged = `aux>0` on WATER/METAL/ICHOR. Charged cells spark gas, oil, gunpowder.
- `raycast/los`: PLANK and GRAIN do not block; ≥10 smoke cells block los. `rectSolid/sample` include partially overlapped cells.
- FIRE aux>30 = anchored burning fuel, ≤30 loose flame. Burning WOOD/PLANK stop being solid immediately. Calm lava sleeps.
- Limits: wide pools level slowly, no U-tube pressure, unsupported statics do not fall.
