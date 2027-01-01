import { expect, test, type Locator, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { goToSection, launch, openSettings, startFixture, type Fixture, type Launched, removeTestData } from '../harness';

/**
 * Two copies of Mobius, each with a workspace of its own, kept in step by a real Mobius server (crates/mobius-server)
 * while a person at each edits the same Whiteboard, document and sheet. What each does shows at the other, and nothing
 * either did is lost.
 */

let fixture: Fixture;
let server: ChildProcess | undefined;
let folders: string[] = [];
let copies: Launched[] = [];

test.beforeEach(async () => {
  fixture = await startFixture();
  folders = [];
  copies = [];
});
test.afterEach(async () => {
  for (const c of copies) await c.close();
  server?.kill();
  server = undefined;
  await fixture.close();
  for (const f of folders) removeTestData(f);
});

const folder = (name: string) => { const f = fs.mkdtempSync(path.join(os.tmpdir(), `mobius-${name}-`)); folders.push(f); return f; };

async function startServer(): Promise<string> {
  const port = await new Promise<number>((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => resolve(p)); }); });
  const exe = path.resolve(import.meta.dirname, '../../../../target/debug', process.platform === 'win32' ? 'mobius-server.exe' : 'mobius-server');
  server = spawn(exe, ['--data', folder('server'), '--listen', `127.0.0.1:${port}`, '--open'], { stdio: 'ignore' });
  await expect.poll(() => new Promise<boolean>((resolve) => { const s = net.connect(port, '127.0.0.1', () => { s.end(); resolve(true); }); s.on('error', () => resolve(false)); })).toBe(true);
  return `http://127.0.0.1:${port}`;
}

/** A copy of Mobius whose workspace holds `files` before it starts. */
async function copy(name: string, files: Record<string, string> = {}): Promise<{ page: Page; read: (p: string) => string; write: (p: string, text: string) => void; saved: (p: string) => number }> {
  const userData = folder(name);
  for (const [p, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(userData, 'workspace', p)), { recursive: true });
    fs.writeFileSync(path.join(userData, 'workspace', p), text);
  }
  const mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', openMobius: false });
  copies.push(mobius);
  const write = (p: string, text: string) => { fs.mkdirSync(path.dirname(path.join(userData, 'workspace', p)), { recursive: true }); fs.writeFileSync(path.join(userData, 'workspace', p), text); };
  return { page: mobius.shell, write, saved: (p) => fs.statSync(path.join(userData, 'workspace', p)).mtimeMs, read: (p) => { try { return fs.readFileSync(path.join(userData, 'workspace', p), 'utf8'); } catch { return ''; } } };
}

/** Ann's copy with these files and Ben's, which has nothing yet, joined through one server. */
async function two(files: Record<string, string>) {
  const address = await startServer();
  const [ann, ben] = [await copy('ann', files), await copy('ben')];
  const key = await ann.page.evaluate(async (at) => { const r = await window.mobius.serverSync!.setUp(at, null, null); return 'recoveryKey' in r ? r.recoveryKey : null; }, address);
  expect(key).toBeTruthy();
  const joined = await ben.page.evaluate(async ([at, k]) => window.mobius.serverSync!.setUp(at!, null, k!), [address, key!]);
  expect(joined).toMatchObject({ ok: true });
  for (const p of Object.keys(files)) await expect.poll(() => ben.read(p)).not.toBe('');
  return { ann, ben };
}

async function openApp(page: Page, app: string): Promise<void> {
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
  await page.keyboard.press('Enter');
}

