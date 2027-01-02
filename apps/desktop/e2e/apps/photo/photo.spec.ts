import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

// A 4 × 4 picture: sky on top, hills below.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAEAgMAAADUn3btAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAJUExURX+z5m+PTv///yURNH0AAAABYktHRAJmC3xkAAAAB3RJTUUH6gsICzIQNf0gTgAAABBJREFUCNdjYGBgYAhlCAUAAVwAq6n8OZAAAAAASUVORK5CYII=', 'base64');
const WARM = { version: 1, adjustments: [{ id: 'a1', name: 'Warm the hills', warmth: 40, area: { kind: 'below', at: 0.5, soft: 0.1 } }] };

// With the Desk on (MOBIUS_DESK=on) Photo has no side bar and its settings stand in a card, tried here with all of them showing.
const DESK = process.env.MOBIUS_DESK !== 'off';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-photo-'));
  fs.mkdirSync(album(), { recursive: true });
  fs.writeFileSync(path.join(album(), 'coastline.png'), PNG);
  if (DESK) fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ agentPrivateUrls: true, setupDone: true, approvalMode: 'manual', morningBrief: false, foresight: 'off' }));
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
function album() { return path.join(userData, 'workspace', 'photos', 'Lisbon'); }
const editsFile = () => path.join(album(), 'coastline.png.edits.json');
const panel = (): Locator => shell().getByRole('region', { name: 'Adjustments' });
const tools = (): Locator => shell().getByRole('toolbar', { name: 'Tools' });
/** The tools in the bar, by name, in order. */
const words = () => tools().getByRole('button').evaluateAll((all) => all.filter((b) => b.checkVisibility()).map((b) => b.getAttribute('aria-label')));
/** Chooses one of the ways to edit. */
const edit = async (name: string) => {
  if (!DESK || name !== 'Fill') { await shell().getByRole('radiogroup', { name: 'Edit' }).getByRole('radio', { name, exact: true }).click(); return; }
  await shell().getByRole('button', { name: /^More(: .*)?$/ }).click();
  await shell().getByRole('menuitemcheckbox', { name: /^Fill/ }).click();
};
/** The albums: at the left, or with the Desk on opened from the keys. */
const albumList = async (): Promise<Locator> => {
  if (!DESK) return shell().getByRole('region', { name: 'Albums' });
  const list = shell().locator('.ui-panel[data-panel="list"]');
  if (!(await list.isVisible())) await shell().keyboard.press('Control+\\');
  await expect(list).toBeVisible();
  return list;
};
/** The way to edit that is chosen: a radio, or with the Desk on Fill behind More. */
const nowEditing = (name: string) => (DESK && name === 'Fill' ? expect(shell().getByRole('button', { name: 'More: Fill' })).toBeVisible() : expect(shell().getByRole('radiogroup', { name: 'Edit' }).getByRole('radio', { name, exact: true })).toBeChecked());
/** Another app from Ctrl+K, by its keys. */
async function openDeck(): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(DESK ? 'Kickoff' : 'Slides');
  if (DESK) await expect(shell().getByRole('option').first()).toHaveAccessibleName(/^Kickoff/);
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('region', { name: 'Deck: Kickoff' })).toBeVisible();
  // From the Desk's field the keys are not in the deck yet.
  if (DESK) await shell().getByRole('button', { name: 'Slide 1: Kickoff' }).click();
}
/** Export opens with the settings as they were; its own Export saves. */
const exportBox = (): Locator => shell().getByRole('dialog', { name: /^Export (this photo|\d+ photos)$/ });
/** Export, from the open photo's Share. */
async function openExport(): Promise<void> {
  await shell().getByRole('button', { name: 'Share', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Export…' }).click();
}
const shareSays = async (what: RegExp): Promise<void> => {
  await shell().getByRole('button', { name: 'Share', exact: true }).click();
  await expect(shell().getByRole('menuitem', { name: 'Export…' })).toHaveAccessibleDescription(what);
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('menuitem', { name: 'Export…' })).toHaveCount(0);
};
async function exportNow(): Promise<void> {
  const many = shell().getByRole('button', { name: /^Export \d+ photos?$/ });
  await expect(many.or(shell().getByRole('button', { name: 'Share', exact: true })).first()).toBeVisible();
  if (await many.isVisible()) await many.click(); else await openExport();
  await exportBox().getByRole('button', { name: 'Export', exact: true }).click();
}

async function start(replies: ModelReply[] = [], env: Record<string, string> = {}): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, desk: DESK, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env } });
  // Room for the whole toolbar, as on a laptop; a narrow window moves controls into the ⋯ menu.
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeEnabled({ timeout: 15_000 });
  // Wide enough for the photo, Adjust in the inspector and Mobius side by side (narrower, they take turns over the page).
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Photo');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('img', { name: 'The photo with edits' })).toBeVisible();
  if (DESK) await shell().getByRole('button', { name: 'All settings', exact: true }).click();
}

test('adjustments are kept beside the photo, which never changes, and Export saves a new picture', async () => {
  await start();
  // Adjust, from the toolbar, brings the inspector forward (in a narrow window it takes turns with Mobius).
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  await panel().getByRole('slider', { name: 'Warmth' }).fill('30');
  await panel().getByRole('combobox', { name: 'Applies to' }).click();
  await shell().getByRole('option', { name: 'Below a line' }).click();
  await expect.poll(() => fs.existsSync(editsFile()) && JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0]).toMatchObject({ warmth: 30, area: { kind: 'below' } });
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
  await panel().getByRole('button', { name: 'Hide Adjustment 1' }).click();
  await expect.poll(() => JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0].hidden).toBe(true);
  // Each section of sliders folds away and puts itself back with its own reset.
  await panel().getByRole('button', { name: 'Reset Color' }).click();
  await expect.poll(() => JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0].warmth ?? 0).toBe(0);
  await panel().getByRole('button', { name: 'Color', exact: true }).click();
  await expect(panel().getByRole('slider', { name: 'Warmth' })).toHaveCount(0);
  await panel().getByRole('button', { name: 'Color', exact: true }).click();

  await exportNow();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved as coastline edited.png' })).toBeVisible();
  expect(fs.readFileSync(path.join(album(), 'coastline edited.png')).subarray(0, 2)).toEqual(Buffer.from([0x89, 0x50]));
  // Escape goes back to the album, which now has the exported picture in it.
  // In a narrow window the inspector floats over the right of the page, so the photo is clicked at its corner.
  await shell().getByRole('img', { name: 'The photo with edits' }).click();
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await expect(grid.getByRole('button', { name: 'coastline edited.png' })).toBeVisible();
  await grid.getByRole('button', { name: 'coastline.png' }).click();
  await expect(shell().getByRole('img', { name: 'The photo with edits' })).toBeVisible();
  // The Filmstrip, under the photo, marks the open one and steps to another.
  const strip = shell().getByRole('list', { name: 'Lisbon, one after another' });
  await expect(strip.getByRole('button', { name: 'coastline.png' })).toHaveAttribute('aria-current', 'true');
  await strip.getByRole('button', { name: 'coastline edited.png' }).click();
  await expect(strip.getByRole('button', { name: 'coastline edited.png' })).toHaveAttribute('aria-current', 'true');
});

test('photos are renamed, moved and deleted with their edits, and come back from Recently Deleted', async () => {
  fs.writeFileSync(editsFile(), JSON.stringify(WARM));
  fs.mkdirSync(path.join(userData, 'workspace', 'photos', 'Porto'), { recursive: true });
  await start();
  await shell().getByRole('img', { name: 'The photo with edits' }).click();
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await grid.getByRole('button', { name: 'coastline.png' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Rename' }).click();
  await shell().getByRole('textbox', { name: 'Photo name' }).fill('shore');
  await shell().keyboard.press('Enter');
  await expect(grid.getByRole('button', { name: 'shore.png' })).toBeVisible();
  expect(fs.existsSync(path.join(album(), 'shore.png.edits.json'))).toBe(true);

  await grid.getByRole('button', { name: 'shore.png' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Move to Porto' }).click();
  const porto = path.join(userData, 'workspace', 'photos', 'Porto');
  await expect.poll(() => fs.existsSync(path.join(porto, 'shore.png.edits.json'))).toBe(true);

  await (await albumList()).getByRole('button', { name: /Porto/ }).click();
  const inPorto = shell().getByRole('list', { name: 'Photos in Porto' });
  await inPorto.getByRole('button', { name: 'shore.png' }).focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => fs.existsSync(path.join(porto, 'shore.png'))).toBe(false);

  await (await albumList()).getByRole('button', { name: /Recently Deleted/ }).click();
  const bin = shell().getByRole('list', { name: 'Photos in Recently Deleted' });
  await bin.getByRole('button', { name: 'shore.png from Porto' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Recover' }).click();
  await expect.poll(() => fs.existsSync(path.join(porto, 'shore.png.edits.json'))).toBe(true);
  expect(fs.readFileSync(path.join(porto, 'shore.png'))).toEqual(PNG);
});

test('a filter and a turn are kept with the edits, and undo takes them back one at a time', async () => {
  await start();
  const read = () => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')) : null);
  await edit('Filters');
  await shell().getByRole('radiogroup', { name: 'Filters' }).getByRole('radio', { name: 'Mono' }).click();
  await expect.poll(() => read()?.adjustments[0]).toMatchObject({ id: 'filter', name: 'Mono', saturation: -100 });
  await edit('Crop');
  const crop = shell().getByRole('region', { name: 'Crop' });
  await crop.getByRole('button', { name: 'Rotate left' }).click();
  await expect.poll(() => read()?.geometry?.turns).toBe(1);
  await crop.getByRole('button', { name: 'Done' }).click();
  // In a narrow window the inspector floats over the right of the page, so the photo is clicked at its corner.
  await shell().getByRole('img', { name: 'The photo with edits' }).click();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => read()?.geometry).toBeUndefined();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => read()?.adjustments).toEqual([]);
  await shell().keyboard.press('Control+Shift+z');
  await expect.poll(() => read()?.adjustments[0]?.name).toBe('Mono');
  // The photo itself never changes.
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
});

test('Mobius adds an adjustment to the edits, shown dashed, and it is kept or discarded', async () => {
  await start([
    callsTool('files-write', { path: 'photos/Lisbon/coastline.png.edits.json', content: JSON.stringify(WARM) }),
    says(['Added Warm the hills, below the middle; the sky is untouched.']),
  ]);
  // Photo's Adjust is in the inspector; Mobius's suggestions are in the Mobius panel beside it.
  await shell().getByRole('button', { name: 'Warm it up' }).click();
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant')).toContainText('sky is untouched');
  // The picture itself goes too, for models that read pictures.
  const sent = (model!.requests[0]!.messages as Array<{ role: string; content: unknown }>).filter((m) => m.role === 'user').pop()!.content as Array<{ type: string }>;
  expect(sent.map((p) => p.type)).toEqual(['text', 'image_url']);
  // The change is waiting, dashed, at the top of Adjust in the inspector.
  await edit('Adjust');
  const change = shell().getByRole('group', { name: "Mobius's change" });
  await expect(change).toContainText('Mobius changed Warm the hills');
  await expect(panel().getByRole('option', { name: /Warm the hills/ })).toHaveAttribute('data-proposed', 'true');
  await change.getByRole('button', { name: 'Discard' }).click();
  await expect.poll(() => fs.existsSync(editsFile())).toBe(false);
  await expect(panel().getByRole('option', { name: /Warm the hills/ })).toHaveCount(0);
});

test('Mobius\'s change to the open photo shows as it lands, and its Keep comes when the turn ends', async () => {
  // The answer comes slowly, so the turn is still running when the edits have changed.
  await start([
    callsTool('files-write', { path: 'photos/Lisbon/coastline.png.edits.json', content: JSON.stringify(WARM) }),
    says(['Added Warm ', 'the hills.'], 3000),
  ]);
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await edit('Adjust');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('warm the hills');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  const change = shell().getByRole('group', { name: "Mobius's change" });
  await expect(change).toContainText('Mobius changed Warm the hills');
  await expect(panel().getByRole('option', { name: /Warm the hills/ })).toHaveAttribute('data-proposed', 'true');
  await expect(log.locator('.msg.assistant').last()).not.toHaveText('Added Warm the hills.');
  await expect(change.getByRole('button', { name: 'Keep' })).toHaveCount(0);
  await expect(log.locator('.msg.assistant').last()).toHaveText('Added Warm the hills.', { timeout: 15_000 });
  await change.getByRole('button', { name: 'Keep' }).click();
  await expect(change).toHaveCount(0);
  expect(JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0].name).toBe('Warm the hills');
});

// A 64 × 48 picture: sky over grass, with a dark speck in the sky at (22, 14).
const SPECK = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAf0lEQVR4nO3XoQ2AMBBAUUo6FEMwAXMgGII5EIyARjBJ58BW98TPJf+5E03u51TLcbcps5leIMoAmgE0A2gG0Ayg1cjja1/6cTu/2DIj0l/AAFr6gOKHBmYAzQCaATQDaAbQ0gfU91npHULSX8AAmgE0A2gG0AygGUAzgGYA7QcDRgk9026rlgAAAABJRU5ErkJggg==', 'base64');

test('Retouch fills a spot clicked on the photo from a patch nearby, kept with the edits', async () => {
  fs.writeFileSync(path.join(album(), 'coastline.png'), SPECK);
  await start();
  await edit('Retouch');
  const kinds = shell().getByRole('region', { name: 'Retouch' });
  await expect(kinds.locator('.photo-meta')).toHaveText('No spots yet');
  await kinds.getByRole('slider', { name: 'Size' }).fill('60');
  // The speck's colour on the picture as shown, before and after.
  const speck = () => shell().getByRole('img', { name: 'The photo with edits' }).evaluate((c: HTMLCanvasElement) => {
    const x = Math.round((22 / 63) * (c.width - 1)), y = Math.round((14 / 47) * (c.height - 1));
    return [...c.getContext('2d')!.getImageData(x, y, 1, 1).data.slice(0, 3)];
  });
  // Drawn: the sky shows round the speck, and the speck is dark.
  const sky = () => shell().getByRole('img', { name: 'The photo with edits' }).evaluate((c: HTMLCanvasElement) => (c.width > 1 ? c.getContext('2d')!.getImageData(2, 2, 1, 1).data[2]! : 0));
  await expect.poll(sky).toBeGreaterThan(200);
  expect((await speck())[2]).toBeLessThan(80);
  const spots = shell().getByRole('group', { name: 'Spots to clean up' });
  const box = (await spots.boundingBox())!;
  await shell().mouse.click(box.x + box.width * (22.5 / 64), box.y + box.height * (14.5 / 48));
  await expect(kinds.locator('.photo-meta')).toHaveText('1 spot');
  await expect.poll(() => fs.existsSync(editsFile()) && JSON.parse(fs.readFileSync(editsFile(), 'utf8')).retouch?.length).toBe(1);
  const spot = JSON.parse(fs.readFileSync(editsFile(), 'utf8')).retouch[0] as { x: number; y: number; sy: number };
  expect(spot.x).toBeCloseTo(22 / 63, 1);
  expect(spot.sy).toBeLessThan(30 / 47);
  await expect.poll(async () => (await speck())[2]).toBeGreaterThan(180);
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(SPECK);
  await expect(shell().getByRole('status').filter({ hasText: '1 edit · Original kept' })).toBeVisible();
  // Taken back, the speck is there again.
  await kinds.getByRole('button', { name: 'Remove last' }).click();
  await expect.poll(() => JSON.parse(fs.readFileSync(editsFile(), 'utf8')).retouch).toBeUndefined();
  await expect.poll(async () => (await speck())[2]).toBeLessThan(80);
});


test('an adjustment painted with the brush reaches only where it was painted, and erasing takes it back', async () => {
  fs.writeFileSync(path.join(album(), 'coastline.png'), SPECK);
  await start();
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  await panel().getByRole('slider', { name: 'Exposure' }).fill('-100');
  await panel().getByRole('combobox', { name: 'Applies to' }).click();
  await shell().getByRole('option', { name: 'Where you paint' }).click();
  await expect(panel().locator('.photo-meta')).toHaveText('Paint on the photo; hold Alt to erase');
  // Nothing painted yet: the sky in the top corner is as it was.
  const sky = (x: number) => shell().getByRole('img', { name: 'The photo with edits' }).evaluate((c: HTMLCanvasElement, at) => (c.width > 1 ? c.getContext('2d')!.getImageData(Math.round(at * (c.width - 1)), 2, 1, 1).data[2]! : 0), x);
  await expect.poll(() => sky(0.05)).toBeGreaterThan(200);
  await panel().getByRole('slider', { name: 'Size', exact: true }).fill('60');
  const canvas = shell().getByRole('group', { name: 'Paint where the adjustment applies' });
  const box = (await canvas.boundingBox())!;
  const drag = async (from: number, to: number) => {
    await shell().mouse.move(box.x + box.width * from, box.y + 4);
    await shell().mouse.down();
    for (let i = 1; i <= 8; i++) await shell().mouse.move(box.x + box.width * (from + ((to - from) * i) / 8), box.y + 4);
    await shell().mouse.up();
  };
  await drag(0.02, 0.3);
  await expect(panel().locator('.photo-meta')).toHaveText('1 stroke');
  await expect.poll(() => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0]?.area?.strokes?.[0]?.points.length ?? 0 : 0)).toBeGreaterThan(4);
  await expect.poll(() => sky(0.05)).toBeLessThan(150);
  expect(await sky(0.9)).toBeGreaterThan(200);
  // Erasing over the same place takes the adjustment away there; Remove last brings it back.
  await panel().getByRole('button', { name: 'Erase', exact: true }).click();
  await drag(0.0, 0.2);
  await expect(panel().locator('.photo-meta')).toHaveText('2 strokes');
  await expect.poll(() => sky(0.05)).toBeGreaterThan(200);
  await panel().getByRole('button', { name: 'Remove last' }).click();
  await expect.poll(() => sky(0.05)).toBeLessThan(150);
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(SPECK);
});

