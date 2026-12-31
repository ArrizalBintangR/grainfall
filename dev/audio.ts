import { AudioEngine, type Scene, type UiSound } from '../src/audio/audio';
import { RECIPES, renderRecipe } from '../src/audio/bank';
import { renderNote } from '../src/audio/instruments';
import type { Inst } from '../src/audio/songs';
import { M } from '../src/core/materials';
import type { Element, SimEvent } from '../src/core/types';
import type { World } from '../src/sim/world';

// ── a minimal stand-in for the simulation ──
interface FakeOpts { floor: number; hp: number; liquid: number; rewinding: number; sandfall: number; enemies: number; boss: boolean; fire: boolean; phase: string }
function fakeWorld(o: FakeOpts): World {
  const biome = o.floor <= 3 ? 'amber' : o.floor <= 6 ? 'drowned' : 'kiln', p = { idx: 0, id: 1, x: 500, y: 300, w: 8, h: 18, hp: o.hp * 100, liquid: o.liquid, state: 'idle', stats: { maxHp: 100 }, loadout: {}, st: {} };
  const en = Array.from({ length: o.enemies }, (_, i) => ({ id: 10 + i, x: 560 + i * 20, y: 300, hp: 30, maxHp: 34, alert: 1, boss: false, elite: 0 })); if (o.boss) en.push({ id: 99, x: 600, y: 300, hp: 900, maxHp: 900, alert: 1, boss: true, elite: 0 });
  const grid = { get: (x: number, y: number) => (y > 330 ? M.STONE : o.fire && y > 315 && x > 540 && x < 640 ? M.FIRE : M.AIR), raycast: (x: number, y: number, dx: number, dy: number, d: number) => { const t = dy > 0 ? (330 - y) / dy : 1e9; return { hit: t < d, t: Math.min(t, d), x, y, nx: 0, ny: -1, mat: M.STONE }; } };
  return { s: { players: [p], enemies: en, rewinding: o.rewinding, hitstop: 0, sandfall: o.sandfall, floor: o.floor, loop: 0, seed: 1234, phase: o.phase, info: { biome } }, grid } as unknown as World;
}
const base: FakeOpts = { floor: 1, hp: 1, liquid: 0, rewinding: 0, sandfall: 0, enemies: 0, boss: false, fire: false, phase: 'play' };

