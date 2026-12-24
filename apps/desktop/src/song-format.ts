import { isSpeakTune, type SpeakTune } from '@mobius/shared';
import { followKey, readMidiEffects, type MidiEffect } from './midi-effects';
import { secondsAt } from './studio-tempo';
import { bend, lineAt } from './ui/automation-line';
import { readMoves, type Move } from './studio-perform';
import { FILTER_TYPES, LFO_SHAPES, newInstrumentDevice, parseDevice, PART_KINDS, type Device, type DevicePart, type PartSetting } from './device-format';
/**
 * A song is JSON, notes rather than sound, so the agent can read and write it like a score:
 *
 *     { "version": 2, "tempo": 112, "key": "A minor", "bars": 8,
 *       "tracks": [{ "id": "t1", "name": "Bass", "instrument": "bass", "color": "blue", "volume": 0.8,
 *         "clips": [{ "id": "c1", "start": 0, "length": 16,
 *           "notes": [{ "pitch": 45, "start": 0, "length": 1.5, "velocity": 0.9 }] }] }] }
 *
 * Bars are four beats. A clip's `start` and `length` are in beats from the start of the song, and its notes' `start`
 * from the clip's start (a track's `notes` in song time, as version 1 had them, are read into clips); `pitch` is a MIDI note
 * number (60 is middle C); `velocity` runs from 0 to 1. On a drums track the pitch picks the drum: 36 kick, 38 snare,
 * 42 closed hat, 46 open hat, 39 clap, 45 tom. Mobius writes notes, never audio over recordings.
 */
export type Instrument = 'piano' | 'bass' | 'pad' | 'lead' | 'drums' | 'string' | 'mallet' | 'breath' | 'electric' | 'wavetable' | 'fm' | 'analog' | 'device' | 'recorded';
export const INSTRUMENTS: Instrument[] = ['piano', 'bass', 'pad', 'lead', 'drums', 'string', 'mallet', 'breath', 'electric', 'wavetable', 'fm', 'analog', 'device', 'recorded'];
/** The modelled instruments, each with settings of its own in place of a `sound`. */
export const MODELLED = ['string', 'mallet', 'breath', 'electric', 'wavetable', 'fm', 'analog', 'recorded'] as const;
/** The instruments made of oscillators, with a `sound` to set: not drums (a kit), a modelled one (its own settings) or an instrument device. */
export type SynthInstrument = Exclude<Instrument, 'drums' | 'device' | (typeof MODELLED)[number]>;
export const isSynth = (i: Instrument): i is SynthInstrument => i !== 'drums' && i !== 'device' && !(MODELLED as readonly string[]).includes(i);
/** How a modelled string is set going (Live 12's Tension): plucked, struck or bowed. */
export const EXCITERS = ['pluck', 'hammer', 'bow'] as const;
export type Exciter = (typeof EXCITERS)[number];
/** The body around a string (string.rs): what it rings with, whatever note is played. */
export const WOODS = ['none', 'guitar', 'violin', 'cello', 'piano'] as const;
export type Wood = (typeof WOODS)[number];
/**
 * A string track's settings (crates/mobius-audio/src/string.rs): `decay` seconds for a low note to die away, `damping`
 * 0 bright to 1 dark, `position` where it is struck from the bridge (to 0.5, the middle), `tone` 0 soft to 1 hard.
 * `pair` is a second string that many cents away, `body` what it is built into, with how much of it is heard and its
 * size. For a bow: `grip` how hard it holds the string (0 only breathes on it), `vibrato`, `slide` the seconds a joined
 * note takes from the last, `shape` how much a player swells and leans on the notes, and `vary` how unlike each other they are.
 */
export interface StringSound {
  exciter: Exciter; decay: number; damping: number; position: number; tone: number;
  pair: number; body: Wood; bodyAmount: number; bodySize: number;
  grip: number; vibrato: number; slide: number; shape: number; vary: number;
}
export const STRING_DEFAULTS: StringSound = {
  exciter: 'pluck', decay: 3, damping: 0.4, position: 0.2, tone: 0.6,
  pair: 0, body: 'none', bodyAmount: 0.6, bodySize: 1,
  grip: 0, vibrato: 0.3, slide: 0.05, shape: 0.5, vary: 0,
};
export type StringKnob = Exclude<keyof StringSound, 'exciter' | 'body'>;
export const STRING_RANGE: Record<StringKnob, { lo: number; hi: number }> = {
  decay: { lo: 0.05, hi: 30 }, damping: { lo: 0, hi: 1 }, position: { lo: 0.02, hi: 0.5 }, tone: { lo: 0, hi: 1 },
  pair: { lo: 0, hi: 30 }, bodyAmount: { lo: 0, hi: 1 }, bodySize: { lo: 0.4, hi: 3 },
  grip: { lo: 0, hi: 1 }, vibrato: { lo: 0, hi: 1 }, slide: { lo: 0, hi: 1 }, shape: { lo: 0, hi: 1 }, vary: { lo: 0, hi: 1 },
};
/** How hard the bow holds when a string is first bowed: it catches and slips, as a real one does. */
export const BOW_GRIP = 0.85;
/** A string track's settings: its own, or the string's own. */
export const stringOf = (t: Pick<Track, 'instrument' | 'string'>): StringSound | null => (t.instrument === 'string' ? { ...STRING_DEFAULTS, ...t.string } : null);
/** The numbers of a modelled instrument from a song file, each in its range; one it doesn't name, or can't read, is the default's. */
function readKnobs<K extends string>(from: Record<string, unknown>, ranges: Record<K, { lo: number; hi: number }>, defaults: Record<K, number>): Record<K, number> {
  return Object.fromEntries((Object.keys(ranges) as K[]).map((k) => {
    const x = from[k], r = ranges[k];
    return [k, typeof x === 'number' && Number.isFinite(x) ? Math.min(r.hi, Math.max(r.lo, x)) : defaults[k]];
  })) as Record<K, number>;
}
const oneOf = <T extends string>(v: unknown, of: readonly T[], or: T): T => ((of as readonly unknown[]).includes(v) ? (v as T) : or);
/** A song file's string settings, each in range. */
export function readString(v: unknown): StringSound {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { exciter: oneOf(o.exciter, EXCITERS, STRING_DEFAULTS.exciter), body: oneOf(o.body, WOODS, STRING_DEFAULTS.body), ...readKnobs(o, STRING_RANGE, STRING_DEFAULTS) };
}
/** What a mallet strikes (Live 12's Collision): each rings at that body's own partials. */
export const RESONATORS = ['marimba', 'beam', 'membrane', 'plate', 'pipe', 'bell'] as const;
export type Resonator = (typeof RESONATORS)[number];
/** The body joined to the first, or none. */
export const SECOND_BODIES = ['none', ...RESONATORS] as const;
export type SecondBody = (typeof SECOND_BODIES)[number];
/**
 * A mallet track's settings (crates/mobius-audio/src/mallet.rs): `decay` seconds for the lowest partial to die away,
 * `material` 0 metal to 1 wood, `hardness` 0 a soft mallet to 1 a hard one, `position` where it is struck (to 0.5, the middle).
 * A `second` body can be joined on, `tune` semitones away with its own decay and material: `join` is how firmly they pull
 * on each other, `balance` which is heard, and `both` strikes the two. `noise` rubs them as well, `noiseTone` bright and
 * `noiseLength` seconds long, and `vary` is how unlike each strike is to the last.
 */
export interface MalletSound {
  resonator: Resonator; decay: number; material: number; hardness: number; position: number;
  second: SecondBody; tune: number; secondDecay: number; secondMaterial: number; join: number; balance: number; both: boolean;
  noise: number; noiseTone: number; noiseLength: number; vary: number;
}
export const MALLET_DEFAULTS: MalletSound = {
  resonator: 'marimba', decay: 1.2, material: 0.6, hardness: 0.5, position: 0.2,
  second: 'none', tune: 0, secondDecay: 2, secondMaterial: 0.3, join: 0.4, balance: 0.5, both: false,
  noise: 0, noiseTone: 0.5, noiseLength: 0.2, vary: 0,
};
export type MalletKnob = Exclude<keyof MalletSound, 'resonator' | 'second' | 'both'>;
export const MALLET_RANGE: Record<MalletKnob, { lo: number; hi: number }> = {
  decay: { lo: 0.05, hi: 20 }, material: { lo: 0, hi: 1 }, hardness: { lo: 0, hi: 1 }, position: { lo: 0.02, hi: 0.5 },
  tune: { lo: -36, hi: 36 }, secondDecay: { lo: 0.05, hi: 20 }, secondMaterial: { lo: 0, hi: 1 }, join: { lo: 0, hi: 1 }, balance: { lo: 0, hi: 1 },
  noise: { lo: 0, hi: 1 }, noiseTone: { lo: 0, hi: 1 }, noiseLength: { lo: 0.005, hi: 10 }, vary: { lo: 0, hi: 1 },
};
/** A song file's mallet settings, each in range. */
export function readMallet(v: unknown): MalletSound {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { resonator: oneOf(o.resonator, RESONATORS, MALLET_DEFAULTS.resonator), second: oneOf(o.second, SECOND_BODIES, MALLET_DEFAULTS.second), both: o.both === true, ...readKnobs(o, MALLET_RANGE, MALLET_DEFAULTS) };
}
/** A mallet track's settings: its own, or the mallet's own. */
export const malletOf = (t: Pick<Track, 'instrument' | 'mallet'>): MalletSound | null => (t.instrument === 'mallet' ? { ...MALLET_DEFAULTS, ...t.mallet } : null);
/** The recorded instruments that ship with Mobius (crates/mobius-audio/src/recorded.rs): real players, note by note. */
export const RECORDED_NAMES = {
  strings: 'Strings', violins: 'Violins', cellos: 'Cellos', 'short-strings': 'Short strings',
  brass: 'Brass', horns: 'Horns', trombones: 'Trombones', tuba: 'Tuba',
  piano: 'Upright piano', 'concert-drums': 'Concert drums',
} as const;
export type RecordedName = keyof typeof RECORDED_NAMES;
export const RECORDED = Object.keys(RECORDED_NAMES) as RecordedName[];
/** The keys each has recordings near; further out it plays the nearest, stretched. */
export const RECORDED_KEYS: Record<RecordedName, { low: number; high: number }> = {
  strings: { low: 36, high: 88 }, violins: { low: 55, high: 88 }, cellos: { low: 36, high: 77 }, 'short-strings': { low: 36, high: 79 },
  brass: { low: 29, high: 77 }, horns: { low: 33, high: 77 }, trombones: { low: 34, high: 67 }, tuba: { low: 29, high: 62 },
  piano: { low: 21, high: 103 }, 'concert-drums': { low: 36, high: 57 },
};
/**
 * A recorded track's settings: which instrument, `attack` seconds to swell in on top of the player's own start,
 * `release` seconds to die away (none is the instrument's own), `tone` 0 dark to 1 as recorded, and `dynamics`, how
 * much a note's velocity changes its loudness.
 */
export interface RecordedSound { name: RecordedName; attack: number; release?: number; tone: number; dynamics: number }
export const RECORDED_DEFAULTS: RecordedSound = { name: 'strings', attack: 0, tone: 1, dynamics: 0.8 };
export const RECORDED_RANGE: Record<Exclude<keyof RecordedSound, 'name'>, { lo: number; hi: number }> = { attack: { lo: 0, hi: 4 }, release: { lo: 0.01, hi: 8 }, tone: { lo: 0, hi: 1 }, dynamics: { lo: 0, hi: 1 } };
/** Seconds each dies away in when its track does not say. */
export const RECORDED_RELEASE: Record<RecordedName, number> = { strings: 0.4, violins: 0.35, cellos: 0.35, 'short-strings': 0.4, brass: 0.25, horns: 0.25, trombones: 0.2, tuba: 0.2, piano: 0.25, 'concert-drums': 2.5 };
/** A recorded track's settings: its own, or the strings. */
export const recordedOf = (t: Pick<Track, 'instrument' | 'recorded'>): RecordedSound | null => (t.instrument === 'recorded' ? { ...RECORDED_DEFAULTS, ...t.recorded } : null);
/** What an instrument is called: a recorded one by the instrument it is. */
export const instrumentName = (t: Pick<Track, 'instrument' | 'recorded'>): string => (t.instrument === 'recorded' ? RECORDED_NAMES[recordedOf(t)!.name] : INSTRUMENT_NAMES[t.instrument]);
/** An electric piano's fork (Live 12's Electric): a tine with a magnetic pickup, or a reed with an electrostatic one. */
export const FORKS = ['tine', 'reed'] as const;
export type Fork = (typeof FORKS)[number];
/**
 * An electric piano track's settings (crates/mobius-audio/src/electric.rs): `decay` seconds for a low note to die away,
 * `hardness` of the hammer tip, `bell` how loud the fork's high partials ring, `drive` how close the pickup sits (bark).
 */
export interface ElectricSound { fork: Fork; decay: number; hardness: number; bell: number; drive: number }
export const ELECTRIC_DEFAULTS: ElectricSound = { fork: 'tine', decay: 4, hardness: 0.5, bell: 0.4, drive: 0.35 };
export const ELECTRIC_RANGE: Record<Exclude<keyof ElectricSound, 'fork'>, { lo: number; hi: number }> = { decay: { lo: 0.2, hi: 20 }, hardness: { lo: 0, hi: 1 }, bell: { lo: 0, hi: 1 }, drive: { lo: 0, hi: 1 } };
/** An electric piano track's settings: its own, or the piano's own. */
export const electricOf = (t: Pick<Track, 'instrument' | 'electric'>): ElectricSound | null => (t.instrument === 'electric' ? { ...ELECTRIC_DEFAULTS, ...t.electric } : null);
/** What Breath blows (crates/mobius-audio/src/breath.rs): a reed on an even tube or a widening one, a flute's edge, lips on a horn. */
export const PIPES = ['clarinet', 'saxophone', 'flute', 'horn'] as const;
export type Pipe = (typeof PIPES)[number];
/**
 * A breath track's settings (ours, crates/mobius-audio/src/breath.rs): `blow` how hard, `bright`, `air` how much of the
 * breath itself is heard, `vibrato` and its rate in Hz, `scoop` how far below a note starts, `growl` a hum in the throat,
 * `attack` and `release` seconds, `slide` the seconds a joined note takes from the last, `shape` how much the player
 * swells and leans on the notes, and `vary` how unsteady they are.
 */
export interface BreathSound {
  pipe: Pipe; blow: number; bright: number; air: number; vibrato: number; vibratoRate: number; scoop: number; growl: number;
  attack: number; release: number; slide: number; shape: number; vary: number;
}
export const BREATH_DEFAULTS: BreathSound = { pipe: 'clarinet', blow: 0.5, bright: 0.5, air: 0.2, vibrato: 0.25, vibratoRate: 5.2, scoop: 0.1, growl: 0, attack: 0.05, release: 0.12, slide: 0.05, shape: 0.5, vary: 0.4 };
export type BreathKnob = Exclude<keyof BreathSound, 'pipe'>;
export const BREATH_RANGE: Record<BreathKnob, { lo: number; hi: number }> = {
  blow: { lo: 0, hi: 1 }, bright: { lo: 0, hi: 1 }, air: { lo: 0, hi: 1 }, vibrato: { lo: 0, hi: 1 }, vibratoRate: { lo: 0.5, hi: 10 }, scoop: { lo: 0, hi: 1 }, growl: { lo: 0, hi: 1 },
  attack: { lo: 0.005, hi: 2 }, release: { lo: 0.02, hi: 3 }, slide: { lo: 0, hi: 1 }, shape: { lo: 0, hi: 1 }, vary: { lo: 0, hi: 1 },
};
/** A breath track's settings: its own, or the instrument's own. */
export const breathOf = (t: Pick<Track, 'instrument' | 'breath'>): BreathSound | null => (t.instrument === 'breath' ? { ...BREATH_DEFAULTS, ...t.breath } : null);
/** A song file's breath settings, each in range. */
export function readBreath(v: unknown): BreathSound {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { pipe: oneOf(o.pipe, PIPES, BREATH_DEFAULTS.pipe), ...readKnobs(o, BREATH_RANGE, BREATH_DEFAULTS) };
}
/** Analog's oscillator waves (crates/mobius-audio/src/analog.rs). */
export const ANALOG_WAVES = ['saw', 'pulse', 'triangle'] as const;
export type AnalogWave = (typeof ANALOG_WAVES)[number];
/**
 * An analog track's settings (ours, crates/mobius-audio/src/analog.rs): two oscillators, the `second` 0 to 1 as loud,
 * `interval` semitones away and `detune` cents apart, a pulse's `width`, a `sub` and `noise`, into a warm filter (its
 * `cutoff` Hz, `resonance`, `drive`, its own envelope moving it by `filterEnv` of five octaves up or down, and `track`,
 * how far it follows the keys), then the loudness envelope. `drift` 0 to 1 is how unsteady it all is, `glide` the
 * seconds a note slides from the last, `mono` plays one note at a time, and `level` is its loudness in dB.
 */
export interface AnalogSound {
  wave1: AnalogWave; wave2: AnalogWave; second: number; interval: number; detune: number; width: number; sub: number; noise: number;
  cutoff: number; resonance: number; drive: number; filterEnv: number; filterAttack: number; filterDecay: number; filterSustain: number; track: number;
  attack: number; decay: number; sustain: number; release: number;
  drift: number; glide: number; mono: boolean; level: number;
}
export const ANALOG_DEFAULTS: AnalogSound = {
  wave1: 'saw', wave2: 'saw', second: 0.8, interval: 0, detune: 10, width: 0.5, sub: 0.25, noise: 0,
  cutoff: 900, resonance: 0.25, drive: 0.3, filterEnv: 0.35, filterAttack: 0.005, filterDecay: 0.45, filterSustain: 0.25, track: 0.4,
  attack: 0.005, decay: 0.5, sustain: 0.75, release: 0.25,
  drift: 0.35, glide: 0, mono: false, level: 0,
};
export type AnalogKnob = Exclude<keyof AnalogSound, 'wave1' | 'wave2' | 'mono'>;
export const ANALOG_RANGE: Record<AnalogKnob, { lo: number; hi: number; whole?: true }> = {
  second: { lo: 0, hi: 1 }, interval: { lo: -24, hi: 24, whole: true }, detune: { lo: 0, hi: 50 }, width: { lo: 0.05, hi: 0.95 }, sub: { lo: 0, hi: 1 }, noise: { lo: 0, hi: 1 },
  cutoff: { lo: 40, hi: 16000 }, resonance: { lo: 0, hi: 1 }, drive: { lo: 0, hi: 1 }, filterEnv: { lo: -1, hi: 1 }, filterAttack: { lo: 0.001, hi: 5 }, filterDecay: { lo: 0.01, hi: 10 }, filterSustain: { lo: 0, hi: 1 }, track: { lo: 0, hi: 1 },
  attack: { lo: 0.001, hi: 5 }, decay: { lo: 0.01, hi: 10 }, sustain: { lo: 0, hi: 1 }, release: { lo: 0.005, hi: 10 },
  drift: { lo: 0, hi: 1 }, glide: { lo: 0, hi: 2 }, level: { lo: -24, hi: 12 },
};
/** An analog track's settings: its own, or the synth's own. */
export const analogOf = (t: Pick<Track, 'instrument' | 'analog'>): AnalogSound | null => (t.instrument === 'analog' ? { ...ANALOG_DEFAULTS, ...t.analog } : null);
/** A song file's analog settings, each in range (an unknown wave is the default's). */
export function readAnalog(v: unknown): AnalogSound {
  const a = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const out = { ...ANALOG_DEFAULTS };
  for (const k of Object.keys(ANALOG_RANGE) as AnalogKnob[]) {
    const r = ANALOG_RANGE[k], x = a[k];
    if (typeof x === 'number' && Number.isFinite(x)) { const c = Math.min(r.hi, Math.max(r.lo, x)); out[k] = r.whole ? Math.round(c) : c; }
  }
  for (const k of ['wave1', 'wave2'] as const) if ((ANALOG_WAVES as readonly unknown[]).includes(a[k])) out[k] = a[k] as AnalogWave;
  out.mono = a.mono === true;
  return out;
}
/** A wavetable oscillator's table (crates/mobius-audio/src/wavetable.rs): each morphs across 16 frames as its position moves. */
export const TABLES = ['basic', 'pulse', 'sync', 'fold', 'harmonics', 'formant'] as const;
/** A built-in table, or `user`: the track's own, cut from its `userTable` sample (Basic Shapes until it has one). */
export type Table = (typeof TABLES)[number] | 'user';
export const TABLE_NAMES: Record<Table, string> = { basic: 'Basic Shapes', pulse: 'Pulse Width', sync: 'Hard Sync', fold: 'Wave Fold', harmonics: 'Harmonics', formant: 'Formant', user: 'Your sample' };
const isTable = (v: unknown): v is Table => v === 'user' || (TABLES as readonly unknown[]).includes(v);
/**
 * A wavetable synth track's settings (Live 12's Wavetable, crates/mobius-audio/src/wavetable.rs): two oscillators reading
 * their table at a position (0 to 1), a sub, unison, FM, a low-pass filter the envelope can open, the amp envelope, and
 * an LFO and envelope moving both positions.
 */
