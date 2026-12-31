/** Master mixing graph. Works on any BaseAudioContext (live or offline). */
import { impulse } from './dsp';

/** NaN-proof smoothed parameter move. */
export function glide(p: AudioParam, v: number, t: number, tau: number): void {
  if (Number.isFinite(v) && Number.isFinite(t) && tau > 0) p.setTargetAtTime(v, Math.max(0, t), tau);
}
export function gainNode(ctx: BaseAudioContext, v: number, to?: AudioNode): GainNode { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }
/** glide target that ignores no-op changes, so per-frame calls don't flood the automation timeline */
export class Smooth {
  private last: number;
  constructor(readonly param: AudioParam, init: number, private rel = 0.03) { param.value = init; this.last = init; }
  to(v: number, t: number, tau: number): void {
    if (!Number.isFinite(v)) return; const d = Math.abs(v - this.last); if (d === 0 || (d < this.rel * Math.max(Math.abs(this.last), Math.abs(v), 1e-3) && v !== 0)) return;
    this.last = v; glide(this.param, v, t, tau);
  }
}
function curve(fn: (x: number) => number): Float32Array<ArrayBuffer> { const c = new Float32Array(2049); for (let i = 0; i < c.length; i++) c[i] = fn((i / 1024) - 1); return c; }
export function panner(ctx: BaseAudioContext, pan: number, to: AudioNode): AudioNode {
  if (typeof ctx.createStereoPanner !== 'function' || !Number.isFinite(pan)) return to;
  const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(to); return p;
}

export class Mixer {
  readonly out: GainNode; readonly pre: GainNode;
  // music
  readonly musicIn: GainNode; readonly tape: DelayNode; readonly musicLP: Smooth; readonly musicDuck: GainNode; readonly musicVol: Smooth;
  readonly hall: GainNode; readonly echo: GainNode; readonly chorus: GainNode; readonly echoTime: (s: number) => void; readonly vibrato: GainNode;
  // sfx
  readonly sfxIn: GainNode; readonly sfxLP: Smooth; readonly sfxVol: Smooth; readonly room: GainNode; readonly cave: GainNode; readonly roomRet: Smooth; readonly caveRet: Smooth;
  readonly ui: GainNode; readonly uiVol: Smooth;

  constructor(readonly ctx: BaseAudioContext, dest: AudioNode) {
    const c = ctx;
    // master chain: warmth → glue compressor → limiter → safety clip (hard ceiling 0.97)
    this.out = gainNode(c, 0.8, dest);
    const clip = c.createWaveShaper(); clip.curve = curve((x) => { const v = x * 2, a = Math.abs(v); return Math.sign(v) * (a < 0.8 ? a : 0.8 + 0.17 * Math.tanh((a - 0.8) / 0.17)); }); clip.connect(this.out);
    const half = gainNode(c, 0.5, clip);
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -5; lim.knee.value = 2; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12; lim.connect(half);
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -17; comp.knee.value = 12; comp.ratio.value = 2.5; comp.attack.value = 0.012; comp.release.value = 0.22; comp.connect(gainNode(c, 0.6, lim));
    const sat = c.createWaveShaper(); sat.curve = curve((x) => Math.tanh(x * 2.6) / 1.3); sat.connect(comp); // input scaled ½ below: unity slope at 0
    this.pre = gainNode(c, 0.5, sat);

    // music
    const mv = gainNode(c, 1, this.pre); this.musicVol = new Smooth(mv.gain, 1);
    this.musicDuck = gainNode(c, 1, mv);
    const mlp = c.createBiquadFilter(); mlp.type = 'lowpass'; mlp.Q.value = 0.4; mlp.connect(this.musicDuck); this.musicLP = new Smooth(mlp.frequency, 18000);
    this.tape = c.createDelay(5); this.tape.delayTime.value = 0; this.tape.connect(mlp);
    // tilt: leave the sub to explosions, give plucks air
    const lo = c.createBiquadFilter(), hi = c.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 130; lo.gain.value = -5; hi.type = 'highshelf'; hi.frequency.value = 1500; hi.gain.value = 5; lo.connect(hi); hi.connect(this.tape);
    this.musicIn = gainNode(c, 0.36, lo);
    const conv = c.createConvolver(); conv.buffer = impulse(c, 2.9, { pre: 0.018, bright: 6500, damp: 0.12, early: 0.8, seed: 11 }); conv.connect(gainNode(c, 0.85, this.musicIn)); this.hall = gainNode(c, 1, conv);
    // ping-pong echo with darkening feedback
    const dl = c.createDelay(2), dr = c.createDelay(2), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2300; lp.Q.value = 0.2;
    this.echo = gainNode(c, 1, lp); lp.connect(dl); const wl = panner(c, -0.65, this.musicIn), wr = panner(c, 0.65, this.musicIn); dl.connect(wl); dl.connect(dr); dr.connect(wr); dr.connect(gainNode(c, 0.38, lp)); dr.connect(gainNode(c, 0.25, this.hall));
    dl.delayTime.value = dr.delayTime.value = 0.4;
    this.echoTime = (s) => { const t = c.currentTime; for (const d of [dl, dr]) glide(d.delayTime, Math.min(1.9, s), t, 0.05); };
    // chorus for pads
    this.chorus = gainNode(c, 1); this.chorus.connect(gainNode(c, 0.6, this.musicIn));
    for (const [base, rate, pan] of [[0.013, 0.31, -0.8], [0.019, 0.23, 0.8]]) {
      const d = c.createDelay(0.1); d.delayTime.value = base; const lfo = c.createOscillator(); lfo.frequency.value = rate; lfo.connect(gainNode(c, 0.0032)).connect(d.delayTime); lfo.start();
      this.chorus.connect(d); d.connect(panner(c, pan, gainNode(c, 0.55, this.musicIn)));
    }
    const v = c.createOscillator(); v.frequency.value = 5.1; this.vibrato = gainNode(c, 7); v.connect(this.vibrato); v.start();

    // sfx
    const sv = gainNode(c, 1, this.pre); this.sfxVol = new Smooth(sv.gain, 1);
    const slp = c.createBiquadFilter(); slp.type = 'lowpass'; slp.Q.value = 0.5; slp.connect(sv); this.sfxLP = new Smooth(slp.frequency, 18000);
    this.sfxIn = gainNode(c, 1, slp);
    const r1 = c.createConvolver(); r1.buffer = impulse(c, 0.5, { pre: 0.004, bright: 5000, damp: 0.25, early: 1.2, seed: 21 });
    const g1 = gainNode(c, 0.5, slp); r1.connect(g1); this.room = gainNode(c, 1, r1); this.roomRet = new Smooth(g1.gain, 0.5, 0.08);
    const r2 = c.createConvolver(); r2.buffer = impulse(c, 2.3, { pre: 0.03, bright: 4200, damp: 0.1, early: 1, seed: 31 });
    const g2 = gainNode(c, 0.3, slp); r2.connect(g2); this.cave = gainNode(c, 1, r2); this.caveRet = new Smooth(g2.gain, 0.3, 0.08);
    const uv = gainNode(c, 1, this.pre); this.uiVol = new Smooth(uv.gain, 1); this.ui = gainNode(c, 1, uv); this.ui.connect(gainNode(c, 0.12, this.hall));
  }
}
