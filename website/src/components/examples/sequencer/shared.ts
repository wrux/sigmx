// What the sequencer's plugin and its lazily loaded engine both need: the tracks, the step encoding
// and a couple of readers. Kept tiny, because it ships in the main bundle with the plugin.

export const DRUMS = ['kick', 'snare', 'hat', 'open', 'stab'] as const;
export const TRACKS = [...DRUMS, 'bass'] as const;
export type Track = (typeof TRACKS)[number];
export type Steps = (number | null)[];
export const BASS_CYCLE = [null, 0, 3, 5, 7, 10, 12];
const CHANCE = [1, 0.75, 0.5, 0.25];

export interface Kit {
  /** MIDI note of the key's root, in the bass register. Bass notes are kept in its natural minor. */
  key: number;
  /** One chord per bar, looping: its name, its root in semitones from the key's, and its notes above that root. */
  prog: { name: string; shift: number; notes: number[] }[];
  kick: { from: number; to: number; sweep: number; decay: number; drive: number };
  snare: { tone: number; decay: number; snap: number };
  hat: { decay: number };
  open: { decay: number };
  /** How long a bass note holds, in steps, unless the next one takes over. */
  bass: { gate: number };
  /** Reverb and delay sends, 0–1. */
  space: { reverb: number; delay: number };
}

/** A signal's value as plain data, out of the store's proxies. */
export const plain = (v: any) => (v == null ? v : JSON.parse(JSON.stringify(v)));
/** A number from a signal, or the fallback. */
export const n = (v: unknown, fallback: number) =>
  v !== '' && v != null && Number.isFinite(Number(v)) ? Number(v) : fallback;

/** A drum step's number as its level (0 off, 1 ghost, 2 hit, 3 accent), hits 1–4, and the chance it plays. */
export const decode = (v: number) => ({
  level: v % 10,
  hits: (Math.floor(v / 10) % 10) + 1,
  chance: CHANCE[Math.floor(v / 100)] ?? 1,
});