const RED = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGO4IyKCFTEMLQkAmD9BAZzFjLYAAAAASUVORK5CYII=', 'base64');

test('another picture from the album is placed over the photo, moved, faded and blended, and neither picture changes', async () => {
  fs.writeFileSync(path.join(album(), 'coastline.png'), SPECK);
  fs.writeFileSync(path.join(album(), 'stamp.png'), RED);
  await start();
  await edit('Adjust');
  const at = (u: number, v: number) => shell().getByRole('img', { name: 'The photo with edits' }).evaluate((c: HTMLCanvasElement, [x, y]) => (c.width > 1 ? [...c.getContext('2d')!.getImageData(Math.round(x! * (c.width - 1)), Math.round(y! * (c.height - 1)), 1, 1).data.slice(0, 3)] : [0, 0, 0]), [u, v]);
  await expect.poll(async () => (await at(0.5, 0.1))[2]).toBeGreaterThan(200);
  await panel().getByRole('button', { name: 'Place a picture' }).click();
  await shell().getByRole('menuitem', { name: 'stamp.png' }).click();
  await expect(panel().getByRole('option', { name: /stamp/ })).toHaveAttribute('aria-selected', 'true');
  // In the middle of the photo, red; the sky at the top is as it was.
  await expect.poll(async () => (await at(0.5, 0.5))[0]).toBeGreaterThan(200);
  expect((await at(0.5, 0.05))[2]).toBeGreaterThan(200);
  await expect.poll(() => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).images?.[0]?.file : null)).toBe('stamp.png');
  // Dragged up and left, it leaves the middle.
  const box = (await shell().getByRole('group', { name: 'Move stamp' }).boundingBox())!;
  const frameBox = (await shell().locator('.photo-frame').boundingBox())!;
  // Taken by its top left: on this small photo its corner handle covers the rest of it.
  await shell().mouse.move(box.x + 3, box.y + 3);
  await shell().mouse.down();
  await shell().mouse.move(box.x + 3 - frameBox.width * 0.3, box.y + 3 - frameBox.height * 0.25, { steps: 6 });
  await shell().mouse.up();
  await expect.poll(() => JSON.parse(fs.readFileSync(editsFile(), 'utf8')).images[0].x).toBeLessThan(0.3);
  await expect.poll(async () => (await at(0.5, 0.5))[0]).toBeLessThan(150);
  // Faded out, it is gone; Multiply over the sky darkens it instead.
  await panel().getByRole('slider', { name: 'Opacity' }).fill('0');
  await expect.poll(async () => (await at(0.2, 0.25))[2]).toBeGreaterThan(200);
  await panel().getByRole('slider', { name: 'Opacity' }).fill('100');
  await panel().getByRole('combobox', { name: 'Blend' }).click();
  await shell().getByRole('option', { name: 'Multiply' }).click();
  await expect.poll(() => JSON.parse(fs.readFileSync(editsFile(), 'utf8')).images[0]).toMatchObject({ blend: 'multiply', opacity: 1 });
  await expect.poll(async () => (await at(0.2, 0.25))[2]).toBeLessThan(80);
  // Export carries it; Delete takes it away.
  await exportNow();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved as coastline edited.png' })).toBeVisible();
  await panel().getByRole('button', { name: 'Delete picture' }).click();
  await expect.poll(() => JSON.parse(fs.readFileSync(editsFile(), 'utf8')).images).toBeUndefined();
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(SPECK);
  expect(fs.readFileSync(path.join(album(), 'stamp.png'))).toEqual(RED);
});

test('stars and flags mark photos with Lightroom\'s keys, are kept beside them, and choose what the album shows', async () => {
  fs.writeFileSync(path.join(album(), 'harbour.png'), PNG);
  await start();
  const read = (name: string) => { const f = path.join(album(), `${name}.edits.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) as { rating?: number; flag?: string; adjustments: unknown[] } : null; };
  // On the open photo: 4 gives it four stars, which are not an edit.
  await shell().getByRole('img', { name: 'The photo with edits' }).click();
  await shell().keyboard.press('4');
  const marks = shell().getByRole('group', { name: 'Stars and flag' });
  await expect(marks.getByRole('button', { name: '4 stars' })).toHaveAttribute('aria-pressed', 'true');
  await expect(marks.getByRole('button', { name: '5 stars' })).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => read('coastline.png')?.rating).toBe(4);
  await expect(shell().getByRole('status').filter({ hasText: 'No edits' })).toBeVisible();
  await marks.getByRole('button', { name: 'Pick' }).click();
  await expect.poll(() => read('coastline.png')?.flag).toBe('pick');
  // In the grid: X rejects the photo with the focus.
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await expect(grid.getByRole('button', { name: 'coastline.png, Pick, 4 stars' })).toBeVisible();
  await grid.getByRole('button', { name: 'harbour.png' }).focus();
  await shell().keyboard.press('x');
  await expect.poll(() => read('harbour.png')?.flag).toBe('reject');
  await expect(grid.getByRole('button', { name: 'harbour.png, Rejected' })).toBeVisible();
  // Show: picks, rejects, so many stars.
  const show = async (label: string) => { await shell().getByRole('button', { name: /^Show: / }).click(); await shell().getByRole('menuitemcheckbox', { name: label, exact: true }).click(); };
  await show('Picks');
  await expect(grid.getByRole('button', { name: /coastline/ })).toBeVisible();
  await expect(grid.getByRole('button', { name: /harbour/ })).toHaveCount(0);
  await show('Rejected');
  await expect(grid.getByRole('button', { name: /coastline/ })).toHaveCount(0);
  await expect(grid.getByRole('button', { name: /harbour/ })).toBeVisible();
  await show('★★★★★');
  await expect(shell().getByText('No photos to show')).toBeVisible();
  await shell().getByRole('button', { name: 'Show all photos' }).click();
  await expect(grid.getByRole('button', { name: /harbour|coastline/ })).toHaveCount(2);
  expect(fs.readFileSync(path.join(album(), 'harbour.png'))).toEqual(PNG);
});

test('edits copy from one photo and paste on others, from the photo and the grid, the parts chosen only, its marks kept (Copy Settings)', async () => {
  fs.writeFileSync(path.join(album(), 'coastline.png.edits.json'), JSON.stringify({ version: 1, adjustments: [{ id: 'a1', name: 'Warm', warmth: 30 }], geometry: { turns: 0, flip: true, straighten: 0, crop: { x: 0.1, y: 0, w: 0.8, h: 1 } }, rating: 5 }));
  fs.writeFileSync(path.join(album(), 'harbour.png'), PNG);
  fs.writeFileSync(path.join(album(), 'tower.png'), PNG);
  fs.writeFileSync(path.join(album(), 'tower.png.edits.json'), JSON.stringify({ version: 1, adjustments: [], keywords: ['tram'] }));
  await start();
  type Edits = { adjustments: { name: string; warmth?: number }[]; geometry?: { flip?: boolean }; rating?: number; keywords?: string[] };
  const read = (name: string) => { const f = path.join(album(), `${name}.edits.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) as Edits : null; };
  if (!DESK) await expect(tools().getByRole('button', { name: 'Paste edits' })).toBeDisabled();
  // Copy, with the crop too.
  await runTool(shell(), 'Choose which edits to copy…');
  const box = shell().getByRole('dialog', { name: 'Copy edits' });
  await expect(box.getByRole('checkbox', { name: 'Adjustments and filters' })).toBeChecked();
  await box.getByRole('checkbox', { name: 'Crop, straighten and lens' }).click();
  await box.getByRole('button', { name: 'Copy', exact: true }).click();
  if (!DESK) await expect(shell().getByRole('button', { name: 'Paste edits' })).toHaveAttribute('title', /^Paste 1 adjustment and the crop/);
  // On the next photo, Paste puts them on; its stars are its own.
  await shell().getByRole('button', { name: 'Next photo' }).click();
  await runTool(shell(), 'Paste edits');
  await expect.poll(() => read('harbour.png')?.adjustments.map((a) => a.warmth)).toEqual([30]);
  expect(read('harbour.png')!.geometry?.flip).toBe(true);
  expect(read('harbour.png')!.rating).toBeUndefined();
  // Undo takes the paste off again.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => read('harbour.png')?.adjustments.length ?? 0).toBe(0);
  // In the grid, a photo's menu pastes too, keeping its keywords.
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await grid.getByRole('button', { name: /^tower\.png/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: /^Paste edits/ }).click();
  await expect.poll(() => read('tower.png')?.adjustments.map((a) => a.name)).toEqual(['Warm']);
  expect(read('tower.png')!.keywords).toEqual(['tram']);
  expect(fs.readFileSync(path.join(album(), 'tower.png'))).toEqual(PNG);
});

