import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTool, launch, otherWindows, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { callsTool, says, startModel, type ModelFixture } from '../model-fixture';

// Work tabs (docs/design/work-tabs.md): on unless turned off in View. A tab for each thing open, in a row of their own
// above the title row.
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
const work = (): Locator => shell().getByRole('tablist', { name: 'Open work' });
const toolbar = (): Locator => shell().getByRole('tablist', { name: 'Toolbar' });
async function go(words: string): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(words);
  await shell().keyboard.press('Enter');
}
async function tabsAt(where: 'Tabs on top' | 'Tabs on the left' | 'No tabs'): Promise<void> {
  // The one-row bar has the open work at the left and nowhere else; along the top and none are the old look's.
  if (await shell().locator('.one-bar').isVisible()) {
    if (where === 'Tabs on the left') { await expect(work()).toBeVisible(); return; }
    await runTool(shell(), 'New look');
  }
  await toolbar().getByRole('tab', { name: 'View', exact: true }).click();
  const button = shell().getByRole('group', { name: 'Work tabs' }).getByRole('button', { name: where, exact: true });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await toolbar().getByRole('tab', { name: 'Home', exact: true }).click();
}
/** On the one-row bar an app's open documents are under its icon: pressed while the app shows, it names them. */
async function openNow(app: string, name: string): Promise<void> {
  await work().getByRole('tab', { name: new RegExp(`^${app}`), selected: true }).click();
  await shell().getByRole('menu', { name: `${app}: open now` }).getByRole('menuitemradio', { name }).click();
}
/** The two-row look, as every app not yet on the one-row bar has it: its View is where tabs along the top are chosen, and at the left the open work is a list of names. */
async function oldLook(): Promise<void> {
  if (await shell().locator('.one-bar').isVisible()) { await runTool(shell(), 'New look'); await expect(toolbar()).toBeVisible(); return; }
  await toolbar().getByRole('tab', { name: 'View', exact: true }).click();
  await shell().getByRole('button', { name: 'New look', exact: true }).click();
  await toolbar().getByRole('tab').first().click();
}
const showTabs = (on: boolean) => tabsAt(on ? 'Tabs on top' : 'No tabs');
/** A space made as the app would (there is no Projects app): its id, once it is saved. */
async function makeSpace(name: string): Promise<string> {
  await shell().evaluate((n) => window.mobius.projects!.create(n), name);
  const saved = () => { try { return (JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8')) as { id: string; name: string }[]).find((p) => p.name === name)?.id ?? ''; } catch { return ''; } };
  await expect.poll(saved).not.toBe('');
  return saved();
}
/** `tucked`: Docs, Notes and Sheets as a new person has them, their own list tucked away while something is open; the
 * other tests pick documents from those lists, so they start with them shown. */
async function start(tucked = false): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, ...(tucked ? {} : { lists: 'shown' as const }), env: { MOBIUS_AGENT_URL: model!.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await resizeWindow(mobius.app, 1440, 900);
}
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `work-tabs-${name}.png`) });
};

