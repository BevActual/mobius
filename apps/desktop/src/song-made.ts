import type { MadeSong, SongStem } from '@mobius/shared';
import { barBeats, freshTrackId, MAX_LOCATORS, type ArrangeClip, type Song, type SungSong, type TrackColour } from './song-format';

/**
 * A whole song Mobius made from words (docs/design/looks 97-make, 3-song-from-words), opened as a song: its voice, drums,
 * bass and the rest on tracks of their own, cut where its verses and choruses start, with the words kept beside them.
 */

const TRACKS: { stem: SongStem; name: string; color: TrackColour }[] = [
  { stem: 'vocals', name: 'Voice', color: 'pink' },
  { stem: 'drums', name: 'Drums', color: 'coral' },
  { stem: 'bass', name: 'Bass', color: 'violet' },
  { stem: 'other', name: 'Guitar, keys', color: 'amber' },
];

/** Whether a song has nothing in it yet, so a made one gives it its tempo, key and time. */
export const isEmpty = (s: Pick<Song, 'tracks'>): boolean => s.tracks.every((t) => [...t.clips, ...(t.slots ?? [])].every((c) => !c || (c.notes.length === 0 && !c.audio)));

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Puts a made song into `s`: from the start of an empty one, else from the bar at `at`. Answers its new tracks. */
export function putSong(s: Song, made: MadeSong, at: number): string[] {
  const empty = isEmpty(s);
  if (empty) {
    s.tempo = Math.max(20, Math.min(300, made.tempo));
    if (made.key) s.key = made.key;
    if (made.signature[0] === 4 && made.signature[1] === 4) delete s.signature; else s.signature = made.signature;
    s.tracks = [];
    delete s.locators;
  }
  const perBar = barBeats(s), perSecond = s.tempo / 60;
  // Its own beat one falls on one of the song's bars; what comes before it is kept.
  const pickup = (made.downbeat * perSecond) % perBar;
  const bar = empty ? 0 : Math.ceil(at / perBar - 1e-9) * perBar;
  const start = round(pickup > 0.1 && perBar - pickup > 0.1 ? bar + perBar - pickup : bar);
  const end = start + made.seconds * perSecond;
  // Each part starts on the bar nearest to where it was heard.
  const parts: SungSong['parts'] = [];
  const beats: number[] = [];
  for (const p of made.sections.length ? made.sections : [{ name: 'Song', words: '', from: 0 }]) {
    const beat = parts.length === 0 ? start : Math.round((start + p.from * perSecond) / perBar) * perBar;
    if (parts.length > 0 && (beat <= beats[beats.length - 1]! || beat >= end - 1)) {
      // Too short to stand by itself: its words stay with the part before it.
      const last = parts[parts.length - 1]!;
      if (p.words) last.words = last.words ? `${last.words}\n${p.words}` : p.words;
      continue;
    }
    beats.push(beat);
    parts.push({ name: p.name, words: p.words, from: round((beat - start) / perSecond) });
  }
  const clipsOf = (file: string, voice: boolean): ArrangeClip[] => parts.flatMap((p, i): ArrangeClip[] => {
    // Nobody sings before the first words.
    if (voice && i === 0 && p.name === 'Intro' && !p.words && parts.length > 1) return [];
    const from = beats[i]!, to = beats[i + 1] ?? end;
    const offset = round((from - start) / perSecond);
    return [{ id: `c${i + 1}`, start: from, length: round(to - from), name: ((voice && p.words.split('\n')[0]) || p.name).slice(0, 60), notes: [], audio: { file, ...(offset > 0 ? { offset } : {}) } }];
  });
  const ids: string[] = [];
  const add = (name: string, color: TrackColour, clips: ArrangeClip[]) => {
    const id = freshTrackId(s);
    s.tracks.push({ id, name, kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color, clips });
    ids.push(id);
  };
  if (made.stems.length > 0) for (const t of TRACKS) {
    const stem = made.stems.find((x) => x.stem === t.stem);
    if (stem) add(t.name, t.color, clipsOf(stem.file, t.stem === 'vocals'));
  } else add('Song', 'pink', clipsOf(made.file, false));
  s.bars = Math.min(512, Math.max(empty ? 1 : s.bars, Math.ceil(end / perBar - 1e-9)));
  // In a song with parts of its own, theirs stay.
  if (made.sections.length && !s.locators?.some((l) => l.beat >= start && l.beat < end)) {
    s.locators = [...(s.locators ?? []), ...parts.map((p, i) => ({ beat: i === 0 && empty ? 0 : Math.round(beats[i]! * 4) / 4, name: p.name }))].sort((a, b) => a.beat - b.beat).slice(0, MAX_LOCATORS);
  }
  s.sung = { file: made.file, start, seconds: made.seconds, prompt: made.prompt, parts, stems: Object.fromEntries(made.stems.map((x) => [x.stem, x.file])) };
  return ids;
}