test('export settings choose the format and size, and the album exports every photo shown at once', async () => {
  fs.writeFileSync(path.join(album(), 'harbour.png'), PNG);
  await start();
  // On the photo: PNG at 1080 px.
  await openExport();
  const box = exportBox();
  await box.getByRole('combobox', { name: 'Format' }).click();
  await shell().getByRole('option', { name: 'PNG', exact: true }).click();
  await expect(box.getByRole('slider', { name: 'Quality' })).toHaveCount(0);
  await box.getByRole('combobox', { name: 'Size' }).click();
  await shell().getByRole('option', { name: '1080 px' }).click();
  await box.getByRole('button', { name: 'Export', exact: true }).click();
  const made = path.join(album(), 'coastline edited.png');
  await expect.poll(() => fs.existsSync(made)).toBe(true);
  expect(fs.readFileSync(made).subarray(1, 4).toString()).toBe('PNG');
  await shareSays(/PNG, 1080 px$/);
  // In the album, Export saves every photo shown, with the same settings.
  await shell().keyboard.press('Escape');
  await exportNow();
  await expect(shell().getByText('Exported 3 photos')).toBeVisible();
  for (const f of ['coastline edited 2.png', 'harbour edited.png', 'coastline edited edited.png']) expect(fs.existsSync(path.join(album(), f)), f).toBe(true);
  expect(fs.readFileSync(path.join(album(), 'harbour.png'))).toEqual(PNG);
});

/** An RGB PNG, `w` × `h`: plain grey, or each pixel from `f` (a grey from 0 to 1, or red, green and blue from 0 to 255). */
function greyPng(w: number, h: number, f?: (x: number, y: number) => number | readonly number[]): Buffer {
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type, 'latin1'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body)); return Buffer.concat([len, body, crc]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const rows = Buffer.alloc((w * 3 + 1) * h, 0x60);
  for (let y = 0; y < h; y++) {
    rows[y * (w * 3 + 1)] = 0;
    if (f) for (let x = 0; x < w; x++) {
      const v = f(x, y), i = y * (w * 3 + 1) + 1 + x * 3;
      if (typeof v === 'number') rows.fill(Math.round(Math.min(1, Math.max(0, v)) * 255), i, i + 3); else rows.set(v, i);
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

test('an export can carry a text watermark, placed in a corner at the size and opacity chosen', async () => {
  fs.writeFileSync(path.join(album(), 'coastline.png'), greyPng(300, 200));
  await start();
  await openExport();
  const box = exportBox();
  await box.getByRole('combobox', { name: 'Format' }).click();
  await shell().getByRole('option', { name: 'PNG', exact: true }).click();
  await expect(box.getByRole('combobox', { name: 'Place' })).toHaveCount(0);
  await box.getByRole('textbox', { name: 'Watermark' }).fill('MOBIUS');
  await box.getByRole('combobox', { name: 'Place' }).click();
  await shell().getByRole('option', { name: 'Top left' }).click();
  await box.getByRole('button', { name: 'Export', exact: true }).click();
  const made = path.join(album(), 'coastline edited.png');
  await expect.poll(() => fs.existsSync(made)).toBe(true);
  await shareSays(/PNG, Full size, watermark$/);
  // The top left has the light text on it; the bottom right is the grey as it was.
  const bright = await shell().evaluate(async (b64: string) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d')!; g.drawImage(img, 0, 0);
    const count = (x: number, y: number) => { const d = g.getImageData(x, y, 100, 40).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i]! > 0xb0) n++; return n; };
    return { size: [img.width, img.height], topLeft: count(0, 0), bottomRight: count(200, 160) };
  }, fs.readFileSync(made).toString('base64'));
  expect(bright.size).toEqual([300, 200]);
  expect(bright.topLeft).toBeGreaterThan(20);
  expect(bright.bottomRight).toBe(0);
  // The setting is kept: off again with no text.
  await openExport();
  await expect(box.getByRole('textbox', { name: 'Watermark' })).toHaveValue('MOBIUS');
  await box.getByRole('textbox', { name: 'Watermark' }).fill('');
  await expect(box.getByRole('combobox', { name: 'Place' })).toHaveCount(0);
});

test('keywords say what is in a photo: added and taken off from its foot, suggested from other photos, kept beside it, and choose what the album shows', async () => {
  fs.writeFileSync(path.join(album(), 'harbour.png'), PNG);
  fs.writeFileSync(path.join(album(), 'harbour.png.edits.json'), JSON.stringify({ version: 1, adjustments: [], keywords: ['tram'] }));
  await start();
  const read = (name: string) => { const f = path.join(album(), `${name}.edits.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) as { keywords?: string[]; adjustments: unknown[] } : null; };
  await shell().getByRole('img', { name: 'The photo with edits' }).click();
  await shell().getByRole('button', { name: 'Keywords', exact: true }).click();
  const box = shell().getByRole('dialog', { name: 'Keywords' });
  // Typed, split at commas; the same word twice is kept once.
  await box.getByRole('textbox', { name: 'Add keywords' }).fill('Beach, golden   hour, beach');
  await box.getByRole('button', { name: 'Add', exact: true }).click();
  await expect.poll(() => read('coastline.png')?.keywords).toEqual(['Beach', 'golden hour']);
  // Another photo's keyword is offered; a click adds it.
  await box.getByRole('list', { name: 'Keywords to add' }).getByRole('button', { name: 'tram' }).click();
  await expect.poll(() => read('coastline.png')?.keywords).toEqual(['Beach', 'golden hour', 'tram']);
  await box.getByRole('button', { name: 'Remove Beach' }).click();
  await expect.poll(() => read('coastline.png')?.keywords).toEqual(['golden hour', 'tram']);
  await expect(box.getByRole('list', { name: "This photo's keywords" }).getByRole('listitem')).toHaveCount(2);
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('button', { name: 'Keywords: golden hour, tram' })).toContainText('2 keywords');
  await expect(shell().getByRole('status').filter({ hasText: 'No edits' })).toBeVisible();
  // In the grid, Keyword shows only the photos with one.
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  const pick = async (label: string) => { await shell().getByRole('button', { name: /^Show: / }).click(); await shell().getByRole('menuitemcheckbox', { name: label, exact: true }).click(); };
  await pick('golden hour (1)');
  await expect(grid.getByRole('button', { name: /coastline/ })).toBeVisible();
  await expect(grid.getByRole('button', { name: /harbour/ })).toHaveCount(0);
  await pick('tram (2)');
  await expect(grid.getByRole('button', { name: /harbour|coastline/ })).toHaveCount(2);
  await pick('Any keyword');
  await expect(grid.getByRole('button', { name: /harbour|coastline/ })).toHaveCount(2);
  expect(fs.readFileSync(path.join(album(), 'harbour.png'))).toEqual(PNG);
});

test('Fill: a painted part is filled by the image model as a layer over the photo, dashed until kept, or discarded', async () => {
  // A stand-in for GPT Image's edits: it answers every fill with a red picture.
  const asked: string[] = [];
  const images = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      asked.push(`${req.url} ${Buffer.concat(parts).toString('latin1')}`);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ b64_json: RED.toString('base64') }] }));
    });
  });
  await new Promise<void>((r) => images.listen(0, '127.0.0.1', () => r()));
  try {
    await start([], { MOBIUS_TEST_PROVIDER: `openai=http://127.0.0.1:${(images.address() as AddressInfo).port}/v1` });
    await shell().evaluate(async () => { await window.mobius.providers!.setKey('openai', 'sk-e2e-images-12345678'); await window.mobius.providers!.useImages!('openai', 'gpt-image-1'); });
    await edit('Fill');
    const fill = shell().getByRole('region', { name: 'Fill' });
    await expect(fill.getByRole('button', { name: 'Fill', exact: true })).toBeDisabled();
    const canvas = shell().getByRole('group', { name: 'Paint the part to fill' });
    // The photo settles once the panel has opened beside it: paint where it ends up.
    let last = '';
    await expect.poll(async () => { const b = JSON.stringify(await canvas.boundingBox()); const same = b === last; last = b; return same; }, { intervals: [150] }).toBe(true);
    const box = (await canvas.boundingBox())!;
    await shell().mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.6);
    await shell().mouse.down();
    for (let i = 1; i <= 6; i++) await shell().mouse.move(box.x + box.width * (0.4 + i * 0.03), box.y + box.height * 0.6);
    await shell().mouse.up();
    await expect(fill.locator('.photo-meta')).toHaveText('1 stroke');
    await fill.getByRole('textbox', { name: 'What goes there' }).fill('a small red boat');
    await fill.getByRole('button', { name: 'Fill', exact: true }).click();
    // The answer is kept beside the photo and placed over it as a layer named for what was asked, dashed until kept.
    const made = path.join(album(), '.layers', 'coastline fill.png');
    await expect.poll(() => fs.existsSync(made)).toBe(true);
    expect(asked[0]).toMatch(/^\/v1\/images\/edits /);
    expect(asked[0]).toContain('a small red boat');
    await expect.poll(() => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).images?.[0] : null)).toMatchObject({ name: 'Fill: a small red boat', file: '.layers/coastline fill.png', x: 0.5, y: 0.5, w: 1 });
    // Kept out of the album: it holds the one photo still.
    await expect(DESK ? tools().getByRole('status') : shell().locator('.photo-meta').first()).toHaveText('1 of 1');
    await expect(fill.getByRole('group', { name: 'The fill' })).toContainText('Fill: a small red boat');
    // Try another takes that one away and fills again; Discard leaves the photo as it was.
    await fill.getByRole('button', { name: 'Try another' }).click();
    await expect.poll(() => asked.length).toBe(2);
    await expect(fill.getByRole('group', { name: 'The fill' })).toBeVisible();
    await fill.getByRole('button', { name: 'Discard' }).click();
    await expect.poll(() => JSON.parse(fs.readFileSync(editsFile(), 'utf8')).images ?? []).toEqual([]);
    await expect.poll(() => fs.existsSync(made)).toBe(false);
    // Filled again and kept: it stays as a layer, and the photo itself never changes.
    await fill.getByRole('button', { name: 'Fill', exact: true }).click();
    await expect(fill.getByRole('group', { name: 'The fill' })).toBeVisible();
    await fill.getByRole('button', { name: 'Keep' }).click();
    await expect(fill.getByRole('group', { name: 'The fill' })).toHaveCount(0);
    await expect.poll(() => JSON.parse(fs.readFileSync(editsFile(), 'utf8')).images?.length ?? 0).toBe(1);
    expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
  } finally {
    images.close();
  }
});

test('Make pictures: several at once from words, kept in Made by Mobius with their words and cost, then more like one, one kept and one discarded', async () => {
  // A stand-in for OpenAI's pictures: the third one asked for is refused, once.
  const asked: { url: string; body: string }[] = [];
  const images = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      asked.push({ url: req.url ?? '', body: Buffer.concat(parts).toString('utf8') });
      if (asked.length === 3) res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'That was refused.' } }));
      else res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ b64_json: RED.toString('base64') }] }));
    });
  });
  await new Promise<void>((r) => images.listen(0, '127.0.0.1', () => r()));
  try {
    await start([], { MOBIUS_TEST_PROVIDER: `openai=http://127.0.0.1:${(images.address() as AddressInfo).port}/v1` });
    await shell().getByRole('button', { name: 'Back to Lisbon' }).click();
    await tools().getByRole('button', { name: 'Make pictures' }).click();
    const box = shell().getByRole('form', { name: 'What to make' });
    const make = box.getByRole('button', { name: /^Make/ });
    const made = shell().getByRole('region', { name: 'Made with' });
    // Nothing connected: it says so, with the way to Settings, and nothing can be sent.
    await expect(made.getByRole('button', { name: 'Connect a service…' })).toBeVisible();
    await box.getByRole('textbox', { name: 'What the pictures show' }).fill('A red kite over the hills');
    await expect(make).toBeDisabled();
    // With a key, the models show with what one picture costs. Choosing one is the same choice as in Settings.
    await shell().evaluate(async () => { await window.mobius.providers!.setKey('openai', 'sk-e2e-images-12345678'); });
    await made.getByRole('radio', { name: /Flare/ }).click();
    await expect(made.getByRole('radio', { name: /Flare/ })).toBeChecked();
    await expect(make).toHaveText(/^Make · about \$\d/);
    await make.click();
    const takes = shell().getByRole('list', { name: 'Pictures made' });
    await expect(takes.getByRole('button', { name: /^Open / })).toHaveCount(3);
    const folder = path.join(userData, 'workspace', 'photos', 'Made by Mobius');
    const files = () => (fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => f.endsWith('.png')) : []);
    expect(files()).toHaveLength(3);
    expect(asked.every((a) => a.url === '/v1/images/generations' && a.body.includes('A red kite over the hills'))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(folder, `${files()[0]}.edits.json`), 'utf8')).made).toMatchObject({ words: 'A red kite over the hills', service: 'openai' });
    // The one refused says why, and is made when tried again.
    await expect(takes.getByRole('alert')).toContainText('That was refused.');
    await takes.getByRole('button', { name: 'Try again' }).click();
    await expect(takes.getByRole('button', { name: /^Open / })).toHaveCount(4);
    // One more like the first: that picture goes along.
    await box.getByRole('combobox', { name: 'How many' }).click();
    await shell().getByRole('option', { name: '1 picture', exact: true }).click();
    const first = takes.getByRole('listitem').first();
    await first.hover();
    await first.getByRole('button', { name: /^More like this/ }).click();
    await expect(takes.getByRole('button', { name: /^Open / })).toHaveCount(5);
    expect(asked.at(-1)!.url).toBe('/v1/images/edits');
    expect(asked.at(-1)!.body).toContain('data:image/png;base64,');
    // Kept in the album it was started from; another is discarded.
    await first.hover();
    await first.getByRole('button', { name: 'Keep in Lisbon' }).click();
    await expect(first).toContainText('In Lisbon');
    await expect.poll(() => fs.readdirSync(album()).filter((f) => f.endsWith('.png')).length).toBe(2);
    await takes.getByRole('listitem').nth(1).hover();
    await takes.getByRole('listitem').nth(1).getByRole('button', { name: 'Discard' }).click();
    await expect(takes.getByRole('listitem')).toHaveCount(4);
    await expect.poll(() => files().length).toBe(3);
    // Change a part opens it with Fill.
    await takes.getByRole('listitem').nth(1).hover();
    await takes.getByRole('listitem').nth(1).getByRole('button', { name: 'Change a part' }).click();
    await nowEditing('Fill');
  } finally {
    images.close();
  }
});