export interface WavetableSound {
  table1: Table; position1: number; level1: number; transpose1: number; detune1: number;
  table2: Table; position2: number; level2: number; transpose2: number; detune2: number;
  sub: number; subOctave: -1 | -2; unison: number; spread: number; fm: number;
  cutoff: number; resonance: number; filterEnv: number;
  attack: number; decay: number; sustain: number; release: number;
  lfoRate: number; lfoPosition: number; envPosition: number; modDecay: number;
}
export const WAVETABLE_DEFAULTS: WavetableSound = {
  table1: 'basic', position1: 0.5, level1: 1, transpose1: 0, detune1: 0,
  table2: 'harmonics', position2: 0.3, level2: 0, transpose2: 12, detune2: 0,
  sub: 0, subOctave: -1, unison: 1, spread: 0.3, fm: 0,
  cutoff: 12000, resonance: 0.1, filterEnv: 0,
  attack: 0.005, decay: 0.4, sustain: 0.8, release: 0.25,
  lfoRate: 0.5, lfoPosition: 0, envPosition: 0, modDecay: 0.6,
};
export type WavetableKnob = Exclude<keyof WavetableSound, 'table1' | 'table2' | 'subOctave'>;
export const WAVETABLE_RANGE: Record<WavetableKnob, { lo: number; hi: number; whole?: true }> = {
  position1: { lo: 0, hi: 1 }, level1: { lo: 0, hi: 1 }, transpose1: { lo: -24, hi: 24, whole: true }, detune1: { lo: -50, hi: 50 },
  position2: { lo: 0, hi: 1 }, level2: { lo: 0, hi: 1 }, transpose2: { lo: -24, hi: 24, whole: true }, detune2: { lo: -50, hi: 50 },
  sub: { lo: 0, hi: 1 }, unison: { lo: 1, hi: 8, whole: true }, spread: { lo: 0, hi: 1 }, fm: { lo: 0, hi: 1 },
  cutoff: { lo: 30, hi: 18000 }, resonance: { lo: 0, hi: 1 }, filterEnv: { lo: 0, hi: 1 },
  attack: { lo: 0, hi: 10 }, decay: { lo: 0.001, hi: 10 }, sustain: { lo: 0, hi: 1 }, release: { lo: 0.001, hi: 10 },
  lfoRate: { lo: 0.01, hi: 20 }, lfoPosition: { lo: 0, hi: 1 }, envPosition: { lo: -1, hi: 1 }, modDecay: { lo: 0.01, hi: 10 },
};
/** A wavetable track's settings: its own, or the synth's own. */
export const wavetableOf = (t: Pick<Track, 'instrument' | 'wavetable'>): WavetableSound | null => (t.instrument === 'wavetable' ? { ...WAVETABLE_DEFAULTS, ...t.wavetable } : null);
/** A song file's wavetable settings, each in range (an unknown table is the default's). */
export function readWavetable(v: unknown): WavetableSound {
  const w = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const d = WAVETABLE_DEFAULTS;
  const out = { ...d };
  for (const k of Object.keys(WAVETABLE_RANGE) as WavetableKnob[]) {
    const r = WAVETABLE_RANGE[k];
    const x = w[k];
    if (typeof x === 'number' && Number.isFinite(x)) { const c = Math.min(r.hi, Math.max(r.lo, x)); out[k] = r.whole ? Math.round(c) : c; }
  }
  out.table1 = isTable(w.table1) ? w.table1 : d.table1;
  out.table2 = isTable(w.table2) ? w.table2 : d.table2;
  out.subOctave = w.subOctave === -2 ? -2 : -1;
  return out;
}
/**
 * One FM operator (crates/mobius-audio/src/fm.rs): a sine at `ratio` times the note's pitch (0.5 to 16; whole numbers
 * stay in tune, others ring like a bell), at `level`, shaped by its own envelope (seconds, `sustain` 0 to 1). A
 * modulator's level is how far it bends what it modulates; a carrier's is how loud it is.
 */
export interface FmOperator { ratio: number; level: number; attack: number; decay: number; sustain: number; release: number }
/**
 * An FM synth track's settings (after Live 12's Operator): four operators wired by one of eight algorithms, operator 4's
 * feedback into itself, and a low-pass filter after them.
 */
export interface FmSound { algorithm: number; feedback: number; cutoff: number; resonance: number; operators: [FmOperator, FmOperator, FmOperator, FmOperator] }
const op = (ratio: number, level: number, attack: number, decay: number, sustain: number, release: number): FmOperator => ({ ratio, level, attack, decay, sustain, release });
export const FM_DEFAULTS: FmSound = { algorithm: 5, feedback: 0, cutoff: 12000, resonance: 0.1, operators: [op(1, 1, 0.002, 1.6, 0, 0.4), op(1, 0.45, 0.002, 0.9, 0.1, 0.4), op(1, 0.5, 0.002, 0.6, 0, 0.3), op(14, 0.25, 0.001, 0.12, 0, 0.1)] };
/** What an operator left out of a file starts as. */
export const FM_OPERATOR: FmOperator = op(1, 0.5, 0.005, 0.5, 0.6, 0.3);
export const FM_RANGE = { algorithm: { lo: 1, hi: 8 }, feedback: { lo: 0, hi: 1 }, cutoff: { lo: 30, hi: 18000 }, resonance: { lo: 0, hi: 1 } } as const;
export const FM_OPERATOR_RANGE: Record<keyof FmOperator, { lo: number; hi: number }> = { ratio: { lo: 0.5, hi: 16 }, level: { lo: 0, hi: 1 }, attack: { lo: 0, hi: 10 }, decay: { lo: 0.001, hi: 10 }, sustain: { lo: 0, hi: 1 }, release: { lo: 0.001, hi: 10 } };
/**
 * The eight algorithms, as fm.rs wires them: for operators 1 to 4, the operators modulating each, and those heard.
 * A modulator is always a higher operator than what it modulates.
 */
export const FM_ALGORITHMS: { mods: [number[], number[], number[], number[]]; carriers: number[] }[] = [
  { mods: [[2], [3], [4], []], carriers: [1] },
  { mods: [[2], [3, 4], [], []], carriers: [1] },
  { mods: [[2, 4], [3], [], []], carriers: [1] },
  { mods: [[2, 3], [], [4], []], carriers: [1] },
  { mods: [[2], [], [4], []], carriers: [1, 3] },
  { mods: [[4], [4], [4], []], carriers: [1, 2, 3] },
  { mods: [[], [], [4], []], carriers: [1, 2, 3] },
  { mods: [[], [], [], []], carriers: [1, 2, 3, 4] },
];
/** An FM track's settings: its own, or the synth's own. */
export const fmOf = (t: Pick<Track, 'instrument' | 'fm'>): FmSound | null => (t.instrument === 'fm' ? readFm(t.fm ?? FM_DEFAULTS) : null);
/** A song file's FM settings, each in range; operators left out are the defaults'. */
export function readFm(v: unknown): FmSound {
  const w = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const fit = (x: unknown, r: { lo: number; hi: number }, or: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(r.hi, Math.max(r.lo, x)) : or);
  const d = FM_DEFAULTS;
  const read = Array.isArray(w.operators) ? w.operators : [];
  const ops = d.operators.map((own, i) => {
    const o = read[i] && typeof read[i] === 'object' ? (read[i] as Record<string, unknown>) : null;
    if (!o) return { ...own };
    const out = { ...FM_OPERATOR };
    for (const k of Object.keys(FM_OPERATOR_RANGE) as (keyof FmOperator)[]) out[k] = fit(o[k], FM_OPERATOR_RANGE[k], FM_OPERATOR[k]);
    return out;
  }) as FmSound['operators'];
  return { algorithm: Math.round(fit(w.algorithm, FM_RANGE.algorithm, d.algorithm)), feedback: fit(w.feedback, FM_RANGE.feedback, d.feedback), cutoff: fit(w.cutoff, FM_RANGE.cutoff, d.cutoff), resonance: fit(w.resonance, FM_RANGE.resonance, d.resonance), operators: ops };
}
export const INSTRUMENT_NAMES: Record<Instrument, string> = { piano: 'Piano', bass: 'Bass', pad: 'Pad', lead: 'Lead', drums: 'Drums', string: 'String', mallet: 'Mallet', breath: 'Breath', electric: 'Electric', wavetable: 'Wavetable', fm: 'FM', analog: 'Analog', device: 'Instrument Device', recorded: 'Recorded' };
export interface SongNote { pitch: number; start: number; length: number; velocity: number; /** The chance it plays each time it comes round, 0 to 1 (Live 12's note Chance); left out, always. */ chance?: number; /** How many times it plays, evenly over its length (Live 13's step Repeat), 2 to 8; left out, once. */ repeat?: number; /** The word it is sung to (Sing, studio-sing.ts), up to 40 letters; `-` holds the word before. Left out, none. */ word?: string; /** Its own pitch bend (MPE, Live 12's Note Expression), in semitones (-48 to 48), along beats from its start. */ bend?: AutoPoint[]; /** Its own slide (MPE's Y), 0 to 1 from its start: above the middle opens its filter, below closes it. */ slide?: AutoPoint[]; /** Its own pressure, 0 to 1 from its start: it swells from 30% of its level at none to all of it. */ pressure?: AutoPoint[] }
/** A note's expression lines (MPE), each with what its values may be. */
export const EXPRESSIONS = { bend: { lo: -48, hi: 48 }, slide: { lo: 0, hi: 1 }, pressure: { lo: 0, hi: 1 } } as const;
export type ExpressionName = keyof typeof EXPRESSIONS;
/** The most points one expression line holds. */
export const MAX_EXPRESSION_POINTS = 64;
/** A Session clip's follow actions (Live 12 manual, 16.7): A or B by `chance` (A's, 0 to 1), after `time` beats or, left out, after the clip `times` over (linked); Jump goes to slot `jump`. */
export interface Follow { a: FollowAction; b: FollowAction; chance: number; time?: number; times?: number; jump?: number }
export const FOLLOW_ACTIONS = ['none', 'stop', 'again', 'previous', 'next', 'first', 'last', 'any', 'other', 'jump'] as const;
export type FollowAction = (typeof FOLLOW_ACTIONS)[number];
/** Each action's name, as Live's chooser has it. */
export const FOLLOW_NAMES: Record<FollowAction, string> = { none: 'No action', stop: 'Stop', again: 'Play again', previous: 'Previous', next: 'Next', first: 'First', last: 'Last', any: 'Any', other: 'Other', jump: 'Jump' };
/** A clip's follow actions as they start: on to the next clip at its end, as Live's do once switched on. */
export const FOLLOW_DEFAULT: Follow = { a: 'next', b: 'none', chance: 1 };
/** Follow actions from a file, kept to what the engine plays. */
export function readFollow(v: unknown): Follow | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const f = v as Record<string, unknown>;
  const action = (x: unknown, or: FollowAction): FollowAction => ((FOLLOW_ACTIONS as readonly unknown[]).includes(x) ? (x as FollowAction) : or);
  const out: Follow = { a: action(f.a, 'next'), b: action(f.b, 'none'), chance: Math.round(num(f.chance, 1, 0, 1) * 100) / 100 };
  if (typeof f.time === 'number' && Number.isFinite(f.time) && f.time > 0) out.time = Math.round(Math.min(f.time, 256) * 4) / 4 || 0.25;
  if (typeof f.times === 'number' && Number.isFinite(f.times) && f.times > 1) out.times = Math.min(64, Math.round(f.times));
  if (typeof f.jump === 'number' && Number.isInteger(f.jump) && f.jump >= 0 && f.jump < MAX_SCENES) out.jump = f.jump;
  return out;
}
/** The most times a note repeats (the engine's own limit). */
export const MAX_REPEAT = 8;
/** A note's word as kept: one word, no spaces, at most 40 letters. */
export const noteWord = (w: string): string => (w.trim().split(/\s+/)[0] ?? '').slice(0, 40);
/** A note's chance and repeat from a file, kept only when they change how it plays. */
export function noteExtras(v: Record<string, unknown>): Pick<SongNote, 'chance' | 'repeat' | 'word' | ExpressionName> {
  const out: Pick<SongNote, 'chance' | 'repeat' | 'word' | ExpressionName> = {};
  const length = typeof v.length === 'number' && Number.isFinite(v.length) ? Math.max(0, v.length) : 64;
  for (const k of Object.keys(EXPRESSIONS) as ExpressionName[]) {
    const points = readAuto(v[k], length, EXPRESSIONS[k]).slice(0, MAX_EXPRESSION_POINTS);
    if (points.length > 0) out[k] = points;
  }
  const word = typeof v.word === 'string' ? noteWord(v.word) : '';
  if (word) out.word = word;
  if (typeof v.chance === 'number' && Number.isFinite(v.chance) && v.chance < 1) out.chance = Math.round(Math.max(0, v.chance) * 100) / 100;
  if (typeof v.repeat === 'number' && Number.isFinite(v.repeat) && v.repeat >= 2) out.repeat = Math.min(MAX_REPEAT, Math.round(v.repeat));
  return out;
}
/**
 * How a track's instrument sounds (the Device panel):
 *
 * - Oscillator: `shape` (0 a pure sine, 1 a bright saw), two voices `detune`d apart in cents, a `sub` one octave down
 *   (0 to 1) and `drive` (0 clean to 1 saturated).
 * - Filter: a low-pass `cutoff` in Hz and `resonance` (0 to 1); `envAmount` (0 to 1) opens it by up to four octaves at
 *   each note's start, closing back over the envelope's decay.
 * - Envelope: `attack`, `decay` and `release` in seconds, and `sustain` (0 to 1) as a share of the peak.
 * - Motion: `vibrato` depth in cents at `rate` Hz.
 *
 * A track without one sounds as its instrument always has; a sound missing a setting takes its instrument's.
 */
export interface Sound {
  shape: number; detune: number; sub: number; drive: number;
  cutoff: number; resonance: number; envAmount: number;
  attack: number; decay: number; sustain: number; release: number;
  vibrato: number; rate: number;
}
/**
 * How a drums track's kit sounds: every drum `tune`d up or down in semitones, its `decay` as a multiple of how long it
 * rings, and its `tone` from dark (0) to bright (1).
 */
export interface KitSound { tune: number; decay: number; tone: number }
/**
 * A track's colour: one of the shared content colours (tokens.css, --c-<name>), chosen by the person. Its clips are
 * drawn in it. A track without one takes the next colour along by its place in the song.
 */
export const TRACK_COLOURS = ['blue', 'amber', 'green', 'violet', 'teal', 'pink', 'yellow', 'coral', 'stone'] as const;
export type TrackColour = (typeof TRACK_COLOURS)[number];
export const COLOUR_NAMES: Record<TrackColour, string> = { blue: 'Blue', amber: 'Amber', green: 'Green', violet: 'Violet', teal: 'Teal', pink: 'Pink', yellow: 'Yellow', coral: 'Coral', stone: 'Stone' };
/** The colour a new track gets: the first one no other track has (coral and stone last), else by count. */
export function nextColour(tracks: readonly { color: TrackColour }[]): TrackColour {
  const used = new Set(tracks.map((t) => t.color));
  return TRACK_COLOURS.find((c) => !used.has(c)) ?? TRACK_COLOURS[tracks.length % TRACK_COLOURS.length]!;
}
/**
 * An effect on a track, in the order the sound goes through them. Each can be switched off (`on`) and keeps its settings:
 *
 * - `eq`: a `low` shelf below `lowFreq`, a `mid` bell at `midFreq` Hz `midQ` wide, and a `high` shelf above `highFreq`,
 *   each in dB (-18 to +18). Older files without the frequencies get 120 Hz, Q 1 and 6 kHz.
 * - `compressor`: above `threshold` dB it turns the level down by `ratio` to 1, reacting in `attack` and letting go in
 *   `release` seconds, then lifts the whole track by `makeup` dB.
 * - `delay`: echoes `time` beats apart, each `feedback` (0 to 0.9) as loud as the last, blended in by `mix` (0 to 1).
 * - `reverb`: a room that rings for `size` seconds, its highs softened by `damp` (0 to 1), blended in by `mix`.
 * - After Live 12's (manual, 26 "Live Audio Effect Reference"): `gate` (opens over `threshold` dB, closes `return` dB
 *   under it, in `attack`, `hold` and `release` seconds, down to `floor` dB; keyable as the compressor is), `limiter`
 *   (`gain` dB in, never over `ceiling` dB, letting go in `release` s; `truePeak` holds the wave between samples too,
 *   `softClip` rounds the sharpest peaks off instead of turning everything down with them), `saturator` (`drive` dB into soft clipping of
 *   `shape` 0 to 1, then `output` dB, blended by `mix`), `autofilter` (a `filter` of `cutoff` Hz and `resonance`, its `circuit` "clean" or "warm" with `drive` dB, swept
 *   by an LFO of `shape` at `rate` Hz by `depth` Hz), `chorus` (Live 12's Chorus-Ensemble, 29.8: a copy `delay` seconds
 *   late, its delay moved by `depth` seconds at `rate` Hz, fed back into itself by `feedback` (0 to 0.95, its sign
 *   flipped by `invert`), its lows cut below `highpass` Hz (0 is off), blended by `mix`; in `mode` "vibrato", the copy
 *   alone, with no feedback) and `phaser` (four all-pass stages at `center` Hz, swept by `depth` Hz at
 *   `rate` Hz, blended by `mix`).
 * - `beatrepeat` (Live 12's Beat Repeat, 29.5): every `interval` sixteenths, `offset` sixteenths in and by `chance`
 *   (0 to 1), it takes a `grid` of what comes in and repeats it for `gate` sixteenths, each repeat quieter by `decay`
 *   (0 to 1), at `volume` dB, with the input (`mix` "mix"), in its place ("insert") or alone ("gate").
 * - `drumbuss` (Live 12's Drum Buss, 29.12): `trim` dB in, an optional fixed compressor (`comp`), `drive` (0 to 1) into
 *   a `type` of distortion (soft, medium or hard), `crunch` on the mid-highs, a low-pass at `damp` Hz, `transients` above
 *   100 Hz (-1 to 1), and the low end: `boom` (0 to 1) of a resonance at `freq` Hz (to the nearest note with `force`),
 *   the lows' `decay` (0 to 1), then `output` dB and `mix` with what came in.
 * - `echo` (Live 12's Echo, 29.14): two delay lines in a `mode` (stereo, pingpong, midside), `left` and `right`
 *   sixteenths when `sync`, else `leftMs` and `rightMs`, each moved by its offset (-0.33 to 0.33); `right` follows
 *   `left` with `link`. `input` dB (with `distort`), `feedback` 0 to 1 (`invert`ed), a `filter` of `hp` and `lp` Hz with
 *   their resonance; an LFO of `wave` at `freq` Hz (or a cycle of `rate` sixteenths with `modSync`), `phase` degrees
 *   between the sides, moving the delay times by `modDelay` (`x4` deeper) and the filter by `modFilter`, blended with the
 *   input's envelope by `envMix`; `gate` and `duck` with their threshold dB and release s; `noise` and `wobble` with their
 *   morph; `repitch`; `reverb` 0 to 1 at `reverbAt` (pre, post, feedback) with its `decay`; `stereo` width 0 to 2;
 *   `output` dB and `mix`.
 * - `pump` (ours, mobius-audio pump.rs): ducks by `amount` (0 to 1) every `rate` sixteenths and swells back over
 *   `length` (0.05 to 1) of that; with a `sidechain` track it ducks on that track's kicks instead of the song's beat.
 * - `beatshaper` (ours, shaper.rs): `curves` drawn over one round of `rate` sixteenths, points at 0 to 1 along it with
 *   values 0 to 1: `volume`, `filter` (0.5 leaves it alone, closing below and thinning above), `pan`, `width`, `drive`
 *   and `time` (which moment of the round is heard). They move the whole sound or one `band` of it, split at `lowFreq` and
 *   `highFreq`, as far as `amount`, with steps softened by `smooth`; a `sidechain` track's kicks start each round.
 * - `talkbox` (ours, talk.rs): the mouth's resonances on the sound, going `from` one vowel `to` another as each note
 *   starts, on the beat or by hand (`moves` "note", "beat", "hand"), over `time` sixteenths or where `mouth` (0 to 1) is;
 *   `tone` semitones up or down, `sharp` 0 to 1, driven first by `drive`, blended by `mix`. With a `sidechain` track it
 *   says what that track says, band by band, as a vocoder. Both hear that track before its volume and effects.
 */
/**
 * A built-in effect's A/B states (Live 12 manual, 23.2.2 "Device A/B Comparison"): `other` holds the settings of the
 * state not shown, `b` marks that B is the one shown (A when left out). Switching swaps them.
 */
export interface AbState { other?: Record<string, EffectValue>; b?: true }
/** A setting's value: a number, a word, a switch, or Beat Shaper's drawn curves. */
export type EffectValue = number | string | boolean | ShaperCurves;
export type Effect = AbState & (
  | { id: string; kind: 'eq'; on: boolean; low: number; lowFreq: number; mid: number; midFreq: number; midQ: number; high: number; highFreq: number }
  | { id: string; kind: 'compressor'; on: boolean; threshold: number; ratio: number; attack: number; release: number; makeup: number; sidechain?: Sidechain }
  | { id: string; kind: 'delay'; on: boolean; time: number; feedback: number; mix: number }
  | { id: string; kind: 'reverb'; on: boolean; size: number; damp: number; mix: number }
  | { id: string; kind: 'gate'; on: boolean; threshold: number; return: number; attack: number; hold: number; release: number; floor: number; sidechain?: Sidechain }
  | { id: string; kind: 'limiter'; on: boolean; gain: number; ceiling: number; release: number; truePeak: boolean; softClip: boolean }
  | { id: string; kind: 'saturator'; on: boolean; drive: number; shape: number; output: number; mix: number; keepLevel: boolean }
  | { id: string; kind: 'autofilter'; on: boolean; filter: AutoFilterType; circuit: FilterCircuit; shape: LfoShape; cutoff: number; resonance: number; drive: number; rate: number; depth: number }
  | { id: string; kind: 'chorus'; on: boolean; mode: ChorusMode; delay: number; rate: number; depth: number; feedback: number; invert: boolean; highpass: number; mix: number }
  | { id: string; kind: 'phaser'; on: boolean; center: number; rate: number; depth: number; mix: number }
  | ({ id: string; kind: 'echo'; on: boolean; mode: EchoMode; wave: EchoWave; reverbAt: EchoReverbAt } & Record<EchoNumber, number> & Record<EchoFlag, boolean>)
  | { id: string; kind: 'drumbuss'; on: boolean; trim: number; comp: boolean; type: BussDrive; drive: number; crunch: number; damp: number; transients: number; boom: number; freq: number; force: boolean; decay: number; output: number; mix: number }
  | { id: string; kind: 'beatrepeat'; on: boolean; interval: number; offset: number; gate: number; grid: number; chance: number; decay: number; volume: number; mix: BeatRepeatMix }
  | { id: string; kind: 'pump'; on: boolean; amount: number; length: number; rate: number; sidechain?: Sidechain }
  | { id: string; kind: 'beatshaper'; on: boolean; curves: ShaperCurves; rate: number; band: ShaperBand; lowFreq: number; highFreq: number; amount: number; smooth: number; resonance: number; sidechain?: Sidechain }
  | { id: string; kind: 'talkbox'; on: boolean; from: Vowel; to: Vowel; moves: MouthMoves; time: number; mouth: number; tone: number; sharp: number; drive: number; mix: number; sidechain?: Sidechain }
  | { id: string; kind: 'device'; on: boolean; device: Device; sidechain?: Sidechain }
  | PluginEffect
  | StackEffect);
