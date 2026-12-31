import { useState } from 'react';
import { Segmented } from '../../ui';
import type { Happened, HealthRecord, NumberRow, Tracked } from './health-format';
import { addDays, atNoon, averaged, daysTo, history, inUnit, isCardio, kept, latest, lengthWords, numberWords, readings, sum, weightUnit, whole, workoutsOf } from './health-logic';
import { exerciseName } from './health-exercises';
import { Box, DayBars, HealthIcon, LineGraph } from './health-parts';

type Span = 'month' | 'quarter' | 'year';
const DAYS_IN: Record<Span, number> = { month: 30, quarter: 91, year: 365 };
const short = (d: string) => atNoon(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export function HealthTrends({ record, happened, today, onNumber, onTrack, onPast }: { record: HealthRecord; happened: Happened; today: string; onNumber: (id: string) => void; onTrack: () => void; onPast: (name: string) => void }) {
  const [span, setSpan] = useState<Span>('quarter'), [shown, setShown] = useState('weight');
  const has = (id: string) => happened.numbers.some((n) => n.what === id);
  const main: Tracked | undefined = record.numbers.find((n) => n.id === shown && has(n.id)) ?? record.numbers.find((n) => has(n.id));
  const from = addDays(today, -DAYS_IN[span]), unit = main?.unit ?? '';
  const rows: NumberRow[] = main ? readings(happened.numbers, main.id).filter((r) => r.date >= from && r.date <= today).map((r) => ({ ...r, value: inUnit(r.value, r.unit, unit), unit })) : [];
  const smooth = averaged(rows), change = smooth.length > 1 ? smooth.at(-1)!.value - smooth[0]!.value : 0, last = main ? latest(happened.numbers, main.id) : undefined, isWeight = main?.id === 'weight';
  const amount = (v: number) => numberWords({ value: Number(v.toFixed(1)), unit });
  const two = daysTo(today, 14), food = kept(happened.food), eatenDays = two.map((d) => { const r = food.filter((x) => x.date === d); return { date: d, value: r.length ? sum(r, record.hideCalories ? 'protein' : 'kcal') : null }; });
  const slept = two.map((d) => { const r = readings(happened.numbers, 'sleep').filter((n) => n.date === d).at(-1); return { date: d, value: r ? r.value : null }; });
  const mean = (l: readonly { value: number | null }[]) => { const v = l.flatMap((x) => (x.value === null ? [] : [x.value])); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  // The lift done on the most days is the one worth a line.
  const lifted = new Map<string, Set<string>>();
  for (const s of happened.sets) if (s.weight) { const n = exerciseName(s.exercise); lifted.set(n, (lifted.get(n) ?? new Set()).add(s.date)); }
  const lift = [...lifted].sort((a, b) => b[1].size - a[1].size)[0]?.[0], lb = weightUnit(record), past = lift ? history(happened.sets, lift, lb).slice(-20).map((d) => ({ date: d.date, value: d.best.weight })) : [];
  const eatAvg = mean(eatenDays), sleepAvg = mean(slept), ticks = Array.from({ length: 4 }, (_, i) => addDays(from, Math.round((DAYS_IN[span] / 4) * i)));
  const cardio = workoutsOf(happened.sets).filter((w) => w.date > addDays(today, -7) && isCardio(w, record)).reduce((n, w) => n + w.minutes, 0);
  return (
    <div className="health-one health-trends">
      <header className="health-head">
        <div><p className="health-over">{main ? `${main.name}, since ${short(rows[0]?.date ?? from)}` : 'Trends'}</p>
          <strong className="health-big">{last ? <>{numberWords({ ...last, value: Number(inUnit(last.value, last.unit, unit).toFixed(1)), unit: unit === 'min' ? 'min' : '' })}{unit && unit !== 'min' && <small> {unit}</small>}</> : 'Nothing yet'}</strong>
          <p className="health-under">{rows.length > 1 ? `${Math.abs(change) < 0.05 ? 'About the same.' : `${change < 0 ? 'Down' : 'Up'} ${amount(Math.abs(change))}.`} The line is the average, the dots are ${isWeight ? 'your weigh-ins' : 'what you wrote down'}.` : rows.length ? 'One more and there is a line to draw.' : main ? 'Nothing in this time.' : 'Type “weight 180” on Today, add any number you keep an eye on, or bring in a file from Apple Health.'}</p></div>
        {main && <Segmented<Span> label="How far back" value={span} onChange={setSpan} choices={[{ value: 'month', label: 'Month' }, { value: 'quarter', label: '3 months' }, { value: 'year', label: 'Year' }]} />}
      </header>
      {rows.length > 0 && main && <><LineGraph tall label={`${main.name} over time, now ${amount(rows.at(-1)!.value)}`} points={rows} line={smooth} from={from} to={today} tone={isWeight ? 'lift' : main.id === 'sleep' ? 'sleep' : main.id === 'steps' ? 'go' : 'lift'} words={(p) => `${amount(p.value)}, ${short(p.date)}`} /><p className="health-ticks" aria-hidden="true">{ticks.map((d) => <span key={d}>{short(d)}</span>)}<span>Today</span></p></>}
      <div className="health-trio">
        <Box title={record.hideCalories ? 'Protein a day' : 'Calories a day'} more="last two weeks"><strong>{eatAvg === null ? 'Nothing yet' : `${whole(eatAvg)}${record.hideCalories ? ' g' : ''}`}</strong>{eatAvg !== null && <DayBars label={`${record.hideCalories ? 'Protein' : 'Calories'} a day, ${whole(eatAvg)} on average`} days={eatenDays} tone="food" words={(p) => `${whole(p.value)}, ${short(p.date)}`} />}</Box>
        <Box title="Sleep a night" more="last two weeks"><strong>{sleepAvg === null ? 'Nothing yet' : lengthWords(sleepAvg)}</strong>{sleepAvg !== null && <DayBars label={`Sleep a night, ${lengthWords(sleepAvg)} on average`} days={slept} tone="sleep" words={(p) => `${lengthWords(p.value)}, ${short(p.date)}`} />}</Box>
        {lift && past.length ? <Box title={lift} more="heaviest set" onMore={() => onPast(lift)}><strong>{past.at(-1)!.value} {lb}</strong><LineGraph label={`Heaviest set of ${lift}, now ${past.at(-1)!.value} ${lb}`} points={past} line={past} tone="lift" words={(p) => `${p.value} ${lb}, ${short(p.date)}`} /></Box>
          : <Box title="Moving" more="last 7 days"><strong>{cardio ? lengthWords(cardio) : 'Nothing yet'}</strong></Box>}
      </div>
      <ul className="health-numbers">
        {record.numbers.map((t) => { const r = latest(happened.numbers, t.id); return <li key={t.id} data-shown={t === main || undefined}><button type="button" aria-label={`${t.name}${r ? `, ${numberWords(r)}` : ''}`} onClick={() => (t === main || !r ? onNumber(t.id) : setShown(t.id))}><small>{t.name}</small><b data-none={!r || undefined}>{r ? numberWords(r) : 'Add'}</b></button></li>; })}
        <li><button type="button" data-new onClick={onTrack}><HealthIcon name="plus" />Track any number</button></li>
      </ul>
    </div>
  );
}
