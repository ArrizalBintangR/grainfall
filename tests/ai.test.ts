import { describe, expect, it } from 'vitest';
import { M } from '../src/core/materials';
import { act, cond, cooldown, FAIL, invert, OK, par, repeat, RUN, sel, seq, tree, type BTCtx, type BTStatus } from '../src/sim/ai/bt';
import { choose, curve, score, use } from '../src/sim/ai/utility';
import { plan, type GoapAction } from '../src/sim/ai/goap';
import { fsmTick } from '../src/sim/ai/fsm';
import { computeFlow, flowAt, flowTarget, UNREACHABLE } from '../src/sim/ai/flowfield';
import { Fact, SAPPER_ACTIONS } from '../src/sim/ai/sapper';
import { lob } from '../src/sim/ai/common';
import { describeAI, updateAIGlobal } from '../src/sim/ai';
import { hurtEnemy, spawnEnemy, spawnProp } from '../src/sim/combat';
import { ENEMIES } from '../src/data/enemies';
import { addPlayer, arena, digest, FLOOR, step, X0, X1, Y0 } from './ai-arena';

const ctx = (): BTCtx => ({ mem: {}, tick: 0, trace: '' });
const leaf = (label: string, r: () => BTStatus, log?: string[]) => act<BTCtx>(label, () => { log?.push(label); return r(); });

describe('behaviour tree', () => {
  it('sequence remembers its running child, survives a JSON round trip', () => {
    const log: string[] = []; let b: BTStatus = RUN;
    const t = tree(sel<BTCtx>('root', seq('s', leaf('a', () => OK, log), leaf('b', () => b, log), leaf('c', () => OK, log)))), c = ctx();
    expect(t.run(c)).toBe(RUN); expect(c.trace).toBe('s>b');
    c.mem = JSON.parse(JSON.stringify(c.mem)); b = OK;
    expect(t.run(c)).toBe(OK); expect(log).toEqual(['a', 'b', 'b', 'c']); expect(c.mem).toEqual({});
  });
  it('selector is reactive and halts what it interrupts', () => {
    let hi: BTStatus = FAIL, stopped = 0;
    const t = tree(sel<BTCtx>('', leaf('hi', () => hi), act('lo', () => RUN, () => { stopped++; }))), c = ctx();
    expect(t.run(c)).toBe(RUN); hi = OK; expect(t.run(c)).toBe(OK); expect(stopped).toBe(1); expect(c.mem).toEqual({});
  });
  it('parallel, inverter, repeat', () => {
    let n = 0; const p = tree(par<BTCtx>('', 2, leaf('x', () => OK), leaf('y', () => FAIL), leaf('z', () => (++n > 2 ? OK : RUN)))), c = ctx();
    expect([p.run(c), p.run(c), p.run(c)]).toEqual([RUN, RUN, OK]);
    expect(tree(par<BTCtx>('', 2, leaf('x', () => FAIL), leaf('y', () => FAIL), leaf('z', () => RUN))).run(ctx())).toBe(FAIL);
    expect(tree(invert<BTCtx>(cond('', () => true))).run(ctx())).toBe(FAIL);
    const r = tree(repeat<BTCtx>(3, leaf('q', () => OK))), d = ctx(); expect([r.run(d), r.run(d), r.run(d)]).toEqual([RUN, RUN, OK]);
  });
  it('cooldown blocks until it elapsed, also after an interruption', () => {
    const c = ctx(), t = tree(cooldown<BTCtx>(10, leaf('q', () => OK)));
    expect(t.run(c)).toBe(OK); expect(t.run(c)).toBe(FAIL); c.tick = 10; expect(t.run(c)).toBe(OK);
    let hi = false; const c2 = ctx(), t2 = tree(sel<BTCtx>('', cond('', () => hi), cooldown(10, leaf('q', () => RUN)), leaf('z', () => OK)));
    expect(t2.run(c2)).toBe(RUN); hi = true; t2.run(c2); hi = false; expect(t2.run(c2)).toBe(OK); c2.tick = 11; expect(t2.run(c2)).toBe(RUN);
  });
});

