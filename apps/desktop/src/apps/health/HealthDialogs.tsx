import { useEffect, useState, type ReactNode } from 'react';
import type { HealthFood } from '@mobius/shared';
import { Button, Checkbox, Dialog, TextField } from '../../ui';
import { DAYS, newId, type Goals, type Happened, type HealthRecord, type NumberRow, type Planned, type Routine, type SetRow, type Tracked } from './health-format';
import { exerciseOf } from './health-exercises';
import type { Found, Read } from './health-import';
import { clockOf, dateOf, dayWords, history, lengthWords, numberWords, readings, records, setWords, timeWords, weightUnit, whole, workoutsOf, type Workout } from './health-logic';
import { Amount, HealthIcon } from './health-parts';
import { ExerciseList } from './HealthWorkouts';

const X = ({ label, onClick }: { label: string; onClick: () => void }) => <button type="button" className="health-x" aria-label={label} title={label} onClick={onClick}><HealthIcon name="close" /></button>;
const Sheet = ({ title, about, onClose, children, actions, wide }: { title: string; about?: ReactNode; onClose: () => void; children?: ReactNode; actions?: ReactNode; wide?: boolean }) => <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={title} {...(about ? { description: about } : {})} className="health-dialog" {...(wide ? { wide } : {})} actions={actions ?? <Button kind="primary" onClick={onClose}>Done</Button>}>{children}</Dialog>;

/** Under this many calories a day a goal is something to set with a doctor, not here. */
export const LEAST_KCAL = 1200;
export function GoalsDialog({ goals, onClose, onSave }: { goals: Goals; onClose: () => void; onSave: (g: Goals) => void }) {
  const [now, setNow] = useState<Goals>(goals), low = now.kcal !== undefined && now.kcal < LEAST_KCAL;
  const row = (id: 'kcal' | 'protein' | 'carbs' | 'fat', name: string, unit: string) => <label key={id}><span>{name}</span><Amount label={name} value={now[id]} placeholder="None" onSet={(v) => { const { [id]: _was, ...rest } = now; setNow(v ? { ...rest, [id]: Math.round(v) } : rest); }} /><small>{unit}</small></label>;
  const from = (now.protein ?? 0) * 4 + (now.carbs ?? 0) * 4 + (now.fat ?? 0) * 9;
  return (
    <Sheet title="Your goals" about="What you want in a day. Leave out what you don’t want to count: Health then shows what you ate, not what is left." onClose={onClose} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={low} onClick={() => onSave(now)}>Save</Button></>}>
      <div className="health-form">{row('kcal', 'Calories', 'a day')}{row('protein', 'Protein', 'g')}{row('carbs', 'Carbs', 'g')}{row('fat', 'Fat', 'g')}</div>
      {low ? <p className="health-small" role="alert">Under {whole(LEAST_KCAL)} calories a day most people can’t get what their body needs. That is something to work out with a doctor or a dietitian, so it can’t be set here.</p>
        : now.protein && now.carbs && now.fat ? <p className="health-small">Those three come to about {whole(from)} calories.</p> : null}
    </Sheet>
  );
}

