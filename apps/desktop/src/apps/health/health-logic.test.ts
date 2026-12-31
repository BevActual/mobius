import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { HealthFood } from '@mobius/shared';
import { changedYears, FOOD_COLUMNS, NOTHING, parseRecord, readFood, readNumbers, readSets, readYears, starterRecord, writeFood, writeRecord, type FoodRow, type HealthRecord, type SetRow } from './health-format';
import { EXERCISES, exerciseName, exerciseOf } from './health-exercises';
import { NUTRIENT_IDS } from './health-nutrients';
import { again, averaged, begin, bests, currentOf, finish, history, inWords, levels, mealsOf, musclesLast, platesFor, readNumber, readSet, reweigh, routineMinutes, rowOf, sources, sum, weekOf, workoutsOf } from './health-logic';

const RUST = new URL('../../../../../crates/mobius-workspace/src/health/', import.meta.url);
const EGG: HealthFood = { id: '01123', name: 'Egg', usda: 'Egg, whole, raw, fresh', grams: 50, one: 'egg', weights: [], per100: { kcal: 143, protein: 12.56, vitd: 2 } };
const at = { id: 'm1-0', date: '2026-12-30', time: '07:50', meal: 'Breakfast' };
const set = (date: string, exercise: string, n: string, weight: number, reps: number): SetRow => ({ date, start: '18:00', minutes: 50, workout: 'Upper body', exercise, set: n, weight, unit: 'lb', reps, far: '', note: '' });