describe('utility', () => {
  it('curves stay in 0..1 and have the promised shape', () => {
    for (const f of [curve.linear(3, -1), curve.quad(), curve.invQuad(), curve.inverse(), curve.step(0.5), curve.logistic(10, 0.5), curve.logistic(-10, 0.5), curve.bell(0.4, 0.3)])
      for (let x = -0.5; x <= 1.5; x += 0.05) { const y = f(x); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(1); }
    expect(curve.logistic(10, 0.5)(0.5)).toBeCloseTo(0.5); expect(curve.logistic(10, 0.5)(0.9)).toBeGreaterThan(0.85); expect(curve.logistic(-10, 0.5)(0.9)).toBeLessThan(0.15);
    expect(curve.bell(0.4, 0.3)(0.4)).toBe(1); expect(curve.bell(0.4, 0.3)(0.71)).toBe(0);
  });
  it('a zero consideration vetoes; more considerations are compensated; inertia keeps ties', () => {
    const k = (v: number) => use(() => v, curve.linear());
    expect(score({ name: 'a', weight: 1, when: [k(1), k(0)] }, 0)).toBe(0);
    expect(score({ name: 'a', weight: 1, when: [k(0.8), k(0.8), k(0.8)] }, 0)).toBeGreaterThan(0.512);
    const acts = [{ name: 'a', weight: 1, when: [k(0.5)] }, { name: 'b', weight: 0.95, when: [k(0.5)] }];
    expect(choose(acts, 0).name).toBe('a'); expect(choose(acts, 0, 'b').name).toBe('b');
  });
});

describe('goap', () => {
  it('finds optimal plans (vs exhaustive search on random domains)', () => {
    let seed = 5; const rnd = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    let solvable = 0;
    for (let k = 0; k < 200; k++) {
      const acts: GoapAction<null>[] = Array.from({ length: 7 }, (_, i) => { const c = 1 + rnd(9), set = 1 << rnd(6); return { name: 'a' + i, need: rnd(3) ? 1 << rnd(6) : 0, not: 0, set, clear: rnd(4) ? 0 : (1 << rnd(6)) & ~set, cost: () => c }; });
      const start = rnd(4), goal = { name: 'g', mask: (1 << rnd(6)) | (1 << rnd(6)) };
      const best = new Array(64).fill(Infinity); best[start] = 0; // Bellman-Ford
      for (let i = 0; i < 64; i++) for (let s = 0; s < 64; s++) if (best[s] < Infinity) for (const a of acts) if ((s & a.need) === a.need) { const t = (s & ~a.clear) | a.set; best[t] = Math.min(best[t], best[s] + a.cost(null)); }
      const opt = Math.min(...best.filter((_, s) => (s & goal.mask) === goal.mask)), r = plan(acts, start, goal, null, 4096);
      if (opt === Infinity) expect(r).toBeNull(); else { solvable++; expect(r!.cost).toBe(opt); let s = start; for (const n of r!.steps) { const a = acts.find((o) => o.name === n)!; expect(s & a.need).toBe(a.need); s = (s & ~a.clear) | a.set; } expect(s & goal.mask).toBe(goal.mask); }
    }
    expect(solvable).toBeGreaterThan(50);
  });
  it('sapper reasons through walls', () => {
    const c = { d: 100 } as never, kill = { name: 'Kill', mask: Fact.TARGET_DEAD };
    expect(plan(SAPPER_ACTIONS, Fact.BARREL_NEAR | Fact.HAS_BOMB, kill, c)!.steps).toEqual(['GetBarrel', 'PlantBomb', 'ThrowBomb']);
    expect(plan(SAPPER_ACTIONS, Fact.HAS_BOMB, kill, c)!.steps).toEqual(['DigThrough', 'ThrowBomb']);
    expect(plan(SAPPER_ACTIONS, Fact.LOS | Fact.ROUTE | Fact.LANTERN | Fact.HAS_BOMB, kill, c)!.steps).toEqual(['CutLanternRope']);
  });
});

