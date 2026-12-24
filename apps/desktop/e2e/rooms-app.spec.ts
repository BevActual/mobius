import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData, barShare, barTools, runTool } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

type Home = { walls: { id: string; a: number[]; b: number[] }[]; openings: { id: string; wall: string; kind: string; at: number }[]; rooms: { id: string; name: string; at: number[]; floor?: string }[] };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const folder = () => path.join(userData, 'workspace', 'rooms', 'Homes');
const file = () => path.join(folder(), 'Flat.json');
const STARTER = {
  version: 1,
  levels: [{ id: 'l1', name: 'Ground floor', z: 0, height: 2.7 }],
  walls: [
    { id: 'w1', level: 'l1', a: [0, 0], b: [6, 0], thickness: 0.15 },
    { id: 'w2', level: 'l1', a: [6, 0], b: [6, 4], thickness: 0.15 },
    { id: 'w3', level: 'l1', a: [6, 4], b: [0, 4], thickness: 0.15 },
    { id: 'w4', level: 'l1', a: [0, 4], b: [0, 0], thickness: 0.15 },
  ],
  openings: [
    { id: 'o1', wall: 'w1', kind: 'door', at: 1.2, width: 0.9, height: 2.1, sill: 0 },
    { id: 'o2', wall: 'w3', kind: 'window', at: 3, width: 1.2, height: 1.2, sill: 0.9 },
  ],
  rooms: [{ id: 'r1', level: 'l1', name: 'Living room', at: [3, 2], floor: '#b98a5a' }],
};
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-rooms-'));
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(STARTER));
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
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Home;
const view = (): Locator => shell().getByRole('region', { name: 'Home: Flat' });
const plan = (): Locator => view().getByRole('application', { name: 'Plan' });
const inspector = (): Locator => shell().locator('.rooms-inspector');
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};
/** Clicks the plan at a point in metres (x east, y north), through the plan's own place and zoom. */
async function at(x: number, y: number, options: { button?: 'left' | 'right'; clickCount?: number } = {}): Promise<void> {
  const [vx, vy, k] = (await plan().getAttribute('data-view'))!.split(' ').map(Number) as [number, number, number];
  const box = (await plan().boundingBox())!;
  await shell().mouse.click(box.x + vx + x * k, box.y + vy - y * k, options);
}
/** A button on the Make tab, where a home is saved as other files. */
const make = async (name: string) => {
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name, exact: true }).click();
};

async function start(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().evaluate(() => localStorage.setItem('mobius.rooms.units', 'metric'));
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Rooms');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Flat', exact: true }).click();
  await expect(plan()).toBeVisible();
}

test('a home is walls on a plan: draw a wall across a room to split it, put a door in it, name the new room and see it in 3D', async () => {
  await start();
  await expect(plan()).toContainText('Living room');
  await expect(plan()).toContainText('22.5 m²');
  await expect(inspector()).toHaveAttribute('aria-label', 'This home');
  await expect(inspector()).toContainText('22.5 m²1 room · 4 walls, 1 door, 1 window');
  await shot('01-starter.png');

  // W, then two corners on the long walls: a wall across the room splits it in two. (A click outside the home first,
  // so the keys go to the plan.)
  await at(-0.6, -0.6);
  await shell().keyboard.press('w');
  await at(4, 0);
  await at(4, 4);
  await shell().keyboard.press('Escape');
  await expect.poll(() => saved().walls.length).toBe(5);
  expect(saved().walls[4]).toMatchObject({ a: [4, 0], b: [4, 4] });
  await expect(view().getByText(/^2 rooms, /)).toBeVisible();

  // D, then a click on the new wall: a door in it, chosen.
  await shell().keyboard.press('d');
  await at(4, 2);
  await expect.poll(() => saved().openings.length).toBe(3);
  expect(saved().openings[2]).toMatchObject({ wall: saved().walls[4]!.id, kind: 'door', at: 2 });
  await expect(inspector()).toContainText('Door');
  await inspector().getByRole('button', { name: 'Turn the door' }).click();
  await expect.poll(() => (saved().openings[2] as { swing?: number }).swing).toBe(1);

  // V, then a click in the new room: name it and choose its floor.
  await shell().keyboard.press('v');
  await at(5, 1);
  await expect(inspector()).toContainText('Room');
  await expect(inspector()).toContainText('7.1 m²');
  await inspector().getByLabel('Name').fill('Study');
  await inspector().getByLabel('Name').press('Enter');
  await expect.poll(() => saved().rooms.map((r) => r.name).sort()).toEqual(['Living room', 'Study']);
  await inspector().getByRole('button', { name: 'Carpet' }).click();
  await expect.poll(() => saved().rooms.find((r) => r.name === 'Study')?.floor).toBe('#8c8f9a');
  await expect(plan()).toContainText('Study');
  await shot('02-split.png');

  // A wall chosen: its length set in the Inspector moves its far end; the walls meeting there are left as they are.
  await at(0, 2);
  await expect(inspector()).toContainText('Wall');
  await expect(inspector().getByLabel('Length')).toHaveValue('4');
  await shell().keyboard.press('Delete');
  await expect.poll(() => saved().walls.length).toBe(4);
  await expect(view().getByText(/^1 room, /)).toBeVisible();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().walls.length).toBe(5);

  // The home in 3D.
  await shell().getByRole('radio', { name: '3D', exact: true }).click();
  await expect(view().getByRole('application', { name: '3D view' })).toBeVisible();
  await shot('03-3d.png');
});

