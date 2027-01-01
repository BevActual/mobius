import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { goTo, launch, openNamed, removeTestData, resizeWindow, runTool, type Launched } from '../harness';

/** What a document says that can be worked out again before it is shared: p values, papers, and numbers that came from
 *  a sheet. doi.org and Crossref are played by a server here. */
const STYLES = path.join(import.meta.dirname, '../../../../crates/mobius-workspace/src/papers/testdata');
const PAPERS = [
  { id: 'armand2008', type: 'article-journal', title: 'Building better batteries', DOI: '10.1038/451652a', issued: { 'date-parts': [[2008]] }, author: [{ family: 'Armand' }] },
  { id: 'gone2011', type: 'article-journal', title: 'A cell that never ages', DOI: '10.1000/gone', issued: { 'date-parts': [[2011]] }, author: [{ family: 'Quill' }] },
];
const DOC = '# Grip test\n\nThe new grips held longer, *t*(22) = 2.41, *p* = .012.\n\nCells age [@armand2008], or not [@gone2011].\n\nThe packs cost\n';

let server: http.Server;
let mobius: Launched | undefined;
let userData: string;
let asked: string[] = [];
const file = (p: string) => path.join(userData, 'workspace', p);
const put = (p: string, text: string) => { fs.mkdirSync(path.dirname(file(p)), { recursive: true }); fs.writeFileSync(file(p), text); };
const read = (p: string) => fs.readFileSync(file(p), 'utf8');

