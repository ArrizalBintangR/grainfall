import './ext';
import { FLOORS, HISTORY_MAX, HISTORY_STEP, PLAYER_H, SANDFALL_TICKS, WORLD_W } from '../core/constants';
import { hash01, lerp } from '../core/dmath';
import { M } from '../core/materials';
import { mixSeed, Rng } from '../core/rng';
import { Btn, NO_INPUT, type GridSnap, type HistEntry, type IWorld, type LevelData, type Loadout, type PInput, type PlayerEnt, type RunConfig, type SimEvent, type Snapshot, type WorldState } from '../core/types';
import { blessingById, rollOffers } from '../data/blessings';
import { updateAIGlobal, updateEnemy } from './ai/index';
import { explode, hurtPlayer, spawnEnemy, spawnProp } from './combat';
import { spawnEcho, stepEchoes } from './echo';
import { generateHub, generateLevel } from './gen/index';
import { Grid } from './grid';
import { moveBody } from './physics';
import { recompute, stepPickups } from './pickups';
import { bufferInput, makePlayer, MOVE, updatePlayer } from './player';
import { stepProjs } from './projectiles';
import { findInteract, interact, stepProps } from './props';
import { stepRopes } from './ropes';
import { stepSand } from './sand';
import { enemyStatus } from './status';

// ───────────────────────── level cache (pure function results) ─────────────────────────
interface Cached { key: string; lvl: LevelData; snap: GridSnap }
const cache: Cached[] = [];
function level(mode: 'hub' | 'run', seed: number, floor: number, loop: number): Cached {
  const key = mode === 'hub' ? 'hub' : `${seed}/${floor}/${loop}`;
  const i = cache.findIndex((c) => c.key === key);
  if (i >= 0) { const c = cache.splice(i, 1)[0]; cache.unshift(c); return c; }
  return insert(key, mode === 'hub' ? generateHub() : generateLevel(seed, floor, loop));
}
function insert(key: string, lvl: LevelData): Cached {
  const c = { key, lvl, snap: Grid.fromLevel(lvl.mat, lvl.aux).save() };
  cache.unshift(c); if (cache.length > 4) cache.pop();
  return c;
}
/** Hand over a level generated elsewhere (Web Worker). Must be the exact result of generateLevel(seed, floor, loop). */
export function primeLevel(seed: number, floor: number, loop: number, lvl: LevelData): void {
  const key = `${seed}/${floor}/${loop}`; if (!cache.some((c) => c.key === key)) insert(key, lvl);
}
/** Generate a floor ahead of time (e.g. while the reward screen is up) so the transition never hitches. */
export function preloadLevel(seed: number, floor: number, loop: number): void { level('run', seed, floor, loop); }

// ───────────────────────── state cloning ─────────────────────────
function plain(v: any): any {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) { const n = v.length, o = new Array(n); for (let i = 0; i < n; i++) { const q = v[i]; o[i] = q !== null && typeof q === 'object' ? plain(q) : q; } return o; }
  const o: any = {}; for (const k in v) { const q = v[k]; o[k] = q !== null && typeof q === 'object' ? plain(q) : q; } return o;
}
function map<T>(a: T[], f: (t: T) => T): T[] { const n = a.length, o = new Array<T>(n); for (let i = 0; i < n; i++) o[i] = f(a[i]); return o; }
/** Immutable by convention, thus shared: stats, loadout, blessings, offers, trail, proj spec, echo path, info, flow. */
export function cloneState(s: WorldState): WorldState {
  return {
    ...s, noise: { ...s.noise },
    players: map(s.players, (p) => ({ ...p, st: { ...p.st } })),
    enemies: map(s.enemies, (e) => ({ ...e, st: { ...e.st }, bb: plain(e.bb), seg: e.seg && e.seg.slice() })),
    projs: map(s.projs, (p) => ({ ...p, hit: p.hit.slice() })),
    props: map(s.props, (p) => ({ ...p, st: { ...p.st } })),
    pickups: map(s.pickups, (p) => ({ ...p })),
    ropes: map(s.ropes, (r) => ({ ...r, pts: r.pts.slice() })),
    echoes: map(s.echoes, (e) => ({ ...e })),
  };
}
const fbuf = new Float64Array(1), ibuf = new Uint32Array(fbuf.buffer);

