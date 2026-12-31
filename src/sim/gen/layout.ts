import type { Rng } from '../../core/rng';

/** Macro grid of the level. */
export const COLS = 6, ROWS = 5, CW = 168, CH = 124, OX = 8, OY = 10;
export type Role = 'spawn' | 'path' | 'exit' | 'side' | 'treasure' | 'shrine' | 'vault' | 'arena';
export interface Room {
  id: number; gx: number; gy: number; gw: number; gh: number; role: Role;
  /** carve bounds, world units */ x0: number; y0: number; x1: number; y1: number;
  arch: string; built: boolean;
  /** first solid floor row / first open ceiling row per column, index x - x0 */ fl: Int16Array; ce: Int16Array;
  /** x-ranges taken by doors, shafts and set pieces */ resv: [number, number][];
  /** x-ranges that must stay climbable from floor to ceiling */ shafts: [number, number][];
}
/** 'h' joins side by side at grid row `at`; 'v' joins a (above) to b (below) through grid column `at` */
export interface Link { a: Room; b: Room; dir: 'h' | 'v'; at: number; x: number }
export interface Layout { rooms: Room[]; links: Link[]; path: Room[]; free: [number, number][] }

const mk = (id: number, gx: number, gy: number, role: Role, gw = 1, gh = 1): Room =>
  ({ id, gx, gy, gw, gh, role, x0: 0, y0: 0, x1: 0, y1: 0, arch: '', built: false, fl: new Int16Array(0), ce: new Int16Array(0), resv: [], shafts: [] });

