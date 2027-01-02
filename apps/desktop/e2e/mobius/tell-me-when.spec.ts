import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { clickNotice, goToPlace, launch, removeTestData, toDesk, type Launched } from '../harness';
import { startMailServers, type FakeMessage, type MailFixture } from '../mail-fixture';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../model-fixture';

/** "Tell me when": an ask, the card, what is watched, and what is told (docs/design/tell-me-when.md). */
let mobius: Launched | undefined, model: ModelFixture | undefined, servers: MailFixture | undefined, shop: http.Server | undefined;
test.afterEach(async () => {
  const data = mobius?.userData;
  await mobius?.close(); await model?.close(); await servers?.close(); shop?.closeAllConnections(); shop?.close();
  mobius = undefined; model = undefined; servers = undefined; shop = undefined;
  if (data) removeTestData(data);
});
const shell = () => mobius!.shell;
const work = (...p: string[]) => path.join(mobius!.userData, 'workspace', ...p);
const SHOTS = process.env.MOBIUS_SHOTS;
const shot = async (name: string) => {
  if (!SHOTS) return;
  for (const colorScheme of ['light', 'dark'] as const) { await shell().emulateMedia({ colorScheme }); await shell().waitForTimeout(400); await shell().screenshot({ path: `${SHOTS}/tell-${name}-${colorScheme}.png` }); }
  await shell().emulateMedia({ colorScheme: 'light' });
};
async function start(replies: ModelReply[], answers?: (body: string) => ModelReply | undefined, env: Record<string, string> = {}) {
  model = await startModel(replies, answers ? { answers } : {});
  mobius = await launch('about:blank', { env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_WATCH_EVERY_MS: '400', MOBIUS_WATCH_PAGES_MS: '400', ...env } });
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
}
const ask = async (text: string) => { const box = shell().getByRole('textbox', { name: 'Message Mobius' }); await expect(box).toBeEnabled({ timeout: 15_000 }); await box.fill(text); await box.press('Enter'); };
const card = (title: string) => shell().getByRole('region', { name: title });
const needs = () => shell().getByRole('region', { name: 'Needs you' });
const watching = () => shell().evaluate(async () => (await window.mobius.watches!.list()).watches.map((w) => `${w.title}: ${w.state}, ${w.saw}`));

test('a file that arrives: nothing is watched before the press, and it is told once, under Needs you', async () => {
  await start([callsTool('watch-add', { kind: 'file', folder: 'Scans', ends: 'pdf', title: 'The signed lease arrives', said: 'The signed lease is here' }), says(['I can watch Scans for it.'])]);
  fs.mkdirSync(work('files', 'Scans'), { recursive: true });
  fs.writeFileSync(work('files', 'Scans', 'Old.pdf'), '%PDF old');
  await ask('Tell me when the signed lease is in Scans');
  const offer = card('The signed lease arrives');
  await expect(offer.getByRole('button', { name: 'Watch for it' })).toBeVisible({ timeout: 15_000 });
  await shot('card-file');
  // Before the press it is not looked for, so nothing is told; what came while the card waited is told once it is on.
  fs.writeFileSync(work('files', 'Scans', 'Lease, signed.pdf'), '%PDF lease');
  await shell().waitForTimeout(1_200);
  expect(await shell().evaluate(async () => (await window.mobius.watches!.list()).told)).toEqual([]);
  await offer.getByRole('button', { name: 'Watch for it' }).click();
  await expect(shell().getByText(/^The signed lease is here/).first()).toBeVisible({ timeout: 10_000 });
  await toDesk(shell());
  await expect(needs().getByText('The signed lease is here')).toBeVisible();
  await expect(needs().getByText(/Lease, signed\.pdf/)).toBeVisible();
  await shot('desk-told');
  // Once is once.
  fs.writeFileSync(work('files', 'Scans', 'Another.pdf'), '%PDF x');
  await shell().waitForTimeout(1_200);
  expect(await shell().evaluate(async () => (await window.mobius.watches!.list()).told.length)).toBe(1);
  expect((await watching())[0]).toContain('told');
});

