import { parseDevice, type Device } from './device-format';
/**
 * MIDI effects (Live 12 manual, 30 "Live MIDI Effect Reference"): what a track's notes go through before its
 * instrument, in order. The engine applies them as the song loads (crates/mobius-audio/src/midifx.rs), so the notes as
 * written stay in the song; keys played on the track go through them too.
 *
 * - `arp` (30.1): the notes held played one after another every `rate` beats (1/64 to 4) in `style` order, each `gate`
 *   (0.01 to 2) of a step long; `hold` keeps the last ones going until new ones come; `offset` (0 to 16) starts that many
 *   notes in; `steps` (0 to 8) plays the pattern again `distance` semitones (±48) further each time; `repeats` (0: on
 *   and on, to 16) plays it that many times; `retrigger` starts it again on a new note or every `interval` beats; with
 *   `velocity`, each run moves to `target` (0 to 127) over `decay` ms (0 to 60000), again on each retrigger with
 *   `velRetrigger`. Keys played live go to it too: the engine plays its steps from when the first key goes down (midifx.rs `LiveArp`).
 * - `chord` (30.3): up to six `shifts` (±36 semitones, each at a share of the note's velocity, 0.01 to 2), strummed
 *   `strum` ms apart (±400: up from the note, or down when negative), with a `crescendo` (-1 to 1) along the strum.
 * - `noteEcho` (Live 12 manual 33.3.5, Note Echo): each note repeated `steps` sixteenths (1 to 16) apart with `sync`,
 *   else `ms` (1 to 2000), every other echo stretched by `swing` (0.5 to 1.5); each echo `pitch` (±24) on from the one
 *   before, at `velocity` (0 to 1) of the note's then `feedback` (0 to 0.95) of the last; `mute` plays only the echoes.
 * - `length` (30.4, Note On mode): every note `length` beats times `gate` (0.01 to 2); `keyScale` (-1 to 1) makes
 *   notes below C3 longer and above shorter.
 * - `pitch` (30.5): every note moved `pitch` semitones (±48 here), then kept in `lowest` to `lowest + range` by `mode`:
 *   `block` takes out the rest, `fold` moves them by octaves into it, `limit` to its nearest end.
 * - `random` (30.6): with `chance` (0 to 1) a note is moved by one of `choices` (1 to 24) steps of `interval`
 *   semitones (1 to 24), `sign` up (`add`), down (`sub`) or either (`bi`); `alt` takes the steps in turn.
 * - `scale` (30.7): each note to the scale's note at or below it, the scale `notes` (steps from its `base`, 0 C to 11
 *   B), then `transpose` (±36); only notes in `lowest` to `lowest + range`.
 * - `velocity` (30.8), on 1 to 127: velocities in `lowest` to `lowest + range` bent by `drive` and `compand` (-1 to 1)
 *   onto `outLo` to `outHi`, moved by up to `random` (0 to 64); `mode` `clip` keeps the rest at the range's ends,
 *   `gate` takes them out, `fixed` plays every note at `outHi`.
 * Each has `on` (false: passed by). Pitch, Random and Scale can `follow` the song's key (Live 12's "Use Current
 * Scale"): Scale then takes the key's base and scale, and Pitch and Random a `scale` to move notes in steps of
 * ([`followKey`] keeps them in step with the song).
 */

export type MidiEffectKind = 'arp' | 'chord' | 'noteEcho' | 'length' | 'pitch' | 'random' | 'scale' | 'velocity';
export const MIDI_EFFECT_KINDS: readonly MidiEffectKind[] = ['arp', 'chord', 'length', 'noteEcho', 'pitch', 'random', 'scale', 'velocity'];
export const MIDI_EFFECT_NAMES: Record<MidiEffectKind, string> = { arp: 'Arpeggiator', chord: 'Chord', length: 'Note Length', noteEcho: 'Note Echo', pitch: 'Pitch', random: 'Random', scale: 'Scale', velocity: 'Velocity' };
export const MIDI_EFFECT_DETAILS: Record<MidiEffectKind, string> = {
  arp: 'Plays the notes held one after another, in a pattern',
  chord: 'Plays up to six more notes with each one, strummed or together',
  length: 'Sets how long every note lasts',
  noteEcho: 'Repeats each note, quieter each time',
  pitch: 'Moves notes up or down, and keeps them in a range',
  random: 'Moves some notes by chance, the same way each time round',
  scale: 'Puts every note in a scale',
  velocity: 'Reshapes how hard the notes play',
};
/** The most MIDI effects a track has (the engine plays this many). */
export const MAX_MIDI_EFFECTS = 8;