test('Make pictures on this computer: set up from the panel, chosen by itself, free, and nothing is sent to a service', async () => {
  // A stand-in for the program that makes them: each piece of work is asked after once before it is done.
  const asked: { prompt: string; width: number; height: number; ref_images: string[] }[] = [], looks = new Map<string, number>();
  const maker = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (req.method === 'POST') { asked.push(JSON.parse(Buffer.concat(parts).toString('utf8'))); return json(202, { id: `job-${asked.length}`, status: 'queued' }); }
      const job = req.url ?? '';
      looks.set(job, (looks.get(job) ?? 0) + 1);
      return json(200, looks.get(job)! > 1 ? { status: 'completed', result: { images: [{ index: 0, b64_json: RED.toString('base64') }] } } : { status: 'generating' });
    });
  });
  await new Promise<void>((r) => maker.listen(0, '127.0.0.1', () => r()));
  try {
    await start([], { MOBIUS_PICTURE_URL: `http://127.0.0.1:${(maker.address() as AddressInfo).port}` });
    const shot = async (name: string) => {
      if (!process.env.MOBIUS_SCREENS) return;
      for (const colorScheme of ['light', 'dark'] as const) {
        await shell().emulateMedia({ colorScheme });
        await shell().waitForTimeout(400);
        await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}-${colorScheme}.png`) });
      }
      await shell().emulateMedia({ colorScheme: 'light' });
    };
    // The program is only published for Windows, so what the download says is played here.
    await shell().evaluate(() => {
      const at = { state: 'absent', available: true, bytes: 7_200_000_000, needs: 'a graphics card with 8 GB or more', backend: 'vulkan' } as { state: string; done?: number };
      let looks = 0;
      Object.assign(window.mobius.providers!, {
        deviceStatus: () => { if (at.state === 'downloading' && ++looks > 2) at.state = 'ready'; return Promise.resolve({ ...at }); },
        deviceSetup: () => { at.state = 'downloading'; at.done = 1_800_000_000; return Promise.resolve({ ...at }); },
      });
    });
    await shell().getByRole('button', { name: 'Back to Lisbon' }).click();
    await tools().getByRole('button', { name: 'Make pictures' }).click();
    const made = shell().getByRole('region', { name: 'Made with' }), here = made.getByRole('region', { name: 'Make them on this computer' });
    await expect(here).toContainText('It needs a graphics card with 8 GB or more, and one download of 7.2 GB.');
    await shot('photo-here-set-up');
    await here.getByRole('button', { name: 'Set up' }).click();
    await expect(here.getByRole('status')).toContainText('1.8 GB of 7.2 GB');
    await shot('photo-here-download');
    // Done: it is what makes them from now on, since nothing else was chosen.
    await expect(here).toHaveCount(0);
    await expect(made.getByRole('radio', { name: 'FLUX.2 klein free' })).toBeChecked();
    await expect(made).not.toContainText('They are sent to the service');
    const box = shell().getByRole('form', { name: 'What to make' });
    await box.getByRole('textbox', { name: 'What the pictures show' }).fill('A red kite over the hills');
    await box.getByRole('combobox', { name: 'Shape' }).click();
    await shell().getByRole('option', { name: 'Wide' }).click();
    const make = box.getByRole('button', { name: /^Make/ });
    await expect(make).toHaveText('Make');
    await make.click();
    await expect(shell().getByRole('list', { name: 'Pictures made' }).getByRole('button', { name: /^Open / })).toHaveCount(4);
    await expect(shell().getByRole('status').filter({ hasText: 'Kept in Made by Mobius · free' })).toBeVisible();
    expect(asked).toHaveLength(4);
    expect(asked[0]).toMatchObject({ prompt: 'A red kite over the hills', width: 1344, height: 768, ref_images: [] });
    await shot('photo-here-made');
  } finally { maker.close(); }
});

test('the color mixer changes one color of the photo and leaves the others, kept with the adjustment', async () => {
  await start();
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  // The sky (blue, top) and the hills (green, bottom) of the test picture.
  const at = (v: number) => shell().getByRole('img', { name: 'The photo with edits' }).evaluate((c: HTMLCanvasElement, y) => (c.width > 1 ? [...c.getContext('2d')!.getImageData(Math.round(c.width / 2), Math.round(y * (c.height - 1)), 1, 1).data.slice(0, 3)] : [0, 0, 0]), v);
  await expect.poll(async () => (await at(0.1))[2]).toBeGreaterThan(150);
  const hills = await at(0.9);
  const sky = (await at(0.1))[2]!;
  const mixer = panel().getByRole('group', { name: 'Color mixer' });
  await mixer.getByRole('radio', { name: 'Blue' }).click();
  await expect(mixer.getByRole('radio', { name: 'Blue' })).toHaveAttribute('aria-checked', 'true');
  await mixer.getByRole('slider', { name: 'Luminance' }).fill('-100');
  await expect.poll(async () => (await at(0.1))[2]).toBeLessThan(sky - 25);
  expect(await at(0.9)).toEqual(hills);
  await expect.poll(() => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0]?.mix : null)).toEqual({ blue: { l: -100 } });
  await expect(mixer.getByRole('radio', { name: 'Blue' })).toHaveAttribute('title', 'Blue (changed)');
  // Reset takes the mixer off.
  await panel().getByRole('button', { name: 'Reset Color mixer' }).click();
  await expect.poll(() => JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0]?.mix ?? null).toBeNull();
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
});

test('the tone curve brightens the middle tones when its middle is dragged up, and a double-click straightens it', async () => {
  await start();
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  const mid = () => shell().getByRole('img', { name: 'The photo with edits' }).evaluate((c: HTMLCanvasElement) => (c.width > 1 ? [...c.getContext('2d')!.getImageData(Math.round((c.width - 1) / 2), Math.round((c.height - 1) * 0.9), 1, 1).data.slice(0, 3)].reduce((a, b) => a + b, 0) : 0));
  await expect.poll(mid).toBeGreaterThan(0);
  const before = await mid();
  const curve = panel().getByRole('group', { name: 'RGB curve' });
  await curve.scrollIntoViewIfNeeded();
  const box = (await curve.boundingBox())!;
  await shell().mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await shell().mouse.down();
  for (let i = 1; i <= 5; i++) await shell().mouse.move(box.x + box.width * 0.5, box.y + box.height * (0.5 - i * 0.05));
  await shell().mouse.up();
  await expect.poll(mid).toBeGreaterThan(before + 30);
  const saved = () => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0]?.curve ?? null : null);
  await expect.poll(() => saved()?.rgb?.length ?? 0).toBe(3);
  expect(saved().rgb[1][1]).toBeGreaterThan(0.7);
  await expect(panel().getByRole('radio', { name: 'RGB' })).toHaveAttribute('title', 'RGB (changed)');
  // Double-clicking the point takes it away, and the curve is straight again.
  await curve.getByRole('img', { name: /^Point 2:/ }).dblclick();
  await expect.poll(saved).toBeNull();
  await expect.poll(mid).toBe(before);
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
});

test('Detail: Texture sharpens the edge between sky and hills, and a negative Texture softens it', async () => {
  await start();
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  // How sharp the picture is: the sum of differences between neighbouring pixels down its middle.
  const edge = () => shell().getByRole('img', { name: 'The photo with edits' }).evaluate((c: HTMLCanvasElement) => {
    if (c.width < 2) return 0;
    const x = Math.round((c.width - 1) / 2), d = c.getContext('2d')!.getImageData(x, 0, 1, c.height).data;
    let sum = 0;
    for (let y = 1; y < c.height; y++) sum += Math.abs(d[y * 4]! - d[(y - 1) * 4]!) + Math.abs(d[y * 4 + 1]! - d[(y - 1) * 4 + 1]!) + Math.abs(d[y * 4 + 2]! - d[(y - 1) * 4 + 2]!);
    return sum;
  });
  await expect.poll(edge).toBeGreaterThan(0);
  const before = await edge();
  const detail = panel().getByRole('group', { name: 'Detail' });
  await detail.getByRole('slider', { name: 'Texture' }).fill('100');
  await expect.poll(edge).toBeGreaterThan(before);
  await expect.poll(() => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0]?.texture ?? 0 : 0)).toBe(100);
  await detail.getByRole('slider', { name: 'Texture' }).fill('-100');
  await expect.poll(edge).toBeLessThan(before);
  await detail.getByRole('slider', { name: 'Clarity' }).fill('50');
  await expect.poll(() => JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0]?.clarity ?? 0).toBe(50);
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
});


test('Dehaze and Grain: Dehaze deepens the color, Grain roughens a flat sky, and both are saved', async () => {
  await start();
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  // How colourful the picture is, and how much a row near the top changes from pixel to pixel.
  const look = () => shell().getByRole('img', { name: 'The photo with edits' }).evaluate((c: HTMLCanvasElement) => {
    if (c.width < 2) return { colour: 0, rough: 0 };
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let colour = 0;
    for (let i = 0; i < d.length; i += 4) colour += Math.max(d[i]!, d[i + 1]!, d[i + 2]!) - Math.min(d[i]!, d[i + 1]!, d[i + 2]!);
    const row = d.subarray(0, c.width * 4);
    let rough = 0;
    for (let x = 1; x < c.width; x++) rough += Math.abs(row[x * 4]! - row[(x - 1) * 4]!);
    return { colour, rough };
  });
  await expect.poll(async () => (await look()).colour).toBeGreaterThan(0);
  const before = await look();
  await panel().getByRole('group', { name: 'Detail' }).getByRole('slider', { name: 'Dehaze' }).fill('80');
  await expect.poll(async () => (await look()).colour).toBeGreaterThan(before.colour);
  const effects = panel().getByRole('group', { name: 'Effects' });
  await expect(effects.getByRole('slider', { name: 'Grain' })).toHaveAttribute('min', '0');
  await effects.getByRole('slider', { name: 'Grain' }).fill('100');
  await expect.poll(async () => (await look()).rough).toBeGreaterThan(before.rough);
  await expect.poll(() => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0] : {})).toMatchObject({ dehaze: 80, grain: 100 });
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
});

test("Save as filter keeps an adjustment's look in Filters, under Yours, to set on a photo and take away again", async () => {
  await start();
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  await panel().getByRole('textbox', { name: 'Name' }).fill('Golden');
  await panel().getByRole('group', { name: 'Color' }).getByRole('slider', { name: 'Warmth' }).fill('35');
  await panel().getByRole('group', { name: 'Effects' }).getByRole('slider', { name: 'Grain' }).fill('20');
  await panel().getByRole('button', { name: 'Save as filter' }).click();
  await expect(shell().getByRole('alert')).toContainText('Saved “Golden” in Filters');
  const presets = path.join(userData, 'workspace', 'photos', '.presets');
  await expect.poll(() => (fs.existsSync(path.join(presets, 'Golden.json')) ? JSON.parse(fs.readFileSync(path.join(presets, 'Golden.json'), 'utf8')) : null)).toEqual({ name: 'Golden', warmth: 35, grain: 20 });
  // The albums never list the filters folder.
  await expect(shell().getByRole('button', { name: '.presets' })).toHaveCount(0);
  await edit('Filters');
  const yours = shell().getByRole('radiogroup', { name: 'Yours' });
  await yours.getByRole('radio', { name: 'Golden' }).click();
  await expect(yours.getByRole('radio', { name: 'Golden' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0] : null)).toMatchObject({ id: 'filter', name: 'Golden', warmth: 35, grain: 20 });
  await shell().getByRole('radiogroup', { name: 'Filters' }).getByRole('radio', { name: 'Mono' }).click();
  await expect(yours.getByRole('radio', { name: 'Golden' })).toHaveAttribute('aria-checked', 'false');
  await yours.getByRole('button', { name: 'Remove Golden from Filters' }).click();
  await expect(yours.getByRole('radio')).toHaveCount(0);
  expect(fs.existsSync(path.join(presets, 'Golden.json'))).toBe(false);
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
});

test('People: faces are looked for on this computer, named from the foot, kept beside the photo, and choose what the album shows', async () => {
  // Another photo where a face was found before, still unnamed, and one already named on a third.
  fs.writeFileSync(path.join(album(), 'harbour.png'), PNG);
  fs.writeFileSync(path.join(album(), 'harbour.png.edits.json'), JSON.stringify({ version: 1, adjustments: [], people: [{ name: '', x: 0.25, y: 0.25, w: 0.5, h: 0.5 }] }));
  fs.writeFileSync(path.join(album(), 'tram.png'), PNG);
  fs.writeFileSync(path.join(album(), 'tram.png.edits.json'), JSON.stringify({ version: 1, adjustments: [], people: [{ name: 'Ana Silva', x: 0.1, y: 0.1, w: 0.3, h: 0.3 }] }));
  await start();
  const read = (name: string) => { const f = path.join(album(), `${name}.edits.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) as { people?: { name: string }[]; adjustments: unknown[] } : null; };
  await shell().getByRole('img', { name: 'The photo with edits' }).click();
  // The first time, opening People looks for faces with the built-in model: a plain picture has none, and that is kept.
  await shell().getByRole('button', { name: 'People', exact: true }).click();
  const box = shell().getByRole('dialog', { name: 'People' });
  await expect(box.getByRole('status')).toHaveText('No faces found in this photo.', { timeout: 30_000 });
  await expect.poll(() => read('coastline.png')?.people).toEqual([]);
  await shell().keyboard.press('Escape');
  // The next photo's face is named; a name from another photo is offered as it is typed.
  await shell().getByRole('button', { name: 'Next photo' }).click();
  await shell().getByRole('button', { name: 'People', exact: true }).click();
  await expect(box.locator('#photo-people-known option[value="Ana Silva"]')).toHaveCount(1);
  await box.getByRole('combobox', { name: 'Face 1 name' }).fill('Ana  Silva');
  await box.getByRole('combobox', { name: 'Face 1 name' }).press('Enter');
  await expect.poll(() => read('harbour.png')?.people).toEqual([{ name: 'Ana Silva', x: 0.25, y: 0.25, w: 0.5, h: 0.5 }]);
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('button', { name: 'People: Ana Silva' })).toBeVisible();
  await expect(shell().getByRole('status').filter({ hasText: 'No edits' })).toBeVisible();
  // In the grid, Person shows only the photos with them.
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await shell().getByRole('button', { name: /^Show: / }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Ana Silva (2)', exact: true }).click();
  await expect(grid.getByRole('button', { name: /harbour|tram/ })).toHaveCount(2);
  await expect(grid.getByRole('button', { name: /coastline/ })).toHaveCount(0);
  // A wrong face is taken away.
  await grid.getByRole('button', { name: /tram/ }).dblclick();
  // Opened, not selected: a selection would lie over every picture and wash it out.
  expect(await shell().evaluate(() => getSelection()?.type)).not.toBe('Range');
  await shell().getByRole('button', { name: 'People: Ana Silva' }).click();
  await box.getByRole('button', { name: 'Face 1 is not a face' }).click();
  await expect.poll(() => read('tram.png')?.people).toEqual([]);
  expect(fs.readFileSync(path.join(album(), 'harbour.png'))).toEqual(PNG);
});

