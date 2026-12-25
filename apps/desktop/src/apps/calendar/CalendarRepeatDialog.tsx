import { useState } from 'react';
import { Button, DateField, Dialog, Segmented, Select, TextField } from '../../ui';
import { readRule, ruleWords, writeRule, type RuleFreq } from '../../common/time/calendar-rule';
import { isoDay, localDate } from '../../common/time/calendar-view';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const UNITS: readonly { id: RuleFreq; one: string; many: string }[] = [
  { id: 'DAILY', one: 'day', many: 'days' }, { id: 'WEEKLY', one: 'week', many: 'weeks' },
  { id: 'MONTHLY', one: 'month', many: 'months' }, { id: 'YEARLY', one: 'year', many: 'years' },
];

/** A custom repeat for an event, as Apple Calendar and Google offer it: every N units, on chosen days for weeks, and
 *  when it ends (never, on a day, after a number of times). `start` is the event's first day (YYYY-MM-DD). */
export function CalendarRepeatDialog({ rule, start, onClose, onSet }: { rule: string | null; start: string; onClose: () => void; onSet: (rule: string) => void }) {
  const was = rule ? readRule(rule) : null;
  const startDay = (localDate(start).getDay() + 6) % 7;
  const [freq, setFreq] = useState<RuleFreq>(was?.freq ?? 'WEEKLY');
  const [n, setN] = useState(String(was?.interval ?? 1));
  const [days, setDays] = useState<number[]>(was?.days.length ? was.days : [startDay]);
  const [ends, setEnds] = useState<'never' | 'on' | 'after'>(was?.count ? 'after' : was?.until ? 'on' : 'never');
  const [until, setUntil] = useState(was?.until ?? isoDay(new Date(localDate(start).getFullYear(), localDate(start).getMonth() + 3, localDate(start).getDate())));
  const [count, setCount] = useState(String(was?.count ?? 10));
  const every = Number(n);
  const times = Number(count);
  const everyOk = Number.isInteger(every) && every >= 1 && every <= 99;
  const timesOk = ends !== 'after' || (Number.isInteger(times) && times >= 1 && times <= 999);
  const untilOk = ends !== 'on' || until >= start.slice(0, 10);
  const made = everyOk && timesOk && untilOk && !(freq === 'WEEKLY' && days.length === 0)
    ? writeRule({ freq, interval: every, days: freq === 'WEEKLY' && !(days.length === 1 && days[0] === startDay) ? days : [], until: ends === 'on' ? until : null, count: ends === 'after' ? times : null })
    : null;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Custom repeat" className="cal-repeat-dialog"
      description={made ? `${ruleWords(made)}.` : 'Choose how often it comes back.'}
      actions={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button kind="primary" disabled={!made} onClick={() => { if (made) { onSet(made); onClose(); } }}>Set repeat</Button>
      </>}>
      <div className="cal-repeat-every">
        <span>Every</span>
        <TextField label="How many" hideLabel inputMode="numeric" value={n} onChange={setN} error={everyOk ? undefined : 'Type a number from 1 to 99.'} />
        <Select label="Unit" hideLabel value={freq} onChange={setFreq} choices={UNITS.map((u) => ({ value: u.id, label: every === 1 ? u.one : u.many }))} />
      </div>
      {freq === 'WEEKLY' && (
        <div className="cal-repeat-days" role="group" aria-label="On">
          {DAY_NAMES.map((name, i) => (
            <button key={name} type="button" className="chip" aria-pressed={days.includes(i)} aria-label={name} title={name}
              onClick={() => setDays((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i].sort((a, b) => a - b)))}>{name.slice(0, 2)}</button>
          ))}
        </div>
      )}
      <Segmented label="Ends" wide value={ends} onChange={setEnds} choices={[{ value: 'never', label: 'Never' }, { value: 'on', label: 'On a day' }, { value: 'after', label: 'After' }]} />
      {ends === 'on' && <DateField label="Ends on" value={localDate(until)} onChange={(d) => { if (d) setUntil(isoDay(d)); }} />}
      {ends === 'after' && <TextField label="Times" inputMode="numeric" value={count} onChange={setCount} unit={times === 1 ? 'time' : 'times'} error={timesOk ? undefined : 'Type a number from 1 to 999.'} />}
      {!untilOk && <p className="ui-field-error" role="alert">It can’t end before it starts.</p>}
    </Dialog>
  );
}
