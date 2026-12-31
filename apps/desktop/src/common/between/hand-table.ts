import { isNotesFailure } from '@mobius/shared';
import type { AppId } from '../../apps';

/** Rows and columns on their way to another app (docs/design/handing-over.md). */
export interface HandTable {
  /** Each cell as it is shown where it comes from: 48,000 and 12%. */
  rows: readonly (readonly string[])[];
  /** The same cells as a spreadsheet counts with them: 48000. Left out when they are the same. */
  plain?: readonly (readonly string[])[];
  /** The first row says what the columns are. */
  header: boolean;
  /** The columns of numbers, which sit on the right. */
  right: readonly boolean[];
}

const FIGURE = /^[-+(]?[$€£¥]?\s?\d[\d,.\s]*%?\)?$|^-?\d+(\.\d+)?e[+-]?\d+$/i;
/** Rows as a table: empty rows and columns at its end are left out, and a column where everything is a number sits on the right. */
export function tableOf(rows: readonly (readonly string[])[], header: boolean, plain?: readonly (readonly string[])[]): HandTable {
  const last = rows.reduce((at, r, i) => (r.some((c) => c.trim() !== '') ? i : at), -1);
  const cols = Math.max(0, ...rows.map((r) => r.reduce((at, c, i) => (c.trim() !== '' ? i + 1 : at), 0)));
  const cut = (from: readonly (readonly string[])[]) => from.slice(0, last + 1).map((r) => Array.from({ length: cols }, (_, c) => r[c] ?? ''));
  const own = cut(rows), body = header && own.length > 1 ? own.slice(1) : own;
  const right = Array.from({ length: cols }, (_, c) => { const said = body.map((r) => r[c]!.trim()).filter(Boolean); return said.length > 0 && said.every((x) => FIGURE.test(x)); });
  return { rows: own, header, right, ...(plain ? { plain: cut(plain) } : {}) };
}

const wide = (t: HandTable): number => Math.max(0, ...t.rows.map((r) => r.length));