/** The whole game simulation. Deterministic: same config + same inputs ⇒ same hash on every machine. */
export class World implements IWorld {
  s: WorldState; grid: Grid; rng: Rng; events: SimEvent[] = [];
  /** rewind history, oldest first. Entries are immutable. */
  hist: HistEntry[] = [];
  private readonly onBoom = (x: number, y: number, n: number): void => { explode(this, x, y, 5 + n / 4, 100, 5 + n * 0.3, 'fire', 2); };

  constructor(cfg: RunConfig) {
    this.rng = new Rng(mixSeed(cfg.seed, 0x51ed)); this.grid = new Grid();
    const info = null as unknown as WorldState['info'];
    this.s = {
      tick: 0, seed: cfg.seed, rng: this.rng.s, mode: cfg.mode, loop: cfg.loop, floor: 0, floorTick: 0, phase: 'play', phaseT: 0, hitstop: 0, nextId: 1,
      exitOpen: true, sandfall: 0, rewinding: 0, players: [], enemies: [], projs: [], props: [], pickups: [], ropes: [], echoes: [],
      noise: { x: 0, y: 0, t: -9999, r: 0 }, info, flow: null, stopT: 0,
    };
    cfg.players.forEach((c, i) => this.s.players.push(makePlayer(this.newId(), i, c, 0, 0)));
    this.enterFloor(cfg.mode === 'hub' ? 0 : Math.max(1, cfg.floor));
  }
  emit(e: SimEvent): void { this.events.push(e); }
  newId(): number { return this.s.nextId++; }

  private enterFloor(floor: number): void {
    const s = this.s, { lvl, snap } = level(s.mode, s.seed, floor, s.loop), info = lvl.info;
    this.grid.load(snap);
    s.floor = floor; s.floorTick = 0; s.info = info; s.flow = null; s.phase = 'play'; s.phaseT = 0; s.hitstop = 0; s.sandfall = 0; s.rewinding = 0;
    s.enemies = []; s.projs = []; s.props = []; s.pickups = []; s.ropes = []; s.echoes = []; s.noise = { x: 0, y: 0, t: s.tick - 9999, r: 0 };
    s.exitOpen = !info.boss; this.hist = [];
    s.players.forEach((p, i) => {
      p.x = p.px = info.spawn.x + (i ? 11 : 0); p.y = p.py = info.spawn.y; p.vx = p.vy = 0;
      p.state = 'fall'; p.stT = 0; p.invuln = 60; p.dashT = 0; p.lock = 0; p.jumping = false; p.liquid = 0; p.ground = false; p.wall = 0; p.offers = []; p.picked = false;
      p.st = { burn: 0, wet: 0, oiled: 0, shock: 0, frozen: 0, slow: 0, acid: 0 }; p.second = false; p.rewFree = 0; p.deadT = 0; p.trail = []; p.vote = false; p.buried = 0; p.flaskT = 0;
      moveBody(this, p);
    });
    for (const o of lvl.props) spawnProp(this, o.type, o.x, o.y, o.rope, o.data);
    if (s.mode === 'run' && !s.props.some((p) => p.type === 'exit')) spawnProp(this, 'exit', info.exit.x, info.exit.y + PLAYER_H / 2 - 15);
    for (const e of lvl.enemies) spawnEnemy(this, e.type, e.x, e.y, e.elite);
    this.emit({ t: 'floor', x: info.spawn.x, y: info.spawn.y, n: floor, s: info.name });
  }

