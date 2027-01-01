import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

const HOME = {
  version: 1,
  styles: [{ name: 'Ink', color: '#1d1d1f' }],
  frames: [{ id: 'f1', name: 'Home', x: 0, y: 0, w: 393, h: 852, fill: '#ffffff', radius: 30, children: [
    { id: 'n1', type: 'text', name: 'Title', x: 24, y: 96, w: 345, h: 40, text: 'Lisbon offsite', size: 32, weight: 700, color: 'style:Ink' },
    { id: 'n2', type: 'rect', name: 'Card', x: 24, y: 160, w: 345, h: 180, fill: '#f2f2f7', radius: 20 },
  ] }],
};
const DARK = { ...HOME, styles: [...HOME.styles, { name: 'Night', color: '#000000' }], frames: [...HOME.frames, { ...HOME.frames[0]!, id: 'f2', name: 'Home — Dark', x: 473, fill: 'style:Night', children: [{ ...HOME.frames[0]!.children[0]!, id: 'n3', color: '#ffffff' }] }] };

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  lastSaved = undefined;
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-design-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'designs', 'Trip app'), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(HOME));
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
function file() { return path.join(userData, 'workspace', 'designs', 'Trip app', 'Home.json'); }
// The app may be part-way through writing the file: then the last whole read stands, and a poll asks again.
let lastSaved: typeof HOME | undefined;
const saved = (): typeof HOME => {
  try { lastSaved = JSON.parse(fs.readFileSync(file(), 'utf8')) as typeof HOME; } catch (e) { if (!lastSaved) throw e; }
  return lastSaved;
};
const canvas = (): Locator => shell().getByRole('application', { name: 'Canvas' });
/** The settings of what is chosen, in a card beside it. */
const inspector = (): Locator => shell().getByRole('complementary', { name: 'Inspector' });

/** Assets, from the design's own menu: they open over the canvas, and go once one is placed. */
const assets = (): Locator => shell().getByRole('dialog', { name: 'Assets' });
const openAssets = async () => { if (!(await assets().isVisible())) await runTool(shell(), 'Assets'); await expect(assets()).toBeVisible(); };
/** The design's colors, where the settings stand with nothing picked. */
const openColors = async () => { await runTool(shell(), 'Colors'); await expect(inspector()).toBeVisible(); };
/** Puts Mobius away, so the frame and the card beside it both have room. */
const closeMobius = async () => { await shell().getByRole('button', { name: 'Close Mobius' }).click(); await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeHidden(); };
const KEPT = { 'mobius.layout.design.edit': { size: {}, shown: {}, kept: { layers: true } }, 'mobius.design.allSettings': '1' };
async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  // As someone who works with Layers open and every setting showing (design-desk.spec.ts has it as it comes).
  mobius = await launch(fixture.origin + '/', { userData, stored: KEPT, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  // Room for the whole toolbar: in a narrow window its controls move into the ⋯ menu.
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Design');
  await shell().keyboard.press('Enter');
  await expect(canvas().getByLabel('Frame Home')).toBeVisible();
}

test('a design open has the room: the list of designs steps aside, and Ctrl+\\ brings it back', async () => {
  await start();
  const list = shell().getByRole('dialog', { name: 'All designs' }).getByRole('button', { name: 'Home', exact: true });
  await expect(canvas()).toBeVisible();
  await expect(list).toBeHidden();
  // Layers has the left dock to itself; the canvas is as wide as before, since the two shared that dock.
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); console.log('layers', JSON.stringify(await shell().locator('.ui-panel[data-panel="layers"]').boundingBox())); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'design-studio.png') }); }
  await shell().keyboard.press('Control+\\');
  await expect(list).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); console.log('layers with list', JSON.stringify(await shell().locator('.ui-panel[data-panel="layers"]').boundingBox())); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'design-studio-list.png') }); }
});

test('a design is frames of layers: selected, changed in the inspector, added and deleted, and kept as JSON', async () => {
  await start();
  await shell().getByRole('tree', { name: 'Frames and layers' }).getByRole('button', { name: 'Title', exact: true }).click();
  await expect(inspector()).toContainText('passes AA');
  await inspector().getByRole('textbox', { name: 'Text', exact: true }).fill('Porto offsite');
  await inspector().getByRole('textbox', { name: 'Y', exact: true }).fill('120');
  await inspector().getByRole('textbox', { name: 'Y', exact: true }).press('Enter');
  await expect.poll(() => saved().frames[0]!.children[0]).toMatchObject({ text: 'Porto offsite', y: 120 });
  await expect(canvas().getByLabel('Text Title')).toHaveText('Porto offsite');

  // A tool pressed twice puts one in the middle.
  await runTool(shell(), 'Ellipse');
  await runTool(shell(), 'Ellipse');
  await expect.poll(() => saved().frames[0]!.children.map((c) => c.type)).toEqual(['text', 'rect', 'ellipse']);
  await inspector().getByRole('button', { name: 'Delete layer' }).click();
  await expect.poll(() => saved().frames[0]!.children).toHaveLength(2);
  await runTool(shell(), 'Frame');
  await runTool(shell(), 'Frame');
  await expect.poll(() => saved().frames.map((f) => [f.name, f.x])).toEqual([['Home', 0], ['Frame 2', 473]]);
});

test('a dark version from Mobius shows dashed, and is kept or discarded', async () => {
  await start([
    callsTool('files-write', { path: 'designs/Trip app/Home.json', content: JSON.stringify(DARK) }),
    says(['Added Home — Dark, using a new Night style. Text contrast passes AA.']),
    callsTool('files-write', { path: 'designs/Trip app/Home.json', content: JSON.stringify({ ...DARK, frames: [DARK.frames[0], { ...DARK.frames[1], name: 'Home — Dim' }] }) }),
    says(['Renamed it.']),
  ]);
  // With Mobius open beside the page the canvas is narrow; a bigger window keeps the change bar clear of the inspector.
  await resizeWindow(mobius!.app, 1440, 900);
  await shell().getByRole('button', { name: 'Make a dark version' }).click();
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant')).toContainText('Night style');
  await expect(canvas().getByLabel('Frame Home — Dark')).toHaveAttribute('data-proposed', 'true');
  await expect(canvas().getByLabel('Frame Home', { exact: true })).not.toHaveAttribute('data-proposed', 'true');
  const change = canvas().getByRole('group', { name: "Mobius's change" });
  await expect(change).toContainText('Mobius changed 2 layers here');
  await change.getByRole('button', { name: 'Keep' }).click();
  await expect(change).toBeHidden();
  expect(saved().frames).toHaveLength(2);

  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Call it Dim');
  await composer.press('Enter');
  await log.getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(canvas().getByLabel('Frame Home — Dim')).toHaveAttribute('data-proposed', 'true');
  await change.getByRole('button', { name: 'Discard' }).click();
  await expect.poll(() => saved().frames[1]!.name).toBe('Home — Dark');
  await expect(canvas().getByLabel('Frame Home — Dark')).toBeVisible();
});

test('three takes from Mobius: one is dropped, another kept alone, and only it stays', async () => {
  const take = (id: string, name: string, x: number) => ({ ...HOME.frames[0]!, id, name, x, children: [{ ...HOME.frames[0]!.children[0]!, id: `${id}-t` }] });
  const TAKES = { ...HOME, frames: [...HOME.frames, take('t1', 'Take 1', 473), take('t2', 'Take 2', 946), take('t3', 'Take 3', 1419)] };
  await start([
    callsTool('files-write', { path: 'designs/Trip app/Home.json', content: JSON.stringify(TAKES) }),
    says(['Three takes, to the right of Home.']),
  ]);
  await resizeWindow(mobius!.app, 1440, 900);
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Give me three takes on this');
  await composer.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant')).toContainText('Three takes');
  // Each new frame has its own answer; the frame that was there has none.
  await expect(canvas().getByRole('group', { name: /^Take Take / })).toHaveCount(3);
  await canvas().getByRole('group', { name: 'Take Take 1' }).getByRole('button', { name: 'Discard' }).click();
  await expect.poll(() => saved().frames.map((f) => f.name)).toEqual(['Home', 'Take 2', 'Take 3']);
  await canvas().getByRole('group', { name: 'Take Take 3' }).getByRole('button', { name: 'Keep this one' }).click();
  await expect.poll(() => saved().frames.map((f) => f.name)).toEqual(['Home', 'Take 3']);
  await expect(canvas().getByRole('group', { name: "Mobius's change" })).toBeHidden();
  await expect(canvas().getByLabel('Frame Take 3')).not.toHaveAttribute('data-proposed', 'true');
});

test('layers are drawn with a tool, picked together, lined up, duplicated and typed on the canvas', async () => {
  await start();
  // A raw drag presses where things are drawn, so the window is big enough and the drag stays in the part of the
  // frame the canvas shows.
  await resizeWindow(mobius!.app, 1440, 900);
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  // R, then a drag on the frame, draws a rectangle there.
  await canvas().focus();
  await shell().keyboard.press('r');
  const whole = (await canvas().getByLabel('Frame Home').boundingBox())!;
  const view = (await canvas().boundingBox())!;
  const left = Math.max(whole.x, view.x), top = Math.max(whole.y, view.y);
  const frame = { x: left, y: top, width: Math.min(whole.x + whole.width, view.x + view.width) - left, height: Math.min(whole.y + whole.height, view.y + view.height) - top };
  await shell().mouse.move(frame.x + frame.width * 0.2, frame.y + frame.height * 0.6);
  await shell().mouse.down();
  await shell().mouse.move(frame.x + frame.width * 0.5, frame.y + frame.height * 0.7, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => saved().frames[0]!.children.map((c) => c.type)).toEqual(['text', 'rect', 'rect']);
  // Shift-click two layers in the list, then line their left edges up.
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await tree.getByRole('button', { name: 'Rectangle', exact: true }).click({ modifiers: ['Shift'] });
  await expect(inspector()).toContainText('2 layers');
  await inspector().getByRole('button', { name: 'Align left' }).click();
  await expect.poll(() => saved().frames[0]!.children.slice(1).map((c) => c.x)).toEqual([24, 24]);
  // Ctrl+D copies them a little down and right.
  await canvas().focus();
  await shell().keyboard.press('Control+d');
  await expect.poll(() => saved().frames[0]!.children).toHaveLength(5);
  // Double-click a text layer to type on the canvas; Escape keeps it.
  await canvas().getByLabel('Text Title').dblclick();
  await shell().getByRole('textbox', { name: 'Text of Title' }).fill('Porto offsite');
  await shell().keyboard.press('Escape');
  await expect.poll(() => saved().frames[0]!.children[0]!.text).toBe('Porto offsite');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().frames[0]!.children[0]!.text).toBe('Lisbon offsite');
});

