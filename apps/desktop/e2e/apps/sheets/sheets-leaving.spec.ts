// What is being typed in a cell when the sheet is left, whichever way.
import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOCAL, launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-sheets-'));
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.mkdirSync(book, { recursive: true });
  fs.writeFileSync(path.join(book, 'Budget.csv'), 'Item,Qty,Unit,Total\nHotel,14,320,=B2*C2\nTerrace venue,1,620,=B3*C3\nLunch,=People!B1,40,=B4*C4\nTotal,,,=SUM(D2:D4)\n');
  fs.writeFileSync(path.join(book, 'People.csv'), 'People,8\n');
  fs.writeFileSync(path.join(book, '.order'), '["Budget","People"]');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const grid = (): Locator => shell().getByRole('grid');
const cell = (name: string): Locator => grid().getByRole('gridcell', { name, exact: true });
const file = (sheet: string) => path.join(userData, 'workspace', 'sheets', 'Offsite budget', `${sheet}.csv`);

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Sheets');
  await shell().keyboard.press('Enter');
  await shell().getByRole('navigation', { name: 'Workbooks' }).getByRole('button', { name: /^Offsite budget/ }).click();
  await expect(grid()).toBeVisible();
}

test('words half typed in a cell are kept on every way out of the sheet, and Undo takes them back', async () => {
  const other = path.join(userData, 'workspace', 'sheets', 'Travel');
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, 'Sheet 1.csv'), 'Train,40\n');
  await start();
  const page = () => shell().locator('.sheet-page');
  const tabs = () => shell().getByRole('tablist', { name: 'Sheets' });
  const books = () => shell().getByRole('navigation', { name: 'Workbooks' });
  const go = async (app: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
    await shell().keyboard.press('Enter');
  };
  const budget = async () => {
    // Back by the Sheets tab, where it still has one.
    const back = shell().getByRole('tablist', { name: 'Open work' }).getByRole('tab', { name: /^Sheets/ });
    if (!await page().isVisible()) { if (await back.count()) await back.click(); else await go('Sheets'); }
    await expect(page()).toBeVisible();
    if (await books().isVisible()) await books().getByRole('button', { name: /^Offsite budget/ }).click();
    await tabs().getByRole('tab', { name: 'Budget' }).click();
    await expect(cell('A2')).toHaveText('Hotel');
  };
  const ways: [string, () => Promise<void>][] = [
    ['find', () => go('Files')],
    ['nexttab', async () => { await shell().keyboard.press('Control+Tab'); await expect(page()).toHaveCount(0); }],
    ['closetab', async () => { await shell().keyboard.press('Control+w'); await expect(page()).toHaveCount(0); }],
    ['openwork', async () => { await shell().getByRole('tablist', { name: 'Open work' }).getByRole('tab', { name: /^Files/ }).click(); await expect(page()).toHaveCount(0); }],
    // Chosen without the keyboard's place moving to it, as a screen reader or a shortcut does.
    ['quiettab', async () => { await shell().getByRole('tablist', { name: 'Open work' }).getByRole('tab', { name: /^Files/ }).evaluate((el: HTMLElement) => el.click()); await expect(page()).toHaveCount(0); }],
    ['browsertab', async () => { await shell().getByRole('tablist', { name: 'Open work' }).getByRole('tab', { name: /^Browser/ }).click(); await expect(page()).toHaveCount(0); }],
    ['sheet', () => tabs().getByRole('tab', { name: 'People' }).click()],
    ['workbook', () => books().getByRole('button', { name: /^Travel/ }).click()],
    ['panel', () => shell().getByRole('textbox', { name: 'Message Mobius' }).click()],
  ];
  const lost: string[] = [];
  for (const [i, [way, leave]] of ways.entries()) {
    await budget();
    if (i > 0) await expect(cell(`G${i}`)).toHaveText(`${ways[i - 1]![0]} out`);
    await cell(`G${i + 1}`).click();
    await shell().keyboard.type(`${way} out`);
    await leave();
    await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8'), { timeout: 3000 }).toContain(`${way} out`).catch(() => { lost.push(way); });
  }
  expect(lost).toEqual([]);
  expect(fs.readFileSync(file('People'), 'utf8')).toBe('People,8\n');
  await budget();
  await cell('G12').click();
  await shell().keyboard.press('Control+z');
  await expect(cell('G9')).toHaveText('');
  // The formula bar the same, and a formula left open is closed.
  await cell('G10').click();
  await shell().getByRole('textbox', { name: 'Cell contents' }).fill('=SUM(B2:B3');
  await shell().keyboard.press('Control+Tab');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('=SUM(B2:B3)');
  await budget();
  await expect(cell('G10')).toHaveText('15');
});

test('words that can’t be put in their cell are still there, being typed, when the sheet is shown again', async () => {
  await start();
  const tabs = shell().getByRole('tablist', { name: 'Sheets' });
  // Protected by someone else while it is typed.
  await cell('G2').click();
  await shell().keyboard.type('not yet');
  await shell().evaluate(() => window.mobius.sheets!.view!('Offsite budget', 'Budget', { protect: true }));
  await expect(tabs.getByRole('img', { name: 'Protected' })).toBeVisible();
  await tabs.getByRole('tab', { name: 'People' }).click();
  await expect(cell('A1')).toHaveText('People');
  await tabs.getByRole('tab', { name: 'Budget' }).click();
  await expect(shell().getByRole('textbox', { name: 'Edit G2' })).toHaveValue('not yet');
  expect(fs.readFileSync(file('Budget'), 'utf8')).not.toContain('not yet');
  await runTool(shell(), 'Protect sheet');
  await expect(tabs.getByRole('img', { name: 'Protected' })).toHaveCount(0);
  await shell().getByRole('textbox', { name: 'Edit G2' }).press('Enter');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('not yet');
});

test('a cell typed just before another sheet opens goes in its own sheet, also while an earlier write is still going', async () => {
  await start();
  await shell().evaluate(() => {
    const api = window.mobius.sheets as unknown as { set: (...a: unknown[]) => Promise<unknown> };
    const set = api.set;
    api.set = async (...a) => { await new Promise((done) => { setTimeout(done, 700); }); return set(...a); };
  });
  await cell('G2').click();
  await shell().keyboard.type('one');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('two');
  await shell().getByRole('tablist', { name: 'Sheets' }).getByRole('tab', { name: 'People' }).click();
  await expect(cell('A1')).toHaveText('People');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('two');
  expect(fs.readFileSync(file('Budget'), 'utf8')).toContain('one');
  expect(fs.readFileSync(file('People'), 'utf8')).toBe('People,8\n');
  await expect(cell('A1')).toHaveText('People');
});

test('quitting puts what is being typed in its cell first', async () => {
  test.skip(!LOCAL, 'the quit is told by the dev bridge’s stand-in');
  await start();
  await shell().addInitScript(() => {
    const Real = window.EventSource;
    window.EventSource = class extends Real { constructor(url: string | URL) { super(url); (window as unknown as { events: EventSource }).events = this; } };
  });
  await shell().reload();
  await expect(grid()).toBeVisible({ timeout: 20_000 });
  await cell('G2').click();
  await shell().keyboard.type('last words');
  await shell().evaluate(() => { const e = (window as unknown as { events: EventSource }).events; const m = new MessageEvent('message', { data: JSON.stringify({ event: 'mobius:quitting', payload: null }) }); e.dispatchEvent(m); });
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('last words');
});
