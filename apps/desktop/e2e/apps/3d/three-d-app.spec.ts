import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { barTools, deskFrom, launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';
import { KEPT_OPEN } from './kept-open';

type Obj = { id: string; name: string; kind: string; at: number[]; turn: number[]; scale: number[]; hidden?: boolean; material?: { colour: string; metal: number; rough: number }; light?: { type: string; power: number } };
type Scene = { version: 1; camera?: string; objects: Obj[] };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const folder = () => path.join(userData, 'workspace', 'scene', 'Studio');
const file = () => path.join(folder(), 'Still life.json');
const STARTER = {
  version: 1, world: { colour: '#30343c', strength: 1 }, camera: 'camera',
  objects: [
    { id: 'cube', name: 'Cube', kind: 'cube', at: [0, 0, 1], turn: [0, 0, 0], scale: [1, 1, 1], material: { colour: '#c8c8c8', metal: 0, rough: 0.5 } },
    { id: 'light', name: 'Light', kind: 'light', at: [4.1, 1, 5.9], turn: [0, 0, 0], scale: [1, 1, 1], light: { type: 'point', power: 1000, colour: '#ffffff' } },
    { id: 'camera', name: 'Camera', kind: 'camera', at: [7.4, -6.9, 5], turn: [68.4, 0, 47], scale: [1, 1, 1], camera: { lens: 50 } },
  ],
};
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-scene-'));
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
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Scene;
const object = (name: string) => saved().objects.find((o) => o.name === name);
const view = (): Locator => shell().getByRole('region', { name: '3D: Still life' });
const canvas = (): Locator => view().getByRole('application', { name: '3D view' });
const outliner = (): Locator => shell().getByRole('navigation', { name: 'In this scene' });
const inspector = (): Locator => shell().locator('.scene-inspector');
/** One of Scene's ways of working, and a tool of the bar. */
const part = (name: 'Build' | 'Look' | 'Animate' | 'Render') => shell().getByRole('radiogroup', { name: 'Work on' }).getByRole('radio', { name, exact: true }).click();
const tool = (name: string) => barTools(shell()).or(shell().locator('.scene-tools')).getByRole('button', { name, exact: true }).first();
/** The place, turn and scale as numbers to type: put away until asked for. */
const numbers = async () => { const x = inspector().getByLabel('Place X'); if (!(await x.isVisible())) await inspector().getByText('Exact numbers').click(); };
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(replies: ModelReply[] = [], env: Record<string, string> = {}): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, stored: KEPT_OPEN, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('3D');
  await shell().keyboard.press('Enter');
  // 3D opens on the scene there is, its name at the top.
  await expect(canvas()).toBeVisible();
}

test('a scene is objects, a light and a camera: choose one, then move, turn and scale it with G, R and S as in Blender', async () => {
  await start();
  await expect(outliner().getByRole('button', { name: /^(Cube|Light|Camera), / })).toHaveCount(3);
  await expect(inspector()).toContainText('This scene');
  await shot('01-starter.png');

  // A click in the middle of the view chooses the cube (the view frames it when the scene opens).
  const box = (await canvas().boundingBox())!;
  await shell().mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(inspector().getByLabel('Name', { exact: true })).toHaveValue('Cube');
  await expect(outliner().getByRole('button', { name: 'Cube, cube' })).toHaveAttribute('aria-pressed', 'true');
  await shot('02-chosen.png');

  // G, X, 2, Enter: two metres along x.
  await shell().keyboard.press('g');
  await expect(view().getByLabel('Changing')).toContainText('Move');
  await shell().keyboard.press('x');
  await shell().keyboard.type('2');
  await expect(view().getByLabel('Changing')).toContainText('Move along X: 2, 0, 0 m');
  await shell().keyboard.press('Enter');
  await expect.poll(() => object('Cube')?.at).toEqual([2, 0, 1]);
  // R, Z, 45: a turn about z; S, 0.5: half the size, staying where it is.
  await shell().keyboard.press('r');
  await shell().keyboard.press('z');
  await shell().keyboard.type('45');
  await shell().keyboard.press('Enter');
  await expect.poll(() => object('Cube')?.turn).toEqual([0, 0, 45]);
  await shell().keyboard.press('s');
  await shell().keyboard.type('0.5');
  await shell().keyboard.press('Enter');
  await expect.poll(() => object('Cube')?.scale).toEqual([0.5, 0.5, 0.5]);
  expect(object('Cube')?.at).toEqual([2, 0, 1]);
  await shot('03-moved.png');
  // Escape puts it back where it was.
  await shell().keyboard.press('g');
  await shell().keyboard.press('z');
  await shell().keyboard.type('3');
  await shell().keyboard.press('Escape');
  await expect(view().getByLabel('Changing')).toHaveCount(0);
  expect(object('Cube')?.at).toEqual([2, 0, 1]);
  await numbers();
  await expect(inspector().getByLabel('Place X')).toHaveValue('2');

  // Ctrl+Z takes back the scale, then the turn.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => object('Cube')?.scale).toEqual([1, 1, 1]);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => object('Cube')?.turn).toEqual([0, 0, 0]);
});

test('Shift+A adds, Shift+D copies, H hides and X deletes; the Inspector sets materials and lights; Lit, the camera view and F12 picture', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();

  // Shift+A: the Add menu where the pointer is.
  await shell().keyboard.press('Shift+A');
  await shell().getByRole('menuitem', { name: 'Sphere' }).click();
  await expect(outliner().getByRole('button', { name: 'Sphere, sphere' })).toBeVisible();
  await expect.poll(() => object('Sphere')?.kind).toBe('sphere');
  await expect(inspector().getByLabel('Name', { exact: true })).toHaveValue('Sphere');
  await numbers();
  // A shiny gold ball, standing beside the cube.
  await inspector().getByLabel('Place X').fill('-2.5');
  await inspector().getByLabel('Color', { exact: true }).fill('#d4a017');
  await inspector().getByLabel('Metal').fill('1');
  await inspector().getByLabel('Rough').fill('0.25');
  await expect.poll(() => object('Sphere')?.material).toEqual({ colour: '#d4a017', metal: 1, rough: 0.25 });
  expect(object('Sphere')?.at[0]).toBe(-2.5);

  // Shift+D: a copy, named as Blender names it, following the pointer until Enter.
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Shift+D');
  await shell().keyboard.press('y');
  await shell().keyboard.type('3');
  await shell().keyboard.press('Enter');
  await expect.poll(() => object('Sphere.001')?.at).toEqual([-2.5, Math.round((object('Sphere')!.at[1]! + 3) * 100) / 100, 1]);
  // H hides it; X deletes it, and Ctrl+Z brings it back.
  await shell().keyboard.press('h');
  await expect.poll(() => object('Sphere.001')?.hidden).toBe(true);
  await outliner().getByRole('button', { name: 'Show Sphere.001' }).click();
  await expect.poll(() => object('Sphere.001')?.hidden).toBeUndefined();
  await outliner().getByRole('button', { name: 'Sphere.001, sphere' }).click();
  await shell().keyboard.press('x');
  await expect.poll(() => object('Sphere.001')).toBeUndefined();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => object('Sphere.001')?.kind).toBe('sphere');

  // The light: stronger and warm.
  await outliner().getByRole('button', { name: 'Light, light' }).click();
  await inspector().getByLabel('Power (W)').fill('1500');
  await expect.poll(() => object('Light')?.light?.power).toBe(1500);

  // Lit, the scene's own lights, is how it starts; Z goes to plain shapes and back. 0 looks through the camera.
  await part('Look');
  await expect(tool('Lit')).toHaveAttribute('aria-pressed', 'true');
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('z');
  await expect(tool('Lit')).toHaveAttribute('aria-pressed', 'false');
  await shell().keyboard.press('z');
  await expect(tool('Lit')).toHaveAttribute('aria-pressed', 'true');
  await view().locator('.scene-stage').focus();
  await shot('04-lit.png');
  await shell().keyboard.press('0');
  await expect(view().locator('.scene-status')).toContainText('Through Camera');
  await shot('05-through-camera.png');

  // F12: a picture through the camera, saved with the scene's files.
  await shell().keyboard.press('F12');
  const picture = path.join(folder(), 'Still life files', 'Still life.png');
  await expect.poll(() => fs.existsSync(picture)).toBe(true);
  const png = fs.readFileSync(picture);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.length).toBeGreaterThan(2000);
  if (process.env.MOBIUS_SCREENS) fs.copyFileSync(picture, path.join(process.env.MOBIUS_SCREENS, '06-picture.png'));
  await expect(shell().getByRole('status').filter({ hasText: 'Saved Still life.png' })).toBeVisible();
});

test('Move, Turn and Size in the bar: a drag moves the cube along the floor, turns it and sizes it; a material is one click, and a slider\'s drag one undo', async () => {
  await start();
  const box = (await canvas().boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const drag = async (dx: number, dy: number) => {
    await shell().mouse.move(at.x, at.y);
    await shell().mouse.down();
    await shell().mouse.move(at.x + dx, at.y + dy, { steps: 6 });
    await shell().mouse.up();
  };
  // With Size, the cube under the pointer grows with the drag; its proportions are kept.
  await tool('Size').click();
  await drag(60, 0);
  await expect.poll(() => object('Cube')?.scale[0]).toBeCloseTo(1.35, 1);
  expect(new Set(object('Cube')!.scale).size).toBe(1);
  // Turn goes round the upright; Move stays on the floor.
  await tool('Turn').click();
  await drag(60, 0);
  await expect.poll(() => object('Cube')?.turn).toEqual([0, 0, 30]);
  await tool('Move').click();
  await drag(80, 0);
  await expect.poll(() => Math.hypot(object('Cube')!.at[0]!, object('Cube')!.at[1]!)).toBeGreaterThan(0.2);
  expect(object('Cube')!.at[2]).toBe(1);
  // One undo for each drag, and a press that does not move only chooses.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => object('Cube')?.at).toEqual([0, 0, 1]);
  await drag(0, 0);
  await expect(view().getByLabel('Changing')).toHaveCount(0);
  expect(object('Cube')?.at).toEqual([0, 0, 1]);
  // Select again: a drag on the cube turns the view and leaves the cube be.
  await tool('Select').click();
  await drag(40, 10);
  expect(object('Cube')?.at).toEqual([0, 0, 1]);

  // Brass at a click; then a slider's changes in one go are one step back.
  await inspector().getByRole('button', { name: 'Brass' }).click();
  await expect.poll(() => object('Cube')?.material).toEqual({ colour: '#b08a45', metal: 1, rough: 0.3 });
  await inspector().getByLabel('Rough').focus();
  for (let i = 0; i < 4; i++) await shell().keyboard.press('ArrowRight');
  await expect.poll(() => object('Cube')?.material?.rough).toBe(0.5);
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => object('Cube')?.material?.rough).toBe(0.3);
});

/** 3D with the Desk on, on the scene there is, with Mobius put away. */
async function startOnDesk(): Promise<void> {
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData });
  await shell().getByRole('button', { name: 'Close Mobius' }).click();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Still life');
  await shell().getByRole('option', { name: /^Still life/ }).first().click();
  await expect(canvas()).toBeVisible({ timeout: 15_000 });
}

test('with the Desk on, the tools stand over the view, the card has the finish and the light, and every tool is a press away', async () => {
  await startOnDesk();
  const capsule = view().getByRole('toolbar', { name: 'Tools' }), foot = view().getByRole('toolbar', { name: 'The view' });
  const card = shell().getByRole('complementary', { name: 'Inspector' });
  // Nothing chosen, nothing beside the view; no ways of working in the bar.
  await expect(card).toBeHidden();
  await expect(shell().getByRole('radiogroup', { name: 'Work on' })).toHaveCount(0);
  // The scene opens as its camera sees it: the cube is in the middle.
  const box = (await canvas().boundingBox())!, at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await capsule.getByRole('button', { name: 'Move', exact: true }).click();
  await shell().mouse.click(at.x, at.y);
  await expect(card.getByRole('heading', { name: 'Cube' })).toBeVisible();
  await card.getByRole('button', { name: 'Brass' }).click();
  await expect(card.getByText('Brass', { exact: true })).toBeVisible();
  await expect.poll(() => object('Cube')?.material).toEqual({ colour: '#b08a45', metal: 1, rough: 0.3 });
  await expect(card.getByLabel('Time')).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, '3d-card.png') }); }
  // The rest of the settings, and back.
  await expect(card.getByRole('slider', { name: 'Glass' })).toBeHidden();
  await card.getByRole('button', { name: 'All settings' }).click();
  await expect(card.getByRole('slider', { name: 'Glass' })).toBeVisible();
  await card.getByRole('button', { name: 'Fewer settings' }).click();
  // Its upright arrow moves it up and nowhere else, in one step to take back.
  const up = (await view().locator('.scene-arrows g[data-axis="2"] path').boundingBox())!;
  await shell().mouse.move(up.x + up.width / 2, up.y + up.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(up.x + up.width / 2 + 30, up.y - 60, { steps: 6 });
  await expect(view().getByLabel('Changing')).toContainText('Move along Z');
  await shell().mouse.up();
  await expect.poll(() => object('Cube')!.at[2]).toBeGreaterThan(1.1);
  expect(object('Cube')!.at.slice(0, 2)).toEqual([0, 0]);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => object('Cube')?.at).toEqual([0, 0, 1]);
  // The four ways of working beside the capsule, kept at the side, and Animate's timeline.
  await capsule.getByRole('button', { name: 'Tools', exact: true }).click();
  await shell().getByRole('dialog', { name: 'Tools' }).getByRole('button', { name: 'Keep it open at the side' }).click();
  await shell().getByRole('radio', { name: 'Animate' }).click();
  await expect(view().getByRole('group', { name: 'Timeline' })).toBeVisible();
  await expect(shell().getByRole('button', { name: 'Make a character' })).toBeVisible();
  await view().getByRole('button', { name: 'Put the timeline away' }).click();
  await expect(view().getByRole('group', { name: 'Timeline' })).toHaveCount(0);
  await capsule.getByRole('button', { name: 'Tools', exact: true }).click();
  await expect(shell().getByRole('radio', { name: 'Animate' })).toHaveCount(0);
  // The objects by name, with more to add at their end.
  await capsule.getByRole('button', { name: 'Objects' }).click();
  await outliner().getByRole('button', { name: 'Add something' }).click();
  await shell().getByRole('menuitem', { name: 'Sphere' }).click();
  await expect.poll(() => object('Sphere')?.kind).toBe('sphere');
  // Editing brings its own tools into the capsule, and Done leaves it.
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Tab');
  await expect(capsule.getByRole('button', { name: 'Extrude' })).toBeVisible();
  await capsule.getByRole('button', { name: 'Done' }).click();
  await expect(capsule.getByRole('button', { name: 'Extrude' })).toHaveCount(0);
  await foot.getByRole('button', { name: 'Take the picture' }).click();
  await expect.poll(() => fs.existsSync(path.join(folder(), 'Still life files')) && fs.readdirSync(path.join(folder(), 'Still life files')).some((f) => f.endsWith('.png'))).toBe(true);
});

