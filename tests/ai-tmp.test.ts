import { it } from 'vitest';
import { generateLevel } from '../src/sim/gen';
import { Grid } from '../src/sim/grid';
import { spawnEnemy, spawnProp } from '../src/sim/combat';
import { arena, addPlayer, step } from './ai-arena';
import { flowAt } from '../src/sim/ai/flowfield';
import { describeAI } from '../src/sim/ai';
it('levels', () => {
  for (const [seed, floor] of [[1, 1], [2, 2], [3, 4], [4, 5], [5, 7], [6, 8]]) {
    const L = generateLevel(seed, floor, 0), w = arena(L.info.biome, floor); w.grid = Grid.fromLevel(L.mat, L.aux); w.s.info = L.info;
    for (const p of L.props) spawnProp(w, p.type, p.x, p.y, p.rope, p.data);
    const N = L.enemies.length; console.log('F', floor, 'enemies', N, 'props', L.props.length);
    const p = addPlayer(w, L.info.spawn.x, L.info.spawn.y);
    for (const e of L.enemies) spawnEnemy(w, e.type, e.x, e.y, e.elite);
    let ms = 0, t = 0; for (; t < 300; t++) { const a = performance.now(); step(w); ms += performance.now() - a; }
    console.log(' asleep step ms', (ms / 300).toFixed(2), 'left', w.s.enemies.length);
    const pick = w.s.enemies.filter((e) => ['husk', 'sentinel', 'sapper', 'skitter', 'alchemist'].includes(e.type)).slice(0, 14);
    for (const e of pick) {
      const all = w.s.enemies; w.s.enemies = [e]; const f = w.s.flow!; void f; p.x = e.x; p.y = e.y; e.bb.sleep = 0;
      // player at another enemy's location ~150-300 away
      const o = L.enemies.map((q) => ({ q, d: Math.hypot(q.x - e.x, q.y - e.y) })).filter((q) => q.d > 120 && q.d < 300)[0]; if (!o) { w.s.enemies = all; continue; }
      p.x = o.q.x; p.y = o.q.y - 4; p.hp = 1e6; w.s.flow = null; let min = 9e9, at = -1, start = 0; const x0 = e.x, y0 = e.y;
      for (let k = 0; k < 900 && e.hp > 0; k++) { e.alert = 1; e.bb.sx = p.x; e.bb.sy = p.y; step(w); const d = Math.hypot(p.x - e.x, p.y - e.y); if (k === 1) start = flowAt(w.s.flow!.ground, e.x, e.y + e.h / 2 - 3); if (d < min) min = d; if (d < 40 && at < 0) at = k; }
      console.log('  ', e.type, 'd0', o.d.toFixed(0), 'flow', start, 'min', min.toFixed(0), 'reached@', at, 'end', e.hp > 0 ? describeAI(e) : 'DEAD', 'moved', Math.hypot(e.x - x0, e.y - y0).toFixed(0), at < 0 ? `at ${e.x | 0},${e.y | 0} player ${p.x | 0},${p.y | 0} flow ${flowAt(w.s.flow!.ground, e.x, e.y + e.h / 2 - 3)}` : '');
      if (at < 0 && e.hp > 0 && e.type === 'husk') { let o = ''; for (let y = Math.min(e.y, Math.max(e.y - 60, p.y)) - 20; y < e.y + 40; y += 4) { for (let x = e.x - 90; x < e.x + 90; x += 2) { const m = w.grid.get(x, y); o += Math.abs(x - e.x) < 2 && Math.abs(y - e.y) < 8 ? 'E' : Math.abs(x - p.x) < 4 && Math.abs(y - p.y) < 9 ? 'P' : m === 0 ? '.' : m === 23 ? '=' : w.grid.solid(x, y) ? '#' : '~'; } o += '\n'; } console.log(o); }
      w.s.enemies = all;
    }
  }
}, 100000);