export type RangeMode = 'block' | 'fold' | 'limit';
export type RandomSign = 'add' | 'sub' | 'bi';
export type VelocityMode = 'clip' | 'gate' | 'fixed';
export type ArpStyle = 'up' | 'down' | 'upDown' | 'downUp' | 'converge' | 'diverge' | 'pinkyUp' | 'thumbUp' | 'playOrder' | 'chordTrigger' | 'random' | 'randomOther' | 'randomOnce';
export const ARP_STYLES: readonly ArpStyle[] = ['up', 'down', 'upDown', 'downUp', 'converge', 'diverge', 'pinkyUp', 'thumbUp', 'playOrder', 'chordTrigger', 'random', 'randomOther', 'randomOnce'];
export const ARP_STYLE_NAMES: Record<ArpStyle, string> = {
  up: 'Up', down: 'Down', upDown: 'UpDown', downUp: 'DownUp', converge: 'Converge', diverge: 'Diverge', pinkyUp: 'Pinky Up', thumbUp: 'Thumb Up',
  playOrder: 'Play Order', chordTrigger: 'Chord Trigger', random: 'Random', randomOther: 'Random Other', randomOnce: 'Random Once',
};
export type ArpRetrigger = 'off' | 'note' | 'beat';
export interface ChordShift { shift: number; velocity: number }

export type MidiEffect =
  | { kind: 'arp'; on: boolean; style: ArpStyle; rate: number; gate: number; hold: boolean; offset: number; steps: number; distance: number; repeats: number; retrigger: ArpRetrigger; interval: number; velocity: boolean; decay: number; target: number; velRetrigger: boolean }
  | { kind: 'chord'; on: boolean; shifts: ChordShift[]; strum: number; crescendo: number }
  | { kind: 'noteEcho'; on: boolean; sync: boolean; steps: number; ms: number; swing: number; mute: boolean; pitch: number; velocity: number; feedback: number }
  | { kind: 'length'; on: boolean; length: number; gate: number; keyScale: number }
  | { kind: 'pitch'; on: boolean; pitch: number; lowest: number; range: number; mode: RangeMode; follow?: true; scale?: KeyScale }
  | { kind: 'random'; on: boolean; chance: number; choices: number; interval: number; sign: RandomSign; alt: boolean; follow?: true; scale?: KeyScale }
  | { kind: 'scale'; on: boolean; base: number; notes: number[]; transpose: number; lowest: number; range: number; follow?: true }
  | { kind: 'device'; on: boolean; device: Device }
  | { kind: 'velocity'; on: boolean; drive: number; compand: number; lowest: number; range: number; outLo: number; outHi: number; random: number; mode: VelocityMode };

/** One of Music's own MIDI effects, which have presets and their own panels (not a notes device). */
export type BuiltinMidiEffect = Exclude<MidiEffect, { kind: 'device' }>;
/** A MIDI effect's name as the chain shows it: a notes device's own, or the effect's. */
export const midiEffectName = (e: MidiEffect): string => (e.kind === 'device' ? e.device.name : MIDI_EFFECT_NAMES[e.kind]);

