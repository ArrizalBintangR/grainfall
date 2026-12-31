/** Sprite atlas: paints SpriteDefs with canvas2D, derives normal maps from height, packs into one page. */
export const ATLAS_SCALE = 4;
const PAD = 2;

export interface SpriteDef {
  id: string; w: number; h: number; // world units
  /** albedo; ctx pre-scaled so 1 = 1 world unit */
  paint(c: CanvasRenderingContext2D, w: number, h: number): void;
  /** greyscale height; default: luminance × rounded alpha distance */
  bump?(c: CanvasRenderingContext2D, w: number, h: number): void;
  /** emissive mask (black = none) */
  glow?(c: CanvasRenderingContext2D, w: number, h: number): void;
}

export interface AtlasEntry { u0: number; v0: number; u1: number; v1: number; w: number; h: number }
export interface AtlasData {
  size: number; height: number;
  albedo: Uint8Array;  // premultiplied RGBA
  normal: Uint8Array;  // xy normal (0.5 bias), gloss, unused
  glow: Uint8Array;    // RGB emissive, A unused
  map: Map<string, AtlasEntry>;
}

function makeCtx(w: number, h: number): CanvasRenderingContext2D {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const c = cv.getContext('2d', { willReadFrequently: true });
  if (!c) throw new Error('canvas2d');
  return c;
}

/** Two-pass chamfer distance to the nearest transparent texel, in texels. */
function innerDistance(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const d = new Float32Array(w * h);
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (rgba[i * 4 + 3]! < 110) { d[i] = 0; continue; }
    const l = x > 0 ? d[i - 1]! : 0, u = y > 0 ? d[i - w]! : 0;
    const ul = x > 0 && y > 0 ? d[i - w - 1]! : 0, ur = x < w - 1 && y > 0 ? d[i - w + 1]! : 0;
    d[i] = Math.min(l + 1, u + 1, ul + D, ur + D);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (d[i] === 0) continue;
    const r = x < w - 1 ? d[i + 1]! : 0, b = y < h - 1 ? d[i + w]! : 0;
    const br = x < w - 1 && y < h - 1 ? d[i + w + 1]! : 0, bl = x > 0 && y < h - 1 ? d[i + w - 1]! : 0;
    d[i] = Math.min(d[i]!, r + 1, b + 1, br + D, bl + D);
  }
  return d;
}

function blur3(a: Float32Array, w: number, h: number): Float32Array {
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const X = x + i, Y = y + j;
      if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const k = (i === 0 ? 2 : 1) * (j === 0 ? 2 : 1);
      s += a[Y * w + X]! * k; n += k;
    }
    o[y * w + x] = s / n;
  }
  return o;
}

