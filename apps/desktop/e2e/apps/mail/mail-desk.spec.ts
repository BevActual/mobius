import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barTools, deskFrom, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';
import { startMailServers, type FakeMessage, type MailFixture } from '../../mail-fixture';
import { callsTool, says, startModel, type ModelFixture } from '../../model-fixture';

/** Mail with the Desk on (docs/design/mail.md, One list): what needs an answer first, the reply at the email's foot, the rest under the name. */
let fixture: Fixture;
let servers: MailFixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
const shell = () => mobius!.shell;
const page = () => shell().locator('.mail-page');
const row = (name: RegExp) => page().getByRole('listbox', { name: 'Messages' }).getByRole('option', { name });
const asks = () => page().getByRole('group', { name: /^Needs an answer/ });
const SHOTS = process.env.MOBIUS_SCREENS;
const shot = async (name: string) => { if (SHOTS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(SHOTS, `${name}.png`) }); } };

const now = Date.now();
const raw = (id: string, from: string, subject: string, hours: number, text: string, more: string[] = []) => [`From: ${from}`, 'To: Ana <ana@example.com>, Sam Okafor <sam@example.com>', `Subject: ${subject}`, `Message-ID: <${id}@example.com>`, `Date: ${new Date(now - hours * 3_600_000).toUTCString()}`, ...more, '', text, ''].join('\r\n');
const MAIL: FakeMessage[] = [
  { uid: 1, flags: '\\Seen', raw: raw('p1', 'Priya Nair <priya@example.com>', 'P2 build dates', 60, 'Do we have a week for the build yet?') },
  { uid: 2, flags: '\\Seen', raw: raw('p2', 'Priya Nair <priya@example.com>', 'Re: P2 build dates', 9, 'Hi,\r\n\r\nCan you confirm the build week and send the plan to the team? I’d like to tell Northfield by Thursday, so they can hold the sled and the two drivers for us.\r\n\r\nPriya', ['In-Reply-To: <p1@example.com>', 'References: <p1@example.com>']) },
  { uid: 3, flags: '\\Seen', raw: raw('v1', 'Veltro Cells <sales@veltro.example>', 'Quote: 8 × 60 kWh packs', 30, 'Six weeks from order to your dock. The price holds until Thursday. Shall we book it?') },
  { uid: 4, flags: '', raw: raw('l1', 'Lena Brandt <lena@example.com>', 'Pallets are at Dock 2', 3, 'All four are in. Nothing to do on your side.') },
  { uid: 5, flags: '\\Seen', raw: raw('t1', 'Tom Okafor <tom@example.com>', 'Bench photos, second set', 50, 'The rest of the photos from the bench.') },
  { uid: 6, flags: '', raw: raw('r1', 'TAP <noreply@flytap.com>', 'Your booking LX7Q2M', 20, 'Your booking is confirmed. Total: EUR 240.00') },
  { uid: 7, flags: '', raw: raw('n1', 'Weekly Bench <news@bench.example>', 'Issue 212', 22, 'This week.', ['List-Unsubscribe: <https://bench.example/leave>', 'List-Id: <bench.example>']) },
];

