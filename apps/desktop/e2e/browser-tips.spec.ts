import { expect, test } from '@playwright/test';
import { launch, startFixture, type Fixture, type Launched } from './harness';

// A web page is drawn above the whole window, so a tooltip that falls over it (one under the top bar) would be hidden
// by the page. While such a tip shows, a picture of the page stands in for it, as for menus, and the tip is seen.
let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeAll(async () => { fixture = await startFixture(); });
test.afterAll(async () => { await fixture.close(); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; });

test('a tooltip under the top bar shows over the web page, which steps aside for it', { tag: '@shell', annotation: { type: 'needs the shell', description: 'a native web page over the window' } }, async () => {
  mobius = await launch(`${fixture.origin}/`, { tabsAt: 'top' });
  const shell = mobius.shell;
  await expect(shell.locator('.tab-title')).toHaveText(['Fixture home']);
  const reload = shell.getByRole('button', { name: 'Reload' });
  await reload.hover();
  const tip = shell.locator('.ui-tooltip');
  await expect(tip).toContainText('Reload');
  const [tipBox, pageBox] = await Promise.all([tip.boundingBox(), shell.getByTestId('surface-slot').boundingBox()]);
  // Only meaningful when the tip falls over the page's place, as it does under the Browser's strip.
  expect(tipBox!.y + tipBox!.height).toBeGreaterThan(pageBox!.y);
  await expect(shell.getByTestId('page-cover')).toBeVisible();
  // Gone with the tip (a key press puts tips away): the page is itself again.
  await shell.keyboard.press('Shift');
  await expect(tip).toBeHidden();
  await expect(shell.getByTestId('page-cover')).toBeHidden();
});
