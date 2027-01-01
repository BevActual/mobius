import { hoursText, whenIn, type When } from './sheets-when';
import { systemLocale } from '../../common/time/dates';
import type { CellStyle } from '@mobius/shared';
/** Column letters as spreadsheets name them: A..Z, AA..AZ, and on. */
export function columnName(col: number): string {
  let n = col;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}
export const cellName = (row: number, col: number) => `${columnName(col)}${row + 1}`;

/** The same CSV the files are kept in (RFC 4180), for comparing a sheet with how it was before a turn. */
export function parseCsv(text: string, separator = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
      continue;
    }
    if (c === '"' && cell === '') quoted = true;
    else if (c === separator) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

const at = (grid: readonly (readonly string[])[], r: number, c: number) => grid[r]?.[c] ?? '';

/** The cells that differ between two versions of a sheet, as "row:col". */
export function changedCells(before: readonly (readonly string[])[], after: readonly (readonly string[])[]): Set<string> {
  const out = new Set<string>();
  const rows = Math.max(before.length, after.length);
  for (let r = 0; r < rows; r++) {
    const cols = Math.max(before[r]?.length ?? 0, after[r]?.length ?? 0);
    for (let c = 0; c < cols; c++) if (at(before, r, c) !== at(after, r, c)) out.add(`${r}:${c}`);
  }
  return out;
}

/** A shown value that is a number (so it lines up on the right), as spreadsheets do. */
export const isNumeric = (shown: string) => /^-?[$€£¥]?\d[\d,]*(\.\d+)?%?$|^-?\d+(\.\d+)?e[+-]?\d+$/i.test(shown.trim());
export const isError = (shown: string) => /^#(DIV\/0!|VALUE!|REF!|NAME\?|NUM!|CYCLE!)$/.test(shown);

/** Text pasted from another spreadsheet (tab between cells, line breaks between rows) as cell changes from `row`,`col`. */
export function pasted(text: string, row: number, col: number): { row: number; col: number; text: string }[] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  return lines.flatMap((line, r) => line.split('\t').map((cell, c) => ({ row: row + r, col: col + c, text: cell })));
}

/** The sheet as a table the agent can read, for a suggestion that attaches it: values, with formulas noted. */
export function sheetContext(sheet: { workbook: string; sheet: string; cells: string[][]; values: string[][] }): string {
  const lines = [`# ${sheet.workbook} › ${sheet.sheet}`];
  sheet.cells.forEach((row, r) => row.forEach((raw, c) => {
    if (!raw) return;
    const value = sheet.values[r]?.[c] ?? '';
    lines.push(raw.startsWith('=') ? `${cellName(r, c)}: ${value} (${raw})` : `${cellName(r, c)}: ${value}`);
  }));
  return lines.join('\n');
}

/** A block of cells, top-left to bottom-right, whichever way it was dragged. */
export interface Range { r0: number; c0: number; r1: number; c1: number }
export const rangeOf = (a: { r: number; c: number }, b: { r: number; c: number }): Range => ({ r0: Math.min(a.r, b.r), c0: Math.min(a.c, b.c), r1: Math.max(a.r, b.r), c1: Math.max(a.c, b.c) });
export const inRange = (g: Range, r: number, c: number) => r >= g.r0 && r <= g.r1 && c >= g.c0 && c <= g.c1;
export const rangeName = (g: Range) => (g.r0 === g.r1 && g.c0 === g.c1 ? cellName(g.r0, g.c0) : `${cellName(g.r0, g.c0)}:${cellName(g.r1, g.c1)}`);
export const rangeSize = (g: Range) => (g.r1 - g.r0 + 1) * (g.c1 - g.c0 + 1);

/** Column letters back to a number: A is 0. */
export function columnIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Each cell reference in a formula outside quoted text, with where it sits; `Sheet!A1` and `A1:B3` included. */
const REF = /((?:'[^']+'|[A-Za-z_][\w ]*?)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?/g;
function eachRef(formula: string, fn: (m: RegExpExecArray) => void) {
  // Quoted strings are left alone: split on them and look only at the parts between.
  let quoted = false;
  let start = 0;
  const parts: { at: number; text: string }[] = [];
  for (let i = 0; i <= formula.length; i++) {
    if (i === formula.length || formula[i] === '"') {
      if (!quoted) parts.push({ at: start, text: formula.slice(start, i) });
      quoted = !quoted;
      start = i + 1;
    }
  }
  for (const part of parts) {
    REF.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = REF.exec(part.text))) {
      const before = part.text[m.index - 1];
      const after = part.text[m.index + m[0].length];
      // A function name (SUM() or a longer word is not a reference.
      if ((before && /[\w.$]/.test(before)) || (after && /[\w(]/.test(after))) continue;
      const found = Object.assign([...m], { index: m.index + part.at, input: formula, groups: undefined }) as unknown as RegExpExecArray;
      fn(found);
    }
  }
}

/** The ranges a formula points at on its own sheet, in the order written, for colouring them while it is edited. */
export function refsIn(formula: string): Range[] {
  if (!formula.startsWith('=')) return [];
  const out: Range[] = [];
  eachRef(formula, (m) => {
    if (m[1]) return;
    const a = { r: Number(m[5]) - 1, c: columnIndex(m[3]!) };
    const b = m[7] ? { r: Number(m[9]) - 1, c: columnIndex(m[7]) } : a;
    out.push(rangeOf(a, b));
  });
  return out;
}

/** A formula as it reads once copied `dr` rows and `dc` columns away: relative references move, $ ones stay. */
export function shiftFormula(text: string, dr: number, dc: number, onlyRow?: number): string {
  if (!text.startsWith('=') || (dr === 0 && dc === 0)) return text;
  let out = '';
  let last = 0;
  eachRef(text, (m) => {
    // A row moved as a record (a sort) takes along only what points into that same row; the rest stays put.
    if (onlyRow !== undefined && (m[1] || Number(m[5]) !== onlyRow + 1 || (m[9] && Number(m[9]) !== onlyRow + 1))) return;
    const one = (colAbs: string, col: string, rowAbs: string, row: string) => {
      const c = colAbs ? columnIndex(col) : columnIndex(col) + dc;
      const r = rowAbs ? Number(row) : Number(row) + dr;
      if (c < 0 || r < 1) return null;
      return `${colAbs}${columnName(c)}${rowAbs}${r}`;
    };
    const a = one(m[2]!, m[3]!, m[4]!, m[5]!);
    const b = m[7] ? one(m[6]!, m[7], m[8]!, m[9]!) : '';
    out += text.slice(last, m.index) + (a === null || b === null ? '#REF!' : `${m[1] ?? ''}${a}${b ? `:${b}` : ''}`);
    last = m.index + m[0].length;
  });
  return out + text.slice(last);
}

