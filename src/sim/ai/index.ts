/**
 * AI entry point. Each enemy runs a different, separately reusable architecture:
 *   husk, sentinel → bt.ts (behaviour tree) · alchemist, cinder → utility.ts (utility AI) · sapper → goap.ts (A* planner)
 *   skitter, eel → fsm.ts (finite state machine) · moth → boids.ts (flocking) · everything navigates on flowfield.ts · bosses.ts
 *
 * ═════════ BLACKBOARD FIELDS FOR THE VIEW (all optional: use `?? default`) ═════════
 * every enemy   state    'idle','move','chase','windup','attack','recover','flee','throw','cast','cover','crawl','pounce','stunned',
 *                        'fly','dive','burrow','erupt','sweep','slam','volley','dormant','shield','plant','carry'
 *               stT      ticks in this state · aim (rad: where it looks / will strike) · face
 *               bb.wT    total length of the current windup (progress = stT/bb.wT) · bb.atk name of the attack being wound up / executed
 *               bb.tele  {x,y,r,t,T,ang?,len?} | null: danger zone. t = ticks left, T = total. With ang+len: a line/lane of half-width r.
 *                        Also emitted once as event {t:'telegraph', x,y, n:r, ang?, id}
 * skitter       bb.nx, bb.ny   surface normal it clings to ((0,-1) floor, (0,1) ceiling, (±1,0) walls); w/h are swapped on walls
 * moth          bb.form  {o:ownerId,k,n,r} while flying in the Mother's formation
 * eel           seg (5 points), bb.charge 0..1 electric charge-up (windup of the zap)
 * sentinel      bb.shield 1 = front is protected (hits from the side it faces are blocked), 0 = open; bb.vent ticks left venting
 * alchemist     bb.flask  material id in hand while 'throw' (ACID, OIL, FIRE) · 'cast' = heal/drink; bb.heal = id of healed ally (0 = itself)
 * sapper        bb.carry  1 = powder barrel on its back · 'plant' placing a charge · 'attack' melee/dig with the pick · bb.plan string[], bb.pi index
 * cinder        bb.heat 0..1 (rises in fire/lava, falls in water)
 * boss_*        bb.phase 1..3 · bb.awake 0/1 · bb.room [x,y,w,h] arena
 * boss_moth     bb.lit 1 = burning (phase 2) · bb.gust -1|0|1 wind direction while 'sweep'
 * boss_worm     seg (14 points, head→tail; the head is e.x,e.y); bb.child 1 = the split-off smaller worm (7 points) · aim = head direction
 * boss_clock    bb.lx,ly,rx,ry hands (world) · bb.lg,rg 1 = that hand is dangerous now · bb.beams number[] [ang,len,…] · bb.beamOn 0 = warning, 1 = burning
 *               bb.flip 0..1 hourglass flip while 'cast' · bb.rew ticks left of self-rewind · bb.zones {x,y,r,t,on}[] time-stop zones (on 0 = warning)
 */
import { M } from '../../core/materials';
import type { EnemyEnt, IWorld } from '../../core/types';
import { ELITES } from '../../data/enemies';
import { alchemistBrain, cinderBrain } from './alchemist';
import { buildHash, mothBrain, spread } from './boids';
import { afterMove, bossBrain, bossDeath, initBoss } from './bosses';
import type { BTNode } from './bt';
import { asleep, calm, countTokens, fillCtx, integrate, newCtx, sense, setState, type Ctx } from './common';
import { updateFlow } from './flowfield';
import { HUSK, SENTINEL } from './husk';
import { sapperBrain, sapperDeath } from './sapper';
import { eelBrain, follow, skitterBrain } from './skitter';
export { computeFlow } from './flowfield';

const ctx = newCtx(); // scratch, refilled for every enemy

function treeBrain(root: BTNode<Ctx>, c: Ctx, stunAt: boolean): void {
  const { bb, e } = c;
  if (bb.big && stunAt) { bb.stun = 20; bb.bt = {}; calm(c); }
  if (bb.stun > 0) { bb.stun--; setState(e, 'stunned'); c.trace = 'stunned'; return; }
  c.mem = bb.bt; root.run(c);
}
const BRAINS: Record<string, (c: Ctx) => void> = {
  husk: (c) => treeBrain(HUSK, c, true),
  sentinel: (c) => treeBrain(SENTINEL, c, false),
  moth: mothBrain, skitter: skitterBrain, eel: eelBrain, alchemist: alchemistBrain, cinder: cinderBrain, sapper: sapperBrain,
  boss_moth: bossBrain, boss_worm: bossBrain, boss_clock: bossBrain,
};

