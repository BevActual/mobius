/** What Health works out from what was written down. Nothing here guesses: a day with nothing in it is left out, not counted as nothing. */
import type { HealthFood } from '@mobius/shared';
import { DAYS, newId, type Day, type FoodRow, type HealthRecord, type Live, type LiveExercise, type LiveSet, type MealFood, type Muscle, type NumberRow, type Planned, type Routine, type SetRow, type Tracked } from './health-format';
import { exerciseName, exerciseOf } from './health-exercises';
import { CLOSE, NUTRIENT_IDS, TRACKED, type Nutrient, type NutrientId } from './health-nutrients';

// Days

const two = (n: number) => String(n).padStart(2, '0');
export const dateOf = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const clockOf = (d: Date): string => `${two(d.getHours())}:${two(d.getMinutes())}`;
export const atNoon = (date: string): Date => new Date(`${date}T12:00:00`);
export const addDays = (date: string, n: number): string => { const d = atNoon(date); d.setDate(d.getDate() + n); return dateOf(d); };
/** `n` days ending with `last`, oldest first. */
export const daysTo = (last: string, n: number): string[] => Array.from({ length: n }, (_, i) => addDays(last, i - n + 1));
export const weekday = (date: string): Day => DAYS[(atNoon(date).getDay() + 6) % 7]!;
/** Monday to Sunday of the week `date` is in. */
export const weekOf = (date: string): string[] => { const at = DAYS.indexOf(weekday(date)); return Array.from({ length: 7 }, (_, i) => addDays(date, i - at)); };
export const dayWords = (date: string, today: string): string => {
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  if (date > addDays(today, -7) && date < today) return atNoon(date).toLocaleDateString('en-US', { weekday: 'long' });
  return atNoon(date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });
};
export const timeWords = (time: string): string => { const m = /^(\d\d?):(\d\d)/.exec(time); if (!m) return ''; const h = Number(m[1]); return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`; };
export const lengthWords = (minutes: number): string => { const m = Math.round(minutes); return m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`; };
export const whole = (n: number): string => Math.round(n).toLocaleString('en-US');

// Food

