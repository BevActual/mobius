import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { deskOn, onApp } from './mail-place';
import { startMailServers, type MailFixture } from '../../mail-fixture';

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
    { uid: 10, flags: '', raw: mail('t4', 'Rui Almeida <rui@example.com>', 'Re: Terrace lunch', 'text/plain', `Hi Ana,\r\n\r\nThe terrace is held. Could you send me the\r\nheadcount by ${weekday(DAY)}?\r\n\r\nRui`) },
    { uid: 12, flags: '', raw: mail('t6', 'Ola Berg <ola@example.com>', 'Hello from Ola', 'text/plain', 'Hi Ana, see you around.') },
    { uid: 13, flags: '', raw: mail('t7', 'Ruth Ellis <ruth@example.com>', 'Workshop days', 'text/plain', `Ana,\r\n\r\nThe laser is booked, so brackets would be cut on ${weekday(DAY)}.\r\n\r\nRuth`) },
    { uid: 11, flags: '', raw: mail('t5', 'Tess Lind <tess@example.com>', 'Forms', 'text/html', `<p>Hello. Please sign the form <b>by</b> ${weekday(DAY)}.</p>`) },
  ]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-times-'));
  deskOn(userData);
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
  await onApp(shell(), 'Calendar');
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
  await onApp(shell(), 'Calendar');
  await shell().keyboard.press('Escape');
  await shell().locator('.calendar-page').getByRole('button', { name: /^Meeting with Jonas/ }).first().click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Email Jonas Weber' }).click();
  await onApp(shell(), 'Mail');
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

const tasks = async () => {
  const dir = path.join(userData, 'workspace', 'tasks');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n') : '';
};

test('a deadline in an email is offered as a task, added, taken back and shown in Tasks', async () => {
  await page().getByRole('option', { name: /Terrace lunch/ }).click();
  await page().getByRole('article').getByRole('button', { name: `by ${weekday(DAY)}` }).click();
  const offer = shell().getByRole('dialog', { name: 'Make a task' });
  await expect(offer.getByRole('textbox', { name: 'Task' })).toHaveValue('Could you send me the headcount?');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'task-light.png') }); await shell().emulateMedia({ colorScheme: 'dark' }); await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'task-dark.png') }); }
  await offer.getByRole('button', { name: 'Add to Tasks' }).click();
  await expect(offer.getByRole('status')).toContainText('Added');
  expect(await tasks()).toMatch(new RegExp(`Could you send me the headcount\\?.*${iso(DAY)}`));
  await offer.getByRole('button', { name: 'Undo' }).click();
  await expect(offer.getByRole('button', { name: 'Add to Tasks' })).toBeVisible();
  expect(await tasks()).not.toContain('headcount');
  await offer.getByRole('button', { name: 'Add to Tasks' }).click();
  await offer.getByRole('button', { name: 'Show in Tasks' }).click();
  await onApp(shell(), 'Tasks');
});

test('a deadline in an email’s own page is found, and any email can be made a task from its menu', async () => {
  await page().getByRole('option', { name: /Forms/ }).click();
  const frame = page().locator('iframe.mail-html').contentFrame();
  await expect(frame.locator('.mobius-time')).toHaveText(['by', ` ${weekday(DAY)}`]);
  await frame.getByRole('button').click();
  const offer = shell().getByRole('dialog', { name: 'Make a task' });
  await expect(offer.getByRole('textbox', { name: 'Task' })).toHaveValue('Please sign the form');
  await shell().keyboard.press('Escape');
  await expect(offer).toHaveCount(0);
  await page().getByRole('option', { name: /Motor call/ }).click();
  await page().getByRole('button', { name: 'More for this email' }).click();
  await shell().getByRole('menuitem', { name: 'Make a task…' }).click();
  await expect(offer.getByRole('textbox', { name: 'Task' })).toHaveValue('Motor call');
});

