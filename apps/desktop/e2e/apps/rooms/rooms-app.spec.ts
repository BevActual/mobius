import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData, barShare, barTools, runTool, deskFrom } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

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
  mobius = await launch(fixture.origin + '/', { userData, stored: { 'mobius.inspector.kept.rooms.inspector': '1' }, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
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
  await expect(inspector()).toContainText('2 rooms ·');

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
  await expect(inspector()).toContainText('1 room ·');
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
  await shell().getByRole('toolbar', { name: 'Draw and furnish' }).getByRole('button', { name: 'Furniture' }).click();
  await shell().getByRole('menuitem', { name: /^Sofa/ }).first().click();
  await expect(view().getByRole('status').filter({ hasText: 'Click where the sofa goes' })).toBeVisible();
  await at(3, 3.4);
  await expect.poll(() => pieces().map((p) => [p.kind, p.turn])).toEqual([['sofa', 0]]);
  expect(pieces()[0]!.at[1]).toBeCloseTo(4 - 0.075 - 0.45, 3);
  await expect(inspector()).toHaveAttribute('aria-label', 'This sofa');
  // With nothing chosen, the Inspector says what the home holds.
  await shell().keyboard.press('Escape');
  await expect(inspector()).toContainText('1 piece of furniture');

  // A double bed by the west wall, from the keyboard (U), turned to face east; R turns it a quarter.
  await shell().getByRole('toolbar', { name: 'Draw and furnish' }).getByRole('button', { name: 'Furniture' }).click();
  await shell().getByRole('menuitem', { name: /^Double bed/ }).first().click();
  await at(1.2, 1.8);
  await expect.poll(() => pieces().find((p) => p.kind === 'double-bed')?.turn).toBe(90);
  await plan().focus();
  await shell().keyboard.press('r');
  await expect.poll(() => pieces().find((p) => p.kind === 'double-bed')?.turn).toBe(180);

  // The Inspector sizes it and colours it; Delete removes it, Undo brings it back.
  await inspector().getByRole('slider', { name: 'Width' }).fill('180');
  await inspector().getByRole('slider', { name: 'Width' }).press('Tab');
  await expect.poll(() => pieces().find((p) => p.kind === 'double-bed')?.w).toBe(1.8);
  await inspector().getByRole('button', { name: 'Navy' }).click();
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
  await expect(plan()).toContainText('19 ft 8 in');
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

/** Two floors: an L below with a lean-to at its end, a smaller floor above, doors and windows round them. */
function twoFloors() {
  const ring = (level: string, pts: number[][], first: number) => pts.map((a, i) => ({ id: `w${first + i}`, level, a, b: pts[(i + 1) % pts.length]!, thickness: 0.2 }));
  const window = (id: string, wall: string, at: number, width = 1.4) => ({ id, wall, kind: 'window', at, width, height: 1.3, sill: 0.9 });
  const door = (id: string, wall: string, at: number, swing?: number) => ({ id, wall, kind: 'door', at, width: 0.9, height: 2.1, sill: 0, ...(swing ? { swing } : {}) });
  return {
    version: 1,
    levels: [{ id: 'l1', name: 'Ground floor', z: 0, height: 2.7 }, { id: 'l2', name: 'First floor', z: 3, height: 2.5 }],
    walls: [
      ...ring('l1', [[0, 0], [9, 0], [9, 4], [5, 4], [5, 8], [0, 8]], 1), { id: 'w7', level: 'l1', a: [5, 0], b: [5, 4], thickness: 0.12 },
      ...ring('l1', [[9, 0], [12, 0], [12, 4], [9, 4]], 8).filter((w) => w.id !== 'w11'),
      ...ring('l2', [[0, 0], [9, 0], [9, 4], [5, 4], [5, 8], [0, 8]], 12), { id: 'w18', level: 'l2', a: [5, 0], b: [5, 4], thickness: 0.12 },
    ],
    openings: [
      door('o1', 'w1', 3.2), door('o2', 'w7', 2, 1), window('o3', 'w1', 1.4), window('o4', 'w1', 7, 2), window('o5', 'w5', 2.5), window('o6', 'w6', 2), window('o7', 'w6', 6), door('o8', 'w2', 2), window('o9', 'w8', 1.5),
      window('o10', 'w12', 1.4), window('o11', 'w12', 3.4), window('o12', 'w12', 7, 2), window('o13', 'w17', 2), window('o14', 'w17', 6), door('o15', 'w18', 2), window('o16', 'w16', 2.5),
    ],
    rooms: [
      { id: 'r1', level: 'l1', name: 'Living room', at: [3.4, 6], floor: '#b98a5a' }, { id: 'r2', level: 'l1', name: 'Kitchen', at: [7, 2], floor: '#d9d6cf' }, { id: 'r3', level: 'l1', name: 'Garden room', at: [10.5, 2], floor: '#5c6066' },
      { id: 'r4', level: 'l2', name: 'Landing', at: [3.4, 6], floor: '#b98a5a' }, { id: 'r5', level: 'l2', name: 'Bedroom', at: [7, 2], floor: '#8c8f9a' },
    ],
  };
}

test('stairs join two floors, a roof goes over them, and the doors and windows open as a list in Sheets', async () => {
  fs.writeFileSync(file(), JSON.stringify(twoFloors()));
  type Built = { stairs?: { id: string; shape: string; at: number[]; turn: number; width: number; mirror?: boolean }[]; roof?: { kind: string; pitch: number; colour: string } };
  const built = () => saved() as Home & Built;
  await start();
  await shot('30-two-floors.png');

  // S, then a click near the west wall: the stairs stand against it, chosen, up to the first floor.
  await at(-0.6, -0.6);
  await shell().keyboard.press('s');
  await expect(view().getByRole('status').filter({ hasText: 'Click where the stairs go' })).toBeVisible();
  await at(0.7, 4);
  await expect.poll(() => built().stairs?.map((s) => [s.shape, s.at[0], s.at[1]])).toEqual([['straight', 0.55, 4]]);
  await expect(inspector()).toHaveAttribute('aria-label', 'These stairs');
  await expect(inspector()).toContainText('First floor');
  await expect(inspector()).toContainText('16, each 18.8 cm high');
  await shot('31-stairs.png');
  // Another shape and the other way round; R turns them; Undo goes back.
  await inspector().getByRole('radio', { name: 'U', exact: true }).click();
  await expect.poll(() => built().stairs?.[0]?.shape).toBe('u');
  await inspector().getByRole('button', { name: 'Mirror' }).click();
  await expect.poll(() => built().stairs?.[0]?.mirror).toBe(true);
  await plan().focus();
  await shell().keyboard.press('r');
  await expect.poll(() => built().stairs?.[0]?.turn).toBe(90);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => built().stairs?.[0]?.turn).toBe(0);
  // Dragged into the corner, they lie against both walls.
  const [vx, vy, k] = (await plan().getAttribute('data-view'))!.split(' ').map(Number) as [number, number, number];
  const box = (await plan().boundingBox())!, from = built().stairs![0]!.at as [number, number];
  const px = (x: number, y: number) => [box.x + vx + x * k, box.y + vy - y * k] as const;
  await shell().mouse.move(...px(from[0] + 0.5, from[1] - 0.5));
  await shell().mouse.down();
  await shell().mouse.move(...px(1.6, 6.05), { steps: 6 });
  await shell().mouse.up();
  await expect.poll(() => built().stairs?.[0]?.at).toEqual([1.05, 6.575]);
  await shot('32-stairs-u.png');

  // The level above shows where they come up.
  await shell().keyboard.press('Escape');
  await barTools(shell()).getByRole('button', { name: /^Level/ }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'First floor' }).click();
  await expect(plan().locator('.rooms-stairs')).toHaveCount(1);
  await expect(plan().locator('.rooms-stairs[data-up]')).toHaveCount(0);

  // A roof, from the home's Inspector: its edge is dashed on the plan.
  await expect(plan().locator('.rooms-eaves')).toHaveCount(0);
  await inspector().getByRole('button', { name: 'Add a roof' }).click();
  await expect.poll(() => built().roof).toMatchObject({ kind: 'gable', pitch: 35 });
  await expect(plan().locator('.rooms-eaves')).toHaveCount(1);
  await shot('33-first-floor.png');
  await inspector().getByRole('button', { name: 'Clay' }).click();
  await inspector().getByLabel('Pitch').fill('40');
  await expect.poll(() => built().roof).toMatchObject({ pitch: 40, colour: '#8e4632' });

  // In 3D it is on the whole house, and off to see inside, down to the level chosen.
  await shell().getByRole('radio', { name: '3D', exact: true }).click();
  const inside = shell().getByRole('button', { name: 'See inside', exact: true });
  await expect(barTools(shell()).getByRole('button', { name: /^Level/ })).toBeVisible();
  await shot('34-inside-first.png');
  await inspector().getByRole('radio', { name: 'Hip' }).click();
  await expect(inside).toHaveAttribute('aria-pressed', 'false');
  await expect(barTools(shell()).getByRole('button', { name: /^Level/ })).toHaveCount(0);
  await expect.poll(() => built().roof?.kind).toBe('hip');
  await shot('35-hip.png');
  await inspector().getByRole('radio', { name: 'Gable' }).click();
  await shot('36-gable.png');

  // Share: the list of doors and windows, in Sheets.
  await make('Doors and windows in Sheets');
  await expect(shell().getByText('Kitchen and Garden room')).toBeVisible();
  await shot('37-list.png');
  const books = path.join(userData, 'workspace', 'sheets');
  await expect.poll(() => fs.existsSync(books) && fs.readdirSync(books).some((f) => f.startsWith('Flat doors and windows'))).toBe(true);
});