it('fsm runs enter/exit once per transition', () => {
  const log: string[] = [], h = { fsm: 'a', ft: 0 };
  const m = { a: { tick: (_: null, t: number) => (t >= 1 ? 'b' : undefined), exit: () => { log.push('-a'); } }, b: { enter: () => { log.push('+b'); }, tick: () => undefined } };
  for (let i = 0; i < 4; i++) fsmTick(m, h, null);
  expect(log).toEqual(['-a', '+b']); expect(h).toEqual({ fsm: 'b', ft: 2 });
});

it('lob hits its target', () => {
  for (const [dx, dy] of [[80, 10], [-90, -30], [120, 0], [40, 60]]) {
    const a = lob(dx, dy, 3.4, 0.07); let x = 0, y = 0, vy = Math.sin(a) * 3.4, best = 99; const vx = Math.cos(a) * 3.4;
    for (let i = 0; i < 120; i++) { vy += 0.07; x += vx; y += vy; best = Math.min(best, Math.hypot(x - dx, y - dy)); } expect(best).toBeLessThan(6);
  }
});

describe('flow field', () => {
  it('descends around walls; ground cannot fly', () => {
    const w = arena('amber', 1, (g) => {
      for (let y = 300; y < FLOOR; y++) for (let x = 496; x < 504; x++) g.set(x, y, M.STONE); // 100 high wall
      for (let y = 240; y < 248; y++) for (let x = 320; x < 400; x++) g.set(x, y, M.STONE);   // unreachable high shelf
    });
    addPlayer(w, 600); const f = computeFlow(w);
    expect(flowAt(f.air, 600, FLOOR - 9)).toBeLessThanOrEqual(6);
    let x = 420, y = FLOOR - 9, n = 0; while (flowAt(f.air, x, y) > 6 && n++ < 200) { const t = flowTarget(f.air, x, y, 1)!; expect(flowAt(f.air, t.x, t.y)).toBeLessThan(flowAt(f.air, x, y)); x = t.x; y = t.y; }
    expect(flowAt(f.air, x, y)).toBeLessThanOrEqual(6);
    expect(flowAt(f.ground, 420, FLOOR - 5)).toBe(UNREACHABLE);          // wall is too high to jump
    expect(flowAt(f.ground, 560, FLOOR - 5)).toBeLessThan(40);
    expect(flowAt(f.air, 10, 10)).toBe(UNREACHABLE);
    const p = w.s.players[0]; p.x = 420; const g = computeFlow(w); expect(flowAt(g.ground, 360, 236)).toBeLessThan(UNREACHABLE); // but can drop down
  });
  it('rebuild is staggered, replaces objects, and is cheap', () => {
    const w = arena(); addPlayer(w, 600); updateAIGlobal(w); const a = w.s.flow!; w.s.tick = 20; updateAIGlobal(w); const b = w.s.flow!;
    expect(b).not.toBe(a); expect(b.ground).toBe(a.ground); w.s.tick = 30; updateAIGlobal(w); expect(w.s.flow!.air).toBe(b.air);
    const t = performance.now(); for (let i = 0; i < 100; i++) computeFlow(w); console.log('flow air+ground ms', (performance.now() - t) / 100);
  });
});

const finite = (o: unknown): boolean => (typeof o === 'number' ? Number.isFinite(o) : o && typeof o === 'object' ? Object.values(o).every(finite) : true);
const STATES = 'idle,move,chase,windup,attack,recover,flee,throw,cast,cover,crawl,pounce,stunned,fly,dive,burrow,erupt,sweep,slam,volley,dormant,shield,plant,carry'.split(',');
function pool(g: { set(x: number, y: number, m: number): void }): void { for (let y = FLOOR; y < FLOOR + 40; y++) for (let x = 330; x < 450; x++) g.set(x, y, M.WATER); }

