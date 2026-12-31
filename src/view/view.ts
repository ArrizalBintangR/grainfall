/** The View reads the world, never writes it. All rig state is keyed by entity id and rebuilt on demand, so rewinds and rollbacks are harmless. */
import type { CameraView, EnemyEnt, IRenderer, PlayerEnt, PostParams, ProjEnt, PropEnt, Pt, Settings, SimEvent } from '../core/types';
import type { World } from '../sim/world';
import { IS_LIQUID } from '../core/materials';
import { WORLD_H, WORLD_W } from '../core/constants';
import { itemById } from '../data/items';
import { Camera, type CamRect } from './camera';
import { clamp01, lerp } from './ease';
import { matAt, mix, noise1, Pen } from './util';
import { Particles, K } from './particles';
import { Juice } from './juice';
import { FLAME, PlayerRig } from './rigs/player';
import { ELITE_COLOR, eliteAura, Generic, RIGS, WARN, type EnemyRig } from './rigs/enemies';
import { ring } from './rigs/bosses';
import { mass } from './bezier';
import type { Env } from './rigs/common';
import { drawDecor, drawEcho, drawPickup, drawProp, drawRope, PropFx } from './props';
import { drawProj, ProjFx } from './projectiles';
import { drawDebug } from './debug';

interface Kept<T> { r: T; seen: number }
export class View {
  readonly cam: CameraView; readonly camera = new Camera(); readonly parts = new Particles(); readonly juice: Juice;
  private pen = new Pen(); private players: PlayerRig[] = []; private echoes = new Map<number, Kept<PlayerRig>>(); private enemies = new Map<number, Kept<EnemyRig>>(); private props = new Map<number, Kept<PropFx>>(); private projs = new Map<number, Kept<ProjFx>>();
  private gone = new Set<number>(); private info: unknown = null; private t = 0; private frame = 0; private bounds: CamRect | null = null; private css = { w: 0, h: 0 }; private q: 0 | 1 | 2 = 1; private world: World | null = null;
  private post: PostParams = { time: 0, rewind: 0, hurt: 0, lowHp: 0, chroma: 0, flash: 0, flashColor: 0xffffff, desat: 0, biome: 'hub', bossTint: 0, underwater: 0, crt: false, fade: 0, slow: 0, shocks: [] };
  constructor(private r: IRenderer) {
    this.cam = this.camera.view;
    this.juice = new Juice(this.parts, this.camera, { player: (i) => this.players[i], enemy: (id) => this.enemies.get(id)?.r, prop: (id) => this.props.get(id)?.r });
  }
  reset(world: World, localIdx: number): void {
    const s = world.s; this.info = s.info; this.world = world; this.parts.clear(); this.juice.clear(); this.enemies.clear(); this.props.clear(); this.projs.clear(); this.echoes.clear(); this.gone.clear(); this.players = [];
    this.bounds = levelBounds(s.info.rooms); this.size(); const p = s.players[localIdx] ?? s.players[0]; if (p) this.camera.snap(p.x, p.y - 10); this.r.setLevel(s.info);
  }
  /** optional: tell the view the css size; otherwise it reads the canvas/window */
  setViewport(w: number, h: number): void { this.css.w = w; this.css.h = h; this.fit(w, h); }
  private size(): void {
    const c = (this.r as unknown as { canvas?: HTMLCanvasElement }).canvas ?? (typeof document !== 'undefined' ? document.getElementById('game') as HTMLCanvasElement | null : null); const w = c?.clientWidth || (typeof innerWidth === 'number' ? innerWidth : 1280), h = c?.clientHeight || (typeof innerHeight === 'number' ? innerHeight : 720);
    if (w !== this.css.w || h !== this.css.h) { this.css.w = w; this.css.h = h; this.fit(w, h); }
  }
  private fit(w: number, h: number): void { const a = Math.max(0.4, Math.min(2.6, w / Math.max(1, h))), area = 384 * 216; const vw = a >= 1.34 ? Math.min(460, 216 * a) : Math.sqrt(area * a); this.camera.setSize(vw, vw * h / Math.max(1, w)); }
  onEvents(ev: SimEvent[], world: World, localIdx: number): void { if (world.s.info !== this.info) this.reset(world, localIdx); this.juice.events(ev, world, localIdx); }
  screenToWorld(cssX: number, cssY: number): Pt {
    const c = this.cam, w = c.w / c.zoom, h = c.h / c.zoom, dx = (cssX / Math.max(1, this.css.w) - 0.5) * w, dy = (cssY / Math.max(1, this.css.h) - 0.5) * h, cs = Math.cos(c.rot), sn = Math.sin(c.rot); // image turns clockwise with +rot
    return { x: c.x + dx * cs + dy * sn, y: c.y - dx * sn + dy * cs };
  }
  private keep<T>(m: Map<number, Kept<T>>, id: number, make: () => T): T { let k = m.get(id); if (!k) { k = { r: make(), seen: 0 }; m.set(id, k); } k.seen = this.frame; return k.r; }

