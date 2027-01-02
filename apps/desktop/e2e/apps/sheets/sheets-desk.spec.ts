// Sheets as it looks with the Desk on: charts as cards that say what they show, the sheet's sums at the foot, and what
// Mobius changed answered under its cells.
import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, resizeWindow, startFixture, toDesk, type Fixture, type Launched } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
const book = () => path.join(userData, 'workspace', 'sheets', 'P2 budget');
const ROWS = ['Item,Cost,Paid,Supplier,Due,Qty', 'Battery packs,48000,12000,Veltro,Jan 9,8', 'Traction motor,9400,9400,Axion,Jan 1,2', 'Sled hire,6500,not yet,Northfield,Jan 1,1', 'Motor test rig,1800,1800,Brakes & Co,Dec 30,1', 'Jigs,960,960,In house,Dec 28,4', 'Harness,1240,1240,Pike Fasteners,Dec 30,2', 'Drivers,800,not yet,Northfield,Jan 1,2', 'Cooling plates,580,580,Harlow Steel,Dec 29,4', 'Freight,930,930,Parcel Co,Dec 29,3'];
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-sheets-desk-'));
  fs.mkdirSync(book(), { recursive: true });
  fs.writeFileSync(path.join(book(), 'Costs.csv'), `${ROWS.join('\n')}\n`);
  fs.writeFileSync(path.join(book(), 'Timeline.csv'), 'Month,Spent\nOct,4000\nNov,12500\nDec,31000\n');
  fs.writeFileSync(path.join(book(), '.order'), '["Costs","Timeline"]');
  fs.writeFileSync(path.join(book(), '.charts.json'), JSON.stringify([{ sheet: 'Timeline', kind: 'line', range: 'A1:B4', at: 'D1' }]));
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
const grid = () => shell().locator('.sheet-scroll');
const cell = (name: string) => grid().getByRole('gridcell', { name, exact: true });
const foot = () => shell().getByRole('status', { name: 'Selection' });
const cards = () => shell().getByRole('group', { name: 'Charts' });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `sheets-desk-${name}.png`) }); } };
const find = async (what: string) => { await shell().keyboard.press('Control+k'); await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(what); await shell().getByRole('option', { name: new RegExp(`^${what}`) }).first().click(); };

async function start(replies: ModelReply[] = [], [w, h] = [1440, 900]): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, desk: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, w!, h!);
  await toDesk(shell());
  await expect(shell().getByRole('region', { name: 'The Desk' })).toBeVisible();
  await find('P2 budget');
  await expect(cell('A2')).toHaveText('Battery packs');
}
const totals: ModelReply[] = [
  callsTool('sheets-write', { workbook: 'P2 budget', sheet: 'Costs', cells: { A11: 'Total', B11: '=SUM(B2:B10)', C11: '=SUM(C2:C10)' }, charts: [{ at: 'H4', range: 'A1:B10', kind: 'bar' }] }),
  says(['Added the total row and a chart.']),
];
async function ask(): Promise<void> {
  await shell().getByRole('button', { name: 'Ask Mobius', exact: true }).click();
  const box = shell().getByRole('dialog', { name: 'Ask Mobius' });
  await box.getByRole('textbox', { name: 'Ask Mobius' }).fill('Add a total row and chart the cost');
  await shell().keyboard.press('Enter');
  await box.getByRole('button', { name: 'See what it needs' }).click();
  const beside = shell().getByRole('complementary', { name: 'Agent' });
  await beside.getByRole('button', { name: 'Allow once' }).last().click();
  await expect(cell('B11')).toHaveText('70,210');
  await expect(beside.locator('.msg.assistant').last()).toHaveText('Added the total row and a chart.');
  await beside.getByRole('button', { name: 'Hide' }).click();
}

