import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
let server: http.Server;
let asked: URLSearchParams[];

/** Papers as OpenAlex gives them, made up: each side's words, and how many hold them. */
const GROUPS: [string, string, number][] = [['string', 'small angle', 41], ['string', 'large amplitude', 9], ['string', 'rotation', 2], ['rod', 'small angle', 33], ['rod', 'large amplitude', 14], ['rod', 'rotation', 6], ['damping', 'small angle', 18], ['damping', 'large amplitude', 5]];
const text = (a: string, b: string) => `We study a pendulum with a ${a} at ${b}`;
const WORKS = GROUPS.flatMap(([a, b, n], g) => Array.from({ length: n }, (_, i) => ({
  id: `https://openalex.org/W${g}${i}`, doi: `https://doi.org/10.1000/${g}.${i}`, display_name: `Pendulum ${g + 1}.${i + 1}: ${a}, ${b}`, publication_year: 1990 + (i % 35), is_retracted: false,
  abstract_inverted_index: Object.fromEntries(text(a, b).split(' ').map((w, k) => [w, [k]]).reverse()),
})));
const FULL = { id: 'https://openalex.org/W999', doi: 'https://doi.org/10.1000/full', display_name: 'Notes on a clock', publication_year: 2011, is_retracted: false, abstract_inverted_index: null };

test.beforeEach(async () => {
  asked = [];
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-studied-'));
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/openalex/works') { res.writeHead(404); res.end(); return; }
    asked.push(url.searchParams);
    const each = Number(url.searchParams.get('per_page')), page = Number(url.searchParams.get('page')), wide = url.searchParams.has('search');
    const all = wide ? [FULL] : WORKS;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ meta: { count: all.length, per_page: each }, results: all.slice((page - 1) * each, page * each) }));
  });
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  await new Promise((r) => { server.close(r); server.closeAllConnections(); });
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `studied-${name}.png`) }); } };
async function start(replies: Parameters<typeof startModel>[0]) {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_PAPERS_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('New research');
  await shell().keyboard.press('Enter');
  const page = shell().getByRole('region', { name: 'Research' });
  await page.getByRole('radio', { name: 'What has been studied' }).click();
  return page;
}
const reports = () => path.join(userData, 'workspace', 'research', 'Research');
const report = () => { const f = fs.existsSync(reports()) ? fs.readdirSync(reports()).find((n) => n.endsWith('.md')) : undefined; return f ? fs.readFileSync(path.join(reports(), f), 'utf8') : ''; };
const ROWS = 'On a string: string, cord\nOn a stiff rod: rod\nWith air resistance: drag, damping';
const COLS = 'Small swings: small angle\nLarge swings: large amplitude\nFull circles: rotation, inverted';

test('papers are sorted by their own words, an empty box can be looked for in full texts, and it all stays in the report', async () => {
  const page = await start([]);
  await page.getByRole('textbox', { name: 'What the papers are about' }).fill('pendulum');
  await page.getByRole('textbox', { name: 'Down the side' }).fill('On a string: string, cord');
  await page.getByRole('textbox', { name: 'Across the top' }).fill(COLS);
  await page.getByRole('button', { name: 'Look them up' }).click();
  await expect(page.getByRole('alert')).toHaveText('Give at least two lines down the side.');
  expect(asked).toHaveLength(0);
  await page.getByRole('textbox', { name: 'Down the side' }).fill(ROWS);
  await shot('form');
  await page.getByRole('button', { name: 'Look them up' }).click();

  await expect(page.getByText('128 papers on OpenAlex, sorted by the words in their titles and abstracts.')).toBeVisible();
  expect(asked[0]!.get('search.title_and_abstract')).toBe('pendulum');
  for (const [name, n] of [['On a string, Small swings', '41 papers'], ['On a stiff rod, Full circles', '6 papers'], ['With air resistance, Large swings', '5 papers']]) await expect(page.getByRole('button', { name: `${name}: ${n}` })).toBeVisible();
  // It opens on what it is for.
  const cell = page.getByRole('region', { name: 'The papers here' });
  await expect(page.getByRole('button', { name: 'With air resistance, Full circles: none found' })).toHaveAttribute('aria-pressed', 'true');
  await expect(cell.getByRole('heading', { name: 'The nearest 3 papers' })).toBeVisible();
  await shot('grid');
  const before = asked.length;
  await cell.getByRole('button', { name: 'Search wider' }).click();
  await expect(cell.getByText('1 paper mentions both in the full text.')).toBeVisible();
  await expect(cell.getByRole('link', { name: 'Notes on a clock' })).toBeVisible();
  expect(asked).toHaveLength(before + 1);
  expect(asked.at(-1)!.get('search')).toBe('pendulum AND (drag OR damping) AND (rotation OR inverted)');
  await expect.poll(report).toContain('- With air resistance × Full circles: 1');
  expect(report()).toContain('| With air resistance | 18 | 5 | None found |');
  await shot('wider');
  await page.getByRole('button', { name: 'On a string, Full circles: 2 papers' }).click();
  await expect(cell.getByRole('link')).toHaveCount(2);

  // The words can be changed, and the report is looked up again.
  await shell().getByRole('button', { name: 'Change the words' }).click();
  await page.getByRole('textbox', { name: 'Across the top' }).fill('Small swings: small angle\nLarge swings: large amplitude');
  await page.getByRole('button', { name: 'Look them up' }).click();
  await expect(page.getByRole('button', { name: /Full circles/ })).toHaveCount(0);
  await expect.poll(report).toContain('| With air resistance | 18 | 5 |\n');
  expect(fs.readdirSync(reports()).filter((n) => n.endsWith('.md'))).toHaveLength(1);
});

test('Mobius chooses the words, and nothing is looked up until the person says so', async () => {
  const side = (t: string) => t.split('\n').map((l) => `- ${l}`).join('\n');
  const file = 'research/Research/What has been studied pendulums.md';
  const page = await start([
    callsTool('files-write', { path: file, content: `# What has been studied: pendulums\n\n## Words looked for\n\nAbout: pendulum\n\n**Down the side**\n\n${side(ROWS)}\n\n**Across the top**\n\n${side(COLS)}\n` }),
    says(['Sorted by what it hangs on and how far it swings.']),
  ]);
  await page.getByRole('textbox', { name: 'What the papers are about' }).fill('pendulums');
  await page.getByRole('button', { name: 'Let Mobius choose the words' }).click();
  // It is Mobius's own writing, so it asks as it does for any report.
  await shell().getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect.poll(() => (fs.existsSync(reports()) ? fs.readdirSync(reports()) : [])).toContain(path.basename(file));
  await expect(page.getByText('Not looked up yet. Change any words first.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('textbox', { name: 'Down the side' })).toHaveValue(ROWS);
  expect(asked).toHaveLength(0);
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('chosen');
  await page.getByRole('button', { name: 'Look them up' }).click();
  await expect(page.getByRole('button', { name: 'With air resistance, Full circles: none found' })).toBeVisible();
  await shot('dark');
});
