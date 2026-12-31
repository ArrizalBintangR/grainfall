/** All story text shown in the game. Text only: nothing here may affect the simulation. The long version is in README.md. */
export const PROLOGUE = [
  'The great hourglass kept time for a whole city. Its clockmaker could not stand to see the last grain fall, so he reached in to stop it.',
  'The glass cracked, the city slid inside, and the grain never landed. It has been the last second ever since.',
  'You are Tallow, the city\'s lamplighter. Your hair burns so that your years do not, and it remembers what the glass has undone. You were one lamp short of finishing your round.',
];
/** one line per floor, under the floor name; index = floor */
export const FLOOR_LINES = ['',
  'The first streets to fall. Some of the lamps are still lit.', 'The archive kept bees, for the wax. The honey outlived them.', 'Something here is raising children out of dust.',
  'The water clocks stopped first. Somebody reported it.', 'The pipes should be blocked with silt. They have been licked clean.', 'Those lights under the water used to be streets.',
  'He is still making parts. Nobody has asked him what for.', 'Every glass blown here is a copy of the first one.', 'One lamp is left. It is behind him.'];
export interface BossStory { intro: string; phase: Record<number, string>; rewind?: string; dead: string; codex: string }
export const BOSS_STORY: Record<string, BossStory> = {
  boss_moth: {
    intro: 'She takes your lamp for a fire. She thinks you came to burn her children.',
    phase: { 2: 'She has caught fire. Her children fly to her: she is the brightest thing they have ever seen.' },
    dead: 'The dust settles. For the first time, some of it sleeps.',
    codex: 'Her eggs could not hatch in a second that would not end, so she wrapped them in the only thing that still moved. They hatched as dust. She has raised thousands, and none has ever grown up.',
  },
  boss_worm: {
    intro: 'It was bred to keep the pipes clear. You are something in the pipe.',
    phase: { 2: 'The tail tears free and goes on working without the head.' },
    dead: 'The pipes are quiet. Along its body, the street lamps go out one by one.',
    codex: 'The clockmaker bred it small and blind to eat silt. Then the sand stopped running out, and there was no end to the meal. It ate the silt, the pipes and the lower city. It is not angry. It is still doing its job.',
  },
  boss_clock: {
    intro: '"You are early. Everyone is early. I have not finished mending it."',
    phase: { 2: '"I have watched you lose every way there is."', 3: '"One second. I only ever wanted one more second."' },
    rewind: '"No. Not that one. Again."',
    dead: 'The last grain lands. Somewhere above, a clock strikes.',
    codex: 'He built the hourglass and he broke it. He went to the bottom to mend it and has been mending himself instead, one part at a time. Rill once reported a crack in the glass. The report is on his desk, unopened.',
  },
};
export const CODEX_STORY: [string, string][] = [
  ['The last second', 'A clockmaker tried to stop the last grain of the city\'s hourglass. The glass cracked and the city fell in. The sand still falls, and it buries whoever stands still.'],
  ['Tallow', 'Burns orange, burns fast. The lamplighter, one lamp short of finishing the round. They dive to light it.'],
  ['Rill', 'Burns blue, burns cold. They kept the water clocks, heard the crack first and reported it. Nobody came. They dive in co-op, and say it is not a rescue.'],
  ['The tailor', 'A moth who chose thread over flame. They sew coats for divers and never ask what happened to the last one.'],
];
/** boss chapters open once that floor has been cleared */
export const CODEX_BOSSES: [string, string, number][] = [['boss_moth', 'Mother of Dust', 3], ['boss_worm', 'The Siltworm', 6], ['boss_clock', 'The Horologist', 9]];
export const DEATH_LINES = [
  ['The sand carries you up. Someone at the Stall lights your hair again.', 'You had counted 212 steps. You will have to start over.', 'Out went the light. Up came the sand. Back to work.'],
  ['The sand carries you up. Your hair takes three matches: it burns cold.', 'You note the time of death. It is the same time as always.', 'Cold water, cold flame. You wake at the Stall and ask for the report.'],
];
export const WIN_LINES = [
  'For one breath the city hears a clock strike, and you light the last lamp. Then the glass turns over, as an hourglass does, and the sand starts again, heavier than before.',
  'For one breath the city hears a clock strike, and you read the name on the unopened report. It is his. Then the glass turns over, and the sand starts again, heavier than before.',
];
/** the tailor's greeting at the Stall */
export function tailorLine(s: { runs: number; bestFloor: number; wins: number }): string {
  const pick = (a: string[]): string => a[s.runs % a.length];
  if (s.wins > 0) return pick(['"It turned over, then. They always do. Shall I take that coat in?"', '"You smell of noon. Nobody has smelled of noon in a very long time."']);
  if (s.bestFloor > 6) return pick(['"I made his coat, you know. The right sleeve was always the better one."', '"He never paid for the sleeve. If you see him, do not mention it."']);
  if (s.bestFloor > 3) return pick(['"You came past the loft. No, I would rather you did not tell me."', '"Wool holds up in water. Divers less so."']);
  return s.runs ? pick(['"Back already. I shall not ask about the coat."', '"Same size? Good. You burned well, from what I could see."', '"I hatched on the third floor. We do not talk about it."']) : '"A new wick. Stand still, I need your shoulders. Grains first."';
}
/** Decides which boss line to show. Reads state, never events, so rewinding time or a network rollback cannot repeat or drop a line. */
export class BossNarrator {
  private key = ''; private said = new Set<string>(); private type = '';
  next(s: { seed: number; loop: number; floor: number; enemies: { type: string; boss: boolean; hp: number; bb: Record<string, unknown> }[] }): string | null {
    const key = `${s.seed}|${s.loop}|${s.floor}`; if (key !== this.key) { this.key = key; this.said.clear(); this.type = ''; }
    const e = s.enemies.find((x) => x.boss && x.hp > 0 && BOSS_STORY[x.type]);
    if (e) {
      if (!e.bb.awake) return null; const d = BOSS_STORY[this.type = e.type], ph = Number(e.bb.phase) || 1;
      if (ph === 1) return this.say('intro', d.intro);
      if (Number(e.bb.rew) > 0 && d.rewind) return this.say('rewind', d.rewind);
      return d.phase[ph] ? this.say('p' + ph, d.phase[ph]) : null;
    }
    return this.type ? this.say('dead', BOSS_STORY[this.type].dead) : null;
  }
  private say(k: string, t: string): string | null { if (this.said.has(k)) return null; this.said.add(k); return t; }
}