/** One tracked number: a new reading at the top, the ones there were under it. */
export function NumberDialog({ tracked, rows, date, today, onClose, onAdd, onRemove, onDrop }: { tracked: Tracked; rows: readonly NumberRow[]; date: string; today: string; onClose: () => void; onAdd: (r: NumberRow) => void; onRemove: (r: NumberRow) => void; /** Stop tracking it. */ onDrop: () => void }) {
  const mine = [...readings(rows, tracked.id)].reverse(), [value, setValue] = useState(''), [second, setSecond] = useState(''), [on, setOn] = useState(date), [most, setMost] = useState(30);
  const sleep = tracked.unit === 'min', hm = /^(\d+)(?:[:h ]+(\d+))?/.exec(value.trim()), a = sleep ? (/[:h ]\s*\d/.test(value.trim()) && hm ? Number(hm[1]) * 60 + Number(hm[2] ?? 0) : Number(value.replace(',', '.').replace(/h.*/, '')) * 60) : Number(value.replace(',', '.')), ok = value.trim() !== '' && Number.isFinite(a) && a > 0 && (!tracked.two || Number(second) > 0);
  const add = () => { if (!ok) return; onAdd({ date: on, time: on === today ? clockOf(new Date()) : '', what: tracked.id, value: Math.round(a * 100) / 100, ...(tracked.two ? { second: Number(second) } : {}), unit: tracked.unit, from: '' }); setValue(''); setSecond(''); };
  return (
    <Sheet title={tracked.name} onClose={onClose} actions={<><Button kind="quiet" onClick={onDrop}>Stop tracking</Button><Button kind="primary" onClick={onClose}>Done</Button></>}>
      <form className="health-reading" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input autoFocus className="health-amount" data-wide aria-label={sleep ? 'Hours slept' : tracked.name} placeholder={sleep ? '7:20' : tracked.two ? '118' : '0'} value={value} onChange={(e) => setValue(e.target.value)} />{tracked.two && <>/<input className="health-amount" data-wide aria-label={`${tracked.name}, second number`} placeholder="76" value={second} onChange={(e) => setSecond(e.target.value)} /></>}<span>{sleep ? 'hours' : tracked.unit}</span>
        <input type="date" aria-label="Day" value={on} max={today} onChange={(e) => { if (e.target.value) setOn(e.target.value); }} /><Button type="submit" disabled={!ok}>Add</Button>
      </form>
      {mine.length > 0 && <ul className="health-readings">{mine.slice(0, most).map((r, i) => <li key={`${r.date}${r.time}${i}`}><b>{numberWords(r)}</b><span>{dayWords(r.date, today)}{r.time ? `, ${timeWords(r.time)}` : ''}{r.from ? `, from ${r.from}` : ''}</span><X label={`Delete ${numberWords(r)}`} onClick={() => onRemove(r)} /></li>)}</ul>}
      {mine.length > most && <button type="button" className="health-link" onClick={() => setMost(most + 100)}>Show more</button>}
    </Sheet>
  );
}

const IDEAS: readonly Tracked[] = [{ id: 'heart', name: 'Resting heart rate', unit: '' }, { id: 'pressure', name: 'Blood pressure', unit: '', two: true }, { id: 'waist', name: 'Waist', unit: 'in' }, { id: 'fat', name: 'Body fat', unit: '%' }, { id: 'water', name: 'Water', unit: 'cups' }, { id: 'weight', name: 'Weight', unit: 'lb' }, { id: 'steps', name: 'Steps', unit: '' }, { id: 'sleep', name: 'Sleep', unit: 'min' }];
export function TrackDialog({ record, onClose, onAdd }: { record: HealthRecord; onClose: () => void; onAdd: (t: Tracked) => void }) {
  const [name, setName] = useState(''), [unit, setUnit] = useState(''), there = record.numbers.some((n) => n.name.toLowerCase() === name.trim().toLowerCase());
  return (
    <Sheet title="Track any number" onClose={onClose} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!name.trim() || there} onClick={() => onAdd({ id: newId('n'), name: name.trim(), unit: unit.trim() })}>Track it</Button></>}>
      <div className="health-form"><TextField label="What" value={name} onChange={setName} placeholder="Waist" /><TextField label="Counted in" value={unit} onChange={setUnit} placeholder="in, cups, out of 10" /></div>
      <p className="health-chips">{IDEAS.filter((i) => !record.numbers.some((n) => n.id === i.id)).map((i) => <button key={i.id} type="button" onClick={() => onAdd(i)}>{i.name}</button>)}</p>
    </Sheet>
  );
}

