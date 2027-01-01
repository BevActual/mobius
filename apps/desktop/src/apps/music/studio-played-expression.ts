// A MIDI keyboard's expression kept with the notes it records (Live 12 records an MPE keyboard's per-note pitch bend,
// slide and pressure as each note's Note Expression): what the keyboard sent while a key was held, as lines along
// beats from the key's press, thinned to what a note keeps.
import { EXPRESSIONS, MAX_EXPRESSION_POINTS, type AutoPoint, type ExpressionName, type SongNote } from './song-format';

/** A held key's expression as played: one line each, along beats from when it was pressed. */
export type PlayedLines = Record<ExpressionName, AutoPoint[]>;

/** What the keyboard says a held key moved to: bend in semitones, slide 0 to 1, pressure 0 to 1 or none yet. */
export interface PlayedMove { bend: number; slide: number; pressure: number | null }

/** Closer than this in beats, a move takes the place of the one before rather than adding a point. */
const CLOSEST = 1 / 64;
/** Where a line rests: a note without the line plays as if it were here. */
const REST: Record<ExpressionName, number | null> = { bend: 0, slide: 0.5, pressure: null };

export const playedLines = (): PlayedLines => ({ bend: [], slide: [], pressure: [] });

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Keeps `move`, made `at` beats after the key was pressed, in `lines`: each line that changed gets a point. */
export function hearMove(lines: PlayedLines, at: number, move: PlayedMove): void {
  const beat = Math.max(0, at);
  for (const k of Object.keys(EXPRESSIONS) as ExpressionName[]) {
    const v = move[k];
    if (v === null || !Number.isFinite(v)) continue;
    const { lo, hi } = EXPRESSIONS[k];
    const value = r3(Math.max(lo, Math.min(hi, v)));
    const line = lines[k];
    const last = line[line.length - 1];
    if (last && Math.abs(last.value - value) < 1e-3) continue;
    // A line starts where it rests, so it holds there until the key moved it; pressure has no rest, so its first value
    // is where it starts.
    const rest = REST[k];
    if (!last) {
      line.push({ beat: 0, value: rest ?? value });
      if (rest === null) continue;
    }
    const prev = line[line.length - 1]!;
    if (prev.beat > 0 && beat - prev.beat < CLOSEST) prev.value = value;
    else line.push({ beat: r3(Math.max(beat, prev.beat)), value });
  }
}

/** At most `max` points of `line`, evenly picked, always its first and last. */
function thin(line: AutoPoint[], max: number): AutoPoint[] {
  if (line.length <= max) return line;
  const out: AutoPoint[] = [];
  for (let i = 0; i < max; i++) out.push(line[Math.round((i * (line.length - 1)) / (max - 1))]!);
  return out;
}

/**
 * The note's own lines from what was played: beats from the note's start, which is `shift` beats after the key was
 * pressed (a key held from before the recording began), within its `length`. A line that never left where it rests is
 * left out.
 */
export function expressionOf(lines: PlayedLines, length: number, shift = 0): Pick<SongNote, ExpressionName> {
  const out: Pick<SongNote, ExpressionName> = {};
  for (const k of Object.keys(EXPRESSIONS) as ExpressionName[]) {
    const line = lines[k];
    if (line.length === 0) continue;
    const rest = REST[k];
    if (rest !== null && line.every((p) => Math.abs(p.value - rest) < 1e-3)) continue;
    // The value where the note starts, then what came after it.
    let start = line[0]!.value;
    for (const p of line) if (p.beat <= shift) start = p.value;
    const within = [{ beat: 0, value: start }, ...line.filter((p) => p.beat > shift && p.beat - shift <= length).map((p) => ({ beat: r3(p.beat - shift), value: p.value }))];
    out[k] = thin(within, MAX_EXPRESSION_POINTS);
  }
  return out;
}

/** `note`, recorded from a held key, given the lines its key played (if a MIDI keyboard played it); see `expressionOf`. */
export function withPlayed(note: SongNote, held: { lines?: PlayedLines }, shift: number): SongNote {
  if (held.lines) Object.assign(note, expressionOf(held.lines, note.length, shift));
  return note;
}
