import { useMemo, useState } from 'react';
import { Button } from '../../../ui/Button';
import { Dialog } from '../../../ui/Dialog';
import { Select, TextField } from '../../../ui/Field';
import type { NbCell, NbLang } from '../code-notebook';
import { casesCell, goalsOf, MOST_CASES, spanOf, spread, type Span } from './notebook-cases';
import { numbersOf } from './notebook-numbers';

const NONE = '-';
interface Row { name: string; from: string; to: string; count: string }

/** One or two of a cell's numbers, how far each goes, and what to look at: a new cell then works it out for every mix. */
export function TryCases({ cells, id, lang, onClose, onMake }: { cells: readonly NbCell[]; id: string; lang: NbLang; onClose: () => void; onMake: (goal: string, cell: NbCell) => void }) {
  const cell = cells.find((c) => c.id === id);
  const numbers = useMemo(() => numbersOf(cell?.source ?? '', lang), [cell?.source, lang]);
  const goals = useMemo(() => goalsOf(cells, id), [cells, id]);
  const row = (name: string, count: number): Row => { const n = numbers.find((x) => x.name === name); if (!n) return { name: NONE, from: '', to: '', count: '' }; const s = spanOf(n, count); return { name, from: String(s.from), to: String(s.to), count: String(count) }; };
  const [rows, setRows] = useState<Row[]>(() => [row(numbers[0]?.name ?? NONE, 12), row(numbers[1]?.name ?? NONE, 8)]);
  const [goal, setGoal] = useState(goals.at(-1)?.id ?? '');
  const used = rows.filter((r) => r.name !== NONE);
  const spans = used.map((r): Span => ({ name: r.name, from: Number(r.from), to: Number(r.to), count: Number(r.count) }));
  const right = used.length > 0 && spans.every((s, i) => used[i]!.from.trim() && used[i]!.to.trim() && Number.isFinite(s.from) && Number.isFinite(s.to) && s.from < s.to && s.count >= 2 && s.count <= 40);
  const many = right ? spans.reduce((n, s) => n * spread(s).length, 1) : 0;
  const made = right && many <= MOST_CASES ? casesCell(cells, id, goal, spans.length === 1 ? [spans[0]!] : [spans[0]!, spans[1]!], lang) : null;
  const set = (i: number, next: Partial<Row>) => setRows((all) => all.map((r, k) => (k === i ? { ...r, ...next } : r)));
  const says = !right ? 'Each needs a smaller and a larger number, and 2 to 40 values.' : many > MOST_CASES ? `That is ${many} cases. ${MOST_CASES} is the most at once.` : made ? `${many} cases, in a new cell you can read and change.` : 'These cells can’t be put together. Text over several lines is one reason.';
  return (
    <Dialog open wide onOpenChange={(o) => { if (!o) onClose(); }} title="Try many cases"
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!made} onClick={() => { if (made) onMake(goal, made); }}>Try them</Button></>}>
      <div className="try-cases">
        {rows.map((r, i) => ((i === 0 || numbers.length > 1) && (
          <fieldset key={i} aria-label={i ? 'And' : 'Change'}>
            <Select label={i ? 'And' : 'Change'} value={r.name} onChange={(name) => set(i, row(name, i ? 8 : 12))}
              choices={[...(i ? [{ value: NONE, label: 'Nothing else' }] : []), ...numbers.filter((n) => n.name !== rows[1 - i]?.name).map((n) => ({ value: n.name, label: n.label.toLowerCase() === n.name.toLowerCase() ? n.name : `${n.name} (${n.label.toLowerCase()})` }))]} />
            {r.name !== NONE && <><TextField label="From" inputMode="decimal" value={r.from} onChange={(from) => set(i, { from })} />
              <TextField label="To" inputMode="decimal" value={r.to} onChange={(to) => set(i, { to })} />
              <TextField label="Values" inputMode="numeric" value={r.count} onChange={(count) => set(i, { count })} /></>}
          </fieldset>
        )))}
        <Select label="Look at" value={goal} onChange={setGoal} choices={goals.map((g) => ({ value: g.id, label: g.name }))} />
        <p className="try-cases-count" role="status">{says}</p>
      </div>
    </Dialog>
  );
}
