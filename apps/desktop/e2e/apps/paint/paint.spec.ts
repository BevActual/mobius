import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import { readPsd, writePsdBuffer } from 'ag-psd';
import { barTools, launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData, deskFrom } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-paint-'));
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
const paintDir = () => path.join(userData, 'workspace', 'canvas');
/** The files inside an OpenRaster zip, read from its central directory. */
const entries = (file: string) => [...fs.readFileSync(file).toString('latin1').matchAll(/PK\x01\x02[\s\S]{42}/g)].map((m) => {
  const buf = fs.readFileSync(file);
  const at = m.index!;
  const len = buf.readUInt16LE(at + 28);
  return buf.subarray(at + 46, at + 46 + len).toString('utf8');
});

/** One file inside an OpenRaster zip; empty when it isn't there. */
const entryBytes = (file: string, name: string): Buffer => {
  const buf = fs.readFileSync(file);
  for (let at = buf.indexOf('PK\x01\x02', 0, 'latin1'); at >= 0; at = buf.indexOf('PK\x01\x02', at + 4, 'latin1')) {
    const len = buf.readUInt16LE(at + 28);
    if (buf.subarray(at + 46, at + 46 + len).toString('utf8') !== name) continue;
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), local = buf.readUInt32LE(at + 42);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    return method === 8 ? zlib.inflateRawSync(data) : data;
  }
  return Buffer.alloc(0);
};
const entryText = (file: string, name: string) => entryBytes(file, name).toString('utf8');

/** Where the picture is once it has stopped moving: a picture opening puts the list of pictures aside, and the picture takes that room. */
async function still(screen: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  let was = '';
  for (let i = 0; i < 40; i++) {
    const box = (await screen.boundingBox())!;
    if (JSON.stringify(box) === was) return box;
    was = JSON.stringify(box);
    await shell().waitForTimeout(150);
  }
  return (await screen.boundingBox())!;
}

/** The Desk is on, unless a test asks for the look without it (or PAINT_DESK_OFF, to try them all that way). */
let desk = true;
/** A way of working in the old bar's row of words. */
const part = (name: string) => shell().getByRole('radiogroup', { name: 'Edit' }).getByRole('radio', { name, exact: true }).click();
/** Tools that share a place with others: press that, then the one wanted at the foot. */
const SHARED: Record<string, readonly string[]> = { retouch: ['Healing brush', 'Clone stamp', 'Liquify'], fill: ['Paint bucket', 'Gradient'], select: ['Select', 'Magic wand'] };
/** Takes up one of Paint's tools as a person would. */
const holdTool = async (name: string) => {
  if (!desk) { await part(['Select', 'Magic wand', 'Move'].includes(name) ? 'Select' : 'Draw'); await runTool(shell(), name); return; }
  const held = shell().getByRole('toolbar', { name: 'Paint tools' });
  const kinds = Object.values(SHARED).find((k) => k.includes(name));
  if (name === 'Brush') { const brush = held.getByRole('button', { name: /^Brush: / }); if (await brush.getAttribute('aria-pressed') !== 'true') await brush.click(); return; }
  if (name === 'Eyedropper') { await shell().getByRole('toolbar', { name: 'Brush', exact: true }).getByRole('button', { name }).click(); return; }
  if (!kinds) { await held.getByRole('button', { name, exact: true }).click(); return; }
  for (const k of kinds) { const b = held.getByRole('button', { name: k, exact: true }); if (await b.count()) { await b.click(); break; } }
  await shell().getByRole('toolbar', { name: 'Tool settings' }).getByRole('button', { name, exact: true }).click();
};
/** Where the picture is at 100%: with the Desk on a small one opens larger, as there is more room for it. */
const actual = async (screen: Locator) => {
  const view = await still(screen);
  if (!desk) return view;
  await shell().keyboard.press('Control+1');
  await expect(shell().locator('.paint-zoom')).toHaveText('100%');
  await still(screen);
  // The view is the whole window, and the picture stands clear of the tools in it: its place is where there is paper.
  return screen.evaluate((c: HTMLCanvasElement) => {
    const r = c.getBoundingClientRect(), s = c.width / r.width, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, x1 = 0, y0 = c.height, y1 = 0;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] === 255) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { x: r.left + x0 / s, y: r.top + y0 / s, width: (x1 + 1 - x0) / s, height: (y1 + 1 - y0) / s };
  });
};
/** The chosen layer's settings: always there in the column, one press away on the card. */
const layerSettings = async () => { if (desk) await shell().getByRole('button', { name: 'Layer settings' }).click(); };
/** Turns the picture into an animation, or back. */
const animate = async () => {
  if (!desk) { await part('Image'); await shell().locator('.one-bar').getByRole('button', { name: 'Animation', exact: true }).click(); return; }
  await barTools(shell()).getByRole('button', { name: 'Image', exact: true }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Animation' }).click();
};

async function start(replies: ModelReply[] = [], env: Record<string, string> = {}, tabsAt?: 'top', options: Parameters<typeof startModel>[1] = {}, withDesk = true): Promise<void> {
  desk = withDesk && !process.env.PAINT_DESK_OFF;
  model = await startModel(replies, options);
  if (desk) deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env }, ...(tabsAt ? { tabsAt } : {}) });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Paint');
  await shell().keyboard.press('Enter');
}

test('with the Desk off, the list of pictures stays at the left with a picture open, so another is one click away', async () => {
  await start([], {}, undefined, {}, false);
  const list = shell().locator('.ui-panel[data-panel="list"]');
  for (const name of ['Harbour', 'Quay']) {
    await list.getByRole('button', { name: 'New picture' }).click();
    const sheet = shell().getByRole('dialog', { name: 'New picture' });
    await sheet.getByRole('textbox', { name: 'Name' }).fill(name);
    await sheet.getByRole('button', { name: 'Create' }).click();
    await expect(sheet).toHaveCount(0);
  }
  await expect(shell().locator('.one-file')).toContainText('Quay');
  await list.getByRole('button', { name: /Harbour/ }).click();
  await expect(shell().locator('.one-file')).toContainText('Harbour');
});

test('a new picture is painted on in layers, kept as OpenRaster, undone and exported to Photo', async () => {
  await start();
  // With no picture open there are no layers, so no Layers panel lies over the empty page.
  await expect(shell().getByRole('heading', { name: 'No pictures yet' })).toBeVisible();
  await expect(shell().getByRole('listbox', { name: 'Layers' })).toHaveCount(0);
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Boats');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const file = path.join(paintDir(), 'Boats.ora');
  await expect.poll(() => fs.existsSync(file)).toBe(true);
  // OpenRaster: the mimetype first, then the layers (Layer 1 over the white Paper), merged picture and thumbnail.
  expect(fs.readFileSync(file).subarray(30, 54).toString()).toBe('mimetypeimage/openraster');
  expect(entries(file)).toEqual(['mimetype', 'data/layer0.png', 'data/layer1.png', 'stack.xml', 'mergedimage.png', 'Thumbnails/thumbnail.png']);
  const layers = shell().getByRole('listbox', { name: 'Layers' });
  await expect(layers.getByRole('option')).toHaveText([/Layer 1/, /Paper/]);
  await expect(layers.getByRole('option', { name: /Layer 1/ })).toHaveAttribute('aria-selected', 'true');

  // A stroke across the middle in red.
  // The colour picker: a hex typed in, then a recent colour remembered once painted with.
  await shell().getByRole('button', { name: 'Color', exact: true }).click();
  const hex = shell().getByRole('textbox', { name: 'Hex' });
  await hex.fill('#e01010');
  await hex.press('Enter');
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('textbox', { name: 'Hex' })).toBeHidden();
  const screen = shell().getByRole('img', { name: 'Boats, 400 × 300' });
  const box = await still(screen);
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const red = () => screen.evaluate((c: HTMLCanvasElement, at: { x: number; y: number }) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    return [...c.getContext('2d')!.getImageData(Math.round((at.x - r.left) * s), Math.round((at.y - r.top) * s), 1, 1).data.slice(0, 3)];
  }, middle);
  await expect.poll(red).toEqual([255, 255, 255]);
  await shell().mouse.move(middle.x - 60, middle.y);
  await shell().mouse.down();
  for (let i = 1; i <= 12; i++) await shell().mouse.move(middle.x - 60 + i * 10, middle.y);
  await shell().mouse.up();
  await expect.poll(async () => { const [r, g] = await red(); return r! > 180 && g! < 80; }).toBe(true);
  // Kept by itself a moment later.
  const was = fs.statSync(file).mtimeMs;
  await expect.poll(() => fs.statSync(file).mtimeMs, { timeout: 8000 }).toBeGreaterThan(was);
  await expect(shell().getByText('Saved', { exact: true })).toBeVisible();
  await shell().getByRole('button', { name: 'Color', exact: true }).click();
  await expect(shell().getByRole('group', { name: 'Recent colors' }).getByRole('button', { name: '#e01010' })).toBeVisible();
  await shell().keyboard.press('Escape');

  // Brush presets: the picker names the brush; choosing Chalk keeps it.
  await shell().getByRole('button', { name: 'Brush: Round' }).click();
  await shell().getByRole('radio', { name: /Chalk/ }).click();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('button', { name: 'Brush: Chalk' })).toBeVisible();

  // Undo takes the stroke away; Redo puts it back.
  await shell().keyboard.press('Control+z');
  await expect.poll(red).toEqual([255, 255, 255]);
  await shell().keyboard.press('Control+Shift+z');
  await expect.poll(async () => (await red())[0]).toBeGreaterThan(180);

  // A new layer goes above the one painted on; hiding Layer 1 hides the stroke.
  await shell().getByRole('button', { name: 'New layer' }).click();
  await expect(layers.getByRole('option')).toHaveText([/Layer 2/, /Layer 1/, /Paper/]);
  await layers.getByRole('button', { name: 'Hide Layer 1' }).click();
  await expect.poll(red).toEqual([255, 255, 255]);
  await expect.poll(() => entries(file).filter((e) => e.startsWith('data/')).length, { timeout: 8000 }).toBe(3);

  // Export: the picture flattened, kept in Photo's Paint album.
  await layers.getByRole('button', { name: 'Show Layer 1' }).click();
  await runTool(shell(), 'Export as PNG to Photo');
  const exported = path.join(userData, 'workspace', 'photos', 'Paint', 'Boats.png');
  await expect.poll(() => fs.existsSync(exported)).toBe(true);
  expect(fs.readFileSync(exported).subarray(1, 4).toString()).toBe('PNG');

  // Export…: WebP at half size, as a file in the workspace's Exports.
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = shell().getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('radio', { name: 'WebP' }).click();
  await dialog.getByRole('combobox', { name: 'Size' }).click();
  await shell().getByRole('option', { name: /^50%/ }).click();
  await dialog.getByRole('radio', { name: 'A file in Exports' }).click();
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'paint-export.png') });
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(dialog).toBeHidden();
  const exports = path.join(userData, 'workspace', 'Exports');
  await expect.poll(() => (fs.existsSync(exports) ? fs.readdirSync(exports) : []).filter((f) => /^Boats \d+x\d+\.webp$/.test(f)).length).toBe(1);
  const webp = fs.readdirSync(exports).find((f) => f.endsWith('.webp'))!;
  expect(fs.readFileSync(path.join(exports, webp)).subarray(8, 12).toString()).toBe('WEBP');
});

