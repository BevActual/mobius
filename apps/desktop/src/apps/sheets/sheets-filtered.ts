import { useEffect, useMemo, useState } from 'react';
import { isNotesFailure, type SheetData } from '@mobius/shared';

/** A sheet's own things kept on this device, by "workbook/sheet". */
export function readKept<T>(key: string): Record<string, T> {
  try { const v: unknown = JSON.parse(window.localStorage.getItem(key) ?? '{}'); return typeof v === 'object' && v !== null ? v as Record<string, T> : {}; } catch { return {}; }
}
export function writeKept<T>(key: string, place: string, value: T | undefined) {
  try {
    const all = readKept<T>(key);
    if (value === undefined) delete all[place]; else all[place] = value;
    window.localStorage.setItem(key, JSON.stringify(all));
  } catch { /* Not kept. */ }
}
/** Each sheet's filter: each filtered column with the values it hides. */
export const FILTERS_KEY = 'mobius.sheets.filters';
/** What was being typed in a cell when it couldn't be put in (the cell is protected, or the write failed): it is there, still being typed, when the sheet is next shown. */
export const TYPING_KEY = 'mobius.sheets.typing';
type Filter = Record<number, string[]>;

/** The filters, and words not yet put in, go along when a sheet or a workbook (no sheet given) is renamed, and go when it is taken away. */
export function filtersFollow(from: { workbook: string; sheet?: string }, to: { workbook: string; sheet?: string } | null) {
  for (const key of [FILTERS_KEY, TYPING_KEY]) for (const [place, kept] of Object.entries(readKept<unknown>(key))) {
    const sheet = place.startsWith(`${from.workbook}/`) ? place.slice(from.workbook.length + 1) : null;
    if (sheet === null || (from.sheet !== undefined && sheet !== from.sheet)) continue;
    writeKept(key, place, undefined);
    if (to) writeKept(key, `${to.workbook}/${to.sheet ?? sheet}`, kept);
  }
}

/** The filters that hide something on a workbook's other sheets, by sheet: this one may count what is on them. */
export function otherFilters(data: Pick<SheetData, 'workbook' | 'sheet' | 'sheets'>): Record<string, Filter> {
  const all = readKept<Filter>(FILTERS_KEY);
  const out: Record<string, Filter> = {};
  for (const sheet of data.sheets) {
    const hides = Object.entries(all[`${data.workbook}/${sheet}`] ?? {}).filter(([, hide]) => hide.length > 0);
    if (sheet !== data.sheet && hides.length) out[sheet] = Object.fromEntries(hides);
  }
  return out;
}

/** Rows as runs of first and last, for the core. */
export function runsOf(rows: ReadonlySet<number>): [number, number][] {
  const out: [number, number][] = [];
  for (const r of [...rows].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && last[1] === r - 1) last[1] = r; else out.push([r, r]);
  }
  return out;
}

/** What cells come to while rows are hidden, each with what was typed in it when that was worked out. */
type Filtered = { place: string; values: { r: number; c: number; typed: string; shown: string }[] };
const placeOf = (data: SheetData) => `${data.workbook}/${data.sheet}`;

/** The sheet's values with the filtered ones over them; a cell typed in since keeps its own. */
export function laidOver(data: SheetData, over: Filtered | null): SheetData['values'] {
  if (!over || over.place !== placeOf(data)) return data.values;
  const values = [...data.values];
  for (const { r, c, typed, shown } of over.values) {
    if (data.cells[r]?.[c] !== typed || !values[r]) continue;
    values[r] = values[r] === data.values[r] ? [...values[r]!] : values[r]!;
    values[r]![c] = shown;
  }
  return values;
}

/**
 * A sheet's values as the workbook's filters leave them: SUBTOTAL counts only the rows in view, on this sheet or
 * another, and so does what looks at one. Filters are this device's alone, so the core works these out beside the
 * workbook. After a change the last ones stay until the new ones are in, so a total never shows the hidden rows for a
 * moment.
 */
export function useFiltered(data: SheetData | null, hidden: ReadonlySet<number>): SheetData['values'] {
  const [over, setOver] = useState<Filtered | null>(null);
  // A filter changed in another window.
  const [told, setTold] = useState(0);
  useEffect(() => {
    const heard = (e: StorageEvent) => { if (e.key === FILTERS_KEY) setTold((n) => n + 1); };
    window.addEventListener('storage', heard);
    return () => window.removeEventListener('storage', heard);
  }, []);
  const others = useMemo(() => (data ? otherFilters(data) : {}), [data, told]); // eslint-disable-line react-hooks/exhaustive-deps
  const any = hidden.size > 0 || Object.keys(others).length > 0;
  useEffect(() => {
    const ask = window.mobius.sheets?.filtered;
    if (!data || !ask || !any) { setOver(null); return undefined; }
    let gone = false;
    void ask(data.workbook, data.sheet, runsOf(hidden), others).then((got) => {
      // Worked out from a newer sheet than this one: that sheet asks for itself.
      if (gone || isNotesFailure(got) || got.version !== data.version) return;
      setOver(got.values.length ? { place: placeOf(data), values: got.values.map(([r, c, shown]) => ({ r, c, typed: data.cells[r]?.[c] ?? '', shown })) } : null);
    });
    return () => { gone = true; };
  }, [data, hidden, others, any]);
  return data ? laidOver(data, any ? over : null) : [];
}