test('what Mobius added is marked across its row and answered under it; Undo takes back the cells and the chart, Keep leaves them', async () => {
  await start([...totals, ...totals]);
  await ask();
  const bar = shell().getByRole('status').filter({ hasText: 'Added the total row and a chart' });
  await expect(bar).toBeVisible();
  // The whole row is marked, the empty cells in it too, and the bar stands right under it.
  await expect(grid().locator('td[data-changed]')).toHaveCount(6);
  await expect.poll(async () => { const row = (await cell('A11').boundingBox())!; return Math.round((await bar.boundingBox())!.y - row.y - row.height); }).toBeLessThan(12);
  await expect(bar.getByRole('button')).toHaveText(['Why', 'Discard', 'Keep']);
  const card = cards().locator('.sheet-chart');
  await expect(card.locator('strong')).toHaveText('About two thirds of Cost is Battery packs');
  await expect(card.locator('figcaption span')).toHaveText('Cost by Item');
  await expect(card.getByRole('listitem')).toHaveText(['Battery packs48,000', 'Traction motor9,400', 'Sled hire6,500', 'Motor test rig1,800', 'Harness1,240', 'Everything else3,270']);
  await expect(foot()).toHaveText(/Cost\s*70,210\s*Paid\s*26,910/);
  await shot('marked');
  await bar.getByRole('button', { name: 'Why' }).click();
  await expect(bar).toContainText('you asked “Add a total row and chart the cost”');
  await expect(bar.getByRole('button', { name: 'Try another' })).toBeVisible();
  await shot('why');
  await bar.getByRole('button', { name: 'Discard' }).click();
  await expect(cell('A11')).toHaveText('');
  await expect(cards()).toHaveCount(0);
  await expect(bar).toHaveCount(0);
  expect(fs.readFileSync(path.join(book(), 'Costs.csv'), 'utf8')).not.toContain('Total');
  // The other sheet's chart was not Mobius's to take.
  expect(fs.readFileSync(path.join(book(), '.charts.json'), 'utf8')).toContain('Timeline');
  await ask();
  // With no room beside the table the chart waits at the foot, and never opens over the table by itself.
  await resizeWindow(mobius!.app, 720, 760);
  await expect(cards()).toHaveCount(0);
  await shell().getByRole('button', { name: '1 chart' }).click();
  await expect(card).toBeVisible();
  await resizeWindow(mobius!.app, 1440, 900);
  await expect(shell().getByRole('button', { name: '1 chart' })).toHaveCount(0);
  await bar.getByRole('button', { name: 'Keep' }).click();
  await expect(bar).toHaveCount(0);
  await expect(grid().locator('td[data-changed]')).toHaveCount(0);
  await expect(card).toBeVisible();
});

test('the foot has the sheet\'s own sums, a named cell joins them, and chosen cells show theirs', async () => {
  fs.appendFileSync(path.join(book(), 'Costs.csv'), 'Total,=SUM(B2:B10),=SUM(C2:C10)\n');
  await start();
  await expect(foot()).toHaveText(/Cost\s*70,210\s*Paid\s*26,910/);
  await cell('F2').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Keep at the foot…' }).click();
  const names = shell().getByRole('dialog', { name: 'Name manager' });
  await names.getByRole('textbox', { name: 'Name', exact: true }).fill('Packs_to_buy');
  await names.getByRole('textbox', { name: 'Name', exact: true }).press('Enter');
  await names.getByRole('button', { name: 'Done' }).click();
  await expect(foot()).toHaveText(/Cost\s*70,210\s*Paid\s*26,910\s*Packs to buy\s*8/);
  // One that is not wanted is unticked, and stays away.
  await foot().getByRole('button').click();
  await shell().getByRole('menuitemcheckbox', { name: /^Paid/ }).click();
  await expect(foot()).toHaveText(/Cost\s*70,210\s*Packs to buy\s*8/);
  await cell('B2').click();
  await cell('B4').click({ modifiers: ['Shift'] });
  await expect(foot()).toHaveText(/Sum\s*63,900\s*Average\s*21,300\s*Count\s*3/);
  await foot().getByRole('button').click();
  await shell().getByRole('menuitemcheckbox', { name: /^Max/ }).click();
  await expect(foot()).toHaveText(/Count\s*3\s*Max\s*48,000/);
  await shot('chosen');
});