test('with the Desk on, sculpting, finishing, a model from a picture and the light each have their place, in a small window too', async () => {
  await startOnDesk();
  const capsule = view().getByRole('toolbar', { name: 'Tools' }), card = shell().getByRole('complementary', { name: 'Inspector' });
  const box = (await canvas().boundingBox())!, at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await shell().mouse.click(at.x, at.y);
  await expect(card.getByRole('heading', { name: 'Cube' })).toBeVisible();
  // The card kept at the side has everything at once, and stays when nothing is chosen.
  await card.getByRole('button', { name: 'Keep open at the side' }).click();
  await numbers();
  await expect(inspector().getByLabel('Place Z')).toHaveValue('1');
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Alt+a');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Keep open at the side' }).click();
  // Sculpting: its brush and Done in the capsule.
  await shell().mouse.click(at.x, at.y);
  await runTool(shell(), 'Sculpt');
  await expect(capsule.getByRole('button', { name: 'Brush', exact: true })).toBeVisible();
  await expect(capsule.getByRole('button', { name: 'Move', exact: true })).toHaveCount(0);
  await capsule.getByRole('button', { name: 'Done' }).click();
  await expect(capsule.getByRole('button', { name: 'Move', exact: true })).toBeVisible();
  // Finish and Make a model come when they are asked for, and go when they are put away.
  await capsule.getByRole('button', { name: 'Tools', exact: true }).click();
  await shell().getByRole('radio', { name: 'Render' }).click();
  await shell().getByRole('dialog', { name: 'Tools' }).getByRole('button', { name: 'Finish this shot' }).click();
  await expect(card.getByRole('tab', { name: 'Finish' })).toHaveAttribute('aria-selected', 'true');
  await card.getByRole('button', { name: 'Hide the inspector' }).click();
  await expect(card.getByRole('tab')).toHaveCount(0);
  await barTools(shell()).getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('menuitem', { name: /^Model from a picture/ }).click();
  await expect(card.getByRole('tab', { name: 'Make a model' })).toHaveAttribute('aria-selected', 'true');
  await card.getByRole('button', { name: 'Hide the inspector' }).click();
  // The light, with nothing chosen.
  await runTool(shell(), 'Light and sky');
  await expect(card.getByRole('group', { name: 'Time and weather' })).toBeVisible();
  await card.getByRole('button', { name: 'Hide the inspector' }).click();
  // A small window: the same tools along the foot, clear of the picture's button.
  await resizeWindow(mobius!.app, 720, 700);
  const tools = (await capsule.boundingBox())!, foot = (await view().getByRole('toolbar', { name: 'The view' }).boundingBox())!;
  expect(tools.width).toBeGreaterThan(tools.height);
  expect(tools.x + tools.width).toBeLessThanOrEqual(foot.x);
});

test('the objects at the left can be found by name, and Ctrl+K finds Scene\'s own tools', async () => {
  await start();
  await outliner().getByRole('searchbox', { name: 'Find an object' }).fill('cam');
  await expect(outliner().getByRole('button', { name: 'Camera, camera' })).toBeVisible();
  await expect(outliner().getByRole('button', { name: 'Cube, cube' })).toHaveCount(0);
  await outliner().getByRole('searchbox', { name: 'Find an object' }).fill('');
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await runTool(shell(), 'Duplicate');
  await expect(outliner().getByRole('button', { name: 'Cube.001, cube' })).toBeVisible();
});

test('glTF out and in: the scene exported as one .glb with its files, and brought back in beside itself', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await inspector().getByLabel('Color', { exact: true }).fill('#3366ff');
  await expect.poll(() => object('Cube')?.material?.colour).toBe('#3366ff');

  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await shell().getByRole('menuitem', { name: /^Export glTF \(\.glb\)/ }).click();
  const glb = path.join(folder(), 'Still life files', 'Still life.glb');
  await expect.poll(() => fs.existsSync(glb)).toBe(true);
  const bytes = fs.readFileSync(glb);
  expect(bytes.subarray(0, 4).toString()).toBe('glTF');
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString()) as { nodes: { name: string }[]; extensionsUsed?: string[] };
  expect(json.nodes.map((n) => n.name)).toEqual(['Cube', 'Light', 'Camera']);
  expect(json.extensionsUsed).toContain('KHR_lights_punctual');
  // Exported again, it takes the old file's place.
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await shell().getByRole('menuitem', { name: /^Export glTF \(\.glb\)/ }).click();
  await shell().waitForTimeout(500);
  expect(fs.readdirSync(path.join(folder(), 'Still life files')).filter((f) => f.endsWith('.glb'))).toEqual(['Still life.glb']);

  // Brought in: a mesh, a light and a camera beside the ones there, the mesh in its colour, where the cube was.
  await shell().locator('input[aria-label="glTF file to bring in"]').setInputFiles(glb);
  await expect(outliner().getByRole('button', { name: 'Cube.001, mesh' })).toBeVisible();
  await expect.poll(() => object('Cube.001')?.at).toEqual([0, 0, 1]);
  expect(object('Cube.001')?.material?.colour).toBe('#3366ff');
  expect(object('Light.001')?.light?.power).toBeCloseTo(1000, 2);
  expect(object('Camera.001')?.kind).toBe('camera');
  await expect(shell().getByRole('status').filter({ hasText: 'Brought in 3 objects' })).toBeVisible();
  await shot('07-brought-in.png');
});

test('Edit mode (Tab): choose a face, extrude it with E, move corners with G, merge and delete, then back to objects', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Tab');
  const status = () => view().locator('.scene-status');
  await expect(status()).toContainText('Edit mode · 0 of 8 corners chosen');
  await expect(inspector()).toContainText('Editing Cube');
  await shot('08-edit-mode.png');

  // From above (7), faces (3): a click in the middle chooses the top face.
  await shell().keyboard.press('7');
  await shell().keyboard.press('3');
  await expect(status()).toContainText('0 of 6 faces chosen');
  const box = (await canvas().boundingBox())!;
  await shell().mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(status()).toContainText('1 of 6 faces chosen');
  // The cube only becomes a mesh once something changes.
  expect(object('Cube')?.kind).toBe('cube');

  // E, 1, Enter: pulled one metre up on new walls; the walls lie in the sides' planes, so it is a taller box.
  await shell().keyboard.press('e');
  await expect(view().getByLabel('Changing')).toContainText('along the normal');
  await shell().keyboard.type('1');
  await shell().keyboard.press('Enter');
  const mesh = () => (object('Cube') as unknown as { kind: string; mesh?: { positions: number[]; indices: number[] } });
  await expect.poll(() => mesh().kind).toBe('mesh');
  const zs = () => mesh().mesh!.positions.filter((_, i) => i % 3 === 2);
  expect(Math.max(...zs())).toBe(2);
  expect(mesh().mesh!.positions.length / 3).toBe(12);
  await expect(status()).toContainText('1 of 6 faces chosen');
  // G, X, 0.5: the new top slides half a metre along x.
  await shell().keyboard.press('g');
  await shell().keyboard.press('x');
  await shell().keyboard.type('0.5');
  await shell().keyboard.press('Enter');
  await expect.poll(() => Math.max(...mesh().mesh!.positions.filter((_, i) => i % 3 === 0))).toBe(1.5);
  // A drag turns the view without changing what is chosen.
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height * 0.6);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.45, { steps: 8 });
  await shell().mouse.up();
  await expect(status()).toContainText('1 of 8 faces chosen');
  await shot('09-extruded.png');

  // M merges the top's four corners into one: a point.
  await shell().keyboard.press('m');
  await expect.poll(() => mesh().mesh!.positions.length / 3).toBe(9);
  // Corners (1), A for all, then X deletes them all: nothing left, so the object goes.
  await shell().keyboard.press('1');
  await shell().keyboard.press('a');
  await expect(status()).toContainText('9 of 9 corners chosen');
  await shell().keyboard.press('x');
  await expect.poll(() => object('Cube')).toBeUndefined();
  await expect(status()).not.toContainText('Edit mode');
  // Ctrl+Z brings it back; Tab, then Tab again, goes into and out of Edit mode.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => mesh()?.mesh?.positions.length).toBe(27);
  await outliner().getByRole('button', { name: 'Cube, mesh' }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Tab');
  await expect(status()).toContainText('Edit mode');
  await shell().keyboard.press('Tab');
  await expect(status()).not.toContainText('Edit mode');
});

test('modifiers: subdivision from the bar, a mirror and an array go on the list, one can be left out, and Apply makes them part of the mesh', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await view().locator('.scene-stage').focus();
  type Mods = { modifiers?: Record<string, unknown>[]; kind: string; mesh?: { positions: number[] } };
  const cube = () => object('Cube') as unknown as Mods;
  // The bar's Add modifier adds Subdivision surface at level 1; the Inspector takes it to 2.
  await tool('Add modifier').click();
  await shell().getByRole('menuitem', { name: /^Subdivision surface/ }).click();
  await expect.poll(() => cube().modifiers).toEqual([{ type: 'subdivide', levels: 1 }]);
  const mods = () => inspector().getByRole('group', { name: 'Modifiers' });
  await expect(mods().getByRole('group', { name: 'Subdivision surface modifier' })).toBeVisible();
  await mods().getByLabel('Levels').fill('2');
  await expect.poll(() => cube().modifiers).toEqual([{ type: 'subdivide', levels: 2 }]);
  await inspector().getByRole('switch', { name: 'Shade smooth' }).click();
  await shot('10-subdivided.png');

  // The same menu adds an array; its count goes up to 3.
  await tool('Add modifier').click();
  await shell().getByRole('menuitem', { name: /^Array/ }).click();
  await expect.poll(() => cube().modifiers?.length).toBe(2);
  const arrayCard = mods().getByRole('group', { name: 'Array modifier' });
  await arrayCard.getByLabel('Count').fill('3');
  await expect.poll(() => cube().modifiers?.[1]).toEqual({ type: 'array', count: 3, offset: [1, 0, 0] });
  // Moved up, the copies are made first and then rounded together.
  await arrayCard.getByRole('button', { name: 'Move Array up' }).click();
  await expect.poll(() => cube().modifiers?.map((m) => m.type)).toEqual(['array', 'subdivide']);
  await shell().keyboard.press('Home');
  await shot('11-array.png');

  // The Inspector's Add puts a mirror at the bottom, across y as well as x.
  await mods().getByRole('button', { name: 'Add ▾' }).click();
  await shell().getByRole('menuitem', { name: /^Mirror/ }).click();
  const mirrorCard = mods().getByRole('group', { name: 'Mirror modifier' });
  await mirrorCard.getByRole('button', { name: 'Mirror across Y' }).click();
  await expect.poll(() => cube().modifiers?.[2]).toEqual({ type: 'mirror', axes: [true, true, false], merge: true });
  // The eye leaves it out for now; then it is taken away.
  await mirrorCard.getByRole('button', { name: 'Stop using Mirror' }).click();
  await expect.poll(() => cube().modifiers?.[2]?.on).toBe(false);
  await mirrorCard.getByRole('button', { name: 'Remove Mirror' }).click();
  await expect.poll(() => cube().modifiers?.length).toBe(2);

  // Apply on the array: three cubes' corners in the mesh, the subdivision still on the list.
  await arrayCard.getByRole('button', { name: 'Apply' }).click();
  await expect.poll(() => cube()?.kind).toBe('mesh');
  expect(cube().mesh!.positions.length / 3).toBe(24);
  expect(cube().modifiers).toEqual([{ type: 'subdivide', levels: 2 }]);
  await shot('12-applied.png');
  // Ctrl+Z takes the Apply back.
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => cube()?.kind).toBe('cube');
  expect(cube().modifiers?.map((m) => m.type)).toEqual(['array', 'subdivide']);
});

