import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openNamed, launch, otherWindows, resizeWindow, startFixture, type Fixture, type Launched, removeTestData, toDesk } from '../harness';
import { says, startModel, type ModelFixture } from '../model-fixture';

// What is open (docs/design/work-tabs.md): each thing keeps its place and its undo history, and is found on the Desk's Open.
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-work-'));
  const w = path.join(userData, 'workspace');
  fs.mkdirSync(path.join(w, 'docs', 'Work'), { recursive: true });
  fs.writeFileSync(path.join(w, 'docs', 'Work', 'Offsite plan.md'), '# Offsite plan\n\nThree days in Lisbon, eight people.\n\n## Travel\n\nFlights on the Monday, back on the Thursday.\n');
  fs.writeFileSync(path.join(w, 'docs', 'Work', 'Budget notes.md'), '# Budget notes\n\nRooms, travel and one dinner out.\n');
  fs.mkdirSync(path.join(w, 'notes', 'Home'), { recursive: true });
  fs.writeFileSync(path.join(w, 'notes', 'Home', 'Garden.md'), '# Garden\n\nPlant the tulips before the frost.\n');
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
async function go(words: string): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(words);
  await shell().keyboard.press('Enter');
}
/** The things open, on the Desk's Open: Open is chosen, and stays so. */
async function open(): Promise<Locator> {
  await toDesk(shell());
  await shell().getByRole('radio', { name: 'Open', exact: true }).click();
  return shell().getByRole('list', { name: /^Open in / });
}
/** The window put in a space, or back on the Desk, from its name. */
async function into(name: string): Promise<void> {
  await toDesk(shell());
  await shell().getByRole('button', { name: /^Space: / }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText(name, { exact: true }).click();
  await expect(shell().getByRole('button', { name: `Space: ${name}` })).toBeVisible();
}
/** A space made as the app would (there is no Projects app): its id, once it is saved. */
async function makeSpace(name: string): Promise<string> {
  await shell().evaluate((n) => window.mobius.projects!.create(n), name);
  const saved = () => { try { return (JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8')) as { id: string; name: string }[]).find((p) => p.name === name)?.id ?? ''; } catch { return ''; } };
  await expect.poll(saved).not.toBe('');
  return saved();
}
async function start(): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model!.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await resizeWindow(mobius.app, 1440, 900);
}
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `work-tabs-${name}.png`) });
};

test('a document keeps its undo history while another is open in its app, in Docs and in Notes', async () => {
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Home', 'Journal.md'), '# Journal\n\nA day written up.\n');
  model = await startModel([]);
  await start();
  await openNamed(shell(), 'Budget notes');
  const text = shell().getByRole('textbox', { name: 'Document text' });
  await expect(text).toContainText('Rooms, travel and one dinner out.');
  await text.getByText('Rooms, travel and one dinner out.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Typed here.');
  await expect(text).toContainText('Typed here.');
  // Another document in Docs itself, from the launcher (a tab of its own), then back by the first one's tab.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Offsite plan');
  await shell().getByRole('option', { name: /^Offsite plan/ }).first().click();
  await expect(text).toContainText('Three days in Lisbon');
  await openNamed(shell(), 'Budget notes');
  await expect(text).toContainText('Typed here.');
  // Ctrl+Z still takes back what was typed before the other document was opened.
  await text.focus();
  await shell().keyboard.press('Control+z');
  await expect(text).not.toContainText('Typed here.');
  await expect(text).toContainText('Rooms, travel and one dinner out.');

  // The same in Notes.
  await openNamed(shell(), 'Garden');
  const note = shell().locator('.note-scroll .ProseMirror');
  await expect(note).toBeVisible();
  await note.click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' Water the roses.');
  await expect(note).toContainText('Water the roses.');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Journal');
  await shell().getByRole('option', { name: /^Journal/ }).first().click();
  await expect(note).toContainText('A day written up');
  await openNamed(shell(), 'Garden');
  await expect(note).toContainText('Water the roses.');
  await note.focus();
  await shell().keyboard.press('Control+z');
  await expect(note).not.toContainText('Water the roses.');
});

