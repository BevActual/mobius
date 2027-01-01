import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, quickEntry, startFixture, takeGlobalShortcut, type Fixture, type Launched, removeTestData, openSettings, goToSection } from '../harness';
import { startModel, type ModelFixture } from '../model-fixture';

let fixture: Fixture;
let mobius: Launched | undefined;
let userData: string;
let model: ModelFixture | undefined;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-keys-'));
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const launcher = (): Locator => shell().getByRole('combobox', { name: 'Find apps, pages and commands' });
const page = (): Locator => shell().getByRole('region', { name: 'Settings' });
const keys = (action: string): Locator => page().getByTestId(`keys-${action}`);
const openKeyboard = async () => {
  await openSettings(shell());
  await expect(page()).toBeVisible();
  await goToSection(shell(), 'Keyboard and shortcuts');
};
const prefs = () => shell().evaluate(() => window.mobius.preferences.get());
const hook = async <T>(fn: (h: { quickEntry: { press(): void; active(): boolean } }) => T): Promise<T> => {
  const quick = quickEntry(mobius!.app);
  // The test names what it wants to do; both shells do it their own way.
  const source = fn.toString();
  if (source.includes('.press()')) return (await quick.press()) as T;
  return (await quick.active()) as T;
};

test('the usual keys work, and the settings page lists them', async () => {
  await shell().keyboard.press('Control+k');
  await expect(launcher()).toBeVisible();
  await shell().keyboard.press('Escape');
  await openKeyboard();
  await expect(keys('launcher')).toHaveText('Ctrl+K');
  await expect(keys('settings')).toHaveText('Ctrl+,');
  await expect(keys('quickEntry')).toHaveText('Not set');
  await expect(keys('holdToTalk')).toHaveText('Ctrl+Shift+Space');
});

test('a shortcut can be changed, the old keys stop working, and it can be put back', async () => {
  await openKeyboard();
  await page().getByRole('button', { name: 'Change Find apps, pages and commands' }).click();
  // Not Ctrl+J: Mobius keeps that one for the panels at the bottom. Ctrl+Shift+O is the Browser's bookmarks manager, which stands aside for a key given to a shell shortcut (Ctrl+Shift+Y is kept for redo).
  await shell().keyboard.press('Control+Shift+O');
  await expect(keys('launcher')).toHaveText('Ctrl+Shift+O');
  expect((await prefs()).keybindings.launcher).toBe('mod+shift+o');
  await shell().keyboard.press('Escape');
  await shell().keyboard.press('Control+k');
  await expect(launcher()).toHaveCount(0);
  await shell().keyboard.press('Control+Shift+O');
  await expect(launcher()).toBeVisible();
  await shell().keyboard.press('Escape');
  await shell().keyboard.press('Control+,');
  await goToSection(shell(), 'Keyboard and shortcuts');
  await page().getByRole('button', { name: 'Reset Find apps, pages and commands' }).click();
  await expect(keys('launcher')).toHaveText('Ctrl+K');
  expect((await prefs()).keybindings.launcher).toBe('mod+k');
});

test('pressing keys while choosing does not run them, and Escape cancels', async () => {
  await openKeyboard();
  await page().getByRole('button', { name: 'Change Open a new tab' }).click();
  const before = (await shell().evaluate(() => window.mobius.browser.getState())).tabs.length;
  await shell().keyboard.press('Control+k');
  await expect(launcher()).toHaveCount(0);
  await expect(keys('newTab')).toHaveText('Ctrl+T');
  await shell().keyboard.press('Control+k');
  await expect(page().getByRole('alert')).toContainText('Already used');
  await shell().keyboard.press('Escape');
  await expect(page()).toBeVisible();
  await expect(page().getByRole('button', { name: 'Change Open a new tab' })).toHaveAttribute('aria-pressed', 'false');
  expect((await shell().evaluate(() => window.mobius.browser.getState())).tabs.length).toBe(before);
  expect((await prefs()).keybindings.newTab).toBe('mod+t');
});

