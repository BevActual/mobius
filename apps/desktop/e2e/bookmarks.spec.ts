import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData, openSettings } from './harness';

let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeEach(async () => {
  fixture = await startFixture();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
});

const shell = () => mobius!.shell;
const settings = (): Locator => shell().getByRole('region', { name: 'Settings' });
const visit = async (route: string, title: string) => {
  const address = shell().getByRole('textbox', { name: 'Address or question' });
  await address.fill(fixture.origin + route);
  await address.press('Enter');
  await expect(shell().locator('.tab-title').first()).toHaveText(title);
};
const star = () => shell().getByRole('button', { name: /^(Bookmark this page|Remove bookmark)$/ });
const openBookmarks = async () => {
  await openSettings(shell());
  await expect(settings()).toBeVisible();
  await shell().getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Browser', exact: true }).click();
  await settings().locator('.settings-group[aria-label="Bookmarks"]').scrollIntoViewIfNeeded();
};
const saved = (): Locator => settings().getByRole('list', { name: 'Bookmarks' }).getByRole('listitem');

test('the star saves the open page, shows that it is saved, and removes it', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  mobius = await launch(fixture.origin + '/', { tabsAt: 'top' });
  await expect(star()).toHaveAccessibleName('Bookmark this page');
  await star().click();
  await expect(star()).toHaveAccessibleName('Remove bookmark');
  await expect(star()).toHaveAttribute('aria-pressed', 'true');
  await visit('/second', 'Second page');
  await expect(star()).toHaveAccessibleName('Bookmark this page');
  await shell().getByRole('textbox', { name: 'Address or question' }).fill(fixture.origin + '/');
  await shell().keyboard.press('Enter');
  await expect(star()).toHaveAccessibleName('Remove bookmark');
  await star().click();
  await expect(star()).toHaveAccessibleName('Bookmark this page');
});

test('pages that are not on the web cannot be bookmarked', async () => {
  mobius = await launch('about:blank', { tabsAt: 'top' });
  await expect(star()).toBeDisabled();
});

test('saved pages are listed in settings, can be searched and removed, and survive a restart', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-bm-'));
  try {
    mobius = await launch(fixture.origin + '/', { tabsAt: 'top', userData });
    await star().click();
    await visit('/second', 'Second page');
    await star().click();
    await expect(star()).toHaveAccessibleName('Remove bookmark');
    await openBookmarks();
    await expect(saved()).toHaveCount(2);
    await settings().getByRole('searchbox', { name: 'Search bookmarks' }).fill('second');
    await expect(saved()).toHaveCount(1);
    await settings().getByRole('searchbox', { name: 'Search bookmarks' }).fill('');
    await mobius.close({ keepUserData: true });
    mobius = await launch(fixture.origin + '/', { tabsAt: 'top', userData });
    await openBookmarks();
    await expect(saved()).toHaveCount(2);
    await settings().getByRole('button', { name: 'Remove bookmark Second page' }).click();
    await expect(saved()).toHaveCount(1);
    await settings().getByRole('button', { name: /Remove bookmark Fixture home/ }).click();
    await expect(settings().getByText(/No bookmarks yet/)).toBeVisible();
  } finally {
    await mobius?.close();
    mobius = undefined;
    removeTestData(userData);
  }
});

test('bookmarks go in folders and on the bookmarks bar, which opens them and steps aside with Ctrl+Shift+B', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  mobius = await launch(fixture.origin + '/', { tabsAt: 'top' });
  await star().click();
  await visit('/second', 'Second page');
  await star().click();
  const bar = shell().getByRole('navigation', { name: 'Bookmarks bar' });
  await expect(bar).toHaveCount(0);
  // Ctrl+Shift+O: the bookmarks manager. Second page goes on the bar.
  await shell().keyboard.press('Control+Shift+O');
  await expect(settings().getByRole('list', { name: 'Bookmarks' })).toBeVisible();
  await settings().getByRole('combobox', { name: 'Folder for Second page' }).click();
  await shell().getByRole('option', { name: 'Bookmarks bar', exact: true }).click();
  // A new folder for the other page, inside the bar.
  await settings().getByRole('combobox', { name: /^Folder for Fixture home/ }).click();
  await shell().getByRole('option', { name: 'New folder…' }).click();
  await settings().getByRole('textbox', { name: 'Folder name' }).fill('Bookmarks bar/Work');
  await settings().getByRole('button', { name: 'Make folder' }).click();
  await expect(saved()).toHaveCount(1);
  await expect(settings().getByRole('switch', { name: 'Show the bookmarks bar' })).toBeChecked();
  await shell().keyboard.press('Escape');
  await expect(settings()).toHaveCount(0);
  // The bar: the folder first, then the page; the page sits under the bar.
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Work' })).toBeVisible();
  const slot = await shell().getByTestId('surface-slot').boundingBox();
  const barBox = await bar.boundingBox();
  expect(slot!.y).toBeGreaterThanOrEqual(barBox!.y + barBox!.height - 1);
  await visit('/', 'Fixture home');
  await bar.getByRole('link', { name: /Second page/ }).click();
  await expect(shell().locator('.tab-title').first()).toHaveText('Second page');
  await bar.getByRole('button', { name: 'Work' }).click();
  await shell().getByRole('menuitem', { name: /Fixture home/ }).click();
  await expect(shell().locator('.tab-title').first()).toHaveText('Fixture home');
  // Ctrl+Shift+B hides it, and again shows it.
  await shell().keyboard.press('Control+Shift+B');
  await expect(bar).toHaveCount(0);
  await shell().keyboard.press('Control+Shift+B');
  await expect(bar).toBeVisible();
});