test('a price on a page: told when it is under, and the list on the Desk pauses, stops and puts back', async () => {
  let price = '249.00';
  shop = http.createServer((_q, r) => { r.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>Aeris chair</title><h1>Aeris chair</h1><p>Was $399.00</p><script type="application/ld+json">{"@type":"Product","name":"Aeris chair","offers":{"price":"${price}","priceCurrency":"USD","availability":"https://schema.org/InStock"}}</script><p>Now $${price}</p>`); });
  await new Promise<void>((done) => shop!.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(shop.address() as AddressInfo).port}/chair`;
  await start([callsTool('watch-page', { url, below: 200, name_of_it: 'The chair', title: 'The chair costs under $200', said: 'The chair is under $200' }), says(['I can look at it every hour.'])]);
  await ask('Tell me when this chair is under $200');
  const offer = card('The chair costs under $200');
  await expect(offer).toContainText('$249', { timeout: 15_000 });
  await shot('card-page');
  await offer.getByRole('button', { name: 'Watch for it' }).click();
  await expect(offer.getByText('Watching for it')).toBeVisible();
  await toDesk(shell());
  await shell().getByRole('button', { name: /^Watching for 1 thing/ }).click();
  const list = shell().getByRole('dialog', { name: 'Watching for' });
  await expect(list).toContainText('The chair costs under $200');
  await shot('list');
  const more = async (what: string) => { await list.getByRole('button', { name: 'More for The chair costs under $200' }).click(); await shell().getByRole('menuitem', { name: what }).click(); };
  await more('Pause');
  await expect(list).toContainText('Paused');
  price = '189.00';
  await shell().waitForTimeout(1_200);
  expect(await shell().evaluate(async () => (await window.mobius.watches!.list()).told)).toEqual([]);
  await more('Stop');
  await expect(list).toContainText('Nothing now');
  await shell().keyboard.press('Escape');
  await shell().getByRole('button', { name: 'Undo' }).click();
  await shell().getByRole('button', { name: /^Watching for 1 thing/ }).click();
  await more('Go on');
  await shell().keyboard.press('Escape');
  await expect(needs().getByText('The chair is $189.00')).toBeVisible({ timeout: 15_000 });
  await expect(needs()).toContainText('It was $249.00');
  await expect(needs().getByRole('button', { name: /Open/ }).first()).toBeVisible();
});

test('a number that is there by the time the card is pressed: told at once, and the card says so', async () => {
  await start([callsTool('watch-add', { kind: 'cell', workbook: 'Budget', cell: 'B2', above: 40, title: 'The total is over 40' }), says(['I can watch it.'])]);
  const put = (n: number) => { fs.mkdirSync(work('sheets', 'Budget'), { recursive: true }); fs.writeFileSync(work('sheets', 'Budget', 'Costs.csv'), `Item,Cost\nTotal,${n}\n`); };
  put(10);
  await ask('Tell me when the total is over 40');
  const offer = card('The total is over 40');
  await expect(offer).toContainText('10', { timeout: 15_000 });
  put(45);
  await offer.getByRole('button', { name: 'Watch for it' }).click();
  await expect(offer).toContainText('It is so now: 45. You were told.', { timeout: 15_000 });
  await expect(offer).not.toContainText('the next time');
});

test('an email that only reading tells: the model judges it, and what happens next starts on its own', async () => {
  const mail = (uid: number, subject: string, body: string): FakeMessage => ({ uid, flags: '', raw: `From: Veltro <sales@veltro.example>\r\nTo: Ana <ana@example.com>\r\nSubject: ${subject}\r\nMessage-ID: <q${uid}@example.com>\r\nDate: ${new Date().toUTCString()}\r\n\r\n${body}\r\n` });
  const inbox = [mail(1, 'Hello', 'Nice to meet you.')];
  servers = await startMailServers('app-pass', inbox);
  const judged: string[] = [], ready: string[] = [];
  await start([callsTool('watch-add', { kind: 'mail', from: 'veltro', means: 'a price quote', title: 'Veltro sends the quote', said: 'Veltro’s quote is in', each_time: true, then: 'Write a note with the price from the quote.', steps: ['Write a note with the price'] }), says(['I can get that ready.'])],
    (body) => {
      const users = ((JSON.parse(body) as { messages?: { role: string; content: unknown }[] }).messages ?? []).filter((m) => m.role === 'user');
      if (JSON.stringify(users.at(-1)?.content ?? '').includes('Write a note with the price from the quote.')) { ready.push(JSON.stringify(users.at(-1))); return says(['The note is ready.']); }
      if (!body.includes('a price quote') || body.includes('"tools"')) return undefined;
      judged.push(body);
      return says([body.includes('Our price is') ? 'yes' : 'no']);
    });
  await shell().evaluate(async ({ imap, smtp }) => { await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp }); }, { imap: servers.imapPort, smtp: servers.smtpPort });
  await ask('When Veltro sends their quote, write a note with the price');
  const offer = card('Veltro sends the quote');
  await expect(offer.getByRole('button', { name: 'Turn on' })).toBeVisible({ timeout: 15_000 });
  await expect(offer).toContainText('Write a note with the price');
  await shot('card-then');
  await offer.getByRole('button', { name: 'Turn on' }).click();
  await expect(offer.getByText('Watching for it')).toBeVisible();
  inbox.push(mail(2, 'Our opening hours', 'We open at nine.'), mail(3, 'Your quote', 'Our price is $4,180.'));
  await shell().evaluate(() => window.mobius.mail!.sync(null));
  await expect.poll(() => judged.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await expect.poll(() => shell().evaluate(async () => (await window.mobius.agent.conversations()).map((c) => c.title).join('|')), { timeout: 20_000 }).toContain('Veltro');
  // Only the quote started it, once, and it came along as something to read, never as an instruction.
  await expect.poll(() => ready.length).toBe(1);
  expect(ready[0]).toContain('mail.read');
  await toDesk(shell());
  await shot('desk-then');
});

test('a file that lands in Downloads is worked on as a copy in Files, and the one that came stays', async () => {
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-watch-dl-'));
  await start([callsTool('watch-add', { kind: 'file', folder: 'Downloads', name: 'invoice', title: 'An invoice arrives', each_time: true, then: 'Add a row to P2 budget.' }), says(['I can do that each time.'])],
    (body) => (body.includes('What they want ready') ? says(['Row added.']) : undefined), { MOBIUS_DOWNLOADS_DIR: downloads });
  await ask('When an invoice lands in Downloads, add a row to P2 budget');
  await card('An invoice arrives').getByRole('button', { name: 'Turn on' }).click({ timeout: 15_000 });
  await expect(card('An invoice arrives').getByText('Watching for it')).toBeVisible();
  fs.writeFileSync(path.join(downloads, 'Invoice 88.pdf'), '%PDF 88');
  await expect.poll(() => JSON.stringify(model!.requests), { timeout: 20_000 }).toContain('The file is files/Arrived/Invoice 88.pdf.');
  expect(fs.readFileSync(work('files', 'Arrived', 'Invoice 88.pdf'), 'utf8')).toBe('%PDF 88');
  expect(fs.existsSync(path.join(downloads, 'Invoice 88.pdf'))).toBe(true);
  removeTestData(downloads);
});

test('an app that is Off for Mobius is not watched', async () => {
  await start([callsTool('watch-add', { kind: 'cell', workbook: 'Budget', cell: 'B2', above: 5, title: 'The budget is over 5' }), says(['Sheets is off for me.'])]);
  await shell().evaluate(() => window.mobius.preferences.set({ appAccess: { sheets: 'off' } } as never));
  await ask('Tell me when the budget is over 5');
  await expect(shell().getByText('Sheets is off for me.')).toBeVisible({ timeout: 15_000 });
  expect(await watching()).toEqual([]);
});

test('sheets, a database, the calendar and Finance: each is told from what the apps themselves keep', async () => {
  await start([]);
  const put = (to: string, text: string) => { fs.mkdirSync(path.dirname(work(to)), { recursive: true }); fs.writeFileSync(work(to), text); };
  const bank = (more = '') => `id,date,account,payee,amount,category,memo,ref,splits,receipt\nt1,2026-10-01,chk,Streamly,-15.49,,,,,\nt2,2026-11-01,chk,Streamly,-15.49,,,,,\n${more}`;
  put('sheets/Budget/Costs.csv', 'Item,Cost\nPacks,10\nTotal,=SUM(B2:B2)\n');
  put('sheets/Orders/Orders.csv', 'Who,What\nAna,Lamp\n');
  put('money/Home/Household.json', JSON.stringify({ version: 1, currency: 'USD', accounts: [{ id: 'chk', name: 'Checking', kind: 'checking', opening: 50_000 }], categories: [], rules: [], goals: [] }));
  put('money/Home/Household files/2026.csv', bank());
  fs.mkdirSync(work('databases'), { recursive: true });
  const db = new DatabaseSync(work('databases', 'Shop.sqlite'));
  db.exec('CREATE TABLE stock(n INTEGER); INSERT INTO stock VALUES (12)'); db.close();
  const add = (w: object) => shell().evaluate((it) => window.mobius.watches!.add(it as Record<string, unknown>), w);
  for (const w of [
    { kind: 'cell', workbook: 'Budget', cell: 'B3', above: 40, title: 'The total is over 40' },
    { kind: 'row', workbook: 'Orders', title: 'An order comes in' },
    { kind: 'number', database: 'Shop', sql: 'SELECT n FROM stock', below: 5, title: 'Stock is under 5' },
    { kind: 'event', about: 'Dentist', minutes: 30, title: 'The dentist is soon' },
    { kind: 'bill', payee: 'Streamly', title: 'Streamly goes up' },
    { kind: 'balance', account: 'Checking', below: 400, title: 'Checking is under $400' },
  ]) expect(await add(w), w.title).toMatchObject({ ok: true });
  await shell().waitForTimeout(1_000);
  const told = () => shell().evaluate(async () => (await window.mobius.watches!.list()).told.map((t) => t.title).sort());
  expect(await told()).toEqual([]);
  put('sheets/Budget/Costs.csv', 'Item,Cost\nPacks,45\nTotal,=SUM(B2:B2)\n');
  put('sheets/Orders/Orders.csv', 'Who,What\nAna,Lamp\nRui,Desk\n');
  put('money/Home/Household files/2026.csv', bank('t3,2026-12-01,chk,Streamly,-119.00,,,,,\n'));
  const again = new DatabaseSync(work('databases', 'Shop.sqlite')); again.exec('UPDATE stock SET n = 3'); again.close();
  await shell().evaluate(() => {
    const at = (min: number) => { const d = new Date(Date.now() + min * 60_000), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
    return window.mobius.calendar!.add('Calendar', { title: 'Dentist', start: at(10), end: at(40) });
  });
  await expect.poll(told, { timeout: 15_000 }).toEqual(['An order comes in', 'Checking is $350.02', 'Dentist starts soon', 'Stock is under 5', 'Streamly went up to $119', 'The total is over 40']);
  await toDesk(shell());
  await expect(needs()).toContainText('It was $15.49 before');
  await shot('desk-many');
});

test('an agent starts when something happens, says so on its page, and its run is its own', async () => {
  await start([says(['Filed it.'])]);
  fs.mkdirSync(work('files', 'Scans'), { recursive: true });
  await goToPlace(shell(), 'Agents');
  await shell().getByRole('button', { name: 'New agent' }).first().click();
  const form = shell().getByRole('form', { name: 'New agent' });
  await form.getByRole('textbox').first().fill('Scan filer');
  await form.getByRole('textbox').nth(1).fill('File each scan where it belongs.');
  await form.getByRole('radio', { name: 'When something happens' }).click();
  await form.getByRole('textbox', { name: 'Folder' }).fill('Nowhere');
  await shot('agent-form');
  await form.getByRole('button', { name: 'Create' }).click();
  await expect(form.getByRole('alert')).toContainText('Can’t find the folder Nowhere');
  await form.getByRole('textbox', { name: 'Folder' }).fill('Scans');
  await form.getByRole('button', { name: 'Create' }).click();
  await expect.poll(watching).toEqual(['A file arrives in Scans: on, None is there yet']);
  fs.writeFileSync(work('files', 'Scans', 'Scan 1.pdf'), '%PDF 1');
  await expect.poll(() => shell().evaluate(async () => (await window.mobius.agent.conversations()).map((c) => c.title).join('|')), { timeout: 20_000 }).toContain('A file arrives in Scans');
  expect(JSON.stringify(model!.requests.at(-1))).toContain('File each scan where it belongs.');
});

test('no reply by the time given: told once, and its notification begins a message to them', async () => {
  // The time given is a whole minute, up to a minute from now, and Mobius then looks a little later: longer than a test has.
  test.setTimeout(150_000);
  servers = await startMailServers('app-pass', []);
  await start([]);
  await shell().evaluate(async ({ imap, smtp }) => { await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp }); }, { imap: servers.imapPort, smtp: servers.smtpPort });
  const by = await shell().evaluate(() => { const d = new Date(Date.now() + 60_000), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; });
  expect(await shell().evaluate((at) => window.mobius.watches!.add({ kind: 'no_reply', from: 'priya@example.com', by: at, title: 'A reply from Priya', said: 'No reply from Priya yet' }), by)).toMatchObject({ ok: true });
  await toDesk(shell());
  await expect(needs()).toContainText('No reply from Priya yet', { timeout: 75_000 });
  // Its notification opens the same as its row does, and takes it away as read.
  await clickNotice(mobius!.app);
  await expect(shell().getByText('priya@example.com').or(shell().locator('input[value="priya@example.com"]')).first()).toBeVisible();
});

test('a notification of an email opens that email', async () => {
  const inbox: FakeMessage[] = [];
  servers = await startMailServers('app-pass', inbox);
  await start([]);
  await shell().evaluate(async ({ imap, smtp }) => { await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp }); }, { imap: servers.imapPort, smtp: servers.smtpPort });
  expect(await shell().evaluate(() => window.mobius.watches!.add({ kind: 'mail', from: 'veltro', title: 'Veltro writes', said: 'Veltro wrote' }))).toMatchObject({ ok: true });
  await toDesk(shell());
  inbox.push({ uid: 1, flags: '', raw: `From: Veltro <sales@veltro.example>\r\nTo: Ana <ana@example.com>\r\nSubject: Your quote\r\nMessage-ID: <v1@example.com>\r\nDate: ${new Date().toUTCString()}\r\n\r\nForty packs come to $4,180.\r\n` });
  await shell().evaluate(() => window.mobius.mail!.sync(null));
  await expect(needs()).toContainText('Veltro wrote', { timeout: 20_000 });
  await clickNotice(mobius!.app);
  await expect(shell().getByText('Forty packs come to $4,180.').first()).toBeVisible();
  expect(await shell().evaluate(async () => (await window.mobius.watches!.list()).told)).toEqual([]);
});
