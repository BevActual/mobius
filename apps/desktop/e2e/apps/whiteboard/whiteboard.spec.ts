import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, runTool, startFixture, type Fixture, type Launched, removeTestData, resizeWindow } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

type Item = { id: string; type: string; x?: number; y?: number; w?: number; text?: string; color?: string; from?: string; to?: string; route?: string; by?: string };
const IDEAS: { version: 1; items: Item[] } = {
  version: 1,
  items: [
    { id: 's1', type: 'sticky', x: 0, y: 0, w: 180, h: 180, color: 'yellow', text: 'Walkable' } as Item,
    { id: 's2', type: 'sticky', x: 220, y: 0, w: 180, h: 180, color: 'pink', text: 'Under $6k' } as Item,
    { id: 'b1', type: 'shape', shape: 'rect', x: 110, y: 260, w: 200, h: 100, color: 'white', text: 'Book by Friday' } as Item,
  ],
};
const THEMED = {
  version: 1,
  items: [
    { id: 't1', type: 'text', x: 0, y: -80, w: 300, h: 40, text: 'Must haves' },
    { ...IDEAS.items[0]!, color: 'green' },
    IDEAS.items[1],
    IDEAS.items[2],
    { id: 'a1', type: 'arrow', from: 's1', to: 'b1' },
  ],
};

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-canvas-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'boards', 'Offsite'), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(IDEAS));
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
function file() { return path.join(userData, 'workspace', 'boards', 'Offsite', 'Ideas.json'); }
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as { items: Item[] };
const board = (): Locator => shell().getByRole('application', { name: 'Whiteboard' });
const tools = (): Locator => shell().getByRole('toolbar', { name: 'Tools' });
/** A tool where it stands: in the bar, or with the Desk on at the foot of the board. */
const tool = (name: string): Locator => tools().or(foot()).getByRole('button', { name, exact: true });
const foot = (): Locator => shell().getByRole('toolbar', { name: 'On the board' });
/** What is for everyone at the board (Vote, Timer, Present) and Section: a button in the bar, or with the Desk on under More at the foot. */
async function press(name: string): Promise<void> {
  if (!(await foot().count())) { await shell().getByRole('button', { name, exact: true }).click(); return; }
  await foot().getByRole('button', { name: 'More' }).click();
  await shell().getByRole('menuitem', { name: new RegExp(`^${name}`) }).or(shell().getByRole('menuitemcheckbox', { name: new RegExp(`^${name}`) })).click();
}
/** With the Desk on an app's list opens over the page, from the name or by its key; elsewhere it stands at the left. */
async function openList(shown: Locator): Promise<Locator> {
  if (await shell().locator('.dk-back').count() && !(await shown.isVisible())) { await shell().keyboard.press('Alt+l'); }
  await expect(shown).toBeVisible();
  return shown;
}
/** The capsule beside what is chosen. */
const chosen = (): Locator => board().getByRole('toolbar', { name: 'Chosen' });
/** One of the capsule's choices, changed through its menu. */
async function pick(what: string, to: string): Promise<void> {
  await chosen().getByRole('button', { name: new RegExp(`^${what}: `) }).click();
  await shell().getByRole('menu', { name: what }).getByText(to, { exact: true }).click();
}
/** The Inspector, from the board's name in the bar. */
async function showInspector(): Promise<void> {
  await shell().locator('.one-file, .one-page').first().click();
  await shell().getByRole('menuitemcheckbox', { name: 'Inspector' }).click();
}

async function start(replies: ModelReply[] = [], empty = false): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  // By its name: the same with the Desk on, where no list stands at the left.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Ideas');
  await shell().getByRole('option', { name: /^Ideas/ }).first().click();
  if (empty) await expect(board()).toBeVisible(); else await expect(board().getByLabel('Sticky: Walkable')).toBeVisible();
}

/** A small flowchart: start, a step, a decision, then a database and a document, joined by arrows. */
const FLOW = {
  version: 1,
  items: [
    { id: 's1', type: 'sticky', x: -400, y: -300, w: 160, h: 160, color: 'yellow', text: 'Walkable' },
    { id: 'b1', type: 'shape', shape: 'pill', x: 0, y: 0, w: 180, h: 70, color: 'green', text: 'Order comes in' },
    { id: 'b2', type: 'shape', shape: 'data', x: 280, y: 0, w: 200, h: 80, color: 'white', text: 'Read the form' },
    { id: 'b3', type: 'shape', shape: 'diamond', x: 300, y: 180, w: 180, h: 130, color: 'yellow', text: 'In stock?' },
    { id: 'b4', type: 'shape', shape: 'database', x: 40, y: 380, w: 160, h: 110, color: 'blue', text: 'Stock list' },
    { id: 'b5', type: 'shape', shape: 'document', x: 560, y: 380, w: 180, h: 110, color: 'white', text: 'Invoice' },
    { id: 'a1', type: 'arrow', from: 'b1', to: 'b2' },
    { id: 'a2', type: 'arrow', from: 'b2', to: 'b3' },
    { id: 'a3', type: 'arrow', from: 'b3', to: 'b4', text: 'no', route: 'elbow' },
    { id: 'a4', type: 'arrow', from: 'b3', to: 'b5', text: 'yes', route: 'curve' },
  ],
};

