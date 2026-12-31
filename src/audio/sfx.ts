/** Event → sound. Positional one-shots with occlusion, voice stealing, rate limits; keep-alive loops for beams, sprays, scrapes. */
import { M } from '../core/materials';
import type { Element, SimEvent, WeaponSpec } from '../core/types';
import type { World } from '../sim/world';
import { itemById } from '../data/items';
import type { Bank } from './bank';
import { gainNode, glide, Smooth, type Mixer } from './graph';
import type { Director } from './music';

export type MatClass = 'stone' | 'sand' | 'wood' | 'metal' | 'glass' | 'soft' | 'wet';
export function matClass(m: number | undefined): MatClass {
  switch (m) {
    case M.SAND: case M.GUNPOWDER: case M.ASH: case M.GRAIN: return 'sand';
    case M.WOOD: case M.PLANK: return 'wood'; case M.METAL: return 'metal'; case M.GLASS: case M.CRYSTAL: case M.ICE: return 'glass'; case M.MOSS: return 'soft';
    case M.WATER: case M.OIL: case M.LAVA: case M.ACID: case M.ICHOR: return 'wet'; default: return 'stone';
  }
}
const EL: Partial<Record<Element, string>> = { fire: 'el_fire', shock: 'el_shock', frost: 'el_frost', acid: 'el_acid', time: 'el_time' };
/** min ms between sounds of the same key, and max started per frame */
const LIMIT: Record<string, [number, number]> = {
  step: [70, 2], hit: [28, 3], dig: [48, 2], impact: [36, 2], ignite: [110, 1], splash: [80, 2], explode: [45, 2], pickup: [30, 2], telegraph: [90, 2], enemyShoot: [45, 2], zap: [60, 2], break: [50, 2],
  shoot: [22, 3], swing: [40, 3], land: [50, 2], jump: [50, 2], kill: [35, 3], freeze: [90, 1], hurt: [70, 2], echo: [120, 1], heal: [250, 1], nope: [180, 1],
};
const MAX_VOICES = 34, RANGE = 430;
interface Voice { g: GainNode; src: AudioBufferSourceNode; score: number; end: number }
export interface PlayOpts { v?: number; x?: number; y?: number; rate?: number; jit?: number; lp?: number; send?: number; prio?: number; delay?: number; variant?: number; ui?: boolean }
interface Space { g: number; pan: number; lp: number; occ: boolean }
interface Loop { src: AudioBufferSourceNode; g: GainNode; gs: Smooth; lp: BiquadFilterNode; fs: Smooth; pan: StereoPannerNode | null; ps: Smooth | null; nodes: AudioNode[]; last: number; keep: number; idle: number }

export class Sfx {
  private voices: Voice[] = []; private lastAt = new Map<string, number>(); private count = new Map<string, number>(); private loops = new Map<string, Loop>();
  private rays = 0; private world: World | null = null; lx = 0; ly = 0; private grainRun = 0; private grainT = -9; private tock = 0;
  /** fed to the intensity model: recent violence */ heat = 0;
  constructor(private mix: Mixer, private bank: Bank, private music: Director) {}
  get active(): number { return this.voices.length; }
  frame(world: World | null, lx: number, ly: number): void {
    this.world = world; this.lx = lx; this.ly = ly; this.rays = 0; this.count.clear(); const t = this.mix.ctx.currentTime;
    this.voices = this.voices.filter((v) => v.end > t);
    for (const [k, L] of this.loops) {
      if (t - L.last > L.keep) { L.gs.to(0, t, 0.06); L.idle += 1; if (t - L.last > L.keep + 0.6) { L.src.stop(); L.src.onended = () => { for (const n of L.nodes) n.disconnect(); }; this.loops.delete(k); } }
    }
  }
  stopAll(): void { const t = this.mix.ctx.currentTime; for (const v of this.voices) glide(v.g.gain, 0, t, 0.05); for (const L of this.loops.values()) L.last = -99; }

