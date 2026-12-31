import { NO_INPUT, type IRenderer, type PInput, type PlayerEnt, type RunConfig, type SaveData, type SimEvent } from '../core/types';
import { FLOORS, TICK_RATE } from '../core/constants';
import { World } from '../sim/world';
import { describeAI } from '../sim/ai/index';
import { createRenderer } from '../render/renderer';
import { SPRITES } from '../view/sprites';
import { View } from '../view/view';
import { AudioEngine } from '../audio/audio';
import { UI, type NetStatus, type RunSummary, type Screen, type UIHooks } from '../ui/ui';
import { RollbackSession } from '../net/rollback';
import { BroadcastChannelTransport, LoopbackTransport, WebRtcTransport, type Transport } from '../net/transport';
import { Lobby } from '../net/lobby';
import { isInt, MAX_LOOP, type PlayerCfg } from '../net/protocol';
import { Bot } from '../net/bot';
import { Loop } from './loop';
import { pregen } from './pregen';
import { AimAssist } from './aim';
import { controls, trackpadOn } from '../ui/controls';
import { Input } from './input';
import { loadSave, persist, sanitize } from '../ui/save';
import { xpForNext } from '../data/progression';

const HUB_SEED = 7;
const LIVE = new Set<Screen>(['none', 'reward', 'summary']);
const END_DELAY = 100; // ticks between the end of a run and its summary
/** lifetime XP represented by level + progress */
const xpTotal = (level: number, xp: number): number => { let t = xp; for (let l = 1; l < level; l++) t += xpForNext(l); return t; };
const PROMPTS: Record<string, string> = {
  shop: 'Browse the Stall', forge: 'Use the Forge', gate: 'Enter the Hourglass', net: 'Light the Co-op Altar', exit: 'Descend',
  chest: 'Open the chest', shrine_hp: 'Drink from the shrine', shrine_chrono: 'Touch the time shrine',
};
export interface Params { auto: boolean; seed: number | null; floor: number; loop: number; god: boolean; mute: boolean; level: number | null; bot: boolean }
export function parseParams(q: string): Params {
  const p = new URLSearchParams(q), n = (k: string, a: number, b: number): number | null => {
    const v = p.get(k), i = v === null || v === '' ? NaN : Number(v); return isInt(i, a, b) ? i : null;
  };
  return { auto: p.get('auto') === 'run', seed: n('seed', 0, 0xffffffff), floor: n('floor', 1, FLOORS) ?? 1, loop: n('loop', 0, MAX_LOOP) ?? 0,
    god: p.get('god') === '1', mute: p.get('mute') === '1', level: n('lvl', 1, 30), bot: p.get('bot') === '1' };
}

/** A local fake partner: second full World + session on the other end of a simulated bad link. */
interface Lab { world: World; session: RollbackSession<any>; bot: Bot; link: LoopbackTransport; mine: LoopbackTransport }

export class Game {
  world!: World;
  ui!: UI;
  view!: View;
  session: RollbackSession<any> | null = null;
  readonly loop: Loop;
  readonly input: Input;
  private assist = new AimAssist();
  private r!: IRenderer;
  private audio = new AudioEngine();
  private save: SaveData;
  private local = 0;
  private atTitle = true;
  private lobby: Lobby | null = null;
  private rtc: WebRtcTransport | null = null;
  private lab: Lab | null = null;
  private netMsg = '';
  private netError = false;
  private bot: Bot | null;
  /** seed of the next dive, known early so that its first floor can be generated in the background */
  private nextSeed = 0;
  private command = 0;
  private pickedFor = -1;
  private endT = 0;
  private summary = false;
  private bankedGrains = 0; private bankedKills = 0; private bankedFloor = 0;
  private start0: PlayerCfg = { loadout: {}, level: 1, xp: 0 };
  private simMs = 0; private fps = 60; private lastTicks = 0;
  private debugLines: string[] = []; private debugT = 0;
  private storageWarned = false;