test('flowchart shapes and arrows that turn square or curve, chosen for the arrow picked and kept in the file', async () => {
  fs.writeFileSync(file(), JSON.stringify(FLOW));
  await start();
  const line = (id: string) => board().locator('path.canvas-arrow').nth(FLOW.items.filter((x) => x.type === 'arrow').findIndex((x) => x.id === id));
  // The file's routes are drawn: an elbow in right angles, a curve as one.
  await expect(line('a3')).toHaveAttribute('d', /^M\S+ \S+[HV]\S+[HV]\S+[HV]\S+$/);
  await expect(line('a4')).toHaveAttribute('d', /C/);
  await expect(board().locator('.canvas-item[data-shape="database"] svg.canvas-diamond path')).toHaveCount(1);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'board-flowchart.png') }); }
  // The first arrow, picked: Route turns it to an elbow, then a curve, then straight again.
  await board().locator('.canvas-arrow-label').first().click();
  await expect(chosen().getByRole('button', { name: 'Route: Straight' })).toBeVisible();
  await pick('Route', 'Elbow');
  await expect.poll(() => saved().items.find((x) => x.id === 'a1') as Record<string, unknown>).toMatchObject({ route: 'elbow' });
  await pick('Route', 'Curved');
  await expect.poll(() => (saved().items.find((x) => x.id === 'a1') as { route?: string }).route).toBe('curve');
  await expect(line('a1')).toHaveAttribute('d', /C/);
  await pick('Route', 'Straight');
  await expect.poll(() => (saved().items.find((x) => x.id === 'a1') as { route?: string }).route).toBeUndefined();
  await expect(line('a1')).toHaveAttribute('d', /^M\S+ \S+L\S+ \S+$/);
  // A shape picked can become any of the flowchart's shapes.
  await board().getByLabel(/Order comes in/).first().click();
  await pick('Shape kind', 'Document');
  await expect.poll(() => (saved().items.find((x) => x.id === 'b1') as { shape?: string }).shape).toBe('document');
});

/** Drags with the mouse from the middle of one element to the middle of another (or by an offset). */
async function drag(from: Locator, to: Locator | { dx: number; dy: number }): Promise<void> {
  const a = (await from.boundingBox())!;
  const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  let end: { x: number; y: number };
  if ('dx' in to) end = { x: start.x + to.dx, y: start.y + to.dy };
  else { const b = (await to.boundingBox())!; end = { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
  await shell().mouse.move(start.x, start.y);
  await shell().mouse.down();
  await shell().mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 4 });
  await shell().mouse.move(end.x, end.y, { steps: 4 });
  await shell().mouse.up();
}

test('a board is stickies, shapes and arrows: added, written on, moved, joined, recolored and deleted, and kept as JSON', async () => {
  await start();
  // A new sticky where you double-click, written on at once.
  const box = (await board().boundingBox())!;
  await shell().mouse.dblclick(box.x + box.width - 120, box.y + box.height - 120);
  await shell().keyboard.type('Vegetarian lunch');
  await shell().keyboard.press('Escape');
  await expect.poll(() => saved().items.find((x) => x.id === 's3')).toMatchObject({ type: 'sticky', text: 'Vegetarian lunch', color: 'yellow' });

  // Moved by dragging; the arrow tool joins two items.
  const before = saved().items.find((x) => x.id === 's1')!;
  await drag(board().getByLabel('Sticky: Walkable'), { dx: 40, dy: 20 });
  await expect.poll(() => saved().items.find((x) => x.id === 's1')!.x).toBeGreaterThan(before.x! + 20);
  await tool('Arrow').click();
  await drag(board().getByLabel('Sticky: Under $6k'), board().getByLabel('Shape: Book by Friday'));
  await expect.poll(() => saved().items.filter((x) => x.type === 'arrow')).toMatchObject([{ id: 'a1', type: 'arrow', from: 's2', to: 'b1' }]);
  await chosen().getByRole('textbox', { name: 'Arrow label' }).fill('if yes');
  await expect.poll(() => saved().items.find((x) => x.id === 'a1')?.text).toBe('if yes');
  await expect(board().getByRole('button', { name: 'Arrow: if yes' })).toBeVisible();

  // A colour changes what is selected; Delete takes it away with its arrows.
  await board().getByLabel('Sticky: Under $6k').click();
  await chosen().getByRole('radio', { name: 'blue' }).click();
  await expect.poll(() => saved().items.find((x) => x.id === 's2')?.color).toBe('blue');
  await shell().keyboard.press('Delete');
  await expect.poll(() => saved().items.map((x) => x.id)).toEqual(['s1', 'b1', 's3']);
  // Undo puts it back with its arrow; redo takes it away again.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().items.map((x) => x.id)).toEqual(['s1', 's2', 'b1', 's3', 'a1']);
  await shell().keyboard.press('Control+Shift+z');
  await expect.poll(() => saved().items.map((x) => x.id)).toEqual(['s1', 'b1', 's3']);
  // Copy and paste make a copy beside it.
  await board().getByLabel('Sticky: Walkable').click();
  await shell().keyboard.press('Control+c');
  await shell().keyboard.press('Control+v');
  await expect.poll(() => saved().items.filter((x) => x.text === 'Walkable').length).toBe(2);

  // Tidy up lines everything up in a grid.
  await board().click({ position: { x: 40, y: 90 } });
  await shell().keyboard.press('Control+a');
  await chosen().getByRole('button', { name: 'Tidy up' }).click();
  await expect.poll(() => { const ys = saved().items.filter((x) => x.type === 'sticky' || x.type === 'shape').map((x) => x.y); return new Set(ys).size; }).toBeLessThan(3);

  // Written on again with a double-click.
  await board().getByLabel('Shape: Book by Friday').dblclick();
  await shell().getByRole('textbox', { name: 'Shape text' }).fill('Book by Thursday');
  await shell().keyboard.press('Escape');
  await expect.poll(() => saved().items.find((x) => x.id === 'b1')?.text).toBe('Book by Thursday');
});

