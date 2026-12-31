/** Husk & Brass Sentinel: behaviour trees. */
import { M } from '../../core/materials';
import { act, cond, cooldown, OK, RUN, sel, seq, tree, type BTNode } from './bt';
import { aimAt, calm, chase, contact, dangerAhead, faceTo, findMat, setState, solidBox, strike, takeToken, telegraph, walkTo, windup, type Ctx } from './common';

type N = BTNode<Ctx>;
// ───────────── shared leaves ─────────────
const recover = (t: number): N => act('recover', (c, n) => { setState(c.e, 'recover'); if (n === 0) calm(c); return n >= t ? OK : RUN; });
const chaseLeaf = (k: number): N => act('chase', (c) => { setState(c.e, 'chase'); if (c.p) c.e.aim = aimAt(c.e, c.p); chase(c, c.speed * k); return RUN; });
const investigate: N = seq('investigate',
  cond('', (c) => c.bb.hx !== undefined && c.tick - c.bb.hT < 420),
  act('walk', (c, n) => { setState(c.e, 'move'); return walkTo(c, c.bb.hx, c.bb.hy, c.speed * 0.8) || n > 260 ? OK : RUN; }),
  act('look', (c, n) => { setState(c.e, 'idle'); if (n % 30 === 29) c.e.face = c.e.face > 0 ? -1 : 1; if (n > 80) { c.bb.hx = undefined; return OK; } return RUN; }));
const patrol: N = seq('patrol',
  act('walk', (c, n) => {
    const { e, bb } = c; setState(e, 'move');
    if (n === 0) bb.pd = bb.pd === 1 ? -1 : 1;
    const x = e.x + bb.pd * (e.w / 2 + 3), y = e.y + e.h / 2;
    const ledge = e.ground && !solidBox(c.w, x, y + 8, 4, 16) && c.w.grid.get(x, y + 1) !== M.PLANK;
    if (n > 10 && (ledge || bb.blk > 3 || dangerAhead(c, bb.pd) || Math.abs(e.x - bb.ox) > 70 && (e.x - bb.ox) * bb.pd > 0)) return OK;
    if (!ledge) { c.wx = bb.pd * c.speed * 0.45; e.face = bb.pd; }
    return n > 200 ? OK : RUN;
  }),
  act('idle', (c, n) => { setState(c.e, 'idle'); return n > 50 + c.e.id % 40 ? OK : RUN; }));
const aware: N = cond('', (c) => !!c.p && (c.see || c.e.alert > 0.15));

// ───────────── Husk ─────────────
const burningFlee: N = seq('burning',
  cond('', (c) => c.e.st.burn > 0 && c.e.elite !== 1),
  act('flee', (c, n) => { // looks for water; otherwise runs in circles, spreading the fire
    const { e, bb } = c; setState(e, 'flee');
    if (n % 40 === 0) { const f = findMat(c.w, e.x, e.y, M.WATER, 120); bb.fx = f ? f.x : null; bb.fy = f ? f.y : 0; }
    if (bb.fx != null) walkTo(c, bb.fx, bb.fy, c.speed * 1.7, true);
    else { const dir = (n + e.id * 13) % 90 < 45 ? 1 : -1; c.wx = dir * c.speed * 1.7; e.face = dir; }
    return RUN;
  }));
const lunge: N = seq('lunge',
  cond('', (c) => c.see && c.d < 46 && Math.abs(c.p!.y - c.e.y) < 20 && c.e.ground && c.e.atkCd <= 0 && takeToken()),
  act('windup', (c, n) => {
    if (n === 0) { faceTo(c.e, c.p!.x); windup(c, 'lunge', 22, 13, c.e.x + c.e.face * 22, c.e.y); }
    return n >= 22 ? OK : RUN;
  }),
  act('strike', (c, n) => {
    const { e } = c; if (n === 0) { setState(e, 'attack'); c.bb.tele = null; e.vx = e.face * 3; e.vy = -1.3; c.bb.hitP = 0; }
    c.wx = e.face * 2.4;
    if (!c.bb.hitP && strike(c, 14, 14)) c.bb.hitP = 1;
    return n >= 15 ? OK : RUN;
  }),
  act('', (c) => { c.e.atkCd = 50; return OK; }),
  recover(28));
export const HUSK: N = tree(sel('husk', burningFlee, seq('', aware, sel('', lunge, chaseLeaf(1))), investigate, patrol));