  render(world: World, alpha: number, dtMs: number, localIdx: number, settings: Settings): void {
    const s = world.s; if (s.info !== this.info || world !== this.world) this.reset(world, localIdx); this.size();
    const r = this.r, b = r.batch, dt = Math.min(0.05, Math.max(0, dtMs / 1000)); this.t += dt; this.frame++; this.juice.flashK = settings.flashes ? 1 : 0.15; this.parts.density = settings.quality === 0 ? 0.45 : settings.quality === 1 ? 0.8 : 1; if (settings.quality !== this.q) this.q = settings.quality;
    const stop = s.hitstop > 0, rdt = stop ? dt * 0.06 : dt, a = clamp01(alpha), lag = <T extends { x: number; y: number; px: number; py: number }>(o: T): boolean => Math.abs(o.x - o.px) + Math.abs(o.y - o.py) > 60;
    const ix = (o: { x: number; y: number; px: number; py: number }): number => (lag(o) ? o.x : lerp(o.px, o.x, a)), iy = (o: { x: number; y: number; px: number; py: number }): number => (lag(o) ? o.y : lerp(o.py, o.y, a));
    // ── camera (runs in real time, also through hitstop)
    let me = s.players[localIdx] ?? s.players[0]; const dead = !!me && me.state === 'dead'; if (dead) { const o = s.players.find((p) => p.state !== 'dead'); if (o) me = o; }
    const boss = s.enemies.find((e) => e.boss && e.hp > 0 && (e.bb?.awake ?? 1) && Math.hypot(e.x - (me?.x ?? 0), e.y - (me?.y ?? 0)) < 430) ?? null;
    if (me) this.camera.update(dt, { x: ix(me), y: iy(me), vx: me.vx, vy: me.vy, ground: me.ground || me.state === 'wallslide' || me.state === 'swim', aim: me.aim }, this.bounds, boss ? { x: ix(boss), y: iy(boss) } : null, dead && s.players.every((p) => p.state === 'dead'));
    const c = this.cam, hw = c.w / c.zoom / 2 + 14, hh = c.h / c.zoom / 2 + 14, x0 = c.x - hw, x1 = c.x + hw, y0 = c.y - hh, y1 = c.y + hh, inView = (x: number, y: number, m: number): boolean => x > x0 - m && x < x1 + m && y > y0 - m && y < y1 + m;
    r.begin(c);
    const env: Env = { b, pen: this.pen, g: world.grid, s, dt: rdt, t: this.t, a, parts: this.parts, wind: noise1(this.t * 0.35, 11) * 0.6, rewind: s.rewinding > 0, light: (x, y, rad, color, i, shadow = false) => { if (i > 0.01 && rad > 2 && x > x0 - rad && x < x1 + rad && y > y0 - rad && y < y1 + rad) r.light({ x, y, r: rad, color, i, shadow }); } };
    // ── level dressing
    drawDecor(env, s.info, x0, y0, x1, y1, this.gone);
    const L = s.info.lights; for (let i = 0; i < L.length; i++) { const l = L[i]; if (!inView(l.x, l.y, l.r)) continue; const f = 1 + l.flicker * (0.16 * noise1(this.t * 9, i) + 0.08 * noise1(this.t * 21, i + 50)), warm = (l.color >> 16) > (l.color & 255); r.light({ x: l.x, y: l.y, r: l.r * f, color: l.color, i: 0.85 * f, shadow: true, cone: l.cone, ang: l.ang }); if (!l.cone) { b.glow(l.x, l.y, 10 * f, l.color, 0.5); if (warm && l.flicker > 0) torch(env, l.x, l.y, l.color, i); else b.circle(l.x, l.y, 1.6, { color: l.color, glow: 1.4, layer: 2 }); } }
    for (const rp of s.ropes) if (rp.pts.length && inView(rp.pts[0], rp.pts[1], 140)) drawRope(env, rp);
    for (const p of s.props) { const x = ix(p), y = iy(p); if (!inView(x, y, 110)) continue; drawProp(env, p, this.keep(this.props, p.id, () => new PropFx()), x, y, !!me && !dead && canUse(p, me)); }
    // ── actors
    for (const e of s.enemies) { const x = ix(e), y = iy(e), m = e.seg ? 260 : e.boss ? 120 : 40; if (!inView(x, y, m)) continue; this.enemy(env, e, x, y); }
    for (const o of s.echoes) { const own = s.players[o.owner] ?? s.players[0]; if (!own) continue; const x = ix(o), y = iy(o), rig = this.keep(this.echoes, o.id, () => new PlayerRig()); const vx = o.x - o.px, vy = o.y - o.py; const g: PlayerEnt = { ...own, x, y, vx, vy, aim: o.aim, state: Math.abs(vy) > 0.6 ? (vy < 0 ? 'jump' : 'fall') : Math.abs(vx) > 0.2 ? 'run' : 'idle', ground: Math.abs(vy) <= 0.6, flash: 0, invuln: 0, atkT: Math.max(0, 12 - o.cd), toolCd: 0, face: Math.cos(o.aim) < 0 ? -1 : 1 }; rig.draw(env, g, x, y, { ghost: 0x59f0d8, alpha: 0.62, idx: own.idx }); drawEcho(env, o, x, y); }
    s.players.forEach((p, i) => { const rig = this.players[i] ?? (this.players[i] = new PlayerRig()), x = ix(p), y = iy(p); rig.draw(env, p, x, y, { idx: p.idx ?? i }); this.lamp(env, rig, p, i, i === localIdx); });
    for (const p of s.pickups) { const x = ix(p), y = iy(p); if (inView(x, y, 20)) drawPickup(env, p, x, y); }
    for (const p of s.projs) { const x = ix(p), y = iy(p); if (inView(x, y, 60)) drawProj(env, p as ProjEnt, this.keep(this.projs, p.id, () => new ProjFx()), x, y); }
    for (const e of s.enemies) if (e.bb?.tele) telegraph(env, e.bb.tele, a);
    // ── particles, one-shots, hud-in-world
    if (dt > 0 && !(stop && Math.random() > 0.2)) this.parts.ambient(rdt, s.info.biome, x0, y0, x1, y1, world.grid, s.tick);
    if (env.rewind && dt > 0) for (let i = 0; i < 5; i++) { const x = lerp(x0, x1, Math.random()), y = lerp(y0, y1, Math.random()), d = Math.hypot(x - c.x, y - c.y) || 1; this.parts.spawn(K.STREAK, x, y, -(x - c.x) / d * 190, -(y - c.y) / d * 190, 0.35, 1.1, 0x59f0d8); }
    if (s.sandfall > 0 && dt > 0) for (let i = 0; i < 4; i++) { this.parts.spawn(K.STREAK, lerp(x0, x1, Math.random()), y0, 0, 260, 0.6, 0.8, 0xd9a860); }
    this.parts.update(rdt, world.grid); const loc = s.players[localIdx] ?? s.players[0]; const zones = s.enemies.flatMap((e) => (e.bb?.zones as { x: number; y: number; r: number; on: number }[] | undefined) ?? []);
    this.juice.update(env, dt, { rewinding: s.rewinding > 0, hp: loc ? loc.hp / Math.max(1, loc.stats?.maxHp ?? 100) : 1, dead: !!loc && loc.state === 'dead', wet: IS_LIQUID[matAt(world.grid, c.x, c.y)] === 1 && !!me && IS_LIQUID[matAt(world.grid, me.x, me.y - 7)] === 1, hitstop: s.hitstop, boss: !!boss, timeStop: !!loc && zones.some((z) => z.on && Math.hypot(z.x - loc.x, z.y - loc.y) < z.r) }, settings.shake, (i) => { const p = s.players[i]; return p && { x: ix(p), y: iy(p) }; });
    this.parts.draw(b, x0, y0, x1, y1); if (settings.showDebug) drawDebug(b, world, c);
    // ── forget rigs of entities that are gone (kept a moment: rollbacks bring them back)
    if (this.frame % 60 === 0) for (const m of [this.enemies, this.props, this.projs, this.echoes] as Map<number, Kept<unknown>>[]) for (const [id, k] of m) if (this.frame - k.seen > 90) m.delete(id);
    const po = this.post; po.time = this.t; po.biome = s.info.biome; po.crt = settings.crt; this.juice.post(po); if (!settings.flashes) po.chroma *= 0.3; r.end(world.grid, po);
  }
  private enemy(env: Env, e: EnemyEnt, x: number, y: number): void {
    const rig = this.keep(this.enemies, e.id, () => { const C = RIGS[e.type] ?? Generic; return new C(e.id * 1.37); }); if (e.elite) eliteAura(env, e, x, y);
    const save = env.dt; if (e.st.frozen > 0) env.dt = 0; rig.update(env, e, x, y); rig.draw(env, e, x, y); env.dt = save; const b = env.b;
    if (e.st.frozen > 0) { const w = e.w * 0.72, h = e.h * 0.62; const pn = this.pen.begin(b, 5.5), z = Math.sin(e.id * 2.3) * 0.12; pn.alpha = 0.34; mass(pn, null, [x - w * 1.05, y + h, 1, x - w * (1.2 + z), y - h * 0.2, 0, x - w * 0.7, y - h * (0.95 - z), 1, x + w * 0.1, y - h * (1.15 + z), 1, x + w * 0.95, y - h * 0.75, 0, x + w * (1.15 - z), y + h * 0.3, 1, x + w * 0.95, y + h, 1, x, y + h * 1.04, 0], 0xa8e4f4, 0.12); b.line(x - w * 0.6, y - h * 0.7, x - w * 0.1, y - h * 0.9, 0.8, 0xffffff, 0.8); }
    if (e.st.shock > 0 && Math.random() < 0.3) b.glow(x, y, e.h, 0x8ad8ff, 0.5); if (e.state === 'stunned') for (let i = 0; i < 3; i++) { const q = env.t * 5 + i * 2.1; b.glow(x + Math.cos(q) * 6, y - e.h / 2 - 5 + Math.sin(q) * 1.6, 2.6, 0xffe080, 1); }
    const k = clamp01(e.hp / e.maxHp); if (!e.boss && k < 0.999 && k > 0) { const w = Math.max(12, e.w + 5), by = y - e.h / 2 - (e.elite ? 11 : 7), lx = x - w / 2; b.box(x, by, w + 1.6, 2.6, 0, 0.8, { color: 0x0c0812, layer: 9, flat: true, glow: 0 }); b.box(lx + w * rig.hpLag / 2, by, w * rig.hpLag, 1.3, 0, 0.3, { color: 0xfff0d0, layer: 9, flat: true, glow: 0.8 }); b.box(lx + w * k / 2, by, w * k, 1.3, 0, 0.3, { color: e.elite ? ELITE_COLOR[e.elite] : 0xe8483c, layer: 9, flat: true, glow: 1 }); }
    if (e.alert > 0.95 && e.stT < 26 && (e.state === 'chase' || e.state === 'move') && rig.age > 0.5 && rig.seen === 0) rig.seen = env.t; if (e.alert < 0.2) rig.seen = 0; if (rig.seen > 0 && env.t - rig.seen < 0.55 && !e.boss) { const u = (env.t - rig.seen) / 0.55, q = Math.min(1, u * 6), yy = y - e.h / 2 - 13 - 2 * Math.sin(Math.min(1, u * 3) * Math.PI); b.sprite('d!', x, yy, { sx: 1.7 * q, sy: 1.7 * q, tint: 0xffd040, layer: 9, glow: 1.2, alpha: u > 0.7 ? (1 - u) / 0.3 : 1 }); }
  }
  /** the diver's lamp: warm shadow-casting lamp + soft cone where you aim */
  private lamp(env: Env, rig: PlayerRig, p: PlayerEnt, i: number, local: boolean): void {
    const alive = p.state !== 'dead', st = p.stats, tier = p.loadout.lamp ? itemById(p.loadout.lamp.id)?.tier ?? 1 : 0, col = i % 2 ? mix(FLAME[1], 0xffe0b0, 0.45) : mix(0xffb45a, 0xffe4b8, tier * 0.09), f = 1 + 0.035 * noise1(env.t * 11, i) + 0.02 * noise1(env.t * 27, i + 9) + (rig.low < 0.7 ? 0.12 * noise1(env.t * 14, 3) : 0), R = (st?.lampR ?? 90) * f, P = (st?.lampPow ?? 1) * f * (0.35 + 0.65 * rig.low); if (rig.low < 0.02) return; const { x, y } = rig.lamp;
    this.r.light({ x, y, r: R * 1.35, color: col, i: 1.15 * P, shadow: true, z: 16 }); if (alive) this.r.light({ x, y, r: R * 1.9, color: col, i: 0.6 * P, shadow: local, cone: 0.62, ang: rig.aim, z: 20 }); if (rig.weapon.glow > 0.3 && alive) this.r.light({ x: rig.muzzle.x, y: rig.muzzle.y, r: 34 + 40 * rig.weapon.glow, color: rig.weapon.accent, i: 0.5 * rig.weapon.glow, shadow: false });
  }
}
function torch(e: Env, x: number, y: number, c: number, i: number): void {
  const b = e.b, t = e.t + i * 3.3; b.capsule(x, y + 7, 0.8, x, y + 2.4, 1.1, { color: 0x4a3024, layer: 2 }); b.box(x, y + 2, 4.2, 1.6, 0, 0.6, { color: 0x7d5a26, layer: 2, metal: 0.7 }); for (let k = 2; k >= 0; k--) { const u = k / 2, s = noise1(t * 7 + k, i) * 1.3 * u; b.capsule(x + s * 0.3, y + 0.6, 1.7 - u * 0.5, x + s, y - 1.8 - u * 3.4, 0.9 - u * 0.65, { color: mix(mix(c, 0xfff0c0, 0.55), c, u), layer: 2, glow: 1.5 }); } if (Math.random() < e.dt * 2.2) e.parts.spawn(K.EMBER, x, y - 4, 0, -18, 1.2, 0.5, c);
}
interface Tele { x: number; y: number; r: number; t: number; T: number; ang?: number; len?: number }
/** closing ring / filling lane: the shape is the danger zone, the fill is the clock */
function telegraph(e: Env, z: Tele, a: number): void {
  const u = clamp01(1 - (z.t - a) / Math.max(1, z.T)), hot = u > 0.75, c = mix(0xffa040, WARN, u), k = hot ? 0.65 + 0.35 * Math.sin(e.t * 60) : 0.5 + 0.2 * u, b = e.b;
  if (z.ang !== undefined && z.len) { const ca = Math.cos(z.ang), sa = Math.sin(z.ang), x1 = z.x + ca * z.len, y1 = z.y + sa * z.len; for (const s of [-1, 1]) { const ox = -sa * z.r * s, oy = ca * z.r * s; b.line(z.x + ox, z.y + oy, x1 + ox, y1 + oy, 0.8, c, k * 0.8); } b.line(z.x, z.y, z.x + ca * z.len * u, z.y + sa * z.len * u, z.r * 1.7, c, 0.16 + 0.1 * u); for (let d = 12 + (e.t * 60) % 24; d < z.len; d += 24) { const px = z.x + ca * d, py = z.y + sa * d; for (const s of [-1, 1]) b.line(px - ca * 4 - sa * 4 * s, py - sa * 4 + ca * 4 * s, px, py, 1, c, k); } return; }
  ring(e, z.x, z.y, z.r, 0.9, c, k, 0.25, e.t * 1.2); ring(e, z.x, z.y, z.r * (1 + 0.9 * (1 - u)), 0.6, c, k * 0.55); b.glow(z.x, z.y, z.r * 1.15, c, 0.1 + 0.16 * u);
}
const RANGE: Record<string, number> = { shop: 30, forge: 28, gate: 28, exit: 22, net: 22 };
function canUse(p: PropEnt, m: PlayerEnt): boolean { return Math.abs(p.x - m.x) < (RANGE[p.type] ?? 18) && Math.abs(p.y - m.y) < 32; }
export function levelBounds(rooms: { x: number; y: number; w: number; h: number }[]): CamRect | null {
  if (!rooms?.length) return null; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const r of rooms) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
  x0 = Math.max(0, x0 - 40); y0 = Math.max(0, y0 - 40); x1 = Math.min(WORLD_W, x1 + 40); y1 = Math.min(WORLD_H, y1 + 40); return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
