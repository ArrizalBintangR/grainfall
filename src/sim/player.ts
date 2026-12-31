import './ext';
import { PLAYER_H, PLAYER_W } from '../core/constants';
import { approach, clamp, dcos, dist, dsin, PI, TAU } from '../core/dmath';
import { M } from '../core/materials';
import { Btn, type IWorld, type PInput, type PlayerEnt, type PlayerFsm, type RunConfig } from '../core/types';
import { computeStats } from '../data/progression';
import { hasFlag, healPlayer, hurtEnemy, makeNoise, noStatus } from './combat';
import { matBelow, moveBody, wriggle } from './physics';
import { vacuum } from './pickups';
import { playerStatus } from './status';
import { COMBO_RESET, fire, specOf } from './weapons';

/** All movement feel lives here. Base jump: ~47 up, ~84 across. */
export const MOVE = {
  run: 1.95, accG: 0.3, turnG: 0.5, decG: 0.32, accA: 0.2, decA: 0.07, overDec: 0.1, iceMul: 0.16,
  jump: 4.22, gUp: 0.2, gDown: 0.27, gFast: 0.42, apexV: 0.7, apexMul: 0.5, fallMax: 4.7, fastMax: 6.6, cut: 0.42,
  coyote: 6, buffer: 7, atkBuffer: 6, airJump: 0.93, corner: 5, step: 4,
  slideMax: 0.95, wallVx: 2.5, wallVy: 4.15, wallCoyote: 6, wallLock: 9,
  dashV: 5.5, dashT: 9, dashEnd: 0.42, dashInv: 12, dashJumpV: 3.4,
  swimAcc: 0.16, swimMax: 1.55, swimG: 0.05, swimLeap: 3.7, glideMax: 0.85,
  flaskT: 30, flaskHeal: 0.4, deathWindow: 90, deathChrono: 60, deathMin: 24,
  /** ticks after the sandfall starts until time itself starts to hurt */ timeUp: 60 * 150,
};
const GRAVEL = 18; // units between footsteps

export function makePlayer(id: number, idx: number, c: RunConfig['players'][number], x: number, y: number): PlayerEnt {
  const stats = computeStats(c.loadout, c.level, []);
  return {
    id, idx, x, y, px: x, py: y, vx: 0, vy: 0, w: PLAYER_W, h: PLAYER_H, face: 1, ground: false, wall: 0, liquid: 0, drop: 0,
    state: 'fall', stT: 0, prevB: 0, aim: 0, hp: stats.maxHp, invuln: 60, flash: 0, coyote: 0, jumpBuf: 0, atkBuf: 0, jumpsLeft: stats.jumps, jumping: false,
    dashes: stats.dashes, dashCdT: 0, dashT: 0, dashAng: 0, atkCd: 0, toolCd: 0, atkT: 999, combo: 0,
    chrono: stats.chronoMax, flasks: stats.flaskMax, level: c.level, xp: c.xp, grains: 0, kills: 0, dmgDealt: 0,
    loadout: c.loadout, blessings: [], stats, st: noStatus(), offers: [], picked: false, rerolls: 1,
    wallC: 0, wallDir: 0, lock: 0, flaskT: 0, rewFree: 0, second: false, deadT: 0, trail: [], sandT: 0, atkN: 0, stepAcc: 0, buried: 0, vote: false, toolBuf: 0,
  };
}

