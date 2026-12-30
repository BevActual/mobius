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
/** Puts it on a new sheet, of this workbook or of a new one; nothing that is there is written over. The sheet's path in the workspace. */
export async function onNewSheet(t: HandTable, title: string, workbook?: string): Promise<string> {
  const api = window.mobius.sheets;
  if (!api) throw new Error('Sheets is not available.');
  const got = <T>(answer: T): Exclude<T, { ok: false }> => { if (isNotesFailure(answer as never)) throw new Error((answer as { message: string }).message); return answer as Exclude<T, { ok: false }>; };
  // What a sheet or a workbook may not be called, taken out of the name.
  const name = title.replace(/[<>:"/\\|?*[\]'\s]+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 28).trim() || 'Table';
  const books = got(await api.list());
  const made = workbook === undefined
    ? got(await api.createWorkbook(free(name, books.map((b) => b.name))))
    : { name: workbook, sheet: got(await api.addSheet(workbook, free(name, books.find((b) => b.name === workbook)?.sheets ?? []))).sheet };
  const cells = (t.plain ?? t.rows).flatMap((r, row) => r.map((text, col) => ({ row, col, text })).filter((c) => c.text !== ''));
  for (let at = 0; at < cells.length; at += AT_ONCE) got(await api.set(made.name, made.sheet, cells.slice(at, at + AT_ONCE), null, true));
  if (!t.header) await api.view?.(made.name, made.sheet, { header: false });
  return `sheets/${made.name}/${made.sheet}.csv`;
}
