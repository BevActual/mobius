import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

type Shape = { id: string; name: string; kind: string; size?: number[]; r?: number; r2?: number; h?: number; at: number[]; op?: string; hidden?: boolean };
type Part = { version: 1; shapes: Shape[] };

/** CAD as it is with the Desk on. MOBIUS_DESK=off runs the same with today's side bar. */
const DESK = process.env.MOBIUS_DESK !== 'off';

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
/** The part's shapes and named sizes, in the left panel. */
const shapes = (): Locator => shell().getByRole('navigation', { name: 'In this part' });
/** One of the views at the foot of the 3D view. */
const look = async (name: string) => {
  if (!DESK) { await view().getByRole('group', { name: 'Views' }).getByRole('button', { name, exact: true }).click(); return; }
  await view().getByRole('button', { name: 'Look from' }).click();
  await shell().getByRole('menuitemcheckbox', { name: new RegExp(`^${name}`) }).click();
};
/** That the 3D view shows and not the sheet: what stands on it only there. */
const threeD = () => (DESK ? view().locator('.cad-whole-size').first() : view().getByRole('group', { name: 'Views' }));
/** A shape or a finish: in the bar, or in More at the foot of the view. */
const addFrom = async (inBar: string, inMenu: string) => {
  if (!DESK) { await shell().getByRole('button', { name: inBar }).click(); return; }
  await shell().getByRole('button', { name: 'Add a shape' }).click();
  await shell().getByRole('menuitem', { name: inMenu }).click();
};
/** Saves the part for a printer or another app, from Share. */
const exportAs = async (kind: string) => {
  if (!DESK) { await inspector().getByRole('group', { name: 'Export' }).getByRole('button', { name: kind }).click(); return; }
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await shell().getByRole('menuitem', { name: new RegExp(`^${kind}`) }).click();
};
/** With no side bar, what a step has beyond its sizes is folded under them. */
const unfold = async () => { const rest = inspector().locator('.cad-rest:not([open]) > summary'); if (await rest.count()) await rest.click(); };
/** One of the ways of working in the bar. */
/** The size of the picture on the clipboard. */
const copied = () => shell().evaluate(async () => {
  const [item] = await navigator.clipboard.read();
  const picture = await createImageBitmap(await item!.getType('image/png'));
  return [picture.width, picture.height];
});
const go = (name: 'Shape' | 'Check' | 'Drawing') => shell().getByRole('radio', { name, exact: true }).click();
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};
/** Types a number into an Inspector field, as a person would. */
async function setNumber(label: string, value: number | string): Promise<void> {
  const field = inspector().getByLabel(label, { exact: true });
  if (!(await field.isVisible())) await unfold();
  await field.fill(String(value));
}

async function start(replies: ModelReply[] = []): Promise<void> {
  // The harness's own start, with the Desk on: it writes nothing where there is a file already.
  if (DESK) fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ desk: 'on', agentPrivateUrls: true, setupDone: true, approvalMode: 'manual', morningBrief: false, foresight: 'off' }));
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(DESK ? shell().getByRole('button', { name: 'Back to Desk' }) : shell().getByRole('textbox', { name: 'Message Mobius' })).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(DESK ? 'Bracket' : 'CAD');
  // On the Desk the part is found by its name.
  if (DESK) await expect(shell().getByRole('option').first()).toHaveAccessibleName(/^Bracket/);
  await shell().keyboard.press('Enter');
  await expect(canvas()).toBeVisible();
}

test('a part is shapes in order: add a plate, cut a hole through it, see its size and volume, and export it for printing', async () => {
  await start();
  await expect(shell().getByRole('button', { name: 'Add a shape' })).toBeVisible();
  await shot('model-empty.png');

  await shell().getByRole('button', { name: 'Add a box' }).click();
  await expect(inspector().getByLabel('Shape name')).toHaveValue('Box');
  await unfold();
  await inspector().getByLabel('Shape name').fill('Plate');
  await setNumber('Width', 60);
  await setNumber('Depth', 40);
  await setNumber('Height', 5);
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('60 × 40 × 5 mm');
  await expect.poll(() => saved().shapes[0]?.size).toEqual([60, 40, 5]);

  // A cylinder lands on top of what is there; made a cut and put down at the floor, it is a hole right through.
  await shell().getByRole('button', { name: 'Add a cylinder' }).click();
  await expect.poll(() => saved().shapes[1]?.at).toEqual([0, 0, 5]);
  await unfold();
  await inspector().getByRole('radio', { name: 'Cut' }).click();
  await setNumber('Radius', 3);
  await setNumber('Height', 5);
  await setNumber('Left, right', -22);
  await setNumber('Front, back', -12);
  await setNumber('Up', 0);
  await expect.poll(() => saved().shapes[1]).toMatchObject({ kind: 'cylinder', r: 3, h: 5, at: [-22, -12, 0], op: 'cut' });
  await expect(shapes().getByRole('button', { name: 'Cylinder, cuts' })).toBeVisible();
  // 60 × 40 × 5 = 12 cm³, less the hole (about 0.14).
  await expect(view().getByLabel('Volume')).toHaveText(/^11\.8\d cm³$/);
  await shot('model-plate-with-hole.png');

  // Nothing chosen: the part's own facts, and export.
  await view().locator('.cad-stage').press('Escape');
  await expect(inspector()).toContainText('This part');
  if (DESK) await expect(shell().getByRole('region', { name: 'Printing' })).toContainText('About 15 g of PLA if printed solid');
  else await expect(inspector()).toContainText('about 14.7 g');
  await shot('model-part.png');
  await exportAs('STL');
  await expect(shell().getByRole('status').filter({ hasText: 'Saved Bracket.stl' })).toBeVisible();
  const stl = fs.readFileSync(path.join(folder(), 'Bracket files', 'Bracket.stl'));
  // Binary STL: an 80-byte header, the count, then 50 bytes a triangle.
  expect(stl.length).toBe(84 + 50 * stl.readUInt32LE(80));
  expect(stl.readUInt32LE(80)).toBeGreaterThan(12);
  await exportAs('3MF');
  await expect.poll(() => fs.existsSync(path.join(folder(), 'Bracket files', 'Bracket.3mf'))).toBe(true);
  expect(fs.readFileSync(path.join(folder(), 'Bracket files', 'Bracket.3mf')).subarray(0, 2).toString()).toBe('PK');
  // Exported again: the new STL takes the old one's place.
  fs.writeFileSync(path.join(folder(), 'Bracket files', 'Bracket.stl'), 'old');
  await exportAs('STL');
  const again = path.join(folder(), 'Bracket files', 'Bracket.stl');
  await expect.poll(() => (fs.existsSync(again) ? fs.readFileSync(again).length : 0)).toBe(stl.length);
  expect(fs.readdirSync(path.join(folder(), 'Bracket files')).filter((f) => f.endsWith('.stl'))).toEqual(['Bracket.stl']);

  // STEP comes from CAD's exact kernel (Open CASCADE): true circles, for other CAD apps. Without it, CAD says so.
  await exportAs('STEP');
  if (process.env.MOBIUS_OCCT) {
    await expect(shell().getByRole('status').filter({ hasText: 'Saved Bracket.step' })).toBeVisible();
    const step = fs.readFileSync(path.join(folder(), 'Bracket files', 'Bracket.step'), 'utf8');
    expect(step.startsWith('ISO-10303-21')).toBe(true);
    expect(step).toContain('CYLINDRICAL_SURFACE');
  } else {
    await expect(shell().getByRole('status').filter({ hasText: 'exact kernel (Open CASCADE)' })).toBeVisible();
  }
});