test('Mobius sorting the board shows dashed, and is kept or discarded', async () => {
  await start([
    callsTool('files-write', { path: 'boards/Offsite/Ideas.json', content: JSON.stringify(THEMED) }),
    says(['Sorted into one theme, Must haves, and joined Walkable to the booking.']),
    callsTool('files-write', { path: 'boards/Offsite/Ideas.json', content: JSON.stringify({ ...THEMED, items: THEMED.items.slice(1) }) }),
    says(['Took the heading away.']),
  ]);
  await shell().getByRole('button', { name: 'Sort into themes' }).click();
  const log = shell().getByRole('log', { name: 'Conversation' });
  // Asked first, or with Show me first (the Desk's own start) shown at once.
  const allow = async () => {
    const asked = log.getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' });
    await expect(asked.or(board().getByRole('group', { name: "Mobius's change" })).first()).toBeVisible();
    if (await asked.count()) await asked.click();
  };
  await allow();
  await expect(log.locator('.msg.assistant')).toContainText('Must haves');
  await expect(board().getByLabel('Text: Must haves')).toHaveAttribute('data-proposed', 'true');
  await expect(board().getByLabel('Sticky: Walkable')).toHaveAttribute('data-proposed', 'true');
  await expect(board().getByLabel('Sticky: Under $6k')).not.toHaveAttribute('data-proposed', 'true');
  const change = board().getByRole('group', { name: "Mobius's change" });
  await expect(change).toContainText('Mobius changed 3 items here');
  await change.getByRole('button', { name: 'Keep' }).click();
  await expect(change).toBeHidden();
  expect(saved().items).toHaveLength(5);

  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Take the heading away');
  await composer.press('Enter');
  await allow();
  await expect(change).toContainText('Mobius took away one item');
  await expect(board().getByLabel('Text: Must haves')).toBeHidden();
  // Changed again since: putting it back would lose that too, so it says why and the change stays to decide on.
  const asLeft = fs.readFileSync(file(), 'utf8');
  fs.writeFileSync(file(), JSON.stringify({ ...JSON.parse(asLeft), later: true }));
  await change.getByRole('button', { name: 'Discard' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Not discarded. This changed again after that turn' })).toBeVisible();
  await expect(change).toBeVisible();
  fs.writeFileSync(file(), asLeft);
  await change.getByRole('button', { name: 'Discard' }).click();
  await expect.poll(() => saved().items.map((x) => x.id)).toEqual(['t1', 's1', 's2', 'b1', 'a1']);
  await expect(board().getByLabel('Text: Must haves')).toBeVisible();
});

test('the Inspector shows the picked item and changes its text and size', async () => {
  await start();
  await board().getByLabel('Sticky: Walkable').click();
  await showInspector();
  await shell().getByRole('complementary', { name: 'Inspector' }).getByRole('button', { name: 'All settings' }).click();
  const about = shell().getByLabel('About Sticky');
  await about.getByRole('textbox', { name: 'Text' }).fill('Walkable and quiet');
  await expect.poll(() => saved().items.find((x) => x.id === 's1')?.text).toBe('Walkable and quiet');
  await about.getByRole('spinbutton', { name: 'Width' }).fill('240');
  await expect.poll(() => saved().items.find((x) => x.id === 's1')?.w).toBe(240);
});

test('sections carry what is in them, items arrange and lock, arrows change style, pictures come in, and the board exports', async () => {
  // A section around the two stickies: moving it moves them too.
  fs.writeFileSync(file(), JSON.stringify({ version: 1, items: [{ id: 'f1', type: 'section', x: -40, y: -40, w: 500, h: 260, color: 'grey', text: 'Section' }, ...IDEAS.items, { id: 'a1', type: 'arrow', from: 's1', to: 'b1' }] }));
  await start();
  const item = (name: RegExp) => board().getByRole('button', { name });
  const section = item(/^Section: Section$/);
  await expect(section).toBeVisible();
  // The board stands still: opening fits it to the page.
  let s = await section.boundingBox();
  await expect.poll(async () => { const was = s; s = await section.boundingBox(); return JSON.stringify(was) === JSON.stringify(s); }, { intervals: [250] }).toBe(true);
  // Pressed in its margin, left of the first sticky.
  await shell().mouse.move(s!.x + 12, s!.y + 12);
  await shell().mouse.down();
  await shell().mouse.move(s!.x + 72, s!.y + 72, { steps: 6 });
  await shell().mouse.up();
  await expect.poll(() => saved().items.find((x) => x.id === 's1')!.x).not.toBe(0);
  expect(saved().items.find((x) => x.id === 'b1')!.x).toBe(110);

  // Right-click: Bring to front, then Lock; a locked sticky cannot be deleted.
  await item(/^Sticky: Walkable/).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Bring to front' }).click();
  await expect.poll(() => saved().items.filter((x) => x.type !== 'arrow').pop()!.id).toBe('s1');
  await item(/^Sticky: Walkable/).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Lock' }).click();
  await expect.poll(() => (saved().items.find((x) => x.id === 's1') as { locked?: boolean }).locked).toBe(true);
  await shell().keyboard.press('Delete');
  await expect(item(/^Sticky: Walkable/)).toBeVisible();

  // An arrow: dashed, with heads at both ends.
  await shell().keyboard.press('Escape');
  await board().locator('.canvas-arrow-label').first().click();
  await pick('Line', 'Dashed');
  await pick('Arrow heads', 'Both ends');
  await expect.poll(() => saved().items.find((x) => x.id === 'a1') as Record<string, unknown>).toMatchObject({ line: 'dashed', heads: 'both' });

  // A picture from this computer, kept beside the board.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYmBgQEAHgMCAeQnS0QAAAAASUVORK5CYII=', 'base64');
  const chooser = shell().waitForEvent('filechooser');
  await tool('Add picture').click();
  await (await chooser).setFiles({ name: 'map.png', mimeType: 'image/png', buffer: png });
  await expect.poll(() => saved().items.find((x) => x.type === 'image') as Record<string, unknown> | undefined).toMatchObject({ src: 'Ideas%20files/map.png' });
  expect(fs.existsSync(path.join(userData, 'workspace', 'boards', 'Offsite', 'Ideas files', 'map.png'))).toBe(true);
  await expect(board().locator('img.canvas-picture')).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'canvas-round.png') }); }

  // Export: an SVG drawing into Exports.
  await shell().getByRole('button', { name: /^(Export|Share)$/ }).click();
  await shell().getByRole('menuitem', { name: 'SVG drawing' }).click();
  await expect(shell().locator('.canvas-note')).toHaveText('Saved to Files, Exports › Ideas.svg');
  const svg = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Ideas.svg'), 'utf8');
  expect(svg).toContain('Walkable');
  expect(svg).toContain('data:image/png;base64');

  // The Section tool adds a new one, behind everything (first in the file).
  await press('Section');
  const box = await board().boundingBox();
  await board().click({ position: { x: box!.width - 120, y: box!.height - 80 } });
  await expect.poll(() => saved().items.filter((x) => x.type === 'section')).toHaveLength(2);
  expect(saved().items[0]!.type).toBe('section');
});

