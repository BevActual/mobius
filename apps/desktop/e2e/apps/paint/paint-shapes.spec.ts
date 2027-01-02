import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData, deskFrom } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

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

/** Where the picture is at 100%: a small one opens larger. */
const actual = async (screen: Locator) => {
  await still(screen);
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
async function start(): Promise<void> {
  model = await startModel([]);
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Paint');
  await shell().keyboard.press('Enter');
}

/** A page of a report as a screenshot has it: white, with grey lines for words. */
function report(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(800, 0); head.writeUInt32BE(500, 4); head[8] = 8; // Eight bits of grey a pixel.
  const rows = Buffer.alloc(801 * 500, 255);
  for (let y = 0; y < 500; y++) {
    rows[y * 801] = 0;
    if (y >= 270 && y < 380 && y % 22 < 8) rows.fill(90, y * 801 + 221, y * 801 + 421);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

test('a box and an arrow mark up a screenshot, on a layer of their own', async () => {
  await start();
  await shell().locator('input[type=file][aria-label="Open PSD or image"]').setInputFiles({ name: 'Report.png', mimeType: 'image/png', buffer: report() });
  const screen = shell().getByRole('img', { name: 'Report, 800 × 500' });
  const o = await actual(screen);
  const red = (x: number, y: number) => screen.evaluate((c: HTMLCanvasElement, p) => { const r = c.getBoundingClientRect(), s = c.width / r.width, d = c.getContext('2d')!.getImageData(Math.round((p.x - r.left) * s), Math.round((p.y - r.top) * s), 1, 1).data; return d[0]! > 200 && d[1]! < 120; }, { x: o.x + x, y: o.y + y });
  const drag = async (...p: [number, number][]) => { await shell().mouse.move(o.x + p[0]![0], o.y + p[0]![1]); await shell().mouse.down(); for (const [x, y] of p.slice(1)) await shell().mouse.move(o.x + x, o.y + y, { steps: 6 }); };
  await shell().getByRole('button', { name: 'Color', exact: true }).click();
  await shell().getByRole('textbox', { name: 'Hex' }).fill('#e5484d'); await shell().getByRole('textbox', { name: 'Hex' }).press('Enter'); await shell().keyboard.press('Escape');
  await shell().getByRole('toolbar', { name: 'Paint tools' }).getByRole('button', { name: 'Shape', exact: true }).click();
  const now = shell().getByRole('toolbar', { name: 'Tool settings' }), layers = shell().getByRole('listbox', { name: 'Layers' }).getByRole('option');
  await now.getByText('Arrow', { exact: true }).click();
  await drag([600, 100], [450, 250]); await shell().mouse.up();
  await expect.poll(() => red(525, 175)).toBe(true);
  await expect(layers).toHaveCount(2);
  await now.getByText('Box', { exact: true }).click();
  await drag([200, 250], [440, 400]); await shell().mouse.up();
  await expect.poll(() => red(200, 320)).toBe(true);
  expect(await red(320, 320)).toBe(false);
  // The second joined the first.
  await expect(layers).toHaveCount(2);
  if (process.env.MOBIUS_SCREENS) { await shell().mouse.move(o.x + 700, o.y + 450); await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'shapes.png') }); }
  await shell().keyboard.press('Control+z');
  await expect.poll(() => red(200, 320)).toBe(false);
  expect(await red(525, 175)).toBe(true);
  await shell().keyboard.press('Control+z');
  await expect(layers).toHaveCount(1);
  // With the brush, four corners held at the end are a box too.
  await shell().getByRole('toolbar', { name: 'Paint tools' }).getByRole('button', { name: /^Brush: / }).click();
  await drag([200, 250], [440, 253], [437, 400], [203, 397], [200, 256]); await shell().waitForTimeout(900); await shell().mouse.up();
  await expect.poll(() => red(435, 396)).toBe(true);
});
