import { useEffect, useMemo, useState } from 'react';
import type { SheetLayer } from './maps-format';
import type { City } from './maps-geo';
import { rowsOf, scaleOf, type Row, type Scale } from './maps-sheet';

export interface Shown { layer: SheetLayer; heads: string[]; rows: Row[]; without: number; scale: Scale | null; problem?: string }
/** The sheets a map shows, read as they are now and again whenever one changes. */
export function useSheets(layers: readonly SheetLayer[], cities: readonly City[]): Shown[] {
  const [read, setRead] = useState<Record<string, string[][] | string>>({}), which = JSON.stringify([...new Set(layers.map((l) => JSON.stringify([l.workbook, l.sheet])))]);
  useEffect(() => {
    let still = true;
    const all = (JSON.parse(which) as string[]).map((k) => [k, ...(JSON.parse(k) as [string, string])] as const);
    const load = async (only?: string | null) => { for (const [key, workbook, sheet] of all) { if (only && only !== workbook) continue; const r = await window.mobius.sheets?.read(workbook, sheet); if (!still) return; setRead((was) => ({ ...was, [key]: r && 'values' in r ? r.values : (r?.message ?? 'Sheets is not available.') })); } };
    void load();
    const off = all.length ? window.mobius.sheets?.onChanged((c) => void load(c.workbook)) : undefined;
    return () => { still = false; off?.(); };
  }, [which]);
  return useMemo(() => layers.map((layer) => {
    const got = read[JSON.stringify([layer.workbook, layer.sheet])];
    if (!Array.isArray(got)) return { layer, heads: [], rows: [], without: 0, scale: null, ...(got ? { problem: got } : {}) };
    const { rows, without } = rowsOf(layer, got, cities);
    return { layer, heads: (got[0] ?? []).filter(Boolean), rows, without, scale: layer.color ? scaleOf(rows.flatMap((r) => (r.value === null ? [] : [r.value]))) : null };
  }), [layers, read, cities]);
}
