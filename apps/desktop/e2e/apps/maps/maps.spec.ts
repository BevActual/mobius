import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';
import { startStreets, type Streets } from '../../streets-fixture';

/** Maps in a window: streets, a kept place, a way on foot for something in Calendar, a sheet's rows as points, the planets and the sky. */
let fixture: Fixture, mobius: Launched | undefined, streets: Streets, userData: string;
const work = (...p: string[]) => path.join(userData, 'workspace', ...p);
const shell = () => mobius!.shell;
const view = () => shell().getByRole('region', { name: 'Maps', exact: true });
const card = (name: string | RegExp) => view().getByRole('region', { name });
const search = () => shell().getByRole('combobox', { name: /^Search a/ });
const far = (name: string) => view().getByRole('radiogroup', { name: 'How far out' }).getByRole('radio', { name }).click();
const kept = () => JSON.parse(fs.readFileSync(work('maps', 'Maps', 'My map.json'), 'utf8')) as { places: { name: string; lat: number; lon: number; note?: string; color?: string }[]; lines?: unknown[]; sheets?: { workbook: string; color?: string }[] };
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(1500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `maps-${name}.png`) }); } };
const both = async (name: string) => { if (!process.env.MOBIUS_SCREENS) return; await shot(name); await shell().emulateMedia({ colorScheme: 'dark' }); await shot(`${name}-dark`); await shell().emulateMedia({ colorScheme: 'light' }); };
const TODAY = '2026-12-31';
const CASINO = { display_name: 'Casino de Monte-Carlo, Place du Casino, Monaco', name: 'Casino de Monte-Carlo', lat: '43.7397', lon: '7.4272', type: 'casino', addresstype: 'amenity', category: 'amenity' };

test.beforeEach(async () => {
  fixture = await startFixture();
  streets = await startStreets({ 'Casino de Monte-Carlo, Monaco': [CASINO] });
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-maps-'));
});
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await streets.close(); await fixture.close(); removeTestData(userData); });

async function start(at = `${TODAY}T11:20:00`): Promise<void> {
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_MAPS_URL: streets.url } });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Alt+Home');
  const desk = shell().getByRole('region', { name: 'The Desk' });
  await expect(desk).toBeVisible({ timeout: 15_000 });
  await shell().clock.setFixedTime(new Date(at));
  await desk.getByRole('button', { name: 'All apps' }).click();
  await desk.getByRole('dialog', { name: 'All apps' }).getByRole('button', { name: 'Maps', exact: true }).click();
  await expect(view()).toBeVisible({ timeout: 15_000 });
}

test('a place is found, kept, named and there again, and nothing is fetched before the streets are close', async () => {
  await start();
  await shot('first');
  await search().fill('Monac');
  await expect(shell().getByRole('option').first()).toContainText('Monaco');
  expect(streets.asked).toEqual([]);
  await search().press('Enter');
  await expect(card('Monaco')).toBeVisible();
  await expect.poll(() => streets.asked.some((a) => a.startsWith('/t/'))).toBe(true);
  expect(streets.asked.some((a) => a.startsWith('/search'))).toBe(false);
  await card('Monaco').getByRole('button', { name: 'Keep' }).click();
  await expect.poll(() => fs.existsSync(work('maps', 'Maps', 'My map.json')) && kept().places.length).toBe(1);
  const mine = card('Monaco');
  await mine.getByRole('textbox', { name: 'Note' }).fill('The harbor');
  await mine.getByRole('radio', { name: 'Green' }).click();
  await expect.poll(() => [kept().places[0]!.note, kept().places[0]!.color]).toEqual(['The harbor', 'green']);
  await both('street');
  await mine.getByRole('button', { name: 'Remove' }).click();
  await expect.poll(() => kept().places.length).toBe(0);
  await shell().keyboard.press('ControlOrMeta+z');
  await expect.poll(() => kept().places.length).toBe(1);
  // A whole address is looked up, and only once it is asked for.
  await search().fill('Casino de Monte-Carlo, Monaco');
  await search().press('Enter');
  await expect(card('Casino de Monte-Carlo')).toBeVisible();
  expect(streets.asked.filter((a) => a.startsWith('/search'))).toHaveLength(1);
});

test('the next thing in Calendar says when to leave', async () => {
  fs.mkdirSync(work('calendar'), { recursive: true });
  fs.writeFileSync(work('calendar', 'Calendar.ics'), ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:lunch', `DTSTART:${TODAY.replace(/-/g, '')}T123000`, `DTEND:${TODAY.replace(/-/g, '')}T133000`, 'SUMMARY:Lunch with Rosa', 'LOCATION:Casino de Monte-Carlo\\, Monaco', 'ATTENDEE;CN=Rosa Diaz:mailto:rosa@example.com', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n'));
  await start();
  const day = card('Your day');
  await expect(day).toContainText('Lunch with Rosa');
  expect(streets.asked).toEqual([]);
  await day.getByRole('button', { name: 'Find on the map' }).click();
  await day.getByRole('button', { name: 'Say where you are' }).click();
  await card('Where you are').getByRole('textbox').fill('43.7312, 7.4212');
  await card('Where you are').getByRole('button', { name: 'Set' }).click();
  await expect(day).toContainText(/Leave at 12:0\d PM/);
  await expect(day).toContainText('minutes on foot');
  await expect(day.getByRole('button', { name: 'Send to Rosa' })).toBeVisible();
  await both('day');
});