test('a document keeps its undo history while another app is shown, in Docs and in Notes', async () => {
  // The v0.1.30 try on the PC (16 December 2026): typed in a document, Sheets or Home shown, back by its tab, and
  // Ctrl+Z did nothing, as leaving the app took its editor (and the history in it) away.
  fs.mkdirSync(path.join(userData, 'workspace', 'sheets', 'Ledger'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'sheets', 'Ledger', 'Sheet 1.csv'), 'Item,Amount\nRent,1200\n');
  model = await startModel([]);
  await start();
  await openNamed(shell(), 'Budget notes');
  const text = shell().getByRole('textbox', { name: 'Document text' });
  await expect(text).toContainText('Rooms, travel and one dinner out.');
  await text.getByText('Rooms, travel and one dinner out.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Typed here.');
  await expect(text).toContainText('Typed here.');
  await openNamed(shell(), 'Ledger');
  await expect(shell().getByRole('grid').first()).toContainText('Rent');
  await openNamed(shell(), 'Budget notes');
  await expect(text).toContainText('Typed here.');
  await text.focus();
  await shell().keyboard.press('Control+z');
  await expect(text).not.toContainText('Typed here.');
  await expect(text).toContainText('Rooms, travel and one dinner out.');
  // Redo too: the history came back whole.
  await shell().keyboard.press('Control+Shift+z');
  await expect(text).toContainText('Typed here.');

  // The same in Notes, by way of Home.
  await openNamed(shell(), 'Garden');
  const note = shell().locator('.note-scroll .ProseMirror');
  await expect(note).toBeVisible();
  await note.click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' Water the roses.');
  await expect(note).toContainText('Water the roses.');
  await toDesk(shell());
  await openNamed(shell(), 'Garden');
  await expect(note).toContainText('Water the roses.');
  await note.focus();
  await shell().keyboard.press('Control+z');
  await expect(note).not.toContainText('Water the roses.');
});

test('a note changed somewhere else while another thing shows keeps its undo history: Ctrl+Z takes back only what was typed here', async () => {
  const garden = path.join(userData, 'workspace', 'notes', 'Home', 'Garden.md');
  model = await startModel([]);
  await start();
  await openNamed(shell(), 'Garden');
  const note = shell().locator('.note-scroll .ProseMirror');
  await expect(note).toContainText('Plant the tulips');
  await note.click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' Water the roses.');
  await expect.poll(() => fs.readFileSync(garden, 'utf8')).toContain('Water the roses.');
  await toDesk(shell());
  // Meanwhile another window (or Mobius) adds a line at the top.
  await shell().evaluate(() => (window as unknown as { mobius: { notes: { save: (p: string, t: string, b: null) => Promise<unknown> } } }).mobius.notes
    .save('Home/Garden.md', '# Garden\n\nMulch the beds.\n\nPlant the tulips before the frost. Water the roses.\n', null));
  await openNamed(shell(), 'Garden');
  await expect(note).toContainText('Mulch the beds.');
  await note.focus();
  await shell().keyboard.press('Control+z');
  await expect(note).not.toContainText('Water the roses.');
  await expect(note).toContainText('Mulch the beds.');
  await expect.poll(() => fs.readFileSync(garden, 'utf8')).not.toContain('Water the roses.');
  expect(fs.readFileSync(garden, 'utf8')).toContain('Mulch the beds.');
});