// ───────────────────────── finite state machine ─────────────────────────
interface In { b: number; pressed: number; dx: number; dy: number }
interface State { enter?(w: IWorld, p: PlayerEnt): void; update(w: IWorld, p: PlayerEnt, i: In): void; exit?(w: IWorld, p: PlayerEnt): void }
export function go(w: IWorld, p: PlayerEnt, s: PlayerFsm): void {
  if (p.state === s) return;
  FSM[p.state].exit?.(w, p); p.state = s; p.stT = 0; FSM[s].enter?.(w, p);
}
function steer(w: IWorld, p: PlayerEnt, i: In): void {
  const slow = p.st.slow > 0 ? 0.6 : 1, max = MOVE.run * p.stats.moveSpeed * slow, lock = p.lock ?? 0;
  let grip = 1;
  if (p.ground) { const m = matBelow(w, p); if (m === M.ICE) grip = MOVE.iceMul; else if (w.grid.get(p.x, p.y + p.h / 2 - 1) === M.OIL) grip = 0.35; }
  const target = i.dx * max;
  if (i.dx !== 0) {
    p.face = i.dx > 0 ? 1 : -1;
    const over = Math.abs(p.vx) > max && p.vx * i.dx > 0;
    let a = over ? MOVE.overDec : p.ground ? (p.vx * i.dx < 0 ? MOVE.turnG : MOVE.accG) : MOVE.accA;
    if (lock > 0) a *= 0.25;
    p.vx = approach(p.vx, target, a * grip * (over ? 1 : Math.max(1, p.stats.moveSpeed)));
  } else p.vx = approach(p.vx, 0, (p.ground ? MOVE.decG * grip : MOVE.decA) * (lock > 0 ? 0.4 : 1));
}
function doJump(w: IWorld, p: PlayerEnt, v: number, kind: string): void {
  p.vy = -v; p.jumping = true; p.jumpBuf = 0; p.coyote = 0; p.ground = false;
  w.emit({ t: 'jump', x: p.x, y: p.y + p.h / 2, who: p.idx, s: kind, n: v }); go(w, p, 'jump');
}
/** consumes the jump buffer in every way currently possible */
function tryJump(w: IWorld, p: PlayerEnt, i: In): boolean {
  if (p.jumpBuf <= 0) return false;
  if (p.coyote > 0) {
    if (p.ground && i.dy > 0 && onPlank(w, p)) { p.drop = 12; p.jumpBuf = 0; p.coyote = 0; p.ground = false; p.vy = 0.6; go(w, p, 'fall'); return true; }
    if (p.dashT > 0) { p.dashT = 0; p.vx = clamp(p.vx, -MOVE.dashJumpV, MOVE.dashJumpV); }
    doJump(w, p, MOVE.jump, 'ground'); return true;
  }
  if ((p.wallC ?? 0) > 0) {
    const d = p.wallDir ?? 1; p.vx = -d * MOVE.wallVx; p.face = d > 0 ? -1 : 1; p.lock = MOVE.wallLock; p.wallC = 0;
    doJump(w, p, MOVE.wallVy, 'wall'); return true;
  }
  if ((i.pressed & Btn.JUMP) && p.jumpsLeft > 0) { p.jumpsLeft--; doJump(w, p, MOVE.jump * MOVE.airJump, 'air'); return true; }
  return false;
}
function onPlank(w: IWorld, p: PlayerEnt): boolean {
  const y = Math.round(p.y + p.h / 2); let plank = false;
  for (let x = Math.floor(p.x - p.w / 2 + 0.001); x < Math.ceil(p.x + p.w / 2 - 0.001); x++) { if (w.grid.solid(x, y)) return false; if (w.grid.get(x, y) === M.PLANK) plank = true; }
  return plank;
}
function gravity(w: IWorld, p: PlayerEnt, i: In): void {
  const held = (i.b & Btn.JUMP) !== 0;
  if (p.jumping && !held && p.vy < 0) { p.vy *= MOVE.cut; p.jumping = false; } // variable jump height
  if (p.vy >= 0) p.jumping = false;
  const fast = i.dy > 0 && p.vy > 0;
  let g = p.vy < 0 ? MOVE.gUp : fast ? MOVE.gFast : MOVE.gDown;
  if (held && Math.abs(p.vy) < MOVE.apexV) g *= MOVE.apexMul; // apex hang
  let max = fast ? MOVE.fastMax : MOVE.fallMax;
  if (held && hasFlag(p, 'moonwalk') && p.vy > 0) max = MOVE.glideMax;
  p.vy = p.vy > max ? approach(p.vy, max, 0.4) : Math.min(max, p.vy + g);
  if (fast) burrow(w, p);
}
function burrow(w: IWorld, p: PlayerEnt): void {
  if (!hasFlag(p, 'burrow')) return;
  const c = w.grid.carve(p.x, p.y + p.h / 2 + 3, 8, 65 * p.stats.digMul, false);
  if (c.n > 4 && w.s.tick % 2 === 0) w.emit({ t: 'dig', x: p.x, y: p.y + p.h / 2 + 3, n: c.n, mat: c.mat, ang: PI / 2, who: p.idx });
}
function airborne(w: IWorld, p: PlayerEnt, i: In): void {
  steer(w, p, i);
  if (tryJump(w, p, i)) return;
  gravity(w, p, i);
  if (p.wall !== 0 && p.vy > 0 && i.dx === p.wall && i.dy <= 0 && !p.ground) go(w, p, 'wallslide');
  else if (p.vy > 0 && p.state === 'jump') go(w, p, 'fall');
}
function grounded(w: IWorld, p: PlayerEnt, i: In): void {
  steer(w, p, i);
  if (tryJump(w, p, i)) return;
  if (!p.ground) { gravity(w, p, i); go(w, p, 'fall'); return; }
  p.vy = MOVE.gDown;
  if (i.dy > 0 && p.stT < 8) { burrow(w, p); if (p.stT > 0 && hasFlag(p, 'burrow')) return; } // keep drilling through the landing
  go(w, p, Math.abs(p.vx) > 0.15 || i.dx !== 0 ? 'run' : 'idle');
}
export const FSM: Record<PlayerFsm, State> = {
  idle: { update: grounded },
  run: {
    enter(_w, p) { p.stepAcc = GRAVEL * 0.6; },
    update(w, p, i) {
      p.stepAcc = (p.stepAcc ?? 0) + Math.abs(p.vx);
      if (p.stepAcc > GRAVEL) { p.stepAcc = 0; w.emit({ t: 'step', x: p.x, y: p.y + p.h / 2, mat: matBelow(w, p), who: p.idx, n: Math.abs(p.vx) }); }
      grounded(w, p, i);
    },
  },
  jump: { update: airborne },
  fall: { update: airborne },
  wallslide: {
    enter(w, p) { p.jumpsLeft = p.stats.jumps; w.emit({ t: 'wallslide', x: p.x + p.wall * p.w / 2, y: p.y, who: p.idx }); },
    update(w, p, i) {
      if (p.wall) p.face = p.wall > 0 ? 1 : -1;
      if (tryJump(w, p, i)) return;
      if (p.wall === 0 || i.dx !== p.wall || i.dy > 0) { steer(w, p, i); gravity(w, p, i); go(w, p, 'fall'); return; }
      p.vx = p.wall * 0.3; p.vy = p.vy > MOVE.slideMax ? approach(p.vy, MOVE.slideMax, 0.5) : Math.min(MOVE.slideMax, p.vy + 0.08);
      if (p.stT % 12 === 11) w.emit({ t: 'wallslide', x: p.x + p.wall * p.w / 2, y: p.y, who: p.idx });
    },
  },
  dash: {
    update(w, p, i) {
      if (tryJump(w, p, i)) return;
      p.vx = dcos(p.dashAng) * MOVE.dashV; p.vy = dsin(p.dashAng) * MOVE.dashV; p.dashT--;
      if (hasFlag(p, 'fireTrail')) w.grid.fill(p.x - p.vx * 1.5, p.y + 3, 5, M.FIRE, 0.4);
      if (p.dashT <= 0) { go(w, p, p.ground ? 'run' : 'fall'); }
    },
    exit(w, p) {
      p.dashT = 0; if (!p.jumping) { p.vx *= MOVE.dashEnd; p.vy *= p.vy < 0 ? 0.35 : 0.5; }
      if (hasFlag(p, 'stormDash')) storm(w, p);
    },
  },
  hurt: {
    update(w, p, i) {
      p.vx *= 0.96; p.vy = Math.min(MOVE.fallMax, p.vy + MOVE.gDown);
      if (p.stT > 9) { if (!tryJump(w, p, i)) go(w, p, p.ground ? 'idle' : 'fall'); }
    },
  },
  swim: {
    enter(w, p) { w.emit({ t: 'splash', x: p.x, y: p.y, n: Math.abs(p.vy) * 4 + 2, mat: p.liquid, who: p.idx }); p.jumpsLeft = p.stats.jumps; p.jumping = false; },
    update(w, p, i) {
      const up = (i.b & (Btn.JUMP | Btn.UP)) !== 0, max = MOVE.swimMax * Math.max(1, p.stats.moveSpeed) * (p.liquid === M.LAVA ? 0.6 : 1);
      p.vx = approach(p.vx, i.dx * max, Math.abs(p.vx) > max ? 0.25 : MOVE.swimAcc); if (i.dx) p.face = i.dx > 0 ? 1 : -1;
      const ty = up ? -max : i.dy > 0 ? max * 1.2 : 0.35;
      p.vy = approach(p.vy, ty, Math.abs(p.vy) > max * 1.3 ? 0.3 : MOVE.swimAcc + MOVE.swimG);
      p.jumpBuf = 0; p.coyote = 0;
    },
    exit(w, p) {
      if (p.vy < 0 && p.state === 'swim') { p.vy = -MOVE.swimLeap; p.jumping = true; } // leap over the rim
      w.emit({ t: 'splash', x: p.x, y: p.y + 6, n: 6, mat: M.WATER, who: p.idx });
    },
  },
  rewind: { update() { /* positions come from history, see world.ts */ } },
  dead: { update(_w, p) { p.vx *= p.ground ? 0.85 : 0.98; p.vy = Math.min(MOVE.fallMax, p.vy + MOVE.gDown); p.deadT = (p.deadT ?? 0) + 1; } },
};
function storm(w: IWorld, p: PlayerEnt): void {
  w.grid.zap(p.x, p.y + 6, 14, 300);
  let n = 0;
  for (let k = 0, c = w.s.enemies.length; k < c && n < 5; k++) {
    const e = w.s.enemies[k]; if (e.hp <= 0 || dist(e.x, e.y, p.x, p.y) > 62 + e.w / 2) continue; n++;
    w.emit({ t: 'zap', x: p.x, y: p.y, x2: e.x, y2: e.y, n: 40 });
    hurtEnemy(w, e, { dmg: 16 * p.stats.damage * (1 + 0.1 * p.level), kx: e.x > p.x ? 1.5 : -1.5, ky: -1.5, el: 'shock', team: 0, src: p });
  }
  if (!n) w.emit({ t: 'zap', x: p.x, y: p.y, x2: p.x, y2: p.y + 12, n: 14 });
}

