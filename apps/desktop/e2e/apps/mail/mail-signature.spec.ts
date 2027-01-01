import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';
import { deskOn } from './mail-place';
import { startMailServers, type MailFixture } from '../../mail-fixture';

/** A new phone number in an email's signature (SignatureNews.tsx): one press adds it to the sender's card. */
let fixture: Fixture;
let servers: MailFixture;
let mobius: Launched | undefined;
let userData: string;
const shell = () => mobius!.shell;
const file = () => path.join(userData, 'workspace', 'contacts', 'Contacts', 'priya.vcf');

test.beforeEach(async () => {
  fixture = await startFixture();
  servers = await startMailServers('app-pass', [{ uid: 4, flags: '', raw: `From: Ruth Ellis <ruth@brackets.example>\r\nTo: Ana <ana@example.com>\r\nSubject: Brackets\r\nMessage-ID: <s2@example.com>\r\nDate: ${new Date().toUTCString()}\r\n\r\nHi Ana,\r\n\r\nThe brackets are ready.\r\n\r\nRuth Ellis\r\nTel: +44 113 496 0123\r\n` }, { uid: 5, flags: '', raw: `From: Ann 12 <ann@elsewhere.example>\r\nTo: Ana <ana@example.com>\r\nSubject: Another Ann\r\nMessage-ID: <s3@example.com>\r\nDate: ${new Date().toUTCString()}\r\n\r\nHello from my new address.\r\n` }, { uid: 3, flags: '', raw: `From: Priya Raman <priya@northway.example>\r\nTo: Ana <ana@example.com>\r\nSubject: Parts on Friday\r\nMessage-ID: <s1@example.com>\r\nDate: ${new Date().toUTCString()}\r\n\r\nHi Ana,\r\n\r\nThe parts ship Friday.\r\n\r\nPriya Raman\r\nBuyer, Northway Motors\r\nMobile: +44 7700 900999\r\n` }]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-signature-'));
  deskOn(userData);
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

async function openMail() {
  await shell().evaluate(async ({ imap, smtp }) => {
    const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
    if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
  }, { imap: servers.imapPort, smtp: servers.smtpPort });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Mail');
  await shell().keyboard.press('Enter');
}
const email = (subject: RegExp) => shell().locator('.mail-page').getByRole('option', { name: subject });
const cards = () => fs.readdirSync(path.dirname(file())).map((f) => fs.readFileSync(path.join(path.dirname(file()), f), 'utf8'));
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(700); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) }); } };

test('a number in a signature that is not on the card is added with one press, taken off with Undo, or put aside', async () => {
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false });
  await resizeWindow(mobius.app, 1440, 900);
  await openMail();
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

test('someone who writes for the first time is added from their email with their number, and a namesake is asked about', async () => {
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false });
  await resizeWindow(mobius.app, 1440, 900);
  await openMail();
  // Under the email, address and number together; Undo takes the whole card away again.
  await email(/Brackets/).click();
  const offer = shell().getByRole('region', { name: 'Add Ruth Ellis to contacts' });
  await expect(offer).toContainText('+44 113 496 0123');
  await shot('add-from-signature.png');
  await offer.getByRole('button', { name: 'Add to contacts' }).click();
  await expect(offer.getByRole('status')).toContainText('In your contacts');
  expect(cards().filter((c) => c.includes('ruth@brackets.example') && c.includes('+44 113 496 0123'))).toHaveLength(1);
  await offer.getByRole('button', { name: 'Undo' }).click();
  await expect(offer.getByRole('button', { name: 'Add to contacts' })).toBeVisible();
  expect(cards().filter((c) => c.includes('ruth@'))).toHaveLength(0);

  // From their name: who they are, and the same Add.
  await shell().getByRole('button', { name: 'Ruth Ellis', exact: true }).click();
  const card = shell().getByLabel('Contact', { exact: true });
  await expect(card).toContainText('Not in your contacts.');
  await expect(card).toContainText('+44 113 496 0123');
  await shot('add-from-name.png');
  await card.getByRole('button', { name: 'Add to contacts' }).click();
  await expect(card.getByRole('button', { name: 'Open card' })).toBeVisible();
  expect(cards().filter((c) => c.includes('ruth@brackets.example') && c.includes('+44 113 496 0123'))).toHaveLength(1);
  await card.getByRole('button', { name: 'Open card' }).click();
  await expect(shell().locator('.ct-row[aria-current]')).toHaveText(/Ruth Ellis/);

  // Someone written to once and on no card is offered in To, after people in Contacts.
  await shell().evaluate(() => { window.mobius.mail!.correspondents = async () => [{ email: 'rudi@workshop.example', name: 'Rudi Kern', count: 1, lastMs: Date.now() }]; });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Mail');
  await shell().keyboard.press('Enter');
  await email(/Another Ann/).click();
  await shell().keyboard.press('c');
  await shell().getByRole('combobox', { name: 'To' }).fill('ru');
  await expect.poll(() => shell().locator('#mail-to-people option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value))).toEqual(['Ruth Ellis <ruth@brackets.example>', 'Rudi Kern <rudi@workshop.example>']);

  // A card has this name with no address: it is asked whether it is the same person, and no second card is made.
  await email(/Another Ann/).click();
  await shell().getByRole('button', { name: 'Ann 12', exact: true }).click();
  await expect(card).toContainText('Is this the same person?');
  await shot('add-namesake.png');
  await card.getByRole('button', { name: 'Add to their card' }).click();
  await expect(card.getByRole('button', { name: 'Open card' })).toBeVisible();
  expect(cards().filter((c) => c.includes('FN:Ann 12'))).toHaveLength(1);
  expect(fs.readFileSync(path.join(path.dirname(file()), 'ann12.vcf'), 'utf8')).toContain('ann@elsewhere.example');
});
