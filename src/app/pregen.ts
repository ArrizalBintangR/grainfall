import { primeLevel } from '../sim/world';
/** Asks a worker for floors before they are needed. Any failure just means the World generates in place. */
let worker: Worker | null | undefined;
let last = '';
export function pregen(seed: number, floor: number, loop: number): void {
  const key = `${seed}/${floor}/${loop}`;
  if (key === last || worker === null) return;
  last = key;
  try {
    if (!worker) {
      worker = new Worker(new URL('./gen.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => primeLevel(e.data.seed, e.data.floor, e.data.loop, e.data.lvl);
      worker.onerror = () => { worker = null; };
    }
    worker.postMessage({ seed, floor, loop });
  } catch { worker = null; }
}