  constructor(private canvas: HTMLCanvasElement, private uiRoot: HTMLElement, readonly params: Params) {
    this.save = loadSave();
    if (params.level !== null) { this.save.level = params.level; this.save.xp = 0; }
    this.bot = params.bot ? new Bot(0, null) : null;
    this.input = new Input(() => this.ui?.touch ?? null);
    this.loop = new Loop({ tick: () => this.tick(), render: (a, dt) => this.render(a, dt), runHidden: () => this.session !== null });
  }

  boot(): void {
    this.ui = new UI(this.uiRoot, this.hooks());
    try { this.r = createRenderer(this.canvas, SPRITES); } catch (e) {
      console.warn('renderer unavailable:', e); this.ui.show('unsupported'); return;
    }
    this.view = new View(this.r);
    const fit = (): void => this.r.resize(window.innerWidth, window.innerHeight, Math.min(window.devicePixelRatio || 1, 2));
    window.addEventListener('resize', fit); fit();
    this.applySettings();
    this.input.attach(this.canvas);
    this.input.onGesture = () => { if (!this.params.mute) this.audio.unlock(); };
    this.uiRoot.addEventListener('pointerdown', this.input.onGesture);
    this.input.onPause = () => this.escape();
    this.input.onDebug = () => { this.save.settings.showDebug = !this.save.settings.showDebug; this.persist(); };
    window.addEventListener('pagehide', () => this.bank());
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.bank(); if (this.inRun && !this.session) this.pause(); } });
    this.enterHub();
    if (this.params.auto) {
      this.atTitle = false;
      this.beginRun({ seed: this.takeSeed(), mode: 'run', loop: this.params.loop, floor: this.params.floor, players: [this.me()] });
    } else { this.ui.show('title'); this.audio.setScene('title'); }
    this.loop.start();
  }

  // ───────────────────────── state changes ─────────────────────────
  private get inRun(): boolean { return this.world.s.mode === 'run'; }
  private me(): PlayerCfg { return { loadout: structuredClone(this.save.loadout), level: this.save.level, xp: this.save.xp }; }
  private rollSeed(): void { this.nextSeed = this.params.seed ?? crypto.getRandomValues(new Uint32Array(1))[0]; }
  private takeSeed(): number { const s = this.nextSeed; this.rollSeed(); return s; }
  private setWorld(w: World, local: number): void {
    this.world = w; this.local = local; this.endT = 0; this.summary = false; this.command = 0; this.pickedFor = -1;
    this.view.reset(w, local);
  }
  private enterHub(): void {
    this.dropSession();
    this.setWorld(new World({ seed: HUB_SEED, mode: 'hub', loop: 0, floor: 0, players: [this.me()] }), 0);
    this.audio.setScene('hub');
    if (!this.nextSeed) this.rollSeed();
    pregen(this.nextSeed, this.params.floor, Math.min(this.save.loop, this.save.maxLoop));
  }
  private beginRun(cfg: RunConfig, local: 0 | 1 = 0): void {
    this.ui.show('none');
    this.setWorld(new World(cfg), local);
    this.start0 = structuredClone(cfg.players[local]);
    this.bankedGrains = this.bankedKills = this.bankedFloor = 0;
    this.save.runs++; this.save.loop = Math.min(cfg.loop, this.save.maxLoop);
    this.persist();
    this.audio.setScene('run');
  }
  private dropSession(): void {
    this.session = null;
    if (this.lab) { this.lab.link.close(); this.lab = null; this.netMsg = ''; }
    if (this.lobby) this.lobby.link.onData = () => {};
  }
  private persist(): void {
    if (!persist(this.save) && !this.storageWarned) { this.storageWarned = true; this.ui.toast('Progress cannot be saved in this browser window.', '#ff7a5a'); }
  }
  /** Move run earnings into the save. Safe to call at any time and repeatedly. */
  private bank(): void {
    if (!this.world || !this.inRun) return;
    const p = this.world.s.players[this.local], s = this.save;
    const g = Math.floor(p.grains);
    s.grains = Math.max(0, s.grains + g - this.bankedGrains); this.bankedGrains = g;
    s.kills = Math.max(0, s.kills + p.kills - this.bankedKills); this.bankedKills = p.kills;
    s.level = p.level; s.xp = p.xp;
    s.bestFloor = Math.max(s.bestFloor, this.world.s.floor);
    this.persist();
  }
  private finish(won: boolean): void {
    this.bank();
    const w = this.world.s, p = w.players[this.local], s = this.save;
    if (won) { s.wins++; s.maxLoop = Math.min(MAX_LOOP, Math.max(s.maxLoop, w.loop + 1)); this.persist(); }
    const sum: RunSummary = {
      won, floor: w.floor, loop: w.loop, ticks: w.tick, kills: p.kills, grains: Math.floor(p.grains),
      xp: Math.max(0, Math.round(xpTotal(p.level, p.xp) - xpTotal(this.start0.level, this.start0.xp))),
      dmg: Math.round(p.dmgDealt), levelBefore: this.start0.level, levelAfter: p.level, blessings: p.blessings.slice(),
    };
    this.summary = true;
    this.ui.show('summary', sum);
  }
  private pause(): void {
    if (this.ui.screen !== 'none' || this.summary || this.world.s.phase !== 'play') return;
    this.ui.show('pause');
  }
  /** Escape / Start. Open screens handle their own Escape and stop the event before it gets here. */
  private escape(): void {
    if (this.ui.screen === 'pause') this.resume();
    else if (this.ui.screen === 'none') { if (this.inRun) this.pause(); else this.ui.show('pause'); }
  }
  /** Menus stop a solo run. Co-op and the lab keep running behind them. */
  private get frozen(): boolean { return this.inRun && !this.session && !LIVE.has(this.ui.screen); }
  private resume(): void { this.ui.show(this.atTitle ? 'title' : 'none'); }

  private applySettings(): void {
    const s = this.save.settings, m = this.params.mute ? 0 : s.master;
    this.audio.setVolumes(m, s.music, s.sfx);
    this.r?.setQuality(s.quality);
    this.input.trackpad = controls.trackpad = trackpadOn(s);
  }

  private hooks(): UIHooks {
    return {
      play: () => {
        this.atTitle = false;
        if (this.world.s.mode !== 'hub') this.enterHub();
        this.audio.setScene('hub');
        const first = !this.save.seenIntro; if (first) { this.save.seenIntro = true; this.persist(); }
        this.ui.show(first ? 'prologue' : 'shop'); // gear first, then the dive
      },
      save: () => this.save,
      commit: (s) => {
        this.save = sanitize(s); this.persist(); this.applySettings();
        if (this.world.s.mode === 'hub') this.world.setLoadout(0, structuredClone(this.save.loadout), this.save.level);
        this.lobby?.hello();
      },
      startRun: (loop) => this.requestRun(loop),
      pickOffer: (n) => { this.command = n; },
      reroll: () => { this.command = 4; },
      toHub: () => {
        const ended = this.summary;
        this.bank();
        if (this.inRun && this.lobby) this.lobby.leaveRun();
        this.atTitle = false;
        this.enterHub(); this.lobby?.hello();
        this.ui.show(ended ? 'shop' : 'none');
      },
      resume: () => this.resume(),
      sfx: (n) => this.audio.ui(n),
      net: {
        hostCreate: async () => { this.leaveNet(); const t = new WebRtcTransport(); this.rtc = t; this.openLobby(t, true); return this.guard(t.createOffer()); },
        hostAccept: async (code) => { if (!this.rtc) throw new Error('Create an invite first.'); return this.guard(this.rtc.acceptAnswer(code), false); },
        join: async (offer) => { this.leaveNet(); const t = new WebRtcTransport(); this.openLobby(t, false); return this.guard(t.answer(offer)); },
        tabHost: () => { this.leaveNet(); this.openLobby(new BroadcastChannelTransport(true), true); this.netMsg = 'Open the game in a second tab and join from there.'; },
        tabJoin: () => { this.leaveNet(); this.openLobby(new BroadcastChannelTransport(false), false); this.netMsg = 'Looking for a hosting tab.'; },
        lab: (l, j, p) => this.startLab(l, j, p),
        leave: () => { this.leaveNet(); if (this.inRun) this.soloFromHere('You left the co-op link.'); },
        status: () => this.netStatus(),
      },
    };
  }

  private requestRun(loop: number): void {
    const l = isInt(loop, 0, this.save.maxLoop) ? loop : 0;
    if (this.lobby?.ready) { this.lobby.requestStart(this.takeSeed(), l); return; }
    this.atTitle = false;
    this.beginRun({ seed: this.takeSeed(), mode: 'run', loop: l, floor: this.params.floor, players: [this.me()] });
  }

  // ───────────────────────── co-op ─────────────────────────
  private async guard<T>(p: Promise<T>, fatal = true): Promise<T> {
    try { return await p; } catch (e) { this.netMsg = e instanceof Error ? e.message : String(e); if (fatal) { this.leaveNet(); this.netError = true; } throw e; }
  }
  private openLobby(t: Transport, host: boolean): void {
    this.netError = false; this.netMsg = 'Waiting for your partner.';
    const lobby = new Lobby(t, host, {
      me: () => this.me(),
      say: (m, bad) => { this.netMsg = m; this.ui.toast(m, bad ? '#ff7a5a' : '#59f0d8'); },
      begin: (cfg, local, epoch) => {
        this.bank(); this.dropSession(); this.atTitle = false;
        this.beginRun(cfg, local);
        this.session = new RollbackSession(this.world, { local, epoch, send: (d) => t.send(d) });
        const s = this.session; t.onData = (d) => s.receive(d);
        this.netMsg = '';
      },
      partnerLeft: () => { if (this.session) this.soloFromHere('Your partner went back to the Stall.'); },
      closed: (why) => {
        if (this.lobby !== lobby) return;
        this.lobby = null; this.rtc = null; this.netError = true; this.netMsg = 'Link closed: ' + why + '.';
        this.ui.toast(this.netMsg, '#ff7a5a');
        if (this.session) this.soloFromHere('An echo takes over for your partner.');
      },
    });
    this.lobby = lobby;
  }
  private leaveNet(): void {
    const l = this.lobby; this.lobby = null; this.rtc = null; this.netError = false; this.netMsg = '';
    if (l) l.close();
  }
  /** the run goes on; a bot takes the partner's character */
  private soloFromHere(msg: string): void {
    const s = this.session;
    if (!s || s.state === 'detached') return;
    const other = 1 - this.local, bot = new Bot(other, this.local), w = this.world;
    s.detach(() => bot.next(w));
    if (this.lab) { this.lab.link.close(); this.lab = null; }
    this.ui.toast(msg, '#ffb45a');
  }
  private startLab(latencyMs: number, jitterMs: number, lossPct: number): void {
    const c = (v: number, hi: number): number => Math.min(hi, Math.max(0, Number(v) || 0));
    const quality = { latencyMs: c(latencyMs, 400), jitterMs: c(jitterMs, 200), lossPct: c(lossPct, 60) };
    if (this.lab) { this.lab.mine.tune(quality); return; } // sliders act on the running lab
    this.leaveNet(); this.bank(); this.dropSession(); this.atTitle = false;
    const cfg: RunConfig = { seed: this.takeSeed(), mode: 'run', loop: 0, floor: this.params.floor, players: [this.me(), this.me()] };
    const [a, b] = LoopbackTransport.pair(quality);
    this.beginRun(cfg, 0);
    this.session = new RollbackSession(this.world, { local: 0, send: (d) => a.send(d) });
    const mine = this.session, world = new World(structuredClone(cfg));
    const peer = new RollbackSession(world, { local: 1, send: (d) => b.send(d) });
    a.onData = (d) => mine.receive(d); b.onData = (d) => peer.receive(d);
    this.lab = { world, session: peer, bot: new Bot(1, 0), link: b, mine: a };
    this.ui.toast('Rollback lab: your partner is a bot on a simulated bad connection.', '#59f0d8');
  }
  private netStatus(): NetStatus {
    const st = this.session?.stats;
    let mode: NetStatus['mode'] = 'off';
    if (this.session?.state === 'desync') mode = 'desync';
    else if (this.lab) mode = 'lab';
    else if (this.lobby) mode = this.lobby.state;
    else if (this.netError) mode = 'error';
    return { mode, ping: Math.round(st?.ping ?? 0), rollbacks: st?.rollbacks ?? 0, maxDepth: st?.maxDepth ?? 0, delay: this.session?.delay ?? 0, ahead: Math.round((st?.ahead ?? 0) * 10) / 10, msg: this.netMsg };
  }

  // ───────────────────────── frame ─────────────────────────
  /** returns false when the simulation stood still */
  tick(): boolean {
    const p = this.world.s.players[this.local];
    const free = this.ui.screen === 'none' && !this.atTitle;
    let inp = this.input.sample(p ? { x: p.x, y: p.y - 3 } : null, (x, y) => this.view.screenToWorld(x, y), free);
    if (this.frozen) return false;
    if (p && free && this.input.assisted) inp = { b: inp.b, a: this.assist.aim(this.world.s, this.world.grid, p, inp), c: inp.c };
    if (this.bot && this.inRun) inp = this.bot.next(this.world);
    if (this.command) inp = { b: inp.b, a: inp.a, c: this.command };
    const t0 = performance.now();
    const ran = this.simulate(inp);
    this.simMs += (performance.now() - t0 - this.simMs) * 0.1;
    if (ran) { this.command = 0; this.afterTick(); }
    return ran;
  }
  private simulate(inp: PInput): boolean {
    let ev: SimEvent[];
    if (this.session) {
      const s = this.session;
      if (this.lab) {
        this.lab.mine.poll(); this.lab.link.poll();
        this.lab.session.tick(this.lab.bot.next(this.lab.world));
      }
      const res = s.tick(inp);
      if (s.state === 'disconnected') this.soloFromHere('Connection lost. An echo takes over for your partner.');
      else if (s.state === 'desync') {
        console.error('desync near frame', s.frame);
        this.lobby?.leaveRun(); this.soloFromHere('The two timelines diverged. An echo takes over for your partner.');
      }
      if (res !== 'advanced') return false;
      ev = s.events;
    } else {
      this.world.step(this.world.s.players.map((_, i) => (i === this.local ? inp : NO_INPUT)));
      ev = this.world.events;
    }
    if (this.params.god && !this.session) for (const p of this.world.s.players) if (p.hp > 0) p.hp = p.stats.maxHp;
    if (ev.length) { this.view.onEvents(ev, this.world, this.local); this.audio.onEvents(ev, this.world, this.local); this.onEvents(ev); }
    return true;
  }
  private onEvents(ev: SimEvent[]): void {
    for (const e of ev) {
      if (e.t !== 'interact' || (e.who ?? 0) !== this.local || this.inRun || this.atTitle || this.ui.screen !== 'none') continue;
      if (e.s === 'shop' || e.s === 'forge' || e.s === 'net') this.ui.show(e.s);
      else if (e.s === 'gate') this.requestRun(this.save.loop);
    }
  }
  private afterTick(): void {
    const s = this.world.s;
    if (this.ui.screen === 'title' && !this.atTitle) { this.atTitle = true; this.audio.setScene('title'); } // pause menu → quit to title
    if (!this.inRun) return;
    const me = s.players[this.local];
    if (s.floor !== this.bankedFloor) { this.bankedFloor = s.floor; this.bank(); }
    if (s.floorTick > 120 && s.floor < FLOORS) pregen(s.seed, s.floor + 1, s.loop);
    if (s.phase === 'reward' && !me.picked) {
      if (this.ui.screen === 'none') this.ui.show('reward');
    } else if (this.ui.screen === 'reward') {
      this.ui.show('none');
      if (s.phase === 'reward' && this.pickedFor !== s.floor) { this.pickedFor = s.floor; this.ui.toast('Waiting for your partner to choose.', '#59f0d8'); }
    }
    if ((s.phase === 'dead' || s.phase === 'won') && !this.summary) {
      if (this.endT++ === 0) this.audio.setScene(s.phase === 'won' ? 'win' : 'dead');
      if (this.endT > END_DELAY) this.finish(s.phase === 'won');
    } else if (s.phase === 'play' && this.endT) { this.endT = 0; this.audio.setScene('run'); } // a predicted death was rolled back
  }
  private render(alpha: number, dtMs: number): void {
    if (dtMs > 0) this.fps += (1000 / dtMs - this.fps) * 0.05;
    this.autoQuality(dtMs);
    this.view.render(this.world, alpha, dtMs, this.local, this.save.settings);
    this.audio.update(this.world, this.local, dtMs);
    this.ui.updateHud(this.atTitle || this.summary ? null : this.world, this.local,
      { fps: this.fps, simMs: this.simMs, prompt: this.prompt(), net: this.netStatus(), debug: this.debug() });
  }
  private slowMs = 0;
  /** 4 s below 40 fps in play → one graphics step down, never up (the player can raise it again in Settings) */
  private autoQuality(dtMs: number): void {
    if (document.hidden || this.loop.hold || this.ui.screen !== 'none') { this.slowMs = 0; return; }
    this.slowMs = this.fps < 40 ? this.slowMs + dtMs : 0;
    const q = this.save.settings.quality;
    if (this.slowMs < 4000 || q === 0) return;
    this.slowMs = 0; this.fps = 60;
    this.save.settings.quality = (q - 1) as 0 | 1; this.r.setQuality(this.save.settings.quality); this.persist();
    this.ui.toast(`Graphics lowered to ${q === 2 ? 'Medium' : 'Low'} to keep the game smooth.`, '#ffb45a');
  }
  private prompt(): string | null {
    if (this.ui.screen !== 'none' || this.world.s.phase !== 'play') return null;
    const n = this.world.nearInteract(this.local);
    return n ? PROMPTS[n.type] ?? 'Use' : null;
  }
  private debug(): string[] {
    if (!this.save.settings.showDebug) return [];
    const now = performance.now();
    if (now - this.debugT < 200) return this.debugLines;
    this.debugT = now;
    const w = this.world, s = w.s, p = s.players[this.local], r = this.r.stats, out: string[] = [];
    let awake = 0; for (const a of w.grid.awake) if (a) awake++;
    out.push(`tick ${s.tick}  floor ${s.floor}  seed ${s.seed}  sim ${this.simMs.toFixed(2)} ms  awake chunks ${awake}`);
    out.push(`render ${r.ms.toFixed(2)} ms  draws ${r.draws}  lights ${r.lights}  enemies ${s.enemies.length}  projectiles ${s.projs.length}`);
    out.push(`player ${p.state}  x ${p.x.toFixed(1)}  y ${p.y.toFixed(1)}  coyote ${p.coyote}  jump buffer ${p.jumpBuf}  hitstop ${s.hitstop}`);
    const n = this.session?.stats;
    if (n) out.push(`frame ${this.session!.frame}  resimulated ${n.resimTicks}  last depth ${n.lastDepth}  stalls ${n.stalls}  skips ${n.skips}  checksums ok ${n.checks}`);
    const near = s.enemies.map((e) => ({ e, d: Math.abs(e.x - p.x) + Math.abs(e.y - p.y) })).sort((a, b) => a.d - b.d).slice(0, 4);
    for (const { e } of near) out.push(describeAI(e));
    return (this.debugLines = out);
  }
  /** test hook: run n ticks right now */
  step(n: number): void { for (let i = 0; i < n; i++) this.tick(); this.render(1, 16.7); }
  /** test hooks */
  get saveData(): SaveData { return this.save; }
  get player(): PlayerEnt { return this.world.s.players[this.local]; }
}