describe('every enemy', () => {
  for (const id of Object.keys(ENEMIES)) it(`${id}: 1200 ticks, plain data, known states, attacks, deterministic`, () => {
    const run = (): { d: string; states: Set<string>; hits: number } => {
      const biome = ENEMIES[id].biomes[0], w = arena(biome, 1, id === 'eel' ? pool : undefined);
      const p = addPlayer(w, id === 'eel' ? 440 : 520), e = spawnEnemy(w, id, id === 'eel' ? 400 : 440, id === 'eel' ? FLOOR + 14 : ENEMIES[id].boss ? 320 : FLOOR - 12);
      const states = new Set<string>(); let hits = 0;
      for (let t = 0; t < 1200; t++) {
        step(w, { vx: Math.floor(t / 150) % 4 === 1 ? 1 : Math.floor(t / 150) % 4 === 3 ? -1 : 0, jump: t % 200 === 60 });
        for (const o of w.s.enemies) { expect(STATES).toContain(o.state); states.add(o.state); }
        hits += w.events.filter((v) => v.t === 'hurt').length;
        if (t % 50 === 0) { expect(finite(w.s.enemies)).toBe(true); expect(JSON.parse(JSON.stringify(e.bb))).toEqual(JSON.parse(JSON.stringify(e.bb))); }
        if (t === 0) e.alert = 1;
      }
      expect(describeAI(e).length).toBeGreaterThan(4); expect(p.x).toBeGreaterThan(0);
      return { d: digest(w), states, hits };
    };
    const a = run(), b = run(); expect(a.d).toBe(b.d);
    console.log(id.padEnd(11), 'hits', a.hits, [...a.states].join(' '));
    expect(a.hits, 'never hurt the player').toBeGreaterThan(0);
  });
});

describe('bosses', () => {
  for (const [id, last] of [['boss_moth', 2], ['boss_worm', 2], ['boss_clock', 3]] as const) it(`${id} reaches phase ${last} and dies`, () => {
    const w = arena(ENEMIES[id].biomes[0], ENEMIES[id].minFloor); addPlayer(w, 560); const e = spawnEnemy(w, id, 480, 320), seen = new Set<string>(); let healed = false, prev = e.hp;
    for (let t = 0; t < 9000 && e.hp > 0; t++) {
      step(w, { vx: t % 300 < 150 ? 1 : -1, jump: t % 90 === 0 });
      if (t > 200 && t % 10 === 0 && e.hp > 0) hurtEnemy(w, e, { dmg: e.maxHp / 220, kx: 0, ky: 0, el: 'phys', team: 0 });
      if (e.hp > prev + e.maxHp * 0.01) healed = true; prev = e.hp;
      for (const v of w.events) if (v.t.startsWith('boss')) seen.add(v.t + (v.t === 'bossPhase' ? v.n : ''));
      expect(e.x).toBeGreaterThan(X0 - 20); expect(e.x).toBeLessThan(X1 + 20); expect(e.y).toBeGreaterThan(Y0 - 20);
    }
    expect(seen).toContain('bossIntro'); expect(seen).toContain('bossPhase' + last); expect(e.hp).toBeLessThanOrEqual(0);
    if (id === 'boss_clock') expect(healed).toBe(true);
    if (id === 'boss_moth') { step(w); expect(w.s.enemies.length).toBe(0); }
  });
});

