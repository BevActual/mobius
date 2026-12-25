import { barBeats, parseSong, type Song, type TrackColour } from './song-format';
import { EXAMPLES } from '../../common/library/examples';
import { applyTemplate, TEMPLATES } from './studio-templates';

/**
 * Music's first page (docs/design/looks 96-music, 1-start): grooves to start from, each drawn as rings that go round
 * as it plays, and other ways in (a hummed tune, the keys, a sound).
 */
export interface Groove {
  id: string;
  name: string;
  line: string;
  song: () => Promise<Song | null>;
  /** The beats of it that are heard and drawn, for a song with a slow beginning. */
  part?: { from: number; bars: number };
}

function fromTemplate(id: string): Song | null {
  const made = parseSong('');
  return 'song' in made && applyTemplate(made.song, id) ? made.song : null;
}
const ORDER = ['french-house', 'beat', 'band', 'dance', 'ambient'];
export const GROOVES: readonly Groove[] = [
  ...ORDER.map((id) => { const t = TEMPLATES.find((x) => x.id === id)!; return { id, name: t.name, line: t.short, song: () => Promise.resolve(fromTemplate(id)) }; }),
  // The example song, from where the whole orchestra plays.
  { id: 'film', name: 'Film score', line: 'Recorded strings, brass and drums', part: { from: 64, bars: 8 },
    song: async () => { const read = parseSong(await EXAMPLES.studio.content()); return 'song' in read ? read.song : null; } },
];

/** What of a song goes round: its part, or its first eight bars. */
export function roundOf(song: Song, part?: Groove['part']): { from: number; to: number } {
  const bar = barBeats(song), from = part?.from ?? 0;
  return { from, to: Math.min(song.bars * bar, from + (part?.bars ?? 8) * bar) };
}

/** One track as a ring: where round it each sound starts and how long it lasts, both 0 to 1. */
export interface Ring { color: TrackColour; at: { from: number; to: number }[] }
/** The most rings a groove is drawn with, outermost first. */
const RINGS = 7;
/** A song's four bars from `from` as rings, a track each: a sound every sixteenth at most. */
export function ringsOf(song: Song, from = 0): Ring[] {
  const beats = 4 * barBeats(song);
  return song.tracks.slice(0, RINGS).map((t) => {
    const heard = new Map<number, number>();
    for (const c of t.clips) {
      const round = c.loop ? c.loop.end - c.loop.start : 0;
      const offset = c.offset ?? 0;
      for (const n of c.notes) {
        if (c.loop && (n.start < c.loop.start || n.start >= c.loop.end)) continue;
        // A looped clip's notes come again each time round until it ends.
        for (let start = c.start + n.start - offset; start < Math.min(c.start + c.length, from + beats); start += round) {
          if (start >= Math.max(c.start, from) - 1e-6) {
            const place = Math.round((start - from) * 4) / 4;
            heard.set(place, Math.max(heard.get(place) ?? 0, Math.min(n.length, c.start + c.length - start)));
          }
          if (!(round > 0)) break;
        }
      }
    }
    const starts = [...heard.keys()].sort((a, b) => a - b);
    return { color: t.color, at: starts.map((s, i) => ({ from: s / beats, to: Math.min(starts[i + 1] ?? beats, s + Math.max(0.2, heard.get(s)!)) / beats })) };
  });
}

/** What the next song to open is made for, set as it is made on the first page. */
export type Way = { kind: 'song' } | { kind: 'hum' } | { kind: 'keys' } | { kind: 'sound'; file: File };
let way: Way | null = null;
export const setWay = (next: Way) => { way = next; };
/** Asked once by the song as it opens. */
export function takeWay(): Way | null {
  const now = way;
  way = null;
  return now;
}
