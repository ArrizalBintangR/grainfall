/** Rendered one-shots and loops. Every recipe is a pure function of (sampleRate, variant). */
import { Rng, mixSeed } from '../core/rng';
import { Paint, type Buf } from './dsp';
import { Synth } from './synth';

type Recipe = { d: number; v?: number; peak?: number; f: (p: Paint, v: number) => void };
const R = (p: Paint, a: number, b: number): number => p.rng.range(a, b);

// ── struck-material building blocks (k = size multiplier: >1 bigger/lower) ──
const stone = (p: Paint, t: number, g: number, k = 1): void => {
  p.noise(t, 0.05 * k, { f0: 2100 / k, f1: 900 / k, q: 0.9, d: 0.05 * k, gain: g * 1.4 });
  p.modal(t, [[310 / k, 0.5, 0.07 * k], [640 / k * R(p, 0.95, 1.05), 0.35, 0.05 * k], [1430 / k, 0.2, 0.03]], g);
  p.thump(t, 190 / k, 80 / k, 0.02, 0.1 * k, g * 0.8);
};
const wood = (p: Paint, t: number, g: number, k = 1): void => {
  const b = R(p, 0.92, 1.08) / k;
  p.modal(t, [[205 * b, 0.9, 0.12 * k], [433 * b, 0.6, 0.09 * k], [792 * b, 0.45, 0.06], [1310 * b, 0.25, 0.04]], g);
  p.noise(t, 0.02, { f0: 2600, q: 0.7, d: 0.018, gain: g * 0.6 });
};
const metal = (p: Paint, t: number, g: number, k = 1, ring = 1): void => {
  const b = R(p, 0.96, 1.04) / k;
  p.modal(t, [[388 * b, 0.6, 0.5 * ring], [921 * b, 0.55, 0.42 * ring], [1507 * b, 0.4, 0.34 * ring], [2230 * b, 0.32, 0.26 * ring], [3167 * b, 0.22, 0.2 * ring], [4480 * b, 0.12, 0.12 * ring]], g * 0.7);
  p.noise(t, 0.015, { type: 'hp', f0: 3000, d: 0.012, gain: g * 0.35 });
};
const glass = (p: Paint, t: number, g: number, k = 1): void => {
  const b = R(p, 0.8, 1.25) / k;
  p.modal(t, [[2310 * b, 0.6, 0.16], [3720 * b, 0.45, 0.12], [5480 * b, 0.35, 0.08], [7900 * b, 0.2, 0.05]], g * 0.7);
};
const sand = (p: Paint, t: number, g: number, dur = 0.1): void => {
  p.noise(t, dur, { f0: 3600, f1: 1500, q: 0.6, a: dur * 0.12, d: dur, gain: g * 1.3, grit: 0.85, gritHz: 900 });
};
const bubble = (p: Paint, t: number, g: number, f: number, d = 0.05): void => { p.fm(t, f, 0.5, 0.2, d, d, g, 0.004, f * R(p, 1.5, 2.3)); };
const debris = (p: Paint, t: number, span: number, n: number, g: number, one: (p: Paint, t: number, g: number, k: number) => void): void => {
  p.scatter(t, span, n, 1.7, (tt, u, r) => one(p, tt, g * (1 - u * 0.75) * r.range(0.3, 1), r.range(0.35, 0.85)));
};
const crackle = (p: Paint, t: number, span: number, n: number, g: number): void => {
  p.scatter(t, span, n, 1.4, (tt, u, r) => { p.noise(tt, 0.006, { f0: r.range(1200, 5200), q: 1.6, a: 0.0003, d: 0.005, gain: g * (1 - u * 0.6) * r.range(0.3, 1.4) }); });
};
const whoosh = (p: Paint, dur: number, f: number, q: number, bell: number, g = 1): void => {
  p.noise(0, dur, { f0: f * 0.55, f1: f * 1.5, q, bell, gain: g }); p.noise(0, dur, { type: 'lp', f0: f * 0.4, bell: bell * 1.1, gain: g * 0.35, pink: true });
};
const boom = (p: Paint, k: number): void => { // k 0..1 size
  const L = 0.5 + k * 1.3;
  p.noise(0, 0.02, { type: 'hp', f0: 1500, d: 0.015, gain: 0.7 });
  p.thump(0, 170 - k * 60, 44 - k * 13, 0.05 + k * 0.05, L * 0.9, 1.25, 1.6);
  p.noise(0, L, { type: 'lp', f0: 5200, f1: 130, q: 0.6, a: 0.003, d: L * 0.9, gain: 1.5 });
  p.noise(0.01, L * 1.1, { type: 'lp', f0: 700, f1: 90, q: 0.5, d: L * 1.3, gain: 1.3, grit: 0.6, gritHz: 30, pink: true });
  p.drive(1.9);
  debris(p, 0.08, L * 1.05, Math.floor(14 + k * 34), 0.16, (q, t, g, s) => stone(q, t, g, s));
  p.noise(0.1, L, { f0: 2400, f1: 900, q: 0.5, a: 0.1, d: L * 0.9, gain: 0.12, grit: 0.95, gritHz: 500 });
};