const DAY_NAME: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
export function RoutineDialog({ routine, isNew, record, onClose, onSave, onDelete }: { routine: Routine; isNew: boolean; record: HealthRecord; onClose: () => void; onSave: (r: Routine) => void; onDelete: () => void }) {
  const [now, setNow] = useState(routine), [adding, setAdding] = useState(''), unit = weightUnit(record);
  const put = (i: number, p: Partial<Planned>, drop?: keyof Planned) => setNow({ ...now, exercises: now.exercises.map((e, k) => { if (k !== i) return e; const next = { ...e, ...p }; if (drop) delete next[drop]; return next; }) });
  const add = () => { const n = adding.trim(); if (!n) return; const known = exerciseOf(n); const timed = /plank|wall sit|hollow hold|side plank/i.test(n) || known?.muscle === 'Cardio'; setNow({ ...now, exercises: [...now.exercises, { name: known?.name ?? n, sets: timed ? (known?.muscle === 'Cardio' ? 1 : 3) : 3, ...(timed ? { seconds: known?.muscle === 'Cardio' ? 600 : 45 } : { reps: 8 }) }] }); setAdding(''); };
  const move = (i: number, by: number) => { const l = [...now.exercises], [e] = l.splice(i, 1); l.splice(i + by, 0, e!); setNow({ ...now, exercises: l }); };
  return (
    <Sheet wide title={isNew ? 'New routine' : now.name || 'Routine'} onClose={onClose} actions={<>{!isNew && <Button kind="quiet" onClick={onDelete}>Delete</Button>}<Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!now.name.trim()} onClick={() => onSave({ ...now, name: now.name.trim() })}>Save</Button></>}>
      <TextField label="Name" value={now.name} onChange={(name) => setNow({ ...now, name })} placeholder="Upper body" />
      <fieldset className="health-days"><legend>Planned on</legend>{DAYS.map((d) => <button key={d} type="button" aria-pressed={now.days?.includes(d) ?? false} onClick={() => { const on = now.days?.includes(d), days = DAYS.filter((x) => (x === d ? !on : now.days?.includes(x))); const { days: _was, ...rest } = now; setNow(days.length ? { ...rest, days } : rest); }}>{DAY_NAME[d]}</button>)}</fieldset>
      {now.exercises.length > 0 && <table className="health-plan"><thead><tr><th>Exercise</th><th>Warm-up</th><th>Sets</th><th>Reps</th><th>{unit}</th><th>Rest</th><th /></tr></thead><tbody>{now.exercises.map((e, i) => (
        <tr key={i}><td>{e.name}{i + 1 < now.exercises.length && <Checkbox label="In turn with the next" checked={e.with === now.exercises[i + 1]!.name} onChange={(on) => (on ? put(i, { with: now.exercises[i + 1]!.name }) : put(i, {}, 'with'))} />}</td>
          <td><Amount label={`Warm-up sets of ${e.name}`} value={e.warmup} placeholder="0" onSet={(v) => (v ? put(i, { warmup: Math.min(5, Math.round(v)) }) : put(i, {}, 'warmup'))} /></td>
          <td><Amount label={`Sets of ${e.name}`} value={e.sets} onSet={(v) => put(i, { sets: Math.min(20, Math.max(1, Math.round(v ?? 1))) })} /></td>
          <td>{e.seconds ? <><Amount label={`Seconds of ${e.name}`} value={e.seconds} onSet={(v) => put(i, { seconds: Math.round(v ?? 45) || 45 })} /> s</> : <Amount label={`Reps of ${e.name}`} value={e.reps} onSet={(v) => put(i, { reps: Math.round(v ?? 8) || 8 })} />}</td>
          <td><Amount label={`Weight for ${e.name}`} value={e.weight} placeholder="Last" onSet={(v) => (v ? put(i, { weight: v }) : put(i, {}, 'weight'))} /></td>
          <td><Amount label={`Rest after ${e.name}, seconds`} value={e.rest} placeholder="90" onSet={(v) => (v ? put(i, { rest: Math.round(v) }) : put(i, {}, 'rest'))} /></td>
          <td><button type="button" className="health-x" aria-label={`Move ${e.name} up`} title="Up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button><X label={`Take out ${e.name}`} onClick={() => setNow({ ...now, exercises: now.exercises.filter((_, k) => k !== i) })} /></td></tr>
      ))}</tbody></table>}
      <form className="health-add-exercise" onSubmit={(e) => { e.preventDefault(); add(); }}><HealthIcon name="plus" /><input aria-label="Add an exercise" placeholder="Add an exercise" list="health-routine-names" value={adding} onChange={(e) => setAdding(e.target.value)} /><ExerciseList id="health-routine-names" record={record} />{adding.trim() && <Button type="submit">Add</Button>}</form>
      {now.exercises.length > 0 && <p className="health-small">With no weight here, a set starts with what you lifted the last time.</p>}
    </Sheet>
  );
}

