/** Easing curves (t in 0..1 → 0..1, may overshoot) and framerate-independent smoothing. View-only: free to use Math.*. */
export type Ease = (t: number) => number;
export const linear: Ease = (t) => t;
export const quadIn: Ease = (t) => t * t;
export const quadOut: Ease = (t) => 1 - (1 - t) * (1 - t);
export const quadInOut: Ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
export const cubicIn: Ease = (t) => t * t * t;
export const cubicOut: Ease = (t) => 1 - (1 - t) ** 3;
export const cubicInOut: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2);
export const expoIn: Ease = (t) => (t <= 0 ? 0 : 2 ** (10 * t - 10));
export const expoOut: Ease = (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));
export const sineInOut: Ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);
const B = 1.70158;
export const backIn: Ease = (t) => (B + 1) * t * t * t - B * t * t;
export const backOut: Ease = (t) => 1 + (B + 1) * (t - 1) ** 3 + B * (t - 1) ** 2;
export const elasticOut: Ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1);
export const elasticIn: Ease = (t) => 1 - elasticOut(1 - t);
export const bounceOut: Ease = (t) => {
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) { t -= 1.5 / d; return n * t * t + 0.75; }
  if (t < 2.5 / d) { t -= 2.25 / d; return n * t * t + 0.9375; }
  t -= 2.625 / d; return n * t * t + 0.984375;
};
export const bounceIn: Ease = (t) => 1 - bounceOut(1 - t);
/** damped oscillation settling at 1 */
export const springOut: Ease = (t) => (t >= 1 ? 1 : 1 - Math.exp(-6 * t) * Math.cos(t * 14));
/** 0→1→0 */
export const pulse: Ease = (t) => (t <= 0 || t >= 1 ? 0 : Math.sin(Math.PI * t));

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number): number => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** exponential approach; same result for any frame split. rate = 1/s */
export const damp = (v: number, to: number, rate: number, dt: number): number => to + (v - to) * Math.exp(-rate * dt);
export function dampAng(a: number, to: number, rate: number, dt: number): number {
  let d = (to - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
  return a + d * (1 - Math.exp(-rate * dt));
}
/** Exact critically damped spring: framerate independent, never overshoots from rest. */
export class Critical {
  v = 0;
  constructor(public x: number, public omega: number) {}
  update(to: number, dt: number): number {
    const d = this.x - to, e = Math.exp(-this.omega * dt), k = (this.v + this.omega * d) * dt;
    this.x = to + (d + k) * e; this.v = (this.v - this.omega * k) * e; return this.x;
  }
  snap(x: number): void { this.x = x; this.v = 0; }
}
/** Underdamped spring (exact solution) for recoil, squash, wobble. */
export class Spring {
  v = 0;
  constructor(public x: number, public to: number, public freq = 5, public damping = 0.35) {}
  update(dt: number): number {
    const w = this.freq * Math.PI * 2, z = Math.min(this.damping, 0.999), wd = w * Math.sqrt(1 - z * z);
    const d = this.x - this.to, e = Math.exp(-z * w * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt);
    const b = (this.v + z * w * d) / wd;
    this.x = this.to + e * (d * c + b * s);
    this.v = e * (this.v * c - (z * w * this.v + w * w * d) / wd * s);
    return this.x;
  }
  kick(v: number): void { this.v += v; }
}
