import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launch, startFixture, type Fixture, type Launched } from '../harness';
import { says, startModel, type ModelFixture } from '../model-fixture';
import { canPhone, phoneCode, RELAY, startPhone, type PhoneFixture } from '../phone-fixture';

/**
 * A phone, the whole way (docs/design/phone.md): the built page in a phone-sized browser, through a relay, to the real
 * host and window. It needs a relay on this computer (`MOBIUS_PHONE_RELAY=http://127.0.0.1:…`) and the page built
 * (`npm run link` and `npm run build` in apps/phone), so it is skipped where those aren't there.
 */
test.skip(!canPhone, 'needs a relay and the built page');

let fixture: Fixture, model: ModelFixture, mobius: Launched, page: PhoneFixture;
const letter = 'Hi Priya,\n\nDock 2 from 8:30.\n\nAna';

test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([says(['It comes ', 'on Wednesday.'])]);
  page = await startPhone();
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_PHONE_RELAY: RELAY } });
});
test.afterEach(async () => { await page?.close(); await mobius?.close(); await model.close(); await fixture.close(); });

test('a phone connects with the code, keeps what is ready, asks, sends a photo, and is out once removed', async () => {
  const { shell } = mobius, { phone, origin, browser } = page;
  await shell.evaluate((body) => {
    window.localStorage.setItem('mobius.foresight', JSON.stringify({
      ready: [{ until: Date.now() + 1e9, ref: {}, source: '', at: Date.now(), about: 'p', aboutLabel: 'Priya', id: 'f1', key: '1', kind: 'question', title: 'Reply to Priya', why: 'She asked about the dock', from: 'From Priya’s email', written: body, work: { type: 'mail', to: '', cc: '', subject: 'Dock', replyTo: null, body } }],
      waiting: [], made: { day: '', count: 0 }, looked: [], leaves: [], discards: [], rewrites: [], last: null,
    }));
  }, letter);
  await shell.evaluate(() => window.mobius.preferences.set({ foresight: 'on' }));
  await shell.reload();
  await shell.waitForSelector('html[data-keys-ready]', { state: 'attached' });
  const code = await phoneCode(shell);

  await phone.goto(origin + code);
  await expect(phone.getByText('Needs you')).toBeVisible({ timeout: 20_000 });
  expect(phone.url()).toBe(origin);
  // The sheet closes by itself, and the phone is a row with Remove.
  await expect(shell.getByRole('dialog', { name: 'Connect a phone' })).toBeHidden();
  await expect(shell.getByRole('button', { name: 'Remove Pixel 7' })).toBeVisible();

  await phone.getByRole('button', { name: 'Read: Reply to Priya' }).click();
  await phone.getByRole('textbox', { name: 'Reply to Priya' }).fill('Hi Priya,\n\nDock 3.\n\nAna');
  await phone.getByRole('button', { name: 'Keep' }).click();
  await expect(phone.getByText('Kept in Drafts')).toBeVisible();
  await expect(phone.getByText('Nothing is waiting for you.')).toBeVisible();
  expect(await shell.evaluate(async () => { const d = await window.mobius.mail!.drafts(); return Array.isArray(d) ? d.map((x) => x.body) : d; })).toEqual(['Hi Priya,\n\nDock 3.\n\nAna']);

  await phone.getByRole('textbox', { name: 'Find, open or ask' }).fill('When does it come?');
  await phone.getByRole('button', { name: 'Send' }).click();
  await expect(phone.getByText('It comes on Wednesday.')).toBeVisible({ timeout: 20_000 });
  await phone.getByRole('button', { name: 'Back to Desk' }).click();

  await phone.locator('input[type=file]').setInputFiles(path.resolve(import.meta.dirname, '../../../../site/assets/hero-light.png'));
  await phone.getByRole('button', { name: 'Just keep the photo' }).click({ timeout: 20_000 });
  await expect.poll(() => shell.evaluate(async () => { const l = await window.mobius.files!.list('Phone photos'); return 'entries' in l ? l.entries.map((e) => e.name) : l; }), { timeout: 20_000 }).toEqual([expect.stringMatching(/^Photo \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.jpg$/)]);

  // Opened again, it is still connected; the code works for nobody else.
  await phone.reload();
  await expect(phone.getByText('Nothing is waiting for you.')).toBeVisible({ timeout: 20_000 });
  const other = await browser.newContext(), stranger = await other.newPage();
  await stranger.goto(origin + code);
  await expect(stranger.getByRole('alert')).toContainText('has been used', { timeout: 20_000 });
  await other.close();

  await shell.getByRole('button', { name: 'Remove Pixel 7' }).click();
  await shell.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(shell.getByRole('button', { name: 'Remove Pixel 7' })).toBeHidden();
  await phone.reload();
  await expect(phone.getByText('This phone was removed on your computer.')).toBeVisible({ timeout: 20_000 });
});