test('chosen notes become tasks with their days, one Undo takes them out, and a task leads back to its note', async () => {
  const items = [
    { id: 's1', type: 'sticky', x: 0, y: 0, w: 180, h: 180, color: 'yellow', text: 'Order\ncups by 2030-01-07' },
    { id: 's2', type: 'sticky', x: 220, y: 6, w: 180, h: 180, color: 'pink', text: '- Menu\n- Sign' },
    { id: 's3', type: 'sticky', x: 5000, y: 3000, w: 180, h: 180, color: 'blue', text: 'Far away' },
  ];
  fs.writeFileSync(file(), JSON.stringify({ version: 1, items }));
  const inbox = path.join(userData, 'workspace', 'tasks', 'Inbox.md');
  await start([], true);
  const item = (name: RegExp) => board().getByRole('button', { name });
  const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) }); } };
  const tasks = () => (fs.existsSync(inbox) ? fs.readFileSync(inbox, 'utf8') : '');

  await item(/^Sticky: Order/).click();
  await item(/^Sticky: - Menu/).click({ modifiers: ['Shift'] });
  await item(/^Sticky: Order/).click({ button: 'right' });
  await shot('board-make-tasks.png');
  await shell().getByRole('menuitem', { name: 'Make 3 tasks' }).click();
  const said = shell().locator('.ui-undo', { hasText: '3 tasks added to Inbox' });
  await expect(said).toBeVisible();
  await shot('board-tasks-made.png');
  expect(tasks()).toContain('Order cups (due 2030-01-07)');
  expect(tasks()).toContain('Menu');
  expect(tasks()).toContain('Sign');
  await said.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(tasks).not.toContain('- [ ]');

  // One note, from the capsule beside it.
  await shell().keyboard.press('Escape');
  await shell().getByRole('button', { name: 'Fit', exact: true }).click();
  await item(/^Sticky: Far away/).click();
  await chosen().getByRole('button', { name: 'Mobius…' }).click();
  await shell().getByRole('menuitem', { name: 'Make a task' }).click();
  await expect.poll(tasks).toContain('Far away');

  // From the task, the board comes back at that note: picked, and near enough to read.
  const open = async () => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
    await shell().keyboard.press('Enter');
    const page = shell().locator('.tasks-page');
    await (await openList(shell().getByRole('navigation', { name: 'Lists' }))).getByRole('button', { name: /^Inbox/ }).click();
    await page.getByRole('button', { name: 'Far away', exact: true }).hover();
    await page.getByRole('button', { name: 'Details for Far away' }).click();
    await shell().getByRole('complementary', { name: 'Details' }).getByRole('region', { name: 'From' }).getByRole('button', { name: /Ideas/ }).click();
  };
  await open();
  await expect(chosen()).toBeVisible();
  await expect(board().getByLabel('Zoom', { exact: true })).toHaveText('100%');
  await expect(item(/^Sticky: Far away/)).toBeInViewport();
  await shot('board-from-task.png');

  // A note taken away since: the board opens all the same.
  await shell().keyboard.press('Delete');
  await expect.poll(() => saved().items.map((x) => x.id)).toEqual(['s1', 's2']);
  await open();
  await expect(item(/^Sticky: Order/)).toBeVisible();
  await expect(chosen()).toHaveCount(0);
});

test('an empty board starts from a template', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, items: [] }));
  await start([], true);
  await board().getByRole('group', { name: 'Templates' }).getByRole('button', { name: 'Kanban' }).click();
  await expect.poll(() => saved().items.filter((x) => x.type === 'section').map((x) => x.text)).toEqual(['To do', 'Doing', 'Done']);
  await expect(board().getByRole('button', { name: /^Section: Doing$/ })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'canvas-template.png') }); }
});

test('a workshop: dot votes kept in the file, a timer, and the sections presented one at a time', async () => {
  fs.writeFileSync(file(), JSON.stringify({
    version: 1,
    items: [
      { id: 'f1', type: 'section', x: -40, y: -80, w: 520, h: 520, color: 'blue', text: 'Ideas' },
      { id: 'f2', type: 'section', x: 560, y: -80, w: 520, h: 520, color: 'green', text: 'Next steps' },
      ...IDEAS.items,
      { id: 's3', type: 'sticky', x: 620, y: 0, w: 180, h: 180, color: 'green', text: 'Book the venue' },
    ],
  }));
  await start();
  // Voting: each click is a dot; Shift-click takes one back; the dots are in the file for Mobius to read.
  await press('Vote');
  await expect(board().getByRole('group', { name: 'Voting' })).toBeVisible();
  const walkable = board().getByLabel('Sticky: Walkable');
  const cheap = board().getByLabel('Sticky: Under $6k');
  await cheap.click();
  await cheap.click();
  await cheap.click();
  await walkable.click();
  await cheap.click({ modifiers: ['Shift'] });
  await expect.poll(() => saved().items.filter((x) => (x as { votes?: number }).votes).map((x) => [x.id, (x as { votes?: number }).votes])).toEqual([['s1', 1], ['s2', 2]]);
  await expect(cheap.getByLabel('2 votes')).toBeVisible();
  // Voting does not move anything.
  expect(saved().items.find((x) => x.id === 's2')?.x).toBe(220);
  await showInspector();
  await expect(shell().getByRole('list', { name: 'Most votes' }).getByRole('listitem')).toHaveText(['Under $6k2', 'Walkable1']);

  // A timer for the room: it counts down, pauses and stops.
  if (await foot().count() || !(await shell().locator('.dk-back').count())) await press('Timer'); else await board().getByRole('group', { name: 'Voting' }).getByRole('button', { name: 'Timer' }).click();
  await shell().getByRole('menuitem', { name: '3 minutes' }).click();
  const timer = shell().getByRole('timer');
  await expect(timer).toHaveAttribute('aria-label', /^Timer, 2:5\d left$/);
  await timer.getByRole('button', { name: 'Pause' }).click();
  await expect(timer).toHaveAttribute('aria-label', /paused$/);
  await timer.getByRole('button', { name: 'Stop timer' }).click();
  await expect(timer).toHaveCount(0);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'board-votes.png') }); }

  await board().getByRole('group', { name: 'Voting' }).getByRole('button', { name: 'Clear votes' }).click();
  await expect.poll(() => saved().items.some((x) => 'votes' in x)).toBe(false);
  await board().getByRole('group', { name: 'Voting' }).getByRole('button', { name: 'Done' }).click();

  // Present: one section at a time, in order, with the arrow keys; Esc stops.
  await press('Present');
  const showing = board().getByRole('group', { name: 'Presenting' });
  await expect(showing).toContainText('Ideas1 of 2');
  const ideas = (await board().getByRole('button', { name: 'Section: Ideas' }).boundingBox())!;
  const view = (await board().boundingBox())!;
  // The section fills the view (its longer side, less a margin) and sits in the middle.
  expect(Math.max(ideas.width / view.width, ideas.height / view.height)).toBeGreaterThan(0.8);
  expect(Math.abs(ideas.x + ideas.width / 2 - (view.x + view.width / 2))).toBeLessThan(4);
  await shell().keyboard.press('ArrowRight');
  await expect(showing).toContainText('Next steps2 of 2');
  await expect(showing.getByRole('button', { name: 'Next section' })).toBeDisabled();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'board-present.png') }); }
  await shell().keyboard.press('Escape');
  await expect(showing).toBeHidden();
  // Nothing moved while presenting.
  expect(saved().items.find((x) => x.id === 's3')?.x).toBe(620);
});