/** A number as a cell shows it (`$1,200`, `12%`), or null. */
export function numberIn(shown: string): number | null {
  const t = shown.trim();
  if (!isNumeric(t)) return null;
  const pct = t.endsWith('%');
  const n = Number(t.replace(/[$€£¥,%]/g, ''));
  return Number.isFinite(n) ? (pct ? n / 100 : n) : null;
}

/** What stands at the right of its cell: a number, or a time, so hours line up as numbers do. */
export const isFigure = (shown: string): boolean => isNumeric(shown) || (shown.includes(':') && whenIn(shown.trim())?.kind === 'time');

/** What a cell is worth when it is compared: a number, or a day or time as formulas count it. */
export const worthOf = (shown: string): number | null => numberIn(shown) ?? whenIn(shown.trim())?.at ?? null;

/** What the status bar says about the selected cells, as Numbers does: the sum, average, smallest and largest of the numbers. */
export function selectionStats(values: readonly string[]): { count: number; numbers: number; sum: number; average: number; min: number; max: number; say?: (n: number) => string } {
  let nums = values.map(numberIn).filter((n): n is number => n !== null);
  // Only times: hours add up to hours. Only days have no sum, so they are counted.
  const times = nums.length ? [] : values.filter((v) => v.trim() !== '').map((v) => whenIn(v.trim()));
  const say = times.length > 0 && times.every((w) => w?.kind === 'time') ? hoursText : undefined;
  if (say) nums = times.map((w) => w!.at);
  const sum = nums.reduce((a, b) => a + b, 0);
  return { count: values.filter((v) => v !== '').length, numbers: nums.length, sum, average: nums.length ? sum / nums.length : 0, min: nums.length ? Math.min(...nums) : 0, max: nums.length ? Math.max(...nums) : 0, ...(say ? { say } : {}) };
}

/** A number for the status bar: grouped the way this computer writes numbers, with at most two decimals. */
export const statNumber = (n: number) => n.toLocaleString(systemLocale(), { maximumFractionDigits: 2 });

/** What the Mobius panel's Glance says about a selection of more than one cell: the sum, average and count of its
 * numbers, or only how many cells hold something when none of them is a number. */
export function selectionGlance(stats: ReturnType<typeof selectionStats>): { label: string; value: string }[] {
  const count = { label: 'Count', value: String(stats.count) };
  return stats.numbers > 0
    ? [{ label: 'Sum', value: (stats.say ?? statNumber)(stats.sum) }, { label: 'Average', value: (stats.say ?? statNumber)(stats.average) }, count]
    : [count];
}

/** How a column shows its numbers. Automatic shows them as worked out or typed; the file keeps them plain either way. */
export type NumberFormat = 'auto' | 'number' | 'currency' | 'percent' | 'date';
export const NUMBER_FORMATS: readonly { id: NumberFormat; label: string; example: string }[] = [
  { id: 'auto', label: 'Automatic', example: '1234.5' },
  { id: 'number', label: 'Number', example: '1,234.50' },
  { id: 'currency', label: 'Currency', example: '$1,234.50' },
  { id: 'percent', label: 'Percentage', example: '12%' },
  { id: 'date', label: 'Date', example: '6 Dec 2026' },
];

/** A date serial (days since 30 Dec 1899, as every spreadsheet counts) in the computer's own short date style. */
export function serialDate(n: number, locale: string | undefined = systemLocale()): string {
  const day = new Date(Math.round((Math.floor(n) - 25_569) * 86_400_000));
  try { return day.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); } catch { return day.toISOString().slice(0, 10); }
}

/** The currency of the computer's region, for the Currency format; dollars where the region is not known. */
export function localCurrency(locale: string | undefined): string {
  const region = (() => { try { return new Intl.Locale(locale ?? navigator.language).maximize().region; } catch { return undefined; } })();
  const euro = ['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK'];
  const byRegion: Record<string, string> = { US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD', JP: 'JPY', IN: 'INR', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', CN: 'CNY', KR: 'KRW', BR: 'BRL', MX: 'MXN', ZA: 'ZAR', SG: 'SGD', HK: 'HKD' };
  return region ? (euro.includes(region) ? 'EUR' : byRegion[region] ?? 'USD') : 'USD';
}

/** What a cell shows in a column with this format. Words, errors and empty cells are shown as they are. */
export function formatted(shown: string, format: NumberFormat | undefined, locale: string | undefined = systemLocale()): string {
  if (!format || format === 'auto') return shown;
  if (format === 'date') {
    // A day typed in its own way, or one a formula came to; a time stays a time.
    const w = whenIn(shown);
    if (w) return w.kind === 'time' ? shown : w.kind === 'day' ? serialDate(w.at, locale) : `${serialDate(w.at, locale)}, ${shown.split(' ')[1]}`;
  }
  const n = numberIn(shown);
  if (n === null) return shown;
  try {
    if (format === 'date') return n > 0 && n < 2_958_466 ? serialDate(n, locale) : shown;
    if (format === 'percent') return n.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 2 });
    if (format === 'currency') return n.toLocaleString(locale, { style: 'currency', currency: localCurrency(locale) });
    return n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  } catch { return shown; }
}

/** What a cell shows: what it came to, in its column's number format, or as it was typed where that says more. */
export function cellShown(raw: string, shown: string, format: NumberFormat | undefined, groups: boolean): string {
  if ((format ?? 'auto') === 'auto') {
    // A share typed as 10% stays 10%, not the 0.1 formulas count with.
    if (/^-?[\d.,]+%$/.test(raw)) return raw;
    // A day a formula came to reads as one; one that was typed stays as it was.
    if (raw.startsWith('=') && /^\d{4}-/.test(shown)) return formatted(shown, 'date');
  }
  return groups ? grouped(shown) : formatted(shown, format);
}

