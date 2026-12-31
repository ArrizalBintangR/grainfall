import { Btn, type PInput } from '../core/types';
import { TAU } from '../core/dmath';
/** Keyboard + mouse + gamepad + touch → one quantised PInput per tick. */
const KEYS: Record<string, number> = {
  KeyA: Btn.LEFT, ArrowLeft: Btn.LEFT, KeyD: Btn.RIGHT, ArrowRight: Btn.RIGHT,
  KeyW: Btn.JUMP | Btn.UP, ArrowUp: Btn.JUMP | Btn.UP, Space: Btn.JUMP, KeyS: Btn.DOWN, ArrowDown: Btn.DOWN,
  ShiftLeft: Btn.DASH, ShiftRight: Btn.DASH, KeyR: Btn.REWIND, KeyQ: Btn.REWIND, KeyF: Btn.INTERACT, KeyE: Btn.FLASK,
  KeyJ: Btn.ATTACK, KeyK: Btn.ALT, KeyL: Btn.DASH, // no pointer needed
  Mouse0: Btn.ATTACK, Mouse2: Btn.ALT,
};
/** standard-mapping gamepad buttons */
const PAD: Record<number, number> = { 0: Btn.JUMP, 1: Btn.DASH, 2: Btn.ATTACK, 3: Btn.INTERACT, 4: Btn.REWIND, 5: Btn.DASH, 6: Btn.ALT, 7: Btn.ATTACK, 12: Btn.FLASK, 13: Btn.DOWN, 14: Btn.LEFT, 15: Btn.RIGHT };
const DEAD = 0.28;
interface Key { down: boolean; tapped: boolean; out: boolean }
export interface TouchState { active: boolean; b: number; aimX: number; aimY: number }
export const quantAim = (dx: number, dy: number): number => (Math.round((Math.atan2(dy, dx) / TAU) * 4096) + 4096) & 4095;

export class Input {
  private keys = new Map<string, Key>();
  mouseX = 0; mouseY = 0;
  private aim = 0;
  private device: 'mouse' | 'pad' | 'touch' = 'mouse';
  private padStart = false;
  /** trackpad mode: the pointer aims only for a moment after a deliberate glide or while clicking */
  trackpad = false;
  private glide = 0; private glideT = 0; private pointerT = 0; private ctrlClick = false;
  get assisted(): boolean { return this.trackpad && this.device === 'mouse' && this.pointerT <= 0; }
  onPause: () => void = () => {};
  onDebug: () => void = () => {};
  onGesture: () => void = () => {};
  constructor(private touch: () => TouchState | null = () => null) {}