test('a line is drawn with L and given an arrow, and a picture is added and kept beside the design', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  // L, then a drag with Shift held, draws a flat line.
  await canvas().focus();
  await shell().keyboard.press('l');
  const whole = (await canvas().getByLabel('Frame Home').boundingBox())!;
  const view = (await canvas().boundingBox())!;
  const left = Math.max(whole.x, view.x), top = Math.max(whole.y, view.y);
  const width = Math.min(whole.x + whole.width, view.x + view.width) - left, height = Math.min(whole.y + whole.height, view.y + view.height) - top;
  await shell().mouse.move(left + width * 0.2, top + height * 0.6);
  await shell().mouse.down();
  await shell().keyboard.down('Shift');
  await shell().mouse.move(left + width * 0.6, top + height * 0.62, { steps: 5 });
  await shell().mouse.up();
  await shell().keyboard.up('Shift');
  await expect.poll(() => saved().frames[0]!.children.map((c) => c.type)).toEqual(['text', 'rect', 'line']);
  expect((saved().frames[0]!.children[2] as { h: number }).h).toBe(0);
  await inspector().getByRole('radio', { name: 'Arrow at the end' }).click();
  await inspector().getByRole('radio', { name: 'Dashed' }).click();
  await expect.poll(() => { const l = saved().frames[0]!.children[2] as { ends?: string; dash?: boolean }; return [l.ends, l.dash]; }).toEqual(['end', true]);
  // The toolbar's Image button picks a picture; it lands in the frame and is kept in "Home files".
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGM4EaABRAwQCgAljgUBqTNxyAAAAABJRU5ErkJggg==', 'base64');
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Image');
  await (await chooser).setFiles({ name: 'beach.png', mimeType: 'image/png', buffer: png });
  await expect(tree.getByRole('button', { name: 'beach', exact: true })).toBeVisible();
  await expect.poll(() => (saved().frames[0]!.children[3] as { type?: string; src?: string } | undefined)?.src).toBe('Home%20files/beach.png');
  expect(fs.existsSync(path.join(userData, 'workspace', 'designs', 'Trip app', 'Home files', 'beach.png'))).toBe(true);
  await expect(canvas().getByLabel('Image beach').locator('img')).toBeVisible();
});

test('a layer is hidden, locked and arranged from its row and its right-click menu', async () => {
  await start();
  // The canvas sits between the layer list and the inspector: a window this big shows the frame clear of both.
  await resizeWindow(mobius!.app, 1440, 900);
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  // Hide takes the layer off the canvas; the row stays, dimmed, with Show in its place.
  await tree.getByRole('button', { name: 'Hide Card' }).click();
  await expect.poll(() => saved().frames[0]!.children[1]).toMatchObject({ hidden: true });
  await expect(canvas().getByLabel('Rectangle Card')).toHaveCount(0);
  await tree.getByRole('button', { name: 'Show Card' }).click();
  await expect.poll(() => saved().frames[0]!.children[1]).not.toHaveProperty('hidden');
  await expect(canvas().getByLabel('Rectangle Card')).toBeVisible();
  // A right-click on a layer opens its menu: Lock, then Send to back.
  // Fit again at the bigger size, so the frame is in the middle of the canvas.
  await canvas().focus();
  await shell().keyboard.press('Shift+Digit1');
  await canvas().getByLabel('Text Title').click({ button: 'right' });
  const menu = shell().getByRole('menu', { name: 'Title' });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: /^Lock/ }).click();
  await expect.poll(() => saved().frames[0]!.children[0]).toMatchObject({ locked: true });
  await expect(tree.getByRole('button', { name: 'Unlock Title' })).toBeVisible();
  await tree.getByRole('button', { name: 'Card', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Card' }).getByRole('menuitem', { name: /^Send to back/ }).click();
  await expect.poll(() => saved().frames[0]!.children.map((c) => c.name)).toEqual(['Card', 'Title']);
  // Ctrl+Shift+L unlocks what is picked.
  await tree.getByRole('button', { name: 'Title', exact: true }).click();
  await canvas().focus();
  await shell().keyboard.press('Control+Shift+L');
  await expect.poll(() => saved().frames[0]!.children[1]).not.toHaveProperty('locked');
});

test('layers are grouped and picked as one, and a frame with auto layout places its layers one under another', async () => {
  await start();
  await closeMobius();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  // Ctrl+G groups what is picked: the group shows in the list, with its layers under it.
  await tree.getByRole('button', { name: 'Title', exact: true }).click();
  await tree.getByRole('button', { name: 'Card', exact: true }).click({ modifiers: ['Shift'] });
  await canvas().focus();
  await shell().keyboard.press('Control+g');
  await expect.poll(() => saved().frames[0]!.children.map((c) => (c as { group?: string }).group)).toEqual(['g4', 'g4']);
  expect((saved().frames[0] as { groups?: unknown }).groups).toEqual([{ id: 'g4', name: 'Group 1' }]);
  await expect(tree.getByRole('button', { name: 'Group 1', exact: true })).toBeVisible();
  // A click on one of its layers on the canvas picks the whole group; Ctrl picks just that layer.
  await shell().keyboard.press('Escape');
  await canvas().focus();
  await shell().keyboard.press('Shift+Digit1');
  await canvas().getByLabel('Rectangle Card').click({ position: { x: 20, y: 100 } });
  await expect(inspector().getByRole('heading', { name: '2 layers' })).toBeVisible();
  await canvas().getByLabel('Rectangle Card').click({ position: { x: 20, y: 100 }, modifiers: ['Control'] });
  await expect(inspector().getByRole('heading', { name: '2 layers' })).toHaveCount(0);
  // Ctrl+Shift+G takes them out of it again.
  await tree.getByRole('button', { name: 'Group 1', exact: true }).click();
  await canvas().focus();
  await shell().keyboard.press('Control+Shift+G');
  await expect.poll(() => saved().frames[0]!.children.some((c) => 'group' in c)).toBe(false);
  // Auto layout on the frame: a column, 24 in and 16 apart.
  await tree.getByRole('button', { name: 'Home', exact: true }).click();
  await inspector().getByRole('button', { name: 'Add auto layout' }).click();
  await expect.poll(() => saved().frames[0]!.children.map((c) => [c.x, c.y])).toEqual([[24, 24], [24, 80]]);
  const gap = inspector().getByRole('textbox', { name: 'Gap' });
  await gap.fill('8');
  await gap.press('Enter');
  await expect.poll(() => saved().frames[0]!.children[1]!.y).toBe(72);
  // Across, centred, and the frame hugging what is in it.
  await inspector().getByRole('radio', { name: 'Across' }).click();
  await inspector().getByRole('radio', { name: 'Center' }).click();
  await inspector().getByRole('checkbox', { name: 'Hug contents' }).click();
  await expect.poll(() => { const f = saved().frames[0]!; return [f.w, f.h, f.children.map((c) => [c.x, c.y])]; }).toEqual([746, 228, [[24, 94], [377, 24]]]);
  // Shift+A takes it off; the layers stay where they are.
  await canvas().focus();
  await shell().keyboard.press('Shift+A');
  await expect.poll(() => 'layout' in saved().frames[0]!).toBe(false);
});

test('Shift+A on picked layers stacks them in a card that hugs them, and a layer in it can fill its width', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Title', exact: true }).click();
  await tree.getByRole('button', { name: 'Card', exact: true }).click({ modifiers: ['Shift'] });
  await canvas().focus();
  await shell().keyboard.press('Shift+A');
  // A box behind them, 16 around, and the two one under the other, 16 apart.
  await expect.poll(() => saved().frames[0]!.children.map((c) => [c.name, c.x, c.y, c.w, c.h])).toEqual([['Background', 8, 80, 377, 268], ['Title', 24, 96, 345, 40], ['Card', 24, 152, 345, 180]]);
  const group = (saved().frames[0] as { groups?: { layout?: unknown; box?: string }[] }).groups![0]!;
  expect(group).toMatchObject({ layout: { dir: 'column', gap: 16, pad: 16, align: 'start', hug: true }, box: saved().frames[0]!.children[0]!.id });
  await expect(tree.getByRole('button', { name: /^Group \d$/ })).toBeVisible();
  // Its padding changes from the inspector; the box follows.
  const pad = inspector().getByRole('textbox', { name: 'Padding' });
  await pad.fill('8');
  await pad.press('Enter');
  await expect.poll(() => saved().frames[0]!.children[0]!.h).toBe(8 + 40 + 16 + 180 + 8);
  // One layer of it: no constraints (the card places it), but it can fill the card's width.
  await tree.getByRole('button', { name: 'Title', exact: true }).click();
  await expect(inspector().getByRole('combobox', { name: 'Horizontal constraint' })).toHaveCount(0);
  await inspector().getByRole('checkbox', { name: 'Fill width' }).click();
  await expect.poll(() => (saved().frames[0]!.children[1] as { stretch?: string }).stretch).toBe('w');
});

test('a text layer takes a font, line height, letter spacing, case, and a text style made from it', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Title', exact: true }).click();
  await inspector().getByRole('combobox', { name: 'Font' }).selectOption('Georgia');
  await expect.poll(() => (saved().frames[0]!.children[0] as { font?: string }).font).toBe('Georgia');
  for (const [name, value] of [['Line height', '150'], ['Letter', '2']] as const) {
    const field = inspector().getByRole('textbox', { name, exact: true });
    await field.fill(value);
    await field.press('Enter');
  }
  await inspector().getByRole('radio', { name: 'Uppercase' }).click();
  await expect.poll(() => saved().frames[0]!.children[0]).toMatchObject({ font: 'Georgia', lineHeight: 1.5, letter: 2, case: 'upper' });
  // The canvas draws it so.
  const title = canvas().getByLabel('Text Title');
  await expect(title).toHaveCSS('font-family', /Georgia/);
  await expect(title).toHaveCSS('text-transform', 'uppercase');
  await expect(title).toHaveCSS('letter-spacing', '2px');
  // + beside Style makes a text style of it, which the layer then uses.
  await inspector().getByRole('button', { name: 'New text style' }).click();
  await expect.poll(() => (saved() as { textStyles?: unknown[] }).textStyles).toEqual([{ name: 'Text 1', font: 'Georgia', size: 32, weight: 700, lineHeight: 1.5, letter: 2 }]);
  expect((saved().frames[0]!.children[0] as { textStyle?: string }).textStyle).toBe('Text 1');
  await expect(inspector().getByRole('combobox', { name: 'Text style' })).toHaveValue('Text 1');
  // A size of its own takes it off the style.
  const size = inspector().getByRole('textbox', { name: 'Size', exact: true });
  await size.fill('40');
  await size.press('Enter');
  await expect.poll(() => saved().frames[0]!.children[0]).toMatchObject({ size: 40, font: 'Georgia' });
  expect(saved().frames[0]!.children[0]).not.toHaveProperty('textStyle');
});

