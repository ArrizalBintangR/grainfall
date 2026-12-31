import { DT_MS } from '../core/constants';
/** Fixed 60 Hz simulation, free-running render with interpolation alpha. */
export interface LoopHooks {
  /** one 60 Hz tick; false = the simulation did not advance (paused / netcode stall) */
  tick(): boolean;
  render(alpha: number, dtMs: number): void;
  /** keep ticking while the tab is hidden (co-op: a frozen tab would stall the partner) */
  runHidden(): boolean;
}
const MAX_TICKS = 5;
export class Loop {
  hold = false;
  private acc = 0;
  private last = -1;
  private moved = true;
  private raf = 0;
  private worker: Worker | null = null;
  constructor(private h: LoopHooks) {}
  start(): void {
    this.raf = requestAnimationFrame(this.frame);
    document.addEventListener('visibilitychange', this.vis);
    this.vis();
  }
  stop(): void { cancelAnimationFrame(this.raf); document.removeEventListener('visibilitychange', this.vis); this.sleep(); }
  /** Accumulate elapsed time and run the due ticks. Returns interpolation alpha. */
  pump(dtMs: number): number {
    // a very long gap is a suspended tab, not lag: drop it instead of fast-forwarding
    this.acc += Math.min(Math.max(dtMs, 0), 250);
    let n = 0;
    while (this.acc >= DT_MS - 0.01 && n < MAX_TICKS) { this.moved = this.h.tick(); this.acc = Math.max(0, this.acc - DT_MS); n++; }
    if (n === MAX_TICKS && this.acc > DT_MS) this.acc = 0; // too slow for real time: slow down, never spiral
    return this.moved ? Math.min(1, this.acc / DT_MS) : 1; // nothing moved → stay on the current state
  }
  private frame = (t: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = this.last < 0 ? DT_MS : t - this.last;
    this.last = t;
    const a = this.hold ? 1 : this.pump(dt);
    this.h.render(a, Math.min(dt, 100));
  };
  private vis = (): void => {
    this.last = -1; this.acc = 0;
    if (document.hidden) this.wake(); else this.sleep();
  };
  /** Worker timers are not throttled in background tabs, page timers are. */
  private wake(): void {
    if (this.worker) return;
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),16)'], { type: 'text/javascript' }));
      let t0 = performance.now();
      this.worker = new Worker(url); URL.revokeObjectURL(url);
      this.worker.onmessage = () => { const t = performance.now(); if (!this.hold && this.h.runHidden()) this.pump(t - t0); t0 = t; };
    } catch { /* no workers: the partner will see a stall until the tab returns */ }
  }
  private sleep(): void { this.worker?.terminate(); this.worker = null; }
}