  attach(canvas: HTMLCanvasElement): void {
    const typing = (e: Event): boolean => e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    window.addEventListener('keydown', (e) => {
      this.onGesture();
      if (typing(e)) return;
      if (e.code === 'Escape') { if (!e.repeat) this.onPause(); return; }
      if (e.code === 'F3' || e.code === 'Backquote') { e.preventDefault(); if (!e.repeat) this.onDebug(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return; // leave browser shortcuts alone
      if (!(e.code in KEYS)) return;
      // a focused button must still receive Space; the page must not scroll
      if (!(e.target instanceof HTMLButtonElement)) e.preventDefault();
      if (!e.repeat) this.press(e.code);
    });
    window.addEventListener('keyup', (e) => this.release(e.code));
    window.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') { this.moved(Math.hypot(e.clientX - this.mouseX, e.clientY - this.mouseY)); this.mouseX = e.clientX; this.mouseY = e.clientY; this.device = 'mouse'; } });
    canvas.addEventListener('pointerdown', (e) => { this.onGesture(); if (e.pointerType !== 'touch') { this.mouseX = e.clientX; this.mouseY = e.clientY; } });
    // mouse events, not pointer events: a second button press fires no pointerdown
    canvas.addEventListener('mousedown', (e) => { this.pointerT = 60; this.ctrlClick = e.button === 0 && e.ctrlKey; /* Mac: Control-click is a right click */ this.press('Mouse' + (this.ctrlClick ? 2 : e.button)); e.preventDefault(); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
    window.addEventListener('mouseup', (e) => { this.release('Mouse' + e.button); if (e.button === 0 && this.ctrlClick) { this.ctrlClick = false; this.release('Mouse2'); } });
    // two-finger swipes and pinches must not scroll, zoom or navigate away in the middle of a dive
    canvas.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
    window.addEventListener('gesturestart', (e) => e.preventDefault());
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
  }
  /** a resting finger jitters by a pixel or two: only a real glide takes over the aim */
  moved(px: number): void { this.glideT = 12; this.glide += px; if (this.glide > 14) this.pointerT = 90; }
  press(code: string): void {
    const k = this.keys.get(code);
    if (!k) this.keys.set(code, { down: true, tapped: true, out: false });
    else if (!k.down) { k.down = true; k.tapped = true; }
  }
  release(code: string): void { const k = this.keys.get(code); if (k) k.down = false; }
  clear(): void { this.keys.clear(); }

  /** Latched button mask. A tap shorter than a tick still yields one pressed tick, and a
   *  release+press between two ticks still yields a released tick so the sim sees the edge. */
  private buttons(): number {
    let b = 0;
    for (const [code, k] of this.keys) {
      if (k.out && k.tapped) k.out = false;
      else { k.out = k.down || k.tapped; k.tapped = false; }
      if (k.out) b |= code.startsWith('Pad') ? PAD[+code.slice(3)] ?? 0 : KEYS[code] ?? 0;
      else if (!k.down && !k.tapped) this.keys.delete(code);
    }
    return b;
  }

  /** poll once per tick, also while the UI is open (Start toggles pause) */
  private pad(): { b: number } {
    const list = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    let b = 0;
    for (const g of list) {
      if (!g || !g.connected || g.mapping !== 'standard') continue;
      for (const i in PAD) {
        const on = !!g.buttons[i]?.pressed, code = 'Pad' + i;
        if (on) { this.press(code); this.device = 'pad'; this.onGesture(); } else this.release(code);
      }
      const start = !!g.buttons[9]?.pressed;
      if (start && !this.padStart) this.onPause();
      this.padStart = start;
      const [lx = 0, ly = 0, rx = 0, ry = 0] = g.axes;
      if (lx < -DEAD) b |= Btn.LEFT; if (lx > DEAD) b |= Btn.RIGHT;
      if (ly < -0.6) b |= Btn.UP; if (ly > 0.6) b |= Btn.DOWN;
      if (Math.hypot(rx, ry) > DEAD) { this.device = 'pad'; this.aim = quantAim(rx, ry); }
      else if (Math.hypot(lx, ly) > DEAD) { this.device = 'pad'; this.aim = quantAim(lx, ly); }
      break;
    }
    return { b };
  }

  /** chest = player position in world units; toWorld maps CSS pixels to world units */
  sample(chest: { x: number; y: number } | null, toWorld: (x: number, y: number) => { x: number; y: number }, enabled: boolean): PInput {
    const pad = this.pad(), keys = this.buttons();
    if (this.pointerT > 0 && !this.keys.get('Mouse0')?.down && !this.keys.get('Mouse2')?.down) this.pointerT--;
    if (this.glideT > 0 && --this.glideT === 0) this.glide = 0;
    if (!enabled) { return { b: 0, a: this.aim, c: 0 }; }
    let b = keys | pad.b;
    const t = this.touch();
    if (t?.active) {
      this.device = 'touch'; b |= t.b & 0x7ff;
      if (t.aimX || t.aimY) this.aim = quantAim(t.aimX, t.aimY);
      else if (b & Btn.LEFT) this.aim = 2048; else if (b & Btn.RIGHT) this.aim = 0;
    } else if (this.device === 'mouse' && chest) {
      const m = toWorld(this.mouseX, this.mouseY), dx = m.x - chest.x, dy = m.y - chest.y;
      if (Number.isFinite(dx + dy) && (dx || dy)) this.aim = quantAim(dx, dy);
    }
    return { b, a: this.aim, c: 0 };
  }
}
