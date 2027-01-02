import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { deskFrom, findSetting, launch, openSettings, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../harness';
import { startModel, type ModelFixture } from '../model-fixture';

/** Documents and photos found by what they mean (docs/design/small-helpers.md): offered where it would help, turned on there, and turned off in Settings. */
let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
const SHOTS = process.env.MOBIUS_SCREENS;
const shot = async (page: Page, name: string) => { if (SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); } };

/** A PNG of one color. */
function png([r, g, b]: [number, number, number], side = 48): Buffer {
  const crcOf = (buf: Buffer) => { let c = ~0; for (const x of buf) { c ^= x; for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const part = (name: string, data: Buffer) => { const body = Buffer.concat([Buffer.from(name), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crcOf(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(side, 0); head.writeUInt32BE(side, 4); head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: side }, () => Buffer.from([r, g, b])))]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part('IHDR', head), part('IDAT', deflateSync(Buffer.concat(Array.from({ length: side }, () => row)))), part('IEND', Buffer.alloc(0))]);
}

test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-finds-'));
  deskFrom(userData);
  const write = (rel: string, data: string | Buffer) => { const at = path.join(userData, 'workspace', rel); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, data); };
  write('docs/Home/Lease.md', '# Lease\n\nThe rent is due on the first.\n\nThe tenant may keep one cat or one small dog.\n\nThe owner looks after the boiler.\n');
  write('notes/Notes/Garden.md', '# Garden\n\nPlant the tulips before the frost.\n');
  write('photos/Coast/IMG_2041.png', png([220, 60, 40]));
  write('photos/Coast/IMG_2042.png', png([30, 60, 210]));
  const models = path.resolve('../../crates/mobius-meaning/tests');
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_HELPERS_WORDS: path.join(models, 'pretend-words'), MOBIUS_HELPERS_PHOTOS: path.join(models, 'pretend-photos') } });
  await resizeWindow(mobius.app, 1440, 900);
});
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await model.close(); await fixture.close(); removeTestData(userData); });

test('a document is found by what it means and a photo by what is in it, once each is turned on', async () => {
  const shell = mobius!.shell;
  const field = shell.getByRole('combobox', { name: 'Find apps, pages and commands' });
  const close = shell.getByRole('group', { name: 'Close in meaning' });
  const type = async (words: string) => { if (!(await field.isVisible())) await shell.keyboard.press('Control+k'); await field.fill(words); };
  const turnOn = { documents: /^Find documents and notes by meaning/, photos: /^Find photos by what is in them/ };

  // Offered where it would have helped, and never what Enter does.
  await type('can I have a pet');
  const offer = close.getByRole('option', { name: turnOn.documents });
  await expect(offer).toContainText('On this computer.');
  await expect(offer).toHaveAttribute('aria-selected', 'false');
  await expect(shell.getByRole('option', { name: turnOn.photos })).toHaveCount(0);
  await shot(shell, 'finds-1-offer');
  await offer.click();
  const lease = close.getByRole('option', { name: /^Lease/ });
  await expect(lease).toContainText('The tenant may keep one cat or one small dog.');
  await expect(offer).toHaveCount(0);
  await shell.mouse.move(2, 2);
  await shot(shell, 'finds-2-document');
  // What the words themselves found is not said again.
  await type('lease cat');
  await expect(shell.getByRole('option', { name: /^Lease/ })).toHaveCount(1);

  await type('photos of the sea');
  await shell.getByRole('option', { name: turnOn.photos }).click();
  const photos = shell.getByRole('group', { name: 'Photos' });
  await expect(photos.getByRole('option')).toHaveCount(1);
  await expect(photos.getByRole('option', { name: 'IMG_2042.png' }).locator('img')).toBeVisible();
  await shot(shell, 'finds-3-photo');
  await photos.getByRole('option').click();
  // Gone before it is asked for again: what is typed while it leaves is lost with it.
  await expect(field).toBeHidden();
  await expect(shell.locator('.stage').getByRole('button', { name: 'IMG_2042.png' })).toHaveAttribute('aria-current', 'true');

  await shell.mouse.move(2, 2);
  // The arrows reach it, and Enter opens it.
  await type('can I have a pet');
  await expect(lease).toHaveAttribute('aria-selected', 'false');
  await field.press('ArrowDown');
  await expect(lease).toHaveAttribute('aria-selected', 'true');
  await field.press('Enter');
  await expect(shell.locator('.stage')).toContainText('The tenant may keep one cat');

  // Settings says how much is read. Off, nothing is found by meaning, and it is not offered again.
  await openSettings(shell);
  await findSetting(shell, 'Documents and notes by meaning');
  await expect(shell.locator('[data-setting="helpers.finding.find-meaning"]')).toContainText('2 files read.');
  await expect(shell.locator('[data-setting="helpers.finding.find-photos"]')).toContainText('2 photos read.');
  await shot(shell, 'finds-4-settings');
  await shell.getByRole('switch', { name: 'Documents and notes by meaning' }).click();
  await expect.poll(() => shell.evaluate(async () => { const got = await window.mobius.helpers!.find('can I have a pet'); return 'documents' in got ? got.documents.length : -1; })).toBe(0);
  await shell.keyboard.press('Escape');
  await type('can I have a pet');
  await shell.waitForTimeout(600);
  await expect(close).toHaveCount(0);
});