/**
 * A plug-in effect (docs/design/plugins.md): a CLAP or VST3 plug-in from `plugin.file`, run in a program of its own. `params`
 * holds its parameters as the song sets them, by the plug-in's own ids, in its own ranges; automation, macros and the
 * MIDI map reach one as `fx:<effect id>:p<param id>`. `state` is the plug-in's own saved state (base64), kept even when
 * the plug-in isn't installed on this computer.
 */
export interface PluginEffect { id: string; kind: 'plugin'; on: boolean; plugin: PluginRef; params: Record<string, number>; /** Its parameters as the plug-in last described them, so lanes and knobs keep their names while it isn't running. */ info: PluginParam[] }
export interface PluginParam { id: number; name: string; min: number; max: number; /** Where it starts (the plug-in's default). */ start: number; stepped?: true }
export interface PluginRef { file: string; id: string; name: string; vendor: string; state?: string }
/** A plug-in instrument (a `"plugin"` track's): its notes go to the plug-in and its sound is the track's. Its
 *  parameters are kept as a plug-in effect's are. */
export interface PluginInstrument { plugin: PluginRef; params: Record<string, number>; info: PluginParam[] }
/** The most parameters a song keeps for one plug-in. */
export const MAX_PLUGIN_PARAMS = 256;
/** The longest saved plug-in state kept in a song (base64 characters, about 6 MB of state). */
export const MAX_PLUGIN_STATE = 8 * 1024 * 1024;
/**
 * A stack of effects (Live 12 manual, 25 "Instrument, Drum and Effect Racks"; Live's Audio Effect Rack): `chains` side
 * by side, each hearing what comes in through its own effects, `volume` (gain, 1 when left out) and `pan`, added
 * together; and `macros`, each moving settings of effects in its chains (`fx:<inner id>:<setting>`) from `min` with the
 * macro at 0 to `max` at 1. Up to 16 of each; a stack holds no stacks. Automation and modulators reach a macro as
 * `fx:<stack id>:macro1` to `macro16`, and an effect in a chain by its own id.
 */
export interface StackEffect { id: string; kind: 'stack'; on: boolean; chains: StackChain[]; macros: StackMacro[]; /** How many macros show, 1 to 16 (Live 12 manual, 25.7); left out, all it has. */ shown?: number; /** Stored macro states (25.7.3 "Macro Control Variations"). */ variations?: MacroVariation[] }
export interface StackChain { name?: string; fx: Effect[]; volume?: number; pan?: number; muted?: true }
export interface StackMacro { name?: string; value: number; maps: MacroMap[]; /** Left alone by Rand (25.7.2) and by launching a variation (25.7.3). */ noRand?: true; noVary?: true }
/** A stored state of a stack's macros: a value for each, by place. */
export interface MacroVariation { name: string; values: number[] }
export const MAX_VARIATIONS = 32;
export interface MacroMap { target: string; min: number; max: number }
export const MAX_STACK = 16;
/**
 * A track's instrument stack (Live 12 manual, 25 "Instrument, Drum and Effect Racks"; Live's Instrument Rack): each
 * chain whose key zone (`keys`, MIDI notes 0 to 127) and velocity zone (`velocities`, 1 to 127) hold a note plays it
 * on its own `instrument` and `sound`, through its `volume` (gain, 1 when left out) and `pan`, in place of the track's
 * own instrument. No zone plays every note; a drums chain plays nothing; no chain plays the track's own. Up to 16.
 */
export interface InstrumentStack { chains: InstrumentChain[] }
export interface InstrumentChain { instrument: Instrument; sound?: Sound; keys?: Zone; velocities?: Zone; volume?: number; pan?: number; muted?: true }
export interface Zone { low: number; high: number }
/** A key or velocity zone from a file, its ends in range and in order; none when it is missing or covers everything. */
function readZone(v: unknown, lo: number, hi: number): Zone | undefined {
  const o = obj(v);
  if (typeof o.low !== 'number' || typeof o.high !== 'number' || !Number.isFinite(o.low) || !Number.isFinite(o.high)) return undefined;
  const a = Math.round(Math.max(lo, Math.min(hi, o.low))), b = Math.round(Math.max(lo, Math.min(hi, o.high)));
  const zone = { low: Math.min(a, b), high: Math.max(a, b) };
  return zone.low === lo && zone.high === hi ? undefined : zone;
}
/** A track's instrument stack from a file: up to 16 chains, each in range; none when it has no chain. */
export function readInstrumentStack(v: unknown): InstrumentStack | undefined {
  const chains = (Array.isArray(obj(v).chains) ? (obj(v).chains as unknown[]) : []).slice(0, MAX_STACK).map((c): InstrumentChain => {
    const co = obj(c);
    const instrument = INSTRUMENTS.includes(co.instrument as Instrument) ? (co.instrument as Instrument) : 'piano';
    const chain: InstrumentChain = { instrument };
    const so = obj(co.sound);
    if (isSynth(instrument) && Object.keys(so).length > 0) chain.sound = readSound(so, instrument);
    const keys = readZone(co.keys, 0, 127), velocities = readZone(co.velocities, 1, 127);
    if (keys) chain.keys = keys;
    if (velocities) chain.velocities = velocities;
    const volume = num(co.volume, 1, 0, 2), pan = num(co.pan, 0, -1, 1);
    if (volume !== 1) chain.volume = volume;
    if (pan !== 0) chain.pan = pan;
    if (co.muted === true) chain.muted = true;
    return chain;
  });
  return chains.length > 0 ? { chains } : undefined;
}
/** A sound from a file, each key in range, those left out at the instrument's own. */
const readSound = (so: Record<string, unknown>, instrument: SynthInstrument): Sound =>
  Object.fromEntries((Object.keys(SOUND_RANGE) as (keyof Sound)[]).map((k) => [k, num(so[k], SOUND_DEFAULTS[instrument][k], SOUND_RANGE[k].lo, SOUND_RANGE[k].hi)])) as unknown as Sound;
/** Every effect in a list, those in a stack's chains after the stack itself. */
export const allEffects = (fx: readonly Effect[]): Effect[] => fx.flatMap((e) => (e.kind === 'stack' ? [e, ...e.chains.flatMap((c) => c.fx)] : [e]));
/** A new stack: one empty chain and eight macros at 0, as a new rack in Live shows. */
export const newStack = (id: string): StackEffect => ({ id, kind: 'stack', on: true, chains: [{ fx: [] }], macros: Array.from({ length: 8 }, () => ({ value: 0, maps: [] })) });
/**
 * Another track keying an effect's compressors (Live 12 manual, 29.9.1 "Sidechain Parameters"): that track's level after
 * its volume and effects (or before them, with `pre`: a kick turned all the way down is still heard here), raised by `gain` dB (-24 to 24, 0 when left out), triggers them, in the share `mix` (0 to 1,
 * 1 when left out) of the sidechain to the effect's own sound. Automatic makeup is off while keyed.
 * The sidechain EQ (`eq`), with or without a track, lets only its band of what triggers it count: a filter of `type`
 * at `freq` Hz, with `q` and (shelves and peaking) `gain` dB; `on: false` keeps it but leaves it out.
 */
export interface Sidechain { track?: string; pre?: true; gain?: number; mix?: number; eq?: SideEq }
export interface SideEq { type: (typeof FILTER_TYPES)[number]; freq: number; q?: number; gain?: number; on?: false }
export const SIDECHAIN_GAIN = { lo: -24, hi: 24 } as const;
export const SIDE_EQ_RANGE = { freq: { lo: 20, hi: 20000, start: 100 }, q: { lo: 0.1, hi: 20, start: 0.7 }, gain: { lo: -24, hi: 24, start: 0 } } as const;
/** A sidechain from a file: a track id and an EQ, either or both, with the rest in range and left out at their defaults. */
export function readSidechain(v: unknown): Sidechain | undefined {
  const o = obj(v);
  const side: Sidechain = {};
  if (typeof o.track === 'string' && o.track) side.track = o.track.slice(0, 40);
  if (side.track !== undefined) {
    if (o.pre === true) side.pre = true;
    if (typeof o.gain === 'number' && Number.isFinite(o.gain) && o.gain !== 0) side.gain = Math.round(Math.max(SIDECHAIN_GAIN.lo, Math.min(SIDECHAIN_GAIN.hi, o.gain)) * 10) / 10;
    if (typeof o.mix === 'number' && Number.isFinite(o.mix) && o.mix !== 1) side.mix = Math.round(Math.max(0, Math.min(1, o.mix)) * 100) / 100;
  }
  const eo = o.eq && typeof o.eq === 'object' ? obj(o.eq) : null;
  if (eo) {
    const fit = (x: unknown, r: { lo: number; hi: number; start: number }) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(Math.max(r.lo, Math.min(r.hi, x)) * 1e6) / 1e6 : r.start);
    const eq: SideEq = { type: (FILTER_TYPES as readonly string[]).includes(eo.type as string) ? (eo.type as SideEq['type']) : 'lowpass', freq: fit(eo.freq, SIDE_EQ_RANGE.freq) };
    const q = fit(eo.q, SIDE_EQ_RANGE.q), gain = fit(eo.gain, SIDE_EQ_RANGE.gain);
    if (q !== SIDE_EQ_RANGE.q.start) eq.q = q;
    if (gain !== 0) eq.gain = gain;
    if (eo.on === false) eq.on = false;
    side.eq = eq;
  }
  return side.track !== undefined || side.eq ? side : undefined;
}
/** The four built-in effects; a song's own devices (`kind: "device"`) are the rest. */
export type EffectKind = Exclude<Effect['kind'], 'device' | 'stack' | 'plugin'>;
export type BuiltinEffect = Extract<Effect, { kind: EffectKind }>;
export const EFFECT_KINDS: EffectKind[] = ['eq', 'compressor', 'gate', 'limiter', 'saturator', 'drumbuss', 'autofilter', 'chorus', 'phaser', 'beatrepeat', 'pump', 'beatshaper', 'talkbox', 'delay', 'echo', 'reverb'];
export const EFFECT_NAMES: Record<EffectKind, string> = { eq: 'EQ', compressor: 'Compressor', gate: 'Gate', limiter: 'Limiter', saturator: 'Saturator', drumbuss: 'Drum Buss', autofilter: 'Auto Filter', chorus: 'Chorus-Ensemble', phaser: 'Phaser', beatrepeat: 'Beat Repeat', pump: 'Pump', beatshaper: 'Beat Shaper', talkbox: 'Talk Box', delay: 'Delay', echo: 'Echo', reverb: 'Reverb' };
/** An auto filter's filter types and LFO shapes, as a device's filter and LFO parts take them. */
export const AUTO_FILTER_TYPES = ['lowpass', 'highpass', 'bandpass', 'notch'] as const;
export type AutoFilterType = (typeof AUTO_FILTER_TYPES)[number];
/** Its circuit: clean, or as old synths' filters are (mobius-audio ladder.rs): twice as steep, driven, and singing with the resonance up. */
export const FILTER_CIRCUITS = ['clean', 'warm'] as const;
export type FilterCircuit = (typeof FILTER_CIRCUITS)[number];
export type LfoShape = (typeof LFO_SHAPES)[number];
/** Chorus-Ensemble's modes (Live 12, 29.8): the voice with the dry sound; three voices a side, wide, with the lows in the middle (no Feedback); or the voice alone (no Feedback or Dry/Wet). */
export const CHORUS_MODES = ['chorus', 'ensemble', 'vibrato'] as const;
export type ChorusMode = (typeof CHORUS_MODES)[number];
/** Where a Vibrato starts, as the engine has it (mobius-audio fx.rs "chorus"): a quicker, narrower wobble than a Chorus's. */
export const VIBRATO_START = { delay: 0.005, rate: 5, depth: 0.002 } as const;
/** Beat Repeat's mix modes (Live 12, 29.5): its repeats with the input, in its place, or alone. */
export const BEAT_REPEAT_MIXES = ['mix', 'insert', 'gate'] as const;
export type BeatRepeatMix = (typeof BEAT_REPEAT_MIXES)[number];
/** What Beat Shaper's curves move, and which part of the sound. */
export const SHAPER_LANES = ['volume', 'filter', 'pan', 'width', 'drive', 'time'] as const;
export type ShaperLane = (typeof SHAPER_LANES)[number];
export type ShaperCurves = Partial<Record<ShaperLane, AutoPoint[]>>;
export const SHAPER_BANDS = ['all', 'low', 'mid', 'high'] as const;
export type ShaperBand = (typeof SHAPER_BANDS)[number];
/** Talk Box's vowels (as in father, bed, see, go, too), and what moves its mouth from the first to the second. */
export const VOWELS = ['ah', 'eh', 'ee', 'oh', 'oo'] as const;
export type Vowel = (typeof VOWELS)[number];
export const MOUTH_MOVES = ['note', 'beat', 'hand'] as const;
export type MouthMoves = (typeof MOUTH_MOVES)[number];
/** Drum Buss's distortions (Live 12, 29.12): waveshaping, limiting, or clipping with a bass boost. */
export const BUSS_DRIVES = ['soft', 'medium', 'hard'] as const;
export type BussDrive = (typeof BUSS_DRIVES)[number];
/** Echo's channel modes, LFO waves and where its reverb sits (Live 12, 29.14). */
export const ECHO_MODES = ['stereo', 'pingpong', 'midside'] as const;
export type EchoMode = (typeof ECHO_MODES)[number];
export const ECHO_WAVES = ['sine', 'triangle', 'sawup', 'sawdown', 'square', 'noise'] as const;
export type EchoWave = (typeof ECHO_WAVES)[number];
export const ECHO_REVERB_AT = ['pre', 'post', 'feedback'] as const;
export type EchoReverbAt = (typeof ECHO_REVERB_AT)[number];
export type EchoFlag = 'link' | 'sync' | 'distort' | 'invert' | 'filter' | 'modSync' | 'x4' | 'gate' | 'duck' | 'repitch';
export type EchoNumber = 'left' | 'right' | 'leftMs' | 'rightMs' | 'leftOffset' | 'rightOffset' | 'input' | 'feedback' | 'hp' | 'hpRes' | 'lp' | 'lpRes' | 'rate' | 'freq' | 'phase' | 'modDelay' | 'modFilter' | 'envMix'
  | 'gateThreshold' | 'gateRelease' | 'duckThreshold' | 'duckRelease' | 'noise' | 'noiseMorph' | 'wobble' | 'wobbleMorph' | 'reverb' | 'decay' | 'stereo' | 'output' | 'mix';
/** Effects whose settings are words, not numbers, and where they start. */
export const EFFECT_WORDS: Partial<Record<EffectKind, Record<string, { choices: readonly string[]; start: string }>>> = {
  autofilter: { filter: { choices: AUTO_FILTER_TYPES, start: 'lowpass' }, circuit: { choices: FILTER_CIRCUITS, start: 'clean' }, shape: { choices: LFO_SHAPES, start: 'sine' } },
  beatrepeat: { mix: { choices: BEAT_REPEAT_MIXES, start: 'mix' } },
  drumbuss: { type: { choices: BUSS_DRIVES, start: 'soft' } },
  beatshaper: { band: { choices: SHAPER_BANDS, start: 'all' } },
  talkbox: { from: { choices: VOWELS, start: 'oh' }, to: { choices: VOWELS, start: 'ah' }, moves: { choices: MOUTH_MOVES, start: 'note' } },
  echo: { mode: { choices: ECHO_MODES, start: 'stereo' }, wave: { choices: ECHO_WAVES, start: 'sine' }, reverbAt: { choices: ECHO_REVERB_AT, start: 'post' } },
  chorus: { mode: { choices: CHORUS_MODES, start: 'chorus' } },
};
/** Effects with settings that are on or off, and where they start. */
export const EFFECT_FLAGS: Partial<Record<EffectKind, Record<string, boolean>>> = { chorus: { invert: false }, limiter: { truePeak: false, softClip: false }, drumbuss: { comp: false, force: false }, saturator: { keepLevel: false },
  echo: { link: true, sync: true, distort: false, invert: false, filter: true, modSync: false, x4: false, gate: false, duck: false, repitch: false } };
/** Those a new one has on that an older song's, which does not say, does not: such a song plays as it was made. */
const FLAGS_NEW: Partial<Record<EffectKind, Record<string, boolean>>> = { saturator: { keepLevel: true } };
/** Effects with drawn curves, and what a new one starts with: Beat Shaper swells back from each beat. */
export const EFFECT_CURVES: Partial<Record<EffectKind, ShaperCurves>> = { beatshaper: { volume: [{ beat: 0, value: 0, curve: 0.3 }, { beat: 0.6, value: 1 }] } };
/** The effects another track can key (Live 12, 29.9.1). */
export const KEYED_KINDS: readonly EffectKind[] = ['compressor', 'gate', 'pump', 'beatshaper', 'talkbox'];
/** Each effect's settings: range, and where a new one starts. */
export const EFFECT_PARAMS: { [K in EffectKind]: Record<string, { lo: number; hi: number; start: number }> } = {
  eq: {
    low: { lo: -18, hi: 18, start: 0 }, lowFreq: { lo: 30, hi: 400, start: 120 },
    mid: { lo: -18, hi: 18, start: 0 }, midFreq: { lo: 200, hi: 8000, start: 1000 }, midQ: { lo: 0.3, hi: 8, start: 1 },
    high: { lo: -18, hi: 18, start: 0 }, highFreq: { lo: 2000, hi: 16000, start: 6000 },
  },
  compressor: { threshold: { lo: -60, hi: 0, start: -18 }, ratio: { lo: 1, hi: 20, start: 4 }, attack: { lo: 0.001, hi: 0.5, start: 0.01 }, release: { lo: 0.02, hi: 1, start: 0.2 }, makeup: { lo: 0, hi: 24, start: 0 } },
  delay: { time: { lo: 0.25, hi: 2, start: 0.75 }, feedback: { lo: 0, hi: 0.9, start: 0.35 }, mix: { lo: 0, hi: 1, start: 0.25 } },
  reverb: { size: { lo: 0.3, hi: 8, start: 2 }, damp: { lo: 0, hi: 1, start: 0.4 }, mix: { lo: 0, hi: 1, start: 0.25 } },
  gate: { threshold: { lo: -80, hi: 0, start: -40 }, return: { lo: 0, hi: 24, start: 3 }, attack: { lo: 0.0001, hi: 0.15, start: 0.001 }, hold: { lo: 0.001, hi: 3, start: 0.01 }, release: { lo: 0.001, hi: 4, start: 0.1 }, floor: { lo: -90, hi: 0, start: -90 } },
  limiter: { gain: { lo: -24, hi: 24, start: 0 }, ceiling: { lo: -24, hi: 0, start: -0.3 }, release: { lo: 0.001, hi: 3, start: 0.05 } },
  saturator: { drive: { lo: -36, hi: 36, start: 6 }, shape: { lo: 0, hi: 1, start: 0 }, output: { lo: -36, hi: 36, start: 0 }, mix: { lo: 0, hi: 1, start: 1 } },
  autofilter: { cutoff: { lo: 20, hi: 20000, start: 1000 }, resonance: { lo: 0.1, hi: 20, start: 3 }, drive: { lo: 0, hi: 24, start: 0 }, rate: { lo: 0.01, hi: 40, start: 1 }, depth: { lo: 0, hi: 10000, start: 0 } },
  // `highpass` 0 is off; the engine filters the voice from 20 Hz to 2 kHz, as Live's High-Pass Frequency.
  chorus: { delay: { lo: 0.001, hi: 0.05, start: 0.012 }, rate: { lo: 0.01, hi: 10, start: 0.8 }, depth: { lo: 0, hi: 0.01, start: 0.003 }, feedback: { lo: 0, hi: 0.95, start: 0 }, highpass: { lo: 0, hi: 2000, start: 0 }, mix: { lo: 0, hi: 1, start: 0.5 } },
  phaser: { center: { lo: 50, hi: 10000, start: 800 }, rate: { lo: 0.01, hi: 10, start: 0.5 }, depth: { lo: 0, hi: 5000, start: 600 }, mix: { lo: 0, hi: 1, start: 0.5 } },
  // As the engine keeps them (mobius-audio buss.rs); Damp at its top is open.
  drumbuss: {
    trim: { lo: -24, hi: 0, start: 0 }, drive: { lo: 0, hi: 1, start: 0.2 }, crunch: { lo: 0, hi: 1, start: 0 }, damp: { lo: 500, hi: 20000, start: 20000 },
    transients: { lo: -1, hi: 1, start: 0 }, boom: { lo: 0, hi: 1, start: 0 }, freq: { lo: 30, hi: 90, start: 55 }, decay: { lo: 0, hi: 1, start: 0.5 },
    output: { lo: -24, hi: 12, start: 0 }, mix: { lo: 0, hi: 1, start: 1 },
  },
  // Times in sixteenths (`left`, `right`, `rate`) or milliseconds, as the engine takes them (mobius-audio echo.rs).
  echo: {
    left: { lo: 0.5, hi: 32, start: 4 }, right: { lo: 0.5, hi: 32, start: 4 }, leftMs: { lo: 1, hi: 5000, start: 250 }, rightMs: { lo: 1, hi: 5000, start: 250 },
    leftOffset: { lo: -0.33, hi: 0.33, start: 0 }, rightOffset: { lo: -0.33, hi: 0.33, start: 0 }, input: { lo: -24, hi: 12, start: 0 }, feedback: { lo: 0, hi: 1, start: 0.5 },
    hp: { lo: 20, hi: 20000, start: 100 }, hpRes: { lo: 0, hi: 1, start: 0 }, lp: { lo: 20, hi: 20000, start: 8000 }, lpRes: { lo: 0, hi: 1, start: 0 },
    rate: { lo: 0.25, hi: 128, start: 16 }, freq: { lo: 0.01, hi: 40, start: 0.5 }, phase: { lo: 0, hi: 360, start: 0 }, modDelay: { lo: 0, hi: 1, start: 0 }, modFilter: { lo: 0, hi: 1, start: 0 }, envMix: { lo: 0, hi: 1, start: 0 },
    gateThreshold: { lo: -80, hi: 0, start: -40 }, gateRelease: { lo: 0.001, hi: 2, start: 0.1 }, duckThreshold: { lo: -80, hi: 0, start: -30 }, duckRelease: { lo: 0.001, hi: 2, start: 0.2 },
    noise: { lo: 0, hi: 1, start: 0 }, noiseMorph: { lo: 0, hi: 1, start: 0.5 }, wobble: { lo: 0, hi: 1, start: 0 }, wobbleMorph: { lo: 0, hi: 1, start: 0.5 },
    reverb: { lo: 0, hi: 1, start: 0 }, decay: { lo: 0, hi: 1, start: 0.5 }, stereo: { lo: 0, hi: 2, start: 1 }, output: { lo: -24, hi: 12, start: 0 }, mix: { lo: 0, hi: 1, start: 0.5 },
  },
  // In sixteenths, as the engine takes them (mobius-audio fx.rs `Repeat`): a 1/32 interval or grid is half of one.
  beatrepeat: {
    interval: { lo: 0.5, hi: 64, start: 16 }, offset: { lo: 0, hi: 15, start: 0 }, gate: { lo: 1, hi: 64, start: 8 }, grid: { lo: 0.5, hi: 16, start: 2 },
    chance: { lo: 0, hi: 1, start: 1 }, decay: { lo: 0, hi: 1, start: 0 }, volume: { lo: -36, hi: 12, start: 0 },
  },
  // Lows under `lowFreq`, highs over `highFreq`, the middle between (mobius-audio shaper.rs).
  beatshaper: { rate: { lo: 1, hi: 64, start: 4 }, amount: { lo: 0, hi: 1, start: 1 }, smooth: { lo: 0, hi: 1, start: 0.1 }, resonance: { lo: 0, hi: 1, start: 0.2 }, lowFreq: { lo: 40, hi: 1000, start: 200 }, highFreq: { lo: 1000, hi: 12000, start: 3000 } },
  // `rate` and `time` in sixteenths, as the engine takes them (mobius-audio pump.rs, talk.rs).
  pump: { amount: { lo: 0, hi: 1, start: 0.7 }, length: { lo: 0.05, hi: 1, start: 0.6 }, rate: { lo: 1, hi: 32, start: 4 } },
  talkbox: { time: { lo: 0.25, hi: 64, start: 2 }, mouth: { lo: 0, hi: 1, start: 0 }, tone: { lo: -12, hi: 12, start: 0 }, sharp: { lo: 0, hi: 1, start: 0.5 }, drive: { lo: 0, hi: 1, start: 0.3 }, mix: { lo: 0, hi: 1, start: 1 } },
};
/** About what Saturator's Keep the level turns the driven sound by, for the Workbench, which has no part that follows
 *  the level: from a sine 9 dB under full, as the engine shapes it (voice.rs `shape`). */
