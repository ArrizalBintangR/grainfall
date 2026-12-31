/** Tiny offline DSP toolkit. Percussive sounds are rendered once into Float32Arrays (cheap to play, identical in every browser). */
import { Rng } from '../core/rng';

export type Buf = Float32Array<ArrayBuffer>;
const TAU = Math.PI * 2;
export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
export const db = (d: number): number => Math.pow(10, d / 20);

const ST = new Float32Array(8194); for (let i = 0; i < ST.length; i++) ST[i] = Math.sin((i / 8192) * TAU);
/** table sine of a phase in turns (≥ 0) */
const sinT = (u: number): number => { const x = (u - Math.floor(u)) * 8192, i = x | 0; return ST[i] + (ST[i + 1] - ST[i]) * (x - i); };

/** One sound being painted: additive layers onto a mono buffer. Decay arguments are -60 dB times in seconds. */
export class Paint {
  readonly out: Buf; readonly n: number;
  constructor(readonly sr: number, readonly dur: number, readonly rng: Rng) {
    this.n = Math.max(64, Math.ceil(sr * dur)); this.out = new Float32Array(this.n);
  }
  /** decaying sine partials: [freq, amp, decay] — modal synthesis for struck solids */
  modal(t0: number, parts: readonly (readonly [number, number, number])[], gain = 1, attack = 0.0006): this {
    const { sr, out, n } = this, i0 = Math.floor(t0 * sr), an = Math.max(1, attack * sr);
    for (const [f, a, d] of parts) {
      if (f >= sr * 0.46 || f <= 0) continue;
      const w = (TAU * f) / sr, ph = this.rng.next() * 0.6, c = 2 * Math.cos(w), k = Math.exp(-6.908 / (d * sr));
      let s1 = Math.sin(ph - w), s2 = Math.sin(ph - 2 * w), e = a * gain;
      const end = Math.min(n, i0 + Math.ceil(d * sr * 1.25));
      for (let i = i0, j = 0; i < end; i++, j++) {
        const s = c * s1 - s2; s2 = s1; s1 = s; e *= k;
        out[i] += j < an ? (s * e * j) / an : s * e;
      }
    }
    return this;
  }
  /** pitched body: sine sweeping f0→f1 with time constant `sweep` */
  thump(t0: number, f0: number, f1: number, sweep: number, decay: number, gain = 1, drive = 0): this {
    const { sr, out, n } = this, i0 = Math.floor(t0 * sr), k = Math.exp(-6.908 / (decay * sr)), ks = Math.exp(-1 / (sweep * sr));
    let ph = 0, e = 1, f = f0 - f1; const an = 0.0015 * sr, end = Math.min(n, i0 + Math.ceil(decay * sr * 1.3));
    for (let i = i0, j = 0; i < end; i++, j++) {
      ph += (f1 + f) / sr; f *= ks; e *= k;
      let s = sinT(ph) * e; if (drive) s = Math.tanh(s * (1 + drive)) / Math.tanh(1 + drive);
      out[i] += s * gain * (j < an ? j / an : 1);
    }
    return this;
  }
  /** filtered noise with sweeping cutoff (f0→f1 exponentially across the duration) */
  noise(t0: number, dur: number, o: { type?: 'lp' | 'bp' | 'hp'; f0: number; f1?: number; q?: number; a?: number; d?: number; gain?: number;
    /** bell envelope instead of attack/decay */ bell?: number; /** 0..1 random amplitude graininess */ grit?: number; gritHz?: number; pink?: boolean }): this {
    const { sr, out, n, rng } = this, i0 = Math.floor(t0 * sr), N = Math.min(n - i0, Math.ceil(dur * sr));
    const f1 = o.f1 ?? o.f0, k = 1 / (o.q ?? 0.8), a = Math.max(8, (o.a ?? 0.002) * sr), kd = Math.exp(-6.908 / ((o.d ?? dur) * sr));
    const type = o.type ?? 'bp', gain = o.gain ?? 1; let ic1 = 0, ic2 = 0, a1 = 0, a2 = 0, a3 = 0, e = 1, pk = 0, gr = 1, gt = 1, gc = 0;
    const gp = Math.max(4, sr / (o.gritHz ?? 220)), tail = Math.min(N * 0.2, 0.012 * sr);
    for (let i = 0; i < N; i++) {
      if ((i & 31) === 0) {
        const f = Math.min(sr * 0.45, o.f0 * Math.pow(f1 / o.f0, i / N)), g = Math.tan((Math.PI * f) / sr);
        a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2;
      }
      let x = rng.next() * 2 - 1;
      if (o.pink) { pk = pk * 0.96 + x * 0.24; x = pk + x * 0.12; }
      const v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3; ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
      let s = type === 'lp' ? v2 : type === 'bp' ? v1 * k : x - k * v1 - v2;
      if (o.grit) { if (--gc <= 0) { gc = gp * (0.4 + rng.next() * 1.2); gt = 1 - o.grit * rng.next(); } gr += (gt - gr) * 0.02; s *= gr; }
      let env: number;
      if (o.bell !== undefined) { const p = i / N, m = o.bell; const u = p < m ? p / m : (1 - p) / (1 - m); env = u * u * (3 - 2 * u); }
      else { env = i < a ? i / a : (e *= kd); if (N - i < tail) env *= (N - i) / tail; }
      out[i0 + i] += s * env * gain;
    }
    return this;
  }
  /** scatter `count` small events; density falls off with `skew` (>1 = front loaded) */
  scatter(t0: number, span: number, count: number, skew: number, fn: (t: number, k: number, r: Rng) => void): this {
    for (let i = 0; i < count; i++) { const u = Math.pow(this.rng.next(), skew); fn(t0 + u * span, u, this.rng); }
    return this;
  }
  /** simple 2-op FM tone; index decays with id (s) */
  fm(t0: number, f: number, ratio: number, index: number, id: number, decay: number, gain = 1, attack = 0.002, f1 = f): this {
    const { sr, out, n } = this, i0 = Math.floor(t0 * sr), kd = Math.exp(-6.908 / (decay * sr)), ki = Math.exp(-6.908 / (id * sr));
    let e = gain, ix = index, p = 0, m = 0; const an = Math.max(1, attack * sr), end = Math.min(n, i0 + Math.ceil(decay * sr * 1.2)), N = end - i0;
    const kf = f === f1 ? 1 : Math.pow(f1 / f, 1 / Math.max(1, N)); let inc = f / sr; ix /= TAU; p = 64;
    for (let i = i0, j = 0; i < end; i++, j++) {
      p += inc; m += inc * ratio; inc *= kf; e *= kd; ix *= ki;
      out[i] += sinT(p + ix * sinT(m)) * e * (j < an ? j / an : 1);
    }
    return this;
  }
  drive(a: number): this { const o = this.out, k = 1 / Math.tanh(a); for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i] * a) * k; return this; }
  lowpass(f: number): this {
    const o = this.out, c = 1 - Math.exp((-TAU * f) / this.sr); let y = 0; for (let i = 0; i < o.length; i++) { y += c * (o[i] - y); o[i] = y; } return this;
  }
  highpass(f: number): this {
    const o = this.out, c = 1 - Math.exp((-TAU * f) / this.sr); let y = 0; for (let i = 0; i < o.length; i++) { y += c * (o[i] - y); o[i] -= y; } return this;
  }
  /** short comb = small resonant body */
  body(ms: number, fb: number, mix: number): this {
    const o = this.out, d = Math.max(1, Math.floor((ms / 1000) * this.sr)), b = new Float32Array(d); let p = 0;
    for (let i = 0; i < o.length; i++) { const y = b[p]; b[p] = o[i] + y * fb; o[i] += y * mix; p = (p + 1) % d; } return this;
  }
  reverse(): this { this.out.reverse(); return this; }
  /** DC removal, peak normalise, declick both ends */
  done(peak = 0.9, fadeOut = 0.02): Buf {
    this.highpass(18); const o = this.out; let m = 1e-6; for (let i = 0; i < o.length; i++) { const v = Math.abs(o[i]); if (v > m) m = v; }
    if (!Number.isFinite(m)) { o.fill(0); m = 1; } // one NaN would poison every downstream filter
    const k = peak / m, f = Math.min(o.length >> 1, Math.floor(fadeOut * this.sr));
    for (let i = 0; i < o.length; i++) o[i] *= k;
    for (let i = 0; i < f; i++) o[o.length - 1 - i] *= i / f;
    for (let i = 0; i < 16; i++) o[i] *= i / 16;
    return o;
  }
  /** turn into a seamless loop by crossfading `x` seconds of tail into the head; normalises RMS */
  loop(x: number, rms = 0.18): Buf {
    const o = this.out, f = Math.floor(x * this.sr), L = o.length - f, r = new Float32Array(L); this.highpass(20);
    for (let i = 0; i < L; i++) r[i] = o[i];
    for (let i = 0; i < f; i++) { const u = i / f; r[i] = o[i] * Math.sqrt(u) + o[L + i] * Math.sqrt(1 - u); }
    let s = 0; for (let i = 0; i < L; i++) s += r[i] * r[i]; const k = rms / Math.sqrt(s / L + 1e-9);
    for (let i = 0; i < L; i++) r[i] = Math.max(-1, Math.min(1, r[i] * k)); return r;
  }
}

