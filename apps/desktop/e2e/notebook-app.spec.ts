import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

type Cell = { id: string; cell_type: string; source: string[]; metadata: { mobius?: { chart?: { kind: string; x: string; y: string[] } } }; outputs?: { output_type: string; data?: Record<string, unknown>; text?: string[] }[] };
type Nb = { cells: Cell[]; metadata: { kernelspec: { name: string } } };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const folder = () => path.join(userData, 'workspace', 'notebooks', 'Analysis');
const file = () => path.join(folder(), 'Sales.ipynb');
const lines = (t: string) => t.split(/(?<=\n)/);
const STARTER = {
  cells: [
    { id: 'intro', cell_type: 'markdown', metadata: {}, source: lines('# Sales\nWhat sold, month by month.') },
    { id: 'sum', cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: lines("rows = open('sales.csv').read().split()[1:]\nprint(len(rows), 'months')\nsum(int(r.split(',')[1]) for r in rows)") },
    { id: 'table', cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: lines("[{'month': r.split(',')[0], 'total': int(r.split(',')[1])} for r in rows]") },
  ],
  metadata: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' }, language_info: { name: 'python' } },
  nbformat: 4,
  nbformat_minor: 5,
};
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-notebook-'));
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(STARTER, null, 1));
  fs.writeFileSync(path.join(folder(), 'sales.csv'), 'month,total\n2026-01,120\n2026-02,95\n2026-03,140\n');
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
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Nb;
const view = (): Locator => shell().getByRole('region', { name: 'Notebook: Sales' });
const cell = (n: number): Locator => view().getByRole('listitem', { name: `Cell ${n}`, exact: true });
const output = (n: number): Locator => view().getByLabel(`Output of cell ${n}`, { exact: true });
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};
const tool = (name: string) => shell().locator('.strip-btn').getByText(name, { exact: true });

async function start(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notebook');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Sales', exact: true }).click();
  await expect(view()).toBeVisible();
}

test('a notebook runs Python beside its files, shows a table as a chart, and reads a database with SQL', async () => {
  await start();
  await expect(cell(1)).toContainText('What sold, month by month.');

  // Run all: Python runs in the notebook's folder, so it reads the CSV beside it; the last value shows.
  await tool('Run all').click();
  await expect(output(2)).toContainText('3 months', { timeout: 30_000 });
  await expect(output(2)).toContainText('355');
  await expect(cell(2).getByLabel('Run number')).toHaveText('[1]');
  // A list of records is a table, and the file keeps it as a Jupyter table.
  const table = output(3).getByRole('table', { name: 'Table from cell 3' });
  await expect(table).toContainText('2026-02');
  await expect(output(3)).toContainText('3 rows');
  await expect.poll(() => Object.keys(saved().cells[2]!.outputs?.[0]?.data ?? {})).toContain('application/vnd.dataresource+json');

  // Chart: the months along the bottom, the totals drawn; kept in the cell.
  await output(3).getByRole('button', { name: 'Chart', exact: true }).click();
  await expect(output(3).locator('svg').first()).toBeVisible();
  await expect.poll(() => saved().cells[2]!.metadata.mobius?.chart).toEqual({ kind: 'line', x: 'month', y: ['total'] });
  await output(3).getByLabel('Chart kind').selectOption('column');
  await expect.poll(() => saved().cells[2]!.metadata.mobius?.chart?.kind).toBe('column');
  await shot('01-python-chart.png');

  // A SQL cell reads a database, read-only.
  await shell().evaluate(async () => {
    const db = window.mobius.databases!;
    await db.create('shop');
    await db.query('shop', 'CREATE TABLE orders (item TEXT, price REAL)');
    await db.query('shop', "INSERT INTO orders VALUES ('Lamp', 40), ('Desk', 210), ('Lamp', 45)");
  });
  await tool('+ SQL').click();
  const sqlCell = cell(4);
  await expect(sqlCell.getByRole('textbox', { name: 'Code' })).toBeFocused();
  await shell().keyboard.press('End');
  await shell().keyboard.type('shop\nSELECT item, SUM(price) AS total FROM orders GROUP BY item ORDER BY item');
  await shell().keyboard.press('Control+Enter');
  await expect(output(4).getByRole('table')).toContainText('Desk');
  await expect(output(4).getByRole('table')).toContainText('85');
  await expect.poll(() => saved().cells.map((c) => c.source.join('')).join(' | '), { timeout: 15_000 }).toContain('%%sql shop');
  // Changing anything is refused.
  await sqlCell.getByRole('textbox', { name: 'Code' }).fill('%%sql shop\nDELETE FROM orders');
  await sqlCell.getByRole('button', { name: 'Run cell 4' }).click();
  await expect(output(4)).toContainText('SQL:');
  const left = await shell().evaluate(async () => { const r = await window.mobius.databases!.query('shop', 'SELECT COUNT(*) FROM orders'); return 'rows' in r ? r.rows[0]![0] : null; });
  expect(left).toBe(3);
  await shot('02-sql.png');

  // Deleting a cell, then Undo (from outside the cells) puts it back.
  await cell(4).hover();
  await cell(4).getByRole('button', { name: 'Delete cell' }).click();
  await expect.poll(() => saved().cells.length).toBe(3);
  await shell().getByRole('button', { name: 'Undo' }).first().click();
  await expect.poll(() => saved().cells.length).toBe(4);
});

test('a notebook in JavaScript runs in Node.js and keeps its names between cells', async () => {
  await start();
  await shell().getByRole('radio', { name: 'JavaScript', exact: true }).click();
  await expect.poll(() => saved().metadata.kernelspec.name).toBe('javascript');
  await cell(2).getByRole('textbox', { name: 'Code' }).fill('const y = 5;\nconsole.log("y is", y)');
  await cell(3).getByRole('textbox', { name: 'Code' }).fill('[1, 2, 3].map((n) => ({ n, times: n * y }))');
  await tool('Run all').click();
  await expect(output(2)).toContainText('y is 5', { timeout: 30_000 });
  await expect(output(3).getByRole('table')).toContainText('15');
  await shot('03-javascript.png');
});
