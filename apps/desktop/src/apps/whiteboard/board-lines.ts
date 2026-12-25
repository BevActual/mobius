import { boardBounds, freshItemId, type Board, type BoardColor, type Rect } from './board-format';

/**
 * Words pasted on a board as notes: a list becomes a note for each line, a list with headings a section for each, and
 * cells copied from a sheet a section for each column. Kept apart from the screen so it can be tested.
 */
export interface NoteGroup { title: string | null; notes: string[] }

/** The most notes one paste makes; the rest of a longer list is left out, and the board says so. */
export const MOST_NOTES = 200;
const BULLET = /^\s*(?:[-*+•◦▪‣–]\s+(?:\[[ xX]\]\s+)?|\[[ xX]\]\s+|[☐☑✓✔]\s*|\d{1,3}[.)]\s+)/;

/** The groups of notes in pasted words: under their headings, or in one group with no name. Empty when there are none. */
export function notesIn(text: string): NoteGroup[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const full = lines.filter((l) => l.trim());
  if (!full.length) return [];
  // Cells from a sheet: every row has the same tabs. The first row names the columns.
  const cells = full.map((l) => l.split('\t'));
  const wide = cells[0]!.length;
  if (wide > 1 && full.length > 1 && cells.every((r) => r.length === wide)) {
    return cells[0]!.map((name, c) => ({ title: name.trim() || `Column ${c + 1}`, notes: cells.slice(1).map((r) => r[c]!.trim()).filter(Boolean) })).filter((g) => g.notes.length);
  }
  const groups: NoteGroup[] = [{ title: null, notes: [] }];
  full.forEach((line, i) => {
    const heading = /^\s*#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    // "Went well:" with a list under it is a heading too.
    const named = heading ? heading[1]! : !BULLET.test(line) && /:\s*$/.test(line) && line.trim().length <= 60 && full[i + 1] !== undefined && !/:\s*$/.test(full[i + 1]!) ? line.trim().replace(/:\s*$/, '') : null;
    if (named !== null) { groups.push({ title: named.replace(/[*_]{1,2}/g, '').slice(0, 200), notes: [] }); return; }
    const group = groups[groups.length - 1]!, note = line.replace(BULLET, '').trim().slice(0, 4000);
    if (note) group.notes.push(note);
  });
  return groups.filter((g) => g.notes.length);
}

const NOTE = 160, GAP = 20, PAD = 28;
const COLORS: readonly BoardColor[] = ['yellow', 'blue', 'green', 'pink', 'purple', 'orange'];

/**
 * Puts the groups on the board around `at`, or beside everything where that place is taken, and gives the notes' ids in
 * order and where it all is. Loose notes stand in a grid; named groups are sections side by side, a color each.
 */
export function addNotes(board: Board, groups: readonly NoteGroup[], at: { x: number; y: number }, paint: BoardColor): { ids: string[]; box: Rect; left: number } {
  let room = MOST_NOTES;
  const total = groups.reduce((n, g) => n + g.notes.length, 0);
  const named = groups.some((g) => g.title !== null);
  const blocks = groups.map((g) => {
    const notes = g.notes.slice(0, room);
    room -= notes.length;
    // Wider than tall, so a long list still fits a screen; a section keeps to two or three across.
    const cols = Math.max(1, Math.min(notes.length, named ? (notes.length > 8 ? 3 : 2) : Math.ceil(Math.sqrt(notes.length * 1.8))));
    const rows = Math.ceil(notes.length / cols), pad = g.title === null ? 0 : PAD;
    return { title: g.title, notes, cols, pad, w: cols * NOTE + (cols - 1) * GAP + pad * 2, h: rows * NOTE + (rows - 1) * GAP + pad * 2 };
  }).filter((b) => b.notes.length);
  const w = blocks.reduce((n, b) => n + b.w, 0) + GAP * 2 * (blocks.length - 1), h = Math.max(...blocks.map((b) => b.h));
  const box = { x: Math.round(at.x - w / 2), y: Math.round(at.y - h / 2), w, h };
  const all = boardBounds(board);
  // Never on top of what is there: beside the board's right edge instead.
  if (all && all.x < box.x + w && all.x + all.w > box.x && all.y < box.y + h && all.y + all.h > box.y) { box.x = all.x + all.w + 80; box.y = all.y; }
  const ids: string[] = [], behind: Board['items'] = [];
  let x = box.x;
  blocks.forEach((b, i) => {
    const color = named ? COLORS[i % COLORS.length]! : paint === 'ink' ? 'yellow' : paint;
    if (b.title !== null) {
      const id = freshItemId({ version: 1, items: [...board.items, ...behind] }, 'section');
      behind.push({ id, type: 'section', x, y: box.y, w: b.w, h: Math.max(b.h, h), color, text: b.title });
    }
    b.notes.forEach((text, n) => {
      const id = freshItemId(board, 'sticky');
      board.items.push({ id, type: 'sticky', x: x + b.pad + (n % b.cols) * (NOTE + GAP), y: box.y + b.pad + Math.floor(n / b.cols) * (NOTE + GAP), w: NOTE, h: NOTE, color, text });
      ids.push(id);
    });
    x += b.w + GAP * 2;
  });
  board.items.unshift(...behind);
  return { ids, box, left: Math.max(0, total - ids.length) };
}
