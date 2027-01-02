import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goTo, launch, openNamed, resizeWindow, startFixture, type Fixture, type Launched, removeTestData, toDesk } from '../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../model-fixture';

// What is open follows its file when the file gets another name or folder while it is open: what is typed next goes to
// the file where it is now, and the old one is not made again. Each app, renamed by Mobius or by the person in Files.
let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-renamed-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAEAgMAAADUn3btAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAJUExURX+z5m+PTv///yURNH0AAAABYktHRAJmC3xkAAAAB3RJTUUH6gsICzIQNf0gTgAAABBJREFUCNdjYGBgYAhlCAUAAVwAq6n8OZAAAAAASUVORK5CYII=', 'base64');
const shell = () => mobius!.shell;
const at = (...parts: string[]) => path.join(userData, 'workspace', ...parts);
const has = (file: string) => (fs.existsSync(at(file)) ? fs.readFileSync(at(file), 'utf8') : '');
const put = (file: string, words: string | Buffer) => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), words); };
const rename = async (from: string, name: string) => expect(await shell().evaluate(([p, n]) => window.mobius.files!.rename!(p!, n!), [from, name])).toMatchObject({ ok: true });
/** Longer than anything here waits before it saves. */
const settled = () => shell().waitForTimeout(1500);

/** Mobius with an app open, or with the thing called `named` open in it. */
async function start(app: string, replies: ModelReply[] = [], named?: string): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  if (named) return openNamed(shell(), named);
  await goTo(shell(), app);
}

test('a note renamed by Mobius keeps what is typed in it before and after, with its caret and its undo', async () => {
  put('notes/Work/Trip.md', '# Trip\n\nPack\n');
  await start('Notes', [
    callsTool('files-rename', { folder: 'notes/Work', files: ['Trip.md'], name: 'Holiday' }),
    says(['Renamed it.']),
  ], 'Trip');
  const page = shell().locator('.ProseMirror[contenteditable="true"]').first();
  await expect(page).toContainText('Pack');
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Call it Holiday');
  await composer.press('Enter');
  const ask = shell().getByRole('group', { name: /^Approval needed: files\./ });
  await expect(ask).toBeVisible();
  await page.getByText('Pack').click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' boots');
  await ask.getByRole('button', { name: 'Allow once' }).click();
  await expect.poll(() => fs.existsSync(at('notes/Work/Holiday.md'))).toBe(true);
  await page.getByText('Pack boots').click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' and maps');
  await expect.poll(() => has('notes/Work/Holiday.md')).toContain('Pack boots and maps');
  await settled();
  expect(fs.readdirSync(at('notes/Work')).filter((f) => f.endsWith('.md'))).toEqual(['Holiday.md']);
  await expect(shell().getByRole('button', { name: 'Keep mine' })).toHaveCount(0);
  // The same page goes on: its folder renamed too, while a word is on its way, the caret where it was, undo as before.
  await shell().keyboard.type(' today');
  await rename('notes/Work', 'Home');
  await shell().keyboard.type(' too');
  await expect.poll(() => has('notes/Home/Holiday.md')).toContain('Pack boots and maps today too');
  await settled();
  expect(fs.existsSync(at('notes/Work'))).toBe(false);
  for (let i = 0; i < 12 && has('notes/Home/Holiday.md').includes('maps'); i++) { await shell().keyboard.press('Control+z'); await shell().waitForTimeout(700); }
  expect(has('notes/Home/Holiday.md')).not.toContain('maps');
  // Moved out of Notes, it is closed there and stays where it was put.
  await shell().evaluate(() => window.mobius.files!.newFolder!('', 'Papers'));
  await shell().evaluate(() => window.mobius.files!.move!('notes/Home/Holiday.md', 'Papers'));
  await settled();
  expect(fs.existsSync(at('Papers/Holiday.md'))).toBe(true);
  expect(has('notes/Home/Holiday.md')).toBe('');
});