  // ───────────────────────── tick ─────────────────────────
  /** advance exactly one tick. events is cleared at the start. inputs.length === players.length */
  step(inputs: PInput[]): void {
    this.events = [];
    const s = this.s; s.phaseT++;
    for (const l of [s.players, s.enemies, s.projs, s.props, s.pickups, s.echoes]) for (const b of l) { b.px = b.x; b.py = b.y; }
    if (s.phase === 'play' && this.rewindTick(inputs)) { this.s.tick++; return; }
    if (s.hitstop > 0) {
      s.hitstop--; s.players.forEach((p, i) => bufferInput(p, inputs[i] ?? NO_INPUT));
      stepSand(this.grid, s.tick, this.onBoom); s.tick++; return;
    }
    if (s.phase === 'play') this.playTick(inputs);
    else {
      s.players.forEach((p, i) => { p.prevB = (inputs[i] ?? NO_INPUT).b; });
      if (s.phase === 'dead') { this.enemiesTick(); for (const p of s.players) { p.vy = Math.min(4.5, p.vy + 0.27); p.vx *= 0.9; moveBody(this, p); } }
      if (s.phase === 'reward' && this.rewardTick(inputs)) { s.tick++; return; }
    }
    stepProjs(this); stepProps(this); stepPickups(this); stepRopes(this);
    if (s.phase === 'play') stepEchoes(this);
    stepSand(this.grid, s.tick, this.onBoom);
    if (s.enemies.some((e) => e.hp <= 0)) {
      const boss = s.enemies.some((e) => e.boss);
      s.enemies = s.enemies.filter((e) => e.hp > 0);
      if (boss && !s.enemies.some((e) => e.boss) && !s.exitOpen) { s.exitOpen = true; for (const p of s.props) if (p.type === 'exit') this.emit({ t: 'interact', x: p.x, y: p.y, s: 'exitOpen', who: -1, id: p.id }); }
    }
    if (s.phase === 'play') { this.sandfallTick(); s.floorTick++; this.deathCheck(); }
    if (s.phase === 'play' && s.tick % HISTORY_STEP === 0) {
      s.rng = this.rng.s; this.hist.push({ s: cloneState(s), g: this.grid.save() });
      if (this.hist.length > HISTORY_MAX) this.hist.shift();
    }
    s.tick++;
  }
  private playTick(inputs: PInput[]): void {
    const s = this.s; let exit = false;
    for (let i = 0; i < s.players.length; i++) {
      const p = s.players[i], inp = inputs[i] ?? NO_INPUT, pr = inp.b & ~p.prevB;
      updatePlayer(this, p, inp);
      if (p.hp > 0 && (pr & Btn.INTERACT) && interact(this, p)) exit = true;
      if (inp.c === 5) p.vote = true;
    }
    if (exit) { this.finishFloor(); return; }
    if (s.mode === 'run' && s.players.every((p) => p.vote)) { s.phase = 'dead'; s.phaseT = 0; return; }
    this.enemiesTick();
  }
  private enemiesTick(): void {
    const s = this.s; if (s.mode === 'hub' && s.enemies.length === 0) return;
    updateAIGlobal(this);
    for (let i = 0, n = s.enemies.length; i < n; i++) {
      const e = s.enemies[i]; if (e.hp <= 0) continue;
      enemyStatus(this, e); if (e.hp <= 0) continue;
      if (!e.boss && (e.st.frozen > 0 || e.st.shock > 18)) { e.vy = Math.min(4.5, e.vy + 0.27); e.vx *= 0.92; moveBody(this, e); }
      else updateEnemy(this, e);
    }
  }
  private deathCheck(): void {
    const s = this.s;
    if (s.players.some((p) => p.hp > 0)) return;
    if (s.mode === 'hub') { for (const p of s.players) { p.hp = p.stats.maxHp; p.state = 'fall'; p.x = p.px = s.info.spawn.x; p.y = p.py = s.info.spawn.y; p.invuln = 60; p.deadT = 0; } return; }
    // last chance: the hourglass can still be turned back
    if (s.players.some((p) => (p.deadT ?? 0) < MOVE.deathWindow && p.chrono >= MOVE.deathChrono && this.hist.length > 6)) return;
    if (s.players.every((p) => (p.deadT ?? 0) < MOVE.deathMin)) return;
    s.phase = 'dead'; s.phaseT = 0;
  }
  private finishFloor(): void {
    const s = this.s; s.phaseT = 0; s.hitstop = 0; s.projs = s.projs.filter((p) => p.team === 0);
    if (s.floor >= FLOORS) { s.phase = 'won'; this.emit({ t: 'win', x: s.info.exit.x, y: s.info.exit.y, n: s.loop }); return; }
    s.phase = 'reward';
    for (const p of s.players) { p.offers = rollOffers(this.rng, p.blessings, s.floor, 3); p.picked = p.offers.length === 0; if (s.floor % 3 === 0) p.rerolls++; }
  }
  /** true when the next floor was entered */
  private rewardTick(inputs: PInput[]): boolean {
    const s = this.s;
    s.players.forEach((p, i) => {
      const c = (inputs[i] ?? NO_INPUT).c; if (p.picked) return;
      if (c >= 1 && c <= 3 && p.offers[c - 1]) {
        const id = p.offers[c - 1]; p.blessings = [...p.blessings, id]; p.picked = true;
        const mh = p.stats.maxHp; recompute(p); if (p.hp > 0) p.hp += Math.max(0, p.stats.maxHp - mh);
        this.emit({ t: 'blessing', x: p.x, y: p.y, s: id, who: p.idx, color: blessingById(id)?.color });
      } else if (c === 4) {
        if (p.rerolls > 0) { p.rerolls--; p.offers = rollOffers(this.rng, p.blessings, s.floor, 3); } else this.emit({ t: 'nope', x: p.x, y: p.y, s: 'reroll', who: p.idx });
      }
    });
    if (!s.players.every((p) => p.picked)) return false;
    for (const p of s.players) {
      p.hp = p.hp > 0 ? Math.min(p.stats.maxHp, p.hp + p.stats.maxHp * 0.25) : p.stats.maxHp * 0.5;
      p.flasks = Math.min(p.stats.flaskMax, p.flasks + 1); p.chrono = p.stats.chronoMax; p.dashes = p.stats.dashes;
    }
    this.enterFloor(s.floor + 1); return true;
  }
  /** after SANDFALL_TICKS sand pours from ceilings, ever heavier */
  private sandfallTick(): void {
    const s = this.s, t = s.floorTick - SANDFALL_TICKS; if (s.mode === 'hub' || t < 0) return;
    const g = this.grid, alive = s.players.filter((p) => p.hp > 0); if (!alive.length) return;
    if (t === 0) this.emit({ t: 'sandfall', x: alive[0].x, y: alive[0].y - 80, n: 1, shake: 0.5 });
    s.sandfall = t + 1;
    if (t >= MOVE.timeUp && t % 60 === 0) { // out of time: waiting it out is not an option
      const f = Math.min(0.3, 0.01 + (t - MOVE.timeUp) / 60 * 0.002);
      for (const p of alive) hurtPlayer(this, p, { dmg: p.stats.maxHp * f, kx: 0, ky: 0, el: 'time', team: 2, proc: true });
    }
    const n = Math.min(14, 2 + Math.floor(t / 420)), epoch = Math.floor(t / 100), wide = 1 + Math.min(4, Math.floor(t / 1200));
    for (let i = 0; i < n; i++) {
      const p = alive[i % alive.length], near = i < alive.length * 2; let x = 0, y = 0, ok = false;
      for (let a = 0; a < 4 && !ok; a++) { // choked columns move on: wider around the player, then along the way to the exit
        const r = hash01(s.seed + a * 7919, epoch, i), f = a < 2 ? 0 : hash01(s.seed + a, i, epoch);
        x = Math.floor(lerp(p.x, s.info.exit.x, f) + (r - 0.5) * (a >= 2 ? 160 : near && a === 0 ? 180 : 700)); y = Math.floor(lerp(p.y, s.info.exit.y, f)) - 6;
        if (x < 4 || x > WORLD_W - 5 || g.solid(x, y)) continue;
        let k = 0; while (k < 240 && !g.solid(x, y)) { y--; k++; } // straight up to the ceiling
        ok = k >= 14 && k < 240;
      }
      if (!ok) continue;
      for (let q = -wide; q <= wide; q++) if (g.get(x + q, y + 1) === M.AIR && (q + s.tick) % 2 === 0) g.set(x + q, y + 1, M.SAND);
    }
  }