test.beforeEach(async () => {
  asked = [];
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-worked-'));
  put('docs/Lab/Grip test.md', DOC);
  put('papers/library.json', JSON.stringify(PAPERS));
  put('sheets/P2 budget/Costs.csv', 'Item,Qty,Cost\nPacks,10,9000\nPaint,2,40\n');
  server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url ?? '');
    asked.push(url);
    const json = (body: unknown) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.startsWith('/doi/')) { const p = PAPERS.find((x) => url.includes(x.DOI)); if (p) { json(p); return; } }
    if (url.startsWith('/crossref/works')) { json({ message: { items: url.includes('updates:10.1000/gone') ? [{ DOI: '10.1000/notice', 'update-to': [{ DOI: '10.1000/gone', type: 'retraction', source: 'retraction-watch' }] }] : [] } }); return; }
    if (url.startsWith('/csl/')) { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(url.includes('locales-') ? fs.readFileSync(path.join(STYLES, 'words.xml'), 'utf8').replace('en-US', url.split('locales-').pop()!.slice(0, 5)) : fs.readFileSync(path.join(STYLES, 'author-date.csl'), 'utf8')); return; }
    res.writeHead(404); res.end();
  });
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  mobius = await launch('about:blank', { userData, openMobius: false, env: { MOBIUS_PAPERS_URL: origin } });
  await resizeWindow(mobius.app, 1440, 900);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await new Promise((r) => { server.close(r); server.closeAllConnections(); });
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const card = (name: string): Locator => shell().getByRole('dialog', { name });
const page = () => shell().getByRole('textbox', { name: 'Document text' });
const share = async () => { await shell().getByRole('button', { name: 'Share', exact: true }).click(); await shell().getByRole('menuitem', { name: 'Export as Markdown' }).click(); };
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}.png`) }); };

test('a p value is worked out again, and cited papers are looked up when asked', async () => {
  await goTo(shell(), 'Docs');
  await expect(page()).toContainText('p = .012');
  await share();
  const ask = card('Before you share');
  await expect(ask).toContainText('t(22) = 2.41 gives p = .025');
  await expect(ask).toContainText('right only if you expected one side');
  await expect(ask).toContainText('2 papers haven’t been looked up');
  await shot('worked-ask');
  expect(asked.filter((u) => u.includes('/doi/'))).toHaveLength(0);
  await ask.getByRole('button', { name: 'Change to .025' }).click();
  await expect(page()).toContainText('p = .025');
  await ask.getByRole('button', { name: 'Look them up' }).click();
  await expect(ask).toContainText('This paper was withdrawn');
  await expect(ask).toContainText('“A cell that never ages”');
  await shot('worked-looked');
  await ask.getByRole('button', { name: 'Leave it' }).click();
  await ask.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(shell().getByText(/^Saved to Exports/)).toBeVisible();
  // Looked up or left, they are not asked about again.
  await share();
  await expect(shell().getByText(/^Saved to Exports/)).toBeVisible();
  await expect(ask).toBeHidden();
});

test('a number pasted from a sheet keeps up with it, once kept', async () => {
  await openNamed(shell(), 'P2 budget');
  await shell().getByRole('gridcell', { name: 'C2', exact: true }).click();
  await shell().keyboard.press('Control+c');
  await goTo(shell(), 'Docs');
  await page().getByText('The packs cost').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' ');
  await shell().keyboard.press('Control+v');
  await expect(page().locator('.doc-from')).toHaveText(/^9,?000$/);
  expect(await page().innerHTML()).not.toContain('P2 budget');
  await shell().keyboard.type(' in all.');
  await expect.poll(() => read('docs/Lab/Grip test.md')).toMatch(/The packs cost <!-- from: \{"at":"C2","col":"Cost","path":"sheets\/P2 budget\/Costs\.csv","row":"Packs","was":"9000"\} -->9,?000<!-- \/from --> in all\./);
  // The sheet changes: the offer comes by itself, and the document waits.
  await goTo(shell(), 'Sheets');
  await shell().getByRole('gridcell', { name: 'C2', exact: true }).click();
  await shell().keyboard.type('9500');
  await shell().keyboard.press('Enter');
  await goTo(shell(), 'Docs');
  const offer = card('What changed since');
  await expect(offer).toContainText('Costs, row 2');
  await expect(page().locator('.doc-from-to')).toHaveText(/^9,?500$/);
  await shot('worked-moved');
  expect(read('docs/Lab/Grip test.md')).not.toContain('500<');
  await offer.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(offer).toBeHidden();
  await expect(page()).toContainText(/The packs cost 9,?500 in all\./);
  await page().locator('.doc-from').click();
  const where = card('Where this number comes from');
  await expect(where).toContainText('It’s the same there now');
  await shot('worked-where');
  await shell().keyboard.press('Escape');
  // A copy that leaves says nothing of where it came from.
  await share();
  await card('Before you share').getByRole('button', { name: 'Share anyway' }).click();
  await expect(shell().getByText(/^Saved to Exports/)).toBeVisible();
  const out = fs.readdirSync(path.join(userData, 'workspace', 'Exports'), { recursive: true }).map(String).find((f) => f.endsWith('.md'))!;
  expect(read(`Exports/${out}`)).toMatch(/The packs cost 9,?500 in all\./);
  expect(read(`Exports/${out}`)).not.toContain('from:');
  await page().locator('.doc-from').click();
  await where.getByRole('button', { name: 'Make it plain text' }).click();
  await expect(page().locator('.doc-from')).toHaveCount(0);
});

/** A picture as Python's plots come: one color a run. */
const DOTS = { blue: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==', red: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==' };
const pendulum = (g: string, png: string) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } }, cells: [
  { cell_type: 'code', id: 'fit', metadata: {}, execution_count: 1, source: ['fit()'], outputs: [{ output_type: 'stream', name: 'stdout', text: [`${g} m/s2\n`] }, { output_type: 'display_data', metadata: {}, data: { 'image/png': png } }] },
] });

test('a document is shared as a folder others can repeat, tried from the start in an empty one first', async () => {
  const link = (from: unknown, text: string) => `<!-- from: ${JSON.stringify(from)} -->${text}<!-- /from -->`;
  const from = { path: 'notebooks/Lab/Swing.ipynb', cell: 'g', near: 'g =', was: '9.8' };
  const code = (id: string, source: string) => ({ cell_type: 'code', id, metadata: {}, execution_count: 1, source, outputs: [] });
  const book = (last: string) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } }, cells: [code('a', '%%sql sheet:Swings\nSELECT * FROM Times'), code('g', last)] });
  put('notebooks/Lab/Swing.ipynb', book("rows = open('readings.csv').read().split()\nprint('g =', float(rows[1]) * 2)"));
  put('notebooks/Lab/readings.csv', 'half\n4.9\n');
  put('sheets/Swings/Times.csv', 'Length (m),Squared (s²)\n0.2,0.81\n');
  put('docs/Lab/Grip test.md', `# Gravity\n\nIt is ${link(from, '9.8')} m/s².\n`);
  await goTo(shell(), 'Docs');
  await shell().evaluate(() => { window.dispatchEvent(new Event('focus')); });
  await expect(page().locator('.doc-from')).toHaveText('9.8');
  const dialog = shell().getByRole('dialog', { name: 'Share so others can repeat it' });
  const open = async () => { await runTool(shell(), 'Share so others can repeat it…'); await expect(dialog).toContainText('Swing, opens in Jupyter'); };
  await open();
  for (const says of ['Swings, as CSV', 'readings.csv', /Python 3\.\d+, and nothing else/]) await expect(dialog).toContainText(says);
  await shot('repeat-plan');
  await dialog.getByRole('button', { name: 'Try it first' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Run from the start in an empty folder: same number', { timeout: 20_000 });
  await shot('repeat-tried');
  await dialog.getByRole('button', { name: 'Save the folder' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(shell().getByText('Saved to Exports/Gravity.')).toBeVisible({ timeout: 15_000 });
  for (const f of ['Gravity.docx', 'README.md', 'Swing.ipynb', 'readings.csv', 'mobius_tables.py', 'data/Swings/Times.csv']) expect(fs.existsSync(path.join(userData, 'workspace', 'Exports', 'Gravity', f)), f).toBe(true);
  expect(read('Exports/Gravity/README.md')).toContain('Before it was shared, the notebooks were run from the start in an empty folder: same number.');
  // Another answer, and a file that isn't there: each is said, and the folder isn't called good.
  put('notebooks/Lab/readings.csv', 'half\n5.0\n');
  await open();
  await dialog.getByRole('button', { name: 'Try it first' }).click();
  await expect(dialog.getByRole('status')).toContainText('9.8 came out as 10.0', { timeout: 20_000 });
  await shot('repeat-differs');
  put('notebooks/Lab/Swing.ipynb', book("name = 'read' + 'ings.csv'\nprint('g =', open(name).read())"));
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByRole('status')).toContainText('Swing stopped at code cell 2.FileNotFoundError', { timeout: 20_000 });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(fs.readdirSync(path.join(userData, 'workspace', 'Exports'))).toEqual(['Gravity']);
});

test('a number and a figure from a notebook keep up with its next run', async () => {
  const book = 'notebooks/Lab/Pendulum.ipynb';
  put(book, pendulum('g = 9.47 ± 0.23', DOTS.blue));
  await goTo(shell(), 'Notebook');
  await shell().getByRole('button', { name: 'Pendulum', exact: true }).click();
  const out = shell().getByLabel('Output of cell 1', { exact: true });
  // Double-press chooses the number as anyone would.
  await out.locator('pre').evaluate((el) => { const t = el.firstChild!, at = t.textContent!.indexOf('9.47'), r = document.createRange(); r.setStart(t, at); r.setEnd(t, at + 4); const s = window.getSelection()!; s.removeAllRanges(); s.addRange(r); });
  await shell().keyboard.press('Control+c');
  await goTo(shell(), 'Docs');
  await page().getByText('The packs cost').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' ');
  await shell().keyboard.press('Control+v');
  await expect(page().locator('.doc-from')).toHaveText('9.47');
  // Its figure goes into the same document.
  await goTo(shell(), 'Notebook');
  await shell().getByRole('button', { name: 'More for cell 1' }).click();
  await shell().getByRole('menuitem', { name: 'Use the figure in…' }).click();
  await card('Use “Pendulum” in').getByText('Grip test').first().click();
  await expect(page().locator('.doc-picture img')).toHaveCount(1);
  await expect.poll(() => read('docs/Lab/Grip test.md')).toMatch(/<!-- picture: from notebooks\/Lab\/Pendulum\.ipynb fit 0 \w+ -->\n!\[/);
  const before = await page().locator('.doc-picture img').getAttribute('src');
  // It is run again elsewhere, and says something else.
  put(book, pendulum('g = 9.80 ± 0.03', DOTS.red));
  await shell().evaluate(() => { window.dispatchEvent(new Event('focus')); });
  const offer = card('What changed since');
  await expect(offer).toContainText('2 things changed');
  await expect(offer).toContainText('9.80');
  await shot('worked-figure');
  await offer.getByRole('button', { name: 'Keep all' }).click();
  await expect(offer).toBeHidden();
  await expect(page().locator('.doc-from')).toHaveText('9.80');
  await expect(page().locator('.doc-picture img')).not.toHaveAttribute('src', before!);
});
