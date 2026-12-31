/** Renders one-shots and notes off the main thread. Everything also works synchronously if workers are unavailable. */
import { renderRecipe } from './bank';
import { renderNote } from './instruments';
import type { Inst } from './songs';
export interface SynthJob { k: string; sr: number; name?: string; v?: number; inst?: Inst; midi?: number }
const ctx = self as unknown as { onmessage: ((e: MessageEvent<SynthJob[]>) => void) | null; postMessage(m: unknown, t: Transferable[]): void };
const queue: SynthJob[] = []; let busy = false;
const pump = (): void => { const j = queue.shift(); if (!j) { busy = false; return; } const d = j.inst ? renderNote(j.inst, j.midi!, j.sr) : renderRecipe(j.name!, j.v!, j.sr); ctx.postMessage({ k: j.k, d }, [d.buffer]); setTimeout(pump, 0); };
ctx.onmessage = (e) => { if (e.data[0]?.inst) queue.unshift(...e.data); else queue.push(...e.data); if (!busy) { busy = true; pump(); } }; // music first
