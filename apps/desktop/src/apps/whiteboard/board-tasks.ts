import { boundsOf, type Board } from './board-format';

/** One chosen note's words, a line for each thing to do in it. */
export interface NoteWords { item: string; words: string }

const LISTED = /^\s*(?:[-*+•]|\d{1,3}[.)]|\[[ xX]?\]|[☐☑☒✓✔✅])\s*\S/u;

/**
 * What the chosen notes, shapes and texts say to do, in the order they are read: down the board, and across each row.
 * A note is one thing to do however its words are broken over lines; only one that holds a list is one for each line.
 */
export function wordsToDo(board: Board, chosen: ReadonlySet<string>): NoteWords[] {
  const notes = board.items.flatMap((x) => {
    const at = boundsOf(x);
    return chosen.has(x.id) && at && (x.type === 'sticky' || x.type === 'shape' || x.type === 'text') && x.text.trim() ? [{ item: x.id, text: x.text.trim(), at }] : [];
  }).sort((a, b) => a.at.y - b.at.y);
  // Notes put down by hand are never quite level: one whose top is above the middle of the row's first is in that row.
  const rows: (typeof notes)[] = [];
  for (const n of notes) {
    const row = rows.at(-1);
    if (row && n.at.y < row[0]!.at.y + row[0]!.at.h / 2) row.push(n); else rows.push([n]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.at.x - b.at.x)).map(({ item, text }) => {
    const lines = text.split('\n').filter((l) => l.trim());
    return { item, words: lines.length > 1 && lines.filter((l) => LISTED.test(l)).length < 2 ? lines.map((l) => l.trim()).join(' ') : lines.join('\n') };
  });
}