test('the bar, the capsule beside a note and the list: every tool has a place, sections are gone to, and Mobius is asked about a note', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, items: [
    { id: 'f1', type: 'section', x: -40, y: -80, w: 520, h: 320, color: 'blue', text: 'Ideas' },
    { id: 'f2', type: 'section', x: 2400, y: -80, w: 520, h: 320, color: 'green', text: 'Next steps' },
    ...IDEAS.items,
  ] }));
  await start([says(['Added three.'])]);
  // Every tool has its place, by name: in the bar, or at the foot with sections under More.
  const atFoot = (await foot().count()) > 0;
  for (const name of ['Select', 'Sticky note', 'Shape', 'Text', ...(atFoot ? [] : ['Section']), 'Arrow', 'Pen', 'Add picture']) await expect(tool(name)).toBeVisible();
  await expect(tool('Select')).toHaveAttribute('aria-pressed', 'true');
  // The list holds this board's sections and how much is in each; one goes to it and picks it.
  const side = shell().getByRole('complementary', { name: 'Boards' }).or(shell().locator('.notes-side')).first();
  await expect(await openList(side)).toContainText('On this board');
  await side.getByRole('button', { name: /^Next steps/ }).click();
  await expect(board().getByRole('button', { name: 'Section: Next steps' })).toHaveAttribute('data-selected', 'true');
  const at = (await board().getByRole('button', { name: 'Section: Next steps' }).boundingBox())!, view = (await board().boundingBox())!;
  expect(Math.abs(at.x + at.width / 2 - (view.x + view.width / 2))).toBeLessThan(4);
  // The capsule stands clear of what is chosen and inside the board.
  await (await openList(side)).getByRole('button', { name: /^Ideas\s*2/ }).click();
  if (atFoot && await side.isVisible()) await shell().keyboard.press('Alt+l');
  const note = board().getByLabel('Sticky: Walkable');
  await note.click();
  await expect(chosen().getByRole('radio', { name: 'yellow' })).toBeChecked();
  const n = (await note.boundingBox())!, c = (await chosen().boundingBox())!;
  expect(c.y >= n.y + n.height || c.y + c.height <= n.y).toBe(true);
  expect(c.x).toBeGreaterThanOrEqual((await board().boundingBox())!.x);
  // Vote beside a note gives it a dot, Shift-click takes it back.
  await chosen().getByRole('button', { name: 'Vote' }).click();
  await expect.poll(() => (saved().items.find((x) => x.id === 's1') as { votes?: number }).votes).toBe(1);
  await chosen().getByRole('button', { name: 'Vote' }).click({ modifiers: ['Shift'] });
  await expect.poll(() => (saved().items.find((x) => x.id === 's1') as { votes?: number }).votes).toBeUndefined();
  // The bar's undo takes the last change back.
  await chosen().getByRole('radio', { name: 'green' }).click();
  await expect.poll(() => saved().items.find((x) => x.id === 's1')?.color).toBe('green');
  await shell().getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => saved().items.find((x) => x.id === 's1')?.color).toBe('yellow');
  // The shape and color a tool will draw with are chosen while it is in hand; the capsule beside the note steps aside.
  await board().focus();
  await shell().keyboard.press('r');
  await expect(chosen()).toBeHidden();
  const paint = atFoot ? foot() : board().getByRole('group', { name: 'Tool settings' });
  if (atFoot) { await paint.getByRole('button', { name: /^Shape kind/ }).click(); await shell().getByRole('menuitemcheckbox', { name: 'Oval' }).click(); } else await paint.getByRole('radio', { name: 'Oval' }).click();
  await paint.getByRole('radio', { name: 'pink' }).click();
  await board().click({ position: { x: view.width - 160, y: 200 } });
  await expect.poll(() => saved().items.find((x) => x.type === 'shape' && x.id !== 'b1') as Record<string, unknown> | undefined).toMatchObject({ shape: 'ellipse', color: 'pink' });
  await shell().keyboard.press('Escape');
  // Mobius… asks about the chosen note.
  await note.click();
  await chosen().getByRole('button', { name: 'Mobius…' }).click();
  await shell().getByRole('menuitem', { name: 'More ideas like this' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' })).toContainText('add three sticky notes beside “Walkable” (s1)');
  // A ready-made layout, from under the board's name.
  await shell().locator('.one-file, .one-page').first().click();
  await shell().getByRole('menuitem', { name: 'Add a layout…' }).click();
  await shell().getByRole('menuitem', { name: /^Kanban/ }).click();
  await expect.poll(() => saved().items.filter((x) => x.type === 'section').length).toBe(5);
});