/** Its Markdown, for a page. A page's table always has a header: without one, the first row stands there. */
export function markdownTable(t: HandTable): string {
  const columns = Array.from({ length: wide(t) }, (_, c) => c);
  // What a cell says is no formatting: a star in one is a star, and a bar doesn't end it.
  const cell = (text = '') => text.replace(/[\\`*[\]<>~|]|(?<!\w)_|_(?!\w)/g, '\\$&').replace(/\s*[\r\n]+\s*/g, ' ').trim();
  const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  return [
    line(columns.map((c) => cell(t.rows[0]?.[c]))),
    line(columns.map((c) => (t.right[c] ? '---:' : '---'))),
    ...t.rows.slice(1).map((r) => line(columns.map((c) => cell(r[c])))),
  ].join('\n');
}

/** Past this a page is slow to write in, and a slide can't be read. */
const ROOM: Partial<Record<AppId, { rows: number; cols: number; on: string }>> = {
  docs: { rows: 500, cols: 20, on: 'A document' },
  notes: { rows: 500, cols: 20, on: 'A note' },
  slides: { rows: 20, cols: 10, on: 'A slide' },
  sheets: { rows: 2000, cols: 50, on: 'A sheet' },
};
/** Why this table has no room in the app, in words to show, or null when it has. */
export function noRoom(app: AppId, t: HandTable): string | null {
  const room = ROOM[app];
  if (!room || (t.rows.length <= room.rows && wide(t) <= room.cols)) return null;
  return `${room.on} has room for ${room.rows} rows and ${room.cols} columns, and this has more. Pick a part of it.`;
}

/** The most cells the core writes in one go. */
const AT_ONCE = 2000;
const free = (name: string, taken: readonly string[]): string => {
  const had = new Set(taken.map((t) => t.toLowerCase()));
  for (let i = 1; ; i++) { const one = i === 1 ? name : `${name} ${i}`; if (!had.has(one.toLowerCase())) return one; }
};
const got = <T>(answer: T): Exclude<T, { ok: false }> => { if (isNotesFailure(answer as never)) throw new Error((answer as { message: string }).message); return answer as Exclude<T, { ok: false }>; };
type Cell = { row: number; col: number; text: string };

/** Sheets made in one go (by "Use in…", or by Sheets itself for a PivotTable), so Undo takes them out again. */
export interface BroughtSheets { workbook: string; /** The workbook was made for them. */ fresh: boolean; /** The sheet they were made from, in the same workbook: Undo goes back to it. */ from?: string; sheets: { sheet: string; cells: Cell[] }[] }
const brought = new Map<string, BroughtSheets>();
/** Tells of a sheet made with these cells, for Undo there. */
export const madeSheet = (b: BroughtSheets): void => { brought.set(`${b.workbook}/${b.sheets.at(-1)!.sheet}`, b); };
/** What this sheet ("workbook/sheet") was made with, told once: Sheets' first step of undo there. */
export function broughtHere(place: string): BroughtSheets | undefined {
  const b = brought.get(place);
  brought.delete(place);
  return b;
}

/** Puts each on a new sheet, of this workbook or of a new one; nothing that is there is written over. The last sheet's path in the workspace. */
export async function onNewSheets(tables: readonly { table: HandTable; title: string }[], workbook?: string): Promise<string> {
  const api = window.mobius.sheets;
  if (!api) throw new Error('Sheets is not available.');
  const all: BroughtSheets = { workbook: workbook ?? '', fresh: workbook === undefined, sheets: [] };
  for (const { table: t, title } of tables) {
    // What a sheet or a workbook may not be called, taken out of the name.
    const name = title.replace(/[<>:"/\\|?*[\]'\s]+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 28).trim() || 'Table';
    const books = got(await api.list());
    const made = all.workbook === ''
      ? got(await api.createWorkbook(free(name, books.map((b) => b.name))))
      : { name: all.workbook, sheet: got(await api.addSheet(all.workbook, free(name, books.find((b) => b.name === all.workbook)?.sheets ?? []))).sheet };
    all.workbook = made.name;
    const cells = (t.plain ?? t.rows).flatMap((r, row) => r.map((text, col) => ({ row, col, text })).filter((c) => c.text !== ''));
    for (let at = 0; at < cells.length; at += AT_ONCE) got(await api.set(made.name, made.sheet, cells.slice(at, at + AT_ONCE), null, true));
    if (!t.header) await api.view?.(made.name, made.sheet, { header: false });
    all.sheets.push({ sheet: made.sheet, cells });
  }
  madeSheet(all);
  return `sheets/${all.workbook}/${all.sheets.at(-1)!.sheet}.csv`;
}

/** Whether a sheet still holds what it was made with, and nothing else. */
const untouched = (cells: readonly (readonly string[])[], was: readonly Cell[]): boolean =>
  cells.reduce((n, r) => n + r.filter((t) => t !== '').length, 0) === was.length && was.every((c) => cells[c.row]?.[c.col] === c.text);
/**
 * Takes the sheets it made out again, the workbook too when it was made for them: that goes to the Trash, and `held` is
 * where it is there. `now` is where the last of them is, as it may have another name since. `why` when it can't, or when
 * anything was changed in them since.
 */
export async function takeBack(b: BroughtSheets, now: { workbook: string; sheet: string }): Promise<{ why: string } | { held?: string }> {
  const api = window.mobius.sheets;
  if (!api) return { why: 'Sheets is not available.' };
  try {
    const there = got(await api.list()).find((w) => w.name === now.workbook)?.sheets ?? [];
    const mine = b.sheets.map((s, i) => (i === b.sheets.length - 1 ? { ...s, sheet: now.sheet } : s)).filter((s) => there.includes(s.sheet));
    for (const s of mine) {
      if (!untouched(got(await api.read(now.workbook, s.sheet)).cells, s.cells)) return { why: `“${s.sheet}” was changed since it was made, so it stays.` };
    }
    const trash = window.mobius.files?.trash;
    if (b.fresh && trash && mine.length === there.length) {
      const gone = await trash(`sheets/${now.workbook}`);
      return gone.ok ? { held: gone.path } : { why: gone.error };
    }
    for (const s of mine) got(await api.removeSheet(now.workbook, s.sheet));
    return {};
  } catch (e) { return { why: e instanceof Error ? e.message : 'That sheet could not be taken out.' }; }
}
