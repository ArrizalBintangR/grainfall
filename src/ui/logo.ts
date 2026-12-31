import { reduced } from './dom';
/** The wordmark is drawn, not typeset: [path, advance]. The I is an hourglass. */
const L: Record<string, [string, number]> = {
  G: ['M63 25C56 9 46 4 36 4C16 4 7 24 7 50S16 96 37 96C50 96 61 90 63 78V54H42', 78], R: ['M10 100V5H37C54 5 61 15 61 28S54 52 37 52H10M35 52L63 100', 70],
  A: ['M3 100L34 6L65 100M15 68H53', 77], I: ['M3 5H47M3 95H47M10 5C10 34 40 64 40 95M40 5C40 34 10 64 10 95', 60], N: ['M10 100V7L62 93V0', 78], F: ['M10 100V5H56M10 50H46', 62], L: ['M10 0V95H54', 60],
};
const WORD = 'GRAINFALL';
export const LOGO_W = [...WORD].reduce((a, c) => a + L[c][1], 0), LOGO_H = 100;
export function logoSvg(): string {
  let x = 0, a = '', b = '', sand = '';
  for (const c of WORD) { const [d, w] = L[c]; a += `<path transform="translate(${x})" d="${d}"/>`; b += `<path transform="translate(${x})" d="${d}"/>`;
    if (c === 'I') sand = `<g transform="translate(${x})" fill="#59f0d8"><path d="M16 22H34C32 34 27 42 25 49C23 42 18 34 16 22Z"/><path d="M14 90C15 80 22 74 25 70C28 74 35 80 36 90Z"/></g>`; x += w; }
  return `<svg class="logo" viewBox="-8 -8 ${LOGO_W + 12} 118" stroke-miterlimit="2" role="img" aria-label="Grainfall"><g fill="none" stroke="#120e1c" stroke-width="19" opacity=".75">${a}</g><g fill="none" stroke="#dca85a" stroke-width="12">${a}</g><g fill="none" stroke="#ffe6b0" stroke-width="7">${a}</g><g fill="none" stroke="#7a4d22" stroke-width="1.4">${b}</g>${sand}</svg>`;
}
/** Sand pours over the wordmark and piles up on the letters. A small cellular automaton on its own canvas. */
export function sandLogo(cv: HTMLCanvasElement, logo: () => DOMRect): { stop(): void } {
  const CELL = 3; let w = 0, hh = 0, solid = new Uint8Array(0), g = new Uint8Array(0), img: ImageData, raf = 0, t = 0, last = 0, spout = 0, floor = 0;
  const c = cv.getContext('2d')!;
  const setup = (): void => {
    w = Math.ceil(innerWidth / CELL); hh = Math.ceil(innerHeight / CELL); cv.width = w; cv.height = hh; img = c.createImageData(w, hh); g = new Uint8Array(w * hh); solid = new Uint8Array(w * hh);
    const r = logo(), o = document.createElement('canvas'); o.width = w; o.height = hh; const k = o.getContext('2d', { willReadFrequently: true })!, sc = r.width / (LOGO_W + 12) / CELL;
    k.setTransform(sc, 0, 0, sc, r.left / CELL + 8 * sc, r.top / CELL + 8 * sc); k.lineWidth = 12; k.miterLimit = 2; let x = 0; floor = Math.round(r.bottom / CELL);
    for (const ch of WORD) { k.save(); k.translate(x, 0); k.stroke(new Path2D(L[ch][0])); k.restore(); if (ch === 'I') spout = Math.round((r.left / CELL + 8 * sc) + (x + 25) * sc); x += L[ch][1]; }
    const d = k.getImageData(0, 0, w, hh).data; for (let i = 0; i < w * hh; i++) solid[i] = d[i * 4 + 3] > 110 ? 1 : 0;
  };
  const step = (): void => {
    t++;
    for (let n = 0; n < 2; n++) { const x = spout + Math.round((Math.random() - 0.5) * 7); if (Math.random() < 0.6 && x >= 0 && x < w) g[x] = 1 + (Math.random() * 3 | 0); }
    if (t % 3 === 0) { const x = (Math.random() * w) | 0; g[x] = 1 + (Math.random() * 3 | 0); }
    for (let y = hh - 1; y >= 0; y--) for (let xi = 0; xi < w; xi++) {
      const x = t & 1 ? xi : w - 1 - xi, i = y * w + x, v = g[i]; if (!v) continue;
      if (y === hh - 1 || (y > floor && Math.random() < 0.12)) { g[i] = 0; continue; }
      const free = (j: number): boolean => !g[j] && !solid[j];
      let j = i + w; if (free(j)) { const j2 = j + w; if (y < hh - 2 && free(j2)) j = j2; g[i] = 0; g[j] = v; continue; }
      const s = Math.random() < 0.5 ? 1 : -1;
      if (x + s >= 0 && x + s < w && free(i + s) && free(i + w + s)) { g[i] = 0; g[i + w + s] = v; } else if (x - s >= 0 && x - s < w && free(i - s) && free(i + w - s)) { g[i] = 0; g[i + w - s] = v; } else if (Math.random() < 0.0012) g[i] = 0;
    }
  };
  const COL = [[0, 0, 0], [255, 214, 120], [226, 164, 74], [255, 236, 180]];
  const draw = (): void => { const d = img.data; for (let i = 0; i < g.length; i++) { const v = g[i], k = i * 4; if (v) { d[k] = COL[v][0]; d[k + 1] = COL[v][1]; d[k + 2] = COL[v][2]; d[k + 3] = 235; } else d[k + 3] = 0; } c.putImageData(img, 0, 0); };
  const frame = (now: number): void => { raf = requestAnimationFrame(frame); if (now - last < 15) return; last = now; step(); draw(); };
  setup(); for (let i = 0; i < 240; i++) step(); draw();
  if (!reduced()) raf = requestAnimationFrame(frame);
  addEventListener('resize', setup);
  return { stop() { cancelAnimationFrame(raf); removeEventListener('resize', setup); } };
}
