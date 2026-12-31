import { expect, test } from '@playwright/test';
import { launch, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';

/** The Browser with the Desk on: no side bar, the pages in the bar and the open one as its address (PageRow.tsx). */
let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeEach(async () => {
  fixture = await startFixture();
  mobius = await launch(fixture.origin + '/', { desk: true });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().locator('html')).toHaveAttribute('data-keys-ready', /.*/, { timeout: 20_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Browser');
  await expect(shell().getByRole('option', { name: /^Browser/ }).first()).toBeVisible();
  await shell().keyboard.press('Enter');
  await expect(row()).toBeVisible({ timeout: 15_000 });
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
});

const shell = () => mobius!.shell;
const row = () => shell().getByRole('group', { name: 'Pages' });
const others = () => row().locator('.page-tab');
const address = () => shell().getByRole('textbox', { name: 'Address or question' });
const list = () => shell().getByRole('dialog', { name: 'Tabs' });
const go = async (path: string) => { await address().fill(fixture.origin + path); await address().press('Enter'); };

test('the pages stand in the bar, the open one as its address; what does not fit is in the list', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await expect(row().locator('.address-rest')).toContainText('Fixture home');
  await row().getByRole('button', { name: 'New tab' }).click();
  await expect(address()).toBeFocused();
  await go('/second');
  await expect(row().locator('.address-rest')).toContainText('Second page');
  // By the button's name: a page without an icon has its address's first letter there, which the text would hold too.
  await expect(others()).toHaveCount(1);
  await expect(others().getByRole('button', { name: 'Fixture home', exact: true })).toBeVisible();
  // A press shows a page, a right click has its menu, a pinned one is its icon alone.
  await others().getByRole('button', { name: 'Fixture home', exact: true }).click();
  await expect(row().locator('.address-rest')).toContainText('Fixture home');
  await others().click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Pin tab' }).click();
  await expect(others().getByRole('button', { name: 'Second page, pinned' })).toBeVisible();
  // A small window has the address and how many pages there are, which opens the list of them all.
  await resizeWindow(mobius!.app, 720, 700);
  await expect(others()).toHaveCount(0);
  await row().getByRole('button', { name: 'All 2 pages' }).click();
  await expect(list().getByRole('list', { name: 'Pinned tabs' })).toContainText('Second page');
});

test('the list’s keys work while it is away, and the page’s icon has what the name has', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await shell().keyboard.press('Control+h');
  await expect(list().getByRole('button', { name: 'History, back to tabs' })).toBeVisible();
  await shell().keyboard.press('Escape');
  await shell().keyboard.press('Escape');
  await expect(list()).toHaveCount(0);
  await shell().keyboard.press('Control+Shift+a');
  await expect(list().getByRole('searchbox')).toBeFocused();
  await shell().keyboard.press('Escape');
  await row().getByRole('button', { name: 'File: Fixture home' }).click();
  for (const name of [/^Tabs…/, /^Reader/, /^Copy link/, /^Save as PDF/, /^Close tab/]) await expect(shell().getByRole('menuitem', { name }).or(shell().getByRole('menuitemcheckbox', { name }))).toBeVisible();
});
