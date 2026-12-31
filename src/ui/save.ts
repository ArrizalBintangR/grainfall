import type { Loadout, SaveData, Slot } from '../core/types';
import { itemById, SLOTS, STARTER_HOURGLASS, STARTER_WEAPON } from '../data/items';
import { MAX_FORGE, MAX_LEVEL, newSave, SAVE_VERSION, xpForNext } from '../data/progression';
const KEY = 'grainfall.save', BACKUP = 'grainfall.save.bad';
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const nat = (v: unknown, d: number, max = 1e12): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : d);
const unit = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
/** Accepts anything, returns a save that satisfies every invariant. Unknown items are dropped. */
export function sanitize(raw: unknown): SaveData {
  const n = newSave(); if (!isObj(raw)) return n;
  const owned: Record<string, number> = {};
  if (isObj(raw.owned)) for (const id in raw.owned) if (itemById(id)) owned[id] = nat(raw.owned[id], 0, MAX_FORGE);
  owned[STARTER_WEAPON] ??= 0; owned[STARTER_HOURGLASS] ??= 0;
  const loadout: Loadout = {}, rl = isObj(raw.loadout) ? raw.loadout : {};
  for (const s of SLOTS as Slot[]) { const o = rl[s], id = isObj(o) ? String(o.id) : ''; if (id in owned && itemById(id)?.slot === s) loadout[s] = { id, up: owned[id] }; }
  loadout.weapon ??= { id: STARTER_WEAPON, up: owned[STARTER_WEAPON] };
  loadout.hourglass ??= { id: STARTER_HOURGLASS, up: owned[STARTER_HOURGLASS] };
  const level = Math.max(1, nat(raw.level, 1, MAX_LEVEL)), st = isObj(raw.settings) ? raw.settings : {}, q = nat(st.quality, 2, 2);
  return {
    v: SAVE_VERSION, grains: nat(raw.grains, 0), level, xp: level >= MAX_LEVEL ? 0 : nat(raw.xp, 0, xpForNext(level) - 1), owned, loadout,
    bestFloor: nat(raw.bestFloor, 0, 9), loop: nat(raw.loop, 0, 999), maxLoop: nat(raw.maxLoop, 0, 999), runs: nat(raw.runs, 0), wins: nat(raw.wins, 0), kills: nat(raw.kills, 0),
    settings: { master: unit(st.master, n.settings.master), music: unit(st.music, n.settings.music), sfx: unit(st.sfx, n.settings.sfx), shake: unit(st.shake, n.settings.shake),
      quality: q as 0 | 1 | 2, crt: bool(st.crt, false), flashes: bool(st.flashes, true), showDebug: bool(st.showDebug, false), ...(typeof st.trackpad === 'boolean' ? { trackpad: st.trackpad } : {}) },
    seenIntro: bool(raw.seenIntro, false),
  };
}
/** Never throws. An unreadable save is kept under a backup key and a fresh one is returned. */
export function loadSave(): SaveData {
  let txt: string | null = null;
  try { txt = localStorage.getItem(KEY); } catch { return newSave(); }
  if (!txt) return newSave();
  try { const o = JSON.parse(txt); if (!isObj(o)) throw new Error('shape'); return sanitize(o); }
  catch { try { localStorage.setItem(BACKUP, txt); } catch { /* storage full */ } return newSave(); }
}
/** false when the browser refuses storage (private mode, quota) */
export function persist(s: SaveData): boolean { try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; } }
function sum(t: string): string { let x = 2166136261; for (let i = 0; i < t.length; i++) x = Math.imul(x ^ t.charCodeAt(i), 16777619); return (x >>> 0).toString(36); }
/** Portable text form of a save: GF1.<checksum>.<base64> */
export function exportCode(s: SaveData): string { const j = JSON.stringify(s); return `GF1.${sum(j)}.${btoa(unescape(encodeURIComponent(j)))}`; }
/** null when the code is damaged */
export function importCode(code: string): SaveData | null {
  const m = /^GF1\.([0-9a-z]+)\.([A-Za-z0-9+/=]+)$/.exec(code.replace(/\s+/g, '')); if (!m) return null;
  try { const j = decodeURIComponent(escape(atob(m[2]))); return sum(j) === m[1] ? sanitize(JSON.parse(j)) : null; } catch { return null; }
}
