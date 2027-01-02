import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barTools, launch, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';
import { KEPT_OPEN } from './kept-open';

/** What fills the window to make one thing by hand: materials and people. */
// Each step waits for a picture drawn without a graphics card: up to 60 seconds a test on CI's Windows machines.
test.describe.configure({ timeout: 180_000 });
type Scene = { objects: { id: string; name: string; material?: object }[]; characters?: object[] };
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const file = () => path.join(userData, 'workspace', 'scene', 'Studio', 'Still life.json');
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
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-makers-'));
  fs.mkdirSync(path.dirname(file()), { recursive: true });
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
const view = (): Locator => shell().getByRole('region', { name: '3D: Still life' });
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Scene;
const people = () => saved().characters ?? [];
const outliner = (): Locator => shell().getByRole('navigation', { name: 'In this scene' });
const inspector = (): Locator => shell().locator('.scene-inspector');
const tool = (name: string) => barTools(shell()).or(shell().locator('.scene-tools')).getByRole('button', { name, exact: true }).first();
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};
/** How light a small square of the window is, 0 to 255. */
const lightAt = async (x: number, y: number): Promise<number> => {
  const png = (await shell().screenshot({ clip: { x: x - 10, y: y - 10, width: 20, height: 20 } })).toString('base64');
  return shell().evaluate(async (data) => { const i = new Image(); i.src = `data:image/png;base64,${data}`; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d')!; g.drawImage(i, 0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return (d[0]! + d[1]! + d[2]!) / 3; }, png);
};
async function start(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, stored: KEPT_OPEN, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('3D');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('region', { name: '3D: Still life' }).getByRole('application', { name: '3D view' })).toBeVisible();
}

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

test('the person maker: the skin’s color follows its slider', async () => {
  await start();
  await tool('Add').click();
  await shell().getByRole('menuitem', { name: /^Person/ }).click();
  await inspector().getByRole('button', { name: 'Shape it by hand…' }).click();
  const maker = shell().getByRole('dialog', { name: 'Person maker' }), stage = maker.getByRole('img', { name: 'The person, as they will look' });
  await maker.getByRole('radio', { name: 'Skin and eyes' }).click();
  const cheek = async () => { const box = (await stage.boundingBox())!; return lightAt(box.x + box.width / 2 - 65, box.y + box.height * 0.52 + 10); };
  await maker.getByRole('slider', { name: 'Color', exact: true }).focus();
  await shell().keyboard.press('Home');
  await expect.poll(cheek, { timeout: 20_000 }).toBeGreaterThan(120);
  const light = await cheek();
  await shell().keyboard.press('End');
  await expect.poll(cheek, { timeout: 20_000 }).toBeLessThan(light * 0.75);
});

test('the person maker’s skin and hair: lipstick, a tattoo placed and moved, a scar drawn by hand, a sweater in the way, and a beard', async () => {
  test.setTimeout(120_000);
  await start();
  await tool('Add').click();
  await shell().getByRole('menuitem', { name: /^Person/ }).click();
  type Put = { kind: string; on: string; at: number[]; size: number; what?: string; lines?: number[][] };
  const real = () => (people()[0] as unknown as { person?: { real?: { pores?: number; grows?: object; makeup?: { lips?: { much: number } }; nails?: object; marks?: Put[] } } } | undefined)?.person?.real;
  await inspector().getByRole('button', { name: 'Shape it by hand…' }).click();
  const maker = shell().getByRole('dialog', { name: 'Person maker' }), stage = maker.getByRole('img', { name: 'The person, as they will look' });
  await maker.getByRole('radio', { name: 'Skin and eyes' }).click();
  await maker.getByRole('slider', { name: 'Pores' }).focus();
  await shell().keyboard.press('End');
  await maker.getByRole('radio', { name: 'Makeup' }).click();
  await maker.getByRole('slider', { name: 'Lips' }).focus();
  await shell().keyboard.press('End');
  await expect(maker.getByRole('slider', { name: 'Gloss' })).toBeVisible();
  await maker.getByRole('radio', { name: 'Marks' }).click();
  const box = (await stage.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height * 0.53, mouse = shell().mouse;
  await maker.getByRole('button', { name: 'Swallow' }).click();
  await mouse.click(x + 105, y - 20);
  const list = maker.getByRole('listbox', { name: 'On the skin' });
  await expect(list.getByRole('option', { name: 'Swallow' })).toHaveAttribute('aria-selected', 'true');
  await expect(maker.locator('.person-ring')).toBeVisible();
  await mouse.move(x + 105, y - 20); await mouse.down(); await mouse.move(x + 95, y + 40, { steps: 4 }); await mouse.up();
  await maker.getByRole('slider', { name: 'Size' }).focus();
  await shell().keyboard.press('Home');
  await maker.getByRole('radio', { name: 'Scar' }).click();
  await mouse.move(x - 110, y - 40); await mouse.down(); await mouse.move(x - 90, y + 30, { steps: 8 }); await mouse.up();
  await expect(list.getByRole('option')).toHaveCount(2);
  await shell().waitForTimeout(2500);
  await shot('62-person-skin.png');
  await maker.getByRole('switch', { name: 'Whole body' }).click();
  await maker.getByRole('option', { name: 'Scar' }).click();
  await maker.getByRole('radio', { name: 'Mole' }).click();
  await mouse.click(x, box.y + box.height * 0.36);
  await expect(maker.getByRole('status')).toHaveText(/is in the way/);
  await shell().keyboard.press('Escape');
  await maker.getByRole('radio', { name: 'Hair', exact: true }).click();
  await maker.getByRole('radio', { name: 'Face', exact: true }).last().click();
  await maker.getByRole('slider', { name: 'Beard' }).focus();
  await shell().keyboard.press('End');
  await maker.getByRole('radio', { name: 'Chin' }).click();
  await shell().waitForTimeout(1500);
  await shot('63-person-beard.png');
  await maker.getByRole('button', { name: 'Done' }).click();
  await expect(maker).toHaveCount(0);
  await expect.poll(() => real()?.marks?.length).toBe(2);
  expect(real()).toMatchObject({ grows: { beard: { much: 1, long: 0.014, cut: 'chin' } } });
  const [tattoo, scar] = real()!.marks!;
  expect(tattoo).toMatchObject({ kind: 'tattoo', on: 'face', what: 'swallow', size: 0.01 });
  expect(tattoo!.at[1]!).toBeGreaterThan(0.44);
  expect(scar!.lines![0]!.length).toBeGreaterThan(6);
  expect(real()).toMatchObject({ pores: 1, makeup: { lips: { much: 1 } } });
});

test('the person maker’s expressions: a look to begin with, one brow raised, and the face pulled by hand', async () => {
  await start();
  await tool('Add').click();
  await shell().getByRole('menuitem', { name: /^Person/ }).click();
  const express = () => (people()[0] as unknown as { person?: { real?: { express?: Record<string, number> } } } | undefined)?.person?.real?.express;
  await inspector().getByRole('button', { name: 'Shape it by hand…' }).click();
  const maker = shell().getByRole('dialog', { name: 'Person maker' }), stage = maker.getByRole('img', { name: 'The person, as they will look' });
  await maker.getByRole('radio', { name: 'Expression', exact: true }).click();
  await maker.getByRole('radio', { name: 'Laugh' }).click();
  await expect(maker.getByRole('radio', { name: 'Laugh' })).toHaveAttribute('aria-checked', 'true');
  await maker.getByRole('radio', { name: 'Brows' }).click();
  await maker.getByRole('switch', { name: 'Pull both sides' }).click();
  await maker.getByRole('slider', { name: 'Brows, left' }).focus();
  await shell().keyboard.press('End');
  await expect(maker.getByRole('radio', { name: 'Laugh' })).toHaveAttribute('aria-checked', 'false');
  await shell().waitForTimeout(2500);
  await shot('64-person-laugh.png');
  // The lower lip pulled down by hand.
  const box = (await stage.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height * 0.64, mouse = shell().mouse;
  await mouse.move(x, y); await mouse.down(); await mouse.move(x, y + 30, { steps: 5 }); await mouse.up();
  await maker.getByRole('button', { name: 'Done' }).click();
  await expect(maker).toHaveCount(0);
  await expect.poll(() => express()?.['browsUp:l']).toBe(1);
  expect((express()!.open ?? 0) + (express()!.lowerLip ?? 0) + (express()!['lowerLip:l'] ?? 0)).toBeGreaterThan(0.41);
  await inspector().getByRole('radio', { name: 'Face' }).click();
  await expect(inspector().getByText('Your own')).toBeVisible();
});

test('a face looked at closely is lit in the Rendered look too, with the scene’s only light behind it', async () => {
  const dark = structuredClone(STARTER); dark.world.strength = 0; dark.objects.find((o) => o.kind === 'light')!.at = [0, 4, 3];
  fs.writeFileSync(file(), JSON.stringify(dark));
  await start();
  await tool('Add').click();
  await shell().getByRole('menuitem', { name: /^Person/ }).click();
  await shell().getByRole('radiogroup', { name: 'Work on' }).getByRole('radio', { name: 'Look', exact: true }).click();
  await tool('Rendered').click();
  await shell().getByRole('radiogroup', { name: 'Work on' }).getByRole('radio', { name: 'Animate', exact: true }).click();
  await inspector().getByRole('radio', { name: 'Talk', exact: true }).click();
  await inspector().getByRole('button', { name: 'See the face' }).click();
  await expect(shell().locator('.scene-stage[data-rendered]')).toBeVisible({ timeout: 90_000 });
  const box = (await view().getByRole('application', { name: '3D view' }).boundingBox())!;
  await expect.poll(() => lightAt(box.x + box.width / 2, box.y + box.height / 2), { timeout: 30_000 }).toBeGreaterThan(60);
  await shot('66-face-rendered.png');
});

test('a person who talks: words typed for them, an expression later on, both moved on the timeline', async () => {
  await start();
  await tool('Add').click();
  await shell().getByRole('menuitem', { name: /^Person/ }).click();
  const talk = () => (saved() as unknown as { characters?: { says?: { words: string; start: number; end: number }[]; looks?: { frame: number; look: Record<string, number> }[]; lively?: boolean }[] }).characters?.[0];
  await expect.poll(() => !!talk()).toBe(true);
  await shell().getByRole('radiogroup', { name: 'Work on' }).getByRole('radio', { name: 'Animate', exact: true }).click();
  await inspector().getByRole('radio', { name: 'Talk', exact: true }).click();
  const box = inspector().getByRole('textbox'), frame = view().getByRole('spinbutton', { name: 'Frame' });
  await box.fill('Hello, my friend.');
  await inspector().getByRole('button', { name: 'Say it here' }).click();
  await expect.poll(() => talk()?.says?.[0]?.words).toBe('Hello, my friend.');
  // The next line begins after the first.
  await inspector().getByRole('button', { name: 'Say more after it' }).click();
  await expect(box).toHaveValue('');
  await box.fill('How do you do?');
  await inspector().getByRole('button', { name: 'Say it here' }).click();
  await expect.poll(() => talk()?.says?.length).toBe(2);
  expect(talk()!.says![1]!.start).toBeGreaterThan(talk()!.says![0]!.end);
  await inspector().getByRole('radio', { name: 'Smile' }).click();
  await expect.poll(() => talk()?.looks?.[0]?.look['smile:l']).toBeGreaterThan(0.5);
  await frame.fill('8'); await frame.press('Enter');
  await expect(inspector().getByRole('radio', { name: 'At ease' })).toHaveAttribute('aria-checked', 'true');
  await expect(box).toHaveValue('Hello, my friend.');
  await inspector().getByRole('button', { name: 'See the face' }).click();
  await shell().waitForTimeout(1500);
  await shot('65-person-talks.png');
  // The second line dragged later by hand, then taken away with the keyboard.
  const line = view().getByRole('group', { name: /^Words of/ }).getByRole('button', { name: /^Says How do you do/ }), was = talk()!.says![1]!, at = (await line.boundingBox())!, mouse = shell().mouse;
  await mouse.move(at.x + 12, at.y + 10); await mouse.down(); await mouse.move(at.x + 42, at.y + 10, { steps: 4 }); await mouse.up();
  await expect.poll(() => talk()!.says![1]!.start).toBeGreaterThan(was.start);
  expect(talk()!.says![1]!.end - talk()!.says![1]!.start).toBe(was.end - was.start);
  await line.focus(); await shell().keyboard.press('Delete');
  await expect.poll(() => talk()?.says?.length).toBe(1);
  await inspector().getByRole('switch', { name: 'Blinks and small looks' }).click();
  await expect.poll(() => talk()?.lively).toBe(false);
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

test('nodes by hand: several moved and copied at once, one switched off, one made another kind, one dropped on a wire, and wires pulled off and cut', async () => {
  test.setTimeout(120_000);
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await inspector().getByRole('button', { name: 'Make a material…' }).click();
  const maker = shell().getByRole('dialog', { name: 'Material maker' }), node = (name: string) => maker.getByRole('group', { name, exact: true }), wires = maker.locator('path.ui-cable[data-cable]'), mouse = shell().mouse;
  const middle = async (of: Locator) => { const b = (await of.boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
  const drag = async (from: readonly [number, number], to: readonly [number, number]) => { await mouse.move(...from); await mouse.down(); await mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 }); await mouse.move(...to, { steps: 4 }); await mouse.up(); };
  await maker.getByRole('button', { name: 'Mossy rock', exact: true }).click();
  await maker.getByRole('radio', { name: 'Nodes' }).click();
  await expect(wires).toHaveCount(2);
  // Two chosen, moved by one of them.
  const head = (name: string) => node(name).locator('.ui-patch-head');
  await head('Rock').click();
  await head('Moss').click({ modifiers: ['Shift'] });
  await expect(maker.getByRole('region', { name: '2 nodes' })).toBeVisible();
  const was = [await middle(node('Rock')), await middle(node('Moss'))], at = await middle(head('Moss'));
  await drag(at, [at[0], at[1] + 64]);
  for (const [i, name] of ['Rock', 'Moss'].entries()) expect((await middle(node(name)))[1] - was[i]![1]).toBeGreaterThan(40);
  // In a frame with a name, and that frame moved by it.
  await maker.getByRole('button', { name: 'In a frame' }).click();
  await maker.getByRole('textbox', { name: 'Name of the frame' }).fill('The stone');
  await shell().keyboard.press('Enter');
  const frame = maker.getByRole('button', { name: 'The stone' }), held = await middle(frame), rock = await middle(node('Rock'));
  await drag(held, [held[0], held[1] - 48]);
  expect(rock[1] - (await middle(node('Rock')))[1]).toBeGreaterThan(30);
  await shot('59-nodes-frame.png');
  await maker.getByRole('button', { name: 'Without the frame' }).click();
  await expect(frame).toHaveCount(0);
  await head('Rock').click();
  await head('Moss').click({ modifiers: ['Shift'] });
  await shell().keyboard.press('Control+d');
  await expect(node('Rock')).toHaveCount(2);
  await expect(wires).toHaveCount(3);
  await shell().keyboard.press('Delete');
  await expect(node('Rock')).toHaveCount(1);
  // Off and on again.
  await head('Moss').click();
  await shell().keyboard.press('m');
  await expect(node('Moss')).toHaveAttribute('data-off', 'true');
  await expect(maker.getByRole('button', { name: 'Switch on' })).toBeVisible();
  await shot('60-nodes-off.png');
  await shell().keyboard.press('m');
  await expect(node('Moss')).not.toHaveAttribute('data-off', 'true');
  // Another kind in its place.
  await maker.getByRole('button', { name: 'Change to…' }).click();
  await shell().getByRole('dialog', { name: 'Change it to' }).getByRole('combobox').fill('snow');
  await shell().keyboard.press('Enter');
  await expect(node('Snow')).toBeVisible();
  await expect(wires).toHaveCount(2);
  // A wire pulled off its input, and let go over nothing.
  const into = await middle(maker.getByRole('button', { name: 'Snow On input' }));
  await drag(into, [into[0] - 30, into[1] + 260]);
  await expect(wires).toHaveCount(1);
  await shell().keyboard.press('Control+z');
  await expect(wires).toHaveCount(2);
  // One that nothing comes from, let go on the wire between them.
  await maker.getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('dialog', { name: 'Add a node' }).getByRole('combobox').fill('dirt');
  await shell().keyboard.press('Enter');
  await expect(node('Dirt')).toBeVisible();
  const from = await middle(head('Dirt')), body = await middle(node('Dirt')), a = await middle(maker.getByRole('button', { name: 'Snow Material output' })), b = await middle(maker.getByRole('button', { name: 'Material Material input' })), on = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  await drag(from, [on[0] + from[0] - body[0], on[1] + from[1] - body[1]]);
  await expect(wires).toHaveCount(3);
  await shot('61-nodes-put-in.png');
  // A stroke through a wire cuts it.
  await head('Dirt').click();
  await shell().keyboard.press('Delete');
  await expect(wires).toHaveCount(2);
  const end = await middle(maker.getByRole('button', { name: 'Material Material input' })), mid = [(a[0] + end[0]) / 2, (a[1] + end[1]) / 2] as const;
  await shell().keyboard.down('Control');
  await drag([mid[0], mid[1] - 40], [mid[0], mid[1] + 40]);
  await shell().keyboard.up('Control');
  await expect(wires).toHaveCount(1);
});

test('nodes as a group: its sliders on the front, opened, a setting ticked, kept for later and taken apart', async () => {
  test.setTimeout(120_000);
  await start();
  await outliner().getByRole('button', { name: 'Cube, cube' }).click();
  await inspector().getByRole('button', { name: 'Make a material…' }).click();
  const maker = shell().getByRole('dialog', { name: 'Material maker' }), node = (name: string) => maker.getByRole('group', { name, exact: true }), head = (name: string) => node(name).locator('.ui-patch-head'), wires = maker.locator('path.ui-cable[data-cable]');
  await maker.getByRole('button', { name: 'Mossy rock', exact: true }).click();
  await maker.getByRole('radio', { name: 'Nodes' }).click();
  await head('Moss').click();
  await shell().keyboard.press('Control+g');
  await expect(node('Group')).toHaveAttribute('data-several', 'true');
  await expect(wires).toHaveCount(2);
  const card = maker.getByRole('region', { name: 'Group' });
  await card.getByRole('textbox', { name: 'Name of the group' }).fill('Mossy');
  await shell().keyboard.press('Enter');
  const mossy = maker.getByRole('region', { name: 'Mossy' });
  await expect(mossy.getByRole('slider')).toHaveCount(1);
  await shot('62-nodes-group.png');
  // Inside: a way in, what is in it, a way out; a tick brings a slider to the front.
  await mossy.getByRole('button', { name: 'Open it' }).click();
  await expect(maker.getByRole('navigation', { name: 'Open groups' })).toContainText('Mossy');
  await expect(wires).toHaveCount(2);
  for (const name of ['In', 'Moss', 'Out']) await expect(node(name)).toBeVisible();
  await head('Moss').click();
  await maker.getByRole('button', { name: 'Thick on the front of Mossy' }).click();
  await expect(maker.getByRole('button', { name: 'Thick on the front of Mossy' })).toHaveAttribute('aria-pressed', 'true');
  await shot('63-nodes-inside.png');
  // Back with Escape; it is chosen, and has the new slider.
  await shell().keyboard.press('Escape');
  await expect(mossy.getByRole('slider', { name: 'Thick' })).toBeVisible();
  // Kept, and added from the list.
  await mossy.getByRole('button', { name: 'Keep for later' }).click();
  await expect(mossy.getByRole('button', { name: 'Forget it' })).toBeVisible();
  await maker.getByRole('button', { name: 'Add', exact: true }).click();
  await maker.getByRole('combobox', { name: 'Find a node' }).fill('mossy');
  await shell().keyboard.press('Enter');
  await expect(node('Mossy')).toHaveCount(2);
  await mossy.getByRole('button', { name: 'Take away' }).click();
  await head('Mossy').click();
  await mossy.getByRole('button', { name: 'Ungroup' }).click();
  await expect(node('Moss')).toBeVisible();
  await expect(node('Mossy')).toHaveCount(0);
  await expect(wires).toHaveCount(2);
});
