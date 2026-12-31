/** Tiny WebGL2 helpers: programs with cached uniforms, textures, framebuffers. */
export type GL = WebGL2RenderingContext;

export class Prog {
  p: WebGLProgram;
  private loc = new Map<string, WebGLUniformLocation | null>();
  private vs: WebGLShader; private fs: WebGLShader; private ok = false;
  constructor(private gl: GL, readonly name: string, vs: string, fs: string) {
    const mk = (t: number, src: string): WebGLShader => {
      const s = gl.createShader(t)!; gl.shaderSource(s, src); gl.compileShader(s); return s;
    };
    this.vs = mk(gl.VERTEX_SHADER, vs); this.fs = mk(gl.FRAGMENT_SHADER, fs);
    this.p = gl.createProgram()!;
    gl.attachShader(this.p, this.vs); gl.attachShader(this.p, this.fs);
    gl.linkProgram(this.p);
  }
  /** deferred so drivers may compile in parallel */
  private check(): void {
    const gl = this.gl;
    this.ok = true;
    if (!gl.getProgramParameter(this.p, gl.LINK_STATUS) && !gl.isContextLost()) {
      const log = [gl.getShaderInfoLog(this.vs), gl.getShaderInfoLog(this.fs), gl.getProgramInfoLog(this.p)].filter(Boolean).join('\n');
      throw new Error(`shader ${this.name}: ${log}`);
    }
    gl.deleteShader(this.vs); gl.deleteShader(this.fs);
  }
  use(): this { if (!this.ok) this.check(); this.gl.useProgram(this.p); return this; }
  l(n: string): WebGLUniformLocation | null {
    let v = this.loc.get(n);
    if (v === undefined) { v = this.gl.getUniformLocation(this.p, n); this.loc.set(n, v); }
    return v;
  }
  f(n: string, a: number): this { this.gl.uniform1f(this.l(n), a); return this; }
  i(n: string, a: number): this { this.gl.uniform1i(this.l(n), a); return this; }
  v2(n: string, a: number, b: number): this { this.gl.uniform2f(this.l(n), a, b); return this; }
  v3(n: string, a: ArrayLike<number>): this { this.gl.uniform3f(this.l(n), a[0]!, a[1]!, a[2]!); return this; }
  v4(n: string, a: number, b: number, c: number, d: number): this { this.gl.uniform4f(this.l(n), a, b, c, d); return this; }
  tex(n: string, unit: number, t: WebGLTexture, target?: number): this {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target ?? gl.TEXTURE_2D, t); gl.uniform1i(this.l(n), unit);
    return this;
  }
}

export interface Fmt { i: number; f: number; t: number }
export interface Target { w: number; h: number; fbo: WebGLFramebuffer; tex: WebGLTexture[] }

export function makeTex(gl: GL, w: number, h: number, fmt: Fmt, filter: number, wrap: number, data: ArrayBufferView | null = null): WebGLTexture {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, fmt.i, w, h, 0, fmt.f, fmt.t, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return t;
}
export function makeTarget(gl: GL, w: number, h: number, fmts: Fmt[], filter: number): Target {
  const tex = fmts.map((f) => makeTex(gl, w, h, f, filter, gl.CLAMP_TO_EDGE));
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  tex.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
  gl.drawBuffers(tex.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  return { w, h, fbo, tex };
}
export function freeTarget(gl: GL, t: Target | null): void {
  if (!t) return;
  gl.deleteFramebuffer(t.fbo); for (const x of t.tex) gl.deleteTexture(x);
}
export function renderable(gl: GL, fmt: Fmt): boolean {
  const t = makeTarget(gl, 4, 4, [fmt], gl.LINEAR);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  freeTarget(gl, t); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return ok;
}
