/** Buffer cache in front of the synth worker: ask() ahead of time, get() renders on the spot if the worker has not delivered. */
import type { Buf } from './dsp';
import type { SynthJob } from './synth.worker';

export class Synth {
  private cache = new Map<string, AudioBuffer>(); private asked = new Set<string>(); private worker: Worker | null = null;
  /** max > 0 → least-recently-used eviction */
  constructor(private ctx: BaseAudioContext, useWorker: boolean, private max = 0) {
    if (!useWorker || typeof Worker === 'undefined') return;
    try {
      this.worker = new Worker(new URL('./synth.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<{ k: string; d: Buf }>) => { this.asked.delete(e.data.k); if (!this.cache.has(e.data.k)) this.put(e.data.k, e.data.d); };
      this.worker.onerror = () => { this.worker?.terminate(); this.worker = null; this.asked.clear(); };
    } catch { this.worker = null; }
  }
  get threaded(): boolean { return this.worker !== null; }
  ask(jobs: SynthJob[]): void { if (!this.worker) return; const j = jobs.filter((q) => !this.cache.has(q.k) && !this.asked.has(q.k)); for (const q of j) this.asked.add(q.k); if (j.length) this.worker.postMessage(j); }
  get(k: string, render: () => Buf): AudioBuffer { const b = this.cache.get(k); if (!b) return this.put(k, render()); if (this.max) { this.cache.delete(k); this.cache.set(k, b); } return b; }
  has(k: string): boolean { return this.cache.has(k); }
  private put(k: string, d: Buf): AudioBuffer {
    if (this.max && this.cache.size >= this.max) this.cache.delete(this.cache.keys().next().value!);
    const b = this.ctx.createBuffer(1, d.length, this.ctx.sampleRate); b.copyToChannel(d, 0); this.cache.set(k, b); return b;
  }
}
