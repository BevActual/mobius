import { useMemo, useState } from 'react';
import { Button, Dialog, Select, TextField } from '../../ui';
import { parseRange, rangeName, type Range } from './sheets-view';
import { PIVOT_SUMMARIES, pivotCells, pivotFields, pivotTitle, type PivotSpec, type PivotSummary } from './sheets-pivot';

/**
 * Insert › PivotTable: the table (found around the chosen cell), the column down the side, one across the top if
 * wanted, and what to work out; Create puts the pivot on a new sheet as formulas that follow the data.
 */
export function SheetPivotDialog({ sheet, values, table, onCreate, onClose }: {
  sheet: string;
  values: readonly (readonly string[])[];
  /** The table around the chosen cell, to begin with. */
  table: Range | null;
  /** Puts the cells on a new sheet; false when that failed (the message is shown by the app). */
  onCreate: (title: string, cells: string[][]) => Promise<boolean>;
  onClose: () => void;
}) {
  const [where, setWhere] = useState(table ? rangeName(table) : '');
  const range = parseRange(where.trim());
  const fields = useMemo(() => (range ? pivotFields(values, range) : []), [values, range?.r0, range?.c0, range?.r1, range?.c1]); // eslint-disable-line react-hooks/exhaustive-deps
  // Begin with the first column of words down the side and the last column of numbers summed, as Excel suggests.
  const numeric = (c: number) => !!range && values.slice(range.r0 + 1, range.r1 + 1).some((row) => /^-?[\d.,]+%?$/.test((row[range.c0 + c] ?? '').trim()));
  const [rows, setRows] = useState(() => { const f = range ? pivotFields(values, range) : []; const i = f.findIndex((_, c) => !numeric(c)); return Math.max(0, i); });
  const [columns, setColumns] = useState<number | null>(null);
  const [value, setValue] = useState<number | null>(() => { const f = range ? pivotFields(values, range) : []; for (let c = f.length - 1; c >= 0; c--) if (numeric(c)) return c; return null; });
  const [summary, setSummary] = useState<PivotSummary>(() => (value === null ? 'count' : 'sum'));
  const [error, setError] = useState<string | null>(null);
  const spec: PivotSpec = { rows: Math.min(rows, Math.max(0, fields.length - 1)), columns: columns !== null && columns < fields.length && columns !== rows ? columns : null, value: value !== null && value < fields.length ? value : null, summary: value === null ? 'count' : summary };
  const create = async () => {
    if (!range) { setError('Give the table as cells, like A1:D20.'); return; }
    const made = pivotCells(sheet, values, range, spec);
    if ('error' in made) { setError(made.error); return; }
    if (await onCreate(pivotTitle(fields, spec), made)) onClose();
  };
  const choices = fields.map((f, i) => ({ value: String(i), label: f }));
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="PivotTable" className="sheet-pivot-dialog"
      description="Sum, count or average a table by the values in its columns. The pivot goes on a new sheet, and its numbers follow changes to the table."
      actions={<><Button kind="quiet" onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!range || fields.length === 0} onClick={() => void create()}>Create</Button></>}>
      <form className="sheet-rule-form" aria-label="New pivot table" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <TextField label="Table" value={where} onChange={(v) => { setWhere(v); setError(null); }} spellCheck={false} />
        {fields.length > 0 && (
          <>
            <Select label="Rows" value={String(spec.rows)} onChange={(v: string) => setRows(Number(v))} choices={choices} />
            <Select label="Columns" value={spec.columns === null ? '' : String(spec.columns)} onChange={(v: string) => setColumns(v === '' ? null : Number(v))} choices={[{ value: '', label: 'None' }, ...choices.filter((c) => Number(c.value) !== spec.rows)]} />
            <Select label="Values" value={spec.value === null ? '' : String(spec.value)} onChange={(v: string) => setValue(v === '' ? null : Number(v))} choices={[{ value: '', label: 'None (count rows)' }, ...choices]} />
            {spec.value !== null && <Select label="Summarize by" value={spec.summary} onChange={(v: PivotSummary) => setSummary(v)} choices={PIVOT_SUMMARIES.map((s) => ({ value: s.id, label: s.label }))} />}
          </>
        )}
        {error && <p className="sheet-pivot-error" role="alert">{error}</p>}
      </form>
    </Dialog>
  );
}