  // ───────────────────────── time rewind ─────────────────────────
  /** Two ticks of past per tick. Returns true while time runs backwards (nothing else is simulated). */
  private rewindTick(inputs: PInput[]): boolean {
    let s = this.s;
    let who = s.rewinding - 1;
    if (who < 0) {
      for (let i = 0; i < s.players.length; i++) {
        const p = s.players[i], b = (inputs[i] ?? NO_INPUT).b, fresh = (b & Btn.REWIND) !== 0 && (p.prevB & Btn.REWIND) === 0;
        if (this.hist.length > 1 && ((p.rewFree ?? 0) > 0 || (p.hp > 0 ? fresh && p.chrono >= 6 : (b & Btn.REWIND) !== 0 && (p.deadT ?? 0) > 6 && (p.deadT ?? 0) < MOVE.deathWindow && p.chrono >= MOVE.deathChrono))) { who = i; break; }
        if (fresh) { p.prevB |= Btn.REWIND; this.emit({ t: 'nope', x: p.x, y: p.y, s: 'rewind', who: i }); }
      }
      if (who < 0) return false;
      const p = s.players[who]; s.rewinding = who + 1; s.hitstop = 0; p.state = 'rewind'; p.stT = 0; p.trail = [p.x, p.y, p.aim, p.prevB]; p.dashT = 0;
      this.emit({ t: 'rewindStart', x: p.x, y: p.y, who, n: p.chrono });
    }
    let p = s.players[who];
    const inp = inputs[who] ?? NO_INPUT, free = (p.rewFree ?? 0) > 0;
    if (!this.hist.length || (!free && (!(inp.b & Btn.REWIND) || p.chrono <= 0))) { this.endRewind(who, inputs); return true; }
    if (free) p.rewFree!--; else p.chrono = Math.max(0, p.chrono - 2);
    const from = new Map<number, [number, number]>();
    for (const l of [s.players, s.enemies, s.projs, s.props, s.pickups]) for (const b of l) from.set(b.id, [b.x, b.y]);
    const k = p.stT % 3, t = p.stT;
    if (k !== 0) this.restore(this.hist.pop()!, who);
    s = this.s; p = s.players[who];
    if (k !== 2 && this.hist.length) this.lerpTo(this.hist[this.hist.length - 1].s, k === 0 ? 2 / 3 : 1 / 3);
    p.stT = t + 1;
    for (const l of [s.players, s.enemies, s.projs, s.props, s.pickups]) for (const b of l) { const f = from.get(b.id); if (f) { b.px = f[0]; b.py = f[1]; } else { b.px = b.x; b.py = b.y; } }
    s.players.forEach((q, i) => { q.prevB = (inputs[i] ?? NO_INPUT).b; });
    if (free && p.rewFree === 0) this.endRewind(who, inputs);
    return true;
  }
  /** Load a past state but keep what time magic must not undo. */
  private restore(h: HistEntry, who: number): void {
    const o = this.s, n = cloneState(h.s), c = o.players[who], past = n.players[who];
    this.grid.load(h.g);
    n.tick = o.tick; n.nextId = o.nextId; n.phaseT = o.phaseT; n.rewinding = o.rewinding; n.stopT = o.stopT; n.hitstop = 0;
    const trail = [past.x, past.y, past.aim, past.prevB, ...(c.trail ?? [])];
    n.players.forEach((q, i) => {
      const p = o.players[i], same = q.blessings === p.blessings && q.level === p.level && q.loadout === p.loadout;
      q.chrono = p.chrono; q.prevB = p.prevB; q.second = p.second; q.rewFree = p.rewFree; q.vote = p.vote; q.loadout = p.loadout;
      if (!same) recompute(q); else q.stats = p.stats;
      q.deadT = q.hp > 0 ? 0 : p.deadT;
      if (i === who) { q.state = 'rewind'; q.aim = p.aim; q.trail = trail; }
    });
    this.s = n;
  }
  private lerpTo(h: WorldState, f: number): void {
    const go = (a: { id: number; x: number; y: number }[], b: { id: number; x: number; y: number }[]): void => {
      let j = 0;
      for (const e of a) { // both lists are in id order
        while (j < b.length && b[j].id < e.id) j++;
        if (j < b.length && b[j].id === e.id) { e.x = lerp(e.x, b[j].x, f); e.y = lerp(e.y, b[j].y, f); }
      }
    };
    go(this.s.players, h.players); go(this.s.enemies, h.enemies); go(this.s.projs, h.projs); go(this.s.props, h.props); go(this.s.pickups, h.pickups);
  }
  private endRewind(who: number, inputs: PInput[]): void {
    const s = this.s, p = s.players[who], trail = p.trail ?? [];
    s.rewinding = 0; p.trail = []; p.rewFree = 0; p.stT = 0; p.prevB = (inputs[who] ?? NO_INPUT).b;
    this.emit({ t: 'rewindEnd', x: p.x, y: p.y, who, n: (trail.length / 4) * HISTORY_STEP, shake: 0.2 });
    if (p.hp <= 0) { p.state = 'dead'; return; }
    p.state = p.ground ? 'idle' : 'fall'; p.deadT = 0; p.invuln = Math.max(p.invuln, 30); p.ground = false;
    if (p.stats.rewindBlast > 0) explode(this, p.x, p.y, 64, 0, p.stats.rewindBlast * p.stats.damage, 'time', 0, p, 1.6);
    if (p.stats.echo > 0) spawnEcho(this, p, trail);
  }