/** Karplus-Strong string. bright 0..1 excitation/loop brightness, t60 in s, pick = pluck position 0..0.5 */
export function karplus(sr: number, f: number, dur: number, o: { bright: number; t60: number; pick: number; seed: number; noise?: number }): Buf {
  const n = Math.ceil(sr * dur), out = new Float32Array(n), rng = new Rng(o.seed);
  const w = (TAU * f) / sr, c = Math.min(0.97, 0.35 + o.bright * 0.6 + f / 9000);
  // loop filter y += c(x-y): exact phase delay at f
  const a = 1 - c, ph = Math.atan2(a * Math.sin(w), 1 - a * Math.cos(w)) / w;
  const mag = c / Math.sqrt(1 - 2 * a * Math.cos(w) + a * a), D = sr / f - ph, N = Math.floor(D - 0.5), fr = D - N; // allpass fraction .5..1.5
  const ap = (1 - fr) / (1 + fr), g = Math.min(0.99995, Math.exp(-6.908 / (o.t60 * f)) / mag); // ≤ 1 or DC would grow
  const line = new Float32Array(N); let s = 0;
  const cx = 0.12 + o.bright * 0.7; for (let i = 0; i < N; i++) { s += cx * (rng.next() * 2 - 1 - s); line[i] = s; }
  const pk = Math.max(1, Math.floor(N * o.pick)), exc = line.slice(); let mean = 0;
  for (let i = 0; i < N; i++) { line[i] = exc[i] - exc[(i - pk + N) % N]; mean += line[i]; } mean /= N; for (let i = 0; i < N; i++) line[i] -= mean;
  let p = 0, y = 0, ax = 0, ay = 0;
  for (let i = 0; i < n; i++) {
    const x = line[p]; y += c * (x - y); const v = y * g; ay = ap * (v - ay) + ax; ax = v; line[p] = ay; out[i] = x; if (++p >= N) p = 0;
  }
  return out;
}

