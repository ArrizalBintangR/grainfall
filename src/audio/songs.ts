/** The score. Notes are written at pitch in each song's home key and transposed by the director.
 *  Steps are sixteenths. Theme: the "hourglass" motif (5 8 7 8 | 6 5 6 4 5) returns in every biome, waltzed in the hub and in major on a win. */
export type LayerId = 'pad' | 'bass' | 'arp' | 'melody' | 'pulse' | 'perc' | 'tension' | 'combat' | 'boss';
export const LAYERS: LayerId[] = ['pad', 'bass', 'arp', 'melody', 'pulse', 'perc', 'tension', 'combat', 'boss'];
export type SongId = 'title' | 'hub' | 'amber' | 'drowned' | 'kiln' | 'dead' | 'win';
export type Inst = 'oud' | 'harp' | 'kalimba' | 'musicbox' | 'fmbell' | 'glass' | 'felt' | 'mute';
export type LeadId = Inst | 'horn' | 'reed' | 'strings';

export interface Section {
  chords: string[];          // one per bar
  mel?: string[];            // alternatives; 'NOTE:steps' tokens, '-' rests, '|' ignored
  lead?: LeadId[];           // alternatives
  arp?: string[];            // per-bar alternation; hex digit = chord-tone index
  bass?: string[];           // R root, 5 fifth, 8 octave, b flat second, '-' hold, '.' rest
  drums?: 'none' | 'sparse' | 'full'; next?: string;
}
/** drum lines: digit = velocity, '.' rest; one string per alternating bar */
export type Kit = Record<string, string[]>;
export interface Song {
  id: SongId; bpm: number; steps: number; swing: number; scale: number[]; // pitch classes in home key
  arpInst: Inst; arpLo: number; bassLo: number; padLo: number; padCut: number; padGain: number;
  bassKind: 'round' | 'drive' | 'sub'; kit: Kit; combat: Kit; pulse: Kit; ost: string[]; /* combat string ostinato, chord-tone digits */
  fill: string; fillInst: string; sections: Record<string, Section>; form: [string, number][]; // calm-form weights
  /** layer → [silent below, full above, gain, gain when intensity = 1] */
  mix: Partial<Record<LayerId, [number, number, number, number]>>;
}
const DORIAN_D = [2, 4, 5, 7, 9, 11, 0], B_MIN = [11, 1, 2, 4, 6, 7, 9], E_PHR = [4, 5, 7, 9, 11, 0, 2], G_MAJ = [7, 9, 11, 0, 2, 4, 6], D_MIN = [2, 4, 5, 7, 9, 10, 0], D_MAJ = [2, 4, 6, 7, 9, 11, 1];

