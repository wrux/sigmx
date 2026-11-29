// The sequencer's song: sixteen bars of jungle in G minor, rendered into the page as signals.
//
// There are four patterns, A to D, each one bar of sixteenth notes, and a chain of sixteen pattern
// letters that plays in turn. A drum step is one number holding three digits:
//
//   units     level   0 off, 1 ghost, 2 hit, 3 accent
//   tens      roll    0 one hit, 1 two, 2 three, 3 four (a ratchet inside the step)
//   hundreds  chance  0 always, 1 75%, 2 50%, 3 25%
//
// so 2 is a plain hit and 13 an accent rolled twice. A bass step is a number of semitones above the
// bar's root, or null for a rest. The kit says how the plugin voices it all.

export const TRACKS = [
  { id: 'kick', label: 'Kick' },
  { id: 'snare', label: 'Snare' },
  { id: 'hat', label: 'Hat' },
  { id: 'open', label: 'Open hat' },
  { id: 'stab', label: 'Organ' },
  { id: 'bass', label: 'Sub' },
] as const;
export type Track = (typeof TRACKS)[number]['id'];
export type Pattern = Record<Track, (number | null)[]>;

/** How a bass step is labelled, by its semitones above the bar's root. */
export const INTERVALS: Record<string, string> = {
  '-2': '♭7↓',
  0: '1',
  3: '♭3',
  5: '4',
  7: '5',
  10: '♭7',
  12: '8',
};

const LEVEL: Record<string, number> = { '.': 0, o: 1, x: 2, X: 3 };
const CHANCE: Record<string, number> = { '': 0, '~': 1, '?': 2, ':': 3 };
/**
 * Drum steps from a string, one token per step: `.` off, `o` ghost, `x` hit, `X` accent, then
 * optionally a roll of 2–4 and a chance (`~` 75%, `?` 50%, `:` 25%). Spaces are ignored.
 */
const drums = (s: string) => {
  const steps = [...s.replace(/\s/g, '').matchAll(/([.oxX])([2-4])?([~?:])?/g)].map(
    ([, l, r, c]) => LEVEL[l] + 10 * (r ? Number(r) - 1 : 0) + 100 * CHANCE[c ?? ''],
  );
  if (steps.length !== 16) throw new Error(`sequencer: ${steps.length} steps in "${s}"`);
  return steps;
};
const notes = (s: string) => {
  const steps = s
    .trim()
    .split(/\s+/)
    .map((t) => (t === '.' ? null : Number(t)));
  if (steps.length !== 16) throw new Error(`sequencer: ${steps.length} bass steps in "${s}"`);
  return steps;
};
const SILENT = '.... .... .... ....';
const pattern = (p: Partial<Record<Exclude<Track, 'bass'>, string>> & { bass?: string }): Pattern => ({
  kick: drums(p.kick ?? SILENT),
  snare: drums(p.snare ?? SILENT),
  hat: drums(p.hat ?? SILENT),
  open: drums(p.open ?? SILENT),
  stab: drums(p.stab ?? SILENT),
  bass: notes(p.bass ?? '. . . . . . . . . . . . . . . .'),
});

export const SONG = {
  name: 'Jungle',
  bpm: 166,
  swing: 0.1,
  patterns: {
    // Break: just drums and sub, the way a jungle track drops.
    A: pattern({
      kick: 'x.x. .... ..x. .x..',
      snare: '.... x..o .o.. x.oo',
      hat: 'xoxo x.xo xoxo x.x.',
      open: '.... .... .... ..x.',
      bass: '0 . . . . . 0 . . . 3 . . . -2 .',
    }),
    // Skank: the organ comes in on every offbeat, the break gets choppier.
    B: pattern({
      kick: 'x.x. .... .xx. ....',
      snare: '.o.o x..o .o.o x2.ox',
      hat: 'xoxo xoxo x.xo x3oxo',
      open: '..x. .... .... ....',
      stab: '..x. ..o. ..x. ..o.',
      bass: '0 . . . . . . . 5 . . . 3 . -2 .',
    }),
    // Loose: hats and ghosts that only sometimes play, so no two passes match.
    C: pattern({
      kick: 'x... .... x... ....',
      snare: '.... x.o?. .o.o x.o?x',
      hat: 'x~x~x~x~ x~x~x~x~ x~x~x~x~ x~x~x~x~',
      stab: '..o. .... ..o. ....',
      bass: '0 . . . . . . . . . 7 . . . . .',
    }),
    // Roll: snare ratchets into the top.
    D: pattern({
      kick: 'x.x. .... .... ....',
      snare: '.... x..o x.oX X2oX3X4',
      hat: 'xoxo xoxo .... ....',
      bass: '0 . . . . . . . 3 . . . 7 . 12 .',
    }),
  },
  chain: ['A', 'A', 'B', 'D', 'A', 'A', 'B', 'D', 'C', 'C', 'C', 'D', 'B', 'B', 'A', 'D'],
  kit: {
    key: 31, // G1
    prog: [
      { name: 'Gm9', shift: 0, notes: [0, 3, 7, 10, 14] },
      { name: 'Gm9', shift: 0, notes: [0, 3, 7, 10, 14] },
      { name: 'E♭maj7', shift: -4, notes: [0, 4, 7, 11] },
      { name: 'F6/9', shift: -2, notes: [0, 4, 9, 14] },
    ],
    kick: { from: 160, to: 50, sweep: 0.035, decay: 0.24, drive: 1.6 },
    snare: { tone: 232, decay: 0.13, snap: 1.35 },
    hat: { decay: 0.032 },
    open: { decay: 0.2 },
    bass: { gate: 10 },
    space: { reverb: 0.38, delay: 0.12 },
  },
};

const LEVELS: Record<Track, number> = { kick: 0.9, snare: 0.82, hat: 0.72, open: 0.62, stab: 0.72, bass: 0.78 };
const PANS: Record<Track, number> = { kick: 0, snare: 0, hat: 0.18, open: -0.2, stab: -0.1, bass: 0 };

/** Everything the grid and the plugin read, as the page's starting signals. */
export const songSignals = () => ({
  bpm: SONG.bpm,
  swing: SONG.swing,
  pad: true,
  patterns: SONG.patterns,
  chain: SONG.chain,
  edit: 'A',
  kit: SONG.kit,
  mix: Object.fromEntries(TRACKS.map((t) => [t.id, { level: LEVELS[t.id], pan: PANS[t.id] }])),
});
