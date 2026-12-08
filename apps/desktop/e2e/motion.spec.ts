import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

type Key = { t: number; v: number | string; ease?: string };
type Layer = { id: string; kind: string; name: string; in: number; out: number; text?: string; props: Record<string, number | string | Key[]> };
type Comp = { version: 1; stage: { w: number; h: number; fps: number; duration: number; background: string }; layers: Layer[] };

const EMPTY: Comp = { version: 1, stage: { w: 1920, h: 1080, fps: 30, duration: 4, background: '#101418' }, layers: [] };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-motion-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'motion', 'Club'), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(EMPTY));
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
function file() { return path.join(userData, 'workspace', 'motion', 'Club', 'Intro.json'); }
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Comp;
const view = (): Locator => shell().getByRole('region', { name: 'Animation: Intro' });
const stage = (): Locator => view().getByRole('application', { name: 'Stage' });
const timeline = (): Locator => view().getByRole('group', { name: 'Timeline' });
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(300);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Motion');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Intro', exact: true }).click();
  await expect(stage()).toBeVisible();
}

/** Drags across the stage from one fraction of it to another. */
async function dragOnStage(from: [number, number], to: [number, number]): Promise<void> {
  const box = (await stage().boundingBox())!;
  await shell().mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * ((from[0] + to[0]) / 2), box.y + box.height * ((from[1] + to[1]) / 2), { steps: 4 });
  await shell().mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 4 });
  await shell().mouse.up();
}

/** Puts the playhead at `t` seconds by clicking the ruler. */
async function scrubTo(t: number, duration = 4): Promise<void> {
  const ruler = timeline().getByRole('slider', { name: 'Playhead' });
  const box = (await ruler.boundingBox())!;
  await ruler.click({ position: { x: (box.width * t) / duration, y: box.height / 2 } });
}

test('an animation is layers on a stage: draw a shape, key its place over time with an ease, add a ready-made move and words, play it, and it keeps as JSON', async () => {
  await start();
  await expect(shell().getByLabel('This animation', { exact: true })).toContainText('1920 × 1080');
  await shot('motion-empty.png');

  // Draw a rectangle with the R key.
  await stage().click({ position: { x: 4, y: 4 } });
  await shell().keyboard.press('r');
  await expect(shell().getByRole('button', { name: 'Rectangle', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await dragOnStage([0.15, 0.35], [0.4, 0.65]);
  await expect.poll(() => saved().layers.length).toBe(1);
  const rect = saved().layers[0]!;
  expect(rect.kind).toBe('rect');
  expect(rect.name).toBe('Rectangle 1');
  await expect(timeline().getByRole('button', { name: 'Rectangle 1', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Turn on X's stopwatch: a first key at the start. At one second, a new X makes a second key.
  await shell().getByRole('button', { name: 'Animate X' }).click();
  await expect.poll(() => Array.isArray(saved().layers[0]?.props.x)).toBe(true);
  await scrubTo(1);
  await expect(shell().getByLabel('Time', { exact: true })).toContainText('0:01.00');
  await shell().getByRole('spinbutton', { name: 'X', exact: true }).fill('1400');
  await expect.poll(() => (saved().layers[0]?.props.x as Key[] | undefined)?.length).toBe(2);
  expect(saved().layers[0]!.props.x).toEqual([{ t: 0, v: (rect.props.x as number) }, { t: 1, v: 1400 }]);

  // Halfway there the shape is halfway along.
  await scrubTo(0.5);
  const half = Number(await shell().getByRole('spinbutton', { name: 'X', exact: true }).inputValue());
  expect(Math.abs(half - ((rect.props.x as number) + 1400) / 2)).toBeLessThan(40);

  // The keys show under the layer in the timeline; choosing the first sets its ease.
  await timeline().getByRole('button', { name: 'Show the keys of Rectangle 1' }).click();
  await timeline().getByRole('button', { name: 'X key at 0:00.00' }).click();
  const keyBox = shell().getByRole('group', { name: 'The chosen key' });
  await expect(keyBox).toContainText('X key at 0:00.00');
  await keyBox.getByRole('radio', { name: 'Out', exact: true }).click();
  await expect.poll(() => (saved().layers[0]?.props.x as Key[] | undefined)?.[0]?.ease).toBe('out');
  await shot('motion-keys.png');

  // A ready-made move: fade in from the playhead.
  await scrubTo(0);
  await shell().getByRole('button', { name: 'Animate ▾' }).click();
  await shell().getByRole('menuitem', { name: 'Fade in' }).click();
  await expect.poll(() => { const o = saved().layers[0]?.props.opacity; return Array.isArray(o) ? o.map((k) => k.v) : o; }).toEqual([0, 1]);

  // Words: the T tool and a click on the stage, then type in the Inspector.
  await stage().click({ position: { x: 4, y: 4 } });
  await shell().keyboard.press('t');
  const box = (await stage().boundingBox())!;
  await shell().mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.3);
  await expect.poll(() => saved().layers.length).toBe(2);
  await shell().getByRole('textbox', { name: 'Words' }).fill('Spring fair');
  await expect.poll(() => saved().layers[1]?.text).toBe('Spring fair');
  await expect(stage().locator('text').filter({ hasText: 'Spring fair' })).toHaveCount(1);

  // Play: the clock runs; Stop holds it.
  await shell().getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => (await shell().getByLabel('Time', { exact: true }).textContent()) ?? '').not.toContain('0:00.00 ');
  await shell().getByRole('button', { name: 'Stop', exact: true }).click();
  await scrubTo(0.8);
  await shot('motion-stage.png');

  // Delete the text layer with the Delete key; undo brings it back.
  await timeline().getByRole('button', { name: 'Text 1', exact: true }).click();
  await view().locator('.mo-stage-wrap').focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => saved().layers.length).toBe(1);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().layers.length).toBe(2);
});

test('animation settings change the stage size, frame rate and length', async () => {
  await start();
  await shell().getByRole('button', { name: 'Settings…' }).first().click();
  const dialog = shell().getByRole('dialog', { name: 'Animation settings' });
  await dialog.getByRole('radio', { name: /^Square/ }).click();
  await dialog.getByRole('radio', { name: '60', exact: true }).click();
  await dialog.getByRole('spinbutton', { name: 'Length (s)' }).fill('6');
  await expect.poll(() => saved().stage).toMatchObject({ w: 1080, h: 1080, fps: 60, duration: 6 });
  await shot('motion-settings.png');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(shell().getByLabel('Time', { exact: true })).toContainText('0:06.00');
});
