import { CHUNK, CHUNKS_X, CHUNKS_Y, VIEW_H, VIEW_W, WORLD_H, WORLD_W } from '../core/constants';
import type { BiomeId, CameraView, IRenderer, LevelInfo, Light, PostParams } from '../core/types';
import type { Grid } from '../sim/grid';
import { buildAtlas, type SpriteDef } from './atlas';
import { BACKWALL_LAYER, BAKE_FS, BAKE_NRM_FS, LAYER_COUNT, LAYER_OF, TILE_UNITS, bakeId } from './bake.glsl';
import { Batch, INST_BYTES, INST_WORDS, SEG_W } from './batch';
import { Prog, freeTarget, makeTarget, makeTex, renderable, type Fmt, type GL, type Target } from './gl';
import { makeNoise, NOISE_SIZE } from './noise';
import { parallaxFS } from './parallax.glsl';
import * as S from './shaders';

export type { SpriteDef } from './atlas';

const MAX_LIGHTS = 48;
const LIGHT_WORDS = 12;
interface Q { scale: number; shadows: number; ang: number; taps: number; par: number; out: number }
const QUALITY: Q[] = [
  { scale: 2, shadows: 12, ang: 384, taps: 1, par: 0.4, out: 1.0e6 },
  { scale: 3, shadows: 20, ang: 640, taps: 2, par: 0.6, out: 2.1e6 },
  { scale: 4, shadows: 32, ang: 1024, taps: 4, par: 0.6, out: 3.8e6 },
];
const BIOME_IX: Record<BiomeId, number> = { hub: 0, amber: 1, drowned: 2, kiln: 3 };
/** linear light values */
interface Mood { amb: number[]; sky: number[]; deep: number[]; fog: number; wall: number[]; shadow: number[]; high: number[] }
const MOOD: Record<BiomeId, Mood> = {
  hub: { amb: [0.153, 0.119, 0.178], sky: [0.320, 0.240, 0.248], deep: [0.178, 0.136, 0.204], fog: 0.030, wall: [0.98, 0.94, 1.06], shadow: [0.95, 0.93, 1.12], high: [1.06, 1.0, 0.92] },
  amber: { amb: [0.145, 0.119, 0.196], sky: [0.304, 0.232, 0.240], deep: [0.187, 0.133, 0.187], fog: 0.032, wall: [0.98, 0.96, 1.08], shadow: [0.94, 0.92, 1.14], high: [1.07, 1.0, 0.90] },
  drowned: { amb: [0.088, 0.153, 0.212], sky: [0.176, 0.304, 0.344], deep: [0.093, 0.153, 0.212], fog: 0.042, wall: [0.92, 1.0, 1.06], shadow: [0.86, 1.0, 1.12], high: [1.02, 1.02, 0.95] },
  kiln: { amb: [0.178, 0.105, 0.145], sky: [0.288, 0.168, 0.176], deep: [0.187, 0.105, 0.136], fog: 0.036, wall: [1.0, 0.92, 1.0], shadow: [1.04, 0.91, 1.04], high: [1.08, 0.98, 0.89] },
};
const lin = (c: number, sh: number): number => { const v = ((c >> sh) & 255) / 255; return Math.pow(v, 1.55); };

