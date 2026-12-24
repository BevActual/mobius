import { barBeats, trackNotes, type AutoPoint, type Song, type SongNote, type Track } from './song-format';
import { autoChoices } from './studio-auto';
import { sectionName, sectionsOf } from './studio-sections';
import { soundChanges } from './studio-view';
import { gainToDb } from './StudioMixer';

/**
 * What differs between two versions of a song, in words and in place (docs/design/looks 96-music, 5-ask): each changed
 * track's stretches in Arrange with a few words on them, and what changed in the song as a whole.
 */

export interface Stretch { from: number; to: number }
export interface TrackChange { id: string; words: string; stretches: Stretch[] }

const EPS = 1e-6;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Changes further apart than this many bars are marked as two. */
const APART = 4;

/** Changed moments as stretches on whole beats, near ones joined. */
export function stretchesOf(spans: readonly Stretch[], perBar: number, end: number): Stretch[] {
  const out: Stretch[] = [];
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const from = Math.max(0, Math.floor(s.from + EPS)), to = Math.min(end, Math.max(from + 1, Math.ceil(s.to - EPS)));
    if (from >= end) continue;
    const last = out[out.length - 1];
    if (last && from - last.to < APART * perBar) last.to = Math.max(last.to, to); else out.push({ from, to });
  }
  return out;
}

const noteKey = (n: SongNote) => JSON.stringify([n.pitch, n.start, n.length, n.velocity, n.chance ?? 1]);

/** The notes only the first list has. */
function without(a: readonly SongNote[], b: readonly SongNote[]): SongNote[] {
  const have = new Map<string, number>();
  for (const n of b) have.set(noteKey(n), (have.get(noteKey(n)) ?? 0) + 1);
  return a.filter((n) => { const k = noteKey(n), left = have.get(k) ?? 0; if (left) have.set(k, left - 1); return !left; });
}

/** How long a stretch is, in words: "half a bar", "2 bars", "1 beat". */
export function howLong(beats: number, perBar: number): string {
  if (Math.abs(beats - perBar / 2) < EPS) return 'half a bar';
  if (beats >= perBar - EPS) { const bars = Math.round((beats / perBar) * 2) / 2; return bars === 1 ? 'a bar' : `${bars} bars`; }
  const n = Math.max(1, Math.round(beats));
  return n === 1 ? 'a beat' : `${n} beats`;
}

/** What happened to a track's notes. */
function noteWords(gone: SongNote[], come: SongNote[], now: readonly SongNote[], perBar: number): string {
  const sounds = (at: Stretch) => now.some((n) => n.start < at.to - EPS && n.start + n.length > at.from + EPS);
  if (!come.length) {
    const from = Math.min(...gone.map((n) => n.start)), to = Math.max(...gone.map((n) => n.start + n.length));
    const next = Math.min(...now.filter((n) => n.start >= from).map((n) => n.start), Infinity);
    const quiet = { from, to: next === Infinity ? to : Math.max(next, from) };
    return quiet.to > quiet.from + 0.49 && !sounds(quiet) ? `Silent for ${howLong(quiet.to - quiet.from, perBar)}` : `${gone.length} ${gone.length === 1 ? 'note' : 'notes'} fewer`;
  }
  if (!gone.length) return `${come.length} more ${come.length === 1 ? 'note' : 'notes'}`;
  if (gone.length === come.length) {
    const pairs = gone.map((g, i) => [g, come[i]!] as const);
    const same = (k: 'pitch' | 'start' | 'length' | 'velocity') => pairs.every(([a, b]) => Math.abs(a[k] - b[k]) < EPS);
    if (same('pitch') && same('start') && same('length') && !same('velocity')) {
      const by = pairs.reduce((s, [a, b]) => s + b.velocity - a.velocity, 0);
      return Math.abs(by) < 0.02 * pairs.length ? 'Played differently' : by > 0 ? 'Played harder' : 'Played softer';
    }
    if (same('start') && same('length')) {
      const by = pairs[0]![1].pitch - pairs[0]![0].pitch;
      if (by && pairs.every(([a, b]) => b.pitch - a.pitch === by)) {
        const n = Math.abs(by), way = by > 0 ? 'higher' : 'lower';
        return n === 12 ? `An octave ${way}` : n % 12 === 0 ? `${n / 12} octaves ${way}` : `${n} ${n === 1 ? 'semitone' : 'semitones'} ${way}`;
      }
    }
    if (same('pitch') && same('start')) {
      const by = pairs.reduce((s, [a, b]) => s + b.length - a.length, 0);
      return by > 0 ? 'Longer notes' : 'Shorter notes';
    }
    if (same('pitch') && same('length')) return 'Different timing';
  }
  return 'Different notes';
}

