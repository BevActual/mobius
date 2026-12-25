import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barShare, launch, removeTestData, runTool, startFixture, type Fixture, type Launched } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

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

async function start(env: Record<string, string> = {}): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env } });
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
  await runTool(shell(), 'Run all');
  await expect(output(2)).toContainText('3 months', { timeout: 30_000 });
  await expect(output(2)).toContainText('355');
  await expect(cell(2).getByLabel('Run number')).toHaveText('1');
  // A list of records is a table, and the file keeps it as a Jupyter table.
  const table = output(3).getByRole('table', { name: 'Table from cell 3' });
  await expect(table).toContainText('2026-02');
  await expect(output(3)).toContainText('3 rows');
  await expect.poll(() => Object.keys(saved().cells[2]!.outputs?.[0]?.data ?? {})).toContain('application/vnd.dataresource+json');

  // Chart: the months along the bottom, the totals drawn; kept in the cell.
  await output(3).getByRole('radio', { name: 'Chart' }).click();
  await expect(output(3).locator('svg').first()).toBeVisible();
  await expect.poll(() => saved().cells[2]!.metadata.mobius?.chart).toEqual({ kind: 'line', x: 'month', y: ['total'] });
  await output(3).getByRole('combobox', { name: 'Chart kind' }).click();
  await shell().getByRole('option', { name: 'Columns' }).click();
  await expect.poll(() => saved().cells[2]!.metadata.mobius?.chart?.kind).toBe('column');
  await shot('01-python-chart.png');

  // A SQL cell reads a database, read-only.
  await shell().evaluate(async () => {
    const db = window.mobius.databases!;
    await db.create('shop');
    await db.query('shop', 'CREATE TABLE orders (item TEXT, price REAL)');
    await db.query('shop', "INSERT INTO orders VALUES ('Lamp', 40), ('Desk', 210), ('Lamp', 45)");
  });
  await runTool(shell(), 'SQL cell');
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
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().cells.length).toBe(4);
});

test('with no Python on the computer, the cell says so at once and where to get it, and what it gave last time stays', async () => {
  const before = structuredClone(STARTER) as unknown as Nb;
  before.cells[1]!.outputs = [{ output_type: 'stream', text: ['3 months\n'], name: 'stdout' } as never];
  fs.writeFileSync(file(), JSON.stringify(before, null, 1));
  // The programs of this computer without its Python: folders that hold one are left out, or stood in for by links.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-no-python-'));
  const isPython = (name: string) => /^(python|py)[\d.]*(\.exe|\.bat)?$/i.test(name);
  const folders = (process.env.PATH ?? '').split(path.delimiter).filter((d) => { try { return !fs.readdirSync(d).some(isPython); } catch { return false; } });
  if (process.platform !== 'win32') {
    for (const name of ['sh', 'bash', 'env', 'git', 'ls', 'cat']) for (const d of ['/usr/bin', '/bin']) { if (fs.existsSync(path.join(d, name)) && !fs.existsSync(path.join(bin, name))) fs.symlinkSync(path.join(d, name), path.join(bin, name)); }
  }
  try {
    await start({ PATH: [bin, ...folders].join(path.delimiter), LOCALAPPDATA: bin, ProgramFiles: bin });
    await runTool(shell(), 'Run all');
    const said = cell(2).getByRole('alert');
    await expect(said).toContainText('Python isn\'t on this computer yet', { timeout: 5_000 });
    await expect(said.getByRole('button', { name: 'Get Python' })).toBeVisible();
    await expect(output(2)).toContainText('3 months');
    await expect(cell(3).getByRole('alert')).toHaveCount(0);
    await shot('notebook-no-python.png');
    await said.getByRole('button', { name: 'Try again' }).click();
    await expect(cell(2).getByRole('alert')).toBeVisible();
  } finally { removeTestData(bin); }
});