export interface Meal { key: string; name: string; date: string; time: string; rows: FoodRow[]; waiting: string | null; photo: string }
/** The foods of one meal are written together: their ids differ only after the dash. */
const mealKey = (r: FoodRow) => `${r.date} ${r.id.replace(/-\d+$/, '')}`;
export function mealsOf(rows: readonly FoodRow[]): Meal[] {
  const by = new Map<string, Meal>();
  for (const r of rows) {
    const k = mealKey(r), m = by.get(k);
    if (m) { m.rows.push(r); if (r.waiting) m.waiting = r.waiting; } else by.set(k, { key: k, name: r.meal || 'Snack', date: r.date, time: r.time, rows: [r], waiting: r.waiting, photo: r.photo });
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
}
export const sum = (rows: readonly FoodRow[], id: NutrientId): number => rows.reduce((n, r) => n + (r.has[id] ?? 0), 0);
/** What was kept: a meal Mobius put there counts once the person keeps it. */
export const kept = (rows: readonly FoodRow[]): FoodRow[] => rows.filter((r) => r.waiting === null);

export const mealAt = (time: string): string => { const h = Number(time.slice(0, 2)); return h >= 4 && h < 11 ? 'Breakfast' : h >= 11 && h < 15 ? 'Lunch' : h >= 17 && h < 22 ? 'Dinner' : 'Snack'; };

/** A food as a row of the year file, its numbers the table's for that many grams. */
export function rowOf(food: HealthFood, grams: number, at: { id: string; date: string; time: string; meal: string }): FoodRow {
  const has: FoodRow['has'] = {};
  for (const id of NUTRIENT_IDS) { const v = food.per100[id]; if (v !== undefined) has[id] = Number(((v * grams) / 100).toFixed(3)); }
  return { ...at, food: food.name, usda: food.id, grams, amount: '', about: false, waiting: null, photo: '', has };
}
/** The same food, another amount of it. A row from another app has only its own numbers to go by, which scale the same. */
export function reweigh(r: FoodRow, grams: number): FoodRow {
  if (r.grams <= 0 || grams <= 0) return r;
  const has: FoodRow['has'] = {};
  for (const id of NUTRIENT_IDS) { const v = r.has[id]; if (v !== undefined) has[id] = Number(((v * grams) / r.grams).toFixed(3)); }
  return { ...r, grams, amount: '', has };
}
/** Yesterday's meals (or a saved one) again, at another day, as rows of their own. */
export function again(rows: readonly FoodRow[], date: string): FoodRow[] {
  const ids = new Map<string, string>();
  return kept(rows).map((r, i) => { const k = mealKey(r); if (!ids.has(k)) ids.set(k, newId('m')); return { ...r, id: `${ids.get(k)!}-${i}`, date, photo: '' }; });
}
export const mealFoods = (rows: readonly FoodRow[]): MealFood[] => rows.filter((r) => r.usda && r.grams > 0).map((r) => ({ usda: r.usda, name: r.food, grams: r.grams }));
export const gramsWords = (r: FoodRow): string => (r.grams > 0 ? `${r.grams >= 10 ? Math.round(r.grams) : Number(r.grams.toFixed(1))} g` : r.amount);

export interface Level { nutrient: Nutrient; amount: number; goal: number; share: number }
/** What came in on an average day, of the days with anything written down. */
export function levels(rows: readonly FoodRow[], days: readonly string[], record: HealthRecord): { days: number; levels: Level[]; sodium: number } {
  const within = new Set(days), eaten = kept(rows).filter((r) => within.has(r.date));
  const n = new Set(eaten.map((r) => r.date)).size;
  const per = (id: NutrientId) => (n ? sum(eaten, id) / n : 0);
  return { days: n, sodium: per('sodium'), levels: TRACKED.map((nutrient) => { const goal = record.goals.nutrients?.[nutrient.id] ?? nutrient.daily, amount = per(nutrient.id); return { nutrient, amount, goal, share: amount / goal }; }) };
}
export const closeOnes = (l: readonly Level[]): number => l.filter((x) => x.share >= CLOSE).length;
export const lowest = (l: readonly Level[], n: number): Level[] => [...l].sort((a, b) => a.share - b.share).slice(0, n);
/** Where a nutrient came from, most first, by food; and how many foods don't say. */
export function sources(rows: readonly FoodRow[], days: readonly string[], id: NutrientId): { from: { name: string; amount: number }[]; unknown: number } {
  const within = new Set(days), eaten = kept(rows).filter((r) => within.has(r.date)), by = new Map<string, number>(), missing = new Set<string>();
  const n = new Set(eaten.map((r) => r.date)).size || 1;
  for (const r of eaten) { const v = r.has[id]; if (v === undefined) missing.add(r.food); else if (v > 0) by.set(r.food, (by.get(r.food) ?? 0) + v / n); }
  return { from: [...by].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount), unknown: missing.size };
}

// Numbers

export const readings = (rows: readonly NumberRow[], what: string): NumberRow[] => rows.filter((r) => r.what === what).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
export const latest = (rows: readonly NumberRow[], what: string): NumberRow | undefined => readings(rows, what).at(-1);
export const numberWords = (r: Pick<NumberRow, 'value' | 'second' | 'unit'>): string => {
  if (r.unit === 'min') return lengthWords(r.value);
  const n = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 1 });
  return `${n(r.value)}${r.second === undefined ? '' : ` / ${n(r.second)}`}${r.unit ? ` ${r.unit}` : ''}`;
};
const LB = 2.20462;
export const inUnit = (v: number, from: string, to: string): number => (from === to || !from || !to ? v : from === 'kg' && to === 'lb' ? v * LB : from === 'lb' && to === 'kg' ? v / LB : from === 'km' && to === 'mi' ? v / 1.609344 : from === 'mi' && to === 'km' ? v * 1.609344 : v);
export const weightUnit = (r: HealthRecord): 'lb' | 'kg' => (r.units === 'us' ? 'lb' : 'kg');
/** The line through scattered readings: each point the average of the ones within a week before it. */
export function averaged(rows: readonly { date: string; value: number }[]): { date: string; value: number }[] {
  return rows.map((r, i) => { const from = addDays(r.date, -7), near = rows.slice(0, i + 1).filter((x) => x.date > from); return { date: r.date, value: near.reduce((n, x) => n + x.value, 0) / near.length }; });
}