test('in the 3D view: click a shape to choose it, drag it along the floor, nudge, hide, undo and delete it', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [{ id: 's1', name: 'Block', kind: 'box', size: [30, 30, 30], at: [0, 0, 0] }] }));
  await start();
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('30 × 30 × 30 mm');
  await look('Top');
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
  await expect.poll(() => saved().shapes[0]!.at[0]).toBeGreaterThan(3);
  await expect.poll(() => Math.abs(saved().shapes[0]!.at[1] ?? 99)).toBeLessThan(3);
  const [x, y] = saved().shapes[0]!.at as [number, number];

  // Arrows nudge a millimetre, Shift ten; Page Up raises it.
  await shell().keyboard.press('ArrowLeft');
  await shell().keyboard.press('Shift+ArrowUp');
  await shell().keyboard.press('PageUp');
  await expect.poll(() => saved().shapes[0]!.at).toEqual([x - 1, y + 10, 1]);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().shapes[0]!.at[2]).toBe(0);

  await shapes().getByRole('button', { name: 'Hide Block' }).click();
  await expect.poll(() => saved().shapes[0]!.hidden).toBe(true);
  await expect(view().getByLabel('Size', { exact: true })).toHaveCount(0);
  await shapes().getByRole('button', { name: 'Show Block' }).click();
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('30 × 30 × 30 mm');

  await shapes().getByRole('button', { name: 'Block, adds' }).click();
  await view().locator('.cad-stage').focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => saved().shapes.length).toBe(0);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().shapes.length).toBe(1);
});

test('drawn and turned shapes from outlines, rounded edges, and copies in a row, round a circle and mirrored', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [{ id: 's1', name: 'Plate', kind: 'box', size: [60, 40, 4], at: [0, 0, 0] }] }));
  await start();
  // Four corner holes: one cylinder that cuts, mirrored both ways.
  await shell().getByRole('button', { name: 'Add a cylinder' }).click();
  await unfold();
  await inspector().getByRole('radio', { name: 'Cut' }).click();
  await setNumber('Radius', 2);
  await setNumber('Height', 4);
  await setNumber('Left, right', 24);
  await setNumber('Front, back', 14);
  await setNumber('Up', 0);
  await unfold();
  await inspector().locator('summary', { hasText: /^Copies/ }).click();
  await inspector().getByRole('switch', { name: 'Across left and right (x = 0)' }).click();
  await inspector().getByRole('switch', { name: 'Across front and back (y = 0)' }).click();
  await expect.poll(() => saved().shapes[1]).toMatchObject({ op: 'cut', mirror: ['x', 'y'] });
  await expect(inspector()).toContainText('4 in all');
  // 60 × 40 × 4 = 9.6 cm³, less four holes of about 0.05 each.
  await expect(view().getByLabel('Volume')).toHaveText(/^9\.4\d cm³$/);

  // A row of pegs along the plate, rounded.
  await view().locator('.cad-stage').press('Escape');
  await shell().getByRole('button', { name: 'Add a box' }).click();
  await setNumber('Width', 6);
  await setNumber('Depth', 6);
  await setNumber('Height', 6);
  await setNumber('Left, right', -20);
  await setNumber('Round the edges', 1.5);
  await unfold();
  await inspector().locator('summary', { hasText: /^Copies/ }).click();
  await setNumber('How many in the row', 5);
  await setNumber('Each step X', 10);
  await expect.poll(() => saved().shapes[2]).toMatchObject({ round: 1.5, repeat: { count: 5, step: [10, 0, 0] }, at: [-20, 0, 4] });
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('60 × 40 × 10 mm');
  await shot('model-copies.png');

  // A turned knob from a starting side, one point moved by typing.
  await shell().getByRole('button', { name: 'Add a shape' }).click();
  await shell().getByRole('menuitem', { name: 'Turned shape' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Draw the side to turn' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Knob' }).click();
  await dialog.getByRole('button', { name: 'Point 5' }).click();
  await dialog.getByLabel('Out from the axis (R)').fill('16');
  await shot('model-outline.png');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => (saved().shapes[3] as (Shape & { points?: number[][] }) | undefined)?.points?.[4]).toEqual([16, 14]);
  expect(saved().shapes[3]).toMatchObject({ kind: 'turned', at: [0, 0, 10] });
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('60 × 40 × 28 mm');

  // An outline that crosses itself cannot be kept.
  await inspector().getByRole('button', { name: 'Edit side…' }).click();
  await dialog.getByRole('button', { name: 'Point 2' }).click();
  await dialog.getByLabel('Height (Z)').fill('30');
  await expect(dialog.getByRole('alert')).toContainText('crosses itself');
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await shot('model-knob.png');
});

test('measure between two points, check the part for printing, and ask Mobius to change it', async () => {
  // A T: a post with a bar across its top that hangs out on both sides, and a loose block beside it.
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [
    { id: 's1', name: 'Post', kind: 'box', size: [10, 10, 40], at: [0, 0, 0] },
    { id: 's2', name: 'Bar', kind: 'box', size: [60, 10, 6], at: [0, 0, 40] },
    { id: 's3', name: 'Block', kind: 'box', size: [10, 10, 10], at: [0, 30, 0] },
  ] }));
  await start([says(['I added the holes.'])]);
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('60 × 40 × 46 mm');

  // From the front, the bar's two top corners are 60 mm apart.
  await look('Front');
  await shell().getByRole('button', { name: 'Measure' }).click();
  await expect(view().getByLabel('Measured')).toHaveText('Click two points on the part');
  const box = (await canvas().boundingBox())!;
  // Two points up the front of the post: straight up, so only z changes.
  await shell().mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(view().getByLabel('Measured')).toHaveText('Now click a second point');
  await shell().mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.56);
  await expect(view().getByLabel('Measured')).toHaveText(/^[\d.]+ mm · x 0 · y 0 · z [1-9][\d.]*$/);
  await shot('model-measure.png');
  await shell().keyboard.press('Escape');
  await expect(view().getByLabel('Measured')).toHaveCount(0);

  // Check for printing: the block is a separate piece and the bar hangs out.
  await go('Check');
  await shell().getByRole('button', { name: 'Check for printing' }).click();
  const check = shell().getByRole('dialog', { name: 'Check for printing' });
  await expect(check).toContainText('2 things to look at before printing');
  const checks = check.getByRole('list', { name: 'Checks' });
  await expect(checks).toContainText('Fits the printer');
  await expect(checks).toContainText('2 separate pieces');
  await expect(checks).toContainText('Needs supports');
  await expect(checks).toContainText('Walls thick enough');
  await expect(checks).toContainText('5 cm² faces down');
  await check.getByLabel('Printer').selectOption('bambu-mini');
  await expect(checks).toContainText('in a space of 180 × 180 × 180 mm');
  await shot('model-print-check.png');
  await check.getByRole('button', { name: 'Done' }).click();

  // With Mobius: the words, the shapes and the chosen one go to Mobius with the agent guide.
  await shapes().getByRole('button', { name: 'Bar, adds' }).click();
  await shell().getByRole('button', { name: 'File: Bracket' }).click();
  await shell().getByRole('menuitem', { name: 'CAD with Mobius…' }).click();
  const ask = shell().getByRole('dialog', { name: 'CAD with Mobius' });
  await expect(ask).toContainText('Mobius starts from Bar');
  await ask.getByRole('button', { name: 'Four holes for M3 screws, 4 mm in from each corner' }).click();
  await ask.getByRole('button', { name: 'Ask Mobius' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).toContainText('I added the holes.');
  const asked = JSON.stringify(model!.requests[0]!.messages);
  expect(asked).toContain('Model this part: \\"Four holes for M3 screws');
  expect(asked).toContain('The chosen shape is Bar (id s2)');
  expect(asked).toContain('It is 60 × 40 × 46 mm');
  expect(asked).toContain('skills.read app:cad');
});

