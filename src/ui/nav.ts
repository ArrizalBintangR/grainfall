/** Arrow-key and gamepad focus movement: picks the nearest focusable in the pressed direction. */
const SEL = 'button,input,textarea,select,[tabindex="0"]';
export type Dir = 'left' | 'right' | 'up' | 'down';
const visible = (e: HTMLElement): boolean => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !(e as HTMLButtonElement).disabled; };
export function moveFocus(root: HTMLElement, dir: Dir): void {
  const all = [...root.querySelectorAll<HTMLElement>(SEL)].filter(visible); if (!all.length) return;
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !root.contains(cur)) { all[0].focus(); return; }
  const a = cur.getBoundingClientRect(), horiz = dir === 'left' || dir === 'right', sg = dir === 'right' || dir === 'down' ? 1 : -1;
  let best: HTMLElement | null = null, score = Infinity;
  for (const e of all) {
    if (e === cur) continue; const b = e.getBoundingClientRect();
    const main = horiz ? (sg > 0 ? b.left - a.right : a.left - b.right) : (sg > 0 ? b.top - a.bottom : a.top - b.bottom);
    if (main < -4) continue;
    const gap = horiz ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
    const centre = horiz ? Math.abs(a.top + a.height / 2 - b.top - b.height / 2) : Math.abs(a.left + a.width / 2 - b.left - b.width / 2);
    const s = Math.max(0, main) + gap * 3 + centre * 0.35; if (s < score) { score = s; best = e; }
  }
  if (best) { best.focus({ preventScroll: true }); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}
/** Polls the first standard gamepad while a screen is open. Buttons held on open are ignored until released. */
export class PadNav {
  private held = new Set<string>(); private rep = 0; private primed = false;
  reset(): void { this.primed = false; }
  poll(now: number, on: { move(d: Dir): void; ok(): void; back(): void }): void {
    const g = typeof navigator !== 'undefined' && navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p?.connected && p.mapping === 'standard') : null;
    if (!g) return;
    const b = (i: number): boolean => !!g.buttons[i]?.pressed, st: Record<string, boolean> = {
      left: b(14) || g.axes[0] < -0.6, right: b(15) || g.axes[0] > 0.6, up: b(12) || g.axes[1] < -0.6, down: b(13) || g.axes[1] > 0.6, ok: b(0), back: b(1) };
    for (const k in st) {
      const was = this.held.has(k);
      if (!st[k]) { this.held.delete(k); continue; }
      this.held.add(k); if (!this.primed) continue;
      if (k === 'ok' || k === 'back') { if (!was) on[k](); }
      else if (!was) { on.move(k as Dir); this.rep = now + 340; } else if (now > this.rep) { on.move(k as Dir); this.rep = now + 110; }
    }
    this.primed = true;
  }
}