/** A column of years (2024, 2025) keeps its numbers as typed; any other column groups its thousands (48,000). */
export function groupsThousands(values: readonly (readonly string[])[], col: number): boolean {
  const nums = values.map((row) => (row[col] ?? '').trim()).filter((v) => /^-?\d+(\.\d+)?$/.test(v));
  return nums.length > 0 && !nums.every((v) => /^(19|20)\d\d$/.test(v));
}

/** Automatic, in a column that groups: a plain number with its thousands grouped, its decimals as typed. */
export function grouped(shown: string, locale: string | undefined = systemLocale()): string {
  const m = /^-?\d+(?:\.(\d+))?$/.exec(shown.trim());
  if (!m) return shown;
  const places = m[1]?.length ?? 0;
  try { return Number(shown).toLocaleString(locale, { minimumFractionDigits: places, maximumFractionDigits: places }); } catch { return shown; }
}

/** Column formats after a column is put in (`insert`) or taken out at `at`: the ones after it move along. */
export function shiftFormats<T = NumberFormat>(formats: Readonly<Record<number, T>>, at: number, insert: boolean): Record<number, T> {
  const out: Record<number, T> = {};
  for (const [k, f] of Object.entries(formats)) {
    const c = Number(k);
    if (c < at) out[c] = f;
    else if (insert) out[c + 1] = f;
    else if (c > at) out[c - 1] = f;
  }
  return out;
}

const parts = (at: number) => { const d = new Date(Math.round((at - 25_569) * 86_400_000)); return { months: d.getUTCFullYear() * 12 + d.getUTCMonth(), day: d.getUTCDate() }; };
/** Days that are the same day of their month, as many months apart each time: how many. 0 for any others. */
function monthsApart(all: readonly When[]): number {
  const p = all.map((w) => parts(w.at)), step = p[1]!.months - p[0]!.months;
  return p.every((x, i) => x.day === p[0]!.day && (i === 0 || x.months - p[i - 1]!.months === step)) ? step : 0;
}
/** The same day some months on, or the month's last when it has fewer days. */
function monthsOn(at: number, months: number): number {
  const p = parts(at), to = p.months + months;
  const last = new Date(Date.UTC(Math.floor(to / 12), (to % 12) + 1, 0)).getUTCDate();
  return Date.UTC(Math.floor(to / 12), to % 12, Math.min(p.day, last)) / 86_400_000 + 25_569;
}

/**
 * The cells a fill puts beyond `seed` (as typed), `count` more along the way: two or more numbers keep their step,
 * days and times go on, text ending in a number counts on ("Week 1", "Week 2"), formulas move their references, anything else repeats.
 */
export function fillSeries(seed: readonly string[], count: number, along: 'down' | 'right'): string[] {
  const out: string[] = [];
  // Days go on by a day and times by an hour, or by the step between the ones given.
  const whens = seed.map((s) => whenIn(s));
  if (whens.every((w) => w !== null && w.kind === whens[0]!.kind)) {
    const all = whens as When[], last = all[all.length - 1]!;
    const by = all.length > 1 ? (last.at - all[0]!.at) / (all.length - 1) : last.kind === 'time' ? 1 / 24 : 1;
    // The same day of each month (1 January, 1 February) goes on by months.
    const months = all.length > 1 && last.kind === 'day' ? monthsApart(all) : 0;
    return Array.from({ length: count }, (_, i) => all[0]!.write(months ? monthsOn(last.at, months * (i + 1)) : last.at + by * (i + 1)));
  }
  const nums = seed.map((s) => (s.startsWith('=') ? null : numberIn(s)));
  const allNums = seed.length >= 2 && nums.every((n) => n !== null) && seed.every((s) => !/[$€£¥%,]/.test(s));
  const step = allNums ? (nums[nums.length - 1]! - nums[0]!) / (seed.length - 1) : 0;
  const counted = seed.length === 1 ? /^(.*?)(\d+)$/.exec(seed[0]!) : null;
  for (let i = 0; i < count; i++) {
    const k = seed.length + i;
    if (allNums) { out.push(String(Number((nums[0]! + step * k).toFixed(10)))); continue; }
    const from = seed[k % seed.length]!;
    if (from.startsWith('=')) {
      const moved = k - (k % seed.length);
      out.push(along === 'down' ? shiftFormula(from, moved, 0) : shiftFormula(from, 0, moved));
    } else if (counted && !/^-?\d+$/.test(seed[0]!)) out.push(`${counted[1]}${Number(counted[2]) + k}`);
    else out.push(from);
  }
  return out;
}

/** Cells as text for the clipboard: tabs between cells, a line for each row, as other spreadsheets paste. */
export const toTsv = (rows: readonly (readonly string[])[]) => rows.map((r) => r.join('\t')).join('\n');

/** Cells as a table for the clipboard, for a page or an email to keep how they look: headings, bold and which side they sit on. */
export function toTableHtml(rows: readonly (readonly { text: string; head?: boolean; look?: CellStyle; right?: boolean }[])[]): string {
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const cell = ({ text, head, look, right }: (typeof rows)[number][number]) => {
    const tag = head ? 'th' : 'td';
    const side = look?.align ?? (right ? 'right' : undefined);
    let inside = esc(text);
    if (text && look?.u) inside = `<u>${inside}</u>`;
    if (text && look?.i) inside = `<em>${inside}</em>`;
    if (text && look?.b && !head) inside = `<strong>${inside}</strong>`;
    return `<${tag}${side ? ` style="text-align: ${side}"` : ''}>${inside}</${tag}>`;
  };
  return `<table>${rows.map((row) => `<tr>${row.map(cell).join('')}</tr>`).join('')}</table>`;
}