  // ───────────────────────── outside interface ─────────────────────────
  /** hub only: swap gear live */
  setLoadout(idx: number, l: Loadout, level: number): void {
    const p = this.s.players[idx]; if (!p) return;
    p.loadout = l; p.level = level; recompute(p);
    p.hp = p.stats.maxHp; p.chrono = p.stats.chronoMax; p.flasks = p.stats.flaskMax; p.dashes = p.stats.dashes; p.jumpsLeft = p.stats.jumps; p.atkCd = p.toolCd = 0;
  }
  /** cheap (copy-on-write grid) */
  save(): Snapshot { this.s.rng = this.rng.s; return { s: cloneState(this.s), g: this.grid.save(), hist: this.hist.slice() }; }
  load(q: Snapshot): void {
    this.s = cloneState(q.s); this.rng.s = q.s.rng; this.grid.load(q.g); this.hist = q.hist.slice(); this.events = [];
  }
  hash(): number {
    const s = this.s; let h = (this.grid.hash() ^ this.rng.s) | 0;
    const i = (v: number): void => { h = Math.imul(h ^ v, 0x01000193); h ^= h >>> 15; };
    const f = (v: number): void => { fbuf[0] = v; i(ibuf[0]); i(ibuf[1]); };
    i(s.tick); i(s.floor); i(s.floorTick); i(s.nextId); i(s.hitstop); i(s.rewinding); i(s.phase.length); i(s.phaseT); i(this.hist.length);
    for (const p of s.players) { f(p.x); f(p.y); f(p.vx); f(p.vy); f(p.hp); f(p.chrono); i(p.xp); i(p.level); i(p.grains); i(p.kills); i(p.flasks); i(p.dashes); i(p.blessings.length); i(p.stT); }
    for (const e of s.enemies) { i(e.id); f(e.x); f(e.y); f(e.vx); f(e.vy); f(e.hp); i(e.stT); }
    for (const e of s.projs) { i(e.id); f(e.x); f(e.y); f(e.dmg); i(e.ttl); }
    for (const e of s.props) { i(e.id); f(e.x); f(e.y); f(e.hp); }
    for (const e of s.pickups) { i(e.id); f(e.x); f(e.y); }
    for (const r of s.ropes) { i(r.id); i(r.pts.length); f(r.pts[r.pts.length - 4]); f(r.pts[r.pts.length - 3]); }
    for (const e of s.echoes) { i(e.id); i(e.t); }
    return h >>> 0;
  }
  /** prop the player idx can press INTERACT on now (for UI prompt) */
  nearInteract(idx: number): { type: string; x: number; y: number } | null {
    const p = this.s.players[idx]; if (!p || this.s.phase !== 'play') return null;
    const o = findInteract(this, p); return o ? { type: o.type, x: o.x, y: o.y } : null;
  }
}