test('animation: I keys the cube at frame 1, a move at frame 40 keys that frame by itself, and the timeline plays it back', async () => {
  await start();
  type Animated = { at: number[]; keys?: { frame: number; at: number[]; ease?: string }[] };
  const cube = () => object('Cube') as unknown as Animated;
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await view().locator('.scene-stage').focus();
  const timeline = () => view().getByRole('group', { name: 'Timeline' });
  // The timeline is there while animating, and the view has the room the rest of the time.
  await expect(timeline()).toHaveCount(0);
  await part('Animate');
  await numbers();
  await view().locator('.scene-stage').focus();
  await expect(timeline().getByLabel('Frame', { exact: true })).toHaveValue('1');

  // I: a key at frame 1.
  await shell().keyboard.press('i');
  await expect.poll(() => cube().keys?.map((k) => k.frame)).toEqual([1]);
  await expect(inspector().getByRole('group', { name: 'Animation' })).toContainText('1 key');

  // Frame 40, then G X 4: the move keys frame 40 by itself.
  await timeline().getByLabel('Frame', { exact: true }).fill('40');
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('g');
  await shell().keyboard.press('x');
  await shell().keyboard.type('4');
  await shell().keyboard.press('Enter');
  await expect.poll(() => cube().keys?.map((k) => [k.frame, k.at[0]])).toEqual([[1, 0], [40, 4]]);
  // The file keeps where it was last seen apart from the keys; the Inspector shows it where it is at this frame.
  await expect(inspector().getByLabel('Place X')).toHaveValue('4');
  await shell().keyboard.press('Home');
  await shot('13-keyed.png');

  // Left steps back a frame: part way, eased, so nearly there. Down goes back to the key before; Up to the next.
  await shell().keyboard.press('ArrowLeft');
  await expect(timeline().getByLabel('Frame', { exact: true })).toHaveValue('39');
  const x39 = Number(await inspector().getByLabel('Place X').inputValue());
  expect(x39).toBeGreaterThan(3.9);
  expect(x39).toBeLessThan(4);
  await shell().keyboard.press('ArrowDown');
  await expect(timeline().getByLabel('Frame', { exact: true })).toHaveValue('1');
  await expect(inspector().getByLabel('Place X')).toHaveValue('0');
  await shell().keyboard.press('ArrowUp');
  await expect(timeline().getByLabel('Frame', { exact: true })).toHaveValue('40');

  // Straight from frame 1: halfway in frames is halfway in metres.
  await shell().keyboard.press('ArrowDown');
  await inspector().getByRole('radio', { name: 'Straight' }).click();
  await expect.poll(() => cube().keys?.[0]?.ease).toBe('linear');
  await timeline().getByLabel('Frame', { exact: true }).fill('20.5');
  await expect(timeline().getByLabel('Frame', { exact: true })).toHaveValue('21');
  await expect(inspector().getByLabel('Place X')).toHaveValue(String(Math.round((4 * 20) / 39 * 1000) / 1000));

  // Space plays: the frame moves on by itself; Space again stops it.
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Space');
  await expect(timeline().getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect.poll(async () => Number(await timeline().getByLabel('Frame', { exact: true }).inputValue())).toBeGreaterThan(25);
  await shot('14-playing.png');
  await shell().keyboard.press('Space');
  await expect(timeline().getByRole('button', { name: 'Play' })).toBeVisible();

  // Alt+I at frame 40 takes that key away.
  await timeline().getByRole('button', { name: 'Go to the end' }).click();
  await timeline().getByLabel('Frame', { exact: true }).fill('40');
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Alt+i');
  await expect.poll(() => cube().keys?.map((k) => k.frame)).toEqual([1]);
});

test('on Windows, where the window cannot make MP4, the film of the animation is an MP4 from the system’s own encoders: every frame drawn through the camera', async () => {
  const doc = structuredClone(STARTER) as unknown as { animation?: object; objects: { keys?: object[] }[] };
  doc.animation = { fps: 24, start: 1, end: 12 };
  doc.objects[0]!.keys = [{ frame: 1, at: [-1, 0, 1], turn: [0, 0, 0], scale: [1, 1, 1] }, { frame: 12, at: [1, 0, 1], turn: [0, 0, 45], scale: [1, 1, 1] }];
  fs.writeFileSync(file(), JSON.stringify(doc));
  await start();
  await expect(outliner().getByRole('button', { name: /^(Cube|Light|Camera), / })).toHaveCount(3);
  // A stand-in for the shell's encoders (Media Foundation is Windows' own), keeping how many colours each frame has.
  await shell().evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
    // A window whose own recorder cannot make MP4 (the system's encoders are only for that).
    const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime: string) => !mime.startsWith('video/mp4') && real(mime);
    const got = { shape: null as unknown, frames: [] as number[], colours: [] as number[] };
    (window as unknown as { got: typeof got }).got = got;
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = {
      open: async (shape: unknown) => { got.shape = shape; return { ok: true, id: 1 }; },
      frame: async (_id: number, at: number, jpeg: Uint8Array) => {
        got.frames.push(at);
        const picture = await createImageBitmap(new Blob([jpeg as BlobPart])), g = new OffscreenCanvas(picture.width, picture.height).getContext('2d')!;
        g.drawImage(picture, 0, 0);
        const rgba = g.getImageData(0, 0, picture.width, picture.height).data;
        const seen = new Set<number>();
        for (let i = 0; i < rgba.length; i += 4 * 997) seen.add((rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!);
        got.colours.push(seen.size);
      },
      sound: async () => undefined,
      finish: async () => new TextEncoder().encode('MP4 from the system'.padEnd(2000, '.')),
      cancel: async () => undefined,
    };
  });
  const films = () => (fs.existsSync(path.join(folder(), 'Still life files')) ? fs.readdirSync(path.join(folder(), 'Still life files')).filter((f) => f === 'Still life.mp4') : []);
  await expect(async () => {
    if (films().length) return;
    await view().locator('.scene-stage').focus();
    await shell().keyboard.press('Control+F12');
    await expect.poll(films, { timeout: 3_000 }).toHaveLength(1);
  }).toPass({ timeout: 20_000 });
  const got = await shell().evaluate(() => (window as unknown as { got: { shape: { width: number; height: number; fps: number }; frames: number[]; colours: number[] } }).got);
  expect(got.shape).toMatchObject({ width: 1920, height: 1080, fps: 24 });
  expect(got.frames).toHaveLength(12);
  // Each frame is the lit scene, not a blank read of the WebGL canvas.
  expect(Math.min(...got.colours)).toBeGreaterThan(3);
});

test('a film of the animation (Ctrl+F12): recorded through the camera and kept with the scene’s files', async () => {
  // Half a second at 24 frames a second, the cube moving across.
  const doc = structuredClone(STARTER) as unknown as { animation?: object; objects: { keys?: object[] }[] };
  doc.animation = { fps: 24, start: 1, end: 12 };
  doc.objects[0]!.keys = [{ frame: 1, at: [-1, 0, 1], turn: [0, 0, 0], scale: [1, 1, 1] }, { frame: 12, at: [1, 0, 1], turn: [0, 0, 45], scale: [1, 1, 1] }];
  fs.writeFileSync(file(), JSON.stringify(doc));
  await start();
  // The canvas shows before the scene's file is read; a key pressed then finds no scene and does nothing (the cause
  // of this test's rare failures on CI). Wait for the scene's objects, as a person would see them.
  await expect(outliner().getByRole('button', { name: /^(Cube|Light|Camera), / })).toHaveCount(3);
  const films = () => (fs.existsSync(path.join(folder(), 'Still life files')) ? fs.readdirSync(path.join(folder(), 'Still life files')).filter((f) => /^Still life\.(webm|mp4)$/.test(f)) : []);
  // Ctrl+F12 only counts with the keys in the view. On CI the press was sometimes lost (the view drawn again as the
  // scene loads), and a half-second film can come and go between two looks for "Filming". So: press again only while
  // neither the film nor "Filming" has shown, and count either as the film having started.
  const started = async () => films().length > 0 || (await view().getByLabel('Filming').count()) > 0;
  await expect(async () => {
    if (await started()) return;
    await view().locator('.scene-stage').focus();
    await shell().keyboard.press('Control+F12');
    await expect.poll(started, { timeout: 3_000 }).toBe(true);
  }).toPass({ timeout: 20_000 });
  await expect.poll(films, { timeout: 15_000 }).toHaveLength(1);
  // The file is there a moment before its bytes are.
  await expect.poll(() => fs.statSync(path.join(folder(), 'Still life files', films()[0]!)).size, { timeout: 15_000 }).toBeGreaterThan(1000);
  const film = fs.readFileSync(path.join(folder(), 'Still life files', films()[0]!));
  expect(film.length).toBeGreaterThan(1000);
  if (process.env.MOBIUS_SCREENS) fs.writeFileSync(path.join(process.env.MOBIUS_SCREENS, `15-film.${films()[0]!.split('.').pop()}`), film);
  await expect(view().getByLabel('Filming')).toHaveCount(0);
  await expect(shell().getByRole('status').filter({ hasText: 'Saved Still life.' })).toBeVisible();
  // Render has the film, and sends one to Video too.
  await part('Render');
  await expect(tool('Film')).toBeEnabled();
  await expect(tool('Send to Video')).toBeVisible();
});

/** A checked PNG, `n` squares across, made here so the test needs no file of its own. */
function checkerPng(size = 128, n = 8): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let x = 0; x < size; x++) {
      const on = (Math.floor((x * n) / size) + Math.floor((y * n) / size)) % 2 === 0;
      row.set(on ? [240, 122, 32] : [250, 250, 245], 1 + x * 3);
    }
    rows.push(row);
  }
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'ascii');
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

test('a picture on a material: kept with the scene’s files, drawn over the cube, and carried into glTF and back', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  const png = path.join(userData, 'checks.png');
  fs.writeFileSync(png, checkerPng());
  // Wait for the chooser: on Windows an unclaimed click opens the real file dialog, which holds the window.
  const chooser = shell().waitForEvent('filechooser');
  await inspector().getByRole('button', { name: 'Add a picture…' }).click();
  await (await chooser).setFiles(png);
  type Mat = { material?: { colour: string; texture?: string } };
  const mat = () => (object('Cube') as unknown as Mat).material;
  await expect.poll(() => mat()?.texture).toMatch(/checks\.png$/);
  // A grey cube turns white, so the picture shows its own colours.
  expect(mat()?.colour).toBe('#ffffff');
  expect(fs.existsSync(path.join(folder(), decodeURIComponent(mat()!.texture!)))).toBe(true);
  await expect(inspector().getByText('checks.png')).toBeVisible();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('z');
  await shell().waitForTimeout(500);
  await shot('16-picture.png');

  // glTF: out with the picture inside, and back in with it kept beside the scene again.
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await shell().getByRole('menuitem', { name: /^Export glTF \(\.glb\)/ }).click();
  const glb = path.join(folder(), 'Still life files', 'Still life.glb');
  await expect.poll(() => fs.existsSync(glb)).toBe(true);
  const bytes = fs.readFileSync(glb);
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString()) as { images?: { mimeType: string }[] };
  expect(json.images).toEqual([expect.objectContaining({ mimeType: 'image/png' })]);
  await shell().locator('input[aria-label="glTF file to bring in"]').setInputFiles(glb);
  await expect(outliner().getByRole('button', { name: 'Cube.001, mesh' })).toBeVisible();
  await expect.poll(() => (object('Cube.001') as unknown as Mat | undefined)?.material?.texture ?? '').toMatch(/\.png$/);
  await expect(shell().getByRole('status').filter({ hasText: 'with 1 picture' })).toBeVisible();

  // Remove picture takes it off; the colour stays.
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await inspector().getByRole('button', { name: 'Remove picture' }).click();
  await expect.poll(() => mat()?.texture).toBeUndefined();
});

test('Edit mode inset (I): the top face drawn in on a ring, then pulled up with E into a step', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Tab');
  await shell().keyboard.press('7');
  await shell().keyboard.press('3');
  const status = () => view().locator('.scene-status');
  const box = (await canvas().boundingBox())!;
  await shell().mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(status()).toContainText('1 of 6 faces chosen');
  // I, 0.25, Enter: a ring a quarter of a metre wide.
  await shell().keyboard.press('i');
  await expect(view().getByLabel('Changing')).toContainText('Inset');
  await shell().keyboard.type('0.25');
  await shell().keyboard.press('Enter');
  type Mesh = { kind: string; mesh?: { positions: number[]; faces?: number[] } };
  const mesh = () => object('Cube') as unknown as Mesh;
  await expect.poll(() => mesh().kind).toBe('mesh');
  expect(mesh().mesh!.positions.length / 3).toBe(12);
  expect(new Set(mesh().mesh!.faces).size).toBe(10);
  await expect(status()).toContainText('1 of 10 faces chosen');
  // E, 0.5: the inner square stands up half a metre.
  await shell().keyboard.press('e');
  await shell().keyboard.type('0.5');
  await shell().keyboard.press('Enter');
  await expect.poll(() => Math.max(...mesh().mesh!.positions.filter((_, i) => i % 3 === 2))).toBe(1.5);
  await shell().keyboard.press('Home');
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height * 0.6);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4, { steps: 8 });
  await shell().mouse.up();
  await shot('17-inset.png');
  expect(new Set(mesh().mesh!.faces).size).toBe(14);
});

test('Edit mode loop cut (Ctrl+R): a ring round the cube through the edge under the pointer, chosen, then moved up with G', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Tab');
  // The cube at the view's corner has the front, right and top.
  await view().getByRole('button', { name: 'View from' }).click();
  await shell().getByRole('menuitem', { name: /^Front/ }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('2');
  const status = () => view().locator('.scene-status');
  const box = (await canvas().boundingBox())!;
  // Along the middle, out from the center: the first edge met is the cube's upright left edge.
  for (let dx = 0; dx < box.width / 2; dx += 6) {
    await shell().mouse.click(box.x + box.width / 2 - dx, box.y + box.height / 2);
    if (/· 1 of 12 edges chosen/.test((await status().textContent()) ?? '')) break;
  }
  await expect(status()).toContainText('1 of 12 edges chosen');
  await shell().keyboard.press('Control+r');
  type Mesh = { kind: string; mesh?: { positions: number[]; faces?: number[] } };
  const mesh = () => object('Cube') as unknown as Mesh;
  await expect.poll(() => mesh().kind).toBe('mesh');
  expect(mesh().mesh!.positions.length / 3).toBe(12);
  expect(new Set(mesh().mesh!.faces).size).toBe(10);
  await expect(status()).toContainText('of 20 edges chosen');
  const zs = () => mesh().mesh!.positions.filter((_, i) => i % 3 === 2);
  const lo = Math.min(...zs()), hi = Math.max(...zs());
  expect(zs().filter((z) => Math.abs(z - (lo + hi) / 2) < 1e-6)).toHaveLength(4);
  // G, Z, 0.25: the new loop slides up a quarter of a metre.
  await shell().keyboard.press('g');
  await shell().keyboard.press('z');
  await shell().keyboard.type('0.25');
  await shell().keyboard.press('Enter');
  await expect.poll(() => zs().filter((z) => Math.abs(z - ((lo + hi) / 2 + 0.25)) < 1e-6).length).toBe(4);
  await shell().keyboard.press('Home');
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height * 0.6);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.45, { steps: 8 });
  await shell().mouse.up();
  await shot('18-loop-cut.png');
});

