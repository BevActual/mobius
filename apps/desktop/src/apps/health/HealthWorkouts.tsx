import { withSteps } from '@mobius/shared';
import { useEffect, useState } from 'react';
import { Button } from '../../ui';
import { AskLine } from './HealthFoot';
import type { Happened, HealthRecord, Live, LiveSet, Routine } from './health-format';
import { EXERCISES, exerciseOf } from './health-exercises';
import { beats, bests, currentOf, dayWords, history, inWords, isCardio, lastTime, lengthWords, muscleOf, musclesLast, platesFor, REST, routineFor, routineMinutes, setWords, atNoon, weekOf, weightUnit, workoutsOf, type Lift } from './health-logic';
import { Amount, Bar, Box, HealthIcon, Line, LineGraph } from './health-parts';

export const exerciseChoices = (record: HealthRecord) => [...record.exercises.map((e) => e.name), ...EXERCISES.map((e) => e.name)];
export const ExerciseList = ({ id, record }: { id: string; record: HealthRecord }) => <datalist id={id}>{exerciseChoices(record).map((n) => <option key={n} value={n} />)}</datalist>;

/** Workouts with none going on: what is planned, the week, the routines, and what the last weeks held. */
export function WorkoutsAtRest({ record, happened, today, onStart, onRoutine, onNew, onEmpty, onRecords, onAll, onWorkout, onPast }: { record: HealthRecord; happened: Happened; today: string; onStart: (r: Routine) => void; onRoutine: (r: Routine) => void; onNew: () => void; onEmpty: () => void; onRecords: () => void; onAll: () => void; onWorkout: (key: string) => void; onPast: (name: string) => void }) {
  const all = workoutsOf(happened.sets), plan = routineFor(record, today), doneToday = all.some((w) => w.date === today && (!plan || w.name === plan.name)), unit = weightUnit(record);
  const muscles = musclesLast(happened.sets, record, today), most = Math.max(10, ...muscles.map((m) => m.sets)), best = bests(happened.sets, record, unit).slice(0, 2), lately = [...all].reverse().slice(0, 3);
  const next = plan ? undefined : weekOf(today).filter((d) => d > today).map((d) => ({ d, r: routineFor(record, d) })).find((x) => x.r);
  return (
    <div className="health-two" data-workouts>
      <div className="health-main">
        <header className="health-head">
          <div><p className="health-over">{plan ? (doneToday ? 'Done today' : `Today, about ${lengthWords(routineMinutes(plan))}`) : next ? `Nothing planned today. Next is ${atNoon(next.d).toLocaleDateString('en-US', { weekday: 'long' })}` : 'Today'}</p><h2>{plan?.name ?? next?.r?.name ?? (record.routines.length ? 'Pick a routine' : 'Workouts')}</h2></div>
          <ol className="health-week" aria-label="This week">{weekOf(today).map((d) => {
            const did = all.filter((w) => w.date === d), planned = d >= today ? routineFor(record, d) : undefined, done = did.length > 0 && !(planned && !did.some((w) => w.name === planned.name)), name = done ? did.at(-1)!.name : planned?.name;
            return <li key={d} aria-label={`${atNoon(d).toLocaleDateString('en-US', { weekday: 'long' })}${did.length ? `, did ${did.map((w) => w.name).join(' and ')}` : planned ? `, ${planned.name} planned` : ''}`} title={name}><small>{atNoon(d).toLocaleDateString('en-US', { weekday: 'short' })}</small><i data-is={done ? 'done' : d === today ? 'today' : planned ? 'planned' : undefined}>{done ? <HealthIcon name="check" /> : Number(d.slice(8))}</i><small>{name?.split(' ')[0] ?? ''}</small></li>;
          })}</ol>
        </header>
        <h3 className="health-title">Your routines</h3>
        {record.routines.length > 0 ? <ul className="health-routines">{[...record.routines].sort((a, b) => Number(b === plan) - Number(a === plan)).map((r) => {
          const last = [...all].reverse().find((w) => w.name === r.name);
          return <li key={r.id}><button type="button" className="health-routine" aria-label={`Change ${r.name}`} onClick={() => onRoutine(r)}><b>{r.name}</b><span>{r.exercises.map((e, i) => (i ? inWords(e.name) : e.name)).join(', ') || 'No exercises yet'}</span></button>
            {last && r !== plan && <small>{dayWords(last.date, today)}</small>}<Button kind={r === plan && !doneToday ? 'primary' : 'secondary'} aria-label={`Start ${r.name}`} onClick={() => onStart(r)}>Start</Button></li>;
        })}</ul> : <p className="health-under">A routine is a list of exercises to go through. Make one, ask Mobius for one below, or start and add exercises as you go.</p>}
        <p className="health-adds"><button type="button" className="health-link" onClick={onNew}><HealthIcon name="plus" />New routine</button><button type="button" className="health-link" onClick={onEmpty}>Start without one</button></p>
      </div>
      <div className="health-side">
        <Box title="Sets by muscle" more="last 7 days">{muscles.length ? <ul className="health-muscles">{muscles.map((m) => <li key={m.muscle}><span>{m.muscle}</span><Bar share={m.sets / most} /><small>{m.sets}</small></li>)}</ul> : <p className="health-small">No sets in the last 7 days.</p>}</Box>
        {best.length > 0 && <Box title="New bests" more="All records" onMore={onRecords}><ul>{best.map((b) => <Line key={b.name} tone="lift" icon="lift" name={b.name} about={`${dayWords(b.date, today)}, was ${setWords(b.was, unit)}`} end={setWords(b.now, unit)} onOpen={() => onPast(b.name)} />)}</ul></Box>}
        <Box title="Lately" {...(all.length > 3 ? { more: 'All workouts', onMore: onAll } : {})}>{lately.length ? <ul>{lately.map((w) => { const cardio = isCardio(w, record), s = w.sets[0]!; return <Line key={w.key} tone={cardio ? 'go' : 'lift'} icon={cardio ? 'steps' : 'lift'} name={w.name} about={[dayWords(w.date, today), cardio ? (s.distance ? `${s.distance} ${s.far}` : '') : `${w.sets.length} sets`].filter(Boolean).join(', ')} end={w.minutes ? lengthWords(w.minutes) : ''} onOpen={() => onWorkout(w.key)} />; })}</ul> : <p className="health-small">Workouts you finish are listed here.</p>}</Box>
      </div>
    </div>
  );
}

