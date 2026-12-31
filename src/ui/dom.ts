export type Child = Node | string | null | undefined | false | Child[];
type Props = Record<string, unknown>;
/** Tiny hyperscript. `html` sets innerHTML (static, code-generated strings only), `on*` adds listeners. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const sel = tag.split('.'), el = document.createElement(sel[0]) as HTMLElementTagNameMap[K];
  for (const k in props) {
    const v = props[k];
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'html') el.innerHTML = v as string;
    else if (k === 'class') el.className = v as string;
    else if (k === 'value') (el as unknown as HTMLInputElement).value = v as string;
    else if (k === 'checked') (el as unknown as HTMLInputElement).checked = !!v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, kids);
  return el;
}
function append(el: Element, kids: Child[]): void {
  for (const c of kids) { if (Array.isArray(c)) append(el, c); else if (c !== null && c !== undefined && c !== false) el.append(c); }
}
/** Writes to the DOM only when the value differs from the last write. */
export class Diff {
  private last = new Map<string, string>();
  private key(el: Element, k: string): string { let i = ids.get(el); if (!i) ids.set(el, (i = ++nextId)); return i + k; }
  private changed(el: Element, k: string, v: string): boolean { const q = this.key(el, k); if (this.last.get(q) === v) return false; this.last.set(q, v); return true; }
  text(el: Element, v: string): void { if (this.changed(el, 't', v)) el.textContent = v; }
  css(el: HTMLElement | SVGElement, prop: string, v: string): void { if (this.changed(el, 'c' + prop, v)) el.style.setProperty(prop, v); }
  cls(el: Element, name: string, on: boolean): void { if (this.changed(el, 'l' + name, on ? '1' : '0')) el.classList.toggle(name, on); }
  attr(el: Element, name: string, v: string): void { if (this.changed(el, 'a' + name, v)) el.setAttribute(name, v); }
}
const ids = new WeakMap<Element, number>(); let nextId = 0;
export const hex = (c: number): string => '#' + c.toString(16).padStart(6, '0');
export const fmt = (n: number): string => Math.round(n).toLocaleString('en-US');
/** 1–3 significant decimals only when they matter */
export const num = (n: number): string => { const a = Math.abs(n); return a >= 100 || Number.isInteger(n) ? fmt(n) : a >= 10 ? n.toFixed(1).replace(/\.0$/, '') : n.toFixed(2).replace(/0$/, '').replace(/\.0$/, ''); };
export const reduced = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
