import type { RunConfig } from '../core/types';
import { NET_VERSION, parseMsg, type Msg, type PlayerCfg } from './protocol';
import type { Transport } from './transport';

export interface LobbyHooks {
  me(): PlayerCfg;
  /** both sides agreed: build the world and start simulating */
  begin(cfg: RunConfig, local: 0 | 1, epoch: number): void;
  say(msg: string, bad?: boolean): void;
  /** partner left the current run but the link is alive */
  partnerLeft(): void;
  closed(why: string): void;
}
/** Handshake on the reliable channel. Host is player 0 and picks seed, loop and start time. */
export class Lobby {
  state: 'waiting' | 'connected' = 'waiting';
  private partner: PlayerCfg | null = null;
  private pending: { cfg: RunConfig; epoch: number } | null = null;
  private epoch = 0;
  constructor(readonly link: Transport, readonly host: boolean, private h: LobbyHooks) {
    link.onReliable = (s) => this.recv(s);
    link.onClose = (why) => h.closed(why);
    link.onOpen = () => this.hello();
    if (link.open) this.hello();
  }
  get ready(): boolean { return this.partner !== null; }
  private tx(m: Msg): void { this.link.sendReliable(JSON.stringify(m)); }
  /** also call after every loadout change */
  hello(): void { if (this.link.open) this.tx({ t: 'hello', v: NET_VERSION, p: this.h.me() }); }

  requestStart(seed: number, loop: number): void {
    if (!this.partner) { this.h.say('Still waiting for your partner.'); return; }
    if (!this.host) { this.tx({ t: 'ask' }); this.h.say('Asked the host to open the gate.'); return; }
    this.epoch = (this.epoch + 1) & 255;
    const cfg: RunConfig = { seed, mode: 'run', loop, floor: 1, players: [this.h.me(), this.partner] };
    this.pending = { cfg, epoch: this.epoch };
    this.tx({ t: 'start', epoch: this.epoch, cfg });
  }
  leaveRun(): void { this.tx({ t: 'leave' }); }
  close(): void { this.link.onClose = () => {}; this.link.close(); }

  private recv(raw: string): void {
    const m = parseMsg(raw);
    if (!m) { this.h.say('Ignored a malformed message from your partner.', true); return; }
    switch (m.t) {
      case 'hello': {
        if (m.v !== NET_VERSION) { this.close(); this.h.closed('partner runs a different game version'); return; }
        const first = !this.partner;
        this.partner = m.p; this.state = 'connected';
        if (first) this.h.say(this.host ? 'Partner connected. Open the gate when both are ready.' : 'Connected. The host opens the gate.');
        return;
      }
      case 'start':
        if (this.host || !this.partner) return;
        this.tx({ t: 'ready', epoch: m.epoch });
        this.h.begin(m.cfg, 1, m.epoch); return;
      case 'ready': {
        const p = this.pending;
        if (!this.host || !p || p.epoch !== m.epoch) return;
        this.pending = null; this.h.begin(p.cfg, 0, p.epoch); return;
      }
      case 'ask': if (this.host) this.h.say('Your partner is ready at the gate.'); return;
      case 'leave': this.h.partnerLeft(); return;
    }
  }
}
