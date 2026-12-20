import { expect, test } from '@playwright/test';
import { launch, rightClickInPage, startFixture, views, type Fixture, type Launched } from './harness';

// A right-click in a web page opens Mobius's own menu with Chromium's items for what was clicked, and a pick runs in the
// page (here, Back); Escape closes it with nothing run.
let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeAll(async () => { fixture = await startFixture(); });
test.afterAll(async () => { await fixture.close(); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; });

test("a page's right-click menu is Mobius's menu, and its pick runs in the page", { tag: '@shell', annotation: { type: 'needs the shell', description: "Chromium's page menu" } }, async () => {
  test.skip(process.platform !== 'win32', 'Chromium drives the Browser on Windows');
  test.fixme(process.env.MOBIUS_ENGINE === 'webview', 'the system web view draws its own menu');
  mobius = await launch(`${fixture.origin}/`, { tabsAt: 'top' });
  const shell = mobius.shell;
  const titles = shell.locator('.tab-title');
  await expect(titles).toHaveText(['Fixture home']);
  const address = shell.getByRole('textbox', { name: 'Address or question' });
  await address.fill(`${fixture.origin}/second`);
  await address.press('Enter');
  await expect(titles).toHaveText(['Second page']);
  const tab = (await views(mobius.app)).find((v) => v.visible)!.id;

  const menu = shell.getByRole('menu', { name: 'Page' });
  await rightClickInPage(mobius.app, tab, 40, 40);
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Back' })).toBeVisible();
  // Like every menu, the page steps aside under it.
  await expect.poll(async () => (await views(mobius!.app)).filter((v) => v.visible).length).toBe(0);
  await shell.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(titles).toHaveText(['Second page'], { timeout: 2000 });

  await rightClickInPage(mobius.app, tab, 40, 40);
  await menu.getByRole('menuitem', { name: 'Back' }).click();
  await expect(titles).toHaveText(['Fixture home']);
  await expect.poll(async () => (await views(mobius!.app)).filter((v) => v.visible).length).toBe(1);
});