test('a chart is a card over empty columns that says where a line went, waits at the foot in a small window, and can be put away', async () => {
  await start();
  await shell().getByRole('tab', { name: 'Timeline' }).click();
  const card = cards().locator('.sheet-chart');
  await expect(card.locator('strong')).toHaveText('Spent rose from 4,000 to 31,000, Oct to Dec');
  await shot('line');
  // Chosen, it brings its tools; a press on the cells under its box still reaches them.
  await card.click();
  await expect(shell().getByRole('button', { name: 'Remove chart' })).toBeVisible();
  await cell('B2').click();
  await expect(shell().getByRole('button', { name: 'Remove chart' })).toHaveCount(0);
  await find('Show charts');
  await expect(cards()).toHaveCount(0);
  await shell().getByRole('button', { name: '1 chart' }).click();
  await expect(card).toBeVisible();
  await resizeWindow(mobius!.app, 720, 800);
  await shell().getByRole('tab', { name: 'Costs' }).click();
  await expect(cell('A2')).toHaveText('Battery packs');
  await expect(shell().locator('.sheet-page').getByRole('textbox', { name: 'Cell contents' })).toBeVisible();
  await expect(cards()).toHaveCount(0);
  await shot('small');
  await shell().getByRole('tab', { name: 'Timeline' }).click();
  await shot('small-card');
});

test('every row of the workbook\'s name that opens a box opens it, and a workbook gets another name there', async () => {
  await start();
  const name = () => shell().getByRole('button', { name: /^File: / });
  await name().click();
  // A new row that opens something is tried here too.
  await expect(shell().getByRole('menuitem').filter({ hasText: '…' })).toHaveText([/^Find or open…/, /^All workbooks…/, /^Rename workbook…/, /^Names…/, /^Conditional formatting…/, /^Goal seek…/, /^Open an Excel file…/, /^Print or save as PDF…/]);
  await shell().keyboard.press('Escape');
  const open = async (row: string) => { await expect(shell().getByRole('menu')).toHaveCount(0); await name().click(); await shell().getByRole('menuitem', { name: row }).click(); };
  await open('All workbooks…');
  await expect(shell().getByRole('navigation', { name: 'Workbooks' })).toBeVisible();
  await shell().keyboard.press('Escape');
  for (const [row, title] of [['Names…', 'Name manager'], ['Conditional formatting…', 'Conditional formatting'], ['Goal seek…', 'Goal seek']] as const) {
    await open(row);
    await expect(shell().getByRole('dialog', { name: title }), row).toBeVisible();
    await shell().keyboard.press('Escape');
    await expect(shell().getByRole('dialog', { name: title })).toHaveCount(0);
  }
  await open('Rename workbook…');
  const box = shell().getByRole('dialog', { name: 'Rename workbook' });
  await box.getByRole('textbox', { name: 'Name' }).fill('P3 budget');
  await box.getByRole('button', { name: 'Rename' }).click();
  await expect(box).toHaveCount(0);
  await expect(shell().getByRole('button', { name: 'File: P3 budget' })).toBeVisible();
  expect(fs.existsSync(path.join(userData, 'workspace', 'sheets', 'P3 budget', 'Costs.csv'))).toBe(true);
});