  private space(x: number | undefined, y: number | undefined): Space {
    if (x === undefined || y === undefined || !Number.isFinite(x + y)) return { g: 1, pan: 0, lp: 20000, occ: false };
    const dx = x - this.lx, dy = y - this.ly, d = Math.sqrt(dx * dx + dy * dy); if (d > RANGE) return { g: 0, pan: 0, lp: 0, occ: false };
    const near = 1 / (1 + (d / 130) * (d / 130)), edge = Math.min(1, (RANGE - d) / 80); let occ = false;
    if (d > 26 && this.world?.grid && this.rays < 10) { this.rays++; const h = this.world.grid.raycast(this.lx, this.ly - 4, dx / d, (dy + 4) / d, d); occ = h.hit && h.t < d - 7; }
    return { g: near * edge * (occ ? 0.6 : 1), pan: Math.max(-0.85, Math.min(0.85, dx / 230)), lp: occ ? 850 + 900 * near : 3200 + 17000 * near, occ };
  }
  private gate(key: string): boolean {
    const l = LIMIT[key]; if (!l) return true; const t = this.mix.ctx.currentTime, n = this.count.get(key) ?? 0; if (n >= l[1]) return false;
    if (n === 0 && t - (this.lastAt.get(key) ?? -9) < l[0] / 1000) return false; this.lastAt.set(key, t); this.count.set(key, n + 1); return true;
  }
  play(name: string, o: PlayOpts = {}): void {
    const sp = this.space(o.x, o.y), v = (o.v ?? 1) * sp.g; if (!(v > 0.006)) return; const c = this.mix.ctx, t = c.currentTime + (o.delay ?? 0), score = v * (o.prio ?? 1);
    const nv = this.bank.variants(name), b = this.bank.get(name, o.variant ?? Math.floor(Math.random() * nv)); if (!b) return;
    if (this.voices.length >= MAX_VOICES && !o.ui) { let w = 0; for (let i = 1; i < this.voices.length; i++) if (this.voices[i].score < this.voices[w].score) w = i; if (this.voices[w].score > score) return; const k = this.voices[w]; glide(k.g.gain, 0, t, 0.008); try { k.src.stop(t + 0.05); } catch { /* not started */ } this.voices.splice(w, 1); }
    const j = o.jit ?? 0.06, rate = Math.max(0.1, (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * j)), src = c.createBufferSource(), g = c.createGain(); src.buffer = b; src.playbackRate.value = rate; g.gain.value = v * (1 + (Math.random() - 0.5) * 0.12);
    const nodes: AudioNode[] = [src, g]; let head: AudioNode = g; const lp = Math.min(o.lp ?? 20000, sp.lp);
    if (lp < 15000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.3; f.connect(g); head = f; nodes.push(f); }
    src.connect(head); const bus = o.ui ? this.mix.ui : this.mix.sfxIn; let tail: AudioNode = g;
    if (Math.abs(sp.pan) > 0.03 && typeof c.createStereoPanner === 'function') { const p = c.createStereoPanner(); p.pan.value = sp.pan; g.connect(p); tail = p; nodes.push(p); }
    tail.connect(bus);
    if (!o.ui) { const s = gainNode(c, (o.send ?? 0.5) * (sp.occ ? 1.4 : 1) * (1 + (1 - sp.g) * 0.8)); tail.connect(s); s.connect(this.mix.room); s.connect(this.mix.cave); nodes.push(s); }
    src.onended = () => { for (const n of nodes) n.disconnect(); }; src.start(t); if (!o.ui) this.voices.push({ g, src, score, end: t + b.duration / rate });
  }
  /** pitched in-key sound through the instrument cache */
  private bell(inst: 'kalimba' | 'musicbox' | 'glass' | 'harp' | 'fmbell', midi: number, v: number, delay = 0, x?: number, y?: number): void {
    const sp = this.space(x, y); this.music.ins.hit(this.music.ins.note(inst, midi), this.mix.ctx.currentTime + delay, v * sp.g, { dry: this.mix.sfxIn, hall: this.mix.cave, hallAmt: 0.6 }, { pan: sp.pan, lp: sp.lp });
  }
  /** keep a loop alive; call every frame/event while the source is active */
  loop(key: string, name: string, v: number, o: { x?: number; y?: number; rate?: number; keep?: number; lp?: number; tau?: number; pan?: number; raw?: boolean } = {}): void {
    const c = this.mix.ctx, t = c.currentTime; let L = this.loops.get(key); const sp = o.raw ? { g: 1, pan: o.pan ?? 0, lp: 20000 } : this.space(o.x, o.y); v *= sp.g;
    if (!L) {
      if (v < 0.004 || !this.bank.ready(name)) return; const b = this.bank.get(name); if (!b) return; const src = c.createBufferSource(), lp = c.createBiquadFilter(), g = c.createGain(), nodes: AudioNode[] = [src, lp, g]; src.buffer = b; src.loop = true; lp.type = 'lowpass'; lp.Q.value = 0.3; src.connect(lp); lp.connect(g);
      let pan: StereoPannerNode | null = null, tail: AudioNode = g; if (typeof c.createStereoPanner === 'function') { pan = c.createStereoPanner(); g.connect(pan); tail = pan; nodes.push(pan); }
      tail.connect(this.mix.sfxIn); const s = gainNode(c, 0.35, this.mix.cave); tail.connect(s); nodes.push(s); src.start(t, Math.random() * b.duration * 0.9);
      L = { src, g, gs: new Smooth(g.gain, 0, 0.05), lp, fs: new Smooth(lp.frequency, Math.min(20000, sp.lp), 0.08), pan, ps: pan ? new Smooth(pan.pan, sp.pan, 0.1) : null, nodes, last: t, keep: 0.12, idle: 0 }; this.loops.set(key, L);
    }
    L.last = t; L.keep = o.keep ?? 0.12; L.gs.to(v, t, o.tau ?? 0.03); L.fs.to(Math.min(o.lp ?? 20000, sp.lp, 20000), t, 0.08); if (L.ps) L.ps.to(sp.pan, t, 0.08); if (o.rate) glide(L.src.playbackRate, o.rate, t, 0.08);
  }
  private weapon(ev: SimEvent, w: World, alt = false): WeaponSpec | undefined { const p = w.s.players[ev.who ?? -1], id = alt ? p?.loadout.tool?.id : p?.loadout.weapon?.id; return id ? itemById(id)?.weapon : undefined; }

