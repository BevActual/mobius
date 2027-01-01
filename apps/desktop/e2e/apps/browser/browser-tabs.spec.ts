import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launch, runInPage, startFixture, type Fixture, type Launched } from '../../harness';

let fixture: Fixture;
let mobius: Launched | undefined;
/** Where a test copy writes the address it would have opened in the usual browser. */
let opened = '';
test.beforeEach(async () => {
  fixture = await startFixture();
  opened = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-opened-')), 'opened.txt');
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_TEST_OPENED: opened } });
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
});

const shell = () => mobius!.shell;
const titles = () => shell().locator('.tab-title');
const address = () => shell().getByRole('textbox', { name: 'Address or question' });
const openIn = async (path: string) => {
  // The first tab may not be drawn yet on a busy computer.
  await expect(titles()).not.toHaveCount(0);
  const before = await titles().count();
  await shell().getByTitle('New tab (Ctrl+T)').first().click();
  await expect(titles()).toHaveCount(before + 1);
  await address().fill(fixture.origin + path);
  await address().press('Enter');
};

test('the address bar shows the site at rest and the whole address to edit; Escape puts it back', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await expect(titles()).toHaveText(['Fixture home']);
  const host = new URL(fixture.origin).hostname;
  await expect(shell().locator('.address-rest .address-host')).toHaveText(host);
  await expect(address()).toHaveValue(fixture.origin + '/');
  await address().click();
  await expect(shell().locator('.address-rest')).toHaveCount(0);
  await address().fill('something else');
  await address().press('Escape');
  await expect(address()).toHaveValue(fixture.origin + '/');
  await address().press('Escape');
  await expect(address()).not.toBeFocused();
  await expect(shell().locator('.address-rest .address-host')).toHaveText(host);
});

test('a tab has a menu: pin it, then close the others', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await openIn('/second');
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
  await openIn('/');
  await expect(titles()).toHaveText(['Fixture home', 'Second page', 'Fixture home']);
  await shell().locator('.tab', { hasText: 'Second page' }).click({ button: 'right' });
  const menu = shell().getByRole('menu', { name: 'Second page' });
  await menu.getByRole('menuitem', { name: 'Pin tab' }).click();
  await expect(menu).toHaveCount(0);
  // Pinned tabs sit in their own list above Today, as in Arc.
  await expect(titles()).toHaveText(['Second page', 'Fixture home', 'Fixture home']);
  await expect(shell().getByRole('list', { name: 'Pinned tabs' }).locator('.tab-title')).toHaveText(['Second page']);
  await shell().locator('.tab', { hasText: 'Second page' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Close other tabs' }).click();
  // Pinned tabs stay; the other ordinary tabs go.
  await expect(titles()).toHaveText(['Second page']);
});

test('a middle click closes a tab', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await openIn('/second');
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
  await shell().locator('.tab', { hasText: 'Fixture home' }).locator('.tab-main').click({ button: 'middle' });
  await expect(titles()).toHaveText(['Second page']);
});

test('Ctrl+Tab and Ctrl+Shift+Tab step through the tabs, going round', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await openIn('/second');
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
  const current = () => shell().locator('.tab[aria-current="page"] .tab-title');
  await expect(current()).toHaveText('Second page');
  await shell().keyboard.press('Control+Tab');
  await expect(current()).toHaveText('Fixture home');
  await shell().keyboard.press('Control+Shift+Tab');
  await expect(current()).toHaveText('Second page');
});