export function buildAtlas(defs: SpriteDef[], maxSize: number): AtlasData {
  const items = defs.map((d) => ({ d, w: Math.max(1, Math.ceil(d.w * ATLAS_SCALE)), h: Math.max(1, Math.ceil(d.h * ATLAS_SCALE)), x: 0, y: 0 }));
  items.sort((a, b) => b.h - a.h || b.w - a.w);
  // shelf-pack, growing the page until it fits
  let size = 512, height = 0;
  for (; ; size *= 2) {
    let x = PAD, y = PAD, sh = 0, ok = true;
    for (const it of items) {
      if (it.w + PAD * 2 > size) { ok = false; break; }
      if (x + it.w + PAD > size) { x = PAD; y += sh + PAD * 2; sh = 0; }
      it.x = x; it.y = y; x += it.w + PAD * 2; sh = Math.max(sh, it.h);
    }
    height = y + sh + PAD;
    if ((ok && height <= size) || size >= maxSize) break;
  }
  let H = 64; while (H < height) H *= 2;
  H = Math.min(H, maxSize);
  const albedo = new Uint8Array(size * H * 4), normal = new Uint8Array(size * H * 4), glow = new Uint8Array(size * H * 4);
  for (let i = 0; i < size * H; i++) { normal[i * 4] = 128; normal[i * 4 + 1] = 128; normal[i * 4 + 3] = 255; }
  const map = new Map<string, AtlasEntry>();
  for (const { d, w, h, x: ox, y: oy } of items) {
    if (oy + h + PAD > H || ox + w + PAD > size) { console.warn('atlas overflow', d.id); continue; }
    const draw = (f: (c: CanvasRenderingContext2D, w: number, h: number) => void): Uint8ClampedArray => {
      const c = makeCtx(w, h);
      c.scale(ATLAS_SCALE, ATLAS_SCALE); c.lineJoin = 'round'; c.lineCap = 'round';
      f(c, d.w, d.h);
      return c.getImageData(0, 0, w, h).data;
    };
    const A = draw(d.paint.bind(d));
    const B = d.bump ? draw(d.bump.bind(d)) : null;
    const G = d.glow ? draw(d.glow.bind(d)) : null;
    let hgt: Float32Array = new Float32Array(w * h);
    if (B) for (let i = 0; i < w * h; i++) hgt[i] = (B[i * 4]! / 255) * (B[i * 4 + 3]! / 255) * 6;
    else {
      const dist = innerDistance(A, w, h);
      let m = 1; for (const v of dist) if (v > m) m = v;
      const R = Math.min(m, 14);
      for (let i = 0; i < w * h; i++) {
        const t = Math.min(1, dist[i]! / R), l = (A[i * 4]! * 0.3 + A[i * 4 + 1]! * 0.59 + A[i * 4 + 2]! * 0.11) / 255;
        hgt[i] = Math.sqrt(1 - (1 - t) * (1 - t)) * R * 0.8 + l * 2.4;
      }
    }
    hgt = blur3(hgt, w, h);
    const at = (x: number, y: number): number => hgt[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]!;
    for (let y = -PAD; y < h + PAD; y++) for (let x = -PAD; x < w + PAD; x++) {
      const inside = x >= 0 && y >= 0 && x < w && y < h;
      const cx = Math.min(w - 1, Math.max(0, x)), cy = Math.min(h - 1, Math.max(0, y)), s = (cy * w + cx) * 4;
      const o = ((oy + y) * size + ox + x) * 4;
      const gx = (at(cx + 1, cy - 1) + 2 * at(cx + 1, cy) + at(cx + 1, cy + 1) - at(cx - 1, cy - 1) - 2 * at(cx - 1, cy) - at(cx - 1, cy + 1)) / 8;
      const gy = (at(cx - 1, cy + 1) + 2 * at(cx, cy + 1) + at(cx + 1, cy + 1) - at(cx - 1, cy - 1) - 2 * at(cx, cy - 1) - at(cx + 1, cy - 1)) / 8;
      const k = 1 / Math.sqrt(gx * gx + gy * gy + 1);
      normal[o] = Math.round((-gx * k * 0.5 + 0.5) * 255);
      normal[o + 1] = Math.round((-gy * k * 0.5 + 0.5) * 255);
      if (!inside) continue;
      const a = A[s + 3]! / 255;
      albedo[o] = A[s]! * a; albedo[o + 1] = A[s + 1]! * a; albedo[o + 2] = A[s + 2]! * a; albedo[o + 3] = A[s + 3]!;
      const mx = Math.max(A[s]!, A[s + 1]!, A[s + 2]!), mn = Math.min(A[s]!, A[s + 1]!, A[s + 2]!);
      // greyish/bright paint reads as metal/bone → glossier
      normal[o + 2] = Math.round(255 * Math.min(0.75, 0.12 + (mx / 255) * 0.35 * (1 - (mx - mn) / (mx + 1)) + (mx > 200 ? 0.2 : 0)));
      if (G) { const ga = G[s + 3]! / 255; glow[o] = G[s]! * ga; glow[o + 1] = G[s + 1]! * ga; glow[o + 2] = G[s + 2]! * ga; glow[o + 3] = 255; }
    }
    map.set(d.id, { u0: ox / size, v0: oy / H, u1: (ox + w) / size, v1: (oy + h) / H, w: w / ATLAS_SCALE, h: h / ATLAS_SCALE });
  }
  return { size, height: H, albedo, normal, glow, map };
}
