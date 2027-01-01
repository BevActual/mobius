import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { deskOn, onApp } from './mail-place';
import { startMailServers, type MailFixture } from '../../mail-fixture';
import { callsTool, says, startModel, type ModelFixture } from '../../model-fixture';

/** Take care of this, under an email (TakenCare.tsx): what Mobius made stands there, goes together, and is taken back at once. */
let fixture: Fixture;
let servers: MailFixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
const day = new Date(Date.now() + 3 * 86_400_000);
const DAY = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
const shell = () => mobius!.shell;
const page = () => shell().locator('.mail-page');
const read = (rel: string) => { try { return fs.readFileSync(path.join(userData, 'workspace', rel), 'utf8'); } catch { return ''; } };

test.beforeEach(async () => {
  fixture = await startFixture();
  servers = await startMailServers('app-pass', [{ uid: 7, flags: '', raw: `From: Sam Okafor <sam@example.com>\r\nTo: Ana <ana@example.com>\r\nSubject: Motor call\r\nMessage-ID: <m1@example.com>\r\nDate: ${new Date().toUTCString()}\r\n\r\nCould you send me the load figures before the call? A one-page brief would help.\r\n` }]);
  const mail = '{{request:([0-9a-f]{8}/inbox/7)}}';
  model = await startModel([
    callsTool('files-write', { path: 'docs/Motor call brief.md', content: '# Motor call brief\n\nWhat we want from Axion.\n' }),
    callsTool('tasks-add', { list: 'Kestrel P2', tasks: [{ text: 'Send Sam the load figures', due: DAY }] }),
    callsTool('calendar-add', { calendar: 'Calendar', title: 'Motor call with Sam', start: `${DAY}T10:00`, end: `${DAY}T10:30`, with: [{ kind: 'mail', id: mail, title: 'Motor call' }, { kind: 'doc', id: 'Motor call brief.md', title: 'Motor call brief' }, { kind: 'task', id: 'Kestrel P2/Send Sam the load figures', title: 'Send Sam the load figures' }] }),
    says(['Made the brief, the task and the call.']),
  ]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-care-'));
  deskOn(userData);
  mobius = await launch(fixture.origin + '/', { newPerson: true, openMobius: true, userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().evaluate(async ({ imap, smtp }) => {
    const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
    if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
  }, { imap: servers.imapPort, smtp: servers.smtpPort });
  await open('Mail');
  await page().getByRole('option', { name: /Motor call/ }).click();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await servers.close();
  await fixture.close();
  removeTestData(userData);
});
async function open(app: string) {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
  await shell().keyboard.press('Enter');
}
const made = () => page().getByRole('region', { name: 'What Mobius made from this email' });

test('one tap makes the event, the task and the document, they go together, and one Undo takes all back', async () => {
  // The test window is hidden, where nothing animates; this one is watched. Only arrivals carry the tint.
  await shell().evaluate(() => {
    document.documentElement.setAttribute('data-motion-always', '');
    const played: string[] = [];
    Object.assign(window, { played });
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, frames, options) {
      if ((frames as Keyframe[])[0]?.backgroundColor) played.push(this.className);
      return animate.call(this, frames, options);
    };
  });
  await page().getByRole('button', { name: 'Take care of this' }).click();
  await expect(made().getByRole('status')).toHaveText('Done from this email. Nothing was sent.', { timeout: 30_000 });
  await expect(made().getByRole('button', { name: /^Motor call brief|^Send|^Motor call with/ })).toHaveText([/^Motor call with Sam/, /^Send Sam/, /^Motor call brief/]);
  await expect(made().getByRole('button', { name: /Send Sam the load figures/ })).toContainText('Kestrel P2');
  await expect(made().locator('.day-slice-event')).toHaveText(['Motor call with Sam']);
  // Each card is seen arriving once, and the event in its day.
  expect((await shell().evaluate(() => (window as unknown as { played: string[] }).played)).sort()).toEqual(['day-slice-event', 'taken-care-card', 'taken-care-card', 'taken-care-card']);
  expect(servers.sent ?? []).toEqual([]);

  // The event knows its email, document and task, and opens them.
  await made().getByRole('button', { name: /Motor call with Sam/ }).click();
  await onApp(shell(), 'Calendar');
  const together = shell().getByRole('region', { name: 'Goes with this' });
  await expect(together.getByRole('button')).toHaveCount(3);
  await together.getByRole('button', { name: /Email/ }).click();
  await onApp(shell(), 'Mail');

  await made().getByRole('button', { name: 'Undo all' }).click();
  await expect(page().getByRole('button', { name: 'Take care of this' })).toBeVisible();
  expect(read('docs/Motor call brief.md')).toBe('');
  expect(read('tasks/Kestrel P2.md')).not.toContain('load figures');
  expect(read('calendar/Calendar.ics')).not.toContain('Motor call with Sam');
});
