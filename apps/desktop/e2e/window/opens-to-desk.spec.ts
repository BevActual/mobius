import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../harness';

// Mobius opens to the Desk with no choice made (docs/design/desk.md), also for someone who had gone back to the old Home before it was taken out.

let fixture: Fixture, mobius: Launched | undefined, userData: string;
test.beforeEach(async () => { fixture = await startFixture(); userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-opens-')); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await fixture.close(); removeTestData(userData); });
const shell = () => mobius!.shell;
const desk = () => shell().getByRole('region', { name: 'The Desk' });
const start = async (newPerson = false) => { mobius = await launch('about:blank', { userData, desk: true, openMobius: false, newPerson }); await resizeWindow(mobius.app, 1440, 900); };

test('Mobius opens to the Desk, also with the old Home chosen before it was taken out, and nothing offers it', async () => {
  // What a version before this one left: the choice on the disk, and the page's own copy of it.
  fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ agentPrivateUrls: true, setupDone: true, desk: 'off' }));
  await start();
  await shell().evaluate(() => localStorage.setItem('mobius.desk', '0'));
  await shell().reload();
  // A window with setup behind it and nothing kept starts in the Browser; whoever is new comes to the Desk from setup (below).
  await expect(shell().getByRole('button', { name: 'Back to Desk' })).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Alt+Home');
  await expect(desk()).toBeVisible();
  await desk().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('old Home');
  await expect(shell().getByRole('option', { name: /old Home/ }).and(shell().getByRole('option', { name: /^(Go back|Back) to/ }))).toHaveCount(0);
});

test('the first start after an update opens to the Desk, not the app that was in front; later starts carry on where it was', async () => {
  await start();
  await shell().evaluate(() => { localStorage.setItem('mobius.split.panes', '["passwords",null]'); localStorage.removeItem('mobius.desk.met'); });
  await shell().reload();
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  await shell().evaluate(() => localStorage.setItem('mobius.split.panes', '["passwords",null]'));
  await shell().reload();
  await expect(shell().getByRole('button', { name: 'Back to Desk' })).toBeVisible({ timeout: 15_000 });
  await expect(desk()).toHaveCount(0);
});

test('someone new comes from setup to the Desk', async () => {
  await start(true);
  const setup = shell().getByRole('dialog'), press = (name: string) => setup.getByRole('button', { name }).click();
  for (const name of ['Get started', 'Continue', 'Continue', 'Not now', 'Continue', 'Start using Mobius']) await press(name);
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  await expect(desk().getByRole('button', { name: 'All apps' })).toBeVisible();
});
