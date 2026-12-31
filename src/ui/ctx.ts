import type { AudioEngine } from '../audio/audio';
import type { SaveData } from '../core/types';
import type { World } from '../sim/world';

export type Screen = 'none' | 'title' | 'shop' | 'forge' | 'reward' | 'summary' | 'pause' | 'settings' | 'net' | 'codex' | 'prologue' | 'help' | 'unsupported';
export type Sfx = Parameters<AudioEngine['ui']>[0];
export interface UIHooks {
  /** title → hub */
  play(): void;
  /** get / persist+apply (hub loadout refresh) */
  save(): SaveData; commit(s: SaveData): void;
  startRun(loop: number): void; pickOffer(n: 1 | 2 | 3): void; reroll(): void;
  toHub(): void; resume(): void; sfx(n: Sfx): void;
  net: { hostCreate(): Promise<string>; hostAccept(answer: string): Promise<void>; join(offer: string): Promise<string>;
    tabHost(): void; tabJoin(): void; lab(latencyMs: number, jitterMs: number, lossPct: number): void; leave(): void; status(): NetStatus };
}
export interface NetStatus { mode: 'off' | 'waiting' | 'connected' | 'lab' | 'error' | 'desync'; ping: number; rollbacks: number; maxDepth: number; delay: number; ahead: number; msg: string }
export interface RunSummary { won: boolean; floor: number; loop: number; ticks: number; kills: number; grains: number; xp: number; dmg: number; levelBefore: number; levelAfter: number; blessings: string[] }

export interface ScreenView {
  el: HTMLElement;
  /** Escape, gamepad B, or the close button */
  back?(): void;
  /** return true when handled */
  key?(e: KeyboardEvent): boolean;
  update?(world: World | null, localIdx: number, net: NetStatus): void;
  dispose?(): void;
  /** data-k of the element focused on open */
  focus?: string;
}
export interface Ctx {
  hooks: UIHooks;
  go(s: Screen, data?: unknown): void;
  /** reopen the screen that opened this one */
  prev(): void;
  close(): void;
  toast(msg: string, color?: string): void;
  world(): { w: World | null; idx: number };
}