test('a home is saved as a plan, a picture and glTF, and opens in 3D to furnish', async () => {
  await start();
  const files = path.join(folder(), 'Flat files');
  await make('Save the plan (SVG)');
  await expect.poll(() => fs.existsSync(path.join(files, 'Flat plan.svg'))).toBe(true);
  const svg = fs.readFileSync(path.join(files, 'Flat plan.svg'), 'utf8');
  expect(svg).toContain('width="160mm"');
  expect(svg).toContain('>Living room<');
  await make('Save a picture');
  await expect.poll(() => fs.existsSync(path.join(files, 'Flat.png'))).toBe(true);
  expect(fs.readFileSync(path.join(files, 'Flat.png')).subarray(1, 4).toString()).toBe('PNG');
  if (process.env.MOBIUS_SCREENS) fs.copyFileSync(path.join(files, 'Flat.png'), path.join(process.env.MOBIUS_SCREENS, '05-picture.png'));
  await make('Export for other 3D apps (glTF)');
  await expect.poll(() => fs.existsSync(path.join(files, 'Flat.glb'))).toBe(true);
  expect(fs.readFileSync(path.join(files, 'Flat.glb')).subarray(0, 4).toString()).toBe('glTF');
  await expect(shell().getByRole('status').filter({ hasText: 'Saved Flat.glb' })).toBeVisible();

  await make('Open in 3D');
  const scene = path.join(userData, 'workspace', 'scene', 'Homes', 'Flat.json');
  await expect.poll(() => fs.existsSync(scene)).toBe(true);
  await expect(shell().getByRole('region', { name: '3D: Flat' })).toBeVisible();
  const names = (JSON.parse(fs.readFileSync(scene, 'utf8')) as { objects: { name: string }[] }).objects.map((o) => o.name);
  expect(names).toEqual(expect.arrayContaining(['Living room floor', 'Wall w1', 'Door o1', 'Window o2', 'Sun', 'Camera']));
  await shot('04-scene.png');
});

