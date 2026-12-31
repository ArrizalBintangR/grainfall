import { PLAYER_H, PLAYER_W, WORLD_H as H_, WORLD_W as W_ } from '../../core/constants';
import { IS_LIQUID as IS_LIQUID_, IS_SOLID as IS_SOLID_, M as M_ } from '../../core/materials';
// module-local aliases keep the per-cell loops off live import bindings
const H = H_, W = W_, IS_LIQUID = IS_LIQUID_, IS_SOLID = IS_SOLID_, M = M_;

/** Coarse movement model. Nodes are 4×4 cells. A body on the ground owns RISE upward-or-sideways steps, then it can only fall
 *  (at most one step sideways per step down): 40 units up and 80 across, a little less than the real base jump. */
export const RN = 4, RX = W / RN, RY = H / RN, RISE = 10, SWIM = 5;
const NONE = 99;

export interface Reach {
  /** a player-sized box fits here */ free: Uint8Array;
  /** foot row (first row of the support) when a body can stand here, else 0 */ foot: Uint16Array;
  /** best remaining rise when arriving from spawn; -1 = unreachable */ from: Int8Array;
  /** rise needed here to still get to the exit; 99 = never */ need: Uint8Array;
}
export const nodeAt = (x: number, y: number): number => Math.floor(y / RN) * RX + Math.floor(x / RN);

export function analyse(mat: Uint8Array): Pick<Reach, 'free' | 'foot'> & { swim: Uint8Array } {
  const free = new Uint8Array(RX * RY), foot = new Uint16Array(RX * RY), swim = new Uint8Array(RX * RY);
  for (let cx = 1; cx < RX - 1; cx++) {
    const x0 = cx * RN + RN / 2 - PLAYER_W / 2; let run = 0;
    for (let y = 0; y < H - 1; y++) {
      let block = 0, sup = 0, i = y * W + x0;
      for (let k = 0; k < PLAYER_W; k++, i++) {
        const m = mat[i]; if (IS_SOLID[m]) { block = 1; sup = 1; break; }
        if (m === M.LAVA || m === M.ACID) block = 1; else if (m === M.PLANK) sup = 1;
      }
      // y = foot row: rows y-PLAYER_H..y-1 hold the body
      if (run >= PLAYER_H) {
        const n = Math.floor((y - 1) / RN) * RX + cx; free[n] = 1;
        if (sup) { foot[n] = y; } else if (IS_LIQUID[mat[(y - PLAYER_H / 2) * W + x0 + 4]]) swim[n] = 1;
      }
      run = block ? 0 : run + 1;
    }
  }
  return { free, foot, swim };
}

export function reach(mat: Uint8Array, sx: number, sy: number, ex: number, ey: number): Reach {
  const { free, foot, swim } = analyse(mat);
  const from = new Int8Array(RX * RY).fill(-1), need = new Uint8Array(RX * RY).fill(NONE);
  let st: number[] = [];
  const push = (n: number, k: number): void => {
    if (!free[n]) return; if (foot[n]) k = RISE; else if (swim[n] && k < SWIM) k = SWIM;
    if (k > from[n]) { from[n] = k; st.push(n); }
  };
  push(nodeAt(sx, sy), 0);
  while (st.length) {
    const n = st.pop()!, k = from[n];
    push(n + RX, 0); push(n + RX - 1, 0); push(n + RX + 1, 0);
    if (k > 0) { push(n - RX, k - 1); push(n - RX - 1, k - 1); push(n - RX + 1, k - 1); push(n - 1, k - 1); push(n + 1, k - 1); }
  }
  st = [];
  const back = (n: number, v: number): void => {
    if (v > RISE || !free[n]) return; if (foot[n]) v = 0; else if (swim[n] && v <= SWIM) v = 0;
    if (v < need[n]) { need[n] = v; st.push(n); }
  };
  back(nodeAt(ex, ey), 0);
  while (st.length) {
    const n = st.pop()!, v = need[n];
    if (v === 0) { back(n - RX, 0); back(n - RX - 1, 0); back(n - RX + 1, 0); }
    back(n + RX, v + 1); back(n + RX - 1, v + 1); back(n + RX + 1, v + 1); back(n - 1, v + 1); back(n + 1, v + 1);
  }
  return { free, foot, from, need };
}

/** Cheapest digging route from any `src` node to any `dst` node. Prefers open space near ground, avoids plumbing. */
export function digRoute(mat: Uint8Array, r: Reach, src: (n: number) => boolean, dst: (n: number) => boolean): number[] {
  const N = RX * RY, dist = new Int32Array(N).fill(1 << 29), prev = new Int32Array(N).fill(-1);
  const buckets: number[][] = []; const put = (n: number, d: number, p: number): void => {
    if (d < dist[n]) { dist[n] = d; prev[n] = p; (buckets[d] ??= []).push(n); }
  };
  for (let n = 0; n < N; n++) if (src(n)) put(n, 0, -1);
  for (let d = 0; d < buckets.length; d++) {
    const q = buckets[d]; if (!q) continue;
    for (let qi = 0; qi < q.length; qi++) {
      const n = q[qi]; if (dist[n] !== d) continue;
      if (dst(n)) { const path = [n]; let p = n; while (prev[p] >= 0) { p = prev[p]; path.push(p); } return path.reverse(); }
      const cx = n % RX, cy = (n - cx) / RX;
      for (let k = 0; k < 4; k++) {
        const nx = cx + (k === 0 ? -1 : k === 1 ? 1 : 0), ny = cy + (k === 2 ? -1 : k === 3 ? 1 : 0);
        if (nx < 5 || nx > RX - 6 || ny < 8 || ny > RY - 5) continue;
        const m = ny * RX + nx; let c = r.foot[m] ? 1 : r.free[m] ? 2 : 7;
        const t = mat[(ny * RN - 6) * W + nx * RN + 2], u = mat[(ny * RN + 2) * W + nx * RN + 2];
        if (IS_LIQUID[t] || IS_LIQUID[u]) c += 40; else if (t === M.METAL || u === M.METAL || t === M.GLASS || u === M.GLASS || u === M.SAND || t === M.SAND) c += 14;
        if (k === 2) c += 2;
        put(m, d + c, n);
      }
    }
  }
  return [];
}