/** A binary STL of a closed box, w × d × h, its corner at (x0, 0, 0). */
function boxStl(w: number, d: number, h: number, x0 = 0): Buffer {
  const c = (i: number): [number, number, number] => [x0 + (i & 1 ? w : 0), i & 2 ? d : 0, i & 4 ? h : 0];
  const faces = [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]];
  const out = Buffer.alloc(84 + 50 * faces.length);
  out.writeUInt32LE(faces.length, 80);
  faces.forEach((f, t) => f.forEach((i, k) => c(i).forEach((v, j) => out.writeFloatLE(v, 84 + t * 50 + 12 + k * 12 + j * 4))));
  return out;
}

test('bring in an STL as a shape, scale it, cut with it, and save a picture of the view', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [{ id: 's1', name: 'Base', kind: 'box', size: [40, 40, 4], at: [0, 0, 0] }] }));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-stl-'));
  fs.writeFileSync(path.join(scratch, 'Peg.stl'), boxStl(10, 10, 20, 500));
  fs.writeFileSync(path.join(scratch, 'Open.stl'), boxStl(10, 10, 20).subarray(0, 84 + 50 * 11));
  // Fix the triangle count of the open one: one face missing.
  const open = fs.readFileSync(path.join(scratch, 'Open.stl'));
  open.writeUInt32LE(11, 80);
  fs.writeFileSync(path.join(scratch, 'Open.stl'), open);
  await start();
  await view().getByLabel('STEP, STL, 3MF or DXF file to bring in').setInputFiles(path.join(scratch, 'Peg.stl'));
  await expect(inspector().getByLabel('Shape name')).toHaveValue('Peg');
  await expect(inspector()).toContainText('10 × 10 × 20 mm, brought in from Peg.stl');
  await expect.poll(() => saved().shapes[1]).toMatchObject({ kind: 'mesh', size: [10, 10, 20], at: [0, 0, 4] });
  expect(fs.existsSync(path.join(folder(), 'Bracket files', 'Peg.stl'))).toBe(true);
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('40 × 40 × 24 mm');

  await setNumber('Scale (%)', 150);
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('40 × 40 × 34 mm');
  // Made a cut and put down into the base, it makes a square hole through it.
  await unfold();
  await inspector().getByRole('radio', { name: 'Cut' }).click();
  await setNumber('Up', 0);
  await expect(view().getByLabel('Volume')).toHaveText('5.50 cm³');
  await shot('model-brought-in.png');

  // A mesh with a hole in its surface cannot be a solid, and says so.
  await view().getByLabel('STEP, STL, 3MF or DXF file to bring in').setInputFiles(path.join(scratch, 'Open.stl'));
  await expect(shell().getByRole('status').filter({ hasText: 'not a closed solid' })).toBeVisible();
  await expect.poll(() => saved().shapes.length).toBe(2);

  await go('Drawing');
  // The 3D view, not the drawing.
  await shell().getByRole('button', { name: 'Make a drawing' }).click();
  await shell().getByRole('button', { name: 'Save a picture' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved Bracket.png' })).toBeVisible();
  // Or on the clipboard, for a slide.
  await shell().context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await shell().getByRole('menuitem', { name: /^Copy as a picture/ }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Picture copied' })).toBeVisible();
  expect(Math.max(...await copied())).toBe(1920);
  expect(fs.readFileSync(path.join(folder(), 'Bracket files', 'Bracket.png')).subarray(1, 4).toString()).toBe('PNG');
  fs.rmSync(scratch, { recursive: true, force: true });
});

test('bring in a DXF drawing: its closed outlines become drawn shapes, the circle inside cuts a hole', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [{ id: 's1', name: 'Base', kind: 'box', size: [40, 40, 4], at: [0, 0, 0] }] }));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-dxf-'));
  // A 40 × 20 plate whose right end is a half circle (a bulge of 1), a 3 mm hole in it, and a spline that is left out.
  const dxf = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES',
    '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1', '10', '0', '20', '0', '10', '40', '20', '0', '42', '1', '10', '40', '20', '20', '10', '0', '20', '20',
    '0', 'CIRCLE', '8', '0', '10', '10', '20', '10', '30', '0', '40', '3',
    '0', 'SPLINE', '8', '0', '70', '8', '0', 'ENDSEC', '0', 'EOF'].join('\r\n');
  fs.writeFileSync(path.join(scratch, 'Plate.dxf'), dxf);
  await start();
  await view().getByLabel('STEP, STL, 3MF or DXF file to bring in').setInputFiles(path.join(scratch, 'Plate.dxf'));
  await expect(shell().getByRole('status').filter({ hasText: 'Brought in 1 outline and 1 hole from Plate.dxf (mm), 10 mm thick. Left out: 1 spline.' })).toBeVisible();
  await expect.poll(() => saved().shapes.map((s) => [s.name, s.kind, s.op ?? 'add', s.h, s.at])).toEqual([
    ['Base', 'box', 'add', undefined, [0, 0, 0]], ['Plate', 'prism', 'add', 10, [0, 0, 4]], ['Plate hole 1', 'prism', 'cut', 12, [0, 0, 3]],
  ]);
  expect((saved().shapes[1] as { bulges?: number[] }).bulges).toEqual([0, 1, 0, 0]);
  await expect(inspector().getByLabel('Shape name')).toHaveValue('Plate');
  // The plate stands on the base, centred on it: 50 wide (with its round end) on the 40 mm base, 4 + 10 tall.
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('50 × 40 × 14 mm');
  await expect(view().getByLabel('Volume')).toHaveText(/^(15\.6\d|15\.7\d) cm³$/);
  await shot('model-dxf.png');
  fs.rmSync(scratch, { recursive: true, force: true });
});