test('photo info and dates: Info shows when and how a photo was taken, All Photos lists the library newest first by month, and an album sorts by date taken', async () => {
  // A JPEG as a camera writes it: a FUJIFILM X-T5, 14 July 2025, f/2.8, 1/250 s, ISO 200, 35 mm.
  fs.writeFileSync(path.join(album(), 'portrait.jpg'), Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/4QDSRXhpZgAATU0AKgAAAAgAAwEPAAIAAAAJAAAAMgEQAAIAAAAFAAAAPIdpAAQAAAABAAAAQgAAAABGVUpJRklMTQAAWC1UNQAAAAaCmgAFAAAAAQAAAJCCnQAFAAAAAQAAAJiIJwADAAAAAQDIAACQAwACAAAAFAAAAKCSCgAFAAAAAQAAALSkNAACAAAADQAAALwAAAAAAAAAAQAAAPoAAAAOAAAABTIwMjU6MDc6MTQgMTg6MjI6MDUAAAAAIwAAAAFYRjM1bW1GMS40IFIAAP/bAEMABgQFBgUEBgYFBgcHBggKEAoKCQkKFA4PDBAXFBgYFxQWFhodJR8aGyMcFhYgLCAjJicpKikZHy0wLSgwJSgpKP/bAEMBBwcHCggKEwoKEygaFhooKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKP/AABEIAAYACAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/AJaKKK+rPnT/2Q==', 'base64'));
  await start();
  await shell().getByRole('button', { name: 'Next photo' }).click();
  await shell().getByRole('button', { name: 'Info', exact: true }).click();
  const info = shell().getByRole('dialog', { name: 'Info' });
  await expect(info).toContainText('FUJIFILM X-T5');
  await expect(info).toContainText('XF35mmF1.4 R');
  await expect(info).toContainText('ƒ/2.8 · 1/250 s · ISO 200 · 35 mm');
  await expect(info).toContainText('2025');
  await shell().keyboard.press('Escape');
  await shell().keyboard.press('Escape');
  // All Photos: every album's photos, newest first, under the month each was taken in.
  await (await albumList()).getByRole('button', { name: /^All Photos/ }).click();
  const grid = shell().getByRole('list', { name: 'Photos in All Photos' });
  await expect(grid.getByRole('heading')).toHaveCount(2);
  await expect(grid.getByRole('heading').last()).toContainText('2025');
  await expect(grid.getByRole('button', { name: /portrait/ })).toHaveAccessibleName(/from Lisbon/);
  // Opened from All Photos, the way back goes there.
  await grid.getByRole('button', { name: /portrait/ }).click();
  await expect(shell().getByRole('button', { name: 'Back to All Photos' })).toBeVisible();
  await shell().keyboard.press('Escape');
  // An album by date taken: the photo from 2025 comes before the one made today.
  await (await albumList()).getByRole('button', { name: /^Lisbon \d/ }).click();
  const lisbon = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await expect(lisbon.getByRole('button').first()).toHaveAccessibleName(/coastline/);
  await shell().getByRole('button', { name: /^Sort by: / }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'By date taken' }).click();
  await expect(lisbon.getByRole('button').first()).toHaveAccessibleName(/portrait/);
});

test('Select sky and Select subject: found in the photo on this computer, kept with the adjustment, and Invert applies everywhere else', async () => {
  await start();
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  await panel().getByRole('slider', { name: 'Exposure' }).fill('-100');
  // The top row is sky and the bottom row hills: how bright each is, in blue.
  const row = (y: number) => shell().getByRole('img', { name: 'The photo with edits' }).evaluate((c: HTMLCanvasElement, at) => (c.width > 1 ? c.getContext('2d')!.getImageData(Math.floor(c.width / 2), Math.round(at * (c.height - 1)), 1, 1).data[2]! : -1), y);
  const area = () => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0]?.area ?? {} : {});
  await panel().getByRole('combobox', { name: 'Applies to' }).click();
  await shell().getByRole('option', { name: 'The sky' }).click();
  await expect(panel().locator('.photo-meta')).toHaveText('The sky, found in the photo');
  await expect.poll(area).toMatchObject({ kind: 'sky', w: 4, h: 4 });
  await expect.poll(() => row(0)).toBeLessThan(150);
  expect(await row(1)).toBeLessThan(120);
  const hills = await row(1);
  await panel().getByRole('checkbox', { name: 'Invert' }).check();
  await expect.poll(area).toMatchObject({ kind: 'sky', invert: true });
  await expect.poll(() => row(0)).toBeGreaterThan(200);
  expect(await row(1)).toBeLessThan(hills);
  // The subject is looked for by the model built into Mobius, and kept the same way.
  await panel().getByRole('combobox', { name: 'Applies to' }).click();
  await shell().getByRole('option', { name: 'The subject' }).click();
  await expect.poll(area, { timeout: 60_000 }).toMatchObject({ kind: 'subject', w: 4, h: 4, invert: true });
  expect(typeof area().mask).toBe('string');
  await expect(panel().locator('.photo-meta')).toHaveText(/^(The subject, found in the photo|No subject found)$/);
  await expect(panel().getByRole('button', { name: 'Find again' })).toBeEnabled();
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
});

test('the eyedropper sets Warmth and Tint from a color that should be gray, and clipping warnings show what is blown out', async () => {
  await start();
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  // The sky is blue: picked as if it were grey, the adjustment warms it (nearly as far as Warmth goes), and the sky comes out
  // much nearer grey (it was 103 apart, blue to red).
  await panel().getByRole('button', { name: 'Pick a neutral' }).click();
  await expect(panel().getByRole('button', { name: 'Pick a neutral' })).toHaveAttribute('aria-pressed', 'true');
  const pick = shell().getByRole('button', { name: 'Click something that should be gray or white' });
  await pick.click({ position: { x: 2, y: 0.5 } });
  await expect(pick).toBeHidden();
  await expect.poll(() => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0]?.warmth ?? 0 : 0)).toBeGreaterThan(80);
  const top = () => shell().getByRole('img', { name: 'The photo with edits' }).evaluate((c: HTMLCanvasElement) => (c.width > 1 ? Array.from(c.getContext('2d')!.getImageData(Math.floor(c.width / 2), 0, 1, 1).data.slice(0, 3)) : [0, 255, 0]));
  await expect.poll(async () => { const [r, g, b] = await top(); return Math.max(r!, g!, b!) - Math.min(r!, g!, b!); }).toBeLessThan(60);
  // Clipping: nothing blown at first; pushed bright, the sky blows out.
  await shell().getByRole('button', { name: 'Show clipping' }).click();
  await expect(shell().getByRole('status').filter({ hasText: /^Blown/ })).toHaveText('Blown 0% · Black 0%');
  await panel().getByRole('slider', { name: 'Exposure' }).fill('100');
  await expect(shell().getByRole('status').filter({ hasText: /^Blown/ })).toHaveText(/^Blown [1-9]\d*%/);
  await shell().getByRole('img', { name: 'The photo with edits' }).click();
  await shell().keyboard.press('j');
  await expect(shell().getByRole('button', { name: 'Show clipping' })).toHaveAttribute('aria-pressed', 'false');
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
});

test('Detail: sharpening and noise reduction go from 0 to 100 and are kept with the adjustment', async () => {
  await start();
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  const detail = panel().getByRole('group', { name: 'Detail' });
  for (const name of ['Sharpen', 'Noise', 'Color noise']) await expect(detail.getByRole('slider', { name, exact: true })).toHaveAttribute('min', '0');
  await detail.getByRole('slider', { name: 'Sharpen' }).fill('60');
  await detail.getByRole('slider', { name: 'Noise', exact: true }).fill('40');
  await detail.getByRole('slider', { name: 'Color noise' }).fill('25');
  await expect.poll(() => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0] : {})).toMatchObject({ sharpen: 60, noise: 40, colorNoise: 25 });
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
});

test('Color grading: a wheel for shadows, midtones and highlights, by keys or by dragging, kept with the adjustment', async () => {
  await start();
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  const grade = () => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0]?.grade : undefined);
  const wheels = panel().getByRole('group', { name: 'Color wheels' });
  await expect(panel().getByRole('slider', { name: 'Balance' })).toHaveCount(0);
  // The keys: up makes the shadows' colour stronger, right turns its hue.
  const shadows = wheels.getByRole('slider', { name: 'Shadows color' });
  await shadows.focus();
  for (let i = 0; i < 5; i++) await shell().keyboard.press('ArrowUp');
  await shell().keyboard.press('Shift+ArrowRight');
  await expect.poll(grade).toEqual({ shadows: { h: 15, s: 15 } });
  await expect(shadows).toHaveAttribute('aria-valuetext', 'hue 15°, strength 15');
  // A click to the right of the highlights wheel's middle: yellow-green (90°), half strength.
  const disc = panel().locator('.colour-wheel[data-zone="highlights"] .colour-wheel-disc');
  const box = (await disc.boundingBox())!;
  await shell().mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
  await expect.poll(() => grade()?.highlights).toEqual({ h: 90, s: 50 });
  await panel().getByRole('slider', { name: 'Blending' }).fill('80');
  await expect.poll(() => grade()?.blend).toBe(80);
  // A double-click takes a wheel's colour away; Reset takes the grading away.
  await disc.dblclick();
  await expect.poll(() => grade()?.highlights).toBeUndefined();
  expect(grade()?.shadows).toEqual({ h: 15, s: 15 });
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
});

test("Make a copy: a second version of the photo with edits of its own, beside it, taking the photo's edits to start", async () => {
  fs.writeFileSync(editsFile(), JSON.stringify(WARM));
  await start();
  const copy1 = path.join(album(), 'coastline.png~1.edits.json');
  // Ctrl+' on the open photo, as Lightroom's Create Virtual Copy: the copy opens, starting with the photo's edits.
  await shell().getByRole('img', { name: 'The photo with edits' }).click();
  await shell().keyboard.press("Control+'");
  await expect.poll(() => fs.existsSync(copy1)).toBe(true);
  expect(JSON.parse(fs.readFileSync(copy1, 'utf8')).adjustments[0].warmth).toBe(40);
  await expect(shell().getByText(/2 of 2 · Copy 1/)).toBeVisible();
  // Its edits change alone: Revert on the copy leaves the photo's.
  await runTool(shell(), 'Revert to original');
  await expect.poll(() => JSON.parse(fs.readFileSync(copy1, 'utf8')).adjustments.length).toBe(0);
  expect(JSON.parse(fs.readFileSync(editsFile(), 'utf8')).adjustments[0].warmth).toBe(40);
  expect(fs.readdirSync(album()).filter((f) => f.endsWith('.png'))).toEqual(['coastline.png']);

  // In the album it sits beside the photo, marked; it keeps the photo's name, so it is not renamed or moved alone.
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await expect(grid.getByRole('button', { name: 'coastline.png (copy 1)' })).toContainText('Copy 1');
  await grid.getByRole('button', { name: 'coastline.png (copy 1)' }).click({ button: 'right' });
  await expect(shell().getByRole('menuitem', { name: 'Rename' })).toBeDisabled();
  await expect(shell().getByRole('menuitem', { name: /Move to/ })).toHaveCount(0);
  // A copy of a copy is the photo's next copy.
  await shell().getByRole('menuitem', { name: 'Make a copy' }).click();
  await expect.poll(() => fs.existsSync(path.join(album(), 'coastline.png~2.edits.json'))).toBe(true);
  await expect(shell().getByText(/3 of 3 · Copy 2/)).toBeVisible();
});