test('Ctrl+H shows History in the tabs panel by day; a click goes there, a search narrows it, and Escape goes back to the tabs', { tag: '@shell', annotation: { type: 'needs the shell', description: 'pages visited are kept by the shell' } }, async () => {
  await openIn('/second');
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
  await shell().locator('.tab', { hasText: 'Second page' }).click();
  await shell().keyboard.press('Control+h');
  const today = shell().getByRole('list', { name: 'Visited today' });
  await expect(today.getByRole('button', { name: /Second page/ })).toBeVisible();
  await expect(today.getByRole('button', { name: /Fixture home/ })).toBeVisible();
  // A search narrows it to what has every word.
  await shell().getByRole('searchbox', { name: 'Search history' }).fill('second');
  await expect(today.getByRole('button')).toHaveCount(1);
  await shell().getByRole('searchbox', { name: 'Search history' }).fill('');
  // A click goes there in the tab that is open, as Chrome and Safari do.
  await today.getByRole('button', { name: /Fixture home/ }).click();
  await expect(address()).toHaveValue(fixture.origin + '/');
  // Escape goes back to the tabs: still two, the second now showing the home page.
  await shell().getByRole('searchbox', { name: 'Search history' }).press('Escape');
  await expect(titles()).toHaveText(['Fixture home', 'Fixture home']);
});

test('a closed tab is listed under Recently closed in History and opens again from there; Ctrl+Shift+C copies the address', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await openIn('/second');
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
  await shell().locator('.tab', { hasText: 'Second page' }).click();
  // Ctrl+Shift+C copies the page's address and says so, as Arc's Copy URL.
  await shell().locator('.tab', { hasText: 'Second page' }).press('Control+Shift+c');
  await expect(shell().locator('.notice[role=status]')).toHaveText('Copied the link');
  await shell().getByRole('button', { name: 'Close Second page' }).click();
  await expect(titles()).toHaveText(['Fixture home']);
  await shell().keyboard.press('Control+h');
  const closed = shell().getByRole('list', { name: 'Recently closed' });
  await closed.getByRole('button', { name: /Second page/ }).click();
  await expect(closed).toHaveCount(0);
  await shell().keyboard.press('Control+h');
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
});

