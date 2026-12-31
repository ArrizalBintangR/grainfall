/** Public audio engine: 100% synthesised, adaptive. Safe to call before unlock() (everything no-ops). Never throws into the game loop. */
import type { SimEvent } from '../core/types';
import type { World } from '../sim/world';
import { Ambience, pour } from './ambience';
import { Bank } from './bank';
import { glide, Mixer } from './graph';
import { Instruments } from './instruments';
import { Director } from './music';
import { Sfx } from './sfx';
import type { SongId } from './songs';

export type Scene = 'title' | 'hub' | 'run' | 'dead' | 'win';
export type UiSound = 'hover' | 'click' | 'buy' | 'equip' | 'deny' | 'forge' | 'open' | 'close' | 'pick';
const KEYS = [0, 0, 2, -2, 0, -2, 1, 0, 1, 3]; // semitone shift by floor 1..9
const BIOME_BY_FLOOR = (f: number): SongId => (f <= 3 ? 'amber' : f <= 6 ? 'drowned' : 'kiln');

interface Core { ctx: BaseAudioContext; mix: Mixer; bank: Bank; ins: Instruments; music: Director; sfx: Sfx; amb: Ambience }

export class AudioEngine {
  private core: Core | null = null; private live: AudioContext | null = null; private offline = false; private scene: Scene = 'title'; private vol: [number, number, number] = [0.8, 0.7, 0.9];
  private intensity = 0; private heat = 0; private hpFrac = 1; private beat = 0; private rewinding = false; private tapeSeg = { t0: 0, v: 0, back: 1 }; private hitstop = false; private songKey = ''; private songSeed = 1; private bossSeen = false; private warned = false; private sceneT = -1;
  /** debug: override 0..1 (soundboard) */ forceIntensity: number | null = null; forceBoss = false;