const liftOf = (s: LiveSet): Lift => ({ weight: s.weight ?? 0, reps: s.reps ?? 0, ...(s.seconds ? { seconds: s.seconds } : {}) });
/** The best there was before now, and whether today beat it. */
export function bestOf(name: string, live: Live, record: HealthRecord, happened: Happened): { lift: Lift; today: boolean; was: Lift | null } | null {
  const before = history(happened.sets, name, weightUnit(record)).map((d) => d.best).reduce<Lift | null>((a, b) => (!a || beats(b, a) ? b : a), null);
  const now = live.exercises.filter((e) => e.name === name).flatMap((e) => e.sets).filter((s) => s.done && !s.warmup).map(liftOf).reduce<Lift | null>((a, b) => (!a || beats(b, a) ? b : a), null);
  return now && (!before || beats(now, before)) ? { lift: now, today: true, was: before } : before ? { lift: before, today: false, was: null } : null;
}

/** Marks the set that is next, with what was said of it, and starts the rest. */
export function withSet(live: Live, exercise: number, set: number, patch: Partial<LiveSet> | 'toggle', now: number): Live {
  const e = live.exercises[exercise], s = e?.sets[set];
  if (!e || !s) return live;
  const { done, ...open } = s, next: LiveSet = patch === 'toggle' ? (done ? open : { ...s, done: true }) : { ...s, ...patch };
  const exercises = live.exercises.map((x, i) => (i === exercise ? { ...x, sets: x.sets.map((y, j) => (j === set ? next : y)) } : x));
  const { rest: _rest, ...still } = live;
  // Two done in turn go straight on; the rest comes after the second.
  const turn = e.with && exercises.some((x) => x.name === e.with && x.sets[set] && !x.sets[set].done);
  return !done && next.done ? { ...still, exercises, ...(turn || s.warmup ? {} : { rest: now + (e.rest ?? REST) * 1000 }) } : { ...live, exercises };
}

const planWords = (e: Live['exercises'][number], unit: string): string => { const work = e.sets.filter((s) => !s.warmup), s = work[0]; return s ? `${work.length} ${work.length === 1 ? 'set' : 'sets'} of ${s.seconds ? `${s.seconds} seconds` : (s.reps ?? '?')}${s.weight ? ` at ${s.weight} ${unit}` : ''}` : 'No sets'; };

