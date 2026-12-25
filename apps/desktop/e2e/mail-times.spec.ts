import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expectOnApp, launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startMailServers, type MailFixture } from './mail-fixture';

/** A time in an email is underlined, and opens the day it falls on with the event in its place (MailTimes.tsx). */
let fixture: Fixture;
let servers: MailFixture;
let mobius: Launched | undefined;
let userData: string;
const now = new Date();
const at = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const weekday = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long' });
const DAY = at(3);
const mail = (id: string, from: string, subject: string, type: string, body: string) => `From: ${from}\r\nTo: Ana <ana@example.com>\r\nSubject: ${subject}\r\nMessage-ID: <${id}@example.com>\r\nDate: ${now.toUTCString()}\r\nContent-Type: ${type}; charset=utf-8\r\n\r\n${body}\r\n`;

test.beforeEach(async () => {
  fixture = await startFixture();
  servers = await startMailServers('app-pass', [
    { uid: 7, flags: '', raw: mail('t1', 'Sam Okafor <sam@example.com>', 'Re: Motor call', 'text/plain', `Hi,\r\n\r\nAxion can do ${weekday(DAY)} at 10:00-10:30. We need 10 packs by then.\r\n\r\nSam`) },
    { uid: 8, flags: '', raw: mail('t2', 'Priya Nair <priya@example.com>', 'Design review', 'text/html', `<p>Could we meet <b>${weekday(DAY)}</b> at 2:30pm?</p><blockquote>${weekday(DAY)} at 9:00</blockquote>`) },
    { uid: 9, flags: '', raw: mail('t3', 'Jonas Weber <jonas@example.com>', 'Brackets and boards for the new cafe', 'text/plain', `Hi Ana,\r\n\r\nCan we also meet at the cafe on ${weekday(DAY)} at 10:00 AM to measure? The address\r\nis 418 Alder Street, Seattle.\r\n\r\nThanks,\r\nJonas`) },
  ]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-times-'));
  mobius = await launch(fixture.origin + '/', { userData });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().evaluate(async ({ imap, smtp }) => {
    const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
    if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
  }, { imap: servers.imapPort, smtp: servers.smtpPort });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Mail');
  await shell().keyboard.press('Enter');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await servers.close();
  await fixture.close();
  removeTestData(userData);
});
const shell = () => mobius!.shell;
const page = () => shell().locator('.mail-page');
const events = () => shell().evaluate((d) => window.mobius.calendar!.events(d, d), iso(DAY)) as Promise<{ title: string; start: string; end: string; notes: string }[]>;

test('a time in a plain email opens its day, and is added, taken back and shown in Calendar', async () => {
  await page().getByRole('option', { name: /Motor call/ }).click();
  const time = page().getByRole('article').getByRole('button', { name: `${weekday(DAY)} at 10:00-10:30` });
  await time.click();
  const glance = shell().getByRole('dialog');
  await expect(glance.getByRole('status')).toHaveText('You’re free');
  await expect(glance.getByRole('textbox', { name: 'Event name' })).toHaveValue('Motor call with Sam');
  await glance.getByRole('button', { name: 'Add to Calendar' }).click();
  await expect(glance.getByRole('status')).toHaveText('Added');
  expect(await events()).toEqual([expect.objectContaining({ title: 'Motor call with Sam', start: `${iso(DAY)}T10:00`, end: `${iso(DAY)}T10:30` })]);
  await glance.getByRole('button', { name: 'Undo' }).click();
  await expect(glance.getByRole('status')).toHaveText('You’re free');
  expect(await events()).toEqual([]);

  // Added again and closed: the email knows it is there, and leads to it.
  await glance.getByRole('button', { name: 'Add to Calendar' }).click();
  await expect(glance.getByRole('status')).toHaveText('Added');
  await shell().keyboard.press('Escape');
  await expect(glance).toHaveCount(0);
  await time.press('Enter');
  await expect(glance.getByRole('status')).toHaveText('In your calendar');
  await glance.getByRole('button', { name: 'Show in Calendar' }).click();
  await expectOnApp(shell(), 'Calendar');
});

test('a time in an email’s own page is found across its formatting, and says what it runs into', async () => {
  await shell().evaluate((d) => window.mobius.calendar!.add('Calendar', { title: 'Dentist', start: `${d}T14:00`, end: `${d}T15:00` }), iso(DAY));
  await page().getByRole('option', { name: /Design review/ }).click();
  const frame = page().locator('iframe.mail-html').contentFrame();
  await expect(frame.locator('.mobius-time')).toHaveText([weekday(DAY), ' at 2:30pm']);
  await frame.getByRole('button').click();
  const glance = shell().getByRole('dialog');
  await expect(glance.getByRole('status')).toHaveText('During Dentist');
  await expect(glance.locator('.day-slice-event')).toHaveCount(2);
});

test('the event takes its place and its guest from the email, and its menu writes to the guest', async () => {
  await page().getByRole('option', { name: /Brackets and boards/ }).click();
  const time = page().getByRole('article').getByRole('button', { name: `${weekday(DAY)} at 10:00 AM` });
  await time.click();
  const glance = shell().getByRole('dialog');
  await expect(glance.getByRole('textbox', { name: 'Event name' })).toHaveValue('Meeting with Jonas');
  await expect(glance.getByRole('textbox', { name: 'Place' })).toHaveValue('418 Alder Street, Seattle');
  const guest = glance.getByRole('checkbox', { name: /Add Jonas Weber as a guest/ });
  await expect(guest).toBeChecked();
  await glance.getByRole('button', { name: 'Add to Calendar' }).click();
  await expect(glance.getByRole('status')).toHaveText('Added');
  expect(await events()).toEqual([expect.objectContaining({ title: 'Meeting with Jonas', location: '418 Alder Street, Seattle', attendees: [expect.objectContaining({ name: 'Jonas Weber', email: 'jonas@example.com' })] })]);
  // In Calendar, the event's menu writes to its guest: an email is started, not sent.
  await glance.getByRole('button', { name: 'Show in Calendar' }).click();
  await expectOnApp(shell(), 'Calendar');
  await shell().keyboard.press('Escape');
  await shell().locator('.calendar-page').getByRole('button', { name: /^Meeting with Jonas/ }).first().click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Email Jonas Weber' }).click();
  await expectOnApp(shell(), 'Mail');
  await expect(page().getByRole('combobox', { name: 'To', exact: true })).toHaveValue('jonas@example.com');
  expect(servers.sent).toEqual([]);
});

test('the place and the guest can be left out', async () => {
  await page().getByRole('option', { name: /Brackets and boards/ }).click();
  await page().getByRole('article').getByRole('button', { name: `${weekday(DAY)} at 10:00 AM` }).click();
  const glance = shell().getByRole('dialog');
  await glance.getByRole('checkbox', { name: /Add Jonas Weber as a guest/ }).uncheck();
  await glance.getByRole('textbox', { name: 'Place' }).fill('');
  await glance.getByRole('button', { name: 'Add to Calendar' }).click();
  await expect(glance.getByRole('status')).toHaveText('Added');
  const [plain] = await events() as { location?: string; attendees?: unknown[] }[];
  expect(plain!.location ?? '').toBe('');
  expect(plain!.attendees ?? []).toEqual([]);
});