test('a layer is turned, filled with a gradient, given a drop shadow and blurred', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  const set = async (name: string, value: string) => {
    const field = inspector().getByRole('textbox', { name, exact: true });
    await field.fill(value);
    await field.press('Enter');
  };
  await set('Rotation', '370');
  await expect.poll(() => (saved().frames[0]!.children[1] as { rotate?: number }).rotate).toBe(10);
  await inspector().getByRole('radio', { name: 'Gradient' }).click();
  await set('Angle', '90');
  await expect.poll(() => (saved().frames[0]!.children[1] as { gradient?: unknown }).gradient).toEqual({ angle: 90, from: '#f2f2f7', to: '#5856d6' });
  await inspector().getByRole('button', { name: 'Add drop shadow' }).click();
  await set('Offset Y', '10');
  await set('Layer blur', '2');
  await expect.poll(() => saved().frames[0]!.children[1]).toMatchObject({ shadow: { x: 0, y: 10, blur: 12, spread: 0, color: '#00000040' }, blur: 2 });
  // The canvas draws it so.
  const card = canvas().getByLabel('Rectangle Card');
  await expect(card).toHaveCSS('background-image', /linear-gradient\(90deg/);
  await expect(card).toHaveCSS('box-shadow', /10px 12px/);
  await expect(card).toHaveCSS('filter', 'blur(2px)');
  await expect(card).toHaveCSS('transform', /^matrix/);
  // Solid and Remove drop shadow take them off again.
  await inspector().getByRole('radio', { name: 'Solid' }).click();
  await inspector().getByRole('button', { name: 'Remove drop shadow' }).click();
  await expect.poll(() => Object.keys(saved().frames[0]!.children[1]!)).not.toContain('shadow');
  expect(saved().frames[0]!.children[1]).not.toHaveProperty('gradient');
});

