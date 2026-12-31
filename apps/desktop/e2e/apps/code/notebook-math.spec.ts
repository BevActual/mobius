import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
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
