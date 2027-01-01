import { svgUrl } from '../../common/library/app-covers';
import { parseSong, trackNotes } from './song-format';

/** The most tracks a card shows: more are too thin to tell apart. */
const MOST = 8;
/** A track's own colour would say nothing at this size; one that reads on a light and a dark card says "a song". */
const INK = '#c9478b';

/** A song as Arrange shows it: a row for each track with something in it, its notes by pitch and its sounds as blocks. */
export function songCover(text: string, [w, h]: readonly [number, number]): string | null {
  const read = parseSong(text);
  if ('error' in read) return null;
  const tracks = read.song.tracks.filter((t) => t.clips.length > 0).slice(0, MOST);
  const end = Math.max(0, ...tracks.flatMap((t) => t.clips.map((c) => c.start + c.length)));
  if (!end) return null;
  const edge = 32, gap = 10, tall = Math.min(110, (h - 2 * edge - gap * (tracks.length - 1)) / tracks.length);
  const top = (h - tall * tracks.length - gap * (tracks.length - 1)) / 2, x = (beat: number) => edge + (beat / end) * (w - 2 * edge);
  const r = (n: number) => Math.round(n * 10) / 10;
  const box = (from: number, to: number, y: number, high: number, round: number, seen: number) => `<rect x="${r(x(from))}" y="${r(y)}" width="${r(Math.max(2, x(to) - x(from) - 1))}" height="${r(high)}" rx="${round}" fill-opacity="${seen}"/>`;
  const rows = tracks.map((t, i) => {
    const y = top + i * (tall + gap), notes = trackNotes(t).filter((n) => n.start < end);
    const low = Math.min(...notes.map((n) => n.pitch)), high = Math.max(...notes.map((n) => n.pitch));
    const thick = Math.max(2.5, Math.min(8, (tall - 8) / (high - low + 1)));
    return [
      ...t.clips.map((c) => box(c.start, c.start + c.length, y, tall, 6, c.audio ? 0.5 : 0.16)),
      ...notes.map((n) => box(n.start, Math.min(end, n.start + n.length), high === low ? y + (tall - thick) / 2 : y + 4 + ((high - n.pitch) / (high - low)) * (tall - 8 - thick), thick, 1.5, 0.9)),
    ].join('');
  });
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="${INK}">${rows.join('')}</svg>`);
}