test('a cell of numbers shows them as sliders: drag one and what uses it runs again, the rest is left alone', async () => {
  const code = (id: string, source: string) => ({ id, cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: lines(source) });
  fs.writeFileSync(file(), JSON.stringify({ ...STARTER, cells: [code('n', 'size = 4   # rows, 1 to 9\nrate = 0.5'), code('load', "print('loaded')"), code('use', "[{'row': str(i), 'n': i * rate} for i in range(size)]")] }, null, 1));
  await start();
  const rows = cell(1).getByRole('slider', { name: 'Rows' });
  await expect(rows).toHaveValue('4');
  // Nothing runs by itself in a notebook that has not been run: only the number is written.
  await rows.focus();
  await shell().keyboard.press('ArrowRight');
  await expect(cell(1).getByRole('textbox', { name: 'Code' })).toHaveValue('size = 5   # rows, 1 to 9\nrate = 0.5');
  await expect(output(3)).toHaveCount(0);

  await shell().getByRole('button', { name: /^Run all/ }).first().click();
  await expect(output(3).getByText('5 rows')).toBeVisible({ timeout: 20_000 });
  await expect(cell(2).getByLabel('Run number')).toHaveText('2');
  await rows.focus();
  for (let i = 0; i < 3; i++) await shell().keyboard.press('ArrowRight');
  await expect(output(3).getByText('8 rows')).toBeVisible();
  await expect(cell(2).getByLabel('Run number')).toHaveText('2');
  await expect.poll(() => saved().cells[0]!.source.join('')).toContain('size = 8 ');
  await shot('notebook-numbers.png');

  // A chart does not make the page scroll on past its end.
  await output(3).getByRole('radio', { name: 'Chart' }).click();
  await expect(output(3).getByRole('figure').first()).toBeVisible();
  expect(await view().locator('.nb').evaluate((e) => e.scrollHeight - Math.max(e.clientHeight, e.querySelector('.nb-cells')!.getBoundingClientRect().height))).toBeLessThan(40);

  // The code folded away, the sliders and what it gives stay.
  await cell(3).hover();
  await cell(3).getByRole('button', { name: 'More for cell 3' }).click();
  await shell().getByRole('menuitem', { name: 'Hide the code' }).click();
  await expect(cell(3).getByRole('textbox', { name: 'Code' })).toHaveCount(0);
  await expect(output(3)).toBeVisible();
  await expect.poll(() => (saved().cells[2]!.metadata as { jupyter?: unknown }).jupyter).toEqual({ source_hidden: true });
  await cell(3).getByRole('button', { name: 'Show the code' }).click();
  await expect(cell(3).getByRole('textbox', { name: 'Code' })).toBeVisible();
});

test('a SQL cell reads a workbook from Sheets: a sheet as a table, a range as a table, worked-out values', async () => {
  await start();
  await shell().evaluate(async () => {
    const s = window.mobius.sheets!;
    await s.createWorkbook('Budget');
    await s.renameSheet('Budget', 'Sheet 1', 'Spending');
    const rows = [['Item', 'Kind', 'Cost'], ['Rent', 'Home', '1200'], ['Food', 'Home', '=300+10.5'], ['Bus', 'Travel', '45']];
    await s.set('Budget', 'Spending', rows.flatMap((r, row) => r.map((text, col) => ({ row, col, text }))), null);
  });
  await runTool(shell(), 'SQL cell');
  await expect(cell(4).getByRole('textbox', { name: 'Code' })).toBeFocused();
  await shell().keyboard.press('End');
  await shell().keyboard.type('sheet:Budget\nSELECT Kind, SUM(Cost) AS total FROM Spending GROUP BY Kind ORDER BY total DESC');
  await shell().keyboard.press('Control+Enter');
  const table = output(4).getByRole('table');
  await expect(table).toContainText('Home');
  // The formula's worked-out value is summed, not its text.
  await expect(table).toContainText('1510.5');
  await expect(table).toContainText('Travel');
  await shot('03-sql-sheet.png');

  // A range is a table of its own; a sheet that is not there is named in the answer.
  await cell(4).getByRole('textbox', { name: 'Code' }).fill('%%sql sheet:Budget\nSELECT Item FROM "Spending!A1:C3" WHERE Cost > 300');
  await cell(4).getByRole('button', { name: 'Run cell 4' }).click();
  await expect(output(4).getByRole('table')).toContainText('Food');
  await expect(output(4).getByRole('table')).not.toContainText('Bus');
  await cell(4).getByRole('textbox', { name: 'Code' }).fill('%%sql sheet:Budget\nSELECT * FROM "Other!A1:B2"');
  await cell(4).getByRole('button', { name: 'Run cell 4' }).click();
  await expect(output(4)).toContainText('no sheet called Other');
  // Nothing changes the workbook.
  await cell(4).getByRole('textbox', { name: 'Code' }).fill('%%sql sheet:Budget\nDELETE FROM Spending');
  await cell(4).getByRole('button', { name: 'Run cell 4' }).click();
  await expect(output(4)).toContainText('SQL:');
  const still = await shell().evaluate(async () => { const r = await window.mobius.sheets!.read('Budget', 'Spending'); return 'values' in r ? r.values.length : 0; });
  expect(still).toBe(4);
});

