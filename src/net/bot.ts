import { Btn, type PInput, type PlayerEnt, type WorldState } from '../core/types';
import { NAV, NAV_H, NAV_W } from '../core/constants';
import { datan2, TAU } from '../core/dmath';
import { IS_SOLID, M, MATS } from '../core/materials';
import type { Grid } from '../sim/grid';

/** Simple autopilot: drives the fake peer of the rollback lab, takes over for a vanished partner,
 *  and plays automated tests. Its decisions are inputs, so it needs no determinism. */
export interface BotWorld { s: WorldState; grid: Grid }
const HARD = 200;
export class Bot {
  private field = new Float32Array(NAV_W * NAV_H);
  private goalCell = -1;
  private builtFor: unknown = null;
  private n = 0;
  private stuck = 0;
  private lastX = 0; private lastY = 0;
  private rewind = 0;
  private dig = 0;
  constructor(private idx: number, private follow: number | null) {}

  next(w: BotWorld): PInput {
    const s = w.s, p = s.players[this.idx];
    this.n++;
    if (!p) return { b: 0, a: 0, c: 0 };
    if (s.phase === 'reward') return { b: 0, a: 0, c: !p.picked && this.n % 40 === 0 ? 1 : 0 };
    if (s.phase !== 'play' || p.hp <= 0) return { b: 0, a: 0, c: 0 };
    let b = 0, ang = p.face > 0 ? 0 : TAU / 2;
    const goal = this.goal(s, p), gd = Math.abs(goal.x - p.x) + Math.abs(goal.y - p.y);
    const near = this.follow !== null && gd < 34;
    if (!near) {
      const cell = this.cell(goal.x, goal.y);
      if (this.n % 45 === 1 || (cell !== this.goalCell && this.n % 10 === 0) || this.builtFor !== s.info) this.build(w.grid, cell, s.info);
      const t = this.ahead(p, 3), dx = t.x - p.x, dy = t.y - p.y;
      if (dx < -3) b |= Btn.LEFT; else if (dx > 3) b |= Btn.RIGHT;
      if (dy > 10) b |= Btn.DOWN;
      if (dy > 10 && this.stuck > 0) { // standing on the lip of the hole: feel for the edge, one side then the other
        b &= ~(Btn.LEFT | Btn.RIGHT); b |= Math.floor(this.n / 45) % 2 ? Btn.LEFT : Btn.RIGHT;
      }
      if (this.n % 20 === 0) {
        this.stuck = Math.abs(p.x - this.lastX) + Math.abs(p.y - this.lastY) < 5 ? this.stuck + 1 : 0;
        this.lastX = p.x; this.lastY = p.y;
        if (this.stuck >= 2) this.dig = 30;
      }
      const below = dy > 10; // way on is down: stay on the ground and drop, hopping would only carry us back over the hole
      const climb = dy < -5 || (this.stuck > 0 && !below) || this.stuck > 4;
      // hold for height, release so that wall and air jumps get a fresh edge
      if (climb && this.n % 26 < 18) b |= Btn.JUMP | (dy < -5 ? Btn.UP : 0);
      if (below && !climb && p.ground && this.onPlank(w.grid, p) && this.n % 12 < 2) b |= Btn.JUMP; // DOWN+JUMP drops through planks
      ang = datan2(dy, dx);
      if (this.dig > 0) { this.dig--; b |= Btn.ALT | (this.n % 4 < 2 ? Btn.ATTACK : 0); }
      if (this.stuck > 3 && this.n % 50 === 0) b |= Btn.DASH;
      if (gd < 24 && this.follow === null && this.n % 20 < 3) b |= Btn.INTERACT;
    }
    const e = this.threat(w, p);
    if (e) {
      ang = datan2(e.y - p.y, e.x - p.x);
      if (this.n % 8 < 6) b |= Btn.ATTACK;
      if (e.d < 26 && this.n % 90 === 0) b |= Btn.DASH;
    }
    const frac = p.hp / p.stats.maxHp;
    if (frac < 0.4 && p.flasks > 0 && this.n % 30 === 0) b |= Btn.FLASK;
    if (this.rewind > 0) { this.rewind--; b |= Btn.REWIND; } else if (frac < 0.3 && p.chrono > 90) this.rewind = 60;
    return { b, a: (Math.round((ang / TAU) * 4096) + 4096) & 4095, c: 0 };
  }