test('work tabs: a tab for each thing open, in a row of their own, chosen, moved and closed like a browser’s and kept for next time', async () => {
  test.setTimeout(150_000); // one long journey along the row: every gesture in turn
  model = await startModel([]);
  await start();
  await oldLook();
  // On from the start: the app the window opened in has the first tab. Off in View leaves the two-row bar.
  await expect(work().getByRole('tab')).toHaveCount(1);
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(shell().locator('.title-row .toolbar-sub')).toContainText('Offsite plan');
  await showTabs(false);
  await expect(work()).toHaveCount(0);
  await expect(shell().locator('.title-row').getByRole('group', { name: 'Window', exact: true })).toBeVisible();
  await shot('off');

  // On again: a row above the title row, which keeps File, the app's tabs and the title. The row starts with the Go
  // button and ends with the window's buttons.
  await showTabs(true);
  await expect(work().getByRole('tab')).toHaveText([/./, 'Offsite plan']); // the first is where the window started
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toHaveAttribute('aria-selected', 'true');
  await expect(shell().locator('.title-row').getByRole('tablist', { name: 'Toolbar' })).toBeVisible();
  const rowY = (await work().boundingBox())!.y;
  const titleY = (await toolbar().boundingBox())!.y;
  expect(titleY).toBeGreaterThan(rowY + 20);
  await expect(shell().locator('.work-row').getByRole('group', { name: 'Window', exact: true }).getByRole('button').first()).toBeVisible();
  await expect(shell().locator('.title-row').getByRole('group', { name: 'Window', exact: true })).toHaveCount(0);
  await expect(shell().locator('.work-row .window-buttons, .work-row [aria-label="Close"]').first()).toBeVisible();

  // Another app is another tab; a thing found in the launcher is a tab of its own, beside the one showing.
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  await expect(work().getByRole('tab')).toHaveText([/./, 'Offsite plan', 'Garden']);
  await go('Tasks');
  await expect(work().getByRole('tab')).toHaveText([/./, 'Offsite plan', 'Garden', 'Today']);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Budget notes');
  await shell().getByRole('option', { name: /^Budget notes/ }).first().click();
  await expect(work().getByRole('tab', { name: 'Budget notes' })).toHaveAttribute('aria-selected', 'true');
  await expect(work().getByRole('tab')).toHaveText([/./, 'Offsite plan', 'Garden', 'Today', 'Budget notes']);
  await shot('own-row');
  // A narrow window: the tabs not showing narrow to their icons, and none is pushed out of the row.
  await resizeWindow(mobius!.app, 760, 700);
  const add = (await shell().getByRole('button', { name: 'New tab' }).boundingBox())!;
  const buttons = (await shell().locator('.work-row .window-buttons, .work-row [aria-label="Window controls"]').first().boundingBox())!;
  expect(add.x + add.width).toBeLessThanOrEqual(buttons.x);
  expect((await work().getByRole('tab', { name: 'Budget notes' }).boundingBox())!.width).toBeGreaterThan(90);
  for (const name of ['Offsite plan', 'Garden', 'Today']) expect((await work().getByRole('tab', { name }).boundingBox())!.width).toBeGreaterThan(20);
  await shot('narrow');
  await resizeWindow(mobius!.app, 1440, 900);

  // A tab goes back to its thing: the other document, in Docs.
  await work().getByRole('tab', { name: 'Garden' }).click();
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await work().getByRole('tab', { name: 'Budget notes' }).click();
  await expect(shell().locator('.ProseMirror').first()).toContainText('Rooms, travel and one dinner out.');

  // Ctrl+Shift+Tab goes back along the row and Ctrl+Tab forward; the close key closes the tab showing.
  await shell().keyboard.press('Control+Shift+Tab');
  await expect(work().getByRole('tab', { name: 'Today' })).toHaveAttribute('aria-selected', 'true');
  await shell().keyboard.press('Control+Tab');
  await expect(work().getByRole('tab', { name: 'Budget notes' })).toHaveAttribute('aria-selected', 'true');
  await expect(shell().locator('.ProseMirror').first()).toContainText('Rooms, travel and one dinner out.');
  await shell().keyboard.press('Control+w');
  await expect(work().getByRole('tab')).toHaveText([/./, 'Offsite plan', 'Garden', 'Today']);
  await expect(work().getByRole('tab', { name: 'Today' })).toHaveAttribute('aria-selected', 'true');

  // A tab pulled along the row takes its new place.
  const from = (await work().getByRole('tab', { name: 'Garden' }).boundingBox())!;
  const to = (await work().getByRole('tab', { name: 'Offsite plan' }).boundingBox())!;
  await shell().mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(from.x + from.width / 2 - 20, from.y + from.height / 2, { steps: 4 });
  await shell().mouse.move(to.x + 20, to.y + to.height / 2, { steps: 8 });
  await shell().mouse.up();
  await expect(work().getByRole('tab')).toHaveText([/./, 'Garden', 'Offsite plan', 'Today']);
  await expect(work().getByRole('tab', { name: 'Today' })).toHaveAttribute('aria-selected', 'true'); // a pull is not a click

  // A tab's menu closes those to its right; the tab is shown when the one showing went with them.
  await work().getByRole('tab', { name: 'Offsite plan' }).click({ button: 'right' });
  await expect(shell().getByRole('menuitem', { name: 'Close other tabs' })).toBeVisible();
  await shot('menu');
  await shell().getByRole('menuitem', { name: 'Close tabs to the right' }).click();
  await expect(work().getByRole('tab')).toHaveText([/./, 'Garden', 'Offsite plan']);
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toHaveAttribute('aria-selected', 'true');
  await expect(shell().locator('.ProseMirror').first()).toContainText('Three days in Lisbon');
  // + is a new tab at Home.
  await shell().getByRole('button', { name: 'New tab' }).click();
  await expect(work().getByRole('tab')).toHaveText([/./, 'Garden', 'Offsite plan', 'Home']);
  await expect(work().getByRole('tab', { name: 'Home', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeVisible();
  // Closed, and opened again with Ctrl+Shift+T.
  await shell().keyboard.press('Control+w');
  await expect(work().getByRole('tab')).toHaveText([/./, 'Garden', 'Offsite plan']);
  await expect(shell().locator('.ProseMirror').first()).toContainText('Three days in Lisbon');
  await shell().keyboard.press('Control+Shift+T');
  await expect(work().getByRole('tab', { name: 'Home', exact: true })).toHaveAttribute('aria-selected', 'true');
  // A middle click closes one that is not showing.
  await work().getByRole('tab', { name: 'Offsite plan' }).click();
  await work().getByRole('tab', { name: 'Home', exact: true }).click({ button: 'middle' });
  await expect(work().getByRole('tab')).toHaveText([/./, 'Garden', 'Offsite plan']);

  // A pinned tab goes to the start of the row as its icon and has no ×.
  await work().getByRole('tab', { name: 'Offsite plan' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Pin', exact: true }).click();
  await expect(work().getByRole('tab')).toHaveText(['Offsite plan', /./, 'Garden']);
  await expect(shell().locator('.work-tab', { hasText: 'Offsite plan' }).locator('.work-tab-close')).toHaveCount(0);
  expect((await work().getByRole('tab', { name: 'Offsite plan' }).boundingBox())!.width).toBeLessThan(40);
  await shot('pinned');

  // The tabs and the pin are there the next time the window opens (the test's window keeps what it stored only
  // across a reload).
  await shell().reload();
  await expect(work().getByRole('tab').first()).toHaveText('Offsite plan', { timeout: 15_000 });
  await expect(work().getByRole('tab')).toHaveCount(3);
  await expect(shell().locator('.work-tab[data-pinned]')).toHaveCount(1);
  await work().getByRole('tab', { name: 'Garden' }).click();
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();

  // Off puts the bar back.
  await showTabs(false);
  await expect(work()).toHaveCount(0);
  await expect(shell().locator('.title-row').getByRole('group', { name: 'Window', exact: true })).toBeVisible();
});

test('a document keeps its undo history while another is open in its app, in Docs and in Notes', async () => {
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Home', 'Journal.md'), '# Journal\n\nA day written up.\n');
  model = await startModel([]);
  await start();
  await go('Docs');
  await shell().getByRole('button', { name: /^Budget notes/ }).first().click();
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
  await openNow('Docs', 'Budget notes');
  await expect(text).toContainText('Typed here.');
  // Ctrl+Z still takes back what was typed before the other document was opened.
  await text.focus();
  await shell().keyboard.press('Control+z');
  await expect(text).not.toContainText('Typed here.');
  await expect(text).toContainText('Rooms, travel and one dinner out.');

  // The same in Notes.
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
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
  await openNow('Notes', 'Garden');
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
  await go('Docs');
  await shell().getByRole('button', { name: /^Budget notes/ }).first().click();
  const text = shell().getByRole('textbox', { name: 'Document text' });
  await expect(text).toContainText('Rooms, travel and one dinner out.');
  await text.getByText('Rooms, travel and one dinner out.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Typed here.');
  await expect(text).toContainText('Typed here.');
  await go('Sheets');
  await expect(shell().getByRole('grid').first()).toContainText('Rent');
  await work().getByRole('tab', { name: 'Budget notes' }).click();
  await expect(text).toContainText('Typed here.');
  await text.focus();
  await shell().keyboard.press('Control+z');
  await expect(text).not.toContainText('Typed here.');
  await expect(text).toContainText('Rooms, travel and one dinner out.');
  // Redo too: the history came back whole.
  await shell().keyboard.press('Control+Shift+z');
  await expect(text).toContainText('Typed here.');

  // The same in Notes, by way of Home.
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  const note = shell().locator('.note-scroll .ProseMirror');
  await expect(note).toBeVisible();
  await note.click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' Water the roses.');
  await expect(note).toContainText('Water the roses.');
  await shell().getByRole('button', { name: 'New tab' }).first().click();
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeVisible();
  await work().getByRole('tab', { name: 'Garden' }).click();
  await expect(note).toContainText('Water the roses.');
  await note.focus();
  await shell().keyboard.press('Control+z');
  await expect(note).not.toContainText('Water the roses.');
});

test('a note changed somewhere else while another tab shows keeps its undo history: Ctrl+Z takes back only what was typed here', async () => {
  const garden = path.join(userData, 'workspace', 'notes', 'Home', 'Garden.md');
  model = await startModel([]);
  await start();
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  const note = shell().locator('.note-scroll .ProseMirror');
  await expect(note).toContainText('Plant the tulips');
  await note.click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' Water the roses.');
  await expect.poll(() => fs.readFileSync(garden, 'utf8')).toContain('Water the roses.');
  await shell().getByRole('button', { name: 'New tab' }).first().click();
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeVisible();
  // Meanwhile another window (or Mobius) adds a line at the top.
  await shell().evaluate(() => (window as unknown as { mobius: { notes: { save: (p: string, t: string, b: null) => Promise<unknown> } } }).mobius.notes
    .save('Home/Garden.md', '# Garden\n\nMulch the beds.\n\nPlant the tulips before the frost. Water the roses.\n', null));
  await work().getByRole('tab', { name: 'Garden' }).click();
  await expect(note).toContainText('Mulch the beds.');
  await note.focus();
  await shell().keyboard.press('Control+z');
  await expect(note).not.toContainText('Water the roses.');
  await expect(note).toContainText('Mulch the beds.');
  await expect.poll(() => fs.readFileSync(garden, 'utf8')).not.toContain('Water the roses.');
  expect(fs.readFileSync(garden, 'utf8')).toContain('Mulch the beds.');
});

test('a sheet and a deck keep their undo history while another tab is shown', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'sheets', 'Ledger'), { recursive: true });
  const sheet = path.join(userData, 'workspace', 'sheets', 'Ledger', 'Sheet 1.csv');
  fs.writeFileSync(sheet, 'Item,Amount\nRent,1200\nFood,300\n');
  fs.mkdirSync(path.join(userData, 'workspace', 'slides', 'Presentations'), { recursive: true });
  const deck = path.join(userData, 'workspace', 'slides', 'Presentations', 'Offsite kickoff.md');
  const DECK = '### Offsite 2027\n# Lisbon, together\n\n---\n\n### Why\n## Plan next year in one place\n- Three days, eight people\n';
  fs.writeFileSync(deck, DECK);
  model = await startModel([]);
  await start();

  // A cell changed in Sheets, then Notes shown, then back by the sheet's tab: Ctrl+Z still takes the change back.
  await go('Sheets');
  const grid = shell().getByRole('grid').first();
  await expect(grid).toContainText('Rent');
  await grid.getByRole('gridcell', { name: 'B2', exact: true }).click();
  await shell().keyboard.type('1250');
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.readFileSync(sheet, 'utf8')).toContain('Rent,1250');
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await work().getByRole('tab', { name: 'Ledger' }).click();
  await expect(grid).toContainText('1,250');
  await grid.getByRole('gridcell', { name: 'A3', exact: true }).click();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => fs.readFileSync(sheet, 'utf8')).toContain('Rent,1200');

  // The same in Slides: a slide duplicated, Garden shown, back by the deck's tab, and Ctrl+Z takes the copy back.
  await go('Slides');
  const nav = shell().getByRole('navigation', { name: 'Slides' });
  await expect(nav.getByRole('button')).toHaveCount(2);
  await nav.getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  await shell().keyboard.press('Control+d');
  await expect(nav.getByRole('button')).toHaveCount(3);
  await work().getByRole('tab', { name: 'Garden' }).click();
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await work().getByRole('tab', { name: 'Offsite kickoff' }).click();
  await expect(nav.getByRole('button')).toHaveCount(3);
  await nav.getByRole('button', { name: /^Slide 3: Plan next year/ }).click();
  await shell().keyboard.press('Control+z');
  await expect(nav.getByRole('button')).toHaveCount(2);
  await expect.poll(() => fs.readFileSync(deck, 'utf8')).toBe(DECK);
});

test('a board keeps its undo history while another tab is shown, and over a change made to it meanwhile', async () => {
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

  // A sticky deleted on Ideas, then Venues and a note shown, then back by Ideas's tab: Ctrl+Z still brings it back.
  await go('Whiteboard');
  await shell().getByRole('button', { name: 'Ideas', exact: true }).click();
  await board().getByLabel('Sticky: Under $6k').click();
  await shell().keyboard.press('Delete');
  await expect.poll(() => ids(ideas)).toEqual(['s1']);
  await shell().getByRole('button', { name: 'Venues', exact: true }).click();
  await expect(board().getByLabel('Sticky: Quinta')).toBeVisible();
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await go('Whiteboard');
  await openNow('Whiteboard', 'Ideas');
  await board().getByLabel('Sticky: Walkable').click();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => ids(ideas)).toEqual(['s1', 's2']);

  // On Venues a sticky deleted, and while Ideas shows, Venues is written by something else (another window, Mobius):
  // opened again, Ctrl+Z takes back only the delete made here, and the other change stays.
  await openNow('Whiteboard', 'Venues');
  await board().getByLabel('Sticky: Quinta').click();
  await shell().keyboard.press('Delete');
  await expect.poll(() => ids(venues)).toEqual(['v1']);
  await shell().getByRole('button', { name: 'Ideas', exact: true }).click();
  await expect(board().getByLabel('Sticky: Walkable')).toBeVisible();
  fs.writeFileSync(venues, JSON.stringify({ version: 1, items: [sticky('v1', 'Casa Amora', 0), sticky('v3', 'Palácio', 440)] }));
  await shell().getByRole('button', { name: 'Venues', exact: true }).click();
  await expect(board().getByLabel('Sticky: Palácio')).toBeVisible();
  await board().getByLabel('Sticky: Casa Amora').click();
  await shell().keyboard.press('Control+z');
  await expect(board().getByLabel('Sticky: Quinta')).toBeVisible();
  await expect(board().getByLabel('Sticky: Palácio')).toBeVisible();
  await expect.poll(() => ids(venues).sort()).toEqual(['v1', 'v2', 'v3']);
});