/** The rows `r0`..`r1` sorted by column `by`: numbers before text, empty cells last; formulas move with their row. */
export function sortedRows(cells: readonly (readonly string[])[], values: readonly (readonly string[])[], r0: number, r1: number, by: number, ascending: boolean): { row: number; col: number; text: string }[] {
  const width = Math.max(0, ...cells.slice(r0, r1 + 1).map((r) => r.length));
  const rows = Array.from({ length: r1 - r0 + 1 }, (_, i) => r0 + i);
  const key = (r: number) => values[r]?.[by] ?? '';
  const order = [...rows].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    if (x === '' || y === '') return x === y ? a - b : x === '' ? 1 : -1;
    const nx = numberIn(x);
    const ny = numberIn(y);
    const [wx, wy] = [whenIn(x), whenIn(y)];
    const d = wx && wy ? wx.at - wy.at : nx !== null && ny !== null ? nx - ny : nx !== null ? -1 : ny !== null ? 1 : x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' });
    return (ascending ? d : -d) || a - b;
  });
  const out: { row: number; col: number; text: string }[] = [];
  order.forEach((from, i) => {
    const to = r0 + i;
    for (let c = 0; c < width; c++) {
      const text = shiftFormula(cells[from]?.[c] ?? '', to - from, 0, from);
      if (text !== (cells[to]?.[c] ?? '')) out.push({ row: to, col: c, text });
    }
  });
  return out;
}

/**
 * Remove duplicates (Data tab), as Excel's: of rows r0..r1 that read the same in every column, the first stays; the
 * rows under it move up to close the gaps (their formulas moving with them) and the rows left over at the bottom are
 * cleared. Answers the cell changes, as one undo step, and how many rows went.
 */
export function withoutDuplicates(cells: readonly (readonly string[])[], values: readonly (readonly string[])[], r0: number, r1: number): { changes: { row: number; col: number; text: string }[]; removed: number } {
  const width = Math.max(0, ...cells.slice(r0, r1 + 1).map((r) => r.length));
  const seen = new Set<string>();
  const kept: number[] = [];
  for (let r = r0; r <= r1; r++) {
    const key = JSON.stringify(Array.from({ length: width }, (_, c) => values[r]?.[c] ?? cells[r]?.[c] ?? ''));
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(r);
  }
  const changes: { row: number; col: number; text: string }[] = [];
  for (let to = r0; to <= r1; to++) {
    const from = kept[to - r0];
    for (let c = 0; c < width; c++) {
      const text = from === undefined ? '' : shiftFormula(cells[from]?.[c] ?? '', to - from, 0, from);
      if (text !== (cells[to]?.[c] ?? '')) changes.push({ row: to, col: c, text });
    }
  }
  return { changes, removed: r1 - r0 + 1 - kept.length };
}

/** The next cell after `from` (left to right, then down, wrapping) whose value is an error, for Formulas › Next error. */
export function nextError(values: readonly (readonly string[])[], from: { r: number; c: number }): { r: number; c: number } | null {
  const all: { r: number; c: number }[] = [];
  values.forEach((row, r) => row.forEach((v, c) => { if (isError(v)) all.push({ r, c }); }));
  if (all.length === 0) return null;
  return all.find((p) => p.r > from.r || (p.r === from.r && p.c > from.c)) ?? all[0]!;
}