/** Stereo reverb impulse: early reflections + decaying noise whose highs die sooner. */
export function impulse(ctx: BaseAudioContext, dur: number, o: { pre: number; bright: number; damp: number; early: number; seed: number }): AudioBuffer {
  const sr = ctx.sampleRate, n = Math.ceil(sr * dur), b = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch), rng = new Rng(o.seed + ch * 7919), p0 = Math.floor(o.pre * sr); let y = 0, y2 = 0;
    const k = Math.exp(-6.908 / (dur * 0.95 * sr)); let e = 1;
    for (let i = p0; i < n; i++) {
      const u = (i - p0) / n, f = o.bright * Math.pow(o.damp, u); const c = 1 - Math.exp((-TAU * f) / sr);
      y += c * (rng.next() * 2 - 1 - y); y2 += 0.6 * (y - y2); e *= k; const on = Math.min(1, (i - p0) / (0.018 * sr));
      d[i] = y2 * e * on * (n - i < 400 ? (n - i) / 400 : 1);
    }
    for (let i = 0; i < 9; i++) { const t = p0 + Math.floor((0.004 + rng.next() * 0.07) * sr); if (t < n) d[t] += (rng.next() < 0.5 ? -1 : 1) * o.early * (1 - i / 12); }
    let m = 0; for (let i = 0; i < n; i++) { m += d[i]; } m /= n; for (let i = 0; i < n; i++) d[i] -= m * (1 - i / n);
  }
  return b;
}
