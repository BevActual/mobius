import { expect, test } from '@playwright/test';
import { launch, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';

/** The Browser as Mobius comes: its tabs in the list at the left, and with that folded away in the bar, beside the address (PageRow.tsx). */
let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeEach(async () => {
  fixture = await startFixture();
  mobius = await launch(fixture.origin + '/', { desk: true });
  await resizeWindow(mobius.app, 1440, 900);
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
const side = () => shell().getByRole('complementary', { name: 'Tabs' });
/** The list where it opens over the page, in a small window. */
const list = () => shell().getByRole('dialog', { name: 'Tabs' });
const fold = async () => { await shell().getByRole('button', { name: 'Hide the list' }).click(); await expect(side()).toHaveCount(0); };
const go = async (path: string) => { await address().fill(fixture.origin + path); await address().press('Enter'); };

test('the tabs stand at the left as in the other apps, fold away with the same button and keys, and the bar has them then', async () => {
  await expect(side()).toBeVisible();
  await expect(side().getByRole('button', { name: 'New tab' })).toBeVisible();
  await expect(shell().locator('.ui-dock[data-stands]')).toBeVisible();
  // The list says what there is, so the bar does not say it again.
  await expect(row().getByRole('button', { name: 'New tab', exact: true })).toHaveCount(0);
  await fold();
  await expect(row().getByRole('button', { name: 'New tab', exact: true })).toBeVisible();
  await shell().keyboard.press('Alt+l');
  await expect(side()).toBeVisible();
  await shell().keyboard.press('Alt+l');
  await expect(side()).toHaveCount(0);
  // Looking for a tab, and History, bring it back.
  await shell().keyboard.press('Control+Shift+a');
  await expect(side().getByRole('searchbox')).toBeFocused();
  await fold();
  await shell().keyboard.press('Control+h');
  await expect(side().getByRole('button', { name: 'History, back to tabs' })).toBeVisible();
  // In a small window the same keys open it over the page.
  await resizeWindow(mobius!.app, 720, 700);
  await expect(side()).toHaveCount(0);
  await shell().keyboard.press('Alt+l');
  await expect(list()).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(list()).toHaveCount(0);
});

test('with the list folded the pages stand in the bar, the open one as its address; what does not fit is in the list', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await expect(row().locator('.address-rest')).toContainText('Fixture home');
  await fold();
  await row().getByRole('button', { name: 'New tab', exact: true }).click();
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
  // In the smallest window more pages than fit are left out, and the bar says how many there are, which opens the list of them all.
  for (const [path, title] of [['/', 'Fixture home'], ['/second', 'Second page'], ['/', 'Fixture home']] as const) {
    await row().getByRole('button', { name: 'New tab', exact: true }).click();
    await expect(address()).toBeFocused();
    await go(path);
    await expect(row().locator('.address-rest')).toContainText(title);
  }
  await resizeWindow(mobius!.app, 720, 700);
  await expect.poll(() => others().count()).toBeLessThan(4);
  await row().getByRole('button', { name: 'All 5 pages' }).click();
  await expect(list().getByRole('list', { name: 'Pinned tabs' })).toContainText('Second page');
});

test('the page’s icon has what is done to the page', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await row().getByRole('button', { name: 'File: Fixture home' }).click();
  for (const name of [/^Reader/, /^Copy link/, /^Save as PDF/, /^Close tab/]) await expect(shell().getByRole('menuitem', { name }).or(shell().getByRole('menuitemcheckbox', { name }))).toBeVisible();
});
