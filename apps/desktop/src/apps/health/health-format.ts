/**
 * Health's files (docs/agent/health.md): a record as JSON, and beside it one CSV a year of each kind of thing that
 * happened. `crates/mobius-workspace/src/health` reads and writes the same ones for Mobius. Everything here is plain text
 * the person can open elsewhere, so a column or a key somebody else added is kept.
 */
import { parseCsv } from '../money/money-format';
import { NUTRIENT_IDS, isNutrient, type NutrientId } from './health-nutrients';

export type Day = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export const DAYS: readonly Day[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export type Muscle = 'Legs' | 'Back' | 'Chest' | 'Arms' | 'Shoulders' | 'Core' | 'Cardio';
export const MUSCLES: readonly Muscle[] = ['Legs', 'Back', 'Chest', 'Arms', 'Shoulders', 'Core', 'Cardio'];

export interface Goals { kcal?: number; protein?: number; carbs?: number; fat?: number; nutrients?: Partial<Record<NutrientId, number>> }
export interface MealFood { usda: string; name: string; grams: number }
export interface SavedMeal { id: string; name: string; foods: MealFood[] }
export interface Planned { name: string; sets: number; warmup?: number; reps?: number; weight?: number; seconds?: number; with?: string; rest?: number }
export interface Routine { id: string; name: string; days?: Day[]; exercises: Planned[] }
export interface Tracked { id: string; name: string; unit: string; /** Two at once, as blood pressure is. */ two?: boolean }
export interface LiveSet { warmup?: true; weight?: number; reps?: number; seconds?: number; done?: true }
export interface LiveExercise { name: string; sets: LiveSet[]; rest?: number; with?: string }
/** The workout going on: kept in the record, so closing Mobius in the middle of it loses nothing. */
export interface Live { name: string; started: string; routine?: string; exercises: LiveExercise[]; /** When the rest is over, in ms. */ rest?: number }
export interface HealthRecord {
  version: 1;
  units: 'us' | 'metric';
  goals: Goals;
  meals: SavedMeal[];
  routines: Routine[];
  exercises: { name: string; muscle: Muscle }[];
  numbers: Tracked[];
  /** Calories are left off every page. */
  hideCalories?: true;
  now?: Live;
  /** What the file had that Health doesn't know. */
  rest: Record<string, unknown>;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown): number | undefined => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined; };
const put = <K extends string>(key: K, v: unknown): Partial<Record<K, number>> => { const n = num(v); return n ? ({ [key]: n } as Record<K, number>) : {}; };

const planned = (v: unknown): Planned | null => {
  const e = obj(v), name = str(e['name']);
  if (!name) return null;
  const other = str(e['with']);
  return { name, sets: Math.min(20, Math.max(1, Math.round(num(e['sets']) ?? 3))), ...put('warmup', e['warmup']), ...put('reps', e['reps']), ...put('weight', e['weight']), ...put('seconds', e['seconds']), ...put('rest', e['rest']), ...(other ? { with: other } : {}) };
};
const live = (v: unknown): Live | undefined => {
  const n = obj(v), started = str(n['started']);
  if (!started || Number.isNaN(Date.parse(started))) return undefined;
  const exercises = list(n['exercises']).map((x): LiveExercise => {
    const e = obj(x);
    return { name: str(e['name']) || 'Exercise', sets: list(e['sets']).map((s): LiveSet => { const o = obj(s); return { ...(o['warmup'] ? { warmup: true } : {}), ...put('weight', o['weight']), ...put('reps', o['reps']), ...put('seconds', o['seconds']), ...(o['done'] ? { done: true } : {}) }; }), ...put('rest', e['rest']), ...(str(e['with']) ? { with: str(e['with']) } : {}) };
  });
  return { name: str(n['name']) || 'Workout', started, ...(str(n['routine']) ? { routine: str(n['routine']) } : {}), exercises, ...put('rest', n['rest']) };
};

const KNOWN = new Set(['version', 'units', 'goals', 'meals', 'routines', 'exercises', 'numbers', 'hideCalories', 'now']);

