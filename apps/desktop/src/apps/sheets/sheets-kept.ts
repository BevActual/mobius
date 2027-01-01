import type { MadeCard, SheetData } from '@mobius/shared';
import { cellShown, groupsThousands, isFigure, parseRange, rangeName, type Range } from './sheets-view';

/** Cells kept on the Desk (SheetKept.tsx): which ones, as they are shown there, and the card they are kept as. */
const ROWS = 6, COLUMNS = 4;

export interface KeptCells { /** One cell: its number, large. */ one: string | null; head: string[] | null; rows: string[][]; right: boolean[]; /** More in the sheet than is shown. */ more: number }

/** `sheets/Trip/Costs!B2:C6` as its parts. The range is empty when its rows or columns were taken out. */
export function cellsOf(of: string): { workbook: string; sheet: string; range: Range | null } {
  const at = of.lastIndexOf('!'), [, workbook = '', ...sheet] = of.slice(0, at < 0 ? undefined : at).split('/');
  return { workbook, sheet: sheet.join('/'), range: at < 0 ? null : parseRange(of.slice(at + 1)) };
}

type Read = Pick<SheetData, 'cells' | 'values' | 'view'>;
const shownAt = (data: Read, r: number, c: number) => cellShown(data.cells[r]?.[c] ?? '', data.values[r]?.[c] ?? '', data.view?.formats?.[String(c)], !data.view?.formats?.[String(c)] && groupsThousands(data.values, c));

export function keptCells(data: Read, g: Range): KeptCells {
  if (g.r0 === g.r1 && g.c0 === g.c1) return { one: shownAt(data, g.r0, g.c0), head: null, rows: [], right: [], more: 0 };
  // Wide ones keep their first column, which names the rows, and the last ones, where the sums are.
  const all = Array.from({ length: g.c1 - g.c0 + 1 }, (_, i) => g.c0 + i), columns = all.length > COLUMNS ? [all[0]!, ...all.slice(1 - COLUMNS)] : all;
  const rows = Array.from({ length: g.r1 - g.r0 + 1 }, (_, i) => columns.map((c) => shownAt(data, g.r0 + i, c)));
  const text = (row: readonly string[] | undefined) => !!row?.some((v) => v) && row.every((v) => !isFigure(v));
  const head = rows.length > 1 && text(rows[0]) && !text(rows[1]) ? rows.shift()! : null;
  return { one: null, head, rows: rows.slice(0, ROWS), right: columns.map((_, i) => { const typed = rows.map((r) => r[i]!).filter(Boolean); return typed.length > 0 && typed.every(isFigure); }), more: Math.max(0, rows.length - ROWS) };
}

/** What is kept, and what it is called: the words beside a single cell or over it, else the sheet. */
export function cellsCard(data: Read & Pick<SheetData, 'workbook' | 'sheet' | 'sheets' | 'names'>, g: Range): MadeCard {
  const range = rangeName(g), named = data.names?.find((n) => n.sheet === data.sheet && n.range === range)?.name.replace(/_/g, ' ');
  const words = (v: string | undefined) => (v?.trim() && !isFigure(v) ? v.trim() : undefined);
  const row = data.values[g.r0] ?? [];
  const beside = g.r0 === g.r1 && g.c0 === g.c1 ? row.slice(0, g.c0).reverse().map(words).find(Boolean) ?? data.values.slice(0, g.r0).reverse().map((r) => words(r[g.c0])).find(Boolean) : undefined;
  const title = named ?? (beside ? `${beside}, ${data.workbook}` : data.sheets.length > 1 ? `${data.sheet}, ${data.workbook}` : data.workbook);
  return { title: title.slice(0, 60), shows: { from: 'sheets/cells', of: `sheets/${data.workbook}/${data.sheet}!${range}` } };
}
