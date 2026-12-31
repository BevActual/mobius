import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { DESK, deskOn, openRest, goPlace, pressReply } from './mail-place';
import { startMailServers, type MailFixture } from '../../mail-fixture';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

let fixture: Fixture;
let servers: MailFixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
const RUI = 'From: Rui Almeida <rui@example.com>\r\nTo: Ana <ana@example.com>\r\nSubject: Terrace + lunch for the 13th\r\nMessage-ID: <t1@example.com>\r\nDate: Sun, 08 Nov 2026 09:02:00 +0000\r\n\r\nHi!\r\n\r\nI can hold the terrace for eight on the 13th. Could you send the headcount by Wednesday?\r\n\r\nRui\r\n';
const TAP = 'From: TAP <noreply@flytap.com>\r\nSubject: Your booking LX7Q2M\r\nDate: Thu, 05 Nov 2026 18:10:00 +0000\r\nContent-Type: text/html\r\n\r\n<p>Your booking is confirmed.</p>\r\n';

test.beforeEach(async () => {
  fixture = await startFixture();
  servers = await startMailServers('app-pass', [{ uid: 7, flags: '', raw: RUI }, { uid: 8, flags: '\\Seen', raw: TAP }]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-mailzero-'));
  deskOn(userData);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await servers.close();
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const page = (): Locator => shell().locator('.mail-page');
const inbox = () => page().getByRole('listbox', { name: 'Messages' });
const todos = () => path.join(userData, 'workspace', 'tasks', 'From mail.md');

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  // Wide enough for the list and the message side by side.
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Mail');
  await shell().keyboard.press('Enter');
  await expect(page()).toBeVisible();
  await shell().getByRole('button', { name: 'Add a mail account…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Add a mail account' });
  await dialog.getByRole('combobox', { name: 'Provider' }).selectOption('other');
  await dialog.getByRole('textbox', { name: 'Email address' }).fill('ana@example.com');
  await dialog.getByRole('textbox', { name: 'Incoming server (IMAP)' }).fill(`127.0.0.1:${servers.imapPort}`);
  await dialog.getByRole('textbox', { name: 'Outgoing server (SMTP)' }).fill(`127.0.0.1:${servers.smtpPort}`);
  await dialog.getByLabel('App password').fill('app-pass');
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await expect(dialog).toHaveCount(0);
  // The inbox opens on its Important tab: the terrace mail is from a person; the booking is under Other.
  await expect(inbox().getByRole('option')).toHaveCount(1);
}
const tab = (name: RegExp) => page().getByRole('tab', { name });

test('Get to zero is a plan in the Mobius panel: keep it and the inbox empties, Undo all puts it back', async () => {
  await start();
  const zero = shell().getByRole('region', { name: 'Get to zero' });
  // In the resting panel it is the first action, numbered, above Mobius's ideas.
  await shell().getByRole('button', { name: 'Get to zero' }).click();
  const plan = zero.getByRole('group', { name: 'Mobius’s plan' });
  await expect(plan).toHaveAttribute('data-proposed');
  await expect(plan.getByRole('button', { name: /^Archive/ })).toHaveText('Archive1');
  await expect(plan.getByRole('button', { name: /^To-dos/ })).toHaveText('To-dos1');
  await plan.getByRole('button', { name: /^To-dos/ }).click();
  await expect(plan.getByRole('list', { name: 'To-dos' })).toContainText('Terrace + lunch for the 13th');
  expect(servers.commands.filter((c) => c.startsWith('UID MOVE')), 'nothing moves on the server before Keep').toEqual([]);
  await plan.getByRole('button', { name: 'Keep the plan' }).click();
  await expect(zero.getByRole('status')).toContainText('Kept the plan');
  await expect(inbox().getByRole('option')).toHaveCount(0);
  // Kept: archived on the server too.
  expect(servers.commands).toContain('UID MOVE 8 "Archive"');
  await expect.poll(() => fs.existsSync(todos()) && fs.readFileSync(todos(), 'utf8')).toContain('Terrace + lunch for the 13th (Rui Almeida)');
  await zero.getByRole('button', { name: 'Undo all' }).click();
  await expect(inbox().getByRole('option')).toHaveCount(1);
  expect(servers.commands.some((c) => c.startsWith('UID MOVE') && c.endsWith('"INBOX"')), 'and back to the inbox there').toBe(true);
  await expect.poll(() => fs.readFileSync(todos(), 'utf8')).not.toContain('Terrace');
  // Discard plan leaves everything as it was.
  await shell().getByRole('button', { name: 'Get to zero' }).click();
  await zero.getByRole('button', { name: 'Discard plan' }).click();
  await expect(inbox().getByRole('option')).toHaveCount(1);
  // While one email is open the panel is about that email: the inbox plan steps aside, and comes back with none open.
  await inbox().getByRole('option').first().click();
  await expect(zero).toHaveCount(0);
});

test('the keys are told in the hint bar at the list\'s foot, not a tooltip over it; E is Done and H asks when to bring the open message back', async () => {
  await start();
  await expect(page().getByLabel('Keyboard')).toHaveCount(0);
  await expect(inbox()).not.toHaveAttribute('title', /.+/);
  await expect(inbox()).toHaveAttribute('aria-keyshortcuts', 'E R Shift+R F U H');
  // Opening a message gives it the keyboard: E and H act on it at once.
  await openRest(page(), 'Transactions');
  await inbox().getByRole('option').filter({ hasText: 'Your booking' }).click();
  await expect(page().getByRole('article', { name: 'Your booking LX7Q2M' })).toBeFocused();
  await shell().keyboard.press('e');
  await expect(inbox().getByRole('option')).toHaveCount(0);
  // Ctrl+Z takes the Done back, as the toast's Undo does; E then marks it done again.
  await shell().keyboard.press('Control+z');
  await expect(inbox().getByRole('option')).toHaveCount(1);
  await inbox().getByRole('option').filter({ hasText: 'Your booking' }).click();
  await expect(page().getByRole('article', { name: 'Your booking LX7Q2M' })).toBeFocused();
  await shell().keyboard.press('e');
  await expect(inbox().getByRole('option')).toHaveCount(0);
  // Tab moves between the split tabs, from the list: Other wraps round to Important.
  if (DESK) await shell().getByRole('button', { name: /^Back to Inbox/ }).click();
  else {
    await tab(/^Other/).focus();
    await shell().keyboard.press('Tab');
    await expect(tab(/^Important/)).toHaveAttribute('aria-selected', 'true');
  }
  await inbox().getByRole('option').first().click();
  await expect(page().getByRole('article', { name: 'Terrace + lunch for the 13th' })).toBeFocused();
  // H asks when: a few choices with their times, or a time in words.
  await shell().keyboard.press('h');
  const later = page().getByRole('dialog', { name: 'Later' });
  await later.getByRole('textbox', { name: 'When, in words' }).fill('in 2 hours');
  await later.getByRole('textbox', { name: 'When, in words' }).press('Enter');
  await expect(inbox().getByRole('option')).toHaveCount(0);
  await goPlace(shell(), /^Later/);
  await expect(inbox().getByRole('option')).toHaveCount(1);
  await expect(inbox().getByRole('option').first()).toContainText('Back');
});

test('Send later on a kept draft: Scheduled by you, and Unschedule', async () => {
  await start();
  await inbox().getByRole('option').filter({ hasText: 'Terrace' }).click();
  await pressReply(shell());
  const reply = page().getByRole('form', { name: 'Reply' });
  await reply.getByRole('textbox', { name: 'Message' }).fill('We are 8.');
  await reply.getByRole('textbox', { name: 'Subject' }).click();
  await reply.getByRole('button', { name: 'Send later' }).click();
  const menu = reply.getByRole('group', { name: 'Send later' });
  await expect(menu.getByRole('button', { name: 'Monday 9:00' })).toBeVisible();
  await menu.getByRole('button', { name: 'Tomorrow 8:00' }).click();
  await expect(reply.getByRole('status')).toContainText('Scheduled by you for');
  await reply.getByRole('button', { name: 'Unschedule' }).click();
  await expect(reply.getByRole('status')).toHaveCount(0);
});

test('A question about the mail, asked in the composer, answers with the messages it came from, each opening that mail', async () => {
  await start([
    callsTool('mail-search', { query: 'terrace' }),
    callsTool('mail-read', { id: '{{request:([0-9a-f]{8}/inbox/7)}}' }),
    says(['Rui can hold the terrace for eight on the 13th.']),
  ]);
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  await composer.fill('what did Rui say about the terrace?');
  await composer.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  for (const tool of ['mail.search', 'mail.read']) {
    const card = log.getByRole('group', { name: `Approval needed: ${tool}` });
    if (await card.waitFor({ timeout: 4000 }).then(() => true, () => false)) await card.getByRole('button', { name: 'Allow once' }).click();
  }
  await expect(log.locator('.msg.assistant')).toContainText('Rui can hold the terrace');
  const sources = log.getByRole('list', { name: 'From your mail' });
  await expect(sources.getByRole('button')).toHaveText(['Rui AlmeidaTerrace + lunch for the 13th']);
  await sources.getByRole('button').click();
  await expect(page().locator('.mail-reader')).toContainText('I can hold the terrace');
});

test('Triage in the panel sends a turn in Mail\'s Triage mode, for the unread in the list', async () => {
  await start([says(['Both can wait.'])]);
  // In the resting panel it follows Get to zero.
  await shell().getByRole('button', { name: 'Triage the unread' }).click();
  await expect(shell().locator('.msg.assistant').last()).toHaveText('Both can wait.');
  expect(JSON.stringify(model!.requests.at(-1))).toContain('Triage mode (Mail)');
  expect(JSON.stringify(model!.requests.at(-1))).toContain('Triage my unread message.');
  // The composer is in Triage now too, so a follow-up stays in it.
  await expect(shell().getByRole('button', { name: /^Mode: / })).toContainText('Triage');
});
