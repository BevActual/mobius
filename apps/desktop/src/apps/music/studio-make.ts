import { barBeats, type ArrangeClip, type Song } from './song-format';
import { takeClip } from './studio-engine';

/**
 * Make in the arrangement (docs/design/sample-generation.md, step 5): a part made for a stretch of the song, and an
 * audio clip's sound made again (Repaint) or carried on (Extend). Kept apart from the screen so it can be tested.
 */

/** The audio clip Make works on: where it sits, and where in its WAV its sound starts and how fast the WAV runs. */
export interface MakeClip {
  track: string;
  id: string;
  name: string;
  file: string;
  /** Its start and length in the song, in beats. */
  start: number;
  length: number;
  /** Seconds into the WAV where the clip starts playing, and seconds of the WAV a song beat takes. */
  from: number;
  secondsPerBeat: number;
}

/** What Make can do in the arrangement right now: the time selection (beats), the chosen audio clip, bar length. */
export interface MakeArrange {
  range: { a: number; b: number } | null;
  clip: MakeClip | null;
  /** Why the chosen clip can't be worked on, when it can't (a looped clip, a MIDI clip). */
  clipProblem?: string;
  perBar: number;
  /** Where a part goes when nothing is selected: the playhead's bar. */
  at: number;
  onPart: (file: string, start: number, bars: number) => void;
  onRework: (clip: MakeClip, file: string, seconds: number) => void;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** The chosen audio clip as Make sees it, or why it can't be worked on. Unwarped, a beat is the song's; warped with a
 *  tempo, the WAV's. */
export function makeClipOf(track: string, clip: ArrangeClip | undefined, tempo: number): MakeClip | string | null {
  if (!clip) return null;
  if (!clip.audio) return 'Choose an audio clip: Repaint and Extend work on sound.';
  if (clip.loop) return 'Repaint and Extend work on a clip that isn’t looped.';
  const secondsPerBeat = 60 / (clip.audio.warp && clip.audio.bpm ? clip.audio.bpm : tempo);
  return {
    track, id: clip.id, name: clip.name ?? clip.audio.file, file: clip.audio.file, start: clip.start, length: clip.length,
    from: round((clip.audio.offset ?? 0) + (clip.offset ?? 0) * secondsPerBeat), secondsPerBeat,
  };
}

/** Where a part goes and how many bars it runs: the time selection, out to whole bars, or `fallback` bars from the
 *  playhead's bar. At most 64 bars. */
export function partSpan(range: { a: number; b: number } | null, at: number, perBar: number, fallback: number) {
  if (!range || range.b - range.a < 1e-6) return { start: Math.floor(at / perBar + 1e-9) * perBar, bars: Math.max(1, Math.min(64, fallback)), chosen: false };
  const start = Math.floor(range.a / perBar + 1e-9) * perBar;
  const end = Math.ceil(range.b / perBar - 1e-9) * perBar;
  return { start, bars: Math.max(1, Math.min(64, Math.round((end - start) / perBar))), chosen: true };
}

/** The stretch of the clip's WAV to make again: the time selection where it falls on the clip, or the whole clip. */
export function repaintSpan(clip: MakeClip, range: { a: number; b: number } | null) {
  const a = range ? Math.max(clip.start, range.a) : clip.start;
  const b = range ? Math.min(clip.start + clip.length, range.b) : clip.start + clip.length;
  const whole = !range || b - a < 1e-6;
  const [x, y] = whole ? [clip.start, clip.start + clip.length] : [a, b];
  return { from: round(clip.from + (x - clip.start) * clip.secondsPerBeat), to: round(clip.from + (y - clip.start) * clip.secondsPerBeat), beats: { a: x, b: y }, whole };
}

/** The stretch past the clip's end that Extend makes: `bars` more, in seconds of its WAV. */
export function extendSpan(clip: MakeClip, bars: number, perBar: number) {
  const from = round(clip.from + clip.length * clip.secondsPerBeat);
  return { from, to: round(from + bars * perBar * clip.secondsPerBeat) };
}

/** A made part on a new audio track, from `start` for `bars` bars, named from its words; the song grows to fit it.
 *  Answers the new track's id. */
export function putPart(s: Song, file: string, start: number, bars: number, name: string, id: string, color: Song['tracks'][number]['color']): string {
  const perBar = barBeats(s);
  const clip = takeClip({ track: id, file, start, offset: 0, seconds: (bars * perBar * 60) / s.tempo, lost: false }, s.tempo, 'c1');
  clip.length = bars * perBar;
  s.tracks.push({ id, name: name.slice(0, 60) || 'Part', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color, clips: [clip] });
  const end = Math.ceil((start + clip.length) / perBar - 1e-9);
  if (end > s.bars) s.bars = end;
  return id;
}

/**
 * The clip playing its reworked sound: the same stretch of the new WAV (which keeps the old sound around the new), and
 * when carried on, longer by what was added, as far as the next clip on the track allows. The song grows to fit.
 */
export function putRework(s: Song, clip: MakeClip, file: string, seconds: number): boolean {
  const t = s.tracks.find((x) => x.id === clip.track);
  const c = t?.clips.find((x) => x.id === clip.id);
  if (!t || !c?.audio) return false;
  c.audio = { ...c.audio, file };
  // To the nearest sixty-fourth of a beat: the seconds came back rounded, the bars asked for were whole.
  const reach = Math.round(((seconds - clip.from) / clip.secondsPerBeat) * 64) / 64;
  if (reach > c.length + 1e-6) {
    const next = t.clips.filter((x) => x.start > c.start + 1e-6).reduce((m, x) => Math.min(m, x.start), Infinity);
    c.length = round(Math.min(reach, next - c.start));
    const perBar = barBeats(s);
    const end = Math.ceil((c.start + c.length) / perBar - 1e-9);
    if (end > s.bars) s.bars = end;
  }
  c.name = file.split('/').pop()?.replace(/\.wav$/i, '') ?? c.name;
  return true;
}
