/** Cosmetic Verlet integration: hanging chains and cloth. Fixed 1/60 substeps so behaviour is framerate independent. */
const H = 1 / 60;
export type Solid = (x: number, y: number) => boolean;
export class Verlet {
  x: Float32Array; y: Float32Array; ox: Float32Array; oy: Float32Array; pin: Uint8Array;
  private links: number[] = []; private acc = 0;
  gx = 0; gy = 260; drag = 0.97; wind = 0; iters = 4; t = 0;
  constructor(public n: number) {
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.ox = new Float32Array(n); this.oy = new Float32Array(n); this.pin = new Uint8Array(n);
  }
  place(i: number, x: number, y: number): void { this.x[i] = this.ox[i] = x; this.y[i] = this.oy[i] = y; }
  /** move a pinned point */
  hold(i: number, x: number, y: number): void { this.pin[i] = 1; this.x[i] = x; this.y[i] = y; }
  link(a: number, b: number, len = Math.hypot(this.x[a] - this.x[b], this.y[a] - this.y[b]), stiff = 1): void { this.links.push(a, b, len, stiff); }
  shift(dx: number, dy: number): void { for (let i = 0; i < this.n; i++) { this.x[i] += dx; this.ox[i] += dx; this.y[i] += dy; this.oy[i] += dy; } }
  push(vx: number, vy: number): void { for (let i = 0; i < this.n; i++) if (!this.pin[i]) { this.ox[i] -= vx * H; this.oy[i] -= vy * H; } }
  step(dt: number, solid?: Solid): void {
    this.acc = Math.min(this.acc + dt, H * 4);
    while (this.acc >= H) { this.acc -= H; this.sub(solid); }
  }
  private sub(solid?: Solid): void {
    const { x, y, ox, oy, pin, links } = this; this.t += H;
    for (let i = 0; i < this.n; i++) {
      if (pin[i]) { ox[i] = x[i]; oy[i] = y[i]; continue; }
      const w = this.wind * (0.6 + 0.4 * Math.sin(this.t * 7 + i * 0.9)) + this.gx;
      const vx = (x[i] - ox[i]) * this.drag, vy = (y[i] - oy[i]) * this.drag;
      ox[i] = x[i]; oy[i] = y[i];
      let nx = x[i] + vx + w * H * H, ny = y[i] + vy + (this.gy + this.wind * 0.35 * Math.sin(this.t * 9 + i * 1.7)) * H * H;
      if (solid && solid(nx, ny)) { if (!solid(x[i], ny)) nx = x[i]; else if (!solid(nx, y[i])) ny = y[i]; else { nx = x[i]; ny = y[i]; } }
      x[i] = nx; y[i] = ny;
    }
    for (let k = 0; k < this.iters; k++) for (let l = 0; l < links.length; l += 4) {
      const a = links[l], b = links[l + 1]; const dx = x[b] - x[a], dy = y[b] - y[a], d = Math.sqrt(dx * dx + dy * dy) || 1e-5;
      const wa = pin[a] ? 0 : 1, wb = pin[b] ? 0 : 1; if (!(wa + wb)) continue;
      const f = (d - links[l + 2]) / d * links[l + 3] / (wa + wb);
      x[a] += dx * f * wa; y[a] += dy * f * wa; x[b] -= dx * f * wb; y[b] -= dy * f * wb;
    }
  }
}
export function chain(n: number, seg: number, x: number, y: number, dx = 0, dy = 1): Verlet {
  const v = new Verlet(n);
  for (let i = 0; i < n; i++) v.place(i, x + dx * seg * i, y + dy * seg * i);
  for (let i = 1; i < n; i++) v.link(i - 1, i, seg);
  v.pin[0] = 1; return v;
}
/** cols×rows cloth, top row pinned. index = r*cols+c */
export function cloth(cols: number, rows: number, dx: number, dy: number, x: number, y: number, flare = 0): Verlet {
  const v = new Verlet(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) v.place(r * cols + c, x + (c - (cols - 1) / 2) * dx * (1 + flare * r), y + r * dy);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    if (c) v.link(i - 1, i, undefined, 0.8);
    if (r) v.link(i - cols, i);
    if (r && c) v.link(i - cols - 1, i, undefined, 0.35);
    if (r && c < cols - 1) v.link(i - cols + 1, i, undefined, 0.35);
    if (!r) v.pin[i] = 1;
  }
  return v;
}