/** "181.2 lb", "slept 7h 20m", "6412 steps", "bp 118/76", "walked 28 min": one line that is a number, not food. */
export type SaidNumber = { kind: 'number'; tracked: Tracked; value: number; second?: number; unit: string } | { kind: 'moved'; exercise: string; minutes?: number; distance?: number; far?: string };
const MOVES: [RegExp, string][] = [[/^walk(ed|ing)?\b/, 'Walk'], [/^(ran|run|running|jog(ged|ging)?)\b/, 'Run'], [/^(cycled|cycling|biked|bike( ride)?|rode)\b/, 'Cycle'], [/^(swam|swim|swimming)\b/, 'Swim'], [/^(hiked|hike|hiking)\b/, 'Hike'], [/^(rowed|rowing)\b/, 'Row'], [/^yoga\b/, 'Yoga']];
const MIN = '(?:m|min|mins|minutes?)', HOUR = '(?:h|hr|hrs|hours?)';
const spell = (s: string): number | undefined => {
  const hm = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${HOUR}(?:\\s*(?:and\\s*)?(\\d+)\\s*${MIN}?)?\\b`).exec(s);
  if (hm) return Number(hm[1]) * 60 + Number(hm[2] ?? 0);
  const m = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${MIN}\\b`).exec(s);
  return m ? Number(m[1]) : undefined;
};
export function readNumber(said: string, record: HealthRecord): SaidNumber | null {
  const s = said.trim().toLowerCase().replaceAll(/(\d),(\d{3})\b/g, '$1$2');
  const of = (id: string) => record.numbers.find((n) => n.id === id);
  const weight = of('weight');
  const w = /^(?:i\s+)?(?:weigh(?:ed|t)?(?:\s+(?:is|in at))?\s+(\d+(?:\.\d+)?)\s*(lbs?|pounds?|kgs?|kilos?)?|(\d+(?:\.\d+)?)\s*(lbs?|pounds?|kgs?|kilos?))$/.exec(s);
  if (weight && w) { const unit = w[2] ?? w[4]; return { kind: 'number', tracked: weight, value: Number(w[1] ?? w[3]), unit: unit ? (unit.startsWith('k') ? 'kg' : 'lb') : weight.unit || weightUnit(record) }; }
  const steps = /^(\d+)\s*steps?$/.exec(s) ?? /^steps\s+(\d+)$/.exec(s);
  if (steps && of('steps')) return { kind: 'number', tracked: of('steps')!, value: Number(steps[1]), unit: '' };
  if (/^(slept|sleep)\b/.test(s) && of('sleep')) { const m = spell(s) ?? (() => { const h = /(\d+(?:\.\d+)?)$/.exec(s); return h && Number(h[1]) <= 24 ? Number(h[1]) * 60 : undefined; })(); if (m) return { kind: 'number', tracked: of('sleep')!, value: Math.round(m), unit: 'min' }; }
  for (const [is, exercise] of MOVES) if (is.test(s)) {
    const minutes = spell(s), far = /(\d+(?:\.\d+)?)\s*(mi|miles?|km|k|kilometers?|kilometres?)\b/.exec(s);
    if (minutes || far) return { kind: 'moved', exercise, ...(minutes ? { minutes } : {}), ...(far ? { distance: Number(far[1]), far: far[2]!.startsWith('m') ? 'mi' : 'km' } : {}) };
  }
  for (const tracked of record.numbers) {
    const m = new RegExp(`^${tracked.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(\\d+(?:\\.\\d+)?)(?:\\s*(?:/|over)\\s*(\\d+(?:\\.\\d+)?))?`).exec(s);
    if (m) return { kind: 'number', tracked, value: Number(m[1]), ...(m[2] ? { second: Number(m[2]) } : {}), unit: tracked.unit };
  }
  return null;
}

