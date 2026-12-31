import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barShare, barTools, launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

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
/** Style, open: one of its choices, by its row (Words, Align, Borders, Fill, Text, Table). */
const style = async (row: string, name: string): Promise<void> => {
  await barTools(shell()).getByRole('button', { name: 'Style' }).click();
  await shell().locator('.sheet-style').getByRole('group', { name: row }).getByRole('button', { name, exact: true }).click();
  await expect(shell().locator('.sheet-style')).toHaveCount(0);
};
/** Whether a tool under Add or the sheet's name is ticked. */
const ticked = async (menu: string | RegExp, name: string): Promise<string | null> => {
  await shell().locator('.one-bar').getByRole('button', { name: menu, ...(typeof menu === 'string' ? { exact: true } : {}) }).first().click();
  const on = await shell().getByRole('menuitemcheckbox', { name }).getAttribute('aria-checked');
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('menu')).toHaveCount(0);
  return on;
};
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

test('a workbook of CSV sheets shows its formulas worked out, and typing in a cell works the rest out again', async () => {
  await start();
  await expect(cell('D5')).toHaveText('5,420');
  await cell('D5').click();
  await expect(shell().getByRole('textbox', { name: 'Cell contents' })).toHaveValue('=SUM(D2:D4)');
  await shell().getByRole('tablist', { name: 'Sheets' }).getByRole('tab', { name: 'People' }).click();
  await cell('B1').click();
  await shell().keyboard.type('10');
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.readFileSync(file('People'), 'utf8')).toBe('People,10\n');
  await shell().getByRole('tablist', { name: 'Sheets' }).getByRole('tab', { name: 'Budget' }).click();
  await expect(cell('D4')).toHaveText('400');
  await expect(cell('D5')).toHaveText('5,500');

  // A formula typed in the formula bar; a mistake shows as the spreadsheet error.
  await cell('E2').click();
  const bar = shell().getByRole('textbox', { name: 'Cell contents' });
  await bar.fill('=D2/0');
  await bar.press('Enter');
  await expect(cell('E2')).toHaveText('#DIV/0!');
  expect(fs.readFileSync(file('Budget'), 'utf8')).toContain('Hotel,14,320,=B2*C2,=D2/0\n');
});