test('a document and a board renamed while a change is on its way keep it, and the board its undo', async () => {
  put('docs/Work/Plan.md', '# Plan\n\nFirst\n');
  put('boards/Work/Ideas.json', JSON.stringify({ version: 1, items: [{ id: 'a', type: 'sticky', x: 0, y: 0, w: 160, h: 160, color: 'yellow', text: 'Walkable' }] }));
  await start('Docs');
  const page = shell().locator('.doc-editor').getByRole('textbox', { name: 'Document text' });
  await expect(page).toContainText('First');
  await page.getByText('First').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' one');
  await rename('docs/Work/Plan.md', 'Scheme.md');
  await shell().keyboard.type(' two');
  await expect.poll(() => has('docs/Work/Scheme.md')).toContain('First one two');
  await settled();
  expect(fs.existsSync(at('docs/Work/Plan.md'))).toBe(false);

  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Whiteboard');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: /^Ideas/ }).first().click();
  const sticky = shell().getByRole('application', { name: 'Whiteboard' }).getByLabel('Sticky: Walkable');
  await sticky.click();
  await shell().keyboard.press('Delete');
  await rename('boards/Work/Ideas.json', 'Thoughts.json');
  await expect.poll(() => JSON.parse(has('boards/Work/Thoughts.json')).items.length).toBe(0);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => JSON.parse(has('boards/Work/Thoughts.json')).items.length).toBe(1);
  await settled();
  expect(fs.existsSync(at('boards/Work/Ideas.json'))).toBe(false);
});

for (let n = 0; n < 24; n++) test(`diag ${n} a file in a project`, async () => {
  put('sheets/Costs/Year.csv', 'Rent,900\n');
  put('code/Site/index.html', '<p>one</p>\n');
  await start('Sheets', [], 'Costs');
  const cell = (name: string) => shell().getByRole('grid').getByRole('gridcell', { name, exact: true });
  await cell('B1').click();
  await rename('sheets/Costs', 'Budget');
  await shell().keyboard.type('950');
  await shell().keyboard.press('Enter');
  await expect.poll(() => has('sheets/Budget/Year.csv')).toBe('Rent,950\n');
  await rename('sheets/Budget/Year.csv', '2027.csv');
  await cell('A3').click();
  await shell().keyboard.type('Fo');
  await rename('sheets/Budget/2027.csv', '2028.csv');
  await shell().keyboard.type('od');
  await shell().keyboard.press('Enter');
  await expect.poll(() => has('sheets/Budget/2028.csv')).toBe('Rent,950\n\nFood\n');
  await settled();
  expect([fs.existsSync(at('sheets/Costs')), fs.readdirSync(at('sheets/Budget')).filter((f) => f.endsWith('.csv'))]).toEqual([false, ['2028.csv']]);
  await expect(shell().getByRole('tablist', { name: 'Sheets' }).getByRole('tab')).toHaveText(['2028']);

  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Code');
  await shell().keyboard.press('Enter');
  await shell().getByRole('treeitem', { name: 'index.html' }).click();
  const words = (name: string) => shell().getByRole('textbox', { name: `Contents of ${name}` });
  await words('index.html').focus();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type('two\n');
  await rename('code/Site/index.html', 'home.html');
  await expect(words('home.html')).toHaveValue('<p>one</p>\ntwo\n');
  await words('home.html').focus();
  await shell().keyboard.press('Control+s');
  await expect.poll(() => has('code/Site/home.html')).toBe('<p>one</p>\ntwo\n');
  await rename('code/Site', 'Shop');
  await words('home.html').focus();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type('three\n');
  await shell().keyboard.press('Control+s');
  await shell().waitForTimeout(2000);
  const box = words('home.html');
  console.log('[mobius] DIAG', JSON.stringify({ disk: has('code/Shop/home.html'), box: await box.inputValue().catch(() => 'none'), focus: await shell().evaluate(() => { const e = document.activeElement as HTMLElement | null; return `${e?.tagName} ${e?.getAttribute('aria-label')} ${e?.className}`; }), page: (await shell().locator('main').first().innerText().catch(() => 'none')).slice(0, 900) }));
  await expect.poll(() => has('code/Shop/home.html')).toBe('<p>one</p>\ntwo\nthree\n');
  await settled();
  expect([fs.existsSync(at('code/Site')), fs.existsSync(at('code/Shop/index.html'))]).toEqual([false, false]);
});

