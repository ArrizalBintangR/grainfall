/**
 * Behaviour tree. Trees are immutable and shared; all running state lives in a plain record (`c.mem`, usually e.bb.bt)
 * so an entity can be snapshotted and rewound mid-behaviour.
 *   seq      children in order; remembers which one was running
 *   sel      reactive priority list: re-evaluated from the top each tick, a higher branch interrupts a lower one
 *   par      runs all children; succeeds when `need` of them succeeded, fails when that became impossible
 *   invert / cooldown / repeat   decorators
 */
export const FAIL = 0, OK = 1, RUN = 2;
export type BTStatus = 0 | 1 | 2;
export interface BTCtx { mem: Record<string, number>; tick: number; trace: string }
export interface BTNode<C extends BTCtx> { label: string; kids: BTNode<C>[]; id: string; path: string; run(c: C): BTStatus; stop?(c: C): void }

const mk = <C extends BTCtx>(label: string, kids: BTNode<C>[], run: (this: BTNode<C>, c: C) => BTStatus, stop?: (this: BTNode<C>, c: C) => void): BTNode<C> =>
  ({ label, kids, id: '', path: '', run, stop });
/** Aborts a node and everything below: forget its memory. */
export function halt<C extends BTCtx>(n: BTNode<C>, c: C): void {
  if (n.id in c.mem) { n.stop?.(c); delete c.mem[n.id]; }
  for (const k of n.kids) halt(k, c);
}
export const cond = <C extends BTCtx>(label: string, f: (c: C) => boolean): BTNode<C> => mk(label, [], (c) => (f(c) ? OK : FAIL));
/** Leaf. `f(c, t)`: t = ticks since this action started. `stop` is called if it gets interrupted. */
export const act = <C extends BTCtx>(label: string, f: (c: C, t: number) => BTStatus, stop?: (c: C) => void): BTNode<C> =>
  mk(label, [], function (c) {
    const t = c.mem[this.id] ?? 0, r = f(c, t);
    c.trace = this.path;
    if (r === RUN) c.mem[this.id] = t + 1; else delete c.mem[this.id];
    return r;
  }, stop);
export const seq = <C extends BTCtx>(label: string, ...kids: BTNode<C>[]): BTNode<C> => mk(label, kids, function (c) {
  for (let i = c.mem[this.id] ?? 0; i < kids.length; i++) {
    const r = kids[i].run(c);
    if (r === RUN) { c.mem[this.id] = i; return RUN; }
    if (r === FAIL) { delete c.mem[this.id]; return FAIL; }
  }
  delete c.mem[this.id]; return OK;
});
export const sel = <C extends BTCtx>(label: string, ...kids: BTNode<C>[]): BTNode<C> => mk(label, kids, function (c) {
  const was = c.mem[this.id] ?? -1;
  for (let i = 0; i < kids.length; i++) {
    const r = kids[i].run(c);
    if (r === FAIL) { if (i === was) delete c.mem[this.id]; continue; }
    if (was > i) halt(kids[was], c);
    if (r === RUN) c.mem[this.id] = i; else delete c.mem[this.id];
    return r;
  }
  delete c.mem[this.id]; return FAIL;
});
/** Finished children are remembered in a 2-bit-per-child mask until the whole node ends. */
export const par = <C extends BTCtx>(label: string, need: number, ...kids: BTNode<C>[]): BTNode<C> => mk(label, kids, function (c) {
  let m = c.mem[this.id] ?? 0, ok = 0, bad = 0;
  for (let i = 0; i < kids.length; i++) {
    let r = ((m >> (i * 2)) & 3) as number; // 0 = still going, 1 = ok, 2 = failed
    if (!r) { const s = kids[i].run(c); r = s === OK ? 1 : s === FAIL ? 2 : 0; m |= r << (i * 2); }
    if (r === 1) ok++; else if (r === 2) bad++;
  }
  const done = ok >= need ? OK : kids.length - bad < need ? FAIL : RUN;
  if (done === RUN) c.mem[this.id] = m; else { for (const k of kids) halt(k, c); delete c.mem[this.id]; }
  return done;
});
export const invert = <C extends BTCtx>(kid: BTNode<C>): BTNode<C> => mk('', [kid], (c) => { const r = kid.run(c); return r === RUN ? RUN : r === OK ? FAIL : OK; });
/** Fails while cooling down; the clock starts when the child finishes or is interrupted. Survives halts. */
export const cooldown = <C extends BTCtx>(ticks: number, kid: BTNode<C>): BTNode<C> => mk('', [kid], function (c) {
  const k = this.id + 'c', busy = this.id in c.mem;
  if (!busy && c.tick < (c.mem[k] ?? 0)) return FAIL;
  const r = kid.run(c);
  if (r === RUN) c.mem[this.id] = 1; else { delete c.mem[this.id]; if (r === OK || busy) c.mem[k] = c.tick + ticks; }
  return r;
}, function (c) { c.mem[this.id + 'c'] = c.tick + ticks; });
/** Repeats the child n times (0 = forever); fails as soon as the child fails. */
export const repeat = <C extends BTCtx>(n: number, kid: BTNode<C>): BTNode<C> => mk('', [kid], function (c) {
  const r = kid.run(c);
  if (r === FAIL) { delete c.mem[this.id]; return FAIL; }
  const done = (c.mem[this.id] ?? 0) + (r === OK ? 1 : 0);
  if (n && done >= n) { delete c.mem[this.id]; return OK; }
  c.mem[this.id] = done; return RUN;
});
/** Assigns stable ids (tree position) and debug paths. Call once on the root. */
export function tree<C extends BTCtx>(root: BTNode<C>, id = 'n', path = ''): BTNode<C> {
  root.id = id; root.path = path && root.label ? `${path}>${root.label}` : path || root.label;
  root.kids.forEach((k, i) => tree(k, id + '.' + i, id === 'n' ? '' : root.path));
  return root;
}
