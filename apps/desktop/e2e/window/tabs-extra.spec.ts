import { expect, test } from '@playwright/test';
import { launch, startFixture, type Fixture, type Launched } from '../harness';


let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeEach(async () => {
  fixture = await startFixture();
  mobius = await launch(fixture.origin + '/', { tabsAt: 'top' });
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
});

const shell = () => mobius!.shell;
const titles = () => shell().locator('.tab-title');
const openIn = async (path: string) => {
  await expect(titles().first()).toBeVisible();
  const before = await titles().count();
  await shell().getByTitle('New tab (Ctrl+T)').click();
  await expect(titles()).toHaveCount(before + 1);
  await expect(shell().getByRole('textbox', { name: 'Address or question' })).toHaveValue('');
  const address = shell().getByRole('textbox', { name: 'Address or question' });
  await address.fill(fixture.origin + path);
  await address.press('Enter');
};

test('a tab can be pinned, and unpinned', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await openIn('/second');
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
  await shell().getByRole('button', { name: 'Pin Second page' }).click();
  await expect(shell().getByRole('list', { name: 'Pinned tabs' }).locator('.tab-title')).toHaveText(['Second page']);
  await expect(shell().getByRole('list', { name: 'Open tabs' }).locator('.tab-title')).toHaveText(['Fixture home']);
  await expect(shell().getByRole('button', { name: 'Unpin Second page' })).toHaveAttribute('aria-pressed', 'true');
  await shell().getByRole('button', { name: 'Unpin Second page' }).click();
  await expect(shell().getByRole('button', { name: 'Pin Second page' })).toHaveAttribute('aria-pressed', 'false');
});

test('a tab can be duplicated and a closed one brought back', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await shell().getByRole('button', { name: 'Duplicate Fixture home' }).click();
  await expect(titles()).toHaveText(['Fixture home', 'Fixture home']);
  await openIn('/second');
  await expect(titles()).toHaveText(['Fixture home', 'Fixture home', 'Second page']);
  await shell().getByRole('button', { name: 'Close Second page' }).click();
  await expect(titles()).toHaveCount(2);
  // Reopen closed tab is in a tab's right-click menu (and the Browser menu, Ctrl+Shift+T).
  await shell().locator('.tab', { hasText: 'Fixture home' }).first().click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Reopen closed tab' }).click();
  await expect(titles()).toHaveText(['Fixture home', 'Fixture home', 'Second page']);
});