test('a selection keeps paint inside it, and moves, turns and transforms with the pixels', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Shapes');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const screen = shell().getByRole('img', { name: 'Shapes, 400 × 300' });
  await expect(screen).toBeVisible();
  const box = await still(screen);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const at = (dx: number, dy: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    const [red, green] = c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data;
    const blue = c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data[2]!;
    return red! > 200 && green! < 60 && blue < 60 ? 'red' : red! < 60 && blue > 200 ? 'blue' : red! > 240 && green! > 240 ? 'white' : `${red},${green},${blue}`;
  }, { x: cx + dx, y: cy + dy });
  const drag = async (from: [number, number], to: [number, number]) => {
    await shell().mouse.move(cx + from[0], cy + from[1]);
    await shell().mouse.down();
    for (let i = 1; i <= 8; i++) await shell().mouse.move(cx + from[0] + ((to[0] - from[0]) * i) / 8, cy + from[1] + ((to[1] - from[1]) * i) / 8);
    await shell().mouse.up();
  };
  await shell().getByRole('button', { name: 'Color', exact: true }).click();
  await shell().getByRole('textbox', { name: 'Hex' }).fill('#e01010');
  await shell().getByRole('textbox', { name: 'Hex' }).press('Enter');
  await shell().keyboard.press('Escape');

  // A rectangle selected, then filled: only inside it turns red.
  await holdTool('Select');
  await expect(shell().getByRole('radiogroup', { name: 'Selection shape' })).toBeVisible();
  await drag([-60, -60], [0, 60]);
  await expect(shell().getByText(/^Selection \d+ × \d+$/)).toBeVisible();
  await shell().keyboard.press('Alt+Backspace');
  await expect.poll(() => at(-30, 0)).toBe('red');
  expect(await at(30, 0)).toBe('white');

  // Inverted, a blue stroke from outside into the block paints only outside it.
  await shell().keyboard.press('Control+Shift+i');
  await shell().getByRole('button', { name: 'Color', exact: true }).click();
  await shell().getByRole('textbox', { name: 'Hex' }).fill('#1010e0');
  await shell().getByRole('textbox', { name: 'Hex' }).press('Enter');
  await shell().keyboard.press('Escape');
  await holdTool('Brush');
  await drag([-90, 40], [-30, 40]);
  await expect.poll(() => at(-85, 40)).toBe('blue');
  expect(await at(-35, 40)).toBe('red');
  await shell().keyboard.press('Control+d');
  await expect(shell().getByText(/^Selection \d+ × \d+$/)).toBeHidden();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => at(-85, 40)).toBe('white');
  expect(await at(-35, 40)).toBe('red');

  // The magic wand picks the red block.
  await holdTool('Magic wand');
  await shell().mouse.click(cx - 30, cy);
  await expect(shell().getByText(/^Selection \d+ × \d+$/)).toBeVisible();
  await shell().keyboard.press('Control+d');

  // Move: the layer's pixels dragged right; undo puts them back.
  await holdTool('Move');
  await drag([-30, 0], [70, 0]);
  await expect.poll(() => at(70, 0)).toBe('red');
  expect(await at(-30, 0)).toBe('white');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => at(-30, 0)).toBe('red');

  // Free transform shows its bar; Escape lets it go unchanged.
  await shell().keyboard.press('Control+t');
  const bar = shell().getByRole('toolbar', { name: 'Transform' });
  await expect(bar).toContainText('0°');
  await shell().keyboard.press('Escape');
  await expect(bar).toBeHidden();

  // A quarter turn from the Paint menu: the tall block lies down.
  expect(await at(-80, 0)).toBe('white');
  await runTool(shell(), 'Rotate 90° clockwise');
  await expect.poll(() => at(-80, 0)).toBe('red');
  expect(await at(-30, -50)).toBe('white');
});

test('a layer mask hides part of a layer and is kept; the canvas grows, shrinks and crops', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Masked');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const file = path.join(paintDir(), 'Masked.ora');
  await expect.poll(() => fs.existsSync(file)).toBe(true);
  const screen = shell().getByRole('img', { name: /^Masked, / });
  await expect(screen).toHaveAccessibleName('Masked, 400 × 300');
  const box = await actual(screen);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const at = (dx: number, dy: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    const [red, green] = c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data;
    return red! > 200 && green! < 60 ? 'red' : red! > 240 && green! > 240 ? 'white' : `${red},${green}`;
  }, { x: cx + dx, y: cy + dy });
  await shell().getByRole('button', { name: 'Color', exact: true }).click();
  await shell().getByRole('textbox', { name: 'Hex' }).fill('#e01010');
  await shell().getByRole('textbox', { name: 'Hex' }).press('Enter');
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('textbox', { name: 'Hex' })).toBeHidden();
  // Nothing selected: Fill fills the whole layer.
  await shell().keyboard.press('Alt+Backspace');
  await expect.poll(() => at(-30, 0)).toBe('red');

  // A mask: clearing a selection on it hides the layer there, and turning it off shows it all again.
  const layers = shell().getByRole('listbox', { name: 'Layers' });
  await shell().getByRole('button', { name: 'Layer actions' }).click();
  await shell().getByRole('menuitem', { name: 'Add mask' }).click();
  await expect(layers.getByRole('button', { name: "Paint on Layer 1's mask" })).toHaveAttribute('aria-pressed', 'true');
  await expect(shell().getByText("Painting on Layer 1's mask")).toBeVisible();
  await holdTool('Select');
  await shell().mouse.move(cx - 80, cy - 60);
  await shell().mouse.down();
  await shell().mouse.move(cx - 40, cy, { steps: 4 });
  await shell().mouse.move(cx, cy + 60, { steps: 4 });
  await shell().mouse.up();
  await shell().keyboard.press('Delete');
  await expect.poll(() => at(-30, 0)).toBe('white');
  expect(await at(30, 0)).toBe('red');
  await layers.getByRole('option', { name: /Layer 1/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Turn mask off' }).click();
  await expect.poll(() => at(-30, 0)).toBe('red');
  await layers.getByRole('option', { name: /Layer 1/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Turn mask on' }).click();
  await expect.poll(() => at(-30, 0)).toBe('white');
  // Kept in the file beside the layer.
  await expect.poll(() => entries(file), { timeout: 8000 }).toContain('data/mask0.png');

  // Crop to the selection, then undo; Canvas size makes more room.
  await runTool(shell(), 'Crop to selection');
  await expect(screen).toHaveAccessibleName(/^Masked, (79|80|81) × (119|120|121|122)$/);
  await shell().keyboard.press('Control+z');
  await expect(screen).toHaveAccessibleName('Masked, 400 × 300');
  await runTool(shell(), 'Canvas size…');
  const size = shell().getByRole('dialog', { name: 'Canvas size' });
  await size.getByRole('textbox', { name: 'Width' }).fill('600');
  await size.getByRole('radio', { name: 'Left', exact: true }).click();
  await size.getByRole('button', { name: 'Change size' }).click();
  await expect(screen).toHaveAccessibleName('Masked, 600 × 300');
  // Kept at its new size: the Pictures list reads it from the file.
  if (desk) await expect.poll(() => entryText(file, 'stack.xml'), { timeout: 8000 }).toMatch(/w="600"/);
  else await expect(shell().getByRole('button', { name: 'Masked 600 × 300' })).toBeVisible({ timeout: 8000 });
});

test('text is typed on the picture as a text layer, edited and moved as words; the clone stamp copies', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Poster');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const screen = shell().getByRole('img', { name: 'Poster, 400 × 300' });
  await expect(screen).toBeVisible();
  const box = await still(screen);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const at = (dx: number, dy: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    const [red, green] = c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data;
    return red! > 200 && green! < 60 ? 'red' : red! > 240 && green! > 240 ? 'white' : 'other';
  }, { x: cx + dx, y: cy + dy });
  const layers = shell().getByRole('listbox', { name: 'Layers' });

  // Text: typed where clicked, kept as a layer named by its words.
  await holdTool('Text');
  await shell().mouse.click(cx - 100, cy - 80);
  const words = shell().getByRole('textbox', { name: 'Text', exact: true });
  await expect(words).toBeFocused();
  await shell().keyboard.type('Hello');
  await words.press('Escape');
  await expect(words).toBeHidden();
  await expect(layers.getByRole('option', { name: /Hello/ })).toContainText('Text');
  // …and drawn on the picture once kept (not drawn over by a frame that still had the old layers).
  const inked = () => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    const d = c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), Math.round(60 * s), Math.round(30 * s)).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i]! < 120) n++;
    return n;
  }, { x: cx - 100, y: cy - 80 });
  await shell().waitForTimeout(300);
  expect(await inked()).toBeGreaterThan(10);
  // Clicking the words again edits them.
  await shell().mouse.click(cx - 90, cy - 80);
  await expect(words).toHaveValue('Hello');
  await words.fill('Hello there');
  await words.press('Control+Enter');
  await expect(layers.getByRole('option', { name: /Hello/ })).toBeVisible();
  await expect.poll(() => entries(path.join(paintDir(), 'Poster.ora')), { timeout: 8000 }).toContain('data/layer0.png');
  // Painting on a text layer says how to.
  await holdTool('Brush');
  await shell().mouse.click(cx, cy);
  await expect(shell().getByText(/is text: edit it with the Text tool/)).toBeVisible();
  // Moved with the Move tool, it stays text.
  await holdTool('Move');
  await shell().mouse.move(cx - 90, cy - 80);
  await shell().mouse.down();
  await shell().mouse.move(cx - 40, cy - 40, { steps: 5 });
  await shell().mouse.up();
  await expect(layers.getByRole('option', { name: /Hello/ })).toContainText('Text');
  await shell().keyboard.press('Control+z');

  // Clone stamp: Alt-click a red block, then paint a copy of it on white.
  await layers.getByRole('option', { name: /Layer 1/ }).click();
  await shell().getByRole('button', { name: 'Color', exact: true }).click();
  await shell().getByRole('textbox', { name: 'Hex' }).fill('#e01010');
  await shell().getByRole('textbox', { name: 'Hex' }).press('Enter');
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('textbox', { name: 'Hex' })).toBeHidden();
  await holdTool('Select');
  await shell().mouse.move(cx - 120, cy + 20); await shell().mouse.down(); await shell().mouse.move(cx - 60, cy + 80, { steps: 4 }); await shell().mouse.up();
  await shell().keyboard.press('Alt+Backspace');
  await shell().keyboard.press('Control+d');
  await expect.poll(() => at(-90, 50)).toBe('red');
  expect(await at(60, 50)).toBe('white');
  await holdTool('Clone stamp');
  await holdTool('Clone stamp');
  await shell().mouse.click(cx + 60, cy + 50);
  await expect(shell().getByText('Alt-click where to copy from first.')).toBeVisible();
  await shell().keyboard.down('Alt');
  await shell().mouse.click(cx - 95, cy + 50);
  await shell().keyboard.up('Alt');
  await shell().mouse.move(cx + 55, cy + 50); await shell().mouse.down(); await shell().mouse.move(cx + 65, cy + 50, { steps: 4 }); await shell().mouse.up();
  await expect.poll(() => at(60, 50)).toBe('red');

  // Healing brush: painted over, the copy is filled again from the white around it.
  await holdTool('Healing brush');
  await shell().mouse.move(cx + 50, cy + 50); await shell().mouse.down(); await shell().mouse.move(cx + 70, cy + 50, { steps: 6 }); await shell().mouse.up();
  await expect.poll(() => at(60, 50)).toBe('white');
  expect(await at(-90, 50)).toBe('red');
});

test('an adjustment layer changes the layers below, only where its mask lets it; a clipped layer shows only on the one below', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Tone');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const screen = shell().getByRole('img', { name: 'Tone, 400 × 300' });
  await expect(screen).toBeVisible();
  const box = await actual(screen);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const rgb = (dx: number, dy: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    const [red, green, blue] = c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data;
    return red! > 230 && green! > 230 && blue! > 230 ? 'white' : blue! > 180 && red! < 80 ? 'blue' : red! > 180 && green! < 80 ? 'red'
      : Math.max(red!, green!, blue!) - Math.min(red!, green!, blue!) < 12 ? 'grey' : `${red},${green},${blue}`;
  }, { x: cx + dx, y: cy + dy });
  const layers = shell().getByRole('listbox', { name: 'Layers' });
  const colour = async (hex: string) => {
    await shell().getByRole('button', { name: 'Color', exact: true }).click();
    await shell().getByRole('textbox', { name: 'Hex' }).fill(hex);
    await shell().getByRole('textbox', { name: 'Hex' }).press('Enter');
    await shell().keyboard.press('Escape');
    await expect(shell().getByRole('textbox', { name: 'Hex' })).toBeHidden();
  };

  // A red block on its own layer, then a blue layer over everything.
  await colour('#e01010');
  await shell().getByRole('button', { name: 'New layer' }).click();
  await holdTool('Select');
  await shell().mouse.move(cx - 120, cy + 20); await shell().mouse.down(); await shell().mouse.move(cx - 60, cy + 80, { steps: 4 }); await shell().mouse.up();
  await shell().keyboard.press('Alt+Backspace');
  await shell().keyboard.press('Control+d');
  await expect.poll(() => rgb(-90, 50)).toBe('red');
  await colour('#1030e0');
  await shell().getByRole('button', { name: 'New layer' }).click();
  await shell().keyboard.press('Control+a');
  await shell().keyboard.press('Alt+Backspace');
  await shell().keyboard.press('Control+d');
  await expect.poll(() => rgb(60, 50)).toBe('blue');

  // Clipped to the block's layer, the blue shows only where the block is.
  await shell().keyboard.press('Control+Alt+g');
  await expect(layers.getByRole('option', { name: /Layer 3/ }).getByTitle('Clipped to the layer below')).toBeVisible();
  await expect.poll(() => rgb(60, 50)).toBe('white');
  expect(await rgb(-90, 50)).toBe('blue');

  // An adjustment layer takes the colour out of everything below it.
  if (desk) { await shell().getByRole('button', { name: 'Layer actions' }).click(); await shell().getByRole('menuitem', { name: 'New adjustment layer' }).click(); }
  else await shell().getByRole('button', { name: 'New adjustment layer' }).click();
  await expect(layers.getByRole('option', { name: /Adjustment 1/ })).toBeVisible();
  const saturation = shell().getByRole('group', { name: 'Adjustment' }).getByRole('slider', { name: 'Saturation' });
  await saturation.focus();
  await saturation.press('Home');
  await expect.poll(() => rgb(-90, 50)).toBe('grey');
  expect(await rgb(60, 50)).toBe('white');
  // Painting on it paints its mask: there, the colour is back.
  await holdTool('Brush');
  await shell().mouse.move(cx - 100, cy + 50); await shell().mouse.down(); await shell().mouse.move(cx - 80, cy + 50, { steps: 4 }); await shell().mouse.up();
  await expect.poll(() => rgb(-90, 50)).toBe('blue');
  expect(await rgb(-70, 30)).toBe('grey');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => rgb(-90, 50)).toBe('grey');
  await expect.poll(() => entries(path.join(paintDir(), 'Tone.ora')), { timeout: 8000 }).toContain('data/mask0.png');
});