  constructor() {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { const c = this.live; if (!c) return; if (document.hidden) void c.suspend().catch(() => {}); else void c.resume().catch(() => {}); });
  }
  /** Call from any user gesture; cheap to call repeatedly (recovers iOS 'interrupted' contexts). */
  unlock(): void {
    this.safe(() => {
      if (!this.live) {
        const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }, AC = w.AudioContext ?? w.webkitAudioContext; if (!AC) return;
        let c: AudioContext; try { c = new AC({ latencyHint: 'interactive' }); } catch { c = new AC(); } this.live = c; this.attach(c, c.destination);
        const s = c.createBufferSource(); s.buffer = this.core!.music.silence; s.connect(c.destination); s.start(0);
      }
      if (this.live.state !== 'running' && !(typeof document !== 'undefined' && document.hidden)) void this.live.resume().catch(() => {});
    });
  }
  /** Build the graph on any context. Offline rendering passes offline = true so state checks are skipped. */
  attach(ctx: BaseAudioContext, dest: AudioNode, offline = false): void {
    const mix = new Mixer(ctx, dest), bank = new Bank(ctx, !offline), ins = new Instruments(ctx, mix, !offline), music = new Director(mix, ins, bank), sfx = new Sfx(mix, bank, music);
    this.core = { ctx, mix, bank, ins, music, sfx, amb: new Ambience(mix, sfx) }; this.offline = offline; this.songKey = ''; this.applyVolumes(0.005);
  }
  /** debug readout */
  get debug(): string { const c = this.core; return c ? `${c.music.info} | I ${this.intensity.toFixed(2)} | voices ${c.sfx.active}+${c.ins.live} | open ${c.amb.open.toFixed(2)} | ${c.ctx.state}` : 'locked'; }

  setVolumes(master: number, music: number, sfx: number): void { this.vol = [master, music, sfx].map((v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.8)) as [number, number, number]; this.safe(() => this.applyVolumes(0.03)); }
  private applyVolumes(tau: number): void { const c = this.core; if (!c) return; const t = c.ctx.currentTime, f = (v: number): number => Math.pow(v, 1.5); glide(c.mix.out.gain, f(this.vol[0]), t, tau); c.mix.musicVol.to(f(this.vol[1]), t, tau); c.mix.sfxVol.to(f(this.vol[2]), t, tau); c.mix.uiVol.to(f(this.vol[2]), t, tau); }

  setScene(s: Scene): void { if (s === this.scene && this.sceneT >= 0) return; this.scene = s; this.sceneT = 0; this.songKey = ''; this.songSeed = (this.songSeed * 1103515245 + 12345) >>> 0; if (s !== 'run') { this.heat = 0; this.bossSeen = false; } }

  onEvents(ev: SimEvent[], world: World, localIdx: number): void {
    if (!ev.length) return; const c = this.ready(); if (!c) return;
    this.safe(() => { for (let i = 0; i < ev.length; i++) c.sfx.event(ev[i], world, localIdx); this.heat = Math.min(1.2, this.heat + c.sfx.heat); c.sfx.heat = 0; });
  }
  ui(name: UiSound): void { const c = this.ready(); if (c) this.safe(() => c.sfx.ui(name)); }

  update(world: World | null, localIdx: number, dtMs: number): void { const c = this.ready(); if (c) this.safe(() => this.step(c, world, localIdx, Math.max(0, Math.min(250, dtMs || 0)))); }

  private ready(): Core | null { const c = this.core; return c && (this.offline || c.ctx.state === 'running') ? c : null; }
  private safe(fn: () => void): void { try { fn(); } catch (e) { if (!this.warned) { this.warned = true; console.warn('[audio]', e); } } }

  private step(c: Core, w: World | null, idx: number, dt: number): void {
    const t = c.ctx.currentTime, s = w?.s, p = s?.players[idx] ?? s?.players[0], inRun = this.scene === 'run' && !!s;
    if (!this.offline) c.bank.warm(1.5);
    c.sfx.frame(w, p?.x ?? 0, p?.y ?? 0);
    // ── what is happening? ──
    let threat = 0, boss = this.forceBoss;
    if (inRun && p) {
      for (const e of s.enemies) { if (e.hp <= 0) continue; const dx = e.x - p.x, dy = e.y - p.y, d2 = dx * dx + dy * dy; if (e.boss && (e.alert > 0.2 || e.hp < e.maxHp)) { boss = true; threat += 1; } else if (d2 < 67600 && e.alert > 0.35) threat += (0.14 + (e.elite ? 0.12 : 0) + Math.min(0.12, e.maxHp / 900)) * (d2 < 14400 ? 1.25 : 1); }
    }
    this.heat *= Math.exp(-dt / 5200); const maxHp = p?.stats?.maxHp || 1, alive = !!p && p.state !== 'dead' && p.hp > 0; this.hpFrac = p ? Math.max(0, p.hp / maxHp) : 1;
    const low = inRun && alive ? Math.max(0, 1 - this.hpFrac / 0.32) : 0, sandy = inRun ? pour(s.sandfall) : 0;
    let target = this.scene === 'run' ? 0.18 + Math.min(0.62, threat) + Math.min(0.32, this.heat * 0.5) + low * 0.14 + sandy * 0.24 + ((s?.floor ?? 1) - 1) * 0.008 : 0.5; if (boss) target = Math.max(target, 0.86); if (s && s.phase !== 'play' && this.scene === 'run') target = 0.12;
    if (this.forceIntensity !== null) target = this.forceIntensity; target = Math.min(1, target); this.intensity += (target - this.intensity) * (1 - Math.exp(-dt / (target > this.intensity ? 900 : 5500)));

    // ── song choice ──
    const floor = s?.floor ?? 1, id: SongId = this.scene !== 'run' ? this.scene : s?.info && s.info.biome !== 'hub' ? s.info.biome : BIOME_BY_FLOOR(floor), key = this.scene === 'run' ? (KEYS[floor] ?? 0) + ((s?.loop ?? 0) % 3) : 0;
    const k = `${id}:${key}`; if (k !== this.songKey) {
      const first = c.music.songId === null; this.songKey = k; const sting = this.scene === 'dead' || this.scene === 'win'; if (sting) c.music.stinger(this.scene as 'dead' | 'win');
      c.music.play(id, key, this.scene === 'run' ? 1 + ((floor - 1) % 3) * 0.025 + Math.min(0.08, (s?.loop ?? 0) * 0.02) : 1, ((s?.seed ?? 7) ^ this.songSeed) >>> 0, sting ? 3 : first ? 0.12 : 0.55, sting ? 0.12 : 0.4);
    }
    c.music.update(this.intensity, boss); this.bossSeen ||= boss;

    // ── processing: health, water, rewind, hitstop ──
    const wet = !!p && p.liquid > 0 && p.state !== 'rewind' && inRun, rew = !!s && s.rewinding > 0;
    let mlp = 18000, slp = 18000, tau = 0.18; if (low > 0) { mlp = Math.min(mlp, 5200 - 3700 * low); slp = Math.min(slp, 15000 - 6000 * low); } if (wet) { mlp = Math.min(mlp, 900); slp = Math.min(slp, 750); } if (s && s.phase === 'reward') mlp = Math.min(mlp, 2600);
    if (rew) { mlp = 1000; slp = 2400; tau = 0.12; } c.mix.musicLP.to(mlp, t, tau); c.mix.sfxLP.to(slp, t, 0.06);
    if (rew !== this.rewinding) { this.rewinding = rew; this.tape(c, t, rew); }
    if (rew) { c.sfx.loop('teal', 'lp_teal', 0.5, { raw: true, rate: 0.9, tau: 0.25, keep: 0.1 }); c.sfx.loop('tealw', 'lp_wind', 0.3, { raw: true, rate: 2.6, tau: 0.3, keep: 0.1 }); }
    const hs = !!s && s.hitstop > 3; if (hs && !this.hitstop) c.music.duck(0.4, t, 0.12); this.hitstop = hs;
    if (low > 0.02 && !rew) { this.beat -= dt; if (this.beat <= 0) { this.beat = 1050 - 430 * low; c.sfx.heartbeat(0.35 + 0.4 * low); } } else this.beat = 0;
    if (w && s && (this.scene === 'run' || this.scene === 'hub') && p) c.amb.update(w, p.x, p.y, dt);
  }

  /** Tape-stop: reading ever further behind the write head slows and flattens the music; on release it spools back quickly.
   *  The curve is tracked analytically because Firefox does not report automated .value. */
  private tape(c: Core, t: number, on: boolean): void {
    const d = c.mix.tape.delayTime, v = this.tapeAt(t); d.cancelScheduledValues(t); d.setValueAtTime(v, t);
    if (on) {
      for (let i = 1; i <= 8; i++) { const u = (i / 8) * EASE; d.linearRampToValueAtTime(v + (SLOPE * u * u) / (2 * EASE), t + u); }
      d.linearRampToValueAtTime(v + (SLOPE * EASE) / 2 + SLOPE * 9, t + EASE + 9); this.tapeSeg = { t0: t, v, back: 0 };
    } else { const back = 0.16 + v * 0.16; d.linearRampToValueAtTime(0, t + back); this.tapeSeg = { t0: t, v, back }; c.music.duck(0.55, t, back * 1.2); }
  }
  private tapeAt(t: number): number {
    const { t0, v, back } = this.tapeSeg, e = Math.max(0, t - t0); if (back) return Math.max(0, v * (1 - e / back));
    return Math.min(4.8, v + (e < EASE ? (SLOPE * e * e) / (2 * EASE) : (SLOPE * EASE) / 2 + SLOPE * Math.min(9, e - EASE)));
  }
}
const SLOPE = 0.36, EASE = 0.5; // rewind plays music at 64 % speed after half a second