/** Scales for the Scale effect (Live 12's Scale Name chooser lists its scales; these are the common ones), as steps from the base. */
export const SCALES: Record<string, { name: string; notes: number[] }> = {
  major: { name: 'Major', notes: [0, 2, 4, 5, 7, 9, 11] },
  minor: { name: 'Minor', notes: [0, 2, 3, 5, 7, 8, 10] },
  dorian: { name: 'Dorian', notes: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { name: 'Phrygian', notes: [0, 1, 3, 5, 7, 8, 10] },
  lydian: { name: 'Lydian', notes: [0, 2, 4, 6, 7, 9, 11] },
  mixolydian: { name: 'Mixolydian', notes: [0, 2, 4, 5, 7, 9, 10] },
  locrian: { name: 'Locrian', notes: [0, 1, 3, 5, 6, 8, 10] },
  harmonic: { name: 'Harmonic Minor', notes: [0, 2, 3, 5, 7, 8, 11] },
  melodic: { name: 'Melodic Minor', notes: [0, 2, 3, 5, 7, 9, 11] },
  pentatonic: { name: 'Major Pentatonic', notes: [0, 2, 4, 7, 9] },
  minorPentatonic: { name: 'Minor Pentatonic', notes: [0, 3, 5, 7, 10] },
  blues: { name: 'Blues', notes: [0, 3, 5, 6, 7, 10] },
};
/** The scale an effect's notes are, by name, or null for its own. */
export const scaleNameOf = (notes: readonly number[]): string | null =>
  Object.entries(SCALES).find(([, s]) => s.notes.length === notes.length && s.notes.every((n, i) => n === notes[i]))?.[0] ?? null;

const PITCH_CLASSES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const pitchClassName = (n: number) => PITCH_CLASSES[((n % 12) + 12) % 12]!;
/** A scale as a base (0 C to 11 B) and steps from it. */
export interface KeyScale { base: number; notes: number[] }

/** The MIDI effects that can follow the song's key. */
export const FOLLOWS_KEY: readonly MidiEffectKind[] = ['pitch', 'random', 'scale'];

/**
 * Puts every effect that follows the key in `key`: a Scale takes its base and scale, and a Pitch or Random its scale
 * to step through. An effect that doesn't follow has no `scale`. Says whether anything changed.
 */
export function followKey(effects: MidiEffect[] | undefined, key: string): boolean {
  let changed = false;
  const k = keyScale(key);
  for (const e of effects ?? []) {
    if (e.kind === 'scale' && e.follow && (e.base !== k.base || e.notes.join() !== k.notes.join())) { e.base = k.base; e.notes = [...k.notes]; changed = true; }
    if (e.kind === 'pitch' || e.kind === 'random') {
      if (e.follow && (e.scale?.base !== k.base || e.scale.notes.join() !== k.notes.join())) { e.scale = { base: k.base, notes: [...k.notes] }; changed = true; }
      if (!e.follow && e.scale) { delete e.scale; changed = true; }
    }
  }
  return changed;
}

/** A song key ("A minor", "Eb major") as a base and scale, for a new Scale effect. */
export function keyScale(key: string): { base: number; notes: number[] } {
  const [name, mode] = key.split(' ');
  const flats: Record<string, string> = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
  const base = Math.max(0, PITCH_CLASSES.indexOf(flats[name ?? ''] ?? name ?? 'C'));
  return { base, notes: [...(mode === 'minor' ? SCALES.minor! : SCALES.major!).notes] };
}

/** A new MIDI effect of a kind, as it starts: a major triad, quarter notes, an octave up, and so on. `key` sets a Scale's. */
export function newMidiEffect(kind: MidiEffectKind, key = 'C major'): BuiltinMidiEffect {
  switch (kind) {
    case 'arp': return { kind, on: true, style: 'up', rate: 0.25, gate: 1, hold: false, offset: 0, steps: 0, distance: 12, repeats: 0, retrigger: 'off', interval: 4, velocity: false, decay: 1000, target: 0, velRetrigger: false };
    case 'chord': return { kind, on: true, shifts: [{ shift: 4, velocity: 1 }, { shift: 7, velocity: 1 }], strum: 0, crescendo: 0 };
    case 'noteEcho': return { kind, on: true, sync: true, steps: 3, ms: 250, swing: 1, mute: false, pitch: 0, velocity: 1, feedback: 0.5 };
    case 'length': return { kind, on: true, length: 0.5, gate: 1, keyScale: 0 };
    case 'pitch': return { kind, on: true, pitch: 12, lowest: 0, range: 127, mode: 'block' };
    case 'random': return { kind, on: true, chance: 0.5, choices: 1, interval: 12, sign: 'add', alt: false };
    case 'scale': return { kind, on: true, ...keyScale(key), transpose: 0, lowest: 0, range: 127 };
    case 'velocity': return { kind, on: true, drive: 0, compand: 0, lowest: 1, range: 126, outLo: 1, outHi: 127, random: 0, mode: 'clip' };
  }
}

const num = (v: unknown, lo: number, hi: number, fallback: number, whole = false) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  const x = Math.min(hi, Math.max(lo, v));
  return whole ? Math.round(x) : x;
};
const pick = <T extends string>(v: unknown, from: readonly T[], fallback: T): T => (from.includes(v as T) ? (v as T) : fallback);

