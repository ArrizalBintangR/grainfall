import { FLOORS, NAV, NAV_H, NAV_W, SANDFALL_TICKS } from '../core/constants';
import { controls, keyLabel } from './controls';
import { IS_LIQUID, IS_SOLID } from '../core/materials';
import { Btn, type PlayerEnt } from '../core/types';
import { blessingById } from '../data/blessings';
import { ENEMIES } from '../data/enemies';
import { itemById } from '../data/items';
import { MAX_LEVEL, xpForNext } from '../data/progression';
import { BossNarrator, FLOOR_LINES } from '../data/story';
import type { World } from '../sim/world';
import type { NetStatus } from './ctx';
import { Diff, fmt, h, hex } from './dom';
import { glyph, GRAIN, itemIcon } from './icons';
import { isTouch } from './touch';

export interface HudInfo { fps: number; simMs: number; prompt: string | null; net: NetStatus; debug: string[] }
export const dying = (w: World | null, i: number): boolean => { const p = w?.s.players[i]; return !!p && p.hp <= 0 && w!.s.phase === 'play' && p.chrono > 1; };
const GAUGE = `<svg viewBox="-22 -31 44 62" aria-hidden="true"><defs><clipPath id="hgT"><path d="M-14 -22C-14 -9 -2 -5 0 0C2 -5 14 -9 14 -22Z"/></clipPath><clipPath id="hgB"><path d="M-14 22C-14 9 -2 5 0 0C2 5 14 9 14 22Z"/></clipPath></defs>
<path d="M-15 -23C-15 -9 -3 -5 -3 0S-15 9 -15 23H15C15 9 3 5 3 0S15 -9 15 -23Z" fill="#0d1a24" opacity=".85"/><g clip-path="url(#hgT)"><rect class="st" x="-16" y="-22" width="32" height="22"/></g><g clip-path="url(#hgB)"><rect class="sb" x="-16" y="0" width="32" height="22"/></g><path class="sj" d="M0 -2V21"/>
<path d="M-15 -23C-15 -9 -3 -5 -3 0S-15 9 -15 23M15 -23C15 -9 3 -5 3 0S15 9 15 23" fill="none" stroke="#d9fff8" stroke-width="1.3" opacity=".7"/><path d="M-18 -29H18V-23H-18ZM-18 23H18V29H-18Z" fill="#c9a25a"/><path d="M-18 -29H18V-27H-18ZM-18 23H18V25H-18Z" fill="#ffe6b0"/><path d="M-17 -23V23M17 -23V23" stroke="#8a6a34" stroke-width="2"/></svg>`;
interface Hint { id: string; keys: string; touch: string; text: string; when(p: PlayerEnt, w: World): boolean; done(p: PlayerEnt, w: World): boolean }
const HINTS: Hint[] = [
  { id: 'move', keys: 'A D', touch: 'Left stick', text: 'Move', when: () => true, done: (p) => Math.abs(p.vx) > 0.6 },
  { id: 'jump', keys: 'Space', touch: 'Jump', text: 'Jump. Hold for a higher jump', when: () => true, done: (p) => p.state === 'jump' },
  { id: 'atk', keys: 'Left mouse', touch: 'Right stick', text: 'Attack where you aim', when: () => true, done: (p) => !!(p.prevB & Btn.ATTACK) },
  { id: 'dash', keys: 'Shift', touch: 'Dash', text: 'Dash through danger', when: (_p, w) => w.s.mode === 'run', done: (p) => p.state === 'dash' },
  { id: 'rew', keys: 'R', touch: 'Rewind', text: 'Hold to rewind time', when: (p, w) => w.s.mode === 'run' && p.hp < p.stats.maxHp && p.chrono > 30, done: (p, w) => p.state === 'rewind' || w.s.rewinding > 0 },
  { id: 'tool', keys: 'Right mouse', touch: 'Tool', text: 'Use your tool', when: (p) => !!p.loadout.tool, done: (p) => !!(p.prevB & Btn.ALT) },
  { id: 'flask', keys: 'E', touch: 'Flask', text: 'Drink a flask to heal', when: (p) => p.hp > 0 && p.hp < p.stats.maxHp * 0.5 && p.flasks > 0, done: (p) => !!(p.prevB & Btn.FLASK) },
  { id: 'exit', keys: 'F', touch: 'Hand', text: 'The exit is open. Go through it', when: (_p, w) => w.s.mode === 'run' && w.s.exitOpen, done: (_p, w) => w.s.phase !== 'play' },
];
const HK = 'grainfall.hints';
export class Hud {
  readonly el: HTMLElement; private d = new Diff(); private q: Record<string, HTMLElement> = {}; private gauge: Record<string, SVGElement> = {};
  private grains = -1; private bless = ''; private kit = ''; private info: unknown = null; private cardT = 0; private last = 0; private map: HTMLCanvasElement; private mc: CanvasRenderingContext2D; private fog = new Uint8Array(NAV_W * NAV_H); private frame = 0; private hpLag = 1; private img: ImageData;
  private seen: Set<string>; private hint: Hint | null = null; private hintT = 0; private hintGap = 0; private touch = isTouch(); private pl = ''; private stuck = 0; private tale = new BossNarrator(); private sayT = 0;
  constructor() {
    const q = this.q, e = (k: string, tag: 'div' | 'span' | 'b' = 'div', cls = k, ...c: (Node | string)[]): HTMLElement => (q[k] = h(tag, { class: cls }, ...c));
    const gauge = h('div', { class: 'gauge', html: GAUGE }); for (const k of ['st', 'sb', 'sj']) this.gauge[k] = gauge.querySelector('.' + k)!;
    this.map = h('canvas', { width: NAV_W, height: NAV_H }); this.mc = this.map.getContext('2d')!; this.img = this.mc.createImageData(NAV_W, NAV_H);
    q.gauge = gauge;
    this.el = h('div', { class: 'hud hide' },
      h('div', { class: 'tl' }, gauge, h('div', { class: 'vit' }, h('div', { class: 'hpb', role: 'img', 'aria-label': 'Health' }, e('hpl', 'span'), e('hpf', 'span'), e('hpt', 'b')), h('div', { class: 'xpl' }, e('lv', 'b'), e('xpb', 'div', 'xpb')), h('div', { class: 'pips' }, e('dash', 'span'), e('flask', 'span')), e('bless'), e('partner', 'div', 'partner hide'))),
      e('top', 'div', 'top', e('boss', 'div', 'boss hide', e('bn', 'b'), h('div', { class: 'bbar' }, e('bf', 'span'))), e('timer', 'div', 'timer hide'), h('div', { role: 'status', 'aria-live': 'polite' }, e('say', 'div', 'say hide'))),
      h('div', { class: 'tr' }, e('purse', 'div', 'purse', h('span', { html: GRAIN }), e('gn', 'b')), e('mapw', 'div', 'map hide', this.map, e('fl', 'span', 'fl'))),
      e('kit'), e('card', 'div', 'fcard hide', e('cn', 'span'), e('ct', 'b'), e('cl', 'div', 'cl')), e('low', 'div', 'low'),
      e('chance', 'div', 'chance hide', h('b', null, this.touch ? 'Hold rewind' : 'Hold R'), h('span', null, 'Undo your death')),
      e('hint', 'div', 'hintb hide'), e('prompt', 'div', 'prompt hide'), e('dbg', 'div', 'dbg hide'));
    let s: string[] = []; try { s = JSON.parse(localStorage.getItem(HK) ?? '[]'); } catch { /* ignore */ } this.seen = new Set(Array.isArray(s) ? s : []);
  }
  private svg(k: string, a: string, v: number): void { this.d.attr(this.gauge[k], a, v.toFixed(1)); }
  update(w: World | null, idx: number, x: HudInfo, visible: boolean, showDebug: boolean, bank: number): void {
    const d = this.d, q = this.q, now = performance.now(), dt = Math.min(100, now - this.last); this.last = now;
    const p = w?.s.players[idx]; d.cls(this.el, 'hide', !visible || !p); if (!w || !p || !visible) return;
    const s = w.s, run = s.mode === 'run', st = p.stats; this.frame++;
    // vitals
    const hp = Math.max(0, p.hp), k = Math.min(1, hp / st.maxHp); this.hpLag = k > this.hpLag ? k : Math.max(k, this.hpLag - dt * 0.0006);
    d.css(q.hpf, '--p', (k * 100).toFixed(1) + '%'); d.css(q.hpl, '--p', (this.hpLag * 100).toFixed(1) + '%'); d.text(q.hpt, `${Math.ceil(hp)} / ${st.maxHp}`); d.cls(q.low, 'on', run && k < 0.3 && s.phase === 'play'); d.cls(this.el, 'hurt', k < 0.3);
    const c = Math.max(0, Math.min(1, p.chrono / st.chronoMax)), rew = p.state === 'rewind' || s.rewinding === idx + 1;
    this.svg('st', 'y', -c * 22); this.svg('sb', 'y', c * 22); d.cls(q.gauge, 'rew', rew); d.cls(q.gauge, 'empty', c < 0.12);
    d.text(q.lv, 'Level ' + p.level); d.css(q.xpb, '--p', (p.level >= MAX_LEVEL ? 100 : Math.min(100, (p.xp / xpForNext(p.level)) * 100)).toFixed(1) + '%');
    const dk = `${st.dashes},${p.dashes}`; if (q.dash.dataset.v !== dk) { q.dash.dataset.v = dk; q.dash.replaceChildren(...Array.from({ length: st.dashes }, (_, i) => h('i', { class: i < p.dashes ? 'on' : '' }))); }
    const fk = `${st.flaskMax},${p.flasks}`; if (q.flask.dataset.v !== fk) { q.flask.dataset.v = fk; q.flask.innerHTML = Array.from({ length: Math.max(st.flaskMax, p.flasks) }, (_, i) => `<i class="${i < p.flasks ? 'on' : ''}">${glyph('flask', 4)}</i>`).join(''); }
    const bk = p.blessings.join(); if (bk !== this.bless) { this.bless = bk; const m = new Map<string, number>(); for (const b of p.blessings) m.set(b, (m.get(b) ?? 0) + 1);
      q.bless.replaceChildren(...[...m].map(([id, n]) => { const b = blessingById(id); return h('span', { class: 'bl', style: `--c:${hex(b?.color ?? 0xffffff)}`, title: b?.name, html: glyph(b?.icon ?? 'grain') + (n > 1 ? `<i>${n}</i>` : '') }); })); }
    // purse roll-up
    const gr = run ? p.grains : bank; // the hub shows the bank, a dive shows its own haul
    if (this.grains < 0 || gr < this.grains) this.grains = gr; else if (this.grains < gr) this.grains = Math.min(gr, this.grains + Math.max(0.5, (gr - this.grains) * dt * 0.008));
    d.text(q.gn, fmt(this.grains)); d.cls(q.purse, 'up', this.grains < gr - 1);
    // weapon & tool
    const wid = p.loadout.weapon?.id ?? '', tid = p.loadout.tool?.id ?? '', kk = wid + '|' + tid + controls.trackpad;
    if (kk !== this.kit) { this.kit = kk; q.kit.replaceChildren(...[[wid, 'Left mouse'], [tid, 'Right mouse']].map(([id, k0]) => [id, keyLabel(k0)]).map(([id, key]) => { const it = itemById(id); return h('div', { class: 'ks' + (it ? '' : ' none'), style: `--c:${hex(it?.color ?? 0x665c70)}` }, h('span', { class: 'ic', html: it ? itemIcon(it.icon) : '' }), h('span', { class: 'cd' }), h('small', null, key)); })); }
    [[wid, p.atkCd], [tid, p.toolCd]].forEach(([id, cd], i) => { const sp = itemById(id as string)?.weapon, full = sp ? sp.cooldown / st.fireRate : 1; d.css(q.kit.children[i] as HTMLElement, '--cd', full < 25 ? '0%' : Math.min(100, Math.max(0, ((cd as number) / full) * 100)).toFixed(0) + '%'); });
    // floor card
    if (s.info !== this.info) { const first = this.info === null; this.info = s.info; this.fog.fill(0); this.hpLag = k; if (run) { d.text(q.cn, s.loop ? `Floor ${s.floor} of ${FLOORS}, loop ${s.loop}` : `Floor ${s.floor} of ${FLOORS}`); d.text(q.ct, s.info.name); d.text(q.cl, FLOOR_LINES[s.floor] ?? ''); this.cardT = 4400; } else if (first) this.cardT = 0; }
    this.cardT = Math.max(0, this.cardT - dt); d.cls(q.card, 'hide', this.cardT <= 0 || !run || s.phase !== 'play' || p.hp <= 0); d.cls(q.card, 'out', this.cardT < 600);
    // sandfall
    const left = SANDFALL_TICKS - s.floorTick, sec = Math.max(0, Math.ceil(left / 60)); const boss = run ? s.enemies.find((e) => e.boss && e.hp > 0 && (e.alert > 0.1 || e.hp < e.maxHp)) : undefined;
    d.cls(q.timer, 'hide', !run || s.phase !== 'play'); d.text(q.timer, left > 0 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : 'The sand is falling. Find the exit'); d.cls(q.timer, 'warn', sec <= 30 && left > 0); d.cls(q.timer, 'fall', left <= 0);
    d.cls(q.boss, 'hide', !boss); if (boss) { d.text(q.bn, ENEMIES[boss.type]?.name ?? 'Boss'); d.css(q.bf, '--p', ((boss.hp / boss.maxHp) * 100).toFixed(1) + '%'); }
    // boss story lines, long enough to read while fighting
    const line = run ? this.tale.next(s) : null; if (line) { d.text(q.say, line); this.sayT = 2400 + line.length * 50; this.cardT = Math.min(this.cardT, 500); } this.sayT = run ? Math.max(0, this.sayT - dt) : 0; d.cls(q.say, 'hide', this.sayT <= 0); d.cls(q.say, 'out', this.sayT < 500);
    // map
    d.cls(q.mapw, 'hide', !run); if (run) { d.text(q.fl, `Floor ${s.floor}`); if (this.frame % 12 === 0) this.drawMap(w, p); }
    // co-op partner
    const o = s.players.length > 1 ? s.players[idx ? 0 : 1] : null; d.cls(q.partner, 'hide', !o); if (o) { const t = `Partner ${Math.max(0, Math.ceil(o.hp))} / ${o.stats.maxHp}${x.net.mode === 'connected' || x.net.mode === 'lab' ? `, ${Math.round(x.net.ping)} ms` : x.net.mode === 'desync' ? ', resynchronising' : ''}`; if (t !== this.pl) { this.pl = t; q.partner.textContent = t; } d.css(q.partner, '--p', Math.max(0, (o.hp / o.stats.maxHp) * 100).toFixed(0) + '%'); }
    const last = dying(w, idx); d.cls(q.chance, 'hide', !last || rew);
    d.cls(q.prompt, 'hide', !x.prompt || last); if (x.prompt && q.prompt.dataset.v !== x.prompt) { q.prompt.dataset.v = x.prompt; q.prompt.replaceChildren(this.touch ? h('kbd', { html: glyph('hand') }) : h('kbd', null, 'F'), h('span', null, x.prompt)); }
    this.hints(p, w, dt, last || this.cardT > 0 || !!x.prompt);
    d.cls(q.dbg, 'hide', !showDebug); if (showDebug && this.frame % 10 === 0) d.text(q.dbg, [`${Math.round(x.fps)} fps, sim ${x.simMs.toFixed(2)} ms`, ...(x.net.mode === 'off' ? [] : [`net ${x.net.mode} ping ${Math.round(x.net.ping)} delay ${x.net.delay} rollbacks ${x.net.rollbacks} max ${x.net.maxDepth} ahead ${x.net.ahead}`]), ...x.debug].join('\n'));
  }
  private hints(p: PlayerEnt, w: World, dt: number, busy: boolean): void {
    if (this.hint) { this.hintT += dt; if (this.hint.done(p, w)) this.stuck += dt; if (this.stuck > 0 && this.hintT > 700) { this.seen.add(this.hint.id); try { localStorage.setItem(HK, JSON.stringify([...this.seen])); } catch { /* ignore */ } this.hint = null; this.hintGap = 500; } else if (this.hintT > 14000 || !this.hint.when(p, w)) { this.hint = null; this.hintGap = 9000; } }
    else if ((this.hintGap -= dt) <= 0 && this.seen.size < HINTS.length) { this.stuck = 0; const n = HINTS.find((h0) => !this.seen.has(h0.id) && h0.when(p, w)); if (n) { this.hint = n; this.hintT = 0; this.q.hint.replaceChildren(h('kbd', null, this.touch ? n.touch : keyLabel(n.keys)), h('span', null, n.id === 'atk' && controls.trackpad && !this.touch ? 'Attack. Aims at the nearest enemy, hold S to aim down' : n.text)); } else this.hintGap = 400; }
    this.d.cls(this.q.hint, 'hide', !this.hint || busy);
  }
  private drawMap(w: World, p: PlayerEnt): void {
    const cx = Math.floor(p.x / NAV), cy = Math.floor(p.y / NAV), R = 13, f = this.fog, g = w.grid, D = this.img.data;
    for (const o of w.s.players) { const ox = Math.floor(o.x / NAV), oy = Math.floor(o.y / NAV); for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const X = ox + x, Y = oy + y; if (X >= 0 && Y >= 0 && X < NAV_W && Y < NAV_H && x * x + y * y * 1.7 < R * R) f[Y * NAV_W + X] = 1; } }
    for (let y = 0; y < NAV_H; y++) for (let x = 0; x < NAV_W; x++) { const i = y * NAV_W + x, k = i * 4; if (!f[i]) { D[k + 3] = 0; continue; } const m = g.get(x * NAV + 4, y * NAV + 4), solid = IS_SOLID[m], liq = IS_LIQUID[m]; const c = solid ? 0x2a2338 : liq ? (m === 6 ? 0xff6a1f : 0x3d7f9c) : 0xa08a62; D[k] = c >> 16; D[k + 1] = (c >> 8) & 255; D[k + 2] = c & 255; D[k + 3] = solid ? 150 : 235; }
    const c = this.mc; c.putImageData(this.img, 0, 0); const dot = (x: number, y: number, col: string, r: number): void => { c.fillStyle = '#120e1c'; c.fillRect(x - r - 1, y - r - 1, r * 2 + 3, r * 2 + 3); c.fillStyle = col; c.fillRect(x - r, y - r, r * 2 + 1, r * 2 + 1); };
    const ex = w.s.info.exit; if (ex) { const X = Math.floor(ex.x / NAV), Y = Math.floor(ex.y / NAV); if (w.s.exitOpen || f[Math.min(NAV_H - 1, Math.max(0, Y)) * NAV_W + Math.min(NAV_W - 1, Math.max(0, X))]) dot(X, Y, w.s.exitOpen ? '#59f0d8' : '#8a7f9c', 2); }
    for (const o of w.s.players) if (o !== p) dot(Math.floor(o.x / NAV), Math.floor(o.y / NAV), '#f0e2c4', 1);
    dot(cx, cy, '#ffb45a', 1);
  }
}