test('furniture: choose a piece, put it by a wall, turn it, size it, move it, and see it in 3D', async () => {
  await start();
  type Piece = { id: string; kind: string; at: number[]; w: number; d: number; turn: number; colour?: string };
  const pieces = () => (JSON.parse(fs.readFileSync(file(), 'utf8')) as { furniture?: Piece[] }).furniture ?? [];
  // The Furniture menu, then a click near the north wall: the sofa stands back against it, facing into the room.
  await barTools(shell()).getByRole('button', { name: 'Furniture' }).click();
  await shell().getByRole('menuitem', { name: /^Sofa/ }).click();
  await expect(view().getByRole('status').filter({ hasText: 'Click where the sofa goes' })).toBeVisible();
  await at(3, 3.4);
  await expect.poll(() => pieces().map((p) => [p.kind, p.turn])).toEqual([['sofa', 0]]);
  expect(pieces()[0]!.at[1]).toBeCloseTo(4 - 0.075 - 0.45, 3);
  await expect(inspector()).toHaveAttribute('aria-label', 'This sofa');
  // With nothing chosen, the Inspector says what the home holds.
  await shell().keyboard.press('Escape');
  await expect(inspector()).toContainText('1 piece of furniture');

  // A double bed by the west wall, from the keyboard (U), turned to face east; R turns it a quarter.
  await barTools(shell()).getByRole('button', { name: 'Furniture' }).click();
  await shell().getByRole('menuitem', { name: /^Double bed/ }).click();
  await at(1.2, 1.8);
  await expect.poll(() => pieces().find((p) => p.kind === 'double-bed')?.turn).toBe(90);
  await plan().focus();
  await shell().keyboard.press('r');
  await expect.poll(() => pieces().find((p) => p.kind === 'double-bed')?.turn).toBe(180);

  // The Inspector sizes it and colours it; Delete removes it, Undo brings it back.
  await inspector().getByLabel('Width').fill('1.8');
  await expect.poll(() => pieces().find((p) => p.kind === 'double-bed')?.w).toBe(1.8);
  await inspector().getByRole('button', { name: '#3f4a5a' }).click();
  await expect.poll(() => pieces().find((p) => p.kind === 'double-bed')?.colour).toBe('#3f4a5a');
  await shot('rooms-furniture.png');

  // Drag the sofa away from the wall into the middle: it keeps its turn, on the grid.
  const sofa = pieces().find((p) => p.kind === 'sofa')!;
  const [vx, vy, k] = (await plan().getAttribute('data-view'))!.split(' ').map(Number) as [number, number, number];
  const box = (await plan().boundingBox())!;
  const px = (x: number, y: number) => [box.x + vx + x * k, box.y + vy - y * k] as const;
  await shell().mouse.move(...px(sofa.at[0]!, sofa.at[1]!));
  await shell().mouse.down();
  await shell().mouse.move(...px(sofa.at[0]! - 0.5, 2.2), { steps: 6 });
  await shell().mouse.up();
  await expect.poll(() => pieces().find((p) => p.kind === 'sofa')?.at.map((v) => Math.round(v * 100) / 100)).toEqual([2.5, 2.2]);
  await at(2.5, 2.2);
  await plan().focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => pieces().length).toBe(1);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => pieces().length).toBe(2);

  // In 3D the pieces are built.
  await shell().getByRole('radio', { name: '3D', exact: true }).click();
  await shot('rooms-furniture-3d.png');
});

test('the home in 3D at a time of day, with walls cut away and in the Rendered look', async () => {
  await start();
  await shell().getByRole('radio', { name: '3D', exact: true }).click();
  const hour = shell().getByRole('slider', { name: 'Time of day' });
  await expect(hour).toBeVisible();
  await hour.focus();
  await shell().keyboard.press('End');
  await expect(view()).toContainText('9:00 PM');
  await shell().keyboard.press('Home');
  await expect(view()).toContainText('6:00 AM');

  const rendered = shell().getByRole('button', { name: 'Rendered', exact: true }), inside = shell().getByRole('button', { name: 'See inside', exact: true });
  await expect(inside).toHaveAttribute('aria-pressed', 'true');
  await expect(rendered).toHaveAttribute('aria-pressed', 'true');
  await expect(view().locator('.scene-rendered')).toBeAttached();
  await rendered.click();
  await expect(view().locator('.scene-rendered')).toHaveCount(0);
  await inside.click();
  await expect(inside).toHaveAttribute('aria-pressed', 'false');
  // Kept for the next time 3D is opened.
  await shell().getByRole('radio', { name: 'Plan', exact: true }).click();
  await expect(hour).toHaveCount(0);
  await shell().getByRole('radio', { name: '3D', exact: true }).click();
  await expect(view()).toContainText('6:00 AM');
  await expect(rendered).toHaveAttribute('aria-pressed', 'false');
});

test('lengths and areas show in feet and inches when asked, while the file keeps meters', async () => {
  await start();
  await expect(plan()).toContainText('22.5 m²');
  await runTool(shell(), 'Show feet and inches');
  await expect(plan()).toContainText('242 ft²');
  await expect(plan()).toContainText('19′ 8″');
  await expect(inspector()).toContainText('242 ft²1 room · 4 walls, 1 door, 1 window');

  // A wall's length is typed in feet and kept in metres.
  await at(0, 2);
  await expect(inspector().getByLabel('Length')).toHaveValue('13.12');
  await expect(inspector()).toContainText('ft');
  await inspector().getByLabel('Length').fill('10');
  await expect.poll(() => { const w = saved().walls.find((x) => x.a[0] === 0 && x.b[0] === 0)!; const [ax, ay] = w.a as [number, number]; const [bx, by] = w.b as [number, number]; return Math.hypot(bx - ax, by - ay); }).toBeCloseTo(3.048, 3);
  await shot('20-feet.png');
  expect(await shell().evaluate(() => localStorage.getItem('mobius.rooms.units'))).toBe('imperial');

  await runTool(shell(), 'Show meters');
  await expect(plan()).toContainText('3.05 m');
});