test('a gradient takes more colors on its strip, and runs round from a middle', async () => {
  await start();
  await shell().getByRole('tree', { name: 'Frames and layers' }).getByRole('button', { name: 'Card', exact: true }).click();
  await inspector().getByRole('radio', { name: 'Gradient' }).click();
  const gradient = () => (saved().frames[0]!.children[1] as { gradient?: { from: string; mid?: { color: string; at: number }[]; radial?: boolean; cx?: number } }).gradient;
  // A click on the strip adds the color that is there; the arrow keys move it, Delete takes it away.
  const strip = inspector().locator('.design-gradient-strip'), box = (await strip.boundingBox())!;
  await strip.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await expect.poll(() => gradient()?.mid).toEqual([{ color: '#a5a4e7', at: 0.5 }]);
  const stop = inspector().getByRole('slider', { name: 'Color 2 place' });
  await stop.focus();
  await stop.press('Shift+ArrowLeft');
  await expect.poll(() => gradient()?.mid?.[0]?.at).toBe(0.4);
  await inspector().getByRole('radio', { name: 'Round' }).click();
  const middle = inspector().getByRole('textbox', { name: 'Middle X %', exact: true });
  await middle.fill('20');
  await middle.press('Enter');
  await expect.poll(gradient).toMatchObject({ radial: true, cx: 0.2 });
  await expect(canvas().getByLabel('Rectangle Card')).toHaveCSS('background-image', /^radial-gradient\(.*20% 50%.*40%/);
  await inspector().getByRole('button', { name: 'Reverse gradient' }).click();
  await expect.poll(gradient).toMatchObject({ from: '#5856d6', mid: [{ color: '#a5a4e7', at: 0.6 }] });
  await stop.focus();
  await stop.press('Delete');
  await expect.poll(() => gradient()?.mid).toBeUndefined();
  await inspector().getByRole('radio', { name: 'Straight' }).click();
  await expect.poll(() => gradient()?.radial).toBeUndefined();
});

test('the pen draws a path, closed on its first point, whose points move; two shapes become a boolean group', async () => {
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  await canvas().focus();
  await shell().keyboard.press('p');
  const whole = (await canvas().getByLabel('Frame Home').boundingBox())!;
  const view = (await canvas().boundingBox())!;
  const left = Math.max(whole.x, view.x), top = Math.max(whole.y, view.y);
  const w = Math.min(whole.x + whole.width, view.x + view.width) - left, h = Math.min(whole.y + whole.height, view.y + view.height) - top;
  const at = (fx: number, fy: number) => ({ x: left + w * fx, y: top + h * fy });
  // Three clicks, a drag for a curve on the second, and a click back on the first closes it.
  const a = at(0.2, 0.6), b = at(0.5, 0.45), c = at(0.8, 0.6);
  await shell().mouse.click(a.x, a.y);
  await shell().mouse.move(b.x, b.y);
  await shell().mouse.down();
  await shell().mouse.move(b.x + 40, b.y, { steps: 4 });
  await shell().mouse.up();
  await shell().mouse.click(c.x, c.y);
  await shell().mouse.click(a.x, a.y);
  await expect.poll(() => saved().frames[0]!.children.map((n) => n.type)).toEqual(['text', 'rect', 'path']);
  const path = () => saved().frames[0]!.children[2] as unknown as { closed?: boolean; points: number[][]; fill: string; x: number; y: number };
  expect(path()).toMatchObject({ closed: true, fill: '#d9d9de' });
  expect(path().points.map((q) => q.length)).toEqual([2, 6, 2]);
  await expect(canvas().getByLabel('Path Path').locator('path')).toHaveAttribute('d', /C/);
  // Enter shows its points; dragging the first moves it, and the box is fitted again.
  await canvas().focus();
  await shell().keyboard.press('Enter');
  const first = canvas().getByRole('group', { name: 'Path points' }).getByLabel('Point 1', { exact: true });
  const p1 = (await first.boundingBox())!;
  const was = path().x;
  await shell().mouse.move(p1.x + p1.width / 2, p1.y + p1.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(p1.x - 30, p1.y + p1.height / 2, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(() => path().x).toBeLessThan(was);
  // The path and the card, picked together, become a boolean group: the card with the path taken away.
  await shell().keyboard.press('Escape');
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await tree.getByRole('button', { name: 'Path', exact: true }).click({ modifiers: ['Shift'] });
  await inspector().getByRole('button', { name: 'Subtract' }).click();
  await expect.poll(() => (saved().frames[0] as { groups?: unknown }).groups).toMatchObject([{ name: 'Subtract', op: 'subtract' }]);
  await expect(canvas().locator('.design-bool mask path')).toHaveCount(2);
  await expect(tree.getByRole('button', { name: 'Subtract', exact: true })).toBeVisible();
  // Ctrl+Alt+U changes it to a union.
  await canvas().focus();
  await shell().keyboard.press('Control+Alt+u');
  await expect.poll(() => (saved().frames[0] as { groups?: { op: string; name: string }[] }).groups?.[0]).toMatchObject({ op: 'union', name: 'Union' });
  await expect(inspector().getByRole('button', { name: 'Union' })).toHaveAttribute('aria-pressed', 'true');
});

test('pages: a new page has frames of its own, a frame moves to it, and deleting it deletes them', async () => {
  await start();
  const pages = shell().getByRole('region', { name: 'Pages' });
  await pages.getByRole('button', { name: 'Add page' }).click();
  await expect.poll(() => (saved() as { pages?: unknown }).pages).toEqual([{ id: 'p1', name: 'Page 1' }, { id: 'p2', name: 'Page 2' }]);
  // Page 2 is shown, and empty: its first frame is its own.
  await expect(pages.getByRole('button', { name: 'Page 2', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(canvas().getByLabel('Frame Home')).toHaveCount(0);
  await shell().getByRole('button', { name: 'New frame', exact: true }).click();
  await expect.poll(() => saved().frames.map((f) => [f.name, (f as { page?: string }).page])).toEqual([['Home', undefined], ['Frame 2', 'p2']]);
  await expect(canvas().getByLabel('Frame Frame 2')).toBeVisible();
  // Back on Page 1, Home moves to Page 2 from its menu.
  await pages.getByRole('button', { name: 'Page 1', exact: true }).click();
  await expect(canvas().getByLabel('Frame Home')).toBeVisible();
  await expect(canvas().getByLabel('Frame Frame 2')).toHaveCount(0);
  await canvas().getByLabel('Frame Home').locator('.design-frame-name').click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Home' }).getByRole('menuitem', { name: 'Move to Page 2' }).click();
  await expect.poll(() => (saved().frames[0] as { page?: string }).page).toBe('p2');
  await expect(canvas().getByLabel('Frame Home')).toHaveCount(0);
  // A double-click renames a page; × deletes it and its frames.
  await pages.getByRole('button', { name: 'Page 2', exact: true }).dblclick();
  await pages.getByRole('textbox').fill('Ideas');
  await pages.getByRole('textbox').press('Enter');
  await expect.poll(() => (saved() as { pages?: { name: string }[] }).pages?.[1]?.name).toBe('Ideas');
  await pages.getByRole('button', { name: 'Delete Ideas' }).click();
  await expect.poll(() => saved().frames.length).toBe(0);
  expect((saved() as { pages?: unknown }).pages).toEqual([{ id: 'p1', name: 'Page 1' }]);
});

test('a frame is exported as an SVG with its text kept as text, and as a PDF; the whole page too', async () => {
  await start();
  const files = path.join(userData, 'workspace', 'designs', 'Trip app', 'Home files');
  const frameMenu = async () => {
    await canvas().getByLabel('Frame Home').locator('.design-frame-name').click({ button: 'right' });
    return shell().getByRole('menu', { name: 'Home' });
  };
  await (await frameMenu()).getByRole('menuitem', { name: 'Export as SVG' }).click();
  await expect.poll(() => fs.existsSync(path.join(files, 'Home.svg'))).toBe(true);
  const svg = fs.readFileSync(path.join(files, 'Home.svg'), 'utf8');
  expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="393" height="852"');
  expect(svg).toContain('>Lisbon offsite</tspan>');
  await expect(shell().getByText('Saved beside the design as Home.svg').first()).toBeVisible();
  await (await frameMenu()).getByRole('menuitem', { name: 'Export as PDF' }).click();
  await expect.poll(() => fs.existsSync(path.join(files, 'Home.pdf'))).toBe(true);
  const pdf = fs.readFileSync(path.join(files, 'Home.pdf'));
  expect(pdf.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
  expect(pdf.toString('latin1')).toContain('/MediaBox [0 0 294.75 639]');
  // On the canvas, away from any frame: the page as a PDF.
  const view = (await canvas().boundingBox())!;
  await shell().mouse.click(view.x + 8, view.y + view.height - 8, { button: 'right' });
  await shell().getByRole('menuitem', { name: 'Export page as PDF' }).click();
  await expect.poll(() => fs.existsSync(path.join(files, 'Page 1.pdf'))).toBe(true);
});

test('a layer links to another frame, and Present plays it: the link goes there, Backspace comes back, Esc closes', async () => {
  await start();
  await shell().getByRole('button', { name: 'Frame', exact: true }).dblclick();
  await expect.poll(() => saved().frames.map((f) => f.name)).toEqual(['Home', 'Frame 2']);
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await inspector().getByRole('combobox', { name: 'On click' }).selectOption({ label: 'Go to Frame 2' });
  await expect.poll(() => (saved().frames[0]!.children[1] as { link?: string }).link).toBe(saved().frames[1]!.id);
  await expect(canvas().locator('.design-link')).toHaveCount(1);
  // Present starts from the frame the picked layer is in.
  await shell().getByRole('button', { name: 'Try it', exact: true }).click();
  const show = shell().getByRole('dialog', { name: 'Present' });
  await expect(show.getByLabel('Frame Home')).toBeVisible();
  await expect(show.locator('svg text')).toContainText('Lisbon offsite');
  await show.getByRole('button', { name: 'Card: go to Frame 2' }).click();
  await expect(show.getByLabel('Frame Frame 2')).toBeVisible();
  await shell().keyboard.press('Backspace');
  await expect(show.getByLabel('Frame Home')).toBeVisible();
  // Backspace and Esc stay with Present: the design is unchanged, and Esc closes it.
  await shell().keyboard.press('Escape');
  await expect(show).toHaveCount(0);
  expect(saved().frames.map((f) => f.name)).toEqual(['Home', 'Frame 2']);
});

test('constraints keep a layer to its frame’s edges when it is resized; a component gets a variant a copy switches to', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await inspector().getByRole('combobox', { name: 'Horizontal constraint' }).selectOption('both');
  await expect.poll(() => (saved().frames[0]!.children[1] as { pin?: unknown }).pin).toEqual({ x: 'both' });
  await tree.getByRole('button', { name: 'Home', exact: true }).click();
  const w = inspector().getByRole('textbox', { name: 'W', exact: true });
  await w.fill('493');
  await w.press('Enter');
  await expect.poll(() => saved().frames[0]!.children[1]!.w).toBe(445);
  expect(saved().frames[0]!.children[0]!.w).toBe(345);
  // Card becomes a component; Add variant makes a second version, and the copy switches to it.
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await inspector().getByRole('button', { name: 'Create component' }).click();
  await inspector().getByRole('button', { name: 'Go to main' }).click();
  await inspector().getByRole('button', { name: 'Add variant' }).click();
  await expect.poll(() => saved().frames.filter((f) => (f as { variant?: unknown }).variant).map((f) => (f as { variant?: unknown }).variant)).toEqual([
    { set: 'Card', props: { Variant: 'Default' } }, { set: 'Card', props: { Variant: 'Variant 2' } },
  ]);
  const second = saved().frames.find((f) => (f as { variant?: { props: Record<string, string> } }).variant?.props.Variant === 'Variant 2')!;
  const copyId = () => saved().frames[0]!.children.find((c) => c.type === 'instance')!;
  await tree.getByRole('treeitem').filter({ has: shell().getByRole('button', { name: 'Home', exact: true }) }).first().getByRole('button', { name: copyId().name, exact: true }).click();
  await inspector().getByRole('combobox', { name: 'Variant', exact: true }).selectOption('Variant 2');
  await expect.poll(() => (copyId() as { of?: string }).of).toBe(second.id);
});

test('a turned layer shows a turned selection; a boolean group takes its back layer’s border on its outline', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  const rot = inspector().getByRole('textbox', { name: 'Rotation', exact: true });
  await rot.fill('30');
  await rot.press('Enter');
  await expect(canvas().locator('.design-handles').first()).toHaveCSS('transform', /^matrix\(0\.866/);
  await rot.fill('0');
  await rot.press('Enter');
  await inspector().getByRole('button', { name: 'Add border' }).click();
  await tree.getByRole('button', { name: 'Title', exact: true }).click({ modifiers: ['Shift'] });
  await expect(inspector()).toContainText('2 layers');
  // Text can't join a boolean group; a drawn ellipse can.
  await expect(inspector().getByRole('button', { name: 'Union' })).toHaveCount(0);
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await canvas().focus();
  await shell().keyboard.press('o');
  const box = (await canvas().getByLabel('Rectangle Card').boundingBox())!;
  await shell().mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * 1.0, box.y + box.height * 0.9, { steps: 4 });
  await shell().mouse.up();
  await tree.getByRole('button', { name: 'Card', exact: true }).click({ modifiers: ['Shift'] });
  await canvas().focus();
  await shell().keyboard.press('Control+Alt+u');
  await expect.poll(() => (saved().frames[0] as { groups?: { op?: string }[] }).groups?.[0]?.op).toBe('union');
  await expect(canvas().locator('.design-bool feMorphology')).toHaveCount(1);
});

test('while a frame is resized, a layer stretched to both its sides grows with it', async () => {
  await start();
  await closeMobius();
  await resizeWindow(mobius!.app, 1440, 900);
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await inspector().getByRole('combobox', { name: 'Horizontal constraint' }).selectOption('both');
  await tree.getByRole('button', { name: 'Home', exact: true }).click();
  const card = canvas().getByLabel('Rectangle Card');
  const before = (await card.boundingBox())!.width;
  const handle = (await canvas().locator('.design-handle[data-handle="e"]').boundingBox())!;
  await shell().mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(handle.x + 60, handle.y + handle.height / 2, { steps: 5 });
  // Still held: the card is already wider.
  await expect.poll(async () => (await card.boundingBox())!.width).toBeGreaterThan(before + 40);
  await shell().mouse.up();
  await expect.poll(() => saved().frames[0]!.children[1]!.w).toBeGreaterThan(345);
});

test('a layer gets a border, and is dragged in the layer list to change what is in front', async () => {
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await inspector().getByRole('button', { name: 'Add border' }).click();
  await expect.poll(() => saved().frames[0]!.children[1]).toMatchObject({ stroke: '#1d1d1f', strokeWidth: 1 });
  await inspector().getByRole('textbox', { name: 'Width' }).fill('3');
  await inspector().getByRole('textbox', { name: 'Width' }).press('Enter');
  await expect.poll(() => saved().frames[0]!.children[1]).toMatchObject({ strokeWidth: 3 });
  await inspector().getByRole('button', { name: 'Remove border' }).click();
  await expect.poll(() => saved().frames[0]!.children[1]).not.toHaveProperty('stroke');
  // The list shows the front-most layer first: dropping Card on the top half of Title puts it in front.
  await tree.getByRole('treeitem', { name: /^Card/ }).dragTo(tree.getByRole('treeitem', { name: /^Title/ }), { targetPosition: { x: 40, y: 4 } });
  await expect.poll(() => saved().frames[0]!.children.map((c) => c.name)).toEqual(['Title', 'Card']);
});

test('a frame is exported as a PNG into Photo', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Home', exact: true }).click();
  await inspector().getByRole('radio', { name: '1×' }).click();
  await inspector().getByRole('button', { name: 'Export PNG' }).click();
  await expect(inspector().getByRole('status')).toContainText('Saved to Photo › Design exports as Home.png');
  const png = path.join(userData, 'workspace', 'photos', 'Design exports', 'Home.png');
  const bytes = fs.readFileSync(png);
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  // Its size is the frame's, at 1×.
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([393, 852]);

  // JPG and WebP too, the choice kept for the next export.
  await inspector().getByRole('radio', { name: 'JPG' }).click();
  await inspector().getByRole('button', { name: 'Export JPG' }).click();
  await expect(inspector().getByRole('status')).toContainText('as Home.jpg');
  const jpg = fs.readFileSync(path.join(userData, 'workspace', 'photos', 'Design exports', 'Home.jpg'));
  expect([...jpg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  await inspector().getByRole('radio', { name: 'WebP' }).click();
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'export-formats.png') });
  await inspector().getByRole('button', { name: 'Export WebP' }).click();
  await expect(inspector().getByRole('status')).toContainText('as Home.webp');
  const webp = fs.readFileSync(path.join(userData, 'workspace', 'photos', 'Design exports', 'Home.webp'));
  expect(webp.subarray(8, 12).toString()).toBe('WEBP');
  expect(await shell().evaluate(() => localStorage.getItem('mobius.design.exportFormat'))).toBe('webp');
});

test('layers become a component; a copy keeps its own text, and detaches back into plain layers', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Title', exact: true }).click();
  await tree.getByRole('button', { name: 'Card', exact: true }).click({ modifiers: ['Shift'] });
  await inspector().getByRole('button', { name: 'Create component' }).click();
  // A component named after its biggest layer, to the right of Home, and one copy of it where the layers were.
  await expect.poll(() => saved().frames.map((f) => [f.name, (f as { component?: boolean }).component ?? false])).toEqual([['Home', false], ['Card', true]]);
  await expect.poll(() => saved().frames[0]!.children.map((c) => c.type)).toEqual(['instance']);
  await expect(inspector()).toContainText('Copy of Card');
  // The copy's own title.
  await inspector().getByRole('textbox', { name: 'Title text' }).fill('Porto offsite');
  await expect.poll(() => JSON.stringify(saved().frames[0]!.children[0])).toContain('"overrides":{"n1":{"text":"Porto offsite"}}');
  await expect(canvas().getByLabel('Copy Card')).toContainText('Porto offsite');
  // Detach: plain layers again, as the copy showed them.
  await inspector().getByRole('button', { name: 'Detach' }).click();
  await expect.poll(() => saved().frames[0]!.children.map((c) => [c.type, c.text ?? ''])).toEqual([['text', 'Porto offsite'], ['rect', '']]);
});

test('a component layer becomes a property, and each copy sets it: its own text, a layer hidden', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, styles: [], frames: [
    { id: 'f1', name: 'Home', x: 0, y: 0, w: 393, h: 852, fill: '#ffffff', children: [{ id: 'c1', type: 'instance', name: 'Book', of: 'b', x: 40, y: 40, w: 160, h: 48 }] },
    { id: 'b', name: 'Button', x: 473, y: 0, w: 160, h: 48, fill: '#0a84ff', radius: 12, component: true, children: [
      { id: 'dot', type: 'ellipse', name: 'Badge', x: 136, y: 4, w: 16, h: 16, fill: '#ff3b30' },
      { id: 'label', type: 'text', name: 'Label', x: 0, y: 12, w: 160, h: 24, text: 'Book', color: '#ffffff', align: 'center' },
    ] },
  ] }));
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Label', exact: true }).click();
  await inspector().getByRole('button', { name: 'Text property' }).click();
  await expect.poll(() => (saved().frames[1]!.children[1] as { bind?: unknown }).bind).toEqual({ text: 'Label' });
  await tree.getByRole('button', { name: 'Badge', exact: true }).click();
  await inspector().getByRole('button', { name: 'Show/hide property' }).click();
  await expect.poll(() => (saved().frames[1]!.children[0] as { bind?: unknown }).bind).toEqual({ show: 'Show Badge' });
  // The copy offers both; its own values are kept on it and show on the canvas.
  await tree.getByRole('button', { name: 'Book', exact: true }).click();
  await inspector().getByRole('textbox', { name: 'Label', exact: true }).fill('Cancel');
  await inspector().getByRole('checkbox', { name: 'Show Badge' }).uncheck();
  await expect.poll(() => (saved().frames[0]!.children[0] as { props?: unknown }).props).toEqual({ Label: 'Cancel', 'Show Badge': false });
  await expect(canvas().getByLabel('Copy Book')).toContainText('Cancel');
  await expect(canvas().getByLabel('Copy Book').locator('.design-node[data-type="ellipse"]')).toHaveCount(0);
  // Renaming the property on the component renames it on the copy.
  await tree.getByRole('button', { name: 'Label', exact: true }).click();
  await inspector().getByRole('textbox', { name: 'Text property name' }).fill('Text');
  await inspector().getByRole('textbox', { name: 'Text property name' }).press('Enter');
  await expect.poll(() => (saved().frames[0]!.children[0] as { props?: unknown }).props).toEqual({ Text: 'Cancel', 'Show Badge': false });
});