test('Ask from anywhere on chosen cells: the card sits by them and the question carries their values', async () => {
  await start([says(['Hotel costs the most.'], 200)]);
  await cell('A2').click();
  await cell('B4').click({ modifiers: ['Shift'] });
  await shell().keyboard.press('Control+Shift+J');
  const card = shell().getByRole('dialog', { name: 'Ask Mobius about the selection' });
  await expect(card).toContainText('A2:B4');
  // By the cells, not up at the name box.
  // Read once the card has finished coming in (it rises a few pixels as it appears).
  await expect.poll(async () => { const [box, cells] = await Promise.all([card.boundingBox(), cell('B4').boundingBox()]); return Math.abs(box!.y - (cells!.y + cells!.height + 8)); }).toBeLessThan(4);
  const field = card.getByRole('textbox', { name: 'Ask about the selection' });
  await field.fill('Which costs most?');
  await field.press('Enter');
  await expect(card.getByRole('status', { name: "Mobius's answer" })).toContainText('Hotel costs the most.');
  const sent = JSON.stringify(model!.requests.at(-1));
  expect(sent).toContain('Selected cells: A2:B4');
  expect(sent).toContain('Terrace venue\\t1');
  // Tab stays in the card; a press outside closes it without acting on what it lands on.
  for (let i = 0; i < 4; i++) await shell().keyboard.press('Tab');
  expect(await card.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await cell('D5').click();
  await expect(card).toHaveCount(0);
  await expect(shell().getByRole('textbox', { name: 'Cell contents' })).not.toHaveValue('=SUM(D2:D4)');
});

test('the open sheet and the chosen cell go with a message, as a chip that can be removed', async () => {
  await start([says(['Trimmed it.']), says(['Without the sheet.'])]);
  await cell('D2').click();
  const chip = shell().locator('.chip[data-here]');
  await expect(chip).toContainText('Offsite budget › Budget');
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Get this under the cap');
  await composer.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await expect(log.locator('.msg.assistant').last()).toHaveText('Trimmed it.');
  const sent = JSON.stringify(model!.requests[0]);
  expect(sent).toContain('Selected: D2');
  expect(sent).toContain('D5: 5420 (=SUM(D2:D4))');
  // Removed, the next message goes without it.
  await shell().getByRole('button', { name: 'Remove Offsite budget › Budget' }).click();
  await expect(chip).toHaveCount(0);
  await composer.fill('And in general?');
  await composer.press('Enter');
  await expect(log.locator('.msg.assistant').last()).toHaveText('Without the sheet.');
  const second = model!.requests.at(-1)!.messages as Array<{ role: string; content: unknown }>;
  expect(JSON.stringify(second.filter((m) => m.role === 'user').at(-1))).not.toContain('D5: 5420');
});

test('the agent adds a column of formulas, its cells are marked, and Discard puts the sheet back', async () => {
  await start([
    callsTool('sheets-read', { workbook: 'Offsite budget', sheet: 'Budget' }),
    callsTool('sheets-write', { workbook: 'Offsite budget', sheet: 'Budget', cells: { E1: 'Per person', E2: '=ROUND(D2/People!B1,2)', E3: '=ROUND(D3/People!B1,2)', E4: '=ROUND(D4/People!B1,2)', E5: '=SUM(E2:E4)' } }),
    says(['Each person costs $677.50 (E5).']),
  ]);
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('What does each person cost?');
  await composer.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('button', { name: 'Allow once' }).first().click();
  await log.getByRole('group', { name: 'Approval needed: sheets.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant')).toHaveText('Each person costs $677.50 (E5).');
  await expect(cell('E5')).toHaveText('677.5');
  await expect(grid().locator('td[data-changed]')).toHaveCount(5);
  await expect(shell().getByRole('status').filter({ hasText: 'Mobius changed 5 cells here' })).toBeVisible();
  // The bar is right under the cells it is about, over empty ones, and stays in sight when they are scrolled away.
  const answer = shell().getByRole('status').filter({ hasText: 'Mobius changed 5 cells here' });
  await expect.poll(async () => Math.round((await answer.boundingBox())!.y - ((await cell('E5').boundingBox())!.y + (await cell('E5').boundingBox())!.height))).toBeLessThan(12);
  await grid().evaluate((g) => { (g.closest('.sheet-scroll') ?? g).scrollTop = 1500; });
  await expect(answer).toBeInViewport({ ratio: 1 });
  await grid().evaluate((g) => { (g.closest('.sheet-scroll') ?? g).scrollTop = 0; });
  await shell().getByRole('status').filter({ hasText: 'Mobius changed 5 cells here' }).getByRole('button', { name: 'Discard' }).click();
  await expect(cell('E5')).toHaveText('');
  expect(fs.readFileSync(file('Budget'), 'utf8')).not.toContain('Per person');
});

test('what Mobius writes comes in row by row while its chart grows, once, and typing moves nothing', async () => {
  await start([
    callsTool('sheets-write', { workbook: 'Offsite budget', sheet: 'Budget', cells: { A6: 'Coffee', B6: '3', A7: 'Taxi', B7: '5' }, charts: [{ at: 'F2', range: 'A1:B7', kind: 'column', title: 'How many' }] }),
    says(['Added two and a chart.']),
    callsTool('sheets-write', { workbook: 'Offsite budget', sheet: 'Budget', cells: { B7: '10' } }),
    says(['Doubled the taxis.']),
  ]);
  // Every movement started in the sheet or its charts, written down as it starts.
  await shell().evaluate(() => {
    const seen: { what: string; delay: number; from: string }[] = [];
    (window as unknown as { moved: typeof seen }).moved = seen;
    const real = Element.prototype.animate;
    Element.prototype.animate = function (frames, timing) {
      const first = (Array.isArray(frames) ? frames[0] : {}) as Record<string, string>;
      const what = this.getAttribute('data-cell') ?? this.getAttribute('data-at');
      if (what && !first.backgroundColor) seen.push({ what: `${this.tagName} ${what}`, delay: (timing as KeyframeAnimationOptions).delay ?? 0, from: first.transform ?? '' });
      return real.call(this, frames, timing);
    };
  });
  const moved = () => shell().evaluate(() => (window as unknown as { moved: { what: string; delay: number; from: string }[] }).moved.splice(0));
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  const log = shell().getByRole('log', { name: 'Conversation' });
  await composer.fill('Add coffee and taxis, with a chart');
  await composer.press('Enter');
  await log.getByRole('button', { name: 'Allow once' }).first().click();
  await expect(log.locator('.msg.assistant').last()).toHaveText('Added two and a chart.');
  // The sheet can hear of the change a moment after the answer is written.
  await expect.poll(() => shell().evaluate(() => (window as unknown as { moved: { what: string }[] }).moved.some((m) => m.what.startsWith('path')))).toBe(true);
  const first = await moved();
  expect(first.filter((m) => m.what.startsWith('TD')).map((m) => m.what)).toEqual(['TD 5:0', 'TD 5:1', 'TD 6:0', 'TD 6:1']);
  const at = (what: string) => first.find((m) => m.what === what)!;
  expect(at('TD 5:0').delay).toBe(at('TD 5:1').delay);
  expect(at('TD 6:0').delay).toBeGreaterThan(at('TD 5:0').delay);
  const bars = first.filter((m) => m.what.startsWith('path'));
  expect(bars.length).toBeGreaterThan(3);
  expect(bars.every((b) => b.from === 'scaleY(0)')).toBe(true);
  await expect(cell('B7')).toHaveText('5');
  // The person's own typing moves nothing.
  await cell('B6').click();
  await shell().keyboard.type('4');
  await shell().keyboard.press('Enter');
  await expect(cell('B6')).toHaveText('4');
  expect(await moved()).toEqual([]);
  // A second change: only what changed moves, from where it stood.
  await composer.fill('Double the taxis');
  await composer.press('Enter');
  await log.getByRole('button', { name: 'Allow once' }).last().click();
  await expect(log.locator('.msg.assistant').last()).toHaveText('Doubled the taxis.');
  await expect(cell('B7')).toHaveText('10');
  await expect.poll(() => shell().evaluate(() => (window as unknown as { moved: { what: string }[] }).moved.some((m) => m.what.startsWith('path')))).toBe(true);
  const second = await moved();
  expect(second.filter((m) => m.what.startsWith('TD')).map((m) => m.what)).toEqual(['TD 6:1']);
  const grew = second.filter((m) => m.what.startsWith('path')).at(-1)!;
  expect(grew.from).toMatch(/^scaleY\(0\.[1-9]/);
});

test('a table is typed with Tab and Enter in a new workbook straight away, and the workbook takes a name', async () => {
  await start();
  const books = shell().getByRole('navigation', { name: 'Workbooks' });
  await shell().getByRole('button', { name: /^New workbook/ }).first().click();
  await expect(books.getByRole('button', { name: /^Workbook/ })).toHaveAttribute('aria-current', 'page');
  await expect(grid()).toBeFocused();
  // No click first: the words go into A1, and Enter after Tabs starts the next row where the Tabs began.
  await shell().keyboard.type('Costs');
  await shell().keyboard.press('Tab');
  await shell().keyboard.type('June');
  await shell().keyboard.press('Tab');
  await shell().keyboard.type('July');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('Rent');
  await shell().keyboard.press('Tab');
  await shell().keyboard.type('900');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('Food');
  await shell().keyboard.press('Enter');
  const book = (name: string) => path.join(userData, 'workspace', 'sheets', name, 'Sheet 1.csv');
  await expect.poll(() => fs.readFileSync(book('Workbook'), 'utf8')).toBe('Costs,June,July\nRent,900\nFood\n');
  // Renamed from its menu in the list; a name another workbook has is refused, and says so.
  await books.getByRole('button', { name: /^Workbook/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Rename…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Rename workbook' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await shell().keyboard.type('Offsite budget');
  await shell().keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('There is already a workbook with that name.');
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Summer');
  await dialog.getByRole('button', { name: 'Rename' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(books.getByRole('button', { name: /^Summer/ })).toHaveAttribute('aria-current', 'page');
  await expect(cell('A2')).toHaveText('Rent');
  expect(fs.existsSync(book('Workbook'))).toBe(false);
});

test('a form keeps sending its answers to a workbook that is renamed', async () => {
  const form = path.join(userData, 'workspace', 'forms', 'Forms', 'Sign up.json');
  fs.mkdirSync(path.dirname(form), { recursive: true });
  fs.writeFileSync(form, JSON.stringify({ version: 1, questions: [{ id: 'q1', kind: 'short', title: 'Name' }], send: { sheet: { workbook: 'Offsite budget', sheet: 'People' } } }));
  await start();
  await shell().getByRole('navigation', { name: 'Workbooks' }).getByRole('button', { name: /^Offsite budget/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Rename…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Rename workbook' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Summer');
  await dialog.getByRole('button', { name: 'Rename' }).click();
  await expect.poll(() => JSON.parse(fs.readFileSync(form, 'utf8')).send).toEqual({ sheet: { workbook: 'Summer', sheet: 'People' } });
});

test('a chart is made of the table the chosen cell is in, its total left out', async () => {
  await start();
  await cell('B3').click();
  await barTools(shell()).getByRole('button', { name: 'Add' }).click();
  await shell().getByRole('menuitem', { name: /^Column chart/ }).click();
  const charts = path.join(userData, 'workspace', 'sheets', 'Offsite budget', '.charts.json');
  await expect.poll(() => (fs.existsSync(charts) ? JSON.parse(fs.readFileSync(charts, 'utf8'))[0]?.range : null)).toBe('A1:D4');
});

test('Discard takes out only what Mobius changed, and what was typed since stays', async () => {
  await start([
    callsTool('sheets-write', { workbook: 'Offsite budget', sheet: 'Budget', cells: { E1: 'Per person', E2: '9', E3: '8' } }),
    says(['Done.']),
  ]);
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('What does each person cost?');
  await composer.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('button', { name: 'Allow once' }).first().click();
  await expect(log.locator('.msg.assistant')).toHaveText('Done.');
  const bar = shell().getByRole('status').filter({ hasText: /Mobius changed .* here/ });
  await expect(bar).toContainText('Mobius changed 3 cells');
  // Over one of Mobius's cells, beside another in the same row, and on a new row below.
  const type = async (at: string, text: string) => { await cell(at).click(); await shell().keyboard.type(text); await shell().keyboard.press('Enter'); await expect(cell(at)).toHaveText(text); };
  await type('E2', '77');
  await type('F3', 'mine');
  await type('A9', 'Below');
  await expect(bar, 'typed cells are not counted as Mobius\'s').toContainText('Mobius changed 2 cells');
  await bar.getByRole('button', { name: 'Discard' }).click();
  await expect(cell('E3')).toHaveText('');
  await expect(cell('E1')).toHaveText('');
  await expect(cell('E2')).toHaveText('77');
  await expect(cell('F3')).toHaveText('mine');
  await expect(cell('A9')).toHaveText('Below');
  await expect(bar).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).not.toContain('Per person');
  // It is an edit like any other: Ctrl+Z brings Mobius's cells back.
  await grid().press('Control+z');
  await expect(cell('E3')).toHaveText('8');
});

test('cells Mobius writes are marked as the call lands, and Keep comes when the turn ends', async () => {
  // The answer comes slowly, so the turn is still running when the cells are on the sheet.
  await start([
    callsTool('sheets-write', { workbook: 'Offsite budget', sheet: 'Budget', cells: { E1: 'Per person', E5: '=ROUND(D5/People!B1,2)' } }),
    says(['Each person ', 'costs $677.50 (E5).'], 3000),
  ]);
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('What does each person cost?');
  await composer.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: sheets.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(grid().locator('td[data-changed]')).toHaveCount(2);
  await expect(log.locator('.msg.assistant')).not.toHaveText('Each person costs $677.50 (E5).');
  await expect(shell().getByRole('status').filter({ hasText: 'Mobius changed 2 cells here' })).toHaveCount(0);
  await expect(log.locator('.msg.assistant')).toHaveText('Each person costs $677.50 (E5).', { timeout: 15_000 });
  await expect(shell().getByRole('status').filter({ hasText: 'Mobius changed 2 cells here' })).toBeVisible();
  await expect(grid().locator('td[data-changed]')).toHaveCount(2);
});

test('pick a block, fill it down, undo, sort from the menu, and build a formula by clicking cells', async () => {
  await start();
  // A dragged block shows its sum in the status line.
  const from = (await cell('B2').boundingBox())!;
  const to = (await cell('B3').boundingBox())!;
  await shell().mouse.move(from.x + 10, from.y + 10);
  await shell().mouse.down();
  await shell().mouse.move(to.x + 10, to.y + 10, { steps: 4 });
  await shell().mouse.up();
  await expect(shell().getByLabel('Selected cell')).toHaveText('B2:B3');
  await expect(shell().getByRole('status', { name: 'Selection' })).toContainText('Sum 15');
  // The Mobius panel's Glance says the same: sum, average and count of what is selected.
  const glance = shell().getByRole('region', { name: 'Selected B2:B3' });
  await expect(glance.locator('.glance-fact')).toHaveText([/Sum\s*15/, /Average\s*7\.5/, /Count\s*2/]);

  // A formula from the function list, with a reference put in by clicking a cell.
  await cell('E2').click();
  await shell().keyboard.type('=rou');
  await expect(shell().getByRole('listbox', { name: 'Functions' }).getByRole('option').first()).toContainText('ROUND');
  await shell().keyboard.press('Tab');
  await cell('D2').click();
  await shell().keyboard.type('/14,0');
  await shell().keyboard.press('Enter');
  await expect(cell('E2')).toHaveText('320');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Hotel,14,320,=B2*C2,"=ROUND(D2/14,0)"\n');

  // Filled down with Ctrl+D, the reference moving along; Undo takes it back.
  await cell('E2').click();
  await shell().keyboard.down('Shift');
  await shell().keyboard.press('ArrowDown');
  await shell().keyboard.up('Shift');
  await shell().keyboard.press('Control+d');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Terrace venue,1,620,=B3*C3,"=ROUND(D3/14,0)"\n');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Terrace venue,1,620,=B3*C3\n');

  // Sorted by Total, smallest first, from the cell menu; the header and the total row stay put.
  await cell('D3').click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Cells' }).getByRole('menuitem', { name: 'Sort by D, A to Z' }).click();
  await expect(cell('A2')).toHaveText('Lunch');
  await expect(cell('A3')).toHaveText('Terrace venue');
  await expect(cell('A4')).toHaveText('Hotel');
  await expect(cell('A5')).toHaveText('Total');
  await expect(cell('D5')).toHaveText('5,420');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toBe('Item,Qty,Unit,Total\nLunch,=People!B1,40,=B2*C2\nTerrace venue,1,620,=B3*C3\nHotel,14,320,=B4*C4,"=ROUND(D4/14,0)"\nTotal,,,=SUM(D2:D4)\n');

  // Sorted again from column B's own menu, largest first: the whole column picked still leaves the header and total row put.
  await shell().getByRole('columnheader', { name: /^B/ }).hover();
  await shell().getByRole('button', { name: 'Column B options' }).click();
  await shell().getByRole('menu', { name: 'Column B' }).getByRole('menuitem', { name: 'Sort Z to A' }).click();
  await expect(cell('A2')).toHaveText('Hotel');
  await expect(cell('A4')).toHaveText('Terrace venue');
  await expect(cell('A5')).toHaveText('Total');
  await expect(shell().getByLabel('Selected cell')).toHaveText(/^B1:B\d+$/);
  // The total row reads as one, set apart from the rows it adds up.
  await expect(shell().locator('tr.sheet-footer-row')).toContainText('Total');

  // Ctrl+F finds cells by what they show, moving the selection from match to match; Escape closes it.
  await cell('A2').click();
  await shell().keyboard.press('Control+f');
  await shell().getByRole('searchbox', { name: 'Find in sheet' }).fill('e');
  await expect(shell().getByRole('search', { name: 'Find in sheet' })).toContainText(/1 of \d+/);
  const first = await shell().getByLabel('Selected cell').textContent();
  await shell().keyboard.press('Enter');
  await expect(shell().getByLabel('Selected cell')).not.toHaveText(first ?? '');
  await shell().getByRole('searchbox', { name: 'Find in sheet' }).fill('Terrace');
  await expect(shell().getByLabel('Selected cell')).toHaveText('A4');
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('search', { name: 'Find in sheet' })).toHaveCount(0);

  // Column D shown as currency from the Number format menu: the cell shows dollars, the file keeps the plain number.
  await cell('D2').click();
  await shell().getByRole('button', { name: 'Number format' }).click();
  await shell().getByRole('menu', { name: 'Number format' }).getByRole('menuitem', { name: /^Currency/ }).click();
  await expect(cell('D5')).toHaveText(/5[,. \u00a0\u202f]?420[.,]00/);
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Total,,,=SUM(D2:D4)\n');
  await expect(cell('A1')).toHaveText('Item');
  // The Format panel on the right shows the same choice for the picked column, and puts it back to Automatic.
  await runTool(shell(), 'Format');
  const format = shell().getByRole('radiogroup', { name: 'Number format' });
  await cell('D2').click();
  await expect(format.getByRole('radio', { name: /Currency/ })).toBeChecked();
  await format.getByRole('radio', { name: /Automatic/ }).check();
  await expect(cell('D5')).toHaveText('5,420');
});

test('dates and times count: hours worked add up, a due date moves on, a date fills down, and Excel gets them as its own', async () => {
  fs.writeFileSync(file('Budget'), 'Day,From,To,Hours,Paid by\n2026-12-30,9:00,17:30,=C2-B2,=A2+30\n,8:45 AM,5:00 PM,=C3-B3,\n,10:00,14:15,=C4-B4,\nTotal,,,=SUM(D2:D4),\nPay,,,=D5*24*20,\n');
  await start();
  await expect(cell('D2')).toHaveText('8:30');
  await expect(cell('D5')).toHaveText('21:00');
  await expect(cell('D6')).toHaveText('420');
  await expect(cell('E2')).toHaveText(/29 Jan 2027|Jan 29, 2027/);

  // The date's corner, dragged down: the days after it, over the end of the year.
  await cell('A2').click();
  const corner = (await shell().locator('.sheet-fill').boundingBox())!, to = (await cell('A4').boundingBox())!;
  await shell().mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(to.x + 20, to.y + 10, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8').split('\n').slice(1, 4).map((l) => l.split(',')[0])).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);

  // Hours picked say their total.
  await cell('D2').click();
  await shell().keyboard.down('Shift');
  await cell('D4').click();
  await shell().keyboard.up('Shift');
  await expect(shell().getByRole('status', { name: 'Selection' })).toContainText('Sum 21:00');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-hours.png') }); }

  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Excel' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite budget.xlsx' })).toBeVisible();
  const excel = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite budget.xlsx'));
  if (process.env.MOBIUS_SCREENS) fs.writeFileSync(path.join(process.env.MOBIUS_SCREENS, 'hours.xlsx'), excel);
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open an Excel file…');
  await (await chooser).setFiles({ name: 'Hours.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: excel });
  const back = path.join(userData, 'workspace', 'sheets', 'Hours', 'Budget.csv');
  await expect.poll(() => fs.existsSync(back) && fs.readFileSync(back, 'utf8')).toBe('Day,From,To,Hours,Paid by\n2026-12-30,9:00,17:30,=C2-B2,=A2+30\n2026-12-31,8:45 AM,5:00 PM,=C3-B3\n2027-01-01,10:00,14:15,=C4-B4\nTotal,,,=SUM(D2:D4)\nPay,,,=D5*24*20\n');
});

test('a chart beside the grid never cuts off a column: it narrows, or goes under the grid when there is no room', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.writeFileSync(path.join(book, 'Budget.csv'), 'Item,Qty,Unit,Total,Stands out\nHotel,14,320,=B2*C2,The biggest cost by far: two thirds of the total\nTerrace venue,1,620,=B3*C3,One booking\nLunch,=People!B1,40,=B4*C4,Grows with the head count\nTotal,,,=SUM(D2:D4),\n');
  fs.writeFileSync(path.join(book, '.charts.json'), JSON.stringify([{ sheet: 'Budget', kind: 'column', range: 'A1:B4', at: 'G1', title: 'Quantities' }]));
  await start();
  const charts = shell().getByRole('group', { name: 'Charts' });
  await expect(charts).toBeVisible();
  // Column E, the long notes, shows whole: the charts start right of it, or under the grid.
  const whole = async () => {
    const e = (await cell('E2').boundingBox())!;
    const c = (await charts.boundingBox())!;
    return c.x >= e.x + e.width - 1 || c.y >= e.y + e.height;
  };
  expect(await whole()).toBe(true);
  // Narrower: still never covered.
  await resizeWindow(mobius!.app, 1100, 900);
  await expect.poll(whole).toBe(true);
});

test('SUBTOTAL counts only the rows a filter leaves in view, and so do what looks at it, the sum button, copying and Delete', async () => {
  fs.writeFileSync(file('Budget'), 'Item,Cost,,Weight\nPen,2,,1\nInk,5,,2\nPen,3,,3\n"=SUM(B2:B4)","=SUBTOTAL(9,B2:B4)",=B5*2\n');
  await start();
  await expect(cell('B5')).toHaveText('10');
  await cell('A1').click();
  await shell().keyboard.press('Control+Shift+L');
  await grid().getByRole('button', { name: 'Filter Item' }).click();
  const pop = shell().getByRole('dialog', { name: 'Filter Item' });
  await pop.getByRole('checkbox', { name: 'Ink' }).uncheck();
  await pop.getByRole('button', { name: 'OK' }).click();
  await expect(cell('B5')).toHaveText('5');
  await expect(cell('C5')).toHaveText('10');
  await expect(cell('A5')).toHaveText('10');
  // A number typed in a row in view reaches the total, still without the hidden one.
  await cell('B2').click();
  await shell().keyboard.type('4');
  await shell().keyboard.press('Enter');
  await expect(cell('B5')).toHaveText('7');
  await expect(cell('C5')).toHaveText('14');
  // Delete over the chosen rows leaves the hidden one as it is.
  await cell('B2').click();
  await cell('B4').click({ modifiers: ['Shift'] });
  await shell().keyboard.press('Delete');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Ink,5');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Pen,,,3');
  await shell().keyboard.press('Control+z');
  await expect(cell('B5')).toHaveText('7');
  // Copying takes the rows in view, one under the other.
  await cell('B2').click();
  await cell('B4').click({ modifiers: ['Shift'] });
  await shell().keyboard.press('Control+c');
  await cell('F1').click();
  await shell().keyboard.press('Control+v');
  await expect(cell('F1')).toHaveText('4');
  await expect(cell('F2')).toHaveText('3');
  // The sum button puts in a total that follows the filter.
  await cell('D2').click();
  await cell('D4').click({ modifiers: ['Shift'] });
  await shell().keyboard.press('Alt+=');
  await expect(cell('D5')).toHaveText('4');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('=SUBTOTAL(9,D2:D4)');
  // Nothing of the filter is kept with the numbers: every row back, every number counted.
  await shell().getByRole('button', { name: 'Clear filters' }).click();
  await expect(cell('B5')).toHaveText('12');
  await expect(cell('C5')).toHaveText('24');
});

test('a sheet that counts a filtered one counts the rows in view, and follows the filter when a column or the sheet’s name changes', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.writeFileSync(path.join(book, 'Sales.csv'), 'Region,Sold\nNorth,10\nSouth,4\nNorth,6\nTotal,"=SUBTOTAL(9,B2:B4)"\n');
  fs.writeFileSync(path.join(book, 'Report.csv'), '=Sales!B5,"=SUBTOTAL(9,Sales!B2:B4)",=SUM(Sales!B2:B4)\n');
  fs.writeFileSync(path.join(book, '.order'), '["Sales","Report"]');
  await start();
  const tabs = shell().getByRole('tablist', { name: 'Sheets' });
  await tabs.getByRole('tab', { name: 'Report' }).click();
  await expect(cell('B1')).toHaveText('20');
  await tabs.getByRole('tab', { name: 'Sales' }).click();
  await cell('A1').click();
  await shell().keyboard.press('Control+Shift+L');
  await grid().getByRole('button', { name: 'Filter Region' }).click();
  const pop = shell().getByRole('dialog', { name: 'Filter Region' });
  await pop.getByRole('checkbox', { name: 'North' }).uncheck();
  await pop.getByRole('button', { name: 'OK' }).click();
  await expect(cell('B5')).toHaveText('4');
  await tabs.getByRole('tab', { name: 'Report' }).click();
  await expect(cell('A1')).toHaveText('4');
  await expect(cell('B1')).toHaveText('4');
  await expect(cell('C1')).toHaveText('20');
  // A column put in before the filtered one takes the filter along, and so does a new name for the sheet.
  await tabs.getByRole('tab', { name: 'Sales' }).click();
  await cell('A1').click();
  await runTool(shell(), 'Column before');
  await expect(cell('C5')).toHaveText('4');
  await expect(cell('B2')).toHaveCount(0);
  await tabs.getByRole('tab', { name: 'Sales' }).dblclick();
  await shell().keyboard.press('Control+a');
  await shell().keyboard.type('Sold');
  await shell().keyboard.press('Enter');
  await expect(tabs.getByRole('tab', { name: 'Sold' })).toBeVisible();
  await expect(cell('B2')).toHaveCount(0);
  await tabs.getByRole('tab', { name: 'Report' }).click();
  await expect(cell('B1')).toHaveText('4');
  // Only this window sees it: the files hold no filter, and with it cleared every row counts again.
  expect(fs.readdirSync(book).filter((f) => f.endsWith('.json')).map((f) => fs.readFileSync(path.join(book, f), 'utf8')).join('')).not.toContain('North');
  await tabs.getByRole('tab', { name: 'Sold' }).click();
  await shell().getByRole('button', { name: 'Clear filters' }).click();
  await tabs.getByRole('tab', { name: 'Report' }).click();
  await expect(cell('B1')).toHaveText('20');
});

test('the Invoice start can be sent as it is, and its table copied into a document keeps its headings, bold and figures on the right', async () => {
  fs.rmSync(path.join(userData, 'workspace', 'sheets'), { recursive: true });
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const go = async (app: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
    await shell().keyboard.press('Enter');
  };
  const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `sheets-invoice-${name}.png`) }); } };
  await go('Sheets');
  await expect(shell().getByRole('button', { name: /Invoice/ })).toBeVisible();
  await shot('starts');
  await shell().getByRole('button', { name: /Invoice/ }).click();
  await expect(cell('D1')).toHaveText('INV-001');
  await expect(cell('D2')).toHaveText(/ 20\d\d$/);
  const days = [await cell('D2').innerText(), await cell('D3').innerText()].map((d) => Date.parse(`${d} UTC`) / 86_400_000);
  expect(days[1]! - days[0]!).toBe(30);
  await expect(cell('D10')).toHaveText('10%');
  await expect(cell('D12')).toHaveText('220');
  await shot('made');
  await cell('A5').click();
  await cell('D12').click({ modifiers: ['Shift'] });
  await shell().keyboard.press('Control+c');
  await go('Docs');
  await shell().getByRole('button', { name: /^New document/ }).first().click();
  const page = shell().locator('.ProseMirror').first();
  await page.click();
  await shell().keyboard.press('Control+v');
  await expect(page.locator('th')).toHaveText(['Item', 'Quantity', 'Price', 'Amount']);
  await expect(page.locator('tr').last().locator('strong')).toHaveText(['To pay', '220']);
  await expect(page.locator('td', { hasText: '10%' })).toHaveCSS('text-align', 'right');
  await shot('in-docs');
});

