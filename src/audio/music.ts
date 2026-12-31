/** Adaptive score player: lookahead step sequencer, vertical layers driven by intensity, horizontal form changes on section/bar lines. */
import { Rng, mixSeed } from '../core/rng';
import type { Bank } from './bank';
import { gainNode, glide, Smooth, type Mixer } from './graph';
import type { Dest, Instruments } from './instruments';
import { LAYERS, SONGS, parseChord, parseMel, type Chord, type Inst, type Kit, type LayerId, type LeadId, type MelNote, type Section, type Song, type SongId } from './songs';

const sm = (a: number, b: number, x: number): number => { if (b <= a) return 1; const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const HALL: Record<LayerId, number> = { pad: 0.45, bass: 0.03, arp: 0.24, melody: 0.4, pulse: 0.35, perc: 0.16, tension: 0.6, combat: 0.2, boss: 0.45 };
const ECHO: Record<LayerId, number> = { pad: 0, bass: 0, arp: 0.14, melody: 0.26, pulse: 0.12, perc: 0.03, tension: 0, combat: 0, boss: 0.06 };
/** static layer trims, balanced by measurement (dev/audio.html render mode) */
const TRIM: Record<LayerId, number> = { pad: 0.24, bass: 0.36, arp: 0.34, melody: 0.38, pulse: 0.24, perc: 0.62, tension: 0.6, combat: 0.9, boss: 0.72 };
const PAN: Record<string, number> = { tek: 0.25, shaker: -0.35, rim: 0.4, taiko_h: 0.22, metal_hit: -0.3, hat_ind: 0.3, chain: 0.45, anvil: -0.2, tick: -0.15, drip: 0.5 };
const LEAD_GAIN: Partial<Record<LeadId, number>> = { oud: 0.95, kalimba: 0.8, musicbox: 0.62, fmbell: 0.75, glass: 0.72, felt: 1, harp: 0.9, horn: 1, reed: 0.85, strings: 0.8 };
const COMBAT_GAIN: Record<string, number> = { taiko: 1, taiko_h: 0.6, clap: 0.4, anvil: 0.34, metal_hit: 0.3, hat_ind: 0.22, shaker: 0.4 };

interface Parsed { chords: Chord[]; mel: MelNote[][] }
const parsed = new Map<Section, Parsed>();
const parse = (s: Section): Parsed => { let p = parsed.get(s); if (!p) { p = { chords: s.chords.map(parseChord), mel: (s.mel ?? []).map(parseMel) }; parsed.set(s, p); } return p; };

class Player {
  readonly out: GainNode; private layers = {} as Record<LayerId, { s: Smooth; dest: Dest; level: number }>;
  private nodes: AudioNode[] = [];
  bar = -1; step = 0; next: number; bpm: number; section = 'I'; secBar = 0; reps = 0; inst: LeadId | null = null; private melAlt = 0; private melOn = true; private echoed = 0;
  readonly rng: Rng; chord: Chord = { root: 2, pcs: [2, 5, 9] }; private lastDown = -1;
  constructor(private d: Director, readonly song: Song, t: number, readonly key: number, seed: number) {
    const c = d.mix.ctx; this.rng = new Rng(seed); this.next = t; this.bpm = song.bpm; this.out = gainNode(c, 0, d.mix.musicIn); this.out.gain.setValueAtTime(0, Math.max(0, t - 0.05)); this.out.gain.linearRampToValueAtTime(1, t + 0.05);
    const hall = gainNode(c, 0, d.mix.hall), echo = gainNode(c, 0, d.mix.echo); hall.gain.value = 1; echo.gain.value = 1; this.nodes.push(this.out, hall, echo); this.wet = [hall, echo];
    for (const l of LAYERS) { const g = c.createGain(); g.connect(this.out); if (l === 'pad') { g.disconnect(); g.connect(d.mix.chorus); this.padG = g; }
      const h = gainNode(c, HALL[l], hall); g.connect(h); this.nodes.push(g, h); if (ECHO[l]) { const e = gainNode(c, ECHO[l], echo); g.connect(e); this.nodes.push(e); }
      this.layers[l] = { s: new Smooth(g.gain, 0, 0.04), dest: { dry: g }, level: 0 }; }
    this.section = song.sections.I ? 'I' : 'A'; this.enter(t); this.prepare();
  }
  private prepare(): void {
    const l: [Inst, number][] = [], seen = new Set<string>(), add = (i: LeadId | Inst, m: number): void => { if (i !== 'horn' && i !== 'reed' && i !== 'strings' && !seen.has(i + m)) { seen.add(i + m); l.push([i, m]); } }, keep = this.chord;
    for (const s of Object.values(this.song.sections)) { const P = parse(s); s.arp?.forEach((a) => P.chords.forEach((c) => { this.chord = c; for (const ch of a) if (ch !== '.') add(this.song.arpInst, this.tone(parseInt(ch, 16), this.song.arpLo)); })); }
    this.chord = keep; for (const s of Object.values(this.song.sections)) for (const i of s.lead ?? []) for (const m of parse(s).mel) for (const n of m) add(i, n.midi + this.key);
    this.d.ins.prepare(l.slice(0, 110));
  }
  private wet: GainNode[]; private padG!: GainNode;
  mixTo(I: number, boss: boolean, t: number, first: boolean): void {
    for (const l of LAYERS) {
      const m = this.song.mix[l]; let v = 0; if (m && (l !== 'boss' || boss)) v = sm(m[0], m[1], I) * (m[2] + (m[3] - m[2]) * I); if (boss && l === 'melody') v = 0;
      const L = this.layers[l]; if (v < 0.02) v = 0; const up = v > L.level; L.level = v; const tgt = v * TRIM[l];
      if (first) { L.s.param.setValueAtTime(tgt, Math.max(0, t)); L.s.to(tgt, t, 0.01); } else L.s.to(tgt, t, up ? (l === 'combat' || l === 'boss' ? 0.25 : 0.9) : 2.2);
    }
  }
  /** fade & dispose */
  stop(t: number, tau: number): void {
    const c = this.d.mix.ctx, T = Math.max(t, c.currentTime); for (const g of [this.out, this.padG, ...this.wet]) { g.gain.cancelScheduledValues(T); g.gain.setTargetAtTime(0, T, tau); }
    const end = c.createBufferSource(); end.buffer = this.d.silence; end.connect(this.out); end.start(T + tau * 7 + 0.1); end.onended = () => { for (const n of this.nodes) n.disconnect(); end.disconnect(); };
  }
  private on(l: LayerId): boolean { return this.layers[l].level > 0.01; }
  private enter(_t: number): void {
    const s = this.song.sections[this.section], r = this.rng; this.secBar = 0; this.melAlt = s.mel ? r.int(0, s.mel.length - 1) : 0; this.inst = s.lead ? r.pick(s.lead) : null;
    this.melOn = this.reps < 2 || r.chance(this.d.intensity < 0.25 ? 0.72 : 0.88);
  }
  private advance(): void {
    const s = this.song.sections[this.section]; let nx = s.next ?? '', boss = this.d.boss && !!this.song.sections.X;
    if (boss) nx = 'X'; else if (!nx || !this.song.sections[nx]) { const hot = this.d.intensity > 0.5; nx = this.rng.weighted(this.song.form, ([k, w]) => (k === this.section ? w * 0.35 : k === 'C' && hot ? 0 : w))[0]; }
    this.reps++; this.section = nx;
  }
  /** schedule one sixteenth at this.next */
  tick(): void {
    const sg = this.song, D = this.d; let t = this.next;
    if (this.step === 0) {
      this.bar++;
      if (this.bar > 0) { this.secBar++; const s = sg.sections[this.section], x = this.section === 'X', wantX = D.boss && !!sg.sections.X; if (this.secBar >= s.chords.length || x !== wantX) { this.advance(); this.enter(t); if (x !== wantX && wantX) this.cymbal(t, 0.5); } }
      const want = sg.bpm * D.tempo * (this.section === 'X' ? 1.1 : 1) * (1 + 0.05 * D.intensity); this.bpm = want; D.mix.echoTime((60 / want) * 0.75);
      if (D.intensity > 0.62 && this.lastDown < 0) { this.cymbal(t, 0.32); this.lastDown = 1; } else if (D.intensity < 0.3) this.lastDown = -1;
    }
    const sec = sg.sections[this.section], P = parse(sec), st = this.step, spb = 60 / this.bpm / 4, r = this.rng; this.chord = P.chords[this.secBar % P.chords.length];
    const swung = t + (st & 1 ? sg.swing * spb : 0), hum = (): number => swung + r.next() * 0.006, last = this.secBar === sec.chords.length - 1; D.lastChord = this.chord; D.lastKey = this.key;
    if (st === 0) this.barStart(t, sec, spb, last);
    // arpeggio
    if (this.on('arp') && sec.arp) { const ch = sec.arp[(this.secBar + (this.reps & 1)) % sec.arp.length][st]; if (ch && ch !== '.' && !(D.intensity < 0.3 && r.chance(0.08))) {
      const m = this.tone(parseInt(ch, 16), sg.arpLo); D.ins.hit(D.ins.note(sg.arpInst, m), hum(), (st % 4 === 0 ? 0.95 : 0.7) * r.range(0.82, 1), this.layers.arp.dest, { pan: (((st * 5) % 7) - 3) * 0.09 }); } }
    // bass
    if (this.on('bass') && sec.bass) { const pat = sec.bass[this.secBar % sec.bass.length], ch = pat[st]; if (ch && ch !== '.' && ch !== '-') {
      let n = 1; while (st + n < sg.steps && pat[st + n] === '-') n++; let m = this.place(this.chord.root, sg.bassLo) + this.key; m += ch === '5' ? 7 : ch === '8' ? 12 : ch === 'b' ? 1 : 0;
      D.ins.bass(swung, Math.min(n * spb * 0.94, 3.2), m, (st === 0 ? 1 : 0.8) * r.range(0.9, 1), sg.bassKind, this.layers.bass.dest); } }
    // melody / boss theme
    const ml: LayerId = this.section === 'X' ? 'boss' : 'melody';
    if (P.mel.length && this.on(ml) && (this.melOn || ml === 'boss')) { const g = this.secBar * sg.steps + st; for (const n of P.mel[this.melAlt]) if (n.step === g) this.sing(n, hum(), spb, ml); }
    // drums
    const full = sec.drums !== 'none' && sec.drums !== 'sparse', calm = sec.drums === 'sparse'; const hot = this.on('combat');
    if (this.on('pulse')) this.kit(sg.pulse, st, hum, 'pulse', 1);
    if (this.on('perc') && (full || (calm && st % 8 === 0))) this.kit(sg.kit, st, hum, 'perc', 1);
    if (hot) { this.kit(sg.combat, st, hum, 'combat', 1); if (sg.ost.length) { const ch = sg.ost[this.secBar % sg.ost.length][st]; if (ch && ch !== '.') D.ins.spic(hum(), this.tone(+ch, 41), (st % 4 === 0 ? 1 : 0.68) * r.range(0.85, 1), this.layers.combat.dest); } }
    if (last && sg.fill && full && (hot || this.on('perc'))) { const ch = sg.fill[st]; if (ch && ch !== '.') this.drum(sg.fillInst, hum(), (+ch / 9) * 0.6, hot ? 'combat' : 'perc'); }
    this.next = t + spb; this.step = (st + 1) % sg.steps;
  }
  private barStart(t: number, sec: Section, spb: number, last: boolean): void {
    const sg = this.song, D = this.d, bar = spb * sg.steps, c = this.chord, P = parse(sec), prev = P.chords[(this.secBar + P.chords.length - 1) % P.chords.length], nxt = P.chords[(this.secBar + 1) % P.chords.length];
    if (this.on('pad') && !(this.secBar > 0 && prev.root === c.root && prev.pcs.length === c.pcs.length)) {
      const hold = !last && nxt.root === c.root && nxt.pcs.length === c.pcs.length ? 2 : 1; const v = c.pcs.map((p) => this.place(p, sg.padLo)).sort((a, b) => a - b); if (v.length > 2) v[1] += 12; if (v.length > 4) v.shift();
      D.ins.pad(t, bar * hold, v.map((m) => m + this.key), sg.padGain, sg.padCut * (1 + 0.9 * D.intensity), this.layers.pad.dest, Math.min(1.1, bar * 0.4), Math.min(1.6, bar * 0.6));
    }
    if (this.on('tension') && this.secBar % 2 === 0) D.ins.tension(t, bar * 2, this.place(c.root, 36) + this.key, (this.bpm / 60) * 4, 1, this.layers.tension.dest);
    if (this.section === 'X' && this.on('boss')) { const v = c.pcs.map((p) => this.place(p, 57) + this.key); D.ins.choir(t, bar * (this.secBar % 4 === 3 ? 0.9 : 0.42), v, 0.75, this.layers.boss.dest, 0.07); if (this.reps % 2) D.ins.choir(t + bar * 0.5, bar * 0.35, v, 0.5, this.layers.boss.dest, 0.07); }
  }
  private sing(n: MelNote, t: number, spb: number, l: LayerId): void {
    const D = this.d, r = this.rng, dest = this.layers[l].dest, id: LeadId = this.inst ?? 'felt', m = n.midi + this.key, v = (LEAD_GAIN[id] ?? 0.8) * r.range(0.82, 1) * (n.step % 8 === 0 ? 1 : 0.88);
    const one = (tt: number, mm: number, vv: number, len: number): void => { if (id === 'horn' || id === 'reed' || id === 'strings') D.ins.lead(id, tt, len, mm, vv, dest); else D.ins.hit(D.ins.note(id, mm), tt, vv, dest, { pan: 0.08 }); };
    if (n.len >= 4 && l === 'melody' && r.chance(0.16)) { one(t, this.scaleStep(m, 1), v * 0.55, spb * 0.5); t += spb * 0.55; } // grace note
    one(t, m, v, n.len * spb * 0.93);
    if (this.reps % 3 === 2 && l === 'melody' && n.len >= 6 && r.chance(0.5)) one(t + spb * 3, this.tone(2, m - 12), v * 0.4, spb * 2); // answering harmony
    if (l === 'boss' && id === 'horn') D.ins.lead('horn', t, n.len * spb * 0.9, m - 12, v * 0.7, dest);
  }
  private kit(k: Kit, st: number, hum: () => number, l: LayerId, g: number): void {
    for (const name in k) { const pats = k[name], ch = pats[(this.secBar + (this.reps % 2)) % pats.length][st]; if (ch && ch !== '.') this.drum(name, hum(), (+ch / 9) * g, l); else if (l === 'perc' && ch && (name === 'tek' || name === 'taiko_h') && this.rng.chance(0.05)) this.drum(name, hum(), 0.18, l); }
  }
  private drum(name: string, t: number, v: number, l: LayerId): void {
    const D = this.d, r = this.rng, nv = D.bank.variants(name), vr = name === 'tick' ? (this.step % 8 === 0 ? 0 : 1) : r.int(0, nv - 1), b = D.bank.get(name, vr); if (!b) return;
    const g = l === 'combat' ? (COMBAT_GAIN[name] ?? 0.6) : name === 'shaker' ? 0.4 : name === 'hat_ind' ? 0.35 : name === 'metal_hit' ? 0.4 : name === 'snare_ind' ? 0.6 : name === 'kick_ind' ? 0.85 : 0.9;
    D.ins.hit(b, t, g * Math.pow(v, 1.4), this.layers[l].dest, { rate: r.range(0.97, 1.03), pan: PAN[name], lp: 1800 + v * 14000 });
  }
  private cymbal(t: number, v: number): void { const b = this.d.bank.get('crash'); if (b) this.d.ins.hit(b, t, v, { dry: this.out, hall: this.wet[0], hallAmt: 0.3 }, { lp: 9000 }); }
  private place(pc: number, lo: number): number { return lo + ((((pc - lo) % 12) + 12) % 12); }
  /** i-th chord tone above lo (wraps into higher octaves) */
  tone(i: number, lo: number): number { const v = this.chord.pcs.slice(0, 4).map((p) => this.place(p, lo)).sort((a, b) => a - b); return v[i % v.length] + 12 * Math.floor(i / v.length) + this.key; }
  private scaleStep(m: number, dir: 1 | -1): number { for (let k = 1; k < 4; k++) if (this.song.scale.includes((((m - this.key + k * dir) % 12) + 12) % 12)) return m + k * dir; return m + 2 * dir; }
  degree(i: number, lo: number): number { const s = this.song.scale, n = s.length, v = s.map((p) => this.place(p, lo)).sort((a, b) => a - b); return v[((i % n) + n) % n] + 12 * Math.floor(i / n) + this.key; }
}

export class Director {
  intensity = 0; boss = false; tempo = 1; key = 0; lastChord: Chord = { root: 2, pcs: [2, 5, 9] }; lastKey = 0; silence: AudioBuffer;
  private cur: Player | null = null; private fresh = true; private seed = 1; readonly sting: Dest; private lookahead = 0.22;
  constructor(readonly mix: Mixer, readonly ins: Instruments, readonly bank: Bank) {
    this.silence = mix.ctx.createBuffer(1, 32, mix.ctx.sampleRate); const g = gainNode(mix.ctx, 0.3, mix.sfxIn), h = gainNode(mix.ctx, 0.3, mix.cave); this.sting = { dry: g, hall: h, hallAmt: 0.9 }; // via sfx bus: audible with music off, untouched by ducking
  }
  get songId(): SongId | null { return this.cur?.song.id ?? null; }
  get info(): string { const p = this.cur; return p ? `${p.song.id} ${p.section}${p.secBar} bpm ${p.bpm.toFixed(0)} key ${p.key >= 0 ? '+' : ''}${p.key} lead ${p.inst ?? '-'}` : '-'; }
  /** crossfade to a song; no-op if it is already playing in the same key */
  play(id: SongId | null, key: number, tempo: number, seed: number, delay = 0.3, fade = 0.45): void {
    if (id === this.songId && (this.cur?.key ?? 0) === key) { this.tempo = tempo; return; }
    const t = this.mix.ctx.currentTime; this.cur?.stop(t, fade); this.tempo = tempo; this.key = key; this.seed = seed; this.fresh = true;
    this.cur = id ? new Player(this, SONGS[id], t + delay, key, mixSeed(seed, id.charCodeAt(0) * 31 + id.length)) : null;
  }
  update(intensity: number, boss: boolean): void {
    this.intensity = Math.max(0, Math.min(1, Number.isFinite(intensity) ? intensity : 0)); this.boss = boss; const p = this.cur; if (!p) return;
    const now = this.mix.ctx.currentTime; p.mixTo(this.intensity, boss, now, this.fresh); this.fresh = false;
    if (p.next < now - 0.08) { const lag = Math.ceil((now + 0.03 - p.next) / 0.1) * 0.1; p.next += lag; } // timer was throttled: slide the grid instead of bursting
    let guard = 64; while (p.next < now + this.lookahead && guard--) p.tick();
  }
  /** midi note of the current harmony, i counts chord tones upwards from lo */
  tone(i: number, lo: number): number { return this.cur ? this.cur.tone(i, lo) : lo + [0, 3, 7, 10][i % 4] + 12 * Math.floor(i / 4); }
  degree(i: number, lo: number): number { return this.cur ? this.cur.degree(i, lo) : this.tone(i, lo); }
  duck(depth: number, t: number, rel: number): void { const g = this.mix.musicDuck.gain; g.cancelScheduledValues(t); glide(g, 1 - Math.min(0.85, depth), t, 0.012); glide(g, 1, t + 0.09, rel); }

  // ── stingers ──
  play1(inst: Inst, i: number, lo: number, t: number, v: number, scale = false): void { this.ins.hit(this.ins.note(inst, scale ? this.degree(i, lo) : this.tone(i, lo)), t, v, this.sting); }
  one(name: string, t: number, v: number, rate = 1): void { const b = this.bank.get(name, 0); if (b) this.ins.hit(b, t, v, this.sting, { rate }); }
  stinger(kind: 'bossIntro' | 'bossPhase' | 'bossDead' | 'floor' | 'dead' | 'win' | 'blessing' | 'levelup'): void {
    const t = this.mix.ctx.currentTime + 0.02, I = this.ins, S = this.sting, k = this.lastKey, R = 38 + k + ((this.lastChord.root - 2 + 12) % 12 > 6 ? ((this.lastChord.root - 2) % 12) - 12 : (this.lastChord.root - 2 + 12) % 12);
    if (kind === 'bossIntro') { this.one('gong', t, 1.1); this.one('subdrop', t, 0.8); I.choir(t + 0.02, 2.2, [R + 12, R + 18, R + 24, R + 25], 1, S, 0.5); I.lead('horn', t, 0.9, R + 12, 1.2, S); I.lead('horn', t + 0.95, 1.7, R + 13, 1.3, S); for (let i = 0; i < 12; i++) this.one(i % 3 ? 'taiko_h' : 'taiko', t + 1.1 + i * 0.105, 0.25 + i * 0.05); }
    else if (kind === 'bossPhase') { this.one('gong', t, 0.6, 1.3); for (let i = 0; i < 6; i++) this.one('taiko', t + i * 0.09, 0.4 + i * 0.09); I.choir(t, 1.1, [R + 12, R + 13, R + 19], 0.9, S, 0.05); }
    else if (kind === 'bossDead') { this.one('gong', t, 1); this.one('subdrop', t, 0.7); I.choir(t + 0.5, 3.4, [R + 12, R + 19, R + 24, R + 28], 0.9, S, 1); I.pad(t + 0.5, 3.2, [R + 12, R + 19, R + 24, R + 28, R + 31], 0.4, 1800, S, 0.8, 2); [0, 7, 12, 16, 19, 24, 28, 31].forEach((q, i) => I.hit(I.note('harp', R + 24 + q), t + 0.6 + i * 0.11, 0.7, S)); }
    else if (kind === 'floor') { this.one('gong', t, 0.7); [0, 2, 4, 5].forEach((q, i) => this.play1('kalimba', q, 62, t + 0.35 + i * 0.16, 0.55 - i * 0.05)); }
    else if (kind === 'dead') { this.one('gong', t, 0.9, 0.75); [[74, 0], [73, 0.42], [69, 0.84], [65, 1.4]].forEach(([m, dt]) => I.hit(I.note('felt', m), t + dt, 0.85, S)); I.pad(t + 0.1, 2.6, [50, 57, 62, 65], 0.35, 700, S, 0.4, 1.8); }
    else if (kind === 'win') { this.one('gong', t, 0.8, 1.2); this.one('crash', t, 0.35); [[69, 0, 0.3], [74, 0.3, 0.3], [73, 0.6, 0.2], [74, 0.8, 1.4]].forEach(([m, dt, l]) => { I.lead('horn', t + dt, l, m, 0.9, S); I.lead('horn', t + dt, l, m - 5 - (m === 73 ? 0 : 0), 0.55, S); I.hit(I.note('musicbox', m + 12), t + dt, 0.5, S); }); I.choir(t + 0.8, 1.6, [62, 66, 69, 74], 0.7, S, 0.2); }
    else if (kind === 'blessing') { [0, 1, 2, 3, 4, 6].forEach((q, i) => this.play1('glass', q, 62, t + i * 0.07, 0.42)); I.choir(t, 1.3, [this.tone(0, 57), this.tone(1, 57), this.tone(2, 57)], 0.45, S, 0.35); this.one('revswell', t, 0.12, 1.2); }
    else { [0, 1, 2, 3, 4, 5].forEach((q, i) => this.play1('musicbox', q, 67, t + i * 0.075, 0.6)); I.lead('strings', t + 0.3, 0.9, this.tone(3, 60), 0.6, S); this.play1('harp', 0, 50, t, 0.7); }
  }
}
