import type { World } from '../src/sim/world';
import { newSave, computeStats } from '../src/data/progression';
import { UI, type NetStatus, type Screen, type UIHooks } from '../src/ui/ui';
/** Mock bench: ?s=<screen>&save=new|mid|rich|end&hud=play|boss|low|dying|hub|coop&slot=tool */
const q = new URLSearchParams(location.search), kind = q.get('save') ?? 'mid', hud = q.get('hud') ?? 'play';
let save = newSave();
const wear = (t: Record<string, [string, number]>): void => { for (const s in t) { save.owned[t[s][0]] = t[s][1]; save.loadout[s as 'weapon'] = { id: t[s][0], up: t[s][1] }; } };
if (kind === 'new') save.grains = 730;
if (kind === 'mid') { Object.assign(save, { level: 8, xp: 200, grains: 2350, runs: 6, bestFloor: 5 }); wear({ weapon: ['blade2', 3], tool: ['bomb2', 0], armor: ['coat2', 1], lamp: ['lamp1', 0], hourglass: ['glass3', 0] }); save.owned.bolt1 = 0; }
if (kind === 'rich') { Object.assign(save, { level: 19, xp: 900, grains: 24680, runs: 21, bestFloor: 9, wins: 2, maxLoop: 2, loop: 1 }); wear({ weapon: ['bolt4', 5], tool: ['void4', 2], armor: ['coat4', 0], lamp: ['lamp4', 0], hourglass: ['glass4', 0], charm: ['coil4', 0] }); }
if (kind === 'end') { Object.assign(save, { level: 30, xp: 0, grains: 184200, runs: 40, bestFloor: 9, wins: 12, maxLoop: 6, loop: 6 }); wear({ weapon: ['blade6', 5], tool: ['void6', 5], armor: ['coat6', 5], lamp: ['lamp6', 5], hourglass: ['glass6', 5], charm: ['fang6', 5] }); }
if (q.has('debug')) save.settings.showDebug = true;
const bless = ['whetstone', 'whetstone', 'embers', 'firetrail', 'deepglass', 'volatile'];
const st = computeStats(save.loadout, save.level, bless);
const mk = (idx: number): any => ({ id: 1 + idx, idx, x: 420 + idx * 40, y: 300, vx: 0, vy: 0, w: 8, h: 18, state: 'idle', prevB: 0, hp: st.maxHp * 0.72, chrono: st.chronoMax * 0.7, flasks: 1, dashes: 1, level: save.level, xp: save.xp, grains: 1240, atkCd: 0, toolCd: 60, loadout: save.loadout, blessings: bless, stats: st, offers: ['glasscannon', 'chainshock', 'embers'], picked: false, rerolls: 1 });
const s: any = { mode: hud === 'hub' || ['settings', 'title', 'shop', 'forge'].includes(q.get('s') ?? 'title') ? 'hub' : 'run', loop: save.loop, floor: 3, floorTick: 2600, phase: q.get('s') === 'reward' ? 'reward' : 'play', rewinding: 0, players: hud === 'coop' ? [mk(0), mk(1)] : [mk(0)], enemies: [], exitOpen: false,
  info: { biome: 'amber', floor: 3, name: 'The Amber Galleries', boss: null, spawn: { x: 100, y: 300 }, exit: { x: 470, y: 330 }, rooms: [], lights: [], decor: [] } };
const p = s.players[0];
if (hud === 'boss') { s.enemies = [{ boss: true, type: 'boss_moth', hp: 700, maxHp: 1404, alert: 1 }]; s.floorTick = 60 * 128; }
if (hud === 'low') { p.hp = st.maxHp * 0.18; p.chrono = 5; s.floorTick = 60 * 160; }
if (hud === 'dying') { p.hp = 0; p.state = 'dead'; }
const grid = { get: (x: number, y: number) => (Math.sin(x / 40) * 30 + 300 + 60 * Math.sin(x / 90) > y && y > 180 + 40 * Math.cos(x / 60) ? 0 : y > 350 && x % 200 < 60 ? 4 : 1) };
const world = { s, grid, events: [] } as unknown as World;
const net: NetStatus = { mode: (q.get('net') as NetStatus['mode']) ?? (hud === 'coop' ? 'connected' : 'off'), ping: 62, rollbacks: 148, maxDepth: 7, delay: 2, ahead: 1, msg: '' };
const log = (...a: unknown[]): void => { (window as any).calls.push(a.map(String).join(' ')); }; (window as any).calls = [];
const wait = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), 300));
const hooks: UIHooks = { play: () => { log('play'); ui.show('none'); }, save: () => save, commit: (x) => { save = x; log('commit', x.grains); for (const o of s.players) o.loadout = x.loadout; }, startRun: (l) => { log('startRun', l); ui.show('none'); },
  pickOffer: (n) => { log('pick', n); p.picked = true; }, reroll: () => { log('reroll'); p.rerolls--; p.offers = ['noon', 'tithe', 'firetrail']; }, toHub: () => { log('toHub'); ui.show('none'); }, resume: () => { log('resume'); ui.show('none'); }, sfx: () => {},
  net: { hostCreate: () => wait('GFH1.' + 'q9Xk2'.repeat(60)), hostAccept: async () => { net.mode = 'connected'; }, join: () => wait('GFJ1.' + 'z7Lm4'.repeat(60)), tabHost: () => { net.mode = 'waiting'; }, tabJoin: () => { net.mode = 'connected'; }, lab: () => { net.mode = 'lab'; }, leave: () => { net.mode = 'off'; }, status: () => net } };
const ui = new UI(document.getElementById('ui')!, hooks); Object.assign(window as any, { ui, world, getSave: () => save });
const cv = document.getElementById('game') as HTMLCanvasElement, c = cv.getContext('2d')!;
const paint = (): void => { cv.width = innerWidth; cv.height = innerHeight; const g = c.createRadialGradient(cv.width * 0.4, cv.height * 0.55, 10, cv.width * 0.4, cv.height * 0.55, cv.width * 0.5); g.addColorStop(0, '#c98a45'); g.addColorStop(0.35, '#6d4527'); g.addColorStop(1, '#120e1c'); c.fillStyle = g; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = '#1a1526'; c.fillRect(0, cv.height * 0.72, cv.width, cv.height); };
paint(); addEventListener('resize', paint);
const scr = (q.get('s') ?? 'title') as Screen;
const data = scr === 'summary' ? (q.has('won') ? { won: true, floor: 9, loop: 0, ticks: 72000, kills: 412, grains: 9120, xp: 4100, dmg: 184230, levelBefore: 17, levelAfter: 19, blessings: bless } : { won: false, floor: 4, loop: 0, ticks: 31240, kills: 87, grains: 1240, xp: 620, dmg: 9420, levelBefore: 6, levelAfter: 8, blessings: bless }) : scr === 'shop' && q.has('slot') ? { slot: q.get('slot') } : undefined;
ui.show(scr, data);
const frame = (): void => { requestAnimationFrame(frame); ui.updateHud(world, 0, { fps: 60, simMs: 1.42, prompt: q.get('prompt'), net, debug: ['draws 212, lights 24', 'chunks awake 61'] }); };
frame();