test('each typed cell is one step to undo, and Escape leaves the cell as it was', async () => {
  await start();
  await cell('H1').click();
  for (const word of ['one', 'two', 'three']) { await shell().keyboard.type(word); await shell().keyboard.press('Enter'); }
  await expect(cell('H3')).toHaveText('three');
  await shell().keyboard.type('never');
  await shell().keyboard.press('Escape');
  await expect(cell('H4')).toHaveText('');
  for (const [n, name] of [[3, 'H3'], [2, 'H2'], [1, 'H1']] as const) {
    await shell().keyboard.press('Control+z');
    await expect(cell(name)).toHaveText('');
    if (n > 1) await expect(cell(`H${n - 1}`)).not.toHaveText('');
  }
});

test('formulas on every sheet follow a row taken out, Undo brings what it broke back, and a sheet’s new name goes into them', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.writeFileSync(path.join(book, 'Costs.csv'), 'Item,Cost\nHotel,10\nLunch,4\nTaxi,6\nTotal,=SUM(B2:B4)\n');
  fs.writeFileSync(path.join(book, 'Report.csv'), '=Costs!B5,=Costs!B4*2\n');
  fs.writeFileSync(path.join(book, '.order'), '["Costs","Report"]');
  await start();
  const report = () => fs.readFileSync(path.join(book, 'Report.csv'), 'utf8').trim();
  const tabs = shell().getByRole('tablist', { name: 'Sheets' });
  await tabs.getByRole('tab', { name: 'Costs' }).click();
  await cell('B4').click();
  await runTool(shell(), 'Delete row');
  await expect(cell('B4')).toHaveText('14');
  await expect.poll(report).toBe('=Costs!B4,=#REF!*2');
  await shell().keyboard.press('Control+z');
  await expect(cell('B5')).toHaveText('20');
  await expect.poll(report).toBe('=Costs!B5,=Costs!B4*2');
  await shell().keyboard.press('Control+y');
  await expect(cell('B4')).toHaveText('14');
  await shell().keyboard.press('Control+z');
  await expect(cell('B5')).toHaveText('20');
  await expect.poll(report).toBe('=Costs!B5,=Costs!B4*2');
  await tabs.getByRole('tab', { name: 'Costs' }).dblclick();
  await shell().keyboard.press('Control+a');
  await shell().keyboard.type('Trip costs');
  await shell().keyboard.press('Enter');
  await expect.poll(report).toBe("='Trip costs'!B5,='Trip costs'!B4*2");
  await tabs.getByRole('tab', { name: 'Report' }).click();
  await expect(cell('A1')).toHaveText('20');
  await expect(cell('B1')).toHaveText('12');
});