test('with the open work at the left, Sheets in the old look tucks its own list away while something is open, and its row brings it back; on the one-row bar the lists stay under the app icons', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'sheets', 'Ledger'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'sheets', 'Ledger', 'Sheet 1.csv'), 'Item,Amount\nRent,1200\n');
  model = await startModel([]);
  await start(true);
  const panel = (name: string) => shell().getByRole('complementary', { name }).or(shell().getByRole('region', { name })).first();
  // Docs is on the one-row bar, where the open work is one row of icons: its list has the rest of the panel, and stays.
  await go('Docs');
  await expect(shell().locator('.ProseMirror').first()).toBeVisible();
  await expect(panel('Documents')).toBeVisible();
  await expect(shell().getByRole('button', { name: 'All documents', exact: true })).toHaveCount(0);
  await panel('Documents').getByRole('button', { name: 'Offsite plan', exact: true }).click();
  await expect(shell().getByRole('button', { name: 'File: Offsite plan' })).toBeVisible();
  await go('Notes');
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await expect(panel('Notebooks')).toBeVisible();
  await expect(shell().getByRole('button', { name: 'All notes', exact: true })).toHaveCount(0);
  // Sheets with one workbook opens it, and keeps its list too.
  await go('Sheets');
  await expect(shell().getByRole('grid').first()).toContainText('Rent');
  await expect(panel('Workbooks')).toBeVisible();
  // In the old look the open work is a list of names and the way between files, so its own list is tucked away, and
  // "All workbooks" under New tab brings it back.
  await runTool(shell(), 'New look');
  await expect(panel('Workbooks')).toHaveCount(0);
  await shell().getByRole('button', { name: 'All workbooks', exact: true }).click();
  await expect(panel('Workbooks')).toBeVisible();
  // Mail keeps its list: there the list is the work.
  await go('Mail');
  await expect(panel('Mailboxes')).toBeVisible();
  await expect(shell().getByRole('button', { name: /^All (documents|notes|workbooks)$/ })).toHaveCount(0);
  // With the open work on top, the lists are as they were. (Chosen from Sheets, which has a View tab.)
  await go('Sheets');
  await tabsAt('Tabs on top');
  await go('Docs');
  await expect(panel('Documents')).toBeVisible();
});

test('a tab keeps your place: back in a document, it is where you left it', async () => {
  const long = '# Handbook\n\n' + Array.from({ length: 80 }, (_, i) => `Paragraph ${i + 1} of the handbook, long enough to fill a line or two of the page so that the page scrolls.`).join('\n\n') + '\n';
  fs.writeFileSync(path.join(userData, 'workspace', 'docs', 'Work', 'Handbook.md'), long);
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Home', 'Journal.md'), '# Journal\n\n' + Array.from({ length: 80 }, (_, i) => `Entry ${i + 1}: a day written up in a line or two, long enough to wrap in the page.`).join('\n\n') + '\n');
  fs.mkdirSync(path.join(userData, 'workspace', 'sheets', 'Ledger'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'sheets', 'Ledger', 'Sheet 1.csv'), 'Item,Amount\n' + Array.from({ length: 150 }, (_, i) => `Row ${i + 1},${i * 3}`).join('\n') + '\n');
  model = await startModel([]);
  await start();
  await go('Docs');
  await shell().getByRole('button', { name: /^Handbook/ }).first().click();
  const page = shell().locator('.doc-scroll');
  await expect(page).toContainText('Paragraph 80');
  // Down the page, with a word chosen there.
  await shell().getByText('Paragraph 40 of the handbook').dblclick();
  await page.evaluate((el) => el.scrollTo({ top: 900 }));
  await expect.poll(() => page.evaluate((el) => el.scrollTop)).toBe(900);
  const chosen = await shell().evaluate(() => window.getSelection()?.toString());
  expect(chosen).toBeTruthy();
  // Away to another tab, and to another document in Docs itself, then back by the tab.
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Budget notes');
  await shell().getByRole('option', { name: /^Budget notes/ }).first().click();
  await expect(shell().locator('.ProseMirror').first()).toContainText('Rooms, travel and one dinner out.');
  await openNow('Docs', 'Handbook');
  await expect(page).toContainText('Paragraph 80');
  await expect.poll(() => page.evaluate((el) => el.scrollTop)).toBe(900);
  expect(await shell().evaluate(() => window.getSelection()?.toString())).toBe(chosen);

  // The same in Notes, and coming straight back to an app that still holds the page.
  await work().getByRole('tab', { name: 'Garden' }).click();
  await shell().getByRole('button', { name: /^Journal/ }).first().click();
  const note = shell().locator('.note-scroll');
  await expect(note).toContainText('Entry 80');
  await note.evaluate((el) => el.scrollTo({ top: 700 }));
  await expect.poll(() => note.evaluate((el) => el.scrollTop)).toBe(700);
  await work().getByRole('tab', { name: /^Docs/ }).click();
  await expect.poll(() => page.evaluate((el) => el.scrollTop)).toBe(900);
  await work().getByRole('tab', { name: /^Notes/ }).click();
  await expect(note).toContainText('Entry 80');
  await expect.poll(() => note.evaluate((el) => el.scrollTop)).toBe(700);

  // And in Sheets: the cell chosen and how far down the sheet was.
  await go('Sheets');
  const grid = shell().getByRole('grid').first();
  await expect(grid).toHaveAttribute('aria-rowcount', '171'); // a long sheet draws only the rows in view
  await expect(grid).toContainText('Row 1');
  await grid.evaluate((el) => el.scrollTo({ top: 1200 }));
  await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBe(1200);
  await grid.getByRole('gridcell', { name: 'A61', exact: true }).click();
  const top = await grid.evaluate((el) => el.scrollTop);
  await work().getByRole('tab', { name: 'Journal' }).click();
  await expect(note).toContainText('Entry 80');
  await work().getByRole('tab', { name: /^Sheets/ }).click();
  await expect(grid).toContainText('Row 60');
  await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBe(top);
  await expect(grid.getByRole('gridcell', { name: 'A61', exact: true })).toHaveAttribute('aria-selected', 'true');
});

test('the tab of the document Mobius changed wears its mark, and the other tab of that app does not', async () => {
  model = await startModel([callsTool('files-write', { path: 'docs/Work/Offsite plan.md', content: '# Offsite plan\n\nFour days in Porto, eight people.\n' }), says(['I changed the plan.'])]);
  await start();
  await oldLook();
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Budget notes');
  await shell().getByRole('option', { name: /^Budget notes/ }).first().click();
  await expect(work().getByRole('tab')).toHaveText([/./, 'Offsite plan', 'Budget notes']);
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('Make the offsite four days in Porto');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).toHaveText('I changed the plan.');
  const plan = shell().locator('.work-tab', { hasText: 'Offsite plan' });
  await expect(plan).toHaveAttribute('data-mark', 'waiting');
  await expect(plan).toHaveAttribute('data-mobius', 'true');
  await expect(plan.getByRole('img', { name: 'Changes from Mobius wait here' })).toBeVisible();
  await expect(shell().locator('.work-tab', { hasText: 'Budget notes' })).not.toHaveAttribute('data-mark');
  await shot('mobius-mark');
});

test('one kind of new tab: Ctrl+T opens Home in a tab of its own, and an address typed there opens the page, not a chat', async () => {
  model = await startModel([]);
  await start();
  await tabsAt('Tabs on the left');
  await go('Docs');
  await shell().locator('.notes-side').getByText('Offsite plan').first().click();
  const tabs = shell().getByRole('tablist', { name: 'Open work' }).getByRole('tab');
  const before = await tabs.count();
  // The page asked for is noted, so the test can see where the address went (the Browser's pages need the shell).
  await shell().evaluate(() => {
    const opened: string[] = [];
    (window as unknown as { opened: string[] }).opened = opened;
    const browser = window.mobius.browser;
    const open = browser.open.bind(browser);
    browser.open = (url?: string) => { if (url) opened.push(url); return open(url); };
  });
  await shell().locator('.ProseMirror').first().click();
  await shell().keyboard.press('Control+t');
  // Home, in a tab of its own beside the document's.
  await expect(tabs).toHaveCount(before + 1);
  const box = shell().getByRole('textbox', { name: 'Message Mobius' });
  await expect(box).toBeFocused();
  await box.fill(`${fixture.origin}/second`);
  const asked = model!.requests.length;
  await box.press('Enter');
  await expect.poll(() => shell().evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual([`${fixture.origin}/second`]);
  await expect(shell().getByRole('textbox', { name: 'Address or question' })).toBeVisible();
  // Nothing was asked of Mobius.
  await shell().waitForTimeout(500);
  expect(model!.requests.length).toBe(asked);
  // Words are still for Mobius.
  await shell().keyboard.press('Control+t');
  await expect(box).toBeFocused();
  await box.fill('what is on the offsite plan');
  await box.press('Enter');
  await expect.poll(() => model!.requests.length).toBeGreaterThan(asked);
});

test('a page typed into a new tab takes that tab’s place in the list', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await tabsAt('Tabs on the left');
  const tabs = shell().getByRole('tablist', { name: 'Open work' }).getByRole('tab');
  await expect(tabs).toHaveText(['Fixture home']);
  // From a document, so the Browser has another page to show first (the page it had): only the new page takes the
  // new tab's place, and the other tabs keep theirs (the PC check, 15 December 2026, found Fixture home moved).
  await go('Docs');
  await shell().locator('.notes-side').getByText('Offsite plan').first().click();
  await expect(tabs).toHaveText(['Fixture home', 'Offsite plan']);
  await shell().locator('.ProseMirror').first().click();
  await shell().keyboard.press('Control+t');
  await expect(tabs).toHaveCount(3);
  const box = shell().getByRole('textbox', { name: 'Message Mobius' });
  await expect(box).toBeFocused();
  await box.fill(`${fixture.origin}/second`);
  await box.press('Enter');
  await expect(tabs).toHaveText(['Fixture home', 'Offsite plan', 'Second page']);
  await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
});