test('Edit mode, more: the knife cuts along a line drawn, faces are cut in four, a soft area follows, and the chosen faces become a shape of their own', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Tab');
  await view().getByRole('button', { name: 'View from' }).click();
  await shell().getByRole('menuitem', { name: /^Front/ }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Home');
  await shell().keyboard.press('3');
  const status = () => view().locator('.scene-status'), box = (await canvas().boundingBox())!, mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const mesh = () => (object('Cube') as { mesh?: { positions: number[]; indices: number[]; faces?: number[] } }).mesh;
  const faces = () => new Set(mesh()?.faces ?? []).size;
  // The knife from the bar, across the front: that face is two; with Shift, the back too.
  await shell().getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Cut and join' }).click();
  await shell().getByRole('menuitem', { name: /^Knife/ }).click();
  const knife = view().getByRole('application', { name: 'Knife' });
  await expect(knife).toBeVisible();
  const line = async (dy: number) => { await shell().mouse.move(box.x + 8, mid.y + dy); await shell().mouse.down(); await shell().mouse.move(mid.x, mid.y + dy, { steps: 3 }); await shell().mouse.move(box.x + box.width - 60, mid.y + dy, { steps: 3 }); };
  await line(23);
  await shot('48-knife.png');
  await shell().mouse.up();
  await expect.poll(faces).toBe(7);
  await shell().keyboard.down('Shift');
  await line(-23);
  await shell().mouse.up();
  await shell().keyboard.up('Shift');
  await expect.poll(faces).toBe(11);
  await shell().keyboard.press('Enter');
  await expect(knife).toBeHidden();
  await shell().keyboard.press('Control+z');
  await shell().keyboard.press('Control+z');
  await shell().keyboard.press('3');
  await shell().mouse.click(mid.x, mid.y);
  await expect(status()).toContainText('1 of 6 faces chosen');
  // A soft area: one corner of the cube cut in four, moved up, takes its neighbours part of the way.
  await shell().keyboard.press('a');
  await shell().getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Cut and join' }).click();
  await shell().getByRole('menuitem', { name: /^Cut in four/ }).click();
  await expect.poll(faces).toBe(24);
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('1');
  await shell().mouse.click(mid.x, mid.y);
  await expect(status()).toContainText('1 of 26 corners chosen');
  await shell().keyboard.press('o');
  await expect(status()).toContainText('soft area');
  await shell().keyboard.press('g');
  for (const k of ['z', '1']) await shell().keyboard.press(k);
  for (let i = 0; i < 8; i++) await shell().mouse.wheel(0, -100);
  await shot('49-soft.png');
  await shell().keyboard.press('Enter');
  const heights = () => { const p = mesh()!.positions; return Array.from({ length: p.length / 3 }, (_, i) => p[i * 3 + 2]!); };
  // The one chosen stands a metre up; those round it went less far, and all are kept.
  await expect.poll(() => heights().filter((z) => ![-1, 0, 1].some((v) => Math.abs(z - v) < 1e-3)).length).toBeGreaterThan(3);
  expect(Math.max(...heights())).toBeLessThan(1.999);
  await shell().keyboard.press('o');
  // The faces chosen are a shape of their own.
  await shell().keyboard.press('3');
  await shell().mouse.click(mid.x + 12, mid.y - 12);
  await shell().keyboard.press('p');
  await expect.poll(() => saved().objects.filter((o) => (o as { mesh?: object }).mesh).length).toBe(2);
});

test('a line: drawn by hand over the scene, its points dragged and added, and turned into a vase', async () => {
  await start();
  type Lined = { line?: { form: string; thick: number; width?: number; points: (number[] | { at: number[]; sharp?: boolean })[] } };
  const line = () => (object('Line') as Lined | undefined)?.line;
  await tool('Add').click();
  await shell().getByRole('menuitem', { name: /^Draw a line/ }).click();
  const paper = view().getByRole('application', { name: 'Draw a line' }), box = (await canvas().boundingBox())!;
  await expect(paper).toBeVisible();
  const from = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.8 };
  await shell().mouse.move(from.x, from.y);
  await shell().mouse.down();
  for (let i = 1; i <= 20; i++) await shell().mouse.move(from.x + i * 9, from.y + Math.sin(i / 3) * 24);
  await shell().mouse.up();
  await expect(paper).toBeHidden();
  await expect.poll(() => line()?.points.length ?? 0).toBeGreaterThan(3);
  expect(line()!.points.length).toBeLessThan(14);
  const points = view().locator('[aria-label="Points of Line"]'), count = line()!.points.length;
  // A press between two makes one more; a double click makes a turn sharp; Delete takes it out.
  await points.getByRole('button', { name: 'Add a point after 1', exact: true }).click({ force: true });
  await expect.poll(() => line()!.points.length).toBe(count + 1);
  await points.getByRole('button', { name: 'Point 2', exact: true }).dblclick({ force: true });
  await expect.poll(() => (line()!.points[1] as { sharp?: boolean }).sharp).toBe(true);
  await shot('51-line.png');
  await shell().keyboard.press('Delete');
  await expect.poll(() => line()!.points.length).toBe(count);
  await inspector().getByRole('radio', { name: 'Ribbon' }).click();
  await expect.poll(() => line()!.form).toBe('ribbon');
  await inspector().getByRole('radio', { name: 'Turned' }).click();
  await expect.poll(() => line()!.form).toBe('turned');
});

test('modifiers that bend a shape: from the bar, with sliders, kept in the file and drawn', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  type Mods = { modifiers?: Record<string, unknown>[]; smooth?: boolean };
  const cube = () => object('Cube') as Mods, add = async (name: string) => { await tool('Add modifier').click(); await shell().getByRole('menuitem', { name: new RegExp(`^${name}`) }).click(); };
  await add('Bumps');
  await expect.poll(() => cube().modifiers).toEqual([{ type: 'bumps', height: 0.2, size: 0.5, seed: 0 }]);
  expect(cube().smooth).toBe(true);
  const card = inspector().getByRole('group', { name: 'Bumps modifier' });
  await card.getByRole('button', { name: 'Others like these' }).click();
  await expect.poll(() => cube().modifiers?.[0]?.seed).toBe(1);
  await add('Twist');
  await inspector().getByRole('group', { name: 'Twist modifier' }).getByRole('slider', { name: 'Twist' }).fill('120');
  await expect.poll(() => cube().modifiers?.[1]).toEqual({ type: 'twist', along: 'z', angle: 120 });
  await shot('50-twist.png');
});

test('Edit mode bevel (Ctrl+B): the upright edge cut off, the wheel rounds it, and the Bevel modifier rounds every edge', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Tab');
  // The cube at the view's corner has the front, right and top.
  await view().getByRole('button', { name: 'View from' }).click();
  await shell().getByRole('menuitem', { name: /^Front/ }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('2');
  const status = () => view().locator('.scene-status');
  const box = (await canvas().boundingBox())!;
  for (let dx = 0; dx < box.width / 2; dx += 6) {
    await shell().mouse.click(box.x + box.width / 2 - dx, box.y + box.height / 2);
    if (/· 1 of 12 edges chosen/.test((await status().textContent()) ?? '')) break;
  }
  await expect(status()).toContainText('1 of 12 edges chosen');
  // Ctrl+B, the wheel twice (three segments), 0.3, Enter.
  await shell().keyboard.press('Control+b');
  await expect(view().getByLabel('Changing')).toContainText('Bevel');
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await shell().mouse.wheel(0, -100);
  await expect(view().getByLabel('Changing')).toContainText('2 segments');
  await shell().mouse.wheel(0, -100);
  await expect(view().getByLabel('Changing')).toContainText('3 segments');
  await shell().keyboard.type('0.3');
  await shell().keyboard.press('Enter');
  type Mesh = { kind: string; modifiers?: Record<string, unknown>[]; mesh?: { positions: number[]; faces?: number[] } };
  const mesh = () => object('Cube') as unknown as Mesh;
  await expect.poll(() => mesh().kind).toBe('mesh');
  // The edge's two corners become two at each end, with two more on each curve; three faces round it.
  expect(mesh().mesh!.positions.length / 3).toBe(14);
  expect(new Set(mesh().mesh!.faces).size).toBe(9);
  await shell().keyboard.press('Home');
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height * 0.6);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.45, { steps: 8 });
  await shell().mouse.up();
  await shot('19-bevel.png');
  // Ctrl+Z, back to objects: the Bevel modifier rounds all twelve edges without changing the corners.
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => mesh().kind).toBe('cube');
  await shell().keyboard.press('Tab');
  await tool('Add modifier').click();
  await shell().getByRole('menuitem', { name: /^Bevel/ }).click();
  await expect.poll(() => mesh().modifiers).toEqual([{ type: 'bevel', width: 0.1, segments: 1, angle: 30 }]);
  const card = inspector().getByRole('group', { name: 'Modifiers' }).getByRole('group', { name: 'Bevel modifier' });
  await card.getByLabel('Segments').fill('3');
  await expect.poll(() => mesh().modifiers?.[0]?.segments).toBe(3);
  await shot('20-bevel-modifier.png');
  await card.getByRole('button', { name: 'Apply' }).click();
  await expect.poll(() => mesh().kind).toBe('mesh');
  expect(mesh().modifiers).toBeUndefined();
  // 6 sides, 12 rounded edges of 3 faces, 8 rounded corners: each a piece of a ball, a ring of 9 round 9 that meet.
  expect(new Set(mesh().mesh!.faces).size).toBe(6 + 36 + 8 * 18);
});

test('Sculpt mode: the cube cut fine, Draw raises its top, Ctrl digs, Grab pulls, and each stroke is one undo', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await shell().getByRole('button', { name: 'Sculpt', exact: true }).click();
  type Mesh = { kind: string; smooth?: boolean; mesh?: { positions: number[] } };
  const mesh = () => object('Cube') as unknown as Mesh;
  await expect.poll(() => mesh().mesh?.positions.length ?? 0).toBeGreaterThanOrEqual(6000 * 3);
  const status = () => view().locator('.scene-status');
  await expect(status()).toContainText('Sculpt mode · Draw');
  await expect(shell().getByLabel('Sculpting Cube')).toBeVisible();
  const zs = () => mesh().mesh!.positions.filter((_, i) => i % 3 === 2);
  // The lowest corner in the middle of the top (corners on the sides are left out).
  const lowTop = () => { const p = mesh().mesh!.positions; let low = Infinity; for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i]!) < 0.5 && Math.abs(p[i + 1]!) < 0.5 && p[i + 2]! > 0) low = Math.min(low, p[i + 2]!); return low; };
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('7');
  await shell().keyboard.press('Home');
  const box = (await canvas().boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const stroke = async (dx: number, dy: number, mods: string[] = []) => {
    for (const m of mods) await shell().keyboard.down(m);
    await shell().mouse.move(cx - dx, cy - dy);
    await shell().mouse.down();
    await shell().mouse.move(cx + dx, cy + dy, { steps: 20 });
    await shell().mouse.up();
    for (const m of mods) await shell().keyboard.up(m);
  };
  // Draw across the top, twice: it rises above the cube's top at z = 1.
  await stroke(60, 0);
  await expect.poll(() => Math.max(...zs())).toBeGreaterThan(1.01);
  const once = Math.max(...zs());
  await stroke(60, 0);
  await expect.poll(() => Math.max(...zs())).toBeGreaterThan(once);
  const raised = Math.max(...zs());
  // Ctrl digs a furrow the other way.
  await stroke(0, 60, ['Control']);
  await expect.poll(lowTop).toBeLessThan(0.99);
  // Ctrl+Z puts back the one stroke.
  await shell().keyboard.press('Control+z');
  await expect.poll(lowTop).toBeGreaterThan(0.99);
  expect(Math.max(...zs())).toBeCloseTo(raised, 4);
  // G: Grab pulls a piece of the top sideways.
  await shell().keyboard.press('g');
  await expect(status()).toContainText('Grab');
  const before = [...mesh().mesh!.positions];
  // How far the furthest-moved corner went sideways.
  const pulled = () => { const p = mesh().mesh!.positions; let most = 0; for (let i = 0; i < p.length; i += 3) most = Math.max(most, Math.hypot(p[i]! - before[i]!, p[i + 1]! - before[i + 1]!)); return most; };
  await shell().mouse.move(cx + box.width * 0.04, cy);
  await shell().mouse.down();
  await shell().mouse.move(cx + box.width * 0.2, cy, { steps: 10 });
  await shell().mouse.up();
  await expect.poll(pulled).toBeGreaterThan(0.2);
  // ] makes the brush bigger.
  await shell().keyboard.press(']');
  await expect(status()).toContainText('63 px');
  await inspector().getByRole('switch', { name: 'Shade smooth' }).click();
  await expect.poll(() => mesh().smooth).toBe(true);
  await shell().keyboard.press('x');
  await shell().keyboard.press('Home');
  // Alt+drag turns the view even over the shape.
  await shell().keyboard.down('Alt');
  await shell().mouse.move(cx, cy + box.height * 0.3);
  await shell().mouse.down();
  await shell().mouse.move(cx - box.width * 0.05, cy + box.height * 0.1, { steps: 6 });
  await shell().mouse.up();
  await shell().keyboard.up('Alt');
  await shell().mouse.move(cx + 40, cy - 30);
  await shot('18-sculpt.png');
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Tab');
  await expect(shell().getByLabel('Sculpting Cube')).toHaveCount(0);
});

test('Sculpt mode, more: detail where the brush works, both sides at once, a mask that holds, and a piece pulled out', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await shell().getByRole('button', { name: 'Sculpt', exact: true }).click();
  type Mesh = { mesh?: { positions: number[]; masked?: number[] } };
  const mesh = () => (object('Cube') as unknown as Mesh).mesh, corners = () => (mesh()?.positions.length ?? 0) / 3;
  await expect.poll(corners).toBeGreaterThanOrEqual(6000);
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('7');
  await shell().keyboard.press('Home');
  const box = (await canvas().boundingBox())!, cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const drag = async (x0: number, y0: number, x1: number, y1: number) => { await shell().mouse.move(cx + x0, cy + y0); await shell().mouse.down(); await shell().mouse.move(cx + x1, cy + y1, { steps: 12 }); await shell().mouse.up(); };
  // How high the top stands on one side of the middle.
  const high = (side: 1 | -1) => { const p = mesh()!.positions; let most = 0; for (let i = 0; i < p.length; i += 3) if (p[i]! * side > 0.1) most = Math.max(most, p[i + 2]!); return most; };
  // A small brush adds corners where it goes, and does the same on the other side.
  for (let i = 0; i < 3; i++) await shell().keyboard.press('[');
  const was = corners();
  await shell().keyboard.press('l');
  await expect(view().locator('.scene-status')).toContainText('Clay');
  await drag(35, -20, 35, 20);
  await expect.poll(corners).toBeGreaterThan(was);
  expect(high(1)).toBeGreaterThan(1.001);
  expect(high(-1)).toBeCloseTo(high(1), 2);
  // What is masked stays where it is.
  await shell().keyboard.press('m');
  await inspector().getByRole('spinbutton', { name: 'Brush strength' }).fill('1');
  await inspector().getByRole('spinbutton', { name: 'Brush strength' }).press('Enter');
  await view().locator('.scene-stage').focus();
  await drag(35, -20, 35, 20);
  await expect.poll(() => mesh()?.masked?.some((v) => v > 0.9)).toBe(true);
  await shot('52-mask.png');
  await inspector().getByRole('button', { name: 'Swap mask' }).click();
  await expect.poll(() => mesh()?.masked?.filter((v) => v === 1).length ?? 0).toBeGreaterThan(3000);
  await inspector().getByRole('button', { name: 'Clear mask' }).click();
  await expect.poll(() => mesh()?.masked).toBeUndefined();
  // Seen from the front, a piece is pulled up out of it.
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('1');
  await shell().keyboard.press('k');
  const before = high(1), top = await canvas().boundingBox();
  for (let y = 0.5; y > 0.1; y -= 0.02) {
    await shell().mouse.move(cx + 35, top!.y + top!.height * y);
    await shell().mouse.down();
    await shell().mouse.move(cx + 35, top!.y + top!.height * (y - 0.2), { steps: 8 });
    await shell().mouse.up();
    await shell().waitForTimeout(150);
    if (high(1) > before + 0.2) break;
  }
  expect(high(1)).toBeGreaterThan(before + 0.2);
  expect(high(-1)).toBeGreaterThan(before + 0.2);
  await shot('53-pulled.png');
});