test('Mobius adds layers to the open picture, dashed until kept or discarded, and reads what it is made of', async () => {
  const flats = { picture: 'Field', layers: [
    { name: 'Sky', shapes: [{ shape: 'rect', x: 0, y: 0, w: 400, h: 150, color: '#3060d0' }] },
    { name: 'Title', text: { text: 'Field', x: 20, y: 200, size: 40, color: '#e01010' } },
  ] };
  await start([callsTool('canvas-add_layers', flats), says(['Blocked in the sky, with a title.']), callsTool('canvas-add_layers', flats), says(['Here it is again.'])]);
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  // Saves as slow as a busy runner's, so Keep and Discard come while one is being written (they were lost then).
  await shell().evaluate(() => {
    const paint = window.mobius.paint as unknown as { save: (...a: unknown[]) => Promise<unknown> };
    const own = paint.save.bind(paint);
    const w = window as unknown as { saving: number };
    w.saving = 0;
    paint.save = (...a: unknown[]) => { w.saving++; return new Promise((r) => setTimeout(r, 1500)).then(() => own(...a)).finally(() => { w.saving--; }); };
  });
  const whileSaving = () => expect.poll(() => shell().evaluate(() => (window as unknown as { saving: number }).saving)).toBeGreaterThan(0);
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Field');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const screen = shell().getByRole('img', { name: 'Field, 400 × 300' });
  await expect(screen).toBeVisible();
  const file = path.join(paintDir(), 'Field.ora');
  await expect.poll(() => fs.existsSync(file)).toBe(true);
  // The colour a little above the middle of the picture, where the sky goes (the view moves as Mobius's panel opens).
  const sky = () => screen.evaluate((c: HTMLCanvasElement) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    const [red, g, b] = c.getContext('2d')!.getImageData(Math.round((r.width / 2) * s), Math.round((r.height / 2 - 60) * s), 1, 1).data;
    return b! > 180 && red! < 80 ? 'blue' : red! > 240 && g! > 240 && b! > 240 ? 'white' : `${red},${g},${b}`;
  });
  const ask = async (words: string) => {
    if (!(await shell().getByRole('textbox', { name: 'Message Mobius' }).isVisible())) await shell().getByRole('button', { name: 'Show Mobius' }).click();
    await shell().getByRole('textbox', { name: 'Message Mobius' }).fill(words);
    await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  };
  const layers = shell().getByRole('listbox', { name: 'Layers' });
  const change = shell().getByRole('group', { name: "Mobius's change" });

  // The new layers come in on top of the open picture, dashed, and the sky shows.
  await ask('block in a sky and a title');
  await expect(change).toContainText('Mobius added 2 layers');
  // The turn's own last words first: a message typed while it is still running steers that turn rather than starting
  // the next, and the fake model's replies would then come one early.
  await expect(shell().getByText('Blocked in the sky, with a title.')).toBeVisible({ timeout: 15_000 });
  await whileSaving();
  await expect(layers.getByRole('option')).toHaveText([/Sky/, /Title/, /Layer 1/, /Paper/]);
  await expect(layers.getByRole('option', { name: /Sky/ })).toHaveAttribute('data-proposed', 'true');
  await expect.poll(() => sky()).toBe('blue');
  // Discard takes them away again.
  await change.getByRole('button', { name: 'Discard' }).click();
  await expect(layers.getByRole('option')).toHaveText([/Layer 1/, /Paper/]);
  await expect.poll(() => sky()).toBe('white');

  // Kept, they are ordinary layers, saved without the mark; the text layer is words to edit.
  await ask('again please');
  await expect(change).toContainText('Mobius added 2 layers');
  await whileSaving();
  await change.getByRole('button', { name: 'Keep' }).click();
  await expect(change).toHaveCount(0);
  await expect(layers.getByRole('option', { name: /Sky/ })).not.toHaveAttribute('data-proposed');
  await expect(layers.getByRole('option', { name: /Title/ })).toContainText('Text');
  await expect(shell().locator('.paint-foot')).toContainText('Saved');
  const stack = () => entryText(file, 'stack.xml');
  await expect.poll(stack).toContain('name="Sky"');
  await expect.poll(stack).not.toContain('mobius:proposed');
  // What the model was told the tool did.
  const told = JSON.stringify(model!.requests[1]!.messages);
  expect(told).toContain('Added 2 layers to Field');
});

test('generative fill puts what the image model made into the selection as a new layer, kept, discarded or tried again', async () => {
  // A stand-in for the image model: it answers every fill with a red picture.
  const RED = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGO4IyKCFTEMLQkAmD9BAZzFjLYAAAAASUVORK5CYII=', 'base64');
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
    await shell().getByRole('button', { name: 'New picture' }).first().click();
    const sheet = shell().getByRole('dialog', { name: 'New picture' });
    await sheet.getByRole('textbox', { name: 'Name' }).fill('Field');
    await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
    await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
    await sheet.getByRole('button', { name: 'Create' }).click();
    const screen = shell().getByRole('img', { name: 'Field, 400 × 300' });
    await expect(screen).toBeVisible();
    const box = await still(screen);
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const at = (dx: number, dy: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
      const r = c.getBoundingClientRect();
      const s = c.width / r.width;
      const [red, green, blue] = c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data;
      return red! > 200 && green! < 60 && blue! < 60 ? 'red' : red! > 240 && green! > 240 && blue! > 240 ? 'white' : `${red},${green},${blue}`;
    }, { x: cx + dx, y: cy + dy });
    const menu = (name: string) => runTool(shell(), name);
    // With nothing selected there is nothing to fill.
    await holdTool('Select');
    await expect((desk ? shell().getByRole('toolbar', { name: 'Tool settings' }) : barTools(shell())).getByRole('button', { name: 'Generative fill…' })).toBeDisabled();
    await shell().mouse.move(cx - 60, cy - 40);
    await shell().mouse.down();
    for (let i = 1; i <= 8; i++) await shell().mouse.move(cx - 60 + (60 * i) / 8, cy - 40 + (80 * i) / 8);
    await shell().mouse.up();
    await expect(shell().getByText(/^Selection \d+ × \d+$/)).toBeVisible();
    await menu('Generative fill…');
    const bar = shell().getByRole('toolbar', { name: 'Generative fill' });
    await bar.getByRole('textbox', { name: 'What goes there' }).fill('a red barn');
    await bar.getByRole('button', { name: 'Fill', exact: true }).click();
    // The answer lands inside the selection only, as a layer named for what was asked.
    const layers = shell().getByRole('listbox', { name: 'Layers' });
    await expect(layers.getByRole('option').first()).toHaveText(/Fill: a red barn$/);
    expect(asked[0]).toMatch(/^\/v1\/images\/edits /);
    expect(asked[0]).toContain('a red barn');
    await expect.poll(() => at(-30, 0)).toBe('red');
    expect(await at(30, 0)).toBe('white');
    expect(await at(-30, -60)).toBe('white');
    // Try another asks again and replaces it; Discard takes it away.
    await bar.getByRole('button', { name: 'Try another' }).click();
    await expect.poll(() => asked.length).toBe(2);
    await expect(layers.getByRole('option', { name: /Fill: a red barn/ })).toHaveCount(1);
    await bar.getByRole('button', { name: 'Discard' }).click();
    await expect(layers.getByRole('option', { name: /Fill:/ })).toHaveCount(0);
    await expect.poll(() => at(-30, 0)).toBe('white');
    // Left empty, the fill removes what is there; kept, it stays and is undone like any change.
    await expect(bar.getByRole('textbox', { name: 'What goes there' })).toHaveValue('a red barn');
    await bar.getByRole('textbox', { name: 'What goes there' }).fill('');
    await bar.getByRole('button', { name: 'Fill', exact: true }).click();
    await expect(layers.getByRole('option').first()).toHaveText(/Fill: removed/);
    await bar.getByRole('button', { name: 'Keep' }).click();
    await expect(bar).toHaveCount(0);
    await expect.poll(() => at(-30, 0)).toBe('red');
    await shell().keyboard.press('Control+z');
    await expect(layers.getByRole('option', { name: /Fill:/ })).toHaveCount(0);
  } finally {
    images.close();
  }
});

test('liquify pushes the picture along with the brush, and bloat swells it while the brush is held; each is one step to undo', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Melt');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const screen = shell().getByRole('img', { name: 'Melt, 400 × 300' });
  await expect(screen).toBeVisible();
  const box = await actual(screen);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const at = (dx: number, dy: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    return [...c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data.slice(0, 3)];
  }, { x: cx + dx, y: cy + dy });
  const drag = async (from: [number, number], to: [number, number]) => {
    await shell().mouse.move(cx + from[0], cy + from[1]);
    await shell().mouse.down();
    for (let i = 1; i <= 16; i++) await shell().mouse.move(cx + from[0] + ((to[0] - from[0]) * i) / 16, cy + from[1] + ((to[1] - from[1]) * i) / 16);
    await shell().mouse.up();
  };
  // A red band across the middle, 20 px tall, on white.
  await shell().getByRole('button', { name: 'Color', exact: true }).click();
  await shell().getByRole('textbox', { name: 'Hex' }).fill('#e01010');
  await shell().getByRole('textbox', { name: 'Hex' }).press('Enter');
  await shell().keyboard.press('Escape');
  await holdTool('Select');
  await drag([-200, -10], [200, 10]);
  await shell().keyboard.press('Alt+Backspace');
  await shell().keyboard.press('Control+d');
  await expect.poll(() => at(0, 0)).toEqual([224, 16, 16]);
  expect(await at(0, 30)).toEqual([255, 255, 255]);

  // Push: the band dragged down follows the brush.
  await shell().keyboard.press('l');
  await expect(barTools(shell()).getByRole('button', { name: 'Liquify' })).toHaveAttribute('aria-pressed', 'true');
  const mode = shell().getByRole('combobox', { name: 'Liquify' });
  await expect(mode).toHaveText(/Push/);
  // A big brush: ] grows it.
  for (let i = 0; i < 12; i++) await shell().keyboard.press(']');
  await shell().getByRole('slider', { name: 'Strength' }).press('End');
  await drag([0, 0], [0, 40]);
  // The band under the brush has gone down with it; away from the brush it stays where it was.
  await expect.poll(async () => (await at(0, 35))[1]!).toBeLessThan(128);
  expect((await at(0, 0))[1]!).toBeGreaterThan(200);
  expect(await at(150, 0)).toEqual([224, 16, 16]);
  expect(await at(150, 35)).toEqual([255, 255, 255]);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'paint-liquify.png') }); }
  await shell().keyboard.press('Control+z');
  await expect.poll(() => at(0, 35)).toEqual([255, 255, 255]);
  await expect(shell().getByRole('button', { name: /^Undo/ }).first()).toBeVisible();

  // Bloat, held still over the band: it swells, though the brush never moved.
  await mode.click();
  await shell().getByRole('option', { name: 'Bloat', exact: true }).click();
  await expect(mode).toHaveText(/Bloat/);
  await shell().mouse.move(cx - 100, cy);
  await shell().mouse.down();
  await shell().waitForTimeout(700);
  await shell().mouse.up();
  await expect.poll(async () => (await at(-100, 14))[1]!).toBeLessThan(128);
  expect(await at(100, 14)).toEqual([255, 255, 255]);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => at(-100, 14)).toEqual([255, 255, 255]);
});