/** Opens the home with the Desk on, where the tools are at the foot and the settings beside what is chosen. */
async function startOnDesk(units: 'metric' | 'imperial' = 'metric') {
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData });
  await shell().evaluate((u) => localStorage.setItem('mobius.rooms.units', u), units);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Flat');
  await shell().getByRole('option', { name: /^Flat/ }).first().click();
  await expect(plan()).toBeVisible();
  return { foot: shell().getByRole('toolbar', { name: 'Draw and furnish' }), beside: shell().getByRole('complementary', { name: 'Inspector' }) };
}

test('with the Desk on, the tools and the furniture are at the foot, and what is chosen has its settings beside it', async () => {
  const { foot, beside } = await startOnDesk();
  // Nothing chosen: nothing beside the plan.
  await expect(beside).toBeHidden();
  await foot.getByRole('button', { name: 'Sofa', exact: true }).click();
  await expect(foot.getByRole('button', { name: 'Sofa', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await at(3, 3.4);
  await shell().keyboard.press('Escape');
  await at(3, 3.4);
  await expect(beside.getByRole('heading', { name: 'Sofa' })).toBeVisible();
  await shot('rooms-beside.png');
  // Put away for this one, it comes with the next, and goes with the choice.
  await beside.getByRole('button', { name: 'Hide the inspector' }).click();
  await expect(beside).toBeHidden();
  await at(0, 2);
  await expect(beside.getByRole('heading', { name: 'Wall' })).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(beside).toBeHidden();
  // Kept at the side, it stays, with the home itself in it while nothing is chosen.
  await at(3, 3.4);
  await beside.getByRole('button', { name: 'Keep open at the side' }).click();
  await shell().keyboard.press('Escape');
  await expect(beside).toBeVisible();
  await shot('rooms-kept.png');
  await beside.getByRole('button', { name: 'Hide the inspector' }).click();
  await expect(beside).toBeHidden();
  // All the furniture is behind Find.
  await foot.getByRole('button', { name: 'Furniture' }).click();
  await shell().getByRole('menuitem', { name: /^Bath/ }).first().click();
  await expect(shell().getByText('Click where the bath goes')).toBeVisible();
});

test('with the Desk on, a chosen piece says how big it is and how much room is left to walk past, and changes with a slider', async () => {
  const pieces = () => (JSON.parse(fs.readFileSync(file(), 'utf8')) as { furniture?: { kind: string; w: number; d: number; colour?: string }[] }).furniture ?? [];
  const { foot } = await startOnDesk();
  const card = inspector();
  await foot.getByRole('button', { name: 'Sofa', exact: true }).click();
  await at(3, 3.4);
  await expect(card).toContainText('2 m wide, 90 cm deep');
  // From its front to the face of the wall across: 4 m less the two half walls and the sofa.
  await expect(card.locator('.rooms-way')).toHaveText('2.95 m left to walk past');
  // Each color is there once, and the one for any other color is a plus.
  await expect(card.getByRole('button', { name: 'Slate blue' })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: 'Olive' }).click();
  await expect.poll(() => pieces()[0]?.colour).toBe('#5b6b4f');

  // The slider goes by the centimetre, is saved when let go, and is one step to undo.
  const width = card.getByRole('slider', { name: 'Width' });
  await width.focus();
  await shell().keyboard.press('Shift+ArrowRight');
  await expect.poll(() => pieces()[0]?.w).toBe(2.1);
  await expect(card).toContainText('2.1 m wide');
  await shell().keyboard.press('ArrowLeft');
  await expect.poll(() => pieces()[0]?.w).toBe(2.09);
  // The exact numbers are one press down.
  await card.getByRole('button', { name: 'Exact sizes' }).click();
  await card.getByLabel('Depth').fill('1.2');
  await expect.poll(() => pieces()[0]?.d).toBe(1.2);
  await card.getByRole('button', { name: 'Usual size and color' }).click();
  await expect.poll(() => pieces()[0]).toMatchObject({ w: 2, d: 0.9 });
  expect(pieces()[0]!.colour).toBeUndefined();
  await card.getByRole('button', { name: 'Exact sizes' }).click();

  // A table across from it leaves less, and says so.
  await foot.getByRole('button', { name: 'Table', exact: true }).click();
  await at(3, 2.2);
  await at(3, 3.4);
  await expect(card.locator('.rooms-way')).toHaveText(/^Only 3[78] cm left to walk past$/);
  await card.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => pieces().map((p) => p.kind)).toEqual(['table']);
});

test('with the Desk on, Measure reads a distance off the plan, the home stands beside it in 3D, and floors, roof and lists are under its name', async () => {
  const { beside } = await startOnDesk();
  const measured = view().locator('.rooms-measure');
  await shell().getByRole('button', { name: 'Measure', exact: true }).click();
  await expect(view().getByRole('status').filter({ hasText: 'Click where to measure from' })).toBeVisible();
  // From one wall's face to the other's, straight across though the second click is a little off.
  await at(0.1, 2);
  await at(5.9, 2.05);
  await expect(measured).toHaveText('5.85 m');
  await shot('rooms-measure.png');
  await shell().keyboard.press('Escape');
  await expect(measured).toHaveCount(0);
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('button', { name: 'Measure', exact: true })).toHaveAttribute('aria-pressed', 'false');
  // Nothing is kept of a measure.
  expect(saved().walls).toHaveLength(4);

  // Under the name: the floors, the roof, the rooms with their sizes, and what to buy.
  const name = shell().getByRole('button', { name: 'File: Flat' }), row = (label: string) => shell().getByRole('menuitem', { name: label, exact: true });
  await name.click();
  await row('Rooms and sizes').click();
  await expect(inspector()).toHaveAttribute('aria-label', 'This home');
  await expect(inspector()).toContainText('22.5 m²1 room');
  await beside.getByRole('button', { name: 'Hide the inspector' }).click();
  await name.click();
  await row('Add a roof').click();
  await expect.poll(() => (saved() as { roof?: { kind: string } }).roof?.kind).toBe('gable');
  await expect(inspector().getByRole('group', { name: 'Roof' })).toBeVisible();
  await beside.getByRole('button', { name: 'Hide the inspector' }).click();
  await name.click();
  await row('Add a level').click();
  await expect.poll(() => (saved() as { levels?: unknown[] }).levels?.length).toBe(2);

  // The small picture of the home goes into 3D.
  const around = view().getByRole('button', { name: 'Walk around' });
  await expect(around).toHaveAttribute('data-drawn', 'true', { timeout: 30_000 });
  await around.click();
  await expect(view().getByRole('application', { name: '3D view' })).toBeVisible();
  await expect(around).toHaveCount(0);

  await shell().getByRole('radio', { name: 'Plan', exact: true }).click();
  await runTool(shell(), 'Plant');
  await expect(shell().getByText('Click where the plant goes')).toBeVisible();
});