test('two people on one Whiteboard: both new notes stay, one note reworded by both keeps both people’s words', async () => {
  const at = 'boards/Offsite/Ideas.json';
  const { ann, ben } = await two({ [at]: JSON.stringify({ version: 1, items: [{ id: 's1', type: 'sticky', x: 0, y: 0, w: 180, h: 180, color: 'yellow', text: 'Book the hall' }] }) });
  const board = (page: Page): Locator => page.getByRole('application', { name: 'Whiteboard' });
  for (const { page } of [ann, ben]) {
    await openApp(page, 'Whiteboard');
    await page.getByRole('button', { name: 'Ideas', exact: true }).click();
    await expect(board(page).getByLabel('Sticky: Book the hall')).toBeVisible();
  }
  const add = async (page: Page, text: string) => {
    const box = (await board(page).boundingBox())!;
    await page.mouse.dblclick(box.x + box.width - 120, box.y + box.height - 120);
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
  };
  // At the same moment: neither has the other's when they add theirs.
  await Promise.all([add(ann.page, 'From Ann'), add(ben.page, 'From Ben')]);
  for (const { page, read } of [ann, ben]) {
    await expect(board(page).getByLabel('Sticky: From Ann')).toBeVisible();
    await expect(board(page).getByLabel('Sticky: From Ben')).toBeVisible();
    await expect.poll(() => { const ids = (JSON.parse(read(at)) as { items: { id: string }[] }).items.map((i) => i.id); return [ids.length, new Set(ids).size]; }).toEqual([3, 3]);
  }
  const reword = async (page: Page, key: string, words: string) => {
    await board(page).getByLabel('Sticky: Book the hall').dblclick();
    await page.keyboard.press(key);
    await page.keyboard.type(words);
    await page.keyboard.press('Escape');
  };
  await Promise.all([reword(ann.page, 'Control+Home', 'Please: '), reword(ben.page, 'Control+End', ' by Friday')]);
  for (const { page } of [ann, ben]) await expect(board(page).getByLabel('Sticky: Please: Book the hall by Friday')).toBeVisible();
});

test('two people typing in one document: each sees the other’s words come in, the caret stays, and nothing is asked', async () => {
  const at = 'docs/Work/Plan.md';
  const { ann, ben } = await two({ [at]: '# Plan\n\nFirst part.\n\nLast part.\n' });
  const text = (page: Page): Locator => page.locator('.doc-editor').getByRole('textbox', { name: 'Document text' });
  for (const { page } of [ann, ben]) {
    await openApp(page, 'Docs');
    await page.getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: 'Plan', exact: true }).click();
    await expect(text(page)).toContainText('Last part.');
  }
  await text(ann.page).getByText('First part.').click();
  await ann.page.keyboard.press('End');
  await text(ben.page).getByText('Last part.').click();
  await ben.page.keyboard.press('End');
  const words = (who: string) => Array.from({ length: 24 }, (_, i) => ` ${who}${i}`).join('');
  // Long enough that several changes from the other come in between keys.
  await Promise.all([ann.page.keyboard.type(words('ann'), { delay: 60 }), ben.page.keyboard.type(words('ben'), { delay: 60 })]);
  const both = `# Plan\n\nFirst part.${words('ann')}\n\nLast part.${words('ben')}\n`;
  for (const { page, read } of [ann, ben]) {
    await expect.poll(() => read(at), { timeout: 15_000 }).toBe(both);
    await expect(text(page)).toContainText(`First part.${words('ann')}`);
    await expect(text(page)).toContainText(`Last part.${words('ben')}`);
    await expect(page.getByRole('alert').filter({ hasText: 'changed somewhere else' })).toHaveCount(0);
  }
  // Undo takes back only what was typed here.
  await ann.page.keyboard.press('Control+z');
  await expect(text(ann.page)).not.toContainText(words('ann'));
  await expect(text(ann.page)).toContainText(`Last part.${words('ben')}`);
});

