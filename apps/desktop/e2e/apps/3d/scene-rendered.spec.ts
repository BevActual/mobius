import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barTools, launch, removeTestData, startFixture, type Fixture, type Launched } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';
import { KEPT_OPEN } from './kept-open';

/** The Rendered look: a red ball beside a white wall, a glass one, and a soft box over them. */
type Obj = { id: string; material?: { colour: string; metal: number; rough: number; glass?: number; coat?: number }; light?: { type: string; size?: number }; camera?: { lens: number; fstop?: number; shutter?: number; focus?: number; exposure?: number } };
type Scene = { world: { sky?: string }; objects: Obj[] };
let fixture: Fixture, mobius: Launched | undefined, model: ModelFixture | undefined, userData: string;
const folder = () => path.join(userData, 'workspace', 'scene', 'Studio'), file = () => path.join(folder(), 'Still life.json');
const solid = (id: string, kind: string, at: number[], scale: number[], material: object) => ({ id, name: id, kind, at, turn: [0, 0, 0], scale, smooth: kind === 'sphere', material: { metal: 0, rough: 0.5, ...material } });
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-rendered-'));
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify({
    version: 1, world: { colour: '#30343c', strength: 0.6 }, camera: 'camera',
    objects: [
      solid('Floor', 'plane', [0, 0, 0], [6, 6, 1], { colour: '#d8d8d8' }), solid('Ball', 'sphere', [-1.2, 0, 1], [1, 1, 1], { colour: '#d01818' }), solid('Pearl', 'sphere', [1.4, 0, 1], [1, 1, 1], { colour: '#f4f4f4' }),
      { id: 'box', name: 'box', kind: 'light', at: [0, -1, 5], turn: [0, 0, 0], scale: [1, 1, 1], light: { type: 'area', power: 260, colour: '#ffffff', size: 2 } },
      { id: 'camera', name: 'camera', kind: 'camera', at: [0, -8, 2.2], turn: [80, 0, 0], scale: [1, 1, 1], camera: { lens: 40 } },
    ],
  }));
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, stored: KEPT_OPEN, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('3D');
  await shell().keyboard.press('Enter');
  await expect(view().getByRole('application', { name: '3D view' })).toBeVisible();
});
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await model?.close(); model = undefined; await fixture.close(); removeTestData(userData); });
const shell = () => mobius!.shell;
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Scene;
const view = (): Locator => shell().getByRole('region', { name: '3D: Still life' });
const stage = (): Locator => view().locator('.scene-stage');
const inspector = (): Locator => shell().locator('.scene-inspector');
const part = (name: 'Look' | 'Render') => shell().getByRole('radiogroup', { name: 'Work on' }).getByRole('radio', { name, exact: true }).click();
const tool = (name: string) => barTools(shell()).or(shell().locator('.scene-tools')).getByRole('button', { name, exact: true }).first();
/** The rendered picture's color round a place, as parts of its width and height. */
const colour = (x: number, y: number) => view().locator('.scene-rendered').evaluate((el, [x, y]) => {
  const from = el as HTMLCanvasElement, c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = 1; g.drawImage(from, from.width * x! - 4, from.height * y! - 4, 8, 8, 0, 0, 1, 1);
  return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
}, [x, y]);
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) }); };
async function open() {
  await part('Look');
  await tool('Rendered').click();
  await expect(stage()).toHaveAttribute('data-rendered', 'true', { timeout: 60_000 });
}

test('Rendered draws the light itself: red on the white ball beside the red one, and what is changed shows at once in Lit until its picture is there', async () => {
  test.setTimeout(240_000);
  await open();
  await view().getByRole('button', { name: 'Camera', exact: true }).click();
  await expect(view().locator('.scene-status')).toContainText('Through camera');
  // The full picture has begun: it says how far it is.
  await expect(view().getByRole('progressbar', { name: 'Refining the picture' })).toBeVisible({ timeout: 90_000 });
  await shot('rendered.png');
  const ball = await colour(0.36, 0.47), sky = await colour(0.5, 0.06);
  expect(ball[0]).toBeGreaterThan(ball[1]! * 1.8);
  expect(sky[2]).toBeGreaterThan(sky[0]!);
  // Shift+Z leaves it, as it began.
  await stage().focus();
  await shell().keyboard.press('Shift+Z');
  await expect(view().locator('.scene-rendered')).toHaveCount(0);
  await expect(stage()).toHaveAttribute('data-look', 'solid');
});

