/**
 * Audio to MIDI (Live 12 manual, ch. 13 "Converting Audio to MIDI"): the notes Mobius hears in an audio clip (Basic Pitch,
 * run by the desktop app's engine) turned into a MIDI clip's notes. Convert Harmony keeps every note, chords included, for
 * a piano; Convert Melody keeps one line, for a lead.
 */
import type { Instrument, SongNote } from './song-format';

/** A note heard in a sound file: its start and end in seconds of the file, its MIDI pitch and how loud it was, 0 to 1. */
export interface HeardNote { start: number; end: number; pitch: number; velocity: number }

export type Conversion = 'harmony' | 'melody';

/** Each conversion's menu name and the instrument it plays on, as Live's: harmony on a piano, melody on a synth lead. */
export const CONVERSIONS: { kind: Conversion; label: string; instrument: Instrument }[] = [
  { kind: 'harmony', label: 'Convert Harmony to New MIDI Track', instrument: 'piano' },
  { kind: 'melody', label: 'Convert Melody to New MIDI Track', instrument: 'lead' },
];

/** Overtones of a note heard as notes of their own: an octave, an octave and a fifth, two octaves, two octaves and a third. */
const OVERTONES = [12, 19, 24, 28];

const overlaps = (a: HeardNote, b: HeardNote) => a.start < b.end && b.start < a.end;

/**
 * Leaves out what is only an overtone of a louder note: a note at one of its overtones, sounding with it, less than 0.6
 * as loud (Basic Pitch hears them at about half). A piano's low C also sounds a quiet C an octave up, which a player did not play.
 */
export function withoutOvertones(heard: readonly HeardNote[]): HeardNote[] {
  return heard.filter((n) => !heard.some((root) => root !== n && OVERTONES.includes(n.pitch - root.pitch) && overlaps(root, n) && n.velocity < root.velocity * 0.6));
}

/**
 * One line from many notes (a skyline): where notes sound together the loudest is kept, the higher on a tie, and the
 * others give way for as long as it sounds. What is left of a note shorter than `shortest` seconds is dropped.
 */
export function melodyLine(heard: readonly HeardNote[], shortest = 0.05): HeardNote[] {
  const order = [...heard].sort((a, b) => b.velocity - a.velocity || b.pitch - a.pitch || a.start - b.start);
  const kept: HeardNote[] = [];
  for (const n of order) {
    let pieces: [number, number][] = [[n.start, n.end]];
    for (const k of kept) {
      pieces = pieces.flatMap(([s, e]): [number, number][] => (k.end <= s || k.start >= e ? [[s, e]] : [...(k.start > s ? [[s, k.start] as [number, number]] : []), ...(k.end < e ? [[k.end, e] as [number, number]] : [])]));
    }
    for (const [s, e] of pieces) if (e - s >= shortest) kept.push({ ...n, start: s, end: e });
  }
  return kept.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

/**
 * Heard notes as a clip's notes: in the clip's beats (`beat` seconds of the file a beat, the clip's beat 0 at `offset`
 * seconds of the file), cut to the clip's `length`, times kept to 1/64 of a beat. Loudness becomes velocity, 0.1 at least.
 */
export function clipNotes(heard: readonly HeardNote[], offset: number, beat: number, length: number): SongNote[] {
  if (!(beat > 0) || !(length > 0)) return [];
  const q = (b: number) => Math.round(b * 64) / 64;
  return heard.flatMap((n): SongNote[] => {
    const start = q(Math.max(0, (n.start - offset) / beat));
    const end = q(Math.min(length, (n.end - offset) / beat));
    if (end - start < 1 / 64) return [];
    const velocity = Math.round(Math.max(0.1, Math.min(1, n.velocity)) * 100) / 100;
    return [{ pitch: Math.max(0, Math.min(127, Math.round(n.pitch))), start, length: end - start, velocity }];
  }).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

/** The notes a conversion puts in the new clip. */
export function converted(kind: Conversion, heard: readonly HeardNote[], offset: number, beat: number, length: number): SongNote[] {
  const clean = withoutOvertones(heard);
  return clipNotes(kind === 'melody' ? melodyLine(clean) : clean, offset, beat, length);
}