function keptLevel(driveDb: number, shape: number): number {
  const k = 1 + Math.round(shape * 20) * 1.5, gain = 10 ** (driveDb / 20);
  let was = 0, is = 0;
  for (let i = 0; i < 64; i++) {
    const x = 0.355 * Math.sin((i / 64) * 2 * Math.PI), y = Math.tanh(k * Math.max(-1, Math.min(1, x * gain))) / Math.tanh(k);
    was += x * x; is += y * y;
  }
  return Math.sqrt(was / is);
}

/**
 * Each built-in effect as the device it is: the same parts and cables a song's own device would use, so the four
 * effects and every device are played by one piece of code. Heard exactly as before the effects were devices.
 */
export function builtinDevice(e: BuiltinEffect): Device | null {
  const p = (id: string, kind: DevicePart['kind'], settings: Record<string, string | number> = {}): DevicePart => ({ ...partStarts(kind), ...settings, id, kind });
  switch (e.kind) {
    case 'eq':
      return { name: 'EQ', parts: [p('in', 'input'), p('low', 'filter', { type: 'lowshelf', cutoff: e.lowFreq, gain: e.low }), p('mid', 'filter', { type: 'peaking', cutoff: e.midFreq, resonance: e.midQ, gain: e.mid }), p('high', 'filter', { type: 'highshelf', cutoff: e.highFreq, gain: e.high }), p('out', 'output')],
        cables: [['in', 'low'], ['low', 'mid'], ['mid', 'high'], ['high', 'out']], controls: [] };
    case 'compressor':
      return { name: 'Compressor', parts: [p('in', 'input'), p('comp', 'compressor', { threshold: e.threshold, ratio: e.ratio, attack: e.attack, release: e.release, knee: 6 }), p('makeup', 'gain', { gain: 10 ** (e.makeup / 20) }), p('out', 'output')],
        cables: [['in', 'comp'], ['comp', 'makeup'], ['makeup', 'out']], controls: [] };
    case 'delay':
      return { name: 'Delay', parts: [p('in', 'input'), p('echo', 'delay', { time: e.time }), p('back', 'gain', { gain: e.feedback }), p('mix', 'mix', { amount: e.mix }), p('out', 'output')],
        cables: [['in', 'mix.dry'], ['in', 'echo'], ['echo', 'back'], ['back', 'echo'], ['echo', 'mix.wet'], ['mix', 'out']], controls: [] };
    case 'reverb':
      return { name: 'Reverb', parts: [p('in', 'input'), p('room', 'reverb', { size: e.size, damp: e.damp }), p('mix', 'mix', { amount: e.mix }), p('out', 'output')],
        cables: [['in', 'mix.dry'], ['in', 'room'], ['room', 'mix.wet'], ['mix', 'out']], controls: [] };
    case 'saturator':
      return { name: 'Saturator', parts: [p('in', 'input'), p('drive', 'gain', { gain: 10 ** (e.drive / 20) }), p('shape', 'drive', { amount: e.shape }), p('output', 'gain', { gain: 10 ** (e.output / 20) * (e.keepLevel ? keptLevel(e.drive, e.shape) : 1) }), p('mix', 'mix', { amount: e.mix }), p('out', 'output')],
        cables: [['in', 'mix.dry'], ['in', 'drive'], ['drive', 'shape'], ['shape', 'output'], ['output', 'mix.wet'], ['mix', 'out']], controls: [] };
    case 'autofilter':
      // The warm circuit is not a part the Workbench draws.
      if (e.circuit === 'warm') return null;
      return { name: 'Auto Filter', parts: [p('in', 'input'), p('f', 'filter', { type: e.filter, cutoff: e.cutoff, resonance: e.resonance, gain: 0 }), p('lfo', 'lfo', { rate: e.rate, depth: e.depth, shape: e.shape }), p('out', 'output')],
        cables: [['in', 'f'], ['lfo', 'f.cutoff'], ['f', 'out']], controls: [] };
    case 'phaser': {
      const stages = ['a1', 'a2', 'a3', 'a4'];
      return { name: 'Phaser', parts: [p('in', 'input'), ...stages.map((id) => p(id, 'filter', { type: 'allpass', cutoff: e.center, resonance: 0.7, gain: 0 })), p('lfo', 'lfo', { rate: e.rate, depth: e.depth }), p('mix', 'mix', { amount: e.mix }), p('out', 'output')],
        cables: [['in', 'mix.dry'], ['in', 'a1'], ['a1', 'a2'], ['a2', 'a3'], ['a3', 'a4'], ['a4', 'mix.wet'], ...stages.map((id): [string, string] => ['lfo', `${id}.cutoff`]), ['mix', 'out']], controls: [] };
    }
    // The gate, limiter, Beat Repeat, Pump, Beat Shaper and Talk Box are parts the Workbench doesn't draw yet, and the chorus's delay is in seconds,
    // not beats.
    default:
      return null;
  }
}
/** A part kind's settings where they start. */
export const partStarts = (kind: DevicePart['kind']): Record<string, string | number> => Object.fromEntries(Object.entries(PART_KINDS[kind].settings as Record<string, PartSetting>).map(([k, s]) => [k, s.start]));

/** A new effect of a kind, with its starting settings. */
export function newEffect(kind: EffectKind, id: string): Effect {
  return { id, kind, on: true, ...Object.fromEntries(Object.entries(EFFECT_PARAMS[kind]).map(([k, r]) => [k, r.start])), ...Object.fromEntries(Object.entries(EFFECT_WORDS[kind] ?? {}).map(([k, w]) => [k, w.start])), ...EFFECT_FLAGS[kind], ...FLAGS_NEW[kind], ...(EFFECT_CURVES[kind] ? { curves: readCurves(EFFECT_CURVES[kind]) } : {}) } as Effect;
}
/** An effect id not yet on the track. */
export function freshEffectId(track: { fx?: readonly Effect[] }): string {
  // Ids are unique across a stack's chains too, since automation reaches an effect in a chain by its own id.
  const used = new Set(allEffects(track.fx ?? []).map((e) => e.id));
  let n = (track.fx?.length ?? 0) + 1;
  while (used.has(`fx${n}`)) n++;
  return `fx${n}`;
}

/**
 * A clip in the Session view: a short loop of notes for one track, started and stopped live. Its notes start from the
 * clip's own beat 0 and it goes round every `bars` bars.
 */
export interface Clip { name: string; bars: number; notes: SongNote[]; /** The groove in the Groove Pool it plays with (Live 12, 14); left out, as written. */ groove?: string; /** What happens when it has played a while (Live 12, 16.7 "Follow Actions"); left out, it goes round. */ follow?: Follow; /** On an audio track: the sound it plays. */ audio?: ClipAudio; /** Its clip envelopes (Live 12, 27), in its own beats: see `readEnvelopes`. */ envelopes?: Automation; /** Envelopes with a loop of their own: see `readEnvelopes`. */ unlinked?: Unlinked }
/**
 * An audio clip's sound (Live 12 manual, chapter 9), as the engine reads it (mobius-audio song.rs `Audio`): a WAV file
 * in the song's folder (`file`, relative to it), from `offset` seconds in, at `gainDb`. Unwarped, it plays at its own
 * speed; warped, it follows the song's tempo by its `bpm` or its warp `markers` (a sample frame of the file at a beat
 * of the clip, as WaveformView's WarpMarker). `mode` is the warp mode, "repitch" first. `transpose` is its pitch in
 * semitones, hundredths as cents (8.4.7 "Clip Gain and Pitch"), -48 to 48: only a warped clip in a mode that keeps pitch.
 */
export interface ClipAudio { file: string; gainDb?: number; transpose?: number; offset?: number; warp?: boolean; mode?: string; bpm?: number; markers?: { sample: number; beat: number }[]; /** Notes moved in the pitch editor (crates/mobius-audio/src/pitch.rs `retune`): stretches of the file, in seconds, and how far each is moved, in semitones (hundredths as cents), −24 to 24. */ tune?: Tune[] }
/** `drift`: how much of its drift and vibrato is taken out, 0 (as sung, left out) to 1 (held steady). */
/** `time`: how far it is moved in time, in seconds (earlier below 0, left out at 0); it keeps its length, and the sound
 *  out to the notes either side is stretched or squeezed to meet it. */
/** `formant`: how far its formants (the voice's character, apart from its note) are moved, in semitones, −12 to 12. */
export interface Tune { start: number; end: number; shift: number; drift?: number; time?: number; formant?: number }
/** The most notes a clip keeps moved. */
export const MAX_TUNE = 4000;

/**
 * A sampler's sound (Live 12 manual, 36.8 "Working with Samples"), as the engine reads it (mobius-audio sampler.rs
 * `SamplerSound`): a WAV in the song's folder (`file`) played from `start` to `end` seconds, at its own pitch on the
 * `root` note (60 when left out). Classic (the default) plays as long as a key is held, through the track's
 * attack/decay/sustain/release, and goes round from `loopStart` when `loop`; One-Shot plays it through (or until the key
 * lifts, with `gate`), faded in and out by `fadeIn` and `fadeOut` seconds. A sampler track's sound, or a drum pad's.
 */
/** How a slicing sampler's slices were placed (Live 12, 36.8.3 Slice By): at hits, beat divisions, equal parts, or by hand. */
export type SliceBy = 'transient' | 'beat' | 'region' | 'manual';
export type SlicePlayback = 'mono' | 'poly' | 'thru';
export interface SamplerSound { file: string; mode?: 'classic' | 'oneshot' | 'slice' | 'grain'; /** Grain: how its grains are read (see `GrainSettings`). */ grain?: GrainSettings; /** Slicing: where each slice starts, seconds of the file, in order; slice n plays from note 36 + n (C1 up). */ slices?: number[]; sliceBy?: SliceBy; /** Slice By Transient: 0 to 1, more slices higher. */ sensitivity?: number; /** Slice By Beat: the division in beats (0.25 a sixteenth). */ division?: number; /** Slice By Region: how many equal parts. */ regions?: number; playback?: SlicePlayback; root?: number; gainDb?: number; start?: number; end?: number; loop?: boolean; loopStart?: number; gate?: boolean; fadeIn?: number; fadeOut?: number }

/**
 * Grain (sampler.rs): the region read as a cloud of short overlapping grains from around `position` (0 to 1 of the
 * region), `spray` scattering where (0 to 1 of the region), each `size` seconds long, `density` a second, panned about
 * by `spread` (0 to 1); `scan` moves the position while a key is held (-1 to 1: at 1, the whole region in a second).
 */
export interface GrainSettings { position: number; spray: number; size: number; density: number; scan: number; spread: number }
export const GRAIN_DEFAULTS: GrainSettings = { position: 0.3, spray: 0.05, size: 0.08, density: 30, scan: 0, spread: 0.3 };
export const GRAIN_RANGE: Record<keyof GrainSettings, { lo: number; hi: number }> = { position: { lo: 0, hi: 1 }, spray: { lo: 0, hi: 1 }, size: { lo: 0.01, hi: 0.5 }, density: { lo: 1, hi: 100 }, scan: { lo: -1, hi: 1 }, spread: { lo: 0, hi: 1 } };

/** The most slices a sampler has, as Simpler's 64 pads; the first plays from C1 (MIDI 36). */
export const MAX_SLICES = 64;
export const FIRST_SLICE = 36;
/** Slice By Beat's divisions, in beats: a 1/32 note to four bars of 4/4. */
export const SLICE_DIVISIONS: readonly number[] = [0.125, 0.25, 0.5, 1, 2, 4, 8, 16];

/** A sampler's sound from a file, or undefined when it names none. */
export function readSampler(v: unknown): SamplerSound | undefined {
  const a = obj(v);
  if (typeof a.file !== 'string' || !a.file.trim()) return undefined;
  const out: SamplerSound = { file: a.file.slice(0, 400) };
  const secs = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.min(x, 24 * 3600) : undefined);
  if (a.mode === 'oneshot' || a.mode === 'slice' || a.mode === 'grain') out.mode = a.mode;
  if (out.mode === 'grain' && a.grain && typeof a.grain === 'object') {
    const g = obj(a.grain);
    out.grain = Object.fromEntries((Object.keys(GRAIN_RANGE) as (keyof GrainSettings)[]).map((k) => [k, num(g[k], GRAIN_DEFAULTS[k], GRAIN_RANGE[k].lo, GRAIN_RANGE[k].hi)])) as unknown as GrainSettings;
  }
  if (out.mode === 'slice') {
    if (Array.isArray(a.slices)) out.slices = [...new Set(a.slices.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0).map((x) => Math.round(Math.min(x, 24 * 3600) * 1e5) / 1e5))].sort((x, y) => x - y).slice(0, MAX_SLICES);
    if (a.sliceBy === 'transient' || a.sliceBy === 'beat' || a.sliceBy === 'region' || a.sliceBy === 'manual') out.sliceBy = a.sliceBy;
    if (typeof a.sensitivity === 'number' && Number.isFinite(a.sensitivity)) out.sensitivity = num(a.sensitivity, 0.5, 0, 1);
    if (typeof a.division === 'number' && SLICE_DIVISIONS.includes(a.division)) out.division = a.division;
    if (typeof a.regions === 'number' && Number.isFinite(a.regions)) out.regions = Math.round(num(a.regions, 8, 1, MAX_SLICES));
    if (a.playback === 'poly' || a.playback === 'thru') out.playback = a.playback;
  }
  if (typeof a.root === 'number' && Number.isFinite(a.root) && Math.round(a.root) !== 60) out.root = Math.round(num(a.root, 60, 0, 127));
  if (typeof a.gainDb === 'number' && Number.isFinite(a.gainDb) && a.gainDb !== 0) out.gainDb = num(a.gainDb, 0, -70, 24);
  for (const k of ['start', 'end', 'loopStart', 'fadeIn', 'fadeOut'] as const) { const t = secs(a[k]); if (t !== undefined && (t > 0 || k === 'end')) out[k] = t; }
  if (a.loop === true) out.loop = true;
  if (a.gate === true) out.gate = true;
  return out;
}

/** An audio clip's sound from a file, or undefined when it has none it can play (no file). */
export function readAudio(v: unknown): ClipAudio | undefined {
  const a = obj(v);
  if (typeof a.file !== 'string' || !a.file.trim()) return undefined;
  const audio: ClipAudio = { file: a.file.slice(0, 400) };
  if (typeof a.gainDb === 'number' && Number.isFinite(a.gainDb) && a.gainDb !== 0) audio.gainDb = num(a.gainDb, 0, -70, 24);
  if (typeof a.transpose === 'number' && Number.isFinite(a.transpose) && a.transpose !== 0) audio.transpose = num(a.transpose, 0, -48, 48);
  if (typeof a.offset === 'number' && Number.isFinite(a.offset) && a.offset > 0) audio.offset = num(a.offset, 0, 0, 24 * 3600);
  if (a.warp === true) audio.warp = true;
  if (Array.isArray(a.tune)) {
    const tune = a.tune.flatMap((u): Tune[] => {
      const o = obj(u);
      const ok = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
      const drift = ok(o.drift) ? Math.round(Math.max(0, Math.min(1, o.drift)) * 100) / 100 : 0;
      const formant = ok(o.formant) ? Math.round(Math.max(-12, Math.min(12, o.formant)) * 10) / 10 : 0;
      const time = ok(o.time) ? Math.round(Math.max(-10, Math.min(10, o.time)) * 1000) / 1000 : 0;
      if (!ok(o.start) || !ok(o.end) || !ok(o.shift) || o.start < 0 || o.end <= o.start || (o.shift === 0 && !drift && !time && !formant)) return [];
      return [{ start: Math.min(o.start, 24 * 3600), end: Math.min(o.end, 24 * 3600), shift: Math.round(Math.max(-24, Math.min(24, o.shift)) * 100) / 100, ...(drift ? { drift } : {}), ...(time ? { time } : {}), ...(formant ? { formant } : {}) }];
    }).slice(0, MAX_TUNE);
    if (tune.length) audio.tune = tune;
  }
  if (typeof a.mode === 'string' && a.mode) audio.mode = a.mode.slice(0, 20);
  if (typeof a.bpm === 'number' && Number.isFinite(a.bpm) && a.bpm > 0) audio.bpm = num(a.bpm, 120, 20, 999);
  const markers = (Array.isArray(a.markers) ? a.markers : []).flatMap((m) => {
    const mo = obj(m);
    return typeof mo.sample === 'number' && typeof mo.beat === 'number' && Number.isFinite(mo.sample) && Number.isFinite(mo.beat) && mo.sample >= 0 ? [{ sample: mo.sample, beat: mo.beat }] : [];
  }).slice(0, 4096);
  if (markers.length > 0) audio.markers = markers;
  return audio;
}
export const CLIP_BARS = [1, 2, 4, 8, 16] as const;
/** The rows of the Session view are scenes: one clip slot per track in each. */
export const MIN_SCENES = 4;
export const MAX_SCENES = 64;

/** A track: its instrument and notes, its colour, in the mix its `volume` (0 to 1) and `pan` (-1 left to 1 right), and its effects. */
/**
 * A point on an automation line: where in the song (beats from 0), the setting there, and how the line bends on its
 * way to the next point (Live 12 manual, 25.5.2: `curve` -1 to 1, 0 or left out straight; toward 1 it moves early).
 */
export interface AutoPoint { beat: number; value: number; curve?: number }

/** A song's automation, by setting: "volume" and sends 0 to 1, "pan" -1 to 1, "send:<return id>", and "fx:<id>:<setting>" in the setting's own units (a device's settings keep to its range where it plays). */
export type Automation = Record<string, AutoPoint[]>;
/** What each automated setting's values may be: pan goes -1 to 1, the rest 0 to 1 (device settings by their own range, next). */
export const autoRange = (name: string): { lo: number; hi: number } => (name === 'tempo' ? { lo: 30, hi: 300 } : name === 'pan' ? { lo: -1, hi: 1 } : name === 'synth:cutoff' ? { lo: 20, hi: 20000 } : name.startsWith('fx:') || name.startsWith('plugin:') ? { lo: -1e6, hi: 1e6 } : { lo: 0, hi: 1 });
/** Effect settings go by the effect's id and the setting's name; a Workbench device's by "<part id>.<setting>"; the
 * instrument's filter by "synth:cutoff" (Hz) and "synth:resonance" (0 to 1); a plug-in instrument's by "plugin:p<id>". */
const AUTO_NAME = /^(volume|pan|tempo|send:[\w-]{1,40}|fx:[\w-]{1,20}:[\w-]{1,40}(\.[\w-]{1,40})?|synth:(cutoff|resonance)|plugin:p\d{1,10})$/;

/** Automation points read from a file: in the song, values kept in range, in order. */
export function readAuto(list: unknown, beats: number, range: { lo: number; hi: number } = { lo: 0, hi: 1 }): AutoPoint[] {
  const points = (Array.isArray(list) ? list : []).slice(0, 512).flatMap((p): AutoPoint[] => {
    const o = obj(p);
    if (typeof o.beat !== 'number' || typeof o.value !== 'number' || !Number.isFinite(o.beat) || !Number.isFinite(o.value)) return [];
    const point: AutoPoint = { beat: Math.round(Math.max(0, Math.min(beats, o.beat)) * 1e4) / 1e4, value: Math.round(Math.max(range.lo, Math.min(range.hi, o.value)) * 1e6) / 1e6 };
    if (typeof o.curve === 'number' && Number.isFinite(o.curve) && Math.abs(o.curve) >= 0.001) point.curve = Math.round(Math.max(-1, Math.min(1, o.curve)) * 1000) / 1000;
    return [point];
  });
  return points.sort((a, b) => a.beat - b.beat);
}

