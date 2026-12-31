import { keyScale } from './midi-effects';
import type { Instrument, SongNote } from './song-format';

/**
 * Music's starter clips: beats, bass lines, chord progressions and arpeggios made for Mobius, shown under Clips in the
 * Browser (Live 12 manual, 5 "Working with the Browser": its Clips label lists MIDI clips to drop on a track). Every
 * clip but a beat is written in scale steps and made in the song's key when it is used, so a progression is the same
 * shape in any key: a chord on step 0 is the key's own triad, major or minor as the key has it.
 */
export type StarterKind = 'beat' | 'bass' | 'chords' | 'arp' | 'melody';
export interface StarterClip {
  id: string;
  name: string;
  kind: StarterKind;
  /** The instrument a new track for it gets, and its Library sound when it has one. */
  instrument: Instrument;
  sound?: string;
  /** How long it is, in 4/4 bars. */
  bars: number;
  /** How it sounds, for the Browser's tags. */
  character: string[];
}

/** Drum notes (song-format: 36 kick, 38 snare, 42 closed hat, 46 open hat, 39 clap, 45 tom). */
const DRUM: Record<string, number> = { k: 36, s: 38, h: 42, o: 46, c: 39, t: 45 };

/**
 * A beat as rows of sixteenths, one character a step: x a hit, o a quiet one (a ghost note), . nothing. Rows repeat
 * to fill the clip, so a one-bar row in a two-bar clip plays twice.
 */