class Renderer implements IRenderer {
  readonly batch: Batch;
  readonly stats = { draws: 0, lights: 0, chunks: 0, ms: 0 };
  private gl: GL;
  private lost = false;
  private q: Q = QUALITY[1]!;
  private cam: CameraView = { x: WORLD_W / 2, y: WORLD_H / 2, w: VIEW_W, h: VIEW_H, rot: 0, zoom: 1 };
  private anchor = { x: WORLD_W / 2, y: WORLD_H / 2 };
  private css = { w: 1280, h: 720, dpr: 1 };
  // formats
  private U8!: Fmt; private HDR!: Fmt; private ems = 1; private hdr = 1;
  // programs
  private p!: Record<'fh' | 'fv' | 'terrain' | 'medium' | 'inst' | 'add' | 'shadow' | 'light' | 'base' | 'down' | 'up' | 'trail' | 'final', Prog>;
  private par!: Record<BiomeId, Prog>;
  // resources
  private gridTex!: WebGLTexture; private noise!: WebGLTexture; private mc!: WebGLTexture; private mn!: WebGLTexture;
  private atlas!: { a: WebGLTexture; n: WebGLTexture; g: WebGLTexture };
  private vaoEmpty!: WebGLVertexArrayObject; private vaoInst!: WebGLVertexArrayObject; private vaoLight!: WebGLVertexArrayObject;
  private bufInst!: WebGLBuffer; private bufLight!: WebGLBuffer; private instCap = 0; private segTex: WebGLTexture | null = null; private segRows = 0;
  private tFH!: Target; private tFV!: Target;
  private tPar: Target | null = null; private tG: Target | null = null; private tHdr: Target | null = null; private tShadow: Target | null = null;
  private tTrail: Target[] = []; private trailLive = false;
  private ind: Target[] = []; private bloom: Target[] = [];
  private bw = 0; private bh = 0; private wantW = 0; private wantH = 0; private wantAge = 0;
  // grid upload state
  private seen = new Float64Array(CHUNKS_X * CHUNKS_Y).fill(-1);
  private lastGrid: Grid | null = null;
  private up = new Uint8Array(WORLD_W * CHUNK * 2);
  // lights
  private lights: Light[] = []; private nLights = 0;
  private order: number[] = []; private score = new Float64Array(512);
  private lightData = new Float32Array(MAX_LIGHTS * LIGHT_WORDS); private shadowData = new Float32Array(32 * 4);
  private t = 0; private lastNow = 0;
  private shocks = new Float32Array(24);