test('two people filling in one sheet: every cell either typed is there at both', async () => {
  const at = 'sheets/Budget/Costs.csv';
  const { ann, ben } = await two({ [at]: 'Item,Cost\nHotel,320\nLunch,40\nTotal,=SUM(B2:B3)\n' });
  const cell = (page: Page, name: string): Locator => page.getByRole('grid').getByRole('gridcell', { name, exact: true });
  for (const { page } of [ann, ben]) {
    await openApp(page, 'Sheets');
    await page.getByRole('navigation', { name: 'Workbooks' }).getByRole('button', { name: /^Budget/ }).click();
    await expect(cell(page, 'B4')).toHaveText('360');
  }
  const type = async (page: Page, name: string, value: string) => { await cell(page, name).click(); await page.keyboard.type(value); await page.keyboard.press('Enter'); };
  await Promise.all([type(ann.page, 'B2', '400'), type(ben.page, 'B3', '50')]);
  await Promise.all([type(ann.page, 'C1', 'Paid'), type(ben.page, 'D1', 'Who')]);
  for (const { page, read } of [ann, ben]) {
    await expect(cell(page, 'B4')).toHaveText('450');
    await expect(cell(page, 'C1')).toHaveText('Paid');
    await expect(cell(page, 'D1')).toHaveText('Who');
    await expect.poll(() => read(at)).toContain('Hotel,400');
  }
  await expect.poll(() => ann.read(at) === ben.read(at)).toBe(true);
});

test('one switch and a code keep two computers in step, with no server and no address', async () => {
  test.setTimeout(180_000);
  const at = 'docs/Work/Plan.md';
  const [studio, laptop] = [await copy('studio', { [at]: 'First.\n' }), await copy('laptop', { 'docs/Mine.md': 'Only here.\n' })];
  const settings = async (page: Page): Promise<Locator> => {
    await openSettings(page);
    await goToSection(page, 'Sync and backup');
    const r = page.getByRole('region', { name: 'Settings' });
    await expect(r.getByRole('switch', { name: 'Keep my computers in step' })).not.toBeChecked();
    return r;
  };
  const here = await settings(studio.page);
  // Near its edge, as well as on its name: all of the switch turns it on.
  await here.getByRole('switch', { name: 'Keep my computers in step' }).click({ position: { x: 4, y: 4 } });
  await expect(here.locator('[data-home-state="upToDate"]')).toHaveText('Up to date');
  // A server and the switch are two ways to do one thing: asking for the other says so.
  await here.getByRole('button', { name: 'Set up…' }).click();
  await expect(here.getByText('Turn off “Keep my computers in step” first.')).toBeVisible();
  await here.getByRole('button', { name: 'Show a code…' }).click();
  const sheet = studio.page.getByRole('dialog', { name: 'Add a computer' });
  await expect(sheet.getByLabel('Code', { exact: true }).locator('code')).toHaveCount(4);
  const code = (await sheet.getByLabel('Code', { exact: true }).locator('code').allTextContents()).join('-');
  expect(code).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);

  const there = await settings(laptop.page);
  await there.getByRole('button', { name: 'Join with a code…' }).click();
  const join = laptop.page.getByRole('dialog', { name: 'Join with a code' });
  await expect(join.getByRole('button', { name: 'Join' })).toBeDisabled();
  await join.getByRole('textbox', { name: 'Code' }).fill(code.toLowerCase().replaceAll('-', ' '));
  await expect(join.getByRole('status')).toContainText('on this network.', { timeout: 20_000 });
  await join.getByRole('button', { name: 'Join' }).click();
  await expect(join).toBeHidden({ timeout: 30_000 });
  // The sheet with the code closes by itself, and the other computer is on the list.
  await expect(sheet).toBeHidden();
  await expect(here.getByText('Connected', { exact: true })).toBeVisible();
  await expect.poll(() => laptop.read(at)).toBe('First.\n');
  await expect.poll(() => studio.read('docs/Mine.md')).toBe('Only here.\n');
  // Then both come to rest: the dates each keeps beside its files don't go back and forth for ever.
  const beside = () => [studio, laptop].map((c) => c.saved('docs/.created.json'));
  await studio.page.waitForTimeout(2500);
  const rested = beside();
  await studio.page.waitForTimeout(2500);
  expect(beside(), 'nothing is written while nothing changes').toEqual(rested);

  await here.getByRole('button', { name: /^Remove / }).click();
  await here.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(there.locator('[data-home-state="removed"]')).toContainText('took this computer off its list.', { timeout: 30_000 });
  await there.getByRole('button', { name: 'Leave…' }).click();
  await there.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(there.getByRole('switch', { name: 'Keep my computers in step' })).not.toBeChecked();
  expect(laptop.read(at), 'its files stay').toBe('First.\n');
});
