import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

/** A part of several components: listed, chosen, cut away, taken apart and run (docs/apps/create.md, CAD). */
type Component = { id: string; name: string; finish?: string; like?: string; at?: number[] };
const shot = async (name: string) => { if (process.env.MOBIUS_SHOTS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SHOTS, name) }); };
type Part = { version: 1; shapes: { id: string; kind: string; in?: string; teeth?: number }[]; components?: Component[]; section?: Record<string, number> };

/** CAD as it is with the Desk on. MOBIUS_DESK=off runs the same with today's side bar. */
const DESK = process.env.MOBIUS_DESK !== 'off';
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const file = () => path.join(userData, 'workspace', 'cad', 'Workshop', 'Drive.json');
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Part;
const shell = () => mobius!.shell;
const view = (): Locator => shell().getByRole('region', { name: 'Part: Drive' });
const list = (): Locator => shell().getByRole('navigation', { name: 'In this part' });
const inspector = (): Locator => shell().locator('.cad-inspector');
const look = async (name: string) => {
  if (!DESK) { await view().getByRole('button', { name, exact: true }).click(); return; }
  await view().getByRole('button', { name: 'Look from' }).click();
  await shell().getByRole('menuitemcheckbox', { name: new RegExp(`^${name}`) }).click();
};
const works = (): Locator => view().getByRole('group', { name: 'See how it works' });

test.beforeEach(async () => { fixture = await startFixture(); userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-machine-')); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await model?.close(); model = undefined; await fixture.close(); removeTestData(userData); });

async function start(part: object): Promise<void> {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(part));
  // The harness's own start, with the Desk on: it writes nothing where there is a file already.
  if (DESK) fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ desk: 'on', agentPrivateUrls: true, setupDone: true, approvalMode: 'manual', morningBrief: false, foresight: 'off' }));
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(DESK ? shell().getByRole('button', { name: 'Back to Desk' }) : shell().getByRole('textbox', { name: 'Message Mobius' })).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(DESK ? 'Drive' : 'CAD');
  // On the Desk the part is found by its name.
  if (DESK) await expect(shell().getByRole('option').first()).toHaveAccessibleName(/^Drive/);
  await shell().keyboard.press('Enter');
  await expect(view()).toBeVisible();
}
const GEARS = {
  version: 1,
  components: [{ id: 'plate', name: 'Plate', finish: 'cast' }, { id: 'sun', name: 'Sun', finish: 'steel', whole: true, runs: { turns: 1 } }, { id: 'planet', name: 'Planet', finish: 'brass', whole: true, runs: { turns: -0.86, about: [29.25, 0] } }],
  shapes: [
    { id: 's1', name: 'Disk', kind: 'cylinder', r: 50, h: 6, in: 'plate' },
    { id: 's2', name: 'Teeth', kind: 'gear', teeth: 18, m: 1.5, h: 12, at: [0, 0, 7], in: 'sun' },
    { id: 's3', name: 'Teeth', kind: 'gear', teeth: 21, m: 1.5, h: 12, at: [29.25, 0, 7], in: 'planet' },
  ],
};

test('a machine lists its components, and one is chosen in the list or the view and given another finish', async () => {
  await start(GEARS);
  const components = list().getByRole('list', { name: 'Components' });
  await expect(components.getByRole('button', { name: /^(Plate|Sun|Planet)$/ })).toHaveCount(3);
  await expect(inspector().getByText('Components')).toBeVisible();
  await components.getByRole('button', { name: 'Planet', exact: true }).click();
  await expect(inspector().getByLabel('Component name')).toHaveValue('Planet');
  await expect(inspector().getByText(/^about .* g$/)).toBeVisible();
  await inspector().getByRole('combobox', { name: 'Finish' }).click();
  await shell().getByRole('option', { name: 'Polished steel' }).click();
  await expect.poll(() => saved().components?.[2]?.finish).toBe('polished');
  // From above, the middle of the view is the plate's, sun and planet; a corner of the plate chooses it, a second click its disk.
  await look('Top');
  const box = (await view().getByRole('application', { name: '3D view' }).boundingBox())!;
  const at = async () => { await shell().mouse.click(box.x + box.width / 2 - box.height * 0.2, box.y + box.height / 2); };
  await at();
  await expect(inspector().getByLabel('Component name')).toHaveValue('Plate');
  await at();
  await expect(inspector().getByLabel('Shape name')).toHaveValue('Disk');
});