test('glTF animation comes back in: the keyed cube exported, brought in beside itself, and moving as it did', async () => {
  await start();
  type Animated = { at: number[]; keys?: { frame: number; at: number[]; ease?: string }[] };
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await view().locator('.scene-stage').focus();
  const timeline = () => view().getByRole('group', { name: 'Timeline' });
  await shell().keyboard.press('i');
  await expect.poll(() => (object('Cube') as unknown as Animated).keys?.length).toBe(1);
  await inspector().getByRole('radio', { name: 'Straight' }).click();
  await timeline().getByLabel('Frame', { exact: true }).fill('40');
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('g');
  await shell().keyboard.press('x');
  await shell().keyboard.type('4');
  await shell().keyboard.press('Enter');
  await expect.poll(() => (object('Cube') as unknown as Animated).keys?.map((k) => k.frame)).toEqual([1, 40]);

  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await shell().getByRole('menuitem', { name: /^Export glTF \(\.glb\)/ }).click();
  const glb = path.join(folder(), 'Still life files', 'Still life.glb');
  await expect.poll(() => fs.existsSync(glb)).toBe(true);
  await shell().locator('input[aria-label="glTF file to bring in"]').setInputFiles(glb);
  await expect(shell().getByRole('status').filter({ hasText: 'moving over 120 frames' })).toBeVisible();
  // Sampled at every frame, then thinned: straight from 1 to 40, held to the end of the run.
  const back = () => (object('Cube.001') as unknown as Animated | undefined)?.keys?.map((k) => [k.frame, k.at[0]]);
  await expect.poll(back).toEqual([[1, 0], [40, 4], [120, 4]]);
  await timeline().getByLabel('Frame', { exact: true }).fill('20');
  await outliner().getByRole('button', { name: 'Cube.001, mesh' }).click();
  await expect(inspector().getByLabel('Place X')).toHaveValue(String(Math.round((4 * 19) / 39 * 1000) / 1000));
});

test('Mobius checks a scene it wrote: what the camera takes in, and what sits under the floor', async () => {
  await start([
    callsTool('scene-check', { path: 'scene/Studio/Still life.json' }),
    says(['The cube is in the picture; the sphere is behind the camera and the torus is under the floor.']),
  ]);
  // Mobius "wrote" a sphere behind the camera and a torus under the floor beside the starter scene.
  const doc = JSON.parse(fs.readFileSync(file(), 'utf8')) as { objects: unknown[] };
  doc.objects.push({ id: 'ball', name: 'Ball', kind: 'sphere', at: [20, -20, 10], turn: [0, 0, 0], scale: [1, 1, 1] });
  doc.objects.push({ id: 'ring', name: 'Ring', kind: 'torus', at: [0, 0, -2], turn: [0, 0, 0], scale: [1, 1, 1] });
  fs.writeFileSync(file(), JSON.stringify(doc));
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('Check the still life.');
  await shell().keyboard.press('Enter');
  const ask = shell().getByRole('group', { name: 'Approval needed: scene.check' });
  await expect(ask).toContainText('Mobius wants to check the scene “Still life”.');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).toContainText('the torus is under the floor');
  const tools = (model!.requests[1]!.messages as Array<{ role: string; content: string }>).filter((m) => m.role === 'tool');
  const text = tools.at(-1)!.content;
  const check = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as { picture: { in: string[]; behind: string[] }; notes: string[] };
  expect(check.picture.in).toContain('Cube');
  expect(check.picture.behind).toEqual(['Ball']);
  expect(check.notes.join(' ')).toContain('Ring is wholly under the floor');
});

type Combine = { type: string; op: string; with: { name: string; kind: string }[] };
const mods = (name: string) => (object(name) as unknown as { modifiers?: Combine[] } | undefined)?.modifiers;

test('a shape just added takes the keys at once, is cut out of another, and can be taken out again', async () => {
  await start();
  const box = (await canvas().boundingBox())!;
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await shell().mouse.click(box.x + 20, box.y + box.height - 120);
  await shell().keyboard.press('Home');
  await shell().keyboard.press('Shift+A');
  await shell().getByRole('menuitem', { name: 'Cylinder' }).click();
  await expect.poll(() => object('Cylinder')?.kind).toBe('cylinder');
  // Straight after the menu, with nothing clicked: S 0.5 Enter, then S Z 4 Enter.
  await shell().keyboard.press('s');
  await expect(view().getByLabel('Changing')).toContainText('Scale');
  await shell().keyboard.type('0.5');
  await shell().keyboard.press('Enter');
  await shell().keyboard.press('s');
  await shell().keyboard.press('z');
  await shell().keyboard.type('4');
  await shell().keyboard.press('Enter');
  await expect.poll(() => object('Cylinder')?.scale).toEqual([0.5, 0.5, 2]);

  // The hole first, then the cube it goes through.
  await expect(tool('Join and cut')).toBeDisabled();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click({ modifiers: ['Shift'] });
  await tool('Join and cut').click();
  await expect(shell().getByRole('menuitem', { name: /^Cut out/ })).toContainText('Cylinder cut out of Cube');
  await shell().getByRole('menuitem', { name: /^Cut out/ }).click();
  await expect.poll(() => mods('Cube')?.map((m) => [m.op, m.with.map((p) => p.name)])).toEqual([['cut', ['Cylinder']]]);
  expect(object('Cylinder')).toBeUndefined();
  await shot('solids-cut.png');
  // Made part of the mesh, the hole has walls: more corners than the cube's eight, and none in the middle of its top.
  const before = saved();
  await inspector().getByRole('button', { name: 'Apply' }).click();
  const mesh = () => (object('Cube') as unknown as { mesh?: { positions: number[] } }).mesh;
  await expect.poll(() => (mesh()?.positions.length ?? 0) / 3).toBeGreaterThan(60);
  const p = mesh()!.positions;
  for (let i = 0; i < p.length; i += 3) expect(Math.hypot(p[i]!, p[i + 1]!)).toBeGreaterThan(0.49);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => object('Cube')).toEqual(before.objects.find((o) => o.name === 'Cube'));

  // Taken out, it stands where it was.
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await inspector().getByRole('button', { name: 'Take out' }).click();
  await expect.poll(() => object('Cylinder')?.scale).toEqual([0.5, 0.5, 2]);
  expect(mods('Cube')).toBeUndefined();

  // A flat shape has no inside: it says so, and nothing changes.
  await shell().keyboard.press('Shift+A');
  await shell().getByRole('menuitem', { name: 'Plane' }).click();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click({ modifiers: ['Shift'] });
  await tool('Join and cut').click();
  await shell().getByRole('menuitem', { name: /^Join shapes/ }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'open or flat' })).toBeVisible();
  // Kept in the file a moment after it was added.
  await expect.poll(() => object('Plane')?.kind).toBe('plane');
});

test('things grouped are chosen, moved and copied as one, and let go again', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Light, light' }).click();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click({ modifiers: ['Shift'] });
  await tool('Group').click();
  const groups = () => saved().objects.map((o) => (o as Obj & { group?: string }).group ?? null);
  await expect.poll(groups).toEqual(['Group', 'Group', null]);
  await inspector().getByLabel('Name of the group').fill('Lamp');
  await inspector().getByLabel('Name of the group').press('Enter');
  await expect.poll(groups).toEqual(['Lamp', 'Lamp', null]);
  await shot('group.png');

  // A click on the cube in the view takes the light with it.
  const box = (await canvas().boundingBox())!, middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await shell().mouse.click(box.x + 20, box.y + box.height - 120);
  await expect(outliner().getByRole('button', { name: 'Light, light' })).toHaveAttribute('aria-pressed', 'false');
  await shell().mouse.click(middle.x, middle.y);
  await expect(outliner().getByRole('button', { name: 'Light, light' })).toHaveAttribute('aria-pressed', 'true');
  await shell().keyboard.type('gx2');
  await shell().keyboard.press('Enter');
  await expect.poll(() => [object('Cube')?.at[0], object('Light')?.at[0]]).toEqual([2, 6.1]);
  // A copy is a group of its own.
  await shell().keyboard.press('Shift+D');
  await shell().keyboard.press('Enter');
  await expect.poll(groups).toEqual(['Lamp', 'Lamp', null, 'Lamp.001', 'Lamp.001']);
  await shell().keyboard.press('x');
  await expect.poll(groups).toEqual(['Lamp', 'Lamp', null]);

  // One of its things alone, from its row; then the group let go.
  await outliner().getByRole('button', { name: 'Put away what is in Lamp' }).first().click();
  await expect(outliner().getByRole('button', { name: 'Cube, cube' })).toHaveCount(0);
  await outliner().getByRole('button', { name: 'Show what is in Lamp' }).first().click();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await expect(outliner().getByRole('button', { name: 'Light, light' })).toHaveAttribute('aria-pressed', 'false');
  await outliner().getByRole('button', { name: 'Lamp, group' }).first().click();
  await shell().keyboard.press('Control+Shift+G');
  await expect.poll(groups).toEqual([null, null, null]);
});

test('Mobius sees the scene it built as a picture, holes and all', async () => {
  await start([callsTool('scene-look', { path: 'scene/Studio/Still life.json', from: 'around' }), says(['The window goes right through the wall.'])]);
  const doc = JSON.parse(fs.readFileSync(file(), 'utf8')) as { objects: Record<string, unknown>[] };
  // It glows, so that the wall stands out from the background from every side, whatever draws it.
  doc.objects[0] = { ...doc.objects[0], scale: [2, 0.15, 1.25], at: [0, 0, 1.25], material: { colour: '#ffffff', metal: 0, rough: 1, emit: 1 }, modifiers: [{ type: 'combine', op: 'cut', with: [{ kind: 'cylinder', at: [0.8, 0, 0.2], turn: [90, 0, 0], scale: [0.6, 0.6, 1] }] }] };
  fs.writeFileSync(file(), JSON.stringify(doc));
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('How does it look?');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('group', { name: 'Approval needed: scene.look' })).toContainText('look at the scene “Still life”');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).toContainText('right through the wall', { timeout: 30_000 });
  const sent = /data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/.exec(JSON.stringify(model!.requests[1]!.messages));
  expect(sent).not.toBeNull();
  const picture = Buffer.from(sent![1]!, 'base64');
  if (process.env.MOBIUS_SCREENS) fs.writeFileSync(path.join(process.env.MOBIUS_SCREENS, 'scene-look.jpg'), picture);
  // The top right view is from the front: the background shows through the wall where the hole is.
  const seen = await shell().evaluate(async (url) => {
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    const at = (x: number, y: number) => { const d = g.getImageData(x, y, 1, 1).data; return d[0]! + d[1]! + d[2]!; };
    const row = Array.from({ length: 640 }, (_, x) => at(644 + x, 188));
    const background = row[2]!;
    // Runs of wall and background along a line through the hole.
    return { size: [img.width, img.height], runs: row.map((v) => Math.abs(v - background) > 30).filter((v, i, l) => i === 0 || v !== l[i - 1]).length };
  }, `data:image/jpeg;base64,${sent![1]}`);
  expect(seen.size).toEqual([1284, 804]);
  expect(seen.runs).toBe(5);
});

interface Person { name: string; moves?: { move: string; start: number; end: number; speed?: number }[]; poses?: { frame: number; pose: { limbs: Record<string, number[]> } }[]; path?: number[][]; watch?: boolean; joints: Record<string, number[]> }
const people = () => (saved() as unknown as { characters?: Person[] }).characters ?? [];

