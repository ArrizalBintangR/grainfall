import { Btn } from '../core/types';
import type { PlayerEnt } from '../core/types';
import { Diff, h } from './dom';
import { glyph, itemIcon } from './icons';
export interface TouchOut { active: boolean; b: number; aimX: number; aimY: number }
export const isTouch = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
/** Left stick moves, right stick aims and attacks past 35% throw, buttons do the rest. Each control tracks its own pointer. */
export class TouchPad {
  readonly el: HTMLElement; private move = 0; private atk = 0; private btn = 0; private d = new Diff(); private tool: HTMLElement; private ctl: Record<string, HTMLElement> = {};
  constructor(private out: TouchOut, onPause: () => void) {
    const sync = (): void => { out.b = this.move | this.atk | this.btn; };
    const stick = (cls: string, f: (x: number, y: number) => void, lbl: string): HTMLElement => {
      const knob = h('i', null), pad = h('div', { class: 'stick ' + cls, 'aria-label': lbl }, knob); let id = -1;
      const at = (e: PointerEvent): void => { const r = pad.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } knob.style.transform = `translate(${x * R * 0.6}px,${y * R * 0.6}px)`; f(x, y); sync(); };
      const end = (e: PointerEvent): void => { if (e.pointerId !== id) return; id = -1; knob.style.transform = ''; f(0, 0); sync(); };
      pad.addEventListener('pointerdown', (e) => { if (id !== -1) return; id = e.pointerId; pad.setPointerCapture(id); e.preventDefault(); at(e); }); pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) at(e); });
      pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end); return pad;
    };
    const but = (k: string, bit: number, icon: string, lbl: string): HTMLElement => {
      const b = h('div', { class: 'tb ' + k, role: 'button', 'aria-label': lbl, html: icon }); const off = (): void => { this.btn &= ~bit; b.classList.remove('dn'); sync(); };
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); this.btn |= bit; b.classList.add('dn'); sync(); e.preventDefault(); }); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); this.ctl[k] = b; return b;
    };
    this.tool = but('tool', Btn.ALT, '', 'Tool');
    this.el = h('div', { class: 'touch hide' }, stick('ls', (x, y) => { this.move = (x < -0.3 ? Btn.LEFT : 0) | (x > 0.3 ? Btn.RIGHT : 0) | (y > 0.65 ? Btn.DOWN : 0) | (y < -0.65 ? Btn.UP : 0); }, 'Move'),
      stick('rs', (x, y) => { const on = Math.hypot(x, y) > 0.35; this.atk = on ? Btn.ATTACK : 0; out.aimX = on ? x : 0; out.aimY = on ? y : 0; }, 'Aim and attack'),
      but('jump', Btn.JUMP, glyph('jump'), 'Jump'), but('dash', Btn.DASH, glyph('dash'), 'Dash'), this.tool, but('rew', Btn.REWIND, glyph('time'), 'Rewind'), but('flask', Btn.FLASK, glyph('flask'), 'Flask'), but('use', Btn.INTERACT, glyph('hand'), 'Interact'),
      h('button', { class: 'tb pause', 'aria-label': 'Pause', onclick: onPause, html: '<svg viewBox="-20 -20 40 40"><path d="M-6 -9V9M6 -9V9" stroke="currentColor" stroke-width="5" stroke-linecap="round"/></svg>' }));
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  show(on: boolean): void { this.d.cls(this.el, 'hide', !on); this.out.active = on; if (!on) { this.move = this.atk = this.btn = 0; this.out.b = 0; this.out.aimX = this.out.aimY = 0; } }
  update(p: PlayerEnt | undefined, prompt: boolean, dying: boolean): void {
    const id = p?.loadout.tool?.id ?? ''; this.d.cls(this.tool, 'hide', !id); if (id && this.tool.dataset.id !== id) { this.tool.dataset.id = id; this.tool.innerHTML = itemIcon(id); }
    this.d.cls(this.ctl.use, 'hide', !prompt); this.d.cls(this.ctl.flask, 'dim', !p?.flasks); this.d.cls(this.ctl.rew, 'hot', dying); this.d.cls(this.tool, 'dim', (p?.toolCd ?? 0) > 8);
  }
}