test('a database, a painting and a photo go on under their new names', async () => {
  put('photos/Lisbon/coast.png', PNG);
  await start('Database');
  await shell().getByRole('complementary', { name: 'Tables' }).locator('input[type="file"]').setInputFiles({ name: 'hotels.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,Rooms\nCasa Amora,9\nLX Hotel,40\n') });
  const grid = shell().getByRole('region', { name: 'Database' }).getByLabel('Rows', { exact: true });
  await expect(grid.getByRole('row')).toHaveCount(3);
  await rename('databases/Data.sqlite', 'Stays.sqlite');
  await expect(shell().getByRole('list', { name: 'Tables in Stays' })).toContainText('hotels');
  const rooms = grid.getByRole('row', { name: /Casa Amora/ }).getByRole('gridcell').nth(1);
  await rooms.dblclick();
  const value = grid.getByRole('textbox', { name: 'Cell value' });
  await value.fill('12');
  await value.press('Enter');
  await expect(rooms).toHaveText('12');
  expect(await shell().evaluate(() => window.mobius.databases!.query('Stays', 'SELECT Rooms FROM hotels ORDER BY Rooms'))).toMatchObject({ ok: true, rows: [[12], [40]] });
  expect(fs.existsSync(at('databases/Data.sqlite'))).toBe(false);

  const go = async (app: string) => { await shell().keyboard.press('Control+k'); await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app); await shell().keyboard.press('Enter'); };
  await go('Paint');
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Boats');
  await sheet.getByRole('button', { name: 'Create' }).click();
  await expect.poll(() => fs.existsSync(at('canvas/Boats.ora'))).toBe(true);
  await settled();
  const first = fs.readFileSync(at('canvas/Boats.ora'));
  const box = (await shell().getByRole('img', { name: /^Boats, / }).boundingBox())!;
  await shell().mouse.move(box.x + box.width / 3, box.y + box.height / 2);
  await shell().mouse.down();
  for (let i = 1; i <= 10; i++) await shell().mouse.move(box.x + box.width / 3 + i * 10, box.y + box.height / 2);
  await shell().mouse.up();
  await rename('canvas/Boats.ora', 'Ships.ora');
  await expect(shell().getByRole('img', { name: /^Ships, / })).toBeVisible();
  await expect.poll(() => fs.readFileSync(at('canvas/Ships.ora')).equals(first), { timeout: 10_000 }).toBe(false);
  await settled();
  expect(fs.readdirSync(at('canvas')).filter((f) => f.endsWith('.ora'))).toEqual(['Ships.ora']);

  await go('Photo');
  await expect(shell().getByRole('img', { name: 'The photo with edits' })).toBeVisible();
  await shell().getByRole('complementary', { name: 'Inspector' }).getByRole('radio', { name: 'Adjust', exact: true }).click();
  const panel = shell().getByRole('region', { name: 'Adjustments' });
  await panel.getByRole('slider', { name: 'Warmth' }).fill('30');
  await rename('photos/Lisbon/coast.png', 'shore.png');
  const warmth = () => { const words = has('photos/Lisbon/shore.png.edits.json'); return words && JSON.parse(words).adjustments[0]?.warmth; };
  await expect.poll(warmth).toBe(30);
  await panel.getByRole('slider', { name: 'Warmth' }).fill('45');
  await expect.poll(warmth).toBe(45);
});