test('Assets places a copy of a component and puts a color style on what is picked', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Title', exact: true }).click();
  await tree.getByRole('button', { name: 'Card', exact: true }).click({ modifiers: ['Shift'] });
  await inspector().getByRole('button', { name: 'Create component' }).click();
  await expect.poll(() => saved().frames[0]!.children.map((c) => c.type)).toEqual(['instance']);
  await openAssets();
  await assets().getByRole('button', { name: 'Place Card' }).click();
  await expect.poll(() => saved().frames[0]!.children.map((c) => c.type)).toEqual(['instance', 'instance']);
  // A colour style goes on the picked frame's fill.
  await shell().keyboard.press('Escape');
  await tree.getByRole('button', { name: 'Home', exact: true }).click();
  await openAssets();
  await assets().getByRole('button', { name: 'Use Ink' }).click();
  await expect.poll(() => saved().frames[0]!.fill).toBe('style:Ink');
});

test('a design shared as a library offers its components to another, which takes its later changes', async () => {
  const lib = path.join(userData, 'workspace', 'designs', 'Trip app', 'Kit.json');
  const kit = (radius: number) => JSON.stringify({ version: 1, library: true, styles: [{ name: 'Brand', color: '#5856d6' }], frames: [
    { id: 'b1', name: 'Button', x: 0, y: 0, w: 120, h: 40, fill: 'style:Brand', radius, component: true, children: [{ id: 't1', type: 'text', name: 'Label', x: 12, y: 10, w: 96, h: 20, text: 'Go' }] },
  ] });
  fs.writeFileSync(lib, kit(8));
  // Changed before Home, so Design opens on Home.
  fs.utimesSync(lib, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  await start();
  await openAssets();
  // Kit is a library, so its Button is offered here; placing it brings the component in on a Library page.
  await assets().getByRole('button', { name: 'Place Button from Kit' }).click();
  await expect.poll(() => saved().frames.map((f) => [f.name, (f as { from?: unknown }).from ?? null])).toEqual([['Home', null], ['Button', { design: 'Trip app/Kit.json', id: 'b1' }]]);
  expect(saved().frames[0]!.children.map((c) => c.type)).toEqual(['text', 'rect', 'instance']);
  expect(saved().styles.map((s: { name: string }) => s.name)).toEqual(['Ink', 'Brand']);
  // The library changes (here, as if edited in it and come back from): this design offers to take it.
  fs.writeFileSync(lib, kit(20));
  await shell().keyboard.press('Escape');
  const list = shell().getByRole('dialog', { name: 'All designs' });
  for (const name of ['Kit', 'Home']) { await shell().keyboard.press('Control+\\'); await list.getByRole('button', { name: new RegExp(`^${name}`) }).click(); await expect(list).toBeHidden(); await expect(shell().getByRole('button', { name: `File: ${name}` })).toBeVisible(); }
  await openAssets();
  await assets().getByRole('button', { name: 'Take 1 update' }).click();
  await expect.poll(() => saved().frames[1]!.radius).toBe(20);
  await expect(assets().getByRole('button', { name: 'Take 1 update' })).toHaveCount(0);
  // This design can be shared too.
  await assets().getByRole('checkbox', { name: 'Share as a library' }).click();
  await expect.poll(() => (saved() as { library?: boolean }).library).toBe(true);
});

test('color styles get a dark mode, and a frame shown in it takes their dark colors', async () => {
  await start();
  // With nothing picked the inspector lists the styles: Add dark mode gives each a second colour.
  await canvas().focus();
  await shell().keyboard.press('Escape');
  await openColors();
  // Below them, the colors the page is drawn with: one picks every layer in it.
  await inspector().getByRole('list', { name: 'Colors on this page' }).getByRole('button', { name: /^Select the .* in / }).first().click();
  await expect(shell().getByRole('tree', { name: 'Frames and layers' }).locator('.design-layer-row[aria-current]').first()).toBeVisible();
  await canvas().focus();
  await shell().keyboard.press('Escape');
  await openColors();
  await inspector().getByRole('button', { name: 'Add dark mode' }).click();
  await expect.poll(() => (saved() as { modes?: string[] }).modes).toEqual(['Light', 'Dark']);
  await inspector().getByLabel('Ink color in Dark').fill('#f5f5f7');
  await expect.poll(() => (saved().styles[0] as { modes?: Record<string, string> }).modes).toEqual({ Dark: '#f5f5f7' });
  // The frame shown in Dark: its title (in Ink) turns light; the file says which mode.
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Home', exact: true }).click();
  await inspector().getByRole('combobox', { name: 'Mode' }).selectOption('Dark');
  await expect.poll(() => (saved().frames[0] as { mode?: string }).mode).toBe('Dark');
  await expect(canvas().getByLabel('Text Title')).toHaveCSS('color', 'rgb(245, 245, 247)');
});

test('Use as mask clips layers by the back-most shape, and a shape takes a second fill over its own', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, styles: [], frames: [{ id: 'f1', name: 'Home', x: 0, y: 0, w: 393, h: 852, fill: '#ffffff', children: [
    { id: 'n1', type: 'ellipse', name: 'Circle', x: 40, y: 40, w: 100, h: 100, fill: '#d9d9de' },
    { id: 'n2', type: 'rect', name: 'Photo', x: 0, y: 0, w: 200, h: 200, fill: '#5856d6' },
  ] }] }));
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Circle', exact: true }).click();
  await tree.getByRole('button', { name: 'Photo', exact: true }).click({ modifiers: ['Shift'] });
  await canvas().focus();
  await shell().keyboard.press('Control+Alt+M');
  await expect.poll(() => (saved().frames[0] as { groups?: unknown }).groups).toEqual([{ id: 'g4', name: 'Mask', mask: true }]);
  await expect(tree.getByRole('button', { name: 'Mask', exact: true })).toBeVisible();
  // The photo shows only inside the circle; the circle itself is not drawn.
  await expect(canvas().getByLabel('Rectangle Photo')).toHaveCSS('clip-path', /^path\("M 140 90 C/);
  await expect(canvas().getByLabel('Ellipse Circle')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  // A second fill over the photo's own.
  await canvas().getByLabel('Rectangle Photo').click({ position: { x: 90, y: 90 }, modifiers: ['Control'] });
  await inspector().getByRole('button', { name: 'Add fill' }).click();
  await expect.poll(() => (saved().frames[0]!.children[1] as { fills?: unknown }).fills).toEqual([{ color: '#00000040' }]);
  // Ctrl+Alt+M on the mask group takes the mask off; the group stays.
  await tree.getByRole('button', { name: 'Mask', exact: true }).click();
  await canvas().focus();
  await shell().keyboard.press('Control+Alt+M');
  await expect.poll(() => (saved().frames[0] as { groups?: { mask?: boolean }[] }).groups![0]!.mask).toBeUndefined();
});

test('a frame gets a column grid, a guide dragged from the ruler, and Alt shows distances', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Home', exact: true }).click();
  await inspector().getByRole('button', { name: 'Add layout grid' }).click();
  await expect.poll(() => (saved().frames[0] as { grids?: unknown }).grids).toEqual([{ type: 'columns', count: 4, gutter: 16, margin: 16 }]);
  await expect(canvas().locator('.design-grid-band')).toHaveCount(4);
  // Ctrl+Shift+4 hides the grids, and again shows them.
  await canvas().focus();
  await shell().keyboard.press('Control+Shift+Digit4');
  await expect(canvas().locator('.design-grid-band')).toHaveCount(0);
  await shell().keyboard.press('Control+Shift+Digit4');
  await expect(canvas().locator('.design-grid-band')).toHaveCount(4);
  // Shift+R shows the rulers; dragging down from the top one onto the frame leaves a guide across it.
  await shell().keyboard.press('Shift+R');
  const ruler = canvas().locator('.design-ruler[data-axis="x"]');
  const frame = await canvas().getByLabel('Frame Home').boundingBox();
  const r = await ruler.boundingBox();
  await shell().mouse.move(frame!.x + frame!.width / 2, r!.y + 10);
  await shell().mouse.down();
  await shell().mouse.move(frame!.x + frame!.width / 2, frame!.y + frame!.height / 2, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => (saved().frames[0] as { guides?: { axis: string }[] }).guides?.map((g) => g.axis)).toEqual(['y']);
  await expect(canvas().getByRole('separator', { name: /^Guide at/ })).toHaveCount(1);
  // With the title picked, Alt over the card shows the gap between them (160 - 136 = 24).
  await tree.getByRole('button', { name: 'Title', exact: true }).click();
  const card = await canvas().getByLabel('Rectangle Card').boundingBox();
  await shell().keyboard.down('Alt');
  await shell().mouse.move(card!.x + card!.width / 2, card!.y + card!.height / 2 + 30, { steps: 3 });
  await expect(canvas().locator('.design-measure-label')).toHaveText(['24']);
  await shell().keyboard.up('Alt');
  await expect(canvas().locator('.design-measure-label')).toHaveCount(0);
});

