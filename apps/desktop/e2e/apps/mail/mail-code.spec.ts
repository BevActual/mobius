import { expect, test } from '@playwright/test';
import { launch, removeTestData, runInPage, startFixture, views, type Fixture, type Launched } from '../../harness';
import { startMailServers, type FakeMessage, type MailFixture } from '../../mail-fixture';

/** A sign-in code that comes by email while a page waits for it (code_fill.rs, CodeButton in Browser.tsx). */
let fixture: Fixture;
let servers: MailFixture;
let mobius: Launched | undefined;
const inbox: FakeMessage[] = [];
const shell = () => mobius!.shell;
const email = (uid: number, from: string, subject: string, body: string): FakeMessage => ({ uid, flags: '', raw: `From: ${from}\r\nTo: Ana <ana@example.com>\r\nSubject: ${subject}\r\nMessage-ID: <c${uid}@example.com>\r\nDate: ${new Date().toUTCString()}\r\n\r\n${body}\r\n` });

test.beforeEach(async () => {
  fixture = await startFixture();
  inbox.length = 0;
  // Another site's code is never offered to this one.
  inbox.push(email(1, 'Bank <codes@bank.example>', 'Your bank code', 'Your security code is 111222.'));
  servers = await startMailServers('app-pass', inbox);
});
test.afterEach(async () => {
  const data = mobius?.userData;
  await mobius?.close();
  mobius = undefined;
  await servers.close();
  await fixture.close();
  if (data) removeTestData(data);
});

test('a code that comes by email while its page waits is offered there, fills it with one press, and is not submitted', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  mobius = await launch(`${fixture.origin}/code`);
  await shell().evaluate(async ({ imap, smtp }) => {
    const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
    if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
  }, { imap: servers.imapPort, smtp: servers.smtpPort });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Browser');
  await shell().keyboard.press('Enter');
  const address = shell().getByRole('textbox', { name: 'Address or question' });
  await address.fill(`${fixture.origin}/code`);
  await address.press('Enter');
  const tab = async () => (await views(mobius!.app)).find((t) => t.url.endsWith('/code'))!;
  await expect.poll(async () => { const t = await tab(); return t ? runInPage(mobius!.app, t.id, '!!document.getElementById("c")').catch(() => false) : false; }, { timeout: 15_000 }).toBe(true);
  const offer = shell().getByRole('group', { name: 'Code from your mail' });
  await expect.poll(async () => shell().evaluate((id) => window.mobius.mail!.codeFor!(id), (await tab()).id)).toEqual({ asks: true });
  await expect(offer).toHaveCount(0);

  // It comes, and the mail is read again without waiting for its usual five minutes.
  inbox.push(email(2, 'Fixture <no-reply@127.0.0.1>', 'Sign in to Fixture', 'Your sign-in code is 482 913. It expires in 10 minutes.'));
  await offer.getByRole('button', { name: 'Fill 482 913' }).click({ timeout: 30_000 });
  await expect(shell().getByRole('status').filter({ hasText: 'Code filled. Continue on the page.' })).toBeVisible();
  expect(await runInPage(mobius.app, (await tab()).id, 'document.getElementById("c").value')).toBe('482913');
  expect(await runInPage(mobius.app, (await tab()).id, 'document.title')).toBe('Check your email');
  await expect(offer).toHaveCount(0);
});
