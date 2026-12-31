import { splitSteps, withSteps } from '@mobius/shared';
/**
 * Health (docs/apps/write-and-plan.md, Health): what a person eats, how they train and the numbers they keep an eye on, in plain
 * files (docs/agent/health.md). Three pages: Today, Workouts and Trends. Food typed in words is looked up in a table on
 * this computer; a photo is read by Mobius and waits for Keep. No goal is asked for, nothing is praised or blamed, and
 * nothing here leaves the computer unless the person asks Mobius something.
 */
import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import type { HealthFood } from '@mobius/shared';
import { EmptyState } from '../../common/basics/EmptyState';
import { useUndoKeys } from '../../common/basics/undo-keys';
import { useWideWindow } from '../../common/basics/wide-window';
import { NotesSidebar, type SidebarWords } from '../../common/library/NotesSidebar';
import type { NotesState } from '../../common/library/useNotes';
import { AppMenu, BAR_ICONS, Button, ONE_BAR, OneBarTools, OverViews, PanelTab, Segmented, ToolbarControls, ToolbarUndoFrom, useNoSide, useOneBar, useStepBack, type MenuEntry } from '../../ui';
import { AllWorkoutsDialog, BringInDialog, FindFoodDialog, GoalsDialog, MovedDialog, NumberDialog, PastDialog, RecordsDialog, RoutineDialog, TrackDialog, WorkoutDialog } from './HealthDialogs';
import { HealthFoot } from './HealthFoot';
import { newId, type FoodRow, type Happened, type HealthRecord, type Live, type Routine } from './health-format';
import { bringIn, readFile, type Found, type Read } from './health-import';
import { addDays, again, begin, clockOf, currentOf, dateOf, dayWords, finish, inUnit, inWords, lengthWords, mealAt, mealFoods, mealsOf, readNumber, readSet, rowOf, setWords, weightUnit, whole, workoutsOf, type Meal } from './health-logic';
import { TRACKED, type NutrientId } from './health-nutrients';
import { HealthNutrients, NutrientCard, type Range } from './HealthNutrients';
import { HealthToday, mealTitle } from './HealthToday';
import { HealthTrends } from './HealthTrends';
import { DuringWorkout, ExerciseCard, withSet, WorkoutsAtRest } from './HealthWorkouts';
import { MealCard } from './MealCard';
import { useHealth } from './useHealth';
import './health.css';

export const HEALTH_WORDS: SidebarWords = {
  app: 'Health', group: 'folder', groups: 'Folders', item: 'record', items: 'records', defaultGroup: 'Health',
  about: 'A record is one person’s food, workouts and numbers. What happened is kept beside it as one CSV a year, so it opens in Sheets or any spreadsheet. It stays on this computer.',
};
export function HealthSidebar(props: { health: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { health, ...rest } = props;
  return <NotesSidebar notes={health} words={HEALTH_WORDS} {...rest} />;
}

type View = 'today' | 'workouts' | 'trends';
type Asked = { is: 'goals' | 'track' | 'records' | 'all' | 'moved' | 'find' } | { is: 'number'; id: string } | { is: 'routine'; routine: Routine; fresh: boolean } | { is: 'workout'; key: string } | { is: 'past'; name: string };
type Understood = { text: string; meal: string | null; foods: { words: string; food: HealthFood | null; grams: number }[] };
const FILES = '.zip,.xml,.csv,text/csv,application/zip';
const isPicture = (f: File) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);

/** A photo made small enough to send and to keep, as a JPEG. */
async function smaller(file: File): Promise<{ dataUrl: string; base64: string } | null> {
  try {
    const picture = await createImageBitmap(file), by = Math.min(1, 1400 / Math.max(picture.width, picture.height)), canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * by)); canvas.height = Math.max(1, Math.round(picture.height * by));
    canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return { dataUrl, base64: dataUrl.slice(dataUrl.indexOf(',') + 1) };
  } catch { return null; }
}

/** The day it is, kept right past midnight. */
function useToday(): string {
  const [today, setToday] = useState(() => dateOf(new Date()));
  useEffect(() => { const t = setInterval(() => setToday(dateOf(new Date())), 30_000); return () => clearInterval(t); }, []);
  return today;
}

