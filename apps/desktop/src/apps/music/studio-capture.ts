import { CLIP_BARS, type SongNote } from './song-format';

/**
 * Capture, as Live's Capture MIDI (Live 12 manual, 19.10 "Capturing MIDI"): Music is always listening to what is played
 * on the chosen track, recording or not, so a phrase played without recording can still be kept. Capture turns the
 * last phrase into a clip: in time with the song when it was played while the song played, else from its first note on.
 */

/** A note heard on a track: when it started and ended in seconds (the window's clock), and in the song's beats when the
 *  song was playing. `end` is unset while it is held. */
export interface HeardNote {
  track: string;
  pitch: number;
  velocity: number;
  at: number;
  end?: number;
  beat: number | null;
  endBeat?: number | null;
}

/** As Live's buffer: past this many notes, the oldest go (it drops 1024 events at 16384). */
export const HEARD_MAX = 4096;
/** A silence longer than this many bars ends one phrase and starts the next. */
export const PHRASE_GAP_BARS = 1;

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** What is remembered: notes heard, the oldest dropped past `HEARD_MAX`. */
export class Heard {
  private notes: HeardNote[] = [];
  /** A note starting; returns it, to end it with `lift`. */
  press(note: Omit<HeardNote, 'end' | 'endBeat'>): HeardNote {
    const n: HeardNote = { ...note };
    this.notes.push(n);
    if (this.notes.length > HEARD_MAX) this.notes.splice(0, this.notes.length - HEARD_MAX);
    return n;
  }
  /** Ends the latest held note of `pitch` on `track`. */
  lift(track: string, pitch: number, at: number, beat: number | null): void {
    for (let i = this.notes.length - 1; i >= 0; i--) {
      const n = this.notes[i]!;
      if (n.track === track && n.pitch === pitch && n.end === undefined) { n.end = at; n.endBeat = beat; return; }
    }
  }
  /** The notes heard on `track`, oldest first. */
  on(track: string): readonly HeardNote[] { return this.notes.filter((n) => n.track === track); }
  /** Whether anything was heard on `track`. */
  has(track: string): boolean { return this.notes.some((n) => n.track === track); }
  /** Forgets what was heard on `track`, once it is captured. */
  forget(track: string): void { this.notes = this.notes.filter((n) => n.track !== track); }
}

/** The last phrase in `notes` (oldest first): the notes after the last silence longer than `gap` seconds. */
export function lastPhrase(notes: readonly HeardNote[], gap: number, now: number): HeardNote[] {
  let from = 0;
  let reach = -Infinity;
  notes.forEach((n, i) => {
    if (n.at - reach > gap) from = i;
    reach = Math.max(reach, n.end ?? now);
  });
  return notes.slice(from);
}

/**
 * The clip a phrase makes. Played while the song played (every note has its beat), it lands where it was played: from
 * the bar its first note is in. Otherwise its first note starts the clip, the rest following at the song's `tempo`.
 * Its length is the first clip length (1, 2, 4, 8 or 16 bars) that holds it, as Live sets the loop; notes past 16
 * bars are left out. `now` ends notes still held. Null for an empty phrase.
 */
export function capturedClip(phrase: readonly HeardNote[], tempo: number, perBar: number, now: number, nowBeat: number | null): { start: number | null; bars: number; notes: SongNote[] } | null {
  if (phrase.length === 0 || !(tempo > 0) || !(perBar > 0)) return null;
  const inTime = phrase.every((n) => n.beat !== null) && nowBeat !== null;
  const first = phrase[0]!;
  const start = inTime ? Math.floor((first.beat! + 1e-6) / perBar) * perBar : 0;
  const beatOf = (secs: number) => ((secs - first.at) * tempo) / 60;
  const placed = phrase.map((n) => {
    const s = inTime ? n.beat! - start : beatOf(n.at);
    const e = inTime ? (n.end === undefined ? nowBeat! : (n.endBeat ?? nowBeat!)) - start : beatOf(n.end ?? now);
    return { pitch: n.pitch, start: Math.max(0, s), length: Math.max(1 / 16, e - Math.max(0, s)), velocity: Math.max(0, Math.min(1, n.velocity)) };
  });
  // Its notes, held to their ends, as Live sets the loop round the phrase.
  const reach = placed.reduce((m, n) => Math.max(m, n.start + 1e-6, n.start + n.length - 1e-6), 0);
  const want = Math.max(1, Math.ceil(reach / perBar));
  const bars = CLIP_BARS.find((b) => b >= want) ?? CLIP_BARS[CLIP_BARS.length - 1]!;
  const end = bars * perBar;
  const notes = placed
    .filter((n) => n.start < end)
    .map((n) => ({ pitch: n.pitch, start: r4(n.start), length: r4(Math.min(n.length, end - n.start)), velocity: r4(n.velocity) }))
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return { start: inTime ? start : null, bars, notes };
}