test('split view shows two tabs side by side from the tab menu; the divider moves with the arrow keys and End split keeps one page', { tag: '@shell', annotation: { type: 'needs the shell', description: 'the native pages are placed by the shell' } }, async () => {
  await openIn('/second');
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
  await shell().locator('.tab', { hasText: 'Fixture home' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Open in split view' }).click();
  await expect(shell().getByTestId('surface-slot-beside')).toHaveCount(1);
  await expect(shell().locator('.browser-split-name')).toHaveText(['Second page', 'Fixture home']);
  await expect(shell().locator('.tab[data-split="true"]')).toHaveCount(2);
  // Both pages get real room: about half the page panel each, not a sliver.
  const halves = shell().locator('.browser-split-half');
  const [one, two] = [await halves.nth(0).boundingBox(), await halves.nth(1).boundingBox()];
  expect(one!.width).toBeGreaterThan(200);
  expect(Math.abs(one!.width - two!.width)).toBeLessThan(40);
  const divider = shell().getByRole('separator', { name: 'Resize split view' });
  await divider.focus();
  await divider.press('ArrowLeft');
  await expect(divider).toHaveAttribute('aria-valuenow', '45');
  await divider.press('End');
  await expect(divider).toHaveAttribute('aria-valuenow', '80');
  await divider.dblclick();
  await expect(divider).toHaveAttribute('aria-valuenow', '50');
  await shell().getByRole('button', { name: 'End split view, keep Second page' }).click();
  await expect(shell().getByTestId('surface-slot-beside')).toHaveCount(0);
  await expect(shell().locator('.tab[data-split="true"]')).toHaveCount(0);
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
});

test('a pinned folder holds tabs, opens and closes in place, and keeps its tabs pinned when deleted', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await openIn('/second');
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
  await shell().locator('.tab', { hasText: 'Second page' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'New folder with tab' }).click();
  const name = shell().getByRole('textbox', { name: 'Folder name' });
  await name.fill('Reading');
  await name.press('Enter');
  const folder = shell().getByRole('button', { name: /^Reading/ });
  await expect(folder).toHaveAttribute('aria-expanded', 'true');
  await expect(shell().getByRole('list', { name: 'Reading tabs' }).locator('.tab-title')).toHaveText(['Second page']);
  // Closed, a folder still shows the tab you are on, as Arc's; on another tab it hides its own.
  await folder.click();
  await expect(folder).toHaveAttribute('aria-expanded', 'false');
  await expect(shell().getByRole('list', { name: 'Reading tabs' }).locator('.tab-title')).toHaveText(['Second page']);
  await shell().getByRole('list', { name: 'Open tabs' }).locator('.tab-main').first().click();
  await expect(shell().getByRole('list', { name: 'Reading tabs' })).toHaveCount(0);
  await folder.click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Delete folder' }).click();
  await expect(shell().getByRole('list', { name: 'Folders' })).toHaveCount(0);
  await expect(shell().getByRole('list', { name: 'Pinned tabs' }).locator('.tab-title')).toHaveText(['Second page']);
});

test('Ctrl+= zooms the page and the site keeps it in its other tabs; the readout resets it; a tab can be muted from its menu', { tag: '@shell', annotation: { type: 'needs the shell', description: 'page zoom and sound are the shell’s' } }, async () => {
  await openIn('/second');
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
  await shell().locator('.tab', { hasText: 'Second page' }).locator('.tab-main').click();
  await shell().keyboard.press('Control+Equal');
  await expect(shell().locator('.notice[role=status]')).toHaveText('Zoom 110%');
  const readout = shell().getByRole('button', { name: 'Zoom 110%, reset to 100%' });
  await expect(readout).toBeVisible();
  // The same site in another tab opens at the same size, as Chrome's per-site zoom.
  await shell().locator('.tab', { hasText: 'Fixture home' }).locator('.tab-main').click();
  await expect(readout).toBeVisible();
  await readout.click();
  await expect(shell().locator('.address-zoom')).toHaveCount(0);
  await shell().locator('.tab', { hasText: 'Fixture home' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Mute tab' }).click();
  await shell().locator('.tab', { hasText: 'Fixture home' }).click({ button: 'right' });
  await expect(shell().getByRole('menuitem', { name: 'Unmute tab' })).toBeVisible();
  await shell().keyboard.press('Escape');
});

test('a tab opens in the usual browser from its menu, web pages only', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await expect(titles()).toHaveText(['Fixture home']);
  await shell().locator('.tab', { hasText: 'Fixture home' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Open in your usual browser' }).click();
  await expect.poll(() => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8') : '')).toBe(fixture.origin + '/');
});

test('Air Traffic Control: a site set to open in a space sends its new tabs there', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  // Someone who made spaces in the Browser before the window had its own keeps them.
  await expect(titles()).toHaveText(['Fixture home']);
  await shell().evaluate(() => window.localStorage.setItem('mobius.browser.spaces', JSON.stringify({ spaces: [{ id: 'personal', name: 'Personal' }, { id: 'work', name: 'Work' }], current: 'personal' })));
  await shell().reload();
  await expect(titles()).toHaveText(['Fixture home']);
  await shell().keyboard.press('Control+Alt+ArrowRight');
  await expect(shell().locator('.space-name', { hasText: 'Work' })).toBeVisible();
  // Nothing is open there yet, so its Desk shows, and Ctrl+T asks what to open.
  await shell().keyboard.press('Control+t');
  const asked = shell().getByRole('combobox', { name: /Find apps/ });
  await expect(asked).toBeFocused();
  await asked.fill(fixture.origin + '/second');
  await asked.press('Enter');
  await expect(titles().filter({ hasText: 'Second page' })).toHaveCount(1);
  const host = new URL(fixture.origin).hostname;
  await shell().locator('.tab', { hasText: 'Second page' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: `Always open ${host} in Work` }).click();
  // Back in Personal, a link to the site opened in a new tab goes to Work, and Work shows.
  await shell().keyboard.press('Control+Alt+ArrowLeft');
  await expect(shell().locator('.space-name', { hasText: 'Personal' })).toBeVisible();
  // The space's name shows at once; its tab comes forward a moment later, and would do so over a page opened before.
  await expect(shell().locator('.tab[aria-current="page"]', { hasText: 'Fixture home' })).toBeVisible();
  await shell().evaluate((url) => window.mobius.browser.open(url), fixture.origin + '/');
  await expect(shell().locator('.space-name', { hasText: 'Work' })).toBeVisible();
  await expect(titles().filter({ hasText: 'Fixture home' })).toHaveCount(1);
  await shell().getByRole('button', { name: 'Tabs options' }).click();
  await shell().getByRole('menuitemcheckbox', { name: `Open ${host} in Work` }).click();
});

test('Peek shows a page in a card over the tabs; Open as tab keeps it, Escape closes it', { tag: '@shell', annotation: { type: 'needs the shell', description: 'the peek page is placed by the shell' } }, async () => {
  await expect(titles()).toHaveText(['Fixture home']);
  await shell().evaluate((url) => window.mobius.browser.peek?.(url), fixture.origin + '/second');
  const peek = shell().getByRole('dialog', { name: /^Peek: / });
  await expect(peek).toBeVisible();
  await expect(peek.locator('.peek-title')).toHaveText('Second page');
  await peek.getByRole('button', { name: 'Open as tab' }).click();
  await expect(peek).toHaveCount(0);
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
  await shell().evaluate((url) => window.mobius.browser.peek?.(url), fixture.origin + '/');
  await expect(peek).toBeVisible();
  await shell().locator('.peek-head').click();
  await shell().keyboard.press('Escape');
  await expect(peek).toHaveCount(0);
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
});

test('a link to another site in a pinned tab opens in a peek, and the tab itself loads nothing', { tag: '@shell', annotation: { type: 'needs the shell', description: 'the click is caught in the page and the peek placed by the shell' } }, async () => {
  await address().fill(fixture.origin + '/away');
  await address().press('Enter');
  await expect(titles()).toHaveText(['Away page']);
  await shell().locator('.tab', { hasText: 'Away page' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Pin tab' }).click();
  await expect(shell().getByRole('list', { name: 'Pinned tabs' }).locator('.tab-title')).toHaveText(['Away page']);
  const tab = await shell().evaluate(async () => (await window.mobius.browser.getState()).tabs[0]?.id ?? "");
  // A tab still loading lets its links through (peeks_link): its title can come before the load ends.
  await expect.poll(() => shell().evaluate(async () => (await window.mobius.browser.getState()).tabs[0]?.loading)).toBe(false);
  await runInPage(mobius!.app, tab, 'document.getElementById("away").click()');
  await expect(shell().getByRole('dialog', { name: /^Peek: / })).toBeVisible();
  await expect(address()).toHaveValue(fixture.origin + '/away');
  // Only the peek asks for the page: the tab's own request never leaves.
  await expect.poll(() => fixture.hits.filter((h) => h.includes('peeked')).length).toBeLessThanOrEqual(1);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  expect(fixture.hits.filter((h) => h.includes('peeked')).length).toBeLessThanOrEqual(1);
});

test('a page is saved as a PDF and as a picture from its tab menu, into Exports under its title', { tag: '@shell', annotation: { type: 'needs the shell', description: 'the PDF and the picture come from the page engine' } }, async () => {
  await openIn('/second');
  await expect(titles()).toHaveText(['Fixture home', 'Second page']);
  const notice = shell().locator('.browser-chrome .notice');
  await shell().locator('.tab', { hasText: 'Second page' }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Second page' }).getByRole('menuitem', { name: 'Save as PDF' }).click();
  await expect(notice).toHaveText('Saved to Exports/Second page.pdf', { timeout: 30_000 });
  await shell().locator('.tab', { hasText: 'Second page' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Save a picture of the page' }).click();
  await expect(notice).toHaveText('Saved to Exports/Second page.png', { timeout: 30_000 });
  // A blank tab has nothing to keep.
  await shell().getByTitle('New tab (Ctrl+T)').first().click();
  await expect(titles()).toHaveCount(3);
  // New tabs go to the top of Today, as in Arc: find it by its title, not its place.
  await shell().locator('.tab', { has: shell().locator('.tab-title', { hasText: /^New tab$/ }) }).click({ button: 'right' });
  await expect(shell().getByRole('menu', { name: 'New tab' }).getByRole('menuitem', { name: 'Save as PDF' })).toBeDisabled();
});