export function parseRecord(text: string): { record: HealthRecord } | { problem: string } {
  let raw: Record<string, unknown>;
  try { raw = obj(JSON.parse(text)); } catch { return { problem: 'This health record is not written as Health writes it, so it was left as it is.' }; }
  if (raw['version'] !== undefined && raw['version'] !== 1) return { problem: 'This health record is from a newer Mobius.' };
  const g = obj(raw['goals']), own = Object.entries(obj(g['nutrients'])).flatMap(([k, v]) => (isNutrient(k) && num(v) ? [[k, num(v)!] as const] : []));
  const made = live(raw['now']);
  return { record: {
    version: 1,
    units: raw['units'] === 'metric' ? 'metric' : 'us',
    goals: { ...put('kcal', g['kcal']), ...put('protein', g['protein']), ...put('carbs', g['carbs']), ...put('fat', g['fat']), ...(own.length ? { nutrients: Object.fromEntries(own) } : {}) },
    meals: list(raw['meals']).map((x, i) => { const o = obj(x); return { id: str(o['id']) || `k${i}`, name: str(o['name']) || 'Meal', foods: list(o['foods']).map((f) => { const y = obj(f); return { usda: str(y['usda']), name: str(y['name']), grams: num(y['grams']) ?? 0 }; }).filter((f) => f.usda && f.grams > 0) }; }),
    routines: list(raw['routines']).map((x, i) => { const o = obj(x), days = list(o['days']).map((d) => str(d).toLowerCase().slice(0, 3)).filter((d): d is Day => (DAYS as readonly string[]).includes(d)); return { id: str(o['id']) || `r${i}`, name: str(o['name']) || 'Routine', ...(days.length ? { days } : {}), exercises: list(o['exercises']).map(planned).filter((e): e is Planned => e !== null) }; }),
    exercises: list(raw['exercises']).flatMap((x) => { const o = obj(x), name = str(o['name']); return name ? [{ name, muscle: MUSCLES.find((q) => q.toLowerCase() === str(o['muscle']).toLowerCase()) ?? 'Core' }] : []; }),
    numbers: list(raw['numbers']).flatMap((x) => { const o = obj(x), id = str(o['id']); return id ? [{ id, name: str(o['name']) || id, unit: str(o['unit']), ...(o['two'] ? { two: true } : {}) }] : []; }),
    ...(raw['hideCalories'] === true ? { hideCalories: true as const } : {}),
    ...(made ? { now: made } : {}),
    rest: Object.fromEntries(Object.entries(raw).filter(([k]) => !KNOWN.has(k))),
  } };
}

/** One row a line for the lists, so two versions of the file compare well. */
export function writeRecord(r: HealthRecord): string {
  const rows = (items: readonly unknown[]) => (items.length ? `[\n${items.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]` : '[]');
  const parts: [string, string][] = [
    ['version', '1'], ['units', JSON.stringify(r.units)], ['goals', JSON.stringify(r.goals)], ['meals', rows(r.meals)], ['routines', rows(r.routines)],
    ...(r.exercises.length ? [['exercises', rows(r.exercises)] as [string, string]] : []), ['numbers', rows(r.numbers)],
    ...(r.hideCalories ? [['hideCalories', 'true'] as [string, string]] : []), ...(r.now ? [['now', JSON.stringify(r.now)] as [string, string]] : []),
    ...Object.entries(r.rest).map(([k, v]) => [k, JSON.stringify(v)] as [string, string]),
  ];
  return `{\n${parts.map(([k, v]) => `  ${JSON.stringify(k)}: ${v}`).join(',\n')}\n}\n`;
}

export const starterRecord = (): HealthRecord => ({
  version: 1, units: 'us', goals: {}, meals: [], routines: [], exercises: [],
  numbers: [{ id: 'weight', name: 'Weight', unit: 'lb' }, { id: 'steps', name: 'Steps', unit: '' }, { id: 'sleep', name: 'Sleep', unit: 'min' }], rest: {},
});

