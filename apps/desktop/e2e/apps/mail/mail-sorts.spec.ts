import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, findSetting, launch, openSettings, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';
import { startMailServers, type FakeMessage, type MailFixture } from '../../mail-fixture';
import { says, startModel, type ModelFixture } from '../../model-fixture';

/** Email sorted as it arrives (docs/design/mail.md): turned on from the list, each in its group, one put right, and the page in Settings. */
let fixture: Fixture;
let servers: MailFixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
let inbox: FakeMessage[];
const shell = () => mobius!.shell;
const page = () => shell().locator('.mail-page');
const group = (name: RegExp | string) => page().getByRole('group', { name });
const SHOTS = process.env.MOBIUS_SCREENS;
const shot = async (name: string) => { if (SHOTS) { await shell().waitForTimeout(600); await shell().screenshot({ path: path.join(SHOTS, `${name}.png`) }); } };
const now = Date.now();
const raw = (id: string, from: string, subject: string, hours: number, text: string, more: string[] = []) => [`From: ${from}`, 'To: Ana <ana@example.com>', `Subject: ${subject}`, `Message-ID: <${id}@example.com>`, `Date: ${new Date(now - hours * 3_600_000).toUTCString()}`, ...more, '', text, ''].join('\r\n');
const MAIL: FakeMessage[] = [
  { uid: 1, flags: '', raw: raw('p', 'Priya Nair <priya@example.com>', 'P2 build week', 2, 'Hi Ana,\r\n\r\nCan you confirm the build week and send the plan to the team?\r\n\r\nPriya') },
  { uid: 2, flags: '', raw: raw('l', 'Lena Brandt <lena@example.com>', 'Pallets are at Dock 2', 3, 'Morning,\r\n\r\nAll four are in. Nothing to do on your side.\r\n\r\nLena') },
  { uid: 3, flags: '\\Seen', raw: raw('n', 'Weekly Bench <news@bench.example>', 'Issue 212', 22, 'This week: three chargers compared.', ['List-Unsubscribe: <https://bench.example/leave>', 'List-Id: <bench.example>']) },
  { uid: 4, flags: '', raw: raw('b', 'Northwind Power <billing@northwind.example>', 'We couldn’t take your payment', 1, 'Dear customer,\r\n\r\nYour card was declined. Update it by January 8 to keep your plan.\r\n\r\nNorthwind Power') },
];

test.beforeEach(async () => {
  inbox = [...MAIL];
  fixture = await startFixture();
  servers = await startMailServers('app-pass', inbox);
  // The model for sorting mail: asked only about what the small sorter is unsure of, and about money.
  const sorts = (group: string, why: string) => says([JSON.stringify({ why, group, asks_me: group === 'reply', urgent: false, sure: true })], 500);
  model = await startModel([], { answers: (body) => (!body.includes('You sort one unread email') ? undefined : body.includes('declined') ? sorts('reply', 'Update the card by January 8') : sorts('later', 'good to know')) });
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-sorts-'));
  deskFrom(userData);
  const words = process.env.MOBIUS_HELPERS_REAL ?? path.resolve('../../crates/mobius-meaning/tests/pretend-words');
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_HELPERS_WORDS: words } });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().evaluate(async ({ imap, smtp }) => {
    const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
    if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
  }, { imap: servers.imapPort, smtp: servers.smtpPort });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Mail');
  await shell().getByRole('option', { name: /^Mail/ }).first().click();
  await expect(page().getByRole('option', { name: /Lena Brandt/ })).toBeVisible();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await servers.close();
  await fixture.close();
  removeTestData(userData);
});

test('email is sorted once that is turned on, as it arrives, and one in the wrong place is put right', async () => {
  const offer = page().getByRole('region', { name: 'Sort email as it arrives' });
  await expect(offer).toContainText('What needs an answer comes first');
  await expect(offer).toContainText('are read by fake model on this computer');
  await expect(group(/^Needs an answer/)).toHaveCount(0);
  expect(model.requests).toHaveLength(0);
  await shot('sorts-1-offer');
  await offer.getByRole('button', { name: 'Turn on' }).click();
  await expect(offer).toBeHidden();

  // A question goes to its place at once, the payment once the model read it, and the newsletter is folded.
  await expect(group(/^Needs an answer, 2/)).toContainText('P2 build week');
  await expect(group(/^Needs an answer/).getByRole('option', { name: /Northwind Power/ })).toContainText('Update the card by January 8');
  await expect(group('Other mail')).toContainText('Lena Brandt');
  const nothing = page().getByRole('button', { name: /^Nothing to do/ });
  await expect(nothing).toHaveAttribute('aria-expanded', 'false');
  await expect(page().getByRole('option', { name: /Weekly Bench/ })).toHaveCount(0);
  await nothing.click();
  await expect(page().getByRole('listbox', { name: 'Nothing to do' }).getByRole('option', { name: /Weekly Bench/ })).toBeVisible();
  await nothing.click();
  await shot('sorts-2-sorted');

  // One more arrives.
  inbox.push({ uid: 5, flags: '', raw: raw('s', 'Sam Okafor <sam@example.com>', 'Who drives on Tuesday?', 0, 'Could you tell me which two drivers we have on Tuesday?') });
  await shell().evaluate(() => window.mobius.mail!.sync(null));
  await expect(group(/^Needs an answer, 3/)).toContainText('Who drives on Tuesday?');

  // Put right: the group over the open email, and the one question about learning.
  await page().getByRole('option', { name: /Northwind Power/ }).click();
  await expect(page().locator('.mail-sorted')).toContainText('Sorted by fake model on this computer');
  await page().getByRole('option', { name: /Lena Brandt/ }).click();
  await page().locator('.mail-sorted').getByRole('button', { name: 'Other mail' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Needs an answer' }).click();
  await expect(group(/^Needs an answer, 4/)).toContainText('Lena Brandt');
  await expect(page().locator('.mail-sorted')).toContainText('You moved it here');
  const learn = page().getByRole('region', { name: 'Learn from what you move' });
  await expect(learn).toBeVisible();
  await shot('sorts-3-put-right');
  await learn.getByRole('button', { name: 'Learn from my moves' }).click();
  await expect(learn).toBeHidden();
  await expect.poll(() => shell().evaluate(async () => (await window.mobius.helpers!.state())?.mail.learned)).toBe(1);

  // The Desk's Needs you says what each is about.
  await shell().keyboard.press('Alt+Home');
  const needs = shell().getByRole('region', { name: /^Needs you/ });
  await expect(needs).toContainText('Northwind Power · Update the card by January 8');
  await shot('sorts-4-desk');

  // Settings: what was learned is cleared, and sorting is turned off, which brings the inbox back as it was.
  await openSettings(shell());
  await findSetting(shell(), 'Sort email as it arrives');
  const learns = shell().locator('[data-setting="helpers.email.sort-learn"]');
  await expect(learns).toContainText('Learned from 1 move.');
  await shot('sorts-5-settings');
  await learns.getByRole('button', { name: 'Clear' }).click();
  await expect(learns).toContainText('Learned from 0 moves.');
  await shell().getByRole('switch', { name: 'Sort email as it arrives' }).click();
  await expect.poll(() => shell().evaluate(async () => { const all = await window.mobius.mail!.list('inbox', 'all', ''); return Array.isArray(all) ? all.filter((m) => m.sorted && m.sorted.by !== 'you').length : -1; })).toBe(0);
});