/** Called once per tick per living enemy (not during hitstop / frozen). All movement goes through physics.moveBody. */
export function updateEnemy(w: IWorld, e: EnemyEnt): void {
  const c = fillCtx(ctx, w, e), bb = e.bb;
  e.stT++; if (e.atkCd > 0) e.atkCd--;
  if (!c.def.boss) {
    if (asleep(c)) { // nearly free: just stay on the ground
      if (!c.def.fly && (!e.ground || (w.s.tick + e.id) % 8 === 0)) integrate(c);
      return;
    }
    const lost = bb.hp0 - e.hp;
    sense(c);
    bb.big = lost > e.maxHp * 0.24 && w.s.tick > (bb.stunT ?? 0) ? 1 : 0; // staggered by heavy hits, not chain-stunnable
    if (bb.big) bb.stunT = w.s.tick + 100;
  }
  if (bb.tele && --bb.tele.t < 0) bb.tele = null;
  BRAINS[e.type](c);
  if (bb.trace !== c.trace) bb.trace = c.trace;
  if (!c.moved) {
    if (!c.def.fly) e.vx += spread(e);
    integrate(c);
  }
  if (c.def.boss) afterMove(c);
  else if (e.type === 'eel') follow(e, 4.5);
  if (e.elite && (w.s.tick + e.id) % 9 === 0 && !e.boss) { // elite trails
    if (e.elite === 1) w.grid.fill(e.x, e.y + e.h / 2 - 2, 2, M.FIRE, 0.4);
    else if (e.elite === 3 && e.ground) w.grid.freeze(e.x, e.y + e.h / 2 + 1, 5);
  }
}

/** Once per tick before the enemies: neighbour hash, attack tokens, flow fields. */
export function updateAIGlobal(w: IWorld): void {
  buildHash(w); countTokens(w); updateFlow(w);
}

/** Fills e.bb / e.seg after spawnEnemy created the entity. */
export function initEnemy(w: IWorld, e: EnemyEnt): void {
  const bb: Record<string, any> = { ...e.bb, sleep: 1, hp0: e.hp, ox: e.x, oy: e.y, see: 0, blk: 0, tele: null, atk: '', wT: 0, trace: '' };
  e.bb = bb; e.face = e.id & 1 ? 1 : -1; e.state = 'idle'; e.stT = 0; e.atkCd = 30 + (e.id * 7) % 40; e.alert = 0; e.aim = e.face > 0 ? 0 : 3.14159;
  switch (e.type) {
    case 'husk': bb.bt = {}; break;
    case 'sentinel': bb.bt = {}; bb.shield = 1; bb.vent = 0; e.state = 'dormant'; break;
    case 'skitter': Object.assign(bb, { fsm: 'fall', ft: 0, nx: 0, ny: -1, tx: e.face, ty: 0, air: 0 }); break;
    case 'eel': Object.assign(bb, { fsm: 'air', ft: 0, charge: 0 }); e.seg = []; for (let i = 1; i <= 5; i++) e.seg.push(e.x - e.face * i * 4.5, e.y); break;
    case 'alchemist': Object.assign(bb, { act: 'think', at: 0, busy: 0, potions: 1, flask: 0, heal: 0, score: 0 }); break;
    case 'cinder': Object.assign(bb, { act: 'kite', at: 0, busy: 0, heat: 0.5, score: 0, lava: null }); break;
    case 'sapper': Object.assign(bb, { plan: [], pi: 0, pt: 0, goal: '', facts: -1, planT: 0, bombs: 2, bombT: 0, carry: 0, plT: 0, stun: 0 }); break;
    case 'moth': bb.form = null; bb.fire = null; break;
    default: { const c = fillCtx(newCtx(), w, e); initBoss(c); }
  }
}

/** Called when an enemy dies: element drops, boss end. (combat.ts handles the Volatile blast and the Frozen nova.) */
export function onEnemyDeath(w: IWorld, e: EnemyEnt): void {
  const c = fillCtx(newCtx(), w, e), g = w.grid;
  if (e.elite === 1) { g.fill(e.x, e.y, 7, M.FIRE, 0.6); g.ignite(e.x, e.y, 10); }
  switch (e.type) {
    case 'alchemist': g.fill(e.x, e.y, 5, [M.ACID, M.OIL, M.FIRE][e.id % 3], 0.7); break; // the satchel breaks
    case 'sapper': sapperDeath(c); break;
    case 'sentinel': g.fill(e.x, e.y, 6, w.s.info.biome === 'kiln' ? M.OIL : M.STEAM, 0.8); break;
    case 'cinder': g.fill(e.x, e.y, 5, M.FIRE, 0.7); break;
    case 'eel': if (e.liquid) g.zap(e.x, e.y, 5, 160); break;
    default: if (c.def.boss) bossDeath(c);
  }
}

/** Debug string: which architecture runs this enemy and what it currently decided. */
export function describeAI(e: EnemyEnt): string {
  const bb = e.bb, el = e.elite ? ELITES[e.elite] + ' ' : '', z = bb.sleep && !e.boss ? 'zZ' : '';
  switch (e.type) {
    case 'husk': case 'sentinel': return `${el}BT: ${z || bb.trace}`;
    case 'alchemist': case 'cinder': return `${el}UTIL: ${z || bb.trace}${!z && bb.score ? ' ' + (bb.score / 100).toFixed(2).replace(/^0/, '') : ''}`;
    case 'sapper': return `${el}GOAP: ${z || (bb.plan?.length ? bb.plan.slice(bb.pi).join('→') + ` [${bb.goal}]` : bb.trace)}`;
    case 'skitter': case 'eel': return `${el}FSM: ${z || bb.fsm}`;
    case 'moth': return `${el}BOIDS: ${z || bb.trace}`;
    default: return `BOSS P${bb.phase}: ${bb.trace}`;
  }
}
