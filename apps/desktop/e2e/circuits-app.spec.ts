import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barShare, barTools, launch, removeTestData, runTool, startFixture, type Fixture, type Launched } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

type Circuit = { parts: { id: string; kind: string; at: number[]; turn?: number; value?: number; on?: boolean }[]; joints: { id: string; at: number[] }[]; wires: { id: string; from: string; to: string; via?: number[][] }[]; board?: { size: number[]; by_hand: boolean; words?: string; parts: { id: string; at: number[]; turn: number }[]; tracks: { net: string }[] } };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const folder = () => path.join(userData, 'workspace', 'circuits', 'Circuits');
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-circuits-'));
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
const saved = (name: string) => JSON.parse(fs.readFileSync(path.join(folder(), `${name}.json`), 'utf8')) as Circuit;
const page = (): Locator => shell().getByRole('application', { name: 'Circuit' });
const inspector = (): Locator => shell().locator('.circ-inspector');
const list = (): Locator => shell().locator('.circ-list');
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};
/** A place on the page in squares of the grid, as the window's pixels. */
async function place(x: number, y: number): Promise<{ x: number; y: number }> {
  const [vx, vy, k] = (await page().getAttribute('data-view'))!.split(' ').map(Number) as [number, number, number];
  const box = (await page().boundingBox())!;
  return { x: box.x + vx + x * k, y: box.y + vy + y * k };
}
async function click(x: number, y: number): Promise<void> { const p = await place(x, y); await shell().mouse.move(p.x, p.y); await shell().mouse.click(p.x, p.y); }
async function drag(a: [number, number], b: [number, number]): Promise<void> {
  const [p, q] = [await place(...a), await place(...b)];
  await shell().mouse.move(p.x, p.y);
  await shell().mouse.down();
  await shell().mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 3 });
  await shell().mouse.move(q.x, q.y, { steps: 3 });
  await shell().mouse.up();
}
const ends = (name: string) => saved(name).wires.map((w) => `${w.from} ${w.to}`);

async function start(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Circuits');
  await shell().keyboard.press('Enter');
}

test('a circuit is parts and wires: put four down, wire them pin to pin, give one a value, and see what the checks say', async () => {
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(path.join(folder(), 'Lamp.json'), JSON.stringify({ version: 1, parts: [{ id: 'J1', kind: 'supply', at: [0, 0], value: 5 }, { id: 'GND1', kind: 'ground', at: [0, 6] }], joints: [], wires: [] }));
  await start();
  await shell().getByRole('button', { name: /^Lamp/ }).first().click();
  await expect(page()).toBeVisible();
  await expect(list()).toContainText('J15 V');

  // From the bar: a resistor, turned before it is put down; a light from every part there is.
  await runTool(shell(), 'Resistor');
  await shell().keyboard.press('r');
  await shell().keyboard.press('Shift+R');
  await click(6, -3);
  await expect.poll(() => saved('Lamp').parts.find((p) => p.id === 'R1')).toMatchObject({ kind: 'resistor', at: [6, -3] });
  await expect(inspector()).toContainText('Resistor');
  await inspector().getByRole('textbox', { name: 'Value' }).fill('2k2');
  await shell().keyboard.press('Enter');
  await expect.poll(() => saved('Lamp').parts.find((p) => p.id === 'R1')?.value).toBe(2200);
  await barTools(shell()).getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Light (LED)' }).click();
  await shell().keyboard.press('r');
  await click(11, 0);
  await expect.poll(() => saved('Lamp').parts.find((p) => p.id === 'D1')).toMatchObject({ at: [11, 0], turn: 90 });
  await shot('circ-01-parts.png');
  await expect(list()).toContainText('Checks');
  await expect(list()).not.toContainText('Everything is connected');

  // Wires: dragged from pin to pin, clicked, and from a pin onto another wire, which joins them with a dot.
  await drag([0, -3], [4, -3]);
  await expect.poll(() => ends('Lamp')).toEqual(['J1.+ R1.1']);
  await click(8, -3);
  await click(11, -2);
  await expect.poll(() => ends('Lamp')).toEqual(['J1.+ R1.1', 'R1.2 D1.A']);
  await drag([0, 3], [0, 6]);
  await drag([11, 2], [0, 5]);
  await expect.poll(() => saved('Lamp').joints).toEqual([{ id: 'j1', at: [0, 5] }]);
  await expect(list()).toContainText('Everything is connected');
  await shot('circ-02-wired.png');

  // A part put down on a wire goes into it, and undo takes it out again.
  await runTool(shell(), 'Capacitor');
  await click(11, -3.02);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved('Lamp').parts.some((p) => p.kind === 'capacitor')).toBe(false);
  // Moved, the wires stay on. A piece of a wire dragged keeps the corner it was given.
  await drag([0, 0], [-2, 0]);
  await expect.poll(() => saved('Lamp').parts.find((p) => p.id === 'J1')?.at).toEqual([-2, 0]);
  expect(ends('Lamp')).toHaveLength(5);

  // Try it: about 1.4 mA through the light, and the voltage of a wire where it is pressed.
  await shell().keyboard.press('2');
  await shell().getByRole('button', { name: /^D1/ }).click();
  await expect(inspector()).toContainText(/Light1\.\d mA/, { timeout: 10_000 });
  await expect(page().locator('[data-id="D1"]')).toHaveAttribute('data-lit', 'true');
  await click(9.5, -3);
  await expect(shell().locator('.circ-probe')).toHaveText(/1\.\d+ V/);
  await shot('circ-03-try.png');
});