export function HealthView({ health: notes, onAsk }: { health: NotesState; onAsk?: (prompt: string, images?: string[]) => void }) {
  const { path, record, problem, happened, change, undo, redo, canUndo, canRedo, note, setNote, now } = useHealth(notes);
  const today = useToday();
  const [view, setView] = useState<View>('today'), [day, setDay] = useState<string | null>(null), [inNutrients, setInNutrients] = useState(false), [range, setRange] = useState<Range>('week');
  const [meal, setMeal] = useState<string | null>(null), [nutrient, setNutrient] = useState<NutrientId | null>(null), [exercise, setExercise] = useState<number | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null), [text, setText] = useState(''), [understood, setUnderstood] = useState<Understood | null>(null), [focus, setFocus] = useState(0), [dropping, setDropping] = useState(false);
  const [bringing, setBringing] = useState<{ file: string; read: Read | null; progress: number } | null>(null);
  const picker = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null), bringingNow = useRef(0);
  const date = day ?? today, live = record.now, saying = (words: string) => window.mobius.health?.readMeal(words);
  useUndoKeys('.health-view', undo, redo);
  const one = useOneBar(), noSide = useNoSide() && one, roomy = useWideWindow(900);
  const nutrients = view === 'today' && inNutrients;
  useStepBack('health', noSide && nutrients ? { label: 'Today', run: () => setInNutrients(false) } : null);
  useEffect(() => { setMeal(null); setNutrient(null); setExercise(null); setDay(null); setText(''); setAsked(null); }, [path]);
  useEffect(() => { setText(''); }, [view]);

  // What the words are understood as, while they are typed. It is worked out on this computer.
  const typed = text.trim(), number = view === 'today' && typed ? readNumber(typed, record) : null, savedMeal = typed ? record.meals.find((m) => m.name.toLowerCase() === typed.toLowerCase()) : undefined;
  useEffect(() => {
    if (view !== 'today' || nutrients || typed.length < 2 || number || savedMeal) { setUnderstood(null); return undefined; }
    let still = true;
    const t = setTimeout(() => void saying(typed)?.then((r) => { if (still) setUnderstood({ text: typed, meal: r.meal ?? null, foods: r.foods }); }), 150);
    return () => { still = false; clearTimeout(t); };
  }, [typed, view, nutrients, !!number, !!savedMeal]); // eslint-disable-line react-hooks/exhaustive-deps

  const happenedNow = useCallback((): Happened => now.current.happened ?? { food: [], sets: [], numbers: [] }, [now]);
  const ask = (words: string, images?: string[]) => {
    const { shown, steps } = splitSteps(words);
    onAsk?.(withSteps(shown, `${steps ? `${steps} ` : ''}My health record is health/${path ?? ''}.`), images);
  };

  /** The first thing written down makes the record it goes in. */
  const start = async (): Promise<boolean> => {
    if (path) return true;
    const folder = notes.notebooks[0]?.name ?? (await notes.createNotebook('Health'));
    return !!folder && !!(await notes.createPage(folder, 'My health'));
  };
  const read = async (file: File) => {
    const mine = ++bringingNow.current;
    setBringing({ file: file.name, read: null, progress: 0 });
    if (!(await start())) { setBringing(null); return; }
    let said = 0;
    const r = await readFile(file, weightUnit(record), (n) => { if (mine === bringingNow.current && n - said > 2e7) { said = n; setBringing((b) => (b ? { ...b, progress: n } : b)); } });
    if (mine === bringingNow.current) setBringing({ file: file.name, read: r, progress: 0 });
  };
  const bring = (found: Found) => {
    const r = bringIn(happenedNow(), found), fresh = found.tracks.filter((t) => !record.numbers.some((n) => n.id === t.id));
    change({ happened: r.now, ...(fresh.length ? { record: { ...record, numbers: [...record.numbers, ...fresh] } } : {}) });
    setBringing(null);
    setNote(`Brought in from ${found.from}. Undo takes it out again.`);
    if (!found.food.length) setView(found.sets.length && !found.numbers.length ? 'workouts' : 'trends');
  };

  const at = () => { const d = new Date(), time = date === today ? clockOf(d) : ''; return { date, time }; };
  const addRows = (rows: FoodRow[], open = true) => { change({ happened: { food: [...happenedNow().food, ...rows] } }); if (open && rows[0]) setMeal(mealsOf(rows)[0]!.key); };
  const addFoods = (foods: readonly { food: HealthFood; grams: number }[], name: string | null) => { const id = newId('m'), when = at(); addRows(foods.map((f, i) => rowOf(f.food, f.grams, { ...when, id: `${id}-${i}`, meal: name ?? mealAt(when.time || clockOf(new Date())) }))); };
  const addSaved = async (m: HealthRecord['meals'][number]) => {
    const all = await Promise.all(m.foods.map(async (f) => ({ food: await window.mobius.health?.food(f.usda), f })));
    const id = newId('m'), when = at();
    addRows(all.flatMap(({ food, f }, i) => (food ? [{ ...rowOf(food, f.grams, { ...when, id: `${id}-${i}`, meal: m.name }), food: f.name || food.name }] : [])));
  };
  const askFood = (words: string) => ask(`I ate this: ${words}\n\nLook each food up in the food table, work out the grams, and put it in Health for ${date === today ? `today, ${date}` : date}. Say in its note what you had to guess.`);
  const enter = async () => {
    if (!typed) return;
    if (view === 'trends') { ask(`${typed}\n\nAnswer from what I wrote down (health.days).`); setText(''); return; }
    if (view === 'workouts') {
      const s = live && readSet(typed), c = live && currentOf(live);
      if (live && s && c) { change({ record: { ...record, now: withSet(withSet(live, c.exercise, c.set, s, Date.now()), c.exercise, c.set, 'toggle', Date.now()) } }); setExercise(null); setNote(`${live.exercises[c.exercise]!.name}, ${setWords({ ...live.exercises[c.exercise]!.sets[c.set]!, ...s }, weightUnit(record))}.`); } else ask(live ? `${typed}\n\nThis is about the workout I'm doing now, "now" in my health record.` : `${typed}\n\nIf this asks for a routine or a workout, put it in "routines" in my health record, with weights from what I lifted lately where there are any.`);
      setText('');
      return;
    }
    if (number) {
      if (number.kind === 'number') {
        change({ happened: { numbers: [...happenedNow().numbers, { ...at(), what: number.tracked.id, value: number.value, ...(number.second === undefined ? {} : { second: number.second }), unit: number.unit, from: '' }] } });
        setNote(`${number.tracked.name} is in.`);
      } else {
        const minutes = Math.round(number.minutes ?? 0);
        change({ happened: { sets: [...happenedNow().sets, { date, start: date === today ? clockOf(new Date(Date.now() - minutes * 60_000)) : '', minutes, workout: number.exercise, exercise: number.exercise, set: '1', unit: '', ...(minutes ? { seconds: minutes * 60 } : {}), ...(number.distance ? { distance: number.distance } : {}), far: number.far ?? '', note: '' }] } });
      }
      setText('');
      return;
    }
    if (savedMeal) { setText(''); void addSaved(savedMeal); return; }
    const words = typed, r = understood?.text === words ? understood : await saying(words);
    const known = (r?.foods ?? []).flatMap((f) => (f.food ? [{ food: f.food, grams: f.grams }] : [])), unknown = (r?.foods ?? []).filter((f) => !f.food).map((f) => f.words);
    setText('');
    if (!known.length) { askFood(words); return; }
    addFoods(known, r?.meal ?? null);
    if (unknown.length) { setText(unknown.join(', ')); setNote(`Left in the field: ${unknown.join(', ')}. It isn’t in the food table.`); }
  };
  const photo = async (file: File) => {
    if (!(await start())) return;
    const small = await smaller(file), p = now.current.path;
    if (!small || !p) { setNote('That picture could not be read. A JPEG or PNG works.'); return; }
    const when = new Date(), r = await window.mobius.health?.attach?.(p, `Meal ${dateOf(when)} ${clockOf(when).replace(':', '.')}.jpg`, small.base64);
    if (!r || 'message' in r) { setNote(`The photo was not kept${r && 'message' in r ? `: ${r.message}` : '.'}`); return; }
    onAsk?.(withSteps(`This is a photo of what I ate${date === today ? '' : ` on ${date}`}.`, `It is kept at health/${p.replace(/\.json$/, '')} files/${r.name}${' '}(look.picture shows it to you, if you don't see it here). Say what is on the plate, look each food up in the food table, and log the meal in Health: path health/${p}, photo "${r.name}", date ${date}${date === today ? `, time ${clockOf(when)}` : ''}, and a guess at the grams of each. In its note, say in one short sentence what a photo can't show.`), [small.dataUrl]);
  };

  /** Keeps a meal Mobius put there. One it put right takes the place of the meal it was made from. */
  const keep = (m: Meal) => { const ids = new Set(m.rows.map((r) => r.id)), was = m.rows[0]!.id.replace(/~?-\d+$/, ''), right = m.rows[0]!.id.includes('~'); change({ happened: { food: happenedNow().food.filter((r) => ids.has(r.id) || !right || r.id.replace(/-\d+$/, '') !== was).map((r) => (ids.has(r.id) ? { ...r, waiting: null, id: r.id.replace('~', '') } : r)) } }); setMeal(null); };
  const drop = (m: Meal) => { const ids = new Set(m.rows.map((r) => r.id)); change({ happened: { food: happenedNow().food.filter((r) => !ids.has(r.id)) } }); setMeal(null); };
  const setLive = (next: Live | null) => { const { now: _was, ...rest } = record; change({ record: next ? { ...rest, now: next } : rest }); };
  const startRoutine = (r: Routine | null) => { if (live) { setView('workouts'); setNote('One is going on already. Finish it first.'); return; } setLive(begin(r, happenedNow().sets, record, new Date())); setExercise(null); setView('workouts'); };
  const endWorkout = () => {
    if (!live) return;
    const sets = finish(live, record, new Date()), { now: _was, ...rest } = record;
    change({ record: rest, ...(sets.length ? { happened: { sets: [...happenedNow().sets, ...sets] } } : {}) });
    setExercise(null);
    setNote(sets.length ? `${live.name} is written down: ${sets.length} ${sets.length === 1 ? 'set' : 'sets'} in ${lengthWords(sets[0]!.minutes)}.` : 'No set was checked, so nothing was written down.');
  };
  const newRoutine = () => setAsked({ is: 'routine', fresh: true, routine: { id: newId('r'), name: '', exercises: [] } });

  const drops = {
    'data-dropping': dropping || undefined,
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false); },
    onDrop: (e: DragEvent) => { setDropping(false); const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); if (isPicture(f)) void photo(f); else void read(f); } },
  };
  const pickers = <>
    <input ref={picker} type="file" hidden aria-label="File to bring in" accept={FILES} onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
    <input ref={camera} type="file" hidden aria-label="Photo of a meal to read" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void photo(f); e.target.value = ''; }} />
    {bringing && <BringInDialog {...bringing} fresh={bringing.read && 'from' in bringing.read ? bringIn(happenedNow(), bringing.read) : null} onClose={() => { bringingNow.current += 1; setBringing(null); }} onBring={bring} />}
  </>;
  if (!notes.page || !path) return (
    <section {...drops} className="health-view" aria-label="Health">
      <EmptyState waiting={!notes.arrived} app="health" label="Nothing in Health yet" title="Food and workouts" line="In plain files on this computer. Start with what you ate, or bring in what Apple Health, Cronometer or Strong has." action={{ label: 'Start', run: () => void start() }} also={{ label: 'Bring in a file…', run: () => picker.current?.click() }} />
      {pickers}{note && <p className="health-note" role="status">{note}</p>}
    </section>
  );
  if (problem) return <section className="health-view" aria-label="Health"><p className="health-problem" role="alert">{problem}</p></section>;
  if (!happened) return <section className="health-view" aria-label="Health" />;

  const meals = mealsOf(happened.food), shownMeal = view === 'today' && !nutrients && meal ? meals.find((m) => m.key === meal) : undefined;
  const at2 = live ? (exercise !== null && live.exercises[exercise] ? exercise : (currentOf(live)?.exercise ?? null)) : null;
  const beside = shownMeal ? mealTitle(shownMeal) : nutrients && nutrient ? TRACKED.find((n) => n.id === nutrient)!.name : view === 'workouts' && live && at2 !== null ? live.exercises[at2]!.name : null;
  const views = nutrients ? <Segmented<Range> label="How long" value={range} onChange={setRange} choices={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
    : <Segmented<View> label="Show" value={view} onChange={(v) => { setView(v); setInNutrients(false); }} choices={[{ value: 'today', label: 'Today' }, { value: 'workouts', label: 'Workouts' }, { value: 'trends', label: 'Trends' }]} />;
  const add: MenuEntry[] = [
    { label: 'What you ate', run: () => { setView('today'); setInNutrients(false); setFocus((n) => n + 1); } }, { label: 'Find a food…', run: () => setAsked({ is: 'find' }) }, ...(onAsk ? [{ label: 'Photo of a meal…', run: () => camera.current?.click() }] : []),
    ...record.meals.slice(0, 8).map((m, i) => ({ label: m.name, separated: i === 0, run: () => { setView('today'); void addSaved(m); } })),
    ...record.numbers.slice(0, 6).map((n, i) => ({ label: `${n.name}…`, separated: i === 0, run: () => setAsked({ is: 'number', id: n.id }) })),
    { label: 'Walk, run or other…', separated: true, run: () => setAsked({ is: 'moved' }) }, { label: 'Routine…', run: newRoutine },
  ];
  const menu: MenuEntry[] = [
    { label: 'Goals…', run: () => setAsked({ is: 'goals' }) }, { label: 'Vitamins and minerals', run: () => { setView('today'); setInNutrients(true); } }, { label: 'All records…', run: () => setAsked({ is: 'records' }) }, { label: 'Track any number…', run: () => setAsked({ is: 'track' }) },
    { label: 'Show calories', separated: true, checked: !record.hideCalories, run: () => { const { hideCalories, ...rest } = record; change({ record: hideCalories ? rest : { ...rest, hideCalories: true } }); } },
    { label: 'Kilograms and kilometers', checked: record.units === 'metric', run: () => { const units = record.units === 'us' ? 'metric' as const : 'us' as const, w = units === 'us' ? 'lb' : 'kg'; const to = (v: number) => Math.round(inUnit(v, weightUnit(record), w) * 2) / 2; change({ record: { ...record, units, numbers: record.numbers.map((n) => (n.id === 'weight' ? { ...n, unit: w } : n)), routines: record.routines.map((r) => ({ ...r, exercises: r.exercises.map((e) => (e.weight ? { ...e, weight: to(e.weight) } : e)) })), ...(live ? { now: { ...live, exercises: live.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.weight ? { ...s, weight: to(s.weight) } : s)) })) } } : {}) } }); } },
    { label: 'Bring in a file…', separated: true, run: () => picker.current?.click() },
  ];

  const said = view !== 'today' || !typed ? undefined
    : number ? <p className="health-foot-said">{number.kind === 'number' ? <><b>{number.tracked.name}</b> for {dayWords(date, today).toLowerCase()}</> : <><b>{number.exercise}</b>{number.minutes ? `, ${lengthWords(number.minutes)}` : ''}{number.distance ? `, ${number.distance} ${number.far ?? ''}` : ''}</>}</p>
      : savedMeal ? <p className="health-foot-said"><b>{savedMeal.name}</b>, your own meal</p>
        : understood?.foods.length ? <ul className="health-foot-said">{understood.foods.map((f, i) => <li key={i}>{f.food ? <><b>{f.food.name}</b><span>{whole(f.grams)} g{record.hideCalories || f.food.per100['kcal'] === undefined ? '' : `, ${whole((f.food.per100['kcal'] * f.grams) / 100)}`}</span></> : <><b>{f.words}</b><span>not in the food table</span></>}</li>)}{onAsk && understood.foods.some((f) => !f.food) && <li><Button onClick={() => { askFood(typed); setText(''); }}>Ask Mobius</Button></li>}</ul> : undefined;
  const foot = nutrients ? null : view === 'today' ? <HealthFoot key="today" label="What you ate" example="Two eggs and toast" focus={focus} value={text} onChange={setText} onEnter={() => void enter()} above={said} {...(onAsk ? { onPhoto: () => camera.current?.click() } : {})} />
    : view === 'workouts' ? <HealthFoot key="workouts" label={live ? 'Say a set' : 'Ask for a workout'} example={live ? `Did 8${live.exercises[at2 ?? 0]?.sets.some((s) => s.weight) ? ' at 135' : ''}` : 'Make me a 30 minute upper body day'} value={text} onChange={setText} onEnter={() => void enter()} />
      : <HealthFoot key="trends" icon="find" label="Ask about your numbers" example="Do I sleep worse after late dinners?" value={text} onChange={setText} onEnter={() => void enter()} />;
  const close = () => setAsked(null), pastOf = (name: string) => setAsked({ is: 'past', name });
  const theWorkout = asked?.is === 'workout' ? workoutsOf(happened.sets).find((w) => w.key === asked.key) : undefined, theNumber = asked?.is === 'number' ? record.numbers.find((n) => n.id === asked.id) : undefined;
  return (
    <section {...drops} className="health-view" aria-label={`Health: ${notes.page.title}`}>
      <ToolbarUndoFrom undo={undo} redo={redo} canUndo={canUndo} canRedo={canRedo} />
      {one && <OneBarTools app="health" add={add} fixed={[{ label: 'Find', name: 'Find a food', title: 'Find a food', icon: BAR_ICONS.find, run: () => setAsked({ is: 'find' }) }]} name={menu} />}
      {noSide && roomy && <ToolbarControls label="Show" tab={ONE_BAR}><div className="one-bar-field health-bar-views">{views}</div></ToolbarControls>}
      {!one && <><ToolbarControls label="Show" place="view">{views}</ToolbarControls><AppMenu label="Health" entries={[...add, ...menu]} /></>}
      <div className="health-scroll">
        {one && !(noSide && roomy) && <OverViews>{views}</OverViews>}
        {nutrients ? <>{!noSide && <button type="button" className="health-link health-back" onClick={() => setInNutrients(false)}>‹ Today</button>}<HealthNutrients record={record} happened={happened} date={date} range={range} chosen={nutrient} onChoose={setNutrient} /></>
          : view === 'today' ? <HealthToday record={record} happened={happened} date={date} today={today} onDate={(d) => { setDay(d >= today ? null : d); setMeal(null); }} onMeal={(k) => setMeal(k === meal ? null : k)} onKeep={keep} onSameAgain={() => addRows(again(happened.food.filter((r) => r.date === addDays(date, -1)), date), false)} onGoals={() => setAsked({ is: 'goals' })} onNumber={(id) => setAsked({ is: 'number', id })} onNutrients={() => setInNutrients(true)} onStart={startRoutine} onWorkout={(key) => setAsked({ is: 'workout', key })} onWorkouts={() => setView('workouts')} />
            : view === 'trends' ? <HealthTrends record={record} happened={happened} today={today} onNumber={(id) => setAsked({ is: 'number', id })} onTrack={() => setAsked({ is: 'track' })} onPast={pastOf} />
              : live ? <DuringWorkout record={record} happened={happened} live={live} open={at2} onOpen={setExercise} onLive={(l) => { const was = live.exercises.map((e) => e.sets.every((s) => s.done)), done = l.exercises.findIndex((e, i) => !was[i] && e.sets.length > 0 && e.sets.every((s) => s.done)); if (done >= 0 || l.exercises.some((e) => e.with)) setExercise(null); setLive(l); }} onFinish={endWorkout} />
                : <WorkoutsAtRest record={record} happened={happened} today={today} onStart={startRoutine} onRoutine={(routine) => setAsked({ is: 'routine', routine, fresh: false })} onNew={newRoutine} onEmpty={() => startRoutine(null)} onRecords={() => setAsked({ is: 'records' })} onAll={() => setAsked({ is: 'all' })} onWorkout={(key) => setAsked({ is: 'workout', key })} onPast={pastOf} />}
      </div>
      {foot}
      {note && <p className="health-note" role="status">{note}</p>}
      <PanelTab id="health" name="Details" shown beside={beside}>
        {shownMeal ? <MealCard key={shownMeal.key} meal={shownMeal} path={path} hide={!!record.hideCalories} saved={record.meals.some((m) => JSON.stringify(m.foods) === JSON.stringify(mealFoods(shownMeal.rows)))}
          onFoods={(rows) => { const ids = new Set(shownMeal.rows.map((r) => r.id)); change({ happened: { food: [...happenedNow().food.filter((r) => !ids.has(r.id)), ...rows] } }); if (!rows.length) setMeal(null); }}
          onKeep={() => keep(shownMeal)} onDiscard={() => drop(shownMeal)} onTime={(name, time) => { const ids = new Set(shownMeal.rows.map((r) => r.id)); change({ happened: { food: happenedNow().food.map((r) => (ids.has(r.id) ? { ...r, meal: name, time } : r)) } }); }}
          onSave={() => { const name = shownMeal.rows.length === 1 ? shownMeal.rows[0]!.food : `${shownMeal.name}: ${shownMeal.rows.map((r) => inWords(r.food)).slice(0, 3).join(', ')}`; change({ record: { ...record, meals: [...record.meals, { id: newId('k'), name, foods: mealFoods(shownMeal.rows) }] } }); setNote(`“${name}” is under Add now.`); }}
          onAsk={(words) => ask(`${words}\n\nThis is about ${shownMeal.name.toLowerCase()} on ${shownMeal.date}: ${shownMeal.rows.map((r) => `${r.food}, ${whole(r.grams)} g${r.usda ? ` (${r.usda})` : ''}`).join('; ')}. If it has to be put right, log the whole meal in Health again as it should be and instead_of "${shownMeal.rows[0]!.id.replace(/~?-\d+$/, '')}", date ${shownMeal.date}, time ${shownMeal.time || '12:00'}${shownMeal.photo ? `, photo "${shownMeal.photo}"` : ''}.`)} />
          : nutrients && nutrient ? <NutrientCard id={nutrient} record={record} happened={happened} date={date} range={range} onAsk={(w) => ask(w)} onGoal={(v) => { const { [nutrient]: _was, ...rest } = record.goals.nutrients ?? {}, next = v ? { ...rest, [nutrient]: v } : rest, { nutrients: _all, ...goals } = record.goals; change({ record: { ...record, goals: Object.keys(next).length ? { ...goals, nutrients: next } : goals } }); }} />
            : view === 'workouts' && live && at2 !== null ? <ExerciseCard key={at2} record={record} happened={happened} live={live} exercise={at2} onLive={setLive} onAsk={(w) => ask(w)} onPast={pastOf} /> : <p className="health-small">Choose a meal, a vitamin or an exercise.</p>}
      </PanelTab>
      {pickers}
      {asked?.is === 'goals' && <GoalsDialog goals={record.goals} onClose={close} onSave={(goals) => { change({ record: { ...record, goals } }); close(); }} />}
      {asked?.is === 'track' && <TrackDialog record={record} onClose={close} onAdd={(t) => { change({ record: { ...record, numbers: [...record.numbers, t.id === 'weight' ? { ...t, unit: weightUnit(record) } : t] } }); setAsked({ is: 'number', id: t.id }); }} />}
      {theNumber && <NumberDialog tracked={theNumber} rows={happened.numbers} date={date} today={today} onClose={close} onAdd={(r) => change({ happened: { numbers: [...happened.numbers, r] } })} onRemove={(r) => change({ happened: { numbers: happened.numbers.filter((x) => x !== r) } })} onDrop={() => { change({ record: { ...record, numbers: record.numbers.filter((n) => n.id !== theNumber.id) } }); close(); }} />}
      {asked?.is === 'routine' && <RoutineDialog routine={asked.routine} isNew={asked.fresh} record={record} onClose={close} onSave={(r) => { change({ record: { ...record, routines: asked.fresh ? [...record.routines, r] : record.routines.map((x) => (x.id === r.id ? r : x)) } }); close(); }} onDelete={() => { change({ record: { ...record, routines: record.routines.filter((x) => x.id !== asked.routine.id) } }); close(); }} />}
      {theWorkout && <WorkoutDialog workout={theWorkout} today={today} onClose={close} onDelete={() => { const gone = new Set(theWorkout.sets); change({ happened: { sets: happened.sets.filter((s) => !gone.has(s)) } }); close(); }}
        onRoutine={() => { const names = [...new Set(theWorkout.sets.map((s) => s.exercise))]; setAsked({ is: 'routine', fresh: true, routine: { id: newId('r'), name: theWorkout.name, exercises: names.map((name) => { const s = theWorkout.sets.filter((x) => x.exercise === name), work = s.filter((x) => !/^warm/i.test(x.set)), warmup = s.length - work.length, first = work[0] ?? s[0]!; return { name, sets: Math.max(1, work.length), ...(warmup ? { warmup } : {}), ...(first.reps ? { reps: first.reps } : first.seconds ? { seconds: first.seconds } : {}) }; }) } }); }} />}
      {asked?.is === 'all' && <AllWorkoutsDialog happened={happened} today={today} onClose={close} onOpen={(key) => setAsked({ is: 'workout', key })} />}
      {asked?.is === 'records' && <RecordsDialog record={record} happened={happened} today={today} onClose={close} onPast={pastOf} />}
      {asked?.is === 'past' && <PastDialog name={asked.name} record={record} happened={happened} today={today} onClose={close} />}
      {asked?.is === 'moved' && <MovedDialog date={date} today={today} record={record} onClose={close} onAdd={(s) => { change({ happened: { sets: [...happened.sets, s] } }); close(); }} />}
      {asked?.is === 'find' && <FindFoodDialog hide={!!record.hideCalories} onClose={close} onAdd={(food, grams) => { close(); setView('today'); setInNutrients(false); addFoods([{ food, grams }], null); }} />}
    </section>
  );
}
