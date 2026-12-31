import { HISTORY_STEP } from '../core/constants';
import { lerp } from '../core/dmath';
import { Btn, type IWorld, type PlayerEnt } from '../core/types';
import { fire, specOf } from './weapons';

/** path = x,y,aim,b per HISTORY_STEP, oldest first */
export function spawnEcho(w: IWorld, p: PlayerEnt, path: number[]): void {
  if (path.length < 8) return;
  w.s.echoes.push({ id: w.newId(), owner: p.idx, path, t: 0, dmg: p.stats.echo, x: path[0], y: path[1], px: path[0], py: path[1], aim: path[2], cd: 0 });
  w.emit({ t: 'echo', x: path[0], y: path[1], who: p.idx, n: path.length / 4 * HISTORY_STEP });
}
export function stepEchoes(w: IWorld): void {
  const s = w.s; let gone = false;
  for (const e of s.echoes) {
    const n = e.path.length / 4, k = Math.floor(e.t / HISTORY_STEP), p = s.players[e.owner];
    if (k >= n - 1 || !p) { gone = true; e.cd = -1; w.emit({ t: 'echo', x: e.x, y: e.y, who: e.owner, n: 0 }); continue; }
    const f = (e.t % HISTORY_STEP) / HISTORY_STEP, a = k * 4, b = a + 4;
    e.x = lerp(e.path[a], e.path[b], f); e.y = lerp(e.path[a + 1], e.path[b + 1], f); e.aim = e.path[a + 2];
    if (e.cd > 0) e.cd--;
    if (e.cd <= 0 && (e.path[a + 3] & Btn.ATTACK)) {
      const o = specOf(p, 'weapon'); if (o) e.cd = fire(w, p, 'weapon', o.spec, o.mul, { x: e.x, y: e.y - 3, aim: e.aim, mul: e.dmg, echo: true });
    }
    e.t++;
  }
  if (gone) s.echoes = s.echoes.filter((e) => e.cd >= 0);
}