test('filter on the header row, freeze the first column, and find and replace, as Excel', async () => {
  await start();
  await cell('A1').click();
  // Ctrl+Shift+L puts a filter on the header row; a column's filter hides the values left unticked.
  await shell().keyboard.press('Control+Shift+L');
  await grid().getByRole('button', { name: 'Filter Item' }).click();
  const pop = shell().getByRole('dialog', { name: 'Filter Item' });
  await expect(pop.getByRole('checkbox')).toHaveCount(4);
  await pop.getByRole('checkbox', { name: 'Hotel' }).uncheck();
  await pop.getByRole('button', { name: 'OK' }).click();
  await expect(cell('A2')).toHaveCount(0);
  await expect(cell('A5')).toHaveText('Total');
  await expect(shell().getByRole('status').filter({ hasText: 'Showing 2 of 3 rows' })).toBeVisible();
  await expect(grid().getByRole('button', { name: 'Filter Item, filtered' })).toBeVisible();
  // The header stays a row of its own: row 3 sits under it, not behind it.
  const head = (await cell('A1').boundingBox())!;
  const next = (await cell('A3').boundingBox())!;
  expect(next.y).toBeGreaterThanOrEqual(head.y + head.height - 1);
  // Alt+Down on a header cell opens its filter from the keyboard.
  await cell('B1').click();
  await shell().keyboard.press('Alt+ArrowDown');
  await expect(shell().getByRole('dialog', { name: 'Filter Qty' })).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('dialog', { name: 'Filter Qty' })).toHaveCount(0);
  // The arrows pass over a hidden row.
  await cell('A1').click();
  await shell().keyboard.press('ArrowDown');
  await expect(shell().getByLabel('Selected cell')).toHaveText('A3');
  // The filter is the view's: the file is unchanged. Clear filters shows every row again.
  expect(fs.readFileSync(file('Budget'), 'utf8')).toContain('Hotel,14,320');
  await shell().getByRole('button', { name: 'Clear filters' }).click();
  await expect(cell('A2')).toHaveText('Hotel');
  await grid().focus();
  await shell().keyboard.press('Control+Shift+L');
  await expect(grid().getByRole('button', { name: 'Filter Item' })).toHaveCount(0);

  // Freeze first column, under the sheet's name.
  await runTool(shell(), 'Freeze first column');
  await expect(grid()).toHaveAttribute('data-freeze', 'true');

  // Ctrl+H: Find and Replace; Replace all is one step, and Undo takes it back.
  await cell('A1').click();
  await shell().keyboard.press('Control+h');
  await shell().getByRole('searchbox', { name: 'Find in sheet' }).fill('terrace');
  await shell().getByRole('textbox', { name: 'Replace with' }).fill('Garden');
  await shell().getByRole('button', { name: 'Replace all' }).click();
  await expect(cell('A3')).toHaveText('Garden venue');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Garden venue,1,620');
  await expect(shell().getByRole('status').filter({ hasText: 'Replaced one cell' })).toBeVisible();
  await shell().getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Terrace venue,1,620');
});