test('glass, coats, soft boxes, a sky, blur and exposure are set in the Inspector and kept in the file', async () => {
  const row = (name: string) => shell().getByRole('navigation', { name: 'In this scene' }).getByRole('button', { name: new RegExp(`^${name}, `) });
  await inspector().getByRole('radiogroup', { name: 'What is all round' }).getByRole('radio', { name: 'Studio' }).click();
  await expect.poll(() => saved().world.sky).toBe('studio');
  await row('Ball').click();
  await inspector().getByRole('button', { name: 'Glass', exact: true }).click();
  await expect.poll(() => saved().objects.find((o) => o.id === 'Ball')?.material?.glass).toBe(1);
  await inspector().getByRole('button', { name: 'Red lacquer' }).click();
  await expect.poll(() => saved().objects.find((o) => o.id === 'Ball')?.material).toMatchObject({ colour: '#a3121f', coat: 1 });
  expect(saved().objects.find((o) => o.id === 'Ball')?.material?.glass).toBeUndefined();
  await row('box').click();
  await expect(inspector().getByRole('radio', { name: 'Soft box' })).toBeChecked();
  await expect(inspector().getByRole('slider', { name: 'Width' })).toBeVisible();
  await row('camera').click();
  await inspector().getByRole('slider', { name: 'Blur', exact: true }).focus();
  for (let i = 0; i < 4; i++) await shell().keyboard.press('PageUp');
  await inspector().getByRole('slider', { name: 'Exposure' }).focus();
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => saved().objects.find((o) => o.id === 'camera')?.camera?.exposure).toBe(0.1);
  expect(saved().objects.find((o) => o.id === 'camera')?.camera?.fstop).toBeGreaterThan(0);
  await inspector().getByRole('slider', { name: 'Movement blur' }).focus();
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => saved().objects.find((o) => o.id === 'camera')?.camera?.shutter).toBe(0.05);
  // With something chosen beside it, it can be focused on that.
  await row('Pearl').click();
  await row('camera').click({ modifiers: ['Shift'] });
  await inspector().getByRole('button', { name: 'Use Pearl' }).click();
  await expect.poll(() => saved().objects.find((o) => o.id === 'camera')?.camera?.focus).toBeCloseTo(8.09, 1);
});

test('F12 in the Rendered look takes that picture: it says how far it is, Escape stops it, and it is kept as a PNG with the scene', async () => {
  test.setTimeout(300_000);
  await open();
  await stage().focus();
  await shell().keyboard.press('F12');
  await expect(view().getByLabel('Taking the picture')).toContainText('Esc stops');
  await stage().focus();
  await shell().keyboard.press('Escape');
  await expect(view().getByText('Stopped the picture.')).toBeVisible({ timeout: 20_000 });
  expect(fs.existsSync(path.join(folder(), 'Still life files', 'Still life.png'))).toBe(false);
  await shell().evaluate(() => localStorage.setItem('mobius.scene.samples', '1'));
  await shell().keyboard.press('F12');
  await expect(view().getByText('Saved Still life.png')).toBeVisible({ timeout: 200_000 });
  const png = fs.readFileSync(path.join(folder(), 'Still life files', 'Still life.png'));
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1920, 1080]);
});

test('Rendered layers: the ball alone on a see-through ground, and how far off it is, kept with the scene', async () => {
  test.setTimeout(300_000);
  await open();
  await shell().evaluate(() => localStorage.setItem('mobius.scene.samples', '1'));
  await shell().getByRole('navigation', { name: 'In this scene' }).getByRole('button', { name: /^Ball, / }).click();
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await shell().getByRole('menuitem', { name: /^Rendered layers/ }).click();
  await expect(view().getByText('Saved Still life cut out.png and Still life depth.png')).toBeVisible({ timeout: 200_000 });
  const look = async (name: string) => shell().evaluate(async (url) => {
    const i = new Image(); i.src = url; await i.decode();
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d')!; g.drawImage(i, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let there = 0, white = 0;
    for (let k = 0; k < d.length; k += 4) { if (d[k + 3]! > 250) there++; if (d[k]! > 250) white++; }
    return { size: [c.width, c.height], there: there / (d.length / 4), white };
  }, `data:image/png;base64,${fs.readFileSync(path.join(folder(), 'Still life files', name)).toString('base64')}`);
  const cut = await look('Still life cut out.png'), depth = await look('Still life depth.png');
  expect(cut.size).toEqual([1920, 1080]);
  expect(cut.there).toBeGreaterThan(0.005);
  expect(cut.there).toBeLessThan(0.5);
  expect(depth.there).toBe(1);
  expect(depth.white).toBeGreaterThan(0);
});
