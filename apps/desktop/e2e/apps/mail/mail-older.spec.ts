import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barTools, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';
import { startMailServers, type FakeMessage, type MailFixture } from '../../mail-fixture';
import { deskOn, goPlace, searchField, toInbox } from './mail-place';

/** Mail that Mobius does not keep: asked for from its server at the end of a list, and by a search. */
let fixture: Fixture;
let servers: MailFixture;
let mobius: Launched | undefined;
let userData: string;
const shell = () => mobius!.shell;
const page = () => shell().locator('.mail-page');
const older = () => page().getByRole('listbox', { name: 'Older email' });
const found = () => page().getByRole('listbox', { name: 'Also on your mail server' });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}.png`) }); } };

const DAY = 86_400_000;
const raw = (id: string, from: string, subject: string, days: number, text: string) => [`From: ${from}`, 'To: Ana <ana@example.com>', `Subject: ${subject}`, `Message-ID: <${id}@example.com>`, `Date: ${new Date(Date.now() - days * DAY).toUTCString()}`, '', text, ''].join('\r\n');
const SUBJECTS = ['Bench photos', 'Parts list', 'Lunch on Friday', 'Load figures', 'Workshop keys'];
const OLD: FakeMessage[] = Array.from({ length: 70 }, (_, i) => ({ uid: 70 - i, old: true, flags: i % 4 ? '\\Seen' : '', raw: raw(`o${i}`, `${['Priya Nair', 'Sam Okafor', 'Lena Brandt'][i % 3]} <p${i % 3}@example.com>`, `${SUBJECTS[i % 5]} ${i}`, 50 + i * 3, 'Here is what we spoke about.') }));
const ARCHIVE: FakeMessage[] = [{ uid: 1, old: true, flags: '\\Seen', raw: raw('b1', 'Ola Berg <ola@example.com>', 'Boiler service', 400, 'Hi Ana,\r\n\r\nThe boiler man comes on Monday. The part number is QX-204.\r\n\r\nOla') }];

test.beforeEach(async () => {
  fixture = await startFixture();
  servers = await startMailServers('app-pass', [...OLD, { uid: 101, flags: '\\Seen', raw: raw('n1', 'Tess Lind <tess@example.com>', 'Terrace plan', 1, 'The plan is attached.') }], ARCHIVE);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-older-'));
  deskOn(userData);
  mobius = await launch(fixture.origin + '/', { userData });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().evaluate(async ({ imap, smtp }) => {
    const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
    if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
  }, { imap: servers.imapPort, smtp: servers.smtpPort });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Mail');
  await shell().getByRole('option', { name: /^Mail/ }).first().click();
  await expect(page().getByRole('option', { name: /Terrace plan/ })).toBeVisible();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await servers.close();
  await fixture.close();
  removeTestData(userData);
});

test('the inbox goes on into older email when that is asked for, and nothing on the server changes', async () => {
  // Nothing is asked of the server until the person wants it.
  await expect(older()).toHaveCount(0);
  await shot('older-before');
  await page().getByRole('button', { name: 'Show older email' }).click();
  await expect(older().getByRole('option').first()).toContainText('Bench photos 0');
  await shot('older-list');
  // Scrolled to its end, the next page comes by itself.
  await expect(async () => {
    await page().locator('.mail-list-pane').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect(page().getByText('That’s everything.')).toBeVisible({ timeout: 300 });
  }).toPass();
  await expect(older().getByRole('option')).toHaveCount(70);
  // Opened, it is read whole, with Reply and without what would move it.
  await older().getByRole('option', { name: /Workshop keys 4\b/ }).click();
  await expect(page().getByRole('article', { name: 'Workshop keys 4' })).toContainText('Here is what we spoke about.');
  await expect(shell().locator('.mail-put-away')).toHaveCount(0);
  await shot('older-open');
  await shell().keyboard.press('e');
  await shell().keyboard.press('#');
  await page().getByRole('button', { name: 'More for this email' }).click();
  await expect(shell().getByRole('menuitem', { name: 'Forward' })).toBeVisible();
  for (const name of ['Flag', 'Mark as unread']) await expect(shell().getByRole('menuitem', { name })).toHaveCount(0);
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('menuitem', { name: 'Forward' })).toHaveCount(0);
  await shell().keyboard.press('j');
  await expect(page().getByRole('article', { name: 'Bench photos 5' })).toBeVisible();
  await shell().keyboard.press('r');
  await expect(page().getByRole('combobox', { name: 'To' })).toBeVisible();
  expect(servers.commands.filter((c) => !/^(LOGIN|LIST|EXAMINE|CAPABILITY|IDLE|LOGOUT|UID SEARCH|UID FETCH|SELECT)/.test(c))).toEqual([]);
});

test('a search finds an old email by a word far into it, and says when there is nothing', async () => {
  await (await searchField(shell())).fill('qx-204');
  await expect(found().getByRole('option')).toHaveCount(1);
  await expect(found()).toContainText('Boiler service');
  await expect(page().getByText('Nothing matches')).toHaveCount(0);
  await page().locator('.mail-reading-pane').click();
  await found().getByRole('option').click();
  await expect(page().getByRole('article', { name: 'Boiler service' })).toContainText('The part number is QX-204.');
  await shot('older-found');
  await (await searchField(shell())).fill('zeppelin');
  await expect(page().getByText('Nothing matches')).toBeVisible();
  // Done has the server's archive under it.
  await (await searchField(shell())).fill('');
  await shell().keyboard.press('Escape');
  await goPlace(shell(), 'Done');
  await page().getByRole('button', { name: 'Show older email' }).click();
  await expect(older().getByRole('option')).toHaveCount(1);
  await toInbox(shell());
  await expect(older()).toHaveCount(0);
});

test('the arrows go on from email to email from a row, and scroll the one being read', async () => {
  await page().getByRole('button', { name: 'Show older email' }).click();
  const first = older().getByRole('option', { name: /Bench photos 0/ });
  const reading = (name: string) => expect(page().getByRole('article', { name, exact: true })).toBeVisible();
  const at = (name: RegExp) => expect(older().getByRole('option', { name })).toBeFocused();
  await first.focus();
  await shell().keyboard.press('ArrowDown');
  await reading('Terrace plan');
  await shell().keyboard.press('ArrowDown');
  await reading('Bench photos 0');
  await at(/Bench photos 0/);
  await shell().keyboard.press('ArrowDown');
  await reading('Parts list 1');
  await at(/Parts list 1 /);
  await shell().keyboard.press('ArrowUp');
  await reading('Bench photos 0');
  await at(/Bench photos 0/);
  // Opened with a press, it has the keyboard itself.
  await older().getByRole('option', { name: /Load figures 3 / }).click();
  await expect(page().getByRole('article', { name: 'Load figures 3' })).toBeFocused();
  await shell().keyboard.press('j');
  await expect(page().getByRole('article', { name: 'Workshop keys 4' })).toBeFocused();
});

test('a server that does not answer is said, and asked again', async () => {
  servers.newPassword('another');
  await page().getByRole('button', { name: 'Show older email' }).click();
  await expect(page().getByText(/ana@example\.com: The mail server did not accept/)).toBeVisible();
  servers.newPassword('app-pass');
  await page().getByRole('button', { name: 'Try again' }).click();
  await expect(older().getByRole('option').first()).toContainText('Bench photos 0');
  await expect(barTools(shell())).toBeVisible();
});
