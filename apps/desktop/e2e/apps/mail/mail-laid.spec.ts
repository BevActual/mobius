import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goTo, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';
import { startMailServers } from '../../mail-fixture';

let fixture: Fixture, mobius: Launched | undefined, userData: string, servers: Awaited<ReturnType<typeof startMailServers>>;
const shell = () => mobius!.shell;
const day = (n: number) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); };
const said = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const raw = (uid: number, subject: string, type: string, body: string) => ({ uid, flags: '\\Seen', raw: `From: Sam Okafor <sam@example.com>\r\nTo: Ana <ana@example.com>\r\nSubject: ${subject}\r\nMessage-ID: <l${uid}@example.com>\r\nDate: ${new Date(Date.now() - uid * 60_000).toUTCString()}\r\nContent-Type: ${type}; charset=utf-8\r\n\r\n${body}\r\n` });
const TRIP = [`You fly from Porto to Lisbon on ${said(day(10))} at 9:35 AM. We visit the studio on ${said(day(11))} at 10:00 AM.`, 'The flights are €312 and the hotel is €228 for three nights. Getting around is about €120.', 'Tell me if Monday suits you better.', 'Sam'];

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-laid-'));
  servers = await startMailServers('app-pass', [raw(1, 'Lisbon in March', 'text/plain', ['Hi Ana,', ...TRIP].join('\r\n\r\n')), raw(2, 'The same, formatted', 'text/html', TRIP.map((p) => `<p>${p.replace('€312', '<b>€312</b>').replace(/€/g, '&euro;')}</p>`).join('')), raw(3, 'Lunch', 'text/plain', 'Nice to see you. Lunch is €12.')]);
  mobius = await launch(fixture.origin + '/', { userData, desk: true });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().evaluate(async ({ imap, smtp }) => { await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp }); }, { imap: servers.imapPort, smtp: servers.smtpPort });
  await goTo(shell(), 'Mail');
});
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await servers.close(); await fixture.close(); removeTestData(userData); });

const open = async (subject: RegExp) => { await shell().getByRole('option', { name: subject }).click(); await expect(shell().getByRole('article')).toBeVisible(); };
const button = () => shell().getByRole('article').getByRole('button', { name: 'At a glance', exact: true });
const card = () => shell().getByRole('region', { name: 'At a glance' });
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  for (const colorScheme of ['light', 'dark'] as const) { await shell().emulateMedia({ colorScheme }); await shell().waitForTimeout(700); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `laid-${name}-${colorScheme}.png`) }); }
  await shell().emulateMedia({ colorScheme: null });
};

test('an email with days, costs and places is laid out at a glance, and goes back into its words', async () => {
  await open(/Lisbon in March/);
  await button().click();
  const days = card().getByRole('group', { name: 'Days' }).getByRole('button'), costs = card().getByRole('group', { name: 'Costs' }).getByRole('button'), places = card().getByRole('group', { name: 'Places' }).getByRole('button');
  await expect(days).toHaveCount(2);
  await expect(days.nth(1)).toContainText('We visit the studio');
  await expect(costs).toHaveText([/The flights€312/, /The hotel for three nights€228/, /Getting aroundabout €120/]);
  await expect(places).toHaveText(['Porto', 'Lisbon']);
  // The map is Mobius's own: land is drawn, and the words that flew have landed.
  await expect(card().locator('.mail-laid-land')).toBeVisible();
  await expect(shell().locator('.mail-laid-flies')).toHaveCount(0);
  await shot('plain');
  // A cost shows where the email says it; a day opens that day.
  await costs.first().click();
  expect(await shell().evaluate(() => String(getSelection()))).toBe('€312');
  await days.nth(1).click();
  await expect(shell().getByRole('dialog', { name: /10:00 AM$/ })).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(card()).toBeVisible();
  await card().getByRole('button', { name: 'Close at a glance' }).click();
  await expect(card()).toHaveCount(0);
  await expect(button()).toHaveAttribute('aria-pressed', 'false');
});

test('a formatted email is laid out the same, and one with little in it does not offer it', async () => {
  await open(/The same, formatted/);
  await button().click();
  await expect(card().getByRole('group', { name: 'Costs' }).getByRole('button')).toHaveCount(3);
  await shot('formatted');
  await card().getByRole('group', { name: 'Costs' }).getByRole('button').first().click();
  expect(await shell().locator('article iframe').evaluate((f) => String((f as HTMLIFrameElement).contentDocument!.getSelection()))).toBe('€312');
  await shell().keyboard.press('Escape');
  await expect(card()).toHaveCount(0);
  await open(/Lunch/);
  await expect(button()).toHaveCount(0);
});