test('the top bar: Sum, Next error while there is one, Remove duplicates, a chart from Add with its own tools, and the bar at chosen cells', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.writeFileSync(path.join(book, 'Budget.csv'), 'Item,Qty,Unit\nHotel,14,320\nLunch,8,40\nHotel,14,320\nTaxi,=1/0,30\n');
  await start();
  const tool = (name: string | RegExp) => barTools(shell()).getByRole('button', { name });
  for (const name of ['Add', 'Style', 'Number format', 'Sum', 'Sort and filter']) await expect(tool(name)).toBeVisible();
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `sheets-${name}.png`) });
  };
  await shot('home');

  // The error in B5 is found; Sum totals the chosen numbers under them.
  await tool('Next error (1)').click();
  await expect(shell().getByLabel('Selected cell')).toHaveText('B5');
  await cell('C2').click();
  await cell('C3').click({ modifiers: ['Shift'] });
  await shot('formulas');
  await tool('Sum').click();
  await shell().getByRole('menuitem', { name: 'Sum', exact: true }).click();
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('=SUM(C2:C3)');
  await shell().getByRole('group', { name: 'History' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).not.toContain('=SUM(C2:C3)');

  // The second Hotel row goes and Taxi moves up into its place.
  await cell('A1').click();
  await tool('Sort and filter').click();
  await shell().getByRole('menuitem', { name: 'Remove duplicates' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Removed one duplicate row' })).toBeVisible();
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8').trim().split('\n')).toEqual(['Item,Qty,Unit', 'Hotel,14,320', 'Lunch,8,40', 'Taxi,=1/0,30']);
  await shot('data');

  // The bar at a chosen block: Sum, Chart, Ask Mobius.
  await cell('A1').click();
  await cell('C3').click({ modifiers: ['Shift'] });
  const bar = shell().getByRole('toolbar', { name: 'Chosen cells' });
  await expect(bar.getByRole('button')).toHaveText(['Copy', 'Sum', 'Sort', 'Chart', 'Clear', 'Ask Mobius']);
  await shot('selection-bar');
  // Scrolled under the letters, the block cannot be seen and its bar goes; back in sight, the bar is back.
  await grid().evaluate((el) => { el.scrollTop = 200; });
  await expect(bar).toHaveCount(0);
  await grid().evaluate((el) => { el.scrollTop = 0; });
  await expect(bar).toBeVisible();

  // Add › Line chart draws the block beside the grid, and the bar shows the chart's tools.
  await runTool(shell(), 'Line chart');
  await expect(shell().getByRole('group', { name: 'Charts' }).locator('.sheet-chart')).toHaveCount(1);
  await expect(tool('Chart type')).toBeVisible();
  await expect(tool('Style')).toHaveCount(0);
  const charts = () => JSON.parse(fs.readFileSync(path.join(book, '.charts.json'), 'utf8')) as { kind: string; range: string; at: string }[];
  expect(charts()).toEqual([{ sheet: 'Budget', kind: 'line', range: 'A1:C3', at: 'E1' }]);
  await shot('chart');
  await tool('Chart type').click();
  await shell().getByRole('menuitemcheckbox', { name: 'Column' }).click();
  await expect.poll(() => charts()[0]?.kind).toBe('column');
  // Back in the grid, the chart's tools go; choosing the chart brings it back, and Remove chart takes it away.
  await cell('A4').click();
  await expect(tool('Chart type')).toHaveCount(0);
  await shell().getByRole('figure', { name: /^Chart/ }).click();
  await tool('Remove chart').click();
  await expect(shell().getByRole('group', { name: 'Charts' })).toHaveCount(0);
  await expect(tool('Chart type')).toHaveCount(0);
});

test('Excel: the workbook saves as an .xlsx and opens again as a new workbook; lookups and dates work out, and the library groups functions by kind', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.writeFileSync(path.join(book, 'Budget.csv'), 'Item,Qty,Unit,Total,Due\nHotel,14,320,=B2*C2,"=DATE(2026,12,6)"\nLunch,=People!B1,40,=B3*C3,"=EDATE(E2,1)"\nTotal,,,=SUM(D2:D3),\nLunch costs,,,"=XLOOKUP(""lunch"",A2:A3,D2:D3)","=IFERROR(1/0,""none"")"\n');
  // A chart on the sheet goes to Excel as a real chart, and comes back as the same one.
  const CHART = [{ sheet: 'Budget', kind: 'column', range: 'A1:D3', at: 'G2', title: 'What it costs' }];
  fs.writeFileSync(path.join(book, '.charts.json'), JSON.stringify(CHART));
  await start();
  await expect(cell('D5')).toHaveText('320');
  await expect(cell('E5')).toHaveText('none');
  // A date formula shows as a date in an Automatic column; the file keeps the formula.
  await expect(cell('E2')).toHaveText(/6 Dec 2026|Dec 6, 2026|12\/6\/2026/);
  await expect(cell('E3')).toHaveText(/6 Jan 2027|Jan 6, 2027|1\/6\/2027/);

  // The functions, beside the formula, by kind as in Excel.
  await shell().getByRole('button', { name: 'Functions' }).click();
  await expect(shell().getByRole('menu', { name: 'Functions' }).getByRole('menuitem', { name: 'XLOOKUP' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-function-library.png') }); }
  await shell().keyboard.press('Escape');

  // Share › Export as Excel: a real .xlsx in Exports.
  // Column D as Currency first: how a sheet is shown is kept with the workbook, so it goes to Excel with it.
  await cell('D2').click();
  await shell().getByRole('button', { name: 'Number format' }).click();
  await shell().getByRole('menu', { name: 'Number format' }).getByRole('menuitem', { name: /^Currency/ }).click();
  const viewOf = (folder: string) => (fs.existsSync(path.join(folder, '.view.json')) ? (JSON.parse(fs.readFileSync(path.join(folder, '.view.json'), 'utf8')) as Record<string, { formats?: Record<string, string> }>) : {});
  await expect.poll(() => viewOf(book).Budget?.formats).toEqual({ 3: 'currency' });
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Excel' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite budget.xlsx' })).toBeVisible();
  const excel = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite budget.xlsx'));
  expect(excel.subarray(0, 2).toString()).toBe('PK');

  // Sheets › Open an Excel file: a new workbook named after the file, every sheet and formula kept.
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open an Excel file…');
  await (await chooser).setFiles({ name: 'Budget from Excel.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: excel });
  const opened = path.join(userData, 'workspace', 'sheets', 'Budget from Excel');
  await expect.poll(() => fs.existsSync(path.join(opened, 'Budget.csv'))).toBe(true);
  expect(fs.readFileSync(path.join(opened, 'Budget.csv'), 'utf8')).toBe(fs.readFileSync(path.join(book, 'Budget.csv'), 'utf8').replace(',\n', '\n'));
  expect(fs.readFileSync(path.join(opened, 'People.csv'), 'utf8')).toBe('People,8\n');
  expect(fs.existsSync(path.join(opened, 'Sheet 1.csv'))).toBe(false);
  await expect(shell().getByRole('status').filter({ hasText: 'Opened Budget from Excel.xlsx as a workbook.' })).toBeVisible();
  await expect(shell().getByRole('tablist', { name: 'Sheets' }).getByRole('tab')).toHaveText(['Budget', 'People']);
  expect(JSON.parse(fs.readFileSync(path.join(opened, '.charts.json'), 'utf8'))).toEqual(CHART);
  await expect(shell().getByRole('group', { name: 'Charts' }).locator('.sheet-chart')).toHaveCount(1);
  // Back from Excel, column D is still Currency: read from the cells' number format there.
  expect(viewOf(opened).Budget?.formats).toEqual({ 3: 'currency' });
  await expect(cell('D4')).toHaveText(/4[,. \u00a0\u202f]?800[.,]00/);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-excel-opened.png') }); }
});

test('an Excel file with a table opens with its sums, its colors, and a dropdown whose choices are on another sheet', async () => {
  await start();
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open an Excel file…');
  await (await chooser).setFiles(path.join(import.meta.dirname, '../../fixtures', 'trip-table.xlsx'));
  // The table's columns, which its formulas name, are cells here.
  await expect(cell('D2')).toHaveText('480');
  await expect(cell('H1')).toHaveText('1,173');
  await cell('E4').click();
  await shell().keyboard.press('Alt+ArrowDown');
  await expect(shell().getByRole('menu', { name: 'Choices for E4' }).getByRole('menuitem', { name: 'Cy, the third' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-excel-table.png') });
  await shell().keyboard.press('Escape');
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Excel' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/trip-table.xlsx' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) fs.copyFileSync(path.join(userData, 'workspace', 'Exports', 'trip-table.xlsx'), path.join(process.env.MOBIUS_SCREENS, 'trip-table.xlsx'));
});

test('money functions work a loan out, and Goal seek finds what can be borrowed; Keep writes it and Undo takes it back', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.writeFileSync(path.join(book, 'Budget.csv'), 'Loan,Value\nRate,5%\nYears,30\nAmount,200000\nPayment,"=ROUND(-PMT(B2/12,B3*12,B4),2)"\nPaid in all,=B5*B3*12\nReturn,"=ROUND(IRR(C7:F7),4)",-1000,300,400,500\n');
  await start();
  await expect(cell('B5')).toHaveText('1,073.64');
  await expect(cell('B7')).toHaveText('0.089');

  await shell().getByRole('button', { name: 'Functions' }).click();
  await expect(shell().getByRole('menu', { name: 'Functions' }).getByRole('menuitem', { name: 'PMT' })).toBeVisible();
  await shell().keyboard.press('Escape');

  // What can be borrowed for 1,500 a month?
  await cell('B5').click();
  await runTool(shell(), 'Goal seek…');
  const dialog = shell().getByRole('dialog', { name: 'Goal seek' });
  await expect(dialog.getByRole('textbox', { name: 'Set cell' })).toHaveValue('B5');
  await dialog.getByRole('textbox', { name: 'To value' }).fill('1500');
  await dialog.getByRole('textbox', { name: 'By changing cell' }).fill('b4');
  await dialog.getByRole('button', { name: 'Find' }).click();
  await expect(dialog.getByRole('status')).toHaveText(/^B4 = 27942\d(\.\d+)? makes B5 come to 1500\.$/);
  // Nothing is written until Keep.
  expect(fs.readFileSync(file('Budget'), 'utf8')).toContain('Amount,200000');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-goal-seek.png') }); }
  await dialog.getByRole('button', { name: 'Keep' }).click();
  await expect(dialog).toBeHidden();
  await expect(cell('B5')).toHaveText('1,500');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toMatch(/Amount,27942\d/);

  // A formula that does not use the cell says so.
  await cell('B7').click();
  await runTool(shell(), 'Goal seek…');
  await dialog.getByRole('textbox', { name: 'To value' }).fill('0.1');
  await dialog.getByRole('textbox', { name: 'By changing cell' }).fill('B2');
  await dialog.getByRole('button', { name: 'Find' }).click();
  await expect(dialog.getByRole('status')).toHaveText('The formula does not change with that cell.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await grid().press('Control+z');
  await expect(cell('B5')).toHaveText('1,073.64');
});

test('named ranges: type a name in the Name box for the chosen cells, use it in a formula, go to it, and manage names in Formulas › Name manager', async () => {
  await start();
  // Name D2:D4 "Costs" from the Name box, as in Excel.
  await cell('D2').click();
  await cell('D4').click({ modifiers: ['Shift'] });
  await shell().getByRole('button', { name: 'Selected cell' }).click();
  const box = shell().getByLabel('Name box');
  await expect(box).toHaveValue('D2:D4');
  await box.fill('Costs');
  await box.press('Enter');
  await expect(shell().getByRole('status').filter({ hasText: 'Named D2:D4 Costs.' })).toBeVisible();
  const kept = () => (fs.existsSync(path.join(userData, 'workspace', 'sheets', 'Offsite budget', '.names.json')) ? JSON.parse(fs.readFileSync(path.join(userData, 'workspace', 'sheets', 'Offsite budget', '.names.json'), 'utf8')) as unknown : null);
  await expect.poll(kept).toEqual([{ name: 'Costs', sheet: 'Budget', range: 'D2:D4' }]);

  // A formula uses it.
  await cell('B7').dblclick();
  await shell().keyboard.type('=SUM(costs)/2');
  await shell().keyboard.press('Enter');
  await expect(cell('B7')).toHaveText('2,710');

  // Typing a name in the Name box goes to its cells; a cell name goes to the cell.
  await shell().getByRole('button', { name: 'Selected cell' }).click();
  await box.fill('costs');
  await box.press('Enter');
  await expect(shell().getByLabel('Selected cell')).toHaveText('D2:D4');
  await shell().getByRole('button', { name: 'Selected cell' }).click();
  await box.fill('A3');
  await box.press('Enter');
  await expect(shell().getByLabel('Selected cell')).toHaveText('A3');

  // Names, under the sheet's name: add a name on another cell, then remove the first.
  await runTool(shell(), 'Names…');
  const dialog = shell().getByRole('dialog', { name: 'Name manager' });
  await expect(dialog.getByRole('list', { name: 'Names in this workbook' }).getByRole('listitem')).toHaveText([/Costs\s*D2:D4/]);
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Hotel');
  await dialog.getByRole('textbox', { name: 'Cells' }).fill('d2');
  await dialog.getByRole('button', { name: 'Add name' }).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-name-manager.png') }); }
  await dialog.getByRole('button', { name: 'Remove Costs' }).click();
  await expect(dialog.getByRole('listitem')).toHaveText([/Hotel\s*D2/]);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(cell('B7')).toHaveText('#NAME?');
  await expect.poll(kept).toEqual([{ name: 'Hotel', sheet: 'Budget', range: 'D2' }]);
});

test('conditional formatting: rules from a workbook color their cells, Home adds a rule for the chosen cells, and Remove takes it away', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  // A colour scale over Total, kept as Mobius's sheets.write would keep it.
  fs.writeFileSync(path.join(book, '.rules.json'), JSON.stringify([{ sheet: 'Budget', id: 'r1', range: 'D2:D4', when: 'scale', fill: 'green' }]));
  await start();
  await expect(cell('D2')).toHaveAttribute('data-rule', 'r1');
  await expect(cell('D5')).not.toHaveAttribute('data-rule', /./);
  // The largest total is shaded more strongly than the smallest.
  const fill = (name: string) => cell(name).evaluate((el) => (el as HTMLElement).style.getPropertyValue('--rule-fill'));
  expect(await fill('D2')).toContain('58%');
  expect(await fill('D4')).toContain('8%');

  // Style › Conditional formatting, with Qty chosen: over 5 in red.
  await cell('B2').click();
  await cell('B4').click({ modifiers: ['Shift'] });
  await runTool(shell(), 'Conditional formatting…');
  const dialog = shell().getByRole('dialog', { name: 'Conditional formatting' });
  await expect(dialog.getByRole('list', { name: 'Rules on this sheet' }).getByRole('listitem')).toHaveText([/D2:D4 color scale/]);
  await expect(dialog.getByRole('textbox', { name: 'Cells' })).toHaveValue('B2:B4');
  await dialog.getByRole('textbox', { name: 'Value' }).fill('5');
  await dialog.getByRole('radiogroup', { name: 'Text color' }).getByRole('radio', { name: 'Red' }).click();
  await dialog.getByRole('button', { name: 'Add rule' }).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await expect(dialog.getByRole('listitem').nth(1)).toContainText('B2:B4 greater than 5');
  const kept = () => JSON.parse(fs.readFileSync(path.join(book, '.rules.json'), 'utf8')) as { id: string; range: string; when: string; value?: string; fill: string; ink?: string }[];
  expect(kept()[1]).toMatchObject({ id: 'r2', range: 'B2:B4', when: 'gt', value: '5', fill: 'red', ink: 'red' });
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-rules-dialog.png') }); }
  await dialog.getByRole('button', { name: 'Done' }).click();
  // Hotel's 14 is over 5 and Lunch's 8 too; the venue's 1 is not.
  await expect(cell('B2')).toHaveAttribute('data-rule', 'r2');
  await expect(cell('B4')).toHaveAttribute('data-rule', 'r2');
  await expect(cell('B3')).not.toHaveAttribute('data-rule', /./);
  await cell('F8').click();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-rules.png') }); }

  // Remove takes the scale away; its cells are plain again.
  await runTool(shell(), 'Conditional formatting…');
  await dialog.getByRole('button', { name: 'Remove D2:D4 color scale' }).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(cell('D2')).not.toHaveAttribute('data-rule', /./);
  expect(kept().map((r) => r.id)).toEqual(['r2']);
});

test('Insert › PivotTable sums a table by two of its columns on a new sheet, and follows changes to the data', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.writeFileSync(path.join(book, 'Sales.csv'), 'Region,Fruit,Sold\nNorth,Apple,10\nSouth,Pear,4\nNorth,Pear,6\nEast,Apple,3\n');
  fs.writeFileSync(path.join(book, '.order'), '["Budget","People","Sales"]');
  await start();
  const sheetsTabs = shell().getByRole('tablist', { name: 'Sheets' });
  await sheetsTabs.getByRole('tab', { name: 'Sales' }).click();
  await cell('B3').click();
  await runTool(shell(), 'PivotTable…');
  const dialog = shell().getByRole('dialog', { name: 'PivotTable' });
  // The table around the chosen cell, words down the side and the numbers summed, to begin with.
  await expect(dialog.getByRole('textbox', { name: 'Table' })).toHaveValue('A1:C5');
  await expect(dialog.getByRole('combobox', { name: 'Rows' })).toContainText('Region');
  await expect(dialog.getByRole('combobox', { name: 'Values' })).toContainText('Sold');
  await expect(dialog.getByRole('combobox', { name: 'Summarize by' })).toContainText('Sum');
  await dialog.getByRole('combobox', { name: 'Columns' }).click();
  await shell().getByRole('option', { name: 'Fruit' }).click();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-pivot-dialog.png') }); }
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(sheetsTabs.getByRole('tab', { name: 'Pivot' })).toHaveAttribute('aria-selected', 'true');
  await expect(cell('A1')).toHaveText('Sum of Sold by Region and Fruit');
  const row = async (r: number) => Promise.all(['A', 'B', 'C', 'D'].map((c) => cell(`${c}${r}`).innerText()));
  await expect.poll(() => row(3)).toEqual(['Region', 'Apple', 'Pear', 'Total']);
  await expect.poll(() => row(4)).toEqual(['East', '3', '0', '3']);
  expect(await row(5)).toEqual(['North', '10', '6', '16']);
  expect(await row(6)).toEqual(['South', '0', '4', '4']);
  expect(await row(7)).toEqual(['Total', '13', '10', '23']);
  // Its headings are the third row, not the title over them.
  await expect(cell('B3')).toHaveCSS('font-weight', /^[67]00$/);
  await expect.poll(() => fs.existsSync(path.join(book, '.styles.json')) ? fs.readFileSync(path.join(book, '.styles.json'), 'utf8') : '').toContain('"B3"');
  await cell('B5').click();
  await expect(shell().getByRole('textbox', { name: 'Cell contents' })).toHaveValue("=SUMIFS('Sales'!$C$2:$C$5,'Sales'!$A$2:$A$5,$A5,'Sales'!$B$2:$B$5,B$3)");
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-pivot.png') }); }

  // North sells 10 more apples: the pivot follows.
  await sheetsTabs.getByRole('tab', { name: 'Sales' }).click();
  await cell('C2').click();
  await shell().keyboard.type('20');
  await shell().keyboard.press('Enter');
  await sheetsTabs.getByRole('tab', { name: 'Pivot' }).click();
  await expect(cell('B5')).toHaveText('20');
  await expect(cell('D7')).toHaveText('33');
});

test('Compare groups says on a new sheet whether averages really differ, and follows changes to the data', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  const scores: Record<string, number[]> = { Old: [24, 19, 31, 28, 22, 27], New: [30, 35, 29, 38, 33, 41, 36] };
  fs.writeFileSync(path.join(book, 'Trial.csv'), `Plan,Score\n${Object.entries(scores).flatMap(([plan, all]) => all.map((n) => `${plan},${n}\n`)).join('')}`);
  fs.writeFileSync(path.join(book, '.order'), '["Budget","People","Trial"]');
  await start();
  const tabs = shell().getByRole('tablist', { name: 'Sheets' });
  const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `sheets-compare-${name}.png`) }); } };
  await tabs.getByRole('tab', { name: 'Trial' }).click();
  await cell('B3').click();
  await runTool(shell(), 'Compare groups…');
  const dialog = shell().getByRole('dialog', { name: 'Compare groups' });
  await expect(dialog.getByRole('textbox', { name: 'Table' })).toHaveValue('A1:B14');
  await expect(dialog.getByRole('radio', { name: 'A column names them' })).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('combobox', { name: 'Groups' })).toContainText('Plan');
  await expect(dialog.getByRole('combobox', { name: 'Numbers' })).toContainText('Score');
  await shot('dialog');
  await dialog.getByRole('button', { name: 'Compare' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(tabs.getByRole('tab', { name: 'Comparison' })).toHaveAttribute('aria-selected', 'true');
  await expect(cell('A1:F1')).toHaveText('Score by Plan, compared');
  await expect(shell().getByRole('toolbar', { name: 'Chosen cells' })).toHaveCount(0);
  await expect(cell('A2:F2')).toHaveText('Old is lower than New, and that is unlikely to be chance.');
  await expect(cell('A3:F3')).toHaveText('With no real difference, a gap this big would turn up 0.3% of the time.');
  const row = async (r: number) => Promise.all(['A', 'B', 'C', 'D', 'E', 'F'].map((c) => cell(`${c}${r}`).innerText()));
  expect(await row(6)).toEqual(['New', '34.57', '7', '4.28', '30.62', '38.53']);
  expect(await row(7)).toEqual(['Old', '25.17', '6', '4.36', '20.6', '29.74']);
  expect(await row(10)).toEqual(['Old less New', '-9.4', '', '', '-14.72', '-4.09']);
  await expect(cell('B11')).toHaveText('0.0026');
  await shot('answer');

  // One plan's scores come down to the other's: the answer follows.
  await tabs.getByRole('tab', { name: 'Trial' }).click();
  for (const [i, n] of [22, 27, 24, 29, 25, 30, 26].entries()) {
    await cell(`B${8 + i}`).click();
    await shell().keyboard.type(String(n));
    await shell().keyboard.press('Enter');
  }
  await tabs.getByRole('tab', { name: 'Comparison' }).click();
  await expect(cell('A2:F2')).toHaveText('No clear difference between New and Old.');
});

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