export const RECIPES: Record<string, Recipe> = {
  // ── footsteps ──
  step_stone: { d: 0.16, v: 4, f: (p) => { stone(p, 0, 0.7, 0.8); sand(p, 0.012, 0.35, 0.06); } },
  step_sand: { d: 0.2, v: 4, f: (p) => { sand(p, 0, 1, R(p, 0.11, 0.16)); p.thump(0, 120, 70, 0.02, 0.06, 0.25); } },
  step_wood: { d: 0.2, v: 4, f: (p) => { wood(p, 0, 0.8, R(p, 1, 1.25)); p.thump(0, 130, 85, 0.02, 0.09, 0.6); } },
  step_metal: { d: 0.4, v: 4, f: (p) => { metal(p, 0, 0.35, R(p, 1.1, 1.3), 0.6); p.thump(0, 160, 95, 0.02, 0.09, 0.7); p.noise(0, 0.03, { f0: 1500, d: 0.03, gain: 0.5 }); } },
  step_glass: { d: 0.2, v: 4, f: (p) => { glass(p, 0, 0.35, 1.1); sand(p, 0, 0.5, 0.05); p.thump(0, 170, 100, 0.01, 0.05, 0.4); } },
  step_soft: { d: 0.18, v: 3, f: (p) => { p.noise(0, 0.1, { type: 'lp', f0: 1100, f1: 380, a: 0.008, d: 0.1, gain: 1.4 }); p.thump(0, 110, 70, 0.02, 0.07, 0.4); } },
  step_wet: { d: 0.26, v: 4, f: (p) => { p.noise(0, 0.12, { f0: 1500, f1: 600, q: 0.7, a: 0.006, d: 0.12, gain: 1 }); for (let i = 0; i < 3; i++) bubble(p, R(p, 0.01, 0.11), 0.3, R(p, 380, 850), 0.04); } },
  // ── impacts ──
  imp_stone: { d: 0.42, v: 4, f: (p) => { stone(p, 0, 1.1, 1.35); debris(p, 0.02, 0.28, 9, 0.35, (q, t, g, s) => stone(q, t, g, s)); } },
  imp_sand: { d: 0.36, v: 4, f: (p) => { p.thump(0, 130, 62, 0.03, 0.12, 0.8); sand(p, 0, 1.2, 0.3); } },
  imp_wood: { d: 0.4, v: 4, f: (p) => { wood(p, 0, 1.1, 1.3); p.thump(0, 150, 75, 0.03, 0.14, 0.8); debris(p, 0.02, 0.2, 5, 0.3, (q, t, g, s) => wood(q, t, g, s * 0.8)); } },
  imp_metal: { d: 0.8, v: 4, f: (p) => { metal(p, 0, 1, R(p, 0.95, 1.25), 1.2); p.thump(0, 220, 90, 0.02, 0.12, 0.7); } },
  imp_glass: { d: 0.5, v: 4, f: (p) => { p.noise(0, 0.03, { type: 'hp', f0: 3000, d: 0.03, gain: 0.7 }); debris(p, 0, 0.3, 12, 0.6, (q, t, g) => glass(q, t, g)); } },
  imp_soft: { d: 0.25, v: 3, f: (p) => { p.noise(0, 0.16, { type: 'lp', f0: 1500, f1: 300, a: 0.003, d: 0.15, gain: 1.4 }); p.thump(0, 120, 60, 0.03, 0.12, 0.8); } },
  imp_wet: { d: 0.4, v: 4, f: (p) => { p.noise(0, 0.2, { f0: 2000, f1: 500, q: 0.7, a: 0.003, d: 0.2, gain: 1.1 }); for (let i = 0; i < 7; i++) bubble(p, R(p, 0.01, 0.3), 0.3, R(p, 300, 1000), 0.05); } },
  dig: { d: 0.3, v: 5, f: (p) => { p.thump(0, 150, 70, 0.02, 0.1, 0.7); sand(p, 0, 1, 0.2); debris(p, 0, 0.18, 7, 0.4, (q, t, g, s) => stone(q, t, g, s)); } },
  // ── breaking ──
  brk_wood: { d: 0.8, v: 3, f: (p) => { p.thump(0, 170, 70, 0.03, 0.18, 0.9); wood(p, 0, 1, 1.5); crackle(p, 0, 0.12, 26, 0.6); debris(p, 0.04, 0.6, 14, 0.5, (q, t, g, s) => wood(q, t, g, s)); } },
  brk_glass: { d: 1.0, v: 3, f: (p) => { p.noise(0, 0.12, { type: 'hp', f0: 2600, d: 0.1, gain: 0.8 }); debris(p, 0, 0.85, 40, 0.6, (q, t, g, s) => glass(q, t, g, s * 1.4)); } },
  brk_stone: { d: 0.9, v: 3, f: (p) => { stone(p, 0, 1.2, 1.8); debris(p, 0.02, 0.75, 34, 0.55, (q, t, g, s) => stone(q, t, g, s * 1.2)); sand(p, 0.05, 0.4, 0.6); } },
  brk_metal: { d: 1.2, v: 3, f: (p) => { metal(p, 0, 1, 1.5, 2); debris(p, 0.05, 0.6, 7, 0.4, (q, t, g, s) => metal(q, t, g, s, 0.6)); p.thump(0, 180, 60, 0.03, 0.2, 0.9); } },
  // ── combat ──
  hit: { d: 0.24, v: 5, f: (p) => { p.thump(0, 260, 88, 0.016, 0.13, 1.1, 1); p.noise(0, 0.07, { f0: 1900, f1: 700, q: 0.7, d: 0.06, gain: 1.1 }); sand(p, 0.01, 0.55, 0.16); } },
  hit_heavy: { d: 0.42, v: 4, f: (p) => { p.thump(0, 230, 52, 0.028, 0.3, 1.3, 1.6); p.noise(0, 0.12, { f0: 1500, f1: 380, q: 0.6, d: 0.1, gain: 1.4 }); p.drive(1.6); sand(p, 0.015, 0.5, 0.32); crackle(p, 0, 0.08, 12, 0.35); } },
  crit: { d: 0.8, v: 3, f: (p) => { p.modal(0, [[1187, 0.5, 0.5], [1779, 0.55, 0.65], [2663, 0.5, 0.5], [3990, 0.35, 0.35], [5320, 0.2, 0.2]], 0.6, 0.0004); p.noise(0, 0.03, { type: 'hp', f0: 4000, d: 0.025, gain: 0.6 }); p.thump(0, 320, 70, 0.02, 0.2, 0.9, 1.2); } },
  kill: { d: 0.9, v: 4, f: (p) => { p.thump(0, 200, 45, 0.05, 0.34, 1, 1.2); p.noise(0, 0.7, { f0: 3000, f1: 500, q: 0.5, a: 0.004, d: 0.65, gain: 1.9, grit: 0.9, gritHz: 320 }); debris(p, 0.02, 0.5, 14, 0.3, (q, t, g, s) => stone(q, t, g, s)); } },
  hurt: { d: 0.5, v: 3, f: (p) => { p.thump(0, 190, 58, 0.04, 0.32, 1.2, 1.6); p.noise(0, 0.1, { f0: 900, f1: 300, d: 0.09, gain: 1.2 }); p.fm(0, 233, 1.41, 3, 0.2, 0.28, 0.35, 0.002, 160); debris(p, 0.02, 0.25, 6, 0.2, (q, t, g) => glass(q, t, g, 1.3)); } },
  death: { d: 2.8, v: 1, f: (p) => { p.thump(0, 150, 30, 0.35, 1.8, 1.2, 1.5); p.fm(0, 294, 1.5, 4, 1.6, 2.4, 0.3, 0.01, 70); p.noise(0.05, 2.4, { type: 'lp', f0: 3200, f1: 120, a: 0.02, d: 2.2, gain: 0.7, grit: 0.9, gritHz: 240 }); debris(p, 0.05, 1.1, 24, 0.3, (q, t, g) => glass(q, t, g, 1.2)); } },
  whoosh_s: { d: 0.2, v: 4, f: (p) => whoosh(p, 0.17, R(p, 1500, 1900), 1.3, 0.42) },
  whoosh_m: { d: 0.3, v: 4, f: (p) => whoosh(p, 0.27, R(p, 850, 1100), 1.4, 0.45) },
  whoosh_l: { d: 0.48, v: 4, f: (p) => whoosh(p, 0.44, R(p, 430, 560), 1.5, 0.5) },
  blade: { d: 0.6, v: 3, f: (p) => { const b = R(p, 0.95, 1.05); p.modal(0.05, [[2093 * b, 0.4, 0.45], [3310 * b, 0.4, 0.4], [4870 * b, 0.3, 0.3], [6720 * b, 0.2, 0.2]], 0.5, 0.05); } },
  shot_s: { d: 0.2, v: 4, f: (p) => { p.thump(0, 620, 130, 0.012, 0.09, 1, 0.8); p.noise(0, 0.05, { f0: 3200, f1: 1200, q: 0.6, a: 0.0005, d: 0.045, gain: 1 }); p.noise(0.01, 0.15, { type: 'lp', f0: 1500, f1: 400, d: 0.13, gain: 0.35 }); } },
  shot_m: { d: 0.4, v: 4, f: (p) => { p.thump(0, 420, 78, 0.02, 0.18, 1.2, 1.4); p.noise(0, 0.28, { type: 'lp', f0: 6500, f1: 500, q: 0.6, a: 0.0005, d: 0.2, gain: 1.5 }); p.drive(1.6); metal(p, 0.05, 0.08, 1, 0.2); } },
  shot_l: { d: 0.9, v: 3, f: (p) => { p.thump(0, 300, 44, 0.035, 0.42, 1.4, 2); p.noise(0, 0.75, { type: 'lp', f0: 7000, f1: 220, q: 0.6, a: 0.0005, d: 0.55, gain: 1.7 }); p.drive(2.4); metal(p, 0.12, 0.1, 1.3, 0.3); } },
  spit: { d: 0.35, v: 4, f: (p) => { p.fm(0, R(p, 300, 380), 0.51, 3.5, 0.15, 0.25, 0.8, 0.003, 120); p.noise(0, 0.14, { f0: 900, f1: 2400, q: 1, a: 0.01, d: 0.13, gain: 0.7 }); } },
  boom_s: { d: 0.95, v: 3, f: (p) => boom(p, 0.15) },
  boom_m: { d: 1.6, v: 3, f: (p) => boom(p, 0.55) },
  boom_l: { d: 2.5, v: 2, f: (p) => boom(p, 1) },
  subdrop: { d: 1.8, v: 1, f: (p) => { p.thump(0, 92, 27, 0.35, 1.7, 1, 0.6); } },
  // ── elements ──
  el_fire: { d: 0.6, v: 3, f: (p) => { p.noise(0, 0.55, { type: 'lp', f0: 700, f1: 1900, q: 0.8, a: 0.03, d: 0.5, gain: 1.4, grit: 0.7, gritHz: 45 }); crackle(p, 0.04, 0.45, 16, 0.45); } },
  el_shock: { d: 0.4, v: 4, f: (p) => { // gated buzz
    const { out, sr, rng } = p; let g = 0, c = 0, ph = 0, f = 110, y = 0; for (let i = 0; i < out.length; i++) { if (--c <= 0) { c = sr * rng.range(0.002, 0.018); g = rng.next() < 0.62 ? rng.range(0.4, 1) : 0; f = rng.range(90, 170); }
      ph = (ph + f / sr) % 1; const t = i / out.length; y += 0.5 * (((ph < 0.12 ? 1 : -0.12) + (rng.next() * 2 - 1) * 0.55) * g - y); out[i] += y * (1 - t) * (1 - t); } p.highpass(700); } },
  el_frost: { d: 0.7, v: 3, f: (p) => { p.scatter(0, 0.45, 15, 1.6, (t, u, r) => { p.modal(t, [[r.range(2600, 6400), 0.5 * (1 - u * 0.6), 0.22]], 0.6); }); p.noise(0, 0.3, { type: 'hp', f0: 5000, d: 0.26, gain: 0.25 }); } },
  el_acid: { d: 0.6, v: 3, f: (p) => { p.noise(0, 0.55, { type: 'hp', f0: 3800, f1: 2400, a: 0.01, d: 0.5, gain: 0.7, grit: 0.9, gritHz: 130 }); for (let i = 0; i < 8; i++) bubble(p, R(p, 0, 0.45), 0.3, R(p, 350, 900), 0.04); } },
  el_time: { d: 0.7, v: 2, f: (p) => { p.fm(0, 1175, 1.501, 1.6, 0.4, 0.55, 0.4); p.fm(0, 1760, 1.501, 1, 0.3, 0.45, 0.25); p.reverse(); p.fm(0, 880, 2, 0.6, 0.1, 0.12, 0.05); } },
  ignite: { d: 0.8, v: 3, f: (p) => { p.noise(0, 0.6, { type: 'lp', f0: 320, f1: 1300, q: 1, a: 0.06, d: 0.55, gain: 2, pink: true }); p.thump(0, 90, 48, 0.1, 0.4, 0.8); crackle(p, 0.1, 0.6, 14, 0.4); } },
  zap: { d: 0.55, v: 4, f: (p) => { RECIPES.el_shock.f(p, 0); p.thump(0, 900, 90, 0.015, 0.1, 0.5); p.noise(0, 0.03, { type: 'hp', f0: 2500, d: 0.02, gain: 0.8 }); } },
  freeze: { d: 1.0, v: 3, f: (p) => { p.scatter(0, 0.7, 34, 1.3, (t, u, r) => glass(p, t, 0.35 * (1 - u * 0.6), r.range(0.6, 1.3))); p.noise(0, 0.8, { f0: 2500, f1: 6000, q: 1.2, a: 0.05, d: 0.7, gain: 0.5, grit: 0.9, gritHz: 90 }); } },
  splash_s: { d: 0.5, v: 4, f: (p) => { p.noise(0, 0.3, { f0: 2400, f1: 800, q: 0.6, a: 0.008, d: 0.26, gain: 1 }); for (let i = 0; i < 8; i++) bubble(p, R(p, 0.03, 0.4), 0.28, R(p, 420, 1150), 0.045); } },
  splash_l: { d: 1.2, v: 3, f: (p) => { p.thump(0, 120, 55, 0.05, 0.22, 0.8); p.noise(0, 0.9, { f0: 1900, f1: 500, q: 0.5, a: 0.015, d: 0.8, gain: 1.4, grit: 0.5, gritHz: 60 }); for (let i = 0; i < 20; i++) bubble(p, R(p, 0.05, 1), 0.25, R(p, 250, 950), 0.06); } },
  // ── movement ──
  jump: { d: 0.24, v: 4, f: (p) => { p.noise(0, 0.2, { f0: 520, f1: 1300, q: 0.9, bell: 0.3, gain: 1 }); sand(p, 0, 0.35, 0.07); p.thump(0, 110, 160, 0.05, 0.08, 0.35); } },
  dash: { d: 0.5, v: 3, f: (p) => { p.noise(0, 0.4, { f0: 2600, f1: 500, q: 1.1, a: 0.015, d: 0.38, gain: 1.1 }); p.noise(0, 0.3, { type: 'lp', f0: 500, f1: 200, a: 0.01, d: 0.25, gain: 1, pink: true }); p.fm(0, 587, 1.5, 1, 0.2, 0.4, 0.09, 0.01, 440); } },
  // ── objects ──
  tick: { d: 0.09, v: 2, f: (p, v) => { p.modal(0, [[v ? 1850 : 2350, 0.8, 0.035], [v ? 3400 : 4300, 0.5, 0.02], [820, 0.3, 0.03]], 1); p.noise(0, 0.006, { f0: 4500, d: 0.005, gain: 0.7 }); } },
  gear: { d: 0.5, v: 2, f: (p) => { for (let i = 0; i < 6; i++) metal(p, i * 0.06, 0.35 + i * 0.05, 0.7, 0.12); wood(p, 0.36, 0.8, 1.2); } },
  chest: { d: 1.3, v: 2, f: (p) => { let t = 0; for (let i = 0; i < 22; i++) { wood(p, t, 0.22 + 0.2 * Math.sin((i / 22) * 3.14), 0.75 - i * 0.012); t += 0.034 - i * 0.0007; } metal(p, 0, 0.35, 0.9, 0.3); wood(p, t + 0.03, 1, 1.9); p.thump(t + 0.03, 120, 60, 0.03, 0.2, 0.9); } },
  coin: { d: 0.5, v: 4, f: (p) => { const b = R(p, 0.96, 1.04); p.modal(0, [[2637 * b, 0.5, 0.3], [4699 * b, 0.4, 0.36], [6271 * b, 0.25, 0.22]], 0.7); p.modal(0.055, [[2960 * b, 0.4, 0.3], [5274 * b, 0.35, 0.36]], 0.7); } },
  anvil: { d: 1.6, v: 2, f: (p, v) => { const b = v ? 1.06 : 1; p.modal(0, [[742 * b, 0.5, 0.9], [1483 * b, 0.6, 1.3], [2094 * b, 0.45, 1.0], [3022 * b, 0.4, 0.7], [4310 * b, 0.25, 0.4]], 0.7, 0.0003); p.thump(0, 240, 95, 0.015, 0.13, 1); p.noise(0, 0.03, { type: 'hp', f0: 3500, d: 0.02, gain: 0.6 }); } },
  sizzle: { d: 1.0, v: 1, f: (p) => { p.noise(0, 0.95, { type: 'hp', f0: 5200, f1: 2600, a: 0.02, d: 0.8, gain: 0.6, grit: 0.85, gritHz: 160 }); } },
  cloth: { d: 0.3, v: 3, f: (p) => { p.noise(0, 0.26, { f0: 1300, f1: 2400, q: 0.6, bell: 0.35, gain: 1, grit: 0.8, gritHz: 70 }); } },
  latch: { d: 0.25, v: 3, f: (p) => { metal(p, 0, 0.5, 0.8, 0.16); wood(p, 0, 0.6, 0.9); metal(p, 0.045, 0.7, 0.95, 0.2); } },
  block: { d: 0.2, v: 2, f: (p) => { wood(p, 0, 1, 1.15); p.thump(0, 180, 110, 0.02, 0.1, 0.7); } },
  heart: { d: 0.5, v: 1, f: (p) => { p.thump(0, 72, 42, 0.03, 0.17, 1, 0.6); p.thump(0.19, 62, 38, 0.03, 0.2, 0.72, 0.6); } },
  tele: { d: 0.7, v: 2, f: (p, v) => { const f = v ? 392 : 440; p.fm(0, f, 1.007, 2.5, 3, 3, 0.4, 0.3, f * 1.5); p.fm(0, f * 1.06, 2.01, 1.2, 3, 3, 0.3, 0.35, f * 1.62); p.noise(0, 0.65, { f0: 1200, f1: 4200, q: 3, bell: 0.85, gain: 0.5 }); } },
  roar: { d: 2.6, v: 3, f: (p, v) => { const b = [1.25, 0.8, 0.95][v % 3]; p.fm(0, 74 * b, 1.41, 9, 4, 3.4, 0.7, 0.16, 46 * b); p.fm(0, 111 * b, 0.503, 7, 4, 3.2, 0.5, 0.2, 63 * b); p.noise(0, 2.4, { f0: 620 * b, f1: 330 * b, q: 2.4, a: 0.15, d: 3, gain: 1.1, grit: 0.8, gritHz: 34 }); p.noise(0, 2.2, { f0: 1500 * b, f1: 900, q: 2, a: 0.2, d: 2.4, gain: 0.45, grit: 0.9, gritHz: 38 }); p.drive(2.2); } },
  gong: { d: 4.2, v: 1, f: (p) => { p.modal(0, [[73.4, 1, 4], [110.6, 0.5, 3.4], [147.8, 0.55, 3.6], [203, 0.35, 2.8], [271, 0.3, 2.4], [356, 0.22, 1.8], [489, 0.18, 1.4], [702, 0.12, 0.9]], 0.6, 0.01); p.noise(0, 1.2, { f0: 600, f1: 1500, q: 0.8, a: 0.12, d: 1, gain: 0.18 }); p.thump(0, 90, 50, 0.04, 0.4, 0.6); } },
  revswell: { d: 1.6, v: 1, f: (p) => { p.noise(0, 1.55, { type: 'hp', f0: 3200, f1: 1600, a: 0.001, d: 1.5, gain: 0.7 }); p.modal(0, [[587, 0.3, 1.4], [881, 0.3, 1.3], [1174, 0.22, 1.2], [1761, 0.16, 1]], 0.5); p.reverse(); } },
  gulp: { d: 0.5, v: 2, f: (p) => { for (let i = 0; i < 3; i++) p.fm(i * 0.12, 210 + i * 30, 0.5, 1, 0.08, 0.1, 0.7, 0.012, 420 + i * 60); p.noise(0, 0.4, { type: 'lp', f0: 700, bell: 0.3, gain: 0.3, grit: 0.7, gritHz: 20 }); } },
  // ── drums (music) ──
  dum: { d: 0.75, v: 3, f: (p) => { p.thump(0, 128, 74, 0.03, 0.5, 1, 0.4); p.modal(0, [[74 * 1.59, 0.25, 0.3], [74 * 2.14, 0.18, 0.2], [74 * 2.9, 0.1, 0.12]], 1); p.noise(0, 0.05, { type: 'lp', f0: 900, d: 0.05, gain: 0.5 }); } },
  tek: { d: 0.22, v: 4, f: (p) => { const b = R(p, 0.96, 1.05); p.modal(0, [[352 * b, 0.6, 0.12], [561 * b, 0.5, 0.09], [918 * b, 0.35, 0.06], [1690 * b, 0.2, 0.04]], 1); p.noise(0, 0.05, { f0: 2700, q: 0.8, d: 0.045, gain: 0.8 }); } },
  shaker: { d: 0.13, v: 4, f: (p) => { p.noise(0, 0.11, { type: 'bp', f0: 6200, f1: 5000, q: 0.8, bell: 0.35, gain: 1, grit: 0.6, gritHz: 900 }); } },
  clap: { d: 0.3, v: 3, f: (p) => { for (const t of [0, 0.011, 0.021]) p.noise(t, 0.03, { f0: 1350, q: 1, d: 0.02, gain: 0.8 }); p.noise(0.03, 0.22, { f0: 1250, f1: 900, q: 0.8, d: 0.17, gain: 0.9 }); } },
  drip: { d: 0.5, v: 5, f: (p) => { const f = R(p, 620, 1350); p.fm(0, f, 0.5, 0.25, 0.1, 0.11, 0.9, 0.003, f * 1.7); p.fm(0.075, f * 1.3, 0.5, 0.2, 0.1, 0.09, 0.3, 0.003, f * 2.1); } },
  kick_soft: { d: 0.6, v: 2, f: (p) => { p.thump(0, 105, 46, 0.035, 0.45, 1, 0.5); p.noise(0, 0.02, { type: 'lp', f0: 1400, d: 0.02, gain: 0.25 }); } },
  kick_ind: { d: 0.5, v: 2, f: (p) => { p.thump(0, 240, 49, 0.022, 0.36, 1.2, 2.2); p.noise(0, 0.03, { f0: 2400, d: 0.02, gain: 0.7 }); p.drive(1.8); } },
  snare_ind: { d: 0.5, v: 3, f: (p) => { p.thump(0, 260, 172, 0.02, 0.14, 0.8, 1); p.noise(0, 0.34, { f0: 2600, f1: 1500, q: 0.5, d: 0.24, gain: 1.1 }); metal(p, 0, 0.18, 1.3, 0.5); p.drive(1.5); } },
  metal_hit: { d: 1.0, v: 4, f: (p, v) => { metal(p, 0, 1, [1.7, 1.35, 1.05, 2.1][v % 4], 1.6); p.noise(0, 0.05, { f0: 1800, d: 0.04, gain: 0.5 }); } },
  hat_ind: { d: 0.11, v: 3, f: (p) => { p.noise(0, 0.08, { type: 'hp', f0: 6500, d: 0.06, gain: 1 }); p.modal(0, [[5120, 0.2, 0.05], [7230, 0.2, 0.05]], 0.6); } },
  chain: { d: 0.5, v: 3, f: (p) => { debris(p, 0, 0.32, 9, 0.5, (q, t, g, s) => metal(q, t, g, s * 0.8, 0.12)); } },
  taiko: { d: 1.0, v: 3, f: (p) => { p.thump(0, 142, 61, 0.03, 0.75, 1.2, 1); p.modal(0, [[98, 0.4, 0.4], [139, 0.25, 0.3], [187, 0.16, 0.2]], 1); p.noise(0, 0.05, { type: 'lp', f0: 2200, f1: 500, d: 0.05, gain: 0.9 }); } },
  taiko_h: { d: 0.45, v: 4, f: (p) => { p.thump(0, 245, 128, 0.02, 0.3, 1, 0.8); p.modal(0, [[204, 0.3, 0.2], [290, 0.2, 0.14]], 1); p.noise(0, 0.03, { f0: 1900, d: 0.03, gain: 0.8 }); } },
  rim: { d: 0.12, v: 3, f: (p) => { p.modal(0, [[1720 * R(p, 0.97, 1.03), 0.6, 0.05], [2480, 0.4, 0.03], [640, 0.4, 0.05]], 1); } },
  crash: { d: 2.4, v: 1, f: (p) => { p.noise(0, 2.3, { type: 'hp', f0: 4200, f1: 2800, a: 0.002, d: 2.1, gain: 0.8 }); p.scatter(0, 0.02, 14, 1, (t, _u, r) => { p.modal(t, [[r.range(1800, 8200), 0.09, r.range(0.6, 1.8)]], 1); }); } },
  // ── loops ──
  lp_fire: { d: 5, v: 1, f: (p) => { p.noise(0, 5, { type: 'lp', f0: 420, d: 1e6, gain: 1, grit: 0.7, gritHz: 14, pink: true }); p.scatter(0, 4.95, 120, 1, (t, _u, r) => { p.noise(t, 0.009, { f0: r.range(900, 4800), q: 1.5, a: 0.0003, d: 0.007, gain: r.range(0.1, 1) * r.next() * 1.6 }); }); } },
  lp_water: { d: 5, v: 1, f: (p) => { p.noise(0, 5, { f0: 900, q: 0.5, d: 1e6, gain: 0.35, grit: 0.6, gritHz: 9 }); p.scatter(0, 4.9, 130, 1, (t, _u, r) => bubble(p, t, r.range(0.05, 0.3), r.range(280, 1100), r.range(0.03, 0.09))); } },
  lp_lava: { d: 6, v: 1, f: (p) => { p.noise(0, 6, { type: 'lp', f0: 130, q: 1, d: 1e6, gain: 2.4, grit: 0.6, gritHz: 5, pink: true }); p.scatter(0, 5.8, 26, 1, (t, _u, r) => { const f = r.range(70, 170); p.fm(t, f, 0.5, 0.6, 0.16, 0.18, r.range(0.2, 0.6), 0.02, f * 1.8); }); } },
  lp_sand: { d: 5, v: 1, f: (p) => { p.noise(0, 5, { f0: 3100, q: 0.4, d: 1e6, gain: 0.8, grit: 0.7, gritHz: 700 }); p.noise(0, 5, { type: 'lp', f0: 240, d: 1e6, gain: 1.1, pink: true, grit: 0.4, gritHz: 8 }); } },
  lp_wind: { d: 8, v: 1, f: (p) => { p.noise(0, 4.2, { f0: 260, f1: 480, q: 2.4, d: 1e6, gain: 1 }); p.noise(4, 4, { f0: 480, f1: 260, q: 2.4, d: 1e6, gain: 1 }); p.noise(0, 8, { type: 'lp', f0: 170, d: 1e6, gain: 1.2, pink: true, grit: 0.5, gritHz: 2 }); } },
  lp_hum: { d: 4, v: 1, f: (p) => { for (const [f, a] of [[55, 1], [55.27, 0.5], [110, 0.5], [165, 0.22], [329.6, 0.1]]) p.modal(0, [[f, a, 1e5]], 1); p.noise(0, 4, { f0: 300, q: 1, d: 1e6, gain: 0.25 }); } },
  lp_beam: { d: 2.5, v: 1, f: (p) => { const { out, sr } = p; let y = 0; for (let i = 0; i < out.length; i++) { const t = i / sr; let s = 0; for (const f of [146.8, 147.6, 220.4, 294]) s += ((t * f) % 1) - 0.5; y += 0.16 * (s - y); out[i] = y * (0.8 + 0.2 * Math.sin(TAU2 * 26 * t)); } p.noise(0, 2.5, { f0: 3400, q: 1.4, d: 1e6, gain: 0.3 }); } },
  lp_spray: { d: 2.5, v: 1, f: (p) => { p.noise(0, 2.5, { f0: 1300, q: 0.5, d: 1e6, gain: 1, grit: 0.5, gritHz: 40 }); p.noise(0, 2.5, { type: 'hp', f0: 4200, d: 1e6, gain: 0.3 }); } },
  lp_scrape: { d: 2, v: 1, f: (p) => { p.noise(0, 2, { f0: 1500, q: 0.8, d: 1e6, gain: 1, grit: 0.85, gritHz: 120 }); } },
  lp_teal: { d: 4, v: 1, f: (p) => { const s = [587.3, 659.3, 880, 987.8, 1174.7, 1318.5, 1760]; p.scatter(0, 3.6, 46, 1, (t, _u, r) => { p.fm(t, r.pick(s) * (r.chance(0.3) ? 2 : 1), 2.01, 0.8, 0.3, 0.5, r.range(0.1, 0.3), 0.12); }); p.noise(0, 4, { f0: 2600, q: 1.5, d: 1e6, gain: 0.12, grit: 0.7, gritHz: 12 }); } },
};
const TAU2 = Math.PI * 2;