test('smudge drags color along the stroke; blur, sharpen and noise change the layer once applied', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Wet');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const screen = shell().getByRole('img', { name: 'Wet, 400 × 300' });
  await expect(screen).toBeVisible();
  const box = await actual(screen);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const at = (dx: number, dy: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    return [...c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data.slice(0, 3)];
  }, { x: cx + dx, y: cy + dy });
  const drag = async (from: [number, number], to: [number, number]) => {
    await shell().mouse.move(cx + from[0], cy + from[1]);
    await shell().mouse.down();
    for (let i = 1; i <= 12; i++) await shell().mouse.move(cx + from[0] + ((to[0] - from[0]) * i) / 12, cy + from[1] + ((to[1] - from[1]) * i) / 12);
    await shell().mouse.up();
  };
  const menu = (name: string) => runTool(shell(), name);
  // The left half of Layer 1 red, the right half left white.
  await shell().getByRole('button', { name: 'Color', exact: true }).click();
  await shell().getByRole('textbox', { name: 'Hex' }).fill('#e01010');
  await shell().getByRole('textbox', { name: 'Hex' }).press('Enter');
  await shell().keyboard.press('Escape');
  await holdTool('Select');
  await drag([-150, -100], [0, 100]);
  await shell().keyboard.press('Alt+Backspace');
  await shell().keyboard.press('Control+d');
  await expect.poll(() => at(-20, 0)).toEqual([224, 16, 16]);
  expect(await at(20, 0)).toEqual([255, 255, 255]);

  // Smudged from the red into the white: red is pulled over, fading as it goes, and is undone as one step.
  await holdTool('Smudge');
  await drag([-30, 0], [60, 0]);
  await expect.poll(async () => (await at(20, 0))[1]!).toBeLessThan(200);
  expect((await at(20, 0))[1]!).toBeLessThan((await at(55, 0))[1]!);
  expect(await at(20, 60)).toEqual([255, 255, 255]);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => at(20, 0)).toEqual([255, 255, 255]);

  // Blur shows as its amount changes; Cancel puts the layer back.
  await menu('Blur…');
  const blur = shell().getByRole('toolbar', { name: 'Blur' });
  await expect(blur.getByRole('slider', { name: 'Radius' })).toBeVisible();
  await expect.poll(async () => (await at(3, 0))[1]!).toBeLessThan(255);
  await blur.getByRole('button', { name: 'Cancel' }).click();
  await expect(blur).toHaveCount(0);
  await expect.poll(() => at(3, 0)).toEqual([255, 255, 255]);
  // Applied, it stays, and is one step to undo.
  await menu('Blur…');
  await shell().getByRole('toolbar', { name: 'Blur' }).getByRole('button', { name: 'Apply' }).click();
  await expect.poll(async () => (await at(3, 0))[1]!).toBeLessThan(255);
  await expect(shell().getByRole('button', { name: 'Undo' })).toHaveAttribute('title', /Undo Blur/);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => at(3, 0)).toEqual([255, 255, 255]);
  // Noise makes grain of the flat red (Layer 1 is see-through over the paper, so only its paint shows grain).
  await menu('Add noise…');
  await shell().getByRole('toolbar', { name: 'Add noise' }).getByRole('button', { name: 'Apply' }).click();
  const reds = async () => new Set(await Promise.all([0, 1, 2, 3, 4, 5].map(async (i) => JSON.stringify(await at(-60 - i, 40))))).size;
  await expect.poll(reds).toBeGreaterThan(2);
  // Sharpen is there too.
  await menu('Sharpen…');
  await expect(shell().getByRole('toolbar', { name: 'Sharpen' }).getByRole('slider', { name: 'Amount' })).toBeVisible();
  await shell().getByRole('toolbar', { name: 'Sharpen' }).getByRole('button', { name: 'Cancel' }).click();
  await expect(shell().getByRole('toolbar', { name: 'Sharpen' })).toHaveCount(0);
  // Motion blur streaks the red sideways into the white; Pixelate and Vignette are there too.
  await shell().keyboard.press('Control+z');
  await menu('Motion blur…');
  await shell().getByRole('toolbar', { name: 'Motion blur' }).getByRole('button', { name: 'Apply' }).click();
  await expect.poll(async () => (await at(3, 0))[1]!).toBeLessThan(255);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => at(3, 0)).toEqual([255, 255, 255]);
  await menu('Pixelate…');
  await expect(shell().getByRole('toolbar', { name: 'Pixelate' }).getByRole('slider', { name: 'Cell size' })).toBeVisible();
  await shell().getByRole('toolbar', { name: 'Pixelate' }).getByRole('button', { name: 'Cancel' }).click();
  await menu('Vignette…');
  await expect(shell().getByRole('toolbar', { name: 'Vignette' }).getByRole('slider', { name: 'Amount' })).toBeVisible();
  await shell().getByRole('toolbar', { name: 'Vignette' }).getByRole('button', { name: 'Cancel' }).click();
});

test('with symmetry on, one stroke paints its mirror image too', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Mask');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const screen = shell().getByRole('img', { name: 'Mask, 400 × 300' });
  await expect(screen).toBeVisible();
  const box = await actual(screen);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const white = (dx: number, dy: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    const [red, g] = c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data;
    return red! > 240 && g! > 240;
  }, { x: cx + dx, y: cy + dy });
  const stroke = async (x0: number, x1: number, y: number) => {
    await shell().mouse.move(cx + x0, cy + y);
    await shell().mouse.down();
    for (let i = 1; i <= 8; i++) await shell().mouse.move(cx + x0 + ((x1 - x0) * i) / 8, cy + y);
    await shell().mouse.up();
  };
  // Off, a stroke on the left stays there.
  await stroke(-120, -60, -40);
  await expect.poll(() => white(-90, -40)).toBe(false);
  expect(await white(90, -40)).toBe(true);
  // Mirrored left and right, the same stroke lands on both sides, as one step to undo.
  await shell().getByRole('button', { name: 'Guides: Guides' }).click();
  await shell().getByRole('menu', { name: 'Guides' }).getByRole('menuitemcheckbox', { name: 'Mirror left and right' }).click();
  await expect(shell().getByRole('button', { name: 'Guides: Mirror' })).toBeVisible();
  await stroke(-120, -60, 40);
  await expect.poll(() => white(90, 40)).toBe(false);
  expect(await white(-90, 40)).toBe(false);
  expect(await white(0, 40)).toBe(true);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => white(90, 40)).toBe(true);
  expect(await white(-90, 40)).toBe(true);
  expect(await white(-90, -40)).toBe(false);
});

test('perspective guides: a stroke keeps to the line to the vanishing point, and the point can be dragged', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Street');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const screen = shell().getByRole('img', { name: 'Street, 400 × 300' });
  await expect(screen).toBeVisible();
  const box = await actual(screen);
  // A place in the picture, on the screen: it opens at actual size, in the middle.
  await expect(shell().locator('.paint-zoom')).toHaveText('100%');
  const at = (x: number, y: number) => ({ x: box.x + box.width / 2 - 200 + x, y: box.y + box.height / 2 - 150 + y });
  const white = (x: number, y: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    const [red, g] = c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data;
    return red! > 240 && g! > 240;
  }, at(x, y));
  /** A wobbly stroke through the given points, each pushed 30 pixels down or up in turn (`first` says which first). */
  const wobbly = async (points: [number, number][], first = 1) => {
    const start = at(...points[0]!);
    await shell().mouse.move(start.x, start.y);
    await shell().mouse.down();
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i]!;
      const q = at(x, y + (i % 2 ? 30 : -30) * first);
      await shell().mouse.move(q.x, q.y, { steps: 3 });
    }
    const [lx, ly] = points[points.length - 1]!;
    const last = at(lx, ly);
    await shell().mouse.move(last.x, last.y, { steps: 3 });
    await shell().mouse.up();
  };

  // One-point perspective: its point starts a little above the middle, at (200, 126).
  await shell().getByRole('button', { name: 'Guides: Guides' }).click();
  const guides = shell().getByRole('menu', { name: 'Guides' });
  await guides.getByRole('menuitemcheckbox', { name: '1-point perspective' }).click();
  await expect(shell().getByRole('button', { name: 'Guides: 1-point' })).toBeVisible();
  await expect(guides).toHaveCount(0);
  // A stroke heading for it, wobbling either side, lands on the straight line from (40, 26) to the point.
  await wobbly([[40, 26], [72, 46], [104, 66], [136, 86], [168, 106]]);
  // Guides hide with another tool out, so the picture is read as it is.
  await shell().keyboard.press('v');
  await expect.poll(() => white(104, 66)).toBe(false);
  expect(await white(136, 86)).toBe(false);
  expect(await white(72, 76)).toBe(true);
  expect(await white(136, 56)).toBe(true);

  // Dragging the point moves it, and the next stroke keeps to its new place, (320, 126).
  await shell().keyboard.press('b');
  const vp = at(200, 126), to = at(320, 126);
  await shell().mouse.move(vp.x, vp.y);
  await shell().mouse.down();
  await shell().mouse.move(to.x, to.y, { steps: 5 });
  await shell().mouse.up();
  // Nothing was painted by the drag.
  await shell().keyboard.press('v');
  await expect.poll(() => white(260, 126)).toBe(true);
  await shell().keyboard.press('b');
  await wobbly([[40, 266], [110, 231], [180, 196], [250, 161]], -1);
  await shell().keyboard.press('v');
  await expect.poll(() => white(180, 196)).toBe(false);
  expect(await white(110, 231)).toBe(false);
  expect(await white(180, 226)).toBe(true);
  // Kept for the next picture, and off again when chosen.
  await shell().keyboard.press('b');
  await shell().getByRole('button', { name: 'Guides: 1-point' }).click();
  await expect(guides.getByRole('menuitemcheckbox', { name: 'Snap strokes to perspective' })).toHaveAttribute('aria-checked', 'true');
  await guides.getByRole('menuitemcheckbox', { name: 'No perspective' }).click();
  await expect(shell().getByRole('button', { name: 'Guides: Guides' })).toBeVisible();
});

test('a layer gets an outline and a drop shadow round what it has, kept in the file', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Badge');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const screen = shell().getByRole('img', { name: 'Badge, 400 × 300' });
  await expect(screen).toBeVisible();
  const box = await actual(screen);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  // In the picture's pixels from its centre (it shows at 100%).
  const at = (dx: number, dy: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    return [...c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data.slice(0, 3)];
  }, { x: cx + dx, y: cy + dy });
  // A blue block in the middle of Layer 1.
  await shell().getByRole('button', { name: 'Color', exact: true }).click();
  await shell().getByRole('textbox', { name: 'Hex' }).fill('#1040e0');
  await shell().getByRole('textbox', { name: 'Hex' }).press('Enter');
  await shell().keyboard.press('Escape');
  await holdTool('Select');
  await shell().mouse.move(cx - 50, cy - 50);
  await shell().mouse.down();
  for (let i = 1; i <= 8; i++) await shell().mouse.move(cx - 50 + (100 * i) / 8, cy - 50 + (100 * i) / 8);
  await shell().mouse.up();
  await shell().keyboard.press('Alt+Backspace');
  await shell().keyboard.press('Control+d');
  await expect.poll(() => at(0, 0)).toEqual([16, 64, 224]);
  expect(await at(53, 0)).toEqual([255, 255, 255]);
  // The outline, in the brush's colour, round the outside of the block only.
  const style = shell().getByRole('group', { name: 'Layer style' });
  await layerSettings();
  await style.getByRole('checkbox', { name: 'Outline' }).check();
  await expect.poll(() => at(53, 0)).toEqual([16, 64, 224]);
  expect(await at(70, 0)).toEqual([255, 255, 255]);
  // A drop shadow falls down and to the right of the block and its outline, and not up and to the left.
  await style.getByRole('checkbox', { name: 'Drop shadow' }).check();
  await expect.poll(async () => (await at(62, 62))[0]!).toBeLessThan(240);
  expect(await at(-62, -62)).toEqual([255, 255, 255]);
  // Kept beside the layer in the file, and undone like any change to the layer (changes made close together, as a
  // slider's, are one step).
  const file = path.join(paintDir(), 'Badge.ora');
  await expect.poll(() => entryText(file, 'stack.xml')).toContain('mobius:style');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => at(62, 62)).toEqual([255, 255, 255]);
  await expect(style.getByRole('checkbox', { name: 'Drop shadow' })).not.toBeChecked();
  expect(await at(0, 0)).toEqual([16, 64, 224]);
});

