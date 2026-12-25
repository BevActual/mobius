import { useState } from 'react';
import type { TaskRepeat } from '@mobius/shared';
import { Button, Checkbox, Dialog, Segmented, Select, TextField } from '../../ui';
import { readRepeat, repeatWords, writeRepeat, type RepeatUnit } from '../../common/time/task-repeat';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** A custom repeat, as Things and Reminders offer it: every N days, weeks, months or years (from its date, or from
 *  when it is done), or on chosen days of the week. */
export function TaskRepeatDialog({ open, repeat, onClose, onSet }: { open: boolean; repeat: TaskRepeat | null | undefined; onClose: () => void; onSet: (r: TaskRepeat) => void }) {
  const was = readRepeat(repeat);
  const [kind, setKind] = useState<'every' | 'days'>(was?.unit === 'days' ? 'days' : 'every');
  const [n, setN] = useState(String(was && was.unit !== 'days' ? was.n : 2));
  const [unit, setUnit] = useState<RepeatUnit>(was && was.unit !== 'days' ? was.unit : 'week');
  const [afterDone, setAfterDone] = useState(was?.afterDone ?? false);
  const [days, setDays] = useState<number[]>(was?.unit === 'days' ? was.days : [new Date().getDay() === 0 ? 6 : new Date().getDay() - 1]);
  const count = Number(n);
  const countOk = Number.isInteger(count) && count >= 1 && count <= 99;
  const made = kind === 'days' ? (days.length ? writeRepeat({ unit: 'days', n: 1, days, afterDone: false }) : null) : countOk ? writeRepeat({ unit, n: count, days: [], afterDone }) : null;
  const plural = count === 1 ? '' : 's';
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }} title="Custom repeat" className="task-repeat-dialog"
      description={made ? `${repeatWords(made)}.` : 'Choose how often it comes back.'}
      actions={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button kind="primary" disabled={!made} onClick={() => { if (made) { onSet(made); onClose(); } }}>Set repeat</Button>
      </>}>
      <Segmented label="Repeats" wide value={kind} onChange={setKind} choices={[{ value: 'every', label: 'Every' }, { value: 'days', label: 'On days' }]} />
      {kind === 'every' ? (
        <>
          <div className="task-repeat-every">
            <TextField label="How many" hideLabel inputMode="numeric" value={n} onChange={setN} error={countOk ? undefined : 'Type a number from 1 to 99.'} />
            <Select label="Unit" hideLabel value={unit} onChange={setUnit}
              choices={(['day', 'week', 'month', 'year'] as const).map((u) => ({ value: u, label: `${u}${plural}` }))} />
          </div>
          <Checkbox label="Count from when it’s done" checked={afterDone} onChange={setAfterDone} />
        </>
      ) : (
        <div className="task-repeat-days" role="group" aria-label="Days">
          {DAY_NAMES.map((name, i) => (
            <button key={name} type="button" className="chip" aria-pressed={days.includes(i)} aria-label={name} title={name}
              onClick={() => setDays((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i].sort((a, b) => a - b)))}>{name.slice(0, 2)}</button>
          ))}
        </div>
      )}
    </Dialog>
  );
}
