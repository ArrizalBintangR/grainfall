/** Generic finite state machine. The machine is shared and stateless; the current state's key lives in the entity's blackboard. */
export interface FsmState<C> { enter?(c: C): void; /** return the next state's key to transition */ tick(c: C, t: number): string | void; exit?(c: C): void }
export interface FsmHost { /** current key */ fsm: string; /** ticks in it */ ft: number }
export function fsmTick<C>(states: Record<string, FsmState<C>>, h: FsmHost, c: C): void {
  const next = states[h.fsm].tick(c, h.ft++);
  if (next && next !== h.fsm) fsmGo(states, h, c, next);
}
export function fsmGo<C>(states: Record<string, FsmState<C>>, h: FsmHost, c: C, next: string): void {
  states[h.fsm]?.exit?.(c);
  h.fsm = next; h.ft = 0;
  states[next].enter?.(c);
}