test('a sketch held still becomes the real thing: a box, an arrow between notes, a section around them; and a pasted list becomes notes', async () => {
  await start();
  await shell().getByRole('button', { name: 'Close Mobius' }).click();
  const at = async (l: Locator) => { const b = (await l.boundingBox())!; return { x: b.x, y: b.y, w: b.width, h: b.height, cx: b.x + b.width / 2, cy: b.y + b.height / 2 }; };
  /** Draws through the points, rests until it has become something, and lets go. */
  const sketch = async (points: [number, number][], says: string | null) => {
    await shell().mouse.move(...points[0]!);
    await shell().mouse.down();
    for (const p of points.slice(1)) await shell().mouse.move(...p, { steps: 8 });
    if (says) await expect(board().getByRole('status').filter({ hasText: says })).toBeAttached();
    await shell().mouse.up();
  };
  const pen = async () => { await board().focus(); await shell().keyboard.press('p'); await expect(tool('Pen')).toHaveAttribute('aria-pressed', 'true'); };
  await pen();
  const view = await at(board()), one = await at(board().getByLabel('Sticky: Walkable')), two = await at(board().getByLabel('Sticky: Under $6k'));
  // A rough box in the empty corner is a box; let go without resting, the same stroke stays a pen line.
  const x = view.x + 60, y = view.y + 110;
  const box: [number, number][] = [[x, y], [x + 140, y + 4], [x + 137, y + 82], [x + 3, y + 80], [x + 2, y + 5]];
  await sketch(box, 'Box');
  await expect.poll(() => saved().items.at(-1) as Record<string, unknown>).toMatchObject({ type: 'shape', shape: 'rect', color: 'yellow' });
  await expect(tool('Pen')).toHaveAttribute('aria-pressed', 'true');
  await sketch(box.map(([a, b]): [number, number] => [a, b + 130]), null);
  await expect.poll(() => saved().items.at(-1)?.type).toBe('ink');
  await shell().keyboard.press('Control+z');
  // From one note to the other: an arrow joined to both.
  await sketch([[one.x + one.w - 20, one.cy], [two.x + 20, two.cy + 4]], 'Arrow');
  await expect.poll(() => saved().items.find((i) => i.type === 'arrow')).toMatchObject({ from: 's1', to: 's2' });
  // A loop around both: a section that holds them.
  const cx = (one.x + two.x + two.w) / 2, cy = one.cy, rx = (two.x + two.w - one.x) / 2 + 20, ry = one.h / 2 + 14;
  await sketch(Array.from({ length: 25 }, (_, i): [number, number] => [cx + rx * Math.cos((i / 25) * 2 * Math.PI), cy + ry * Math.sin((i / 25) * 2 * Math.PI)]), 'Section around');
  await expect.poll(() => saved().items[0]?.type).toBe('section');
  await expect(await openList(shell().locator('.notes-side'))).toContainText('On this board');
  await board().focus();

  // Words pasted from anywhere: a heading is a section, each line a note, all chosen.
  await shell().keyboard.press('Escape');
  const paste = (text: string) => board().evaluate((el, t) => { const d = new DataTransfer(); d.setData('text/plain', t); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, text);
  await paste('Went well:\n- Food\n- Talks\n- Venue');
  await expect.poll(() => saved().items.filter((i) => ['Food', 'Talks', 'Venue'].includes(i.text ?? '')).length).toBe(3);
  await expect(board().getByRole('button', { name: 'Section: Went well' })).toBeVisible();
  await expect(chosen()).toContainText('3 selected');
});

test('with no board open, the boards stand there as pictures; All boards shows them again over an open one', async () => {
  await start();
  await runTool(shell(), await foot().count() ? 'Boards as pictures' : 'All boards');
  const wall = shell().getByRole('group', { name: 'Your boards' });
  await expect(wall.getByRole('button', { name: /^Ideas/ }).locator('img')).toBeVisible();
  await wall.getByRole('button', { name: /^Ideas/ }).click();
  await expect(board().getByLabel('Sticky: Walkable')).toBeVisible();
});

test('with the Desk on, the tools are at the foot, a note says who wrote it, and things to do are found when asked for', async () => {
  const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) }); } };
  const note = (id: string, x: number, y: number, color: string, text: string, by?: string) => ({ id, type: 'sticky', x, y, w: 200, h: 170, color, text, ...(by ? { by } : {}) });
  fs.writeFileSync(file(), JSON.stringify({ version: 1, items: [
    { id: 'c1', type: 'section', x: 0, y: 0, w: 440, h: 380, color: 'grey', text: 'Kept us going' }, { id: 'c2', type: 'section', x: 560, y: 0, w: 440, h: 380, color: 'grey', text: 'Slowed us down' }, { id: 'c3', type: 'section', x: 1120, y: 0, w: 440, h: 380, color: 'grey', text: 'To do' },
    note('s1', 0, 0, 'yellow', 'Walkable', 'Priya'), note('s2', 220, 0, 'green', 'Demo day', 'Tom'), note('s3', 0, 190, 'green', 'Everyone brought one idea'), note('s4', 560, 0, 'pink', 'Three rooms, one key', 'Lena'), note('s5', 780, 0, 'pink', 'Slides after dinner', 'Tom'),
    note('s6', 560, 190, 'pink', 'Get a second key cut by Friday', 'Nora'), note('s7', 1120, 0, 'blue', 'Book two nights', 'Priya'), { id: 'b1', type: 'shape', shape: 'pill', x: 840, y: 480, w: 240, h: 120, color: 'white', text: 'Pick a wet weather room' },
    { id: 'a1', type: 'arrow', from: 's6', to: 'b1', route: 'curve' }, { id: 'i1', type: 'ink', color: 'ink', points: [[40, 560], [90, 470], [150, 590], [210, 480], [280, 540]] },
  ] }));
  deskFrom(userData);
  await start();
  await shell().evaluate(() => localStorage.setItem('mobius.share.from', 'Ada'));
  await expect(foot().getByRole('button')).toHaveCount(8);
  await expect(tools().getByRole('button', { name: 'Sticky note' })).toHaveCount(0);
  await expect(shell().getByRole('button', { name: 'Vote', exact: true })).toHaveCount(0);
  await expect(board().getByLabel('Sticky: Walkable, by Priya')).toContainText('Priya');
  await shot('board-desk.png');

  // Asked for, what is to be done is read from the notes: a day, and what lies under To do. Nothing goes to Tasks before Add.
  await foot().getByRole('button', { name: 'More' }).click();
  await shell().getByRole('menuitem', { name: /^Find things to do/ }).click();
  const found = board().getByRole('region', { name: 'Things to do' });
  await expect(found.getByRole('listitem')).toHaveCount(2);
  await expect(found).toContainText('7 notes, 2 things to do');
  await expect(found).toContainText('Get a second key cut');
  await shot('board-desk-todo.png');
  await found.getByRole('button', { name: 'Add to Tasks' }).click();
  await expect(shell().getByText('2 tasks added to Inbox')).toBeVisible();
  await expect(found).toHaveCount(0);

  // The note in hand has its colors after the tools, and is put down with the name of who wrote it.
  await foot().getByRole('button', { name: 'Sticky note' }).click();
  await foot().getByRole('radio', { name: 'purple' }).click();
  await expect(foot().getByRole('button', { name: 'Sticky note' })).toHaveAttribute('aria-pressed', 'true');
  await shot('board-desk-note.png');
  // Under To do, where nothing is: a press on the drawing at the left would choose that instead.
  const todo = (await board().getByLabel('Section: To do').boundingBox())!;
  await shell().mouse.click(todo.x + todo.width / 2, todo.y + todo.height * 1.35);
  await shell().keyboard.type('Bring a second key');
  await shell().keyboard.press('Escape');
  await expect(board().getByLabel('Sticky: Bring a second key, by you')).toContainText('You');
  await expect.poll(() => saved().items.find((x) => x.text === 'Bring a second key')).toMatchObject({ color: 'purple', by: 'Ada' });
  await shot('board-desk-chosen.png');

  // An arrow runs as its setting at the foot says.
  await foot().getByRole('button', { name: 'Arrow' }).click();
  await expect(foot().getByRole('button', { name: 'Route: Curved' })).toBeVisible();
  const from = (await board().getByLabel('Sticky: Walkable').boundingBox())!, to = (await board().getByLabel('Sticky: Three rooms').boundingBox())!;
  await shell().mouse.move(from.x + 30, from.y + 60);
  await shell().mouse.down();
  await shell().mouse.move(to.x + 30, to.y + 60, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => saved().items.find((x) => x.from === 's1')).toMatchObject({ to: 's4', route: 'curve' });

  // Shapes, the timer, voting and the inspector are all still at hand.
  await foot().getByRole('button', { name: 'Shape', exact: true }).click();
  await expect(foot().getByRole('button', { name: 'Shape kind: Box' })).toBeVisible();
  await shot('board-desk-shape.png');
  await foot().getByRole('button', { name: 'More' }).click();
  await shell().getByRole('menuitem', { name: 'Timer…' }).click();
  await shell().getByRole('menuitem', { name: '5 minutes', exact: true }).click();
  await expect(shell().getByRole('timer')).toBeVisible();
  await foot().getByRole('button', { name: 'More' }).click();
  await shot('board-desk-more.png');
  await shell().getByRole('menuitemcheckbox', { name: 'Vote' }).click();
  await expect(foot()).toHaveCount(0);
  await shell().getByRole('group', { name: 'Voting' }).getByRole('button', { name: 'Done' }).click();
  await expect(foot()).toBeVisible();
  await board().getByLabel('Sticky: Walkable').click();
  await showInspector();
  // The card has what a note is changed by most; its exact place and size are behind All settings.
  const noteCard = shell().getByRole('group', { name: 'This note' });
  await expect(noteCard).toContainText('By Priya');
  await noteCard.getByRole('radio', { name: 'Blue' }).click();
  await expect.poll(() => saved().items.find((x) => x.id === 's1')).toMatchObject({ color: 'blue' });
  await shot('board-desk-inspector.png');
  await noteCard.getByRole('button', { name: 'All settings' }).click();
  await expect(shell().getByLabel('About Sticky')).toContainText('Priya');
  await shell().getByRole('button', { name: 'Fewer settings' }).click();
  await shell().keyboard.press('Escape');

  // In a small window everything at the foot is still there and stands clear of the zoom.
  await shell().getByRole('button', { name: 'Close Mobius' }).click();
  await shot('board-desk-wide.png');
  if (process.env.MOBIUS_SCREENS) { await shell().emulateMedia({ colorScheme: 'dark' }); await shot('board-desk-dark.png'); await shell().emulateMedia({ colorScheme: 'light' }); }
  for (const width of [1000, 720]) {
    await resizeWindow(mobius!.app, width, 760);
    await expect.poll(() => shell().evaluate(() => window.innerWidth)).toBe(width);
    await board().getByRole('button', { name: 'Fit' }).click();
    await shot(`board-desk-${width}.png`);
    await foot().getByRole('button', { name: 'Shape', exact: true }).click();
    const tools = (await foot().boundingBox())!, zoom = (await board().getByRole('group', { name: 'View' }).boundingBox())!;
    expect(tools.x).toBeGreaterThanOrEqual(0);
    expect(tools.x + tools.width).toBeLessThanOrEqual(width);
    expect(zoom.x + zoom.width <= tools.x || zoom.y + zoom.height <= tools.y).toBe(true);
    await shot(`board-desk-${width}-shape.png`);
    await shell().keyboard.press('Escape');
  }
});