// ── offline rendering through the real engine (used by the analysis script) ──
interface Job { scene: Scene; dur: number; floor?: number; intensity?: number; boss?: boolean; events?: [number, SimEvent][]; ui?: [number, UiSound][]; world?: [number, Partial<FakeOpts>][]; music?: number; sfx?: number; sceneAt?: [number, Scene][] }
async function render(j: Job): Promise<[Float32Array, Float32Array]> {
  const sr = 44100, ctx = new OfflineAudioContext(2, Math.ceil(j.dur * sr), sr), e = new AudioEngine(), o = { ...base, floor: j.floor ?? 1 }; let w = fakeWorld(o); e.setVolumes(1, j.music ?? 0.8, j.sfx ?? 0.9); e.attach(ctx, ctx.destination, true); e.setScene(j.scene);
  e.forceIntensity = j.intensity ?? null; e.forceBoss = !!j.boss; const ev = [...(j.events ?? [])], ui = [...(j.ui ?? [])], wc = [...(j.world ?? [])], sc = [...(j.sceneAt ?? [])], q = 0.02;
  const step = (t: number): void => { while (wc.length && wc[0][0] <= t) { Object.assign(o, wc.shift()![1]); w = fakeWorld(o); } while (sc.length && sc[0][0] <= t) e.setScene(sc.shift()![1]); const now: SimEvent[] = []; while (ev.length && ev[0][0] <= t) now.push(ev.shift()![1]); while (ui.length && ui[0][0] <= t) e.ui(ui.shift()![1]); e.onEvents(now, w, 0); e.update(j.scene === 'title' ? null : w, 0, q * 1000); };
  step(0); for (let i = 1; i * q < j.dur; i++) void ctx.suspend(i * q).then(() => { step(i * q); void ctx.resume(); });
  const b = await ctx.startRendering(); return [b.getChannelData(0), b.getChannelData(1)];
}
const b64 = (f: Float32Array): string => { const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
Object.assign(window, {
  renderJob: async (j: Job) => { const t = performance.now(), [l, r] = await render(j); return { l: b64(l), r: b64(r), ms: performance.now() - t }; },
  renderBank: () => Object.entries(RECIPES).map(([k]) => { const t = performance.now(), d = renderRecipe(k, 0, 44100); return { k, ms: performance.now() - t, d: b64(d) }; }),
  renderNotes: (l: [Inst, number][]) => l.map(([i, m]) => { const t = performance.now(), d = renderNote(i, m, 44100); return { i, m, ms: performance.now() - t, d: b64(d) }; }),
});

// ── soundboard ──
const engine = new AudioEngine(), root = document.getElementById('ui')!, dbg = document.getElementById('dbg')!, o = { ...base }; let scene: Scene = 'title', force: number | null = null;
Object.assign(window, { engine });
const h = (t: string): void => { const e = document.createElement('h2'); e.textContent = t; root.append(e); };
const btn = (t: string, f: () => void): void => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { engine.unlock(); f(); }; root.append(b); };
const slider = (t: string, v: number, f: (v: number) => void): void => { const l = document.createElement('label'), i = document.createElement('input'); i.type = 'range'; i.min = '0'; i.max = '1'; i.step = '0.01'; i.value = String(v); i.oninput = () => f(+i.value); l.append(t + ' ', i); root.append(l); };
const check = (t: string, f: (v: boolean) => void): void => { const l = document.createElement('label'), i = document.createElement('input'); i.type = 'checkbox'; i.onchange = () => f(i.checked); l.append(i, ' ' + t); root.append(l); };
const fire = (e: Partial<SimEvent> & { t: SimEvent['t'] }): void => engine.onEvents([{ x: 500 + (Math.random() - 0.5) * 160, y: 300, who: 0, ...e }], fakeWorld(o), 0);
h('Scene'); for (const s of ['title', 'hub', 'run', 'dead', 'win'] as Scene[]) btn(s, () => { scene = s; engine.setScene(s); }); for (const f of [1, 2, 3, 4, 5, 6, 7, 8, 9]) btn('floor ' + f, () => { o.floor = f; scene = 'run'; engine.setScene('run'); });
h('State'); slider('intensity', 0.2, (v) => { force = v; }); btn('auto intensity', () => { force = null; }); slider('hp', 1, (v) => { o.hp = v; }); slider('sandfall', 0, (v) => { o.sandfall = v * 3600; });
check('boss', (v) => { o.boss = v; }); check('underwater', (v) => { o.liquid = v ? M.WATER : 0; }); check('rewinding', (v) => { o.rewinding = v ? 1 : 0; fire({ t: v ? 'rewindStart' : 'rewindEnd' }); }); check('4 enemies', (v) => { o.enemies = v ? 4 : 0; }); check('fire nearby', (v) => { o.fire = v; });
const V = [0.8, 0.7, 0.9]; ['master', 'music', 'sfx'].forEach((n, i) => slider(n, V[i], (v) => { V[i] = v; engine.setVolumes(V[0], V[1], V[2]); }));
h('Events'); for (const t of ['jump', 'dash', 'kill', 'hurt', 'death', 'levelup', 'rewindStart', 'rewindEnd', 'echo', 'ignite', 'zap', 'freeze', 'chest', 'interact', 'floor', 'bossIntro', 'bossPhase', 'bossDead', 'sandfall', 'telegraph', 'enemyShoot', 'heal', 'nope', 'blessing', 'win'] as SimEvent['t'][]) btn(t, () => fire({ t }));
const mats: [string, number][] = [['stone', M.STONE], ['sand', M.SAND], ['wood', M.WOOD], ['metal', M.METAL], ['glass', M.GLASS], ['ice', M.ICE], ['moss', M.MOSS], ['water', M.WATER]];
for (const t of ['step', 'land', 'dig', 'impact', 'break', 'wallslide'] as SimEvent['t'][]) { h(t); for (const [n, mat] of mats) btn(n, () => fire({ t, mat, n: 6 })); }
h('hit'); for (const n of [5, 20, 50]) for (const crit of [false, true]) btn(`${n}${crit ? ' crit' : ''}`, () => fire({ t: 'hit', n, crit })); for (const el of ['fire', 'shock', 'frost', 'acid', 'time'] as Element[]) btn(el, () => fire({ t: 'hit', n: 15, el }));
h('swing / shoot / explode'); for (const n of [8, 25, 50]) { btn('swing ' + n, () => fire({ t: 'swing', n })); btn('shoot ' + n, () => fire({ t: 'shoot', n })); btn('explode ' + n, () => fire({ t: 'explode', n })); } for (const el of ['fire', 'frost', 'shock'] as Element[]) { btn('beam ' + el, () => hold({ t: 'beam', el })); btn('spray ' + el, () => hold({ t: 'spray', el })); } btn('splash s', () => fire({ t: 'splash', mat: M.WATER, n: 2 })); btn('splash L', () => fire({ t: 'splash', mat: M.WATER, n: 9 })); btn('splash lava', () => fire({ t: 'splash', mat: M.LAVA, n: 9 }));
const hold = (e: Partial<SimEvent> & { t: SimEvent['t'] }): void => { let k = 60; const id = setInterval(() => { fire(e); if (!k--) clearInterval(id); }, 16); };
h('pickup'); for (const s of ['grain', 'xp', 'heart', 'flask', 'chrono']) btn(s, () => fire({ t: 'pickup', s, n: 1 })); btn('grain stream', () => { let k = 24; const id = setInterval(() => { fire({ t: 'pickup', s: 'grain' }); if (!k--) clearInterval(id); }, 70); });
h('UI'); for (const n of ['hover', 'click', 'buy', 'equip', 'deny', 'forge', 'open', 'close', 'pick'] as UiSound[]) btn(n, () => engine.ui(n));
engine.setScene('title'); let last = performance.now();
const loop = (now: number): void => { engine.forceIntensity = force; engine.update(scene === 'title' ? null : fakeWorld(o), 0, now - last); last = now; dbg.textContent = engine.debug; requestAnimationFrame(loop); }; requestAnimationFrame(loop);