test('Present: a link opens its frame over this one and Esc closes it; a tall frame scrolls in its screen; a link slides in', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...HOME, frames: [
    { ...HOME.frames[0], h: 1600, children: [...HOME.frames[0]!.children, { id: 'n9', type: 'rect', name: 'Next', x: 24, y: 1500, w: 100, h: 40, link: 'f3', transition: 'slide' }] },
    { id: 'f2', name: 'Menu', x: 473, y: 0, w: 300, h: 200, fill: '#ffffff', children: [] },
    { id: 'f3', name: 'Detail', x: 853, y: 0, w: 393, h: 852, fill: '#ffffff', children: [] },
  ] }));
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  // The card opens Menu over Home.
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await inspector().getByRole('combobox', { name: 'On click' }).selectOption({ label: 'Go to Menu' });
  await inspector().getByRole('checkbox', { name: 'Open over this frame' }).click();
  await expect.poll(() => saved().frames[0]!.children[1]).toMatchObject({ link: 'f2', overlay: true });
  // Home is a long page: it scrolls in a phone's screen.
  await tree.getByRole('button', { name: 'Home', exact: true }).click();
  await inspector().getByRole('checkbox', { name: 'Scrolls in a shorter screen' }).click();
  await expect.poll(() => (saved().frames[0] as { screen?: number }).screen).toBe(852);
  await shell().getByRole('button', { name: 'Try it', exact: true }).click();
  const show = shell().getByRole('dialog', { name: 'Present' });
  const home = show.getByLabel('Frame Home');
  await expect.poll(() => home.evaluate((el) => el.scrollHeight > el.clientHeight * 1.5)).toBe(true);
  await show.getByRole('button', { name: 'Card: open Menu' }).click();
  await expect(show.getByLabel('Frame Menu')).toBeVisible();
  await expect(home).toBeVisible();
  // Esc closes the overlay first, then Present.
  await shell().keyboard.press('Escape');
  await expect(show.getByLabel('Frame Menu')).toHaveCount(0);
  await expect(home).toBeVisible();
  // The button at the bottom of the page slides Detail in.
  await show.getByRole('button', { name: 'Next: go to Detail' }).scrollIntoViewIfNeeded();
  await show.getByRole('button', { name: 'Next: go to Detail' }).click();
  await expect(show.getByLabel('Frame Detail')).toHaveAttribute('data-enter', 'slide');
  await shell().keyboard.press('Escape');
  await expect(show).toHaveCount(0);
});

test('SVG pasted as text, or picked as a file, comes in as path layers in a group; a ring keeps its hole', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  // Pasted SVG text (an icon site's Copy SVG): its shapes become layers in a group named by its title.
  await shell().evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="96" height="96"><title>Ring</title><path id="ring" fill="#ff3b30" d="M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zm0 5a5 5 0 1 1 0 10a5 5 0 1 1 0-10z"/></svg>');
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(tree.getByRole('button', { name: 'Ring', exact: true })).toBeVisible();
  await expect.poll(() => (saved().frames[0] as { groups?: { name: string; op?: string }[] }).groups?.map((g) => [g.name, g.op ?? ''])).toEqual(expect.arrayContaining([['Ring', ''], ['ring', 'exclude']]));
  const paths = () => saved().frames[0]!.children.filter((c) => c.type === 'path') as unknown as { w: number; h: number; fill: string; closed?: boolean }[];
  await expect.poll(() => paths().map((p) => [p.w, p.h, p.fill, p.closed])).toEqual([[80, 80, '#ff3b30', true], [40, 40, '#ff3b30', true]]);
  // An SVG file picked from Image comes in the same way, named after the file.
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Image');
  await (await chooser).setFiles({ name: 'arrow.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg width="40" height="20"><polyline points="0,10 30,10" stroke="#000" stroke-width="2"/><polygon points="30,0 40,10 30,20"/></svg>') });
  await expect(tree.getByRole('button', { name: 'arrow', exact: true })).toBeVisible();
  await expect.poll(() => paths().length).toBe(4);
  expect(paths()[2]).toMatchObject({ w: 30, fill: 'transparent' });
  expect(fs.existsSync(path.join(userData, 'workspace', 'designs', 'Trip app', 'Home files', 'arrow.svg'))).toBe(false);
});

test('a frame opens as a React component in Code, in a project made for it', async () => {
  await start();
  await canvas().getByLabel('Frame Home').locator('.design-frame-name').click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Home' }).getByRole('menuitem', { name: 'Open as React in Code' }).click();
  // With no project open, one is made for the design, and the component opens in it.
  const code = shell().getByRole('region', { name: 'Code' });
  await expect(code).toBeVisible();
  const found = () => { const hits: string[] = []; const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith(path.join('src', 'design', 'Home.tsx'))) hits.push(p); } }; walk(path.join(userData, 'workspace')); return hits; };
  await expect.poll(() => found().length).toBe(1);
  const text = fs.readFileSync(found()[0]!, 'utf8');
  expect(text).toContain('export default function Home(');
  expect(text).toContain("'--ink': '#1d1d1f'");
  expect(text).toContain('{"Lisbon offsite"}');
  await expect(code.getByText('Home.tsx').first()).toBeVisible();
});

test('words picked in a text layer are bolded and made italic on their own; Auto width fits the box to them', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Title', exact: true }).click();
  const text = inspector().getByRole('textbox', { name: 'Text', exact: true });
  await text.focus();
  await text.evaluate((el: HTMLTextAreaElement) => { el.setSelectionRange(0, 6); el.dispatchEvent(new Event('select', { bubbles: true })); });
  await shell().keyboard.press('Control+b');
  await expect.poll(() => (saved().frames[0]!.children[0] as { runs?: unknown }).runs).toEqual([{ from: 0, to: 6, weight: 700 }]);
  await expect(canvas().getByLabel('Text Title').locator('span').first()).toHaveCSS('font-weight', '700');
  await inspector().getByRole('button', { name: 'Italic' }).click();
  await expect.poll(() => (saved().frames[0]!.children[0] as { runs?: unknown }).runs).toEqual([{ from: 0, to: 6, weight: 700, italic: true }]);
  // Typing after it leaves the bold word as it is.
  await text.press('End');
  await text.pressSequentially(' soon');
  await expect.poll(() => (saved().frames[0]!.children[0] as { text?: string; runs?: unknown })).toMatchObject({ text: 'Lisbon offsite soon', runs: [{ from: 0, to: 6, weight: 700, italic: true }] });
  // Auto width: the box takes the width of its words.
  await inspector().getByRole('radio', { name: 'Auto width' }).click();
  await expect.poll(() => (saved().frames[0]!.children[0] as { autoSize?: string; w: number })).toMatchObject({ autoSize: 'width' });
  const w = (saved().frames[0]!.children[0] as { w: number }).w;
  expect(w).toBeGreaterThan(150);
  expect(w).toBeLessThan(345);
});

test('a row of tags wraps onto a second line, and a badge set to ignore auto layout stays where it is put', async () => {
  const tag = (id: string, w: number) => ({ id, type: 'rect', name: id, x: 0, y: 0, w, h: 30, fill: '#e5e5ea' });
  fs.writeFileSync(file(), JSON.stringify({ version: 1, styles: [], frames: [{ id: 'f1', name: 'Home', x: 0, y: 0, w: 220, h: 200, fill: '#ffffff', layout: { dir: 'row', gap: 10, pad: 10, align: 'start' }, children: [tag('One', 90), tag('Two', 90), tag('Three', 90), { ...tag('Badge', 20), fill: '#ff3b30' }] }] }));
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Home', exact: true }).click();
  await inspector().getByRole('checkbox', { name: 'Wrap' }).check();
  const places = () => saved().frames[0]!.children.map((c) => [c.name, c.x, c.y]);
  await expect.poll(places).toEqual([['One', 10, 10], ['Two', 110, 10], ['Three', 10, 50], ['Badge', 110, 50]]);
  await tree.getByRole('button', { name: 'Badge', exact: true }).click();
  await inspector().getByRole('checkbox', { name: 'Ignore auto layout' }).check();
  await inspector().getByRole('textbox', { name: 'X', exact: true }).fill('190');
  await inspector().getByRole('textbox', { name: 'X', exact: true }).press('Enter');
  await inspector().getByRole('textbox', { name: 'Y', exact: true }).fill('4');
  await inspector().getByRole('textbox', { name: 'Y', exact: true }).press('Enter');
  await expect.poll(places).toEqual([['One', 10, 10], ['Two', 110, 10], ['Three', 10, 50], ['Badge', 190, 4]]);
});

test('a card gets a drop shadow and an inner one, a blend, and frosted glass over what is behind it', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await inspector().getByRole('button', { name: 'Add drop shadow' }).click();
  await inspector().getByRole('button', { name: 'Add another shadow' }).click();
  await inspector().getByRole('combobox', { name: 'Drop shadow 2 kind' }).selectOption('inner');
  await expect.poll(() => { const c = saved().frames[0]!.children[1] as { shadow?: { y: number }; shadows?: { inner?: boolean }[] }; return [c.shadow?.y, c.shadows?.[0]?.inner]; }).toEqual([4, true]);
  await inspector().getByRole('combobox', { name: 'Blend' }).selectOption('multiply');
  await inspector().getByRole('textbox', { name: 'Background blur' }).fill('20');
  await inspector().getByRole('textbox', { name: 'Background blur' }).press('Enter');
  await expect.poll(() => { const c = saved().frames[0]!.children[1] as { blend?: string; backdrop?: number }; return [c.blend, c.backdrop]; }).toEqual(['multiply', 20]);
  const card = canvas().getByLabel('Rectangle Card');
  await expect(card).toHaveCSS('box-shadow', /inset/);
  await expect(card).toHaveCSS('mix-blend-mode', 'multiply');
  await expect(card).toHaveCSS('backdrop-filter', 'blur(20px)');
  // Removing the first leaves the inner one.
  await inspector().getByRole('button', { name: 'Remove drop shadow 1' }).click();
  await expect.poll(() => (saved().frames[0]!.children[1] as { shadow?: { inner?: boolean }; shadows?: unknown }).shadow?.inner).toBe(true);
});

test('a layer shows its CSS and exports alone as a PNG; the styles export as CSS and JSON tokens', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await inspector().getByRole('button', { name: 'Show CSS' }).click();
  await expect(inspector().getByLabel('CSS', { exact: true })).toContainText('width: 345px;');
  await expect(inspector().getByLabel('CSS', { exact: true })).toContainText('border-radius: 20px;');
  // The card alone, at 2×.
  await inspector().getByRole('radio', { name: '2×' }).click();
  await inspector().getByRole('button', { name: 'Export PNG' }).click();
  await expect(inspector().getByRole('status')).toContainText('Saved to Photo › Design exports as Card @2x.png');
  const bytes = fs.readFileSync(path.join(userData, 'workspace', 'photos', 'Design exports', 'Card @2x.png'));
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([690, 360]);
  // With nothing picked, the styles go beside the design as tokens.
  await canvas().focus();
  await shell().keyboard.press('Escape');
  await openColors();
  await inspector().getByRole('button', { name: 'Export tokens' }).click();
  const files = path.join(userData, 'workspace', 'designs', 'Trip app', 'Home files');
  await expect.poll(() => fs.existsSync(path.join(files, 'Home tokens.json'))).toBe(true);
  expect(fs.readFileSync(path.join(files, 'Home tokens.css'), 'utf8')).toContain('--ink: #1d1d1f;');
});