test.beforeEach(async () => {
  fixture = await startFixture();
  servers = await startMailServers('app-pass', MAIL);
  const id = '{{request:([0-9a-f]{8}/inbox/2)}}';
  model = await startModel([callsTool('mail-draft', { replyTo: id, body: 'Hi Priya,\n\nThe build is the week of December 28. Please hold the sled and both drivers.', why: 'She asks which week' }), says(['A reply is ready.'])]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-maildesk-'));
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().evaluate(async ({ imap, smtp }) => {
    const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
    if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
  }, { imap: servers.imapPort, smtp: servers.smtpPort });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Mail');
  await shell().getByRole('option', { name: /^Mail/ }).first().click();
  await expect(row(/Lena Brandt/)).toBeVisible();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await servers.close();
  await fixture.close();
  removeTestData(userData);
});

test('what needs an answer comes first, a reply Mobius wrote stands with it, and it goes only when the person sends it', async () => {
  // Nothing is said to need an answer until that is known.
  await expect(asks()).toHaveCount(0);
  await expect(page().getByRole('tab')).toHaveCount(0);
  await shell().evaluate(async () => {
    const all = await window.mobius.mail!.list('inbox', 'all', '');
    if (!Array.isArray(all)) throw new Error('no mail');
    await window.mobius.mail!.keepPlan!({ archive: [], todos: [], later: [], reply: all.filter((m) => /^Quote/.test(m.subject)).map((m) => ({ id: m.id, from: '', subject: m.subject })) });
  });
  await expect(asks().getByRole('option')).toHaveCount(1);
  await expect(asks()).toContainText('Veltro Cells');
  // Asked for here, by the person.
  await row(/P2 build dates/).click();
  await shot('reply');
  await page().getByRole('button', { name: 'Draft with Mobius' }).click();
  await expect(asks().getByRole('option')).toHaveCount(2);
  await expect(asks().getByRole('option').first()).toContainText('Reply ready');
  const reply = page().getByRole('region', { name: 'Suggested reply' });
  await expect(reply).toContainText('The build is the week of December 28');
  await expect(reply).toContainText('Written by Mobius');
  await expect(reply.getByRole('button', { name: 'Send', exact: true })).toBeInViewport();
  expect(servers.sent).toHaveLength(0);
  if (SHOTS) {
    await shot('open-with-mobius');
    await shell().getByRole('button', { name: 'Close Mobius' }).click();
    await shot('open');
    await shell().evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
    await shell().emulateMedia({ colorScheme: 'dark' });
    await shot('open-dark');
    await shell().emulateMedia({ colorScheme: 'light' });
    await shell().evaluate(() => { document.documentElement.setAttribute('data-theme', 'light'); });
    for (const w of [1000, 720, 640]) { await resizeWindow(mobius!.app, w, 800); await shot(`open-${w}`); }
    await resizeWindow(mobius!.app, 1440, 900);
  }
  // Changed, then sent: it is the person's, and answered it no longer stands first.
  await reply.getByRole('button', { name: 'Change' }).click();
  const form = page().getByRole('form', { name: 'Reply' });
  await expect(form.getByRole('textbox', { name: 'Message' })).toContainText('both drivers');
  await shot('change');
  // The list folds away beside an open message.
  await shell().getByRole('button', { name: 'Hide the list' }).click();
  await expect(shell().getByRole('listbox', { name: 'Messages' })).toBeHidden();
  await shot('list-folded');
  await shell().keyboard.press('Alt+l');
  await expect(shell().getByRole('listbox', { name: 'Messages' })).toBeVisible();
  await form.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(asks().getByRole('option').first()).toContainText('Your reply, not sent');
  await page().getByRole('region', { name: 'Your draft reply' }).getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => servers.sent.length, { timeout: 20_000 }).toBe(1);
  await expect(asks().getByRole('option')).toHaveCount(1);
  // The one a plan marked is answered by a reply too.
  await row(/Veltro Cells/).click();
  await expect(page().getByRole('heading', { level: 1, name: /^Quote/ })).toBeVisible();
  await shell().keyboard.press('r');
  await expect(form.getByRole('textbox', { name: 'Message' })).toBeFocused();
  await shell().keyboard.type('Yes, please book it.');
  await form.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => servers.sent.length, { timeout: 20_000 }).toBe(2);
  await expect(asks()).toHaveCount(0);
});

test('the rest is a row each that opens and leads back, and places, accounts and a new split are under the name', async () => {
  const rest = page().getByRole('navigation', { name: 'The rest' });
  await expect(rest.getByRole('button')).toHaveText([/Transactions1/, /Updates1/]);
  await rest.getByRole('button', { name: /^Transactions/ }).click();
  await expect(row(/Your booking/)).toBeVisible();
  await shot('folded');
  await shell().getByRole('button', { name: /^Back to Inbox/ }).click();
  await expect(row(/Lena Brandt/)).toBeVisible();
  await expect(page().getByRole('listbox', { name: 'Messages' }).getByRole('option')).toHaveCount(4);
  // The arrows go down the list as it stands.
  await row(/Lena Brandt/).click();
  await expect(page().getByRole('heading', { level: 1, name: /^Pallets/ })).toBeVisible();
  await shell().keyboard.press('j');
  await expect(row(/P2 build dates/)).toHaveAttribute('aria-selected', 'true');
  // With no room for both, the email takes the list's place, and the bar's button leads back to it.
  await resizeWindow(mobius!.app, 640, 800);
  await expect(page().getByRole('listbox', { name: 'Messages' })).toBeHidden();
  await shell().getByRole('button', { name: /^Back to Inbox/ }).click();
  await expect(row(/P2 build dates/)).toBeVisible();
  await expect(shell().getByRole('button', { name: /^Back to Desk/ })).toBeVisible();
  await resizeWindow(mobius!.app, 1440, 900);
  await row(/P2 build dates/).click();
  // What puts the open email away is at the bar's end.
  for (const name of ['Done', 'Later', 'Delete']) await expect(shell().locator('.mail-put-away').getByRole('button', { name, exact: true })).toBeVisible();
  await expect(barTools(shell()).getByRole('button', { name: 'Reply', exact: true })).toHaveCount(0);
  // A split of the person's own.
  await shell().getByRole('button', { name: /^File/ }).click();
  await shot('name');
  await shell().getByRole('menuitem', { name: 'New split…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'New split' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Travel');
  await dialog.getByRole('textbox', { name: 'Mail it holds' }).fill('from:flytap.com');
  await dialog.getByRole('button', { name: 'Make split' }).click();
  await expect(row(/Your booking/)).toBeVisible();
  await shell().getByRole('button', { name: /^Back to Inbox/ }).click();
  await expect(rest.getByRole('button')).toHaveText([/Travel1/, /Updates1/]);
  await rest.getByRole('button', { name: /^Travel/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Remove split' }).click();
  await expect(rest.getByRole('button')).toHaveText([/Transactions1/, /Updates1/]);
  await shell().keyboard.press('Control+\\');
  const places = shell().getByRole('dialog', { name: 'Mailboxes' });
  await expect(places.getByText('ana@example.com')).toBeVisible();
  await shot('places');
  await places.getByRole('button', { name: 'Waiting for a reply' }).click();
  await expect(page().getByRole('heading', { name: 'Waiting for a reply' })).toBeVisible();
});
