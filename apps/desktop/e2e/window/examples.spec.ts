import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { startModel, type ModelFixture } from '../model-fixture';

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-examples-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});
const shell = () => mobius!.shell;
const workspace = (...p: string[]) => path.join(userData, 'workspace', ...p);

async function start(app: string): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
  await shell().keyboard.press('Enter');
}
const example = (name: string) => shell().getByRole('group', { name: 'Or open an example' }).getByRole('button', { name });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `example-${name}.png`) }); } };

test('3D with nothing in it opens a finished scene as a file of one’s own', async () => {
  await start('3D');
  await shot('scene-empty');
  await example('Rangefinder camera').click();
  await expect(shell().getByRole('region', { name: '3D: Rangefinder camera' })).toBeVisible({ timeout: 20_000 });
  await shell().getByRole('region', { name: '3D: Rangefinder camera' }).getByRole('button', { name: 'Objects' }).click();
  await expect(shell().getByText('Focus ring').first()).toBeVisible();
  expect(fs.existsSync(workspace('scene', 'Scenes', 'Rangefinder camera.json'))).toBe(true);
  await shell().waitForTimeout(process.env.MOBIUS_SCREENS ? 15_000 : 0);
  await shot('scene');
});

test('CAD opens a planetary gearbox', async () => {
  await start('CAD');
  await shot('cad-empty');
  await example('Planetary gearbox').click();
  await expect(shell().getByText('Planetary gearbox').first()).toBeVisible();
  await expect(shell().locator('.cad-empty-view')).toHaveCount(0, { timeout: 15_000 });
  await expect(shell().getByLabel('Size', { exact: true })).toBeVisible({ timeout: 40_000 });
  await shot('cad');
});

test('Music opens a song for an orchestra, and Space plays it', async () => {
  await start('Music');
  await shot('music-empty');
  await shell().getByRole('button', { name: /^Film score/ }).click();
  await expect(shell().getByRole('region', { name: 'Music' })).toContainText('Violins', { timeout: 15_000 });
  await shot('music');
  await expect(shell().getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect.poll(() => shell().evaluate(() => document.activeElement?.className)).toBe('studio-page');
  await shell().keyboard.press('Space');
  await expect(shell().getByRole('button', { name: 'Pause' })).toBeVisible();
});

test('Rooms offers a finished house before the smaller homes', async () => {
  await start('Rooms');
  const starts = shell().getByRole('group', { name: 'Or start from' }).getByRole('button');
  await expect(starts).toHaveText(['House above the bay', 'Studio apartment', 'One-bedroom apartment', 'Garden office']);
  await shot('rooms-empty');
  await starts.first().click();
  await expect(shell().getByRole('region', { name: 'Home: House above the bay' }).getByRole('application', { name: 'Plan' })).toContainText('Living and kitchen', { timeout: 15_000 });
});

test('Photo opens a photograph with what was done to it, each step to be changed', async () => {
  await start('Photo');
  await shot('photo-empty');
  await example('Above the clouds').click();
  await expect(shell().getByText('Morning sun').first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => (fs.existsSync(workspace('photos', 'Photos')) ? fs.readdirSync(workspace('photos', 'Photos')).sort() : [])).toEqual(['Above the clouds.jpg', 'Above the clouds.jpg.edits.json']);
  await shot('photo');
});