test('a sheet and a deck keep their undo history while something else is shown', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'sheets', 'Ledger'), { recursive: true });
  const sheet = path.join(userData, 'workspace', 'sheets', 'Ledger', 'Sheet 1.csv');
  fs.writeFileSync(sheet, 'Item,Amount\nRent,1200\nFood,300\n');
  fs.mkdirSync(path.join(userData, 'workspace', 'slides', 'Presentations'), { recursive: true });
  const deck = path.join(userData, 'workspace', 'slides', 'Presentations', 'Offsite kickoff.md');
  const DECK = '### Offsite 2027\n# Lisbon, together\n\n---\n\n### Why\n## Plan next year in one place\n- Three days, eight people\n';
  fs.writeFileSync(deck, DECK);
  model = await startModel([]);
  await start();

  // A cell changed in Sheets, then Notes shown, then the sheet again: Ctrl+Z still takes the change back.
  await openNamed(shell(), 'Ledger');
  const grid = shell().getByRole('grid').first();
  await expect(grid).toContainText('Rent');
  await grid.getByRole('gridcell', { name: 'B2', exact: true }).click();
  await shell().keyboard.type('1250');
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.readFileSync(sheet, 'utf8')).toContain('Rent,1250');
  await openNamed(shell(), 'Garden');
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await openNamed(shell(), 'Ledger');
  await expect(grid).toContainText('1,250');
  await grid.getByRole('gridcell', { name: 'A3', exact: true }).click();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => fs.readFileSync(sheet, 'utf8')).toContain('Rent,1200');

  // The same in Slides: a slide duplicated, Garden shown, the deck again, and Ctrl+Z takes the copy back.
  await openNamed(shell(), 'Offsite kickoff');
  const nav = shell().getByRole('navigation', { name: 'Slides' });
  await expect(nav.getByRole('button', { name: /^Slide \d/ })).toHaveCount(2);
  await nav.getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  await shell().keyboard.press('Control+d');
  await expect(nav.getByRole('button', { name: /^Slide \d/ })).toHaveCount(3);
  await openNamed(shell(), 'Garden');
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await openNamed(shell(), 'Offsite kickoff');
  await expect(nav.getByRole('button', { name: /^Slide \d/ })).toHaveCount(3);
  await nav.getByRole('button', { name: /^Slide 3: Plan next year/ }).click();
  await shell().keyboard.press('Control+z');
  await expect(nav.getByRole('button', { name: /^Slide \d/ })).toHaveCount(2);
  await expect.poll(() => fs.readFileSync(deck, 'utf8')).toBe(DECK);
});

test('a board keeps its undo history while something else is shown, and over a change made to it meanwhile', async () => {
  const folder = path.join(userData, 'workspace', 'boards', 'Offsite');
  fs.mkdirSync(folder, { recursive: true });
  const sticky = (id: string, text: string, x: number) => ({ id, type: 'sticky', x, y: 0, w: 180, h: 180, color: 'yellow', text });
  const ideas = path.join(folder, 'Ideas.json');
  const venues = path.join(folder, 'Venues.json');
  fs.writeFileSync(ideas, JSON.stringify({ version: 1, items: [sticky('s1', 'Walkable', 0), sticky('s2', 'Under $6k', 220)] }));
  fs.writeFileSync(venues, JSON.stringify({ version: 1, items: [sticky('v1', 'Casa Amora', 0), sticky('v2', 'Quinta', 220)] }));
  const ids = (file: string) => (JSON.parse(fs.readFileSync(file, 'utf8')) as { items: { id: string }[] }).items.map((i) => i.id);
  const board = () => shell().getByRole('application', { name: 'Whiteboard' });
  model = await startModel([]);
  await start();

  // A sticky deleted on Ideas, then Venues and a note shown, then Ideas again: Ctrl+Z still brings it back.
  await go('Whiteboard');
  await openNamed(shell(), 'Ideas');
  await board().getByLabel('Sticky: Under $6k').click();
  await shell().keyboard.press('Delete');
  await expect.poll(() => ids(ideas)).toEqual(['s1']);
  await openNamed(shell(), 'Venues');
  await expect(board().getByLabel('Sticky: Quinta')).toBeVisible();
  await openNamed(shell(), 'Garden');
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await openNamed(shell(), 'Ideas');
  await board().getByLabel('Sticky: Walkable').click();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => ids(ideas)).toEqual(['s1', 's2']);

  // On Venues a sticky deleted, and while Ideas shows, Venues is written by something else (another window, Mobius):
  // opened again, Ctrl+Z takes back only the delete made here, and the other change stays.
  await openNamed(shell(), 'Venues');
  await board().getByLabel('Sticky: Quinta').click();
  await shell().keyboard.press('Delete');
  await expect.poll(() => ids(venues)).toEqual(['v1']);
  await openNamed(shell(), 'Ideas');
  await expect(board().getByLabel('Sticky: Walkable')).toBeVisible();
  fs.writeFileSync(venues, JSON.stringify({ version: 1, items: [sticky('v1', 'Casa Amora', 0), sticky('v3', 'Palácio', 440)] }));
  await openNamed(shell(), 'Venues');
  await expect(board().getByLabel('Sticky: Palácio')).toBeVisible();
  await board().getByLabel('Sticky: Casa Amora').click();
  await shell().keyboard.press('Control+z');
  await expect(board().getByLabel('Sticky: Quinta')).toBeVisible();
  await expect(board().getByLabel('Sticky: Palácio')).toBeVisible();
  await expect.poll(() => ids(venues).sort()).toEqual(['v1', 'v2', 'v3']);
});