test('Snapshots keep a look by name, kept in the edits, and a click puts it back as one change undo takes away', async () => {
  fs.writeFileSync(editsFile(), JSON.stringify(WARM));
  await start();
  const saved = () => JSON.parse(fs.readFileSync(editsFile(), 'utf8'));
  // Take a snapshot from the Photo menu: the Snapshots tab comes forward and asks for its name.
  await runTool(shell(), 'Take a snapshot');
  await shell().getByRole('textbox', { name: 'Snapshot name' }).fill('Warm hills');
  await shell().keyboard.press('Enter');
  const list = shell().getByRole('list', { name: 'Snapshots of this photo' });
  await expect(list.getByRole('button', { name: /^Warm hills/ })).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => saved().snapshots?.[0]?.name).toBe('Warm hills');
  expect(saved().snapshots[0].look.adjustments[0].warmth).toBe(40);

  // Another look, then the snapshot puts the first back; undo takes it away again.
  await runTool(shell(), 'Revert to original');
  await expect.poll(() => saved().adjustments.length).toBe(0);
  expect(saved().snapshots).toHaveLength(1);
  await expect(list.getByRole('button', { name: /^Warm hills/ })).not.toHaveAttribute('aria-current', 'true');
  await list.getByRole('button', { name: /^Warm hills/ }).click();
  await expect.poll(() => saved().adjustments[0]?.warmth).toBe(40);
  await expect(list.getByRole('button', { name: /^Warm hills/ })).toHaveAttribute('aria-current', 'true');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().adjustments.length).toBe(0);

  await list.getByRole('button', { name: 'Remove Warm hills' }).click();
  await expect.poll(() => saved().snapshots).toBeUndefined();
  await expect(shell().getByText(/A snapshot keeps the photo's look/)).toBeVisible();
});

test('Lens corrections and Transform: distortion, vignetting and leaning lines, kept beside the crop and reset together', async () => {
  await start();
  const saved = () => (fs.existsSync(editsFile()) ? JSON.parse(fs.readFileSync(editsFile(), 'utf8')) : {});
  await edit('Crop');
  const crop = shell().getByRole('region', { name: 'Crop' });
  const lens = crop.getByRole('group', { name: 'Lens corrections' });
  await expect(lens.getByRole('slider', { name: 'Midpoint' })).toHaveCount(0);
  await lens.getByRole('slider', { name: 'Distortion' }).fill('30');
  await lens.getByRole('slider', { name: 'Vignetting' }).fill('40');
  await lens.getByRole('slider', { name: 'Midpoint' }).fill('20');
  await crop.getByRole('group', { name: 'Transform' }).getByRole('slider', { name: 'Vertical' }).fill('-25');
  await expect.poll(() => saved().lens).toEqual({ distortion: 30, vignette: 40, midpoint: 20, vertical: -25, horizontal: 0 });
  expect(saved().adjustments).toEqual([]);
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
  await crop.getByRole('button', { name: 'Reset lens' }).click();
  await expect.poll(() => saved().lens).toBeUndefined();
});

