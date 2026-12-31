/** Pitched voices: cached rendered notes for struck/plucked sounds, live oscillators for sustained ones. */
import { Rng } from '../core/rng';
import { Paint, karplus, mtof, type Buf } from './dsp';
import { panner, type Mixer } from './graph';
import type { Inst } from './songs';
import { Synth } from './synth';

const NOTE: Record<Inst, (sr: number, f: number, seed: number) => Buf> = {
  oud: (sr, f, seed) => fin(sr, karplus(sr, f, 1.9, { bright: 0.42, t60: 1.7, pick: 0.17, seed }), (p) => { p.drive(3); p.noise(0, 0.03, { f0: 1100, q: 0.8, d: 0.025, gain: 0.25 }); p.thump(0, 180, 105, 0.02, 0.09, 0.22); }, 120),
  harp: (sr, f, seed) => fin(sr, karplus(sr, f, 2.8, { bright: 0.5, t60: 3, pick: 0.42, seed }), (p) => { p.drive(2); p.thump(0, f, f, 1, 1.2, 0.2); }, 90),
  mute: (sr, f, seed) => fin(sr, karplus(sr, f, 0.5, { bright: 0.55, t60: 0.38, pick: 0.12, seed }), (p) => { p.drive(3); p.noise(0, 0.02, { f0: 1700, d: 0.015, gain: 0.3 }); }, 90),
  kalimba: (sr, f, seed) => fin(sr, new Float32Array(Math.ceil(sr * 1.8)), (p) => {
    p.modal(0, [[f, 1, 1.5], [f * 2.01, 0.1, 0.7], [f * 5.42, 0.2, 0.16], [f * 8.9, 0.06, 0.07]], 0.8, 0.002); p.thump(0, 230, 160, 0.01, 0.05, 0.18); p.noise(0, 0.012, { f0: 2400, d: 0.01, gain: 0.12 }); }, 60, seed),
  musicbox: (sr, f, seed) => fin(sr, new Float32Array(Math.ceil(sr * 2.4)), (p) => {
    p.modal(0, [[f, 1, 2.1], [f * 1.003, 0.35, 1.8], [f * 2.76, 0.16, 0.7], [f * 5.4, 0.1, 0.28], [f * 8.9, 0.04, 0.1]], 0.8, 0.0015); p.modal(0, [[3100, 0.08, 0.02]], 1); }, 60, seed),
  fmbell: (sr, f, seed) => fin(sr, new Float32Array(Math.ceil(sr * 3.4)), (p) => {
    p.fm(0, f, 3.5, 0.9, 1.1, 3, 0.7, 0.004); p.fm(0, f * 1.002, 1.0, 0.7, 2, 2.6, 0.4, 0.006); p.fm(0, f * 0.5, 1, 0.2, 1, 2, 0.25, 0.01); p.lowpass(4200); }, 60, seed),
  glass: (sr, f, seed) => fin(sr, new Float32Array(Math.ceil(sr * 3.2)), (p) => {
    p.modal(0, [[f, 1, 2.8], [f * 1.004, 0.6, 2.6], [f * 2, 0.22, 1.8], [f * 3.01, 0.08, 1.1], [f * 4.02, 0.03, 0.6]], 0.7, 0.07); p.noise(0, 0.2, { f0: Math.min(6000, f * 4), q: 5, bell: 0.4, gain: 0.05 }); }, 60, seed),
  felt: (sr, f, seed) => fin(sr, new Float32Array(Math.ceil(sr * 2.8)), (p) => {
    const parts: [number, number, number][] = []; for (let n = 1; n <= 9; n++) { const fn = f * n * Math.sqrt(1 + 0.0004 * n * n), a = Math.pow(n, -1.5) / (1 + Math.pow(fn / 1500, 2)); parts.push([fn, a, 2.9 / (1 + 0.5 * (n - 1))], [fn * 1.0011, a * 0.6, 2.4 / (1 + 0.5 * (n - 1))]); }
    p.modal(0, parts, 0.8, 0.007); p.noise(0, 0.05, { type: 'lp', f0: 500, d: 0.045, gain: 0.16 }); }, 40, seed),
};
function fin(sr: number, base: Buf, add: (p: Paint) => void, hp: number, seed = 5): Buf {
  let m = 1e-6; for (const v of base) m = Math.max(m, Math.abs(v)); const p = new Paint(sr, base.length / sr, new Rng(seed)); for (let i = 0; i < p.out.length && i < base.length; i++) p.out[i] = (base[i] / m) * 0.8;
  add(p); p.highpass(hp); return p.done(0.8, 0.25);
}
export function renderNote(inst: Inst, midi: number, sr: number): Buf { return NOTE[inst](sr, mtof(midi), midi * 131 + inst.length * 17); }