  private goal(s: WorldState, p: PlayerEnt): { x: number; y: number } {
    if (this.follow !== null && this.follow !== this.idx) { const o = s.players[this.follow]; if (o && o.hp > 0) return o; }
    if (!s.exitOpen) {
      let best: { x: number; y: number } | null = null, bd = Infinity;
      for (const e of s.enemies) { const d = Math.abs(e.x - p.x) + Math.abs(e.y - p.y) - (e.boss ? 1e5 : 0); if (e.hp > 0 && d < bd) { bd = d; best = e; } }
      if (best) return best;
    }
    return s.info.exit;
  }
  private onPlank(g: Grid, p: PlayerEnt): boolean {
    const y = p.y + p.h / 2 + 1;
    for (let x = p.x - p.w / 2; x <= p.x + p.w / 2; x++) if (g.get(x, y) === M.PLANK) return true;
    return false;
  }
  private threat(w: BotWorld, p: PlayerEnt): { x: number; y: number; d: number } | null {
    let best = null, bd = 150;
    for (const e of w.s.enemies) {
      if (e.hp <= 0) continue;
      const d = Math.sqrt((e.x - p.x) * (e.x - p.x) + (e.y - p.y) * (e.y - p.y));
      if (d < bd && w.grid.los(p.x, p.y - 3, e.x, e.y)) { bd = d; best = { x: e.x, y: e.y, d }; }
    }
    return best;
  }
  private cell(x: number, y: number): number {
    const cx = Math.max(0, Math.min(NAV_W - 1, Math.floor(x / NAV))), cy = Math.max(0, Math.min(NAV_H - 1, Math.floor(y / NAV)));
    return cy * NAV_W + cx;
  }
  /** Dijkstra from the goal over coarse cells; soft terrain is walkable at a digging price */
  private build(g: Grid, goal: number, info: unknown): void {
    this.goalCell = goal; this.builtFor = info;
    const cost = new Float32Array(NAV_W * NAV_H);
    for (let cy = 0; cy < NAV_H; cy++) for (let cx = 0; cx < NAV_W; cx++) {
      let c = 1;
      for (let y = -7; y <= 7; y += 7) for (let x = 1; x < 8; x += 3) {
        const m = g.get(cx * NAV + x, cy * NAV + 4 + y);
        if (IS_SOLID[m]) c += MATS[m].hardness > HARD ? 1000 : 1 + MATS[m].hardness / 25;
      }
      cost[cy * NAV_W + cx] = c;
    }
    const f = this.field.fill(1e9), buckets: number[][] = [[goal]];
    f[goal] = 0;
    for (let d = 0; d < buckets.length && d < 4000; d++) for (const i of buckets[d] ?? []) {
      if (Math.floor(f[i]) !== d) continue;
      const x = i % NAV_W, y = (i - x) / NAV_W;
      for (let k = 0; k < 4; k++) {
        const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= NAV_W || ny >= NAV_H) continue;
        const j = ny * NAV_W + nx, nd = f[i] + cost[j];
        if (nd < f[j]) { f[j] = nd; (buckets[Math.floor(nd)] ??= []).push(j); }
      }
    }
  }
  private ahead(p: PlayerEnt, steps: number): { x: number; y: number } {
    let i = this.cell(p.x, p.y);
    for (let k = 0; k < steps; k++) {
      const x = i % NAV_W, y = (i - x) / NAV_W; let b = i;
      if (x + 1 < NAV_W && this.field[i + 1] < this.field[b]) b = i + 1;
      if (x > 0 && this.field[i - 1] < this.field[b]) b = i - 1;
      if (y + 1 < NAV_H && this.field[i + NAV_W] < this.field[b]) b = i + NAV_W;
      if (y > 0 && this.field[i - NAV_W] < this.field[b]) b = i - NAV_W;
      i = b;
    }
    const x = i % NAV_W;
    return { x: x * NAV + 4, y: ((i - x) / NAV_W) * NAV + 4 };
  }
}
