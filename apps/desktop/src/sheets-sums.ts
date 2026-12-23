import { useMemo } from 'react';
import type { SheetData } from '@mobius/shared';
import { paintCells } from './sheets-rules';
import { formatted, groupsThousands, hasFooter, hiddenRows, isError, isNumeric, numberIn, type NumberFormat } from './sheets-view';

/** A column's usual width, and the widest one is made to fit its words. */
export const COL_W = 104;
const FIT_MAX = 260;

/** A first row of words over rows with numbers reads as a header, until the person says otherwise. */
function looksLikeHeader(values: readonly (readonly string[])[]): boolean {
  const first = values[0] ?? [];
  if (!first.some((v) => v !== '') || !first.every((v) => v === '' || numberIn(v) === null)) return false;
  const rest = values.slice(1).filter((row) => row.some((v) => v !== ''));
  if (rest.some((row) => row.some((v) => numberIn(v) !== null))) return true;
  // A table of words: a first row of two or more short labels over at least two rows reads as a header too.
  const labels = first.filter((v) => v !== '');
  return labels.length >= 2 && labels.every((v) => v.length <= 24) && rest.length >= 2;
}
/** Whether what stands under a column's name is numbers, a gap or a word among them aside. */
function numbersUnder(values: readonly (readonly string[])[], c: number): boolean {
  const under = values.slice(1, 200).map((row) => row[c] ?? '').filter(Boolean);
  return under.length > 0 && under.filter(isNumeric).length > under.length / 2;
}
/** Each column's width to fit what is in it, between the usual width and a wide one; worked out once per sheet as read. */
const fits = new WeakMap<object, { header: boolean; shape: string; widths: number[] }>();
function fittedWidths(values: readonly (readonly string[])[], header: boolean, formats: Readonly<Record<number, NumberFormat>> = {}): number[] {
  const shape = JSON.stringify(formats);
  const kept = fits.get(values);
  if (kept && kept.header === header && kept.shape === shape) return kept.widths;
  const rows = values.slice(0, 400);
  const cols = Math.max(0, ...rows.map((r) => r.length));
  const font = gridFont();
  const widths = Array.from({ length: cols }, (_, c) => Math.round(Math.min(FIT_MAX, Math.max(COL_W, ...rows.map((r, i) => textWidth(formatted(r[c] ?? '', formats[c]), header && i === 0, font) + 18)))));
  fits.set(values, { header, shape, widths });
  return widths;
}
let measurer: CanvasRenderingContext2D | null = null;
/** The grid's own type, read from the page, so widths fit whatever size and face the theme's tokens give it. */
function gridFont(): string {
  const page = document.querySelector('.sheet-page');
  const style = page ? getComputedStyle(page) : null;
  return `${style?.fontSize || '13px'} ${style?.fontFamily || 'system-ui, sans-serif'}`;
}
export function textWidth(text: string, bold = false, font = gridFont()): number {
  measurer ??= document.createElement('canvas').getContext('2d');
  if (!measurer) return text.length * 7;
  measurer.font = `${bold ? 600 : 400} ${font}`;
  return measurer.measureText(text).width;
}


const NONE: ReadonlySet<number> = new Set();

/**
 * What the grid needs to know of the whole sheet: worked out when the sheet changes, never when only the chosen cell or
 * the words being typed do, so a key costs the same in a sheet of any size.
 */
export function useSheetSums(data: SheetData | null, { header, formats, filters }: { header: boolean | undefined; formats: Readonly<Record<number, NumberFormat>>; filters: Readonly<Record<number, readonly string[]>> | null }) {
  const cells = data?.cells;
  const values = data?.values;
  const rules = data?.rules;
  const used = useMemo(() => ({ rows: cells?.length ?? 0, cols: (cells ?? []).reduce((most, r) => Math.max(most, r.length), 0) }), [cells]);
  const guess = useMemo(() => looksLikeHeader(values ?? []), [values]);
  const headerOn = header ?? guess;
  // A last row that adds up the rows above reads as the table's total, set apart as in Numbers.
  const footerAt = useMemo(() => (cells && hasFooter(cells) ? cells.length - 1 : -1), [cells]);
  // A filter works on the rows under the header, down to the last (a total row stays in view).
  const filterTo = footerAt > 0 ? footerAt - 1 : used.rows - 1;
  const hidden = useMemo(() => (filters && values ? hiddenRows(values, filters, 1, filterTo) : NONE), [filters, values, filterTo]);
  // A column the person has not sized fits its words, so names and labels are not cut short.
  const fitted = useMemo(() => fittedWidths(values ?? [], headerOn, formats), [values, headerOn, formats]);
  // A column of numbers has its name over them, at the right.
  const numberHead = useMemo(() => (headerOn ? Array.from({ length: used.cols }, (_, c) => numbersUnder(values ?? [], c)) : []), [headerOn, used, values]);
  // Automatic columns group their thousands (48,000), except a column of years.
  const groupedCols = useMemo(() => new Set(Array.from({ length: values?.[0]?.length ?? 0 }, (_, c) => c).filter((c) => (formats[c] ?? 'auto') === 'auto' && groupsThousands(values ?? [], c))), [formats, values]);
  const errorCount = useMemo(() => (values ?? []).reduce((n, row) => n + row.filter(isError).length, 0), [values]);
  // Cells the sheet's conditional-formatting rules colour, keyed r:c.
  const paints = useMemo(() => paintCells(rules, values ?? []), [rules, values]);
  return { used, headerOn, footerAt, filterTo, hidden, fitted, numberHead, groupedCols, errorCount, paints };
}