/** A workout going on: the exercise being done is open, the others are a line each. */
export function DuringWorkout({ record, happened, live, open, onOpen, onLive, onFinish }: { record: HealthRecord; happened: Happened; live: Live; open: number | null; onOpen: (i: number) => void; onLive: (l: Live) => void; onFinish: () => void }) {
  const unit = weightUnit(record), [minutes, setMinutes] = useState(0), [adding, setAdding] = useState('');
  useEffect(() => { const tick = () => setMinutes(Math.max(0, Math.floor((Date.now() - Date.parse(live.started)) / 60_000))); tick(); const t = setInterval(tick, 10_000); return () => clearInterval(t); }, [live.started]);
  const current = currentOf(live), at = open ?? current?.exercise ?? null;
  const set = (i: number, j: number, patch: Partial<LiveSet> | 'toggle') => onLive(withSet(live, i, j, patch, Date.now()));
  const swap = (i: number, sets: LiveSet[]) => onLive({ ...live, exercises: live.exercises.map((x, k) => (k === i ? { ...x, sets } : x)) });
  const put = (i: number, j: number, key: 'weight' | 'reps' | 'seconds', v: number | undefined) => { const was = live.exercises[i]!.sets, { [key]: _old, ...rest } = was[j]!; swap(i, was.map((s, k) => (k === j ? { ...rest, ...(v ? { [key]: v } : {}) } : k > j && !s.done && !s.warmup && !was[j]!.warmup && s[key] === _old && v ? { ...s, [key]: v } : s))); };
  const add = () => { const name = adding.trim(); if (!name) return; setAdding(''); const known = exerciseOf(name)?.name ?? name, last = lastTime(happened.sets, known, unit); const from = last?.work.length ? last.work : [{ weight: 0, reps: 8 }, { weight: 0, reps: 8 }, { weight: 0, reps: 8 }] as Lift[]; onLive({ ...live, exercises: [...live.exercises, { name: known, sets: from.map((l) => ({ ...(l.weight ? { weight: l.weight } : {}), ...(l.seconds && !l.reps ? { seconds: l.seconds } : { reps: l.reps || 8 }) })) }] }); onOpen(live.exercises.length); };
  return (
    <div className="health-one health-during">
      <header className="health-head"><div><p className="health-over">{new Date(live.started).toLocaleDateString('en-US', { weekday: 'long' })}, {minutes === 0 ? 'just started' : `${lengthWords(minutes)} in`}</p><h2>{live.name}</h2></div><Button onClick={onFinish}>Finish</Button></header>
      <ol className="health-exercises">{live.exercises.map((e, i) => {
        const last = lastTime(happened.sets, e.name, unit), best = bestOf(e.name, live, record, happened), timed = e.sets.some((s) => s.seconds);
        if (i !== at) {
          const done = e.sets.filter((s) => s.done).length, lastWords = last?.work[0] ? `Last time ${last.work[0].weight ? `${last.work[0].weight} ${unit}` : last.work.map((l) => setWords(l, unit)).slice(0, 3).join(', ')}` : 'Not done before';
          return <li key={i}><button type="button" className="health-exercise-line" onClick={() => onOpen(i)}><span><b>{e.name}</b><small>{lastWords}{e.with ? `, with ${e.with}` : ''}</small></span><span>{done === e.sets.length && done ? <><HealthIcon name="check" />Done</> : done ? `${done} of ${e.sets.length} sets done` : planWords(e, unit)}</span></button></li>;
        }
        let n = 0, warm = 0;
        return (
          <li key={i} className="health-exercise" aria-label={e.name}>
            <header><h3>{e.name}</h3>{best && <span>Best {setWords(best.lift, unit)}{best.today ? ', today' : ''}</span>}</header>
            <table><thead><tr><th>Set</th><th>Last time</th><th>{unit}</th><th>{timed ? 'Seconds' : 'Reps'}</th><th><span className="visually-hidden">Done</span></th></tr></thead>
              <tbody>{e.sets.map((s, j) => { const at = s.warmup ? warm++ : n++, was = s.warmup ? last?.warm[at] : last?.work[at], name = s.warmup ? 'Warm-up' : String(n), next = current?.exercise === i && current.set === j; return (
                <tr key={j} data-next={next || undefined} data-done={s.done || undefined}><td>{name}</td><td>{was ? setWords(was, '').replace(/\s+×/, ' ×') : ''}</td>
                  <td><Amount label={`Weight, set ${name}`} value={s.weight} placeholder="–" onSet={(v) => put(i, j, 'weight', v)} /></td><td><Amount label={`${timed ? 'Seconds' : 'Reps'}, set ${name}`} value={timed ? s.seconds : s.reps} placeholder="–" onSet={(v) => put(i, j, timed ? 'seconds' : 'reps', v)} /></td>
                  <td><button type="button" className="health-done" aria-pressed={!!s.done} aria-label={`Set ${name} done`} onClick={() => set(i, j, 'toggle')}><HealthIcon name="check" /></button></td></tr>
              ); })}</tbody></table>
            <p className="health-adds"><button type="button" className="health-link" onClick={() => { const { done: _d, warmup: _w, ...s } = e.sets.at(-1) ?? { reps: 8 }; swap(i, [...e.sets, s]); }}><HealthIcon name="plus" />Add a set</button>{e.sets.length > 1 && !e.sets.at(-1)!.done && <button type="button" className="health-link" onClick={() => swap(i, e.sets.slice(0, -1))}>One less</button>}</p>
          </li>
        );
      })}</ol>
      <form className="health-add-exercise" onSubmit={(e) => { e.preventDefault(); add(); }}><HealthIcon name="plus" /><input aria-label="Add an exercise" placeholder="Add an exercise" list="health-exercise-names" value={adding} onChange={(e) => setAdding(e.target.value)} /><ExerciseList id="health-exercise-names" record={record} /></form>
    </div>
  );
}

