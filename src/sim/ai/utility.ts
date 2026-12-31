/** Utility AI: every action is scored by multiplying considerations (input 0..1 → response curve → 0..1); the best one wins. */
export type Curve = (x: number) => number;
const c01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const curve = {
  linear: (m = 1, b = 0): Curve => (x) => c01(m * x + b),
  inverse: (): Curve => (x) => c01(1 - x),
  quad: (): Curve => (x) => c01(x) * c01(x),
  invQuad: (): Curve => (x) => 1 - c01(x) * c01(x),
  step: (at: number, lo = 0, hi = 1): Curve => (x) => (x >= at ? hi : lo),
  /** S-curve without exp(): k = steepness, mid = where it crosses 0.5 */
  logistic: (k: number, mid: number): Curve => (x) => { const z = (c01(x) - mid) * k; return c01(0.5 + 0.5 * (z / (1 + Math.abs(z)))); },
  /** 1 at `mid`, falling to 0 at ±width */
  bell: (mid: number, width: number): Curve => (x) => { const d = c01(1 - Math.abs(x - mid) / width); return d * d * (3 - 2 * d); },
};
export interface Consideration<C> { of: (c: C) => number; via: Curve }
export interface UAction<C> { name: string; weight: number; when: Consideration<C>[] }
export const use = <C>(of: (c: C) => number, via: Curve): Consideration<C> => ({ of, via });

/** Product of considerations with Dave Mark's compensation, so an action is not punished for having many of them. */
export function score<C>(a: UAction<C>, c: C): number {
  const mod = a.when.length ? 1 - 1 / a.when.length : 0;
  let s = 1;
  for (const k of a.when) {
    let v = c01(k.via(c01(k.of(c))));
    if (v <= 0) return 0;
    v += (1 - v) * mod * v; s *= v;
  }
  return s * a.weight;
}
/** Best action (ties → first listed). `current` gets a small bonus to avoid dithering. */
export function choose<C>(acts: readonly UAction<C>[], c: C, current = '', inertia = 1.15): { name: string; score: number } {
  let name = '', best = 0;
  for (const a of acts) {
    const s = score(a, c) * (a.name === current ? inertia : 1);
    if (s > best) { best = s; name = a.name; }
  }
  return { name, score: best };
}