test('a sheet’s rows are points, colored by what they say, and follow the sheet', async () => {
  const at = [[47.6, -122.3], [41.6, -93.6], [39.1, -94.6], [32.8, -96.8], [44.9, -93.2], [40.4, -79.9], [25.8, -80.2], [34, -118.2], [39.7, -105], [45.5, -73.6], [19.4, -99.1], [43.7, -79.4]];
  fs.mkdirSync(work('sheets', 'River samples'), { recursive: true });
  fs.writeFileSync(work('sheets', 'River samples', 'Sheet 1.csv'), ['Site,Date,Latitude,Longitude,"Nitrate, mg/L"', ...at.map(([a, b], i) => `Site ${i + 1},June ${i + 3},${a},${b},${((i * 37) % 97) / 10}`), 'Site 99,June 30,,,4'].join('\n'));
  await start();
  await shell().getByRole('button', { name: 'Layers' }).click();
  await shell().getByRole('menuitem', { name: /A sheet’s places/ }).click();
  await shell().getByRole('dialog').getByRole('button', { name: 'River samples' }).click();
  const legend = card('River samples, places');
  await expect(legend).toContainText('12 rows from Sheets');
  await expect(legend).toContainText('1 row says no place');
  await expect(legend).toContainText('10+');
  await both('sheet');
  await expect.poll(() => kept().sheets).toMatchObject([{ workbook: 'River samples', color: 'Nitrate, mg/L' }]);
  await legend.getByRole('button', { name: 'Open sheet' }).click();
  await expect(shell().getByRole('region', { name: 'Maps', exact: true })).toBeHidden();
});

test('the planets and the sky need no internet, and lead to each other', async () => {
  await start();
  await shell().getByRole('button', { name: 'Where you are' }).click();
  await card('Where you are').getByRole('textbox').fill('London');
  await card('Where you are').getByRole('button', { name: 'Set' }).click();
  await expect(card('Where you are')).toBeHidden();
  await far('Planets');
  await view().getByRole('list', { name: 'Planets' }).getByRole('button', { name: 'Saturn' }).press('Enter');
  await expect(card('Saturn')).toContainText('Sixth from the Sun');
  await expect(card('Saturn')).toContainText('1 h 18 min');
  await shot('planets');
  await card('Saturn').getByRole('button', { name: 'Fly there' }).click();
  await shot('saturn');
  await card('Saturn').getByRole('button', { name: 'In tonight’s sky' }).click();
  await expect(card('Saturn')).toContainText('A third of the way up in the southwest');
  await shot('sky-saturn');
  await card('Saturn').getByRole('button', { name: 'Close Saturn' }).click();
  await expect(card('The sky')).toContainText('Tonight, 8:00 PM');
  await search().fill('Orion');
  await search().press('Enter');
  await expect(card('Orion')).toContainText('southeast');
  await shot('sky-orion');
  // Only the place the person set was looked at on the map.
  expect(streets.asked.filter((a) => a.startsWith('/search'))).toEqual([]);
});

test('a line is measured and kept, no internet is said once, and going on outward leads to the planets', async () => {
  await start();
  await search().fill('43.7350, 7.4250');
  await search().press('Enter');
  await expect(card('43.73500° N, 7.42500° E')).toBeVisible();
  await expect(view()).toContainText('© OpenStreetMap contributors');
  await shell().getByRole('button', { name: 'Measure' }).click();
  const canvas = view().locator('.maplibregl-canvas'), box = (await canvas.boundingBox())!;
  for (const [x, y] of [[0.45, 0.5], [0.6, 0.5], [0.6, 0.7]] as const) await shell().mouse.click(box.x + box.width * x, box.y + box.height * y);
  await expect(card('Measuring')).toContainText('inside, if you close it');
  await shot('measure');
  await card('Measuring').getByRole('button', { name: 'Keep the line' }).click();
  await expect.poll(() => fs.existsSync(work('maps', 'Maps', 'My map.json')) && kept().lines?.length).toBe(1);
  // What was looked at is still there without the internet; the rest says why it isn't.
  streets.on = false;
  await search().fill('45.4642, 9.1900');
  await search().press('Enter');
  await expect(view()).toContainText('The streets can’t be reached right now');
  streets.on = true;
  await expect(view()).toContainText('© OpenStreetMap contributors', { timeout: 25_000 });
  await far('Earth');
  await shell().waitForTimeout(1500);
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 40 && !(await view().getByRole('list', { name: 'Planets' }).count()); i += 1) { await shell().mouse.wheel(0, 240); await shell().waitForTimeout(60); }
  await expect(view().getByRole('list', { name: 'Planets' })).toBeAttached();
  await view().getByRole('button', { name: /8:00 PM|AM|PM/ }).click();
  const time = shell().getByRole('dialog', { name: 'Time' });
  await expect(time.getByRole('slider', { name: 'Hour' })).toBeVisible();
  await shot('time');
});