// What happened

export type Kind = 'food' | 'sets' | 'numbers';
export const KINDS: readonly Kind[] = ['food', 'sets', 'numbers'];
export const FOOD_COLUMNS: readonly string[] = ['id', 'date', 'time', 'meal', 'food', 'usda', 'grams', 'amount', 'about', 'waiting', 'photo', ...NUTRIENT_IDS];
export const SET_COLUMNS: readonly string[] = ['date', 'start', 'minutes', 'workout', 'exercise', 'set', 'weight', 'unit', 'reps', 'seconds', 'distance', 'far', 'note'];
export const NUMBER_COLUMNS: readonly string[] = ['date', 'time', 'what', 'value', 'second', 'unit', 'from'];

/** Columns a file had that Health doesn't write itself. */
interface More { more?: Record<string, string> }
export interface FoodRow extends More { id: string; date: string; time: string; meal: string; food: string; usda: string; grams: number; amount: string; about: boolean; /** Put there by Mobius and not kept yet; its words are what wasn't known. */ waiting: string | null; photo: string; /** Only what is known. */ has: Partial<Record<NutrientId, number>> }
export interface SetRow extends More { date: string; start: string; minutes: number; workout: string; exercise: string; /** "warm-up", or its number. */ set: string; weight?: number; unit: string; reps?: number; seconds?: number; distance?: number; far: string; note: string }
export interface NumberRow extends More { date: string; time: string; what: string; value: number; second?: number; unit: string; from: string }
export interface Happened { food: FoodRow[]; sets: SetRow[]; numbers: NumberRow[] }
export const NOTHING: Happened = { food: [], sets: [], numbers: [] };

const isDate = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s);
function rowsOf(text: string, columns: readonly string[]): { at: (c: string) => string; more?: Record<string, string> }[] {
  const [head, ...rows] = parseCsv(text.replace(/^\uFEFF/, ''));
  if (!head) return [];
  const names = head.map((h) => h.trim());
  const where = new Map(names.map((h, i) => [h.toLowerCase(), i]));
  const others = names.map((h, i) => [h, i] as const).filter(([h]) => h && !columns.includes(h.toLowerCase()));
  return rows.map((row) => {
    const more = Object.fromEntries(others.flatMap(([h, i]) => (row[i] ? [[h, row[i]!]] : [])));
    return { at: (c) => (row[where.get(c) ?? -1] ?? '').trim(), ...(Object.keys(more).length ? { more } : {}) };
  });
}
const n0 = (s: string): number | undefined => { if (!s) return undefined; const n = Number(s); return Number.isFinite(n) ? n : undefined; };
const opt = <K extends string>(key: K, s: string): Partial<Record<K, number>> => { const n = n0(s); return n === undefined ? {} : ({ [key]: n } as Record<K, number>); };

export const readFood = (text: string): FoodRow[] => rowsOf(text, FOOD_COLUMNS).flatMap(({ at, more }, i) => {
  if (!isDate(at('date'))) return [];
  const has: FoodRow['has'] = {};
  for (const id of NUTRIENT_IDS) { const n = n0(at(id)); if (n !== undefined) has[id] = n; }
  const w = at('waiting');
  return [{ id: at('id') || `x${at('date')}-${i}`, date: at('date'), time: at('time'), meal: at('meal'), food: at('food'), usda: at('usda'), grams: n0(at('grams')) ?? 0, amount: at('amount'), about: at('about') !== '', waiting: w ? w.replace(/^yes:?\s*/, '') : null, photo: at('photo'), has, ...(more ? { more } : {}) }];
});
export const readSets = (text: string): SetRow[] => rowsOf(text, SET_COLUMNS).flatMap(({ at, more }) => (!isDate(at('date')) || !at('exercise') ? [] : [{ date: at('date'), start: at('start'), minutes: n0(at('minutes')) ?? 0, workout: at('workout'), exercise: at('exercise'), set: at('set'), ...opt('weight', at('weight')), unit: at('unit'), ...opt('reps', at('reps')), ...opt('seconds', at('seconds')), ...opt('distance', at('distance')), far: at('far'), note: at('note'), ...(more ? { more } : {}) }]));
export const readNumbers = (text: string): NumberRow[] => rowsOf(text, NUMBER_COLUMNS).flatMap(({ at, more }) => { const value = n0(at('value')); return !isDate(at('date')) || !at('what') || value === undefined ? [] : [{ date: at('date'), time: at('time'), what: at('what'), value, ...opt('second', at('second')), unit: at('unit'), from: at('from'), ...(more ? { more } : {}) }]; });

