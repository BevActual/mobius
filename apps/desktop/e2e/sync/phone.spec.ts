import { readFileSync, existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { chromium, devices, expect, test, type Browser, type Page } from '@playwright/test';
import { launch, startFixture, type Fixture, type Launched } from '../harness';
import { says, startModel, type ModelFixture } from '../model-fixture';

/**
 * A phone, the whole way (docs/design/phone.md): the built page in a phone-sized browser, through a relay, to the real
 * host and window. It needs a relay on this computer (`MOBIUS_PHONE_RELAY=http://127.0.0.1:…`) and the page built
 * (`npm run link` and `npm run build` in apps/phone), so it is skipped where those aren't there.
 */
const RELAY = process.env.MOBIUS_PHONE_RELAY ?? '', PAGE = path.resolve(import.meta.dirname, '../../../phone/dist');
test.skip(!RELAY.startsWith('http://127.0.0.1') || !existsSync(path.join(PAGE, 'link/mobius_phone_page_bg.wasm')), 'needs a relay and the built page');

let fixture: Fixture, model: ModelFixture, mobius: Launched, site: Server, browser: Browser, phone: Page, origin: string;
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/json' };
const letter = 'Hi Priya,\n\nDock 2 from 8:30.\n\nAna';

test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([says(['It comes ', 'on Wednesday.'])]);
  site = createServer((q, r) => {
    const file = path.join(PAGE, path.normalize(q.url === '/' ? '/index.html' : new URL(q.url!, 'http://x').pathname));
    if (!file.startsWith(PAGE) || !existsSync(file)) { r.writeHead(404).end(); return; }
    r.setHeader('content-type', TYPES[path.extname(file)] ?? 'text/plain').end(readFileSync(file));
  });
  await new Promise<void>((done) => { site.listen(0, '127.0.0.1', done); });
  origin = `http://127.0.0.1:${(site.address() as { port: number }).port}/`;
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_PHONE_RELAY: RELAY } });
  browser = await chromium.launch({ args: ['--no-sandbox'], ...(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}) });
  const { defaultBrowserType: _, ...pixel } = devices['Pixel 7']!;
  phone = await (await browser.newContext(pixel)).newPage();
});
test.afterEach(async () => { await browser?.close(); await mobius?.close(); site.close(); await model.close(); await fixture.close(); });

test('a phone connects with the code, keeps what is ready, asks, sends a photo, and is out once removed', async () => {
  const { shell } = mobius;
  await shell.evaluate((body) => {
    window.localStorage.setItem('mobius.foresight', JSON.stringify({
      ready: [{ until: Date.now() + 1e9, ref: {}, source: '', at: Date.now(), about: 'p', aboutLabel: 'Priya', id: 'f1', key: '1', kind: 'question', title: 'Reply to Priya', why: 'She asked about the dock', from: 'From Priya’s email', written: body, work: { type: 'mail', to: '', cc: '', subject: 'Dock', replyTo: null, body } }],
      waiting: [], made: { day: '', count: 0 }, looked: [], leaves: [], discards: [], rewrites: [], last: null,
    }));
  }, letter);
  await shell.evaluate(() => window.mobius.preferences.set({ foresight: 'on' }));
  await shell.reload();
  await shell.waitForSelector('html[data-keys-ready]', { state: 'attached' });
  await shell.keyboard.press('Control+,');
  await shell.getByRole('button', { name: 'Sync and backup' }).first().click();
  await shell.getByRole('button', { name: 'Connect a phone…' }).click();
  await shell.evaluate(() => { Object.defineProperty(navigator.clipboard, 'writeText', { value: async (t: string) => { (window as unknown as { copied: string }).copied = t; } }); });
  await shell.getByRole('button', { name: 'Copy link' }).click({ timeout: 20_000 });
  const code = await shell.evaluate(() => (window as unknown as { copied: string }).copied);

  await phone.goto(origin + code.slice(code.indexOf('#')));
  await expect(phone.getByText('Waiting for you')).toBeVisible({ timeout: 20_000 });
  expect(phone.url()).toBe(origin);
  // The sheet closes by itself, and the phone is a row with Remove.
  await expect(shell.getByRole('dialog', { name: 'Connect a phone' })).toBeHidden();
  await expect(shell.getByRole('button', { name: 'Remove Pixel 7' })).toBeVisible();

  await phone.getByText('Reply to Priya').click();
  await phone.getByRole('textbox', { name: 'Reply to Priya' }).fill('Hi Priya,\n\nDock 3.\n\nAna');
  await phone.getByRole('button', { name: 'Keep' }).click();
  await expect(phone.getByText('Kept in Drafts')).toBeVisible();
  await expect(phone.getByText('Nothing is waiting for you.')).toBeVisible();
  expect(await shell.evaluate(async () => { const d = await window.mobius.mail!.drafts(); return Array.isArray(d) ? d.map((x) => x.body) : d; })).toEqual(['Hi Priya,\n\nDock 3.\n\nAna']);

  await phone.getByRole('textbox', { name: 'Ask Mobius' }).fill('When does it come?');
  await phone.getByRole('button', { name: 'Send' }).click();
  await expect(phone.getByText('It comes on Wednesday.')).toBeVisible({ timeout: 20_000 });
  await phone.getByRole('button', { name: 'Back' }).click();

  await phone.locator('input[type=file]').setInputFiles(path.resolve(import.meta.dirname, '../../../../site/assets/hero-light.png'));
  await phone.getByRole('button', { name: 'Just keep the photo' }).click({ timeout: 20_000 });
  await expect.poll(() => shell.evaluate(async () => { const l = await window.mobius.files!.list('Phone photos'); return 'entries' in l ? l.entries.map((e) => e.name) : l; }), { timeout: 20_000 }).toEqual([expect.stringMatching(/^Photo \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.jpg$/)]);

  // Opened again, it is still connected; the code works for nobody else.
  await phone.reload();
  await expect(phone.getByText('Nothing is waiting for you.')).toBeVisible({ timeout: 20_000 });
  const other = await browser.newContext(), stranger = await other.newPage();
  await stranger.goto(origin + code.slice(code.indexOf('#')));
  await expect(stranger.getByRole('alert')).toContainText('has been used', { timeout: 20_000 });
  await other.close();

  await shell.getByRole('button', { name: 'Remove Pixel 7' }).click();
  await shell.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(shell.getByRole('button', { name: 'Remove Pixel 7' })).toBeHidden();
  await phone.reload();
  await expect(phone.getByText('This phone was removed on your computer.')).toBeVisible({ timeout: 20_000 });
});