test('a version is named, a layer deleted after it, and the named version restored brings the layer back', async () => {
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await runTool(shell(), 'Version history');
  const history = shell().getByRole('dialog', { name: 'Version history' });
  await history.getByRole('textbox', { name: 'Version name' }).fill('Before the trim');
  await history.getByRole('button', { name: 'Save version' }).click();
  await expect(history.getByRole('navigation', { name: 'Versions' })).toContainText('Before the trim');
  await history.getByRole('button', { name: 'Done' }).click();
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await canvas().focus();
  await shell().keyboard.press('Delete');
  await expect(tree.getByRole('button', { name: 'Card', exact: true })).toHaveCount(0);
  await runTool(shell(), 'Version history');
  await history.getByRole('button', { name: /Before the trim/ }).click();
  await expect(history).toContainText('1 layer comes back');
  await expect(history.getByRole('img', { name: 'Home' })).toBeVisible();
  await history.getByRole('button', { name: 'Restore this version' }).click();
  await expect(history).toHaveCount(0);
  await expect(tree.getByRole('button', { name: 'Card', exact: true })).toHaveCount(1);
  // Undo puts the design back as it was before the restore.
  await canvas().focus();
  await shell().keyboard.press('Control+z');
  await expect(tree.getByRole('button', { name: 'Card', exact: true })).toHaveCount(0);
});