test('an open thing keeps your place: back in a document, it is where you left it', async () => {
  const long = '# Handbook\n\n' + Array.from({ length: 80 }, (_, i) => `Paragraph ${i + 1} of the handbook, long enough to fill a line or two of the page so that the page scrolls.`).join('\n\n') + '\n';
  fs.writeFileSync(path.join(userData, 'workspace', 'docs', 'Work', 'Handbook.md'), long);
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Home', 'Journal.md'), '# Journal\n\n' + Array.from({ length: 80 }, (_, i) => `Entry ${i + 1}: a day written up in a line or two, long enough to wrap in the page.`).join('\n\n') + '\n');
  fs.mkdirSync(path.join(userData, 'workspace', 'sheets', 'Ledger'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'sheets', 'Ledger', 'Sheet 1.csv'), 'Item,Amount\n' + Array.from({ length: 150 }, (_, i) => `Row ${i + 1},${i * 3}`).join('\n') + '\n');
  model = await startModel([]);
  await start();
  await openNamed(shell(), 'Handbook');
  const page = shell().locator('.doc-scroll');
  await expect(page).toContainText('Paragraph 80');
  // Down the page, with a word chosen there.
  await shell().getByText('Paragraph 40 of the handbook').dblclick();
  await page.evaluate((el) => el.scrollTo({ top: 900 }));
  await expect.poll(() => page.evaluate((el) => el.scrollTop)).toBe(900);
  const chosen = await shell().evaluate(() => window.getSelection()?.toString());
  expect(chosen).toBeTruthy();
  // Away to another tab, and to another document in Docs itself, then back by the tab.
  await openNamed(shell(), 'Garden');
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Budget notes');
  await shell().getByRole('option', { name: /^Budget notes/ }).first().click();
  await expect(shell().locator('.ProseMirror').first()).toContainText('Rooms, travel and one dinner out.');
  await openNamed(shell(), 'Handbook');
  await expect(page).toContainText('Paragraph 80');
  await expect.poll(() => page.evaluate((el) => el.scrollTop)).toBe(900);
  expect(await shell().evaluate(() => window.getSelection()?.toString())).toBe(chosen);

  // The same in Notes, whose own name opens all its notes: the note is come back to by its name.
  await openNamed(shell(), 'Journal');
  const note = shell().locator('.note-scroll');
  await expect(note).toContainText('Entry 80');
  await note.evaluate((el) => el.scrollTo({ top: 700 }));
  await expect.poll(() => note.evaluate((el) => el.scrollTop)).toBe(700);
  await go('Docs');
  await expect.poll(() => page.evaluate((el) => el.scrollTop)).toBe(900);
  await openNamed(shell(), 'Journal');
  await expect(note).toContainText('Entry 80');
  await expect.poll(() => note.evaluate((el) => el.scrollTop)).toBe(700);

  // And in Sheets: the cell chosen and how far down the sheet was.
  await openNamed(shell(), 'Ledger');
  const grid = shell().getByRole('grid').first();
  await expect(grid).toHaveAttribute('aria-rowcount', '171'); // a long sheet draws only the rows in view
  await expect(grid).toContainText('Row 1');
  await grid.evaluate((el) => el.scrollTo({ top: 1200 }));
  await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBe(1200);
  await grid.getByRole('gridcell', { name: 'A61', exact: true }).click();
  const top = await grid.evaluate((el) => el.scrollTop);
  await openNamed(shell(), 'Journal');
  await expect(note).toContainText('Entry 80');
  await go('Sheets');
  await expect(grid).toContainText('Row 60');
  await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBe(top);
  await expect(grid.getByRole('gridcell', { name: 'A61', exact: true })).toHaveAttribute('aria-selected', 'true');
});

