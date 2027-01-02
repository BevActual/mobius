import { expect, test } from '@playwright/test';
import { launch, rightClickInPage, runInPage, startFixture, views, type Fixture, type Launched } from '../../harness';

// A right-click in a web page opens Mobius's own menu with Chromium's items for what was clicked, and a pick runs in the
// page (here, Back); Escape closes it with nothing run.
let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeAll(async () => { fixture = await startFixture(); });
test.afterAll(async () => { await fixture.close(); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; });

test("a page's right-click menu is Mobius's menu, and its pick runs in the page", { tag: '@shell', annotation: { type: 'needs the shell', description: "Chromium's page menu" } }, async () => {
  test.skip(process.platform !== 'win32', 'Chromium drives the Browser on Windows');
  mobius = await launch(`${fixture.origin}/`);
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

test('words selected on a page go into a new document from the right-click menu, quoted with a link back', { tag: '@shell', annotation: { type: 'needs the shell', description: "Chromium's page menu and the page's selection" } }, async () => {
  test.skip(process.platform !== 'win32', 'Chromium drives the Browser on Windows');
  mobius = await launch(`${fixture.origin}/second`);
  const shell = mobius.shell;
  await expect(shell.locator('.tab-title')).toHaveText(['Second page']);
  const tab = (await views(mobius.app)).find((v) => v.visible)!.id;
  const menu = shell.getByRole('menu', { name: 'Page' });
  // Nothing is selected: the menu is the page's own.
  await rightClickInPage(mobius.app, tab, 300, 300);
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Use in…' })).toHaveCount(0);
  await shell.keyboard.press('Escape');
  await expect.poll(async () => (await views(mobius!.app)).filter((v) => v.visible).length).toBe(1);

  await runInPage(mobius.app, tab, 'getSelection().selectAllChildren(document.body)');
  // On the words themselves, which keeps them selected.
  await rightClickInPage(mobius.app, tab, 20, 16);
  await menu.getByRole('menuitem', { name: 'Use in…' }).click();
  await shell.getByRole('dialog', { name: 'Use “Second page” in' }).getByRole('button', { name: 'A new document' }).click();
  // The page stays on screen, for the next words; the bar says where these went, and opens it.
  await expect(shell.getByRole('status').filter({ hasText: 'Added to' })).toHaveText('Added to Notes on Second page');
  await expect.poll(async () => (await views(mobius!.app)).filter((v) => v.visible).length).toBe(1);
  await shell.getByRole('button', { name: 'Open', exact: true }).click();
  const doc = shell.getByRole('textbox', { name: 'Document text' });
  await expect(doc.locator('blockquote')).toHaveText('second');
  await expect(doc.getByRole('link', { name: 'Second page' })).toHaveAttribute('href', `${fixture.origin}/second`);
});