describe('systemic behaviour', () => {
  it('moths die in fire', () => {
    const w = arena('amber', 1, (g) => { for (let y = 340; y < 380; y++) for (let x = 440; x < 470; x++) g.set(x, y, M.COAL); }); addPlayer(w, 560, 300);
    const e = spawnEnemy(w, 'moth', 480, 330); let close = 999;
    for (let t = 0; t < 400; t++) { w.grid.fill(452, 334, 5, M.FIRE, 0.8); step(w); close = Math.min(close, Math.abs(e.x - 452) + Math.abs(e.y - 337)); }
    expect(close).toBeLessThan(16);
  });
  it('sapper fetches powder and blows a wall open', () => {
    const w = arena('amber', 1, (g) => { for (let y = Y0; y < FLOOR; y++) for (let x = 496; x < 508; x++) g.set(x, y, M.BRICK); }); addPlayer(w, 580);
    const e = spawnEnemy(w, 'sapper', 420, FLOOR - 9); spawnProp(w, 'barrel_powder', 390, FLOOR - 8); e.bb.sleep = 0;
    const acts = new Set<string>(); let boom = false;
    for (let t = 0; t < 900 && !boom; t++) { if (e.hp > 0 && t < 700) e.alert = 1; step(w); acts.add(e.bb.trace); boom = w.events.some((v) => v.t === 'explode' && Math.abs(v.x - 495) < 30); }
    expect([...acts]).toEqual(expect.arrayContaining(['GetBarrel', 'PlantBomb'])); expect(boom).toBe(true); let left = 0; for (let x = 496; x < 508; x++) for (let y = 380; y < 396; y++) if (w.grid.get(x, y) === M.BRICK) left++; expect(left).toBeLessThan(20);
  });
  it('husk climbs ledges and drops through planks to reach the player', () => {
    for (const up of [true, false]) {
      const w = arena('amber', 1, (g) => { for (let x = 440; x < 520; x++) for (let y = 0; y < 2; y++) { g.set(x, 364 + y, M.PLANK); g.set(x + 30, 326 + y, M.PLANK); } });
      const p = addPlayer(w, 520, up ? 316 : FLOOR - 9), e = spawnEnemy(w, 'husk', up ? 360 : 500, up ? FLOOR - 9 : 316); e.bb.sleep = 0; let best = 999;
      for (let t = 0; t < 900; t++) { e.alert = 1; e.bb.sx = p.x; e.bb.sy = p.y; step(w); best = Math.min(best, Math.hypot(e.x - p.x, e.y - p.y)); }
      expect(best, up ? 'up' : 'down').toBeLessThan(24);
    }
  });
  it('skitter climbs walls and ceilings', () => {
    const w = arena(), e = spawnEnemy(w, 'skitter', 330, FLOOR - 8); addPlayer(w, 900, 100); const n = new Set<string>();
    e.face = -1; e.bb.tx = -1;
    for (let t = 0; t < 1500; t++) { e.bb.sleep = 0; if (e.bb.fsm === 'crawl' && e.bb.ft % 150 > 140) e.bb.ft = 0; step(w); n.add(e.bb.nx + ',' + e.bb.ny); }
    expect(n.size).toBeGreaterThanOrEqual(3); expect(n).toContain('1,0'); expect(n).toContain('0,1');
  });
  it('40 awake enemies are cheap', () => {
    const w = arena('kiln', 5); addPlayer(w, 500); const ids = ['husk', 'moth', 'skitter', 'alchemist', 'sapper', 'sentinel', 'cinder', 'eel'];
    for (let i = 0; i < 40; i++) spawnEnemy(w, ids[i % 8], 320 + i * 9, ENEMIES[ids[i % 8]].fly ? 300 : FLOOR - 12);
    let ms = 0; const N = 600;
    for (let t = 0; t < N; t++) { for (const e of w.s.enemies) e.hp = e.maxHp; const a = performance.now(); updateAIGlobal(w); for (const e of w.s.enemies) { e.alert = 1; e.bb.sleep = 0; } ms += performance.now() - a; step(w); }
    let upd = 0; const { updateEnemy } = AI; for (let t = 0; t < N; t++) { const a = performance.now(); updateAIGlobal(w); for (const e of w.s.enemies) if (e.hp > 0) updateEnemy(w, e); upd += performance.now() - a; w.s.tick++; }
    console.log('global ms/tick', ms / N, 'total ms/tick', upd / N, 'n', w.s.enemies.length); expect(upd / N).toBeLessThan(3);
  });
});
import * as AI from '../src/sim/ai';