function Plates({ each, unit }: { each: readonly number[]; unit: 'lb' | 'kg' }) {
  const most = unit === 'lb' ? 45 : 25;
  const side = (flip: boolean) => { const drawn = each.map((p, i) => <i key={i} style={{ height: `${Math.max(38, Math.sqrt(p / most) * 100)}%` }}>{p}</i>); return <span>{flip ? drawn.reverse() : drawn}</span>; };
  return <div className="health-plates" role="img" aria-label={each.length ? `${each.join(', ')} on each side` : 'The bar alone'}>{side(true)}<b />{side(false)}</div>;
}

/** What stands beside the exercise being done: the rest, the plates, how it went before. */
export function ExerciseCard({ record, happened, live, exercise, onLive, onAsk, onPast }: { record: HealthRecord; happened: Happened; live: Live; exercise: number; onLive: (l: Live) => void; onAsk: (words: string) => void; onPast: (name: string) => void }) {
  const e = live.exercises[exercise]!, unit = weightUnit(record), known = exerciseOf(e.name), best = bestOf(e.name, live, record, happened), next = e.sets.find((s) => !s.done);
  const [left, setLeft] = useState(0);
  useEffect(() => { const tick = () => setLeft(live.rest ? Math.max(0, Math.ceil((live.rest - Date.now()) / 1000)) : 0); tick(); if (!live.rest) return undefined; const t = setInterval(tick, 250); return () => clearInterval(t); }, [live.rest]);
  const rest = (by: number | null) => { const { rest: was, ...still } = live; onLive(by === null || !was ? still : { ...live, rest: Math.max(Date.now(), was + by * 1000) }); };
  const plates = known?.bar && next?.weight ? platesFor(next.weight, unit) : null, past = history(happened.sets, e.name, unit), line = past.map((d) => ({ date: d.date, value: d.best.weight })).slice(-16);
  return (
    <div className="health-card">
      {best?.today && best.was && <p className="health-card-lead"><b>New best</b>{setWords(best.lift, unit)}{best.lift.weight > best.was.weight && best.was.weight ? `, up ${Number((best.lift.weight - best.was.weight).toFixed(1))} ${unit}` : `, was ${setWords(best.was, unit)}`}</p>}
      {left > 0 && <section className="health-rest" aria-label="Rest"><h4>Rest</h4><strong role="timer">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</strong><div><Button onClick={() => rest(-15)}>−15 s</Button><Button onClick={() => rest(15)}>+15 s</Button><Button onClick={() => rest(null)}>Skip</Button></div></section>}
      {plates && <section><h4>On each side<small>{plates.bar} {unit} bar</small></h4><Plates each={plates.each} unit={unit} /></section>}
      {line.length > 1 && line.some((p) => p.value) && <section><h4>Heaviest set<small>{line[0]!.value} to {line.at(-1)!.value} {unit}</small></h4><LineGraph label={`Heaviest set of ${e.name}, ${line[0]!.value} to ${line.at(-1)!.value} ${unit}`} points={line} line={line} tone="lift" words={(p) => `${p.value} ${unit}, ${dayWords(p.date, '9999')}`} /></section>}
      <AskLine example="My shoulder hurts, swap this" onAsk={(words) => onAsk(withSteps(words, `This is about ${e.name} in the workout I'm doing now ("now" in my health record). If it is to be swapped, change its name there, set its sets and weights to fit, and leave the sets that are done.`))} />
      <footer><button type="button" className="health-link" onClick={() => onAsk(withSteps(`How do I do the ${inWords(e.name)} well?`, `Give me the setup, the movement and the two mistakes to watch for, in a few short lines.`))}>How to do it</button>{past.length > 0 && <button type="button" className="health-link" onClick={() => onPast(e.name)}>Past sets</button>}{muscleOf(e.name, record) && <span className="visually-hidden">{muscleOf(e.name, record)}</span>}
        <button type="button" className="health-link" onClick={() => { const { rest: _r, ...still } = live; onLive({ ...still, exercises: live.exercises.filter((_, i) => i !== exercise) }); }}>Take it out</button></footer>
    </div>
  );
}