test('a notebook in JavaScript runs in Node.js and keeps its names between cells', async () => {
  await start();
  await runTool(shell(), 'Write in JavaScript');
  await expect.poll(() => saved().metadata.kernelspec.name).toBe('javascript');
  await cell(2).getByRole('textbox', { name: 'Code' }).fill('const y = 5;\nconsole.log("y is", y)');
  await cell(3).getByRole('textbox', { name: 'Code' }).fill('[1, 2, 3].map((n) => ({ n, times: n * y }))');
  await runTool(shell(), 'Run all');
  await expect(output(2)).toContainText('y is 5', { timeout: 30_000 });
  await expect(output(3).getByRole('table')).toContainText('15');
  await shot('03-javascript.png');
});

test("Jupyter's keys choose, add, turn and delete cells; variables, run times, cell menu and exports", async () => {
  await start();
  // Esc leaves a cell's text for the cell itself; B adds a cell below, M turns it into text, D D deletes it.
  await cell(2).getByRole('textbox', { name: 'Code' }).click();
  await shell().keyboard.press('Escape');
  await expect(cell(2)).toBeFocused();
  await shell().keyboard.press('b');
  await expect(cell(3)).toBeFocused();
  await expect.poll(() => saved().cells.length).toBe(4);
  await shell().keyboard.press('m');
  await expect.poll(() => saved().cells[2]!.cell_type).toBe('markdown');
  await shell().keyboard.press('d');
  await shell().keyboard.press('d');
  await expect.poll(() => saved().cells.length).toBe(3);
  await expect(cell(3)).toBeFocused();
  // K goes up; C copies the cell, V pastes a copy below; Undo takes it away. C did not start a comment.
  await shell().keyboard.press('k');
  await expect(cell(2)).toBeFocused();
  await shell().keyboard.press('c');
  await shell().keyboard.press('v');
  await expect.poll(() => saved().cells.map((c) => c.source.join('')).filter((s) => s.includes("'months'")).length).toBe(2);
  await expect(shell().locator('.comment-layer[data-on]')).toHaveCount(0);
  await shell().getByRole('button', { name: 'Undo' }).first().click();
  await expect.poll(() => saved().cells.length).toBe(3);
  // Enter goes back into the text.
  await cell(2).focus();
  await shell().keyboard.press('Enter');
  await expect(cell(2).getByRole('textbox', { name: 'Code' })).toBeFocused();

  // Variables: empty until a cell runs, then what each name holds; each cell says how long it took.
  await runTool(shell(), 'Variables');
  const vars = view().getByRole('complementary', { name: 'Variables' });
  await expect(vars).toContainText('No variables yet');
  await runTool(shell(), 'Run all');
  await expect(output(3).getByRole('table')).toBeVisible({ timeout: 30_000 });
  const row = vars.getByRole('row').filter({ hasText: /^rows/ });
  await expect(row).toContainText('list');
  await expect(row).toContainText('3');
  await expect(cell(2).locator('.nb-took')).toHaveText(/s$/);
  await shot('04-variables.png');

  // The cell's own menu: Clear output.
  await cell(2).hover();
  await cell(2).getByRole('button', { name: 'More for cell 2' }).click();
  await shot('05-cell-menu.png');
  await shell().getByRole('menuitem', { name: /^Clear output/ }).click();
  await expect(output(2)).toHaveCount(0);
  await expect.poll(() => saved().cells[1]!.outputs?.length).toBe(0);

  // Exports: a script in the percent format and a web page, the notebook unchanged.
  // The file is caught as the page hands it over: in the real shell the shell's own download handler takes it.
  await shell().evaluate(() => {
    const w = window as unknown as { exported?: { name: string; text: string } | null };
    const blobs = new Map<string, Blob>();
    const make = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b: Blob | MediaSource) => { const url = make(b); if (b instanceof Blob) blobs.set(url, b); return url; };
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
      const name = this.download;
      void blobs.get(this.href)?.text().then((text) => { w.exported = { name, text }; });
    };
  });
  const exported = async (item: RegExp) => {
    await shell().evaluate(() => { (window as unknown as { exported?: unknown }).exported = null; });
    await barShare(shell()).click();
    await shell().getByRole('menuitem', { name: item }).click();
    await expect.poll(() => shell().evaluate(() => (window as unknown as { exported?: unknown }).exported)).toBeTruthy();
    return shell().evaluate(() => (window as unknown as { exported: { name: string; text: string } }).exported);
  };
  const py = await exported(/^Export as Python/);
  expect(py.name).toBe('Sales.py');
  expect(py.text).toContain("# %%\nrows = open('sales.csv')");
  const page = await exported(/^Export as web page/);
  expect(page.name).toBe('Sales.html');
  expect(page.text).toContain('<h1>Sales</h1>');
  expect(page.text).toContain('2026-02');
});