/** A song's or Main's automation from a file, by setting; `old` is a pre-`auto` volume line, read as `auto.volume`. */
export function readAutomation(v: unknown, beats: number, old?: unknown): Automation | undefined {
  const o = obj(v);
  const out: Automation = {};
  for (const [name, list] of Object.entries(o).slice(0, 64)) {
    if (!AUTO_NAME.test(name)) continue;
    const points = readAuto(list, beats, autoRange(name));
    if (points.length > 0) out[name] = points;
  }
  if (!out.volume && old !== undefined) { const points = readAuto(old, beats); if (points.length > 0) out.volume = points; }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** An LFO's shapes, as the engine plays them: "saw" rises, "ramp" falls. */
export const MOD_SHAPES = ['sine', 'triangle', 'square', 'saw', 'ramp'] as const;
export type ModShape = (typeof MOD_SHAPES)[number];
export const MOD_RANGE = { rate: { lo: 0.01, hi: 40 }, sync: { lo: 0.0625, hi: 64 }, attack: { lo: 0.001, hi: 2 }, release: { lo: 0.01, hi: 5 } } as const;
/**
 * A modulator on a track (Live 12's LFO and Envelope Follower, as devices mapped to a setting): it moves `target`
 * (named as automation is) by `amount`, in that setting's own units, times what it makes, added around where the setting
 * is. An LFO makes -1 to 1 along `shape` (sine when left out), at `rate` Hz, or once every `sync` beats, starting
 * `phase` (0 to 1) round at the song's start. A follower makes 0 to 1 from the track's level, rising over `attack`
 * seconds and falling over `release`. A shaper (Live 12's Shaper) is timed as an LFO and makes -1 to 1 along the line
 * its `points` draw through one round (each `beat` 0 to 1 in the round, `value` -1 to 1, `curve` as automation's), up
 * to 64 of them. `on: false` turns it off.
 */
export const MAX_SHAPER_POINTS = 64;
/** A control device built in the Workbench: its map parts say what it moves (device-format.ts, control.rs). */
export interface DeviceModulator { kind: 'device'; device: Device; on?: false }
export type Modulator = BuiltinModulator | DeviceModulator;
export interface BuiltinModulator { points?: AutoPoint[]; kind: 'lfo' | 'shaper' | 'follow'; target: string; amount: number; rate?: number; sync?: number; shape?: ModShape; phase?: number; attack?: number; release?: number; on?: false }
/** A track's modulators from a file: a known kind and target, the rest in range and left out at their defaults. */
/** A shaper's line from a file: up to 64 points, in order through one round, each in range. */
export function readShaperPoints(v: unknown): AutoPoint[] {
  return (Array.isArray(v) ? v : []).flatMap((p): AutoPoint[] => {
    const o = obj(p);
    if (typeof o.beat !== 'number' || typeof o.value !== 'number' || !Number.isFinite(o.beat) || !Number.isFinite(o.value)) return [];
    const point: AutoPoint = { beat: Math.round(Math.max(0, Math.min(1, o.beat)) * 1e6) / 1e6, value: Math.round(Math.max(-1, Math.min(1, o.value)) * 1e6) / 1e6 };
    if (typeof o.curve === 'number' && Number.isFinite(o.curve) && Math.abs(o.curve) >= 0.001) point.curve = Math.round(Math.max(-1, Math.min(1, o.curve)) * 1e6) / 1e6;
    return [point];
  }).sort((a, b) => a.beat - b.beat).slice(0, MAX_SHAPER_POINTS);
}
/** Beat Shaper's curves from a file: each one it knows, up to 64 points in order, values 0 to 1; none with no points. */
export function readCurves(v: unknown): ShaperCurves {
  const o = obj(v);
  return Object.fromEntries(SHAPER_LANES.flatMap((lane) => {
    const points = readShaperPoints(o[lane]).map((p) => ({ ...p, value: Math.max(0, p.value) }));
    return points.length ? [[lane, points]] : [];
  }));
}
export function readMods(v: unknown): Modulator[] | undefined {
  const fit = (x: unknown, r: { lo: number; hi: number }) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(Math.max(r.lo, Math.min(r.hi, x)) * 1e4) / 1e4 : undefined);
  const mods = (Array.isArray(v) ? v : []).slice(0, 16).flatMap((m): Modulator[] => {
    const o = obj(m);
    if (o.kind === 'device') {
      // One that breaks a rule is refused when the song is read, as a sound device is.
      const read = parseDevice({ ...obj(o.device), for: 'control' });
      return 'error' in read ? [] : [{ kind: 'device', device: read.device, ...(o.on === false ? { on: false as const } : {}) }];
    }
    if ((o.kind !== 'lfo' && o.kind !== 'shaper' && o.kind !== 'follow') || typeof o.target !== 'string' || !AUTO_NAME.test(o.target)) return [];
    if (typeof o.amount !== 'number' || !Number.isFinite(o.amount)) return [];
    const mod: BuiltinModulator = { kind: o.kind, target: o.target, amount: Math.round(Math.max(-1e6, Math.min(1e6, o.amount)) * 1e4) / 1e4 };
    if (o.kind === 'lfo' || o.kind === 'shaper') {
      const rate = fit(o.rate, MOD_RANGE.rate), sync = fit(o.sync, MOD_RANGE.sync), phase = fit(o.phase, { lo: 0, hi: 1 });
      if (rate !== undefined && rate !== 1) mod.rate = rate;
      if (sync !== undefined) mod.sync = sync;
      if (o.kind === 'lfo' && typeof o.shape === 'string' && (MOD_SHAPES as readonly string[]).includes(o.shape) && o.shape !== 'sine') mod.shape = o.shape as ModShape;
      if (o.kind === 'shaper') mod.points = readShaperPoints(o.points);
      if (phase) mod.phase = phase;
    } else {
      const attack = fit(o.attack, MOD_RANGE.attack), release = fit(o.release, MOD_RANGE.release);
      if (attack !== undefined && attack !== 0.01) mod.attack = attack;
      if (release !== undefined && release !== 0.2) mod.release = release;
    }
    if (o.on === false) mod.on = false;
    return [mod];
  });
  return mods.length > 0 ? mods : undefined;
}

/**
 * A clip's envelopes from a file (Live 12 manual, 27 "Clip Envelopes"), in the clip's own beats: "volume" (0 to 1, a
 * share of the track's volume), "pan" (-1 to 1, added to the track's pan) and "send:<return id>" (0 to 1, a share of
 * that send), "fx:<effect id>:<setting>" and "synth:cutoff" / "synth:resonance" (the setting itself, in its own
 * units, over its automation while the clip plays). They go round the clip's loop with it, unless `unlinked` gives one its own loop (27.3): from `start` to `end`
 * in its own beats, going round from when the clip starts, whatever the clip's loop; its points may run to its end.
 */
export function readEnvelopes(v: unknown, beats: number, unlinked?: Unlinked): Automation | undefined {
  const all = readAutomation(v, Math.max(beats, ...Object.values(unlinked ?? {}).map((u) => u.end)));
  // A linked envelope ends with the clip.
  const out = Object.fromEntries(Object.entries(all ?? {}).map(([name, points]) => [name, unlinked?.[name] ? points : points.map((p) => (p.beat > beats ? { ...p, beat: beats } : p))]));
  return Object.keys(out).length > 0 ? out : undefined;
}
/** Envelopes with a loop of their own (Live 12, 27.3), by name: in beats from the clip's start. */
export type Unlinked = Record<string, { start: number; end: number }>;
/** The longest an unlinked envelope's loop runs, in beats (64 bars). */
export const MAX_UNLINKED = 256;
/** A clip's unlinked envelopes from a file: known names, each with a loop that ends after it starts. */
export function readUnlinked(v: unknown): Unlinked | undefined {
  const out: Unlinked = {};
  for (const [name, span] of Object.entries(obj(v)).slice(0, 64)) {
    const o = obj(span);
    if (!AUTO_NAME.test(name) || typeof o.start !== 'number' || typeof o.end !== 'number' || !Number.isFinite(o.start) || !Number.isFinite(o.end)) continue;
    const start = Math.round(Math.max(0, Math.min(MAX_UNLINKED, o.start)) * 1e4) / 1e4, end = Math.round(Math.max(0, Math.min(MAX_UNLINKED, o.end)) * 1e4) / 1e4;
    if (end > start) out[name] = { start, end };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The overridden settings (Live 12, 25.4): names, once each. */
export function readAutoOff(v: unknown): string[] | undefined {
  const names = [...new Set((Array.isArray(v) ? v : []).filter((n): n is string => typeof n === 'string' && AUTO_NAME.test(n)))].slice(0, 64);
  return names.length > 0 ? names : undefined;
}

export { bend };
/** An automation line's value at a beat, along each segment's bend, as the engine works it out (song.rs `auto_value_at`). */
export const autoValueAt: (points: readonly AutoPoint[], beat: number, empty: number) => number = lineAt;

/**
 * A clip in the Arrange view: where it sits in the song (`start` and `length`, in beats) and its notes, timed from the
 * clip's own start. Clips on a track are in time order and never overlap. A muted clip is kept but not played.
 */
/**
 * A clip in Arrange: `length` song beats from `start`. Its notes are in its own time, from 0. As in Live, it plays from
 * `offset` (its start marker) in its own time; with a `loop` it goes round from `loop.start` to `loop.end` until
 * `length` runs out, so stretching a looped clip repeats it. The engine plays it the same way (song.rs `notes_of`).
 */
export interface ArrangeClip { id: string; start: number; length: number; name?: string; muted?: boolean; loop?: { start: number; end: number }; offset?: number; notes: SongNote[]; /** The groove in the Groove Pool it plays with (Live 12, 14); left out, as written. */ groove?: string; /** On an audio track: the sound it plays. */ audio?: ClipAudio; /** Its clip envelopes (Live 12, 27), in its own beats, going round its loop: see `readEnvelopes`. */ envelopes?: Automation; /** Envelopes with a loop of their own: see `readEnvelopes`. */ unlinked?: Unlinked; /** In a track's main lane: the take lane (by id) it was comped from (studio-takes.ts). */ take?: string; /** An audio clip's fade in and fade out (Live 12, 22.x "Audio Clip Fades"), in beats from its start and to its end; together never longer than the clip. Where two clips meet, the engine crossfades them over the longer of the two (or 10 ms when neither has one). */ fadeIn?: number; fadeOut?: number; /** An audio clip that is singing: who sang it and what (studio-singer.ts). */ sung?: Sung }

/**
 * What a sung clip sings, so it can be sung again: the singer (`voice` as `speakVoice` names it; left out, the example
 * singer) by `name`, the notes in seconds from the file's start, each with the word it holds (none holds the word before),
 * and how many octaves the take was moved. `file` is the take, so a clip given another sound is no longer one of these.
 * `from` is the MIDI clip it was sung from, whose notes are read again when the whole part is.
 */
export interface Sung { file: string; name: string; voice?: string; tune?: SpeakTune; seed: number; octaves?: number; notes: { start: number; length: number; pitch: number; word?: string }[]; from?: { track: string; clip: string } }

/** A take lane (Live 12's take lanes, for comping): one recorded pass, or a lane made by hand, under its track in Arrange. Only the track's main lane (`clips`) plays. */
export interface Take { id: string; name: string; clips: ArrangeClip[] }

export interface Track { id: string; name: string; /** "audio" for an audio track (it plays its clips' sounds, not notes); left out, a MIDI track. */ kind?: 'audio' | 'sampler' | 'plugin'; /** A sampler track's sound: its notes play it (none until a sample is dropped on it). */ sampler?: SamplerSound; /** A plug-in track's instrument (`kind` "plugin"): its notes play the plug-in. */ plugin?: PluginInstrument; /** Frozen (Live 12, 38.1.4): this render plays in Arrange in place of its notes, clips and effects, which can't be edited until it is unfrozen. */ frozen?: { file: string; /** How long the file is, in seconds (to flatten it). */ seconds?: number; }; /** An audio track's input, by channel of the sound input (Live 12, 19.1). */ input?: number; /** An audio track that records what Main plays (Live 12's Resampling, 19.1) in place of an input; it is not heard as it records. */ resample?: true; /** An audio track that records another track's sound (Live 12's Audio From a track, 19.1), by its id: what it sends to Main, after its effects, volume and pan. */ audioFrom?: string; /** When an audio track hears its input (Live 12's Monitor, 19.2): left out, Auto (while armed); "in" always, in place of its clips; "off" never, though an armed one still records. */ monitor?: 'in' | 'off'; instrument: Instrument; volume: number; pan: number; muted: boolean; solo: boolean; color: TrackColour; /** False when the instrument is switched off (bypassed); the track's effects stay as they are. */ instrumentOn?: false; /** The Arrange view's clips, in time order. */ clips: ArrangeClip[]; sound?: Sound; /** A string track's settings (`instrument` "string"). */ string?: StringSound; /** A mallet track's settings (`instrument` "mallet"). */ mallet?: MalletSound; /** A breath track's settings. */ breath?: BreathSound; /** A recorded track's settings (`instrument` "recorded"). */ recorded?: RecordedSound; /** An electric piano track's settings (`instrument` "electric"). */ electric?: ElectricSound; /** A wavetable synth track's settings (`instrument` "wavetable"). */ wavetable?: WavetableSound; /** A wavetable track's own table (Live 12's Wavetable takes a dropped sample): the sample in the song's folder that one cycle from each of 16 places along it is cut from, played by an oscillator on table `user`. */ userTable?: { file: string }; /** An FM synth track's settings (`instrument` "fm"). */ fm?: FmSound; /** An analog track's settings (none: its own defaults). */ analog?: AnalogSound; /** An instrument device track's device (`instrument` "device"), built in the Workbench: it plays the notes. */ device?: Device; /** An instrument stack (Live 12's Instrument Rack): see `InstrumentStack`. */ stack?: InstrumentStack; kit?: KitSound; pads?: Record<number, DrumPad>; fx?: Effect[]; /** How the track's settings move along the song, by name ("volume", "pan", "send:<return id>"); none keeps each where it is set. A pre-`auto` file's `volumeAuto` is read as `auto.volume`. */ auto?: Automation; /** Automated settings moved by hand, playing their own value until automation is re-enabled (Live 12, 25.4). */ autoOff?: string[]; /** LFOs and envelope followers moving its settings (Live 12's LFO and Envelope Follower devices). */ mods?: Modulator[]; /** Its MIDI effects (Live 12, 30), in order: its notes go through them before the instrument. */ midiFx?: MidiEffect[]; /** The Session view's clips, one slot per scene; an empty slot is null. */ slots?: (Clip | null)[]; /** How much goes to each return track (0 to 1), after the fader, by the return's id. */ sends?: Record<string, number>; /** The group track it plays into (Live 12, 18.3), by the group's id; left out, Main. */ group?: string; /** Step rows with a length of their own (Live 13's step sequencer), in steps, by pitch; a row left out runs the whole clip. */ stepRows?: Record<string, number>; /** Its take lanes, oldest first (studio-takes.ts); they never play, the main lane does. */ takes?: Take[]; /** Its take lanes are shown under it in Arrange. */ takesShown?: true }
/** A controller's knob, fader or button mapped to a track's setting (studio-midimap.ts). */
export interface MidiMapping {
  /** The control change: its channel (0 to 15) and controller number (0 to 127). */
  channel: number;
  number: number;
  /** The setting it moves: a track's id and the setting's automation name ("volume", "pan", "send:r1", "fx:e1:mix",
   *  "fx:s1:macro2"). */
  track: string;
  name: string;
  /** Where the control's lowest and highest values put the setting, 0 to 1 of its range; min above max turns it the
   *  other way. */
  min: number;
  max: number;
}

/** At most this many mappings in a song. */
export const MAX_MAPPINGS = 128;

/** The song's MIDI mappings from its file, each checked; ones that repeat a control and setting are kept once. */
export function readMidiMap(v: unknown): MidiMapping[] {
  if (!Array.isArray(v)) return [];
  const out: MidiMapping[] = [];
  const whole = (x: unknown, hi: number) => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= hi ? x : null);
  const unit = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : d);
  for (const m of v.slice(0, MAX_MAPPINGS)) {
    if (!m || typeof m !== 'object') continue;
    const o = m as Record<string, unknown>;
    const channel = whole(o.channel, 15), number = whole(o.number, 127);
    if (channel === null || number === null || typeof o.track !== 'string' || typeof o.name !== 'string' || !o.track || !o.name) continue;
    if (out.some((x) => x.channel === channel && x.number === number && x.track === o.track && x.name === o.name)) continue;
    out.push({ channel, number, track: o.track, name: o.name, min: unit(o.min, 0), max: unit(o.max, 1) });
  }
  return out;
}

export interface Song { version: 2; tempo: number; key: string; bars: number; tracks: Track[]; /** The Session view's scene names, top to bottom; a scene with no name is numbered. */ scenes?: string[]; /** Each scene's own tempo and time signature (Live 12, 7.2.1), by scene; the song takes them when the scene is launched. A scene with none is null. */ sceneSettings?: (SceneSettings | null)[]; /** The Main track (Live 12's name for the master): its volume and effects. Left out, it is at 0.8 with none. */ main?: MainTrack; /** Return tracks, fed by each track's `sends`; at most 12, as in Live. */ returns?: ReturnTrack[]; /** The metronome's and count-in's level (0 to 1), apart from Main; left out, 0.8. */ metronome?: { volume: number }; /** The words of a song Mobius made. */ sung?: SungSong; /** Locators (Live 12's markers in the Arrangement's scrub area): named places in the song to jump to, in time order. */ locators?: Locator[]; /** The time signature (Live 12's control bar); left out, 4/4. */ signature?: Signature; /** Group tracks (Live 12, 18.3), each summing the tracks and groups in it. */ groups?: GroupTrack[]; /** The Groove Pool (Live 12, 14.1): the grooves its clips can play with. */ grooves?: Groove[]; /** Global Amount (14.1.1), 0 to 1.3: how much of every groove's Timing, Random and Velocity is heard; left out, 1. */ grooveAmount?: number; /** MIDI mappings (Live 12's MIDI Map Mode): which controller moves which setting. */ midiMap?: MidiMapping[] }

/**
 * A groove in the Groove Pool (Live 12 manual, 14 "Using Grooves"): its notes (`hits`, in its own beats, going round
 * every `length` beats) and its parameters (14.1.1). `base` is the grid in beats each note is measured against;
 * `quantize`, `timing` and `random` are 0 to 1; `velocity` is -1 to 1 (below 0, loud and quiet turn round).
 */
export interface Groove { id: string; name: string; base: number; quantize: number; timing: number; random: number; velocity: number; length: number; hits: { at: number; velocity: number }[] }
/** The most grooves a song keeps, and the most notes one holds (the engine's own limits). */
export const MAX_GROOVES = 64;
export const MAX_HITS = 512;
/** Global Amount's top (14.1.1: "up to 130%"). */
export const MAX_GROOVE_AMOUNT = 1.3;
/** The Base grids a groove can measure against, in beats (Live's 1/4 to 1/32). */
export const GROOVE_BASES = [1, 0.5, 1 / 3, 0.25, 1 / 6, 0.125] as const;

/** A Groove Pool from a file: each with an id of its own, its parameters in range, its notes inside its length. */
export function readGrooves(v: unknown): Groove[] {
  const taken = new Set<string>();
  return (Array.isArray(v) ? v : []).slice(0, MAX_GROOVES).flatMap((g, i): Groove[] => {
    const o = obj(g);
    let id = typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `groove-${i + 1}`;
    while (taken.has(id)) id = `${id}-${i}`;
    taken.add(id);
    const length = num(o.length, 4, 0.25, 64);
    const base = GROOVE_BASES.reduce((best, b) => (Math.abs(b - num(o.base, 0.25, 0, 4)) < Math.abs(best - num(o.base, 0.25, 0, 4)) ? b : best), 0.25 as number);
    const hits = (Array.isArray(o.hits) ? o.hits : []).slice(0, MAX_HITS).flatMap((h) => {
      const ho = obj(h);
      if (typeof ho.at !== 'number' || !Number.isFinite(ho.at) || ho.at < 0 || ho.at >= length) return [];
      return [{ at: ho.at, velocity: num(ho.velocity, 1, 0, 1) }];
    }).sort((a, b) => a.at - b.at);
    return [{ id, name: typeof o.name === 'string' && o.name ? o.name.slice(0, 60) : 'Groove', base, quantize: num(o.quantize, 0, 0, 1), timing: num(o.timing, 1, 0, 1), random: num(o.random, 0, 0, 1), velocity: num(o.velocity, 0, -1, 1), length, hits }];
  });
}
/**
 * A group track (Live 12 manual, 18.3 "Group Tracks"): the tracks whose `group` is its id, and the groups in it, play
 * into it, through its effects, then its volume and pan, into the group it is in or Main. It holds no clips of its own.
 * Muting it mutes everything in it, soloing it solos everything in it. Its id never matches a track's or a return's.
 */
export interface GroupTrack { id: string; name: string; color: TrackColour; volume: number; pan: number; muted?: boolean; solo?: boolean; fx?: Effect[]; /** Its tracks hidden under it in Arrange and the Mixer ("Unfold group" off). */ folded?: boolean; /** The group it is in. */ group?: string }
/** A scene's tempo (30 to 300 BPM) and time signature, either or both (Live 12 manual, 7.2.1). */
export interface SceneSettings { tempo?: number; signature?: Signature; /** Its follow action (Live 12, 16.7: "You can also apply Follow Actions to scenes"): what is launched `time` beats after it; Jump goes to scene `jump`. A scene's is never linked to a length. */ follow?: Follow }

/** The most groups a song keeps (the engine's own limit). */
export const MAX_GROUPS = 64;
/** The group with id `from` and the groups it is in, innermost first (a loop of groups ends where it repeats). */
export function groupsUp(song: Pick<Song, 'groups'>, from: string | undefined): GroupTrack[] {
  const out: GroupTrack[] = [];
  for (let at = from; at && out.length < MAX_GROUPS;) {
    const g = song.groups?.find((x) => x.id === at);
    if (!g || out.includes(g)) break;
    out.push(g);
    at = g.group;
  }
  return out;
}
/** What was sung in a song Mobius made (song-made.ts): its whole sound and where that starts in the song (beats), its parts with their words
 *  and where each starts in that sound (seconds), and its voice, drums, bass and the rest as files. */
