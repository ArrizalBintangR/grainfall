import type { Loadout, OwnedItem, RunConfig, Slot } from '../core/types';
import { FLOORS } from '../core/constants';
import { itemById } from '../data/items';
import { MAX_LEVEL, xpForNext } from '../data/progression';

/** Bump whenever sim behaviour changes: different builds would desync. */
export const NET_VERSION = 1;
export const SLOTS: readonly Slot[] = ['weapon', 'tool', 'armor', 'lamp', 'hourglass', 'charm'];
export const MAX_LOOP = 999;
export type PlayerCfg = RunConfig['players'][number];
export type Msg =
  | { t: 'hello'; v: number; p: PlayerCfg }
  | { t: 'start'; epoch: number; cfg: RunConfig }
  | { t: 'ready'; epoch: number }
  | { t: 'ask' }
  | { t: 'leave' };

const obj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
export const isInt = (x: unknown, a: number, b: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= a && x <= b;

export function parseOwned(x: unknown, slot: Slot): OwnedItem | null {
  if (!obj(x) || typeof x.id !== 'string' || x.id.length > 64 || !isInt(x.up, 0, 5)) return null;
  const def = itemById(x.id);
  return def && def.slot === slot ? { id: def.id, up: x.up } : null;
}
export function parseLoadout(x: unknown): Loadout | null {
  if (!obj(x)) return null;
  const out: Loadout = {};
  for (const k of Object.keys(x)) if (!(SLOTS as readonly string[]).includes(k)) return null;
  for (const s of SLOTS) { // fixed order: both peers must build identical objects
    if (x[s] === undefined) continue;
    const o = parseOwned(x[s], s);
    if (!o) return null;
    out[s] = o;
  }
  return out;
}
export function parsePlayer(x: unknown): PlayerCfg | null {
  if (!obj(x) || !isInt(x.level, 1, MAX_LEVEL)) return null;
  const xp = x.xp;
  if (typeof xp !== 'number' || !Number.isFinite(xp) || xp < 0 || (x.level >= MAX_LEVEL ? xp !== 0 : xp >= xpForNext(x.level))) return null;
  const loadout = parseLoadout(x.loadout);
  return loadout && { loadout, level: x.level, xp };
}
export function parseConfig(x: unknown): RunConfig | null {
  if (!obj(x) || x.mode !== 'run' || !isInt(x.seed, 0, 0xffffffff) || !isInt(x.loop, 0, MAX_LOOP) || !isInt(x.floor, 1, FLOORS)) return null;
  if (!Array.isArray(x.players) || x.players.length !== 2) return null;
  const a = parsePlayer(x.players[0]), b = parsePlayer(x.players[1]);
  return a && b && { seed: x.seed, mode: 'run', loop: x.loop, floor: x.floor, players: [a, b] };
}
export function parseMsg(s: unknown): Msg | null {
  if (typeof s !== 'string' || s.length > 8192) return null;
  let x: unknown;
  try { x = JSON.parse(s); } catch { return null; }
  if (!obj(x)) return null;
  switch (x.t) {
    case 'hello': {
      if (!isInt(x.v, 0, 1e6)) return null;
      // a different build may ship other items: report the version mismatch instead of "bad data"
      if (x.v !== NET_VERSION) return { t: 'hello', v: x.v, p: { loadout: {}, level: 1, xp: 0 } };
      const p = parsePlayer(x.p); return p && { t: 'hello', v: x.v, p };
    }
    case 'start': { const cfg = parseConfig(x.cfg); return cfg && isInt(x.epoch, 0, 255) ? { t: 'start', epoch: x.epoch, cfg } : null; }
    case 'ready': return isInt(x.epoch, 0, 255) ? { t: 'ready', epoch: x.epoch } : null;
    case 'ask': case 'leave': return { t: x.t };
    default: return null;
  }
}