test('an event is made from the email’s menu or the list’s, and no day is guessed when it names none', async () => {
  await page().getByRole('option', { name: /Motor call/ }).click();
  await expect(page().getByRole('article')).toContainText('Axion can do');
  await page().locator('.mail-email-more').click();
  await shell().getByRole('menuitem', { name: 'Make an event…' }).click();
  const glance = shell().getByRole('dialog');
  await expect(glance.getByRole('textbox', { name: 'Event name' })).toHaveValue('Motor call with Sam');
  await expect(glance.getByRole('status')).toHaveText('You’re free');
  if (process.env['MOBIUS_SCREENS']) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env['MOBIUS_SCREENS'], 'event-from-more.png') }); }
  await glance.getByRole('button', { name: 'Add to Calendar' }).click();
  await expect(glance.getByRole('status')).toHaveText('Added');
  expect(await events()).toEqual([expect.objectContaining({ title: 'Motor call with Sam', start: `${iso(DAY)}T10:00`, end: `${iso(DAY)}T10:30` })]);
  await shell().keyboard.press('Escape');
  await expect(glance).toHaveCount(0);

  // From the list, on another email: it opens there. This one names no day, so one is asked for.
  await page().getByRole('option', { name: /Hello from Ola/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Make an event…' }).click();
  await expect(page().getByRole('article')).toContainText('see you around');
  await expect(glance.getByRole('button', { name: 'Add to Calendar' })).toBeDisabled();
  if (process.env['MOBIUS_SCREENS']) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env['MOBIUS_SCREENS'], 'event-no-day.png') }); }
  await glance.getByRole('button', { name: /When|Choose a day/ }).click();
  await shell().getByRole('textbox', { name: 'Type a date' }).fill(iso(DAY));
  await shell().keyboard.press('Enter');
  await glance.getByRole('button', { name: 'Add to Calendar' }).click();
  await expect(glance.getByRole('status')).toHaveText('Added');
  expect((await events()).map((e) => e.start)).toContain(`${iso(DAY)}T09:00`);
  await shell().keyboard.press('Escape');
  await expect(glance).toHaveCount(0);

  // Only a day is named: it is that whole day, until a time is wanted.
  await page().getByRole('option', { name: /Workshop days/ }).first().click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Make an event…' }).click();
  await expect(glance.getByRole('checkbox', { name: 'All day' })).toBeChecked();
  if (process.env['MOBIUS_SCREENS']) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env['MOBIUS_SCREENS'], 'event-all-day.png') }); }
  await glance.getByRole('button', { name: 'Add to Calendar' }).click();
  await expect(glance.getByRole('status')).toHaveText('Added');
  expect(await events()).toContainEqual(expect.objectContaining({ title: 'Workshop days with Ruth', start: iso(DAY), allDay: true }));
  await shell().keyboard.press('Escape');
  await expect(glance).toHaveCount(0);

  // Asked for and not wanted after all: Cancel, or Escape.
  await page().getByRole('option', { name: /Terrace lunch/ }).first().click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Make an event…' }).click();
  await glance.getByRole('button', { name: 'Cancel' }).click();
  await expect(glance).toHaveCount(0);
  await page().getByRole('option', { name: /Hello from Ola/ }).first().click();
  await expect(page().getByRole('article')).toContainText('see you around');

  // With a forward of it being written over it, the email comes back, and the form with it.
  await shell().keyboard.press('f');
  await expect(page().getByRole('textbox', { name: 'Subject' })).toBeVisible();
  await page().getByRole('option', { name: /Hello from Ola/ }).first().click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Make an event…' }).click();
  await expect(page().getByRole('article')).toContainText('see you around');
  await expect(glance.getByRole('button', { name: /Add to Calendar|Show in Calendar/ })).toBeVisible();
});