/** Where a line's points differ: from the last point the two share before it to the first they share after. */
function lineSpan(a: readonly AutoPoint[], b: readonly AutoPoint[], end: number): Stretch | null {
  const key = (p: AutoPoint | undefined) => p && JSON.stringify([p.beat, p.value, p.curve ?? 0]);
  let i = 0;
  while (i < a.length && i < b.length && key(a[i]) === key(b[i])) i++;
  if (i === a.length && i === b.length) return null;
  let j = 0;
  while (j < a.length - i && j < b.length - i && key(a[a.length - 1 - j]) === key(b[b.length - 1 - j])) j++;
  const changed = [...a.slice(i, a.length - j), ...b.slice(i, b.length - j)].map((p) => p.beat);
  return { from: i ? a[i - 1]!.beat : Math.min(...changed), to: j ? a[a.length - j]!.beat : Math.min(end, Math.max(...changed)) };
}

/** What changed on one track, in place and in words; `was` undefined for a track that is new. */
export function trackChange(was: Track | undefined, now: Track, perBar: number, end: number): TrackChange {
  const all = (t: Track): Stretch[] => stretchesOf(t.clips.map((c) => ({ from: c.start, to: c.start + c.length })), perBar, end);
  if (!was) return { id: now.id, words: now.clips.length ? 'New part' : 'New track', stretches: all(now) };
  const words: string[] = [], spans: Stretch[] = [];
  let whole = false;
  const a = trackNotes(was, true), b = trackNotes(now, true);
  const gone = without(a, b), come = without(b, a);
  if (gone.length || come.length) {
    words.push(noteWords(gone, come, b, perBar));
    spans.push(...[...gone, ...come].map((n) => ({ from: n.start, to: n.start + n.length })));
    // Silence is marked to where the track comes back in, not only to the end of its last note.
    if (!come.length) { const from = Math.min(...gone.map((n) => n.start)), next = b.find((n) => n.start >= from); if (next && words[0]!.startsWith('Silent')) spans.push({ from, to: next.start }); }
  }
  // A recording's clips are its part: the ones that differ are marked whole.
  const sound = (t: Track) => new Map(t.clips.filter((c) => c.audio).map((c) => [c.id, c]));
  const x = sound(was), y = sound(now);
  const moved = [...new Set([...x.keys(), ...y.keys()])].filter((id) => JSON.stringify(x.get(id)) !== JSON.stringify(y.get(id)));
  if (moved.length) {
    const added = moved.filter((id) => !x.has(id)).length, removed = moved.filter((id) => !y.has(id)).length;
    words.push(added === moved.length ? 'New sound here' : removed === moved.length ? 'Taken out here' : 'Moved or changed');
    for (const id of moved) for (const c of [x.get(id), y.get(id)]) if (c) spans.push({ from: c.start, to: c.start + c.length });
  }
  const labels = new Map([...autoChoices(was), ...autoChoices(now)].map((c) => [c.name, c.label]));
  for (const name of new Set([...Object.keys(was.auto ?? {}), ...Object.keys(now.auto ?? {})])) {
    const p = was.auto?.[name] ?? [], q = now.auto?.[name] ?? [], span = lineSpan(p, q, end);
    if (!span) continue;
    spans.push(span);
    words.push(`${labels.get(name) ?? 'A setting'} ${!p.length ? 'moves now' : !q.length ? 'stays still' : 'moves differently'}`);
  }
  if (was.volume !== now.volume) {
    const by = Math.round((gainToDb(now.volume) - gainToDb(was.volume)) * 10) / 10;
    words.push(now.volume <= 0.001 ? 'Turned all the way down' : was.volume <= 0.001 ? 'Turned up' : by === 0 ? 'Volume' : `${Math.abs(by)} dB ${by > 0 ? 'louder' : 'quieter'}`);
    whole = true;
  }
  const rest = soundChanges(was, now).filter((c) => c.key !== 'volume');
  if (rest.length) { words.push(...rest.map((c) => capital(c.text))); whole = true; }
  if (was.instrument !== now.instrument) { words.push('Another instrument'); whole = true; }
  if (JSON.stringify(was.slots ?? null) !== JSON.stringify(now.slots ?? null)) words.push('Its Session clips');
  if (!words.length) { words.push(was.name !== now.name ? 'Renamed' : 'Changed'); whole = was.name === now.name; }
  // A change to how it sounds is heard wherever it plays; a change in one place is marked there.
  const stretches = spans.length ? stretchesOf(spans, perBar, end) : whole ? all(now) : [];
  return { id: now.id, words: words.length > 2 ? `${words[0]}, and ${words.length - 1} more` : words.join(', '), stretches };
}

