import './ui.css';
import type { World } from '../sim/world';
import type { Ctx, NetStatus, RunSummary, Screen, ScreenView, UIHooks } from './ctx';
import { h } from './dom';
import { dying, Hud, type HudInfo } from './hud';
import { codexScreen, helpScreen, netScreen, pauseScreen, prologueScreen, settingsScreen, titleScreen, unsupportedScreen } from './menus';
import { type Dir, moveFocus, PadNav } from './nav';
import { rewardScreen, summaryScreen } from './run';
import { forgeScreen, shopScreen } from './shop';
import { isTouch, TouchPad } from './touch';
export type { NetStatus, RunSummary, Screen, UIHooks } from './ctx';

const ARROWS: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
/** DOM overlay. While a screen is open it consumes Escape, arrows, Enter and gamepad input for itself;
 *  with screen 'none' it lets everything through to the canvas. */
export class UI {
  screen: Screen = 'none';
  touch = { active: false, b: 0, aimX: 0, aimY: 0 };
  private view: ScreenView | null = null; private stack: { s: Screen; d: unknown }[] = []; private data: unknown;
  private layer = h('div', { class: 'layer' }); private toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); private hud = new Hud(); private pad: TouchPad; private nav = new PadNav();
  private world: World | null = null; private idx = 0; private hasTouch = isTouch(); private net: NetStatus; private ctx: Ctx;
  constructor(private root: HTMLElement, private hooks: UIHooks) {
    this.net = hooks.net.status();
    // same path as the Escape key, so the app decides whether the simulation stops
    this.pad = new TouchPad(this.touch, () => dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })));
    this.ctx = { hooks, go: (s, d) => this.open(s, d, true), prev: () => this.prev(), close: () => { this.show('none'); hooks.resume(); }, toast: (m, c) => this.toast(m, c), world: () => ({ w: this.world, idx: this.idx }) };
    root.replaceChildren(this.hud.el, this.pad.el, this.layer, h('div', { class: 'rotate' }, h('p', null, 'Turn your device sideways to play.')), this.toasts);
    addEventListener('keydown', this.onKey, true);
    addEventListener('touchstart', () => { this.hasTouch = true; }, { once: true, passive: true });
    const poll = (t: number): void => { requestAnimationFrame(poll); if (!this.view) return; this.nav.poll(t, { move: (d) => this.move(d), ok: () => (document.activeElement as HTMLElement | null)?.click(), back: () => this.view?.back?.() }); };
    requestAnimationFrame(poll);
  }
  /** Opens a screen from outside; forgets where the player came from. */
  show(s: Screen, data?: unknown): void { this.stack = []; this.open(s, data, false); }
  private open(s: Screen, data: unknown, push: boolean): void {
    // the stall and forge are siblings: switching between them does not nest
    if (push && this.screen !== 'none' && !(this.screen === 'shop' || this.screen === 'forge' || this.screen === 'summary' || this.screen === 'prologue' || s === 'title')) this.stack.push({ s: this.screen, d: this.data });
    if (s === 'title') this.stack = [];
    this.view?.dispose?.(); this.view = null; this.screen = s; this.data = data; this.nav.reset(); this.layer.replaceChildren();
    if (s === 'none') { (document.activeElement as HTMLElement | null)?.blur?.(); return; }
    const c = this.ctx;
    const v = s === 'title' ? titleScreen(c) : s === 'shop' ? shopScreen(c, data as never) : s === 'forge' ? forgeScreen(c) : s === 'reward' ? rewardScreen(c) : s === 'summary' ? summaryScreen(c, data as RunSummary)
      : s === 'prologue' ? prologueScreen(c) : s === 'pause' ? pauseScreen(c) : s === 'settings' ? settingsScreen(c) : s === 'net' ? netScreen(c) : s === 'codex' ? codexScreen(c) : s === 'help' ? helpScreen(c) : unsupportedScreen();
    this.view = v; this.layer.append(v.el); this.focusFirst(); if (s !== 'title') this.hooks.sfx('open');
  }
  private focusFirst(): void { const v = this.view; if (!v) return; const f = v.focus; ((f && v.el.querySelector<HTMLElement>(`[data-k="${f}"]`)) || v.el.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true }); }
  private prev(): void { const p = this.stack.pop(); this.hooks.sfx('close'); if (p) this.open(p.s, p.d, false); else this.ctx.close(); }
  private move(d: Dir): void { const a = document.activeElement; if (a instanceof HTMLInputElement && a.type === 'range' && (d === 'left' || d === 'right')) { d === 'left' ? a.stepDown() : a.stepUp(); a.dispatchEvent(new Event('input')); return; } moveFocus(this.layer, d); this.hooks.sfx('hover'); }
  private onKey = (e: KeyboardEvent): void => {
    const v = this.view; if (!v || this.screen === 'none') return;
    if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) v.back?.(); return; }
    const t = e.target, typing = t instanceof HTMLTextAreaElement; if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (v.key && !e.repeat && v.key(e)) { e.preventDefault(); e.stopPropagation(); return; }
    const d = ARROWS[e.code]; if (d) { if (t instanceof HTMLInputElement && (d === 'left' || d === 'right')) return; e.preventDefault(); moveFocus(this.layer, d); }
  };
  updateHud(world: World | null, localIdx: number, x: HudInfo): void {
    this.world = world; this.idx = localIdx; this.net = x.net;
    const s = this.screen, vis = s === 'none' || s === 'pause' || s === 'reward' || s === 'net', play = s === 'none' && !!world;
    const sv = this.hooks.save(); this.hud.update(world, localIdx, x, vis, sv.settings.showDebug, sv.grains); this.root.classList.toggle('t', this.hasTouch);
    if (this.hasTouch) { this.pad.show(play); if (play) this.pad.update(world!.s.players[localIdx], !!x.prompt, dying(world, localIdx)); }
    this.view?.update?.(world, localIdx, x.net);
  }
  toast(msg: string, color?: string): void {
    const t = h('div', { class: 'toast', style: color ? `--c:${color}` : '' }, msg); this.toasts.append(t); while (this.toasts.children.length > 3) this.toasts.firstChild!.remove();
    setTimeout(() => t.classList.add('out'), 2200); setTimeout(() => t.remove(), 2600);
  }
}