test('sketch rules on an outline: lengths, horizontal and vertical edges and a fixed point hold it, fully defined', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [{ id: 's1', name: 'Plate', kind: 'prism', points: [[0, 0], [28, 2], [31, 19], [-1, 22]], h: 5, at: [0, 0, 0] }] }));
  await start();
  await shapes().getByRole('button', { name: /^Plate, / }).click();
  await inspector().getByRole('button', { name: 'Edit outline…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Draw the outline' });
  await expect(dialog).toBeVisible();
  const rules = dialog.getByRole('group', { name: 'Rules' });
  // An edge's middle holds the + that puts a point in, so the edge is pressed as the pointer would press it elsewhere.
  const edge = (n: number) => ({ click: (_?: unknown) => dialog.getByRole('button', { name: `Edge ${n}`, exact: true }).dispatchEvent('pointerdown', { button: 0, isPrimary: true }) });

  // Each edge across or up and down; then two lengths and a fixed corner.
  for (const [n, how] of [[1, 'Horizontal'], [2, 'Vertical'], [3, 'Horizontal'], [4, 'Vertical']] as const) {
    await edge(n).click({ force: true });
    await rules.getByRole('button', { name: how }).click();
  }
  await expect(dialog.getByRole('status')).toHaveText('4 more to hold it still');
  await edge(1).click({ force: true });
  await rules.getByLabel('Length (mm)').fill('30');
  await rules.getByLabel('Length (mm)').press('Enter');
  await edge(2).click({ force: true });
  await rules.getByLabel('Length (mm)').fill('20');
  await rules.getByRole('button', { name: 'Set length' }).click();
  await dialog.getByRole('button', { name: 'Point 1' }).dispatchEvent('pointerdown', { button: 0, isPrimary: true });
  await shell().mouse.up();
  await rules.getByRole('button', { name: 'Fix this point' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Fully defined');
  await shot('model-sketch-rules.png');

  // Fully defined, a dragged corner stays where the rules hold it.
  const corner = (await dialog.getByRole('button', { name: 'Point 3' }).boundingBox())!;
  await shell().mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(corner.x + 60, corner.y + 40, { steps: 5 });
  await shell().mouse.up();
  await dialog.getByRole('button', { name: 'Done' }).click();
  type Sketched = { points: number[][]; constraints: { kind: string }[] };
  await expect.poll(() => (saved().shapes[0] as unknown as Sketched).constraints?.length).toBe(7);
  const pts = (saved().shapes[0] as unknown as Sketched).points;
  const fix = pts[0]!;
  expect(pts.map(([x, y]) => [Math.round((x! - fix[0]!) * 1000) / 1000, Math.round((y! - fix[1]!) * 1000) / 1000])).toEqual([[0, 0], [30, 0], [30, 20], [0, 20]]);
  await expect(view().getByLabel('Volume')).toHaveText('3.00 cm³');

  // Kept in the file: opened again, a rule taken away frees it by one.
  await inspector().getByRole('button', { name: 'Edit outline…' }).click();
  await dialog.getByRole('button', { name: 'Take away: edge 2 is 20 mm' }).click();
  await expect(dialog.getByRole('status')).toHaveText('1 more to hold it still');
});

test('a sketch length made from a parameter follows it: change the parameter and the outline moves', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, params: [{ name: 'width', expr: '30' }], shapes: [{ id: 's1', name: 'Plate', kind: 'prism', points: [[0, 0], [28, 2], [31, 19], [-1, 22]], h: 5, at: [0, 0, 0] }] }));
  await start();
  await shapes().getByRole('button', { name: /^Plate, / }).click();
  await inspector().getByRole('button', { name: 'Edit outline…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Draw the outline' });
  const rules = dialog.getByRole('group', { name: 'Rules' });
  const edge = (n: number) => dialog.getByRole('button', { name: `Edge ${n}`, exact: true }).dispatchEvent('pointerdown', { button: 0, isPrimary: true });
  for (const [n, how] of [[1, 'Horizontal'], [2, 'Vertical'], [3, 'Horizontal'], [4, 'Vertical']] as const) {
    await edge(n);
    await rules.getByRole('button', { name: how }).click();
  }
  await edge(1);
  // A sum of the part's parameters, not just a number; one that does not work out cannot be set.
  await rules.getByLabel('Length (mm)').fill('depth + 1');
  await expect(rules.getByRole('button', { name: 'Set length' })).toBeDisabled();
  await rules.getByLabel('Length (mm)').fill('width');
  await rules.getByRole('button', { name: 'Set length' }).click();
  await edge(2);
  await rules.getByLabel('Length (mm)').fill('width / 2');
  await rules.getByLabel('Length (mm)').press('Enter');
  await expect(dialog.getByRole('button', { name: 'Take away: edge 2 is 15 mm (width / 2)' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  type Sketched = { points: number[][]; constraints: { kind: string; expr?: string; value?: number }[] };
  const plate = () => saved().shapes[0] as unknown as Sketched;
  const sizeOf = (pts: number[][]) => [Math.max(...pts.map((p) => p[0]!)) - Math.min(...pts.map((p) => p[0]!)), Math.max(...pts.map((p) => p[1]!)) - Math.min(...pts.map((p) => p[1]!))].map((v) => Math.round(v * 1000) / 1000);
  await expect.poll(() => plate().constraints?.filter((c) => c.expr).map((c) => [c.expr, c.value])).toEqual([['width', 30], ['width / 2', 15]]);
  expect(sizeOf(plate().points)).toEqual([30, 15]);
  await expect(view().getByLabel('Volume')).toHaveText('2.25 cm³');

  // The parameter changes: the outline is solved again to its rules, and the part follows.
  await shapes().getByRole('region', { name: 'Sizes' }).getByLabel('width is').fill('40');
  await expect.poll(() => sizeOf(plate().points)).toEqual([40, 20]);
  await expect(view().getByLabel('Volume')).toHaveText('4.00 cm³');
  await shot('model-sketch-params.png');
});

test('arcs in an outline: a rounded corner runs smoothly into its edges, an edge bows out to a radius', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [{ id: 's1', name: 'Plate', kind: 'prism', points: [[0, 0], [30, 0], [30, 20], [0, 20]], h: 5, at: [0, 0, 0] }] }));
  await start();
  await shapes().getByRole('button', { name: /^Plate, / }).click();
  await inspector().getByRole('button', { name: 'Edit outline…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Draw the outline' });
  const rules = dialog.getByRole('group', { name: 'Rules' });
  const press = (name: string) => dialog.getByRole('button', { name, exact: true }).dispatchEvent('pointerdown', { button: 0, isPrimary: true });

  // Round the corner at point 2 (30, 0): two points where the arc meets the edges, smooth both sides, radius 5.
  await press('Point 2');
  await shell().mouse.up();
  await rules.getByLabel('Corner radius (mm)').fill('5');
  await rules.getByRole('button', { name: 'Round this corner' }).click();
  await expect(dialog.getByRole('button', { name: 'Edge 2 (arc)' })).toBeVisible();
  const list = dialog.getByRole('list', { name: 'The outline’s rules' });
  await expect(list.getByText('smooth at point 2')).toBeVisible();
  await expect(list.getByText('edge 2 has radius 5 mm')).toBeVisible();

  // The left edge bows out, then is held to a radius of 15.
  await press('Edge 5');
  await rules.getByRole('button', { name: 'Make it an arc' }).click();
  await expect(rules.getByText('Edge 5, an arc')).toBeVisible();
  await rules.getByLabel('Radius (mm)').fill('15');
  await rules.getByRole('button', { name: 'Set radius' }).click();
  await expect(dialog.getByRole('status')).not.toHaveText(/disagree/);
  await shot('model-sketch-arcs.png');
  await dialog.getByRole('button', { name: 'Done' }).click();

  type Arced = { points: number[][]; bulges?: number[] };
  await expect.poll(() => (saved().shapes[0] as unknown as Arced).bulges?.filter(Boolean).length).toBe(2);
  const s = saved().shapes[0] as unknown as Arced;
  const radius = (e: number) => {
    const a = s.points[e]!, b = s.points[(e + 1) % s.points.length]!, k = s.bulges![e]!;
    return (Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) * (1 + k * k)) / (4 * Math.abs(k));
  };
  expect(Math.abs(radius(1) - 5)).toBeLessThan(1e-3);
  expect(Math.abs(radius(4) - 15)).toBeLessThan(1e-3);
  await expect(inspector().getByText('5 points, 2 arcs, pulled up')).toBeVisible();
  // Built with the arcs: the rounded corner takes a little off, the bowed side adds more.
  await expect(view().getByLabel('Volume')).toHaveText(/^3\.[1-3]\d cm³$/);
});