test('Contents lists the headings and goes to a part', async () => {
  const nb = structuredClone(STARTER);
  nb.cells.push({ id: 'later', cell_type: 'markdown', metadata: {}, source: lines('## What comes next\nPlans.') });
  fs.writeFileSync(file(), JSON.stringify(nb, null, 1));
  await start();
  await runTool(shell(), 'Contents');
  const contents = view().getByRole('navigation', { name: 'Contents' });
  await expect(contents.getByRole('listitem')).toHaveText(['Sales', 'What comes next']);
  await contents.getByRole('button', { name: 'What comes next' }).click();
  await expect(cell(4)).toBeFocused();
  await shot('20-contents.png');
  await contents.getByRole('button', { name: 'Hide contents' }).click();
  await expect(contents).toBeHidden();
});

test('Find and replace renames a word in every cell at once, goes to a cell, and Undo puts it back', async () => {
  await start();
  await runTool(shell(), 'Find and replace…');
  const dialog = shell().getByRole('dialog', { name: 'Find and replace' });
  await dialog.getByRole('textbox', { name: 'Find', exact: true }).fill('rows');
  await expect(dialog.getByRole('status')).toHaveText('4 matches in 2 cells');
  await expect(dialog.getByRole('list', { name: 'Found in' }).getByRole('button')).toHaveCount(2);
  await dialog.getByRole('textbox', { name: 'Replace with', exact: true }).fill('months');
  await shot('21-find-replace.png');
  await dialog.getByRole('button', { name: 'Replace all' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => saved().cells.map((c) => c.source.join(''))).toEqual([
    '# Sales\nWhat sold, month by month.',
    "months = open('sales.csv').read().split()[1:]\nprint(len(months), 'months')\nsum(int(r.split(',')[1]) for r in months)",
    "[{'month': r.split(',')[0], 'total': int(r.split(',')[1])} for r in months]",
  ]);
  await expect(cell(2)).toContainText('print(len(months)');
  await shell().getByRole('button', { name: 'Undo' }).first().click();
  await expect.poll(() => saved().cells[1]!.source.join('')).toContain('print(len(rows)');
  await expect(cell(2)).toContainText('print(len(rows)');

  // A row in the list goes to that cell.
  await runTool(shell(), 'Find and replace…');
  await dialog.getByRole('textbox', { name: 'Find', exact: true }).fill('total');
  await dialog.getByRole('list', { name: 'Found in' }).getByRole('button').click();
  await expect(cell(3)).toBeFocused();
});

test('notebooks are listed in Code under its files: one opens in place, a file brings Code back, and a new one starts there', async () => {
  await start();
  const side = shell().getByRole('complementary', { name: 'Explorer' });
  await expect(side.getByRole('list', { name: 'Notebooks' }).getByRole('button', { name: 'Sales' })).toHaveAttribute('aria-current', 'page');
  // A project, made from the list while a notebook shows, opens in Code.
  await side.getByRole('button', { name: 'New project' }).click();
  await side.getByRole('textbox', { name: 'Project name' }).fill('household');
  await shell().keyboard.press('Enter');
  await expect(view()).toHaveCount(0);
  await expect(shell().getByRole('region', { name: 'Code', exact: true }).or(shell().locator('.code-editor')).first()).toBeVisible();
  // And back: the list stays, with the notebook in it.
  await side.getByRole('list', { name: 'Notebooks' }).getByRole('button', { name: 'Sales' }).click();
  await expect(view()).toBeVisible();
  await side.getByRole('button', { name: 'New notebook' }).click();
  await expect(side.getByRole('list', { name: 'Notebooks' }).getByRole('listitem')).toHaveCount(2);
  await shot('05-in-code.png');
});