test('with the open work at the left, a web page’s tab still opens in the usual browser from its menu', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  // The Browser's own tab strip, which has the item too, is hidden here (the PC check, 17 December 2026).
  const opened = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-opened-')), 'opened.txt');
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, lists: 'shown', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_TEST_OPENED: opened } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await oldLook();
  await tabsAt('Tabs on the left');
  const tabs = shell().getByRole('tablist', { name: 'Open work' }).getByRole('tab');
  await expect(tabs).toHaveText(['Fixture home']);
  await tabs.first().click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Open in your usual browser' }).click();
  await expect.poll(() => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8') : '')).toBe(fixture.origin + '/');
  // A document's tab has no such item.
  await go('Docs');
  await shell().locator('.notes-side').getByText('Offsite plan').first().click();
  await work().getByRole('tab', { name: 'Offsite plan' }).click({ button: 'right' });
  await expect(shell().getByRole('menuitem', { name: 'Close other tabs' })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: 'Open in your usual browser' })).toHaveCount(0);
  await shell().keyboard.press('Escape');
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

test('in the Browser the open work is the one list of pages: its own list starts hidden and, shown, keeps only what is saved', async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await go('Browser');
  await expect(shell().getByRole('textbox', { name: 'Address or question' })).toBeVisible();
  // The Browser's list of tabs would show the same pages again: it is not there.
  await expect(shell().getByRole('complementary', { name: 'Tabs' })).toHaveCount(0);
  await expect(shell().getByRole('list', { name: 'Open tabs' })).toHaveCount(0);
  // The open work keeps its width from an app with a left dock to the Browser, which has none showing (the PC check
  // found 248 in Docs and 200 here).
  const wide = async () => Math.round((await shell().getByRole('complementary', { name: 'Open work' }).boundingBox())!.width);
  const inBrowser = await wide();
  await go('Docs');
  await expect(shell().getByRole('textbox', { name: 'Address or question' })).toHaveCount(0);
  await expect.poll(wide).toBe(inBrowser);
  await go('Browser');
  await expect(shell().getByRole('textbox', { name: 'Address or question' })).toBeVisible();
  // Brought back from the Panels menu, it is Saved: no Today, no New tab and no spaces of its own (the switcher at the
  // head of the open work is the window's), but its search still finds tabs.
  await toolbar().getByRole('tab', { name: 'View', exact: true }).click();
  await shell().getByRole('menubar', { name: 'Panels' }).getByRole('menuitem', { name: 'Panels', exact: true }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Saved' }).click();
  await toolbar().getByRole('tab', { name: 'Home', exact: true }).click();
  const saved = shell().getByRole('complementary', { name: 'Saved' });
  await expect(saved).toBeVisible();
  await expect(saved.getByText('Open pages are in the list of open work.', { exact: false })).toBeVisible();
  await expect(saved.getByRole('searchbox', { name: 'Search tabs and bookmarks' })).toBeVisible();
  await expect(saved.getByRole('list', { name: 'Open tabs' })).toHaveCount(0);
  await expect(saved.getByTitle('New tab (Ctrl+T)')).toHaveCount(0);
  await expect(saved.getByRole('group', { name: 'Spaces' })).toHaveCount(0);
  await shot('browser-saved');
  // With the open work as a row at the top, the Browser's list is its Tabs again, Today and New tab and all.
  await tabsAt('Tabs on top');
  const tabs = shell().getByRole('complementary', { name: 'Tabs' });
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole('list', { name: 'Open tabs' })).toHaveCount(1);
  await expect(tabs.getByTitle('New tab (Ctrl+T)')).toBeVisible();
});

test('a page open in the Browser is a work tab like any other', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  const state = () => shell().evaluate(async () => ((await window.mobius.browser.getState())?.tabs ?? []).map((t) => ({ url: t.url, active: t.active })));
  const showingUrl = async () => (await state()).find((t) => t.active)?.url ?? '';
  // The window starts in the Browser at one page: that page is the first tab, under the page's name.
  await expect(work().getByRole('tab')).toHaveText(['Fixture home']);
  // A new page: Ctrl+T opens Home in a new tab, and the address typed there opens the page in that tab's place.
  await shell().keyboard.press('Control+t');
  await expect(work().getByRole('tab')).toHaveCount(2);
  const box = shell().getByRole('textbox', { name: 'Message Mobius' });
  await expect(box).toBeFocused();
  await box.fill(`${fixture.origin}/casa-amora`);
  await box.press('Enter');
  await expect(work().getByRole('tab')).toHaveCount(2);
  await expect.poll(showingUrl).toContain('casa-amora');
  // The new page's tab is the one showing (where the Browser lists a new page is its own business).
  const other = shell().locator('.work-tab').filter({ hasNotText: 'Fixture home' }).filter({ hasNotText: 'Offsite plan' });
  await expect(other).toHaveCount(1);
  await expect(other.getByRole('tab')).toHaveAttribute('aria-selected', 'true');
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(work().getByRole('tab')).toHaveCount(3);
  await expect(work().getByRole('tab').last()).toHaveText('Offsite plan');

  // A page's tab goes to the Browser at that page; a second page is not made.
  await work().getByRole('tab', { name: 'Fixture home' }).click();
  await expect(work().getByRole('tab', { name: 'Fixture home' })).toHaveAttribute('aria-selected', 'true');
  await expect.poll(showingUrl).toBe(`${fixture.origin}/`);
  expect(await state()).toHaveLength(2);
  await expect(shell().getByRole('group', { name: 'Window', exact: true }).getByRole('button', { name: /^Browser/ })).toBeVisible();

  // Closing a page's tab closes the page; the row still has the other page and the document.
  await other.hover();
  await other.locator('.work-tab-close').click();
  await expect.poll(async () => (await state()).length).toBe(1);
  await expect(work().getByRole('tab')).toHaveText(['Fixture home', 'Offsite plan']);
  await shot('browser-pages');
});

test('tabs on the left: a list its button shows and hides, in one column with the app’s own list', async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toBeVisible();
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  await expect(work().getByRole('tab', { name: 'Garden' })).toBeVisible();
  await work().getByRole('tab', { name: 'Offsite plan' }).click();
  const documents = shell().locator('section.ui-panel[data-panel]', { hasText: 'New document' });
  await expect(documents).toBeVisible();
  const page = shell().locator('.doc-scroll');
  const wide = (await page.boundingBox())!.width;

  // On the left: no row at the top; the list is down the side, and Docs' own list has given it the place.
  await tabsAt('Tabs on the left');
  await expect(shell().locator('.work-row')).toHaveCount(0);
  const side = shell().getByRole('complementary', { name: 'Open work' });
  await expect(side).toBeVisible();
  await expect(work()).toHaveAttribute('aria-orientation', 'vertical');
  await expect(work().getByRole('tab')).toHaveText([/./, 'Offsite plan', 'Garden']);
  const first = (await work().getByRole('tab').nth(1).boundingBox())!;
  const second = (await work().getByRole('tab').nth(2).boundingBox())!;
  expect(second.y).toBeGreaterThan(first.y + 20);
  // One column: the list is at the head of Docs' own left dock, with Documents under it.
  await expect(documents).toBeVisible();
  const listBox = (await side.boundingBox())!;
  const docsBox = (await documents.boundingBox())!;
  expect(docsBox.y).toBeGreaterThanOrEqual(listBox.y + listBox.height);
  expect(Math.abs(docsBox.x - listBox.x)).toBeLessThan(12);
  // Not a third column: the page is no narrower than it was.
  expect((await page.boundingBox())!.width).toBeGreaterThanOrEqual(wide - 2);
  await shot('left');
  // A tab in the list goes to its thing; the list stays through the change of app.
  await work().getByRole('tab', { name: 'Garden' }).click();
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await expect(side).toBeVisible();
  await work().getByRole('tab', { name: 'Offsite plan' }).click();
  await expect(page).toContainText('Three days in Lisbon');

  // Its button hides it, and Docs' own list is back as it was; the key shows it again.
  await shell().getByRole('button', { name: 'Hide open work' }).click();
  await expect(side).toHaveCount(0);
  await expect(documents).toBeVisible();
  await shot('left-hidden');
  await shell().keyboard.press('Control+Shift+Comma');
  await expect(side).toBeVisible();
  await expect(documents).toBeVisible();
  // With Docs' own list hidden, the list of open work has the column to itself.
  await documents.getByRole('button', { name: /^Hide/ }).first().click();
  await expect(documents).toHaveCount(0);
  await expect(side).toBeVisible();
  await expect(work().getByRole('tab')).toHaveCount(3);
  // Ctrl+Tab still goes along the tabs.
  await shell().keyboard.press('Control+Tab');
  await expect(work().getByRole('tab', { name: 'Garden' })).toHaveAttribute('aria-selected', 'true');
});