/** The functions formulas can use, with how to call them, for the list shown while one is typed. */
export const FUNCTIONS: readonly { name: string; args: string; about: string }[] = [
  { name: 'SUM', args: 'numbers…', about: 'Adds up the numbers.' },
  { name: 'AVERAGE', args: 'numbers…', about: 'The average of the numbers.' },
  { name: 'MIN', args: 'numbers…', about: 'The smallest number.' },
  { name: 'MAX', args: 'numbers…', about: 'The largest number.' },
  { name: 'COUNT', args: 'values…', about: 'How many cells hold numbers.' },
  { name: 'COUNTA', args: 'values…', about: 'How many cells are not empty.' },
  { name: 'COUNTIF', args: 'range, test', about: 'How many cells pass a test, like ">100".' },
  { name: 'ROUND', args: 'number, places', about: 'Rounds to so many decimal places.' },
  { name: 'ROUNDUP', args: 'number, places', about: 'Rounds up, away from zero.' },
  { name: 'ROUNDDOWN', args: 'number, places', about: 'Rounds down, toward zero.' },
  { name: 'ABS', args: 'number', about: 'The number without its sign.' },
  { name: 'IF', args: 'test, then, else', about: 'One value when the test holds, another when not.' },
  { name: 'OR', args: 'tests…', about: 'True when any test holds.' },
  { name: 'NOT', args: 'test', about: 'The opposite of the test.' },
  { name: 'CONCATENATE', args: 'texts…', about: 'Joins text together.' },
  { name: 'LEN', args: 'text', about: 'How many characters.' },
  { name: 'TRIM', args: 'text', about: 'Takes extra spaces out.' },
  { name: 'UPPER', args: 'text', about: 'In capitals.' },
  { name: 'LOWER', args: 'text', about: 'In small letters.' },
  { name: 'AND', args: 'tests…', about: 'True when every test holds.' },
  { name: 'SUMIF', args: 'range, test, [sum range]', about: 'Adds the cells that pass a test.' },
  { name: 'IFERROR', args: 'value, if error', about: 'The value, or another when it is an error.' },
  { name: 'IFNA', args: 'value, if not found', about: 'The value, or another when it is #N/A.' },
  { name: 'IFS', args: 'test, value, …', about: 'The value for the first test that holds.' },
  { name: 'SWITCH', args: 'value, case, result, …, [else]', about: 'The result for the case the value matches.' },
  { name: 'XOR', args: 'tests…', about: 'True when an odd number of tests hold.' },
  { name: 'ISBLANK', args: 'value', about: 'True when the cell is empty.' },
  { name: 'ISNUMBER', args: 'value', about: 'True when it is a number.' },
  { name: 'ISTEXT', args: 'value', about: 'True when it is text.' },
  { name: 'ISERROR', args: 'value', about: 'True when it is an error.' },
  { name: 'SUMIFS', args: 'sum range, range, test, …', about: 'Adds the cells whose rows pass every test.' },
  { name: 'COUNTIFS', args: 'range, test, …', about: 'How many rows pass every test.' },
  { name: 'AVERAGEIF', args: 'range, test, [average range]', about: 'The average of the cells that pass a test.' },
  { name: 'AVERAGEIFS', args: 'average range, range, test, …', about: 'The average of the cells whose rows pass every test.' },
  { name: 'MAXIFS', args: 'max range, range, test, …', about: 'The largest of the cells whose rows pass every test.' },
  { name: 'MINIFS', args: 'min range, range, test, …', about: 'The smallest of the cells whose rows pass every test.' },
  { name: 'SUBTOTAL', args: 'function, range…', about: 'A total of the rows a filter leaves in view, other subtotals left out (9: sum, 1: average, 2: count).' },
  { name: 'COUNTBLANK', args: 'range', about: 'How many cells are empty.' },
  { name: 'SUMPRODUCT', args: 'ranges…', about: 'Multiplies the ranges cell by cell and adds it up.' },
  { name: 'MEDIAN', args: 'numbers…', about: 'The middle number.' },
  { name: 'STDEV', args: 'numbers…', about: 'Standard deviation of a sample.' },
  { name: 'STDEVP', args: 'numbers…', about: 'Standard deviation of the whole population.' },
  { name: 'VAR', args: 'numbers…', about: 'Variance of a sample.' },
  { name: 'VARP', args: 'numbers…', about: 'Variance of the whole population.' },
  { name: 'DEVSQ', args: 'numbers…', about: 'How far the numbers are from their average, squared and added up.' },
  { name: 'PERCENTILE', args: 'range, part', about: 'The number that part of the range is below: 0.9 for nine in ten.' },
  { name: 'QUARTILE', args: 'range, quarter', about: 'The number that so many quarters of the range are below.' },
  { name: 'T.TEST', args: 'group, group, sides, kind', about: 'How likely two groups’ averages differ this much by chance. Sides: 2 for either way. Kind: 1 measured twice, 2 same spread, 3 any spread.' },
  { name: 'F.TEST', args: 'group, group', about: 'How likely two groups’ spreads differ this much by chance.' },
  { name: 'CHISQ.TEST', args: 'counted, expected', about: 'How likely counts are this far from the expected ones by chance.' },
  { name: 'CONFIDENCE.T', args: 'chance, standard deviation, count', about: 'How far a true average may be from a sample’s. Chance: 0.05 for 95% sure.' },
  { name: 'CORREL', args: 'range, range', about: 'How closely two ranges move together, from -1 to 1.' },
  { name: 'RSQ', args: 'range, range', about: 'How much of one range a straight line through the other explains, from 0 to 1.' },
  { name: 'SLOPE', args: 'range, by range', about: 'How much the first range goes up for each 1 in the second.' },
  { name: 'INTERCEPT', args: 'range, by range', about: 'Where a straight line through the ranges starts, at 0.' },
  { name: 'T.DIST.2T', args: 't, degrees of freedom', about: 'The chance of a t this far from 0, either way.' },
  { name: 'T.DIST.RT', args: 't, degrees of freedom', about: 'The chance of a t above this one.' },
  { name: 'T.INV.2T', args: 'chance, degrees of freedom', about: 'The t with this chance of being further from 0, either way.' },
  { name: 'F.DIST.RT', args: 'F, degrees above, degrees below', about: 'The chance of an F above this one.' },
  { name: 'CHISQ.DIST.RT', args: 'chi-squared, degrees of freedom', about: 'The chance of a chi-squared above this one.' },
  { name: 'BETA.INV', args: 'chance, alpha, beta', about: 'The value a beta distribution is below with this chance.' },
  { name: 'PRODUCT', args: 'numbers…', about: 'Multiplies the numbers.' },
  { name: 'LARGE', args: 'range, k', about: 'The k-th largest number.' },
  { name: 'SMALL', args: 'range, k', about: 'The k-th smallest number.' },
  { name: 'SQRT', args: 'number', about: 'The square root.' },
  { name: 'POWER', args: 'number, power', about: 'The number raised to a power.' },
  { name: 'MOD', args: 'number, divisor', about: 'What is left after dividing.' },
  { name: 'INT', args: 'number', about: 'Rounds down to a whole number.' },
  { name: 'CEILING', args: 'number, [step]', about: 'Rounds up to a multiple of the step.' },
  { name: 'FLOOR', args: 'number, [step]', about: 'Rounds down to a multiple of the step.' },
  { name: 'PI', args: '', about: 'The number π.' },
  { name: 'SIGN', args: 'number', about: '1, 0 or -1 for its sign.' },
  { name: 'LEFT', args: 'text, [count]', about: 'The first characters.' },
  { name: 'RIGHT', args: 'text, [count]', about: 'The last characters.' },
  { name: 'MID', args: 'text, start, count', about: 'Characters from the middle.' },
  { name: 'FIND', args: 'find, in text, [start]', about: 'Where text appears, minding capitals.' },
  { name: 'SEARCH', args: 'find, in text, [start]', about: 'Where text appears, not minding capitals.' },
  { name: 'SUBSTITUTE', args: 'text, old, new, [which]', about: 'Puts new text in place of old.' },
  { name: 'PROPER', args: 'text', about: 'Capitals At The Start Of Each Word.' },
  { name: 'REPT', args: 'text, times', about: 'The text repeated.' },
  { name: 'TEXTJOIN', args: 'between, skip empty, texts…', about: 'Joins text with something between.' },
  { name: 'VALUE', args: 'text', about: 'Text as a number.' },
  { name: 'TEXT', args: 'value, pattern', about: 'A number or a date written your way: TEXT(A2, "d mmm yyyy").' },
  { name: 'EXACT', args: 'text, text', about: 'True when the two are the same, capitals too.' },
  { name: 'VLOOKUP', args: 'find, table, column, [nearest]', about: 'Finds a row by its first cell and gives one of its cells.' },
  { name: 'HLOOKUP', args: 'find, table, row, [nearest]', about: 'Finds a column by its top cell and gives one of its cells.' },
  { name: 'XLOOKUP', args: 'find, in, give, [if not found]', about: 'Finds a value in one range and gives the matching cell of another.' },
  { name: 'MATCH', args: 'find, range, [kind]', about: 'Where a value is in a range.' },
  { name: 'INDEX', args: 'range, row, [column]', about: 'The cell at a row and column of a range.' },
  { name: 'ROW', args: '[cell]', about: 'The number of a row, or of the one the formula is in.' },
  { name: 'COLUMN', args: '[cell]', about: 'The number of a column, or of the one the formula is in.' },
  { name: 'ROWS', args: 'range', about: 'How many rows a range has.' },
  { name: 'COLUMNS', args: 'range', about: 'How many columns a range has.' },
  { name: 'TODAY', args: '', about: "Today's date." },
  { name: 'NOW', args: '', about: 'The date and time now.' },
  { name: 'DATE', args: 'year, month, day', about: 'A date from its parts.' },
  { name: 'YEAR', args: 'date', about: 'The year of a date.' },
  { name: 'MONTH', args: 'date', about: 'The month of a date.' },
  { name: 'DAY', args: 'date', about: 'The day of the month.' },
  { name: 'WEEKDAY', args: 'date, [type]', about: 'The day of the week, Sunday 1 (type 2: Monday 1).' },
  { name: 'DAYS', args: 'end, start', about: 'Days between two dates.' },
  { name: 'EDATE', args: 'date, months', about: 'The date so many months later.' },
  { name: 'EOMONTH', args: 'date, months', about: 'The last day of the month so many months later.' },
  { name: 'DATEDIF', args: 'start, end, "Y" | "M" | "D"', about: 'Whole years, months or days between two dates.' },
  { name: 'NETWORKDAYS', args: 'start, end, [days off]', about: 'Work days between two dates, both counted.' },
  { name: 'WORKDAY', args: 'start, days, [days off]', about: 'The date so many work days later.' },
  { name: 'WEEKNUM', args: 'date, [type]', about: 'The week of the year (type 21: as calendars in Europe count).' },
  { name: 'ISOWEEKNUM', args: 'date', about: 'The week of the year, as calendars in Europe count.' },
  { name: 'DATEVALUE', args: 'text', about: 'Text as a date.' },
  { name: 'TIME', args: 'hour, minute, second', about: 'A time from its parts.' },
  { name: 'HOUR', args: 'time', about: 'The hour of a time.' },
  { name: 'MINUTE', args: 'time', about: 'The minutes of a time.' },
  { name: 'SECOND', args: 'time', about: 'The seconds of a time.' },
  { name: 'TIMEVALUE', args: 'text', about: 'Text as a time.' },
  { name: 'PMT', args: 'rate, periods, now, [left], [at start]', about: 'The payment each period on a loan (paid out is negative).' },
  { name: 'PV', args: 'rate, periods, payment, [left], [at start]', about: 'What a run of payments is worth today.' },
  { name: 'FV', args: 'rate, periods, payment, [now], [at start]', about: 'What savings come to at the end.' },
  { name: 'NPER', args: 'rate, payment, now, [left], [at start]', about: 'How many periods a loan or saving takes.' },
  { name: 'RATE', args: 'periods, payment, now, [left], [at start], [guess]', about: 'The rate per period that makes the payments add up.' },
  { name: 'NPV', args: 'rate, amounts…', about: 'What later amounts are worth today, the first a period from now.' },
  { name: 'IRR', args: 'amounts, [guess]', about: 'The rate at which the amounts are worth nothing today.' },
  { name: 'SPARKLINE', args: 'range, ["line" | "column" | "winloss"]', about: 'A little chart of the range, drawn in the cell.' },
];