test('finishes: hollow a box open at the top, then round its upright edges, on the exact kernel', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [{ id: 's1', name: 'Tray', kind: 'box', size: [40, 30, 20], at: [0, 0, 0] }] }));
  await start();
  await addFrom('Add hollow', 'Hollow');
  await expect(shapes().getByRole('button', { name: 'Hollow, hollows' })).toHaveAttribute('aria-pressed', 'true');
  await unfold();
  await expect(inspector().getByText('Hollows out the shapes before it')).toBeVisible();
  await setNumber('Wall thickness', 2);
  await addFrom('Add round edges', 'Round edges');
  await inspector().getByRole('radio', { name: 'Upright' }).click();
  await expect.poll(() => saved().shapes.map((s) => [s.kind, (s as { edges?: string }).edges ?? null])).toEqual([['box', null], ['shell', null], ['fillet', 'upright']]);
  const exact = !!process.env.MOBIUS_OCCT;
  if (exact) {
    // Walls 2 thick round a 36 × 26 × 18 hollow, less the rounded upright corners.
    await expect(view().getByLabel('Volume')).toHaveText(/^7\.1\d cm³$/);
    await expect(view().locator('.cad-bad')).toHaveCount(0);
  } else {
    await expect(view().locator('.cad-bad').first()).toContainText('exact kernel');
    await expect(view().getByLabel('Volume')).toHaveText('24.00 cm³');
  }
  await shot('model-finishes.png');
});

test('a drawing: front, top and right views with sizes and a title block, saved as DXF', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [
    { id: 's1', name: 'Plate', kind: 'box', size: [60, 40, 8], at: [0, 0, 0] },
    { id: 's2', name: 'Hole', kind: 'cylinder', r: 5, h: 8, at: [0, 0, 0], op: 'cut' },
  ] }));
  await start();
  await go('Drawing');
  // The sheet stands there at once, in place of the 3D view, with its settings in the Inspector.
  const panel = inspector();
  if (!process.env.MOBIUS_OCCT) {
    // Without CAD's exact kernel, it says so plainly, and the 3D view stays.
    await expect(panel.getByRole('alert')).toContainText('exact kernel');
    await expect(threeD()).toBeVisible();
    return;
  }
  const sheet = view().getByRole('img', { name: 'The drawing' });
  await expect(sheet).toBeVisible();
  // Letter comes first in the United States.
  await expect(sheet).toHaveAttribute('viewBox', '0 0 279.4 215.9');
  await expect(view().getByRole('group', { name: 'Views' })).toHaveCount(0);
  await panel.getByRole('combobox', { name: 'Sheet' }).click();
  await shell().getByRole('option', { name: 'A4', exact: true }).click();
  await shell().context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await panel.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Drawing copied' })).toBeVisible();
  expect(await copied()).toEqual([2400, 1697]);
  await shot('model-drawing-copied.png');
  // The overall sizes, the scale that fits and the title block.
  for (const words of ['60', '40', '8', '⌀10', 'Bracket', '2:1', 'Third angle', 'mm']) await expect(sheet.locator('text', { hasText: new RegExp(`^${words}$`) }).first()).toBeVisible();
  // The hole is hidden from the front and the side: dashed lines.
  await expect(sheet.locator('path[data-layer="hidden"]')).not.toHaveCount(0);
  await shot('model-drawing.png');
  // A size's tolerance is typed beside the sheet, marked on it and kept in the part's file; the hole's place is given from the corner.
  const asks = panel.getByRole('group', { name: 'Tolerances' });
  await asks.getByLabel('Tolerance of ⌀10').fill('H7');
  await asks.getByLabel('Tolerance of Width 60').fill('close');
  await expect(asks.getByText('Not a fit or a tolerance')).toBeVisible();
  await asks.getByLabel('Tolerance of Width 60').fill('±0.1');
  await asks.getByRole('combobox', { name: 'Everything not marked' }).click();
  await shell().getByRole('option', { name: 'Medium (ISO 2768-m)' }).click();
  for (const words of ['⌀10 H7 (+0.015/0)', '60 ±0.1', '30', '20', 'Tolerances not shown: ISO 2768-m']) await expect(sheet.getByText(words, { exact: true }).first()).toBeVisible();
  await expect(asks.getByLabel('Tolerance of Height 8')).toHaveAttribute('placeholder', '±0.2');
  await expect.poll(() => (JSON.parse(fs.readFileSync(file(), 'utf8')) as { drawing?: unknown }).drawing).toEqual({ sizes: { d10: 'H7', width: '±0.1' }, general: 'm' });
  await shot('model-drawing-tolerances.png');
  await panel.getByRole('switch', { name: 'Hidden lines' }).click();
  await expect(sheet.locator('path[data-layer="hidden"]')).toHaveCount(0);
  await panel.getByRole('radio', { name: 'First angle' }).click();
  await expect(sheet.locator('text', { hasText: 'First angle' })).toBeVisible();
  await panel.getByRole('button', { name: 'DXF', exact: true }).click();
  const dxf = path.join(folder(), 'Bracket files', 'Bracket drawing.dxf');
  await expect.poll(() => fs.existsSync(dxf)).toBe(true);
  const text = fs.readFileSync(dxf, 'utf8');
  expect(text.startsWith('0\nSECTION\n2\nHEADER')).toBe(true);
  expect(text).toContain('\nPART\n');
  expect(text.trimEnd().endsWith('EOF')).toBe(true);

  // Saved as a picture, it is the drawing that is saved.
  await shell().getByRole('button', { name: 'Save a picture' }).click();
  await expect.poll(() => fs.existsSync(path.join(folder(), 'Bracket files', 'Bracket drawing.png'))).toBe(true);
  // A size changed from the list changes the sheet, which stays up; nothing chosen brings its settings back.
  if (DESK) await shell().locator('summary', { hasText: 'How it’s made' }).click();
  await shapes().getByRole('button', { name: /^Plate, / }).click();
  await setNumber('Width', '70');
  await expect(sheet.getByText('70 ±0.1', { exact: true })).toBeVisible();
  const before = (await sheet.boundingBox())!;
  await view().getByRole('button', { name: 'Zoom in' }).click();
  expect((await sheet.boundingBox())!.width).toBeCloseTo(before.width * 1.5, 0);
  await shot('model-drawing-near.png');
  await sheet.click();
  await expect(panel.getByRole('combobox', { name: 'Sheet' })).toBeVisible();
  // The 3D view is one press away, as are the other two ways of working.
  await shell().getByRole('button', { name: 'Make a drawing' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(threeD()).toBeVisible();
  await shell().getByRole('button', { name: 'Make a drawing' }).click();
  await expect(sheet).toBeVisible();
  await go('Shape');
  await expect(sheet).toHaveCount(0);
});