test('a React component pasted as code becomes a frame of layers; a screenshot goes to Mobius to be rebuilt as layers', async () => {
  await start([says(['Rebuilt the settings screen as layers.'])]);
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await shell().evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', `export default function Settings() {
  return (
    <main style={{ width: 360, padding: 24, background: '#f2f2f7', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <h1 style={{ margin: 0 }}>Settings</h1>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Wi-Fi</span><span>On</span></div>
      <button style={{ height: 48, borderRadius: 12, background: '#0a84ff', color: 'white' }}>Save</button>
    </main>
  );
}`);
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(tree.getByRole('button', { name: 'Settings', exact: true }).first()).toBeVisible();
  await expect.poll(() => saved().frames.find((f) => f.name === 'Settings')?.children.map((c) => c.text).filter(Boolean)).toEqual(['Settings', 'Wi-Fi', 'On', 'Save']);
  await expect.poll(() => saved().frames.find((f) => f.name === 'Settings')?.fill).toBe('#f2f2f7');
  // A screenshot placed as a picture: Rebuild as layers sends it to Mobius with the design.
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGM4EaABRAwQCgAljgUBqTNxyAAAAABJRU5ErkJggg==', 'base64');
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Image');
  await (await chooser).setFiles({ name: 'screenshot.png', mimeType: 'image/png', buffer: png });
  await expect(inspector().getByRole('button', { name: 'Rebuild as layers' })).toBeVisible();
  await inspector().getByRole('button', { name: 'Rebuild as layers' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toContainText('Rebuilt the settings screen as layers.');
  const user = [...(model!.requests[0]!.messages as { role: string; content: unknown }[])].reverse().find((m) => m.role === 'user')!;
  const parts = user.content as { type: string; text?: string; image_url?: { url: string } }[];
  expect(parts.some((p) => p.image_url?.url.startsWith('data:image/'))).toBe(true);
  expect(JSON.stringify(parts)).toContain('Rebuild what it shows as editable layers');
});

test('a big design (200 frames, 10,000 layers) opens as a picture per frame, draws only what is near the view, and an edit saves', async () => {
  // Bigger than a page of writing may be (1 MB): the design is JSON and is kept whole.
  const frames = Array.from({ length: 200 }, (_, f) => ({
    id: `f${f}`, name: f === 0 ? 'Home' : `Screen ${f}`, x: (f % 20) * 460, y: Math.floor(f / 20) * 900, w: 393, h: 852, fill: '#ffffff',
    children: Array.from({ length: 50 }, (_, i) => (i % 3 === 0
      ? { id: `n${f}-${i}`, type: 'text', name: `Label ${i}`, x: 16, y: 16 + i * 16, w: 200, h: 14, text: `Row ${i} of screen ${f}`, size: 11 }
      : { id: `n${f}-${i}`, type: 'rect', name: i === 1 ? 'Card' : `Box ${i}`, x: 16, y: 16 + i * 16, w: 120, h: 12, fill: '#e5e5ea', radius: 4 })),
  }));
  fs.writeFileSync(file(), JSON.stringify({ version: 1, styles: [], frames }));
  expect(fs.statSync(file()).size).toBeGreaterThan(1024 * 1024);
  await start();
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  // Seen whole, each frame is one picture of itself, not its 50 layers; the layer list shows a frame's layers when opened.
  await expect(canvas().locator('.design-thumb')).toHaveCount(200);
  expect(await canvas().locator('.design-node').count()).toBe(0);
  await expect(tree.getByRole('button', { name: 'Card', exact: true })).toHaveCount(0);
  await tree.getByRole('button', { name: 'Show the layers of Home', exact: true }).click();
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  // Picked, its frame is drawn as layers again; zoomed in on it, frames far from the view are left out.
  await expect(canvas().getByLabel('Rectangle Card')).toHaveCount(1);
  await shell().keyboard.press('Shift+2');
  await expect.poll(async () => canvas().locator('.design-node').count()).toBeLessThan(2000);
  expect(await canvas().locator('.design-node').count()).toBeGreaterThan(49);
  const started = Date.now();
  await canvas().focus();
  await shell().keyboard.press('Shift+ArrowRight');
  await expect.poll(() => (saved().frames[0]!.children.find((c) => c.id === 'n0-1') as { x: number }).x, { timeout: 10_000 }).toBe(26);
  console.log(`[e2e timing] big design nudge saved in ${Date.now() - started} ms`);
});

test('with no designs at all, the empty page starts one itself: New design is right there', async () => {
  fs.rmSync(path.join(userData, 'workspace', 'designs'), { recursive: true, force: true });
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Design');
  await shell().keyboard.press('Enter');
  const empty = shell().getByRole('region', { name: 'Design', exact: true });
  await expect(empty).toContainText('No designs yet');
  await empty.getByRole('button', { name: 'New design' }).click();
  await expect(empty.getByText('No designs yet')).toHaveCount(0);
  await expect.poll(() => fs.readdirSync(path.join(userData, 'workspace', 'designs', 'Designs')).filter((f) => f.endsWith('.json')).length).toBe(1);
});

test('the picked layers are grouped and taken apart by name, Try it plays the design, and Export waits for a picked frame', async () => {
  await start();
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `design-${name}.png`) });
  };
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Title', exact: true }).click();
  await tree.getByRole('button', { name: 'Card', exact: true }).click({ modifiers: ['Shift'] });
  await shot('draw');
  await runTool(shell(), 'Group');
  await expect.poll(() => (saved().frames[0] as { groups?: unknown }).groups).toEqual([{ id: 'g4', name: 'Group 1' }]);
  await runTool(shell(), 'Ungroup');
  await expect.poll(() => (saved().frames[0] as { groups?: unknown[] }).groups ?? []).toEqual([]);
  await shell().getByRole('button', { name: 'Try it', exact: true }).click();
  await expect(shell().getByRole('dialog', { name: 'Present' })).toBeVisible();
  await shell().keyboard.press('Escape');
  // The exports wait for a picked frame.
  const exports = async () => {
    await shell().getByRole('button', { name: 'Export', exact: true }).click();
    const png = shell().getByRole('menuitem', { name: 'Export frame as PNG' });
    await expect(png).toBeEnabled();
    await shell().keyboard.press('Escape');
    await expect(shell().getByRole('menu')).toHaveCount(0);
  };
  await canvas().focus();
  await shell().keyboard.press('Escape');
  await tree.getByRole('button', { name: 'Home', exact: true }).click();
  await exports();
});
test('stars and polygons, corners one by one, a layer’s look copied, comments on the canvas, and hover links and frames that go on by themselves', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...HOME, frames: [...HOME.frames, { id: 'f2', name: 'Next', x: 473, y: 0, w: 393, h: 852, fill: '#ffffff', children: [] }] }));
  await start();
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `design-${name}.png`) });
  };
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  const home = await canvas().getByLabel('Frame Home').boundingBox();
  const at = (fx: number, fy: number) => ({ x: home!.x + home!.width * fx, y: home!.y + home!.height * fy });
  type Saved = typeof HOME & { comments?: { frame?: string; text: string; done?: boolean }[] };
  const layers = () => saved().frames[0]!.children as unknown as { id: string; type: string; name: string; fill: string; shape?: unknown; points?: unknown[]; corners?: number[]; link?: string; trigger?: string }[];

  // A star drawn with a click; its points can be changed after.
  await runTool(shell(), 'Star');
  const p = at(0.3, 0.7);
  await shell().mouse.click(p.x, p.y);
  await expect.poll(() => layers().at(-1)).toMatchObject({ type: 'path', name: 'Star', shape: { sides: 5, inner: 0.38 } });
  await inspector().getByRole('textbox', { name: 'Points', exact: true }).fill('6');
  await inspector().getByRole('textbox', { name: 'Points', exact: true }).press('Enter');
  await expect.poll(() => layers().at(-1)?.points?.length).toBe(12);
  await runTool(shell(), 'Polygon');
  const q = at(0.7, 0.7);
  await shell().mouse.click(q.x, q.y);
  await expect.poll(() => layers().at(-1)).toMatchObject({ name: 'Polygon', shape: { sides: 3 } });

  // Corners one by one on the card.
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await inspector().getByRole('button', { name: 'Each corner' }).click();
  await inspector().getByRole('textbox', { name: 'Top left', exact: true }).fill('0');
  await inspector().getByRole('textbox', { name: 'Top left', exact: true }).press('Enter');
  await expect.poll(() => layers().find((l) => l.id === 'n2')?.corners).toEqual([0, 20, 20, 20]);
  await shot('corners');

  // The card's look onto the star; then Select matching layers finds a copy of the card.
  await shell().keyboard.press('Control+Alt+c');
  await tree.getByRole('button', { name: 'Star', exact: true }).click();
  await shell().keyboard.press('Control+Alt+v');
  await expect.poll(() => layers().find((l) => l.name === 'Star')?.fill).toBe('#f2f2f7');
  await tree.getByRole('button', { name: 'Card', exact: true }).click();
  await shell().keyboard.press('Control+d');
  await expect.poll(() => layers().filter((l) => l.type === 'rect')).toHaveLength(2);
  await tree.getByRole('button', { name: 'Title', exact: true }).click();
  await tree.getByRole('button', { name: 'Card', exact: true }).first().click();
  await shell().keyboard.press('Control+Alt+a');
  await expect(inspector().locator('.design-panel-title').first()).toHaveText('2 layers');

  // A comment pinned on the frame, then resolved.
  await shell().keyboard.press('Escape');
  await runTool(shell(), 'Comment');
  const c = at(0.8, 0.12);
  await shell().mouse.click(c.x, c.y);
  await shell().getByRole('dialog', { name: 'New comment' }).getByRole('textbox', { name: 'Comment' }).fill('Bigger title?');
  await shell().keyboard.press('Enter');
  await expect.poll(() => (saved() as Saved).comments).toEqual([expect.objectContaining({ frame: 'f1', text: 'Bigger title?' })]);
  const pin = canvas().getByRole('button', { name: 'Comment 1: Bigger title?' });
  await expect(pin).toBeVisible();
  await shell().locator('.one-bar').getByRole('button', { name: /^Comments/ }).click();
  await expect(inspector().getByRole('list', { name: 'Comments' })).toContainText('Bigger title?');
  await pin.click();
  await shot('comment');
  await shell().getByRole('dialog', { name: 'Comment', exact: true }).getByRole('button', { name: 'Resolve' }).click();
  await expect.poll(() => (saved() as Saved).comments?.[0]?.done).toBe(true);
  await expect(pin).toBeHidden();
  await expect(inspector().getByRole('button', { name: 'Show resolved (1)' })).toBeVisible();

  // The card goes to Next on hover; Home goes on to Next by itself.
  await tree.getByRole('button', { name: 'Card', exact: true }).first().click();
  await inspector().getByRole('combobox', { name: 'On click' }).selectOption({ label: 'Go to Next' });
  await inspector().getByRole('combobox', { name: 'Starts' }).selectOption('hover');
  await expect.poll(() => layers().find((l) => l.link)).toMatchObject({ name: 'Card', link: 'f2', trigger: 'hover' });
  await tree.getByRole('button', { name: 'Home', exact: true }).click();
  await inspector().getByRole('checkbox', { name: 'Goes on by itself' }).check();
  await inspector().getByRole('textbox', { name: 'After ms', exact: true }).fill('600');
  await inspector().getByRole('textbox', { name: 'After ms', exact: true }).press('Enter');
  await expect.poll(() => (saved().frames[0] as { after?: unknown }).after).toEqual({ ms: 600, to: 'f2' });
  await shell().mouse.move(0, 0);
  await shell().keyboard.press('Control+Alt+Enter');
  const show = shell().getByRole('dialog', { name: 'Present' });
  await expect(show.getByLabel('Frame Home')).toBeVisible();
  await expect(show.getByLabel('Frame Next')).toBeVisible({ timeout: 5000 });
  await shell().keyboard.press('r');
  await expect(show.getByLabel('Frame Home')).toBeVisible();
  await show.getByRole('button', { name: 'Card: go to Next' }).hover();
  await expect(show.getByLabel('Frame Next')).toBeVisible();
  await shell().keyboard.press('Escape');
});

test('a screen slides up over the one before, which goes once it is there, and back slides it away again', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...HOME, frames: [
    { ...HOME.frames[0], children: HOME.frames[0]!.children.map((n) => (n.name === 'Card' ? { ...n, link: 'f2', transition: 'slide-up' } : n)) },
    { id: 'f2', name: 'Next', x: 473, y: 0, w: 393, h: 852, fill: '#ffffff', radius: 30, children: [] },
  ] }));
  await start();
  await canvas().focus();
  await shell().keyboard.press('Control+Alt+Enter');
  const show = shell().getByRole('dialog', { name: 'Present' });
  await show.getByRole('button', { name: 'Card: go to Next' }).click();
  await expect(show.getByLabel('Frame Next')).toHaveAttribute('data-over', '');
  await expect(show.locator('[data-was]')).toHaveCount(0);
  await shell().keyboard.press('Backspace');
  await expect(show.getByLabel('Frame Home')).toHaveAttribute('data-back', 'true');
  await expect(show.locator('[data-was]')).toHaveCount(0);
  await expect(show.getByRole('button', { name: 'Card: go to Next' })).toBeVisible();
});

test('smart animate moves a layer of the same name from one frame to the next; the eyedropper picks a fill and, with I, a text color', async () => {
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `design-${name}.png`) });
  };
  fs.writeFileSync(file(), JSON.stringify({ ...HOME, frames: [
    HOME.frames[0],
    { id: 'f2', name: 'Next', x: 473, y: 0, w: 393, h: 852, fill: '#ffffff', radius: 30, children: [
      { id: 'm1', type: 'text', name: 'Title', x: 24, y: 40, w: 345, h: 40, text: 'Lisbon offsite', size: 24, weight: 700, color: 'style:Ink' },
      { id: 'm2', type: 'rect', name: 'Card', x: 0, y: 100, w: 393, h: 500, fill: '#f2f2f7', radius: 0 },
      { id: 'm3', type: 'text', name: 'Details', x: 24, y: 620, w: 345, h: 30, text: 'Three days by the river', size: 16, weight: 400, color: 'style:Ink' },
    ] },
  ] }));
  await start();
  // The screen's eyedropper is the system's: here it gives a set colour.
  await shell().evaluate(() => {
    (window as unknown as { picks: string[] }).picks = ['#ff3366', '#00aa55'];
    (window as unknown as { EyeDropper: unknown }).EyeDropper = class { open() { return Promise.resolve({ sRGBHex: (window as unknown as { picks: string[] }).picks.shift()! }); } };
  });
  const tree = shell().getByRole('tree', { name: 'Frames and layers' });
  await tree.getByRole('button', { name: 'Card', exact: true }).first().click();
  await inspector().getByRole('combobox', { name: 'On click' }).selectOption({ label: 'Go to Next' });
  await inspector().getByRole('combobox', { name: 'Comes in' }).selectOption({ label: 'Smart animate' });
  await expect.poll(() => saved().frames[0]!.children[1]).toMatchObject({ link: 'f2', transition: 'smart' });
  await shot('smart-animate-inspector');

  await shell().keyboard.press('Control+Alt+Enter');
  const show = shell().getByRole('dialog', { name: 'Present' });
  await show.getByRole('button', { name: 'Card: go to Next' }).click();
  const next = show.getByLabel('Frame Next');
  // Part-way through: the card is growing from where it was.
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'design-smart-animate-moving.png') });
  await expect(next).toHaveAttribute('data-enter', 'smart');
  // Title and Card move from where they were; Details is new and fades in.
  await expect(next.locator('.design-present-art:not([data-was])')).toHaveAttribute('data-moved', '2');
  // The screen before goes once this one is in its place.
  await expect(next.locator('[data-was]')).toHaveCount(0);
  await expect(next.locator('g[data-layer]')).toHaveCount(3);
  // Back plays it the other way.
  await shell().keyboard.press('Backspace');
  await expect(show.getByLabel('Frame Home').locator('.design-present-art:not([data-was])')).toHaveAttribute('data-moved', '2');
  await shell().keyboard.press('Escape');
  await expect(show).toHaveCount(0);

  // The fill's eyedropper picks a colour from the screen.
  await tree.getByRole('button', { name: 'Card', exact: true }).first().click();
  await inspector().getByRole('button', { name: 'Pick fill from the screen' }).click();
  await expect.poll(() => saved().frames[0]!.children[1]!.fill).toBe('#ff3366');
  await shot('eyedropper');
  // I gives the chosen text its colour from the screen.
  await tree.getByRole('button', { name: 'Title', exact: true }).first().click();
  await canvas().focus();
  await shell().keyboard.press('i');
  await expect.poll(() => saved().frames[0]!.children[0]!.color).toBe('#00aa55');
});

test('Find and replace changes a word in every text layer at once, shows where it is, and Undo puts it back', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...DARK, frames: DARK.frames.map((f, i) => (i ? { ...f, name: 'Night' } : f)) }));
  await start();
  await runTool(shell(), 'Find and replace…');
  const dialog = shell().getByRole('dialog', { name: 'Find and replace' });
  await dialog.getByRole('textbox', { name: 'Find', exact: true }).fill('lisbon');
  await expect(dialog.getByRole('status')).toHaveText('2 matches in 2 layers');
  await expect(dialog.getByRole('list', { name: 'Found in' }).getByRole('button')).toHaveCount(2);
  await dialog.getByRole('checkbox', { name: 'Match case' }).click();
  await expect(dialog.getByRole('status')).toHaveText('No matches.');
  await dialog.getByRole('checkbox', { name: 'Match case' }).click();
  await dialog.getByRole('textbox', { name: 'Replace with', exact: true }).fill('Porto');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'design-find.png') });
  await dialog.getByRole('button', { name: 'Replace all' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => saved().frames.map((f) => f.children[0]!.text)).toEqual(['Porto offsite', 'Porto offsite']);
  await expect(canvas().getByLabel('Text Title').first()).toHaveText('Porto offsite');
  await canvas().focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().frames.map((f) => f.children[0]!.text)).toEqual(['Lisbon offsite', 'Lisbon offsite']);

  // A row in the list picks the layer where it was found.
  await runTool(shell(), 'Find and replace…');
  await dialog.getByRole('textbox', { name: 'Find', exact: true }).fill('offsite');
  await dialog.getByRole('list', { name: 'Found in' }).getByRole('button').last().click();
  await expect(inspector().getByRole('textbox', { name: 'Text', exact: true })).toHaveValue('Lisbon offsite');
});

test('All designs shows every design by its picture: a click opens one, and the open one again comes back to it', async () => {
  const other = { ...HOME, frames: [{ ...HOME.frames[0]!, name: 'Poster', fill: '#ff3b30' }] };
  const poster = path.join(path.dirname(file()), 'Poster.json');
  fs.writeFileSync(poster, JSON.stringify(other));
  // Older than Home: Design opens the newest one.
  fs.utimesSync(poster, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  await start();
  await runTool(shell(), 'Designs as pictures');
  const wall = shell().getByRole('group', { name: 'Your designs' });
  await expect(wall.getByRole('button')).toHaveCount(3);
  await expect(canvas()).toHaveCount(0);
  // Each is drawn from its file, on the wall and beside its name in the list.
  await expect(wall.locator('img')).toHaveCount(2);
  await expect(shell().locator('.side .row-cover img')).toHaveCount(2);
  const red = await wall.getByRole('button', { name: /^Poster/ }).locator('img').evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, img.naturalWidth / 2, img.naturalHeight * 0.8, 1, 1, 0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  });
  expect(red[0]).toBeGreaterThan(200);
  expect(red[2]).toBeLessThan(100);
  await wall.getByRole('button', { name: /^Home/ }).click();
  await expect(canvas().getByLabel('Frame Home')).toBeVisible();
  await runTool(shell(), 'Designs as pictures');
  await wall.getByRole('button', { name: /^Poster/ }).click();
  await expect(canvas().getByLabel('Frame Poster')).toBeVisible();
  // The open one, chosen in the list, comes back to it too.
  await runTool(shell(), 'Designs as pictures');
  await expect(wall).toBeVisible();
  await shell().locator('.side .list-row[aria-current="page"]').click();
  await expect(canvas().getByLabel('Frame Poster')).toBeVisible();
});