test('a document taken out opens alone in a window of its own, and its icon stays, marked, until that window closes', { tag: '@shell', annotation: { type: 'needs the shell', description: 'a second window is the shell’s' } }, async () => {
  model = await startModel([]);
  await start();
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toHaveAttribute('aria-selected', 'true');
  const count = await work().getByRole('tab').count();
  await work().getByRole('tab', { name: 'Offsite plan' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Open in new window' }).click();
  // The window is another page of the same interface, with the document and nothing else.
  const others = () => otherWindows(mobius!.app);
  await expect.poll(async () => (await others()).length, { timeout: 20_000 }).toBe(1);
  const win = (await others())[0]!;
  await expect(win.getByRole('textbox', { name: 'Document text' })).toContainText('Three days in Lisbon, eight people.', { timeout: 20_000 });
  await expect(win.getByRole('tablist', { name: 'Open work' })).toHaveCount(0);
  const away = work().getByRole('tab', { name: 'Docs: Offsite plan, in its own window' });
  await expect(away).toBeVisible();
  await expect(away).toHaveAttribute('aria-selected', 'false');
  await expect(work().getByRole('tab')).toHaveCount(count);
  // What is typed there is kept when the window is closed at once, and the document is back here.
  await win.getByRole('textbox', { name: 'Document text' }).click();
  await win.keyboard.press('Control+End');
  await win.keyboard.type(' Bring a coat.');
  await win.getByRole('group', { name: 'Window controls' }).getByRole('button', { name: 'Close' }).click();
  await expect.poll(async () => (await others()).length, { timeout: 10_000 }).toBe(0);
  await expect(work().getByRole('tab', { name: 'Docs: Offsite plan', exact: true })).toBeVisible();
  await work().getByRole('tab', { name: 'Docs: Offsite plan', exact: true }).click();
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

test('a document in its own window: its icon brings the window forward, follows its name, and has it back when it closes', async () => {
  model = await startModel([]);
  await start();
  await shell().addInitScript(pretendWindows);
  await shell().reload();
  await shell().waitForSelector('html[data-keys-ready]', { state: 'attached', timeout: 20_000 });
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Three days in Lisbon');
  // From the menu under its name.
  await shell().locator('.one-name').getByRole('button').click();
  await shell().getByRole('menuitem', { name: 'Open in new window' }).click();
  await expect.poll(() => asked('open')).toEqual([expect.objectContaining({ app: 'docs', label: 'Offsite plan', alone: true })]);
  const away = work().getByRole('tab', { name: 'Docs: Offsite plan, in its own window' });
  await expect(away).toBeVisible();
  await away.hover();
  await expect(shell().getByRole('menu', { name: 'Docs: open now' })).toContainText('Own window');
  await shot('away-hover');
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toHaveCount(0);
  await shot('away');
  // Its icon, and its row in Docs' own list, bring that window forward; it is not opened here as well.
  await away.click();
  await expect.poll(async () => (await asked('front')).length).toBe(1);
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect.poll(async () => (await asked('front')).length).toBeGreaterThan(1);
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toHaveCount(0);
  expect(await asked('open')).toHaveLength(1);
  // Renamed there, it is renamed here.
  await said('shows', { id: 'work-1', app: 'docs', ref: JSON.stringify({ app: 'docs', path: 'Work/Offsite plan.md', title: 'Offsite in May' }), label: 'Offsite in May' });
  await work().getByRole('tab', { name: 'Docs, 2 open', exact: true }).click();
  const row = shell().getByRole('menu', { name: 'Docs: open now' }).getByRole('menuitemradio', { name: /^Offsite in May/ });
  await expect(row.getByText('Own window')).toBeVisible();
  await shot('away-named');
  // Its window closed: the document is this window's again.
  await said('closed', { id: 'work-1' });
  await expect(row.getByText('Own window')).toHaveCount(0);
  await row.click();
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
  await expect(work()).toHaveCount(0);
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
  await shell().locator('.one-name').getByRole('button').click();
  await shell().getByRole('menuitem', { name: 'Move to main window' }).click();
  await expect.poll(() => asked('back')).toEqual([expect.objectContaining({ app: 'docs', label: 'Offsite plan' })]);
});

test('a tab pulled clear of the row and let go opens in a window of its own; brought back, it stays', async () => {
  model = await startModel([]);
  await start();
  // The window itself is the shell's (the test above); here the gesture is what is checked, so the opening is noted.
  await shell().evaluate(() => {
    const noted: unknown[] = [];
    (window as unknown as { __opened: unknown[] }).__opened = noted;
    (window.mobius as unknown as { windows: unknown }).windows = { open: async (target: unknown) => { noted.push(target); return { id: 'work-1' }; } };
  });
  // The row along the top is a choice now (the list at the left is how Mobius starts).
  await oldLook();
  await tabsAt('Tabs on top');
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  const tab = shell().locator('.work-tab', { hasText: 'Offsite plan' });
  await expect(tab.getByRole('tab')).toHaveAttribute('aria-selected', 'true');
  const opened = () => shell().evaluate(() => (window as unknown as { __opened: { app: string; label?: string }[] }).__opened);
  const box = (await tab.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  // Pulled down and brought back before letting go: nothing opens, and the tab is where it was.
  await shell().mouse.move(x, y);
  await shell().mouse.down();
  await shell().mouse.move(x, y + 40, { steps: 4 });
  await shell().mouse.move(x, y + 120, { steps: 4 });
  await expect(tab).toHaveAttribute('data-leaving', 'true');
  await shot('pull-out');
  await shell().mouse.move(x, y, { steps: 4 });
  await expect(tab).not.toHaveAttribute('data-leaving');
  await shell().mouse.up();
  expect(await opened()).toEqual([]);
  await expect(tab).toBeVisible();
  // Let go clear of the row: it opens in its own window and goes from this row.
  await shell().mouse.move(x, y);
  await shell().mouse.down();
  await shell().mouse.move(x, y + 40, { steps: 4 });
  await shell().mouse.move(x, y + 120, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(opened).toHaveLength(1);
  expect((await opened())[0]).toMatchObject({ app: 'docs', label: 'Offsite plan' });
  await expect(tab).toHaveCount(0);
});

test('in the list at the left, a tab pulled out sideways opens in a window of its own; up and down it changes place', async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await shell().evaluate(() => {
    const noted: unknown[] = [];
    (window as unknown as { __opened: unknown[] }).__opened = noted;
    (window.mobius as unknown as { windows: unknown }).windows = { open: async (target: unknown) => { noted.push(target); return { id: 'work-1' }; } };
  });
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toBeVisible();
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  await expect(work().getByRole('tab', { name: 'Garden' })).toBeVisible();
  await tabsAt('Tabs on the left');
  const opened = () => shell().evaluate(() => (window as unknown as { __opened: { app: string; label?: string }[] }).__opened);
  const plan = shell().locator('.work-tab', { hasText: 'Offsite plan' });
  const garden = shell().locator('.work-tab', { hasText: 'Garden' });
  await expect(work().getByRole('tab')).toHaveText([/./, 'Offsite plan', 'Garden']);
  // Down the list, past the next tab: it changes place and nothing opens.
  const a = (await plan.boundingBox())!, b = (await garden.boundingBox())!;
  await shell().mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 10, { steps: 3 });
  await shell().mouse.move(b.x + b.width / 2, b.y + b.height - 2, { steps: 6 });
  await shell().mouse.up();
  await expect(work().getByRole('tab')).toHaveText([/./, 'Garden', 'Offsite plan']);
  expect(await opened()).toEqual([]);
  // Sideways, clear of the list: it lifts, and let go there it opens in its own window.
  const c = (await plan.boundingBox())!;
  await shell().mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(c.x + c.width / 2 + 40, c.y + c.height / 2, { steps: 4 });
  await shell().mouse.move(c.x + c.width + 160, c.y + c.height / 2, { steps: 6 });
  await expect(plan).toHaveAttribute('data-leaving', 'true');
  await shot('left-pull-out');
  await shell().mouse.up();
  await expect.poll(opened).toHaveLength(1);
  expect((await opened())[0]).toMatchObject({ app: 'docs', label: 'Offsite plan' });
  await expect(plan).toHaveCount(0);
});

test('at the left, tabs are listed under their project: a document is put under one from its menu', async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await makeSpace('Lisbon offsite');
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toBeVisible();
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  await expect(work().getByRole('tab', { name: 'Garden' })).toBeVisible();
  await tabsAt('Tabs on the left');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  const plan = shell().locator('.work-tab', { hasText: 'Offsite plan' });
  // No tab is under a project yet, so the list has no project's name in it.
  await expect(side.locator('.work-group')).toHaveCount(0);
  await expect(work().getByRole('tab').last()).toHaveText('Garden');
  // Put under the project from its menu, the document is listed under the project's name, after the rest.
  await plan.click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Tab Offsite plan' }).getByText('In Lisbon offsite').click();
  await expect(side.locator('.work-group')).toHaveText(['Lisbon offsite']);
  await expect(plan).toHaveAttribute('data-group', /./);
  await expect(work().getByRole('tab').last()).toHaveText('Offsite plan');
  const head = (await side.locator('.work-group').boundingBox())!;
  expect((await plan.boundingBox())!.y).toBeGreaterThan(head.y);
  expect((await shell().locator('.work-tab', { hasText: 'Garden' }).boundingBox())!.y).toBeLessThan(head.y);
  await shot('left-projects');
  // The choice is kept with the tab, and it still opens its document.
  await shell().reload();
  await expect(shell().getByRole('complementary', { name: 'Open work' }).locator('.work-group')).toHaveText(['Lisbon offsite']);
  await work().getByRole('tab', { name: 'Offsite plan' }).click();
  await expect(shell().locator('.doc-scroll')).toContainText('Three days in Lisbon');
  // Taken out again, the name goes with its last tab.
  await plan.click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Tab Offsite plan' }).getByText('In Lisbon offsite').click();
  await expect(shell().locator('.work-group')).toHaveCount(0);
});

test('at the left, the list shows one space at a time: what opens there is its own, and Everything lists it all', async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await makeSpace('Lisbon offsite');
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  await expect(work().getByRole('tab', { name: 'Garden' })).toBeVisible();
  await tabsAt('Tabs on the left');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  const all = await work().getByRole('tab').count();
  // The list starts at Everything. The space is chosen from the name at its head.
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  const space = side.getByRole('button', { name: 'Space: Lisbon offsite' });
  await expect(space).toBeVisible();
  // Nothing is the space's yet: only the tab on screen is listed, marked as from outside, with the offer to add it.
  await expect(work().getByRole('tab')).toHaveText(['Garden']);
  await expect(shell().locator('.work-tab', { hasText: 'Garden' })).toHaveAttribute('data-outside', 'true');
  await expect(side.getByRole('button', { name: 'Add to Lisbon offsite' })).toBeVisible();
  // A document opened while the space shows is the space's, and the tab from outside leaves the list.
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  const plan = shell().locator('.work-tab', { hasText: 'Offsite plan' });
  await expect(plan).toHaveAttribute('data-group', /./);
  await expect(plan).not.toHaveAttribute('data-outside', 'true');
  await expect(work().getByRole('tab', { name: 'Garden' })).toHaveCount(0);
  await expect(side.getByRole('button', { name: 'Add to Lisbon offsite' })).toHaveCount(0);
  await expect(side.locator('.work-group')).toHaveCount(0);
  await shot('space');
  // Everything lists every tab again, the space's under its name.
  await space.click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Everything').click();
  await expect(side.locator('.work-group')).toHaveText(['Lisbon offsite']);
  await expect(work().getByRole('tab', { name: 'Garden' })).toBeVisible();
  expect(await work().getByRole('tab').count()).toBeGreaterThan(all);
  await shot('space-everything');
  // From a tab outside, the space comes back to the tab it showed last; and the choice of space is kept.
  await work().getByRole('tab', { name: 'Garden' }).click();
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toHaveAttribute('aria-selected', 'true');
  await expect(shell().locator('.doc-scroll')).toContainText('Three days in Lisbon');
  await shell().reload();
  await expect(shell().getByRole('complementary', { name: 'Open work' }).getByRole('button', { name: 'Space: Lisbon offsite' })).toBeVisible();
  await expect(work().getByRole('tab')).toHaveText(['Offsite plan']);
});

test('a space keeps what is put in it: closed, the document is still listed there and opens again', async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await makeSpace('Lisbon offsite');
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toBeVisible();
  await tabsAt('Tabs on the left');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  // The document was open before the space was chosen: it is from outside, and the list offers to add it.
  await side.getByRole('button', { name: 'Add to Lisbon offsite' }).click();
  const plan = shell().locator('.work-tab', { hasText: 'Offsite plan' });
  await expect(plan).toHaveAttribute('data-group', /./);
  await expect(side.getByRole('button', { name: 'Add to Lisbon offsite' })).toHaveCount(0);
  const kept = side.getByRole('list', { name: 'Also in Lisbon offsite' });
  await expect(kept).toHaveCount(0);
  // Its tab closed, the space still holds it: listed under the tabs, and a click opens it in a tab again.
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  await expect(work().getByRole('tab', { name: 'Garden' })).toBeVisible();
  await plan.click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Tab Offsite plan' }).getByText('Close', { exact: true }).click();
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toHaveCount(0);
  await expect(kept.getByRole('button', { name: 'Offsite plan' })).toBeVisible();
  await shot('space-kept');
  // Kept by the project, not by the window: it is there after Mobius is opened again.
  await shell().reload();
  const again = shell().getByRole('complementary', { name: 'Open work' }).getByRole('list', { name: 'Also in Lisbon offsite' });
  await again.getByRole('button', { name: 'Offsite plan' }).click();
  await expect(shell().locator('.doc-scroll')).toContainText('Three days in Lisbon');
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toHaveAttribute('aria-selected', 'true');
  await expect(again).toHaveCount(0);
  // Taken out of the space from its menu, it is the space's no longer, open or closed.
  await shell().locator('.work-tab', { hasText: 'Offsite plan' }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Tab Offsite plan' }).getByText('In Lisbon offsite').click();
  await expect(shell().locator('.work-tab', { hasText: 'Offsite plan' })).toHaveAttribute('data-outside', 'true');
  await work().getByRole('tab', { name: 'Garden' }).click();
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toHaveCount(0);
  await expect(again).toHaveCount(0);
});

test('Home shows the space the window is in: what it holds opens from there, and Show everything leaves it', async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await makeSpace('Lisbon offsite');
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toBeVisible();
  await tabsAt('Tabs on the left');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  // A new tab is Home, and Home is the space's: with nothing in it yet, it says how things get there.
  await side.getByRole('button', { name: 'New tab' }).click();
  const home = shell().getByRole('region', { name: 'Desk' }).getByRole('group', { name: 'Lisbon offsite' });
  await expect(home).toContainText('Nothing is in this space yet');
  // The overview says once that it has no threads (in its Threads group, not again at its head).
  await expect(shell().getByRole('region', { name: 'Desk' }).getByRole('region', { name: 'Lisbon offsite' }).getByText(/No threads yet/)).toHaveCount(1);
  // The document added to the space is on its Home, and opens from there once its tab is closed.
  // (From Everything, where the document's tab is listed, its menu puts it in the space.)
  await home.getByRole('button', { name: 'Show everything' }).click();
  await expect(home).toHaveCount(0);
  await shell().locator('.work-tab', { hasText: 'Offsite plan' }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Tab Offsite plan' }).getByText('In Lisbon offsite').click();
  await shell().locator('.work-tab', { hasText: 'Offsite plan' }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Tab Offsite plan' }).getByText('Close', { exact: true }).click();
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  await expect(home.getByRole('button', { name: 'Offsite plan, Docs' })).toBeVisible();
  // Its card shows what is inside.
  await expect(home.getByRole('region', { name: 'Carry on' })).toContainText('Three days in Lisbon');
  await shot('space-home');
  await home.getByRole('button', { name: 'Offsite plan, Docs' }).click();
  await expect(shell().locator('.doc-scroll')).toContainText('Three days in Lisbon');
  // Show everything: Home is everything's again, and so is the list.
  await side.getByRole('button', { name: 'New tab' }).click();
  await home.getByRole('button', { name: 'Show everything' }).click();
  await expect(home).toHaveCount(0);
  await expect(side.getByRole('button', { name: 'Space: Everything' })).toBeVisible();
});

test('a chat begun on Home in a space is that space\'s thread, and one begun in Everything is not', async () => {
  model = await startModel([says(['Alfama is close to everything.']), says(['Noted.'])]);
  await start();
  const id = await makeSpace('Lisbon offsite');
  // The space lets Mobius act on its own in Docs.
  await shell().evaluate((space) => window.mobius.projects!.setRule(space, 'docs', 'act'), id);
  await expect.poll(() => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0].rules).toEqual({ docs: 'act' });
  await tabsAt('Tabs on the left');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  await side.getByRole('button', { name: 'New tab' }).click();
  // The message box says where the chat will belong before anything is sent, and the Permission control shows
  // that the space's rules will hold, marked because one of them is Auto.
  const box = shell().getByPlaceholder('Message Mobius in Lisbon offsite');
  const permission = shell().getByRole('button', { name: /^Permission: .* · Lisbon offsite rules$/ });
  await expect(permission).toHaveAttribute('data-auto', 'true');
  await expect(permission).toHaveAttribute('title', /Docs Auto\. Everything else: /);
  await box.fill('Where should we stay in Lisbon?');
  await box.press('Enter');
  await expect(shell().getByText('Alfama is close to everything.')).toBeVisible();
  // It is the space's thread: on the space's Home, and listed in the space.
  await side.getByRole('button', { name: 'New tab' }).click();
  const home = shell().getByRole('region', { name: 'Desk' }).getByRole('group', { name: 'Lisbon offsite' });
  await expect(home).toBeVisible();
  const overview = shell().getByRole('region', { name: 'Desk' }).getByRole('region', { name: 'Lisbon offsite' });
  await expect(overview.getByRole('list', { name: 'Threads' }).getByRole('button', { name: /Where should we stay/ })).toHaveCount(1);
  // Home is the space's overview, kept short: what has nothing in it is not drawn, and its settings are one menu away.
  await expect(overview.getByRole('region', { name: 'Milestones' })).toHaveCount(0);
  await expect(overview.getByRole('region', { name: 'Space memory' })).toHaveCount(0);
  // Home in a space is the space's: no setup row, and what is open elsewhere waits in Everything.
  await expect(shell().getByRole('region', { name: 'Desk' }).getByRole('group', { name: 'In your apps' })).toHaveCount(0);
  await expect(shell().getByRole('region', { name: 'Desk' }).getByRole('group', { name: 'Get started' })).toHaveCount(0);
  await expect(home.getByText(/Nothing is in this space yet/)).toHaveCount(0);
  await home.getByRole('button', { name: 'More for Lisbon offsite' }).click();
  await shell().getByRole('menu', { name: 'More for Lisbon offsite' }).getByText('Space settings…').click();
  await expect(shell().getByRole('dialog', { name: 'Space settings' }).getByRole('textbox', { name: 'Space name' })).toHaveValue('Lisbon offsite');
  await shell().getByRole('dialog', { name: 'Space settings' }).getByRole('button', { name: 'Close', exact: true }).click();
  await shot('space-thread');
  // Out of the space, a new chat is nobody's.
  await home.getByRole('button', { name: 'Show everything' }).click();
  const plain = shell().getByPlaceholder('Message Mobius', { exact: true });
  await expect(shell().getByRole('button', { name: /^Permission: / }).first()).not.toHaveAttribute('data-space', '');
  await plain.fill('Remember to water the garden');
  await plain.press('Enter');
  await expect(shell().getByText('Noted.')).toBeVisible();
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  await side.getByRole('button', { name: 'New tab' }).click();
  await expect(home).toBeVisible();
  // Back in the space, its one thread is still the only one: the chat begun in Everything is nobody's.
  await expect(overview.getByRole('list', { name: 'Threads' }).getByRole('button')).toHaveCount(1);
});

test('a chat asked beside a document of a space is that space\'s thread, and one beside a tab from outside is not', async () => {
  model = await startModel([says(['Plant them this week.']), says(['It reads well.'])]);
  await start();
  await oldLook();
  const id = await makeSpace('Lisbon offsite');
  await shell().evaluate((space) => window.mobius.projects!.setRule(space, 'docs', 'act'), id);
  const kept = () => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0] as { rules: unknown; threads: string[] };
  await expect.poll(() => kept().rules).toEqual({ docs: 'act' });
  // A note open before the space is chosen is from outside it.
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  await expect(work().getByRole('tab', { name: 'Garden' })).toBeVisible();
  await tabsAt('Tabs on the left');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  await expect(shell().locator('.work-tab', { hasText: 'Garden' })).toHaveAttribute('data-outside', 'true');
  // Beside it the message box and the Permission control say nothing of the space, and the chat is nobody's.
  const box = shell().getByRole('textbox', { name: 'Message Mobius' });
  await expect(box).not.toHaveAttribute('placeholder', /Lisbon offsite/);
  await expect(shell().getByRole('button', { name: /^Permission: .*Lisbon offsite/ })).toHaveCount(0);
  await box.fill('When should the tulips go in?');
  await box.press('Enter');
  await expect(shell().getByText('Plant them this week.')).toBeVisible();
  expect(kept().threads).toEqual([]);
  // A new chat beside a document opened in the space: the box says where it will be kept, and the Permission
  // control shows the space's rule for Docs.
  await shell().getByRole('button', { name: 'All chats' }).click();
  await shell().getByRole('menu', { name: 'Conversations' }).getByRole('menuitem', { name: 'New chat' }).click();
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(shell().locator('.work-tab', { hasText: 'Offsite plan' })).toHaveAttribute('data-group', /./);
  await expect(box).toHaveAttribute('placeholder', /, in Lisbon offsite$/);
  const permission = shell().getByRole('button', { name: /^Permission: .* · from Lisbon offsite$/ });
  await expect(permission).toHaveAttribute('data-auto', 'true');
  await shot('space-chat-beside');
  await box.fill('Does the plan read well?');
  await box.press('Enter');
  await expect(shell().getByText('It reads well.')).toBeVisible();
  await expect.poll(() => kept().threads.length).toBe(1);
  // Once begun, the box no longer offers the space: the chat is already there.
  await expect(shell().getByRole('button', { name: /^Permission: .* · from Lisbon offsite$/ })).toHaveCount(0);
});

test('notes chosen one after another share one temporary tab, which typing in a note keeps as its own', async () => {
  for (const [name, line] of [['Journal', 'A day written up.'], ['Recipes', 'Soup on Sunday.']]) fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Home', `${name}.md`), `# ${name}\n\n${line}\n`);
  model = await startModel([]);
  await start();
  await oldLook();
  await go('Notes');
  const list = shell().locator('.notes-side');
  const note = shell().locator('.note-scroll .ProseMirror');
  const noteTabs = () => shell().locator('.work-tab').filter({ has: shell().locator('svg[data-app="notes"]') });
  const names = () => noteTabs().locator('.work-tab-label');
  // Clicking through three notes keeps to one tab, named after the note showing, in italics: the next one takes it.
  for (const [name, line] of [['Garden', 'Plant the tulips'], ['Journal', 'A day written up'], ['Recipes', 'Soup on Sunday']] as const) {
    await list.getByRole('button', { name, exact: true }).first().click();
    await expect(note).toContainText(line);
  }
  await expect(noteTabs()).toHaveCount(1);
  await expect(names()).toHaveText(['Recipes']);
  await expect(noteTabs().first()).toHaveAttribute('data-preview');
  // Typed in, Recipes keeps its tab; the next note chosen gets a temporary tab of its own.
  await note.click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' And bread.');
  await expect(noteTabs().first()).not.toHaveAttribute('data-preview');
  await list.getByRole('button', { name: 'Garden', exact: true }).first().click();
  await expect(note).toContainText('Plant the tulips');
  await expect(names()).toHaveText(['Recipes', 'Garden']);
  await expect(noteTabs().nth(1)).toHaveAttribute('data-preview');
  // Back on Recipes, choosing Journal takes the temporary tab rather than making a third.
  await work().getByRole('tab', { name: 'Recipes' }).click();
  await expect(note).toContainText('And bread.');
  await list.getByRole('button', { name: 'Journal', exact: true }).first().click();
  await expect(note).toContainText('A day written up');
  await expect(names()).toHaveText(['Recipes', 'Journal']);
  await shot('notes-temporary-tab');
});