/** The Formulas tab's function library, by kind, as Excel's ribbon has it. Every function is in one group. */
export const FUNCTION_GROUPS: readonly { label: string; names: readonly string[] }[] = [
  { label: 'Logical', names: ['IF', 'IFS', 'IFERROR', 'IFNA', 'SWITCH', 'AND', 'OR', 'NOT', 'XOR', 'ISBLANK', 'ISNUMBER', 'ISTEXT', 'ISERROR'] },
  { label: 'Text', names: ['CONCATENATE', 'TEXTJOIN', 'LEFT', 'RIGHT', 'MID', 'LEN', 'FIND', 'SEARCH', 'SUBSTITUTE', 'TRIM', 'UPPER', 'LOWER', 'PROPER', 'REPT', 'VALUE', 'TEXT', 'EXACT'] },
  { label: 'Date', names: ['TODAY', 'NOW', 'DATE', 'YEAR', 'MONTH', 'DAY', 'WEEKDAY', 'DAYS', 'DATEDIF', 'EDATE', 'EOMONTH', 'WORKDAY', 'NETWORKDAYS', 'WEEKNUM', 'ISOWEEKNUM', 'DATEVALUE', 'TIME', 'HOUR', 'MINUTE', 'SECOND', 'TIMEVALUE'] },
  { label: 'Lookup', names: ['XLOOKUP', 'VLOOKUP', 'HLOOKUP', 'INDEX', 'MATCH', 'ROW', 'COLUMN', 'ROWS', 'COLUMNS'] },
  { label: 'Maths', names: ['SUM', 'SUMIF', 'SUMIFS', 'SUBTOTAL', 'SUMPRODUCT', 'PRODUCT', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'INT', 'CEILING', 'FLOOR', 'MOD', 'ABS', 'SIGN', 'SQRT', 'POWER', 'PI'] },
  { label: 'Finance', names: ['PMT', 'PV', 'FV', 'NPER', 'RATE', 'NPV', 'IRR'] },
  { label: 'Statistics', names: ['AVERAGE', 'AVERAGEIF', 'AVERAGEIFS', 'MEDIAN', 'MIN', 'MAX', 'MAXIFS', 'MINIFS', 'LARGE', 'SMALL', 'COUNT', 'COUNTA', 'COUNTBLANK', 'COUNTIF', 'COUNTIFS', 'STDEV', 'STDEVP', 'VAR', 'VARP', 'DEVSQ', 'PERCENTILE', 'QUARTILE', 'T.TEST', 'F.TEST', 'CHISQ.TEST', 'CONFIDENCE.T', 'CORREL', 'RSQ', 'SLOPE', 'INTERCEPT', 'T.DIST.2T', 'T.DIST.RT', 'T.INV.2T', 'F.DIST.RT', 'CHISQ.DIST.RT', 'BETA.INV', 'SPARKLINE'] },
];

