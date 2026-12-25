import { useMemo, useState } from 'react';
import { Button, Checkbox, Dialog, Segmented, Select, TextField } from '../../ui';
import { parseRange, rangeName, type Range } from './sheets-view';
import { pivotFields } from './sheets-pivot';
import { compareGuess, compareSheet, isNumbers, type CompareSpec } from './sheets-compare';

type Made = Exclude<ReturnType<typeof compareSheet>, { error: string }>;

/**
 * Add › Compare groups: the table (found around the chosen cell), and which numbers belong to which group. Compare puts
 * the answer on a new sheet, in words and as formulas that follow the data.
 */
export function SheetCompareDialog({ sheet, values, table, onCreate, onClose }: {
  sheet: string;
  values: readonly (readonly string[])[];
  /** The table around the chosen cell, to begin with. */
  table: Range | null;
  /** Puts the comparison on a new sheet; false when that failed (the message is shown by the app). */
  onCreate: (made: Made) => Promise<boolean>;
  onClose: () => void;
}) {
  const [where, setWhere] = useState(table ? rangeName(table) : '');
  const range = parseRange(where.trim());
  const shape = range ? rangeName(range) : '';
  const fields = useMemo(() => (range ? pivotFields(values, range) : []), [values, shape]); // eslint-disable-line react-hooks/exhaustive-deps
  const numbers = useMemo(() => (range ? fields.map((_, c) => c).filter((c) => isNumbers(values, range, c)) : []), [values, fields]); // eslint-disable-line react-hooks/exhaustive-deps
  const guess = useMemo<CompareSpec>(() => (range ? compareGuess(values, range) : { shape: 'columns', columns: [], paired: false }), [values, shape]); // eslint-disable-line react-hooks/exhaustive-deps
  // What was chosen for this table; another table begins again from what it looks like.
  const [picked, setPicked] = useState<{ shape: string; spec: CompareSpec } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const spec = picked?.shape === shape ? picked.spec : guess;
  const choose = (next: CompareSpec) => { setPicked({ shape, spec: next }); setError(null); };
  const compare = async () => {
    if (!range) { setError('Give the table as cells, like A1:D20.'); return; }
    const made = compareSheet(sheet, values, range, spec);
    if ('error' in made) { setError(made.error); return; }
    if (await onCreate(made)) onClose();
  };
  const choices = fields.map((f, i) => ({ value: String(i), label: f }));
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Compare groups" className="sheet-pivot-dialog"
      description="See whether the averages of two or more groups really differ, or only by chance. The answer goes on a new sheet and follows changes to the table."
      actions={<><Button kind="quiet" onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!range || fields.length === 0} onClick={() => void compare()}>Compare</Button></>}>
      <form className="sheet-rule-form" aria-label="Groups to compare" onSubmit={(e) => { e.preventDefault(); void compare(); }}>
        <TextField label="Table" value={where} onChange={(v) => { setWhere(v); setError(null); }} spellCheck={false} />
        {fields.length > 0 && (
          <>
            <Segmented label="How the groups are kept" wide value={spec.shape} onChange={(v) => choose(v === 'named'
              ? { shape: 'named', group: fields.findIndex((_, c) => !numbers.includes(c)) < 0 ? 0 : fields.findIndex((_, c) => !numbers.includes(c)), value: numbers.at(-1) ?? fields.length - 1 }
              : { shape: 'columns', columns: numbers, paired: false })}
              choices={[{ value: 'named', label: 'A column names them' }, { value: 'columns', label: 'A column each' }]} />
            {spec.shape === 'named' ? (
              <>
                <Select label="Groups" value={String(spec.group)} onChange={(v: string) => choose({ ...spec, group: Number(v) })} choices={choices} />
                <Select label="Numbers" value={String(spec.value)} onChange={(v: string) => choose({ ...spec, value: Number(v) })} choices={choices} />
              </>
            ) : (
              <>
                <div className="sheet-compare-columns" role="group" aria-label="Columns to compare">
                  {numbers.map((c) => (
                    <Checkbox key={c} label={fields[c]!} checked={spec.columns.includes(c)}
                      onChange={(on) => choose({ ...spec, columns: numbers.filter((x) => (x === c ? on : spec.columns.includes(x))) })} />
                  ))}
                  {numbers.length === 0 && <p>This table has no columns of numbers.</p>}
                </div>
                {spec.columns.length === 2 && <Checkbox label="Each row is the same thing measured twice" checked={spec.paired} onChange={(paired) => choose({ ...spec, paired })} />}
              </>
            )}
          </>
        )}
        {error && <p className="sheet-pivot-error" role="alert">{error}</p>}
      </form>
    </Dialog>
  );
}