// Workouts

export interface Workout { key: string; date: string; start: string; minutes: number; name: string; sets: SetRow[] }
export function workoutsOf(rows: readonly SetRow[]): Workout[] {
  const by = new Map<string, Workout>();
  for (const r of rows) { const k = `${r.date} ${r.start} ${r.workout}`, w = by.get(k); if (w) { w.sets.push(r); w.minutes = Math.max(w.minutes, r.minutes); } else by.set(k, { key: k, date: r.date, start: r.start, minutes: r.minutes, name: r.workout || r.exercise, sets: [r] }); }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}
export const muscleOf = (name: string, record: HealthRecord): Muscle | undefined => record.exercises.find((e) => e.name.toLowerCase() === name.toLowerCase())?.muscle ?? exerciseOf(name)?.muscle;
export const isCardio = (w: Workout, record: HealthRecord): boolean => w.sets.every((s) => muscleOf(s.exercise, record) === 'Cardio');
const isWork = (s: SetRow) => !/^warm/i.test(s.set);
/** Two names for one exercise are one: "Bench Press (Barbell)" from another app, and Health's "Bench press". */
const same = (a: string, b: string) => exerciseName(a).toLowerCase() === exerciseName(b).toLowerCase();

export function musclesLast(rows: readonly SetRow[], record: HealthRecord, today: string): { muscle: Muscle; sets: number }[] {
  const from = addDays(today, -6), by = new Map<Muscle, number>();
  for (const s of rows) if (s.date >= from && s.date <= today && isWork(s)) { const m = muscleOf(s.exercise, record); if (m && m !== 'Cardio') by.set(m, (by.get(m) ?? 0) + 1); }
  return [...by].map(([muscle, sets]) => ({ muscle, sets })).sort((a, b) => b.sets - a.sets);
}