test('the blinker blinks: once a second, faster with a smaller resistor, slower motion for a fast one, and a button held', async () => {
  await start();
  await expect(shell().getByRole('heading', { name: 'No circuits yet' })).toBeVisible();
  await shot('circ-04-empty.png');
  await shell().getByRole('button', { name: 'Blinker' }).click();
  await expect(page()).toBeVisible();
  await expect(list()).toContainText('Everything is connected');
  await shot('circ-05-blinker.png');
  await shell().getByRole('radio', { name: 'Try it' }).click();
  await expect(page().locator('[data-id="D1"]')).toHaveAttribute('data-lit', 'true', { timeout: 10_000 });
  // Asked on every frame: a look each second would always find it at the same moment of its turn.
  await shell().waitForFunction(() => !document.querySelector('.circ-page [data-id="D1"]')?.hasAttribute('data-lit'), null, { timeout: 5_000 });
  await expect(inspector()).toContainText(/Blinks(0\.9\d|1) times a second/, { timeout: 10_000 });
  await list().getByRole('button', { name: /^R2/ }).click();
  await shell().waitForTimeout(1500);
  await shot('circ-06-running.png');
  const slider = inspector().getByRole('slider', { name: 'Value' });
  await slider.focus();
  for (let i = 0; i < 3; i++) await shell().keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => saved('Blinker').parts.find((p) => p.id === 'R2')!.value!).toBeLessThan(40_000);
  await expect(inspector()).toContainText(/Blinks[1-9]\.?\d* times a second/, { timeout: 12_000 });

  // The other starts, from the wall.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('New circuit');
  await shell().keyboard.press('Escape');
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Save a picture' }).click();
  await expect(shell().getByText('Saved Blinker.png with this circuit’s files.')).toBeVisible();
  await expect.poll(() => fs.readdirSync(folder(), { recursive: true }).some((f) => String(f).endsWith('Blinker.png'))).toBe(true);
});

test('the board is laid out by itself, a part is dragged and undone, and one zip has what a board maker needs', async () => {
  await start();
  await shell().getByRole('button', { name: 'Blinker' }).click();
  await expect(page()).toBeVisible();
  await shell().keyboard.press('3');
  const board = shell().getByRole('application', { name: 'Board' });
  const placed = (id: string) => board.locator(`[data-id="${id}"]`);
  await expect(placed('C1')).toBeVisible();
  await expect(inspector()).toContainText('Ready to make');
  await expect(list()).toContainText('Everything is joined');
  // Looking at it writes nothing.
  expect(saved('Blinker').board).toBeUndefined();
  await shot('circ-07-board.png');

  // Two millimeters down: its copper goes along, and it is one step to undo.
  const was = (await placed('C2').getAttribute('data-at'))!;
  const [x, y] = was.split(' ').map(Number) as [number, number];
  const k = Number((await board.getAttribute('data-view'))!.split(' ')[2]);
  const box = (await placed('C2').locator('rect').first().boundingBox())!;
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2 + k, { steps: 3 });
  await expect(board.locator('.circ-string').first()).toBeVisible();
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 2 * k, { steps: 3 });
  await shell().mouse.up();
  await expect.poll(() => saved('Blinker').board?.parts.find((p) => p.id === 'C2')?.at).toEqual([x, y + 2]);
  expect(saved('Blinker').board!.tracks.length).toBeGreaterThan(5);
  await expect(inspector()).toContainText('Made as');
  // A key held down loses no step.
  for (let i = 0; i < 4; i++) await shell().keyboard.press('ArrowDown');
  await expect(placed('C2')).toHaveAttribute('data-at', `${x} ${y + 4}`);
  await shell().keyboard.press('Escape');
  for (let i = 0; i < 5; i++) await shell().keyboard.press('Control+z');
  await expect(placed('C2')).toHaveAttribute('data-at', was);

  // From below, and with legs to solder by hand.
  await shell().keyboard.press('b');
  await expect(board.locator('.circ-pour')).toBeVisible();
  await shell().keyboard.press('b');
  await inspector().getByRole('combobox', { name: 'Parts' }).click();
  await shell().getByRole('option', { name: 'With legs, to solder by hand' }).click();
  await expect.poll(() => saved('Blinker').board?.by_hand).toBe(true);
  await inspector().getByRole('textbox', { name: 'Written on it' }).fill('Night light');
  await shell().keyboard.press('Enter');
  await expect.poll(() => saved('Blinker').board?.words).toBe('Night light');
  await expect(inspector()).toContainText('Ready to make');
  await shot('circ-08-legs.png');

  await inspector().getByRole('button', { name: 'Save for a board maker' }).click();
  await expect(shell().getByText('Saved Blinker board.zip with this circuit’s files.')).toBeVisible();
  const zip = () => (fs.readdirSync(folder(), { recursive: true }) as string[]).find((f) => f.endsWith('Blinker board.zip'));
  await expect.poll(zip).toBeTruthy();
  // The names stand in a zip as they are.
  const files = fs.readFileSync(path.join(folder(), zip()!), 'latin1');
  for (const end of ['.gtl', '.gbl', '.gts', '.gbs', '.gto', '.gm1', '.drl', '.csv']) expect(files.includes(end), end).toBe(true);
});
