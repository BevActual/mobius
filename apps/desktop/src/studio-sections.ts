import { autoValueAt, barBeats, MAX_LOCATORS, type AutoPoint, type Song } from './song-format';
import { copyTime, deleteTime, insertSilence, pasteTime } from './studio-time';

/**
 * A song's sections (Intro, Break, Drop): each runs from one of its named places (its locators, in the file) to the
 * next. Moving one moves everything in it, on every track with its automation, and is one Undo.
 */
export interface Section {
  from: number;
  to: number;
  /** What the person called it; empty when they have not. */
  name: string;
  /** Whether a place in the song starts it: what comes before the first one has none. */
  marked: boolean;
}

const EPS = 1e-6;
/** Bars an empty section has when it is added. */
export const NEW_BARS = 8;

/** The song's sections in order; the whole song as one when none has been marked. */
export function sectionsOf(song: Song): Section[] {
  const end = song.bars * barBeats(song);
  const marks = (song.locators ?? []).filter((l) => l.beat < end - EPS);
  const out: Section[] = marks.map((l, i) => ({ from: l.beat, to: marks[i + 1]?.beat ?? end, name: l.name, marked: true }));
  if (!marks.length || marks[0]!.beat > EPS) out.unshift({ from: 0, to: marks[0]?.beat ?? end, name: '', marked: false });
  return out;
}

/** What a section is called on screen. */
export const sectionName = (list: readonly Section[], i: number): string => list[i]?.name || (list.length === 1 ? 'Whole song' : `Part ${i + 1}`);

/** How long a section is, in words: "4 bars", or "3.5 bars" when it does not end on one. */
export function sectionLength(s: Section, perBar: number): string {
  const bars = Math.round(((s.to - s.from) / perBar) * 100) / 100;
  return `${bars} bar${bars === 1 ? '' : 's'}`;
}

/** A name for a copy: "Drop" gives "Drop 2", then "Drop 3". */
export function copyName(song: Song, name: string): string {
  if (!name) return '';
  const base = name.replace(/ \d+$/, ''), taken = new Set((song.locators ?? []).map((l) => l.name));
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`.slice(0, 40);
}

const lines = (song: Song): AutoPoint[][] => [...song.tracks.map((t) => t.auto), song.main?.auto].flatMap((a) => Object.values(a ?? {}));
/** Holds every line where it is at `at`, so time cut there leaves what is left of it sounding as it did. */
function pin(song: Song, at: number): void {
  if (at <= EPS) return;
  for (const line of lines(song)) {
    if (!line.length || line.some((p) => Math.abs(p.beat - at) < EPS) || at > line[line.length - 1]!.beat || at < line[0]!.beat) continue;
    const value = autoValueAt(line, at, 0);
    line.push({ beat: at - 0.001, value }, { beat: at, value });
    line.sort((a, b) => a.beat - b.beat);
  }
}
/** Marks the start of the song, so what comes before its first section can be moved like the rest. */
function markStart(song: Song): void {
  if (song.locators?.some((l) => l.beat < EPS)) return;
  song.locators = [{ beat: 0, name: '' }, ...(song.locators ?? [])];
}
function mark(song: Song, beat: number, name: string): void {
  const locs = (song.locators ?? []).filter((l) => Math.abs(l.beat - beat) >= EPS);
  song.locators = [...locs, { beat, name }].sort((a, b) => a.beat - b.beat).slice(0, MAX_LOCATORS);
}

/** Moves section `i` to stand before section `before` (their count for the end). False when that changes nothing. */
export function moveSection(song: Song, i: number, before: number): boolean {
  const list = sectionsOf(song), s = list[i];
  if (!s || before === i || before === i + 1 || before < 0 || before > list.length) return false;
  markStart(song);
  const goal = list[before]?.from ?? list[list.length - 1]!.to;
  for (const at of [s.from, s.to, goal]) pin(song, at);
  const piece = copyTime(song, s.from, s.to);
  // In at its new place first, so the song never runs short of its one bar.
  if (!piece || !pasteTime(song, piece, goal)) return false;
  const was = goal <= s.from + EPS ? s.from + piece.beats : s.from;
  mark(song, goal, s.name);
  deleteTime(song, was, was + piece.beats);
  return true;
}

/** Plays section `i` again right after itself, under a name of its own. */
export function copySection(song: Song, i: number, at?: number): boolean {
  const list = sectionsOf(song), s = list[i];
  if (!s || (song.locators?.length ?? 0) >= MAX_LOCATORS) return false;
  markStart(song);
  const to = at ?? s.to;
  for (const b of [s.from, s.to, to]) pin(song, b);
  const piece = copyTime(song, s.from, s.to);
  if (!piece || !pasteTime(song, piece, to)) return false;
  mark(song, to, copyName(song, s.name));
  return true;
}

/** Takes section `i` out with everything in it. The last one left stays. */
export function deleteSection(song: Song, i: number): boolean {
  const list = sectionsOf(song), s = list[i];
  if (!s || list.length < 2) return false;
  for (const at of [s.from, s.to]) pin(song, at);
  return deleteTime(song, s.from, s.to);
}

/** Empty bars at the song's end, as a section. */
export function addSection(song: Song, bars = NEW_BARS): boolean {
  if ((song.locators?.length ?? 0) >= MAX_LOCATORS) return false;
  const end = song.bars * barBeats(song);
  if (!song.locators?.length) markStart(song);
  if (!insertSilence(song, end, bars * barBeats(song))) return false;
  mark(song, end, '');
  return true;
}

/** The loudest beat of a song, in LUFS. */
export const loudest = (loudness: readonly (number | null)[]): number => Math.max(-60, ...loudness.map((l) => l ?? -90));

/**
 * How high the song's loudness stands at each beat, 0 to 1, for drawing: 1 the loudest beat, 0 what is 16 dB under it or
 * silent. Each is evened out with the beats beside it, so it reads as the song's shape and not each kick. `top`: the
 * loudest beat to measure from, where two versions of a song are drawn against each other.
 */
export function heights(loudness: readonly (number | null)[], top = loudest(loudness)): number[] {
  const DEEP = 16;
  const each = loudness.map((l) => (l === null ? 0 : Math.max(0, Math.min(1, 1 + (l - top) / DEEP))));
  const SHARE = [1, 2, 3, 2, 1];
  return each.map((_, i) => {
    let sum = 0, all = 0;
    SHARE.forEach((k, j) => { const v = each[i + j - 2]; if (v !== undefined) { sum += v * k; all += k; } });
    return Math.round((sum / all) * 1000) / 1000;
  });
}
