import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';
import { BARS, ROUGH } from '../../video-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
const project = () => path.join(userData, 'workspace', 'video', 'Offsite recap');
const shell = () => mobius!.shell;
const timeline = () => shell().getByRole('listbox', { name: 'Timeline' });
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-video-stop-'));
  fs.mkdirSync(project(), { recursive: true });
  for (const clip of ['terrace.webm', 'sunset.webm']) fs.writeFileSync(path.join(project(), clip), BARS);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

test('a film left part way says where on the Desk, shows that moment, and opens there', async () => {
  fs.writeFileSync(path.join(project(), 'cut.json'), JSON.stringify(ROUGH));
  deskFrom(userData);
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Video');
  await shell().getByRole('option', { name: 'Video', exact: true }).first().click();
  await expect(timeline()).toBeVisible();
  await timeline().getByRole('option', { name: /^Shot 2: terrace/ }).click();
  await expect.poll(() => shell().evaluate(() => localStorage.getItem('mobius.stops') ?? '')).toContain('0:02');
  await shell().keyboard.press('Alt+Home');
  const film = shell().getByRole('region', { name: 'Carry on' }).locator('.dk-thing').filter({ hasText: 'Offsite recap' });
  await expect(film.locator('.dk-stop')).toHaveText(/^0:02.* of 0:04/);
  await expect(film.locator('.files-recent-look')).toHaveAttribute('data-kind', 'video');
  // The clips' own address is the shell's.
  if (!process.env.MOBIUS_E2E_LOCAL) await expect(film.locator('img[src^="data:image"]')).toBeVisible({ timeout: 15_000 });
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'film-stop.png') });
  await shell().reload();
  await shell().keyboard.press('Alt+Home');
  await film.locator('.dk-card').click();
  await expect(timeline()).toBeVisible();
  // The player says its time as it plays or is moved: it stands on the second shot, so the film stays at 0:02.
  await shell().getByLabel('Viewer', { exact: true }).dispatchEvent('timeupdate');
  await shell().keyboard.press('Alt+Home');
  await expect(film.locator('.dk-stop')).toHaveText(/^0:02.* of 0:04/);
});