  event(e: SimEvent, w: World, me: number): void {
    const { x, y } = e, n = Number.isFinite(e.n) ? (e.n as number) : undefined, mine = e.who === me, mc = matClass(e.mat), el = e.el && EL[e.el], at = { x, y };
    if (!this.gate(e.t)) return;
    switch (e.t) {
      case 'step': if (e.id !== undefined && e.who === undefined) { this.play('imp_metal', { ...at, v: 0.3, rate: 0.7, prio: 0.5 }); break; } this.play('step_' + mc, { ...at, v: mine ? 0.28 : 0.18, send: 0.35, prio: 0.3 }); break;
      case 'jump': { const air = !!e.s && e.s !== 'ground'; this.play('jump', { ...at, v: 0.32, rate: air ? 1.3 : 1.05 }); if (air) this.play('whoosh_s', { ...at, v: 0.16 }); break; }
      case 'land': { const k = Math.min(1, Math.abs(n ?? 2) / 7); this.play('step_' + mc, { ...at, v: 0.25 + k * 0.35, rate: 0.85 }); if (k > 0.45) this.play('imp_' + mc, { ...at, v: k * 0.5, rate: 0.8 }); if (e.s === 'boulder') this.play('hit_heavy', { ...at, v: k * 0.7, rate: 0.7 }); break; }
      case 'dash': this.play('dash', { ...at, v: 0.5 }); break;
      case 'swing': { const s = this.weapon(e, w, e.s === 'tool'), dm = s?.damage ?? n ?? 12, ec = e.s === 'echo' ? 0.6 : 1, big = s ? (s.cooldown > 34 ? 2 : s.cooldown > 18 ? 1 : 0) : dm > 30 ? 2 : dm > 12 ? 1 : 0; this.play(['whoosh_s', 'whoosh_m', 'whoosh_l'][big], { ...at, v: (0.42 + big * 0.1) * ec, rate: 1 + ((e.id ?? 0) % 4) * 0.05 }); this.play('blade', { ...at, v: 0.08 + big * 0.03, rate: 1.15 - big * 0.2 }); if (el) this.play(el, { ...at, v: 0.2 }); break; }
      case 'shoot': { const s = this.weapon(e, w, e.id === 1), pw = (s ? s.damage * Math.sqrt(Math.max(1, s.count)) * (s.proj?.explodeR ? 1.6 : 1) : n ?? 10), big = pw > 38 ? 2 : pw > 14 ? 1 : 0;
        this.play(['shot_s', 'shot_m', 'shot_l'][big], { ...at, v: [0.5, 0.5, 0.58][big], rate: s ? 1.12 - Math.min(0.25, s.cooldown / 240) : 1, prio: 1.2 }); if (el) this.play(el, { ...at, v: 0.26, rate: 1.1 }); if (big === 2) this.music.duck(0.25, this.mix.ctx.currentTime, 0.2); break; }
      case 'beam': this.loop('beam' + (e.who ?? 0), 'lp_beam', 0.22, { ...at, rate: e.el === 'frost' ? 1.5 : e.el === 'shock' ? 1.25 : e.el === 'fire' ? 0.8 : 1 }); if (e.el === 'shock') this.loop('bz' + (e.who ?? 0), 'lp_scrape', 0.14, { ...at, rate: 1.6 }); break;
      case 'spray': { const fire = e.el === 'fire' || e.mat === M.FIRE || e.mat === M.LAVA; this.loop('spray' + (e.who ?? 0), fire ? 'lp_fire' : 'lp_spray', fire ? 0.6 : 0.24, { ...at, rate: fire ? 1.5 : 1 }); if (fire) this.loop('spray2' + (e.who ?? 0), 'lp_spray', 0.16, { ...at, rate: 0.45 }); break; }
      case 'hit': { const d = n ?? 10, k = Math.min(1, d / 60); this.heat += 0.05 + k * 0.05; this.play(k > 0.45 ? 'hit_heavy' : 'hit', { ...at, v: 0.55 + k * 0.3, rate: 1.12 - k * 0.25, prio: 1.4 }); if (e.crit) { this.play('crit', { ...at, v: 0.42, prio: 2 }); this.music.duck(0.22, this.mix.ctx.currentTime, 0.16); }
        if (el) this.play(el, { ...at, v: 0.28 + k * 0.15 }); if (e.mat) this.play('imp_' + mc, { ...at, v: 0.22 }); break; }
      case 'kill': this.heat += 0.1; this.play('kill', { ...at, v: 0.62, rate: 1.15 - Math.min(0.4, (n ?? 30) / 400), prio: 1.6 }); this.play('hit_heavy', { ...at, v: 0.4 }); if (el) this.play(el, { ...at, v: 0.3 }); break;
      case 'hurt': if (e.s === 'dot') { this.heat += 0.03; this.play(el ?? 'imp_soft', { ...at, v: mine ? 0.3 : 0.16 }); break; } this.heat += mine ? 0.3 : 0.12; this.play('hurt', { ...at, v: mine ? 0.85 : 0.5, prio: 3 }); if (el) this.play(el, { ...at, v: 0.35 }); if (mine) this.music.duck(0.45, this.mix.ctx.currentTime, 0.35); break;
      case 'death': this.play('death', { ...at, v: mine ? 1 : 0.7, prio: 4 }); this.music.duck(0.8, this.mix.ctx.currentTime, 1.6); break;
      case 'explode': { const r = n ?? 20, k = r > 34 ? 2 : r > 17 ? 1 : 0, d = this.space(x, y); this.heat += 0.12; this.play(['boom_s', 'boom_m', 'boom_l'][k], { ...at, v: 0.8 + k * 0.14, prio: 3, send: 0.7 }); if (k) this.play('subdrop', { ...at, v: 0.35 * k, prio: 2, rate: 1.3 - k * 0.15 }); if (el && e.el !== 'fire') this.play(el, { ...at, v: 0.5 }); this.music.duck((0.3 + k * 0.2) * d.g, this.mix.ctx.currentTime, 0.3 + k * 0.25); break; }
      case 'dig': this.play(mc === 'stone' ? 'dig' : 'imp_' + mc, { ...at, v: 0.42 + Math.min(0.25, (n ?? 10) / 200), rate: mc === 'metal' ? 1.2 : 1, prio: 0.8 }); break;
      case 'impact': if (e.s === 'parry') { this.play('crit', { ...at, v: 0.55, rate: 1.2, prio: 2 }); this.play('metal_hit', { ...at, v: 0.3, rate: 1.3 }); break; }
        if (e.mat === undefined && (e.shake ?? 0) > 0.2) { this.play('boom_s', { ...at, v: 0.75, rate: 0.75, prio: 3 }); this.play('brk_stone', { ...at, v: 0.45, prio: 2 }); this.music.duck(0.25, this.mix.ctx.currentTime, 0.25); break; } // boss slam
        this.play('imp_' + mc, { ...at, v: 0.28 + Math.min(0.3, (n ?? 5) / 60), prio: 0.6 }); if (el) this.play(el, { ...at, v: 0.2, prio: 0.6 }); break;
      case 'pickup': this.pickup(e.s ?? 'grain', n ?? 1, x, y); break;
      case 'levelup': this.music.stinger('levelup'); this.music.duck(0.5, this.mix.ctx.currentTime + 0.0, 1.2); break;
      case 'blessing': this.music.stinger('blessing'); break;
      case 'rewindStart': if (this.lastAt.get('rw') === this.mix.ctx.currentTime) break; this.lastAt.set('rw', this.mix.ctx.currentTime); this.play('revswell', { v: 0.45, rate: 1.5, jit: 0 }); this.play('el_time', { v: 0.4 }); break;
      case 'rewindEnd': this.play('boom_s', { v: 0.55, rate: 0.8 }); this.play('subdrop', { v: 0.5 }); this.play('el_time', { v: 0.5, rate: 1.4 }); this.play('tick', { v: 0.6, variant: 0 }); break;
      case 'echo': this.play('el_time', { ...at, v: 0.35, rate: 1.2 }); this.bell('glass', this.music.tone(3, 74), 0.2, 0.05, x, y); break;
      case 'splash': { if (e.mat === M.STEAM) { this.play('sizzle', { ...at, v: 0.22 }); break; } const big = (n ?? 3) > 12, lava = e.mat === M.LAVA; this.play(big ? 'splash_l' : 'splash_s', { ...at, v: big ? 0.55 : 0.36, rate: lava ? 0.55 : e.mat === M.OIL ? 0.75 : 1 }); if (lava || e.mat === M.ACID) this.play('sizzle', { ...at, v: 0.3 }); break; }
      case 'ignite': this.play('ignite', { ...at, v: 0.42, prio: 0.7 }); break;
      case 'zap': this.play('zap', { ...at, v: 0.8 }); break;
      case 'freeze': this.play('freeze', { ...at, v: 0.4 }); break;
      case 'break': { const s = e.s ?? ''; if (s === 'rope') { this.play('imp_wood', { ...at, v: 0.35, rate: 1.5 }); this.play('cloth', { ...at, v: 0.3, rate: 1.3 }); break; } if (s === 'worm') { this.play('kill', { ...at, v: 0.9, rate: 0.6, prio: 3 }); this.play('splash_l', { ...at, v: 0.6, rate: 0.7 }); break; } const c = e.mat ? mc : /barrel|crate|chest|dummy/.test(s) ? 'wood' : /lantern|crystal|glass/.test(s) ? 'glass' : /chandelier|gate/.test(s) ? 'metal' : 'stone'; this.play('brk_' + (c === 'sand' || c === 'soft' || c === 'wet' ? 'stone' : c), { ...at, v: 0.6 }); break; }
      case 'chest': this.play('chest', { ...at, v: 0.6, prio: 2 }); [0, 1, 2, 3, 5].forEach((i, k) => this.bell('musicbox', this.music.tone(i, 67), 0.34, 0.75 + k * 0.09, x, y)); break;
      case 'interact': if (e.s === 'exitOpen') { this.play('gear', { v: 0.45, rate: 0.75 }); [0, 1, 2, 4].forEach((i, k) => this.bell('kalimba', this.music.tone(i, 62), 0.4, 0.2 + k * 0.12)); break; } this.play('latch', { ...at, v: 0.4 }); break;
      case 'floor': this.music.stinger('floor'); this.play('gear', { v: 0.4, rate: 0.7 }); break;
      case 'bossIntro': this.music.stinger('bossIntro'); this.play('roar', { v: 0.75, delay: 0.35, prio: 5, variant: (n ?? e.id ?? 0) % 3 }); this.heat += 1; this.music.duck(0.6, this.mix.ctx.currentTime, 1.6); break;
      case 'bossPhase': this.music.stinger('bossPhase'); this.play('roar', { ...at, v: 0.7, rate: 1.15, prio: 5 }); this.heat += 0.5; break;
      case 'bossDead': this.music.stinger('bossDead'); this.play('boom_l', { v: 0.9, prio: 5 }); this.play('roar', { v: 0.6, rate: 0.6, prio: 4 }); this.play('brk_glass', { v: 0.5, delay: 0.25 }); this.music.duck(0.85, this.mix.ctx.currentTime, 3); break;
      case 'sandfall': this.play('gear', { v: 0.6, rate: 0.55 }); this.play('subdrop', { v: 0.7, rate: 0.8 }); this.music.one('gong', this.mix.ctx.currentTime + 0.1, 0.8, 0.8); break;
      case 'telegraph': if (e.s === 'timestop') { this.play('revswell', { v: 0.6, rate: 1.6, prio: 3 }); for (let i = 0; i < 5; i++) this.play('tick', { v: 0.6 - i * 0.08, delay: i * 0.1, rate: 1 - i * 0.12, variant: 0, prio: 3 }); break; } this.play('tele', { ...at, v: 0.34, rate: e.s === 'whistle' ? 1.7 : 1.15, prio: 2 }); break;
      case 'enemyShoot': this.play('spit', { ...at, v: 0.42 }); if (el) this.play(el, { ...at, v: 0.24 }); break;
      case 'heal': if (e.s === 'enemy') { this.play('el_acid', { ...at, v: 0.2, rate: 0.7 }); break; } if (e.s !== 'flask' && (n ?? 9) < 8) { this.bell('glass', this.music.tone(1, 72), 0.08, 0, x, y); break; } this.play('gulp', { ...at, v: 0.4 }); [0, 1, 2, 4].forEach((i, k) => this.bell('glass', this.music.tone(i, 67), 0.24, 0.12 + k * 0.08)); break;
      case 'nope': if (mine || e.who === undefined) this.play('block', { v: 0.3, rate: 0.8 }); break;
      case 'wallslide': this.loop('ws' + (e.who ?? 0), 'lp_scrape', mc === 'metal' ? 0.12 : 0.09, { ...at, rate: mc === 'glass' ? 1.5 : mc === 'wood' ? 0.75 : 1, keep: 0.15 }); break;
      case 'win': break; // the win scene plays its own fanfare
    }
  }
  private pickup(kind: string, n: number, x: number, y: number): void {
    const t = this.mix.ctx.currentTime;
    if (kind === 'barrel') this.play('latch', { x, y, v: 0.35 });
    else if (kind === 'grain') { this.grainRun = t - this.grainT < 0.45 ? this.grainRun + 1 : 0; this.grainT = t; const i = this.grainRun < 15 ? this.grainRun : 10 + (this.grainRun % 5); this.bell('musicbox', this.music.degree(i, 74), 0.2 + Math.min(0.14, n * 0.01), 0, x, y); this.play('coin', { x, y, v: 0.07, prio: 0.4 }); }
    else if (kind === 'xp') this.bell('glass', this.music.tone(Math.floor(Math.random() * 4), 79), 0.13, 0, x, y);
    else if (kind === 'heart') { this.bell('harp', this.music.tone(0, 62), 0.5); this.bell('harp', this.music.tone(2, 62), 0.5, 0.09); this.bell('harp', this.music.tone(4, 62), 0.45, 0.18); }
    else if (kind === 'flask') { this.play('latch', { v: 0.25, rate: 1.5 }); this.play('gulp', { v: 0.25 }); this.bell('glass', this.music.tone(2, 72), 0.25, 0.1); }
    else { this.play('el_time', { v: 0.3 }); for (let i = 0; i < 4; i++) this.play('tick', { v: 0.25, delay: i * 0.07, variant: i & 1 }); this.bell('fmbell', this.music.tone(3, 72), 0.25, 0.28); }
  }
  heartbeat(v: number): void { this.play('heart', { v, jit: 0.02, prio: 5, send: 0.05 }); }
  ui(name: 'hover' | 'click' | 'buy' | 'equip' | 'deny' | 'forge' | 'open' | 'close' | 'pick'): void {
    const p = (n: string, v: number, o: PlayOpts = {}): void => this.play(n, { ...o, v, ui: true }), b = (inst: 'kalimba' | 'musicbox' | 'glass' | 'harp', i: number, lo: number, v: number, d: number): void => this.music.ins.hit(this.music.ins.note(inst, this.music.tone(i, lo)), this.mix.ctx.currentTime + d, v, { dry: this.mix.ui });
    switch (name) {
      case 'hover': if (this.tick('hover', 45)) p('tick', 0.13, { variant: this.tock++ & 1, rate: 1.2 }); break;
      case 'click': p('latch', 0.3, { rate: 1.25 }); p('tick', 0.22, { variant: 0 }); break;
      case 'buy': for (let i = 0; i < 5; i++) p('coin', 0.3 - i * 0.03, { delay: i * 0.055, rate: 0.9 + i * 0.05 }); p('latch', 0.35, { delay: 0.3 }); b('musicbox', 0, 72, 0.3, 0.3); b('musicbox', 2, 72, 0.3, 0.4); break;
      case 'equip': p('cloth', 0.4); p('latch', 0.45, { delay: 0.12, rate: 0.9 }); b('harp', 0, 55, 0.35, 0.12); break;
      case 'deny': p('block', 0.4, { rate: 0.9, jit: 0 }); p('block', 0.4, { rate: 0.72, delay: 0.1, jit: 0 }); break;
      case 'forge': p('anvil', 0.42, { variant: 0 }); p('anvil', 0.5, { delay: 0.3, variant: 1 }); p('sizzle', 0.25, { delay: 0.42 }); p('ignite', 0.22, { delay: 0.3 }); b('glass', 0, 67, 0.25, 0.5); b('glass', 2, 67, 0.25, 0.58); b('glass', 4, 67, 0.25, 0.66); break;
      case 'open': p('cloth', 0.35, { rate: 0.8 }); p('gear', 0.16, { rate: 1.5 }); b('kalimba', 0, 60, 0.25, 0.05); b('kalimba', 2, 60, 0.25, 0.12); break;
      case 'close': p('cloth', 0.35, { rate: 1.1 }); p('latch', 0.2, { delay: 0.08 }); b('kalimba', 2, 60, 0.2, 0.02); b('kalimba', 0, 60, 0.2, 0.09); break;
      case 'pick': [0, 1, 2, 4].forEach((i, k) => b('glass', i, 65, 0.3, k * 0.05)); p('tick', 0.25); break;
    }
  }
  private tick(k: string, ms: number): boolean { const t = this.mix.ctx.currentTime; if (t - (this.lastAt.get(k) ?? -9) < ms / 1000) return false; this.lastAt.set(k, t); return true; }
}