test('a document a space holds stays held when it moves to another folder, or its folder is renamed', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'docs', 'Trips'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'docs', 'Trips', 'Ideas.md'), '# Ideas\n\nA tram ride.\n');
  model = await startModel([]);
  await start();
  const id = await makeSpace('Lisbon offsite');
  await shell().evaluate((space) => window.mobius.projects!.addItem!(space, 'docs', JSON.stringify({ app: 'docs', path: 'Work/Offsite plan.md', title: 'Offsite plan' }), 'Offsite plan'), id);
  const held = () => { try { return ((JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8')) as { id: string; items?: { ref: string; label: string }[] }[]).find((p) => p.id === id)?.items ?? []).map((i) => `${(JSON.parse(i.ref) as { path: string }).path} ${i.label}`); } catch { return []; } };
  await expect.poll(held).toEqual(['Work/Offsite plan.md Offsite plan']);
  await go('Docs');
  const side = () => shell().getByRole('complementary', { name: 'Documents' }).or(shell().getByRole('region', { name: 'Documents' })).first();
  await side().getByRole('button', { name: 'Offsite plan', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Offsite plan' }).getByRole('menuitem', { name: 'Move to Trips' }).click();
  await expect.poll(held).toEqual(['Trips/Offsite plan.md Offsite plan']);
  await side().getByRole('button', { name: 'Folder options for Trips' }).click();
  await shell().getByRole('menu', { name: 'Trips' }).getByRole('menuitem', { name: 'Rename', exact: true }).click();
  await side().getByRole('textbox', { name: 'New name for Trips' }).fill('Lisbon');
  await side().getByRole('button', { name: 'Rename', exact: true }).click();
  await expect.poll(held).toEqual(['Lisbon/Offsite plan.md Offsite plan']);
});

test('a document taken out opens alone in a window of its own, and stays on the Desk, marked, until that window closes', { tag: '@shell', annotation: { type: 'needs the shell', description: 'a second window is the shell’s' } }, async () => {
  model = await startModel([]);
  await start();
  await openNamed(shell(), 'Offsite plan');
  await shell().getByRole('button', { name: /^File: / }).click();
  await shell().getByRole('menuitem', { name: 'Open in new window' }).click();
  // The window is another page of the same interface, with the document and nothing else.
  const others = () => otherWindows(mobius!.app);
  await expect.poll(async () => (await others()).length, { timeout: 20_000 }).toBe(1);
  const win = (await others())[0]!;
  await expect(win.getByRole('textbox', { name: 'Document text' })).toContainText('Three days in Lisbon, eight people.', { timeout: 20_000 });
  const here = await open();
  await expect(here.getByRole('button', { name: 'Offsite plan, in Docs, in its own window', exact: true })).toBeVisible();
  // What is typed there is kept when the window is closed at once, and the document is back here.
  await win.getByRole('textbox', { name: 'Document text' }).click();
  await win.keyboard.press('Control+End');
  await win.keyboard.type(' Bring a coat.');
  await win.getByRole('group', { name: 'Window controls' }).getByRole('button', { name: 'Close' }).click();
  await expect.poll(async () => (await others()).length, { timeout: 10_000 }).toBe(0);
  await here.getByRole('button', { name: 'Offsite plan, in Docs', exact: true }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Bring a coat.');
});

/** A pretend shell for work windows: what the page asks of it is noted, and the test sends what it would say. */
const pretendWindows = () => {
  const noted: { call: string; with: unknown }[] = [];
  const heard: Record<string, (value: unknown) => void> = {};
  const note = (call: string) => async (value?: unknown) => { noted.push({ call, with: value }); return call === 'open' ? { id: `work-${noted.filter((n) => n.call === 'open').length}` } : undefined; };
  const on = (what: string) => (listener: (value: unknown) => void) => { heard[what] = listener; return () => undefined; };
  const windows = { open: note('open'), list: async () => [], back: note('back'), send: note('send'), shows: note('shows'), front: note('front'), close: note('close'), leave: note('leave'), onBack: on('back'), onShows: on('shows'), onClosed: on('closed'), onClosing: on('closing') };
  let real: Record<string, unknown> | undefined;
  Object.defineProperty(window, 'mobius', { configurable: true, get: () => real, set: (value: Record<string, unknown>) => { real = { ...value, windows }; } });
  Object.assign(window, { __noted: noted, __heard: heard });
};
const asked = (call: string) => shell().evaluate((name) => (window as unknown as { __noted: { call: string; with: unknown }[] }).__noted.filter((n) => n.call === name).map((n) => n.with), call);
const said = (what: string, value: unknown) => shell().evaluate(([name, v]) => (window as unknown as { __heard: Record<string, (value: unknown) => void> }).__heard[name as string]!(v), [what, value] as const);

test('a document in its own window: its card brings the window forward, follows its name, and has it back when it closes', async () => {
  model = await startModel([]);
  await start();
  await shell().addInitScript(pretendWindows);
  await shell().reload();
  await shell().waitForSelector('html[data-keys-ready]', { state: 'attached', timeout: 20_000 });
  await openNamed(shell(), 'Offsite plan');
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Three days in Lisbon');
  // From the menu at the top left.
  await shell().getByRole('button', { name: /^File: / }).click();
  await shell().getByRole('menuitem', { name: 'Open in new window' }).click();
  await expect.poll(() => asked('open')).toEqual([expect.objectContaining({ app: 'docs', label: 'Offsite plan', alone: true })]);
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toHaveCount(0);
  const here = await open();
  const away = here.getByRole('button', { name: 'Offsite plan, in Docs, in its own window', exact: true });
  await expect(away).toBeVisible();
  await expect(here).toContainText('Own window');
  await shot('away');
  // Its card, and its name in Ctrl+K, bring that window forward; it is not opened here as well.
  await away.click();
  await expect.poll(async () => (await asked('front')).length).toBe(1);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Offsite plan');
  await shell().getByRole('option', { name: /^Offsite plan/ }).first().click();
  await expect.poll(async () => (await asked('front')).length).toBeGreaterThan(1);
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toHaveCount(0);
  expect(await asked('open')).toHaveLength(1);
  // Renamed there, it is renamed here.
  await said('shows', { id: 'work-1', app: 'docs', ref: JSON.stringify({ app: 'docs', path: 'Work/Offsite plan.md', title: 'Offsite in May' }), label: 'Offsite in May' });
  await open();
  await expect(here.getByRole('button', { name: 'Offsite in May, in Docs, in its own window', exact: true })).toBeVisible();
  // Its window closed: the document is this window's again.
  await said('closed', { id: 'work-1' });
  await expect(here).not.toContainText('Own window');
  await here.getByRole('button', { name: /^Offsite.*, in Docs$/ }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Three days in Lisbon');
});

test('a window that holds one document has no left side and no open work, and other apps open in the main window', async () => {
  model = await startModel([]);
  await start();
  await go('Notes');
  await expect(shell().getByRole('button', { name: /^Garden/ }).first()).toBeVisible();
  await shell().addInitScript(pretendWindows);
  await shell().addInitScript((open) => { (window as unknown as { __MOBIUS_WORK_WINDOW__: unknown }).__MOBIUS_WORK_WINDOW__ = { id: 'work-1', open }; }, { app: 'docs', ref: JSON.stringify({ app: 'docs', path: 'Work/Offsite plan.md', title: 'Offsite plan' }), label: 'Offsite plan', alone: true });
  await resizeWindow(mobius!.app, 900, 780);
  await shell().reload();
  const page = shell().getByRole('textbox', { name: 'Document text' });
  await expect(page).toContainText('Three days in Lisbon', { timeout: 15_000 });
  await expect(shell().getByRole('button', { name: /^Back to / })).toHaveCount(0);
  await expect(shell().locator('.ui-dock[data-dock="left"]')).toHaveCount(0);
  await expect.poll(async () => (await asked('shows')).at(-1)).toMatchObject({ app: 'docs', label: 'Offsite plan' });
  await shot('alone');
  // Another app, or another document, is the main window's to open.
  await go('Notes');
  await expect.poll(() => asked('send')).toEqual([expect.objectContaining({ app: 'notes' })]);
  await expect(page).toBeVisible();
  // Closing: what was typed is written before it goes.
  await page.click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' Bring a coat.');
  await said('closing', null);
  await expect.poll(async () => (await asked('leave')).length).toBe(1);
  expect(fs.readFileSync(path.join(userData, 'workspace', 'docs', 'Work', 'Offsite plan.md'), 'utf8')).toContain('Bring a coat.');
  // Back to the main window from the menu under its name.
  await shell().getByRole('button', { name: /^File: / }).click();
  await shell().getByRole('menuitem', { name: 'Move to main window' }).click();
  await expect.poll(() => asked('back')).toEqual([expect.objectContaining({ app: 'docs', label: 'Offsite plan' })]);
});

test('Code keeps each project open as a thing of its own, named after it', async () => {
  for (const name of ['offsite-planner', 'garden-log']) {
    fs.mkdirSync(path.join(userData, 'workspace', 'code', name, 'src'), { recursive: true });
    fs.writeFileSync(path.join(userData, 'workspace', 'code', name, 'src', 'index.js'), `// ${name}\n`);
  }
  model = await startModel([]);
  await start();
  await go('Code');
  // Code opens on a project of its own choosing; the others are under the name at the top. The first one chosen takes
  // that tab, the next gets its own.
  await expect(shell().getByRole('tree', { name: 'Files in garden-log' })).toBeVisible();
  const choose = async (name: string) => {
    await shell().getByRole('button', { name: /^File: / }).click();
    await shell().getByRole('menuitemcheckbox', { name, exact: true }).click();
    await expect(shell().getByRole('tree', { name: `Files in ${name}` })).toBeVisible();
  };
  await choose('offsite-planner');
  await choose('garden-log');
  // Both are open on the Desk; choosing one goes back to it.
  await toDesk(shell());
  await shell().getByRole('radio', { name: 'Open', exact: true }).click();
  await expect(shell().getByRole('button', { name: 'garden-log, in Code', exact: true })).toBeVisible();
  await shell().getByRole('button', { name: 'offsite-planner, in Code', exact: true }).click();
  await expect(shell().getByRole('tree', { name: 'Files in offsite-planner' })).toBeVisible();
});


test('Ctrl+Tab goes along what is open, Ctrl+W closes it, Ctrl+Shift+T opens it again, and all of it is there next time', async () => {
  model = await startModel([]);
  await start();
  for (const name of ['Offsite plan', 'Garden', 'Budget notes']) await openNamed(shell(), name);
  const title = (name: string) => expect(shell().getByRole('heading', { name, level: 1 }).first()).toBeAttached();
  await title('Budget notes');
  await shell().keyboard.press('Control+Shift+Tab');
  await title('Garden');
  await shell().keyboard.press('Control+Tab');
  await title('Budget notes');
  await shell().keyboard.press('Control+w');
  await expect(shell().getByRole('heading', { name: 'Budget notes', level: 1 })).toHaveCount(0);
  await shell().keyboard.press('Control+Shift+T');
  await title('Budget notes');
  let here = await open();
  for (const name of ['Offsite plan, in Docs', 'Garden, in Notes', 'Budget notes, in Docs']) await expect(here.getByRole('button', { name, exact: true })).toBeVisible();
  // Pinned, it stands first, also after Mobius is opened again.
  await here.getByRole('button', { name: 'More for Garden, in Notes' }).click();
  await shell().getByRole('menuitem', { name: 'Pin first' }).click();
  await expect(here.getByRole('listitem').first()).toContainText('Garden');
  await shell().reload();
  here = await open();
  await expect(here.getByRole('listitem').first()).toContainText('Garden', { timeout: 15_000 });
  await expect(here.getByRole('button', { name: 'Offsite plan, in Docs', exact: true })).toBeVisible();
});

test('a thread begun beside a document of a space is that space’s, under its rules, and one begun beside a note from outside is not', async () => {
  model = await startModel([says(['It reads well.']), says(['Plant them this week.'])]);
  await start();
  const id = await makeSpace('Lisbon offsite');
  await shell().evaluate((space) => window.mobius.projects!.setRule(space, 'docs', 'act'), id);
  const kept = () => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0] as { rules: unknown; threads: string[] };
  await expect.poll(() => kept().rules).toEqual({ docs: 'act' });
  await shell().evaluate((space) => window.mobius.projects!.addItem!(space, 'docs', JSON.stringify({ app: 'docs', path: 'Work/Offsite plan.md', title: 'Offsite plan' }), 'Offsite plan'), id);
  const box = shell().getByRole('textbox', { name: 'Message Mobius' });
  const beside = async () => { if (!(await box.isVisible())) await shell().keyboard.press('Control+Shift+M'); await expect(box).toBeVisible(); };
  // In the space, the box says where the thread will be kept, and Permission shows the space's rule for Docs.
  await into('Lisbon offsite');
  await openNamed(shell(), 'Offsite plan');
  await beside();
  await expect(box).toHaveAttribute('placeholder', /, in Lisbon offsite$/);
  await expect(shell().getByRole('button', { name: /^Permission: .* · from Lisbon offsite$/ })).toHaveAttribute('data-auto', 'true');
  await shot('space-thread-beside');
  await box.fill('Does the plan read well?');
  await box.press('Enter');
  await expect(shell().getByText('It reads well.')).toBeVisible();
  await expect.poll(() => kept().threads.length).toBe(1);
  // Back on the Desk, a new one beside a note is nobody's.
  await into('Desk');
  await openNamed(shell(), 'Garden');
  await beside();
  await shell().getByRole('button', { name: /all threads$/i }).click();
  await shell().getByRole('menu', { name: 'Threads' }).getByRole('menuitem', { name: 'New thread' }).click();
  await expect(box).not.toHaveAttribute('placeholder', /Lisbon offsite/);
  await expect(shell().getByRole('button', { name: /^Permission: .*Lisbon offsite/ })).toHaveCount(0);
  await box.fill('When should the tulips go in?');
  await box.press('Enter');
  await expect(shell().getByText('Plant them this week.')).toBeVisible();
  expect(kept().threads).toHaveLength(1);
});

test('the Browser keeps a space of tabs for the window’s space, and is in its own again on the Desk', async () => {
  model = await startModel([]);
  await start();
  await makeSpace('Lisbon offsite');
  const browserSpace = () => shell().evaluate(() => {
    const s = JSON.parse(localStorage.getItem('mobius.browser.spaces') ?? '{}') as { spaces?: { id: string; name: string; project?: string }[]; current?: string };
    const now = s.spaces?.find((sp) => sp.id === s.current);
    return { names: (s.spaces ?? []).map((sp) => sp.name), current: now?.name ?? '', linked: Boolean(now?.project) };
  });
  await into('Lisbon offsite');
  await expect.poll(browserSpace).toEqual({ names: ['Personal', 'Lisbon offsite'], current: 'Lisbon offsite', linked: true });
  await into('Desk');
  await expect.poll(browserSpace).toEqual({ names: ['Personal', 'Lisbon offsite'], current: 'Personal', linked: false });
});

test('an address typed on the Desk opens the page, not a thread', { tag: '@shell', annotation: { type: 'needs the shell', description: 'a page in a tab' } }, async () => {
  model = await startModel([]);
  await start();
  await shell().keyboard.press('Control+t');
  const field = shell().getByRole('region', { name: 'The Desk' }).getByRole('combobox', { name: 'Find apps, pages and commands' });
  await field.fill(fixture.origin.replace('http://', ''));
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('region', { name: 'The Desk' })).toHaveCount(0);
  await expect.poll(() => shell().evaluate(() => window.mobius.browser.getState().then((b) => b.tabs.map((t) => t.url)))).toContainEqual(expect.stringContaining(fixture.origin));
  expect(model.requests).toHaveLength(0);
});