/** Four steps in a row, and the arrow back from the last to the first. */
const LOOP = {
  version: 1,
  items: [
    ...['Plan', 'Build', 'Try', 'Learn'].map((text, i) => ({ id: `s${i}`, type: 'sticky', x: i * 250, y: 0, w: 160, h: 160, color: ['yellow', 'green', 'blue', 'pink'][i], text })),
    ...[0, 1, 2].map((i) => ({ id: `a${i}`, type: 'arrow', from: `s${i}`, to: `s${i + 1}`, route: 'curve' })),
    { id: 'back', type: 'arrow', from: 's3', to: 's0', text: 'again', route: 'curve' },
  ],
};
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}.png`) }); } };
const startLoop = async () => {
  fs.writeFileSync(file(), JSON.stringify(LOOP));
  await start([], true);
  await expect(board().getByLabel('Sticky: Learn')).toBeVisible();
  await shell().getByRole('button', { name: 'Fit', exact: true }).click();
};

test('an arrow goes around the notes in its way, is pulled aside by its middle, and its label is one step of undo', async () => {
  await startLoop();
  const label = board().locator('.canvas-arrow-label', { hasText: 'again' });
  const top = async () => (await board().getByLabel('Sticky: Build').boundingBox())!;
  await expect.poll(async () => { const l = (await label.boundingBox())!; return l.y + l.height / 2 < (await top()).y; }).toBe(true);
  await shot('whiteboard-loop');
  // Pulled under the notes by its middle, and back with one undo.
  const from = (await label.boundingBox())!, note = await top();
  await shell().mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(from.x + from.width / 2, note.y + note.height + 90, { steps: 6 });
  await shell().mouse.up();
  await expect.poll(() => (saved().items.find((x) => x.id === 'back') as { bend?: number[] }).bend?.[1] ?? 0).toBeGreaterThan(80);
  expect((await label.boundingBox())!.y).toBeGreaterThan(note.y + note.height);
  await shot('whiteboard-loop-pulled');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => (saved().items.find((x) => x.id === 'back') as { bend?: number[] }).bend).toBeUndefined();
  // A label typed letter by letter goes with one undo, still in the field.
  await label.click();
  const field = chosen().getByRole('textbox', { name: 'Arrow label' });
  await field.click();
  await field.press('Control+a');
  await field.pressSequentially('and round');
  await expect.poll(() => saved().items.find((x) => x.id === 'back')!.text).toBe('and round');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().items.find((x) => x.id === 'back')!.text).toBe('again');
  await expect(field).toHaveValue('again');
});

test('the empty board has a menu: a note where it was pressed, paste and select all', async () => {
  await startLoop();
  const area = (await board().boundingBox())!, at = { x: area.x + 120, y: area.y + 140 };
  const menu = shell().getByRole('menu', { name: 'Board' });
  const ask = async (entry: string) => { await expect(menu).toHaveCount(0); await shell().mouse.click(at.x, at.y, { button: 'right' }); await menu.getByRole('menuitem', { name: new RegExp(`^${entry}`) }).click(); };
  await shell().mouse.click(at.x, at.y, { button: 'right' });
  await expect(menu).toBeVisible();
  await shot('whiteboard-board-menu');
  await shell().keyboard.press('Escape');
  await ask('Select all');
  await expect(board().getByRole('toolbar', { name: 'Chosen' })).toBeVisible();
  await ask('Add a sticky note');
  await shell().keyboard.type('Here');
  await shell().keyboard.press('Escape');
  await expect.poll(() => saved().items.some((x) => x.text === 'Here')).toBe(true);
  const box = (await board().getByLabel('Sticky: Here').boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - at.x)).toBeLessThan(30);
  await shell().context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await shell().evaluate(() => navigator.clipboard.writeText('Milk\nBread'));
  at.y += area.height / 2; // The note is where it was pressed: below the others now.
  await ask('Paste');
  await expect.poll(() => saved().items.filter((x) => x.text === 'Milk' || x.text === 'Bread').length).toBe(2);
});

test('a sketch goes on a slide as a picture, from what is chosen, from Share and from From Mobius', async () => {
  const deck = path.join(userData, 'workspace', 'slides', 'Talks', 'Review.md');
  fs.mkdirSync(path.dirname(deck), { recursive: true });
  fs.writeFileSync(deck, '# Review\n\n---\n\n## How we work\n');
  await startLoop();
  await shell().mouse.click((await board().boundingBox())!.x + 120, (await board().boundingBox())!.y + 140);
  await shell().keyboard.press('Control+a');
  await board().getByLabel('Sticky: Build').click({ button: 'right' });
  await expect(shell().getByRole('menuitem', { name: 'Use the words in…' })).toBeVisible();
  await shell().getByRole('menuitem', { name: 'Use as a picture in…' }).click();
  await shot('whiteboard-use-in');
  await expect(shell().getByRole('dialog')).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('dialog')).toHaveCount(0);
  await shell().getByRole('button', { name: 'Share', exact: true }).click();
  await shell().getByRole('menuitem', { name: /^Use in…/ }).click();
  await expect(shell().getByRole('dialog')).toBeVisible();
  await shell().keyboard.press('Escape');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Review');
  await shell().getByRole('option', { name: /^Review/ }).first().click();
  await shell().getByRole('button', { name: /^Slide 2: How we work/ }).click();
  await shell().getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Picture from Mobius…' }).click();
  const picker = shell().getByRole('dialog', { name: 'From Mobius' });
  await shot('whiteboard-from-mobius');
  await picker.getByRole('option', { name: /^Ideas/ }).dblclick();
  await expect.poll(() => fs.readFileSync(deck, 'utf8')).toMatch(/"picture".*Ideas\.png/);
  // Whole, under the title: the slide's own place for a picture would cut two notes off.
  await expect(shell().locator('.slides-canvas img.slide-box-picture')).toBeVisible();
  await shot('whiteboard-on-a-slide');
});
