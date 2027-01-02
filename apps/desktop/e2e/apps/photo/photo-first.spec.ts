import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { says, startModel, type ModelFixture } from '../../model-fixture';

/** Photo with nothing in it yet, as someone with one screenshot to get ready finds it. */
let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
const shell = () => mobius!.shell;
const photos = (...at: string[]) => path.join(userData, 'workspace', 'photos', ...at);
const inAlbum = (name: string) => { try { return fs.readdirSync(photos(name)).filter((f) => !f.startsWith('.') && !f.endsWith('.json')).sort(); } catch { return []; } };
const page = () => shell().getByRole('region', { name: 'Photo', exact: true });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `photo-first-${name}.png`) }); } };
/** Drops a picture drawn here, a light window with small words on it, on the page. */
const drop = (name: string) => page().evaluate(async (el, name) => {
  const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 700 }), g = c.getContext('2d')!;
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 1200, 700); g.fillStyle = '#26324a'; g.fillRect(0, 0, 1200, 64); g.font = '22px sans-serif';
  for (let i = 0; i < 12; i++) g.fillText(`Line ${i + 1}: what the talk says here`, 80, 130 + i * 44);
  const made = await new Promise<Blob>((done) => c.toBlob((b) => done(b!), 'image/png')), data = new DataTransfer();
  data.items.add(new File([made], name, { type: 'image/png' }));
  for (const type of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
}, name);

test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([says(['Done.'])]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-photo-first-'));
  fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ agentPrivateUrls: true, setupDone: true, approvalMode: 'manual', morningBrief: false, foresight: 'off' }));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});
async function open(): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, desk: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Photo');
  await shell().getByRole('option', { name: /^Photo/ }).first().click();
  await expect(page()).toBeVisible();
}

test('the very first picture can be dropped, marked up from the card, and shared from one place as sharp as it came', async () => {
  await open();
  await shot('nothing-yet');
  await drop('Screenshot.png');
  await expect(shell().getByRole('img', { name: 'The photo with edits' })).toBeVisible();
  expect(inAlbum('Photos')).toEqual(['Screenshot.png']);
  await expect(page().getByRole('alert')).toHaveCount(0);
  // Share has what leaves Photo; a screenshot is exported as what it is.
  await shell().getByRole('button', { name: 'Share', exact: true }).click();
  const share = shell().getByRole('menu', { name: 'Share' });
  await expect(share.getByRole('menuitem')).toHaveCount(4);
  for (const name of ['Copy photo', 'Use in…', 'Email…']) await expect(share.getByRole('menuitem', { name })).toBeVisible();
  await expect(share.getByRole('menuitem', { name: 'Export…' })).toHaveAccessibleDescription('PNG, Full size');
  await shot('share');
  await share.getByRole('menuitem', { name: 'Export…' }).click();
  const box = shell().getByRole('dialog', { name: 'Export this photo' });
  await expect(box.getByRole('combobox', { name: 'Format' })).toContainText('Same as the photo (PNG)');
  await expect(box.getByRole('slider', { name: 'Quality' })).toHaveCount(0);
  await box.getByRole('button', { name: 'Export', exact: true }).click();
  await expect.poll(() => inAlbum('Photos')).toEqual(['Screenshot edited.png', 'Screenshot.png']);
  // A right-click on the photo has its menu, in Crop and Retouch too, where the crop box and the spots stay as they are.
  for (const way of ['Adjust', 'Crop', 'Retouch']) {
    await shell().getByRole('radiogroup', { name: 'Edit' }).getByRole('radio', { name: way }).click();
    const at = (await shell().locator('.photo-frame').boundingBox())!;
    await shell().mouse.click(at.x + at.width / 2, at.y + at.height / 2, { button: 'right' });
    await expect(shell().getByRole('menuitem', { name: 'Use in…' })).toBeVisible();
    if (way === 'Crop') await shot('menu-in-crop');
    await shell().keyboard.press('Escape');
    await expect(shell().getByRole('menuitem', { name: 'Use in…' })).toHaveCount(0);
  }
  await shell().getByRole('radiogroup', { name: 'Edit' }).getByRole('radio', { name: 'Adjust' }).click();
  await shell().getByRole('button', { name: 'More', exact: true }).click();
  await shot('draw-on-it');
  await shell().getByRole('menuitem', { name: 'Draw on it in Paint' }).click();
  await expect(shell().getByText('Save back to Photo').or(shell().getByRole('region', { name: /Paint|Picture/ })).first()).toBeVisible();
});

test('the first picture can be chosen from the page too', async () => {
  await open();
  await shell().locator('.photo-page input[type="file"]').setInputFiles({ name: 'Ridge.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(path.resolve('src', 'examples', 'above-the-clouds.jpg')) });
  await expect.poll(() => inAlbum('Photos')).toEqual(['Ridge.jpg']);
  await expect(shell().getByRole('img', { name: 'The photo with edits' })).toBeVisible();
});

test('a picture dropped in All Photos goes into the album Photos, and a reason it was not added reads as a sentence and goes away', async () => {
  fs.mkdirSync(photos('Lisbon'), { recursive: true });
  fs.copyFileSync(path.resolve('src', 'examples', 'above-the-clouds.jpg'), photos('Lisbon', 'Ridge.jpg'));
  await open();
  const albums = shell().getByRole('button', { name: /^All Photos/ });
  await shell().getByRole('button', { name: 'Back to Lisbon' }).click();
  await albums.click();
  await expect(shell().getByRole('list', { name: 'Photos in All Photos' })).toBeVisible();
  await expect(shell().getByRole('button', { name: 'Add photos', exact: true })).toBeVisible();
  await drop('Screenshot.png');
  await expect.poll(() => inAlbum('Photos')).toEqual(['Screenshot.png']);
  await expect(shell().getByRole('img', { name: 'The photo with edits' })).toBeVisible();
  // The album is taken away underneath: the reason shows as words, until another album is opened.
  await shell().getByRole('button', { name: 'Back to All Photos' }).click();
  await shell().getByRole('button', { name: /^Lisbon/ }).first().click();
  await expect(shell().getByRole('list', { name: 'Photos in Lisbon' })).toBeVisible();
  fs.renameSync(photos('Lisbon'), path.join(userData, 'Lisbon'));
  await drop('Late.png');
  await expect(shell().getByRole('alert').filter({ hasText: 'That album is not there' })).toBeVisible();
  await albums.click();
  await expect(shell().getByText('That album is not there')).toHaveCount(0);
});