  constructor(private canvas: HTMLCanvasElement, private defs: SpriteDef[]) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.batch = new Batch(new Map());
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.init(); this.lost = false; });
    this.init();
  }

  // ───────────── setup ─────────────
  private init(): void {
    const gl = this.gl;
    this.tPar = this.tG = this.tHdr = this.tShadow = null; this.tTrail = []; this.ind = []; this.bloom = []; this.bw = this.bh = 0; this.instCap = 0; this.segTex = null; this.segRows = 0;
    this.lastGrid = null; this.seen.fill(-1); this.trailLive = false;
    this.U8 = { i: gl.RGBA8, f: gl.RGBA, t: gl.UNSIGNED_BYTE };
    const f16: Fmt = { i: gl.RGBA16F, f: gl.RGBA, t: gl.HALF_FLOAT };
    const ext = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
    const float = !!ext && !/[?&]nofloat/.test(location.search) && renderable(gl, f16);
    this.HDR = float ? f16 : this.U8; this.ems = float ? 1 : 0.4; this.hdr = float ? 1 : 0.4;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.DITHER); gl.disable(gl.BLEND);

    const P = (n: string, vs: string, fs: string): Prog => new Prog(gl, n, vs, fs);
    const e = this.ems, h = this.hdr, F = S.FULL_VS;
    const bake = P('bake', F, BAKE_FS), bakeN = P('bakeN', F, BAKE_NRM_FS);
    this.p = {
      fh: P('fieldH', F, S.FIELD_H_FS), fv: P('fieldV', F, S.FIELD_V_FS),
      terrain: P('terrain', F, S.TERRAIN_FS(e)), medium: P('medium', F, S.MEDIUM_FS(e)),
      inst: P('inst', S.INST_VS, S.INST_FS(e)), add: P('add', S.INST_VS, S.ADD_FS(h)),
      shadow: P('shadow', F, S.SHADOW_FS), light: P('light', S.LIGHT_VS, S.LIGHT_FS(h)), base: P('base', F, S.BASE_FS(e, h)),
      down: P('down', F, S.DOWN_FS), up: P('up', F, S.UP_FS), trail: P('trail', F, S.TRAIL_FS), final: P('final', S.FINAL_VS, S.FINAL_FS(h)),
    };
    this.par = { hub: P('par-hub', F, parallaxFS('hub')), amber: P('par-amber', F, parallaxFS('amber')), drowned: P('par-drowned', F, parallaxFS('drowned')), kiln: P('par-kiln', F, parallaxFS('kiln')) };

    this.vaoEmpty = gl.createVertexArray()!;
    this.vaoInst = gl.createVertexArray()!; this.bufInst = gl.createBuffer()!;
    gl.bindVertexArray(this.vaoInst); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufInst);
    const attr = (i: number, n: number, t: number, norm: boolean, stride: number, off: number): void => {
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, t, norm, stride, off); gl.vertexAttribDivisor(i, 1);
    };
    attr(0, 4, gl.FLOAT, false, INST_BYTES, 0); attr(1, 4, gl.FLOAT, false, INST_BYTES, 16); attr(2, 2, gl.FLOAT, false, INST_BYTES, 32);
    attr(3, 4, gl.UNSIGNED_BYTE, true, INST_BYTES, 40); attr(4, 4, gl.UNSIGNED_BYTE, true, INST_BYTES, 44);
    this.vaoLight = gl.createVertexArray()!; this.bufLight = gl.createBuffer()!;
    gl.bindVertexArray(this.vaoLight); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufLight);
    gl.bufferData(gl.ARRAY_BUFFER, this.lightData.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) attr(i, 4, gl.FLOAT, false, LIGHT_WORDS * 4, i * 16);
    gl.bindVertexArray(null);

    const C = gl.CLAMP_TO_EDGE;
    this.gridTex = makeTex(gl, WORLD_W, WORLD_H, { i: gl.RG8UI, f: gl.RG_INTEGER, t: gl.UNSIGNED_BYTE }, gl.NEAREST, C);
    this.noise = makeTex(gl, NOISE_SIZE, NOISE_SIZE, this.U8, gl.LINEAR, gl.REPEAT, makeNoise());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.generateMipmap(gl.TEXTURE_2D);
    this.tFH = makeTarget(gl, WORLD_W, WORLD_H, [this.U8, this.U8], gl.NEAREST);
    this.tFV = makeTarget(gl, WORLD_W, WORLD_H, [this.U8, this.U8], gl.LINEAR);

    const A = buildAtlas(this.defs, Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number));
    this.atlas = {
      a: makeTex(gl, A.size, A.height, this.U8, gl.LINEAR, C, A.albedo),
      n: makeTex(gl, A.size, A.height, this.U8, gl.LINEAR, C, A.normal),
      g: makeTex(gl, A.size, A.height, this.U8, gl.LINEAR, C, A.glow),
    };
    this.batch.setSprites(A.map);
    this.bakeMaterials(bake, bakeN);
  }

  private bakeMaterials(bake: Prog, bakeN: Prog): void {
    const gl = this.gl;
    // software rasterisers (headless tests, blocklisted GPUs) get a quarter of the texels: start-up time matters more there
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const soft = !!dbg && /swiftshader|llvmpipe|basic render/i.test(String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)));
    const N = soft && !/[?&]hires/.test(location.search) ? 256 : 512, lv = 7;
    const arr = (): WebGLTexture => {
      const t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, lv, gl.RGBA8, N, N, LAYER_COUNT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
      return t;
    };
    this.mc = arr(); this.mn = arr();
    const tmp = makeTex(gl, N, N, this.U8, gl.NEAREST, gl.REPEAT);
    const fb = gl.createFramebuffer()!;
    gl.bindVertexArray(this.vaoEmpty); gl.viewport(0, 0, N, N); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    for (let i = 0; i < LAYER_COUNT; i++) {
      bake.use().i('uM', bakeId(i));
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.mc, 0, i);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, tmp, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.mn, 0, i);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, null, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      bakeN.use().tex('uH', 0, tmp).f('uPx', N / TILE_UNITS);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb); gl.deleteTexture(tmp);
    for (const t of [this.mc, this.mn]) { gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); }
  }

  private allocBuffers(w: number, h: number): void {
    const gl = this.gl;
    for (const t of [this.tPar, this.tG, this.tHdr, this.tShadow, ...this.tTrail, ...this.ind, ...this.bloom]) freeTarget(gl, t);
    this.bw = w; this.bh = h;
    const px = this.q.par;
    this.tPar = makeTarget(gl, Math.max(8, Math.round(w * px)), Math.max(8, Math.round(h * px)), [this.U8], gl.LINEAR);
    this.tG = makeTarget(gl, w, h, [this.U8, this.U8, this.HDR], gl.LINEAR);
    this.tHdr = makeTarget(gl, w, h, [this.HDR], gl.LINEAR);
    this.tShadow = makeTarget(gl, this.q.ang, 32, [this.U8], gl.NEAREST);
    this.tTrail = [0, 1].map(() => makeTarget(gl, w >> 1, h >> 1, [this.HDR], gl.LINEAR)); this.trailLive = false;
    const chain = (cw: number, ch: number, n: number): Target[] => {
      const a: Target[] = [];
      for (let i = 0; i < n && cw >= 4 && ch >= 4; i++, cw >>= 1, ch >>= 1) a.push(makeTarget(gl, cw, ch, [this.HDR], gl.LINEAR));
      return a;
    };
    this.ind = chain(w >> 2, h >> 2, 6);
    this.bloom = chain(w >> 1, h >> 1, 6);
  }

  // ───────────── public ─────────────
  resize(cssW: number, cssH: number, dpr: number): void {
    this.css.w = Math.max(16, cssW); this.css.h = Math.max(16, cssH); this.css.dpr = dpr || 1;
    let w = this.css.w * this.css.dpr, h = this.css.h * this.css.dpr;
    const k = Math.min(1, Math.sqrt(this.q.out / (w * h)));
    w = Math.max(16, Math.round(w * k)); h = Math.max(16, Math.round(h * k));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.wantAge = 99;
  }
  setQuality(q: 0 | 1 | 2): void {
    const n = QUALITY[q]!;
    if (n === this.q) return;
    this.q = n; this.bw = 0; // force realloc
    this.resize(this.css.w, this.css.h, this.css.dpr);
  }
  setLevel(info: LevelInfo): void {
    this.lastGrid = null; this.trailLive = false;
    if (info.biome === 'hub') { this.anchor.x = info.spawn.x; this.anchor.y = info.spawn.y - 30; } else { this.anchor.x = WORLD_W / 2; this.anchor.y = WORLD_H / 2; }
  }
  begin(cam: CameraView): void {
    const c = this.cam; c.x = cam.x; c.y = cam.y; c.w = cam.w || VIEW_W; c.h = cam.h || VIEW_H; c.rot = cam.rot || 0; c.zoom = cam.zoom || 1;
    this.batch.clear(); this.nLights = 0;
  }
  light(l: Light): void {
    if (this.nLights >= 512 || !(l.r > 0.5) || !(l.i > 0.001)) return;
    const c = this.cam, z = c.zoom, dx = Math.abs(l.x - c.x), dy = Math.abs(l.y - c.y), hw = c.w / 2 / z, hh = c.h / 2 / z, ex = c.rot === 0 ? 0 : 12;
    if (dx > hw + l.r + ex || dy > hh + l.r + ex) return;
    const i = this.nLights++;
    this.lights[i] = l;
    const lum = Math.max((l.color >> 16) & 255, (l.color >> 8) & 255, l.color & 255) / 255;
    const off = Math.max(0, dx - hw, dy - hh) / l.r; // lights beyond the edge contribute less
    this.score[i] = lum * l.i * (l.r + 20) * (1 - 0.8 * off) / (1 + 0.004 * (dx + dy));
  }

  end(grid: Grid, post: PostParams): void {
    const t0 = performance.now();
    const st = this.stats; st.draws = 0; st.chunks = 0; st.lights = 0;
    if (this.lost || this.gl.isContextLost()) return;
    const gl = this.gl, c = this.cam;
    const dt = Math.min(0.1, (t0 - this.lastNow) / 1000); this.lastNow = t0;
    this.t = (this.t + dt * (1 - 2.2 * Math.min(1, post.rewind)) * (1 - 0.6 * Math.min(1, post.slow)) + 1200) % 1200;
    this.fitBuffers();
    const hw = c.w / 2 / c.zoom, hh = c.h / 2 / c.zoom, cr = Math.cos(c.rot), sr = Math.sin(c.rot);
    // snap to internal pixels so cells never shimmer; the remainder is applied in the final pass
    let sx = c.x, sy = c.y; const pu = (hw * 2) / this.bw, pv = (hh * 2) / this.bh;
    if (c.rot === 0) { sx = Math.round(c.x / pu) * pu; sy = Math.round(c.y / pv) * pv; }
    const biome = post.biome, mood = MOOD[biome];
    const view = (p: Prog, x = sx, y = sy): Prog => p.v4('uCam', x, y, hw, hh).v2('uRot', cr, sr);
    const rx = Math.abs(cr) * hw + Math.abs(sr) * hh, ry = Math.abs(sr) * hw + Math.abs(cr) * hh;

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.uploadGrid(grid, sx - rx, sy - ry, sx + rx, sy + ry);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vaoEmpty);

    // smooth occupancy fields, only around the view
    const x0 = Math.max(0, Math.floor(sx - rx - 18)), y0 = Math.max(0, Math.floor(sy - ry - 24)), x1 = Math.min(WORLD_W, Math.ceil(sx + rx + 18)), y1 = Math.min(WORLD_H, Math.ceil(sy + ry + 24));
    if (x1 > x0 && y1 > y0) {
      gl.enable(gl.SCISSOR_TEST); gl.scissor(x0, y0, x1 - x0, y1 - y0);
      this.bind(this.tFH); this.p.fh.use().tex('uGrid', 0, this.gridTex); this.full();
      this.bind(this.tFV); this.p.fv.use().tex('uA', 0, this.tFH.tex[0]!).tex('uB', 1, this.tFH.tex[1]!); this.full();
      gl.disable(gl.SCISSOR_TEST);
    }
    const F0 = this.tFV.tex[0]!, F1 = this.tFV.tex[1]!;

    this.bind(this.tPar!);
    view(this.par[biome].use()).tex('uN', 0, this.noise).f('uT', this.t).v2('uAnchor', this.anchor.x, this.anchor.y); this.full();

    // G-buffer
    const G = this.tG!;
    this.bind(G);
    view(this.p.terrain.use()).tex('uGrid', 0, this.gridTex).tex('uF0', 1, F0).tex('uF1', 2, F1).tex('uN', 3, this.noise).tex('uPar', 4, this.tPar!.tex[0]!)
      .tex('uMC', 5, this.mc, gl.TEXTURE_2D_ARRAY).tex('uMN', 6, this.mn, gl.TEXTURE_2D_ARRAY).f('uT', this.t).i('uBack', BACKWALL_LAYER[biome]).i('uBiome', BIOME_IX[biome]).v3('uDeep', mood.deep).v3('uWall', mood.wall);
    gl.uniform1iv(this.p.terrain.l('uLay[0]'), LAYER_OF);
    this.full();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const nMain = this.batch.main.n, nAdd = this.batch.add.n;
    if (nMain + nAdd > 0) this.uploadInstances(nMain, nAdd);
    if (nMain > 0) {
      this.pointInst(0); const segs = this.uploadSegs(); // before the other bindings: growing it touches unit 0
      view(this.p.inst.use()).f('uPx', pu).tex('uAA', 0, this.atlas.a).tex('uAN', 1, this.atlas.n).tex('uAG', 2, this.atlas.g).tex('uSeg', 3, segs);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nMain); st.draws++;
      gl.bindVertexArray(this.vaoEmpty);
    }
    view(this.p.medium.use()).tex('uGrid', 0, this.gridTex).tex('uF0', 1, F0).tex('uF1', 2, F1).tex('uN', 3, this.noise).f('uT', this.t); this.full();
    gl.disable(gl.BLEND);

    // indirect light from emissive cells: progressively wider blurs of the emissive buffer
    this.pyramid(this.ind, G.tex[2]!, this.bw, this.bh, 0, 1.0);

    // lights
    const nl = this.prepareLights();
    const nSh = this.nShadow;
    if (nSh > 0) {
      const T = this.tShadow!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo); gl.viewport(0, 0, T.w, nSh);
      // rows are addressed by gl_FragCoord.y, so only nSh rows are rasterised
      this.p.shadow.use().tex('uGrid', 0, this.gridTex).f('uAng', T.w);
      gl.uniform4fv(this.p.shadow.l('uL[0]'), this.shadowData); this.full();
    }
    const H = this.tHdr!;
    this.bind(H);
    view(this.p.base.use()).tex('uA', 0, G.tex[0]!).tex('uNm', 1, G.tex[1]!).tex('uE', 2, G.tex[2]!).tex('uInd', 3, this.ind[0]!.tex[0]!).tex('uF0', 4, F0).v3('uAmb', mood.amb).v3('uSky', mood.sky);
    this.full();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    if (nl > 0) {
      gl.bindVertexArray(this.vaoLight); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufLight); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.lightData, 0, nl * LIGHT_WORDS);
      view(this.p.light.use()).tex('uA', 0, G.tex[0]!).tex('uNm', 1, G.tex[1]!).tex('uSh', 2, this.tShadow!.tex[0]!).tex('uN', 3, this.noise).i('uTaps', this.q.taps).f('uFog', mood.fog * (1 + post.underwater)).f('uT', this.t);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nl); st.draws++;
    }
    if (nAdd > 0) {
      this.pointInst(nMain);
      view(this.p.add.use()).f('uPx', pu); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nAdd); st.draws++;
    }
    gl.bindVertexArray(this.vaoEmpty); gl.disable(gl.BLEND);

    this.pyramid(this.bloom, H.tex[0]!, this.bw, this.bh, 0.62 * this.hdr, 0.8);

    // time-smear history, only alive while rewinding
    let trail = H.tex[0]!;
    if (post.rewind > 0.01) {
      const [a, b] = this.tTrail as [Target, Target];
      this.bind(b); this.p.trail.use().tex('uS', 0, H.tex[0]!).tex('uP', 1, a.tex[0]!).f('uK', this.trailLive ? 0.87 : 0); this.full();
      this.tTrail = [b, a]; trail = b.tex[0]!; this.trailLive = true;
    } else this.trailLive = false;

    // composite
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const ns = Math.min(6, post.shocks.length), sh = this.shocks;
    for (let i = 0; i < ns; i++) { const s = post.shocks[i]!; sh[i * 4] = s.x; sh[i * 4 + 1] = s.y; sh[i * 4 + 2] = s.r; sh[i * 4 + 3] = s.str; }
    const f = view(this.p.final.use(), c.x, c.y); const fc = post.flashColor;
    f.tex('uGrid', 0, this.gridTex).tex('uS', 1, H.tex[0]!).tex('uBl', 2, this.bloom[0]!.tex[0]!).tex('uTr', 3, trail).tex('uF0', 4, F0).tex('uF1', 5, F1).tex('uN', 6, this.noise)
      .v2('uSz', this.bw, this.bh).v2('uOut', this.canvas.width, this.canvas.height).v2('uSnap', (c.x - sx) / (hw * 2), (c.y - sy) / (hh * 2)).f('uT', this.t % 97)
      .f('uRew', Math.min(1, post.rewind)).f('uHurt', post.hurt).f('uLow', post.lowHp).f('uChr', post.chroma).f('uFlash', post.flash).f('uDesat', post.desat).f('uBoss', post.bossTint)
      .f('uWet', post.underwater).f('uFade', post.fade).f('uSlow', post.slow).f('uBloom', 0.17).i('uCrt', post.crt ? 1 : 0).v3('uTintS', mood.shadow).v3('uTintH', mood.high).i('uNS', ns);
    gl.uniform3f(f.l('uFlashC'), ((fc >> 16) & 255) / 255, ((fc >> 8) & 255) / 255, (fc & 255) / 255);
    gl.uniform4fv(f.l('uShk[0]'), sh);
    this.full();
    gl.bindVertexArray(null);
    st.ms = performance.now() - t0;
  }

  // ───────────── internals ─────────────
  private full(): void { this.gl.drawArrays(this.gl.TRIANGLES, 0, 3); this.stats.draws++; }
  private bind(t: Target): void { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, t.w, t.h); }

  /** internal resolution follows camera extents × scale; waits for stability so animated extents don't thrash VRAM */
  private fitBuffers(): void {
    const c = this.cam, q = this.q;
    let k = q.scale; const base = VIEW_W * VIEW_H * 1.4, a = c.w * c.h;
    if (a > base) k *= Math.sqrt(base / a);
    k = Math.min(k, Math.max(1.5, this.canvas.width / c.w)); // no point rendering above output resolution
    const w = Math.max(64, Math.round(c.w * k)), h = Math.max(64, Math.round(c.h * k));
    if (w === this.wantW && h === this.wantH) this.wantAge++; else { this.wantW = w; this.wantH = h; if (this.wantAge < 90) this.wantAge = 0; }
    if (this.bw === 0 || ((this.bw !== w || this.bh !== h) && this.wantAge > 4)) { this.allocBuffers(w, h); this.wantAge = 0; }
  }

  private uploadGrid(grid: Grid, x0: number, y0: number, x1: number, y1: number): void {
    const { mat, aux, chunkVer } = grid;
    if (!mat || !aux || !chunkVer) return;
    if (grid !== this.lastGrid) { this.lastGrid = grid; this.seen.fill(-1); }
    const gl = this.gl, seen = this.seen, up = this.up, M = 160; // margin so off-screen lights cast correct shadows
    const cx0 = Math.max(0, Math.floor((x0 - M) / CHUNK)), cx1 = Math.min(CHUNKS_X - 1, Math.floor((x1 + M) / CHUNK));
    const cy0 = Math.max(0, Math.floor((y0 - M) / CHUNK)), cy1 = Math.min(CHUNKS_Y - 1, Math.floor((y1 + M) / CHUNK));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.gridTex);
    for (let cy = cy0; cy <= cy1; cy++) {
      let cx = cx0;
      while (cx <= cx1) {
        if (seen[cy * CHUNKS_X + cx] === chunkVer[cy * CHUNKS_X + cx]) { cx++; continue; }
        const s = cx;
        while (cx <= cx1 && seen[cy * CHUNKS_X + cx] !== chunkVer[cy * CHUNKS_X + cx]) { seen[cy * CHUNKS_X + cx] = chunkVer[cy * CHUNKS_X + cx]!; cx++; }
        const w = (cx - s) * CHUNK; let o = 0;
        for (let y = cy * CHUNK; y < (cy + 1) * CHUNK; y++) {
          let i = y * WORLD_W + s * CHUNK;
          for (const e = i + w; i < e; i++) { up[o++] = mat[i]!; up[o++] = aux[i]!; }
        }
        gl.texSubImage2D(gl.TEXTURE_2D, 0, s * CHUNK, cy * CHUNK, w, CHUNK, gl.RG_INTEGER, gl.UNSIGNED_BYTE, up);
        this.stats.chunks += cx - s;
      }
    }
  }

  private uploadInstances(nMain: number, nAdd: number): void {
    const gl = this.gl, n = nMain + nAdd;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufInst);
    if (n > this.instCap) this.instCap = Math.max(4096, n * 2);
    gl.bufferData(gl.ARRAY_BUFFER, this.instCap * INST_BYTES, gl.DYNAMIC_DRAW); // orphan
    if (nMain) gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.batch.sortMain(), 0, nMain * INST_WORDS);
    if (nAdd) gl.bufferSubData(gl.ARRAY_BUFFER, nMain * INST_BYTES, this.batch.add.u, 0, nAdd * INST_WORDS);
  }
  /** path outlines of this frame → float texture read with texelFetch (no filtering, so no extension needed) */
  private uploadSegs(): WebGLTexture {
    const gl = this.gl, B = this.batch, rows = Math.max(1, Math.ceil(B.nSeg / SEG_W)), F = { i: gl.RGBA32F, f: gl.RGBA, t: gl.FLOAT };
    if (!this.segTex || rows > this.segRows) { if (this.segTex) gl.deleteTexture(this.segTex); this.segRows = Math.max(8, rows * 2); this.segTex = makeTex(gl, SEG_W, this.segRows, F, gl.NEAREST, gl.CLAMP_TO_EDGE); }
    if (B.nSeg) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.segTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SEG_W, rows, F.f, F.t, B.segs.subarray(0, rows * SEG_W * 4)); }
    return this.segTex;
  }
  private pointInst(first: number): void {
    const gl = this.gl, o = first * INST_BYTES;
    gl.bindVertexArray(this.vaoInst); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufInst);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, INST_BYTES, o); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, INST_BYTES, o + 16); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, INST_BYTES, o + 32);
    gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, INST_BYTES, o + 40); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, INST_BYTES, o + 44);
  }

  /** blur pyramid: down the chain, then additively back up. Result in chain[0]. */
  private pyramid(ch: Target[], src: WebGLTexture, sw: number, sh: number, thr: number, k: number): void {
    const gl = this.gl;
    const d = this.p.down.use();
    let t = src, w = sw, h = sh;
    ch.forEach((T, i) => { this.bind(T); d.tex('uS', 0, t).v2('uTx', (T.w * 4 <= w + 4 ? 1 : 0.5) / w, (T.h * 4 <= h + 4 ? 1 : 0.5) / h).f('uThr', i === 0 ? thr : 0); this.full(); t = T.tex[0]!; w = T.w; h = T.h; });
    const u = this.p.up.use();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = ch.length - 2; i >= 0; i--) { const s = ch[i + 1]!; this.bind(ch[i]!); u.tex('uS', 0, s.tex[0]!).v2('uTx', 1 / s.w, 1 / s.h).f('uK', k); this.full(); }
    gl.disable(gl.BLEND);
  }

  private nShadow = 0;
  private prepareLights(): number {
    const n0 = this.nLights, ord = this.order, sc = this.score, D = this.lightData, SD = this.shadowData;
    ord.length = n0; for (let i = 0; i < n0; i++) ord[i] = i;
    ord.sort((a, b) => sc[b]! - sc[a]!);
    const n = Math.min(MAX_LIGHTS, n0); let rows = 0;
    for (let k = 0; k < n; k++) {
      const l = this.lights[ord[k]!]!, o = k * LIGHT_WORDS;
      D[o] = l.x; D[o + 1] = l.y; D[o + 2] = l.r; D[o + 3] = l.z ?? 14;
      D[o + 4] = lin(l.color, 16) * l.i; D[o + 5] = lin(l.color, 8) * l.i; D[o + 6] = lin(l.color, 0) * l.i;
      let row = -1;
      if (l.shadow && rows < this.q.shadows) { row = rows++; SD[row * 4] = l.x; SD[row * 4 + 1] = l.y; SD[row * 4 + 2] = l.r; SD[row * 4 + 3] = 0; }
      D[o + 7] = row;
      const a = l.ang ?? 0; D[o + 8] = l.cone ? Math.cos(l.cone) : -2; D[o + 9] = Math.cos(a); D[o + 10] = Math.sin(a); D[o + 11] = 1;
    }
    this.nShadow = rows; this.stats.lights = n;
    return n;
  }
}

/** throws Error('webgl2') if unsupported. Visible extent = cam.w/zoom × cam.h/zoom; positive cam.rot turns the image clockwise. */
export function createRenderer(canvas: HTMLCanvasElement, sprites: SpriteDef[]): IRenderer { return new Renderer(canvas, sprites); }