test('a message the server won’t take says so in whatever app is open, and leads to its draft', async () => {
  // The engine looks for what is due once a minute.
  test.setTimeout(180_000);
  const id = await shell().evaluate(async () => {
    const mail = window.mobius.mail!;
    await mail.saveDraft({ to: 'sam@example.com', subject: 'Ten packs', body: 'Yes.' });
    return ((await mail.drafts()) as { id: string; subject: string }[]).find((d) => d.subject === 'Ten packs')!.id;
  });
  await servers.close();
  // Send later, whose time has come: the engine sends it, and finds nobody there.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Files');
  await shell().keyboard.press('Enter');
  await onApp(shell(), 'Files');
  await shell().evaluate((id) => window.mobius.mail!.schedule!(id, Date.now() + 1500), id);
  const said = shell().locator('.ui-undo');
  await expect(said).toContainText('“Ten packs” wasn’t sent: ', { timeout: 130_000 });
  await expect(said).toContainText('It’s in Drafts.');
  if (process.env['MOBIUS_SCREENS']) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env['MOBIUS_SCREENS'], 'not-sent.png') }); }
  // The server's own words are behind Details, with the way to the draft.
  await said.getByRole('button', { name: 'Details' }).click();
  const words = shell().getByRole('dialog', { name: 'What the mail server said' });
  await expect(words).toContainText(/refused|onnection/);
  await words.getByRole('button', { name: 'Open draft' }).click();
  await onApp(shell(), 'Mail');
  await expect(page().getByRole('textbox', { name: 'Subject' })).toHaveValue('Ten packs');
});

test('lines picked in an email go into a document as a list, a line the mail broke whole again', async () => {
  const where = shell().getByRole('dialog', { name: /^Use .* in$/ });
  const menu = shell().getByRole('menu', { name: 'Selected words' });
  await page().getByRole('option', { name: /Terrace lunch/ }).click();
  const text = page().getByRole('article').locator('.mail-text');
  // With nothing picked there is no menu of ours.
  await text.click({ button: 'right', position: { x: 20, y: 10 } });
  await expect(menu).toHaveCount(0);
  await page().getByRole('option', { name: /Brackets and boards/ }).click();
  await expect(text).toContainText('418 Alder Street');
  const pick = async (el: import('@playwright/test').Locator) => {
    await el.evaluate((e) => { const r = e.ownerDocument.createRange(); r.selectNodeContents(e); const s = e.ownerDocument.getSelection()!; s.removeAllRanges(); s.addRange(r); });
    await el.dispatchEvent('contextmenu', { clientX: 30, clientY: 12, bubbles: true, cancelable: true });
  };
  await pick(text);
  await menu.getByRole('menuitem', { name: 'Use in…' }).click();
  await expect(where).toBeVisible();
  await where.getByRole('button', { name: 'A new document' }).click();
  const items = shell().getByRole('textbox', { name: 'Document text' }).locator('li');
  await expect(items).toHaveText(['Hi Ana,', `Can we also meet at the cafe on ${weekday(DAY)} at 10:00 AM to measure? The address is 418 Alder Street, Seattle.`, 'Thanks,', 'Jonas']);
});

test('a new document made of an email says its subject once, as its title', async () => {
  await page().getByRole('option', { name: /Hello from Ola/ }).click();
  await page().getByRole('button', { name: 'More for this email' }).click();
  await shell().getByRole('menuitem', { name: 'Use in…' }).click();
  await shell().getByRole('dialog', { name: /^Use/ }).getByRole('button', { name: 'A new document' }).click();
  const doc = shell().getByRole('textbox', { name: 'Document text' });
  await expect(doc).toContainText('see you around.');
  await expect(doc.getByRole('heading')).toHaveText(['Hello from Ola']);
});

test('lines picked in an email with its own look open the same menu, and a press in the email closes it', async () => {
  const menu = shell().getByRole('menu', { name: 'Selected words' });
  await page().getByRole('option', { name: /Forms/ }).click();
  const frame = page().frameLocator('iframe.mail-html');
  const line = frame.getByText(/Please sign the form/);
  await line.click({ clickCount: 3 });
  await line.click({ button: 'right' });
  await expect(menu).toBeVisible();
  const at = (await menu.boundingBox())!, box = (await line.boundingBox())!;
  expect(Math.abs(at.x - (box.x + box.width / 2))).toBeLessThan(200);
  if (process.env['SHOTS']) await shell().screenshot({ path: '/tmp/shots/mail-lines.png' });
  await line.click({ position: { x: 4, y: 4 } });
  await expect(menu).toHaveCount(0);
  await line.click({ clickCount: 3 });
  await line.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Use in…' }).click();
  await expect(shell().getByRole('dialog', { name: /^Use “Hello\. Please sign/ })).toBeVisible();
});