test('Style is a card beside the grid: numbers and tables as pictures, fills, lines, the rest behind All settings, and words for Mobius', async () => {
  await start();
  await cell('B2').click();
  await shell().keyboard.press('Shift+ArrowRight');
  const tool = shell().getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Style' });
  await tool.click();
  const card = shell().getByRole('complementary', { name: 'Inspector' });
  await expect(card.getByRole('heading', { name: 'Cost and Paid' })).toBeVisible();
  await expect(card).toContainText('B2 to C2');
  await card.getByRole('radiogroup', { name: 'Number format' }).getByRole('radio', { name: 'Money' }).click();
  await expect(cell('B2')).toHaveText('$48,000.00');
  await card.getByRole('radiogroup', { name: 'Fill' }).getByRole('radio', { name: 'Yellow' }).click();
  await card.getByRole('group', { name: 'Words' }).getByRole('button', { name: 'Bold' }).click();
  await expect(card.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByRole('radio', { name: 'Yellow' })).toHaveAttribute('aria-checked', 'true');
  await shot('style');
  // The keys are still the grid's: the card changes with the cells they choose.
  await shell().keyboard.press('ArrowDown');
  await expect(card.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'false');
  await card.getByRole('button', { name: 'All settings' }).click();
  await expect(card.getByRole('radiogroup', { name: 'Text' })).toBeVisible();
  await expect(card.getByRole('switch', { name: 'First row is a header' })).toBeChecked();
  await shot('style-all');
  await card.getByRole('button', { name: 'Fewer settings' }).click();
  await card.getByRole('radiogroup', { name: 'Table' }).getByRole('radio', { name: 'Green' }).click();
  await expect(cell('A1')).toHaveCSS('font-weight', /[67]00/);
  await shot('style-table');
  await tool.click();
  await expect(card).toBeHidden();
});

test('Undo takes a PivotTable\'s sheet out again, back to the table it was made of, each time one is made', async () => {
  await start();
  const undo = () => shell().getByRole('button', { name: 'Undo', exact: true });
  const tab = (name: string) => shell().getByRole('tab', { name, exact: true });
  const pivot = () => path.join(book(), 'Pivot.csv');
  const make = async () => {
    await tab('Timeline').click();
    await cell('B2').click();
    await shell().getByRole('button', { name: 'Add', exact: true }).click();
    await shell().getByRole('menuitem', { name: 'PivotTable…' }).click();
    await shell().getByRole('dialog', { name: 'PivotTable' }).getByRole('button', { name: 'Create' }).click();
    await expect(tab('Pivot')).toHaveAttribute('aria-selected', 'true');
    await expect(cell('A1')).toHaveText('Sum of Spent by Month');
  };
  await make();
  await undo().click();
  await expect(tab('Pivot')).toHaveCount(0);
  await expect(tab('Timeline')).toHaveAttribute('aria-selected', 'true');
  expect(fs.existsSync(pivot())).toBe(false);
  // Made again under the same name, by the keys this time, with a change of one's own taken back first.
  await make();
  await cell('F9').click();
  await shell().keyboard.type('mine');
  await shell().keyboard.press('Enter');
  await expect(cell('F9')).toHaveText('mine');
  await shell().keyboard.press('Control+z');
  await expect(cell('F9')).toHaveText('');
  await shell().keyboard.press('Control+z');
  await expect(tab('Pivot')).toHaveCount(0);
  expect(fs.existsSync(pivot())).toBe(false);
});