test('a surface: wood, brick and the rest over a shape, with their own color, size and depth', async () => {
  await start();
  const cube = () => (saved().objects.find((o) => o.name === 'Cube') as unknown as { material: { colour: string; rough: number; soft?: number; surface?: { kind: string; colour: string; size: number; depth: number } } }).material;
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  const material = inspector().getByRole('group', { name: 'Material' });
  await material.getByRole('button', { name: 'Brick', exact: true }).click();
  await expect.poll(() => cube().surface?.kind).toBe('brick');
  await expect(material.getByRole('button', { name: 'Brick', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await material.getByRole('slider', { name: 'Depth' }).focus();
  await shell().keyboard.press('Home');
  await expect.poll(() => cube().surface?.depth).toBe(0);
  await material.getByLabel('Second color').fill('#224466');
  await expect.poll(() => cube().surface?.colour).toBe('#224466');
  await inspector().getByRole('group', { name: 'Finish' }).getByRole('slider', { name: 'Soft' }).focus();
  await shell().keyboard.press('End');
  await expect.poll(() => cube().soft).toBe(1);
  await part('Look');
  await shell().waitForTimeout(800);
  await shot('46-brick.png');
  // A plain color takes it off again.
  await part('Build');
  await material.getByRole('button', { name: 'Gold', exact: true }).click();
  await expect.poll(() => cube().surface).toBeUndefined();
  expect(cube().soft).toBeUndefined();
});

test('a person: any age and build, dressed, moving with every finger, and only a few numbers in the file', async () => {
  await start();
  await tool('Add').click();
  await shell().getByRole('menuitem', { name: /^Person/ }).click();
  type Who = { age: number; height: number; wear: { what: string; colour?: string }[]; hair?: { style: string } };
  const who = () => (people()[0] as unknown as { person?: Who } | undefined)?.person;
  await expect.poll(() => who()?.wear.map((w) => w.what)).toEqual(['sweater', 'trousers', 'ankle-boots']);
  // The person is on the character; its parts are not in the file.
  expect(saved().objects.some((o) => /Skin|Sweater/.test(o.name))).toBe(false);
  await expect(inspector()).toContainText('Person');
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('f');
  await shell().waitForTimeout(800);
  await shot('43-person.png');

  await inspector().getByRole('slider', { name: 'Age' }).focus();
  await shell().keyboard.press('End');
  await expect.poll(() => who()?.age).toBe(90);
  await expect(inspector().getByRole('slider', { name: 'Age' })).toBeVisible();
  await inspector().getByRole('radio', { name: 'Clothes' }).or(inspector().getByRole('button', { name: 'Clothes' })).or(inspector().getByRole('tab', { name: 'Clothes' })).first().click();
  await inspector().getByLabel('Top', { exact: true }).click();
  await shell().getByRole('option', { name: 'Suit' }).click();
  await expect.poll(() => who()?.wear.map((w) => w.what)).toEqual(['ankle-boots', 'suit']);
  await shell().waitForTimeout(800);
  await shot('44-person-suit.png');

  // It moves as any character does, and takes its place and its clothes with it when it is copied.
  await part('Animate');
  await inspector().getByRole('button', { name: 'Wave' }).click();
  await expect.poll(() => people()[0]?.moves?.map((m) => m.move)).toEqual(['wave']);
  await view().getByRole('button', { name: 'Pause' }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Shift+d');
  await expect.poll(() => people().map((c) => c.name)).toEqual(['Person', 'Person.001']);
  await shell().keyboard.press('Escape');
  await shot('45-people.png');
  await shell().keyboard.press('x');
  await expect.poll(() => people().map((c) => c.name)).toEqual(['Person']);
});

test('a material made by rule: picked, changed, moss laid on it, eight more like it, and kept in the scene as its recipe', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await inspector().getByRole('button', { name: 'Make a material…' }).click();
  const maker = shell().getByRole('dialog', { name: 'Material maker' });
  await expect(maker.getByRole('heading', { name: 'What would you like to make?' })).toBeVisible();
  await shot('54-maker-start.png');
  await maker.getByRole('button', { name: 'Brick', exact: true }).click();
  await maker.getByRole('slider', { name: 'Worn' }).focus();
  await shell().keyboard.press('End');
  await maker.getByRole('button', { name: 'Put something on it' }).click();
  await shell().getByRole('menuitem', { name: 'Moss' }).click();
  await expect(maker.getByRole('button', { name: /^Moss/ })).toHaveAttribute('aria-pressed', 'true');
  await shot('55-maker.png');
  // Taken back and done again.
  await maker.getByRole('button', { name: 'Undo' }).click();
  await expect(maker.getByRole('button', { name: /^Moss/ })).toHaveCount(0);
  await maker.getByRole('button', { name: 'Redo' }).click();
  await expect(maker.getByRole('button', { name: /^Moss/ })).toHaveCount(1);
  await maker.getByRole('button', { name: 'Show eight' }).click();
  await expect(maker.getByRole('button', { name: /^Number/ })).toHaveCount(8);
  await expect(maker.getByRole('button', { name: 'Keep' })).toBeDisabled();
  await maker.getByRole('button', { name: 'Number 3' }).click();
  await maker.getByRole('button', { name: 'Keep' }).click();
  await maker.getByRole('radio', { name: 'Cube' }).click();
  await maker.getByRole('button', { name: 'Use it' }).click();
  await expect(maker).toHaveCount(0);
  const made = () => (saved().objects[0]!.material as unknown as { made?: { rule: string; seed: number; over: { kind: string }[] }; texture?: string }) ?? {};
  await expect.poll(() => made().made?.rule).toBe('brick');
  expect(made().made!.over.map((o) => o.kind)).toEqual(['moss']);
  expect(made().made!.seed).not.toBe(1);
  // What it comes to is worked out, never kept.
  expect(made().texture).toBeUndefined();
  await expect(inspector().getByRole('button', { name: 'Change it…' })).toBeVisible();
  await shot('56-made-cube.png');
});

test('the person maker: a nose pulled on the picture, taken back, a mix of three faces, and a wider hip', async () => {
  await start();
  await tool('Add').click();
  await shell().getByRole('menuitem', { name: /^Person/ }).click();
  const who = () => (people()[0] as unknown as { person?: { build?: Record<string, number>; face?: Record<string, number>; real?: { faces: { face: number; share: number }[] } } } | undefined)?.person;
  await expect.poll(() => who()?.real?.faces.length).toBe(1);
  await inspector().getByRole('button', { name: 'Shape it by hand…' }).click();
  const maker = shell().getByRole('dialog', { name: 'Person maker' }), stage = maker.getByRole('img', { name: 'The person, as they will look' });
  await expect(maker.getByRole('radio', { name: 'Face' })).toHaveAttribute('aria-checked', 'true');
  const box = (await stage.boundingBox())!, pull = async (x: number, y: number, dx: number, dy: number) => { await shell().mouse.move(x, y); await shell().mouse.down(); await shell().mouse.move(x + dx, y + dy, { steps: 4 }); await shell().waitForTimeout(200); await shell().mouse.up(); };
  await shell().mouse.move(box.x + box.width / 2 + 2, box.y + box.height * 0.53);
  await expect(maker.locator('.person-spot')).toBeVisible();
  await shot('59-person-maker.png');
  await pull(box.x + box.width / 2 + 2, box.y + box.height * 0.53, 0, 45);
  await expect(maker.getByRole('radio', { name: 'Nose' })).toHaveAttribute('data-touched', 'true');
  await shot('60-person-nose.png');
  await shell().keyboard.press('Control+z');
  await expect(maker.getByRole('radio', { name: 'Nose' })).not.toHaveAttribute('data-touched', 'true');
  await shell().keyboard.press('Control+y');
  await maker.getByRole('button', { name: /^Between the faces/ }).focus();
  for (let i = 0; i < 6; i++) await shell().keyboard.press('ArrowDown');
  await maker.getByRole('radio', { name: 'Body', exact: true }).click();
  await maker.getByRole('radio', { name: 'Waist and hips' }).click();
  await maker.getByRole('slider', { name: 'Hips' }).focus();
  await shell().keyboard.press('End');
  await shot('61-person-body.png');
  await maker.getByRole('button', { name: 'Done' }).click();
  await expect(maker).toHaveCount(0);
  await expect.poll(() => who()?.build?.hips).toBe(1);
  expect(who()!.real!.faces.length).toBe(3);
  expect(Object.keys(who()!.face ?? {}).length).toBeGreaterThan(0);
});

test('a material as nodes: opened from its sliders, a pattern wired in by hand, a wire cut, taken back, and used', async () => {
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await inspector().getByRole('button', { name: 'Make a material…' }).click();
  const maker = shell().getByRole('dialog', { name: 'Material maker' }), node = (name: string) => maker.getByRole('group', { name, exact: true });
  await maker.getByRole('button', { name: 'Mossy rock', exact: true }).click();
  await maker.getByRole('radio', { name: 'Nodes' }).click();
  await expect(node('Rock')).toBeVisible();
  await expect(node('Moss')).toBeVisible();
  await expect(maker.locator('path.ui-cable')).toHaveCount(2);
  await shot('57-nodes.png');
  // How much moss there is, by a pattern: let a wire go over nothing, and pick what it comes from.
  const port = (await maker.getByRole('button', { name: 'Moss How much input' }).boundingBox())!;
  await shell().mouse.move(port.x + 5, port.y + port.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(port.x - 120, port.y + 190, { steps: 6 });
  await shell().mouse.up();
  const add = shell().getByRole('dialog', { name: 'Add a node' });
  await add.getByRole('combobox', { name: 'Find a node' }).fill('cel');
  await expect(add.getByRole('option')).toHaveText(['Cells']);
  await shell().keyboard.press('Enter');
  await expect(node('Cells')).toBeVisible();
  await expect(maker.locator('path.ui-cable')).toHaveCount(3);
  await maker.getByRole('slider', { name: 'Size' }).focus();
  await shell().keyboard.press('ArrowRight');
  await expect(maker.getByRole('radio', { name: 'Sliders' })).toBeDisabled();
  await shot('58-nodes-wired.png');
  // A wire cut from the card of the node it comes into, and taken back.
  await node('Moss').getByText('Moss', { exact: true }).click();
  await maker.getByRole('region', { name: 'Moss' }).getByRole('button', { name: 'Cut' }).last().click();
  await expect(maker.locator('path.ui-cable')).toHaveCount(2);
  await shell().keyboard.press('Control+z');
  await expect(maker.locator('path.ui-cable')).toHaveCount(3);
  // One taken away from between two lets them meet.
  await node('Moss').focus();
  await shell().keyboard.press('Delete');
  await expect(node('Moss')).toHaveCount(0);
  await expect(maker.locator('path.ui-cable')).toHaveCount(1);
  await shell().keyboard.press('Control+z');
  await maker.getByRole('textbox', { name: 'Name' }).fill('Old quarry');
  await shell().keyboard.press('Enter');
  await maker.getByRole('button', { name: 'Use it' }).click();
  await expect(maker).toHaveCount(0);
  const made = () => (saved().objects[0]!.material as unknown as { made?: { name?: string; nodes?: { kind: string; wires: Record<string, string[]> }[] } })?.made;
  await expect.poll(() => made()?.name).toBe('Old quarry');
  expect(made()!.nodes!.map((n) => n.kind)).toEqual(['rock', 'moss', 'material', 'cells']);
  expect(Object.keys(made()!.nodes![1]!.wires).sort()).toEqual(['a', 'much']);
});

test('a person made by hand: any part of the body, one arm alone, a face to start from, and a mix of two', async () => {
  await start();
  await tool('Add').click();
  await shell().getByRole('menuitem', { name: /^Person/ }).click();
  type Who = { age: number; build?: Record<string, number>; face?: Record<string, number>; real?: { faces: { face: number; share: number }[]; skin: number }; wear: { what: string }[] };
  const who = () => (people()[0] as unknown as { person?: Who } | undefined)?.person;
  await expect.poll(() => who()?.real?.faces.length).toBe(1);
  await inspector().getByText('Waist and hips').click();
  await inspector().getByRole('slider', { name: 'Hips' }).focus();
  await shell().keyboard.press('End');
  await expect.poll(() => who()?.build).toEqual({ hips: 1 });
  // One open at a time; an arm can be made unlike the other.
  await inspector().getByText('Arms', { exact: true }).click();
  await expect(inspector().getByRole('slider', { name: 'Hips' })).toHaveCount(0);
  await inspector().getByRole('switch', { name: 'Both sides together' }).click();
  await inspector().getByRole('slider', { name: 'Lower muscle, left' }).focus();
  await shell().keyboard.press('End');
  await expect.poll(() => who()?.build).toEqual({ hips: 1, 'foreArmMuscle:l': 1 });
  await shot('43b-person-build.png');
  await inspector().getByRole('button', { name: 'Put back as it was' }).click();
  await expect.poll(() => who()?.build).toEqual({ hips: 1 });

  await inspector().getByRole('radio', { name: 'Face' }).or(inspector().getByRole('button', { name: 'Face', exact: true })).or(inspector().getByRole('tab', { name: 'Face' })).first().click();
  const faces = inspector().getByRole('group', { name: 'Start from a face' });
  await faces.getByRole('button', { name: /^Long red hair/ }).click();
  await expect.poll(() => who()?.age).toBe(29);
  expect(who()?.build).toEqual({ hips: 1 });
  await shot('43d-person-faces.png');
  await inspector().getByLabel('Mix with', { exact: true }).click();
  await shell().getByRole('option', { name: /^Short gray hair/ }).click();
  await expect.poll(() => who()?.real?.faces.map((f) => f.share)).toEqual([0.5, 0.5]);
  await inspector().getByText('Nose', { exact: true }).click();
  await inspector().getByRole('slider', { name: 'Tip height' }).focus();
  await shell().keyboard.press('End');
  await expect.poll(() => who()?.face).toEqual({ noseTip: 1 });
  await shell().waitForTimeout(1500);
  await shot('43c-person-face.png');
});

test('a character: added ready-made, given moves on the timeline, posed by dragging its hand, and moved and copied with its bones', async () => {
  await start();
  await tool('Add').click();
  await shell().getByRole('menuitem', { name: /^Explorer/ }).click();
  await expect.poll(() => people().map((c) => c.name)).toEqual(['Explorer']);
  await part('Animate');
  await expect(inspector()).toContainText('Character, 19 bones');
  const bones = () => view().getByLabel('Bones of Explorer');
  await expect(bones()).toBeVisible();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('f');
  await shot('40-character.png');

  // A ready move plays at once; the next one comes after it, and the scene runs on to its end.
  await inspector().getByRole('button', { name: 'Walk' }).click();
  await expect(view().getByRole('button', { name: 'Pause' })).toBeVisible();
  await inspector().getByRole('button', { name: 'Wave' }).click();
  await expect.poll(() => people()[0]?.moves).toEqual([{ move: 'walk', start: 1, end: 73 }, { move: 'wave', start: 73, end: 121 }]);
  await view().getByRole('button', { name: 'Pause' }).click();
  const clips = view().getByRole('group', { name: 'Moves of Explorer' });
  await expect(clips.getByRole('button')).toHaveCount(2);

  // A clip's end dragged makes it longer; its speed is its own.
  await clips.getByRole('button', { name: /^Wave/ }).click();
  await expect(clips.getByRole('button', { name: /^Wave/ })).toHaveAttribute('aria-pressed', 'true');
  const box = (await clips.getByRole('button', { name: /^Walk/ }).boundingBox())!;
  await shell().mouse.move(box.x + box.width - 4, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width - 60, box.y + box.height / 2, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(() => people()[0]!.moves![0]!.end).toBeLessThan(70);
  await view().getByRole('spinbutton', { name: 'Frame', exact: true }).fill('100');
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('f');
  await shot('41-wave.png');

  // A dragged hand is held where it is let go, at this frame.
  const hand = bones().getByRole('button', { name: 'Drag the left hand' }), at = (await hand.boundingBox())!;
  await shell().mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await expect(bones()).toContainText('Drag the left hand, the body follows');
  await shell().mouse.down();
  await shell().mouse.move(at.x + at.width / 2 + 30, at.y - 110, { steps: 5 });
  await shot('42-dragging.png');
  await shell().mouse.up();
  await expect.poll(() => people()[0]?.poses?.map((p) => p.frame)).toEqual([100]);
  expect(people()[0]!.poses![0]!.pose.limbs.lowerArmL![2]).toBeGreaterThan(0);
  const raised = (await hand.boundingBox())!;
  expect(raised.y).toBeLessThan(at.y - 60);
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Alt+i');
  await expect.poll(() => people()[0]?.poses ?? []).toEqual([]);

  // A path, and its head to the camera.
  await inspector().getByText('Follow a path').click();
  await expect.poll(() => people()[0]?.path?.length).toBe(3);
  await inspector().getByText('Look at the camera').click();
  await expect.poll(() => people()[0]?.watch).toBe(true);

  // Its shapes in the file stay as they were built, and a move takes the bones along.
  const before = people()[0]!.joints.hips!, hat = object('Hat')!.at;
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('g');
  await shell().keyboard.press('x');
  await shell().keyboard.type('2');
  await shell().keyboard.press('Enter');
  await expect.poll(() => people()[0]!.joints.hips![0]! - before[0]!).toBeCloseTo(2, 3);
  expect(object('Hat')!.at[0]! - hat[0]!).toBeCloseTo(2, 3);
  expect(object('Hat')!.at[2]).toBeCloseTo(hat[2]!, 3);
  await shell().keyboard.press('Shift+D');
  await shell().keyboard.press('Enter');
  await expect.poll(() => people().map((c) => c.name)).toEqual(['Explorer', 'Explorer.001']);
});

test('shapes of one\'s own become a character, and a hat put on it goes with its head', async () => {
  const doc = saved() as unknown as { objects: Record<string, unknown>[] };
  const block = (id: string, name: string, at: number[], scale: number[]) => ({ id, name, kind: 'cube', at, turn: [0, 0, 0], scale, group: 'Robot' });
  doc.objects = [...doc.objects.filter((o) => o.kind === 'light' || o.kind === 'camera'), block('b', 'Body', [0, 0, 1.1], [0.25, 0.15, 0.3]), block('h', 'Head', [0, 0, 1.6], [0.15, 0.15, 0.15]),
    ...[1, -1].flatMap((s) => [block(`a${s}`, `Arm ${s}`, [0.45 * s, 0, 1.25], [0.2, 0.06, 0.06]), block(`f${s}`, `Forearm ${s}`, [0.8 * s, 0, 1.25], [0.15, 0.05, 0.05]), block(`t${s}`, `Thigh ${s}`, [0.12 * s, 0, 0.6], [0.09, 0.09, 0.2]), block(`s${s}`, `Shin ${s}`, [0.12 * s, 0, 0.22], [0.08, 0.08, 0.18]), block(`o${s}`, `Foot ${s}`, [0.12 * s, -0.08, 0.03], [0.08, 0.16, 0.03])]),
    { ...block('c', 'Cap', [0, 0, 1.8], [0.17, 0.17, 0.05]), group: undefined }];
  fs.writeFileSync(file(), JSON.stringify(doc));
  await start();
  await outliner().getByRole('button', { name: 'Robot, group' }).click();
  await part('Animate');
  await tool('Make a character').click();
  await expect.poll(() => people().map((c) => c.name)).toEqual(['Robot']);
  // Its arms bend where one block ends and the next begins.
  expect(people()[0]!.joints.elbowL![0]).toBeCloseTo(0.65, 1);
  await inspector().getByRole('button', { name: 'Dance' }).click();
  await view().getByRole('button', { name: 'Pause' }).click();
  // The cap is put on at frame 1 and is its own from then on.
  await view().getByRole('spinbutton', { name: 'Frame', exact: true }).fill('1');
  await outliner().getByRole('button', { name: 'Cap, cube' }).click({ modifiers: ['Shift'] });
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Control+g');
  await expect.poll(() => (object('Cap') as unknown as { group?: string }).group).toBe('Robot');
  await view().getByRole('spinbutton', { name: 'Frame', exact: true }).fill('20');
  await shot('43-robot.png');
  expect(object('Head')!.at).toEqual([0, 0, 1.6]);
});

test('things that fall: a ball pushed into a tower, its push drawn in the view, and the fall kept as keys', async () => {
  const doc = saved() as unknown as { objects: Record<string, unknown>[]; animation?: unknown };
  const colours = ['#d9633a', '#e8b04a', '#2f8f83', '#6f8f3a', '#efe6d6'], made = { made: 'wood' };
  const block = (id: string, name: string, at: number[], scale: number[], colour: string) => ({ id, name, kind: 'cube', at, turn: [0, 0, 0], scale, group: 'Tower', material: { colour, metal: 0, rough: 0.6 }, falls: made });
  const tower = [0, 1, 2, 3].flatMap((n) => [
    ...[-0.35, 0, 0.35].map((x, i) => block(`p${n}${i}`, `Post ${n + 1}.${i + 1}`, [x, 0, 0.2 + n * 0.46], [0.07, 0.07, 0.2], colours[(n * 3 + i * 2) % 5]!)), block(`k${n}`, `Shelf ${n + 1}`, [0, 0, 0.43 + n * 0.46], [0.5, 0.12, 0.03], n % 2 ? '#efe6d6' : '#d98a55'),
  ]);
  doc.objects = [...doc.objects.filter((o) => o.kind === 'light' || o.kind === 'camera'), { id: 'floor', name: 'Floor', kind: 'plane', at: [0, 0, 0], turn: [0, 0, 0], scale: [6, 6, 1], material: { colour: '#e2bfa4', metal: 0, rough: 0.9 } }, ...tower,
    { id: 'ball', name: 'Ball', kind: 'sphere', at: [-2.4, 0, 1.6], turn: [0, 0, 0], scale: [0.25, 0.25, 0.25], smooth: true, material: { colour: '#33302e', metal: 1, rough: 0.2 } }];
  doc.animation = { fps: 24, start: 1, end: 72 };
  fs.writeFileSync(file(), JSON.stringify(doc));
  await start();
  const falls = (name: string) => (object(name) as unknown as { falls?: { made: string; kg?: number; push?: number[] } }).falls, keys = (name: string) => (object(name) as unknown as { keys?: { frame: number; at: number[] }[] }).keys;
  // The tower's parts are folded up, so the ball under them is in sight.
  await outliner().getByRole('button', { name: 'Put away what is in Tower' }).click();
  await outliner().getByRole('button', { name: 'Ball, sphere' }).click();
  await part('Animate');
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('1');
  await shell().keyboard.press('Home');

  // The bar's tool, or the choice at the right, and it plays as soon as it is known where things go.
  await expect(inspector().getByRole('radio', { name: /^Stays where it is/ })).toHaveAttribute('aria-checked', 'true');
  await tool('Falls').click();
  await expect.poll(() => falls('Ball')).toEqual({ made: 'wood' });
  await expect(inspector().getByRole('radio', { name: /^Falls, rolls/ })).toHaveAttribute('aria-checked', 'true');
  await expect(view().getByRole('button', { name: 'Pause' })).toBeVisible();
  await inspector().getByRole('button', { name: 'Steel', exact: true }).click();
  await expect.poll(() => falls('Ball')).toEqual({ made: 'steel' });
  await expect(inspector()).toContainText('510 kg');

  // Pushed towards the tower, by a drag from the ball.
  await inspector().getByRole('button', { name: 'Draw the push in the view' }).click();
  const paths = view().getByLabel('How things fall'), from = (await paths.locator('.scene-push-end').boundingBox())!;
  await shell().mouse.move(from.x + 7, from.y + 7);
  await shell().mouse.down();
  await shell().mouse.move(from.x + 60, from.y);
  await shell().mouse.move(from.x + 7 + 18 * 8, from.y - 10);
  await expect(paths).toContainText(/Pushed at 8(\.\d)? m a second/);
  await shell().mouse.up();
  await expect.poll(() => falls('Ball')?.push?.[0]).toBeGreaterThan(7);
  await expect(view().getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(paths.locator('polyline')).not.toHaveCount(0);
  await view().getByRole('button', { name: 'Pause' }).click();
  await view().getByRole('spinbutton', { name: 'Frame', exact: true }).fill('14');
  await shot('44-falls.png');
  // Nothing of the fall is in the file: it says where things start.
  expect(object('Ball')!.at).toEqual([-2.4, 0, 1.6]);
  expect(keys('Ball')).toBeUndefined();

  // Moved while it is somewhere along its way, it goes back to its start and is put from there.
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('g');
  await shell().keyboard.type('x0.2');
  await shell().keyboard.press('Enter');
  await expect.poll(() => object('Ball')!.at[0]).toBeCloseTo(-2.2, 3);
  await expect(view().getByRole('spinbutton', { name: 'Frame', exact: true })).toHaveValue('1');

  await inspector().getByRole('button', { name: 'Keep as keys' }).click();
  await expect.poll(() => falls('Post 4.1')).toBeUndefined();
  const top = keys('Shelf 4')!;
  expect(top[0]!.at[2]).toBeCloseTo(1.81, 2);
  expect(top.at(-1)!.at[2]).toBeLessThan(1);
  await expect(inspector().getByRole('radio', { name: /^Follows its keys/ })).toHaveAttribute('aria-checked', 'true');
  // One step to take back.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => falls('Post 4.1')).toEqual(made);
});

test('cloth and rope: a tablecloth over a table, held and blown, its shape kept, and a rope by its ends', async () => {
  const doc = saved() as unknown as { objects: Record<string, unknown>[]; animation?: unknown }, still = { turn: [0, 0, 0], scale: [1, 1, 1] };
  doc.objects = [...doc.objects.filter((o) => o.kind === 'light' || o.kind === 'camera'), { ...still, id: 'table', name: 'Table', kind: 'cube', at: [0, 0, 0.5], scale: [0.5, 0.5, 0.5], material: { colour: '#7a4f30', metal: 0, rough: 0.6 } },
    { ...still, id: 'cloth', name: 'Cloth', kind: 'plane', at: [0, 0, 1.03], scale: [0.8, 0.8, 1], material: { colour: '#c8443c', metal: 0, rough: 0.8 } },
    { ...still, id: 'rope', name: 'Rope', kind: 'line', at: [0, 1.5, 2], line: { points: [{ at: [-1, 0, 0] }, { at: [0, 0.4, 0] }, { at: [1, 0, 0] }], form: 'pipe', thick: 0.04 }, material: { colour: '#c9a66b', metal: 0, rough: 0.8 } }];
  doc.animation = { fps: 24, start: 1, end: 14 };
  fs.writeFileSync(file(), JSON.stringify(doc));
  await start();
  const hangs = (name: string) => (object(name) as unknown as { hangs?: Record<string, unknown> }).hangs, mesh = (name: string) => (object(name) as unknown as { mesh?: { positions: number[] } }).mesh;
  await outliner().getByRole('button', { name: 'Cloth, plane' }).click();
  await part('Animate');
  await inspector().getByRole('radio', { name: /^Hangs like cloth/ }).click();
  // It lies level, so nothing holds it; and it plays once it is known how it falls.
  await expect.poll(() => hangs('Cloth')).toEqual({ made: 'cotton' });
  await expect(view().getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 60_000 });
  await view().getByRole('button', { name: 'Pause' }).click();
  await view().getByRole('spinbutton', { name: 'Frame', exact: true }).fill('14');
  await shot('47-cloth.png');
  await inspector().getByRole('button', { name: 'Keep this shape' }).click();
  await expect.poll(() => hangs('Cloth')).toBeUndefined();
  // Its middle is on the table, its corners hang beside it.
  const z = mesh('Cloth')!.positions.filter((_, i) => i % 3 === 2);
  expect(Math.max(...z) + 1.03).toBeLessThan(1.06);
  expect(Math.min(...z) + 1.03).toBeLessThan(0.9);
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => hangs('Cloth')).toEqual({ made: 'cotton' });
  await inspector().getByRole('button', { name: 'Silk', exact: true }).click();
  await expect.poll(() => hangs('Cloth')).toEqual({ made: 'silk' });

  await outliner().getByRole('button', { name: 'Rope, line' }).click();
  await inspector().getByRole('radio', { name: /^Swings like a rope/ }).click();
  await expect.poll(() => hangs('Rope')).toEqual({ made: 'cotton', held: 'edge' });
  await expect(inspector().getByRole('group', { name: 'Made of' })).toHaveCount(0);
  await inspector().getByRole('radio', { name: /^Stays where it is/ }).click();
  await expect.poll(() => hangs('Rope')).toBeUndefined();
});

test('hair and fur: fur on a ball, longer and combed down, taken off, and a person with hair grown strand by strand', async () => {
  const doc = saved() as unknown as { objects: Record<string, unknown>[] };
  doc.objects = [...doc.objects.filter((o) => o.kind === 'light' || o.kind === 'camera'), { id: 'pet', name: 'Pet', kind: 'sphere', at: [-1, 0, 0.5], turn: [0, 0, 0], scale: [0.5, 0.5, 0.5], material: { colour: '#7a4f30', metal: 0, rough: 0.8 } }];
  fs.writeFileSync(file(), JSON.stringify({ ...doc, characters: [{ name: 'Ada', at: [0.6, 0, 0], person: { sex: 0, age: 30, height: 1.7, hair: { style: 'bob', colour: '#6b3f22' }, wear: ['tee', 'trousers'] } }] }));
  await start();
  const hair = () => (object('Pet') as unknown as { hair?: Record<string, unknown> }).hair;
  await outliner().getByRole('button', { name: 'Pet, sphere' }).click();
  const group = inspector().getByRole('group', { name: 'Hair and fur' });
  await expect(group.getByRole('slider')).toHaveCount(0);
  await group.getByRole('button', { name: 'Fur' }).click();
  await expect.poll(() => hair()?.many).toBeGreaterThan(1000);
  const was = hair()!;
  await group.getByRole('slider', { name: 'Length' }).focus();
  await shell().keyboard.press('PageUp');
  await expect.poll(() => hair()!.long as number).toBeGreaterThan(was.long as number);
  await group.getByRole('switch', { name: 'Only on top' }).click();
  await expect.poll(() => hair()!.top).toBe(true);
  // It is one thing in the list, not one for each shade of its hair.
  await expect(outliner().getByRole('button', { name: /^Pet/ })).toHaveCount(1);
  await shot('48-fur.png');
  await group.getByRole('button', { name: 'Take it off' }).click();
  await expect.poll(hair).toBeUndefined();

  await outliner().getByRole('button', { name: /^Ada/ }).first().click();
  await inspector().getByRole('radio', { name: 'Face' }).click();
  await inspector().getByRole('combobox', { name: 'Hair' }).click();
  await shell().getByRole('option', { name: 'Strand by strand' }).click();
  const ada = () => (saved() as unknown as { characters: { person: { hair: { style: string; colour: string; strands?: Record<string, number> } } }[] }).characters[0]!.person.hair;
  await expect.poll(() => ada().style).toBe('strands');
  expect(ada().colour).toBe('#6b3f22');
  const long = ada().strands!.long!;
  await expect(shell().getByRole('option')).toHaveCount(0);
  await inspector().getByRole('slider', { name: 'Length', exact: true }).click({ position: { x: 115, y: 8 } });
  await expect.poll(() => ada().strands!.long).toBeGreaterThan(long);
  await shot('49-strands.png');
});

test('things that grow: a forest on a hill, fewer pines, painted and rubbed out, in the morning mist', async () => {
  fs.copyFileSync(path.join(import.meta.dirname, '../../scene-forest.json'), file());
  await start();
  await outliner().getByRole('button', { name: /^Pines, / }).first().click();
  type Doc = { places?: { name: string; many: number; off?: object; paint?: number[][] }[]; world: { mist?: number; sky?: string } };
  const doc = () => saved() as unknown as Doc, pines = () => doc().places?.find((p) => p.name === 'Pines');
  await expect.poll(() => doc().places?.map((p) => p.name)).toEqual(['Pines', 'Rocks', 'Flowers', 'Grass']);
  await expect(inspector()).toContainText('4 kinds, scattered over “Hill”');
  await expect(inspector().getByRole('slider', { name: 'Time' })).toHaveValue('18');
  await shot('50-forest.png');

  // It stands where it grows: moving it does nothing, and says why.
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('g');
  await expect(view()).toContainText('It stands where it grows');

  // A slider from 1 to 20,000 by its place along the track: about three tenths of the way is 20.
  await inspector().getByRole('slider', { name: 'How many' }).fill('302');
  await expect.poll(() => pines()?.many).toBe(20);
  await inspector().getByRole('button', { name: 'Paint more' }).click();
  const brush = view().getByLabel('Paint where Pines grows'), box = (await brush.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height * 0.6;
  await shell().mouse.move(x, y);
  await expect(brush.locator('polygon')).toBeVisible();
  await shot('51-brush.png');
  await shell().mouse.down();
  await shell().mouse.move(x + 40, y, { steps: 3 });
  await shell().mouse.move(x + 160, y + 10, { steps: 6 });
  await shell().mouse.up();
  await expect.poll(() => pines()?.paint?.length ?? 0).toBeGreaterThan(1);
  expect(pines()!.paint!.every((d) => d[3] === 1)).toBe(true);
  await shot('52-painted.png');
  // A stroke is one step back.
  await shell().keyboard.press('Escape');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => pines()?.paint).toBeUndefined();
  await inspector().getByRole('button', { name: 'Rub out' }).click();
  await shell().mouse.click(x, y);
  await expect.poll(() => pines()?.paint?.map((d) => d[3])).toEqual([-1]);

  await inspector().getByRole('slider', { name: 'Time' }).fill('8');
  await inspector().getByRole('slider', { name: 'Mist' }).fill('0.5');
  await expect.poll(() => doc().world).toMatchObject({ mist: 0.5, sky: 'day' });
  await inspector().getByRole('button', { name: 'Snow' }).click();
  await expect.poll(() => (object('Hill') as unknown as { material: { colour: string } }).material.colour).toBe('#eef3f8');
  await shot('53-morning.png');
  await inspector().getByRole('button', { name: 'Stop growing' }).click();
  await expect.poll(() => doc().places?.map((p) => p.name)).toEqual(['Rocks', 'Flowers', 'Grass']);
});

test('a place made by rule: water, thicker pines, one tree moved, a clearing, a cube stood on it, and all of it taken back', async () => {
  test.setTimeout(120_000);
  await start();
  type Hand = { moved?: Record<string, number[]>; gone?: string[]; dabs?: unknown[]; raised?: unknown[]; yours?: { id: string }[] };
  type Rules = { name: string; chance: number; land: { form: string; high: number }; water?: { level: number }; paths?: { goes: string | number[][] }[]; grows: { what: string; thick: number }[]; hand?: Hand };
  const place = () => (saved() as unknown as { places?: Rules[] }).places?.[0], pines = () => place()?.grows.find((g) => g.what === 'pines');
  const rule = (name: string) => inspector().getByRole('button', { name: new RegExp(`^${name}`) });
  await tool('Grow').click();
  await shell().getByRole('menuitem', { name: /^Place/ }).click();
  await expect.poll(() => place()?.name).toBe('Forest');
  // Only the rules are in the file: not a tree of it.
  expect(saved().objects.map((o) => o.name)).toEqual(['Cube', 'Light', 'Camera', 'Sun']);
  await rule('Pines').click();
  const many = async () => Number(((await inspector().getByText(/^[\d,]+ of them$/).textContent()) ?? '0').replace(/\D/g, ''));
  await expect.poll(many, { timeout: 30_000 }).toBeGreaterThan(50);
  await shot('60-place.png');

  // A rule changed: more pines, the same place.
  const before = await many(), thick = pines()!.thick;
  await inspector().getByRole('slider', { name: 'How thick' }).fill('1');
  await expect.poll(() => pines()!.thick).toBeGreaterThan(thick);
  await expect.poll(many, { timeout: 30_000 }).toBeGreaterThan(before);
  await rule('Land').click();
  await inspector().getByRole('slider', { name: 'Height' }).fill('20');
  await expect.poll(() => place()!.land.high).toBe(20);

  // Water, from Add.
  await inspector().getByRole('combobox', { name: 'Add' }).click();
  await shell().getByRole('option', { name: 'Water' }).click();
  await expect.poll(() => place()!.water?.level).toBeGreaterThan(0);
  await shot('61-water.png');

  // A village, from Add, and the weather in one line of its own.
  await inspector().getByRole('combobox', { name: 'Add' }).click();
  await shell().getByRole('option', { name: 'Village' }).click();
  await expect.poll(() => (place() as unknown as { village?: { houses: number } }).village?.houses).toBe(20);
  await rule('Weather').click();
  const world = () => (saved() as unknown as { world: { sky?: string; clouds?: number; falls?: { what: string } } }).world;
  // Drawn without a graphics card, a village takes its time the first time: how long is written down.
  const asked = Date.now(), drawn = { timeout: 30_000 };
  await inspector().getByRole('slider', { name: 'Time' }).fill('22');
  await expect.poll(() => world().sky, drawn).toBeUndefined();
  console.log(`[e2e timing] a village's first night kept after ${Date.now() - asked} ms`);
  await expect(rule('Weather')).toContainText('Night');
  await shot('61b-village-night.png');
  await inspector().getByRole('slider', { name: 'Time' }).fill('15');
  await inspector().getByRole('radio', { name: 'Rain' }).click();
  await expect.poll(() => [world().sky, world().falls?.what], drawn).toEqual(['day', 'rain']);
  await inspector().getByRole('combobox', { name: 'Season' }).click();
  await shell().getByRole('option', { name: 'Autumn' }).click();
  await expect(rule('Weather')).toContainText('Afternoon, autumn, rain');
  await shot('61c-village-rain.png');
  await inspector().getByRole('radio', { name: 'Clear' }).click();
  await expect.poll(() => world().falls, drawn).toBeUndefined();

  // A clearing painted with the brush, one step to take back; then painted again.
  await rule('By you').click();
  await inspector().getByRole('button', { name: 'Paint a clearing' }).click();
  const brush = view().getByLabel('Clear what grows', { exact: true }), box = (await brush.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height * 0.55;
  await shell().mouse.move(x, y);
  await expect(brush.locator('polygon')).toBeVisible();
  await shell().mouse.down();
  await shell().mouse.move(x + 60, y, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => place()!.hand?.dabs?.length ?? 0).toBeGreaterThan(0);
  await shell().keyboard.press('Escape');
  await expect(rule('By you')).toContainText('A clearing');
  await shot('62-clearing.png');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => place()!.hand?.dabs?.length ?? 0).toBe(0);

  // The cube stood on the land: when the land goes up, so does the cube, and it can be taken back.
  await inspector().getByRole('combobox', { name: 'Stand on it' }).click();
  await shell().getByRole('option', { name: 'Cube' }).click();
  await expect.poll(() => place()!.hand?.yours?.map((v) => v.id)).toEqual(['cube']);
  // A house gives way to it, and the ground there with the house: the cube comes to rest on it, about a metre lower.
  await expect.poll(() => object('Cube')!.at[2]!, drawn).toBeCloseTo(9.76, 1);
  const stood = object('Cube')!.at[2]!;
  await rule('Land').click();
  await inspector().getByRole('slider', { name: 'Height' }).fill('40');
  await expect.poll(() => object('Cube')!.at[2]!, { timeout: 30_000 }).toBeGreaterThan(stood + 2);
  await shot('63-stood.png');
  // One step back takes both the land and the cube.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => [place()!.land.high, object('Cube')!.at[2]]).toEqual([20, stood]);

  // A click on a tree of the place takes that one: dragged by its foot, then taken away.
  const bar = view().locator('.scene-thing-bar');
  await expect(async () => {
    const at = (await canvas().boundingBox())!;
    for (let i = 0; i < 40 && !(await bar.isVisible()); i++) { await shell().mouse.click(at.x + at.width * (0.3 + 0.05 * (i % 8)), at.y + at.height * (0.4 + 0.05 * Math.floor(i / 8))); await shell().waitForTimeout(60); }
    await expect(bar).toBeVisible({ timeout: 100 });
  }).toPass({ timeout: 30_000 });
  await shot('64-tree.png');
  const knob = (await view().locator('.scene-thing circle').boundingBox())!;
  await shell().mouse.move(knob.x + 13, knob.y + 13);
  await shell().mouse.down();
  await shell().mouse.move(knob.x + 53, knob.y + 23, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => Object.keys(place()!.hand?.moved ?? {}).length).toBe(1);
  await expect(bar).toBeVisible();
  await shell().keyboard.press('x');
  await expect.poll(() => place()!.hand?.gone?.length).toBe(1);
  await rule('By you').click();
  await inspector().getByRole('button', { name: /^Take back: .*taken away$/ }).click();
  await expect.poll(() => place()!.hand?.gone?.length ?? 0).toBe(0);

  // Another like it: the same rules, another chance; what was done by hand stays.
  const chance = place()!.chance;
  await inspector().getByRole('button', { name: 'Another like it' }).click();
  await expect.poll(() => place()!.chance).toBe(chance + 1);
  expect(place()!.hand?.yours).toHaveLength(1);

  // A copy is a place of its own, by the same rules; one step takes it away again.
  const names = () => ((saved() as unknown as { places?: Rules[] }).places ?? []).map((p) => p.name);
  await outliner().getByRole('button', { name: /^Forest, place/ }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Shift+D');
  await shell().keyboard.press('Escape');
  await expect.poll(names).toEqual(['Forest', 'Forest.001']);
  await shell().keyboard.press('Control+z');
  await expect.poll(names).toEqual(['Forest']);

  // Deleted, all of it goes and the cube stays.
  await outliner().getByRole('button', { name: /^Forest, place/ }).click();
  await view().locator('.scene-stage').focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => (saved() as unknown as { places?: Rules[] }).places?.length ?? 0).toBe(0);
  expect(object('Cube')).toBeTruthy();
});

test('Scenes as pictures shows each scene through its camera, and a click goes back into it', async () => {
  await start();
  await runTool(shell(), 'Scenes as pictures');
  const wall = shell().getByRole('group', { name: 'Your scenes' });
  await expect(wall.getByRole('button', { name: /^Still life/ }).locator('img')).toBeVisible();
  await shot('scene-wall.png');
  await wall.getByRole('button', { name: /^Still life/ }).click();
  await expect(canvas()).toBeVisible();
  await expect(wall).toHaveCount(0);
});

test('letters: words that stand in the scene, with a font, depth and rounded edges', async () => {
  await start();
  const word = () => (JSON.parse(fs.readFileSync(file(), 'utf8')) as { objects: { kind: string; at: number[]; letters?: Record<string, unknown> }[] }).objects.find((o) => o.kind === 'text');
  await shell().getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Letters' }).click();
  await expect.poll(() => word()?.letters).toEqual({ text: 'Hello', style: 'sans', height: 1, depth: 0.25, round: 0.02 });
  const group = shell().getByRole('group', { name: 'Letters' });
  await group.getByRole('textbox', { name: 'What Letters says' }).fill('HILL\nMILL');
  await group.getByRole('combobox', { name: 'Font' }).click();
  await shell().getByRole('option', { name: 'Serif' }).click();
  await expect.poll(() => word()?.letters).toMatchObject({ text: 'HILL\nMILL', style: 'serif' });
  // Two lines of capitals a metre tall stand 2.6 m high, on the floor. Straight ones: small letters and numbers reach
  // higher or lower in some fonts (Georgia's 3 hangs below the line).
  await expect(shell().getByLabel('About Letters')).toContainText(/2\.[56]\d* m/);
  await shell().keyboard.press('Escape');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'letters.png') }); }
});

