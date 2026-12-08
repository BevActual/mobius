import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

type Shape = { id: string; name: string; kind: string; size?: number[]; r?: number; r2?: number; h?: number; at: number[]; op?: string; hidden?: boolean };
type Part = { version: 1; shapes: Shape[] };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const folder = () => path.join(userData, 'workspace', 'cad', 'Workshop');
const file = () => path.join(folder(), 'Bracket.json');
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-model-'));
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [] }));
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
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Part;
const view = (): Locator => shell().getByRole('region', { name: 'Part: Bracket' });
const canvas = (): Locator => view().getByRole('application', { name: '3D view' });
const inspector = (): Locator => shell().locator('.cad-inspector');
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};
/** Types a number into an Inspector field, as a person would. */
async function setNumber(label: string, value: number): Promise<void> {
  const field = inspector().getByLabel(label, { exact: true });
  await field.fill(String(value));
}

async function start(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Model');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Bracket', exact: true }).click();
  await expect(canvas()).toBeVisible();
}

test('a part is shapes in order: add a plate, cut a hole through it, see its size and volume, and export it for printing', async () => {
  await start();
  await expect(view().getByRole('list', { name: 'Shapes' })).toContainText('Add a box');
  await shot('model-empty.png');

  await shell().getByRole('button', { name: 'Add a box' }).click();
  await expect(inspector().getByLabel('Shape name')).toHaveValue('Box');
  await inspector().getByLabel('Shape name').fill('Plate');
  await setNumber('Size Width', 60);
  await setNumber('Size Depth', 40);
  await setNumber('Size Height', 5);
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('60 × 40 × 5 mm');
  await expect.poll(() => saved().shapes[0]?.size).toEqual([60, 40, 5]);

  // A cylinder lands on top of what is there; made a cut and put down at the floor, it is a hole right through.
  await shell().getByRole('button', { name: 'Add a cylinder' }).click();
  await expect.poll(() => saved().shapes[1]?.at).toEqual([0, 0, 5]);
  await inspector().getByRole('radio', { name: 'Cut' }).click();
  await setNumber('Radius', 3);
  await setNumber('Height', 5);
  await setNumber('Place X', -22);
  await setNumber('Place Y', -12);
  await setNumber('Place Z', 0);
  await expect.poll(() => saved().shapes[1]).toMatchObject({ kind: 'cylinder', r: 3, h: 5, at: [-22, -12, 0], op: 'cut' });
  await expect(view().getByRole('button', { name: 'Cylinder, cuts' })).toBeVisible();
  // 60 × 40 × 5 = 12 cm³, less the hole (about 0.14).
  await expect(view().getByLabel('Volume')).toHaveText(/^11\.8\d cm³$/);
  await shot('model-plate-with-hole.png');

  // Nothing chosen: the part's own facts, and export.
  await view().locator('.cad-stage').press('Escape');
  await expect(inspector()).toContainText('This part');
  await expect(inspector()).toContainText('about 14.7 g');
  await shot('model-part.png');
  await inspector().getByRole('group', { name: 'Export' }).getByRole('button', { name: 'STL' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved Bracket.stl' })).toBeVisible();
  const stl = fs.readFileSync(path.join(folder(), 'Bracket files', 'Bracket.stl'));
  // Binary STL: an 80-byte header, the count, then 50 bytes a triangle.
  expect(stl.length).toBe(84 + 50 * stl.readUInt32LE(80));
  expect(stl.readUInt32LE(80)).toBeGreaterThan(12);
  await inspector().getByRole('group', { name: 'Export' }).getByRole('button', { name: '3MF' }).click();
  await expect.poll(() => fs.existsSync(path.join(folder(), 'Bracket files', 'Bracket.3mf'))).toBe(true);
  expect(fs.readFileSync(path.join(folder(), 'Bracket files', 'Bracket.3mf')).subarray(0, 2).toString()).toBe('PK');
});

test('in the 3D view: click a shape to choose it, drag it along the floor, nudge, hide, undo and delete it', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [{ id: 's1', name: 'Block', kind: 'box', size: [30, 30, 30], at: [0, 0, 0] }] }));
  await start();
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('30 × 30 × 30 mm');
  await shell().getByRole('button', { name: 'Top', exact: true }).click();
  // From the top the block fills the middle: a click there chooses it.
  const box = (await canvas().boundingBox())!;
  const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await shell().mouse.click(mid.x, mid.y);
  await expect(inspector().getByLabel('Shape name')).toHaveValue('Block');
  await shot('model-chosen.png');

  // Dragged right from the top, it slides along x.
  await shell().mouse.move(mid.x, mid.y);
  await shell().mouse.down();
  await shell().mouse.move(mid.x + 40, mid.y, { steps: 5 });
  await shell().mouse.move(mid.x + 80, mid.y, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => saved().shapes[0]!.at[0]).toBeGreaterThan(5);
  await expect.poll(() => Math.abs(saved().shapes[0]!.at[1] ?? 99)).toBeLessThan(3);
  const [x, y] = saved().shapes[0]!.at as [number, number];

  // Arrows nudge a millimetre, Shift ten; Page Up raises it.
  await shell().keyboard.press('ArrowLeft');
  await shell().keyboard.press('Shift+ArrowUp');
  await shell().keyboard.press('PageUp');
  await expect.poll(() => saved().shapes[0]!.at).toEqual([x - 1, y + 10, 1]);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().shapes[0]!.at[2]).toBe(0);

  await view().getByRole('button', { name: 'Hide Block' }).click();
  await expect.poll(() => saved().shapes[0]!.hidden).toBe(true);
  await expect(view().getByLabel('Size', { exact: true })).toHaveCount(0);
  await view().getByRole('button', { name: 'Show Block' }).click();
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('30 × 30 × 30 mm');

  await view().getByRole('button', { name: 'Block, adds' }).click();
  await view().locator('.cad-stage').focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => saved().shapes.length).toBe(0);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().shapes.length).toBe(1);
});