describe('the files', () => {
  it('has the columns and the starter that Rust writes', () => {
    const mod = readFileSync(new URL('mod.rs', RUST), 'utf8'), foods = readFileSync(new URL('foods.rs', RUST), 'utf8');
    const names = (text: string, name: string) => [...new RegExp(`${name}: \\[&str; \\d+\\] = \\[([^\\]]+)\\]`).exec(text)![1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(names(foods, 'NUTRIENTS')).toEqual([...NUTRIENT_IDS]);
    expect([...names(mod, 'FOOD_COLUMNS'), ...NUTRIENT_IDS]).toEqual([...FOOD_COLUMNS]);
    const body = /concat!\(([\s\S]*?)\n {4}\)/.exec(mod)![1]!;
    const starter = [...body.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string).join('');
    expect(starter).toBe(writeRecord(starterRecord()));
  });
  it('writes a record as it was read, with what it does not know', () => {
    const r: HealthRecord = { ...starterRecord(), goals: { kcal: 2300, nutrients: { vitd: 25 } }, routines: [{ id: 'r1', name: 'Upper', days: ['mon'], exercises: [{ name: 'Bench press', sets: 3, reps: 8, weight: 135 }] }], hideCalories: true, rest: { mine: [1] } };
    const back = parseRecord(writeRecord(r));
    expect('record' in back && back.record).toEqual(r);
    expect(parseRecord('{')).toHaveProperty('problem');
    expect(parseRecord('{"version":2}')).toHaveProperty('problem');
  });
  it('keeps a column somebody added, a waiting meal and an unknown amount', () => {
    const text = `id,date,food,grams,waiting,kcal,Mood\nm1-0,2026-12-30,"Soup, tomato",200,yes: Salt is a guess.,60,good\n`;
    const [r] = readFood(text);
    expect(r).toMatchObject({ food: 'Soup, tomato', waiting: 'Salt is a guess.', has: { kcal: 60 }, more: { Mood: 'good' } });
    expect(r!.has.vitd).toBeUndefined();
    expect(readFood(writeFood([r!]))).toEqual([r]);
    expect(readSets('date,exercise,set,weight\n2026-12-30,Squat,1,\nnot a date,Squat,1,5\n')).toHaveLength(1);
    expect(readNumbers('date,what,value\n2026-12-30,weight,\n')).toHaveLength(0);
  });
  it('writes only the years that changed, and an emptied one', () => {
    const a = rowOf(EGG, 100, at), old = { ...a, id: 'm0-0', date: '2025-01-02' };
    const was = { ...NOTHING, food: [old, a] };
    expect(changedYears(was, { ...was, food: [old, reweigh(a, 50)] }).map((f) => f.name)).toEqual(['food-2026']);
    const gone = changedYears(was, { ...was, food: [a] });
    expect(gone).toHaveLength(1);
    expect(readYears(gone).food).toEqual([]);
  });
});

describe('food', () => {
  it('takes its numbers from the table, and another amount scales them', () => {
    const r = rowOf(EGG, 100, at);
    expect(r.has).toEqual({ kcal: 143, protein: 12.56, vitd: 2 });
    expect(reweigh(r, 50).has.kcal).toBe(71.5);
  });
  it('counts what was kept, by meal and by day with anything in it', () => {
    const rows: FoodRow[] = [rowOf(EGG, 100, at), { ...rowOf(EGG, 200, { ...at, id: 'm2-0', meal: 'Lunch', time: '12:00' }), waiting: '' }, rowOf({ ...EGG, name: 'Toast', per100: { kcal: 300 } }, 100, { ...at, id: 'm3-0', date: '2026-12-28' })];
    expect(mealsOf(rows).map((m) => m.name)).toEqual(['Breakfast', 'Breakfast', 'Lunch']);
    const week = levels(rows, weekOf('2026-12-30'), starterRecord());
    expect(week.days).toBe(2);
    expect(week.levels.find((l) => l.nutrient.id === 'vitd')).toMatchObject({ amount: 1, share: 0.05 });
    expect(sources(rows, weekOf('2026-12-30'), 'vitd')).toEqual({ from: [{ name: 'Egg', amount: 1 }], unknown: 1 });
    expect(sum(again(rows, '2026-12-31'), 'kcal')).toBe(443);
  });
});

describe('a number said', () => {
  const r = { ...starterRecord(), numbers: [...starterRecord().numbers, { id: 'bp', name: 'Blood pressure', unit: '', two: true }] };
  it.each([
    ['weight 181.2', { kind: 'number', value: 181.2, unit: 'lb' }], ['82 kg', { kind: 'number', value: 82, unit: 'kg' }], ['slept 7h 20m', { kind: 'number', value: 440, unit: 'min' }], ['slept 7.5 hours', { value: 450 }], ['slept 8', { value: 480 }],
    ['6,412 steps', { value: 6412 }], ['walked 28 min', { kind: 'moved', exercise: 'Walk', minutes: 28 }], ['ran 5k in 27 min', { exercise: 'Run', minutes: 27, distance: 5, far: 'km' }], ['blood pressure 118/76', { value: 118, second: 76 }],
  ])('%s', (said, is) => expect(readNumber(said, r)).toMatchObject(is));
  it.each(['two eggs and toast', '200 g rice', '1 lb steak', 'banana'])('%s is food', (said) => expect(readNumber(said, r)).toBeNull());
  it('is a set', () => {
    expect(readSet('Did 8 at 135')).toEqual({ reps: 8, weight: 135 });
    expect(readSet('135 lb x 8')).toEqual({ reps: 8, weight: 135 });
    expect(readSet('45 seconds')).toEqual({ seconds: 45 });
    expect(readSet('swap this')).toBeNull();
  });
});

describe('workouts', () => {
  const rows = [set('2026-12-21', 'Bench Press (Barbell)', '1', 125, 8), set('2026-12-28', 'Bench press', 'warm-up', 95, 8), set('2026-12-28', 'Bench press', '1', 130, 8), set('2026-12-28', 'Bench press', '2', 130, 7), set('2026-12-28', 'Squat', '1', 185, 5)];
  const record: HealthRecord = { ...starterRecord(), routines: [{ id: 'r1', name: 'Upper', days: ['wed'], exercises: [{ name: 'Bench press', sets: 2, warmup: 1, reps: 8 }, { name: 'Overhead press', sets: 2, reps: 8, weight: 75, with: 'Pull-up' }, { name: 'Pull-up', sets: 2, reps: 8 }, { name: 'Plank', sets: 1, seconds: 45 }] }] };
  it('knows an exercise by the names other apps use', () => {
    expect(exerciseName('Bench Press (Barbell)')).toBe('Bench press');
    expect(exerciseOf('Bench Press (Dumbbell)')).toMatchObject({ name: 'Dumbbell bench press', muscle: 'Chest', bar: false });
    expect(exerciseName('Pull Up')).toBe('Pull-up');
    expect(exerciseOf('Underwater basket weaving')).toBeUndefined();
    expect(new Set(EXERCISES.map((e) => e.name.toLowerCase())).size).toBe(EXERCISES.length);
  });
  it('finds what was beaten, what is worked and what the last time was', () => {
    expect(bests(rows, record, 'lb')).toEqual([{ name: 'Bench press', date: '2026-12-28', now: { weight: 130, reps: 8 }, was: { weight: 125, reps: 8 } }]);
    expect(musclesLast(rows, record, '2026-12-30')).toEqual([{ muscle: 'Chest', sets: 2 }, { muscle: 'Legs', sets: 1 }]);
    expect(history(rows, 'Bench press', 'lb').map((d) => d.best.weight)).toEqual([125, 130]);
    expect(workoutsOf(rows)).toHaveLength(2);
  });
  it('begins as the last time, goes on in turn, and is kept set by set', () => {
    const live = begin(record.routines[0]!, rows, record, new Date(2026, 11, 30, 18, 5));
    expect(live.exercises[0]!.sets).toEqual([{ weight: 95, reps: 8, warmup: true }, { weight: 130, reps: 8 }, { weight: 130, reps: 8 }]);
    expect(live.exercises[1]!.sets[0]).toEqual({ weight: 75, reps: 8 });
    expect(live.exercises[3]!.sets).toEqual([{ seconds: 45 }]);
    const order: string[] = [];
    for (let c = currentOf(live); c; c = currentOf(live)) { order.push(live.exercises[c.exercise]!.name[0]!); live.exercises[c.exercise]!.sets[c.set]!.done = true; }
    expect(order.join('')).toBe('BBBOPOPP');
    delete live.exercises[3]!.sets[0]!.done;
    const done = finish(live, record, new Date(2026, 11, 30, 18, 55));
    expect(done).toHaveLength(7);
    expect(done[0]).toMatchObject({ date: '2026-12-30', start: '18:05', minutes: 50, set: 'warm-up', weight: 95, unit: 'lb' });
    expect(routineMinutes(record.routines[0]!)).toBeGreaterThan(5);
  });
  it('puts plates on the bar', () => {
    expect(platesFor(135, 'lb')).toEqual({ bar: 45, each: [45] });
    expect(platesFor(182.5, 'lb')).toBeNull();
    expect(platesFor(100, 'kg')).toEqual({ bar: 20, each: [25, 15] });
    expect(platesFor(30, 'lb')).toBeNull();
  });
  it('draws an average a week long', () => {
    expect(averaged([{ date: '2026-12-01', value: 180 }, { date: '2026-12-03', value: 182 }, { date: '2026-12-20', value: 178 }]).map((p) => p.value)).toEqual([180, 181, 178]);
  });
  it('writes a name in the middle of a line, and leaves a place its capital', () => {
    expect(['Bent-over row', 'Romanian deadlift', 'Greek yogurt'].map(inWords)).toEqual(['bent-over row', 'Romanian deadlift', 'Greek yogurt']);
  });
});