export interface SungSong { file: string; start: number; seconds: number; prompt: string; parts: { name: string; words: string; from: number }[]; stems: { vocals?: string; drums?: string; bass?: string; other?: string } }
/** A named place in the song, at `beat` (Live 12, "Locators"). */
export interface Locator { beat: number; name: string }
/** The most locators a song keeps. */
export const MAX_LOCATORS = 128;
/** The Main track: everything heard goes through its effects, then its volume (0 to 1). */
export interface MainTrack { volume: number; fx?: Effect[]; /** Main's volume along the song. */ auto?: Automation; autoOff?: string[]; /** What was played with the whole song in Session: pads held and paths over Move (studio-perform.ts). */ moves?: Move[] }
/** A return track: what tracks send to it goes through its effects, its volume and pan, into Main. Its id never matches a track's. */
export interface ReturnTrack { id: string; name?: string; volume: number; pan: number; muted?: boolean; fx?: Effect[] }
export const MAX_RETURNS = 12;
export const MAIN_VOLUME = 0.8;
/** The metronome's level when the song doesn't set one (the engine's default). */
export const METRONOME_VOLUME = 0.8;
/** A return's name: its own, or a letter by its place, as Live names them (A, B, C…). */
export const returnName = (r: ReturnTrack, i: number): string => r.name || String.fromCharCode(65 + i);
export const BEATS_PER_BAR = 4;
/** A time signature, `[beats, unit]`: 6/8 is `[6, 8]`. Beats are counted in quarter notes everywhere else. */
export type Signature = readonly [number, number];
/** The units a time signature may count in (Live 12's control bar): a whole note to a sixteenth. */
export const SIGNATURE_UNITS = [1, 2, 4, 8, 16] as const;
/** A song's time signature: its own when it is one the window can write, else 4/4. */
export const meterOf = (s: { signature?: Signature } | null | undefined): Signature => {
  const sig = s?.signature;
  return sig && Number.isInteger(sig[0]) && sig[0] >= 1 && sig[0] <= 32 && (SIGNATURE_UNITS as readonly number[]).includes(sig[1]) ? sig : [4, 4];
};
/** Quarter-note beats in a bar of the song: 4 in 4/4, 3 in 3/4 and 6/8, 3.5 in 7/8. */
export const barBeats = (s: { signature?: Signature } | null | undefined): number => { const [n, d] = meterOf(s); return (n * 4) / d; };
export const DRUMS: { pitch: number; name: string }[] = [
  { pitch: 46, name: 'Open hat' }, { pitch: 42, name: 'Closed hat' }, { pitch: 45, name: 'Tom' }, { pitch: 39, name: 'Clap' }, { pitch: 38, name: 'Snare' }, { pitch: 36, name: 'Kick' },
];
/**
 * The kit's sixteen pads, as Live 12's Drum Rack shows a bank of sixteen (25.6): General MIDI's drums from the kick on
 * 36 to the ride on 51, low to high. The kit plays each (crates/mobius-audio/src/drum.rs); a pad can play a sample or a
 * Drum Synth instead. `DRUMS` are the six the editor always shows.
 */
export const PADS: { pitch: number; name: string }[] = [
  { pitch: 36, name: 'Kick' }, { pitch: 37, name: 'Rim' }, { pitch: 38, name: 'Snare' }, { pitch: 39, name: 'Clap' },
  { pitch: 40, name: 'Snare 2' }, { pitch: 41, name: 'Floor tom' }, { pitch: 42, name: 'Closed hat' }, { pitch: 43, name: 'Low tom' },
  { pitch: 44, name: 'Pedal hat' }, { pitch: 45, name: 'Tom' }, { pitch: 46, name: 'Open hat' }, { pitch: 47, name: 'Mid tom' },
  { pitch: 48, name: 'High tom' }, { pitch: 49, name: 'Crash' }, { pitch: 50, name: 'Top tom' }, { pitch: 51, name: 'Ride' },
];
/** A drum's name by its pitch: its pad's, or the note's. */
export const drumName = (pitch: number): string => PADS.find((d) => d.pitch === pitch)?.name ?? noteName(pitch);
/**
 * The drums a drums track's editor shows, top to bottom: the six always there, and any other pad that has notes in
 * `notes` or a sound or settings of its own (Live 12's Fold, 13.4, keeps the rows in use).
 */
export function drumRows(t: Pick<Track, 'pads'> | null | undefined, notes: readonly { pitch: number }[]): { pitch: number; name: string }[] {
  const used = new Set([...DRUMS.map((d) => d.pitch), ...notes.map((n) => n.pitch), ...Object.keys(t?.pads ?? {}).map(Number)]);
  return PADS.filter((d) => used.has(d.pitch)).reverse();
}
export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].flatMap((n) => [`${n} major`, `${n} minor`]);

/** Each setting's range, so a value from a file (or Mobius) is kept to what the panel can show. */
export const SOUND_RANGE: Record<keyof Sound, { lo: number; hi: number }> = {
  shape: { lo: 0, hi: 1 }, detune: { lo: 0, hi: 50 }, sub: { lo: 0, hi: 1 }, drive: { lo: 0, hi: 1 },
  cutoff: { lo: 80, hi: 12000 }, resonance: { lo: 0, hi: 1 }, envAmount: { lo: 0, hi: 1 },
  attack: { lo: 0.001, hi: 2 }, decay: { lo: 0.01, hi: 4 }, sustain: { lo: 0, hi: 1 }, release: { lo: 0.02, hi: 4 },
  vibrato: { lo: 0, hi: 50 }, rate: { lo: 0.1, hi: 12 },
};
export const KIT_RANGE: Record<keyof KitSound, { lo: number; hi: number }> = { tune: { lo: -12, hi: 12 }, decay: { lo: 0.5, hi: 2 }, tone: { lo: 0, hi: 1 } };
export const KIT_DEFAULTS: KitSound = { tune: 0, decay: 1, tone: 0.5 };
/** What each instrument starts as, close to how it sounded before it had settings. */
export const SOUND_DEFAULTS: Record<SynthInstrument, Sound> = {
  piano: { shape: 0.2, detune: 0, sub: 0, drive: 0, cutoff: 5000, resonance: 0, envAmount: 0, attack: 0.005, decay: 0.8, sustain: 0.3, release: 0.3, vibrato: 0, rate: 5 },
  bass: { shape: 1, detune: 0, sub: 0, drive: 0, cutoff: 700, resonance: 0.1, envAmount: 0, attack: 0.005, decay: 0.3, sustain: 1, release: 0.08, vibrato: 0, rate: 5 },
  pad: { shape: 1, detune: 14, sub: 0, drive: 0, cutoff: 1800, resonance: 0.1, envAmount: 0, attack: 0.25, decay: 0.3, sustain: 1, release: 0.5, vibrato: 0, rate: 5 },
  lead: { shape: 0.7, detune: 0, sub: 0, drive: 0, cutoff: 5000, resonance: 0.1, envAmount: 0, attack: 0.005, decay: 0.3, sustain: 1, release: 0.08, vibrato: 0, rate: 5 },
};
/** A track's sound as the panel shows it: its own settings, or its instrument's. Drums have a kit instead. */
export const soundOf = (t: Track): Sound | null => (isSynth(t.instrument) ? (t.sound ?? SOUND_DEFAULTS[t.instrument]) : null);
/** A drums track's kit: its own, or the kit as it always sounded. */
export const kitOf = (t: Track): KitSound | null => (t.instrument === 'drums' ? (t.kit ?? KIT_DEFAULTS) : null);
/**
 * One drum's own settings on top of the kit: `tune` in semitones (-12 to 12), `decay` as a multiple (0.25 to 4),
 * `level` (0 to 1) and `pan` (-1 left to 1 right). Kept per drum pitch in `pads`; a drum at its defaults is left out.
 */
export interface DrumPad { tune: number; decay: number; level: number; pan: number; /** A sample the pad plays in place of its drum (Live 12, 25.6.1), at its own pitch moved by the kit's and pad's tune. */ sample?: SamplerSound; /** A Drum Synth it plays in place of its kit drum (Live 12, 33.1). */ synth?: DrumSynth; /** Its choke group, 1 to 16 (Live 12, 25.6): playing it silences the others in the group. */ choke?: number; /** Its own effects (Live 12, 25.6: each pad holds a chain), before the track's; no stacks among them. */ fx?: Effect[] }
/** The Drum Synths (Live 12 manual, 33.1.1 to 33.1.8; crates/mobius-audio/src/ds.rs). */
export const DS_TYPES = ['kick', 'snare', 'clap', 'hat', 'tom', 'cymbal', 'fm', 'clang'] as const;
export type DsType = (typeof DS_TYPES)[number];
export const DS_NAMES: Record<DsType, string> = { kick: 'DS Kick', snare: 'DS Snare', clap: 'DS Clap', hat: 'DS HH', tom: 'DS Tom', cymbal: 'DS Cymbal', fm: 'DS FM', clang: 'DS Clang' };
/** A Drum Synth: its type, then its own controls by name (`DS_KNOBS` and `DS_SWITCHES`). */
export type DrumSynth = { type: DsType } & Record<string, number | string | boolean>;
export type DsUnit = 'hz' | 'st' | 's' | 'pct';
export interface DsKnob { k: string; name: string; lo: number; hi: number; def: number; unit: DsUnit }
export interface DsSwitch { k: string; name: string; values: readonly { value: string | boolean; label: string }[]; def: string | boolean }
const level = (def = 0.8): DsKnob => ({ k: 'volume', name: 'Volume', lo: 0, hi: 1, def, unit: 'pct' });
const pc = (k: string, name: string, def: number): DsKnob => ({ k, name, lo: 0, hi: 1, def, unit: 'pct' });
const st = (k: string, name: string): DsKnob => ({ k, name, lo: -24, hi: 24, def: 0, unit: 'st' });
const dec = (lo: number, hi: number, def: number): DsKnob => ({ k: 'decay', name: 'Decay', lo, hi, def, unit: 's' });
/** Each Drum Synth's knobs, with their ranges and defaults (as ds.rs keeps them). */
export const DS_KNOBS: Record<DsType, readonly DsKnob[]> = {
  kick: [{ k: 'pitch', name: 'Pitch', lo: 30, hi: 150, def: 50, unit: 'hz' }, pc('env', 'Env', 0.5), pc('drive', 'Drive', 0.1), pc('ot', 'OT', 0), pc('attack', 'Attack', 0.1), dec(0.05, 3, 0.6), level()],
  snare: [st('tune', 'Tune'), pc('color', 'Color', 0.5), pc('tone', 'Tone', 0.6), dec(0.05, 2, 0.3), level()],
  clap: [st('tune', 'Tune'), pc('sloppy', 'Sloppy', 0.4), pc('tail', 'Tail', 0.5), pc('spread', 'Spread', 0.3), pc('tone', 'Tone', 0.5), dec(0.05, 2, 0.3), level()],
  hat: [st('pitch', 'Pitch'), pc('tone', 'Tone', 0.5), pc('attack', 'Attack', 0), dec(0.02, 2, 0.12), level()],
  tom: [{ k: 'pitch', name: 'Pitch', lo: 50, hi: 400, def: 110, unit: 'hz' }, pc('color', 'Color', 0.5), pc('tone', 'Tone', 0.4), pc('bend', 'Bend', 0.4), dec(0.05, 3, 0.5), level()],
  cymbal: [st('pitch', 'Pitch'), pc('tone', 'Tone', 0.5), dec(0.1, 6, 1.5), level()],
  fm: [{ k: 'pitch', name: 'Pitch', lo: 30, hi: 2000, def: 200, unit: 'hz' }, pc('tone', 'Tone', 0.7), pc('feedback', 'Feedb.', 0.2), pc('amount', 'Amnt', 0.5), pc('mod', 'Mod', 0.3), dec(0.02, 3, 0.4), level()],
  clang: [{ k: 'pitch', name: 'Pitch', lo: 200, hi: 2000, def: 560, unit: 'hz' }, pc('toneA', 'Tone A', 0.8), pc('toneB', 'Tone B', 0.6), pc('filter', 'Filter', 0.5), pc('noise', 'Noise', 0.1), pc('repeat', 'Repeat', 0), dec(0.02, 2, 0.25), level()],
};
const onOff = [{ value: false, label: 'Off' }, { value: true, label: 'On' }] as const;
/** Each Drum Synth's switches. */
export const DS_SWITCHES: Record<DsType, readonly DsSwitch[]> = {
  kick: [{ k: 'click', name: 'Click', values: onOff, def: true }],
  snare: [{ k: 'filter', name: 'Noise filter', values: [{ value: 'low', label: 'Low-pass' }, { value: 'high', label: 'High-pass' }, { value: 'band', label: 'Band-pass' }], def: 'high' }],
  clap: [], tom: [], cymbal: [], fm: [],
  hat: [{ k: 'pink', name: 'Noise', values: [{ value: false, label: 'White' }, { value: true, label: 'Pink' }], def: false }],
  clang: [{ k: 'clave', name: 'Clave', values: onOff, def: false }],
};
/** A Drum Synth of `type` at its defaults. */
export function newDrumSynth(type: DsType): DrumSynth {
  const out: DrumSynth = { type };
  for (const n of DS_KNOBS[type]) out[n.k] = n.def;
  for (const w of DS_SWITCHES[type]) out[w.k] = w.def;
  return out;
}
/** A song file's Drum Synth, each control in range; none when it is not one there is. */
export function readDrumSynth(v: unknown): DrumSynth | null {
  const o = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  if (!(DS_TYPES as readonly unknown[]).includes(o.type)) return null;
  const out = newDrumSynth(o.type as DsType);
  for (const n of DS_KNOBS[out.type]) if (typeof o[n.k] === 'number' && Number.isFinite(o[n.k])) out[n.k] = Math.min(n.hi, Math.max(n.lo, o[n.k] as number));
  for (const w of DS_SWITCHES[out.type]) if (w.values.some((x) => x.value === o[w.k])) out[w.k] = o[w.k] as string | boolean;
  return out;
}
export const MAX_CHOKE = 16;
/** A pad's settings that are numbers. */
export type PadSetting = Exclude<keyof DrumPad, 'sample' | 'synth' | 'choke' | 'fx'>;
export const PAD_RANGE: Record<PadSetting, { lo: number; hi: number }> = { tune: { lo: -12, hi: 12 }, decay: { lo: 0.25, hi: 4 }, level: { lo: 0, hi: 1 }, pan: { lo: -1, hi: 1 } };
export const PAD_DEFAULTS: DrumPad = { tune: 0, decay: 1, level: 1, pan: 0 };
/** A drum's own settings, or its defaults. */
export const padOf = (t: Track, pitch: number): DrumPad => t.pads?.[pitch] ?? PAD_DEFAULTS;
/** The kit as one drum hears it: the kit's tune and decay, moved by the drum's own. */
export const drumKit = (kit: KitSound, pad: DrumPad): KitSound => ({ tune: Math.max(-24, Math.min(24, kit.tune + pad.tune)), decay: kit.decay * pad.decay, tone: kit.tone });

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, fallback: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 1000) / 1000)) : fallback);

/** Notes from a file, kept to `beats`; a note may also be written [pitch, start, length, velocity]. */
function readNotes(list: unknown, beats: number): SongNote[] {
  return (Array.isArray(list) ? list : []).slice(0, 5000).flatMap((n): SongNote[] => {
    const v = Array.isArray(n) ? { pitch: n[0], start: n[1], length: n[2], velocity: n[3] } : obj(n);
    if (typeof v.pitch !== 'number' || typeof v.start !== 'number') return [];
    return [{ pitch: Math.round(num(v.pitch, 60, 0, 127)), start: num(v.start, 0, 0, beats), length: num(v.length, 1, 0.0625, 64), velocity: num(v.velocity, 0.8, 0, 1), ...noteExtras(v) }];
  }).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

/** A clip from a file: its length snapped to the lengths a clip can be, and its notes kept inside it. */
function readClip(v: unknown, fallbackName: string, perBar = BEATS_PER_BAR): Clip | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const c = obj(v);
  const asked = num(c.bars, 1, 1, 16);
  const bars = [...CLIP_BARS].reverse().find((b) => b <= asked) ?? 1;
  const clip: Clip = { name: typeof c.name === 'string' && c.name ? c.name.slice(0, 60) : fallbackName, bars, notes: readNotes(c.notes, bars * perBar).filter((n) => n.start < bars * perBar) };
  const audio = readAudio(c.audio);
  if (audio) clip.audio = audio;
  const unlinked = readUnlinked(c.unlinked);
  const envelopes = readEnvelopes(c.envelopes, bars * perBar, unlinked);
  if (envelopes) clip.envelopes = envelopes;
  if (unlinked) clip.unlinked = unlinked;
  const follow = readFollow(c.follow);
  if (follow) clip.follow = follow;
  if (typeof c.groove === 'string' && c.groove) clip.groove = c.groove.slice(0, 40);
  return clip;
}