test('Style: bold, a fill, a text color and alignment on the chosen cells, kept beside the workbook; Ctrl+B toggles, Undo takes a style back, and styles move with an added row', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  const kept = () => { try { return JSON.parse(fs.readFileSync(path.join(book, '.styles.json'), 'utf8')) as Record<string, Record<string, Record<string, unknown>>>; } catch { return {}; } };
  await start();
  // The header row, bold and filled yellow.
  await cell('A1').click();
  await cell('D1').click({ modifiers: ['Shift'] });
  await style('Words', 'Bold');
  await expect(cell('A1')).toHaveAttribute('data-b', 'true');
  await expect(cell('D1')).toHaveAttribute('data-b', 'true');
  await expect(cell('A1')).toHaveCSS('font-weight', /^(600|700)$/);
  await style('Fill', 'Yellow');
  await expect(cell('B1')).toHaveAttribute('data-fill', 'true');
  await expect.poll(() => kept().Budget?.A1).toEqual({ b: true, fill: 'yellow' });

  // A total in red, on the right; Ctrl+I makes it italic.
  await cell('D5').click();
  await style('Text', 'Red');
  await style('Align', 'Center');
  await cell('D5').click();
  await shell().keyboard.press('Control+i');
  await expect(cell('D5')).toHaveAttribute('data-i', 'true');
  await expect(cell('D5')).toHaveAttribute('data-align', 'center');
  await expect.poll(() => kept().Budget?.D5).toEqual({ ink: 'red', align: 'center', i: true });
  if (process.env.MOBIUS_SCREENS) { await cell('F8').click(); await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-font.png') }); await cell('D5').click(); }

  // Undo takes the italic back; Ctrl+B twice turns bold on and off again.
  await shell().keyboard.press('Control+z');
  await expect(cell('D5')).not.toHaveAttribute('data-i', /./);
  await shell().keyboard.press('Control+b');
  await expect(cell('D5')).toHaveAttribute('data-b', 'true');
  await shell().keyboard.press('Control+b');
  await expect(cell('D5')).not.toHaveAttribute('data-b', /./);

  // A row put in above the header moves the styles down with their cells.
  await cell('A1').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: /Add row above|Insert row above/ }).click();
  await expect(cell('A2')).toHaveAttribute('data-b', 'true');
  await expect(cell('A1')).not.toHaveAttribute('data-b', /./);
  await expect.poll(() => Object.keys(kept().Budget ?? {}).sort()).toEqual(['A2', 'B2', 'C2', 'D2', 'D6']);
});

