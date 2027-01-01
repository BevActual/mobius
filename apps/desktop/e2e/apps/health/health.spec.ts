import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';
import { callsTool, says, startModel, type ModelFixture } from '../../model-fixture';

/** Health in a window: food typed and kept, a meal Mobius puts there, a workout set by set, and other apps' files. */
let fixture: Fixture, mobius: Launched | undefined, model: ModelFixture, userData: string;
const folder = () => path.join(userData, 'workspace', 'health', 'Health');
const beside = (name: string) => path.join(folder(), 'My health files', name);
const read = (name: string) => fs.readFileSync(beside(name), 'utf8');
const record = () => JSON.parse(fs.readFileSync(path.join(folder(), 'My health.json'), 'utf8')) as { now?: { exercises: { name: string }[] }; goals: Record<string, number>; hideCalories?: boolean };
/** A Wednesday. */
const TODAY = '2026-12-30';
const day = (n: number) => { const d = new Date(`${TODAY}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const RECORD = {
  version: 1, units: 'us', goals: { kcal: 2300, protein: 140, carbs: 265, fat: 75 }, meals: [],
  routines: [
    { id: 'r1', name: 'Upper body', days: ['wed'], exercises: [{ name: 'Bench press', sets: 4, warmup: 1, reps: 8, weight: 135 }, { name: 'Bent-over row', sets: 3, reps: 10, weight: 115 }, { name: 'Overhead press', sets: 3, reps: 8, weight: 75, with: 'Pull-up' }, { name: 'Pull-up', sets: 3, reps: 8 }, { name: 'Plank', sets: 3, seconds: 45 }] },
    { id: 'r2', name: 'Lower body', days: ['mon', 'fri'], exercises: [{ name: 'Squat', sets: 4, reps: 5 }, { name: 'Romanian deadlift', sets: 3, reps: 8 }, { name: 'Leg press', sets: 3, reps: 10 }, { name: 'Calf raise', sets: 3, reps: 12 }] },
    { id: 'r3', name: 'Pull day', exercises: [{ name: 'Deadlift', sets: 3, reps: 5 }, { name: 'Pull-up', sets: 3, reps: 8 }, { name: 'Seated row', sets: 3, reps: 8 }, { name: 'Dumbbell curl', sets: 3, reps: 12 }] },
    { id: 'r4', name: 'Hotel room', exercises: [{ name: 'Push-up', sets: 3, reps: 15 }, { name: 'Split squat', sets: 3, reps: 10 }, { name: 'Plank', sets: 3, seconds: 45 }] },
  ],
  numbers: [{ id: 'weight', name: 'Weight', unit: 'lb' }, { id: 'steps', name: 'Steps', unit: '' }, { id: 'sleep', name: 'Sleep', unit: 'min' }, { id: 'heart', name: 'Resting heart rate', unit: '' }, { id: 'pressure', name: 'Blood pressure', unit: '', two: true }],
};
function seed(): void {
  fs.mkdirSync(path.join(folder(), 'My health files'), { recursive: true });
  fs.writeFileSync(path.join(folder(), 'My health.json'), JSON.stringify(RECORD, null, 2));
  const food = ['id,date,time,meal,food,usda,grams,kcal,protein,carbs,fat,fiber,sodium,vita,vitc,vitd,vite,vitk,b1,b2,b3,b6,folate,b12,calcium,iron,magnesium,phosphorus,potassium,zinc,copper,selenium'];
  for (let n = -13; n <= 0; n += 1) {
    const wave = Math.round(Math.sin(n * 1.7) * 90);
    food.push(`b${n + 20}-0,${day(n)},07:50,Breakfast,Greek yogurt,01256,200,${146 + (n ? 60 : 0)},20,8,4,0,72,8,0,0,0.02,0,0.05,0.56,0.42,0.13,14,1.5,220,0.14,22,270,282,1.04,0.03,19.4`, `b${n + 20}-1,${day(n)},07:50,Breakfast,Granola,08212,45,217,5,29,9,3.5,9,1,0,,3.5,2,0.2,0.1,1,0.1,33,0,32,1.8,58,155,210,1.5,0.2,12`, `b${n + 20}-2,${day(n)},07:50,Breakfast,Banana,09040,118,105,1,27,0,3,1,4,10,0,0.12,0.6,0.04,0.09,0.8,0.43,24,0,6,0.3,32,26,422,0.2,0.09,1.2`, `c${n + 20}-0,${day(n)},10:15,Snack,Flat white,,240,110,7,9,6,0,90,60,0,1.2,0.1,0.4,0.1,0.4,0.2,0.1,11,1,250,0.1,30,200,340,0.9,0.03,8`);
    if (n) food.push(`l${n + 20}-0,${day(n)},12:40,Lunch,Chicken and rice,,430,${640 + wave},52,61,19,4,520,60,60,0.3,2.4,80,0.4,0.4,20,1.3,95,0.6,70,3,90,480,900,3,0.4,48`, `d${n + 20}-0,${day(n)},19:00,Dinner,"Salmon, potatoes and beans",,520,${980 + wave},48,90,38,11,610,40,30,2,3,40,0.6,0.5,14,1.4,110,3,110,4,110,520,1500,3,0.4,50`);
  }
  fs.writeFileSync(beside('food-2026.csv'), `${food.join('\n')}\n`);
  const sets = ['date,start,minutes,workout,exercise,set,weight,unit,reps,seconds,distance,far,note'];
  const bench = [105, 110, 110, 115, 120, 120, 125, 130, 130, 130];
  bench.forEach((w, i) => { const d = day((i - 10) * 7), press = (n: string, lb: number, reps: number) => sets.push(`${d},18:00,50,Upper body,Bench press,${n},${lb},lb,${reps},,,,`); press('warm-up', 95, 8); press('1', w, 8); press('2', w, 8); press('3', w, 7); press('4', w, 7); for (const s of [1, 2, 3]) sets.push(`${d},18:00,50,Upper body,Bent-over row,${s},115,lb,10,,,,`, `${d},18:00,50,Upper body,Overhead press,${s},70,lb,8,,,,`, `${d},18:00,50,Upper body,Pull-up,${s},,,${9 - s},,,,`); });
  for (const [n, lb] of [[-16, 175], [-9, 180], [-2, 185]] as const) for (const s of [1, 2, 3, 4]) sets.push(`${day(n)},17:30,52,Lower body,Squat,${s},${lb},lb,5,,,,`, `${day(n)},17:30,52,Lower body,Leg press,${s},270,lb,10,,,,`, `${day(n)},17:30,52,Lower body,Hanging leg raise,${s},,,10,,,,`);
  for (const s of [1, 2, 3]) sets.push(`${day(-18)},17:00,45,Pull day,Seated row,${s},110,lb,8,,,,`, `${day(-4)},17:00,45,Pull day,Seated row,${s},120,lb,8,,,,`, `${day(-4)},17:00,45,Pull day,Dumbbell curl,${s},30,lb,12,,,,`);
  sets.push(`${day(-3)},09:10,29,Run,Run,1,,,,1740,3.1,mi,`, `${TODAY},12:05,28,Walk,Walk,1,,,,1680,1.4,mi,`);
  fs.writeFileSync(beside('sets-2026.csv'), `${sets.join('\n')}\n`);
  const numbers = ['date,time,what,value,second,unit,from'], weights = [184.8, 184.2, 184.9, 184.1, 183.6, 184.3, 183.4, 183.9, 183, 182.6, 183.3, 182.4, 182.9, 182, 182.4, 181.6, 182.1, 181.5, 181.8, 181.2], sleep = [426, 408, 444, 372, 474, 486, 420, 432, 396, 438, 414, 492, 468, 440];
  weights.forEach((w, i) => numbers.push(`${day(Math.round((i - 19) * 4.7))},07:05,weight,${w},,lb,`));
  sleep.forEach((m, i) => numbers.push(`${day(i - 13)},,sleep,${m},,min,`));
  numbers.push(`${TODAY},,steps,6412,,,`, `${TODAY},,heart,58,,,`, `${TODAY},07:10,pressure,118,76,,`);
  fs.writeFileSync(beside('numbers-2026.csv'), `${numbers.join('\n')}\n`);
}

/** What Mobius does when it is asked. */
const LUNCH = [callsTool('health-log', { meal: 'Lunch', date: TODAY, time: '12:40', note: 'Oil doesn’t show in a photo.', foods: [{ id: '05064', grams: 150 }, { id: '20045', grams: 180, name: 'White rice' }] }), says(['It is in Health.'])];

test.beforeEach(async () => { fixture = await startFixture(); model = await startModel(LUNCH); userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-health-')); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await model.close(); await fixture.close(); removeTestData(userData); });

const shell = () => mobius!.shell;
const view = () => shell().getByRole('region', { name: 'Health: My health' });
const card = () => shell().locator('.dock.inspector[data-beside]');
const show = (name: string) => shell().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name }).click();
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `health-${name}.png`) }); } };
const both = async (name: string) => { if (!process.env.MOBIUS_SCREENS) return; await shot(name); await shell().emulateMedia({ colorScheme: 'dark' }); await shot(`${name}-dark`); await shell().emulateMedia({ colorScheme: 'light' }); };

async function start(at = `${TODAY}T18:05:00`): Promise<void> {
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Alt+Home');
  const desk = shell().getByRole('region', { name: 'The Desk' });
  await expect(desk).toBeVisible({ timeout: 15_000 });
  await shell().clock.setFixedTime(new Date(at));
  await desk.getByRole('button', { name: 'All apps' }).click();
  await desk.getByRole('dialog', { name: 'All apps' }).getByRole('button', { name: 'Health', exact: true }).click();
}

test('food typed in words is looked up here, put right with a slider, and undone', async () => {
  seed();
  await start();
  await expect(view()).toContainText('Calories left today');
  await expect(view().locator('.health-big')).toHaveText('1,722');
  await both('today');
  const field = view().getByRole('textbox', { name: 'What you ate' });
  await field.fill('two eggs and toast');
  await expect(view().locator('.health-foot-said')).toContainText('Egg');
  await shot('typed');
  await field.press('Enter');
  await expect(card()).toContainText('Food facts: USDA');
  await expect.poll(() => read('food-2026.csv')).toMatch(/2026-12-30,18:05,Dinner,Egg,\d+,100,/);
  await expect(view().getByRole('region', { name: 'Eaten' })).toContainText('Dinner');
  await both('meal');
  const egg = card().getByRole('slider', { name: 'Egg' });
  await egg.focus();
  await egg.press('ArrowRight');
  await expect.poll(() => read('food-2026.csv')).toMatch(/Dinner,Egg,\d+,105,/);
  await card().getByRole('button', { name: 'Save as a meal' }).click();
  await expect.poll(() => fs.readFileSync(path.join(folder(), 'My health.json'), 'utf8')).toContain('"Dinner: ');
  await view().getByRole('heading', { name: 'Eaten' }).click();
  for (let i = 0; i < 3; i += 1) await shell().keyboard.press('Control+z');
  await expect.poll(() => read('food-2026.csv')).not.toContain('Dinner,Egg');
  // A number and a walk go in from the same field.
  await field.fill('weight 180.8');
  await field.press('Enter');
  await field.fill('walked 30 min');
  await field.press('Enter');
  await expect.poll(() => read('numbers-2026.csv')).toContain('18:05,weight,180.8,,lb');
  await expect.poll(() => read('sets-2026.csv')).toContain('17:35,30,Walk,Walk,1,,,,1800');
});

test('a meal Mobius puts there waits for Keep, and calories can be left off', async () => {
  seed();
  await start();
  await expect(view().locator('.health-big')).toHaveText('1,722');
  // Mobius puts it there while the person is in Health.
  await view().getByRole('textbox', { name: 'What you ate' }).fill('zorblat stew');
  await view().getByRole('button', { name: 'Ask Mobius' }).click();
  await shell().getByRole('group', { name: 'Approval needed: health.log' }).getByRole('button', { name: 'Allow once' }).click();
  const waiting = view().getByRole('region', { name: 'Lunch, not kept yet' });
  await expect(waiting).toContainText('about 482');
  await expect(view().locator('.health-big')).toHaveText('1,722');
  await waiting.getByRole('button', { name: 'Edit' }).click();
  await expect(card()).toContainText('Oil doesn’t show in a photo.');
  await both('waiting');
  await card().getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(view().locator('.health-big')).toHaveText('1,240');
  await view().getByRole('button', { name: 'See all' }).click();
  await expect(view()).toContainText('of 20 are close or there');
  await view().getByRole('button', { name: /Vitamin D/ }).click();
  await expect(card()).toContainText('Where it came from');
  await both('vitamins');
  await shell().getByRole('button', { name: /Today/ }).first().click();
  await expect(view().getByRole('region', { name: 'Eaten' })).toBeVisible();
  await shell().getByRole('button', { name: 'File: My health' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Show calories' }).click();
  await expect(view().locator('.health-big')).toContainText(' g');
  await expect.poll(() => record().hideCalories).toBe(true);
});

test('a workout goes set by set, and is written down when it is finished', async () => {
  seed();
  await start();
  await show('Workouts');
  await expect(view().getByRole('heading', { name: 'Upper body' })).toBeVisible();
  await expect(view().getByRole('region', { name: 'New bests' })).toContainText('185 lb × 5');
  await both('routines');
  await view().getByRole('button', { name: 'Start Upper body' }).click();
  await expect(view()).toContainText('just started');
  const done = (n: string) => view().getByRole('button', { name: `Set ${n} done` });
  await done('Warm-up').click();
  await done('1').click();
  await expect(card()).toContainText('New best');
  await expect(card()).toContainText('Rest');
  const field = view().getByRole('textbox', { name: 'Say a set' });
  await field.fill('Did 7 at 140');
  await field.press('Enter');
  await expect(done('2')).toHaveAttribute('aria-pressed', 'true');
  await expect(view()).toContainText('Best 140 lb × 7, today');
  await both('workout');
  await expect.poll(() => record().now?.exercises[0]?.name).toBe('Bench press'); // Kept as it goes: nothing is lost if Mobius closes.
  // One never done before has no last time to look at; its sets are counted all the same.
  await view().getByRole('button', { name: /^Plank/ }).click();
  for (const n of ['1', '2', '3']) await expect(done(n)).toBeVisible();
  await view().getByRole('button', { name: 'Finish' }).click();
  await expect.poll(() => read('sets-2026.csv')).toMatch(/2026-12-30,18:05,1,Upper body,Bench press,2,140,lb,7/);
  await expect.poll(() => record().now).toBeUndefined();
  await show('Trends');
  await expect(view()).toContainText('Down 3.');
  await both('trends');
});

test('with nothing in it, another app’s file starts it', async () => {
  await start();
  await expect(shell().getByRole('region', { name: 'Nothing in Health yet' })).toBeVisible();
  await shot('empty');
  const strong = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n2026-12-28 18:00:00,"Leg day",52m,"Squat (Barbell)",1,185.0,5,0,0.0,,,\n';
  await shell().getByLabel('File to bring in').setInputFiles({ name: 'strong.csv', mimeType: 'text/csv', buffer: Buffer.from(strong) });
  const dialog = shell().getByRole('dialog', { name: 'From Strong' });
  await expect(dialog).toContainText('1 workout');
  await shot('bring-in');
  await dialog.getByRole('button', { name: 'Bring it in' }).click();
  await expect.poll(() => read('sets-2026.csv')).toContain('Leg day,Squat,1,185,lb,5');
  await show('Today');
  await expect(view()).toContainText('Nothing written down yet.');
  await view().getByRole('button', { name: 'Set a goal' }).click();
  const goals = shell().getByRole('dialog', { name: 'Your goals' });
  await goals.getByRole('textbox', { name: 'Calories' }).fill('900');
  await goals.getByRole('textbox', { name: 'Protein' }).click();
  await expect(goals.getByRole('alert')).toContainText('doctor');
  await expect(goals.getByRole('button', { name: 'Save' })).toBeDisabled();
  await goals.getByRole('textbox', { name: 'Calories' }).fill('2300');
  await goals.getByRole('textbox', { name: 'Protein' }).click();
  await goals.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => record().goals['kcal']).toBe(2300);
});

test('it fits a narrow window', async () => {
  seed();
  await start();
  for (const wide of [1000, 720]) {
    await resizeWindow(mobius!.app, wide, 900);
    for (const page of ['Workouts', 'Trends', 'Today']) {
      await show(page);
      await expect.poll(() => view().locator('.health-scroll').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
      await shot(`${page.toLowerCase()}-${wide}`);
    }
  }
});
