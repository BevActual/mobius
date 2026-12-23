import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

/** A part of several components: listed, chosen, cut away, taken apart and run (docs/apps/create.md, CAD). */
type Component = { id: string; name: string; finish?: string; like?: string; at?: number[] };
type Part = { version: 1; shapes: { id: string; kind: string; in?: string; teeth?: number }[]; components?: Component[]; section?: Record<string, number> };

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
const works = (): Locator => view().getByRole('group', { name: 'See how it works' });

test.beforeEach(async () => { fixture = await startFixture(); userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-machine-')); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await model?.close(); model = undefined; await fixture.close(); removeTestData(userData); });

async function start(part: object): Promise<void> {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(part));
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('CAD');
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
  await view().getByRole('button', { name: 'Top', exact: true }).click();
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
  await list().getByRole('button', { name: 'Add a shape' }).click();
  await shell().getByRole('menuitem', { name: 'New component' }).click();
  await expect.poll(() => saved().components?.map((c) => c.name)).toEqual(['Drive', 'Component']);
  await list().getByRole('button', { name: 'Add a shape' }).click();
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