test('a PSD opens with its layers, groups, blend modes, opacity and hidden layers, and saves as one again; a PNG opens as one layer', async () => {
  await start();
  const solid = (w: number, h: number, rgba: number[]) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
    return { data, width: w, height: h };
  };
  const psd = writePsdBuffer({
    width: 120, height: 80,
    children: [
      { name: 'Paper', top: 0, left: 0, bottom: 80, right: 120, imageData: solid(120, 80, [255, 255, 255, 255]) },
      { name: 'Shapes', children: [
        { name: 'Red box', top: 20, left: 30, bottom: 60, right: 90, opacity: 0.5, blendMode: 'multiply', imageData: solid(60, 40, [255, 0, 0, 255]) },
      ] },
      { name: 'Notes', hidden: true, top: 0, left: 0, bottom: 10, right: 10, imageData: solid(10, 10, [0, 0, 255, 255]) },
    ],
  }, { generateThumbnail: false });
  const input = shell().locator('input[type=file][aria-label="Open PSD or image"]');
  await input.setInputFiles({ name: 'Harbour.psd', mimeType: 'image/vnd.adobe.photoshop', buffer: psd });
  const layers = shell().getByRole('listbox', { name: 'Layers' });
  await expect(layers.getByRole('option')).toHaveText([/Notes/, /Shapes/, /Red box/, /Paper/]);
  await expect(layers.getByRole('option', { name: 'Group Shapes' })).toBeVisible();
  const file = path.join(paintDir(), 'Harbour.ora');
  await expect.poll(() => fs.existsSync(file)).toBe(true);
  const stack = () => entryText(file, 'stack.xml');
  await expect.poll(stack).toContain('name="Red box"');
  expect(stack()).toMatch(/name="Red box"[^>]*opacity="0\.5/);
  expect(stack()).toMatch(/name="Red box"[^>]*composite-op="svg:multiply"|composite-op="svg:multiply"[^>]*name="Red box"/);
  expect(stack()).toMatch(/name="Notes"[^>]*visibility="hidden"|visibility="hidden"[^>]*name="Notes"/);
  // Its group comes in as a group (kept in the file as a nested stack).
  expect(stack()).toMatch(/<stack[^>]*name="Shapes"/);
  // Saved as a PSD again: into Exports, with the group and the layer's blend and opacity.
  await runTool(shell(), 'Save as Photoshop (.psd)');
  await expect(shell().getByText('Saved to Exports/Harbour.psd')).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'canvas-psd-saved.png') }); }
  const back = readPsd(fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Harbour.psd')), { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
  expect(back.children?.map((c) => c.name)).toEqual(['Paper', 'Shapes', 'Notes']);
  expect(back.children?.[1]?.children?.map((c) => [c.name, c.blendMode, Math.round((c.opacity ?? 1) * 10) / 10])).toEqual([['Red box', 'multiply', 0.5]]);
  expect([back.children?.[2]?.hidden, back.children?.[1]?.left ?? 0]).toEqual([true, 0]);
  expect([back.children?.[1]?.children?.[0]?.left, back.children?.[1]?.children?.[0]?.top]).toEqual([30, 20]);
  // A PNG opens as one layer, named for the file.
  const png = await shell().evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 30; c.height = 20;
    const g = c.getContext('2d')!; g.fillStyle = '#20a060'; g.fillRect(0, 0, 30, 20);
    return c.toDataURL('image/png').split(',')[1]!;
  });
  await input.setInputFiles({ name: 'Leaf.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(layers.getByRole('option')).toHaveText([/Background/]);
  await expect.poll(() => fs.existsSync(path.join(paintDir(), 'Leaf.ora'))).toBe(true);
});

test('the timeline: drawings held on frames, onion skin, painting on an empty frame, playing, and an animated PNG', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Bounce');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const file = path.join(paintDir(), 'Bounce.ora');
  await expect.poll(() => fs.existsSync(file)).toBe(true);
  await animate();
  const timeline = shell().getByRole('group', { name: 'Timeline' });
  // Layer 1 is the first drawing, held for two frames; Paper is still, under every frame.
  const cards = timeline.getByRole('listbox', { name: 'Layer 1' }).getByRole('option');
  const places = () => cards.evaluateAll((all) => all.map((c) => (c.getAttribute('aria-label') ?? '').replace(/^.*?, /, '')));
  await expect.poll(places).toEqual(['frame 1, held for 2 frames']);
  await expect(timeline.locator('.paint-tl-row[data-kind="still"]')).toHaveText(['Paper']);
  await expect(timeline.getByRole('button', { name: /^Frame/ })).toHaveText('Frame 1 of 2');
  await expect.poll(() => entryText(file, 'stack.xml')).toContain('mobius:cel="1 2"');

  // The picture's middle, wherever the stage is laid out now.
  const screen = shell().getByRole('img', { name: 'Bounce, 400 × 300' });
  const middle = () => screen.evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(Math.round(c.width / 2), Math.round(c.height / 2) - 4, 1, 9).data;
    let dark = 255, red = -255;
    for (let i = 0; i < d.length; i += 4) { dark = Math.min(dark, d[i]!); red = Math.max(red, d[i]! - d[i + 1]!); }
    return dark < 100 ? 'ink' : red > 30 ? 'red' : 'paper';
  });
  const strokeAt = async (dy: number) => {
    const box = await still(screen);
    const x = box.x + box.width / 2, y = box.y + box.height / 2 + dy;
    await shell().mouse.move(x - 60, y);
    await shell().mouse.down();
    for (let i = 1; i <= 12; i++) await shell().mouse.move(x - 60 + i * 10, y);
    await shell().mouse.up();
  };
  await strokeAt(0);
  await expect.poll(middle).toBe('ink');

  // Two frames on, nothing is drawn yet: the first drawing is there faint and red. Painting starts a drawing there.
  await shell().keyboard.press('.');
  await expect.poll(middle).toBe('ink');
  await shell().keyboard.press('.');
  await expect.poll(middle).toBe('red');
  await expect(timeline.getByRole('button', { name: 'Draw on frame 3' })).toBeVisible();
  await strokeAt(50);
  await expect.poll(places).toEqual(['frame 1, held for 2 frames', 'frame 3, held for 2 frames']);
  await expect(cards.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect.poll(middle).toBe('red');
  await timeline.getByRole('combobox', { name: 'Drawings shown faint before this one' }).click();
  await shell().getByRole('option', { name: '0', exact: true }).click();
  await expect.poll(middle).toBe('paper');

  // The first drawing's right edge dragged two frames on: held for four, and the second moves along.
  const first = (await cards.first().boundingBox())!;
  await shell().mouse.move(first.x + first.width - 2, first.y + first.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(first.x + first.width + 20, first.y + first.height / 2, { steps: 4 });
  await shell().mouse.move(first.x + first.width + 38, first.y + first.height / 2);
  await shell().mouse.up();
  await expect.poll(places).toEqual(['frame 1, held for 4 frames', 'frame 5, held for 2 frames']);
  await expect.poll(() => entryText(file, 'stack.xml')).toContain('mobius:cel="5 2"');
  await shell().keyboard.press('Control+z');
  await expect.poll(places).toEqual(['frame 1, held for 2 frames', 'frame 3, held for 2 frames']);
  await shell().keyboard.press('Control+Shift+z');
  await expect.poll(places).toEqual(['frame 1, held for 4 frames', 'frame 5, held for 2 frames']);

  // Picking a drawing goes to it; N makes a new one after it and moves the rest along.
  await cards.first().click();
  await expect.poll(middle).toBe('ink');
  await shell().keyboard.press('n');
  await expect.poll(places).toEqual(['frame 1, held for 4 frames', 'frame 5, held for 2 frames', 'frame 7, held for 2 frames']);
  await expect.poll(middle).toBe('paper');

  // Playing moves the frame; stopping leaves it there. Then it opens again as it was left.
  await timeline.getByRole('button', { name: 'Play' }).click();
  await expect(timeline.getByRole('button', { name: 'Pause' })).toBeVisible();
  const at = () => timeline.getByRole('slider', { name: 'Frame' }).getAttribute('aria-valuenow');
  const was = await at();
  await expect.poll(at).not.toBe(was);
  await timeline.getByRole('button', { name: 'Pause' }).click();
  await expect(shell().locator('.paint-foot')).toContainText('Saved');

  // Export: one animated PNG in Photo's Paint album, each drawing once and held.
  await runTool(shell(), 'Export animation to Photo');
  const exported = path.join(userData, 'workspace', 'photos', 'Paint', 'Bounce.png');
  await expect.poll(() => fs.existsSync(exported)).toBe(true);
  const bytes = fs.readFileSync(exported);
  const actl = bytes.indexOf('acTL', 0, 'latin1');
  expect(actl).toBeGreaterThan(0);
  expect(bytes.readUInt32BE(actl + 4)).toBe(3);
  await expect(shell().locator('.paint-message')).toContainText('Exported 8 frames');

  // Turned off and on again, the drawings are where they were.
  await animate();
  await expect(timeline).toBeHidden();
  await animate();
  await expect.poll(places).toHaveLength(3);
});

/** A drum loop: a kick every half second, the first of four louder, as a one-channel 16-bit WAV. */
function drums(seconds: number, rate = 22_050): Buffer {
  const n = Math.round(seconds * rate), out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const beat = Math.floor((i / rate) * 2), t = i / rate - beat / 2;
    out.writeInt16LE(Math.round((beat % 4 ? 0.5 : 0.9) * 32_000 * Math.exp(-t * 25) * Math.sin(t * 60 * Math.PI * 2)), 44 + i * 2);
  }
  return out;
}

test('a sound under the timeline: its beats on the frames, moved, muted, undone, kept in the picture, and played', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Dance');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  await animate();
  const timeline = shell().getByRole('group', { name: 'Timeline' });
  await shell().evaluate(() => {
    const w = window as unknown as { began: number[] };
    w.began = [];
    const real = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when?: number, from?: number, long?: number) { w.began.push(Math.round((from ?? 0) * 100) / 100); return real.call(this, when, from, long); };
  });
  const began = () => shell().evaluate(() => (window as unknown as { began: number[] }).began);
  const picking = shell().waitForEvent('filechooser');
  await timeline.getByRole('button', { name: 'Sound', exact: true }).click();
  await (await picking).setFiles({ name: 'drum_loop.wav', mimeType: 'audio/wav', buffer: drums(8) });
  const block = timeline.getByRole('button', { name: /^drum loop, from frame/ });
  await expect(block).toHaveAccessibleName('drum loop, from frame 1');
  // 12 frames a second, a beat every half: a line every six frames.
  const beats = () => timeline.locator('.paint-tl-beat').evaluateAll((all) => all.slice(0, 3).map((b) => (parseFloat((b as HTMLElement).style.left) - 168) / 20 + 1));
  await expect.poll(async () => { const [a, b, c] = await beats(); return [b! - a!, c! - b!]; }).toEqual([6, 6]);
  const first = (await beats())[0]!;
  const file = path.join(paintDir(), 'Dance.ora');
  const kept = () => JSON.parse((/mobius:sounds="([^"]*)"/.exec(entryText(file, 'stack.xml'))?.[1] ?? '[]').replaceAll('&quot;', '"')) as { at: number; from: number; muted: boolean }[];
  await expect.poll(kept).toEqual([expect.objectContaining({ id: 'a1', name: 'drum loop', at: 1, from: 0 })]);

  // Dragged three frames on, its beats go with it; undone, it is back; pulled before the start, it begins further in.
  const drag = async (by: number) => { const b = (await block.boundingBox())!; await shell().mouse.move(b.x + 60, b.y + 10); await shell().mouse.down(); await shell().mouse.move(b.x + 60 + by / 2, b.y + 10, { steps: 3 }); await shell().mouse.move(b.x + 60 + by, b.y + 10); await shell().mouse.up(); };
  // Reaching for the button at the foot moved the timeline along; back to its start.
  await timeline.locator('.paint-tl-scroll').evaluate((el) => { el.scrollLeft = 0; });
  await drag(60);
  await expect(block).toHaveAccessibleName('drum loop, from frame 4');
  expect((await beats())[0]).toBe(first + 3);
  await expect.poll(kept).toEqual([expect.objectContaining({ at: 4 })]);
  await shell().keyboard.press('Control+z');
  await expect(block).toHaveAccessibleName('drum loop, from frame 1');
  await drag(-120);
  await expect(block).toHaveAccessibleName('drum loop, from frame 1, 0.5 seconds in');

  // The animation made as long as it, played from the start: it sounds from where it begins. Muted, it does not.
  await block.click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'End the animation with it' }).click();
  await expect(timeline.getByRole('button', { name: /^Frame/ })).toContainText('of 90');
  await timeline.getByRole('slider', { name: 'Frame' }).press('Home');
  await shell().evaluate(() => { (window as unknown as { began: number[] }).began = []; });
  await timeline.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(began).toEqual([0.5]);
  await timeline.getByRole('button', { name: 'Pause', exact: true }).click();
  await timeline.getByRole('button', { name: 'Mute drum loop' }).click();
  await expect.poll(() => kept()[0]?.muted).toBe(true);
  await timeline.getByRole('button', { name: 'Play', exact: true }).click();
  await shell().waitForTimeout(300);
  await timeline.getByRole('button', { name: 'Pause', exact: true }).click();
  expect((await began()).length).toBe(1);

  // Taken away and brought back, it is still in the picture, whole.
  await block.focus();
  await shell().keyboard.press('Delete');
  await expect.poll(kept).toEqual([]);
  await shell().keyboard.press('Control+z');
  await expect.poll(kept).toEqual([expect.objectContaining({ id: 'a1', from: 0.5, muted: true })]);
  expect(entryBytes(file, 'data/sound-a1.wav').equals(drums(8))).toBe(true);
});

