import type { SongNote } from './song-format';

/**
 * Editing several clips at once, as Live 12's Multi-Clip Editing (manual 10.8): the notes editor shows the notes of up
 * to eight tracks together, each in its own colour, and edits one of them at a time. Clicking another track's note or
 * its bar makes that track the one edited, the one before staying in view. Focus (N) greys the others' notes, as Live's
 * Focus Mode does.
 */

/** The most tracks the notes editor shows at once, as Live's eight clips. */
export const MAX_SHOWN = 8;

/** The tracks shown beside the one edited, with `id` added or taken away; at most eight in all. */
export function toggleShown(shown: readonly string[], id: string, editing: string | null): string[] {
  if (id === editing) return [...shown];
  if (shown.includes(id)) return shown.filter((x) => x !== id);
  const others = shown.filter((x) => x !== editing);
  return others.length >= MAX_SHOWN - 1 ? [...shown] : [...shown, id];
}

/** The tracks shown once `next` is the one edited: the track edited before stays in view in its place. */
export function focusOn(shown: readonly string[], editing: string | null, next: string): string[] {
  const out = shown.map((x) => (x === next && editing ? editing : x)).filter((x) => x !== next);
  return [...new Set(out)];
}

/**
 * A Session clip's notes as they sound across `span` beats: going round its own `length` until the longest clip shown
 * comes round with it (Live shows as many passes as it takes to line up). Notes past the span are left out.
 */
export function loopedNotes(notes: readonly SongNote[], length: number, span: number): SongNote[] {
  if (!(length > 0) || !(span > 0)) return [];
  const out: SongNote[] = [];
  for (let at = 0; at < span - 1e-9; at += length) {
    for (const n of notes) {
      if (n.start >= length - 1e-9) continue;
      const start = at + n.start;
      if (start < span - 1e-9) out.push({ ...n, start, length: Math.min(n.length, span - start) });
    }
  }
  return out;
}