/** Critical path winds down from the top; side rooms, merges and loops hang off it. */
export function makeLayout(rng: Rng, floor: number, boss: boolean): Layout {
  const rooms: Room[] = [], links: Link[] = [], cell: (Room | null)[] = new Array(COLS * ROWS).fill(null);
  const at = (x: number, y: number): Room | null | undefined => (x < 0 || y < 0 || x >= COLS || y >= ROWS ? undefined : cell[y * COLS + x]);
  const occupy = (r: Room): Room => { for (let j = 0; j < r.gh; j++) for (let i = 0; i < r.gw; i++) cell[(r.gy + j) * COLS + r.gx + i] = r; if (!rooms.includes(r)) rooms.push(r); return r; };
  const path: Room[] = [];
  const cells: [number, number][] = [];
  let top = 0, bottom = ROWS - 1, arena: Room | null = null;
  if (boss) {
    const right = rng.chance(0.5), door = right ? COLS - 4 : 3; // column whose bottom room opens into the arena
    top = 1;
    let x = right ? rng.int(3, COLS - 1) : rng.int(0, 2);
    cells.push([x, top]);
    while (x !== door) { x += x < door ? 1 : -1; cells.push([x, top]); }
    const jog = right ? door - 1 : door + 1; // a step aside on the way down
    cells.push([x, 2]); if (rng.chance(0.6)) { cells.push([jog, 2]); cells.push([jog, 3]); cells.push([jog, 4]); cells.push([door, 4]); } else { cells.push([x, 3]); cells.push([x, 4]); }
    arena = mk(999, right ? COLS - 3 : 0, 3, 'arena', 3, 2);
  } else {
    if (floor <= 1) bottom = ROWS - 2;
    let x = rng.int(0, COLS - 1); cells.push([x, top]);
    for (let y = top; y <= bottom; y++) {
      let t = rng.int(0, COLS - 1); if (t === x) t = x < COLS / 2 ? x + rng.int(1, 2) : x - rng.int(1, 2);
      if (Math.abs(t - x) > 3) t = x + 3 * Math.sign(t - x);
      while (x !== t) { x += t > x ? 1 : -1; cells.push([x, y]); }
      if (y < bottom) cells.push([x, y + 1]);
    }
  }
  // rooms along the path, some fused into wide halls and tall chasms
  for (let i = 0; i < cells.length;) {
    const [x, y] = cells[i], nx = cells[i + 1], first = i === 0, r = mk(rooms.length, x, y, first ? 'spawn' : 'path');
    if (nx && !first && i + 1 < cells.length - 1 && rng.chance(nx[1] === y ? 0.4 : 0.32)) {
      r.gx = Math.min(x, nx[0]); r.gy = Math.min(y, nx[1]); if (nx[1] === y) r.gw = 2; else r.gh = 2; i++;
    }
    i++; occupy(r); path.push(r);
  }
  if (arena) { arena.id = rooms.length; occupy(arena); path.push(arena); } else path[path.length - 1].role = 'exit';
  const join = (a: Room, b: Room): boolean => {
    if (links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) return false;
    const ox0 = Math.max(a.gx, b.gx), ox1 = Math.min(a.gx + a.gw, b.gx + b.gw), oy0 = Math.max(a.gy, b.gy), oy1 = Math.min(a.gy + a.gh, b.gy + b.gh);
    if (oy1 > oy0 && (a.gx + a.gw === b.gx || b.gx + b.gw === a.gx)) { links.push({ a: a.gx < b.gx ? a : b, b: a.gx < b.gx ? b : a, dir: 'h', at: oy1 - 1, x: 0 }); return true; }
    if (ox1 > ox0 && (a.gy + a.gh === b.gy || b.gy + b.gh === a.gy)) { links.push({ a: a.gy < b.gy ? a : b, b: a.gy < b.gy ? b : a, dir: 'v', at: rng.int(ox0, ox1 - 1), x: 0 }); return true; }
    return false;
  };
  for (let i = 1; i < path.length; i++) join(path[i - 1], path[i]);
  // side rooms
  const y1 = boss ? 2 : bottom, want = boss ? 3 : Math.min(9, 5 + (floor >> 1)); let made = 0;
  for (let tries = 0; tries < 200 && made < want; tries++) {
    const r = rng.pick(rooms); if (r.role === 'arena') continue;
    const d = rng.int(0, 3), x = d === 0 ? r.gx - 1 : d === 1 ? r.gx + r.gw : rng.int(r.gx, r.gx + r.gw - 1), y = d === 2 ? r.gy - 1 : d === 3 ? r.gy + r.gh : rng.int(r.gy, r.gy + r.gh - 1);
    if (y < (boss ? 1 : top) || y > y1 || at(x, y) !== null) continue;
    const s = mk(rooms.length, x, y, 'side');
    if (rng.chance(0.3) && at(x + 1, y) === null) s.gw = 2; else if (rng.chance(0.25) && y < y1 && at(x, y + 1) === null) s.gh = 2;
    occupy(s); join(r, s); made++;
  }
  // loops: neighbours that are not yet connected sometimes are
  for (const a of rooms.slice()) for (const b of rooms) if (a.id < b.id && a.role !== 'arena' && b.role !== 'arena' && rng.chance(0.3)) join(a, b);
  const sides = rng.shuffle(rooms.filter((r) => r.role === 'side' && r.gw * r.gh === 1)); // dead ends hold the good stuff
  sides.sort((p, q) => links.filter((l) => l.a === p || l.b === p).length - links.filter((l) => l.a === q || l.b === q).length);
  if (sides[0]) sides[0].role = 'shrine'; if (sides[1]) sides[1].role = 'treasure'; if (sides[2] && floor > 3) sides[2].role = 'treasure';
  if (!sides[0]) { const r = rooms.find((q) => q.role === 'side'); if (r) r.role = 'shrine'; }
  const free: [number, number][] = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (at(x, y) === null) free.push([x, y]);
  for (const r of rooms) {
    const big = r.role === 'arena';
    r.x0 = OX + r.gx * CW + (big ? 44 : rng.int(8, 20)); r.x1 = OX + (r.gx + r.gw) * CW - (big ? 44 : rng.int(8, 20));
    r.y0 = OY + r.gy * CH + (big ? 24 : rng.int(8, 16)); r.y1 = OY + (r.gy + r.gh) * CH - (big ? 26 : rng.int(20, 30));
  }
  return { rooms, links, path, free };
}