test('Mobius draws the ones between two drawings: tried in the timeline, spaced and bent, then kept, undone and there again', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Hop');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  await animate();
  const timeline = shell().getByRole('group', { name: 'Timeline' });
  const cards = timeline.getByRole('listbox', { name: 'Layer 1' }).getByRole('option');
  const places = () => cards.evaluateAll((all) => all.map((c) => (c.getAttribute('aria-label') ?? '').replace(/^.*?, /, '')));
  await expect.poll(places).toEqual(['frame 1, held for 2 frames']);
  await timeline.getByRole('combobox', { name: 'Drawings shown faint before this one' }).click();
  await shell().getByRole('option', { name: '0', exact: true }).click();
  await expect(shell().getByRole('option', { name: '0', exact: true })).toHaveCount(0);
  await timeline.getByRole('combobox', { name: 'Drawings shown faint after this one' }).click();
  await shell().getByRole('option', { name: '0', exact: true }).click();
  const screen = shell().getByRole('img', { name: 'Hop, 400 × 300' });
  const spot = async (x: number, y: number) => { const b = await still(screen); return { x: b.x + b.width / 2 - 200 + x, y: b.y + b.height / 2 - 150 + y }; };
  /** What is drawn at a place in the picture: paper, the line or the fill. */
  const seen = (x: number, y: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const k = c.width / c.clientWidth, d = c.getContext('2d')!.getImageData(Math.round(c.width / 2 + (p.x - 200) * k), Math.round(c.height / 2 + (p.y - 150) * k), 1, 1).data;
    return d[0]! > 240 && d[1]! > 240 ? 'paper' : 'paint';
  }, { x, y });
  /** A box drawn round with the brush, then filled with the bucket. */
  const box = async (x: number, y: number) => {
    await shell().keyboard.press('b');
    const at = await spot(x, y);
    await shell().mouse.move(at.x - 30, at.y - 30);
    await shell().mouse.down();
    for (const [dx, dy] of [[30, -30], [30, 30], [-30, 30], [-30, -30]] as const) await shell().mouse.move(at.x + dx, at.y + dy, { steps: 6 });
    await shell().mouse.up();
    await shell().keyboard.press('f');
    await shell().mouse.click(at.x, at.y);
    await expect.poll(() => seen(x, y)).toBe('paint');
  };
  await box(80, 220);
  // Nothing after it yet: there is nowhere for it to go.
  await shell().keyboard.press('Shift+N');
  await expect(shell().getByText('is the last drawing in its row')).toBeVisible();
  for (let i = 0; i < 8; i++) await shell().keyboard.press('.');
  await expect.poll(() => seen(80, 220)).toBe('paper');
  await box(320, 220);
  await expect.poll(places).toEqual(['frame 1, held for 2 frames', 'frame 9, held for 2 frames']);

  // Three fit between, two frames each. The middle one shows, halfway there.
  await cards.first().click();
  await timeline.getByRole('button', { name: 'In-between drawings' }).click();
  const bar = shell().getByRole('group', { name: 'In-between drawings' });
  await expect(bar.getByRole('combobox', { name: 'How many between' })).toHaveText(/3 between/);
  await expect.poll(places).toEqual([1, 3, 5, 7, 9].map((f) => `frame ${f}, held for 2 frames`));
  await expect(timeline.locator('[data-between]')).toHaveCount(3);
  await expect.poll(() => seen(210, 235)).toBe('paint');
  expect(await seen(80, 235)).toBe('paper');
  // It is not in the file while it is only being tried.
  const file = path.join(paintDir(), 'Hop.ora');
  const inFile = () => [...entryText(file, 'stack.xml').matchAll(/mobius:cel="([^"]+)"/g)].map((m) => m[1]).reverse();
  await expect.poll(inFile).toEqual(['1 2', '9 2']);
  expect(entryText(file, 'stack.xml')).toContain('mobius:marks=');

  // Slow at the start: the middle one is nearer the first. Its dot dragged up bends the path, and it goes there.
  await bar.getByRole('radio', { name: 'Slow at the start' }).click();
  await expect.poll(() => seen(215, 235)).toBe('paper');
  await bar.getByRole('radio', { name: 'Even' }).click();
  await expect.poll(() => seen(215, 235)).toBe('paint');
  const dot = await spot(200, 220);
  await shell().mouse.move(dot.x, dot.y);
  await shell().mouse.down();
  await shell().mouse.move(dot.x, dot.y - 130, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => seen(210, 105)).toBe('paint');
  await expect.poll(() => seen(210, 235)).toBe('paper');
  await bar.getByRole('button', { name: 'Keep' }).click();
  await expect(bar).toHaveCount(0);
  await expect(timeline.locator('[data-between]')).toHaveCount(0);
  await expect.poll(inFile).toEqual(['1 2', '3 2', '5 2', '7 2', '9 2']);
  await shell().keyboard.press('Control+z');
  await expect.poll(inFile).toEqual(['1 2', '9 2']);

  // Tried again, painting on one keeps them: a step for the drawings, and one for the line.
  await shell().keyboard.press('Shift+N');
  await expect.poll(() => seen(210, 235)).toBe('paint');
  await shell().keyboard.press('b');
  const p = await spot(100, 40);
  await shell().mouse.move(p.x, p.y);
  await shell().mouse.down();
  await shell().mouse.move(p.x + 60, p.y, { steps: 6 });
  await shell().mouse.up();
  await expect(bar).toHaveCount(0);
  await expect.poll(inFile).toHaveLength(5);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => seen(130, 40)).toBe('paper');
  await expect.poll(inFile).toHaveLength(5);
  await shell().keyboard.press('Control+z');
  await expect.poll(inFile).toHaveLength(2);

  // Discarded, all is as it was.
  await shell().keyboard.press('Shift+N');
  await expect(cards).toHaveCount(5);
  await shell().keyboard.press('Escape');
  await expect(cards).toHaveCount(2);
});

/** Someone saying five words, near enough: a buzz as loud as speech, at these seconds. */
function voice(rate = 16_000): Buffer {
  const said = [[0.3, 0.7], [0.9, 1.5], [2, 2.35], [2.4, 2.65], [2.75, 3.4]], n = 4 * rate, out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate, at = said.find(([a, b]) => t > a! && t < b!);
    let v = 0;
    if (at) for (let k = 1; k < 9; k++) v += Math.sin(t * 150 * k * Math.PI * 2) / k;
    out.writeInt16LE(at ? Math.round(v * 9_000 * Math.sin((Math.PI * (t - at[0]!)) / (at[1]! - at[0]!)) ** 0.6) : 0, 44 + i * 2);
  }
  return out;
}

test('mouths that follow a voice: each drawn once, placed where the words are said, kept, and changed everywhere at once', async () => {
  await start([], {}, undefined, { transcript: 'Oh hello' });
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Talk');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  await animate();
  const timeline = shell().getByRole('group', { name: 'Timeline' });
  const picking = shell().waitForEvent('filechooser');
  await timeline.getByRole('button', { name: 'Sound', exact: true }).click();
  await (await picking).setFiles({ name: 'fox.wav', mimeType: 'audio/wav', buffer: voice() });
  await timeline.getByRole('button', { name: /^fox, from frame/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Mouths that follow it…' }).click();

  // Two mouths: a closed one at the left of the picture, an open one at the right, so which shows is plain to see.
  const screen = shell().getByRole('img', { name: 'Talk, 400 × 300' });
  const line = async (x: number, y = 150) => {
    const b = await still(screen), at = { x: b.x + b.width / 2 - 200 + x, y: b.y + b.height / 2 - 150 + y };
    await shell().keyboard.press('b');
    await shell().mouse.move(at.x - 30, at.y);
    await shell().mouse.down();
    await shell().mouse.move(at.x + 30, at.y, { steps: 6 });
    await shell().mouse.up();
  };
  const seen = (x: number, y = 150) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const k = c.width / c.clientWidth, d = c.getContext('2d')!.getImageData(Math.round(c.width / 2 + (p.x - 200) * k), Math.round(c.height / 2 + (p.y - 150) * k), 1, 1).data;
    return d[0]! < 120;
  }, { x, y });
  const place = shell().getByRole('button', { name: 'Place the mouths' });
  await expect(place).toBeDisabled();
  await shell().getByRole('button', { name: /^Rest,.*not drawn yet/ }).click();
  await line(80);
  await shell().getByRole('button', { name: /^Ah,.*not drawn yet/ }).click();
  await line(320);
  await expect(shell().locator('.paint-foot')).toContainText('A mouth, not on any frame yet');
  await expect(place).toBeEnabled();

  // The words typed, they are placed: dashed, closed before anyone speaks and open where they do.
  await shell().getByRole('textbox', { name: 'What is said' }).fill('Hey moon wait for me');
  await place.click();
  const bar = shell().getByRole('group', { name: 'Mouths Mobius placed' });
  await expect(bar).toContainText(/Mobius placed \d+ mouths/);
  const cards = timeline.getByRole('listbox', { name: 'Mouth' }).getByRole('option');
  const places = () => cards.evaluateAll((all) => all.map((c) => (c.getAttribute('aria-label') ?? '')));
  const placed = await places();
  expect(placed.length).toBeGreaterThan(4);
  expect(placed[0]).toMatch(/^Rest, frame 1,/);
  expect(placed.filter((p) => p.startsWith('Ah')).length).toBeGreaterThan(2);
  await expect(timeline.locator('.paint-tl-word')).toHaveText(['Hey', 'moon', 'wait', 'for', 'me']);
  const file = path.join(paintDir(), 'Talk.ora');
  const stack = () => entryText(file, 'stack.xml');
  const inFile = () => [...stack().matchAll(/<layer [^>]*mobius:mouth="[^"]*"[^>]*>/g)].map((m) => m[0]);
  await expect.poll(() => inFile().length).toBe(2);
  await bar.getByRole('button', { name: 'Keep' }).click();
  // In the file each mouth is one picture, however many frames it is on, and the words are with the sound.
  await expect.poll(() => inFile().length).toBe(placed.length + 2);
  expect(new Set(inFile().map((l) => /src="([^"]*)"/.exec(l)![1])).size).toBe(2);
  expect(inFile().filter((l) => !l.includes('mobius:cel')).every((l) => l.includes('visibility="hidden"'))).toBe(true);
  expect(stack()).toContain('moon');

  // Drawn on where it shows, it changes wherever it is; made its own, it changes alone.
  const open = cards.filter({ has: shell().locator('canvas') }).and(timeline.getByRole('option', { name: /^Ah,/ }));
  await open.first().click();
  await expect(shell().locator('.paint-foot')).toContainText('a change shows on all of them');
  await line(200, 60);
  await open.nth(1).click();
  await expect.poll(() => seen(200, 60)).toBe(true);
  await open.nth(1).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Make it its own drawing' }).click();
  await line(200, 240);
  await expect.poll(() => seen(200, 240)).toBe(true);
  await open.first().click();
  await expect.poll(() => seen(200, 240)).toBe(false);
  await expect.poll(() => seen(200, 60)).toBe(true);

  // Placed again, the one of its own stays.
  await place.click();
  await expect(cards.and(timeline.getByRole('option', { name: /^Ah here,/ }))).toHaveCount(1);
  await bar.getByRole('button', { name: 'Discard' }).click();

  // With no words, Mobius listens first, having said where the sound goes, and places what it heard.
  await expect(shell().getByText('Listening sends the sound to your chat model’s server')).toBeVisible();
  expect(model!.audio).toHaveLength(0);
  const words = shell().getByRole('textbox', { name: 'What is said' });
  await words.fill('');
  await place.click();
  await expect(bar).toBeVisible({ timeout: 15_000 });
  await expect(words).toHaveValue(/^Oh hello/);
  expect(model!.audio.length).toBeGreaterThan(0);
  await bar.getByRole('button', { name: 'Discard' }).click();

  // Undone, all of it is as before they were placed.
  await timeline.getByRole('slider', { name: 'Frame' }).focus();
  for (let i = 0; i < 4; i++) await shell().keyboard.press('Control+z');
  await expect(cards).toHaveCount(0);
});

test('the Pixel brush paints whole, solid pixels; the pixel grid shows close up', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Sprite');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('32');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('24');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const file = path.join(paintDir(), 'Sprite.ora');
  await expect.poll(() => fs.existsSync(file)).toBe(true);
  await shell().getByRole('button', { name: /^Brush: / }).click();
  await shell().getByRole('radio', { name: /Pixel/ }).click();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('button', { name: 'Brush: Pixel' })).toBeVisible();
  // A diagonal stroke, at the zoom the picture fits at: a small picture grows by whole steps (past 8× here, so the
  // grid shows).
  await expect(shell().locator('.paint-zoom')).toHaveText(/^(8|12|16|24|32)00%$/);
  const screen = shell().getByRole('img', { name: 'Sprite, 32 × 24' });
  const box = await still(screen);
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await shell().mouse.move(c.x - 150, c.y - 100);
  await shell().mouse.down();
  for (let i = 1; i <= 20; i++) await shell().mouse.move(c.x - 150 + i * 15, c.y - 100 + i * 10);
  await shell().mouse.up();
  await expect(shell().locator('.paint-foot')).toContainText('Saved');
  const saved = async () => {
    const buf = fs.readFileSync(file);
    for (let at = buf.indexOf('PK\x01\x02', 0, 'latin1'); at >= 0; at = buf.indexOf('PK\x01\x02', at + 4, 'latin1')) {
      const len = buf.readUInt16LE(at + 28);
      if (buf.subarray(at + 46, at + 46 + len).toString('utf8') !== 'data/layer0.png') continue;
      const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), local = buf.readUInt32LE(at + 42);
      const begin = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(begin, begin + size);
      return (method === 8 ? zlib.inflateRawSync(data) : data).toString('base64');
    }
    return '';
  };
  // Every pixel of Layer 1 is either painted fully or not at all: no soft edge.
  const alphas = await shell().evaluate(async (b64: string) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d')!; g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    const seen: Record<number, number> = {};
    for (let i = 3; i < d.length; i += 4) seen[d[i]!] = (seen[d[i]!] ?? 0) + 1;
    return seen;
  }, await saved());
  expect(Object.keys(alphas).sort()).toEqual(['0', '255']);
  expect(alphas[255]).toBeGreaterThan(10);
  if (desk) { await barTools(shell()).getByRole('button', { name: 'Image', exact: true }).click(); await expect(shell().getByRole('menuitemcheckbox', { name: 'Pixel grid' })).toBeChecked(); return; }
  await part('Image');
  await expect(barTools(shell()).getByRole('button', { name: 'Pixel grid' })).toHaveAttribute('aria-pressed', 'true');
});

