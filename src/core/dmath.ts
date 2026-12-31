/** Deterministic maths. Sim code MUST use these instead of Math.sin/cos/atan2/pow/exp/random/hypot,
 *  whose results may differ between browsers and would desync rollback netcode.
 *  Math.sqrt/abs/floor/ceil/round/trunc/min/max/sign/imul are exact and allowed. */
export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
const N = 4096;
const SIN = new Float64Array(N + 1);
(() => { // Taylor series: only + - * /, thus bit-identical everywhere
  for (let i = 0; i <= N; i++) {
    let x = (i / N) * TAU; if (x > PI) x -= TAU;
    if (x > PI / 2) x = PI - x; else if (x < -PI / 2) x = -PI - x;
    const x2 = x * x; let t = x, s = x;
    for (let k = 1; k < 12; k++) { t = (-t * x2) / ((2 * k) * (2 * k + 1)); s += t; }
    SIN[i] = s;
  }
})();
export function dsin(a: number): number {
  let f = a / TAU; f = (f - Math.floor(f)) * N;
  const i = Math.floor(f); return SIN[i] + (SIN[i + 1 > N ? 1 : i + 1] - SIN[i]) * (f - i);
}
export const dcos = (a: number): number => dsin(a + PI / 2);
export function datan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x), ay = Math.abs(y);
  const m = ax > ay ? ay / ax : ax / ay, s = m * m;
  let r = ((-0.0464964749 * s + 0.15931422) * s - 0.327622764) * s * m + m;
  if (ay > ax) r = PI / 2 - r;
  if (x < 0) r = PI - r;
  return y < 0 ? -r : r;
}
export const dist = (ax: number, ay: number, bx: number, by: number): number =>
  Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
export const len = (x: number, y: number): number => Math.sqrt(x * x + y * y);
export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const approach = (v: number, t: number, d: number): number => (v < t ? Math.min(v + d, t) : Math.max(v - d, t));
export function angDiff(a: number, b: number): number {
  let d = (b - a) / TAU; d -= Math.floor(d + 0.5); return d * TAU;
}
/** Stateless 32-bit hash → [0,1). */
export function hash01(a: number, b = 0, c = 0): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647 - 1640531527);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296;
}
