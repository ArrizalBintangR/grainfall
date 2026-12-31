/** 256² tiling noise: R fbm, G worley F1, B white, A second fbm. */
export const NOISE_SIZE = 256;
export function makeNoise(): Uint8Array {
  const S = NOISE_SIZE, out = new Uint8Array(S * S * 4);
  let seed = 0x2f6e2b1;
  const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return ((seed ^ (seed >>> 15)) >>> 0) / 4294967296; };
  const fbm = (ch: number): void => {
    const acc = new Float32Array(S * S);
    let amp = 1, tot = 0;
    for (let per = 4; per <= 128; per *= 2) {
      const lat = new Float32Array(per * per); for (let i = 0; i < lat.length; i++) lat[i] = rnd();
      const st = S / per;
      for (let y = 0; y < S; y++) {
        const Y = y / st, y0 = Math.floor(Y), fy = Y - y0, sy = fy * fy * (3 - 2 * fy), a = y0 * per, b = ((y0 + 1) % per) * per;
        for (let x = 0; x < S; x++) {
          const X = x / st, x0 = Math.floor(X), fx = X - x0, sx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % per;
          const t = lat[a + x0]! * (1 - sx) + lat[a + x1]! * sx, u = lat[b + x0]! * (1 - sx) + lat[b + x1]! * sx;
          acc[y * S + x]! += amp * (t * (1 - sy) + u * sy);
        }
      }
      tot += amp; amp *= 0.52;
    }
    // stretch to use the full range (contrast matters for every threshold in the shaders)
    let lo = 1e9, hi = -1e9; for (const v of acc) { if (v < lo) lo = v; if (v > hi) hi = v; }
    void tot;
    for (let i = 0; i < S * S; i++) out[i * 4 + ch] = Math.round(((acc[i]! - lo) / (hi - lo)) * 255);
  };
  fbm(0); fbm(3);
  const G = 16, cs = S / G, px = new Float32Array(G * G), py = new Float32Array(G * G);
  for (let i = 0; i < G * G; i++) { px[i] = rnd() * cs; py[i] = rnd() * cs; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const cx = (x / cs) | 0, cy = (y / cs) | 0; let m = 1e9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const k = ((cy + j + G) % G) * G + ((cx + i + G) % G);
      const dx = (cx + i) * cs + px[k]! - x, dy = (cy + j) * cs + py[k]! - y, d = dx * dx + dy * dy;
      if (d < m) m = d;
    }
    const o = (y * S + x) * 4;
    out[o + 1] = Math.min(255, (Math.sqrt(m) / cs) * 255); out[o + 2] = (rnd() * 256) | 0;
  }
  return out;
}