test('parameters: a size typed as a sum follows the parameter, renamed everywhere it is used', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [{ id: 's1', name: 'Plate', kind: 'box', size: [20, 20, 20], at: [0, 0, 0] }] }));
  await start();
  const params = shapes().getByRole('region', { name: 'Sizes' });
  await params.getByRole('button', { name: 'Add a size' }).click();
  await params.getByLabel('size is').fill('40');
  await expect(params.getByLabel('size comes to')).toHaveCount(0);
  await params.getByRole('button', { name: 'Add a size' }).click();
  await params.getByLabel('size2 is').fill('size / 4');
  await expect(params.getByLabel('size2 comes to')).toHaveText('= 10');

  // The box's width from one, its height from the other.
  await shapes().getByRole('button', { name: /^Plate, / }).click();
  await setNumber('Width', 'size');
  await setNumber('Height', '=size2 * 0.5');
  await expect(inspector().getByLabel('Height comes to')).toHaveText('= 5');
  type Sized = { size: number[]; exprs?: Record<string, string> };
  await expect.poll(() => (saved().shapes[0] as unknown as Sized).size).toEqual([40, 20, 5]);
  expect((saved().shapes[0] as unknown as Sized).exprs).toEqual({ 'size.0': 'size', 'size.2': 'size2 * 0.5' });

  // Changing the parameter changes both sizes made from it.
  await params.getByLabel('size is').fill('60');
  await expect.poll(() => (saved().shapes[0] as unknown as Sized).size).toEqual([60, 20, 7.5]);
  await expect(view().getByLabel('Volume')).toHaveText('9.00 cm³');

  // Renamed: the sums that use it follow.
  await params.getByLabel('Size name').first().fill('width');
  await expect.poll(() => (saved().shapes[0] as unknown as Sized).exprs).toEqual({ 'size.0': 'width', 'size.2': 'size2 * 0.5' });
  expect((saved() as unknown as { params: { name: string; expr: string }[] }).params).toEqual([{ name: 'width', expr: '60' }, { name: 'size2', expr: 'width / 4' }]);

  // A sum that does not work says so and changes nothing; a plain number lets go of the sum.
  await setNumber('Depth', 'nope * 2');
  await expect(inspector().getByLabel('Depth', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await setNumber('Width', 25);
  await expect.poll(() => (saved().shapes[0] as unknown as Sized).exprs).toEqual({ 'size.2': 'size2 * 0.5' });
  await shot('model-parameters.png');
});

test('Mobius checks a part it wrote (size, pieces, what was left out) and exports it for printing', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [
    { id: 's1', name: 'Plate', kind: 'box', size: [60, 40, 5], at: [0, 0, 0] },
    { id: 's2', name: 'Post', kind: 'box', size: [10, 10, 10], at: [0, 0, 20] },
    { id: 's3', name: 'Rib', kind: 'prism', points: [[0, 0]], h: 5, at: [0, 0, 0] },
  ] }));
  await start([
    callsTool('cad-check', { path: 'cad/Workshop/Bracket.json' }),
    callsTool('cad-export', { path: 'cad/Workshop/Bracket.json', kind: 'stl' }),
    says(['The post floats above the plate, so I have left it for you to place; the STL is saved beside the part.']),
  ]);
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('Check the bracket and give me an STL.');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('group', { name: 'Approval needed: cad.check' })).toContainText('Mobius wants to check the part “Bracket”.');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('group', { name: 'Approval needed: cad.export' })).toContainText('Mobius wants to export the part “Bracket” as STL.');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).toContainText('the STL is saved beside the part');
  // What Mobius read: the part built as CAD builds it.
  const tools = (model!.requests[1]!.messages as Array<{ role: string; content: string }>).filter((m) => m.role === 'tool');
  // Tool results reach the model inside an envelope that marks them as data.
  const text = tools.at(-1)!.content;
  const check = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as { size_mm: number[]; pieces: number; problems: { shape: string }[]; notes: string[] };
  expect(check.size_mm).toEqual([60, 40, 30]);
  expect(check.pieces).toBe(2);
  expect(check.problems.map((p) => p.shape)).toEqual(['s3']);
  expect(check.notes.join(' ')).toContain('2 separate pieces');
  const stl = path.join(folder(), 'Bracket files', 'Bracket.stl');
  await expect.poll(() => fs.existsSync(stl)).toBe(true);
  expect(fs.readFileSync(stl).readUInt32LE(80)).toBeGreaterThanOrEqual(24);
});

test('draw on a face: click the front of a plate, draw on it with the face’s edges shown, and it cuts a pocket in', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [{ id: 's1', name: 'Plate', kind: 'box', size: [60, 40, 10], at: [0, 0, 0] }] }));
  await start();
  await expect(view().getByLabel('Volume')).toHaveText('24.00 cm³');
  await look('Front');
  await addFrom('Draw on a face', 'Draw on a face');
  await expect(view().getByRole('status').filter({ hasText: 'Click a flat face' })).toBeVisible();
  const box = (await canvas().boundingBox())!;
  await shell().mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  // The outline opens on the face, its edges drawn under the new shape.
  const dialog = shell().getByRole('dialog', { name: 'Draw the outline' });
  await expect(dialog).toContainText('seen from outside the part');
  await expect(dialog.locator('.cad-outline-face')).toHaveCount(1);
  await shot('model-draw-on-face.png');
  await dialog.getByRole('button', { name: 'Done' }).click();
  type Drawn = Shape & { turn?: number[]; down?: boolean; points?: number[][] };
  await expect.poll(() => saved().shapes[1] as Drawn | undefined).toMatchObject({ kind: 'prism', name: 'Sketch', op: 'cut', down: true, h: 5, at: [0, -20, 5], turn: [90, 0, 0] });
  expect((saved().shapes[1] as Drawn).points).toEqual([[-15, -2.5], [15, -2.5], [15, 2.5], [-15, 2.5]]);
  // 30 × 5 on the face, 5 deep: 0.75 cm³ out of 24.
  await expect(view().getByLabel('Volume')).toHaveText('23.25 cm³');
  await look('3D');
  await shot('model-pocket-on-face.png');
  await expect(inspector().getByLabel('Depth', { exact: true })).toHaveValue('5');
  // Pulled up instead, it reaches out into the air and cuts nothing; as an add it grows out of the face.
  await unfold();
  await inspector().getByRole('switch', { name: 'Pull down (into the face it was drawn on)' }).click();
  await expect(view().getByLabel('Volume')).toHaveText('24.00 cm³');
  await unfold();
  await inspector().getByRole('radio', { name: 'Add' }).click();
  await expect(view().getByLabel('Volume')).toHaveText('24.75 cm³');
  await shot('model-boss-on-face.png');
});