test('Style › Borders: a line under the header, a box round the table, kept beside the workbook; No border takes them off', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  const kept = () => { try { return JSON.parse(fs.readFileSync(path.join(book, '.styles.json'), 'utf8')) as Record<string, Record<string, Record<string, unknown>>>; } catch { return {}; } };
  await start();
  const borders = (name: string) => style('Borders', name);
  await cell('A1').click();
  await cell('D1').click({ modifiers: ['Shift'] });
  await borders('Bottom border');
  await expect(cell('A1')).toHaveAttribute('data-border', 'b');
  await expect(cell('D1')).toHaveAttribute('data-border', 'b');
  await expect.poll(() => kept().Budget?.C1).toEqual({ border: 'b' });

  await cell('A1').click();
  await cell('D5').click({ modifiers: ['Shift'] });
  await borders('Outside borders');
  await expect(cell('A1')).toHaveAttribute('data-border', 'tbl');
  await expect(cell('D5')).toHaveAttribute('data-border', 'rb');
  await expect(cell('B3')).not.toHaveAttribute('data-border', /./);
  if (process.env.MOBIUS_SCREENS) { await cell('F8').click(); await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-borders.png') }); }
  // The line is drawn inside the cell, so the grid keeps its size.
  await expect(cell('D5')).toHaveCSS('box-shadow', /inset/);

  await cell('A1').click();
  await cell('D5').click({ modifiers: ['Shift'] });
  await borders('No border');
  await expect(cell('A1')).not.toHaveAttribute('data-border', /./);
  await expect.poll(() => kept().Budget ?? {}).toEqual({});
});

test('Add › Dropdown picks cells from a list and Add › Checkbox makes boxes to tick, kept beside the workbook', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  const kept = () => { try { return JSON.parse(fs.readFileSync(path.join(book, '.styles.json'), 'utf8')) as Record<string, Record<string, Record<string, unknown>>>; } catch { return {}; } };
  await start();
  // A dropdown on E2:E4, begun from what is there (nothing), given three choices.
  await cell('E2').click();
  await cell('E4').click({ modifiers: ['Shift'] });
  await runTool(shell(), 'Dropdown…');
  const dialog = shell().getByRole('dialog', { name: 'Dropdown' });
  await dialog.getByRole('textbox', { name: 'Choices, one a line' }).fill('Booked\nWaiting\n\nBooked\nCanceled');
  await expect(dialog).toContainText('3 choices');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => kept().Budget?.E3).toEqual({ pick: ['Booked', 'Waiting', 'Canceled'] });
  await expect(cell('E2')).toHaveAttribute('data-pick', 'true');

  // The list button picks one; Alt+Down opens it from the keyboard.
  await cell('E2').getByRole('button', { name: 'Choose E2' }).click();
  await shell().getByRole('menu', { name: 'Choices for E2' }).getByRole('menuitem', { name: 'Waiting' }).click();
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8').split('\n')[1]).toBe('Hotel,14,320,=B2*C2,Waiting');
  await cell('E3').click();
  await shell().keyboard.press('Alt+ArrowDown');
  await shell().getByRole('menu', { name: 'Choices for E3' }).getByRole('menuitem', { name: 'Booked' }).click();
  await expect(cell('E3')).toContainText('Booked');
  // A value typed in that is not a choice is still kept, and shows as off the list.
  await cell('E4').click();
  await shell().keyboard.type('Maybe');
  await shell().keyboard.press('Enter');
  await expect(cell('E4').locator('.sheet-pick')).toHaveAttribute('data-off', 'true');

  // Checkboxes on F2:F3: a click ticks one (TRUE), Space ticks the chosen ones.
  await cell('F2').click();
  await cell('F3').click({ modifiers: ['Shift'] });
  await runTool(shell(), 'Checkbox');
  await expect.poll(() => kept().Budget?.F2).toEqual({ check: true });
  expect(await ticked('Add', 'Checkbox')).toBe('true');
  await cell('F2').getByRole('checkbox', { name: 'F2 ticked' }).click();
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8').split('\n')[1]).toBe('Hotel,14,320,=B2*C2,Waiting,TRUE');
  await cell('E3').click();
  await shell().keyboard.press('ArrowRight');
  await shell().keyboard.press(' ');
  await expect(cell('F3').getByRole('checkbox')).toBeChecked();
  if (process.env.MOBIUS_SCREENS) { await cell('H8').click(); await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-dropdowns.png') }); }

  // Checkbox again on all-checkbox cells takes them away; the values stay. (A click on a box ticks it, so the cells
  // are chosen from the keyboard.)
  await cell('E2').click();
  await shell().keyboard.press('ArrowRight');
  await shell().keyboard.press('Shift+ArrowDown');
  await runTool(shell(), 'Checkbox');
  await expect.poll(() => kept().Budget?.F2).toBeUndefined();
  await expect(cell('F2')).toContainText('TRUE');
});

test('Print or save as PDF: the used cells as a table, with the header row on every page', async () => {
  await start();
  await shell().evaluate(() => { (window as unknown as { printed: string[] }).printed = []; window.print = () => { (window as unknown as { printed: string[] }).printed.push(document.querySelector('.sheets-print')?.textContent ?? ''); }; });
  await cell('A1').click();
  await shell().keyboard.press('Control+p');
  await expect.poll(() => shell().evaluate(() => (window as unknown as { printed: string[] }).printed.length)).toBe(1);
  const printed = await shell().evaluate(() => (window as unknown as { printed: string[] }).printed[0]!);
  expect(printed).toContain('Budget');
  expect(printed).toContain('5,420');
  await expect(shell().locator('.sheets-print')).toHaveCount(0);
  if (process.env.MOBIUS_SCREENS) {
    await shell().evaluate(() => { window.print = () => undefined; });
    await shell().keyboard.press('Control+p');
    await shell().emulateMedia({ media: 'print' });
    await shell().locator('.sheets-print').screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-print.png') });
    await shell().emulateMedia({ media: 'screen' });
  }
});

test('Merge cells: a block shows as one cell, the arrows step over it, it is kept in the workbook and goes to Excel and back; Unmerge splits it', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  const viewOf = (folder: string) => (fs.existsSync(path.join(folder, '.view.json')) ? (JSON.parse(fs.readFileSync(path.join(folder, '.view.json'), 'utf8')) as Record<string, { merges?: string[] }>) : {});
  await start();
  await cell('A7').click();
  await shell().keyboard.type('What we spend');
  await shell().keyboard.press('Enter');
  await cell('A7').click();
  await cell('C7').click({ modifiers: ['Shift'] });
  await runTool(shell(), 'Merge cells');
  const block = cell('A7:C7');
  await expect(block).toHaveAttribute('colspan', '3');
  await expect(block).toHaveText('What we spend');
  await expect(cell('B7')).toHaveCount(0);
  await expect.poll(() => viewOf(book).Budget?.merges).toEqual(['A7:C7']);
  // One cell to the arrows and to a click: from the block, Right goes to D7; a click on it chooses all of it.
  await block.click();
  await expect(block).toHaveAttribute('aria-selected', 'true');
  await shell().keyboard.press('ArrowRight');
  await expect(cell('D7')).toHaveAttribute('data-focus', 'true');
  await shell().keyboard.press('ArrowLeft');
  await expect(block).toHaveAttribute('data-focus', 'true');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-merged.png') }); }
  // A row added above moves the block down with its cells.
  await cell('A2').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Add row above' }).click();
  await expect(cell('A8:C8')).toHaveText('What we spend');
  await expect.poll(() => viewOf(book).Budget?.merges).toEqual(['A8:C8']);

  // To Excel and back: the block is still one cell.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Excel' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite budget.xlsx' })).toBeVisible();
  const excel = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite budget.xlsx'));
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open an Excel file…');
  await (await chooser).setFiles({ name: 'Merged from Excel.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: excel });
  const opened = path.join(userData, 'workspace', 'sheets', 'Merged from Excel');
  await expect.poll(() => viewOf(opened).Budget?.merges).toEqual(['A8:C8']);
  await expect(cell('A8:C8')).toHaveAttribute('colspan', '3');

  // Unmerge, from the cell's menu: the cells are back, and the workbook keeps no block.
  await cell('A8:C8').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Unmerge cells' }).click();
  await expect(cell('B8')).toBeVisible();
  await expect(cell('A8')).toHaveText('What we spend');
  await expect.poll(() => viewOf(opened).Budget?.merges).toBeUndefined();
});

test('Row height: drag a row number’s edge, kept in the workbook and through Excel; a double-click puts the usual height back', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  const viewOf = (folder: string) => (fs.existsSync(path.join(folder, '.view.json')) ? (JSON.parse(fs.readFileSync(path.join(folder, '.view.json'), 'utf8')) as Record<string, { heights?: Record<string, number> }>) : {});
  await start();
  const row = (n: number) => grid().locator(`tr[aria-rowindex="${n}"]`);
  const usual = (await row(2).boundingBox())!.height;
  const edge = shell().getByRole('separator', { name: 'Height of row 2', exact: true });
  const box = (await edge.boundingBox())!;
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 30, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(async () => Math.round((await row(2).boundingBox())!.height)).toBe(Math.round(usual + 30));
  await expect.poll(() => viewOf(book).Budget?.heights?.['1']).toBe(Math.round(usual + 30));
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-row-height.png') }); }

  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Excel' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite budget.xlsx' })).toBeVisible();
  const excel = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite budget.xlsx'));
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open an Excel file…');
  await (await chooser).setFiles({ name: 'Tall from Excel.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: excel });
  const opened = path.join(userData, 'workspace', 'sheets', 'Tall from Excel');
  await expect.poll(() => viewOf(opened).Budget?.heights?.['1']).toBe(Math.round(usual + 30));
  await expect.poll(async () => Math.round((await row(2).boundingBox())!.height)).toBe(Math.round(usual + 30));

  await shell().getByRole('separator', { name: 'Height of row 2', exact: true }).dblclick();
  await expect.poll(async () => Math.round((await row(2).boundingBox())!.height)).toBe(Math.round(usual));
  await expect.poll(() => viewOf(opened).Budget?.heights).toBeUndefined();
});