export class Bank {
  private synth: Synth; private queue: [string, number][];
  constructor(private ctx: BaseAudioContext, worker: boolean) {
    this.synth = new Synth(ctx, worker); this.queue = Object.keys(RECIPES).flatMap((k) => Array.from({ length: RECIPES[k].v ?? 2 }, (_, v): [string, number] => [k, v]));
    if (this.synth.threaded) { this.synth.ask(this.queue.map(([name, v]) => ({ k: name + ':' + v, sr: ctx.sampleRate, name, v }))); }
  }
  variants(name: string): number { return RECIPES[name]?.v ?? 2; }
  get(name: string, v = 0): AudioBuffer | null {
    const r = RECIPES[name]; if (!r) return null; const n = r.v ?? 2; v %= n;
    if (!this.synth.has(name + ':' + v)) for (let i = 1; i < n; i++) if (this.synth.has(name + ':' + ((v + i) % n))) { v = (v + i) % n; break; } // any ready variant beats a hitch
    return this.synth.get(name + ':' + v, () => renderRecipe(name, v, this.ctx.sampleRate));
  }
  /** false while the worker is still rendering it (loops simply start a few frames later) */
  ready(name: string): boolean { return !this.synth.threaded || this.synth.has(name + ':0'); }
  /** without a worker: render pending sounds for up to budgetMs per frame */
  warm(budgetMs: number): void {
    if (this.synth.threaded || !this.queue.length) return; const t = performance.now();
    while (this.queue.length) { const [n, v] = this.queue.shift()!; this.synth.get(n + ':' + v, () => renderRecipe(n, v, this.ctx.sampleRate)); if (performance.now() - t > budgetMs) break; }
  }
}
export function renderRecipe(name: string, v: number, sr: number): Buf {
  const r = RECIPES[name]; let h = 0; for (let i = 0; i < name.length; i++) h = mixSeed(h, name.charCodeAt(i));
  const p = new Paint(sr, r.d, new Rng(mixSeed(h, v))); r.f(p, v); return name.startsWith('lp_') ? p.loop(0.35) : p.done(r.peak ?? 0.9);
}