test('Compare shows the photo before its adjustments beside it after, split by a line that moves', async () => {
  await start();
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  await panel().getByRole('slider', { name: 'Exposure' }).fill('-100');
  await shell().getByRole('button', { name: 'Compare before and after' }).click();
  const was = shell().getByRole('img', { name: 'The photo before adjustments' });
  await expect(was).toBeVisible();
  const blue = (name: string) => shell().getByRole('img', { name }).evaluate((c: HTMLCanvasElement) => (c.width > 1 ? c.getContext('2d')!.getImageData(0, 0, 1, 1).data[2]! : -1));
  // The before side keeps the sky as it was; the photo itself is darkened.
  await expect.poll(() => blue('The photo before adjustments')).toBeGreaterThan(200);
  expect(await blue('The photo with edits')).toBeLessThan(150);
  const line = shell().getByRole('slider', { name: 'Compare line' });
  await expect(line).toHaveAttribute('aria-valuenow', '50');
  await line.focus();
  await shell().keyboard.press('Shift+ArrowRight');
  await expect(line).toHaveAttribute('aria-valuenow', '60');
  await expect(was).toHaveCSS('clip-path', /inset\(0px 40%/);
  // Y turns it off again.
  await line.evaluate((el) => (el as HTMLElement).blur());
  await shell().keyboard.press('y');
  await expect(was).toBeHidden();
  await expect(shell().getByRole('button', { name: 'Compare before and after' })).toHaveAttribute('aria-pressed', 'false');
});

test("a camera's raw file shows the picture inside it, edits like any photo, and is never changed", async () => {
  // A raw file with a 32 × 24 red JPEG inside, as cameras keep one.
  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAYACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDOooorzD6kKKKKACiiigAooooA/9k=', 'base64');
  const raw = Buffer.concat([Buffer.from('II*\0 sensor data '), jpeg, Buffer.from(' more sensor data')]);
  fs.writeFileSync(path.join(album(), 'DSC_0042.NEF'), raw);
  await start();
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await grid.getByRole('button', { name: 'DSC_0042.NEF' }).click();
  const shown = shell().getByRole('img', { name: 'The photo with edits' });
  // The canvas shows the photo open before (coastline's green hills) until the raw file's picture is read and drawn,
  // so this waits for the red picture rather than for any picture.
  await expect.poll(() => shown.evaluate((c: HTMLCanvasElement) => {
    if (c.width <= 1) return false;
    const [r, g] = c.getContext('2d')!.getImageData(c.width >> 1, c.height >> 1, 1, 1).data;
    return r! > 150 && g! < 110;
  })).toBe(true);
  await edit('Adjust');
  await panel().getByRole('button', { name: 'Add adjustment' }).click();
  await panel().getByRole('slider', { name: 'Exposure' }).fill('20');
  await expect.poll(() => fs.existsSync(path.join(album(), 'DSC_0042.NEF.edits.json'))).toBe(true);
  expect(fs.readFileSync(path.join(album(), 'DSC_0042.NEF'))).toEqual(raw);
});

test('a smart album gathers photos from every album that match its rules, and keeps its rules in one hidden file', async () => {
  fs.writeFileSync(path.join(album(), 'coastline.png.edits.json'), JSON.stringify({ version: 1, adjustments: [], rating: 5 }));
  fs.writeFileSync(path.join(album(), 'harbour.png'), PNG);
  const porto = path.join(userData, 'workspace', 'photos', 'Porto');
  fs.mkdirSync(porto, { recursive: true });
  fs.writeFileSync(path.join(porto, 'bridge.png'), PNG);
  fs.writeFileSync(path.join(porto, 'bridge.png.edits.json'), JSON.stringify({ version: 1, adjustments: [], rating: 4 }));
  await start();
  await shell().keyboard.press('Escape');
  await (await albumList()).getByRole('button', { name: 'New smart album' }).click();
  const sheet = shell().getByRole('dialog', { name: 'New smart album' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Best');
  // A new smart album starts with Stars at least ★★★★: two photos match.
  await expect(sheet.getByText('2 photos match')).toBeVisible();
  await sheet.getByRole('combobox', { name: 'Rule 1 value' }).click();
  await shell().getByRole('option', { name: '★★★★★', exact: true }).click();
  await expect(sheet.getByText('1 photo matches')).toBeVisible();
  await sheet.getByRole('button', { name: 'Create' }).click();
  const grid = shell().getByRole('list', { name: 'Photos in Best' });
  await expect(grid.getByRole('button', { name: 'coastline.png' })).toBeVisible();
  await expect(grid.getByRole('button')).toHaveCount(1);
  const kept = () => JSON.parse(fs.readFileSync(path.join(userData, 'workspace', 'photos', '.smart.json'), 'utf8'));
  expect(kept()).toEqual([{ name: 'Best', match: 'all', rules: [{ field: 'rating', value: '5' }] }]);
  // Rating another photo puts it in by itself.
  await (await albumList()).getByRole('button', { name: /^All Photos/ }).click();
  await shell().getByRole('list', { name: 'Photos in All Photos' }).getByRole('button', { name: 'bridge.png' }).focus();
  await shell().keyboard.press('5');
  const row = (await albumList()).getByRole('button', { name: /^Best/ });
  await expect(row).toContainText('2');
  // Its menu deletes it, and only its rules go.
  await row.click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Delete smart album' }).click();
  await expect(row).toHaveCount(0);
  expect(kept()).toEqual([]);
  expect(fs.existsSync(path.join(porto, 'bridge.png'))).toBe(true);
});

test('a slideshow plays the album with its edits, pauses on Space, steps with the arrows and ends on Escape', async () => {
  fs.writeFileSync(path.join(album(), 'harbour.png'), PNG);
  fs.writeFileSync(path.join(album(), 'tower.png'), PNG);
  await start();
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await grid.getByRole('button', { name: 'harbour.png' }).focus();
  await shell().keyboard.press('Control+Enter');
  const show = shell().getByRole('dialog', { name: 'Slideshow' });
  await expect(show).toBeVisible();
  const count = show.getByText(/^\d of 3$/);
  await expect(count).toHaveText('2 of 3');
  await expect(show.locator('img[alt="harbour.png"]')).toHaveAttribute('data-shown', 'true');
  await shell().keyboard.press('Space');
  await expect(show.getByRole('button', { name: 'Play' })).toBeVisible();
  await shell().keyboard.press('ArrowRight');
  await expect(count).toHaveText('3 of 3');
  await shell().keyboard.press('ArrowRight');
  await expect(count).toHaveText('1 of 3');
  // Playing again moves on by itself after the time chosen.
  await show.getByRole('radio', { name: '3s' }).click();
  await show.getByRole('button', { name: 'Play' }).click();
  await expect(count).toHaveText('2 of 3', { timeout: 8000 });
  await shell().keyboard.press('Escape');
  await expect(show).toHaveCount(0);
  // Escape ended only the slideshow: the album is still there.
  await expect(grid).toBeVisible();
});

test('Survey (N) compares the photos Ctrl+clicked side by side; arrows choose one, keys mark it, Leave out drops one and Enter opens it', async () => {
  for (const name of ['harbour.png', 'tower.png', 'bridge.png']) fs.writeFileSync(path.join(album(), name), PNG);
  await start();
  const read = (name: string) => { const f = path.join(album(), `${name}.edits.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) as { rating?: number; flag?: string } : null; };
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  // Ctrl+click chooses photos for Survey without opening them.
  await grid.getByRole('button', { name: 'coastline.png' }).click({ modifiers: ['Control'] });
  await grid.getByRole('button', { name: 'harbour.png' }).click({ modifiers: ['Control'] });
  await grid.getByRole('button', { name: 'tower.png' }).click({ modifiers: ['Control'] });
  await expect(grid.locator('.photo-tile[data-survey]')).toHaveCount(3);
  await expect(grid).toBeVisible();
  await grid.getByRole('button', { name: 'tower.png' }).focus();
  await shell().keyboard.press('n');
  const survey = shell().getByRole('dialog', { name: 'Survey' });
  await expect(survey).toBeVisible();
  const cells = survey.getByRole('listitem');
  await expect(cells).toHaveCount(3);
  await expect(survey.locator('img[alt="harbour.png"]')).toBeVisible();
  await expect(cells.nth(0)).toHaveAttribute('aria-current', 'true');
  // The arrows choose; P and 3 mark the one chosen, as in the grid.
  await shell().keyboard.press('ArrowRight');
  await expect(cells.nth(1)).toHaveAttribute('aria-current', 'true');
  await shell().keyboard.press('p');
  await shell().keyboard.press('3');
  await expect.poll(() => read('harbour.png')).toMatchObject({ flag: 'pick', rating: 3 });
  await expect(cells.nth(1).getByRole('button', { name: 'Pick' })).toHaveAttribute('aria-pressed', 'true');
  await expect(read('coastline.png')?.flag).toBeUndefined();
  // A star clicked marks that photo; Leave out drops one, two at least stay.
  await cells.nth(2).getByRole('button', { name: '5 stars' }).click();
  await expect.poll(() => read('tower.png')?.rating).toBe(5);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'photo-survey.png') });
  await survey.getByRole('button', { name: 'Leave out coastline.png' }).click();
  await expect(cells).toHaveCount(2);
  await expect(survey.getByRole('button', { name: 'Leave out harbour.png' })).toBeDisabled();
  // Escape goes back to the grid, with the marks on the tiles; N again without a choice surveys from the focus on.
  await shell().keyboard.press('Escape');
  await expect(survey).toHaveCount(0);
  await expect(grid.getByRole('button', { name: 'harbour.png, Pick, 3 stars' })).toBeVisible();
  // Enter opens the photo chosen.
  await runTool(shell(), 'Survey 3 photos');
  await expect(cells).toHaveCount(3);
  await shell().keyboard.press('ArrowRight');
  await shell().keyboard.press('Enter');
  await expect(survey).toHaveCount(0);
  await expect(shell().getByRole('img', { name: 'The photo with edits' })).toBeVisible();
  await expect(grid).toHaveCount(0);
  expect(fs.readFileSync(path.join(album(), 'harbour.png'))).toEqual(PNG);
});

test('Print lays the photos out on pages of the paper chosen, as one to a page or a contact sheet, and prints them', async () => {
  fs.writeFileSync(path.join(album(), 'harbour.png'), PNG);
  fs.writeFileSync(path.join(album(), 'tower.png'), PNG);
  await start();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('list', { name: 'Photos in Lisbon' })).toBeVisible();
  // The print dialog is stood in for: what it would print is noted instead.
  await shell().evaluate(() => {
    const w = window as unknown as { printed: unknown[] };
    w.printed = [];
    window.print = () => {
      const sheet = document.querySelector('.photo-print')!;
      w.printed.push({
        pages: [...sheet.querySelectorAll('.photo-print-page')].map((p) => (p as HTMLElement).style.width + ' ' + (p as HTMLElement).style.height),
        drawn: [...sheet.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth > 0).length,
        names: [...sheet.querySelectorAll('.photo-print-name')].map((n) => n.textContent),
        style: sheet.querySelector('style')?.textContent ?? '',
      });
    };
  });
  await shell().keyboard.press('Control+p');
  const sheet = shell().getByRole('dialog', { name: 'Print' });
  await expect(sheet).toBeVisible();
  // One to a page by default: three pages of Letter, each photo drawn.
  await expect(sheet.getByText('3 pages on Letter')).toBeVisible();
  await expect(sheet.getByRole('img', { name: /^Page \d$/ })).toHaveCount(3);
  await expect(sheet.locator('.photo-print-cell img')).toHaveCount(3);
  // A contact sheet puts them all on one page, with their names.
  await sheet.getByRole('combobox', { name: 'Layout' }).click();
  await shell().getByRole('option', { name: 'Contact sheet' }).click();
  await sheet.getByRole('checkbox', { name: 'Names under photos' }).click();
  await expect(sheet.getByText('1 page on Letter')).toBeVisible();
  await expect(sheet.locator('.photo-print-name')).toHaveText(['coastline.png', 'harbour.png', 'tower.png']);
  await sheet.getByRole('combobox', { name: 'Paper' }).click();
  await shell().getByRole('option', { name: /^A4/ }).click();
  await expect(sheet.getByText('1 page on A4')).toBeVisible();
  await sheet.getByRole('button', { name: 'Print…' }).click();
  await expect(sheet).toHaveCount(0);
  const printed = await shell().evaluate(() => (window as unknown as { printed: { pages: string[]; drawn: number; names: string[]; style: string }[] }).printed);
  expect(printed).toHaveLength(1);
  expect(printed[0]!.pages).toHaveLength(1);
  expect(printed[0]!.pages[0]).toMatch(/^8\.26\d*in 11\.69\d*in$/);
  expect(printed[0]!.drawn).toBe(3);
  expect(printed[0]!.names).toEqual(['coastline.png', 'harbour.png', 'tower.png']);
  expect(printed[0]!.style).toMatch(/@page photo-print-0 \{ size: 8\.26\d*in 11\.69\d*in; margin: 0; \}/);
  // The pages are gone once printed, and the settings are kept for next time.
  await expect(shell().locator('.photo-print')).toHaveCount(0);
  await shell().keyboard.press('Control+p');
  await expect(sheet.getByText('1 page on A4')).toBeVisible();
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toHaveCount(0);
});

test('Merge to HDR fuses the bracket taken together into a new photo that keeps the shadows and the sky', async () => {
  // A bracket of one scene, a dark ground under a bright sky, shot at three exposures.
  const shots = [0.3, 1, 3].map((gain) => greyPng(96, 64, (x, y) => Math.min(1, ((y < 32 ? 0.9 : 0.08) + 0.05 * Math.sin(x / 2) * Math.cos(y / 3)) * gain)).toString('base64'));
  const bracket = album();
  ['dusk-1.png', 'dusk-2.png', 'dusk-3.png'].forEach((name, i) => fs.writeFileSync(path.join(bracket, name), Buffer.from(shots[i]!, 'base64')));
  await start();
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await expect(grid.getByRole('button', { name: /^dusk-/ })).toHaveCount(3);
  await grid.getByRole('button', { name: 'dusk-1.png' }).focus();
  await runTool(shell(), 'Merge to HDR…');
  const sheet = shell().getByRole('dialog', { name: 'Merge to HDR' });
  await expect(sheet).toBeVisible();
  // With no times to go by, the photo and the two after it are the bracket.
  await expect(sheet.getByRole('checkbox', { name: /^dusk-\d\.png$/, checked: true })).toHaveCount(3);
  await expect(sheet.getByText('3 shots')).toBeVisible();
  await expect(sheet.getByRole('img', { name: 'The merged picture' })).toBeVisible({ timeout: 10_000 });
  // One shot is not a bracket.
  await sheet.getByRole('checkbox', { name: 'dusk-2.png' }).click();
  await sheet.getByRole('checkbox', { name: 'dusk-3.png' }).click();
  await expect(sheet.getByText('Choose at least 2 shots')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Merge' })).toBeDisabled();
  await sheet.getByRole('checkbox', { name: 'dusk-2.png' }).click();
  await sheet.getByRole('checkbox', { name: 'dusk-3.png' }).click();
  await sheet.getByRole('button', { name: 'Merge' }).click();
  await expect(sheet).toHaveCount(0);
  // The merge is a new photo beside the shots, opened; the shots are untouched.
  await expect.poll(() => fs.existsSync(path.join(bracket, 'dusk-1 HDR.png')), { timeout: 15_000 }).toBe(true);
  expect(fs.readFileSync(path.join(bracket, 'dusk-1.png')).toString('base64')).toBe(shots[0]);
  // Both the sky (blown out in the bright shot) and the ground (black in the dark one) keep their middle tones.
  const tones = await shell().evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const at = (x: number, y: number) => g.getImageData(x, y, 1, 1).data[0]!;
    return { size: [img.width, img.height], sky: at(48, 10), ground: at(48, 54) };
  }, fs.readFileSync(path.join(bracket, 'dusk-1 HDR.png')).toString('base64'));
  expect(tones.size).toEqual([96, 64]);
  expect(tones.sky).toBeGreaterThan(60);
  expect(tones.sky).toBeLessThan(250);
  expect(tones.ground).toBeGreaterThan(40);
  expect(tones.sky).toBeGreaterThan(tones.ground);
});

test('Merge to panorama joins overlapping shots of a wide view into one wider photo', async () => {
  // Three shots along one textured view, each overlapping the next by about half.
  const hash = (x: number, y: number) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const view = (u: number, v: number) => hash(Math.floor(u / 9), Math.floor(v / 9)) * 0.8 + 0.1 * Math.sin(u / 40) + 0.1;
  const shots = [0, 130, 260].map((ox) => greyPng(240, 160, (x, y) => view(x + ox, y)).toString('base64'));
  const dir = album();
  ['pier-1.png', 'pier-2.png', 'pier-3.png'].forEach((name, i) => fs.writeFileSync(path.join(dir, name), Buffer.from(shots[i]!, 'base64')));
  await start();
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await expect(grid.getByRole('button', { name: /^pier-/ })).toHaveCount(3);
  await grid.getByRole('button', { name: 'pier-1.png' }).focus();
  await runTool(shell(), 'Merge to panorama…');
  const sheet = shell().getByRole('dialog', { name: 'Merge to panorama' });
  await expect(sheet).toBeVisible();
  // With no times to go by, the photo and the two after it are the sweep.
  await expect(sheet.getByRole('checkbox', { name: /^pier-\d\.png$/, checked: true })).toHaveCount(3);
  await expect(sheet.getByText('3 shots')).toBeVisible();
  await sheet.getByRole('radio', { name: 'Perspective' }).click();
  await expect(sheet.getByRole('radio', { name: 'Perspective' })).toHaveAttribute('aria-checked', 'true');
  await expect(sheet.getByRole('img', { name: 'The joined picture' })).toBeVisible({ timeout: 20_000 });
  await sheet.getByRole('button', { name: 'Merge' }).click();
  await expect(sheet).toHaveCount(0);
  // The panorama is a new photo beside the shots; the shots are untouched.
  const made = path.join(dir, 'pier-1 Panorama.png');
  await expect.poll(() => fs.existsSync(made), { timeout: 20_000 }).toBe(true);
  expect(fs.readFileSync(path.join(dir, 'pier-1.png')).toString('base64')).toBe(shots[0]);
  const size = await shell().evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    return [img.width, img.height];
  }, fs.readFileSync(made).toString('base64'));
  // About 500 wide (240 + 130 + 130), cropped to the part every row covers.
  expect(Math.abs(size[0]! - 500)).toBeLessThan(16);
  expect(size[1]).toBeGreaterThan(140);
  expect(size[1]).toBeLessThanOrEqual(166);
});

test('Edit in Paint opens the photo as a Paint picture, and Save back keeps it beside the photo', async () => {
  await start();
  await shell().getByRole('img', { name: 'The photo with edits' }).click();
  await shell().keyboard.press('Control+e');
  const screen = shell().getByRole('img', { name: 'coastline, 4 × 4' });
  await expect(screen).toBeVisible({ timeout: 10_000 });
  await expect(shell().getByText('From coastline.png')).toBeVisible();
  const paintFile = path.join(userData, 'workspace', 'canvas', 'coastline.ora');
  await expect.poll(() => fs.existsSync(paintFile)).toBe(true);
  // Saved back: a PNG beside the photo, which never changes; saved again, the same file is written over.
  await shell().keyboard.press('Control+s');
  const edit = path.join(album(), 'coastline-edit.png');
  await expect(shell().getByText('Saved to Photo as Lisbon/coastline-edit.png')).toBeVisible({ timeout: 8000 });
  expect(fs.existsSync(edit)).toBe(true);
  expect(fs.readFileSync(edit).subarray(0, 4).toString('latin1')).toBe('\x89PNG');
  expect(fs.readFileSync(path.join(album(), 'coastline.png'))).toEqual(PNG);
  await shell().keyboard.press('Control+s');
  await shell().keyboard.press('Control+s');
  await expect.poll(() => fs.statSync(edit).mtimeMs > 0).toBe(true);
  await shell().waitForTimeout(1500);
  expect(fs.readdirSync(album()).filter((f) => f.startsWith('coastline-edit'))).toEqual(['coastline-edit.png']);
});

test('the bar follows what is open: five ways to edit a photo with their own tools, then the album, then the photos picked', async () => {
  fs.writeFileSync(path.join(album(), 'harbour.png'), PNG);
  await start();
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `photo-${name}.png`) });
  };
  await nowEditing('Adjust');
  if (DESK) {
    // The ways to edit and their own tools are in the card; the bar has the way back, Compare and Pick.
    await expect(tools().getByRole('radio')).toHaveCount(0);
    expect(await words()).toEqual(['Compare before and after', 'Pick']);
    await edit('Crop');
    await expect(shell().getByRole('region', { name: 'Crop' }).getByRole('button', { name: 'Rotate left' })).toBeVisible();
  } else {
    await expect(tools().getByRole('radio')).toHaveText(['Adjust', 'Filters', 'Crop', 'Retouch', 'Fill']);
    expect(await words()).toEqual(['Auto', 'Compare before and after', 'Copy edits', 'Paste edits']);
    await edit('Crop');
    await expect.poll(words).toEqual(['Rotate left', 'Flip', 'Compare before and after', 'Copy edits', 'Paste edits']);
  }
  await edit('Adjust');
  await shot('edit');
  await runTool(shell(), 'Take a snapshot');
  await exportNow();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved as coastline edited.png' })).toBeVisible();
  // Where you are stands over the photo.
  await shell().getByRole('button', { name: 'Back to Lisbon' }).click();
  await expect.poll(words).toEqual(['Add photos', 'Make pictures', 'Play slideshow']);
  await expect(shell().getByRole('button', { name: 'Export 3 photos' })).toBeVisible();
  await shot('library');
  // Photos picked with Ctrl have the bar to themselves, and what is done is done to each.
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await grid.getByRole('button', { name: 'coastline.png' }).click({ modifiers: ['Control'] });
  await grid.getByRole('button', { name: 'harbour.png' }).click({ modifiers: ['Control'] });
  await expect(tools()).toContainText('2 picked');
  await expect.poll(words).toEqual(['Add photos', 'Compare the photos picked', 'Rate', 'Delete 2 photos', 'Clear: pick none']);
  await expect(shell().getByRole('button', { name: 'Export 2 photos' })).toBeVisible();
  await shot('picked');
  await tools().getByRole('button', { name: 'Rate' }).click();
  await shell().getByRole('menuitem', { name: '4 stars' }).click();
  await expect(grid.getByRole('button', { name: 'coastline.png, 4 stars' })).toBeVisible();
  await expect(grid.getByRole('button', { name: 'harbour.png, 4 stars' })).toBeVisible();
  await expect.poll(words).toEqual(['Add photos', 'Make pictures', 'Play slideshow']);
  await grid.getByRole('button', { name: 'harbour.png, 4 stars' }).click({ modifiers: ['Control'] });
  await tools().getByRole('button', { name: 'Delete 1 photo' }).click();
  await expect(grid.getByRole('button', { name: /^harbour\.png/ })).toHaveCount(0);
  await expect(grid.getByRole('button', { name: 'coastline.png, 4 stars' })).toBeVisible();
});

test('color labels mark photos with keys 6 to 9 and filter the grid; Find duplicates offers look-alikes to let go', async () => {
  fs.writeFileSync(path.join(album(), 'coastline copy.png'), PNG);
  // A different picture, which is no one's duplicate.
  fs.writeFileSync(path.join(album(), 'field.png'), greyPng(120, 80, (x, y) => (Math.sin(x / 9) * Math.cos(y / 7) + 1) / 2));
  await start();
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `photo-${name}.png`) });
  };
  // 7 gives the open photo a yellow label; it is kept with its edits, never as an edit.
  await shell().getByRole('img', { name: 'The photo with edits' }).click();
  const marks = shell().getByRole('group', { name: 'Stars and flag' });
  const open = await shell().locator('.one-name').textContent();
  await shell().keyboard.press('7');
  await expect(marks.getByRole('button', { name: 'Yellow label' })).toBeVisible();
  const labelled = open?.startsWith('coastline copy') ? 'coastline copy.png' : 'coastline.png';
  await expect.poll(() => { try { return JSON.parse(fs.readFileSync(path.join(album(), `${labelled}.edits.json`), 'utf8')).label; } catch { return null; } }).toBe('yellow');
  await shot('label');
  // The grid shows the label, and Show > Yellow label shows only that photo.
  await shell().keyboard.press('Escape');
  const grid = shell().getByRole('list', { name: 'Photos in Lisbon' });
  await expect(grid.getByRole('button', { name: `${labelled}, Yellow label` })).toBeVisible();
  await shell().getByRole('button', { name: /^Show: / }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Yellow label', exact: true }).click();
  await expect(grid.getByRole('button', { name: /\.png/ })).toHaveCount(1);
  await shell().getByRole('button', { name: /^Show: / }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'All photos', exact: true }).click();
  await expect(grid.getByRole('button', { name: /^coastline/ })).toHaveCount(2);

  // Find duplicates: the two copies of the same picture are one group; moving one to Recently Deleted leaves none.
  await runTool(shell(), 'Find duplicates…');
  const sheet = shell().getByRole('dialog', { name: 'Duplicates' });
  await expect(sheet.getByRole('listitem', { name: 'Group 1, 2 photos' })).toBeVisible();
  await expect(sheet.getByRole('listitem', { name: /^Group/ })).toHaveCount(1);
  await expect(sheet).not.toContainText('field.png');
  await shot('duplicates');
  await sheet.getByRole('button', { name: 'Move coastline copy.png to Recently Deleted' }).click();
  await expect(sheet).toContainText('No two photos here look the same. 1 moved to Recently Deleted.');
  expect(fs.existsSync(path.join(album(), 'coastline copy.png'))).toBe(false);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(grid.getByRole('button', { name: /^coastline/ })).toHaveCount(1);
});

test('one photo open keeps its albums at the left; put away while editing, they stay away there and are back with the album', async () => {
  test.skip(DESK, 'Photo has no side bar with the Desk on: photo-card.spec.ts');
  await start();
  const albums = shell().locator('section.ui-panel[data-panel="list"]');
  const photo = shell().getByRole('img', { name: 'The photo with edits' });
  const open = async () => {
    await shell().getByRole('list', { name: 'Photos in Lisbon' }).getByRole('button', { name: /^coastline/ }).dblclick();
    await expect(photo).toBeVisible();
  };
  // Editing: the albums stay where they are, and the stage is a neutral grey, the same in red, green and blue.
  await expect(albums).toBeVisible();
  const stage = await shell().locator('.photo-stage').evaluate((el) => getComputedStyle(el).backgroundColor);
  const [r, g, b] = stage.match(/\d+/g)!.map(Number);
  expect(r === g && g === b, stage).toBe(true);
  await shell().getByRole('button', { name: 'Back to Lisbon' }).click();
  await expect(albums).toBeVisible();
  await expect(albums.getByRole('button', { name: /Lisbon/ })).toBeVisible();
  // Put away while editing (Ctrl+\) to give the photo the room, they stay away for editing only.
  await open();
  await shell().keyboard.press('Control+\\');
  await expect(albums).toBeHidden();
  await shell().getByRole('button', { name: 'Back to Lisbon' }).click();
  await expect(albums).toBeVisible();
  await open();
  await expect(albums).toBeHidden();
});

test('Ctrl+F goes to the search box, bringing the albums back when they are put away', async () => {
  await start();
  const search = shell().getByRole('searchbox', { name: 'Search albums' });
  await expect(search).toHaveCount(0);
  await shell().keyboard.press('Control+f');
  await expect(search).toBeFocused();
});

/** A red ball on a plain wall, 480 × 320, which the model built into Mobius finds. */
const ball = () => greyPng(480, 320, (x, y) => (Math.hypot(x - 240, y - 160) < 90 ? [Math.round(230 - Math.hypot(x - 210, y - 130) * 0.6), 40, 40] : [206, 214, 222]));

test('holding on a photo lifts its subject: saved on nothing, and opened in Paint', async () => {
  fs.writeFileSync(path.join(album(), 'coastline.png'), ball());
  await start();
  const photo = shell().getByRole('img', { name: 'The photo with edits' });
  const box = (await photo.boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const lifted = shell().locator('.photo-lift img');
  // A click alone lifts nothing.
  await photo.click();
  await expect(lifted).toHaveCount(0);
  await shell().mouse.move(middle.x, middle.y);
  await shell().mouse.down();
  await expect(lifted).toBeVisible({ timeout: 60_000 });
  // The menu waits for the pointer to let go.
  const menu = shell().getByRole('menu', { name: 'The subject' });
  await expect(menu).toHaveCount(0);
  await shell().mouse.up();
  await menu.getByRole('menuitem', { name: 'Save as a picture' }).click();
  await expect(lifted).toHaveCount(0);
  const find = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? find(path.join(dir, f.name)) : [path.join(dir, f.name)]));
  const made = () => find(path.join(userData, 'workspace', 'photos')).filter((f) => f.endsWith('.png') && !f.endsWith('coastline.png'));
  await expect.poll(made).toHaveLength(1);
  // Cut to the ball, its corners see-through and its middle solid.
  const file = `data:image/png;base64,${fs.readFileSync(made()[0]!).toString('base64')}`;
  const seen = await shell().evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const alpha = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3];
    return { w: c.width, h: c.height, corner: alpha(1, 1), middle: alpha(c.width >> 1, c.height >> 1) };
  }, file);
  expect(Math.abs(seen.w - 180)).toBeLessThan(16);
  expect(Math.abs(seen.h - 180)).toBeLessThan(16);
  expect(seen).toMatchObject({ corner: 0, middle: 255 });
  // The same from the menu, with no holding; Escape puts it back.
  await photo.click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Lift the subject' }).click();
  await expect(menu).toBeVisible({ timeout: 60_000 });
  await shell().keyboard.press('Escape');
  await expect(lifted).toHaveCount(0);
  await photo.click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Lift the subject' }).click();
  await menu.getByRole('menuitem', { name: 'Open in Paint' }).click();
  await expect(shell().locator('.paint-page')).toBeVisible();
});

test('a subject copied from a photo is pasted onto a slide, with nothing round it', async () => {
  fs.writeFileSync(path.join(album(), 'coastline.png'), ball());
  const decks = path.join(userData, 'workspace', 'slides', 'Presentations');
  fs.mkdirSync(decks, { recursive: true });
  fs.writeFileSync(path.join(decks, 'Kickoff.md'), '# Kickoff\n');
  await start();
  await shell().context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await shell().getByRole('img', { name: 'The photo with edits' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Lift the subject' }).click();
  await shell().getByRole('menuitem', { name: 'Copy subject' }).click({ timeout: 60_000 });
  await expect(shell().getByText('Subject copied, ready to paste.')).toBeVisible();
  await openDeck();
  await shell().keyboard.press('Control+v');
  await expect(shell().locator('.slides-canvas img.slide-picture')).toBeVisible();
  // It stands whole on the slide, where a photo would fill its place.
  await expect(shell().locator('.slides-canvas img.slide-picture')).toHaveCSS('object-fit', 'contain');
  await expect.poll(() => fs.readFileSync(path.join(decks, 'Kickoff.md'), 'utf8')).toMatch(/!\[\]\(Kickoff%20files\/.+\.png\)/);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'lift-paste.png') });
});

test('the photo as edited is copied onto a slide, from the open photo and from its album', async () => {
  // All one grey, so what the edits did shows in any pixel.
  fs.writeFileSync(editsFile(), JSON.stringify({ version: 1, adjustments: [{ id: 'a1', name: 'Dark', exposure: -100 }] }));
  const decks = path.join(userData, 'workspace', 'slides', 'Presentations');
  fs.mkdirSync(decks, { recursive: true });
  fs.writeFileSync(path.join(decks, 'Kickoff.md'), '# Kickoff\n');
  await start();
  await shell().context().grantPermissions(['clipboard-read', 'clipboard-write']);
  /** The mean light (0 to 255) of a picture on the clipboard, or of the photo as it came. */
  const light = (from: 'clipboard' | string) => shell().evaluate(async (src) => {
    let pic: ImageBitmap | HTMLImageElement;
    if (src === 'clipboard') pic = await createImageBitmap(await (await navigator.clipboard.read())[0]!.getType('image/png'));
    else { pic = new Image(); pic.src = src; await pic.decode(); }
    const c = document.createElement('canvas');
    c.width = pic.width; c.height = pic.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(pic, 0, 0);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
    return sum / (data.length / 4);
  }, from);
  const asItCame = await light(`data:image/png;base64,${PNG.toString('base64')}`);
  // A slider just moved keeps the focus, and Ctrl+C still copies the photo.
  await edit('Adjust');
  await panel().getByRole('slider', { name: 'Contrast' }).focus();
  await shell().keyboard.press('Control+c');
  await expect(shell().getByText('Copied, ready to paste.')).toBeVisible();
  expect(await light('clipboard')).toBeLessThan(asItCame - 5);
  // From the album: the same, by its menu.
  await shell().evaluate(() => navigator.clipboard.writeText('something else'));
  await shell().getByRole('img', { name: 'The photo with edits' }).click();
  await shell().keyboard.press('Escape');
  const tile = shell().getByRole('list', { name: 'Photos in Lisbon' }).getByRole('button', { name: 'coastline.png' });
  await tile.click({ button: 'right' });
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'photo-album-menu.png') });
  await shell().getByRole('menuitem', { name: 'Copy photo' }).click();
  await expect(shell().getByText('Copied, ready to paste.')).toBeVisible();
  expect(await light('clipboard')).toBeLessThan(asItCame - 5);
  await openDeck();
  await shell().keyboard.press('Control+v');
  await expect(shell().locator('.slides-canvas img.slide-picture')).toBeVisible();
  await expect.poll(() => fs.readFileSync(path.join(decks, 'Kickoff.md'), 'utf8')).toMatch(/!\[\]\(Kickoff%20files\/.+\.png\)/);
});

test('Export saves in a folder on this computer once one is chosen, and remembers it', async () => {
  const folder = path.join(userData, 'For the printer');
  fs.mkdirSync(folder);
  await start([], { MOBIUS_TEST_PHOTO_FOLDER: folder });
  await openExport();
  await expect(exportBox().getByRole('combobox', { name: 'Save in' })).toContainText('The same album');
  await exportBox().getByRole('combobox', { name: 'Save in' }).click();
  await shell().getByRole('option', { name: 'A folder on this computer…' }).click();
  await expect(exportBox().getByRole('combobox', { name: 'Save in' })).toContainText('For the printer');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'photo-export-folder.png') });
  await exportBox().getByRole('button', { name: 'Export', exact: true }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved as coastline edited.png in For the printer' })).toBeVisible();
  expect(fs.readdirSync(folder)).toEqual(['coastline edited.png']);
  expect(fs.readdirSync(album())).not.toContain('coastline edited.png');
  // Again: the folder is still the one, and nothing is written over.
  await exportNow();
  await expect.poll(() => fs.readdirSync(folder).sort()).toEqual(['coastline edited 2.png', 'coastline edited.png']);
  // Gone since: it says so, and nothing is saved anywhere else.
  fs.rmSync(folder, { recursive: true });
  await exportNow();
  await expect(shell().getByRole('alert').filter({ hasText: 'is not there any more' })).toBeVisible();
  expect(fs.readdirSync(album())).not.toContain('coastline edited.png');
  // Back to the album.
  await openExport();
  await exportBox().getByRole('combobox', { name: 'Save in' }).click();
  await shell().getByRole('option', { name: 'The same album' }).click();
  await exportBox().getByRole('button', { name: 'Export', exact: true }).click();
  await expect.poll(() => fs.readdirSync(album())).toContain('coastline edited.png');
});

test('a photo is seen on the paper, whichever apps were opened before', async () => {
  // With the Desk on an app opens on a thing, so there is one of each to open.
  if (DESK) for (const [at, text] of [['docs/Harbor plan.md', '# Harbor plan\n'], ['sheets/Numbers.csv', 'a,b\n1,2\n']] as const) { const to = path.join(userData, 'workspace', at); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); }
  await start();
  // Docs and Sheets hide the whole window on paper but for their own page; their styles stay once they were opened.
  for (const [app, find] of DESK ? [['Docs', 'Harbor plan'], ['Sheets', 'Numbers'], ['Photo', 'Photo']] as const : [['Docs', 'Docs'], ['Sheets', 'Sheets'], ['Photo', 'Photo']] as const) {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(find);
    if (DESK) await shell().getByRole('option', { name: new RegExp(`^${find}`) }).first().click(); else await shell().keyboard.press('Enter');
    await expect(DESK ? shell().locator(`.ui-panels[data-app="${app.toLowerCase()}"]`).first() : shell().getByRole('banner').getByRole('button', { name: new RegExp(`${app}\\. Go to another app`) })).toBeVisible();
  }
  await shell().evaluate((keep) => {
    window.print = () => {
      const seen = (e: Element | null) => (e ? getComputedStyle(e).visibility : 'missing');
      (window as unknown as { onPaper: unknown }).onPaper = {
        photo: seen(document.querySelector('.photo-print img')), window: getComputedStyle(document.querySelector('#root')!).display,
      };
      if (keep) document.body.append(document.querySelector('.photo-print')!.cloneNode(true));
    };
  }, !!process.env.MOBIUS_SCREENS);
  await expect(shell().getByRole('img', { name: 'The photo with edits' })).toBeVisible();
  await shell().keyboard.press('Control+p');
  const go = shell().getByRole('dialog', { name: 'Print' }).getByRole('button', { name: 'Print…' });
  await expect(go).toBeEnabled();
  // As the paper has it from here on: the button is on the screen only, so it is pressed from the page.
  const button = await go.elementHandle();
  await shell().emulateMedia({ media: 'print' });
  await button!.evaluate((b) => (b as HTMLButtonElement).click());
  await expect.poll(() => shell().evaluate(() => (window as unknown as { onPaper?: unknown }).onPaper)).toEqual({ photo: 'visible', window: 'none' });
  if (process.env.MOBIUS_SCREENS) await shell().pdf({ path: path.join(process.env.MOBIUS_SCREENS, 'photo-print.pdf'), preferCSSPageSize: true, printBackground: true });
});