test('a pivot starts from the chosen column and counts when the only numbers are an id; a chart of it is one press away, lying or standing as asked', async () => {
  fs.writeFileSync(path.join(book(), 'Work.csv'), 'id,Name,App\n1,Fix the list,Tasks\n2,Move a page,Docs\n3,Sort by day,Tasks\n4,Name a table,Database\n5,Repeat weekly,Tasks\n6,Ask Ruth,\n');
  await start();
  await shell().getByRole('tab', { name: 'Work', exact: true }).click();
  await cell('C3').click();
  const add = async (what: string) => { await expect(shell().getByRole('menu')).toHaveCount(0); await shell().getByRole('button', { name: 'Add', exact: true }).click(); await shell().getByRole('menuitem', { name: what }).click(); };
  await add('PivotTable…');
  const dialog = shell().getByRole('dialog', { name: 'PivotTable' });
  await expect(dialog.getByRole('combobox', { name: 'Rows' })).toContainText('App');
  await expect(dialog.getByRole('combobox', { name: 'Values' })).toContainText('None (count rows)');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(cell('A1')).toHaveText('Count by App');
  await expect(cell('B4')).toHaveAttribute('aria-selected', 'true');
  await add('Bar chart');
  const card = cards().locator('.sheet-chart');
  await expect(card.getByRole('listitem')).toHaveText(['Database1', 'Docs1', 'Tasks3', '(empty)1']);
  await expect(card.locator('strong')).toHaveText('Half are Tasks');
  // The row with no app is counted too.
  await expect(cell('B8')).toHaveText('6');
  await shot('pivot-bar');
  await shell().getByRole('button', { name: 'Chart type' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Column' }).click();
  await expect(card.getByRole('listitem')).toHaveCount(0);
  await expect(card.locator('.ui-chart')).toBeVisible();
  await shot('pivot-column');
});

test('a chart sent to a deck is the deck\'s own chart with its numbers, and the deck goes by what its first slide says', async () => {
  const deck = path.join(userData, 'workspace', 'slides', 'Work', 'Untitled deck.md'), read = () => fs.readFileSync(deck, 'utf8');
  fs.mkdirSync(path.dirname(deck), { recursive: true });
  fs.writeFileSync(deck, '<!-- style: warm -->\n## The first round\n');
  await start();
  await shell().getByRole('tab', { name: 'Timeline', exact: true }).click();
  await cards().getByRole('figure').first().click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Use in…' }).click();
  await shell().getByRole('dialog', { name: /^Use / }).getByRole('button', { name: /^The first round/ }).click();
  await expect(shell().locator('.slides-canvas').getByRole('img', { name: 'Line chart of Spent' })).toBeVisible();
  await expect.poll(read).toContain('"chart":{"type":"line","labels":["Oct","Nov","Dec"],"series":[{"name":"Spent","values":[4000,12500,31000]}]}');
  expect(read()).not.toContain('"kind":"picture"');
  const [words, drawn] = [await shell().getByRole('textbox', { name: 'Title', exact: true }).boundingBox(), await shell().locator('.slides-canvas .slide-chart').boundingBox()];
  expect(words!.y + words!.height).toBeLessThanOrEqual(drawn!.y);
  await shot('chart-on-slide');
  await shell().getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(read).toBe('<!-- style: warm -->\n## The first round\n');
});

test('a chosen chart goes into a document, by “Use in…” and by Ctrl+C and Ctrl+V, and its menu opens where it is pressed', async () => {
  const doc = path.join(userData, 'workspace', 'docs', 'Work', 'Review.md'), read = () => fs.readFileSync(doc, 'utf8');
  fs.mkdirSync(path.dirname(doc), { recursive: true });
  fs.writeFileSync(doc, '# Review\n\nWhere the money went.\n');
  await start();
  await shell().getByRole('tab', { name: 'Timeline', exact: true }).click();
  const chart = () => cards().getByRole('figure').first();
  const pictures = () => shell().getByRole('textbox', { name: 'Document text' }).locator('img');
  await chart().click({ button: 'right' });
  const menu = shell().getByRole('menu', { name: 'Chart' });
  await expect(menu.getByRole('menuitem')).toHaveText([/^Copy/, 'Use in…', 'Remove chart']);
  await shot('chart-menu');
  await menu.getByRole('menuitem', { name: 'Use in…' }).click();
  await shell().getByRole('dialog', { name: /^Use / }).getByRole('button', { name: /^Review/ }).click();
  await expect(pictures()).toHaveCount(1);
  await expect.poll(read).toContain('sheets/P2%20budget/Timeline.csv');
  await shot('chart-in-document');

  // By the keys, drawn lying down.
  fs.writeFileSync(path.join(book(), '.charts.json'), JSON.stringify([{ sheet: 'Costs', kind: 'bar', range: 'A1:B5', at: 'H4' }]));
  await find('P2 budget');
  await shell().getByRole('tab', { name: 'Costs', exact: true }).click();
  await chart().click();
  await shell().keyboard.press('Control+c');
  await expect(shell().getByText('Chart copied')).toBeVisible();
  await find('Review');
  await shell().getByRole('textbox', { name: 'Document text' }).getByText('Review', { exact: true }).click();
  await shell().keyboard.press('End');
  await shell().keyboard.press('Control+v');
  await expect(pictures()).toHaveCount(2);
  await expect.poll(read).toContain('sheets/P2%20budget/Costs.csv');
  await shot('bar-in-document');
});