test('Code keeps one tab per project: a project chosen from its list gets a tab of its own, named after it', async () => {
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
  // One icon for Code, with both projects in its list; choosing one goes back to it.
  await work().getByRole('tab', { name: 'Code, 2 open' }).click();
  await shell().getByRole('menuitemradio', { name: /offsite-planner/ }).click();
  await expect(shell().getByRole('tree', { name: 'Files in offsite-planner' })).toBeVisible();
  await expect(work().getByRole('tab', { name: 'Code, 2 open' })).toBeVisible();
});

test('documents chosen one after another from the Docs list each keep a tab, and in a space each is kept there', async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await makeSpace('Lisbon offsite');
  await tabsAt('Tabs on the left');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  // Docs opens on a document of its own choosing; the first one chosen takes that tab, the next gets its own.
  await go('Docs');
  const docs = shell().locator('.notes-side');
  await docs.getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(shell().locator('.doc-scroll')).toContainText('Three days in Lisbon');
  await docs.getByRole('button', { name: 'Budget notes', exact: true }).first().click();
  await expect(shell().locator('.doc-scroll')).toContainText('Rooms, travel and one dinner out.');
  await expect(work().getByRole('tab')).toHaveText(['Offsite plan', 'Budget notes']);
  await expect(work().getByRole('tab', { name: 'Budget notes' })).toHaveAttribute('aria-selected', 'true');
  // Opened in the space, each is the space's: closed, it is still listed there.
  const saved = () => (JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8')) as { items?: { label: string }[] }[])[0]?.items?.map((i) => i.label).sort() ?? [];
  await expect.poll(saved).toEqual(['Budget notes', 'Offsite plan']);
  await shell().locator('.work-tab', { hasText: 'Budget notes' }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Tab Budget notes' }).getByText('Close', { exact: true }).click();
  await expect(side.getByRole('list', { name: 'Also in Lisbon offsite' }).getByRole('button', { name: 'Budget notes' })).toBeVisible();
  await shot('space-two-documents');
});

test('Ctrl+L in the Browser with its View tab showing brings its tools back, with the address box ready', async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await go('Browser');
  await toolbar().getByRole('tab', { name: 'View', exact: true }).click();
  await expect(shell().getByRole('textbox', { name: 'Address or question' })).toBeHidden();
  await shell().keyboard.press('Control+l');
  await expect(toolbar().getByRole('tab', { name: 'Home', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(shell().getByRole('textbox', { name: 'Address or question' })).toBeFocused();
});

test('in a space, the Docs list narrows to what the space holds, and a document\'s menu adds it', async () => {
  model = await startModel([]);
  await start();
  await makeSpace('Lisbon offsite');
  await go('Docs');
  const docs = shell().locator('.notes-side');
  await docs.getByRole('button', { name: 'Offsite plan', exact: true }).click();
  await expect(shell().locator('.doc-scroll')).toContainText('Three days in Lisbon');
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toHaveAttribute('aria-selected', 'true');
  // Outside a space the list has nothing to narrow to.
  await expect(docs.getByRole('button', { name: /^Only / })).toHaveCount(0);
  await tabsAt('Tabs on the left');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  // A document is added to the space from the list, without opening it: the space holds it, with no tab.
  await docs.getByRole('button', { name: 'Budget notes', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Budget notes' }).getByText('Add to Lisbon offsite').click();
  await expect(side.getByRole('list', { name: 'Also in Lisbon offsite' }).getByRole('button', { name: 'Budget notes' })).toBeVisible();
  // One click narrows the list to the space, and the list says so; one click shows everything again.
  await docs.getByRole('button', { name: 'Only Lisbon offsite' }).click();
  await expect(docs.getByRole('button', { name: 'Budget notes', exact: true })).toBeVisible();
  await expect(docs.getByRole('button', { name: 'Offsite plan', exact: true })).toHaveCount(0);
  await expect(docs).toContainText('Lisbon offsite');
  await shot('space-list');
  await docs.getByRole('button', { name: 'Show every document' }).click();
  await expect(docs.getByRole('button', { name: 'Offsite plan', exact: true })).toBeVisible();
  // Taken out from the same menu.
  await docs.getByRole('button', { name: 'Budget notes', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Budget notes' }).getByText('Remove from Lisbon offsite').click();
  await expect(side.getByRole('list', { name: 'Also in Lisbon offsite' })).toHaveCount(0);
});

test("the Browser keeps a space of tabs for the window's space, and choosing one there chooses it for the window", async () => {
  model = await startModel([]);
  await start();
  await makeSpace('Lisbon offsite');
  await tabsAt('Tabs on the left');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  const browserSpace = () => shell().evaluate(() => {
    const s = JSON.parse(localStorage.getItem('mobius.browser.spaces') ?? '{}') as { spaces?: { id: string; name: string; project?: string }[]; current?: string };
    const now = s.spaces?.find((sp) => sp.id === s.current);
    return { names: (s.spaces ?? []).map((sp) => sp.name), current: now?.name ?? '', linked: Boolean(now?.project) };
  });
  // The window's space chosen: the Browser gets a space of that name, and it is the current one.
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  await expect(side.getByRole('button', { name: 'Space: Lisbon offsite' })).toBeVisible();
  await expect.poll(browserSpace).toEqual({ names: ['Personal', 'Lisbon offsite'], current: 'Lisbon offsite', linked: true });
  // Back at Everything the Browser is in its own space again; the project's space is kept.
  await side.getByRole('button', { name: 'Space: Lisbon offsite' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Everything').click();
  await expect.poll(browserSpace).toEqual({ names: ['Personal', 'Lisbon offsite'], current: 'Personal', linked: false });
  // In the two-row look, with the open work hidden, the Browser's own list is its Tabs, spaces and all. Chosen there, the project's space is
  // the window's too; Personal is Everything.
  await oldLook();
  await go('Browser');
  await shell().getByRole('button', { name: 'Hide open work' }).click();
  await expect(side).toHaveCount(0);
  const spaces = shell().getByRole('complementary', { name: 'Tabs' }).getByRole('group', { name: 'Spaces' });
  await spaces.getByRole('button', { name: 'Lisbon offsite', exact: true }).click();
  await shell().getByRole('button', { name: 'Show open work' }).click();
  await expect(side.getByRole('button', { name: 'Space: Lisbon offsite' })).toBeVisible();
  await shell().getByRole('button', { name: 'Hide open work' }).click();
  await spaces.getByRole('button', { name: 'Personal', exact: true }).click();
  await shell().getByRole('button', { name: 'Show open work' }).click();
  await expect(side.getByRole('button', { name: 'Space: Everything' })).toBeVisible();
});

test("in a space, the Sheets list narrows to the workbooks the space holds, and a workbook's menu adds it", async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'sheets', 'Offsite budget'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'sheets', 'Offsite budget', 'Budget.csv'), 'Item,Cost\nFlights,2400\nHotel,3100\n');
  model = await startModel([]);
  await start();
  await oldLook();
  await makeSpace('Lisbon offsite');
  await go('Sheets');
  const books = shell().locator('.sheets-side');
  await expect(books.getByRole('button', { name: /^Offsite budget/ })).toBeVisible();
  await expect(books.getByRole('button', { name: /^Only / })).toHaveCount(0);
  await tabsAt('Tabs on the left');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Lisbon offsite').click();
  // Narrowed before anything is added, the list says how a workbook gets in.
  await books.getByRole('button', { name: 'Only Lisbon offsite' }).click();
  await expect(books.getByRole('button', { name: /^Offsite budget/ })).toHaveCount(0);
  await expect(books).toContainText('No workbooks are in Lisbon offsite yet');
  await books.getByRole('button', { name: 'Show every workbook' }).click();
  // The workbook is open from before the space was chosen, so its tab is from outside. Added from the workbook's menu,
  // the space holds the workbook, whichever sheet shows, and the tab is the space's own.
  const tabOf = shell().locator('.work-tab', { hasText: 'Offsite budget' });
  await expect(tabOf).toHaveAttribute('data-outside', 'true');
  await books.getByRole('button', { name: /^Offsite budget/ }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Offsite budget' }).getByText('Add to Lisbon offsite').click();
  await expect(tabOf).not.toHaveAttribute('data-outside', 'true');
  await books.getByRole('button', { name: 'Only Lisbon offsite' }).click();
  await expect(books.getByRole('button', { name: /^Offsite budget/ })).toBeVisible();
  await shot('space-list-sheets');
  await books.getByRole('button', { name: /^Offsite budget/ }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Offsite budget' }).getByText('Remove from Lisbon offsite').click();
  await expect(books).toContainText('No workbooks are in Lisbon offsite yet');
});

test('a space is made, renamed, given rules and deleted from the switcher, with no app of its own', async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await tabsAt('Tabs on the left');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  const saved = () => { try { return JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8')) as { name: string; rules?: Record<string, string>; about?: string }[]; } catch { return []; } };
  // With no space yet the switcher is there, and makes the first one.
  await side.getByRole('button', { name: 'Space: Everything' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('New space…').click();
  const fresh = shell().getByRole('dialog', { name: 'New space' });
  await fresh.getByRole('textbox', { name: 'Space name' }).fill('Lisbon offsite');
  await fresh.getByRole('button', { name: 'Create' }).click();
  // The window goes to the space just made.
  await expect(side.getByRole('button', { name: 'Space: Lisbon offsite' })).toBeVisible();
  expect(saved().map((p) => p.name)).toEqual(['Lisbon offsite']);
  // Its settings: the name, what it is for, and how much Mobius may do in an app there.
  await side.getByRole('button', { name: 'Space: Lisbon offsite' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Space settings…').click();
  const settings = shell().getByRole('dialog', { name: 'Space settings' });
  await settings.getByRole('textbox', { name: 'Space name' }).fill('Lisbon 2027');
  await settings.getByRole('textbox', { name: 'Space name' }).press('Enter');
  await expect.poll(() => saved()[0]?.name).toBe('Lisbon 2027');
  // The sheet speaks of a space, not of a project.
  await expect(settings.getByRole('textbox', { name: 'Description' })).toHaveAttribute('placeholder', /^What this space is for/);
  await expect(settings.getByRole('region', { name: 'Rules for this space' })).toBeVisible();
  await settings.getByRole('textbox', { name: 'Description' }).fill('Three days, eight people.');
  await settings.getByRole('textbox', { name: 'Description' }).blur();
  await expect.poll(() => saved()[0]?.about).toBe('Three days, eight people.');
  await settings.getByRole('button', { name: 'Change' }).click();
  await settings.getByRole('combobox', { name: 'Docs in Lisbon 2027' }).selectOption({ index: 1 });
  await expect.poll(() => Object.keys(saved()[0]?.rules ?? {})).toEqual(['docs']);
  await shot('space-settings');
  await settings.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(side.getByRole('button', { name: 'Space: Lisbon 2027' })).toBeVisible();
  // Deleted from the same sheet, after a question; the window is at Everything again.
  await side.getByRole('button', { name: 'Space: Lisbon 2027' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Space settings…').click();
  await shell().getByRole('dialog', { name: 'Space settings' }).getByRole('button', { name: 'Delete space…' }).click();
  await shell().getByRole('alertdialog').getByRole('button', { name: 'Delete space' }).click();
  await expect(side.getByRole('button', { name: 'Space: Everything' })).toBeVisible();
  expect(saved()).toEqual([]);
});

test('Settings opened from an app with its own list keeps the open work in one column, with no tools drawn under it', async () => {
  mobius = await launch(fixture.origin + '/', { openMobius: false });
  await go('Tasks');
  const side = shell().getByRole('complementary', { name: 'Open work' });
  await expect(side).toHaveAttribute('data-in-dock', 'true');
  await shell().keyboard.press('Control+,');
  const sections = shell().getByRole('region', { name: 'Sections' });
  await expect(sections).toBeVisible();
  // At the head of the sections' own column, not in a second one beside it.
  await expect(shell().locator('.ui-panels[data-app="settings"] .work-side')).toBeVisible();
  await expect(side).toHaveCount(1);
  await expect.poll(async () => Math.round((await sections.boundingBox())!.x - (await side.boundingBox())!.x)).toBe(0);
  await expect(shell().getByRole('button', { name: 'Undo', exact: true })).toBeHidden();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await expect(side).toHaveAttribute('data-in-dock', 'true');
});

test('a page has one pin: pinned in the Browser its row in the open work is pinned, and Unpin there lets it go in both', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  model = await startModel([]);
  await start();
  await oldLook();
  await go('Browser');
  await shell().evaluate(async (url) => {
    const id = await window.mobius.browser.open(url);
    window.mobius.browser.pin?.(id!, true);
  }, `${fixture.origin}/`);
  const pins = () => shell().evaluate(() => window.mobius.browser.getState().then((b) => b.tabs.filter((t) => t.pinned).length));
  const pinnedRow = shell().locator('.work-tab[data-pinned]');
  await expect(pinnedRow).toHaveCount(1);
  await pinnedRow.getByRole('tab').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Unpin', exact: true }).click();
  await expect(pinnedRow).toHaveCount(0);
  await expect.poll(pins).toBe(0);
});