// ───────────────────────── per-tick driver ─────────────────────────
/** press edges must survive hit-stop: called instead of updatePlayer while frozen */
export function bufferInput(p: PlayerEnt, inp: PInput): void {
  const pr = inp.b & ~p.prevB; p.prevB = inp.b;
  if (pr & Btn.JUMP) p.jumpBuf = MOVE.buffer;
  if (pr & Btn.ATTACK) p.atkBuf = MOVE.atkBuffer; if (pr & Btn.ALT) p.toolBuf = MOVE.atkBuffer;
  if (pr & Btn.DASH) p.prevB &= ~Btn.DASH; // still counts as fresh when time resumes
}
export function updatePlayer(w: IWorld, p: PlayerEnt, inp: PInput): void {
  const b = inp.b | 0, pressed = b & ~p.prevB, s = w.s;
  p.prevB = b; p.stT++; p.aim = ((inp.a & 4095) / 4096) * TAU;
  if (p.invuln > 0) p.invuln--; if (p.flash > 0) p.flash--; if (p.drop > 0) p.drop--; if (p.lock) p.lock--; if (p.sandT) p.sandT--; if (p.toolBuf) p.toolBuf--;
  if (p.jumpBuf > 0) p.jumpBuf--; if (p.atkBuf > 0) p.atkBuf--; if (p.atkCd > 0) p.atkCd--; if (p.toolCd > 0) p.toolCd--; if (p.atkT < 999) p.atkT++;
  if (p.hp <= 0) { if (p.state !== 'dead') go(w, p, 'dead'); FSM.dead.update(w, p, { b: 0, pressed: 0, dx: 0, dy: 0 }); moveBody(w, p); return; }
  const st = p.stats;
  p.chrono = Math.min(st.chronoMax, p.chrono + st.chronoRegen);
  if (st.regen > 0 && p.hp < st.maxHp) p.hp = Math.min(st.maxHp, p.hp + st.regen / 60);
  if (p.dashes < st.dashes) { if (++p.dashCdT >= st.dashCd) { p.dashCdT = 0; p.dashes++; } } else p.dashCdT = 0;
  playerStatus(w, p);
  if (p.hp <= 0) return;
  const stun = p.st.frozen > 0 || p.st.shock > 14;
  const i: In = stun ? { b: 0, pressed: 0, dx: 0, dy: 0 } : { b, pressed, dx: (b & Btn.RIGHT ? 1 : 0) - (b & Btn.LEFT ? 1 : 0), dy: (b & Btn.DOWN ? 1 : 0) - (b & Btn.UP ? 1 : 0) };
  if (stun) p.atkBuf = p.toolBuf = 0;
  if (i.pressed & Btn.JUMP) p.jumpBuf = MOVE.buffer;
  if (i.pressed & Btn.ATTACK) p.atkBuf = MOVE.atkBuffer; if (i.pressed & Btn.ALT) p.toolBuf = MOVE.atkBuffer;
  if (i.pressed & Btn.DASH) startDash(w, p, i);
  if (i.pressed & Btn.FLASK) drink(w, p);
  if (p.flaskT) { p.flaskT--; healPlayer(w, p, st.maxHp * MOVE.flaskHeal / MOVE.flaskT, true); }

  FSM[p.state].update(w, p, i);
  const wasGround = p.ground, vy = p.vy;
  const m = moveBody(w, p, { step: MOVE.step, corner: MOVE.corner });
  afterMove(w, p, i, wasGround, vy, m.buried);
  weapons(w, p, i, b);
  vacuum(w, p);
  if (hasFlag(p, 'vampLamp') && (s.tick + p.idx) % 20 === 0) lampBurn(w, p);
}
function afterMove(w: IWorld, p: PlayerEnt, i: In, wasGround: boolean, vy: number, buried: number): void {
  if (buried > 0.5) { // dig yourself out: hold up/jump to swim through sand, or push sideways
    p.buried = (p.buried ?? 0) + 1; p.jumpBuf = 0; p.coyote = 0; p.vy = Math.min(p.vy, 0);
    const up = (i.b & (Btn.UP | Btn.JUMP)) !== 0; let ok = false;
    if (up) ok = wriggle(w, p, 0, -1);
    if (i.dx && (p.stT & 1) === 0) ok = wriggle(w, p, i.dx, 0) || ok;
    if (i.dy > 0 && !up) wriggle(w, p, 0, 1);
    if (up && !ok && p.buried % 6 === 0) w.grid.carve(p.x, p.y - 4, 12, 45, false); // wedged under a roof: claw at it
    if (p.buried % 10 === 1) w.emit({ t: 'dig', x: p.x, y: p.y - 6, n: 4, mat: M.SAND, who: p.idx });
  } else p.buried = 0;
  if (p.liquid !== 0 && p.state !== 'swim' && p.state !== 'dash' && p.state !== 'hurt') go(w, p, 'swim');
  else if (p.liquid === 0 && p.state === 'swim') go(w, p, p.ground ? 'idle' : 'fall');
  if (p.ground) {
    if (!wasGround && p.state !== 'swim') {
      if (vy > 1.2) { w.emit({ t: 'land', x: p.x, y: p.y + p.h / 2, n: vy, mat: matBelow(w, p), who: p.idx, shake: vy > 5.2 ? 0.12 : 0 }); if (vy > 5) makeNoise(w, p.x, p.y, 70); }
    }
    if (p.state === 'fall' || p.state === 'jump' || p.state === 'wallslide') go(w, p, i.dx ? 'run' : 'idle');
    p.coyote = MOVE.coyote + 1; p.jumpsLeft = p.stats.jumps; p.wallC = 0; p.jumping = false;
  } else {
    if (p.coyote > 0) p.coyote--;
    if (p.wall !== 0) { p.wallC = MOVE.wallCoyote; p.wallDir = p.wall; } else if (p.wallC) p.wallC--;
  }
}
function startDash(w: IWorld, p: PlayerEnt, i: In): void {
  if (p.state === 'dash') return;
  if (p.dashes <= 0) { w.emit({ t: 'nope', x: p.x, y: p.y, s: 'dash', who: p.idx }); return; }
  let a = p.aim;
  if (i.dx || i.dy) { const dg = PI / 4; a = i.dy === 0 ? (i.dx > 0 ? 0 : PI) : i.dx === 0 ? (i.dy > 0 ? PI / 2 : -PI / 2) : i.dx > 0 ? i.dy * dg : i.dy > 0 ? PI - dg : PI + dg; }
  p.dashes--; go(w, p, 'dash'); p.dashT = MOVE.dashT; p.dashAng = a; p.jumping = false; p.lock = 0;
  p.invuln = Math.max(p.invuln, MOVE.dashInv); if (p.liquid === M.WATER) p.st.wet = 120;
  const c = dcos(a); if (Math.abs(c) > 0.2) p.face = c > 0 ? 1 : -1;
  p.vx = c * MOVE.dashV; p.vy = dsin(a) * MOVE.dashV; p.st.burn = 0; // dashing puts you out
  w.emit({ t: 'dash', x: p.x, y: p.y, ang: a, who: p.idx, n: MOVE.dashT });
  if (hasFlag(p, 'stormDash')) storm(w, p);
}
function drink(w: IWorld, p: PlayerEnt): void {
  if (p.flasks <= 0 || p.hp >= p.stats.maxHp || p.flaskT) { w.emit({ t: 'nope', x: p.x, y: p.y, s: 'flask', who: p.idx }); return; }
  p.flasks--; p.flaskT = MOVE.flaskT; w.emit({ t: 'heal', x: p.x, y: p.y, n: p.stats.maxHp * MOVE.flaskHeal, who: p.idx, s: 'flask' });
}
function weapons(w: IWorld, p: PlayerEnt, i: In, held: number): void {
  if (p.state === 'hurt' || p.st.frozen > 0 || p.st.shock > 14) return;
  if (p.atkT > COMBO_RESET) p.combo = 0;
  use('weapon', Btn.ATTACK); use('tool', Btn.ALT);
  function use(slot: 'weapon' | 'tool', btn: number): void {
    const main = slot === 'weapon', buf = main ? p.atkBuf : p.toolBuf ?? 0;
    if (!(held & btn) && buf <= 0) return;
    const o = specOf(p, slot);
    if (!o) { if (i.pressed & btn) w.emit({ t: 'nope', x: p.x, y: p.y, s: 'tool', who: p.idx }); return; }
    if ((main ? p.atkCd : p.toolCd) > 0 || (!o.spec.auto && buf <= 0)) return;
    if (main) { p.atkBuf = 0; p.atkT = 0; } else p.toolBuf = 0;
    const c = dcos(p.aim); if (Math.abs(c) > 0.15) p.face = c > 0 ? 1 : -1;
    const sh = { x: p.x, y: p.y - 3, aim: p.aim, mul: 1, echo: false };
    const t = fire(w, p, slot, o.spec, o.mul, sh);
    if (slot === 'weapon') {
      p.atkCd = t; p.combo = (p.combo + 1) % 3; p.atkN = (p.atkN ?? 0) + 1;
      if (p.atkN % 4 === 0 && hasFlag(p, 'twin')) fire(w, p, slot, o.spec, o.mul, { ...sh, aim: p.aim + 0.12, echo: true });
    } else p.toolCd = t;
  }
}
function lampBurn(w: IWorld, p: PlayerEnt): void {
  for (let k = 0, c = w.s.enemies.length; k < c; k++) {
    const e = w.s.enemies[k]; if (e.hp <= 0 || dist(e.x, e.y, p.x, p.y) > p.stats.lampR) continue;
    hurtEnemy(w, e, { dmg: 3 * p.stats.damage * p.stats.lampPow * (1 + 0.12 * p.level), kx: 0, ky: 0, el: 'fire', team: 0, src: p, proc: true });
  }
}