test('a machine is cut away, taken apart and run, and only the cut is kept in its file', async () => {
  await start(GEARS);
  await works().getByRole('button', { name: 'Cut away' }).click();
  const cut = shell().getByRole('dialog', { name: 'Cut away' });
  await cut.getByRole('switch', { name: 'From the front' }).click();
  await expect.poll(() => saved().section).toEqual({ y: 0 });
  await expect(view().getByLabel('Size', { exact: true })).toHaveText(/ × /);
  await shell().keyboard.press('Escape');
  const before = fs.readFileSync(file(), 'utf8');
  await works().getByRole('button', { name: 'Take apart' }).click();
  await expect(works().getByRole('slider', { name: 'How far apart' })).toHaveValue('100');
  await works().getByRole('button', { name: 'Take apart' }).click();
  await expect(works().getByRole('slider', { name: 'How far apart' })).toHaveCount(0);
  await works().getByRole('button', { name: 'Run' }).click();
  await works().getByRole('button', { name: 'Stop' }).click();
  await expect(works().getByRole('button', { name: 'Run' })).toBeVisible();
  expect(fs.readFileSync(file(), 'utf8')).toBe(before);
});

test('a part of one piece becomes a machine when it is given a component, and a gear goes into it', async () => {
  await start({ version: 1, shapes: [{ id: 's1', name: 'Block', kind: 'box', size: [40, 40, 10], colour: '#22aa66' }] });
  await shell().getByRole('button', { name: 'Add a shape' }).click();
  await shell().getByRole('menuitem', { name: 'New component' }).click();
  await expect.poll(() => saved().components?.map((c) => c.name)).toEqual(['Drive', 'Component']);
  await shell().getByRole('button', { name: 'Add a shape' }).click();
  await shell().getByRole('menuitem', { name: 'Gear' }).click();
  await expect.poll(() => saved().shapes.map((s) => [s.kind, s.in])).toEqual([['box', 'c1'], ['gear', 'c2']]);
  await inspector().getByLabel('Teeth', { exact: true }).fill('24');
  await expect.poll(() => saved().shapes[1]?.teeth).toBe(24);
  // Another of the same: it has no shapes of its own, and deleting the first leaves it whole.
  await list().getByRole('button', { name: 'Component', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect.poll(() => saved().components?.map((c) => c.like)).toEqual([undefined, undefined, 'c2']);
  await list().getByRole('button', { name: 'Component', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Delete' }).click();
  await expect.poll(() => [saved().components?.length, saved().components?.[1]?.like, saved().shapes[1]?.in]).toEqual([2, undefined, 'c3']);
});

const PINS = {
  version: 1,
  components: [{ id: 'c1', name: 'Plate', finish: 'cast' }, { id: 'c2', name: 'Pin', finish: 'steel' }, { id: 'c3', name: 'Pin 2', finish: 'steel' }],
  shapes: [
    { id: 's1', name: 'Slab', kind: 'box', size: [40, 40, 5], in: 'c1' }, { id: 's2', name: 'Rod', kind: 'cylinder', r: 3, h: 20, at: [10, 0, 5], in: 'c2' },
    { id: 's3', name: 'Rod', kind: 'cylinder', r: 3, h: 20, at: [-10, 0, 5], in: 'c3' },
  ],
};

test('a machine’s parts list counts the same thing once and opens in Sheets with its weights as sums', async () => {
  await start({ ...PINS, section: { x: 0 } });
  await shell().getByRole('radio', { name: 'Drawing' }).click();
  await shell().getByRole('button', { name: 'Parts list' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Parts list' });
  // Whole, though the view has it cut away: 8 cm³ of aluminum, two pins of 0.565 cm³ of steel.
  await expect(dialog.getByRole('row', { name: /^Plate 1 Aluminum, cast 40 × 40 × 5 21.6 g 21.6 g$/ })).toBeVisible();
  await expect(dialog.getByRole('row', { name: /^Pin 2 Steel 6 × 6 × 20 4.4 g 8.8 g$/ })).toBeVisible();
  await expect(dialog.getByRole('row', { name: /^2 kinds of part 3 / })).toBeVisible();
  await shot('cad-parts-list.png');
  await dialog.getByRole('button', { name: 'Open in Sheets' }).click();
  await expect(shell().getByRole('gridcell', { name: 'D2', exact: true })).toHaveText('Aluminum, cast');
  const book = path.join(userData, 'workspace', 'sheets', 'Drive parts');
  await expect.poll(() => fs.readFileSync(path.join(book, fs.readdirSync(book).find((f) => f.endsWith('.csv'))!), 'utf8')).toContain('=C3*H3');
  await shot('cad-parts-sheet.png');
});

test('a STEP file comes in as named components where it has them, or says it needs the exact kernel', async () => {
  await start(PINS);
  const files = path.join(path.dirname(file()), 'Drive files');
  const picker = view().getByLabel('STEP, STL, 3MF or DXF file to bring in');
  // CAD's exact kernel is its own library: a run that has it names it (MOBIUS_OCCT).
  if (!process.env.MOBIUS_OCCT) {
    const scratch = path.join(userData, 'Supplier.step');
    fs.writeFileSync(scratch, 'ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n');
    await picker.setInputFiles(scratch);
    await expect(shell().getByRole('status').filter({ hasText: 'Supplier.step: This needs CAD’s exact kernel' })).toBeVisible();
    expect(saved().shapes).toHaveLength(3);
    return;
  }
  await shell().getByRole('button', { name: 'Export' }).click();
  await shell().getByRole('menuitem', { name: /^STEP/ }).click();
  await expect.poll(() => fs.existsSync(path.join(files, 'Drive.step'))).toBe(true);
  const scratch = path.join(userData, 'Supplier.step');
  fs.copyFileSync(path.join(files, 'Drive.step'), scratch);
  await picker.setInputFiles(scratch);
  await expect(shell().getByRole('status').filter({ hasText: 'Brought in 3 components from Supplier.step.' })).toBeVisible();
  await expect.poll(() => saved().components?.slice(3).map((c) => [c.name, c.finish])).toEqual([['Plate', 'steel'], ['Pin', 'steel'], ['Pin 2', 'steel']]);
  // Standing on the machine that was there, each solid where the file has it.
  expect(saved().shapes.slice(3)).toMatchObject([{ kind: 'step', solid: 0, at: [0, 0, 25] }, { kind: 'step', solid: 1, at: [10, 0, 30] }, { kind: 'step', solid: 2, at: [-10, 0, 30] }]);
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('40 × 40 × 50 mm');
  await shot('cad-step-in.png');
});

test('a bracket of a machine is held, pushed and checked, and the set-up is kept in its file', async () => {
  await start({
    version: 1,
    components: [{ id: 'c1', name: 'Bracket', finish: 'cast' }, { id: 'c2', name: 'Bolt', finish: 'steel' }],
    shapes: [
      { id: 's1', name: 'Back', kind: 'box', size: [40, 6, 50], at: [0, 0, 0], in: 'c1' }, { id: 's2', name: 'Shelf', kind: 'box', size: [40, 46, 6], at: [0, -20, 44], in: 'c1' },
      { id: 's3', name: 'Rod', kind: 'cylinder', r: 3, h: 20, at: [0, 0, 60], in: 'c2' },
    ],
  });
  await shell().getByRole('radio', { name: 'Check' }).click();
  await shell().getByRole('button', { name: 'Stress check' }).click();
  await expect(inspector().getByRole('combobox', { name: 'Material' })).toHaveText(/Aluminum, cast/);
  await expect(inspector().getByRole('button', { name: 'Check it' })).toBeDisabled();
  // The bracket alone, without the bolt over it.
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('40 × 46 × 50 mm');
  // Held at its foot, seen in the middle from the front low down; pushed down on the shelf, in the middle from above.
  const box = (await view().getByRole('application', { name: '3D view' }).boundingBox())!;
  const click = async (down: number) => { await shell().mouse.click(box.x + box.width / 2, box.y + box.height * down); };
  await look('Front');
  await click(0.65);
  await expect(inspector().getByRole('group', { name: 'Held at' }).getByText('Face 1')).toBeVisible();
  await inspector().getByRole('group', { name: 'Pushed at' }).getByRole('button', { name: 'Choose faces' }).click();
  await look('Top');
  await click(0.6);
  const load = inspector().getByRole('group', { name: 'Pushed face 1' });
  await expect(load.getByRole('combobox', { name: 'Direction' })).toHaveText(/Into the face/);
  await load.getByLabel('Newtons on face 1').fill('400');
  await expect.poll(() => (saved() as Part & { stress?: { of: string; held: { way: number[] }[]; loads: { force: number[] }[] } }).stress).toMatchObject({ of: 'c1', held: [{ way: [0, -1, 0] }], loads: [{ force: [0, 0, -400] }] });
  await look('3D');
  await shot('cad-stress-set.png');
  await inspector().getByRole('button', { name: 'Check it' }).click();
  const says = inspector().getByRole('status', { name: 'Result' });
  await expect(says).toContainText('It holds', { timeout: 60_000 });
  await expect(says.getByText(/of 165 MPa$/)).toBeVisible();
  await expect(says.getByRole('switch', { name: /times larger$/ })).toBeChecked();
  await shot('cad-stress.png');
  // Pushed much harder it does not; another face chosen or a number changed asks for the check again.
  await load.getByLabel('Newtons on face 1').fill('40000');
  await expect(says).toHaveCount(0);
  await inspector().getByRole('button', { name: 'Check it' }).click();
  await expect(says).toContainText('It would bend for good', { timeout: 60_000 });
  await inspector().getByRole('button', { name: 'Close' }).click();
  await expect(works()).toBeVisible();
});

test('a circuit board’s case opens as an assembly whose named sizes change it, and prints as its pieces', async () => {
  const made = path.join(import.meta.dirname, '../../../../../crates/mobius-workspace/src/testdata/boards/busy-case.json');
  await start(JSON.parse(fs.readFileSync(made, 'utf8')) as object);
  await expect(list().getByRole('list', { name: 'Components', exact: true }).getByRole('button', { name: 'Lid', exact: true })).toBeVisible();
  // 60 × 40 with half a millimeter round it and walls of 2; the caps stand out a millimeter.
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('65 × 45 × 25.1 mm');
  await expect(view().locator('.cad-bad')).toHaveCount(0);
  await shot('case.png');
  await works().getByRole('button', { name: 'Take apart' }).click();
  await shell().waitForTimeout(1200);
  await shot('case-apart.png');
  await works().getByRole('button', { name: 'Take apart' }).click();

  // One number changes the base and the lid together.
  await list().getByRole('textbox', { name: 'wall', exact: false }).first().fill('3');
  await shell().keyboard.press('Tab');
  await expect(view().getByLabel('Size', { exact: true })).toHaveText('67 × 47 × 25.1 mm');

  // Each piece is checked as it is printed; the board, there only to see the fit, is not among them.
  await shell().getByRole('radio', { name: 'Check', exact: true }).click();
  await shell().getByRole('button', { name: 'Check for printing' }).click();
  const check = shell().getByRole('dialog', { name: 'Check for printing' });
  const pieces = check.getByRole('list', { name: 'Components' });
  await expect(pieces.getByRole('listitem', { name: 'Lid', exact: true })).toContainText('67 × 47 × 5 mm');
  await expect(pieces.locator('.cad-print-name')).toHaveCount(4);
  await expect(pieces).not.toContainText('Player (board)');
  await shot('case-check.png');
  await check.getByRole('button', { name: 'Done' }).click();

  // An STL for each, and one 3MF with them all.
  const files = () => { const dir = path.join(path.dirname(file()), 'Drive files'); return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []; };
  for (const [kind, says] of [['STL', 'Saved 4 files'], ['3MF', 'Saved Drive.3mf']] as const) {
    await shell().getByRole('button', { name: 'Export', exact: true }).click();
    await shell().getByRole('menuitem', { name: new RegExp(`^${kind}`) }).click();
    await expect(shell().getByRole('status').filter({ hasText: says })).toBeVisible();
  }
  expect(files()).toEqual(['Drive - Base.stl', 'Drive - Cap for S1.stl', 'Drive - Cap for S2.stl', 'Drive - Lid.stl', 'Drive.3mf']);

  // Any component can be there only to see the fit.
  await list().getByRole('list', { name: 'Components', exact: true }).getByRole('button', { name: 'Lid', exact: true }).click();
  await inspector().getByRole('switch', { name: 'Only to see the fit (not printed)' }).click();
  await expect.poll(() => (saved().components as { id: string; fit?: boolean }[]).find((c) => c.id === 'lid')?.fit).toBe(true);
});
