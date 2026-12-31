import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { says, startModel, type ModelFixture } from '../../model-fixture';

/** Photo with the Desk on: no side bar, the ways to edit in a card beside the photo, the settings used most first. */
const CLOUDS = path.resolve('src', 'examples', 'above-the-clouds.jpg');
let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
const album = () => path.join(userData, 'workspace', 'photos', 'Austria');
const PHOTO = 'Above the clouds.jpg';
const saved = () => { try { return JSON.parse(fs.readFileSync(path.join(album(), `${PHOTO}.edits.json`), 'utf8')) as { flag?: string; adjustments: { id: string; name: string; exposure?: number; saturation?: number; area?: { kind: string; mask?: string } }[] }; } catch { return { adjustments: [] }; } };
const shell = () => mobius!.shell;
const card = (): Locator => shell().getByRole('complementary', { name: 'Inspector' });
const bar = (): Locator => shell().getByRole('toolbar', { name: 'Tools' });
const photo = (): Locator => shell().getByRole('img', { name: 'The photo with edits' });
const part = (name: string) => card().getByRole('group', { name: 'Part of the photo' }).getByRole('button', { name, exact: true });
const slider = (name: string) => card().getByRole('slider', { name, exact: true });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `photo-card-${name}.png`) }); } };

test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([says(['I warmed it a little.'])]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-photo-card-'));
  fs.mkdirSync(album(), { recursive: true });
  for (const name of [PHOTO, 'Evening.jpg', 'Ridge.jpg', 'Valley.jpg']) fs.copyFileSync(CLOUDS, path.join(album(), name));
  fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ agentPrivateUrls: true, setupDone: true, approvalMode: 'manual', morningBrief: false, foresight: 'off' }));
  mobius = await launch(fixture.origin + '/', { userData, desk: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Photo');
  await shell().getByRole('option', { name: /^Photo/ }).first().click();
  await shell().getByRole('list', { name: 'Austria, one after another' }).getByRole('button', { name: PHOTO }).click();
  await expect(photo()).toBeVisible();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});

test('the card has the settings used most, Improve sets them, and every setting is one press away', async () => {
  await expect(card()).toBeVisible();
  await expect(part('Sky')).toBeVisible({ timeout: 30_000 });
  await shot('open');
  // Looking at the photo and its parts changes nothing in it.
  expect(saved().adjustments).toHaveLength(0);
  await expect(card().getByRole('slider')).toHaveCount(6);
  await card().getByRole('button', { name: 'Improve' }).click();
  await expect(card().getByRole('button', { name: 'Improved' })).toHaveAttribute('aria-pressed', 'true');
  await expect(slider('Color')).toHaveValue('8');
  await slider('Brightness').fill('24');
  await expect.poll(() => saved().adjustments).toMatchObject([{ id: 'auto', exposure: 24, saturation: 8 }]);
  await shot('improved');
  await card().getByRole('button', { name: 'All settings' }).click();
  await expect(card().getByRole('listbox', { name: /layers/i })).toBeVisible();
  await expect(slider('Exposure')).toHaveValue('24');
  await shot('all-settings');
  // A picture laid over the photo keeps the parts beside its own settings, so the way back to the photo is there.
  await card().getByRole('button', { name: 'Place a picture' }).click();
  await shell().getByRole('menuitem', { name: 'Ridge.jpg' }).click();
  await card().getByRole('button', { name: 'Fewer settings' }).click();
  await expect(slider('Opacity')).toBeVisible();
  await card().getByRole('button', { name: 'Delete picture' }).click();
  await part('All').click();
  await expect(card().getByRole('slider')).toHaveCount(6);
  await card().getByRole('button', { name: 'Improved' }).click();
  await expect.poll(() => saved().adjustments.length).toBe(0);
});

test('a part found in the photo has its own light and color, kept once something in it is changed', async () => {
  await part('Sky').click({ timeout: 30_000 });
  await expect(part('Sky')).toHaveAttribute('aria-pressed', 'true');
  await expect(slider('Color')).toHaveValue('0');
  expect(saved().adjustments).toHaveLength(0);
  const top = () => photo().evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(Math.floor(c.width / 4), 12, 1, 1).data[2]!);
  const was = await top();
  await slider('Brightness').fill('-60');
  await expect.poll(() => saved().adjustments).toMatchObject([{ name: 'Sky', exposure: -60, area: { kind: 'sky' } }]);
  await expect.poll(top).toBeLessThan(was - 30);
  await shot('sky');
  // The whole photo is set beside it, not over it.
  await part('All').click();
  await expect(slider('Brightness')).toHaveValue('0');
  await slider('Contrast').fill('10');
  await expect.poll(() => saved().adjustments.map((a) => a.name)).toEqual(['Sky', 'Basic']);
  // Made by hand: a painted part has its brush under the settings.
  await card().getByRole('button', { name: 'Add a part' }).click();
  await shell().getByRole('menuitem', { name: 'Where you paint' }).click();
  await expect(part('Painted part')).toHaveAttribute('aria-pressed', 'true');
  await expect(card().getByRole('group', { name: 'Brush' })).toBeVisible();
  await shot('painted');
  await card().getByRole('button', { name: 'Remove this part' }).click();
  await expect(part('Painted part')).toHaveCount(0);
  await part('Sky').click();
  await expect(slider('Brightness')).toHaveValue('-60');
});

