/**
 * Sounds under Paint's timeline (docs/design/paint.md, "Animation"): music or a voice to draw to. A sound is kept in
 * the picture's file; here is where it falls among the frames. How it is played is in paint-sound-player.ts.
 */

export interface PaintSound {
  id: string; name: string;
  /** The name of the file it came from, whose ending says what it is. */
  file: string;
  /** The frame it starts on, from 1, and how many seconds into itself. */
  at: number; from: number;
  volume: number; muted?: boolean;
  /** False: no lines on its beats. */
  beats?: boolean;
  /** What is said in it, a phrase at a time: seconds from, to, and the words. None when nobody has listened yet. */
  said?: [from: number, to: number, words: string][] | null;
}
/** A sound as it was heard: its loudness as heights (0 to 100, `rate` a second), and the seconds its beats fall on. */
export interface Heard { seconds: number; rate: number; heights: number[]; beats: number[]; bars: number[]; voice: boolean }

export const MAX_SOUNDS = 8;
export const MAX_SOUND_BYTES = 50 * 1024 * 1024;
export const SOUND_FILES = 'audio/*,.wav,.mp3,.m4a,.aac,.flac,.ogg,.opus,.aif,.aiff';

/** The seconds into the animation a sound starts at. */
export const startOf = (s: PaintSound, fps: number) => (s.at - 1) / fps;
/** How many frames a sound goes on for, from the one it starts on. */
export const framesOf = (s: PaintSound, seconds: number, fps: number) => Math.max(1, Math.ceil((seconds - s.from) * fps - 0.02));
/** The last frame a sound is heard on. */
export const lastOf = (s: PaintSound, seconds: number, fps: number) => s.at + framesOf(s, seconds, fps) - 1;

/** `s` moved by `by` frames. Pulled past the first frame, it starts that far into itself instead of being late. */
export function moveSound(s: PaintSound, by: number, seconds: number, fps: number): PaintSound {
  // Where its own beginning is, in frames from the first: before it when some is cut off.
  const zero = s.at - 1 - s.from * fps + by;
  if (zero >= 0) return { ...s, at: Math.round(zero) + 1, from: 0 };
  return { ...s, at: 1, from: Math.min(-zero / fps, Math.max(0, seconds - 1 / fps)) };
}

/** The frames its beats fall on, of the animation's `length`; `strong` is the first of a bar. */
export function beatFrames(s: PaintSound, heard: Pick<Heard, 'beats' | 'bars'>, fps: number, length: number): { frame: number; strong: boolean }[] {
  const strong = new Set(heard.bars);
  const out = new Map<number, boolean>();
  for (const b of heard.beats) {
    if (b < s.from - 0.5 / fps) continue;
    const frame = Math.round((b - s.from) * fps) + s.at;
    if (frame >= 1 && frame <= length) out.set(frame, out.get(frame) || strong.has(b));
  }
  return [...out].map(([frame, bar]) => ({ frame, strong: bar })).sort((a, b) => a.frame - b.frame);
}

/** The heights to draw for each of `count` slices of the sound from where it starts, `per` slices a frame. */
export function heightsOf(s: PaintSound, heard: Heard, fps: number, count: number, per: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    const a = Math.floor((s.from + i / per / fps) * heard.rate), b = Math.max(a + 1, Math.floor((s.from + (i + 1) / per / fps) * heard.rate));
    let most = 0;
    for (let j = a; j < b && j < heard.heights.length; j++) most = Math.max(most, heard.heights[j]!);
    return most;
  });
}

/** What of a sound is heard from `t` seconds into the animation: how long until it starts, and how far into it. */
export function heardFrom(s: PaintSound, seconds: number, fps: number, t: number): { wait: number; into: number } | null {
  const late = t - startOf(s, fps);
  const into = s.from + Math.max(0, late);
  return into < seconds ? { wait: Math.max(0, -late), into } : null;
}

export const saidOf = (s: PaintSound) => (s.said ?? []).map(([from, to, text]) => ({ from, to, text }));
/** `sounds` with what `known` says is said in each. */
export const withSaid = (sounds: readonly PaintSound[], known: readonly PaintSound[]): PaintSound[] =>
  sounds.map((s) => { const k = known.find((x) => x.id === s.id); return k && k.said !== s.said ? { ...s, said: k.said } : s; });

export function freshSoundId(sounds: readonly PaintSound[]): string {
  let n = 1;
  while (sounds.some((s) => s.id === `a${n}`)) n++;
  return `a${n}`;
}
/** A name for its row: the file's, without its ending. */
export const soundName = (file: string) => file.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim().slice(0, 80) || 'Sound';