export function parseSong(text: string): { song: Song } | { error: string } {
  let raw: unknown;
  try { raw = JSON.parse(text || '{}'); } catch (e) { return { error: e instanceof Error ? e.message : 'not JSON' }; }
  const o = obj(raw);
  const bars = Math.round(num(o.bars, 8, 1, 512));
  // The time signature first: every length in the file is counted in its bars.
  const signature = meterOf({ signature: Array.isArray(o.signature) ? [Number(o.signature[0]), Number(o.signature[1])] : undefined });
  const perBar = (signature[0] * 4) / signature[1];
  const taken = new Set<string>();
  // The first rule a device in the song breaks: a song with a device that can't play is refused, saying which.
  let refused: string | null = null;
  const tracks = (Array.isArray(o.tracks) ? o.tracks : []).slice(0, 32).map((t, i): Track => {
    const to = obj(t);
    let id = typeof to.id === 'string' && to.id ? to.id.slice(0, 40) : `t${i + 1}`;
    while (taken.has(id)) id = `${id}-${i}`;
    taken.add(id);
    const instrument = INSTRUMENTS.includes(to.instrument as Instrument) ? (to.instrument as Instrument) : 'piano';
    // Version 2 keeps Arrange's notes in clips. A version 1 track's notes (one list for the song), or notes written
    // beside the clips, are put into the clips they fall in, and new clips are made for the rest.
    const written = readClips(to.clips, bars * perBar, perBar);
    const loose = readNotes(to.notes, bars * perBar);
    const clips = loose.length > 0 ? putNotes(written, [...trackNotes({ clips: written }), ...loose], bars, perBar) : written;
    const color = TRACK_COLOURS.includes(to.color as TrackColour) ? (to.color as TrackColour) : TRACK_COLOURS[i % (TRACK_COLOURS.length - 2)]!;
    const track: Track = { id, name: typeof to.name === 'string' && to.name ? to.name.slice(0, 60) : INSTRUMENT_NAMES[instrument], instrument, volume: num(to.volume, 0.8, 0, 1), pan: num(to.pan, 0, -1, 1), muted: to.muted === true, solo: to.solo === true, color, clips };
    if (to.instrumentOn === false) track.instrumentOn = false;
    const takeIds = new Set<string>();
    const takes = (Array.isArray(to.takes) ? to.takes : []).slice(0, MAX_TAKES).flatMap((v, k): Take[] => {
      const tk = obj(v);
      let tid = typeof tk.id === 'string' && tk.id ? tk.id.slice(0, 40) : `k${k + 1}`;
      while (takeIds.has(tid)) tid = `${tid}-${k}`;
      takeIds.add(tid);
      return [{ id: tid, name: typeof tk.name === 'string' && tk.name.trim() ? tk.name.slice(0, 60) : `Take ${k + 1}`, clips: readClips(tk.clips, bars * perBar, perBar) }];
    });
    if (takes.length > 0) track.takes = takes;
    if (takes.length > 0 && to.takesShown === true) track.takesShown = true;
    for (const c of track.clips) if (c.take && !takeIds.has(c.take)) delete c.take;
    const rowsIn = Object.entries(obj(to.stepRows)).filter(([p, v]) => /^\d{1,3}$/.test(p) && Number(p) <= 127 && typeof v === 'number' && Number.isFinite(v) && v >= 2).slice(0, 128);
    if (rowsIn.length > 0) track.stepRows = Object.fromEntries(rowsIn.map(([p, v]) => [p, Math.min(1024, Math.round(v as number))]));
    if (to.kind === 'audio') track.kind = 'audio';
    const fz = obj(to.frozen);
    if (typeof fz.file === 'string' && fz.file.trim()) {
      track.frozen = { file: fz.file.slice(0, 400) };
      if (typeof fz.seconds === 'number' && Number.isFinite(fz.seconds) && fz.seconds > 0) track.frozen.seconds = Math.min(86_400, Math.round(fz.seconds * 1000) / 1000);
    }
    if (to.kind === 'sampler') {
      track.kind = 'sampler';
      const sampler = readSampler(to.sampler);
      if (sampler) track.sampler = sampler;
    }
    if (to.kind === 'plugin') {
      const read = readPlugin(obj(to.plugin));
      if (read) { track.kind = 'plugin'; track.plugin = read; }
    }
    if (typeof to.input === 'number' && Number.isInteger(to.input) && to.input >= 0 && to.input < 64) track.input = to.input;
    if (to.resample === true && track.kind === 'audio') track.resample = true;
    else if (typeof to.audioFrom === 'string' && to.audioFrom && to.audioFrom !== track.id && track.kind === 'audio') track.audioFrom = to.audioFrom.slice(0, 64);
    if ((to.monitor === 'in' || to.monitor === 'off') && track.kind === 'audio') track.monitor = to.monitor;
    const so = obj(to.sound);
    if (isSynth(instrument) && Object.keys(so).length > 0) track.sound = readSound(so, instrument);
    if (instrument === 'string' && to.string && typeof to.string === 'object') track.string = readString(to.string);
    if (instrument === 'mallet' && to.mallet && typeof to.mallet === 'object') track.mallet = readMallet(to.mallet);
    if (instrument === 'breath' && to.breath && typeof to.breath === 'object') track.breath = readBreath(to.breath);
    if (instrument === 'recorded' && to.recorded && typeof to.recorded === 'object') {
      const re = to.recorded as Record<string, unknown>;
      const r = RECORDED_RANGE;
      const d = RECORDED_DEFAULTS;
      track.recorded = {
        name: RECORDED.includes(re.name as RecordedName) ? (re.name as RecordedName) : d.name,
        attack: num(re.attack, d.attack, r.attack.lo, r.attack.hi), tone: num(re.tone, d.tone, r.tone.lo, r.tone.hi), dynamics: num(re.dynamics, d.dynamics, r.dynamics.lo, r.dynamics.hi),
        ...(typeof re.release === 'number' ? { release: num(re.release, 0.4, r.release.lo, r.release.hi) } : {}),
      };
    }
    if (instrument === 'electric' && to.electric && typeof to.electric === 'object') {
      const el = to.electric as Record<string, unknown>;
      const r = ELECTRIC_RANGE;
      const d = ELECTRIC_DEFAULTS;
      track.electric = {
        fork: (FORKS as readonly unknown[]).includes(el.fork) ? (el.fork as Fork) : d.fork,
        decay: num(el.decay, d.decay, r.decay.lo, r.decay.hi), hardness: num(el.hardness, d.hardness, r.hardness.lo, r.hardness.hi),
        bell: num(el.bell, d.bell, r.bell.lo, r.bell.hi), drive: num(el.drive, d.drive, r.drive.lo, r.drive.hi),
      };
    }
    if (instrument === 'wavetable' && to.wavetable && typeof to.wavetable === 'object') track.wavetable = readWavetable(to.wavetable);
    if (instrument === 'wavetable' && to.userTable && typeof to.userTable === 'object') {
      const file = (to.userTable as Record<string, unknown>).file;
      if (typeof file === 'string' && file.trim() && file.length <= 400) track.userTable = { file };
    }
    if (instrument === 'fm' && to.fm && typeof to.fm === 'object') track.fm = readFm(to.fm);
    if (instrument === 'analog' && to.analog && typeof to.analog === 'object') track.analog = readAnalog(to.analog);
    // An instrument device that breaks a rule is refused with the rule, as a sound device is; none is a new one.
    if (instrument === 'device') {
      const read = to.device === undefined ? { device: newInstrumentDevice() } : parseDevice({ ...obj(to.device), for: 'instrument' });
      if ('error' in read) refused ??= `Track “${track.name}”, instrument: ${read.error}`;
      else track.device = read.device;
    }
    const stack = readInstrumentStack(to.stack);
    if (stack) track.stack = stack;
    const fx = readFx(to.fx, `Track “${track.name}”`, (why) => { refused ??= why; });
    if (fx.length > 0) track.fx = fx;
    const auto = readAutomation(to.auto, bars * perBar, to.volumeAuto);
    if (auto) track.auto = auto;
    const autoOff = readAutoOff(to.autoOff);
    if (autoOff) track.autoOff = autoOff;
    const mods = readMods(to.mods);
    if (mods) track.mods = mods;
    for (const [i, m] of (Array.isArray(to.mods) ? to.mods : []).entries()) {
      const mo = obj(m);
      if (mo.kind !== 'device') continue;
      const read = parseDevice({ ...obj(mo.device), for: 'control' });
      if ('error' in read) refused ??= `Track “${track.name}”, modulator ${i + 1}: ${read.error}`;
    }
    // A notes device that breaks a rule is refused with the rule, as a sound device is; other MIDI effects are read leniently.
    for (const [i, m] of (Array.isArray(to.midiFx) ? to.midiFx : []).entries()) {
      const mo = m && typeof m === 'object' ? (m as Record<string, unknown>) : {};
      if (mo.kind !== 'device') continue;
      const read = parseDevice(mo.device && typeof mo.device === 'object' ? { ...(mo.device as object), for: 'notes' } : null);
      if ('error' in read) refused ??= `Track “${track.name}”, MIDI effect ${i + 1}: ${read.error}`;
    }
    const midiFx = readMidiEffects(to.midiFx);
    if (midiFx) track.midiFx = midiFx;
    const slots = (Array.isArray(to.slots) ? to.slots : []).slice(0, MAX_SCENES).map((c) => readClip(c, track.name, perBar));
    while (slots.length > 0 && slots[slots.length - 1] === null) slots.pop();
    if (slots.length > 0) track.slots = slots;
    const ko = obj(to.kit);
    if (instrument === 'drums' && Object.keys(ko).length > 0) {
      track.kit = Object.fromEntries((Object.keys(KIT_RANGE) as (keyof KitSound)[]).map((k) => [k, num(ko[k], KIT_DEFAULTS[k], KIT_RANGE[k].lo, KIT_RANGE[k].hi)])) as unknown as KitSound;
    }
    if (track.instrument === 'drums' && to.pads && typeof to.pads === 'object') {
      const pads: Record<number, DrumPad> = {};
      for (const d of PADS) {
        const po = (to.pads as Record<string, unknown>)[String(d.pitch)];
        if (!po || typeof po !== 'object') continue;
        const o = po as Record<string, unknown>;
        const pad = Object.fromEntries((Object.keys(PAD_RANGE) as PadSetting[]).map((k) => [k, num(o[k], PAD_DEFAULTS[k], PAD_RANGE[k].lo, PAD_RANGE[k].hi)])) as unknown as DrumPad;
        const sample = readSampler(o.sample);
        if (sample) pad.sample = sample;
        const synth = readDrumSynth(o.synth);
        if (synth) pad.synth = synth;
        if (typeof o.choke === 'number' && Number.isInteger(o.choke) && o.choke >= 1 && o.choke <= MAX_CHOKE) pad.choke = o.choke;
        const padFx = readFx(o.fx, `Track “${track.name}”, ${d.name} pad`, (why) => { refused ??= why; }, true);
        if (padFx.length > 0) pad.fx = padFx;
        pads[d.pitch] = pad;
      }
      if (Object.keys(pads).length > 0) track.pads = pads;
    }
    return track;
  });
  // Return tracks first need ids no track has (the engine reports their meters by id beside the tracks').
  const returns = (Array.isArray(o.returns) ? o.returns : []).slice(0, MAX_RETURNS).map((r, i): ReturnTrack => {
    const ro = obj(r);
    let id = typeof ro.id === 'string' && ro.id ? ro.id.slice(0, 40) : `r-${i + 1}`;
    while (taken.has(id)) id = `r-${id}`;
    taken.add(id);
    const ret: ReturnTrack = { id, volume: num(ro.volume, MAIN_VOLUME, 0, 1), pan: num(ro.pan, 0, -1, 1) };
    if (typeof ro.name === 'string' && ro.name) ret.name = ro.name.slice(0, 40);
    if (ro.muted === true) ret.muted = true;
    const fx = readFx(ro.fx, `Return ${returnName(ret, i)}`, (why) => { refused ??= why; });
    if (fx.length > 0) ret.fx = fx;
    return ret;
  });
  // Group tracks (18.3): ids no track or return has; a group in a group that is not there, or in a loop of groups, is
  // in none.
  const groups = (Array.isArray(o.groups) ? o.groups : []).slice(0, MAX_GROUPS).map((g, i): GroupTrack & { in?: unknown } => {
    const go = obj(g);
    let id = typeof go.id === 'string' && go.id ? go.id.slice(0, 40) : `g-${i + 1}`;
    while (taken.has(id)) id = `g-${id}`;
    taken.add(id);
    const color = TRACK_COLOURS.includes(go.color as TrackColour) ? (go.color as TrackColour) : TRACK_COLOURS[i % (TRACK_COLOURS.length - 2)]!;
    const group: GroupTrack & { in?: unknown } = { id, name: typeof go.name === 'string' && go.name ? go.name.slice(0, 60) : 'Group', color, volume: num(go.volume, 0.8, 0, 1), pan: num(go.pan, 0, -1, 1), in: go.group };
    if (go.muted === true) group.muted = true;
    if (go.solo === true) group.solo = true;
    if (go.folded === true) group.folded = true;
    const fx = readFx(go.fx, `Group “${group.name}”`, (why) => { refused ??= why; });
    if (fx.length > 0) group.fx = fx;
    return group;
  });
  const groupIds = new Set(groups.map((g) => g.id));
  for (const g of groups) {
    const parent = g.in;
    delete g.in;
    if (typeof parent === 'string' && groupIds.has(parent) && parent !== g.id) g.group = parent;
  }
  for (const g of groups) if (g.group && groupsUp({ groups }, g.group).some((x) => x.id === g.id)) delete g.group;
  (Array.isArray(o.tracks) ? o.tracks : []).slice(0, 32).forEach((t, i) => {
    const gi = obj(t).group;
    if (typeof gi === 'string' && groupIds.has(gi) && tracks[i]) tracks[i]!.group = gi;
  });
  const returnIds = new Set(returns.map((r) => r.id));
  (Array.isArray(o.tracks) ? o.tracks : []).slice(0, 32).forEach((t, i) => {
    const so = obj(obj(t).sends);
    const sends = Object.fromEntries(Object.entries(so).filter(([id, v]) => returnIds.has(id) && typeof v === 'number' && Number.isFinite(v) && v > 0).map(([id, v]) => [id, Math.min(1, v as number)]));
    if (Object.keys(sends).length > 0 && tracks[i]) tracks[i]!.sends = sends;
  });
  const mo = obj(o.main);
  const mainFx = readFx(mo.fx, 'Main', (why) => { refused ??= why; });
  if (refused) return { error: refused };
  const song: Song = { version: 2, tempo: Math.round(num(o.tempo, 112, 30, 300)), key: typeof o.key === 'string' && KEYS.includes(o.key) ? o.key : 'C major', bars, tracks };
  if (signature[0] !== 4 || signature[1] !== 4) song.signature = signature;
  if (Object.keys(mo).length > 0) {
    song.main = { volume: num(mo.volume, MAIN_VOLUME, 0, 1) };
    if (mainFx.length > 0) song.main.fx = mainFx;
    const mainAuto = readAutomation(mo.auto, bars * perBar);
    if (mainAuto) song.main.auto = mainAuto;
    const mainOff = readAutoOff(mo.autoOff);
    if (mainOff) song.main.autoOff = mainOff;
    const moves = readMoves(mo.moves, bars * perBar);
    if (moves) song.main.moves = moves;
  }
  if (returns.length > 0) song.returns = returns;
  if (groups.length > 0) song.groups = groups;
  // The Groove Pool (14.1): a clip naming a groove that is not in it plays as written.
  const grooves = readGrooves(o.grooves);
  if (grooves.length > 0) song.grooves = grooves;
  if (typeof o.grooveAmount === 'number' && Number.isFinite(o.grooveAmount) && o.grooveAmount !== 1) song.grooveAmount = num(o.grooveAmount, 1, 0, MAX_GROOVE_AMOUNT);
  const midiMap = readMidiMap(o.midiMap);
  if (midiMap.length > 0) song.midiMap = midiMap;
  const grooveIds = new Set(grooves.map((g) => g.id));
  for (const t of tracks) {
    for (const c of t.clips) if (c.groove && !grooveIds.has(c.groove)) delete c.groove;
    for (const c of t.slots ?? []) if (c?.groove && !grooveIds.has(c.groove)) delete c.groove;
  }
  const met = obj(o.metronome);
  if (typeof met.volume === 'number' && Number.isFinite(met.volume)) song.metronome = { volume: num(met.volume, METRONOME_VOLUME, 0, 1) };
  if (Array.isArray(o.scenes) && o.scenes.length > 0) song.scenes = o.scenes.slice(0, MAX_SCENES).map((n) => (typeof n === 'string' ? n.slice(0, 40) : ''));
  // Scene tempo and time signature (7.2.1): a tempo in the song's range, a signature the control bar can write.
  if (Array.isArray(o.sceneSettings)) {
    const sets = o.sceneSettings.slice(0, MAX_SCENES).map((v): SceneSettings | null => {
      const so = obj(v);
      const out: SceneSettings = {};
      if (typeof so.tempo === 'number' && Number.isFinite(so.tempo)) out.tempo = Math.round(num(so.tempo, 120, 30, 300));
      const sg = so.signature;
      if (Array.isArray(sg) && sg.length === 2) {
        const asked: Signature = [Number(sg[0]), Number(sg[1])];
        const m = meterOf({ signature: asked });
        if (m[0] === asked[0] && m[1] === asked[1]) out.signature = [m[0], m[1]];
      }
      const follow = readFollow(so.follow);
      if (follow && (follow.a !== 'none' || follow.b !== 'none')) { delete follow.times; follow.time ??= 16; out.follow = follow; }
      return Object.keys(out).length > 0 ? out : null;
    });
    while (sets.length > 0 && sets[sets.length - 1] === null) sets.pop();
    if (sets.length > 0) song.sceneSettings = sets;
  }
  // Locators inside the song, a beat apart at least once rounded to a sixteenth, in time order.
  const seen = new Set<number>();
  const locators = (Array.isArray(o.locators) ? o.locators : []).flatMap((l): Locator[] => {
    const lo = obj(l);
    if (typeof lo.beat !== 'number' || !Number.isFinite(lo.beat) || lo.beat < 0 || lo.beat >= bars * perBar) return [];
    const beat = Math.round(lo.beat * 4) / 4;
    if (seen.has(beat)) return [];
    seen.add(beat);
    return [{ beat, name: typeof lo.name === 'string' ? lo.name.slice(0, 40) : '' }];
  }).sort((a, b) => a.beat - b.beat).slice(0, MAX_LOCATORS);
  if (locators.length > 0) song.locators = locators;
  const sung = parseSung(o.sung);
  if (sung) song.sung = sung;
  // MIDI effects that follow the key take the song's (Live 12's "Use Current Scale").
  for (const t of song.tracks) followKey(t.midiFx, song.key);
  return { song };
}

/** A plug-in's file, id, state, parameter values and parameter list, as a plug-in effect or instrument keeps them;
 *  null without a file and id. */
function readPlugin(eo: Record<string, unknown>): PluginInstrument | null {
  const po = obj(eo.plugin);
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  const plugin: PluginRef = { file: text(po.file, 1024), id: text(po.id, 256), name: text(po.name, 80), vendor: text(po.vendor, 80) };
  if (!plugin.file || !plugin.id) return null;
  if (typeof po.state === 'string' && po.state.length <= MAX_PLUGIN_STATE && /^[A-Za-z0-9+/]*={0,2}$/.test(po.state)) plugin.state = po.state;
  const params = Object.fromEntries(Object.entries(obj(eo.params)).filter(([k, v]) => /^\d{1,10}$/.test(k) && typeof v === 'number' && Number.isFinite(v)).slice(0, MAX_PLUGIN_PARAMS)) as Record<string, number>;
  const info = (Array.isArray(eo.info) ? eo.info : []).slice(0, MAX_PLUGIN_PARAMS).flatMap((i): PluginParam[] => {
    const io = obj(i);
    const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    if (!ok(io.id) || !Number.isInteger(io.id) || io.id < 0 || !ok(io.min) || !ok(io.max) || io.max < io.min) return [];
    return [{ id: io.id, name: text(io.name, 80) || `Parameter ${io.id}`, min: io.min, max: io.max, start: ok(io.start) ? Math.min(io.max, Math.max(io.min, io.start)) : io.min, ...(io.stepped === true ? { stepped: true as const } : {}) }];
  });
  return { plugin, params, info };
}

/** A chain of effects from a file: built-in ones with their settings, and devices, which must be able to play. */
function readFx(list: unknown, where: string, refuse: (why: string) => void, nested = false, prefix = 'fx'): Effect[] {
  return (Array.isArray(list) ? list : []).slice(0, 8).flatMap((e, j): Effect[] => {
    const eo = obj(e);
    const fxId = typeof eo.id === 'string' && eo.id ? eo.id.slice(0, 20) : `${prefix}${j + 1}`;
    if (eo.kind === 'stack') {
      // A stack holds no stacks (the engine plays none inside one).
      if (nested) return [];
      const chains = (Array.isArray(eo.chains) ? eo.chains : []).slice(0, MAX_STACK).map((c, ci): StackChain => {
        const co = obj(c);
        const chain: StackChain = { fx: readFx(co.fx, `${where}, ${fxId} chain ${ci + 1}`, refuse, true, `${fxId}c${ci + 1}x`) };
        if (typeof co.name === 'string' && co.name) chain.name = co.name.slice(0, 40);
        if (typeof co.volume === 'number' && Number.isFinite(co.volume) && co.volume !== 1) chain.volume = Math.round(Math.max(0, Math.min(2, co.volume)) * 1000) / 1000;
        if (typeof co.pan === 'number' && Number.isFinite(co.pan) && co.pan !== 0) chain.pan = Math.round(Math.max(-1, Math.min(1, co.pan)) * 100) / 100;
        if (co.muted === true) chain.muted = true;
        return chain;
      });
      const macros = (Array.isArray(eo.macros) ? eo.macros : []).slice(0, MAX_STACK).map((m): StackMacro => {
        const mo = obj(m);
        const macro: StackMacro = { value: num(mo.value, 0, 0, 1), maps: (Array.isArray(mo.maps) ? mo.maps : []).slice(0, 32).flatMap((x): MacroMap[] => {
          const xo = obj(x);
          if (typeof xo.target !== 'string' || !/^fx:[\w-]{1,20}:[\w.-]{1,80}$/.test(xo.target)) return [];
          const fin = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(-1e6, Math.min(1e6, v)) * 1e4) / 1e4 : d);
          return [{ target: xo.target, min: fin(xo.min, 0), max: fin(xo.max, 1) }];
        }) };
        if (typeof mo.name === 'string' && mo.name) macro.name = mo.name.slice(0, 40);
        if (mo.noRand === true) macro.noRand = true;
        if (mo.noVary === true) macro.noVary = true;
        return macro;
      });
      const stack: StackEffect = { id: fxId, kind: 'stack', on: eo.on !== false, chains, macros };
      if (typeof eo.shown === 'number' && Number.isFinite(eo.shown)) stack.shown = Math.round(Math.max(1, Math.min(MAX_STACK, eo.shown)));
      const variations = (Array.isArray(eo.variations) ? eo.variations : []).slice(0, MAX_VARIATIONS).flatMap((v, i): MacroVariation[] => {
        const vo = obj(v);
        if (!Array.isArray(vo.values)) return [];
        return [{ name: typeof vo.name === 'string' && vo.name ? vo.name.slice(0, 40) : `Variation ${i + 1}`, values: vo.values.slice(0, MAX_STACK).map((x) => num(x, 0, 0, 1)) }];
      });
      if (variations.length) stack.variations = variations;
      return [stack];
    }
    if (eo.kind === 'plugin') {
      const read = readPlugin(eo);
      if (!read) { refuse(`${where}, effect ${fxId}: a plug-in effect needs its file and id`); return []; }
      return [{ id: fxId, kind: 'plugin', on: eo.on !== false, ...read }];
    }
    if (eo.kind === 'device') {
      const read = parseDevice(eo.device);
      if ('error' in read) { refuse(`${where}, effect ${fxId}: ${read.error}`); return []; }
      const side = readSidechain(eo.sidechain);
      return [{ id: fxId, kind: 'device', on: eo.on !== false, device: read.device, ...(side ? { sidechain: side } : {}) }];
    }
    const kind = EFFECT_KINDS.includes(eo.kind as EffectKind) ? (eo.kind as EffectKind) : null;
    if (!kind) return [];
    // Kept to six decimals, not three: a chorus's depth and a gate's attack are fractions of a millisecond.
    const params = Object.fromEntries(Object.entries(EFFECT_PARAMS[kind]).map(([k, r]) => [k, typeof eo[k] === 'number' && Number.isFinite(eo[k]) ? Math.min(r.hi, Math.max(r.lo, Math.round((eo[k] as number) * 1e6) / 1e6)) : r.start]));
    const words = Object.fromEntries(Object.entries(EFFECT_WORDS[kind] ?? {}).map(([k, w]) => [k, typeof eo[k] === 'string' && w.choices.includes(eo[k] as string) ? eo[k] : w.start]));
    const flags = Object.fromEntries(Object.entries(EFFECT_FLAGS[kind] ?? {}).map(([k, start]) => [k, typeof eo[k] === 'boolean' ? eo[k] : start]));
    const curves = EFFECT_CURVES[kind] ? { curves: readCurves(eo.curves) } : {};
    // A Vibrato left without its own delay, rate or depth starts where the engine's Vibrato does, not a Chorus's.
    if (kind === 'chorus' && words.mode === 'vibrato') for (const [k, v] of Object.entries(VIBRATO_START)) if (typeof eo[k] !== 'number') params[k] = v;
    const side = KEYED_KINDS.includes(kind) ? readSidechain(eo.sidechain) : undefined;
    // The A/B state not shown, its settings read as the shown ones are.
    const oo = typeof eo.other === 'object' && eo.other !== null ? obj(eo.other) : null;
    const other = oo && {
      ...Object.fromEntries(Object.entries(EFFECT_PARAMS[kind]).map(([k, r]) => [k, typeof oo[k] === 'number' && Number.isFinite(oo[k]) ? Math.min(r.hi, Math.max(r.lo, Math.round((oo[k] as number) * 1e6) / 1e6)) : r.start])),
      ...Object.fromEntries(Object.entries(EFFECT_WORDS[kind] ?? {}).map(([k, w]) => [k, typeof oo[k] === 'string' && w.choices.includes(oo[k] as string) ? oo[k] as string : w.start])),
      ...Object.fromEntries(Object.entries(EFFECT_FLAGS[kind] ?? {}).map(([k, start]) => [k, typeof oo[k] === 'boolean' ? oo[k] as boolean : start])),
      ...(EFFECT_CURVES[kind] ? { curves: readCurves(oo.curves) } : {}),
    };
    return [{ id: fxId, kind, on: eo.on !== false, ...params, ...words, ...flags, ...curves, ...(side ? { sidechain: side } : {}), ...(other ? { other } : {}), ...(eo.b === true && other ? { b: true } : {}) } as Effect];
  });
}