test('keys that would get in the way are refused with a reason', async () => {
  await openKeyboard();
  await page().getByRole('button', { name: 'Change Open settings' }).click();
  await shell().keyboard.press('Control+c');
  await expect(page().getByRole('alert')).toContainText('copy, paste and undo');
  await shell().keyboard.press('x');
  await expect(page().getByRole('alert')).toContainText('Ctrl');
  await shell().keyboard.press('Escape');
  expect((await prefs()).keybindings.settings).toBe('mod+,');
});

test('a shortcut can be cleared, and a clash is refused by the window as well', async () => {
  await openKeyboard();
  await page().getByRole('button', { name: 'Clear Close the current tab' }).click();
  await expect(keys('closeTab')).toHaveText('Not set');
  expect((await prefs()).keybindings.closeTab).toBe('');
  const refused = await shell().evaluate(async () => {
    const current = await window.mobius.preferences.get();
    const next = await window.mobius.preferences.set({ keybindings: { ...current.keybindings, find: 'mod+k' } });
    return next?.keybindings.find;
  });
  expect(refused).toBe('mod+f');
});

test('the choices survive a restart', async () => {
  await openKeyboard();
  await page().getByRole('button', { name: 'Change Open settings' }).click();
  await shell().keyboard.press('Control+Alt+s');
  await expect(keys('settings')).toHaveText('Ctrl+Alt+S');
  await mobius!.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { userData });
  await expect.poll(async () => (await prefs()).keybindings.settings).toBe('mod+alt+s');
  // The window takes shortcuts once it has read the saved ones; the file being right is not enough on a slow start.
  await expect(shell().locator('html[data-keys-ready]')).toBeAttached({ timeout: 15_000 });
  await shell().keyboard.press('Control+Alt+s');
  await expect(page()).toBeVisible();
});

test('quick entry is off until chosen, then it is registered with the system and can bring up a message', { tag: '@shell', annotation: { type: 'needs the shell', description: "quick entry registers a key with the system" } }, async () => {
  expect(await hook((h) => h.quickEntry.active())).toBe(false);
  await openKeyboard();
  await expect(page().getByTestId('quick-entry-working')).toHaveCount(0);
  await page().getByRole('button', { name: 'Change Bring Mobius up and start a message, from anywhere' }).click();
  // A key the system lets go of: on a computer where another program holds a common one (Ctrl+Alt+Space is a usual
  // quick-entry key for other assistants), Mobius rightly says it's taken (the next test) and this one couldn't pass.
  await shell().keyboard.press('Control+Alt+Shift+F9');
  await expect(keys('quickEntry')).toHaveText('Ctrl+Alt+Shift+F9');
  await expect(page().getByTestId('quick-entry-working')).toBeVisible();
  await expect.poll(() => hook((h) => h.quickEntry.active())).toBe(true);
  await hook((h) => h.quickEntry.press());
  await expect(page()).toHaveCount(0);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeFocused();
  await openKeyboard();
  await page().getByRole('button', { name: 'Clear Bring Mobius up and start a message, from anywhere' }).click();
  await expect(keys('quickEntry')).toHaveText('Not set');
  await expect.poll(() => hook((h) => h.quickEntry.active())).toBe(false);
});

test('a global shortcut another program already has is reported, not hidden', async () => {
  await takeGlobalShortcut(mobius!.app, 'CommandOrControl+Alt+J');
  await openKeyboard();
  await page().getByRole('button', { name: 'Change Bring Mobius up and start a message, from anywhere' }).click();
  await shell().keyboard.press('Control+Alt+j');
  await expect(keys('quickEntry')).toHaveText('Ctrl+Alt+J');
  await expect(page().getByTestId('quick-entry-taken')).toBeVisible();
  expect(await hook((h) => h.quickEntry.active())).toBe(false);
});

test('the launcher opens from the message box too, and starts new things in any app', async () => {
  await shell().getByRole('textbox', { name: 'Message Mobius' }).first().focus();
  await shell().keyboard.press('Control+k');
  await expect(launcher()).toBeFocused();
  await launcher().fill('new document');
  await expect(shell().getByRole('option', { name: /^New document/ }).first()).toBeVisible();
  await shell().keyboard.press('Enter');
  await expect(launcher()).toHaveCount(0);
  await expect(shell().locator('.app')).toHaveAttribute('data-app', 'docs');
});