test('Mobius moves an open document and an open workbook with its own tool, and typing goes on in them', async () => {
  put('docs/Work/Plan.md', '# Plan\n\nFirst\n');
  put('sheets/Costs/Year.csv', 'Rent,900\n');
  await start('Docs', [
    callsTool('files-move', { folder: 'docs', moves: [{ from: 'Work/Plan.md', to: 'Home/Scheme.md' }] }),
    says(['Moved the document.']),
    callsTool('files-move', { folder: 'sheets', moves: [{ from: 'Costs', to: 'Budget' }] }),
    says(['Moved the workbook.']),
  ], 'Plan');
  const allow = async (words: string) => {
    const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
    await composer.fill(words);
    await composer.press('Enter');
    const ask = shell().getByRole('group', { name: /^Approval needed: files\./ });
    await expect(ask).toBeVisible();
    return () => ask.getByRole('button', { name: 'Allow once' }).click();
  };
  const page = shell().locator('.doc-editor').getByRole('textbox', { name: 'Document text' });
  await expect(page).toContainText('First');
  const moveDoc = await allow('Move the plan');
  await page.getByText('First').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' one');
  await moveDoc();
  await expect.poll(() => fs.existsSync(at('docs/Home/Scheme.md'))).toBe(true);
  await page.getByText('First one').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' two');
  await expect.poll(() => has('docs/Home/Scheme.md')).toContain('First one two');
  await expect(shell().getByRole('log', { name: 'Conversation' })).toContainText('Moved the document.');
  await settled();
  expect(has('docs/Work/Plan.md')).toBe('');

  await openNamed(shell(), 'Costs');
  const cell = (name: string) => shell().getByRole('grid').getByRole('gridcell', { name, exact: true });
  await expect(cell('B1')).toBeVisible();
  const moveBook = await allow('Move the workbook');
  await moveBook();
  await expect.poll(() => fs.existsSync(at('sheets/Budget/Year.csv'))).toBe(true);
  await cell('B1').click();
  await shell().keyboard.type('950');
  await shell().keyboard.press('Enter');
  await expect.poll(() => has('sheets/Budget/Year.csv')).toBe('Rent,950\n');
  await expect(shell().getByRole('log', { name: 'Conversation' })).toContainText('Moved the workbook.');
  await cell('A2').click();
  await shell().keyboard.type('Food');
  await shell().keyboard.press('Enter');
  await expect.poll(() => has('sheets/Budget/Year.csv')).toContain('Food');
  await settled();
  expect(fs.existsSync(at('sheets/Costs'))).toBe(false);
});

test('a photo that is not open keeps its edits and its stars when it is renamed in Files, which lists the photo alone', async () => {
  put('photos/Lisbon/coast.png', PNG);
  put('photos/Lisbon/coast.png.edits.json', JSON.stringify({ version: 1, rating: 4, adjustments: [{ id: 'a1', name: 'Warm', warmth: 40 }] }));
  await start('Files');
  await rename('photos/Lisbon/coast.png', 'shore.png');
  expect(JSON.parse(has('photos/Lisbon/shore.png.edits.json'))).toMatchObject({ rating: 4, adjustments: [{ warmth: 40 }] });
  expect(fs.readdirSync(at('photos/Lisbon')).filter((f) => !f.startsWith('.')).sort()).toEqual(['shore.png', 'shore.png.edits.json']);
  expect(await shell().evaluate(() => window.mobius.files!.list('photos/Lisbon'))).toMatchObject({ entries: [{ name: 'shore.png', edited: true }] });
});

test('Discard of a rename gives a page written on since its old name back, with the newer words, and typing goes on in it', async () => {
  put('notes/Work/Trip.md', '# Trip\n\nPack\n');
  await start('Notes', [callsTool('files-rename', { folder: 'notes/Work', files: ['Trip.md'], name: 'Holiday' }), says(['Renamed it.'])], 'Trip');
  const page = shell().locator('.ProseMirror[contenteditable="true"]').first();
  await expect(page).toContainText('Pack');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('Call it Holiday');
  await shell().keyboard.press('Enter');
  await shell().getByRole('group', { name: /^Approval needed: files\./ }).getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByText('Renamed it.').first()).toBeVisible();
  await page.getByText('Pack').click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' boots');
  await expect.poll(() => has('notes/Work/Holiday.md')).toContain('Pack boots');
  await shell().getByRole('button', { name: /^Discard/ }).first().click();
  await expect.poll(() => fs.readdirSync(at('notes/Work')).filter((f) => f.endsWith('.md'))).toEqual(['Trip.md']);
  expect(has('notes/Work/Trip.md')).toContain('Pack boots');
  await page.getByText('Pack boots').click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' and maps');
  await expect.poll(() => has('notes/Work/Trip.md')).toContain('Pack boots and maps');
  await settled();
  expect(fs.readdirSync(at('notes/Work')).filter((f) => f.endsWith('.md'))).toEqual(['Trip.md']);
});