const wave = (h: number[]): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] => [new Float32Array(h.length + 1), new Float32Array([0, ...h])];
const soft = Array.from({ length: 14 }, (_, i) => Math.pow(i + 1, -1.45));
const horn = [1, 0.85, 0.72, 0.5, 0.36, 0.25, 0.17, 0.11, 0.07, 0.05, 0.03];
const reed = [1, 0.18, 0.62, 0.14, 0.42, 0.1, 0.26, 0.06, 0.15, 0.04, 0.09];

export interface Dest { dry: AudioNode; hall?: AudioNode; hallAmt?: number; echo?: AudioNode; echoAmt?: number }

export class Instruments {
  private notes: Synth; private waves: Record<string, PeriodicWave>;
  live = 0;
  constructor(readonly ctx: BaseAudioContext, private mix: Mixer, worker: boolean) {
    this.notes = new Synth(ctx, worker, 120);
    const w = (h: number[]): PeriodicWave => { const [r, i] = wave(h); return ctx.createPeriodicWave(r, i); };
    this.waves = { soft: w(soft), horn: w(horn), reed: w(reed) };
  }
  note(inst: Inst, midi: number): AudioBuffer { return this.notes.get(inst + midi, () => renderNote(inst, midi, this.ctx.sampleRate)); }
  /** pre-render notes in the worker */
  prepare(l: [Inst, number][]): void { this.notes.ask(l.map(([inst, midi]) => ({ k: inst + midi, sr: this.ctx.sampleRate, inst, midi }))); }
  private route(g: AudioNode, d: Dest, t: number): AudioNode[] {
    const made: AudioNode[] = [g]; g.connect(d.dry);
    for (const [n, a] of [[d.hall, d.hallAmt], [d.echo, d.echoAmt]] as const) if (n && a) { const s = this.ctx.createGain(); s.gain.value = a; g.connect(s); s.connect(n); made.push(s); }
    void t; return made;
  }
  /** one-shot buffer */
  hit(buf: AudioBuffer, t: number, vel: number, d: Dest, o: { rate?: number; pan?: number; lp?: number; stop?: number } = {}): void {
    if (!(vel > 0) || !Number.isFinite(t)) return; const c = this.ctx, s = c.createBufferSource(), g = c.createGain(); s.buffer = buf; s.playbackRate.value = o.rate ?? 1; g.gain.value = Math.min(2, vel);
    let made: AudioNode[] = this.route(g, d, t); let head: AudioNode = g;
    if (o.pan) { const p = panner(c, o.pan, d.dry); if (p !== d.dry) { g.disconnect(d.dry); g.connect(p); made.push(p); } }
    if (o.lp && o.lp < 16000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; f.connect(g); head = f; made.push(f); }
    s.connect(head); made.push(s); s.start(Math.max(0, t));
    if (o.stop) { g.gain.setValueAtTime(g.gain.value, t + o.stop); g.gain.linearRampToValueAtTime(0, t + o.stop + 0.08); s.stop(t + o.stop + 0.1); }
    this.reap(s, made);
  }
  private reap(s: AudioScheduledSourceNode, made: AudioNode[], extra?: () => void): void {
    this.live++; s.onended = () => { this.live--; for (const n of made) n.disconnect(); extra?.(); };
  }
  private osc(type: string, f: number, det: number, t: number, end: number, to: AudioNode, vib: boolean, bag: AudioNode[]): OscillatorNode {
    const o = this.ctx.createOscillator(); if (this.waves[type]) o.setPeriodicWave(this.waves[type]); else o.type = type as OscillatorType;
    o.frequency.value = f; o.detune.value = det; o.connect(to); if (vib) this.mix.vibrato.connect(o.detune); o.start(t); o.stop(end); bag.push(o); return o;
  }
  /** detuned, slowly opening chord */
  pad(t: number, dur: number, notes: number[], g: number, cut: number, d: Dest, atk = 0.9, rel = 1.4): void {
    const c = this.ctx, end = t + dur + rel, f = c.createBiquadFilter(), a = c.createGain(); f.type = 'lowpass'; f.Q.value = 0.6;
    f.frequency.setValueAtTime(cut * 0.55, t); f.frequency.linearRampToValueAtTime(cut * 1.25, t + dur * 0.55); f.frequency.linearRampToValueAtTime(cut * 0.7, end);
    env(a.gain, t, g / Math.sqrt(notes.length), atk, dur, rel); f.connect(a); const bag: AudioNode[] = [f, ...this.route(a, d, t)]; let last = null as OscillatorNode | null;
    const side = c.createGain(); side.gain.value = 0.55; side.connect(f); bag.push(side); // unequal pair: shimmer without deep beating
    notes.forEach((m, i) => { this.osc('soft', mtof(m), -2, t, end + 0.02, f, false, bag); last = this.osc('soft', mtof(m), 5 + ((i * 7 + m) % 5) * 0.9, t, end + 0.02, side, false, bag); });
    if (last) this.reap(last, bag);
  }
  bass(t: number, dur: number, midi: number, g: number, kind: 'round' | 'drive' | 'sub', d: Dest): void {
    const c = this.ctx, f = c.createBiquadFilter(), a = c.createGain(), rel = kind === 'sub' ? 0.25 : 0.07, end = t + dur + rel, fr = mtof(midi), bag: AudioNode[] = [f]; f.type = 'lowpass';
    if (kind === 'drive') { f.Q.value = 3; f.frequency.setValueAtTime(260 + 900 * g, t); f.frequency.exponentialRampToValueAtTime(230, t + Math.min(0.22, dur + 0.05)); }
    else if (kind === 'round') { f.Q.value = 0.8; f.frequency.setValueAtTime(720, t); f.frequency.exponentialRampToValueAtTime(260, t + 0.3); }
    else { f.Q.value = 0.5; f.frequency.value = 210; }
    const lvl = g * (kind === 'drive' ? 0.5 : 0.62);
    env(a.gain, t, lvl, kind === 'sub' ? 0.035 : 0.006, dur, rel, kind === 'sub' ? 0.75 : 0.55); f.connect(a); bag.push(...this.route(a, d, t));
    if (kind === 'drive') { this.osc('sawtooth', fr, -6, t, end + 0.02, f, false, bag); this.osc('sawtooth', fr, 7, t, end + 0.02, f, false, bag); } else this.osc('soft', fr, 0, t, end + 0.02, f, false, bag);
    this.reap(this.osc('sine', fr, 0, t, end + 0.02, a, false, bag), bag);
  }
  /** sung melody voices */
  lead(kind: 'horn' | 'reed' | 'strings', t: number, dur: number, midi: number, g: number, d: Dest): void {
    const c = this.ctx, f = c.createBiquadFilter(), a = c.createGain(), fr = mtof(midi), rel = kind === 'strings' ? 0.35 : 0.16, end = t + dur + rel, bag: AudioNode[] = [f]; f.type = 'lowpass'; f.Q.value = 0.9;
    const top = kind === 'horn' ? 1500 : kind === 'reed' ? 1900 : 2400, atk = kind === 'strings' ? 0.12 : kind === 'horn' ? 0.045 : 0.03;
    f.frequency.setValueAtTime(fr * 1.1, t); f.frequency.linearRampToValueAtTime(Math.max(top, fr * 2.2), t + atk * 2.2); f.frequency.setTargetAtTime(Math.max(top * 0.65, fr * 1.6), t + atk * 2.2, 0.25);
    env(a.gain, t, g * 0.34, atk, dur, rel, 0.8); f.connect(a); bag.push(...this.route(a, d, t));
    const w = kind === 'horn' ? 'horn' : kind === 'reed' ? 'reed' : 'soft'; this.osc(w, fr, -5, t, end + 0.02, f, true, bag); if (kind === 'strings') this.osc(w, fr, 11, t, end + 0.02, f, true, bag);
    this.reap(this.osc(w, fr, 5, t, end + 0.02, f, true, bag), bag);
  }
  /** short bowed ostinato note */
  spic(t: number, midi: number, g: number, d: Dest): void {
    const c = this.ctx, f = c.createBiquadFilter(), a = c.createGain(), fr = mtof(midi), bag: AudioNode[] = [f]; f.type = 'lowpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(700 + 2200 * g, t); f.frequency.exponentialRampToValueAtTime(420, t + 0.13);
    a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g * 0.36, t + 0.012); a.gain.setTargetAtTime(0, t + 0.05, 0.04); f.connect(a); bag.push(...this.route(a, d, t));
    this.osc('sawtooth', fr, -9, t, t + 0.32, f, false, bag); this.reap(this.osc('sawtooth', fr, 9, t, t + 0.32, f, false, bag), bag);
  }
  /** wordless choir: saws through vowel formants */
  choir(t: number, dur: number, notes: number[], g: number, d: Dest, atk = 0.12): void {
    const c = this.ctx, src = c.createGain(), a = c.createGain(), end = t + dur + 0.5, bag: AudioNode[] = [src]; env(a.gain, t, g * 1.1 / Math.sqrt(notes.length), atk, dur, 0.45, 0.8);
    for (const [fq, q, amp] of [[520, 3.2, 1], [980, 5, 0.6], [2550, 7, 0.22]]) { const b = c.createBiquadFilter(), bg = c.createGain(); b.type = 'bandpass'; b.frequency.value = fq; b.Q.value = q; bg.gain.value = amp; src.connect(b); b.connect(bg); bg.connect(a); bag.push(b, bg); }
    bag.push(...this.route(a, d, t)); let last: OscillatorNode | null = null; for (const m of notes) for (const s of [-8, 7]) last = this.osc('sawtooth', mtof(m), s, t, end + 0.02, src, true, bag); if (last) this.reap(last, bag);
  }
  /** shivering high cluster + low drone */
  tension(t: number, dur: number, root: number, rate: number, g: number, d: Dest): void {
    const c = this.ctx, a = c.createGain(), tr = c.createGain(), lfo = c.createGain(), f = c.createBiquadFilter(), bag: AudioNode[] = [tr, lfo, f], end = t + dur + 1; f.type = 'lowpass'; f.frequency.value = 1700; f.Q.value = 0.5;
    env(a.gain, t, g * 0.16, dur * 0.4, dur, 0.9); tr.gain.value = 0.6; lfo.gain.value = 0.4; this.osc('triangle', rate, 0, t, end, lfo, false, bag); lfo.connect(tr.gain); f.connect(tr); tr.connect(a); bag.push(...this.route(a, d, t));
    for (const [m, det] of [[root + 36, -6], [root + 36, 7], [root + 43, 4]]) this.osc('soft', mtof(m), det, t, end, f, true, bag);
    const lg = c.createGain(); lg.gain.value = 1.3; lg.connect(a); bag.push(lg); this.reap(this.osc('soft', mtof(root + 12), 0, t, end, lg, false, bag), bag);
  }
}
/** attack → hold (decaying to `sus`×) → release; all targets finite and non-overlapping */
function env(p: AudioParam, t: number, g: number, atk: number, dur: number, rel: number, sus = 1): void {
  const a = Math.min(atk, dur * 0.8); p.setValueAtTime(0, t); p.linearRampToValueAtTime(g, t + a); p.linearRampToValueAtTime(g * sus, t + Math.max(a + 0.001, dur)); p.linearRampToValueAtTime(0, t + dur + rel);
}
