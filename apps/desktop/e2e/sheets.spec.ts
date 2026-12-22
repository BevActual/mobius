import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from './model-fixture';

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
const tab = (name: string): Locator => shell().getByRole('tablist', { name: 'Toolbar' }).getByRole('tab', { name, exact: true });
const file = (sheet: string) => path.join(userData, 'workspace', 'sheets', 'Offsite budget', `${sheet}.csv`);

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  // Room for the whole toolbar: in a narrow window its controls move into the ⋯ menu.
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
  await shell().getByRole('status').filter({ hasText: 'Mobius changed 5 cells here' }).getByRole('button', { name: 'Discard' }).click();
  await expect(cell('E5')).toHaveText('');
  expect(fs.readFileSync(file('Budget'), 'utf8')).not.toContain('Per person');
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
  await shell().getByRole('tab', { name: 'View', exact: true }).click();
  await shell().getByRole('menubar', { name: 'Panels' }).getByRole('menuitem', { name: 'Panels', exact: true }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Format' }).click();
  await shell().getByRole('tab', { name: 'Home', exact: true }).click();
  const format = shell().getByRole('radiogroup', { name: 'Number format' });
  await cell('D2').click();
  await expect(format.getByRole('radio', { name: /Currency/ })).toBeChecked();
  await format.getByRole('radio', { name: /Automatic/ }).check();
  await expect(cell('D5')).toHaveText('5,420');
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

  // Freeze first column, from the Data tab.
  await tab('Data').click();
  await shell().getByRole('group', { name: 'Table' }).getByRole('button', { name: 'Freeze first column' }).click();
  await expect(grid()).toHaveAttribute('data-freeze', 'true');
  await tab('Home').click();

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

test('the top bar’s tabs: AutoSum and Next error in Formulas, Remove duplicates in Data, a chart from Insert with its own tab, and the bar at chosen cells', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.writeFileSync(path.join(book, 'Budget.csv'), 'Item,Qty,Unit\nHotel,14,320\nLunch,8,40\nHotel,14,320\nTaxi,=1/0,30\n');
  await start();
  const labels = shell().getByRole('tablist', { name: 'Toolbar' }).locator('.bar-tab-label');
  await expect(labels).toHaveText(['Home', 'Insert', 'Formulas', 'Data', 'View']);
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `sheets-${name}.png`) });
  };
  await shot('home');

  // Formulas: the error in B5 is found; AutoSum totals the chosen numbers under them.
  await tab('Formulas').click();
  await shell().getByRole('group', { name: 'Check' }).getByRole('button', { name: 'Next error (1)' }).click();
  await expect(shell().getByLabel('Selected cell')).toHaveText('B5');
  await cell('C2').click();
  await cell('C3').click({ modifiers: ['Shift'] });
  await shot('formulas');
  await shell().getByRole('group', { name: 'AutoSum' }).getByRole('button', { name: 'AutoSum' }).click();
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('=SUM(C2:C3)');
  await shell().getByRole('group', { name: 'History' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).not.toContain('=SUM(C2:C3)');

  // Data: the second Hotel row goes and Taxi moves up into its place.
  await tab('Data').click();
  await cell('A1').click();
  await shell().getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Remove duplicates' }).click();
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

  // Insert › Line chart draws the block beside the grid and brings the Chart tab, chosen.
  await tab('Insert').click();
  await shell().getByRole('group', { name: 'Chart' }).getByRole('button', { name: 'Line chart' }).click();
  await expect(shell().getByRole('group', { name: 'Charts' }).locator('.sheet-chart')).toHaveCount(1);
  await expect(tab('Chart')).toHaveAttribute('aria-selected', 'true');
  const charts = () => JSON.parse(fs.readFileSync(path.join(book, '.charts.json'), 'utf8')) as { kind: string; range: string; at: string }[];
  expect(charts()).toEqual([{ sheet: 'Budget', kind: 'line', range: 'A1:C3', at: 'E1' }]);
  await shot('chart');
  await shell().getByRole('group', { name: 'Chart type' }).getByRole('button', { name: 'Column' }).click();
  await expect.poll(() => charts()[0]?.kind).toBe('column');
  // Back in the grid, the Chart tab goes; choosing the chart brings it back, and Remove chart takes it away.
  await cell('A4').click();
  await expect(tab('Chart')).toHaveCount(0);
  await shell().getByRole('figure', { name: /^Chart/ }).click();
  await shell().getByRole('group', { name: 'Remove' }).getByRole('button', { name: 'Remove chart' }).click();
  await expect(shell().getByRole('group', { name: 'Charts' })).toHaveCount(0);
  await expect(tab('Chart')).toHaveCount(0);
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

  // Formulas › the library, by kind as in Excel.
  await tab('Formulas').click();
  const library = shell().getByRole('group', { name: 'Library' });
  await expect(library.getByRole('button')).toHaveText(['Logical', 'Text', 'Date', 'Lookup', 'Maths', 'Finance', 'Statistics']);
  await library.getByRole('button', { name: 'Lookup' }).click();
  await expect(shell().getByRole('menu', { name: 'Lookup functions' }).getByRole('menuitem').first()).toContainText('XLOOKUP');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'sheets-function-library.png') }); }
  await shell().keyboard.press('Escape');

  // Sheets › Export as Excel: a real .xlsx in Exports.
  // The Sheets menu sits at the end of the Home tab.
  await tab('Home').click();
  // Column D as Currency first: how a sheet is shown is kept with the workbook, so it goes to Excel with it.
  await cell('D2').click();
  await shell().getByRole('button', { name: 'Number format' }).click();
  await shell().getByRole('menu', { name: 'Number format' }).getByRole('menuitem', { name: /^Currency/ }).click();
  const viewOf = (folder: string) => (fs.existsSync(path.join(folder, '.view.json')) ? (JSON.parse(fs.readFileSync(path.join(folder, '.view.json'), 'utf8')) as Record<string, { formats?: Record<string, string> }>) : {});
  await expect.poll(() => viewOf(book).Budget?.formats).toEqual({ 3: 'currency' });
  const appMenu = () => shell().getByRole('menubar', { name: 'App menu' }).getByRole('menuitem', { name: 'Sheets', exact: true });
  await appMenu().click();
  await shell().getByRole('menu', { name: 'Sheets' }).getByRole('menuitem', { name: 'Export as Excel (.xlsx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite budget.xlsx' })).toBeVisible();
  const excel = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite budget.xlsx'));
  expect(excel.subarray(0, 2).toString()).toBe('PK');

  // Sheets › Open an Excel file: a new workbook named after the file, every sheet and formula kept.
  await appMenu().click();
  const chooser = shell().waitForEvent('filechooser');
  await shell().getByRole('menu', { name: 'Sheets' }).getByRole('menuitem', { name: 'Open an Excel file…' }).click();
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

