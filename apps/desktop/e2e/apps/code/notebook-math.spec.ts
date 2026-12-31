import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { goTo, launch, removeTestData, resizeWindow, type Launched } from '../../harness';

/** Math in a notebook (docs/guide/notebook-checks.md): equations are drawn, and each step is checked against the ones above. */
let mobius: Launched | undefined;
let userData: string;
const file = () => path.join(userData, 'workspace', 'notebooks', 'Lab', 'Gravity.ipynb');
const shell = () => mobius!.shell;
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) for (const s of ['light', 'dark'] as const) { await shell().emulateMedia({ colorScheme: s }); await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}-${s}.png`) }); } };

test.beforeEach(async () => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-math-'));
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  const text = '# From the swing time to gravity\n\nA pendulum of length $L$ takes $T$ to swing.\n\n$$\nT = 2\\pi\\sqrt{\\frac{L}{g}}\n$$\n\n$$\nT^2 = \\frac{4\\pi^2 L}{g}\n$$\n\n$$\ng = \\frac{2\\pi^2 L}{T^2}\n$$\n';
  fs.writeFileSync(file(), JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } }, cells: [{ cell_type: 'markdown', id: 'steps', metadata: {}, source: [text] }] }));
  mobius = await launch('about:blank', { userData, openMobius: false });
  await resizeWindow(mobius.app, 1280, 860);
});
test.afterEach(async () => { await mobius?.close(); mobius = undefined; removeTestData(userData); });

test('the first step that does not follow is shown with numbers, and is right once corrected', async () => {
  await goTo(shell(), 'Notebook');
  await shell().getByRole('button', { name: 'Gravity', exact: true }).click();
  const steps = shell().getByRole('list', { name: 'Steps, checked' }).getByRole('listitem');
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(0)).toContainText('Where it starts');
  await expect(steps.nth(1)).toContainText('Follows');
  await expect(steps.nth(2)).toContainText('The right side is half of what it should be.');
  await expect(steps.nth(2).locator('math')).toHaveCount(1);
  await shot('math-steps');
  await steps.nth(2).getByRole('button', { name: 'Correct it' }).click();
  const box = shell().getByRole('listitem', { name: 'Cell 1', exact: true }).locator('textarea');
  await box.fill((await box.inputValue()).replace('2\\pi^2 L}{T^2', '4\\pi^2 L}{T^2'));
  await shell().keyboard.press('Control+Enter');
  await expect(steps.nth(2)).toContainText('Follows');
  await expect(shell().getByText('Doesn’t follow')).toHaveCount(0);
});

const code = (id: string, source: string) => ({ cell_type: 'code', id, metadata: {}, execution_count: null, outputs: [], source: [source] });
test('measurements get a fitted line, many cases become a map, and known answers are right or not', async () => {
  fs.writeFileSync(file(), JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } }, cells: [
    code('data', "[{'length': l, 'squared': round(4.0284 * l + d, 3), 'err': 0.05} for l, d in zip([0.2, 0.4, 0.6, 0.8, 1.0, 1.2], [0.03, -0.04, 0.02, 0.05, -0.03, 0.01])]"),
    code('set', 'angle = 20    # degrees, 10 to 120\nlength = 1.0  # metres, 0.2 to 1.6'),
    code('work', 'import math\nlonger = 100 * (math.radians(angle) ** 2 / 16 + 11 * math.radians(angle) ** 4 / 3072)\nlonger'),
    code('known', "[\n    {'case': 'A small swing', 'should be': 2.007, 'got': 2 * math.pi * math.sqrt(1 / 9.8), 'within': 0.01},\n    {'case': 'Energy after ten swings', 'should be': 1, 'got': 1.22, 'within': 0.01},\n]"),
  ] }));
  await goTo(shell(), 'Notebook');
  await shell().getByRole('button', { name: 'Gravity', exact: true }).click();
  await shell().getByRole('button', { name: 'Run all' }).first().click();
  const cell = (n: number): Locator => shell().getByRole('listitem', { name: `Cell ${n}`, exact: true });
  await expect(cell(4)).toContainText('1 of 2 known answers are right', { timeout: 30_000 });
  await expect(cell(4)).toContainText('Got 1.22, not 1 (22% more)');
  const pick = async (n: number, label: string, option: string) => { await cell(n).getByRole('combobox', { name: label }).click(); await shell().getByRole('option', { name: option, exact: true }).click(); };
  await cell(1).getByRole('radio', { name: 'Chart' }).click();
  await pick(1, 'Chart kind', 'Points');
  await pick(1, 'Line through them', 'Straight line');
  // Worked out apart from this, by the textbook sums: 4.022 ± 0.060 and 0.011 ± 0.047.
  await expect(cell(1).locator('.nb-plot-fit')).toHaveText(/a = 0\.01 ± 0\.05\s*b = 4\.02 ± 0\.06/);
  await expect(cell(1).locator('.ui-chart-dot')).toHaveCount(6);
  await shot('fit');
  await cell(2).getByRole('button', { name: 'Try many cases…' }).click();
  const ask = shell().getByRole('dialog', { name: 'Try many cases' });
  await expect(ask).toContainText('96 cases');
  await shot('cases-ask');
  await ask.getByRole('button', { name: 'Try them' }).click();
  await expect(cell(4).locator('.nb-plot-cell')).toHaveCount(96, { timeout: 20_000 });
  await expect(cell(4)).toContainText('length makes no difference to longer here. Only angle does.');
  await cell(4).scrollIntoViewIfNeeded();
  await shot('cases');
  await cell(5).scrollIntoViewIfNeeded();
  await shot('known');
  // The notebook saves itself a moment later.
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('def one_case(angle, length)');
});