export interface Lift { weight: number; reps: number; seconds?: number }
/** Whether `a` beats `b`: more weight, or as much for more of them. */
export const beats = (a: Lift, b: Lift): boolean => a.weight > b.weight || (a.weight === b.weight && (a.reps > b.reps || (a.reps === b.reps && (a.seconds ?? 0) > (b.seconds ?? 0))));
const liftOf = (s: SetRow, unit: string): Lift => ({ weight: Number(inUnit(s.weight ?? 0, s.unit, unit).toFixed(1)), reps: s.reps ?? 0, ...(s.seconds ? { seconds: s.seconds } : {}) });
export const setWords = (l: Lift | LiveSet, unit: string): string => {
  const reps = l.reps ?? 0, w = l.weight ? `${Number(l.weight.toFixed(1))} ${unit}` : '';
  return l.seconds && !reps ? `${l.seconds < 120 ? `${l.seconds} seconds` : lengthWords(l.seconds / 60)}${w ? `, ${w}` : ''}` : w ? `${w} × ${reps}` : `${reps}`;
};
/** The heaviest set of each day it was done, oldest first. */
export function history(rows: readonly SetRow[], name: string, unit: string): { date: string; best: Lift; sets: Lift[] }[] {
  const by = new Map<string, Lift[]>();
  for (const s of rows) if (isWork(s) && same(s.exercise, name)) by.set(s.date, [...(by.get(s.date) ?? []), liftOf(s, unit)]);
  return [...by].sort(([a], [b]) => a.localeCompare(b)).map(([date, sets]) => ({ date, sets, best: sets.reduce((x, y) => (beats(y, x) ? y : x)) }));
}
export interface Best { name: string; date: string; now: Lift; was: Lift }
/** Exercises whose heaviest set was beaten, newest first. The first time an exercise is done is not a best yet. */
export function bests(rows: readonly SetRow[], record: HealthRecord, unit: string): Best[] {
  const names = [...new Set(rows.filter((s) => muscleOf(s.exercise, record) !== 'Cardio').map((s) => exerciseName(s.exercise)))];
  return names.flatMap((name) => { let best: Lift | null = null, last: Best | null = null; for (const d of history(rows, name, unit)) { if (best && beats(d.best, best)) last = { name, date: d.date, now: d.best, was: best }; if (!best || beats(d.best, best)) best = d.best; } return last ? [last] : []; }).sort((a, b) => b.date.localeCompare(a.date));
}
export function records(rows: readonly SetRow[], record: HealthRecord, unit: string): { name: string; date: string; best: Lift }[] {
  return [...new Set(rows.filter((s) => muscleOf(s.exercise, record) !== 'Cardio').map((s) => exerciseName(s.exercise)))].map((name) => { const all = history(rows, name, unit); const top = all.reduce((a, b) => (beats(b.best, a.best) ? b : a), all[0]!); return top ? { name, date: top.date, best: top.best } : null; }).filter((x): x is { name: string; date: string; best: Lift } => x !== null).sort((a, b) => a.name.localeCompare(b.name));
}
/** The sets of the last time it was done, before the workout going on. */
export function lastTime(rows: readonly SetRow[], name: string, unit: string): { date: string; work: Lift[]; warm: Lift[] } | null {
  const mine = rows.filter((s) => same(s.exercise, name)), date = mine.reduce((m, s) => (s.date > m ? s.date : m), '');
  if (!date) return null;
  const then = mine.filter((s) => s.date === date);
  return { date, work: then.filter(isWork).map((s) => liftOf(s, unit)), warm: then.filter((s) => !isWork(s)).map((s) => liftOf(s, unit)) };
}

const minutesOf = (e: Planned): number => ((e.sets + (e.warmup ?? 0)) * ((e.seconds ?? (e.reps ?? 8) * 4) + (e.with ? (e.rest ?? 90) / 2 : (e.rest ?? 90)))) / 60 + 1;
export const routineMinutes = (r: Routine): number => Math.max(5, Math.round(r.exercises.reduce((n, e) => n + minutesOf(e), 0) / 5) * 5);
/** The routine for a day: one with that day named, or none. */
export const routineFor = (record: HealthRecord, date: string): Routine | undefined => record.routines.find((r) => r.days?.includes(weekday(date)));

