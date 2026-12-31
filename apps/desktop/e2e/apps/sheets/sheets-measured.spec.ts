import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';

/** Measurements in a sheet: what stands out in them, and their units. */
let fixture: Fixture;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-sheets-'));
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.mkdirSync(book, { recursive: true });
  fs.writeFileSync(path.join(book, 'Budget.csv'), 'Item,Qty\nHotel,14\n');
  fs.writeFileSync(path.join(book, 'People.csv'), 'People,8\n');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const grid = (): Locator => shell().getByRole('grid');
const cell = (name: string): Locator => grid().getByRole('gridcell', { name, exact: true });

async function start(): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', openMobius: false });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Sheets');
  await shell().keyboard.press('Enter');
  await shell().getByRole('navigation', { name: 'Workbooks' }).getByRole('button', { name: /^Offsite budget/ }).click();
  await expect(grid()).toBeVisible();
}

test('What stands out looks at every pair of columns, checks finds in rows kept back, and plans a test that answers once it is filled in', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  // Sam's come out longer. Warmth and weight have nothing to do with it; the period of ten swings is worked out.
  let seed = 11;
  const next = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const rows = Array.from({ length: 72 }, (_, i) => { const sam = next() < 0.5; return `${sam ? 'Sam' : 'Dana'},${(20 + (sam ? 0.4 : 0) + 0.3 * (next() + next() - 1)).toFixed(3)},=B${i + 2}/10,${(18 + next() * 6).toFixed(1)},${Math.round(80 + next() * 40)}`; });
  fs.writeFileSync(path.join(book, 'Pendulum.csv'), `Timer,Ten swings (s),One swing (s),Warmth,Weight\n${rows.join('\n')}\n`);
  fs.writeFileSync(path.join(book, '.order'), '["Budget","People","Pendulum"]');
  await start();
  const tabs = shell().getByRole('tablist', { name: 'Sheets' });
  const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `sheets-stands-${name}.png`) }); } };
  await tabs.getByRole('tab', { name: 'Pendulum' }).click();
  await cell('B3').click();
  await runTool(shell(), 'What stands out…');
  const dialog = shell().getByRole('dialog', { name: 'What stands out in Pendulum' });
  await expect(dialog.getByText('6 pairs of columns looked at. By chance alone, 1 could look like something.')).toBeVisible();
  await expect(dialog.getByText('One swing was left out, since it says the same as Ten swings.')).toBeVisible();
  const finds = dialog.getByRole('list', { name: 'What stands out' });
  await expect(finds.getByRole('button', { name: 'Timer and Ten swings' })).toContainText('Held up in rows it hadn’t seen');
  const says = 'Ten swings is higher where Timer is Sam than where it is Dana.';
  const first = finds.getByRole('button', { name: 'Timer and Ten swings' });
  if ((await first.getAttribute('aria-expanded')) !== 'true') await first.click();
  await expect(finds.getByRole('img', { name: says })).toBeVisible();
  await shot('found');
  await finds.getByRole('button', { name: 'Show the rows' }).click();
  await expect(finds.getByRole('row')).toHaveCount(73);
  await shot('rows');
  await finds.getByRole('button', { name: 'Go to row 5', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cell('B5')).toHaveAttribute('aria-selected', 'true');

  await runTool(shell(), 'What stands out…');
  if ((await first.getAttribute('aria-expanded')) !== 'true') await first.click();
  await finds.getByRole('button', { name: 'Plan a test' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(tabs.getByRole('tab', { name: 'Test of Ten swings' })).toHaveAttribute('aria-selected', 'true');
  await expect(cell('A1:H1')).toHaveText(`Is it really so? ${says}`);
  await expect(cell('A2:H2')).toHaveText('0 of 12 filled in. The answer comes when all are.');
  await shot('plan');
  // New measurements, typed down the column: no answer until the last of them.
  await cell('C8').click();
  for (let r = 8; r < 20; r++) {
    if (r === 19) await expect(cell('A2:H2')).toHaveText('11 of 12 filled in. The answer comes when all are.');
    const sam = (await cell(`B${r}`).innerText()) === 'Sam';
    await shell().keyboard.type(((sam ? 20.4 : 20) + (r % 5) * 0.05).toFixed(2));
    await shell().keyboard.press('Enter');
  }
  await expect(cell('A2:H2')).toHaveText('Yes. It came out as expected, and that is unlikely to be chance.');
  await expect(cell('A3:H3')).toHaveText(/^With nothing to it, a result this strong would turn up (less than 0\.1%|0\.\d%) of the time\.$/);
  await shot('answer');
});

test('Units: a heading’s unit in grey, what a formula comes to, and a length added to a time says so in place of a number', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  const rows = [[0.2, 9.02], [0.3, 10.93], [0.4, 12.72], [0.5, 14.17]].map(([l, t], i) => `${l},${t},=B${i + 2}/10,=C${i + 2}^2,=A${i + 2}+C${i + 2}`);
  fs.writeFileSync(path.join(book, 'Pendulum.csv'), `Length (m),Ten swings (s),One swing,Squared,Sum\n${rows.join('\n')}\n`);
  fs.writeFileSync(path.join(book, '.order'), '["Budget","People","Pendulum"]');
  await start();
  const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) for (const scheme of ['light', 'dark'] as const) { await shell().emulateMedia({ colorScheme: scheme }); await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `sheets-units-${name}-${scheme}.png`) }); } };
  await shell().getByRole('tablist', { name: 'Sheets' }).getByRole('tab', { name: 'Pendulum' }).click();
  await expect(cell('A1')).toHaveText('Length m');
  await expect(cell('C1')).toHaveText('One swing s');
  await expect(cell('D1')).toHaveText('Squared s²');
  await expect(cell('E3')).toHaveText('Units differ');
  await expect(cell('E3')).toHaveAttribute('title', 'This adds m and s, which can’t go together.');
  await cell('C3').click();
  await runTool(shell(), 'Units…');
  const card = shell().getByRole('dialog', { name: 'Units' });
  await expect(card).toContainText('One swingTen swings ÷ 10');
  await expect(card).toContainText('One swing², s²');
  await expect(card).toContainText('Sum, 4 cells This adds m and s, which can’t go together.');
  await shot('card');
  // One that isn't a unit is said so; a right one goes into the heading, and what doesn't fit it is told.
  await card.getByLabel('One swing').fill('swings');
  await expect(card.getByRole('alert')).toHaveText('That isn’t a unit Mobius knows. Write it as m, km/h or m/s².');
  await card.getByLabel('One swing').fill('m');
  await card.getByLabel('One swing').press('Enter');
  await expect(card).toContainText('This comes to s, and its heading says m.');
  await expect.poll(() => fs.readFileSync(path.join(book, 'Pendulum.csv'), 'utf8')).toMatch(/^Length \(m\),Ten swings \(s\),One swing \(m\),/);
  await card.getByRole('button', { name: 'Show C2' }).click();
  await expect(card).toHaveCount(0);
  await expect(cell('C2')).toHaveAttribute('aria-selected', 'true');
  await expect(cell('C2')).toHaveText('0.902');
  await shot('off');
});