test('the ways to edit are in the card, come back to the bar when it is put away, and nothing Photo does is lost', async () => {
  const way = (name: string) => shell().getByRole('radiogroup', { name: 'Edit' }).getByRole('radio', { name, exact: true });
  await expect(bar().getByRole('radio')).toHaveCount(0);
  for (const [name, holds] of [['Filters', 'Vivid Warm'], ['Crop', 'Rotate left'], ['Retouch', 'Clear all']] as const) {
    await way(name).click();
    await expect(card().getByText(holds, { exact: true })).toBeVisible();
    await shot(name.toLowerCase());
  }
  await card().getByRole('button', { name: /^More/ }).click();
  await shell().getByRole('menuitemcheckbox', { name: /^Fill/ }).click();
  await expect(card().getByRole('textbox', { name: 'What goes there' })).toBeVisible();
  await runTool(shell(), 'Take a snapshot');
  await expect(card().getByRole('region', { name: 'Snapshots' }).last()).toBeVisible();
  await way('Adjust').click();
  await card().getByRole('button', { name: 'Hide the inspector' }).click();
  await expect(card()).toBeHidden();
  await expect(bar().getByRole('radio')).toHaveCount(5);
  await shot('put-away');
  // Put away, it stays away from one photo to the next.
  await photo().click();
  await shell().keyboard.press('ArrowRight');
  await expect(bar()).toContainText('2 of 4');
  await expect(card()).toBeHidden();
  await shell().keyboard.press('ArrowLeft');
  await way('Adjust').click();
  await expect(card()).toBeVisible();
  await bar().getByRole('button', { name: 'Pick' }).click();
  await expect.poll(() => saved().flag).toBe('pick');
  // Its stars and facts come over the photo's foot when it is pointed at.
  const facts = shell().locator('.photo-info');
  await shell().mouse.move(700, 4);
  await expect(facts).toHaveCSS('opacity', '0');
  await photo().hover();
  await expect(facts).toHaveCSS('opacity', '1');
  await shell().getByRole('group', { name: 'Stars and flag' }).getByRole('button', { name: '4 stars' }).click();
  await shot('pointed');
  await card().getByRole('button', { name: 'Keep open at the side' }).click();
  await shot('kept');
  await expect(slider('Brightness')).toBeVisible();
  await shell().getByRole('button', { name: 'Back to Austria' }).click();
  await expect(shell().getByRole('list', { name: 'Photos in Austria' })).toBeVisible();
});

test('words typed in the card go to Mobius with the photo', async () => {
  await card().getByRole('textbox', { name: 'Say what to change' }).fill('Make it a little warmer');
  await shell().keyboard.press('Enter');
  await expect(shell().getByText('I warmed it a little.')).toBeVisible({ timeout: 20_000 });
  expect(JSON.stringify(model.requests)).toContain('Above the clouds');
});

test('in light, dark and small windows the photo has the room, and a dark photo at full size has dark glass over it', async () => {
  const close = shell().getByRole('button', { name: /^(Hide|Close) Mobius/ }).first();
  if (await close.isVisible()) await close.click();
  await expect(part('Sky')).toBeVisible({ timeout: 30_000 });
  await photo().hover({ position: { x: 5, y: 5 } });
  await shell().mouse.move(420, 4);
  await shot('light');
  const clear = async () => { const p = (await photo().boundingBox())!, c = (await card().boundingBox())!; return p.x + p.width <= c.x || p.y + p.height <= c.y; };
  expect(await clear()).toBe(true);
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('dark');
  await shell().emulateMedia({ colorScheme: 'light' });
  await resizeWindow(mobius!.app, 1000, 760);
  await shot('1000');
  await expect.poll(clear).toBe(true);
  await resizeWindow(mobius!.app, 720, 760);
  await shot('720');
  await expect.poll(clear).toBe(true);
  await resizeWindow(mobius!.app, 1440, 900);
  await part('All').click();
  await slider('Brightness').fill('-100');
  await expect(shell().locator('[data-under="dark"]')).toHaveCount(0);
  await photo().dblclick();
  await expect(shell().locator('.photo-view[data-under="dark"]')).toHaveCount(1);
  await shot('full-size');
  await photo().dblclick();
  await expect(shell().locator('[data-under="dark"]')).toHaveCount(0);
});

test('the albums stand at the left of an album and fold away, and an open photo has the whole width', async () => {
  const albums = shell().getByRole('button', { name: /^Austria \d/ });
  await expect(shell().getByRole('button', { name: /the list$/ })).toBeHidden();
  await shell().keyboard.press('Escape');
  await expect(photo()).toBeHidden();
  await expect(albums).toBeVisible();
  await shot('album');
  await shell().getByRole('button', { name: 'Hide the list' }).click();
  await expect(albums).toBeHidden();
  await shell().keyboard.press('Alt+l');
  await expect(albums).toBeVisible();
});