const cell = (v: string): string => (/[",\n\r]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
/** Three figures after the point at most, as the food tools write them. */
const plain = (n: number | undefined): string => (n === undefined ? '' : String(Number(n.toFixed(3))));
function table<T extends More>(columns: readonly string[], rows: readonly T[], cells: (r: T) => string[]): string {
  const more = [...new Set(rows.flatMap((r) => Object.keys(r.more ?? {})))];
  return `${[[...columns, ...more], ...rows.map((r) => [...cells(r), ...more.map((k) => r.more?.[k] ?? '')])].map((r) => r.map(cell).join(',')).join('\n')}\n`;
}
const byTime = (a: { date: string; time?: string; start?: string }, b: { date: string; time?: string; start?: string }) => a.date.localeCompare(b.date) || (a.time ?? a.start ?? '').localeCompare(b.time ?? b.start ?? '');

export const writeFood = (rows: readonly FoodRow[]): string => table(FOOD_COLUMNS, [...rows].sort(byTime), (r) => [r.id, r.date, r.time, r.meal, r.food, r.usda, plain(r.grams), r.amount, r.about ? 'yes' : '', r.waiting === null ? '' : r.waiting ? `yes: ${r.waiting}` : 'yes', r.photo, ...NUTRIENT_IDS.map((id) => plain(r.has[id]))]);
export const writeSets = (rows: readonly SetRow[]): string => table(SET_COLUMNS, [...rows].sort(byTime), (r) => [r.date, r.start, plain(r.minutes || undefined), r.workout, r.exercise, r.set, plain(r.weight), r.unit, plain(r.reps), plain(r.seconds), plain(r.distance), r.far, r.note]);
export const writeNumbers = (rows: readonly NumberRow[]): string => table(NUMBER_COLUMNS, [...rows].sort(byTime), (r) => [r.date, r.time, r.what, plain(r.value), plain(r.second), r.unit, r.from]);

/** The year files, by name (`food-2026`), that `now` has written another way than `was`. A year left empty is written too. */
export function changedYears(was: Happened, now: Happened): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  const of = <T extends { date: string }>(kind: Kind, a: readonly T[], b: readonly T[], write: (r: readonly T[]) => string) => {
    if (a === b) return;
    const years = (rows: readonly T[]) => { const m = new Map<string, T[]>(); for (const r of rows) { const y = r.date.slice(0, 4), l = m.get(y); if (l) l.push(r); else m.set(y, [r]); } return m; };
    const x = years(a), y = years(b);
    for (const year of new Set([...x.keys(), ...y.keys()])) { const text = write(y.get(year) ?? []); if (text !== write(x.get(year) ?? [])) out.push({ name: `${kind}-${year}`, text }); }
  };
  of('food', was.food, now.food, writeFood);
  of('sets', was.sets, now.sets, writeSets);
  of('numbers', was.numbers, now.numbers, writeNumbers);
  return out;
}
export function readYears(files: readonly { name: string; text: string }[]): Happened {
  const of = <T,>(kind: Kind, read: (t: string) => T[]) => files.filter((f) => f.name.startsWith(`${kind}-`)).flatMap((f) => read(f.text));
  return { food: of('food', readFood), sets: of('sets', readSets), numbers: of('numbers', readNumbers) };
}

let made = 0;
export const newId = (letter: string): string => `${letter}${Date.now().toString(36)}${(made++).toString(36)}`;