/** How many scenes the Session view shows: the named ones, the deepest clip, and never fewer than four. */
export const sceneCount = (song: Song): number => Math.min(MAX_SCENES, Math.max(MIN_SCENES, song.scenes?.length ?? 0, ...song.tracks.map((t) => t.slots?.length ?? 0)));
/** A scene's name, or its number when it has none. */
export const sceneName = (song: Song, i: number): string => song.scenes?.[i] || String(i + 1);

function parseSung(v: unknown): SungSong | null {
  const o = obj(v);
  const number = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null);
  const start = number(o.start), seconds = number(o.seconds);
  if (typeof o.file !== 'string' || !o.file || start === null || !seconds || !Array.isArray(o.parts)) return null;
  const parts = o.parts.slice(0, MAX_LOCATORS).flatMap((p) => { const x = obj(p), from = number(x.from); return from === null || from >= seconds ? [] : [{ name: typeof x.name === 'string' ? x.name.slice(0, 40) : '', words: typeof x.words === 'string' ? x.words.slice(0, 5000) : '', from }]; }).sort((a, b) => a.from - b.from);
  if (parts.length === 0) return null;
  const files = obj(o.stems);
  const stems = Object.fromEntries((['vocals', 'drums', 'bass', 'other'] as const).flatMap((k) => (typeof files[k] === 'string' && files[k] ? [[k, files[k]]] : [])));
  return { file: o.file, start, seconds, prompt: typeof o.prompt === 'string' ? o.prompt.slice(0, 1000) : '', parts, stems };
}

/** One note to a line, so a change reads as the notes it touched. */
export function writeSong(song: Song): string {
  const lines = ['{', '  "version": 2,', `  "tempo": ${song.tempo},`, `  "key": ${JSON.stringify(song.key)},`, `  "bars": ${song.bars},`, ...(song.signature ? [`  "signature": ${JSON.stringify(song.signature)},`] : []), ...(song.scenes && song.scenes.length > 0 ? [`  "scenes": ${JSON.stringify(song.scenes)},`] : []), ...(song.sceneSettings?.some((x) => x) ? [`  "sceneSettings": ${JSON.stringify(song.sceneSettings)},`] : []),
    ...(song.main ? [`  "main": ${JSON.stringify(song.main)},`] : []),
    ...(song.metronome ? [`  "metronome": ${JSON.stringify(song.metronome)},`] : []),
    ...(song.locators && song.locators.length > 0 ? [`  "locators": ${JSON.stringify(song.locators)},`] : []),
    ...(song.sung ? [`  "sung": ${JSON.stringify(song.sung)},`] : []),
    ...(song.groups && song.groups.length > 0 ? ['  "groups": [', ...song.groups.map((g, i) => `    ${JSON.stringify(g)}${i < song.groups!.length - 1 ? ',' : ''}`), '  ],'] : []),
    ...(song.grooves && song.grooves.length > 0 ? ['  "grooves": [', ...song.grooves.map((g, i) => `    ${JSON.stringify(g)}${i < song.grooves!.length - 1 ? ',' : ''}`), '  ],'] : []),
    ...(song.grooveAmount !== undefined && song.grooveAmount !== 1 ? [`  "grooveAmount": ${song.grooveAmount},`] : []),
    ...(song.midiMap && song.midiMap.length > 0 ? [`  "midiMap": ${JSON.stringify(song.midiMap)},`] : []),
    ...(song.returns && song.returns.length > 0 ? ['  "returns": [', ...song.returns.map((r, i) => `    ${JSON.stringify(r)}${i < song.returns!.length - 1 ? ',' : ''}`), '  ],'] : []),
    '  "tracks": ['];
  song.tracks.forEach((t, i) => {
    const head: Record<string, unknown> = { id: t.id, name: t.name, ...(t.kind ? { kind: t.kind } : {}), ...(t.input !== undefined ? { input: t.input } : {}), ...(t.resample && t.kind === 'audio' ? { resample: true } : {}), ...(t.audioFrom && !t.resample && t.kind === 'audio' ? { audioFrom: t.audioFrom } : {}), ...(t.monitor && t.kind === 'audio' ? { monitor: t.monitor } : {}), instrument: t.instrument, color: t.color, volume: t.volume };
    if (t.muted) head.muted = true;
    if (t.solo) head.solo = true;
    if (t.instrumentOn === false) head.instrumentOn = false;
    if (t.stepRows && Object.keys(t.stepRows).length > 0) head.stepRows = t.stepRows;
    if (t.pan) head.pan = t.pan;
    if (t.sends && Object.keys(t.sends).length > 0) head.sends = t.sends;
    if (t.group) head.group = t.group;
    if (t.sound && isSynth(t.instrument)) head.sound = t.sound;
    if (t.string && t.instrument === 'string') head.string = t.string;
    if (t.mallet && t.instrument === 'mallet') head.mallet = t.mallet;
    if (t.breath && t.instrument === 'breath') head.breath = t.breath;
    if (t.recorded && t.instrument === 'recorded') head.recorded = t.recorded;
    if (t.electric && t.instrument === 'electric') head.electric = t.electric;
    if (t.wavetable && t.instrument === 'wavetable') head.wavetable = t.wavetable;
    if (t.analog && t.instrument === 'analog') head.analog = t.analog;
    if (t.userTable && t.instrument === 'wavetable') head.userTable = { file: t.userTable.file };
    if (t.fm && t.instrument === 'fm') head.fm = t.fm;
    if (t.device && t.instrument === 'device') head.device = t.device;
    if (t.kind === 'sampler' && t.sampler) head.sampler = t.sampler;
    if (t.kind === 'plugin' && t.plugin) head.plugin = t.plugin;
    if (t.stack && t.stack.chains.length > 0) head.stack = t.stack;
    if (t.frozen) head.frozen = t.frozen;
    if (t.kit && t.instrument === 'drums') head.kit = t.kit;
    if (t.pads && t.instrument === 'drums') {
      const pads = Object.fromEntries(Object.entries(t.pads).filter(([, p]) => p.sample || p.synth || p.choke || p.fx?.length || (Object.keys(PAD_RANGE) as PadSetting[]).some((k) => p[k] !== PAD_DEFAULTS[k])));
      if (Object.keys(pads).length > 0) head.pads = pads;
    }
    if (t.fx && t.fx.length > 0) head.fx = t.fx;
    if (t.auto && Object.keys(t.auto).length > 0) head.auto = t.auto;
    if (t.autoOff && t.autoOff.length > 0) head.autoOff = t.autoOff;
    if (t.mods && t.mods.length > 0) head.mods = t.mods;
    if (t.midiFx && t.midiFx.length > 0) head.midiFx = t.midiFx;
    if (t.slots && t.slots.some((c) => c !== null)) head.slots = t.slots;
    if (t.takes && t.takes.length > 0) head.takes = t.takes;
    if (t.takesShown && t.takes && t.takes.length > 0) head.takesShown = true;
    const last = i === song.tracks.length - 1;
    if (t.clips.length === 0) { lines.push(`    ${JSON.stringify({ ...head, clips: [] })}${last ? '' : ','}`); return; }
    lines.push(`    ${JSON.stringify(head).slice(0, -1)}, "clips": [`);
    t.clips.forEach((c, k) => {
      const { notes, ...rest } = c;
      const end = k < t.clips.length - 1 ? ',' : '';
      if (notes.length === 0) { lines.push(`      ${JSON.stringify({ ...rest, notes: [] })}${end}`); return; }
      lines.push(`      ${JSON.stringify(rest).slice(0, -1)}, "notes": [`);
      notes.forEach((n, j) => lines.push(`        ${JSON.stringify(n)}${j < notes.length - 1 ? ',' : ''}`));
      lines.push(`      ]}${end}`);
    });
    lines.push(`    ]}${last ? '' : ','}`);
  });
  lines.push('  ]', '}', '');
  return lines.join('\n');
}

/** Ids of tracks new in `after` or different from `before`. */
export function changedTracks(before: Song | null, after: Song): Set<string> {
  const was = new Map((before?.tracks ?? []).map((t) => [t.id, JSON.stringify({ ...t, muted: false, solo: false })]));
  return new Set(after.tracks.filter((t) => was.get(t.id) !== JSON.stringify({ ...t, muted: false, solo: false })).map((t) => t.id));
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (pitch: number) => `${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;

/** The pitch classes (0 for C) in a key, to shade the piano roll rows that belong. */
export function keyPitches(key: string): Set<number> {
  const [name, mode] = key.split(' ');
  const flats: Record<string, string> = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
  const root = NAMES.indexOf(flats[name ?? ''] ?? name ?? 'C');
  const steps = mode === 'minor' ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  return new Set(steps.map((s) => (root + s) % 12));
}

/** How long a song lasts, in seconds. */
/** How long the song lasts, along its tempo line when it has one (studio-tempo.ts). */
export const songSeconds = (song: Song) => secondsAt(song, song.bars * barBeats(song));

/** Which tracks are heard: the soloed ones if any are, else every one not muted. */
export function audible(song: Song): Track[] {
  return song.tracks.filter((t) => heard(song, t));
}
/** Whether a track is heard: soloed (or in a soloed group) when anything is soloed, else neither it nor a group it is in muted. */
export function heard(song: Song, t: Track): boolean {
  const up = groupsUp(song, t.group);
  const solo = song.tracks.some((x) => x.solo) || (song.groups ?? []).some((g) => g.solo);
  return solo ? t.solo || up.some((g) => g.solo) : !t.muted && !up.some((g) => g.muted);
}

/** A new track's id. */
export function freshTrackId(song: Song): string {
  const used = new Set(song.tracks.map((t) => t.id));
  let n = song.tracks.length + 1;
  while (used.has(`t${n}`)) n++;
  return `t${n}`;
}

const byStart = (a: SongNote, b: SongNote) => a.start - b.start || a.pitch - b.pitch;
const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** What a sung clip sings, checked; null when it says nothing of the take `file` it plays now. */
function readSung(v: unknown, file: string): Sung | null {
  const s = obj(v);
  if (s.file !== file || !Array.isArray(s.notes)) return null;
  const notes = s.notes.slice(0, 4000).flatMap((n): Sung['notes'] => {
    const o = obj(n);
    if (![o.start, o.length, o.pitch].every((x) => typeof x === 'number' && Number.isFinite(x)) || (o.length as number) <= 0) return [];
    return [{ start: num(o.start, 0, 0, 36_000), length: num(o.length, 1, 0.01, 600), pitch: num(o.pitch, 60, 0, 127), ...(typeof o.word === 'string' && o.word.trim() ? { word: o.word.trim().slice(0, 40) } : {}) }];
  });
  if (!notes.length) return null;
  const from = obj(s.from);
  return {
    file, notes, name: typeof s.name === 'string' ? s.name.slice(0, 60) : '', seed: Math.round(num(s.seed, 42, 0, 2147483647)),
    ...(typeof s.voice === 'string' && s.voice ? { voice: s.voice.slice(0, 100) } : {}), ...(isSpeakTune(s.tune) ? { tune: s.tune } : {}),
    ...(typeof s.octaves === 'number' && s.octaves ? { octaves: Math.round(num(s.octaves, 0, -4, 4)) } : {}),
    ...(typeof from.track === 'string' && typeof from.clip === 'string' ? { from: { track: from.track.slice(0, 40), clip: from.clip.slice(0, 40) } } : {}),
  };
}

/** Arrange's clips from a file: in the song, in time order, never overlapping (a later one cuts an earlier one short), with ids. */
function readClips(list: unknown, beats: number, perBar = BEATS_PER_BAR): ArrangeClip[] {
  const taken = new Set<string>();
  const read = (Array.isArray(list) ? list : []).slice(0, 512).flatMap((v, i): ArrangeClip[] => {
    const c = obj(v);
    if (typeof c.start !== 'number' || typeof c.length !== 'number' || !Number.isFinite(c.start) || !Number.isFinite(c.length)) return [];
    const start = round(num(c.start, 0, 0, beats));
    if (beats - start < 0.25) return [];
    const length = round(num(c.length, perBar, 0.25, beats - start));
    let id = typeof c.id === 'string' && c.id ? c.id.slice(0, 40) : `c${i + 1}`;
    while (taken.has(id)) id = `${id}-${i}`;
    taken.add(id);
    const lp = obj(c.loop);
    const loop = typeof lp.start === 'number' && typeof lp.end === 'number' && Number.isFinite(lp.start) && Number.isFinite(lp.end) && lp.end - lp.start >= 0.25
      ? { start: round(num(lp.start, 0, 0, MAX_OWN)), end: round(num(lp.end, 4, 0.25, MAX_OWN)) } : null;
    const offset = typeof c.offset === 'number' && Number.isFinite(c.offset) ? round(num(c.offset, 0, 0, MAX_OWN)) : 0;
    const clip: ArrangeClip = { id, start, length, notes: [] };
    if (loop && loop.end > loop.start) clip.loop = loop;
    if (offset > 0) clip.offset = offset;
    const own = ownLength(clip);
    clip.notes = readNotes(c.notes, own).filter((n) => n.start < own);
    if (typeof c.name === 'string' && c.name) clip.name = c.name.slice(0, 60);
    if (c.muted === true) clip.muted = true;
    const audio = readAudio(c.audio);
    if (audio) clip.audio = audio;
    const sung = audio && readSung(c.sung, audio.file);
    if (sung) clip.sung = sung;
    const unlinked = readUnlinked(c.unlinked);
    const envelopes = readEnvelopes(c.envelopes, own, unlinked);
    if (envelopes) clip.envelopes = envelopes;
    if (unlinked) clip.unlinked = unlinked;
    if (typeof c.groove === 'string' && c.groove) clip.groove = c.groove.slice(0, 40);
    if (typeof c.take === 'string' && c.take) clip.take = c.take.slice(0, 40);
    if (audio) Object.assign(clip, fitFades(c.fadeIn, c.fadeOut, length));
    return [clip];
  }).sort((a, b) => a.start - b.start);
  return read.flatMap((c, i): ArrangeClip[] => {
    const next = read[i + 1];
    if (!next || c.start + c.length <= next.start) return [c];
    const length = round(next.start - c.start);
    // Cut short by the next clip: a looped or offset clip keeps all its notes (Live keeps a clip's contents when it's shortened).
    return length > 0 ? [withFades({ ...c, length, notes: c.loop || c.offset ? c.notes : c.notes.filter((n) => n.start < length) })] : [];
  });
}

/**
 * An audio clip's fades as the song keeps them: each a number of beats above 0 (else left out), the two together no
 * longer than the clip (both shortened alike when they would be).
 */
export function fitFades(fadeIn: unknown, fadeOut: unknown, length: number): { fadeIn?: number; fadeOut?: number } {
  const beats = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  let a = beats(fadeIn), b = beats(fadeOut);
  if (a + b > length) { const k = length / (a + b); a *= k; b *= k; }
  a = Math.floor(a * 1e4) / 1e4; b = Math.floor(b * 1e4) / 1e4;
  return { ...(a > 0 ? { fadeIn: a } : {}), ...(b > 0 ? { fadeOut: b } : {}) };
}

/** `c` with its fades fitted to its length (see `fitFades`). */
export function withFades<C extends ArrangeClip>(c: C): C {
  if (c.fadeIn === undefined && c.fadeOut === undefined) return c;
  const { fadeIn, fadeOut, ...rest } = c;
  return { ...rest, ...fitFades(fadeIn, fadeOut, c.length) } as C;
}

/** The furthest a clip's own time reaches (a loop or start marker can be far into it). */
const MAX_OWN = 4096;
/** How far a clip's notes may reach in its own time: past its loop's end, or its start marker plus its length. */
export function ownLength(c: Pick<ArrangeClip, 'length' | 'loop' | 'offset'>): number {
  return round(Math.max(c.loop?.end ?? 0, (c.offset ?? 0) + c.length, c.length));
}

/**
 * The clip's first pass (what the notes editor edits in place): from the start marker to the loop's end, or to the
 * clip's end without a loop, in its own time; and its length in song beats.
 */
export function firstPass(c: Pick<ArrangeClip, 'length' | 'loop' | 'offset'>): { from: number; to: number } {
  const from = c.offset ?? 0;
  const to = c.loop && from < c.loop.end ? Math.min(c.loop.end, from + c.length) : from + c.length;
  return { from, to: round(to) };
}

/** Where a beat `rel` from the clip's start falls in its own time: through the first pass, then round the loop. */
export function ownAt(c: Pick<ArrangeClip, 'length' | 'loop' | 'offset'>, rel: number): number {
  const { from, to } = firstPass(c);
  if (rel < to - from - 1e-9 || !c.loop) return round(from + rel);
  const span = c.loop.end - c.loop.start;
  return round(c.loop.start + ((((rel - (to - from)) % span) + span) % span));
}

/**
 * The notes a clip plays, in song time: from its start marker, cut at its end and going round its loop. The same as
 * the engine's `notes_of` (crates/mobius-audio/src/song.rs), so the window player and the engine agree.
 */
export function playedNotes(c: ArrangeClip): SongNote[] {
  const looped = !!c.loop && c.loop.end > c.loop.start;
  const [lo, hi] = looped ? [c.loop!.start, c.loop!.end] : [-Infinity, Infinity];
  const out: SongNote[] = [];
  let own = c.offset ?? 0;
  let played = 0;
  while (played < c.length && out.length < 20_000) {
    const span = Math.min((looped ? hi : Infinity) - own, c.length - played);
    for (const n of c.notes) {
      if (n.start < own - 1e-9 || n.start >= own + span - 1e-9 || n.length <= 0) continue;
      const at = c.start + played + (n.start - own);
      out.push({ ...n, start: round(at), length: round(Math.min(n.length, c.start + played + span - at)) });
    }
    played += span;
    own = looped ? lo : own + span;
    if (!looped || span <= 1e-9) break;
  }
  return out;
}

/**
 * A track's notes in song time, in order. For the notes editor: each clip's first pass, where it can be edited in
 * place (its loop's repeats are drawn from `playedNotes`). `playing`: what is heard, round loops and without muted clips.
 */
export function trackNotes(track: Pick<Track, 'clips'>, playing = false): SongNote[] {
  if (playing) return track.clips.flatMap((c) => (c.muted ? [] : playedNotes(c))).sort(byStart);
  return track.clips.flatMap((c) => {
    const { from, to } = firstPass(c);
    return c.notes.filter((n) => n.start >= from - 1e-9 && n.start < to - 1e-9).map((n) => ({ ...n, start: round(c.start + n.start - from) }));
  }).sort(byStart);
}

/** A fresh clip id among a track's clips. */
/** At most this many take lanes on a track; the oldest goes when a new take would pass it. */
export const MAX_TAKES = 16;

export function newClipId(clips: readonly ArrangeClip[]): string {
  const taken = new Set(clips.map((c) => c.id));
  let n = clips.length + 1;
  while (taken.has(`c${n}`)) n++;
  return `c${n}`;
}

/**
 * Puts notes (in song time) into a track's clips: each into the clip it starts in, and the rest into new clips made a
 * whole bar at a time around them, where no clip is. A clip left with no notes goes, as an empty stretch of the lane
 * did before clips were kept; new clips next to each other join.
 */
export function putNotes(clips: readonly ArrangeClip[], notes: readonly SongNote[], bars: number, perBar = BEATS_PER_BAR): ArrangeClip[] {
  // Notes outside a clip's first pass (before its start marker, or past its loop) aren't in the editor; they stay.
  const kept = clips.map((c) => { const { from, to } = firstPass(c); return { ...c, notes: c.notes.filter((n) => n.start < from - 1e-9 || n.start >= to - 1e-9) }; });
  const rest: SongNote[] = [];
  for (const n of [...notes].sort(byStart)) {
    const home = kept.find((c) => n.start >= c.start - 1e-9 && n.start < c.start + c.length - 1e-9);
    // In a looped clip's repeats, a note goes into the loop, so it is heard on every pass (as editing a loop in Live).
    if (home) home.notes.push({ ...n, start: ownAt(home, n.start - home.start) }); else rest.push(n);
    // A note held past the end of a plain clip it starts in (a chord held over the bar line as it was recorded) grows
    // the clip to the bar it ends in, as recording in Live's Arrangement does, up to the next clip or the song's end;
    // else it would be cut where the clip ends.
    if (home && !home.loop && !home.offset && n.start + n.length > home.start + home.length + 1e-9) {
      const next = Math.min(bars * perBar, ...kept.filter((c) => c.start > home.start + 1e-9).map((c) => c.start));
      const want = Math.ceil((n.start + n.length) / perBar - 1e-9) * perBar;
      home.length = round(Math.max(home.length, Math.min(next, want) - home.start));
    }
  }
  for (const c of kept) c.notes.sort(byStart);
  const made: ArrangeClip[] = [];
  for (const n of rest) {
    // A note at or after the song's end has no bar to go in, and is never heard.
    if (n.start >= bars * perBar - 1e-9) continue;
    const into = made.find((c) => n.start >= c.start - 1e-9 && n.start < c.start + c.length - 1e-9);
    if (into) { into.notes.push({ ...n, start: round(n.start - into.start) }); continue; }
    // A new clip from the note's bar to the bar its end falls in, kept clear of the clips around it.
    const all = [...kept, ...made];
    const bar = Math.floor(n.start / perBar + 1e-9) * perBar;
    const lo = Math.max(bar, ...all.filter((c) => c.start + c.length <= n.start + 1e-9).map((c) => c.start + c.length));
    const want = Math.min(bars * perBar, Math.max(bar + perBar, Math.ceil((n.start + n.length) / perBar - 1e-9) * perBar));
    const hi = Math.min(want, ...all.filter((c) => c.start > n.start).map((c) => c.start));
    const start = round(lo);
    made.push({ id: newClipId(all), start, length: round(Math.max(0.25, hi - lo)), notes: [{ ...n, start: round(n.start - start) }] });
  }
  const joined: ArrangeClip[] = [];
  for (const c of made.sort((a, b) => a.start - b.start)) {
    const was = joined[joined.length - 1];
    if (was && Math.abs(was.start + was.length - c.start) < 1e-9) {
      was.notes.push(...c.notes.map((n) => ({ ...n, start: round(n.start + c.start - was.start) })));
      was.length = round(was.length + c.length);
    } else joined.push(c);
  }
  return [...kept.filter((c) => c.notes.length > 0), ...joined].map((c) => ({ ...c, notes: c.notes.sort(byStart) })).sort((a, b) => a.start - b.start);
}