test('with the Desk off, Draw, Select, Adjust and Image each bring their own tools: a selection, a filter, the grid', async () => {
  await start([], {}, undefined, {}, false);
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Tabs');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const bar = barTools(shell());
  await expect(shell().getByRole('radiogroup', { name: 'Edit' }).getByRole('radio')).toHaveText(['Draw', 'Select', 'Adjust', 'Image']);
  await expect(bar.getByRole('button', { name: 'Brush', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // Select takes up the selection tool; Clear waits for a selection, and Select all makes one.
  await part('Select');
  await expect(bar.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(bar.getByRole('button', { name: 'Clear selection' })).toBeDisabled();
  await runTool(shell(), 'Select all');
  await expect(bar.getByRole('button', { name: 'Clear selection' })).toBeEnabled();
  await runTool(shell(), 'Deselect');
  // Adjust: Blur… opens the filter's bar.
  await part('Adjust');
  await runTool(shell(), 'Blur…');
  await expect(shell().getByRole('toolbar', { name: 'Blur' })).toBeVisible();
  await shell().getByRole('toolbar', { name: 'Blur' }).getByRole('button', { name: 'Cancel' }).click();
  // Image: Pixel grid is a switch, on to begin with.
  await part('Image');
  const grid = bar.getByRole('button', { name: 'Pixel grid' });
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  await grid.click();
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
  // A key for a brush goes back to Draw, where it is.
  await shell().keyboard.press('e');
  await expect(bar.getByRole('button', { name: 'Eraser' })).toHaveAttribute('aria-pressed', 'true');
});

test('QuickShape straightens a held stroke; the canvas turns on screen; the paint bucket fills inside lines', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Shapes');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const screen = shell().getByRole('img', { name: 'Shapes, 400 × 300' });
  await expect(screen).toBeVisible();
  const box = await still(screen);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const white = (dx: number, dy: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number; cx: number; cy: number }) => {
    // The canvas's own pixels, from its middle, so this reads the same whether or not it is turned on screen.
    const s = c.width / c.offsetWidth;
    const [red, g] = c.getContext('2d')!.getImageData(Math.round((c.offsetWidth / 2 + p.x) * s), Math.round((c.offsetHeight / 2 + p.y) * s), 1, 1).data;
    return red! > 240 && g! > 240;
  }, { x: dx, y: dy, cx, cy });
  const drag = async (points: [number, number][], holdMs = 0) => {
    await shell().mouse.move(cx + points[0]![0], cy + points[0]![1]);
    await shell().mouse.down();
    for (const [x, y] of points.slice(1)) await shell().mouse.move(cx + x, cy + y);
    if (holdMs) await shell().waitForTimeout(holdMs);
    await shell().mouse.up();
  };
  const bump = (y: number): [number, number][] => Array.from({ length: 13 }, (_, i) => [-120 + i * 20, y - Math.sin((i / 12) * Math.PI) * 40] as [number, number]);
  const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `paint-${name}.png`) }); };

  // A curved stroke lifted at once stays curved; held still at its end, it becomes a straight line.
  await drag(bump(-60));
  await expect.poll(() => white(0, -100)).toBe(false);
  await drag(bump(110), 900);
  await expect.poll(() => white(0, 110)).toBe(false);
  expect(await white(0, 70)).toBe(true);
  await shot('quickshape');
  await shell().keyboard.press('Control+z');
  await shell().keyboard.press('Control+z');

  // Turned a quarter (6 six times), a stroke across the screen lands down the picture; 5 straightens it.
  for (let i = 0; i < 6; i++) await shell().keyboard.press('6');
  await expect(shell().getByRole('button', { name: 'Canvas turned 90°: straighten' })).toBeVisible();
  await shell().waitForTimeout(300);
  await drag([[-70, 0], [-55, 0], [-40, 0], [-25, 0]]);
  await expect.poll(() => white(0, 50)).toBe(false);
  await shot('turned');
  expect(await white(-50, 0)).toBe(true);
  await shell().keyboard.press('5');
  await expect(shell().getByRole('button', { name: /Canvas turned/ })).toHaveCount(0);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => white(0, 50)).toBe(true);

  // The paint bucket (F) fills inside a drawn square, not outside it, as one step to undo.
  const side = (a: [number, number], b: [number, number]): [number, number][] => Array.from({ length: 9 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8] as [number, number]);
  await drag(side([-50, -50], [50, -50]));
  await drag(side([50, -50], [50, 50]));
  await drag(side([50, 50], [-50, 50]));
  await drag(side([-50, 50], [-50, -50]));
  await shell().keyboard.press('f');
  await expect(shell().getByRole('checkbox', { name: 'All layers' })).toBeVisible();
  await shell().mouse.click(cx, cy);
  await expect.poll(() => white(0, 0)).toBe(false);
  expect(await white(20, 30)).toBe(false);
  expect(await white(90, 0)).toBe(true);
  await shot('bucket');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => white(0, 0)).toBe(true);
  expect(await white(-50, 0)).toBe(false);
});

test('layer groups fold, hide and are kept as OpenRaster groups; the bucket fills from the reference layer', async () => {
  await start();
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Inks');
  await sheet.getByRole('textbox', { name: 'Width' }).fill('400');
  await sheet.getByRole('textbox', { name: 'Height' }).fill('300');
  await sheet.getByRole('button', { name: 'Create' }).click();
  const screen = shell().getByRole('img', { name: 'Inks, 400 × 300' });
  await expect(screen).toBeVisible();
  const box = await still(screen);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const white = (dx: number, dy: number) => screen.evaluate((c: HTMLCanvasElement, p: { x: number; y: number }) => {
    const s = c.width / c.offsetWidth;
    const [red, g] = c.getContext('2d')!.getImageData(Math.round((c.offsetWidth / 2 + p.x) * s), Math.round((c.offsetHeight / 2 + p.y) * s), 1, 1).data;
    return red! > 240 && g! > 240;
  }, { x: dx, y: dy });
  const drag = async (points: [number, number][]) => {
    await shell().mouse.move(cx + points[0]![0], cy + points[0]![1]);
    await shell().mouse.down();
    for (const [x, y] of points.slice(1)) await shell().mouse.move(cx + x, cy + y);
    await shell().mouse.up();
  };
  const side = (a: [number, number], b: [number, number]): [number, number][] => Array.from({ length: 9 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8] as [number, number]);
  const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `paint-${name}.png`) }); } };
  const list = shell().getByRole('listbox', { name: 'Layers' });
  const row = (name: string) => list.getByRole('option').filter({ has: shell().getByText(name, { exact: true }) });
  const file = path.join(paintDir(), 'Inks.ora');

  // Lines on Layer 1, then a layer above it to colour on.
  await drag(side([-50, -50], [50, -50]));
  await drag(side([50, -50], [50, 50]));
  await drag(side([50, 50], [-50, 50]));
  await drag(side([-50, 50], [-50, -50]));
  await shell().getByRole('button', { name: 'New layer' }).click();
  await expect(row('Layer 2')).toHaveAttribute('aria-selected', 'true');

  // Layer 1 becomes the reference layer, and is hidden: the bucket still keeps inside its lines.
  await row('Layer 1').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Use as reference layer' }).click();
  await expect(row('Layer 1')).toContainText('Reference');
  await shell().getByRole('button', { name: 'Hide Layer 1' }).click();
  await row('Layer 2').click();
  await shell().keyboard.press('f');
  await expect(shell().getByText('Reads Layer 1')).toBeVisible();
  await expect(shell().getByRole('checkbox', { name: 'All layers' })).toHaveCount(0);
  await shell().mouse.click(cx, cy);
  await expect.poll(() => white(0, 0)).toBe(false);
  expect(await white(90, 0)).toBe(true);

  // Ctrl+G puts Layer 2 in a group; Layer 1 steps up into it from below.
  await shell().keyboard.press('Control+g');
  const group = list.getByRole('option', { name: 'Group Group 1' });
  await expect(group).toBeVisible();
  await row('Layer 1').click();
  await shell().getByRole('button', { name: 'Layer actions' }).click();
  await shell().getByRole('menuitem', { name: 'Move up' }).click();
  await expect(row('Layer 1')).toHaveAttribute('data-in-group', 'true');
  // Dragged out below everything, and back in under Layer 2.
  await row('Layer 1').dragTo(row('Paper'), { targetPosition: { x: 80, y: 38 } });
  await expect(list.getByRole('option')).toHaveText([/Group 1/, /Layer 2/, /Paper/, /Layer 1/]);
  await row('Layer 1').dragTo(row('Layer 2'), { targetPosition: { x: 80, y: 38 } });
  await expect(list.getByRole('option')).toHaveText([/Group 1/, /Layer 2/, /Layer 1/, /Paper/]);
  await expect(row('Layer 1')).toHaveAttribute('data-in-group', 'true');
  await shot('groups');
  // Kept as an OpenRaster group with both layers in it.
  await expect.poll(() => entryText(file, 'stack.xml'), { timeout: 10_000 }).toMatch(/<stack name="Group 1"[^>]*>\s*<layer name="Layer 2"[^>]*\/>\s*<layer name="Layer 1"[^>]*mobius:reference="true"[^>]*\/>\s*<\/stack>/);

  // Hiding the group hides the fill; folding it hides its rows.
  await shell().getByRole('button', { name: 'Hide group Group 1' }).click();
  await expect.poll(() => white(0, 0)).toBe(true);
  await shell().getByRole('button', { name: 'Fold group 1' }).click();
  await expect(row('Layer 2')).toHaveCount(0);
  await expect.poll(() => entryText(file, 'stack.xml'), { timeout: 10_000 }).toContain('visibility="hidden" isolation="auto" mobius:closed="true"');
  // Undo unfolds and shows it again.
  await shell().keyboard.press('Control+z');
  await expect(row('Layer 2')).toBeVisible();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => white(0, 0)).toBe(false);
  // Picked, the group moves whole and takes an opacity; Ungroup lets its layers go.
  await group.click();
  await layerSettings();
  await expect(shell().getByRole('group', { name: 'Group', exact: true }).getByRole('slider', { name: 'Group opacity' })).toBeVisible();
  await shell().getByRole('button', { name: 'Ungroup' }).click();
  await expect(group).toHaveCount(0);
  await expect(row('Layer 1')).not.toHaveAttribute('data-in-group', 'true');
});