type Rows = Partial<Record<keyof typeof DRUM, string>>;
const BEATS: Record<string, Rows> = {
  'four-floor': { k: 'x...x...x...x...', c: '....x.......x...', h: '..x...x...x...x.', o: '..............x.' },
  backbeat: { k: 'x.......x.x.....', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' },
  'half-time': { k: 'x.........x.....', s: '........x.......', h: 'x.x.x.x.x.x.x.x.' },
  breakbeat: { k: 'x.........x..x..', s: '....x..o.o..x..o', h: 'x.x.x.x.x.x.x.x.' },
  'rolling-hats': { k: 'x......x..x.....', s: '........x.......', h: 'xxxoxxxoxxoxxxxx' },
  house: { k: 'x...x...x...x...', c: '....x.......x...', o: '..x...x...x...x.', h: 'o..oo..oo..oo..o' },
  'tom-fill': { k: 'x...............', t: '....x.x.xx.xxxx.', c: '............x...' },
};

/** Bass lines and melodies: [scale step (0 the root), start in beats, length in beats], over the clip's bars. */
type Line = [number, number, number][];
const eighths = (steps: number[], len = 0.4): Line => steps.map((s, i) => [s, i * 0.5, len]);
/** The chords of the French house clips, a bar each, by scale step. */
const DISCO_ROOTS = [5, 6, 0, 0];
const LINES: Record<string, { octave: number; notes: Line }> = {
  'root-pulse': { octave: 2, notes: eighths([0, 0, 0, 0, 0, 0, 0, 0, 5, 5, 5, 5, 3, 3, 4, 4]) },
  'octave-bounce': { octave: 2, notes: eighths([0, 7, 0, 7, 0, 7, 0, 7, 5, 12, 5, 12, 4, 11, 4, 11]) },
  walking: { octave: 2, notes: [0, 2, 4, 5, 3, 5, 6, 4].map((s, i): [number, number, number] => [s, i, 0.9]) },
  'off-beat': { octave: 2, notes: [[0, 0.5, 0.4], [0, 1.5, 0.4], [0, 2.5, 0.4], [2, 3.5, 0.4], [5, 4.5, 0.4], [5, 5.5, 0.4], [4, 6.5, 0.4], [4, 7.5, 0.4]] },
  hook: { octave: 5, notes: [[4, 0, 0.5], [2, 0.5, 0.5], [4, 1, 1], [5, 2.5, 0.5], [4, 3, 1], [2, 4, 0.5], [1, 4.5, 0.5], [0, 5, 2]] },
  // Four bars under the chords of `filter-disco`: each bar's root in sixteenths, up an octave and round its seventh.
  'funk-line': { octave: 1, notes: DISCO_ROOTS.flatMap((root, bar) => ([[0, 0, 0.4], [0, 0.75, 0.2], [7, 1, 0.2], [0, 1.5, 0.35], [0, 2.25, 0.2], [4, 2.5, 0.2], [7, 2.75, 0.2], [6, 3.25, 0.2], [4, 3.5, 0.2], [2, 3.75, 0.2]] as Line).map(([s, at, len]): [number, number, number] => [root + s, bar * 4 + at, len])) },
  'robot-hook': { octave: 4, notes: [[4, 0, 0.7], [4, 0.75, 0.2], [2, 1, 0.45], [4, 1.5, 0.95], [6, 2.5, 0.45], [4, 3, 0.9], [2, 4.5, 0.45], [1, 5, 0.45], [2, 5.5, 0.45], [0, 6, 1.7], [4, 8, 0.7], [4, 8.75, 0.2], [2, 9, 0.45], [4, 9.5, 0.95], [7, 10.5, 0.45], [6, 11, 0.9], [4, 12.5, 0.45], [2, 13, 0.45], [1, 13.5, 0.45], [0, 14, 1.7]] },
  'filter-disco': { octave: 4, notes: DISCO_ROOTS.flatMap((root, bar) => ([[0, 0.55], [0.75, 0.25], [1.5, 0.4], [2, 0.22], [2.5, 0.25], [2.75, 0.25], [3.5, 0.4]] as const).flatMap(([at, len]) => [0, 2, 4, 6].map((s): [number, number, number] => [(root > 3 ? root - 7 : root) + s, bar * 4 + at, len]))) },
  'call-answer': { octave: 5, notes: [[0, 0, 0.5], [2, 0.5, 0.5], [4, 1, 1.5], [7, 4, 0.5], [6, 4.5, 0.5], [4, 5, 0.5], [2, 5.5, 0.5], [0, 6, 1.5]] },
};

/** Progressions: a chord a bar, by the scale step it is built on. */
const PROGRESSIONS: Record<string, number[]> = {
  'four-chord': [0, 4, 5, 3],
  'night-drive': [0, 5, 2, 6],
  'slow-lift': [3, 4, 0, 0],
  circle: [0, 3, 6, 2],
};

export const STARTER_CLIPS: readonly StarterClip[] = [
  { id: 'four-floor', name: 'Four on the Floor', kind: 'beat', instrument: 'drums', bars: 1, character: ['Hard'] },
  { id: 'backbeat', name: 'Backbeat', kind: 'beat', instrument: 'drums', bars: 1, character: ['Warm'] },
  { id: 'half-time', name: 'Half Time', kind: 'beat', instrument: 'drums', bars: 1, character: ['Dark', 'Soft'] },
  { id: 'breakbeat', name: 'Breakbeat', kind: 'beat', instrument: 'drums', bars: 1, character: ['Hard', 'Bright'] },
  { id: 'rolling-hats', name: 'Rolling Hats', kind: 'beat', instrument: 'drums', bars: 1, character: ['Bright'] },
  { id: 'house', name: 'House Beat', kind: 'beat', instrument: 'drums', sound: 'drums:house', bars: 1, character: ['Hard', 'Bright'] },
  { id: 'tom-fill', name: 'Tom Fill', kind: 'beat', instrument: 'drums', bars: 1, character: ['Hard'] },
  { id: 'root-pulse', name: 'Root Pulse', kind: 'bass', instrument: 'bass', sound: 'sound:round-bass', bars: 2, character: ['Warm'] },
  { id: 'octave-bounce', name: 'Octave Bounce', kind: 'bass', instrument: 'bass', sound: 'sound:saw-bass', bars: 2, character: ['Bright', 'Hard'] },
  { id: 'walking', name: 'Walking Bass', kind: 'bass', instrument: 'bass', sound: 'sound:sub-bass', bars: 2, character: ['Soft', 'Warm'] },
  { id: 'off-beat', name: 'Off-Beat Bass', kind: 'bass', instrument: 'bass', sound: 'sound:round-bass', bars: 2, character: ['Bright'] },
  { id: 'funk-line', name: 'Funk Line', kind: 'bass', instrument: 'bass', sound: 'sound:funk-bass', bars: 4, character: ['Warm', 'Hard'] },
  { id: 'four-chord', name: 'Four Chords', kind: 'chords', instrument: 'piano', sound: 'sound:electric-keys', bars: 4, character: ['Warm', 'Bright'] },
  { id: 'night-drive', name: 'Minor Drift', kind: 'chords', instrument: 'pad', sound: 'sound:dark-pad', bars: 4, character: ['Dark', 'Wide'] },
  { id: 'slow-lift', name: 'Slow Lift', kind: 'chords', instrument: 'pad', sound: 'sound:string-pad', bars: 4, character: ['Soft', 'Wide'] },
  { id: 'filter-disco', name: 'Filtered Disco Loop', kind: 'chords', instrument: 'lead', sound: 'sound:filter-disco', bars: 4, character: ['Warm', 'Wide'] },
  { id: 'circle', name: 'Circle Progression', kind: 'chords', instrument: 'piano', sound: 'sound:felt-keys', bars: 4, character: ['Warm', 'Soft'] },
  { id: 'arp-rise', name: 'Rising Arp', kind: 'arp', instrument: 'lead', sound: 'sound:pluck', bars: 2, character: ['Bright'] },
  { id: 'arp-fall', name: 'Falling Arp', kind: 'arp', instrument: 'lead', sound: 'sound:pluck', bars: 2, character: ['Bright', 'Soft'] },
  { id: 'hook', name: 'Hook', kind: 'melody', instrument: 'lead', sound: 'sound:soft-lead', bars: 2, character: ['Warm'] },
  { id: 'robot-hook', name: 'Robot Hook', kind: 'melody', instrument: 'lead', sound: 'sound:robot-lead', bars: 4, character: ['Hard', 'Bright'] },
  { id: 'call-answer', name: 'Call and Answer', kind: 'melody', instrument: 'lead', sound: 'sound:square-lead', bars: 2, character: ['Bright'] },
];

/** The Browser's Type tag for each kind. */
export const STARTER_TYPE: Record<StarterKind, string> = { beat: 'Drums', bass: 'Bass', chords: 'Keys', arp: 'Pluck', melody: 'Lead' };

/** The MIDI note of scale step `step` (any whole number, past 6 into the next octave) in `key`, from octave `octave`. */
export function stepPitch(key: string, step: number, octave: number): number {
  const { base, notes } = keyScale(key);
  const n = notes.length;
  const at = ((step % n) + n) % n;
  return 12 * (octave + 1) + base + notes[at]! + 12 * Math.floor(step / n);
}

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** A starter clip's notes in `key`, `bars` 4/4 bars of them, in its own beats; nothing for an id it doesn't know. */
export function starterNotes(id: string, key: string): SongNote[] {
  const clip = STARTER_CLIPS.find((c) => c.id === id);
  if (!clip) return [];
  const beats = clip.bars * 4;
  const out: SongNote[] = [];
  const rows = BEATS[id];
  if (rows) {
    for (const [drum, row] of Object.entries(rows) as [keyof typeof DRUM, string][]) {
      for (let step = 0; step < beats * 4; step++) {
        const ch = row[step % row.length];
        if (ch === 'x' || ch === 'o') out.push({ pitch: DRUM[drum]!, start: r4(step / 4), length: 0.25, velocity: ch === 'o' ? 0.45 : drum === 'h' && step % 2 ? 0.6 : 0.85 });
      }
    }
  }
  const line = LINES[id];
  if (line) {
    const span = Math.max(...line.notes.map(([, s, l]) => s + l));
    const pass = Math.ceil(span / 4) * 4;
    for (let from = 0; from < beats; from += pass) {
      for (const [step, start, length] of line.notes) if (from + start < beats) out.push({ pitch: stepPitch(key, step, line.octave), start: r4(from + start), length, velocity: 0.8 });
    }
  }
  const chords = PROGRESSIONS[id];
  if (chords) {
    chords.forEach((root, bar) => {
      // Root, third and fifth around middle C (the higher roots an octave down, so the chords sit together), and the root below.
      for (const step of [root, root + 2, root + 4]) out.push({ pitch: stepPitch(key, step, 4) - (root > 3 ? 12 : 0), start: bar * 4, length: 3.9, velocity: 0.7 });
      out.push({ pitch: stepPitch(key, root, 3) - (root > 3 ? 12 : 0), start: bar * 4, length: 3.9, velocity: 0.6 });
    });
  }
  if (clip.kind === 'arp') {
    // Sixteenths up (or down) the key's triad and its octave, over the first and fifth steps' chords.
    const shape = [0, 2, 4, 7];
    const order = id === 'arp-fall' ? [...shape].reverse() : shape;
    for (let i = 0; i < beats * 4; i++) {
      const root = i < beats * 2 ? 0 : 4;
      out.push({ pitch: stepPitch(key, root + order[i % order.length]!, 4), start: r4(i / 4), length: 0.2, velocity: i % 4 === 0 ? 0.85 : 0.65 });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}