// ───────────── Brass Sentinel ─────────────
const turn = (c: Ctx): void => { // slow to turn: get behind the shield
  const { e, bb, p } = c; if (!p) return;
  const want = p.x > e.x ? 1 : -1; bb.turn = want === e.face ? 0 : (bb.turn ?? 0) + 1;
  if (bb.turn > 34) { e.face = want; bb.turn = 0; }
};
const slam: N = seq('slam',
  cond('', (c) => c.see && Math.abs(c.p!.x - c.e.x) < 32 && Math.abs(c.p!.y - c.e.y) < 26 && c.e.ground && c.e.atkCd <= 0),
  act('windup', (c, n) => { if (n === 0) { windup(c, 'slam', 34, 22, c.e.x + c.e.face * 16, c.e.y + 8); c.bb.shield = 0; } return n >= 34 ? OK : RUN; }),
  act('hit', (c, n) => {
    const { e, w } = c;
    if (n === 0) {
      setState(e, 'slam'); c.bb.tele = null; strike(c, 34, 30, 1, 3.4);
      const x = e.x + e.face * 18, y = e.y + e.h / 2;
      w.grid.carve(x, y + 2, 7, 60, false); w.emit({ t: 'impact', x, y, n: 14, shake: 0.4, id: e.id });
    }
    return n >= 14 ? OK : RUN;
  }),
  act('', (c) => { c.e.atkCd = 70; return OK; }), recover(36));
const charge: N = seq('charge',
  cond('', (c) => c.see && c.d > 40 && c.d < 170 && Math.abs(c.p!.y - c.e.y) < 24 && c.e.ground && c.e.atkCd <= 0 && (c.p!.x - c.e.x) * c.e.face > 0 && takeToken()),
  act('windup', (c, n) => {
    if (n === 0) { windup(c, 'charge', 36, 11); telegraph(c, c.e.x, c.e.y, 11, 36, c.e.face > 0 ? 0 : 3.14159, 150); }
    c.wx = -c.e.face * 0.25; return n >= 36 ? OK : RUN;
  }),
  act('ram', (c, n) => {
    const { e, w, bb } = c; if (n === 0) { setState(e, 'attack'); bb.tele = null; bb.rams = 0; }
    c.wx = e.face * 3.1; c.acc = 0.25; contact(c, 1.1, 4, 6);
    if (n % 6 === 0) w.emit({ t: 'step', x: e.x, y: e.y + e.h / 2, n: 3, id: e.id, shake: 0.08 });
    if (bb.blk > 0) {
      const x = e.x + e.face * (e.w / 2 + 5), r = w.grid.carve(x, e.y - 1, 13, 95, false);
      w.emit({ t: 'impact', x, y: e.y, n: 16, shake: 0.45, id: e.id }); bb.blk = 0;
      if (r.n < 12 || ++bb.rams > 3) { bb.atk = 'stunned'; e.vx = -e.face * 1.6; e.vy = -1.5; return OK; } // hit something harder than itself
      e.vx = e.face * 1.8;
    }
    return n >= 62 ? OK : RUN;
  }),
  act('stunned', (c, n) => {
    const hard = c.bb.atk === 'stunned'; setState(c.e, hard ? 'stunned' : 'recover'); c.bb.shield = 0;
    if (n >= (hard ? 80 : 24)) { calm(c); c.e.atkCd = 80; return OK; } return RUN;
  }));
/** Leaks fluid from its back: oil in the Kiln (a fire waiting to happen), scalding steam elsewhere. */
const vent: N = cooldown(420, seq('vent',
  cond('', (c) => c.see && c.d < 110 && c.e.ground),
  act('open', (c, n) => {
    const { e, w, bb } = c, oil = w.s.info.biome === 'kiln' || w.s.info.biome === 'amber';
    if (n === 0) { setState(e, 'cast'); bb.atk = 'vent'; bb.wT = 60; bb.shield = 0; }
    bb.vent = Math.max(0, 60 - n);
    if (n > 16 && n % 4 === 0) w.grid.fill(e.x - e.face * (e.w / 2 + 3), e.y + (oil ? 2 : -10), 3, oil ? M.OIL : M.STEAM, 0.8);
    if (!oil && n > 16 && n % 10 === 0) contact(c, 0.4, 1, 22, 'fire');
    return n >= 60 ? OK : RUN;
  }, (c) => { c.bb.vent = 0; })));
const advance: N = act('advance', (c) => { setState(c.e, 'shield'); c.bb.shield = 1; turn(c); const f = c.e.face; chase(c, c.speed); if (c.see) { c.e.face = f; if (c.wx * f < 0) c.wx *= 0.3; } if (c.p) c.e.aim = aimAt(c.e, c.p); return RUN; });
export const SENTINEL: N = tree(sel('sentinel',
  seq('', aware, sel('', slam, charge, vent, advance)),
  investigate,
  act<Ctx>('dormant', (c) => { setState(c.e, 'dormant'); c.bb.shield = 1; return RUN; })));
