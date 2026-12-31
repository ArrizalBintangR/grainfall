/** Goal-Oriented Action Planning: A* over world states packed into a bitmask. Actions chain by preconditions and effects. */
export interface GoapAction<C> {
  name: string;
  /** facts that must be true / false */ need: number; not: number;
  /** facts it makes true / false */ set: number; clear: number;
  /** > 0; Infinity = not available now */ cost: (c: C) => number;
}
export interface Goal { name: string; mask: number }
export interface Plan { goal: string; steps: string[]; cost: number }
interface Node { s: number; g: number; f: number; from: Node | null; act: string }

/** Cheapest action sequence from `start` to a state containing all bits of `goal`, or null. Deterministic: ties by insertion order. */
export function plan<C>(actions: readonly GoapAction<C>[], start: number, goal: Goal, c: C, maxNodes = 256): Plan | null {
  const cost = actions.map((a) => a.cost(c));
  let cheapest = Infinity; for (const k of cost) if (k < cheapest) cheapest = k;
  const h = (s: number): number => ((s & goal.mask) === goal.mask ? 0 : cheapest); // admissible and consistent
  const open: Node[] = [{ s: start, g: 0, f: h(start), from: null, act: '' }];
  const best = new Map<number, number>([[start, 0]]);
  for (let n = 0; open.length && n < maxNodes; n++) {
    let k = 0; for (let i = 1; i < open.length; i++) if (open[i].f < open[k].f) k = i;
    const cur = open.splice(k, 1)[0];
    if ((cur.s & goal.mask) === goal.mask) {
      const steps: string[] = [];
      for (let p: Node | null = cur; p && p.from; p = p.from) steps.unshift(p.act);
      return { goal: goal.name, steps, cost: cur.g };
    }
    if (cur.g > (best.get(cur.s) ?? Infinity)) continue;
    for (let i = 0; i < actions.length; i++) {
      const a = actions[i];
      if (cost[i] === Infinity || (cur.s & a.need) !== a.need || (cur.s & a.not) !== 0) continue;
      const s = (cur.s & ~a.clear) | a.set, g = cur.g + cost[i];
      if (s === cur.s || g >= (best.get(s) ?? Infinity)) continue;
      best.set(s, g); open.push({ s, g, f: g + h(s), from: cur, act: a.name });
    }
  }
  return null;
}
