import { generateLevel } from '../sim/gen/index';
/** Generates floors off the main thread; generateLevel is pure, so the result equals an in-place call. */
self.onmessage = (e: MessageEvent<{ seed: number; floor: number; loop: number }>) => {
  const { seed, floor, loop } = e.data, lvl = generateLevel(seed, floor, loop);
  (self as unknown as Worker).postMessage({ seed, floor, loop, lvl }, [lvl.mat.buffer, lvl.aux.buffer]);
};