test('the marker in the list: roll back to an earlier shape, add one in there, and build them all again', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [
    { id: 's1', name: 'Plate', kind: 'box', size: [60, 40, 5], at: [0, 0, 0], op: 'add' },
    { id: 's2', name: 'Hole', kind: 'cylinder', r: 5, h: 5, at: [-20, 0, 0], op: 'cut' },
    { id: 's3', name: 'Boss', kind: 'cylinder', r: 5, h: 10, at: [20, 0, 5], op: 'add' },
  ] }));
  await start();
  const marker = shapes().getByRole('slider', { name: 'Built up to' });
  await expect(shapes().getByRole('list', { name: 'Shapes' }).getByRole('listitem')).toHaveCount(3);
  await expect(marker).toHaveAttribute('aria-valuenow', '3');
  const volume = view().getByLabel('Volume');
  // 12 cm³ of plate, less the hole (0.39), and the boss on top (0.79).
  await expect(volume).toHaveText(/^12\.(39|40) cm³$/);

  // Back one step: the boss is not built, and says so.
  await go('Check');
  await shell().getByRole('button', { name: 'Back one step' }).click();
  await go('Shape');
  await expect(marker).toHaveAttribute('aria-valuenow', '2');
  await expect(volume).toHaveText(/^11\.6\d cm³$/);
  await expect(shapes().getByRole('button', { name: 'Boss, adds, not built now' })).toBeVisible();
  await expect(view().locator('.cad-status')).toContainText('Built up to 2 of 3');
  // The marker answers its keys: Home to the start, End to the end.
  await marker.focus();
  await shell().keyboard.press('Home');
  await expect(marker).toHaveAttribute('aria-valuenow', '0');
  await shell().keyboard.press('End');
  await expect(marker).toHaveAttribute('aria-valuenow', '3');

  // Double-click the plate: built up to it alone. A cylinder added now goes in right after it.
  await shapes().getByRole('button', { name: /^Plate, / }).dblclick();
  await expect(marker).toHaveAttribute('aria-valuenow', '1');
  await expect(volume).toHaveText('12.00 cm³');
  await shell().getByRole('button', { name: 'Add a cylinder' }).click();
  await expect.poll(() => saved().shapes.map((s) => s.name)).toEqual(['Plate', 'Cylinder', 'Hole', 'Boss']);
  await expect(marker).toHaveAttribute('aria-valuenow', '2');
  await shot('model-shapes().png');

  // Build all: every step again, the new cylinder among them.
  await shapes().getByRole('button', { name: 'Build all' }).click();
  await expect(marker).toHaveAttribute('aria-valuenow', '4');
  await expect(view().locator('.cad-status')).not.toContainText('Built up to');
  await expect(shapes().getByRole('button', { name: 'Build all' })).toHaveCount(0);
});

test('sizes stand beside the chosen shape to type over, a hole goes through the part, and dragging a row changes the order', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, params: [{ name: 'wall', expr: '5' }], shapes: [
    { id: 's1', name: 'Plate', kind: 'box', size: [60, 40, 5], at: [0, 0, 0], op: 'add' },
    { id: 's2', name: 'Post', kind: 'cylinder', r: 5, h: 10, at: [20, 0, 5], op: 'add' },
  ] }));
  await start();
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('60 × 40 × 15 mm');
  // Nothing chosen, nothing beside it.
  await expect(view().getByLabel('Width on the part')).toHaveCount(0);
  await shapes().getByRole('button', { name: 'Plate, adds' }).click();
  await view().getByLabel('Width on the part').fill('80');
  await expect.poll(() => saved().shapes[0]!.size).toEqual([80, 40, 5]);
  // A named size works there as it does in the Inspector.
  await view().getByLabel('Height on the part').fill('wall * 2');
  await expect.poll(() => saved().shapes[0]!.size).toEqual([80, 40, 10]);
  await expect(inspector().getByLabel('Height', { exact: true })).toHaveValue('wall * 2');
  // Seen from the front, its depth points at the person and is left out.
  await look('Front');
  await expect(view().getByLabel('Depth on the part')).toHaveCount(0);
  await expect(view().getByLabel('Width on the part')).toBeVisible();
  // A round shape is measured across.
  await shapes().getByRole('button', { name: 'Post, adds' }).click();
  await view().getByLabel('Across on the part').fill('12');
  await expect.poll(() => saved().shapes[1]!.r).toBe(6);

  await shapes().getByRole('button', { name: 'Plate, adds' }).click();
  await shell().getByRole('button', { name: 'Add a hole' }).click();
  await expect.poll(() => saved().shapes[2]).toMatchObject({ name: 'Hole', kind: 'cylinder', op: 'cut', at: [0, 0, 0], h: 15 });
  await shot('cad-hole.png');

  // The hole dragged to the top cuts nothing any more: there is nothing before it.
  const row = (await shapes().getByRole('button', { name: 'Hole, cuts' }).boundingBox())!;
  const top = (await shapes().getByRole('button', { name: 'Plate, adds' }).boundingBox())!;
  await shell().mouse.move(row.x + 20, row.y + row.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(row.x + 20, top.y + top.height, { steps: 4 });
  await shell().mouse.move(row.x + 20, top.y + 3, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(() => saved().shapes.map((s) => s.name)).toEqual(['Hole', 'Plate', 'Post']);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().shapes.map((s) => s.name)).toEqual(['Plate', 'Post', 'Hole']);
  // Its own menu holds the same, one step at a time.
  await shapes().getByRole('button', { name: 'Hole, cuts' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Move earlier' }).click();
  await expect.poll(() => saved().shapes.map((s) => s.name)).toEqual(['Plate', 'Hole', 'Post']);
});

test('pulling a face sizes the shape: the number follows, it comes level with what is near, and it is one step to undo', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, params: [{ name: 'wall', expr: '8' }], shapes: [
    { id: 's1', name: 'Plate', kind: 'box', size: [60, 40, 8], at: [0, 0, 0], op: 'add', exprs: { 'size.2': 'wall' } },
    { id: 's2', name: 'Post', kind: 'cylinder', r: 8, h: 22.5, at: [45, 0, 0], op: 'add' },
    { id: 's3', name: 'Hole', kind: 'cylinder', r: 6, h: 8, at: [-15, 0, 0], op: 'cut' },
  ] }));
  await start();
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('83 × 40 × 22.5 mm');
  await expect(view().getByRole('slider', { name: /^Pull/ })).toHaveCount(0);
  await shapes().getByRole('button', { name: 'Plate, adds' }).click();
  await shot('model-pull-before.png');
  const handle = (name: string) => view().getByRole('slider', { name: `Pull the ${name}` });
  const middle = async (name: string) => { const b = (await handle(name).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const front = await middle('front');
  await shell().mouse.move(front.x, front.y);
  await shell().mouse.down();
  await shell().mouse.move(front.x - 40, front.y + 40, { steps: 8 });
  // The part is built as it is pulled, and nothing is saved until it is let go of.
  await expect(view().getByLabel('Depth on the part')).not.toHaveValue('40');
  expect(saved().shapes[0]!.size).toEqual([60, 40, 8]);
  await shot('model-pull.png');
  await shell().mouse.up();
  await expect.poll(() => saved().shapes[0]!.size![1]).toBeGreaterThan(41);
  const plate = saved().shapes[0]!;
  expect(plate.size![1]! % 1).toBe(0);
  // Its back stayed where it was.
  expect(plate.at[1]! + plate.size![1]! / 2).toBe(20);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().shapes[0]!.size).toEqual([60, 40, 8]);

  // Escape lets go of it as it was.
  const side = await middle('top');
  await shell().mouse.move(side.x, side.y);
  await shell().mouse.down();
  await shell().mouse.move(side.x, side.y - 60, { steps: 6 });
  await expect(view().getByLabel('Height on the part comes to')).not.toHaveText('= 8');
  await shell().keyboard.press('Escape');
  await shell().mouse.up();
  await expect(handle('top')).toHaveAttribute('aria-valuenow', '8');
  // Pulled near the top of the post, it comes level with it, and the size it is made of follows.
  await look('Front');
  const top = await middle('top');
  await shell().mouse.move(top.x, top.y);
  await shell().mouse.down();
  for (let i = 1; i < 200 && !(await view().getByText('Level with Post').count()); i++) await shell().mouse.move(top.x, top.y - i * 3);
  await expect(view().getByText('Level with Post')).toBeVisible();
  await shot('model-pull-level.png');
  await shell().mouse.up();
  await expect.poll(() => saved().shapes[0]!.size![2]).toBe(22.5);
  // The hole went right through it, and still does.
  expect(saved().shapes[2]!.h).toBe(22.5);
  expect((saved() as Part & { params: unknown }).params).toEqual([{ name: 'wall', expr: '22.5' }]);
  await expect(shell().getByText('wall is now 22.5 mm, and every size made from it follows')).toBeVisible();

  // And with the keys, a millimeter at a time.
  await look('3D');
  await shapes().getByRole('button', { name: 'Hole, cuts' }).click();
  await handle('side').focus();
  await shell().keyboard.press('ArrowUp');
  await expect.poll(() => saved().shapes[2]!.r).toBe(6.5);
  await expect(shell().getByText('wall is now 22.5 mm, and every size made from it follows')).toHaveCount(0, { timeout: 8000 });
  await shot('model-pull-hole.png');
});