/** The function name being typed just before the caret in a formula, if any ("=SU" gives "SU"). */
export function typingFunction(text: string, caret: number): { start: number; word: string } | null {
  if (!text.startsWith('=')) return null;
  const m = /[A-Za-z]+(?:\.[A-Za-z0-9]*)*$/.exec(text.slice(0, caret));
  if (!m) return null;
  const before = text[m.index - 1];
  if (before !== undefined && !/[=(,+\-*/^&<>: ]/.test(before)) return null;
  if (/[\w(]/.test(text[caret] ?? '')) return null;
  return { start: m.index, word: m[0] };
}

/** Whether a click on a cell now would put its reference into the formula: right after =, an operator, ( or a comma. */
export const wantsRef = (text: string, caret: number) => text.startsWith('=') && /[=(,+\-*/^&<>:]\s*$/.test(text.slice(0, caret));

/** Where Ctrl+arrow lands from (`r`,`c`): the edge of the block of filled cells, or the next filled cell past a gap. */
export function jump(cells: readonly (readonly string[])[], r: number, c: number, dr: number, dc: number, maxR: number, maxC: number): { r: number; c: number } {
  const filled = (y: number, x: number) => (cells[y]?.[x] ?? '') !== '';
  const inside = (y: number, x: number) => y >= 0 && x >= 0 && y <= maxR && x <= maxC;
  let y = r;
  let x = c;
  if (filled(y, x) && inside(y + dr, x + dc) && filled(y + dr, x + dc)) {
    while (inside(y + dr, x + dc) && filled(y + dr, x + dc)) { y += dr; x += dc; }
    return { r: y, c: x };
  }
  y += dr; x += dc;
  while (inside(y, x) && !filled(y, x)) { y += dr; x += dc; }
  if (!inside(y, x)) return { r: Math.max(0, Math.min(maxR, y - dr)), c: Math.max(0, Math.min(maxC, x - dc)) };
  return { r: y, c: x };
}

/** The cells a quick formula (Σ) works over, and where its answer goes: below a column of numbers, or after a row. */
export function quickTarget(cells: readonly (readonly string[])[], values: readonly (readonly string[])[], sel: Range): { over: Range; at: { r: number; c: number } } | null {
  const num = (r: number, c: number) => numberIn(values[r]?.[c] ?? '') !== null;
  if (sel.r0 !== sel.r1 || sel.c0 !== sel.c1) {
    if (sel.c0 === sel.c1 || sel.r1 - sel.r0 >= sel.c1 - sel.c0) {
      let r = sel.r1 + 1;
      while ((cells[r]?.[sel.c0] ?? '') !== '') r++;
      return { over: { ...sel, c1: sel.c0 }, at: { r, c: sel.c0 } };
    }
    let c = sel.c1 + 1;
    while ((cells[sel.r0]?.[c] ?? '') !== '') c++;
    return { over: { ...sel, r1: sel.r0 }, at: { r: sel.r0, c } };
  }
  // One cell: the numbers just above it, or else just left of it.
  const { r0: r, c0: c } = sel;
  let top = r;
  while (top > 0 && num(top - 1, c)) top--;
  if (top < r) return { over: { r0: top, c0: c, r1: r - 1, c1: c }, at: { r, c } };
  let left = c;
  while (left > 0 && num(r, left - 1)) left--;
  if (left < c) return { over: { r0: r, c0: left, r1: r, c1: c - 1 }, at: { r, c } };
  return null;
}

/** A formula finished as spreadsheets finish one on Enter: an open quote and open brackets closed. */
export function closeFormula(text: string): string {
  if (!text.startsWith('=')) return text;
  let depth = 0;
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '(') depth++;
    else if (!quoted && ch === ')') depth = Math.max(0, depth - 1);
  }
  return text + (quoted ? '"' : '') + ')'.repeat(depth);
}

/** Whether the last used row is a footer (a total worked out over the rows above), which a sort leaves where it is. */
export function hasFooter(cells: readonly (readonly string[])[]): boolean {
  const last = cells[cells.length - 1] ?? [];
  return cells.length > 2 && last.some((t) => t.startsWith('=') && /[A-Za-z]+\d+:[A-Za-z]+\d+/.test(t));
}

/**
 * Every cell that holds the words looked for, row by row as a person reads: what the cell shows, or the formula behind
 * it, matched without regard to case.
 */
export function findCells(cells: readonly (readonly string[])[], values: readonly (readonly string[])[], query: string): { r: number; c: number }[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const out: { r: number; c: number }[] = [];
  const rows = Math.max(cells.length, values.length);
  for (let r = 0; r < rows; r++) {
    const cols = Math.max(cells[r]?.length ?? 0, values[r]?.length ?? 0);
    for (let c = 0; c < cols; c++) {
      const shown = (values[r]?.[c] ?? '').toLowerCase();
      const raw = (cells[r]?.[c] ?? '').toLowerCase();
      if (shown.includes(q) || (raw.startsWith('=') && raw.includes(q))) out.push({ r, c });
    }
  }
  return out;
}

/** A range written as A1:C7 (or one cell), or null when it is not one. */
export function parseRange(text: string): Range | null {
  const m = /^\s*\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?\s*$/.exec(text);
  if (!m) return null;
  const a = { r: Number(m[2]) - 1, c: columnIndex(m[1]!) };
  const b = m[3] ? { r: Number(m[4]) - 1, c: columnIndex(m[3]) } : a;
  return a.r < 0 || b.r < 0 ? null : rangeOf(a, b);
}

/**
 * A sheet chart's numbers, read from the sheet's shown values: the range's first column names the categories and its
 * first row the series, as sheets.write describes. Null when the range holds no numbers to draw.
 */
export function chartData(range: string, values: readonly (readonly string[])[]): { categories: string[]; series: { name: string; values: (number | null)[] }[] } | null {
  const g = parseRange(range);
  if (!g || g.r1 <= g.r0 || g.c1 <= g.c0) return null;
  const at = (r: number, c: number) => values[r]?.[c] ?? '';
  const categories: string[] = [];
  for (let r = g.r0 + 1; r <= g.r1; r++) categories.push(at(r, g.c0));
  const series: { name: string; values: (number | null)[] }[] = [];
  for (let c = g.c0 + 1; c <= g.c1; c++) {
    const nums: (number | null)[] = [];
    for (let r = g.r0 + 1; r <= g.r1; r++) nums.push(numberIn(at(r, c)));
    series.push({ name: at(g.r0, c) || columnName(c), values: nums });
  }
  return series.some((s) => s.values.some((v) => v !== null)) ? { categories, series } : null;
}

/** How an empty cell is listed in a filter, as Excel's "(Blanks)". */
export const BLANKS = '(Blanks)';

/** The values a column's filter lists: each shown value once, in order (numbers by size), with blanks last. */
export function filterChoices(values: readonly (readonly string[])[], col: number, from: number, to: number): string[] {
  const seen = new Set<string>();
  for (let r = from; r <= to; r++) seen.add((values[r]?.[col] ?? '').trim() || BLANKS);
  const all = [...seen];
  const blanks = all.includes(BLANKS);
  const rest = all.filter((v) => v !== BLANKS);
  const nums = rest.every((v) => worthOf(v) !== null);
  rest.sort((a, b) => (nums ? worthOf(a)! - worthOf(b)! : a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })));
  return blanks ? [...rest, BLANKS] : rest;
}