test('what is moved lines up with what is near it, and moves freely with Alt held', async () => {
  const doc = JSON.parse(fs.readFileSync(file(), 'utf8')) as { objects: Record<string, unknown>[] };
  doc.objects.push({ ...doc.objects[0], id: 'post', name: 'Post', at: [4, 0.4, 1], scale: [0.5, 0.5, 1] });
  fs.writeFileSync(file(), JSON.stringify(doc));
  await start();
  await outliner().getByRole('button', { name: 'Post, cube' }).click();
  const box = (await canvas().boundingBox())!, changing = view().getByLabel('Changing');
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await shell().mouse.move(from.x, from.y);
  await shell().keyboard.press('g');
  await shell().keyboard.press('y');
  // Slowly along y until its middle is in line with the cube's.
  let steps = 0;
  for (; steps < 60 && !(await changing.textContent())?.includes('in line with Cube'); steps++) await shell().mouse.move(from.x - steps * 2, from.y + steps * 2);
  await expect(changing).toContainText('in line with Cube');
  await expect(view().locator('.scene-lines line')).toHaveCount(1);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'in-line.png') });
  await shell().keyboard.down('Alt');
  await shell().mouse.move(from.x - steps * 2 + 1, from.y + steps * 2);
  await expect(changing).not.toContainText('in line');
  await shell().keyboard.up('Alt');
  await shell().mouse.move(from.x - steps * 2, from.y + steps * 2);
  await expect(changing).toContainText('in line with Cube');
  await shell().keyboard.press('Enter');
  // Its middle, or a side, is exactly where the cube's is.
  await expect.poll(() => [-0.5, 0, 0.5].some((y) => Math.abs((object('Post')!.at[1] ?? 9) - y) < 1e-3)).toBe(true);
});
