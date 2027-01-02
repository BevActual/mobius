import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { deskOn } from './mail-place';
import { startMailServers, type MailFixture } from '../../mail-fixture';

/** An email asks for a talk: the event, the tasks and the answer are made from it. */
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
    { uid: 7, flags: '', raw: mail('r1', 'Ruth Ellis <ruth@example.com>', 'Show us the first round?', 'text/plain', `Hi Ana,\r\n\r\nCould you show your notes to the team? Twenty minutes is\r\nenough. ${weekday(DAY)} at 10 works for us, or ${weekday(at(4))} after 3.\r\n\r\nPlease bring:\r\n- a short deck\r\n- one picture of a fix\r\n- a clip of it working\r\n\r\nAnd could you send me the deck by ${weekday(at(2))} evening?\r\n\r\nThanks,\r\nRuth`) },
  ]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-request-'));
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

const tasks = async () => {
  const dir = path.join(userData, 'workspace', 'tasks');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n') : '';
};
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}.png`) }); } };

test('a request by email becomes an event of its length, tasks by their lines, and an answer that is said at once', async () => {
  await page().getByRole('option', { name: /first round/ }).click();
  const article = page().getByRole('article');
  const card = shell().getByRole('dialog');

  // "After 3" is a time to press too, and the card's time can be changed.
  await article.getByRole('button', { name: `${weekday(at(4))} after 3` }).click();
  await expect(card.getByRole('combobox', { name: 'Starts' })).toHaveValue(/3:00/);
  await expect(card.getByRole('combobox', { name: 'Ends' })).toHaveValue(/3:20/);
  await shell().keyboard.press('Escape');
  await article.getByRole('button', { name: `${weekday(DAY)} at 10` }).click();
  await expect(card.getByRole('combobox', { name: 'Ends' })).toHaveValue(/10:20/);
  await shot('request-event');
  await card.getByRole('combobox', { name: 'Starts' }).fill('10:30');
  await card.getByRole('combobox', { name: 'Starts' }).press('Enter');
  await expect(card.getByRole('combobox', { name: 'Ends' })).toHaveValue(/10:50/);
  await card.getByRole('button', { name: 'Add to Calendar' }).click();
  await expect(card.getByRole('status')).toHaveText('Added');
  expect((await events()).map((e) => [e.start.slice(11, 16), e.end.slice(11, 16)])).toEqual([['10:30', '10:50']]);
  await shell().keyboard.press('Escape');

  // The three lines chosen are three tasks.
  const box = await article.locator('.mail-text').evaluate((pre) => {
    const node = [...pre.childNodes].flatMap((n) => [n, ...n.childNodes]).find((n) => n.nodeType === 3 && n.nodeValue!.includes('- a short deck'))!;
    const text = node.nodeValue!, range = document.createRange(), last = '- a clip of it working';
    range.setStart(node, text.indexOf('- a short deck'));
    range.setEnd(node, text.indexOf(last) + last.length);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    const r = range.getClientRects()[0]!;
    return { x: r.left + 20, y: r.top + r.height / 2 };
  });
  await shell().mouse.click(box.x, box.y, { button: 'right' });
  await shot('request-lines');
  await shell().getByRole('menuitem', { name: 'Make 3 tasks' }).click();
  await expect(shell().getByText('3 tasks added to Inbox')).toBeVisible();
  expect(await tasks()).toMatch(/a short deck[\s\S]*one picture of a fix[\s\S]*a clip of it working/);

  await article.getByRole('button', { name: `by ${weekday(at(2))}` }).click();
  await expect(card.getByRole('textbox', { name: 'Task' })).toHaveValue('Send the deck');
  await shell().keyboard.press('Escape');

  // An empty line in the answer is one line high, and once it has gone the email says so.
  await article.getByRole('button', { name: /^Reply to/ }).click();
  const words = article.getByRole('textbox', { name: 'Message' });
  await words.click();
  await shell().keyboard.type('Hi Ruth,');
  await shell().keyboard.press('Enter');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('That works.');
  const gap = await words.evaluate((el) => { const p = [...el.querySelectorAll('p')], r = p.map((x) => x.getBoundingClientRect()); return [p.length, (r.at(-1)!.top - r[0]!.top) / r[0]!.height]; });
  expect(gap[0]).toBe(3);
  expect(gap[1]).toBeCloseTo(2, 1);
  await shot('request-reply');
  await article.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(article.getByText(/^You wrote /)).toBeVisible({ timeout: 20_000 });
  await shot('request-answered');
});

test('Send waits for an address, and offers who is meant', async () => {
  await page().getByRole('option', { name: /first round/ }).click();
  await shell().keyboard.press('c');
  await shell().evaluate(() => { window.mobius.mail!.correspondents = async () => [{ email: 'ruth@example.com', name: 'Ruth Ellis', count: 1, lastMs: Date.now() }]; });
  const letter = page().getByRole('form', { name: 'New message' });
  const to = letter.getByRole('combobox', { name: 'To' });
  await to.fill('ruth');
  const send = letter.getByRole('button', { name: 'Send', exact: true });
  await expect(send).toBeDisabled();
  await expect(letter.locator('.mail-who')).toBeHidden();
  await letter.getByRole('textbox', { name: 'Subject' }).click();
  await expect(letter.locator('.mail-who')).toContainText('“ruth” is not an email address.');
  const later = letter.getByRole('button', { name: 'Send later' });
  await expect(later).toBeDisabled();
  await shot('request-who');
  await letter.getByRole('button', { name: 'Ruth Ellis <ruth@example.com>' }).click();
  await expect(to).toHaveValue('Ruth Ellis <ruth@example.com>');
  await expect(letter.locator('.mail-who')).toHaveCount(0);
  await expect(send).toBeEnabled();
  await expect(later).toBeEnabled();
});
