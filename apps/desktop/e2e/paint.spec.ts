import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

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
const paintDir = () => path.join(userData, 'workspace', 'paint');
/** The files inside an OpenRaster zip, read from its central directory. */
const entries = (file: string) => [...fs.readFileSync(file).toString('latin1').matchAll(/PK\x01\x02[\s\S]{42}/g)].map((m) => {
  const buf = fs.readFileSync(file);
  const at = m.index!;
  const len = buf.readUInt16LE(at + 28);
  return buf.subarray(at + 46, at + 46 + len).toString('utf8');
});

async function start(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Paint');
  await shell().keyboard.press('Enter');
}

test('a new picture is painted on in layers, kept as OpenRaster, undone and exported to Photo', async () => {
  await start();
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
  await shell().getByRole('button', { name: 'Colour', exact: true }).click();
  const hex = shell().getByRole('textbox', { name: 'Hex' });
  await hex.fill('#e01010');
  await hex.press('Enter');
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('textbox', { name: 'Hex' })).toBeHidden();
  const screen = shell().getByRole('img', { name: 'Boats, 400 × 300' });
  const box = (await screen.boundingBox())!;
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
  await shell().getByRole('button', { name: 'Colour', exact: true }).click();
  await expect(shell().getByRole('group', { name: 'Recent colours' }).getByRole('button', { name: '#e01010' })).toBeVisible();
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
  await shell().getByRole('menuitem', { name: 'Paint' }).click();
  await shell().getByRole('menuitem', { name: 'Export as PNG to Photo' }).click();
  const exported = path.join(userData, 'workspace', 'photos', 'Paint', 'Boats.png');
  await expect.poll(() => fs.existsSync(exported)).toBe(true);
  expect(fs.readFileSync(exported).subarray(1, 4).toString()).toBe('PNG');
});