/** A workout begun from a routine: each set as it was the last time, or as the routine says. */
export function begin(routine: Routine | null, rows: readonly SetRow[], record: HealthRecord, now: Date): Live {
  const unit = weightUnit(record);
  return { name: routine?.name ?? 'Workout', started: now.toISOString(), ...(routine ? { routine: routine.id } : {}), exercises: (routine?.exercises ?? []).map((p) => liveOf(p, rows, unit)) };
}
export function liveOf(p: Planned, rows: readonly SetRow[], unit: string): LiveExercise {
  const last = lastTime(rows, p.name, unit);
  const filled = (from: Lift | undefined, share = 1): LiveSet => {
    const weight = p.weight ?? from?.weight, seconds = p.seconds ?? (from?.reps ? undefined : from?.seconds), reps = seconds ? undefined : (p.reps ?? from?.reps ?? 8);
    return { ...(weight ? { weight: share === 1 ? weight : Math.round((weight * share) / 5) * 5 } : {}), ...(reps ? { reps } : {}), ...(seconds ? { seconds } : {}) };
  };
  return {
    name: p.name, ...(p.rest ? { rest: p.rest } : {}), ...(p.with ? { with: p.with } : {}),
    sets: [...Array.from({ length: p.warmup ?? 0 }, (_, i): LiveSet => ({ ...(last?.warm[i] ? { ...(last.warm[i].weight ? { weight: last.warm[i].weight } : {}), reps: last.warm[i].reps || 8 } : filled(last?.work[0], 0.7)), warmup: true })), ...Array.from({ length: p.sets }, (_, i) => filled(last?.work[i] ?? last?.work.at(-1)))],
  };
}
/** The exercise being done: the first with a set left, or none. Two done in turn are taken in turn. */
export function currentOf(live: Live): { exercise: number; set: number } | null {
  let best: { exercise: number; set: number } | null = null;
  for (const [i, e] of live.exercises.entries()) {
    const at = e.sets.findIndex((s) => !s.done);
    if (at < 0) continue;
    if (!best) { best = { exercise: i, set: at }; continue; }
    const first = live.exercises[best.exercise]!;
    if (first.with && same(first.with, e.name) && at < best.set) return { exercise: i, set: at };
    break;
  }
  return best;
}
export const REST = 90;
export function finish(live: Live, record: HealthRecord, now: Date): SetRow[] {
  const at = new Date(live.started), minutes = Math.max(1, Math.round((now.getTime() - at.getTime()) / 60_000)), unit = weightUnit(record);
  return live.exercises.flatMap((e) => { let n = 0; return e.sets.flatMap((s) => { if (!s.done) return []; if (!s.warmup) n += 1; return [{ date: dateOf(at), start: clockOf(at), minutes, workout: live.name, exercise: e.name, set: s.warmup ? 'warm-up' : String(n), ...(s.weight ? { weight: s.weight } : {}), unit: s.weight ? unit : '', ...(s.reps ? { reps: s.reps } : {}), ...(s.seconds ? { seconds: s.seconds } : {}), far: '', note: '' } satisfies SetRow]; }); });
}

/** "Did 8 at 135", "135 x 8", "8 reps", "45 seconds". */
export function readSet(said: string): { weight?: number; reps?: number; seconds?: number } | null {
  const s = said.trim().toLowerCase().replace(/^(i\s+)?(did|got|made)\s+/, '').replace(/[.!]$/, '');
  const n = '(\\d+(?:\\.\\d+)?)', unit = '(?:\\s*(?:lbs?|pounds?|kgs?|kilos?))?';
  const at = new RegExp(`^${n}(?:\\s*reps?)?\\s*(?:at|with|@)\\s*${n}${unit}$`).exec(s);
  if (at) return { reps: Number(at[1]), weight: Number(at[2]) };
  const by = new RegExp(`^${n}${unit}\\s*(?:x|×|\\*|for)\\s*${n}(?:\\s*reps?)?$`).exec(s);
  if (by) return { weight: Number(by[1]), reps: Number(by[2]) };
  const time = /^(\d+)\s*(s|sec|secs|seconds?)$/.exec(s);
  if (time) return { seconds: Number(time[1]) };
  const only = /^(\d+)(\s*reps?)?$/.exec(s);
  return only ? { reps: Number(only[1]) } : null;
}

/** The plates for one side of the bar, heaviest first; null when they can't make it. */
export function platesFor(weight: number, unit: 'lb' | 'kg'): { bar: number; each: number[] } | null {
  const bar = unit === 'lb' ? 45 : 20, sizes = unit === 'lb' ? [45, 35, 25, 10, 5, 2.5] : [25, 20, 15, 10, 5, 2.5, 1.25];
  let left = (weight - bar) / 2;
  if (left < 0) return null;
  const each: number[] = [];
  for (const s of sizes) while (left >= s - 1e-6 && each.length < 12) { each.push(s); left -= s; }
  return Math.abs(left) < 0.01 ? { bar, each } : null;
}

const NAMES = /^(greek|romanian|bulgarian|russian|nordic|arnold|pallof|swiss|french|italian|mexican|indian|chinese|thai|caesar|brie|v-|t-)/i;
/** A food or an exercise in the middle of a line: small letters, except where it starts with a name. */
export const inWords = (name: string): string => (NAMES.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1));
