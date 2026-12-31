import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { findSetting, launch, openSettings, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../harness';

// Mobius opens to the Desk with no choice made (docs/design/desk.md), and whoever wants the old Home gets it back and keeps it.

let fixture: Fixture, mobius: Launched | undefined, userData: string;
test.beforeEach(async () => { fixture = await startFixture(); userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-opens-')); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await fixture.close(); removeTestData(userData); });
const shell = () => mobius!.shell;
const desk = () => shell().getByRole('region', { name: 'The Desk' });
/** The Desk, or an app with the way back to it. */
const onDesk = () => desk().or(shell().getByRole('button', { name: 'Back to Desk' }));
const chosen = () => (JSON.parse(fs.readFileSync(path.join(userData, 'preferences.json'), 'utf8')) as { desk?: string }).desk ?? '';
const start = async (newPerson = false) => { mobius = await launch('about:blank', { userData, desk: true, openMobius: false, newPerson }); await resizeWindow(mobius.app, 1440, 900); };
const again = async () => { await mobius!.close({ keepUserData: true }); mobius = undefined; await start(); };
const run = async (name: string) => {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
  await shell().getByRole('option', { name: new RegExp(`^${name}`) }).first().click();
};

test('Mobius opens to the Desk; the old Home comes back from Ctrl+K or Settings, and the choice stays after a restart', async () => {
  await start();
  // A window with setup behind it and nothing kept starts in the Browser; whoever is new comes to the Desk from setup (below).
  await expect(shell().getByRole('button', { name: 'Back to Desk' })).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Alt+Home');
  await expect(desk()).toBeVisible();
  expect(chosen()).toBe('');
  await run('Go back to the old Home');
  await expect(desk()).toHaveCount(0);
  await expect.poll(chosen).toBe('off');
  await again();
  await expect(shell().locator('.app[data-app]').first()).toBeVisible({ timeout: 15_000 });
  await expect(onDesk()).toHaveCount(0);
  // And in Settings, for someone who looks there.
  await openSettings(shell());
  await findSetting(shell(), 'The Desk');
  const row = shell().getByRole('switch', { name: 'The Desk' });
  await expect(row).not.toBeChecked();
  await row.click();
  await expect.poll(chosen).toBe('on');
  await again();
  await expect(onDesk().first()).toBeVisible({ timeout: 15_000 });
});

test('someone new comes from setup to the Desk', async () => {
  await start(true);
  const setup = shell().getByRole('dialog'), press = (name: string) => setup.getByRole('button', { name }).click();
  for (const name of ['Get started', 'Continue', 'Continue', 'Not now', 'Continue', 'Start using Mobius']) await press(name);
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  await expect(desk().getByRole('button', { name: 'All apps' })).toBeVisible();
});