export function WorkoutDialog({ workout, today, onClose, onDelete, onRoutine }: { workout: Workout; today: string; onClose: () => void; onDelete: () => void; onRoutine: () => void }) {
  const names = [...new Set(workout.sets.map((s) => s.exercise))], far = (s: SetRow) => (s.distance ? `${s.distance} ${s.far}${s.seconds ? `, ${lengthWords(s.seconds / 60)}` : ''}` : setWords({ weight: s.weight ?? 0, reps: s.reps ?? 0, ...(s.seconds ? { seconds: s.seconds } : {}) }, s.unit));
  return (
    <Sheet title={workout.name} about={[dayWords(workout.date, today), timeWords(workout.start), workout.minutes ? lengthWords(workout.minutes) : ''].filter(Boolean).join(', ')} onClose={onClose} actions={<><Button kind="quiet" onClick={onDelete}>Delete</Button>{workout.sets.some((s) => s.reps) && <Button onClick={onRoutine}>Make a routine of it</Button>}<Button kind="primary" onClick={onClose}>Done</Button></>}>
      <dl className="health-past">{names.map((n) => <div key={n}><dt>{n}</dt><dd>{workout.sets.filter((s) => s.exercise === n).map((s, i) => <span key={i}>{far(s)}{/^warm/i.test(s.set) ? ', warm-up' : ''}</span>)}{workout.sets.find((s) => s.exercise === n && s.note)?.note}</dd></div>)}</dl>
    </Sheet>
  );
}
export function AllWorkoutsDialog({ happened, today, onClose, onOpen }: { happened: Happened; today: string; onClose: () => void; onOpen: (key: string) => void }) {
  const all = workoutsOf(happened.sets).reverse(), [most, setMost] = useState(60);
  return <Sheet title="All workouts" about={`${whole(all.length)} written down.`} onClose={onClose}><ul className="health-readings">{all.slice(0, most).map((w) => <li key={w.key}><button type="button" onClick={() => onOpen(w.key)}><b>{w.name}</b><span>{dayWords(w.date, today)}{w.minutes ? `, ${lengthWords(w.minutes)}` : ''}</span></button></li>)}</ul>{all.length > most && <button type="button" className="health-link" onClick={() => setMost(most + 200)}>Show more</button>}</Sheet>;
}
export function RecordsDialog({ record, happened, today, onClose, onPast }: { record: HealthRecord; happened: Happened; today: string; onClose: () => void; onPast: (name: string) => void }) {
  const unit = weightUnit(record);
  return <Sheet title="All records" about="The heaviest set of each exercise." onClose={onClose}><ul className="health-readings">{records(happened.sets, record, unit).map((r) => <li key={r.name}><button type="button" onClick={() => onPast(r.name)}><b>{r.name}</b><span>{setWords(r.best, unit)}, {dayWords(r.date, today)}</span></button></li>)}</ul></Sheet>;
}
export function PastDialog({ name, record, happened, today, onClose }: { name: string; record: HealthRecord; happened: Happened; today: string; onClose: () => void }) {
  const unit = weightUnit(record);
  return <Sheet title={name} onClose={onClose}><dl className="health-past">{history(happened.sets, name, unit).reverse().slice(0, 60).map((d) => <div key={d.date}><dt>{dayWords(d.date, today)}</dt><dd>{d.sets.map((s, i) => <span key={i}>{setWords(s, unit)}</span>)}</dd></div>)}</dl></Sheet>;
}

/** A walk, a run, an hour of yoga: something with a length and maybe a distance. */
export function MovedDialog({ date, today, record, onClose, onAdd }: { date: string; today: string; record: HealthRecord; onClose: () => void; onAdd: (s: SetRow) => void }) {
  const [what, setWhat] = useState('Walk'), [minutes, setMinutes] = useState<number | undefined>(30), [far, setFar] = useState<number | undefined>(), [on, setOn] = useState(date), unit = record.units === 'us' ? 'mi' : 'km', name = exerciseOf(what)?.name ?? what.trim();
  return (
    <Sheet title="A walk, a run or something else" onClose={onClose} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!name || !(minutes || far)} onClick={() => onAdd({ date: on, start: on === today ? clockOf(new Date(Date.now() - (minutes ?? 0) * 60_000)) : '', minutes: Math.round(minutes ?? 0), workout: name, exercise: name, set: '1', unit: '', ...(minutes ? { seconds: Math.round(minutes * 60) } : {}), ...(far ? { distance: far } : {}), far: far ? unit : '', note: '' })}>Add</Button></>}>
      <div className="health-form"><label><span>What</span><input aria-label="What" list="health-moves" value={what} onChange={(e) => setWhat(e.target.value)} /><datalist id="health-moves">{['Walk', 'Run', 'Cycle', 'Swim', 'Hike', 'Row', 'Yoga', 'Elliptical', 'Dance', 'Tennis', 'Climbing'].map((x) => <option key={x} value={x} />)}</datalist></label>
        <label><span>For</span><Amount label="Minutes" value={minutes} onSet={setMinutes} /><small>minutes</small></label><label><span>How far</span><Amount label="Distance" value={far} placeholder="–" onSet={setFar} /><small>{unit}</small></label><label><span>Day</span><input type="date" aria-label="Day" max={today} value={on} onChange={(e) => { if (e.target.value) setOn(e.target.value); }} /></label></div>
    </Sheet>
  );
}