/**
 * The rows a filter hides, as Excel's AutoFilter: each filtered column lists the values it hides, and a row between
 * `from` and `to` showing one of them in that column is hidden. Rows outside (the header, a total row) always show.
 */
export function hiddenRows(values: readonly (readonly string[])[], filters: Readonly<Record<number, readonly string[]>>, from: number, to: number): Set<number> {
  const out = new Set<number>();
  const cols = Object.entries(filters).map(([c, hide]) => [Number(c), new Set(hide)] as const).filter(([, hide]) => hide.size > 0);
  if (cols.length === 0) return out;
  for (let r = from; r <= to; r++) {
    if (cols.some(([c, hide]) => hide.has((values[r]?.[c] ?? '').trim() || BLANKS))) out.add(r);
  }
  return out;
}

/** The next row from `r` going `dr` (1 or -1) that is not hidden, within 0 and `max`; `r` itself when there is none. */
export function nextShownRow(r: number, dr: number, hidden: ReadonlySet<number>, max: number): number {
  let at = r + dr;
  while (at >= 0 && at <= max && hidden.has(at)) at += dr;
  return at < 0 || at > max ? r : at;
}

/**
 * Replace, as Excel's Find and Replace (Ctrl+H): every place `query` appears in a cell's contents (a formula's text
 * too), ignoring case, becomes `by`. `only` limits it to one cell (Replace); without it, every cell (Replace all).
 */
export function replaceIn(cells: readonly (readonly string[])[], query: string, by: string, only?: { r: number; c: number }): { row: number; col: number; text: string }[] {
  const q = query.trim();
  if (!q) return [];
  const find = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const out: { row: number; col: number; text: string }[] = [];
  cells.forEach((row, r) => row.forEach((text, c) => {
    if (only && (only.r !== r || only.c !== c)) return;
    const next = text.replace(find, () => by);
    if (next !== text) out.push({ row: r, col: c, text: next });
  }));
  return out;
}

/** The kinds of SPARKLINE, as Google Sheets draws them. */
export type SparkKind = 'line' | 'column' | 'winloss';
/** A cell's `=SPARKLINE(range, [kind])`: the range on this sheet and the kind (line when left out). */
export function sparklineOf(formula: string): { range: Range; kind: SparkKind } | null {
  const m = /^=\s*SPARKLINE\(\s*([$A-Za-z0-9:]+)\s*(?:,\s*"(line|column|winloss)"\s*)?\)\s*$/i.exec(formula);
  const range = m ? parseRange(m[1]!) : null;
  return range ? { range, kind: (m![2]?.toLowerCase() ?? 'line') as SparkKind } : null;
}

/**
 * What a sparkline draws, in a box `w` × `h`: a line's path, or a bar per value (columns from the zero line; win/loss
 * up for above zero, down for below, all the same height). Empty and text cells are left out.
 */
export function sparkShape(values: readonly (number | null)[], kind: SparkKind, w: number, h: number): { line?: string; bars?: { x: number; y: number; w: number; h: number; low: boolean }[] } {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length === 0) return {};
  const r = (n: number) => Math.round(n * 100) / 100;
  if (kind === 'line') {
    const lo = Math.min(...nums), hi = Math.max(...nums), span = hi - lo || 1;
    const step = nums.length > 1 ? w / (nums.length - 1) : 0;
    const pts = nums.map((v, i) => `${r(i * step)},${r(hi === lo ? h / 2 : h - ((v - lo) / span) * h)}`);
    return { line: `M${pts.join('L')}` };
  }
  const slot = w / nums.length, bw = Math.max(1, slot * 0.7);
  if (kind === 'winloss') {
    return { bars: nums.filter((v) => v !== 0).length ? nums.map((v, i) => ({ x: r(i * slot + (slot - bw) / 2), y: v >= 0 ? 0 : h / 2, w: r(bw), h: v === 0 ? 0 : h / 2, low: v < 0 })).filter((b) => b.h > 0) : [] };
  }
  const lo = Math.min(0, ...nums), hi = Math.max(0, ...nums), span = hi - lo || 1;
  const zero = h - ((0 - lo) / span) * h;
  return { bars: nums.map((v, i) => { const top = h - ((Math.max(v, 0) - lo) / span) * h, bottom = h - ((Math.min(v, 0) - lo) / span) * h; return { x: r(i * slot + (slot - bw) / 2), y: r(v >= 0 ? top : zero), w: r(bw), h: r(Math.max(bottom - top, 0)), low: v < 0 }; }) };
}

/**
 * Excel's current region: the block of filled cells around (r, c), grown until the rows and columns just outside it
 * are empty (Ctrl+A in a table, and what Format as Table takes when one cell is chosen). Null on an empty cell.
 */
export function regionAround(values: readonly (readonly string[])[], r: number, c: number): Range | null {
  const filled = (y: number, x: number) => y >= 0 && x >= 0 && (values[y]?.[x] ?? '').trim() !== '';
  if (!filled(r, c)) return null;
  const g = { r0: r, c0: c, r1: r, c1: c };
  for (let grew = true; grew;) {
    grew = false;
    const rowHas = (y: number) => { for (let x = g.c0 - 1; x <= g.c1 + 1; x++) if (filled(y, x)) return true; return false; };
    const colHas = (x: number) => { for (let y = g.r0 - 1; y <= g.r1 + 1; y++) if (filled(y, x)) return true; return false; };
    // All the rows there are first: looking down a column costs the block's height, so it isn't done again at every row.
    while (g.r0 > 0 && rowHas(g.r0 - 1)) g.r0--;
    while (rowHas(g.r1 + 1)) g.r1++;
    if (g.c0 > 0 && colHas(g.c0 - 1)) { g.c0--; grew = true; }
    if (colHas(g.c1 + 1)) { g.c1++; grew = true; }
  }
  return g;
}