/** A track's MIDI effects from a file: the ones Music knows, each setting kept in its range; none gives undefined. */
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function readMidiEffects(v: unknown): MidiEffect[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.slice(0, MAX_MIDI_EFFECTS).flatMap((raw): MidiEffect[] => {
    if (!raw || typeof raw !== 'object') return [];
    const e = raw as Record<string, unknown>;
    if (e.kind === 'device') {
      // A notes device built in the Workbench; one that breaks a rule is refused when the song is read (song-format).
      const read = parseDevice({ ...obj(e.device), for: 'notes' });
      return 'error' in read ? [] : [{ kind: 'device', on: e.on !== false, device: read.device }];
    }
    const kind = e.kind as MidiEffectKind;
    if (!MIDI_EFFECT_KINDS.includes(kind)) return [];
    const d = newMidiEffect(kind) as Record<string, unknown>;
    const on = e.on !== false;
    // Following the key: the scale itself is put back from the song's key when the song is read.
    const follows = e.follow === true ? { follow: true as const } : {};
    const n = (k: string, lo: number, hi: number, whole = false) => num(e[k], lo, hi, d[k] as number, whole);
    switch (kind) {
      case 'arp': return [{
        kind, on, style: pick(e.style, ARP_STYLES, 'up'), rate: n('rate', 1 / 64, 4), gate: n('gate', 0.01, 2), hold: e.hold === true, offset: n('offset', 0, 16, true),
        steps: n('steps', 0, 8, true), distance: n('distance', -48, 48, true), repeats: n('repeats', 0, 16, true), retrigger: pick(e.retrigger, ['off', 'note', 'beat'], 'off'),
        interval: n('interval', 1 / 16, 64), velocity: e.velocity === true, decay: n('decay', 0, 60000), target: n('target', 0, 127, true), velRetrigger: e.velRetrigger === true,
      }];
      case 'chord': {
        const shifts = (Array.isArray(e.shifts) ? e.shifts : []).slice(0, 6).flatMap((s): ChordShift[] => {
          if (!s || typeof s !== 'object') return [];
          const x = s as Record<string, unknown>;
          return [{ shift: num(x.shift, -36, 36, 0, true), velocity: num(x.velocity, 0.01, 2, 1) }];
        });
        return [{ kind, on, shifts, strum: n('strum', -400, 400), crescendo: n('crescendo', -1, 1) }];
      }
      case 'noteEcho': return [{ kind, on, sync: e.sync !== false, steps: n('steps', 1, 16, true), ms: n('ms', 1, 2000), swing: n('swing', 0.5, 1.5), mute: e.mute === true, pitch: n('pitch', -24, 24, true), velocity: n('velocity', 0, 1), feedback: n('feedback', 0, 0.95) }];
      case 'length': return [{ kind, on, length: n('length', 1 / 64, 64), gate: n('gate', 0.01, 2), keyScale: n('keyScale', -1, 1) }];
      case 'pitch': return [{ kind, on, pitch: n('pitch', -48, 48, true), lowest: n('lowest', 0, 127, true), range: n('range', 0, 127, true), mode: pick(e.mode, ['block', 'fold', 'limit'], 'block'), ...follows }];
      case 'random': return [{ kind, on, chance: n('chance', 0, 1), choices: n('choices', 1, 24, true), interval: n('interval', 1, 24, true), sign: pick(e.sign, ['add', 'sub', 'bi'], 'add'), alt: e.alt === true, ...follows }];
      case 'scale': {
        const notes = Array.isArray(e.notes) ? [...new Set(e.notes.filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 12))].sort((a, b) => a - b) : [];
        return [{ kind, on, base: n('base', 0, 11, true), notes: notes.length > 0 ? notes : [...SCALES.major!.notes], transpose: n('transpose', -36, 36, true), lowest: n('lowest', 0, 127, true), range: n('range', 0, 127, true), ...follows }];
      }
      case 'velocity': return [{ kind, on, drive: n('drive', -1, 1), compand: n('compand', -1, 1), lowest: n('lowest', 1, 127, true), range: n('range', 0, 126, true), outLo: n('outLo', 1, 127, true), outHi: n('outHi', 1, 127, true), random: n('random', 0, 64, true), mode: pick(e.mode, ['clip', 'gate', 'fixed'], 'clip') }];
    }
  });
  return out.length > 0 ? out : undefined;
}