/** Look a food up in the table and add as much of it as there was. */
export function FindFoodDialog({ hide, onClose, onAdd }: { hide: boolean; onClose: () => void; onAdd: (food: HealthFood, grams: number) => void }) {
  const [words, setWords] = useState(''), [found, setFound] = useState<HealthFood[]>([]), [open, setOpen] = useState<HealthFood | null>(null), [grams, setGrams] = useState(100);
  useEffect(() => { let live = true; const t = setTimeout(() => { if (words.trim().length < 2) setFound([]); else void window.mobius.health?.foods(words).then((r) => { if (live) setFound(r); }); }, 120); return () => { live = false; clearTimeout(t); }; }, [words]);
  const per = (f: HealthFood, id: string, g: number) => { const v = f.per100[id]; return v === undefined ? '?' : whole((v * g) / 100); };
  return (
    <Sheet title="Find a food" onClose={onClose} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!open || grams <= 0} onClick={() => open && onAdd(open, grams)}>Add</Button></>}>
      <TextField label="Food" value={words} onChange={(v) => { setWords(v); setOpen(null); }} placeholder="Greek yogurt" />
      <ul className="health-readings">{found.map((f) => <li key={f.id} data-open={open?.id === f.id || undefined}><button type="button" aria-pressed={open?.id === f.id} onClick={() => { setOpen(f); setGrams(f.grams); }}><b>{f.name}</b><span>{f.one}{hide ? '' : `, ${per(f, 'kcal', f.grams)} calories`}</span></button></li>)}</ul>
      {words.trim().length > 1 && !found.length && <p className="health-small">Nothing by that name is in the table. It has everyday foods, not brands.</p>}
      {open && <div className="health-form"><label><span>How much</span><Amount label="Grams" value={grams} onSet={(v) => setGrams(v ?? 0)} /><small>g</small></label><p className="health-chips">{open.weights.slice(0, 5).map((w) => <button key={w.word} type="button" onClick={() => setGrams(w.grams)}>{w.word}, {whole(w.grams)} g</button>)}</p><p className="health-small">{hide ? '' : `${per(open, 'kcal', grams)} calories, `}{per(open, 'protein', grams)} g protein, {per(open, 'carbs', grams)} g carbs, {per(open, 'fat', grams)} g fat.</p></div>}
    </Sheet>
  );
}

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${whole(n)} ${many}`);
/** What a file holds, before any of it is brought in. */
export function BringInDialog({ file, read, progress, fresh, onClose, onBring }: { file: string; read: Read | null; progress: number; fresh: { food: number; sets: number; numbers: number } | null; onClose: () => void; onBring: (f: Found) => void }) {
  if (!read) return <Sheet title={`Reading ${file}`} about={`${progress > 1e6 ? `${whole(progress / 1e6)} MB so far. ` : ''}A long history takes a minute. It is read on this computer and sent nowhere.`} onClose={onClose} actions={<Button onClick={onClose}>Cancel</Button>} />;
  if ('problem' in read) return <Sheet title="That file wasn’t brought in" about={read.problem} onClose={onClose} />;
  const dates = [...read.food, ...read.sets, ...read.numbers].map((r) => r.date), first = dates.reduce((a, b) => (b < a ? b : a), dates[0] ?? ''), n = fresh ? fresh.food + fresh.sets + fresh.numbers : 0, workouts = workoutsOf(read.sets).length, today = dateOf(new Date());
  return (
    <Sheet title={`From ${read.from}`} about={dates.length ? `Goes back to ${dayWords(first, today)}. What you have already is not brought in twice.` : 'There was nothing in this file to bring in.'} onClose={onClose} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!n} onClick={() => onBring(read)}>{n || !dates.length ? 'Bring it in' : 'Nothing new'}</Button></>}>
      <ul className="health-readings">{read.food.length > 0 && <li><b>{count(read.food.length, 'food', 'foods')}</b><span>{count(new Set(read.food.map((f) => f.date)).size, 'day', 'days')}</span></li>}{workouts > 0 && <li><b>{count(workouts, 'workout', 'workouts')}</b><span>{count(read.sets.length, 'set', 'sets')}</span></li>}{read.tracks.map((t) => { const r = read.numbers.filter((x) => x.what === t.id); return <li key={t.id}><b>{t.name}</b><span>{count(r.length, t.id === 'steps' || t.id === 'sleep' ? 'day' : 'reading', t.id === 'steps' || t.id === 'sleep' ? 'days' : 'readings')}</span></li>; })}</ul>
      {read.note && <p className="health-small">{read.note}</p>}
    </Sheet>
  );
}
