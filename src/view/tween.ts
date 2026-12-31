import { clamp01, linear, type Ease } from './ease';
/** One interpolated value with optional delay, yoyo and repeat. */
export class Tween {
  t = 0; done = false; value: number;
  constructor(public from: number, public to: number, public dur: number, public ease: Ease = linear,
    public delay = 0, public yoyo = false, public repeat = 0, public onUpdate?: (v: number) => void, public onDone?: () => void) { this.value = from; }
  update(dt: number): number {
    if (this.done) return this.value;
    this.t += dt; let t = this.t - this.delay;
    if (t < 0) return this.value;
    const total = this.dur * (this.repeat + 1) * (this.yoyo ? 2 : 1);
    if (t >= total) { this.done = true; this.value = this.yoyo ? this.from : this.to; }
    else {
      let k = t / this.dur; const cyc = Math.floor(k); k -= cyc;
      if (this.yoyo && cyc % 2 === 1) k = 1 - k;
      this.value = this.from + (this.to - this.from) * this.ease(clamp01(k));
    }
    this.onUpdate?.(this.value);
    if (this.done) this.onDone?.();
    return this.value;
  }
}
/** Keyframed track: [time, value, easeIntoThisKey][] sampled at any time (scrubbable, so it also survives rewinds). */
export type Key = [t: number, v: number, e?: Ease];
export function track(keys: readonly Key[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i]; if (t < k[0]) { const p = keys[i - 1]; return p[1] + (k[1] - p[1]) * (k[2] ?? linear)((t - p[0]) / (k[0] - p[0])); }
  }
  return keys[keys.length - 1][1];
}
/** Sequenced / parallel tweens. */
export class Timeline {
  private list: Tween[] = []; private cursor = 0;
  to(from: number, to: number, dur: number, ease: Ease, fn: (v: number) => void, at?: number): this {
    const s = at ?? this.cursor; this.list.push(new Tween(from, to, dur, ease, s, false, 0, fn)); this.cursor = Math.max(this.cursor, s + dur); return this;
  }
  get done(): boolean { return this.list.every((t) => t.done); }
  update(dt: number): void { for (const t of this.list) t.update(dt); }
}
export class Tweens {
  list: Tween[] = [];
  add(t: Tween): Tween { this.list.push(t); return t; }
  update(dt: number): void { let n = 0; for (const t of this.list) { t.update(dt); if (!t.done) this.list[n++] = t; } this.list.length = n; }
  clear(): void { this.list.length = 0; }
}