test('SPARKLINE draws a little line, columns or win/loss chart of a row in its cell, and follows the numbers', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.writeFileSync(path.join(book, 'Budget.csv'), 'Month,Jan,Feb,Mar,Apr,Trend,Bars,Wins\nSales,120,95,140,180,=SPARKLINE(B2:E2),"=SPARKLINE(B2:E2,""column"")",\nChange,,-25,45,40,,,"=SPARKLINE(C3:E3,""winloss"")"\n');
  await start();
  const line = cell('F2').getByRole('img', { name: 'Line sparkline of B2:E2' });
  await expect(line).toBeVisible();
  const before = await line.locator('path').getAttribute('d');
  expect(before).toBe('M0,14.12L33.33,20L66.67,9.41L100,0');
  await expect(cell('G2').getByRole('img', { name: 'Column sparkline of B2:E2' }).locator('rect')).toHaveCount(4);
  await expect(cell('H3').getByRole('img', { name: 'Win/loss sparkline of C3:E3' }).locator('rect[data-low]')).toHaveCount(1);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-sparklines.png') });
  // A number changed: the line is drawn again.
  await cell('E2').dblclick();
  await shell().keyboard.press('Control+a');
  await shell().keyboard.type('60');
  await shell().keyboard.press('Enter');
  await expect(line.locator('path')).not.toHaveAttribute('d', before!);
  // A wrong kind is an error, as the formula says.
  await cell('F2').dblclick();
  await shell().keyboard.press('Control+a');
  await shell().keyboard.type('=SPARKLINE(B2:E2,"pie")');
  await shell().keyboard.press('Enter');
  await expect(cell('F2')).toHaveText('#VALUE!');
});

test('Style › Table styles the block round the chosen cell: a colored header, banded rows, and Undo takes it off', async () => {
  await start();
  await cell('B3').click();
  await style('Table', 'Blue');
  // The whole table is chosen and styled: A1:D5.
  await expect(cell('A1')).toHaveAttribute('data-fill', 'true');
  await expect(cell('D1')).toHaveAttribute('data-b', 'true');
  await expect(cell('A3')).toHaveAttribute('data-fill', 'true');
  await expect(cell('A2')).not.toHaveAttribute('data-fill', 'true');
  await expect(cell('D5')).toHaveAttribute('data-border', 'b');
  await expect(cell('D5')).toHaveAttribute('aria-selected', 'true');
  if (process.env.MOBIUS_SCREENS) { await cell('F8').click(); await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-format-as-table.png') }); }
  await grid().press('Control+z');
  await expect(cell('A1')).not.toHaveAttribute('data-fill', 'true');
  await expect(cell('A3')).not.toHaveAttribute('data-fill', 'true');
});

test('Protect sheet stops its cells being changed, marks its tab, is kept with the workbook, and unprotects again', async () => {
  await start();
  await runTool(shell(), 'Protect sheet');
  expect(await ticked(/^File: /, 'Protect sheet')).toBe('true');
  await expect(shell().getByRole('tablist', { name: 'Sheets' }).getByRole('img', { name: 'Protected' })).toBeVisible();
  const views = path.join(userData, 'workspace', 'sheets', 'Offsite budget', '.view.json');
  await expect.poll(() => (fs.existsSync(views) ? JSON.parse(fs.readFileSync(views, 'utf8')).Budget?.protect : undefined)).toBe(true);

  // Typing, Delete and the formula bar change nothing, and say why.
  const before = fs.readFileSync(file('Budget'), 'utf8');
  await cell('B2').click();
  await shell().keyboard.type('99');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('status').filter({ hasText: 'This sheet is protected' })).toBeVisible();
  await cell('B3').click();
  await grid().press('Delete');
  await expect(shell().getByRole('textbox', { name: 'Cell contents' })).not.toBeEditable();
  await shell().waitForTimeout(400);
  expect(fs.readFileSync(file('Budget'), 'utf8')).toBe(before);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-protected.png') });

  // Unprotected, it takes a change again.
  await runTool(shell(), 'Protect sheet');
  await expect(shell().getByRole('tablist', { name: 'Sheets' }).getByRole('img', { name: 'Protected' })).toHaveCount(0);
  await cell('B2').click();
  await shell().keyboard.type('15');
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Hotel,15,');
});

test('Leave open: those cells are still filled in on a protected sheet, Tab goes between them, and the rest stays', async () => {
  await start();
  const leave = shell().getByRole('menuitem', { name: 'Leave open when protected' });
  for (const at of ['B2', 'B4']) { await cell(at).click({ button: 'right' }); await leave.click(); }
  await runTool(shell(), 'Protect sheet');
  await expect(shell().getByRole('tablist', { name: 'Sheets' }).getByRole('img', { name: 'Protected' })).toBeVisible();
  await cell('B3').click({ button: 'right' });
  await expect(leave).toBeDisabled();
  await expect(shell().getByRole('menu', { name: 'Cells' })).toBeFocused();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('menu')).toHaveCount(0);
  await expect(cell('B2')).toHaveAttribute('data-open', 'true');
  await expect(cell('B3')).not.toHaveAttribute('data-open', 'true');
  // The view is written a moment after the press.
  const views = path.join(userData, 'workspace', 'sheets', 'Offsite budget', '.view.json');
  await expect.poll(() => (fs.existsSync(views) ? JSON.parse(fs.readFileSync(views, 'utf8')).Budget?.protect : undefined)).toBe(true);

  await cell('B2').click();
  await shell().keyboard.type('111');
  await shell().keyboard.press('Tab');
  await expect(cell('B4')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain(',111,');
  await shell().keyboard.type('222');
  await shell().keyboard.press('Tab');
  await expect(cell('B2')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain(',222,');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-left-open.png') });

  // A cell between them does not change, nor does a block that takes one in; what was typed can be undone.
  const now = fs.readFileSync(file('Budget'), 'utf8');
  await cell('B3').click();
  await shell().keyboard.type('9');
  await expect(shell().getByRole('status').filter({ hasText: 'B3 is not one of the cells left open' })).toBeVisible();
  await cell('B2').click();
  await cell('B4').click({ modifiers: ['Shift'] });
  await grid().press('Delete');
  await shell().waitForTimeout(400);
  expect(fs.readFileSync(file('Budget'), 'utf8')).toBe(now);
  await grid().press('Control+z');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).not.toContain(',222,');
});

test('the sheet runs to the page\'s edge, and a column of numbers has its name over them', async () => {
  await start();
  await expect.poll(async () => shell().locator('.sheet-table').evaluate((t) => t.getBoundingClientRect().right - t.closest('.sheet-scroll')!.getBoundingClientRect().right)).toBeGreaterThanOrEqual(-1);
  await expect(cell('A1')).toHaveCSS('text-align', /left|start/);
  await expect(cell('B1')).toHaveCSS('text-align', 'right');
  await expect(cell('D1')).toHaveCSS('text-align', 'right');
  // The table's name row is tinted only as far as the table goes.
  const tint = (name: string) => cell(name).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await tint('D1')).not.toBe(await tint('E1'));
});

test('a sheet of thousands of rows draws the ones in view, and every one can be reached, typed in and scrolled past', async () => {
  const rows = 3000;
  fs.writeFileSync(file('People'), `Name,Hours,Pay\n${Array.from({ length: rows - 2 }, (_, i) => `Person ${i + 2},${i % 40},=B${i + 2}*10\n`).join('')}Total,=SUM(B2:B${rows - 1}),=SUM(C2:C${rows - 1})\n`);
  fs.writeFileSync(path.join(userData, 'workspace', 'sheets', 'Offsite budget', '.view.json'), JSON.stringify({ People: { merges: ['D1000:D1030'], heights: { 5: 90 } } }));
  await start();
  await shell().getByRole('tablist', { name: 'Sheets' }).getByRole('tab', { name: 'People' }).click();
  await expect(cell('A2')).toHaveText('Person 2');
  const drawn = () => grid().locator('tbody tr:not(.sheet-gap)').count();
  expect(await drawn()).toBeLessThan(200);

  // Ctrl+End goes to the last cell, with its rows drawn and the header still there; the total follows a change far above.
  await cell('B2').click();
  await shell().keyboard.press('Control+End');
  await expect(cell(`C${rows}`)).toBeInViewport();
  await expect(cell(`A${rows - 5}`)).toBeInViewport();
  await expect(cell('A1')).toBeInViewport();
  const total = Number((await cell(`B${rows}`).textContent())!.replace(/\D/g, ''));
  await shell().keyboard.press('Control+Home');
  await expect(cell('A2')).toBeInViewport();
  await cell('B2').click();
  await shell().keyboard.type('1000');
  // Scrolled far away while typing, the cell and its words stay.
  await grid().evaluate((el) => { el.scrollTop = 40_000; });
  await expect(cell('A2')).not.toBeInViewport();
  await shell().keyboard.type('5');
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.readFileSync(file('People'), 'utf8').split('\n')[1]).toBe('Person 2,10005,=B2*10');
  await expect(cell('C2')).toHaveText('100,050');
  await shell().keyboard.press('Control+End');
  await expect(cell(`B${rows}`)).toHaveText((total + 10_005).toLocaleString('en-US'));

  // Anywhere it is scrolled to, the view is full of rows, a merged block whole among them.
  const full = () => grid().evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [0.3, 0.6, 0.95].every((y) => document.elementFromPoint(box.left + 200, box.top + box.height * y)?.closest('[data-cell]'));
  });
  for (const y of [8_000, 32_000, 50_000, 1_000]) {
    await grid().evaluate((el, top) => { el.scrollTop = top; }, y);
    await expect.poll(full).toBe(true);
    expect(await drawn()).toBeLessThan(200);
  }
  await shell().getByRole('button', { name: 'Selected cell' }).click();
  await shell().getByLabel('Name box').fill('D1000');
  await shell().getByLabel('Name box').press('Enter');
  await expect(grid().locator('[data-merged="D1000:D1030"]')).toHaveAttribute('rowspan', '31');
});
