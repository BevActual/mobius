import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';

/** CAD with no side bar: the tools at the foot, the part's sizes on it, and How it's made beside it (docs/apps/create.md, CAD). */
type Part = { shapes: { id: string; size?: number[]; r?: number }[] };
let fixture: Fixture;
let mobius: Launched | undefined;
let userData: string;
const file = () => path.join(userData, 'workspace', 'cad', 'Workshop', 'Motor bracket.json');
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Part;
const shell = () => mobius!.shell;
const view = () => shell().getByRole('region', { name: 'Part: Motor bracket' });
const steps = () => shell().getByRole('navigation', { name: 'In this part' });
const printing = () => shell().getByRole('region', { name: 'Printing' });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(600); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) }); } };

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-cad-desk-'));
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify({ version: 1, shapes: [
    { id: 's1', name: 'Plate', kind: 'box', size: [100, 60, 7], at: [0, 0, 0], op: 'add' },
    { id: 's2', name: 'Boss', kind: 'cylinder', r: 20.5, h: 31, at: [0, 0, 7], op: 'add' },
    { id: 's3', name: 'Shaft hole', kind: 'cylinder', r: 13, h: 38, at: [0, 0, 0], op: 'cut' },
    { id: 's4', name: 'Bolt holes', kind: 'cylinder', r: 4, h: 7, at: [40, 20, 0], op: 'cut', mirror: ['x', 'y'] },
  ] }));
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('button', { name: 'Back to Desk' })).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Motor bracket');
  await shell().getByRole('option', { name: /^Motor bracket/ }).first().click();
  await expect(view()).toBeVisible();
});
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await fixture.close(); removeTestData(userData); });

test('each step is said with its size, a slider pulls one as one step to undo, and Print it saves the file for the printer', async () => {
  // The part's own sizes are on it.
  await expect(view().locator('.cad-whole-size')).toHaveText(['100 mm', '60 mm', '38 mm']);
  await expect(steps().getByRole('button', { name: 'Plate, adds' })).toContainText('100 × 60 × 7 mm');
  await expect(steps().getByRole('button', { name: 'Shaft hole, cuts' })).toContainText('Ø 26 mm, all through');
  await expect(steps().getByRole('button', { name: 'Bolt holes, cuts' })).toContainText('4 of them');
  await expect(printing()).toContainText('Ready to print');
  await expect(printing()).toContainText(/About \d+ g of PLA if printed solid/);

  await steps().getByRole('button', { name: 'Plate, adds' }).click();
  await shot('cad-desk.png');
  const slide = steps().getByRole('slider', { name: 'Height, slide' });
  const box = (await slide.boundingBox())!;
  const from = saved().shapes[0]!.size![2]!;
  await shell().mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
  await shell().mouse.down();
  for (const k of [0.65, 0.7, 0.75, 0.8]) await shell().mouse.move(box.x + box.width * k, box.y + box.height / 2);
  await shell().mouse.up();
  await expect.poll(() => saved().shapes[0]!.size![2]).toBeGreaterThan(from);
  await shell().getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => saved().shapes[0]!.size![2]).toBe(from);
  await expect(shell().getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

  await printing().getByRole('button', { name: 'Print it' }).click();
  await shell().getByRole('dialog', { name: 'Check for printing' }).getByRole('button', { name: 'Save the file to print' }).click();
  await expect.poll(() => fs.existsSync(path.join(path.dirname(file()), 'Motor bracket files', 'Motor bracket.3mf'))).toBe(true);
});

test('Shape, Check and Drawing change the tools at the foot, and a check is left by going back to the shape', async () => {
  const foot = view().getByRole('toolbar', { name: 'Tools for the part' });
  await expect(foot.getByRole('button', { name: 'Choose', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await foot.getByRole('button', { name: 'Measure' }).click();
  await expect(foot.getByRole('button', { name: 'Choose', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await foot.getByRole('button', { name: 'Choose', exact: true }).click();
  await shell().getByRole('radio', { name: 'Check', exact: true }).click();
  await expect(view().getByRole('button', { name: 'Cut away' })).toBeVisible();
  await foot.getByRole('button', { name: 'Stress check' }).click();
  await expect(shell().getByRole('heading', { name: 'Stress check' })).toBeVisible();
  await expect(steps()).toHaveCount(0);
  await shell().getByRole('radio', { name: 'Shape', exact: true }).click();
  await expect(shell().getByRole('heading', { name: 'How it’s made' })).toBeVisible();
  await expect(steps().getByRole('button', { name: 'Plate, adds' })).toBeVisible();
});

test('cutting a part away to look inside changes neither what it measures and weighs nor whether it can be printed', async () => {
  // 300 mm tall: too tall for the printer, also while its top is cut away.
  await steps().getByRole('button', { name: 'Boss, adds' }).click();
  await steps().getByLabel('Height', { exact: true }).fill('293');
  await steps().getByLabel('Height', { exact: true }).press('Enter');
  const size = view().getByLabel('Size', { exact: true }), volume = view().getByLabel('Volume', { exact: true });
  await expect(size).toHaveText('100 × 60 × 300 mm');
  await expect(printing()).not.toContainText('Ready to print');
  await expect(printing()).toContainText('of PLA');
  const [cm3, says] = [await volume.textContent(), await printing().textContent()];
  await shell().getByRole('radio', { name: 'Check', exact: true }).click();
  await view().getByRole('button', { name: 'Cut away' }).click();
  await shell().getByRole('dialog', { name: 'Cut away' }).getByRole('switch', { name: 'From the top' }).click();
  await expect.poll(() => (JSON.parse(fs.readFileSync(file(), 'utf8')) as { section?: { z?: number } }).section?.z).toBeGreaterThan(0);
  await shell().keyboard.press('Escape');
  await shell().waitForTimeout(1500);
  await shot('cad-desk-cut.png');
  await expect(size).toHaveText('100 × 60 × 300 mm');
  await expect(volume).toHaveText(cm3!);
  await expect(printing()).toHaveText(says!);
});

test('in a small window how it’s made is a strip under the part, with the whole panel one press away', async () => {
  await resizeWindow(mobius!.app, 720, 760);
  const strip = shell().locator('.cad-strip');
  await expect(strip).toContainText('4 steps');
  await strip.getByRole('button', { name: 'How it’s made' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Shaft hole' }).or(shell().getByRole('menuitem', { name: 'Shaft hole' })).click();
  await expect(strip).toContainText('3 of 4 steps');
  await expect(strip).toContainText('Ready to print');
  await strip.getByRole('slider', { name: 'Across' }).press('ArrowRight');
  await expect.poll(() => saved().shapes[2]!.r).toBeGreaterThan(13);
  await expect(steps()).toBeHidden();
  await strip.getByRole('button', { name: 'All settings' }).click();
  await expect(steps()).toBeVisible();
  await shot('cad-desk-small.png');
});
