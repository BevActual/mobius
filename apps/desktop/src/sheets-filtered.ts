import { useEffect, useState } from 'react';
import { isNotesFailure, type SheetData } from '@mobius/shared';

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
 * A sheet's values as its filter leaves them: SUBTOTAL counts only the rows in view, and so does what looks at one.
 * The filter is this window's alone, so the core works these out beside the workbook. After a change the last ones stay
 * until the new ones are in, so a total never shows the hidden rows for a moment.
 */
export function useFiltered(data: SheetData | null, hidden: ReadonlySet<number>): SheetData['values'] {
  const [over, setOver] = useState<Filtered | null>(null);
  useEffect(() => {
    const ask = window.mobius.sheets?.filtered;
    if (!data || !ask || hidden.size === 0) { setOver(null); return undefined; }
    let gone = false;
    void ask(data.workbook, data.sheet, runsOf(hidden)).then((got) => {
      // Worked out from a newer sheet than this one: that sheet asks for itself.
      if (gone || isNotesFailure(got) || got.version !== data.version) return;
      setOver(got.values.length ? { place: placeOf(data), values: got.values.map(([r, c, shown]) => ({ r, c, typed: data.cells[r]?.[c] ?? '', shown })) } : null);
    });
    return () => { gone = true; };
  }, [data, hidden]);
  return data ? laidOver(data, hidden.size ? over : null) : [];
}