test('All parts shows each part as it is built, in the list too, and a click goes back into it', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [{ id: 's1', name: 'Plate', kind: 'box', op: 'add', at: [0, 0, 0], size: [40, 30, 8], colour: '#ff9500' }] }));
  await start();
  await runTool(shell(), DESK ? 'All parts as pictures' : 'All parts');
  const wall = shell().getByRole('group', { name: 'Your parts' });
  await expect(wall.getByRole('button', { name: /^Bracket/ }).locator('img')).toBeVisible();
  if (!DESK) await expect(shell().locator('.side .row-cover img')).toBeVisible();
  await shot('cad-wall.png');
  await wall.getByRole('button', { name: /^Bracket/ }).click();
  await expect(canvas()).toBeVisible();
});

test('toolpaths: a plate is worked out, played, changed and saved as G-code for the machine', async () => {
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [
    { id: 's1', name: 'Plate', kind: 'box', size: [90, 60, 12], at: [0, 0, 0] }, { id: 's2', name: 'Pocket', kind: 'prism', points: [[-36, -18], [-4, -18], [-4, 4], [-14, 18], [-36, 18]], h: 10, at: [0, 0, 5], op: 'cut' },
    { id: 's3', name: 'Bore', kind: 'cylinder', r: 13, h: 10, at: [22, 0, 6], op: 'cut' }, { id: 's4', name: 'Hub', kind: 'cylinder', r: 6, h: 9, at: [22, 0, 0] },
    { id: 's5', name: 'Holes', kind: 'cylinder', r: 2.5, h: 14, at: [40, 25, -1], op: 'cut', mirror: ['x', 'y'] },
  ] }));
  await start();
  await go('Drawing');
  await shell().getByRole('button', { name: 'Toolpaths' }).click();
  await inspector().getByRole('button', { name: 'Work out the paths' }).click();
  const result = inspector().getByRole('status', { name: 'Result' });
  await expect(result).toContainText('Drill 4 holes', { timeout: 60_000 });
  await expect(result).toContainText('Cut it out');
  const strip = view().getByRole('group', { name: 'See it cut' });
  await expect(strip).toContainText('Done');
  await shot('cad-mill-done.png');
  const track = (await strip.locator('.cad-mill-time').boundingBox())!;
  await shell().mouse.click(track.x + track.width * 0.3, track.y + track.height / 2);
  await expect(strip).toContainText('Clear around and inside');
  await shot('cad-mill-part.png');
  await strip.getByRole('button', { name: 'Paths' }).click();
  await strip.getByRole('button', { name: 'Play' }).click();
  await expect(strip.getByRole('button', { name: 'Pause' })).toBeVisible();
  await strip.getByRole('button', { name: 'Pause' }).click();
  // The hobby machine cannot change tools: a file for each, in order.
  await inspector().getByRole('button', { name: 'Save G-code' }).click();
  await expect(view().getByRole('status').filter({ hasText: 'Saved 3 files' })).toBeVisible();
  const files = () => fs.readdirSync(path.join(folder(), 'Bracket files')).sort();
  expect(files()).toEqual(['Bracket 1 6 mm flat cutter.nc', 'Bracket 2 5 mm drill.nc', 'Bracket 3 6 mm flat cutter.nc']);
  expect(fs.readFileSync(path.join(folder(), 'Bracket files', files()[1]!), 'utf8')).toMatch(/G21 G90[\s\S]*M3 S\d+[\s\S]*G1 Z-/);
  // A change asks for the paths again, and is kept in the part.
  await inspector().getByRole('combobox', { name: 'Machine' }).click();
  await shell().getByRole('option', { name: 'Fanuc or Haas' }).click();
  await expect(result).toBeHidden();
  await inspector().getByRole('button', { name: 'Add a smaller cutter' }).click();
  await expect.poll(() => (saved() as Part & { mill?: unknown }).mill).toMatchObject({ machine: 'fanuc', cutters: [{ d: 6 }, { d: 3 }] });
  await inspector().getByRole('button', { name: 'Work out the paths' }).click();
  await expect(result).toContainText('Clear what is left', { timeout: 60_000 });
  await inspector().getByRole('button', { name: 'Save G-code' }).click();
  await expect.poll(files).toContain('Bracket.nc');
  expect(fs.readFileSync(path.join(folder(), 'Bracket files', 'Bracket.nc'), 'utf8')).toContain('T2 M6');
  await inspector().getByRole('button', { name: 'Close' }).click();
  await expect(strip).toBeHidden();
});