/** Where part `i` of the words is, in seconds of the song's sound. */
export const partSpanOf = (sung: SungSong, i: number): { from: number; to: number } => ({ from: sung.parts[i]!.from, to: sung.parts[i + 1]?.from ?? sung.seconds });

/** The part the playhead is in, or -1. */
export function partAt(sung: SungSong, tempo: number, beat: number): number {
  const at = ((beat - sung.start) * 60) / tempo;
  if (at < -1e-6 || at >= sung.seconds) return -1;
  return sung.parts.reduce((now, p, i) => (p.from <= at + 1e-6 ? i : now), -1);
}

/** All the words, each part's name in brackets over its lines, as they are sung from. */
export const wordsOf = (parts: SungSong['parts']): string => parts.map((p) => (p.words ? `[${p.name}]\n${p.words}` : `[${p.name}]`)).join('\n\n');

/** The song playing a part sung again: every clip of the old sound, wherever it has gone, plays the new one. */
export function putSungAgain(s: Song, done: { file: string; stems: readonly { stem: SongStem; file: string }[] }, part: number, words: string): string[] {
  const sung = s.sung;
  if (!sung) return [];
  const now = new Map([[sung.file, done.file]]);
  for (const { stem, file } of done.stems) { const was = sung.stems[stem]; if (was) now.set(was, file); }
  const changed: string[] = [];
  for (const t of s.tracks) {
    let mine = false;
    for (const c of [...t.clips, ...(t.slots ?? [])]) {
      const to = c?.audio && now.get(c.audio.file);
      if (!to) continue;
      c!.audio = { ...c!.audio!, file: to };
      mine = true;
    }
    if (mine) changed.push(t.id);
  }
  const was = sung.parts[part]?.words.split('\n')[0]?.slice(0, 60);
  const voice = done.stems.find((x) => x.stem === 'vocals')?.file;
  const first = words.split('\n')[0]?.slice(0, 60);
  if (was && first && voice) for (const t of s.tracks) for (const c of t.clips) if (c.audio?.file === voice && c.name === was) {
    // Only the clip of this part: another verse may start with the same line.
    const from = c.audio.offset ?? 0;
    if (Math.abs(from - sung.parts[part]!.from) < 0.05) c.name = first;
  }
  s.sung = { ...sung, file: done.file, stems: { ...sung.stems, ...Object.fromEntries(done.stems.map((x) => [x.stem, x.file])) }, parts: sung.parts.map((p, i) => (i === part ? { ...p, words } : p)) };
  return changed;
}

/** "It came out in G major at 84 bpm, on four tracks, so you can mute the drums or play your own bass." */
export function madeWords(made: MadeSong): string {
  const how = [made.key ? `in ${made.key}` : '', `at ${Math.round(made.tempo)} bpm`].filter(Boolean).join(' ');
  const count = ['', 'one', 'two', 'three', 'four'][made.stems.length];
  return `It came out ${how}.${made.stems.length > 1 ? ` It is split into ${count} tracks, so you can mute the drums or play your own bass.` : ''}`;
}

export const costWords = (n: number): string => `$${n.toFixed(2)}`;
export const byWords = (made: Pick<MadeSong, 'by' | 'with' | 'cost'>): string => (made.with === 'device' ? 'Made on this computer, free' : `Made by ${made.by}${made.cost !== null ? `, ${costWords(made.cost)}` : ''}`);