test('with the Desk on, the tools at the foot keep clear of the open thread in smaller windows, and a home with two floors has its floor button', async () => {
  fs.writeFileSync(file(), JSON.stringify(twoFloors()));
  const { foot } = await startOnDesk();
  const thread = shell().locator('.dock.right');
  await expect(thread).toBeVisible();
  for (const width of [1304, 1087, 787, 720]) {
    await shell().setViewportSize({ width, height: 860 });
    // Every tool there is stands whole beside the thread, and all the furniture is behind the last one.
    await expect.poll(async () => {
      const over = (await thread.boundingBox())!.x, bar = (await foot.boundingBox())!, last = (await foot.getByRole('button', { name: 'Furniture' }).boundingBox())!;
      return { clear: bar.x + bar.width <= over, whole: last.x + last.width <= bar.x + bar.width, inside: bar.x >= 0 };
    }, { message: `${width} px wide` }).toEqual({ clear: true, whole: true, inside: true });
    await shot(`rooms-beside-thread-${width}.png`);
  }
  await foot.getByRole('button', { name: 'Furniture' }).click();
  await expect(shell().getByRole('menuitem', { name: 'Plant' })).toBeVisible();
  await shell().keyboard.press('Escape');

  await shell().setViewportSize({ width: 1304, height: 860 });
  // The bar lays its tools out anew for the wider window first.
  await expect.poll(async () => (await foot.getByRole('button').count())).toBe(13);
  await shell().waitForTimeout(500);
  await barTools(shell()).getByRole('button', { name: 'Level: Ground floor' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'First floor' }).click();
  await expect(barTools(shell()).getByRole('button', { name: 'Level: First floor' })).toBeVisible();
  await expect(plan()).toContainText('Landing');
});