export const SONGS: Record<SongId, Song> = {
  title: {
    id: 'title', bpm: 66, steps: 16, swing: 0, scale: D_MIN, arpInst: 'harp', arpLo: 57, bassLo: 33, padLo: 53, padCut: 1000, padGain: 0.78, bassKind: 'sub',
    kit: {}, combat: {}, pulse: { tick: ['5...3...5...3...'] }, ost: [], fill: '', fillInst: 'tek',
    sections: {
      I: { chords: ['Dm9', 'Bbmaj7'], arp: ['................', '0...2...4...3...'], next: 'A' },
      A: { chords: ['Dm9', 'Bbmaj7', 'Fmaj7', 'C', 'Dm9', 'Bbmaj7', 'Gm9', 'Asus4'], lead: ['felt'],
        mel: ['A4:6 D5:6 C5:4 | D5:12 -:4 | A4:6 F5:6 E5:4 | E5:4 D5:4 C5:8 | A4:6 D5:6 C5:4 | D5:8 F5:4 E5:4 | D5:6 Bb4:6 A4:4 | A4:12 -:4'],
        arp: ['0...2...4...3...', '0..2..4..5..3.2.'], bass: ['R---------------'] },
      B: { chords: ['Gm9', 'C', 'Fmaj7', 'Bbmaj7', 'Gm9', 'Em7b5', 'Asus4', 'A'], lead: ['glass', 'felt'],
        mel: ['Bb4:4 D5:4 F5:8 | E5:6 D5:2 C5:8 | A4:4 C5:4 E5:8 | D5:12 -:4 | Bb4:4 D5:4 G5:8 | G5:6 F5:2 E5:8 | D5:8 E5:8 | C#5:12 -:4'],
        arp: ['0.1.2.3.4.3.2.1.', '0...2...4...3...'], bass: ['R---------------'] },
      C: { chords: ['Dm9', 'Bbmaj7', 'Dm9', 'Gm9'], arp: ['0..2..4..5..4...', '0...2...4...3...'], bass: ['R---------------'] },
    },
    form: [['A', 3], ['B', 2], ['C', 1]],
    mix: { pad: [0, 0, 1, 1], arp: [0, 0, 0.8, 0.8], melody: [0, 0, 1, 1], bass: [0, 0, 0.7, 0.7], pulse: [0, 0, 0.5, 0.5] },
  },
  hub: {
    id: 'hub', bpm: 96, steps: 12, swing: 0, scale: G_MAJ, arpInst: 'harp', arpLo: 59, bassLo: 40, padLo: 55, padCut: 1000, padGain: 0.7, bassKind: 'round',
    kit: { shaker: ['....3...3...', '....3...3.2.'], tek: ['............', '........3...'] }, combat: {}, pulse: { tick: ['5...3...3...'] }, ost: [], fill: '....2...4.3.', fillInst: 'tek',
    sections: {
      I: { chords: ['G', 'Cmaj7'], arp: ['....2...3...', '....2...4...'], bass: ['R-------....'], next: 'A' },
      A: { chords: ['G', 'Em7', 'Cmaj7', 'D', 'Bm7', 'Em7', 'Am7', 'D7', 'G', 'Em7', 'Cmaj7', 'Cm6', 'G', 'Am7', 'G', 'G'], lead: ['musicbox', 'kalimba'],
        mel: ['D5:4 G5:4 F#5:4 | G5:8 D5:4 | E5:4 D5:2 E5:2 C5:4 | D5:12 | D5:4 B5:4 A5:4 | G5:8 E5:4 | E5:4 F#5:2 G5:2 A5:4 | F#5:12 | D5:4 G5:4 F#5:4 | G5:8 B5:4 | C6:4 B5:2 A5:2 G5:4 | A5:4 G5:4 D#5:4 | D5:4 B4:4 G5:4 | E5:4 F#5:2 G5:2 A5:4 | G5:12 | -:12'],
        arp: ['....2...3...', '....2...4...', '..1.2...3.2.'], bass: ['R-------....', '5-------....'] },
      B: { chords: ['Cmaj7', 'Bm7', 'Am7', 'G', 'Cmaj7', 'Bm7', 'A7', 'D7'], lead: ['kalimba', 'felt', 'musicbox'],
        mel: ['E5:4 G5:4 C6:4 | B5:8 F#5:4 | E5:4 A5:4 G5:4 | D5:12 | E5:4 G5:4 C6:4 | D6:4 B5:4 F#5:4 | G5:4 E5:4 C#5:4 | D5:12'],
        arp: ['0.1.2.3.2.1.', '....2...3...'], bass: ['R-------....', 'R-------5---'] },
      C: { chords: ['Em7', 'Cmaj7', 'G', 'D', 'Em7', 'Cmaj7', 'Am7', 'D7'], lead: ['glass'],
        mel: ['B4:12 | E5:8 D5:4 | D5:12 | A4:12 | B4:8 G5:4 | E5:12 | C5:8 E5:4 | F#5:12'], arp: ['0.1.2.3.4.3.', '0.2.3.4.3.2.'], bass: ['R-----------'], drums: 'none' },
    },
    form: [['A', 3], ['B', 2], ['C', 1.4]],
    mix: { pad: [0, 0, 0.75, 0.75], arp: [0, 0, 0.8, 0.8], melody: [0, 0, 0.9, 0.9], bass: [0, 0, 0.8, 0.8], pulse: [0, 0, 0.4, 0.4], perc: [0, 0, 0.55, 0.55] },
  },
  amber: {
    id: 'amber', bpm: 94, steps: 16, swing: 0.13, scale: DORIAN_D, arpInst: 'oud', arpLo: 50, bassLo: 36, padLo: 53, padCut: 780, padGain: 0.85, bassKind: 'round',
    kit: { dum: ['9.....4.8.......', '9..5....8...3...'], tek: ['....6..3....7.3.', '....6.3...3.7..4'], shaker: ['3.5.3.5.3.5.3.53'], rim: ['................', '..........3...3.'] },
    combat: { taiko: ['9..5..7.9..5.7.5', '9..5..7.9.7.5.75'], taiko_h: ['..3.5..3..3.5.53', '..3.5..3.5.35.57'], clap: ['....8.......8...', '....8.......8..4'] },
    pulse: { tick: ['6...4...6...4...'] }, ost: ['0.00.0.00.0.0.00', '0.00.0.02.0.0.10'], fill: '....5.5.6.67.789', fillInst: 'taiko_h',
    sections: {
      I: { chords: ['Dm9', 'Dm9'], arp: ['0...2...1...3...', '0..2..1..3..2...'], drums: 'none', next: 'A' },
      A: { chords: ['Dm9', 'G', 'Fmaj7', 'C', 'Dm9', 'G', 'Am7', 'Dm7'], lead: ['kalimba', 'oud'],
        mel: ['A4:3 D5:3 C5:2 D5:8 | B4:3 A4:1 B4:2 G4:2 A4:6 -:2 | A4:3 D5:3 E5:2 F5:4 E5:2 D5:2 | C5:4 A4:2 G4:2 A4:6 -:2 | A4:3 D5:3 C5:2 D5:8 | B4:3 D5:1 B4:2 A4:2 G4:6 -:2 | A4:2 C5:2 E5:4 D5:2 C5:2 A4:2 G4:2 | A4:2 F4:2 E4:2 F4:2 D4:6 -:2',
          'A4:3 D5:3 C5:2 D5:8 | -:16 | A4:3 D5:3 E5:2 F5:8 | -:16 | D5:3 F5:3 E5:2 D5:8 | -:8 B4:2 D5:2 B4:2 A4:2 | G4:2 A4:2 C5:4 A4:8 | D4:16'],
        arp: ['0...2.1.3..2.1..', '0..2..1.3...2.4.'], bass: ['R-----5-R---8-5-', 'R-----5-R-------'] },
      B: { chords: ['Am7', 'Am7', 'G', 'Dm9', 'Fmaj7', 'C', 'Em7', 'Asus4'], lead: ['oud', 'kalimba', 'harp'],
        mel: ['-:4 E5:4 D5:2 C5:2 B4:4 | A4:8 -:8 | -:4 D5:4 C5:2 B4:2 A4:4 | F4:4 A4:8 -:4 | -:4 C5:4 A4:2 G4:2 F4:4 | G4:4 E4:8 -:4 | G4:3 B4:3 D5:2 E5:4 D5:4 | D5:6 B4:2 A4:6 -:2'],
        arp: ['0..1..2.3..2..1.', '0...3...2.1.2...'], bass: ['R-------5---R---', 'R-----8-5-------'] },
      C: { chords: ['Dm9', 'Bbmaj7', 'Dm9', 'Am7'], lead: ['harp', 'glass'], mel: ['D5:12 E5:4 | A4:16 | D5:6 C5:6 A4:4 | E4:12 -:4'], arp: ['0...2...4...3...', '................'], bass: ['R---------------'], drums: 'sparse' },
      X: { chords: ['Dm', 'Dm', 'Bb', 'C', 'Dm', 'Gm', 'Bb', 'A'], lead: ['horn'],
        mel: ['D4:6 F4:2 A4:8 | G4:3 F4:3 E4:2 D4:8 | D4:4 F4:4 Bb4:8 | A4:3 G4:3 E4:2 G4:8 | D5:6 C5:2 A4:8 | Bb4:6 A4:2 G4:8 | F4:4 G4:4 A4:4 Bb4:4 | A4:8 C#5:8'],
        arp: ['0.2.1.2.3.2.1.2.'], bass: ['R-R-R.R-R-R.8-5-', 'R-R-R.R-R-5.8-b-'] },
    },
    form: [['A', 3], ['B', 2.4], ['C', 1.2]],
    mix: { pad: [0, 0, 0.9, 0.7], arp: [0.04, 0.16, 0.85, 0.8], melody: [0, 0.05, 0.95, 0.6], bass: [0.08, 0.28, 0.9, 1], pulse: [0, 0, 0.55, 0.35], perc: [0.1, 0.34, 0.85, 0.9], tension: [0.34, 0.6, 0.6, 0.9], combat: [0.45, 0.72, 0.8, 1], boss: [0, 0, 1, 1] },
  },
  drowned: {
    id: 'drowned', bpm: 78, steps: 16, swing: 0, scale: B_MIN, arpInst: 'harp', arpLo: 59, bassLo: 33, padLo: 52, padCut: 820, padGain: 0.72, bassKind: 'sub',
    kit: { kick_soft: ['9.....3...7.....', '9.........7..3..'], rim: ['....4.......4.2.', '....4..2....4...'], shaker: ['2.3.2.3.2.3.2.3.'], drip: ['......4.........', '...........5..3.'] },
    combat: { taiko: ['9.....7...8..4..', '9..4..7...8..45.'], taiko_h: ['...3..3....3..34', '...3..3..3.3.345'], clap: ['....7.......8...'], shaker: ['4344434443444344'] },
    pulse: { drip: ['........3.......', '..............4.', '...3............', '................'] }, ost: ['0..0..0.0..0..0.', '0..0..0.0..1..2.'], fill: '........4.4.5.67', fillInst: 'taiko_h',
    sections: {
      I: { chords: ['Bsus2', 'Bm9'], arp: ['................', '0.....2.....4...'], drums: 'none', next: 'A' },
      A: { chords: ['Bsus2', 'Bm9', 'Gmaj9', 'Gmaj9', 'Em9', 'Em9', 'F#m7', 'Asus2'], lead: ['fmbell', 'glass'],
        mel: ['F#5:6 C#5:6 D5:4 | -:8 B4:8 | A4:6 F#5:6 E5:4 | D5:16 | G5:6 F#5:6 D5:4 | -:8 B4:8 | C#5:6 E5:6 A5:4 | F#5:12 -:4', 'F#5:16 | -:4 C#5:4 D5:8 | F#5:16 | -:4 D5:4 A4:8 | G5:16 | -:4 F#5:4 E5:8 | C#5:16 | B4:16'],
        arp: ['0..2..4..3..1.2.', '0..2..3..5..4...'], bass: ['R-----R---------', 'R-------5-----R-'] },
      B: { chords: ['Em9', 'Gmaj7', 'D', 'Asus2', 'Em9', 'Gmaj7', 'F#sus4', 'F#m7'], lead: ['glass', 'fmbell', 'felt'],
        mel: ['B4:4 E5:4 F#5:8 | D5:12 -:4 | A5:6 F#5:6 E5:4 | E5:8 B4:8 | G5:4 F#5:4 E5:8 | D5:6 B4:10 | C#5:8 B4:8 | C#5:12 -:4'],
        arp: ['0.2.4.2.0.2.4.2.', '0..2..4..3..1.2.'], bass: ['R-------R-----5-'] },
      C: { chords: ['Cmaj7', 'Bm9', 'Cmaj7', 'Bm9'], lead: ['fmbell'], mel: ['F#5:8 E5:8 | D5:16 | F#5:8 G5:8 | F#5:16'], arp: ['0.....3.....2...', '................'], bass: ['R---------------'], drums: 'sparse' },
      X: { chords: ['Bm', 'Bm', 'C', 'C', 'Bm', 'G', 'Em', 'F#'], lead: ['horn'],
        mel: ['B3:4 C#4:2 D4:2 F#4:8 | E4:3 D4:3 C#4:2 B3:8 | C4:4 E4:4 G4:8 | F#4:3 E4:3 D4:2 E4:8 | B4:6 A4:2 F#4:8 | G4:4 A4:4 B4:8 | G4:6 F#4:2 E4:8 | F#4:8 A#4:8'],
        arp: ['0.2.4.2.3.2.4.5.'], bass: ['R--R--R-R--R--8-', 'R--R--R-R--R--b-'] },
    },
    form: [['A', 3], ['B', 2.4], ['C', 1.6]],
    mix: { pad: [0, 0, 1, 0.8], arp: [0.05, 0.22, 0.7, 0.8], melody: [0, 0.05, 0.85, 0.55], bass: [0.02, 0.2, 1, 1], pulse: [0, 0, 0.7, 0.3], perc: [0.12, 0.36, 0.85, 0.9], tension: [0.32, 0.58, 0.7, 1], combat: [0.45, 0.72, 0.85, 1], boss: [0, 0, 1, 1] },
  },
  kiln: {
    id: 'kiln', bpm: 116, steps: 16, swing: 0, scale: E_PHR, arpInst: 'mute', arpLo: 52, bassLo: 35, padLo: 52, padCut: 620, padGain: 0.9, bassKind: 'drive',
    kit: { kick_ind: ['9.....7.9.......', '9.....7.9..4..5.'], snare_ind: ['....7.......7...', '....7.......7..3'], hat_ind: ['..5...5...5...5.', '..5..35...5.3.5.'], metal_hit: ['......4.........', '...3.......4..3.'], chain: ['................', '..............4.'] },
    combat: { taiko: ['9.5.7.5.9.5.7.55', '9.5.7.559.5.7.57'], anvil: ['....8.......9...', '....8.......9..5'], hat_ind: ['4344534443445344'], metal_hit: ['..5..5....5..5..', '..5..5..5.5..56.'] },
    pulse: { metal_hit: ['2...............', '................'], tick: ['4...4...4...4...'] }, ost: ['00.00.0.00.00.10', '00.00.0.00.0.0.2'], fill: '..5.5.5.6.7.8899', fillInst: 'metal_hit',
    sections: {
      I: { chords: ['Em', 'F'], bass: ['R.......R.....b.'], drums: 'sparse', next: 'A' },
      A: { chords: ['Em', 'Em', 'F', 'Em', 'Em', 'Dm', 'F', 'Em'], lead: ['reed', 'horn'],
        mel: ['E4:4 F4:2 E4:2 B3:8 | -:8 D4:4 E4:4 | F4:6 A4:2 G4:4 F4:4 | E4:12 -:4 | E4:4 F4:2 E4:2 B4:8 | A4:3 G4:3 F4:2 D4:8 | F4:4 G4:2 A4:2 C5:8 | B4:12 -:4', 'B3:3 E4:3 D4:2 E4:8 | -:16 | C4:3 F4:3 E4:2 F4:8 | -:16 | B3:3 E4:3 D4:2 G4:8 | F4:3 D4:3 F4:2 A4:8 | C5:4 A4:4 F4:8 | E4:16'],
        arp: ['0.1.0.2.0.1.0.3.', '0.1.0.2.0.3.2.1.'], bass: ['R.RR..R.RR.R..b.', 'R.RR..R.RR.R..8.'] },
      B: { chords: ['Am', 'F', 'G', 'Em', 'Am', 'F', 'Dm', 'E'], lead: ['horn', 'reed'],
        mel: ['A4:6 B4:2 C5:8 | A4:4 G4:4 F4:8 | G4:6 A4:2 B4:8 | G4:4 F4:4 E4:8 | C5:6 B4:2 A4:8 | F4:4 A4:4 C5:8 | D5:6 C5:2 A4:8 | G#4:12 -:4'],
        arp: ['0.2.1.2.0.2.1.3.'], bass: ['R.R.R.8.R.R.5.8.', 'R.RR..8.R.R.5.R.'] },
      C: { chords: ['Em', 'F', 'Em', 'F'], bass: ['R---------------'], arp: ['0.....1.....0...'], drums: 'sparse' },
      X: { chords: ['Em', 'F', 'G', 'F', 'Em', 'Am', 'F', 'E'], lead: ['horn'],
        mel: ['E4:3 B4:3 C5:2 B4:8 | A4:3 C5:3 A4:2 F4:8 | B4:3 D5:3 B4:2 G4:8 | A4:4 G4:4 F4:8 | E5:6 D5:2 B4:8 | C5:6 B4:2 A4:8 | A4:4 C5:4 F5:8 | E5:8 G#4:8'],
        arp: ['0123012301230123'], bass: ['RRR.RRR.RR8.RRb.', 'RRR.RRR.RR8.R58.'] },
    },
    form: [['A', 3], ['B', 2.4], ['C', 1]],
    mix: { pad: [0, 0, 0.9, 0.75], arp: [0.1, 0.25, 0.7, 0.75], melody: [0, 0.08, 0.7, 0.55], bass: [0.06, 0.22, 0.8, 0.95], pulse: [0, 0, 0.5, 0.2], perc: [0.1, 0.32, 0.75, 0.85], tension: [0.32, 0.58, 0.65, 0.9], combat: [0.45, 0.72, 0.75, 0.95], boss: [0, 0, 1, 1] },
  },
  dead: {
    id: 'dead', bpm: 54, steps: 16, swing: 0, scale: D_MIN, arpInst: 'harp', arpLo: 50, bassLo: 33, padLo: 50, padCut: 640, padGain: 0.8, bassKind: 'sub',
    kit: {}, combat: {}, pulse: { tick: ['4...............'] }, ost: [], fill: '', fillInst: 'tek',
    sections: {
      I: { chords: ['Dm'], next: 'A' },
      A: { chords: ['Dm9', 'Bbmaj7', 'Gm9', 'A'], lead: ['felt', 'glass'], mel: ['D5:6 C5:6 A4:4 | Bb4:12 -:4 | G4:6 A4:6 Bb4:4 | A4:16'], arp: ['0.....2.....3...', '................'], bass: ['R---------------'] },
      B: { chords: ['Bbmaj7', 'Fmaj7', 'Gm9', 'Dm9'], lead: ['glass'], mel: ['F5:8 D5:8 | C5:16 | Bb4:8 A4:8 | D4:16'], arp: ['0...2...4...3...'], bass: ['R---------------'] },
    },
    form: [['A', 2], ['B', 1]],
    mix: { pad: [0, 0, 1, 1], arp: [0, 0, 0.6, 0.6], melody: [0, 0, 0.9, 0.9], bass: [0, 0, 0.8, 0.8], pulse: [0, 0, 0.6, 0.6] },
  },
  win: {
    id: 'win', bpm: 100, steps: 16, swing: 0.08, scale: D_MAJ, arpInst: 'harp', arpLo: 57, bassLo: 38, padLo: 54, padCut: 1300, padGain: 0.9, bassKind: 'round',
    kit: { dum: ['9.....4.8.......', '9..5....8...3...'], tek: ['....6..3....7.3.'], shaker: ['3.5.3.5.3.5.3.53'] }, combat: {}, pulse: { tick: ['5...3...5...3...'] }, ost: [], fill: '....4.4.5.56.677', fillInst: 'tek',
    sections: {
      I: { chords: ['D', 'Gmaj7'], arp: ['0.1.2.3.4.3.2.1.'], bass: ['R---------------'], drums: 'none', next: 'A' },
      A: { chords: ['D', 'Bm7', 'Gmaj7', 'A', 'D', 'F#m7', 'Gmaj7', 'A'], lead: ['musicbox', 'strings', 'kalimba'],
        mel: ['A4:3 D5:3 C#5:2 D5:8 | B4:3 A4:1 B4:2 F#4:2 A4:8 | B4:3 D5:3 E5:2 D5:4 B4:4 | C#5:4 A4:4 E5:8 | F#5:6 E5:2 D5:8 | C#5:4 D5:2 C#5:2 A4:8 | B4:4 D5:4 G5:4 F#5:4 | E5:12 -:4'],
        arp: ['0.1.2.3.4.3.2.1.', '0..2..4.3..2..1.'], bass: ['R-----5-R---8-5-'] },
      B: { chords: ['Gmaj7', 'A', 'F#m7', 'Bm7', 'Gmaj7', 'A', 'D', 'D'], lead: ['strings', 'musicbox'],
        mel: ['D5:6 E5:2 F#5:8 | E5:4 C#5:4 A4:8 | C#5:6 D5:2 E5:8 | D5:4 C#5:4 B4:8 | B4:6 D5:2 G5:8 | F#5:4 E5:4 C#5:8 | D5:16 | -:16'],
        arp: ['0.1.2.3.4.3.2.1.'], bass: ['R-------5---8---'] },
    },
    form: [['A', 2], ['B', 1.4]],
    mix: { pad: [0, 0, 0.9, 0.9], arp: [0, 0, 0.75, 0.75], melody: [0, 0, 0.9, 0.9], bass: [0, 0, 0.8, 0.8], pulse: [0, 0, 0.4, 0.4], perc: [0, 0, 0.6, 0.6] },
  },
};

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const QUAL: Record<string, number[]> = {
  '': [0, 4, 7], m: [0, 3, 7], m7: [0, 3, 7, 10], m9: [0, 3, 7, 10, 14], maj7: [0, 4, 7, 11], maj9: [0, 4, 7, 11, 14], '7': [0, 4, 7, 10], m6: [0, 3, 7, 9],
  sus2: [0, 2, 7], sus4: [0, 5, 7, 10], m7b5: [0, 3, 6, 10],
};
export interface Chord { root: number; pcs: number[] }
export function parseChord(s: string): Chord {
  const m = /^([A-G])([#b]?)(.*)$/.exec(s); if (!m || !QUAL[m[3]]) throw new Error('chord ' + s);
  const root = (PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? 11 : 0)) % 12; return { root, pcs: QUAL[m[3]].map((q) => (root + q) % 12) };
}
export interface MelNote { step: number; len: number; midi: number }
export function parseMel(s: string): MelNote[] {
  const out: MelNote[] = []; let step = 0;
  for (const tok of s.split(/[\s|]+/)) {
    if (!tok) continue; const [n, l] = tok.split(':'), len = +l; const m = /^([A-G])([#b]?)(\d)$/.exec(n);
    if (m) out.push({ step, len, midi: PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (+m[3] + 1) * 12 }); else if (n !== '-') throw new Error('note ' + tok); step += len;
  }
  return out;
}