test('money functions work a loan out, and Data › Goal seek finds what can be borrowed; Keep writes it and Undo takes it back', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.writeFileSync(path.join(book, 'Budget.csv'), 'Loan,Value\nRate,5%\nYears,30\nAmount,200000\nPayment,"=ROUND(-PMT(B2/12,B3*12,B4),2)"\nPaid in all,=B5*B3*12\nReturn,"=ROUND(IRR(C7:F7),4)",-1000,300,400,500\n');
  await start();
  await expect(cell('B5')).toHaveText('1,073.64');
  await expect(cell('B7')).toHaveText('0.089');

  await tab('Formulas').click();
  await shell().getByRole('group', { name: 'Library' }).getByRole('button', { name: 'Finance' }).click();
  await expect(shell().getByRole('menu', { name: 'Finance functions' }).getByRole('menuitem')).toHaveCount(7);
  await shell().keyboard.press('Escape');

  // What can be borrowed for 1,500 a month?
  await cell('B5').click();
  await tab('Data').click();
  await shell().getByRole('button', { name: 'Goal seek' }).click();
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
  await shell().getByRole('button', { name: 'Goal seek' }).click();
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

  // Formulas › Name manager: add a name on another cell, then remove the first.
  await tab('Formulas').click();
  await shell().getByRole('group', { name: 'Names' }).getByRole('button', { name: 'Name manager' }).click();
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

test('conditional formatting: rules from a workbook colour their cells, Home adds a rule for the chosen cells, and Remove takes it away', async () => {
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

  // Home › Conditional formatting, with Qty chosen: over 5 in red.
  await cell('B2').click();
  await cell('B4').click({ modifiers: ['Shift'] });
  await shell().getByRole('group', { name: 'Styles' }).getByRole('button', { name: 'Conditional formatting' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Conditional formatting' });
  await expect(dialog.getByRole('list', { name: 'Rules on this sheet' }).getByRole('listitem')).toHaveText([/D2:D4 colour scale/]);
  await expect(dialog.getByRole('textbox', { name: 'Cells' })).toHaveValue('B2:B4');
  await dialog.getByRole('textbox', { name: 'Value' }).fill('5');
  await dialog.getByRole('radiogroup', { name: 'Text colour' }).getByRole('radio', { name: 'Red' }).click();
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
  await shell().getByRole('group', { name: 'Styles' }).getByRole('button', { name: 'Conditional formatting' }).click();
  await dialog.getByRole('button', { name: 'Remove D2:D4 colour scale' }).click();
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
  await tab('Insert').click();
  await shell().getByRole('group', { name: 'Tables' }).getByRole('button', { name: 'PivotTable' }).click();
  const dialog = shell().getByRole('dialog', { name: 'PivotTable' });
  // The table around the chosen cell, words down the side and the numbers summed, to begin with.
  await expect(dialog.getByRole('textbox', { name: 'Table' })).toHaveValue('A1:C5');
  await expect(dialog.getByRole('combobox', { name: 'Rows' })).toContainText('Region');
  await expect(dialog.getByRole('combobox', { name: 'Values' })).toContainText('Sold');
  await expect(dialog.getByRole('combobox', { name: 'Summarise by' })).toContainText('Sum');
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

test('Home › Font: bold, a fill, a text colour and alignment on the chosen cells, kept beside the workbook; Ctrl+B toggles, Undo takes a style back, and styles move with an added row', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  const kept = () => { try { return JSON.parse(fs.readFileSync(path.join(book, '.styles.json'), 'utf8')) as Record<string, Record<string, Record<string, unknown>>>; } catch { return {}; } };
  await start();
  const font = shell().getByRole('group', { name: 'Font' });
  // The header row, bold and filled yellow.
  await cell('A1').click();
  await cell('D1').click({ modifiers: ['Shift'] });
  await font.getByRole('button', { name: 'B', exact: true }).click();
  await expect(cell('A1')).toHaveAttribute('data-b', 'true');
  await expect(cell('D1')).toHaveAttribute('data-b', 'true');
  await expect(font.getByRole('button', { name: 'B', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(cell('A1')).toHaveCSS('font-weight', /^(600|700)$/);
  await font.getByRole('button', { name: 'Fill colour' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Yellow' }).click();
  await expect(cell('B1')).toHaveAttribute('data-fill', 'true');
  await expect.poll(() => kept().Budget?.A1).toEqual({ b: true, fill: 'yellow' });

  // A total in red, on the right; Ctrl+I makes it italic.
  await cell('D5').click();
  await font.getByRole('button', { name: 'Text colour' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Red' }).click();
  await font.getByRole('button', { name: 'Align' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Centre' }).click();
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

test('Home › Font › Borders: a line under the header, a box round the table, kept beside the workbook; No border takes them off', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  const kept = () => { try { return JSON.parse(fs.readFileSync(path.join(book, '.styles.json'), 'utf8')) as Record<string, Record<string, Record<string, unknown>>>; } catch { return {}; } };
  await start();
  const font = shell().getByRole('group', { name: 'Font' });
  const borders = async (name: string) => { await font.getByRole('button', { name: 'Borders' }).click(); await shell().getByRole('menuitem', { name, exact: true }).click(); };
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

test('Data › Dropdown picks cells from a list and Data › Checkbox makes boxes to tick, kept beside the workbook', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  const kept = () => { try { return JSON.parse(fs.readFileSync(path.join(book, '.styles.json'), 'utf8')) as Record<string, Record<string, Record<string, unknown>>>; } catch { return {}; } };
  await start();
  await tab('Data').click();
  const checks = shell().getByRole('group', { name: 'Data validation' });
  // A dropdown on E2:E4, begun from what is there (nothing), given three choices.
  await cell('E2').click();
  await cell('E4').click({ modifiers: ['Shift'] });
  await checks.getByRole('button', { name: 'Dropdown' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Dropdown' });
  await dialog.getByRole('textbox', { name: 'Choices, one a line' }).fill('Booked\nWaiting\n\nBooked\nCancelled');
  await expect(dialog).toContainText('3 choices');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => kept().Budget?.E3).toEqual({ pick: ['Booked', 'Waiting', 'Cancelled'] });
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
  await checks.getByRole('button', { name: 'Checkbox' }).click();
  await expect.poll(() => kept().Budget?.F2).toEqual({ check: true });
  await expect(checks.getByRole('button', { name: 'Checkbox' })).toHaveAttribute('aria-pressed', 'true');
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
  await checks.getByRole('button', { name: 'Checkbox' }).click();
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
  const font = shell().getByRole('group', { name: 'Font' });
  await cell('A7').click();
  await shell().keyboard.type('What we spend');
  await shell().keyboard.press('Enter');
  await cell('A7').click();
  await cell('C7').click({ modifiers: ['Shift'] });
  await font.getByRole('button', { name: 'Align' }).click();
  await shell().getByRole('menuitem', { name: 'Merge cells' }).click();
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
  const appMenu = () => shell().getByRole('menubar', { name: 'App menu' }).getByRole('menuitem', { name: 'Sheets', exact: true });
  await appMenu().click();
  await shell().getByRole('menu', { name: 'Sheets' }).getByRole('menuitem', { name: 'Export as Excel (.xlsx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite budget.xlsx' })).toBeVisible();
  const excel = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite budget.xlsx'));
  await appMenu().click();
  const chooser = shell().waitForEvent('filechooser');
  await shell().getByRole('menu', { name: 'Sheets' }).getByRole('menuitem', { name: 'Open an Excel file…' }).click();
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

  const appMenu = () => shell().getByRole('menubar', { name: 'App menu' }).getByRole('menuitem', { name: 'Sheets', exact: true });
  await appMenu().click();
  await shell().getByRole('menu', { name: 'Sheets' }).getByRole('menuitem', { name: 'Export as Excel (.xlsx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite budget.xlsx' })).toBeVisible();
  const excel = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite budget.xlsx'));
  await appMenu().click();
  const chooser = shell().waitForEvent('filechooser');
  await shell().getByRole('menu', { name: 'Sheets' }).getByRole('menuitem', { name: 'Open an Excel file…' }).click();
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

test('Format as table styles the block round the chosen cell: a coloured header, banded rows, and Undo takes it off', async () => {
  await start();
  await cell('B3').click();
  await shell().getByRole('button', { name: 'Format as table' }).click();
  await shell().getByRole('menu', { name: 'Format as table' }).getByRole('menuitem', { name: 'Blue' }).click();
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

test('Data › Protect sheet stops its cells being changed, marks its tab, is kept with the workbook, and unprotects again', async () => {
  await start();
  await tab('Data').click();
  await shell().getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Protect sheet' }).click();
  await expect(shell().getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Protect sheet' })).toHaveAttribute('aria-pressed', 'true');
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
  await shell().getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Protect sheet' }).click();
  await expect(shell().getByRole('tablist', { name: 'Sheets' }).getByRole('img', { name: 'Protected' })).toHaveCount(0);
  await cell('B2').click();
  await shell().keyboard.type('15');
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Hotel,15,');
});

test('Data › Leave open: those cells are still filled in on a protected sheet, Tab goes between them, and the rest stays', async () => {
  await start();
  await tab('Data').click();
  const tools = shell().getByRole('group', { name: 'Tools' });
  for (const at of ['B2', 'B4']) { await cell(at).click(); await tools.getByRole('button', { name: 'Leave open' }).click(); await expect(tools.getByRole('button', { name: 'Leave open' })).toHaveAttribute('aria-pressed', 'true'); }
  await tools.getByRole('button', { name: 'Protect sheet' }).click();
  await expect(shell().getByRole('tablist', { name: 'Sheets' }).getByRole('img', { name: 'Protected' })).toBeVisible();
  await expect(tools.getByRole('button', { name: 'Leave open' })).toBeDisabled();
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