test('a photo open in Photo is still open there after Files renamed it', async () => {
  put('photos/Lisbon/coast.png', PNG);
  await start('Photo', [], 'coast.png');
  const photo = shell().getByRole('img', { name: 'The photo with edits' });
  const go = async (app: string) => { await shell().keyboard.press('Control+k'); await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app); await shell().keyboard.press('Enter'); };
  await expect(photo).toBeVisible();
  await go('Files');
  await expect(photo).toBeHidden();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Photo', exact: true }).or(page.getByRole('row', { name: 'Photos', exact: true })).first().dblclick();
  await page.getByRole('row', { name: 'Lisbon', exact: true }).dblclick();
  const row = page.getByRole('row', { name: 'coast.png', exact: true });
  await row.click();
  await row.press('F2');
  const naming = page.getByRole('textbox', { name: 'New name for coast.png' });
  await naming.fill('shore.png');
  await naming.press('Enter');
  await expect.poll(() => fs.existsSync(at('photos/Lisbon/shore.png'))).toBe(true);
  await settled();
  await go('Photo');
  await settled();
  await expect(photo).toBeVisible();
});

test('a step whose page can not have its old name back says why, in its row', async () => {
  put('notes/Work/Trip.md', '# Trip\n\nPack\n');
  await start('Notes', [
    callsTool('files-rename', { folder: 'notes/Work', files: ['Trip.md'], name: 'Holiday' }),
    says(['Renamed it.']),
  ], 'Trip');
  await expect(shell().locator('.ProseMirror[contenteditable="true"]').first()).toContainText('Pack');
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Call it Holiday');
  await composer.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await expect(log).toContainText('Renamed it.');
  await expect.poll(() => has('notes/Work/Holiday.md')).toContain('Pack');
  put('notes/Work/Trip.md', '# Trip\n\nAnother one\n');
  await settled();
  await log.getByRole('button', { name: /^Undo: / }).first().click({ force: true });
  await expect(log.getByRole('alert')).toHaveText('“Holiday” keeps its new name, because something else is called “Trip” now.');
  expect(has('notes/Work/Holiday.md')).toContain('Pack');
  expect(has('notes/Work/Trip.md')).toContain('Another one');
});

test('a photo found by its name stays open when Files, in the same place, renames it, and it is open under the new name', async () => {
  for (const name of ['aaa.png', 'Zq open e.png', 'zed.png']) put(`photos/Made-up trip/${name}`, PNG);
  put('photos/Porto/river.png', PNG);
  await start('Mail');
  const keys = shell().keyboard;
  const go = async (words: string, row: RegExp) => {
    await keys.press('Control+k');
    await keys.type(words);
    await expect(shell().getByRole('option', { name: row }).first()).toHaveAttribute('aria-selected', 'true');
    await keys.press('Enter');
  };
  const photo = shell().getByRole('img', { name: 'The photo with edits' });
  await go('Zq open', /^Zq open e\.png/);
  await expect(photo).toBeVisible();
  await expect(shell().getByRole('button', { name: 'File: Zq open e.png' })).toBeVisible();
  await go('Files', /^Files/);
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Photo', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Made-up trip', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Zq open e.png', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: /^Rename/ }).click();
  await expect(page.getByRole('textbox', { name: 'New name for Zq open e.png' })).toBeFocused();
  await keys.press('Control+a');
  await keys.type('Zq new f.png');
  await keys.press('Enter');
  await expect.poll(() => fs.existsSync(at('photos/Made-up trip/Zq new f.png'))).toBe(true);
  // On the Desk it is open under its new name, and opens from there.
  await toDesk(shell());
  await shell().getByRole('radio', { name: 'Open', exact: true }).click();
  await shell().getByRole('button', { name: 'Zq new f.png, in Photo', exact: true }).click();
  await expect(photo).toBeVisible();
  await settled();
  await expect(photo).toBeVisible();
  await expect(shell().getByRole('button', { name: 'File: Zq new f.png' })).toBeVisible();
});
