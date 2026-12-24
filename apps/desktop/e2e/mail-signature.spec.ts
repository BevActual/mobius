import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from './harness';
import { startMailServers, type MailFixture } from './mail-fixture';

/** A new phone number in an email's signature (SignatureNews.tsx): one press adds it to the sender's card. */
let fixture: Fixture;
let servers: MailFixture;
let mobius: Launched | undefined;
let userData: string;
const shell = () => mobius!.shell;
const file = () => path.join(userData, 'workspace', 'contacts', 'Contacts', 'priya.vcf');

test.beforeEach(async () => {
  fixture = await startFixture();
  servers = await startMailServers('app-pass', [{ uid: 3, flags: '', raw: `From: Priya Raman <priya@northway.example>\r\nTo: Ana <ana@example.com>\r\nSubject: Parts on Friday\r\nMessage-ID: <s1@example.com>\r\nDate: ${new Date().toUTCString()}\r\n\r\nHi Ana,\r\n\r\nThe parts ship Friday.\r\n\r\nPriya Raman\r\nBuyer, Northway Motors\r\nMobile: +44 7700 900999\r\n` }]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-signature-'));
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  for (let i = 10; i < 40; i++) fs.writeFileSync(path.join(path.dirname(file()), `ann${i}.vcf`), `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:ann${i}\r\nFN:Ann ${i}\r\nEND:VCARD\r\n`);
  fs.writeFileSync(file(), ['BEGIN:VCARD', 'VERSION:3.0', 'UID:priya', 'FN:Priya Raman', 'EMAIL:priya@northway.example', 'TEL;TYPE=cell:+44 7700 900123', 'X-KEEP:yes', 'END:VCARD', ''].join('\r\n'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await servers.close();
  await fixture.close();
  removeTestData(userData);
});

test('a number in a signature that is not on the card is added with one press, taken off with Undo, or put aside', async () => {
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().evaluate(async ({ imap, smtp }) => {
    const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
    if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
  }, { imap: servers.imapPort, smtp: servers.smtpPort });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Mail');
  await shell().keyboard.press('Enter');
  await shell().locator('.mail-page').getByRole('option', { name: /Parts on Friday/ }).click();
  const news = shell().getByRole('region', { name: 'A new number for Priya Raman' });
  await expect(news).toContainText('+44 7700 900999');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(700); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'mail-signature.png') }); }

  await news.getByRole('button', { name: 'Add to card' }).click();
  await expect(news.getByRole('status')).toContainText('On Priya Raman’s card');
  const card = fs.readFileSync(file(), 'utf8');
  expect(card).toContain('+44 7700 900999');
  expect(card).toContain('+44 7700 900123');
  expect(card).toContain('X-KEEP:yes');

  await news.getByRole('button', { name: 'Undo' }).click();
  await expect(news.getByRole('button', { name: 'Add to card' })).toBeVisible();
  expect(fs.readFileSync(file(), 'utf8')).not.toContain('900999');
  await news.getByRole('button', { name: 'Not now' }).click();
  await expect(news).toHaveCount(0);

  // Their name opens their card, in sight in a long list.
  await shell().getByRole('button', { name: 'Priya Raman', exact: true }).click();
  await expect(shell().locator('.ct-row[aria-current]')).toHaveText(/Priya Raman/);
  await expect(shell().locator('.ct-row[aria-current]')).toBeInViewport();
  await expect(shell().locator('.ct-pane')).toContainText('+44 7700 900123');
});