/** A new picture `width` × `height`, and its place on screen. */
async function fresh(name: string, width: number, height: number) {
  await shell().getByRole('button', { name: 'New picture' }).first().click();
  const sheet = shell().getByRole('dialog', { name: 'New picture' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill(name);
  await sheet.getByRole('textbox', { name: 'Width' }).fill(String(width));
  await sheet.getByRole('textbox', { name: 'Height' }).fill(String(height));
  await sheet.getByRole('button', { name: 'Create' }).click();
  await expect(sheet).toHaveCount(0);
  const screen = shell().getByRole('img', { name: `${name}, ${width} × ${height}` });
  const box = await still(screen), x = box.x + box.width / 2, y = box.y + box.height / 2;
  /** How many different colors stand in a square round the middle, `off` pixels to the right. */
  const colors = (off = 0) => screen.evaluate((c: HTMLCanvasElement, at: { x: number; y: number }) => {
    const r = c.getBoundingClientRect(), s = c.width / r.width;
    const d = c.getContext('2d')!.getImageData(Math.round((at.x - r.left) * s) - 15, Math.round((at.y - r.top) * s) - 15, 30, 30).data, seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4) seen.add((d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!);
    return seen.size;
  }, { x: x + off, y });
  return { x, y, colors };
}

test('oil, watercolor and charcoal are brushes of their own: set in their own words, painted with, undone', async () => {
  await start();
  const { x, y, colors } = await fresh('Media', 500, 320);
  const stroke = async () => { await shell().mouse.move(x - 120, y); await shell().mouse.down(); for (let i = 1; i <= 24; i++) await shell().mouse.move(x - 120 + i * 10, y + Math.sin(i / 4) * 6); await shell().mouse.up(); };
  const pick = async (from: string, to: string, has: string[], hasNot: string) => {
    await shell().getByRole('button', { name: `Brush: ${from}` }).click();
    await shell().getByRole('radio', { name: to }).click();
    for (const name of has) await expect(shell().getByRole('slider', { name })).toBeVisible();
    await expect(shell().getByRole('slider', { name: hasNot })).toHaveCount(0);
    await shell().keyboard.press('Escape');
    await expect(shell().getByRole('button', { name: `Brush: ${to}` })).toBeVisible();
  };
  await expect.poll(() => colors()).toBe(1);
  await pick('Round', 'Oil', ['Bristles', 'Mixing', 'Thickness', 'Canvas'], 'Hardness');
  await stroke();
  // Streaks and light on the paint: many colors from the one in hand.
  await expect.poll(() => colors()).toBeGreaterThan(80);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => colors()).toBe(1);
  await pick('Oil', 'Watercolor', ['Spread', 'Paper'], 'Bristles');
  await stroke();
  await expect.poll(() => colors()).toBeGreaterThan(20);
  await shell().keyboard.press('Control+z');
  await pick('Watercolor', 'Charcoal', ['Paper'], 'Spread');
  await stroke();
  await expect.poll(() => colors()).toBeGreaterThan(20);
  // Back to a plain brush: nothing of the charcoal stays with it.
  await shell().keyboard.press('Control+z');
  await pick('Charcoal', 'Ink pen', ['Hardness', 'Grain'], 'Paper');
  await stroke();
  await shell().mouse.move(x, y + 100);
  await expect.poll(() => colors()).toBeGreaterThan(1);
});

test('a picture is turned into a painting as you watch, kept as a layer over it, or stopped on the way', async () => {
  await start();
  const { x, y, colors } = await fresh('Repaint', 600, 400);
  await shell().mouse.move(x - 150, y);
  await shell().mouse.down();
  for (let i = 1; i <= 15; i++) await shell().mouse.move(x - 150 + i * 20, y);
  await shell().mouse.up();
  const layers = shell().getByRole('listbox', { name: 'Layers' });
  const ask = async () => {
    if (desk) await barTools(shell()).getByRole('button', { name: 'Adjust', exact: true }).click();
    else { await part('Adjust'); await shell().getByRole('button', { name: 'Filters' }).click(); }
    await shell().getByRole('menuitem', { name: 'Turn into a painting…' }).click();
    return shell().getByRole('toolbar', { name: 'Turn into a painting' });
  };
  // Cancel leaves the picture as it was.
  let bar = await ask();
  await bar.getByRole('radio', { name: 'Pastel' }).click();
  await bar.getByRole('button', { name: 'Cancel' }).click();
  await expect(bar).toHaveCount(0);
  await expect(layers.getByRole('option')).toHaveText([/Layer 1/, /Paper/]);
  bar = await ask();
  await expect(bar.getByRole('radio', { name: 'Oil' })).toHaveAttribute('aria-checked', 'true');
  await bar.getByRole('button', { name: 'Paint', exact: true }).click();
  await expect(bar.getByRole('progressbar', { name: 'Painting' })).toBeVisible();
  await expect(layers.getByRole('option')).toHaveText([/Painting/, /Layer 1/, /Paper/], { timeout: 60_000 });
  await expect(bar).toHaveCount(0);
  await shell().mouse.move(x, y + 250);
  await expect.poll(() => colors()).toBeGreaterThan(80);
  // One step to undo.
  await shell().keyboard.press('Control+z');
  await expect(layers.getByRole('option')).toHaveText([/Layer 1/, /Paper/]);
});

/** A harbor at sunset, in three layers, as a PSD. */
function harbor(width = 1600, height = 1000): Buffer {
  const layer = (name: string, color: (x: number, y: number) => readonly [number, number, number, number]) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) { const c = color(x / width, y / height); data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = c[3]; }
    return { name, left: 0, top: 0, right: width, bottom: height, imageData: { width, height, data } };
  };
  const none = [0, 0, 0, 0] as const, wave = (x: number, y: number) => Math.sin(x * 40 + Math.sin(y * 90) * 3) * Math.sin(y * 130 + x * 7);
  const sky = layer('Sky', (x, y) => { const sun = Math.hypot((x - 0.66) * 1.6, y - 0.38) < 0.1; const t = Math.min(1, y / 0.62), w = wave(x, y * 0.6) * 9; return sun ? [255, 238, 200, 255] : [238 - t * 12 + w, 200 - t * 80 + w, 140 - t * 30 + w, 255]; });
  const water = layer('Water', (x, y) => { const far = 0.6 + Math.sin(x * 9) * 0.02; if (y < far) return none; if (y < 0.66) return [92, 68, 118, 255]; const w = wave(x, y); return w > 0.72 && Math.abs(x - 0.66) < 0.2 ? [250, 208, 150, 255] : [76 + w * 14, 92 + w * 12, 140 + w * 10, 255]; });
  const boats = layer('Boats', (x, y) => { for (const [at, k] of [[0.3, 1], [0.52, 0.45]] as const) { const u = (x - at) / k, v = (y - 0.78) / k; if (v > -0.02 && v < 0.05 && Math.abs(u) < 0.1 - v) return [38, 32, 62, 255]; if (v > -0.42 && v <= -0.02 && u > 0.004 && u < (v + 0.42) * 0.22) return [246, 226, 190, 255]; if (v > -0.42 && v <= -0.02 && u < -0.004 && u > -(v + 0.3) * 0.16) return [226, 196, 150, 255]; if (v > -0.45 && v <= -0.02 && Math.abs(u) <= 0.004) return [38, 32, 62, 255]; } return none; });
  const base = new Uint8ClampedArray(width * height * 4).fill(255);
  return writePsdBuffer({ width, height, imageData: { width, height, data: base }, children: [sky, water, boats] } as never, { generateThumbnail: false });
}

test('the picture runs to the window’s edge, with the tools and the brush over it at the left and the layers as a small card', async () => {
  test.setTimeout(120_000);
  test.skip(!!process.env.PAINT_DESK_OFF, 'only with the Desk on');
  await start();
  const psd = path.join(userData, 'Harbor study.psd');
  fs.writeFileSync(psd, harbor());
  await shell().locator('input[type=file][aria-label="Open PSD or image"]').setInputFiles(psd);
  const screen = shell().getByRole('img', { name: 'Harbor study, 1600 × 1000' });
  await expect(screen).toBeVisible();
  const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}.png`) }); } };
  await shot('with-mobius');
  await shell().locator('.one-bar').getByRole('button', { name: /Mobius/ }).last().click();
  expect(await still(screen)).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
  const held = shell().getByRole('toolbar', { name: 'Paint tools' }), now = shell().getByRole('toolbar', { name: 'Tool settings' });
  await expect(held.getByRole('button')).toHaveCount(8);
  await expect(now).toBeHidden();
  const card = shell().getByRole('complementary', { name: 'Layers' });
  await expect(shell().locator('[data-to-edge][data-under="dark"]').first()).toBeAttached();
  const inside = async (l: Locator) => { const b = (await l.boundingBox())!, v = shell().viewportSize() ?? await shell().evaluate(() => ({ width: innerWidth, height: innerHeight })); return b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width && b.y + b.height <= v.height; };
  const apart = async (a: Locator, b: Locator) => { const p = (await a.boundingBox())!, q = (await b.boundingBox())!; return p.x + p.width <= q.x || q.x + q.width <= p.x || p.y + p.height <= q.y || q.y + q.height <= p.y; };
  await shot('light');
  await held.getByRole('button', { name: /^Brush/ }).click();
  await expect(shell().getByRole('radio', { name: 'Watercolor' })).toBeVisible();
  await shot('brushes');
  await shell().keyboard.press('Escape');
  await held.getByRole('button', { name: 'Select', exact: true }).click();
  await shell().mouse.move(500, 300); await shell().mouse.down(); await shell().mouse.move(800, 600, { steps: 5 }); await shell().mouse.up();
  await expect(now.getByRole('button', { name: 'Clear selection' })).toBeEnabled();
  expect(await apart(now, card)).toBe(true);
  await shot('select');
  await shell().keyboard.press('Control+d');
  await held.getByRole('button', { name: 'Text', exact: true }).click();
  await shot('text');
  await held.getByRole('button', { name: 'Brush: Round' }).click();
  await shell().keyboard.press('Control+0');
  // The whole of it, clear of the tools; nothing is dark behind the bar then.
  await expect(shell().locator('[data-under="dark"]')).toHaveCount(0);
  await shot('whole');
  await runTool(shell(), 'Fill the window');
  await expect(shell().locator('[data-to-edge][data-under="dark"]').first()).toBeAttached();
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('dark');
  await shell().getByRole('button', { name: 'Layer settings' }).click();
  await expect(card.getByRole('slider', { name: 'Opacity' })).toBeVisible();
  await shot('dark-settings');
  await shell().getByRole('button', { name: 'Keep open at the side' }).click();
  await expect(card).toHaveCount(0);
  await expect(shell().getByRole('listbox', { name: 'Layers' })).toBeVisible();
  await shot('dark-side');
  await shell().emulateMedia({ colorScheme: 'light' });
  await shot('side');
  await shell().getByRole('button', { name: 'Back to a small card' }).first().click();
  await expect(card).toBeVisible();
  await shell().locator('.one-bar').getByRole('button', { name: 'Image', exact: true }).click();
  await shot('image-menu');
  await shell().getByRole('menuitemcheckbox', { name: 'Animation' }).click();
  await shot('animation');
  await shell().keyboard.press('Control+z');
  for (const [w, h] of [[1000, 700], [720, 640]] as const) {
    await resizeWindow(mobius!.app, w, h);
    await still(screen);
    // Small, the tools lie along the foot; everything is still there, and nothing lies over anything else.
    const stroke = shell().getByRole('toolbar', { name: 'Brush', exact: true });
    await expect.poll(async () => { const b = (await held.boundingBox())!; return b.width > b.height; }).toBe(true);
    for (const l of [held, stroke, card]) expect(await inside(l)).toBe(true);
    for (const [a, b] of [[held, stroke], [held, card], [stroke, card]] as const) expect(await apart(a, b)).toBe(true);
    await shot(`small-${w}`);
  }
});

for (const withDesk of [true, false]) test(`with the Desk ${withDesk ? 'on' : 'off'}, nothing of the picture’s lies under the open thread or the layers in a smaller window`, async () => {
  await start([], {}, undefined, {}, withDesk).then(() => fresh('Room', 1600, 1000));
  const thread = shell().locator('.dock.right:not([hidden])'), column = shell().locator('.ui-dock[data-dock="right"]');
  const turn = async (open: boolean) => {
    if ((await thread.count() > 0) === open) return;
    await shell().locator('.one-bar').getByRole('button', { name: /Mobius/ }).last().click();
    // With nothing said yet, the button asks for a question first; the thread is one row down.
    const side = shell().getByText('Open the side panel');
    if (open && await side.waitFor({ timeout: 1000 }).then(() => true, () => false)) await side.click();
    await expect(thread).toHaveCount(open ? 1 : 0);
  };
  /** What stands over the picture and can't be pressed where it is, by name. (The zoom that has faded away is not there.) */
  const under = () => shell().evaluate(() => [...document.querySelectorAll<HTMLElement>('.paint-hold button, .paint-stroke button, .paint-layer-tools button, .paint-over .paint-zoom, .paint-zoom-now[data-shown] .paint-zoom')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).map((e) => e.getAttribute('aria-label')));
  for (const [width, open] of [[1304, false], [1304, true], [1087, false], ...(withDesk ? [[1087, true], [787, false], [787, true]] as const : [])] as const) {
    await resizeWindow(mobius!.app, width, 700);
    await turn(open);
    await expect.poll(under, { message: `${width} px, thread ${open ? 'open' : 'closed'}` }).toEqual([]);
  }
  if (!withDesk) return;
  // The layers in their column take their room from the picture too.
  await shell().getByRole('button', { name: 'Keep open at the side' }).click();
  for (const [width, open] of [[787, false], [1087, false], [1087, true]] as const) {
    await resizeWindow(mobius!.app, width, 700);
    await turn(open);
    await expect(column).toBeVisible();
    await expect.poll(under, { message: `${width} px, layers in their column, thread ${open ? 'open' : 'closed'}` }).toEqual([]);
  }
});