/** What changed that is on no one track: tempo, key, length, sections, tracks taken out, Main and the returns. */
export function songChanges(was: Song, now: Song): string[] {
  const out: string[] = [];
  const differ = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  if (was.tempo !== now.tempo) out.push(`tempo ${was.tempo} → ${now.tempo}`);
  if (was.key !== now.key) out.push(`key ${was.key} → ${now.key}`);
  if (was.bars !== now.bars) { const n = Math.abs(now.bars - was.bars); out.push(`${n} ${n === 1 ? 'bar' : 'bars'} ${now.bars > was.bars ? 'longer' : 'shorter'}`); }
  const left = was.tracks.filter((t) => !now.tracks.some((k) => k.id === t.id)).map((t) => t.name);
  if (left.length) out.push(`took out ${left.join(', ')}`);
  if (differ(was.locators, now.locators)) out.push('the sections');
  if (differ(was.main, now.main)) out.push('Main’s sound');
  if (differ(was.returns, now.returns)) out.push('the returns');
  return out;
}

/** The stretches a change is about: the ones in one place, or, when it is all over the song, all of them. */
export function mainStretches(changes: readonly TrackChange[], end: number): Stretch[] {
  const all = changes.flatMap((c) => c.stretches), near = all.filter((s) => s.to - s.from <= end / 2);
  return near.length ? near : all;
}

/** Where to listen to a change from: the bar before it starts, and that place in words. */
export function listenFrom(song: Song, changes: readonly TrackChange[]): { beat: number; words: string } {
  const perBar = barBeats(song);
  const first = Math.min(...mainStretches(changes, song.bars * perBar).map((s) => s.from), Infinity);
  const bar = first === Infinity ? 0 : Math.floor(first / perBar + EPS) - 1;
  if (bar <= 0) return { beat: 0, words: 'From the start' };
  const list = sectionsOf(song), i = list.findIndex((s) => Math.abs(s.to - (bar + 1) * perBar) < EPS);
  return { beat: bar * perBar, words: i >= 0 && list[i]!.name ? `From the last bar of ${sectionName(list, i)}` : `From bar ${bar + 1}` };
}

/** The song as it was, muted and soloed as it is now, so the two are heard the same way. */
export function asHeardNow(was: Song, now: Song): Song {
  return { ...was, tracks: was.tracks.map((t) => { const n = now.tracks.find((k) => k.id === t.id); return n ? { ...t, muted: n.muted, solo: n.solo } : t; }) };
}
