import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, resizeWindow, startFixture, toDesk, type Fixture, type Launched } from '../../harness';
import { startMailServers } from '../../mail-fixture';
import { startModel, type ModelFixture } from '../../model-fixture';

/** Contacts with the Desk on (docs/design/contacts-app.md): the calm card, what is between you, and who was used lately. */
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture;
let userData: string;
const put = (at: string, text: string) => { const to = path.join(userData, 'workspace', at); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); };
const card = (id: string, lines: string[]) => put(`contacts/Contacts/${id}.vcf`, ['BEGIN:VCARD', 'VERSION:3.0', `UID:${id}`, ...lines, 'END:VCARD', ''].join('\r\n'));
const two = (n: number) => String(n).padStart(2, '0');
const day = (days: number) => { const d = new Date(Date.now() + days * 86_400_000); return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`; };

test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-contacts-desk-'));
  card('priya', ['FN:Priya Nair', 'ORG:Northway', 'TITLE:Program lead', 'EMAIL;TYPE=work:priya@northway.example', 'TEL;TYPE=cell:+44 7700 900123', 'BDAY:1990-03-12', 'NOTE:Takes tea, not coffee', 'CATEGORIES:Work']);
  card('sam', ['FN:Sam Okafor', 'ORG:Northway', 'TITLE:Test engineer', 'EMAIL:sam@okafor.example', 'CATEGORIES:Work']);
  card('aisha', ['FN:Aisha Rahman', 'ORG:Rahman Design', 'TITLE:Founder', 'EMAIL:aisha@rahman.example', 'CATEGORIES:Friends']);
  card('mei', ['FN:Mei Tanaka', `BDAY:--${day(0).slice(4)}`]);
  card('jonas', ['FN:Jonas Berg', 'EMAIL:jonas@berg.example']);
  const ics = (uid: string, title: string, at: string, end: string) => ['BEGIN:VEVENT', `UID:${uid}`, `SUMMARY:${title}`, `DTSTART:${at}`, `DTEND:${end}`, 'ATTENDEE;CN=Priya Nair;PARTSTAT=ACCEPTED:mailto:priya@northway.example', 'END:VEVENT'];
  put('calendar/Personal.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN', ...ics('one', 'One to one', `${day(1)}T150000`, `${day(1)}T153000`), ...ics('review', 'Design review', `${day(-4)}T100000`, `${day(-4)}T110000`), 'END:VCALENDAR', ''].join('\r\n'));
  put('docs/Documents/Build plan.md', '# Build plan\n\nThe second build. Priya Nair signs it off.\n');
  put('docs/Documents/Other plan.md', '# Other plan\n\nPriya and Mr Nair were not here.\n');
  put('tasks/Kestrel P2.md', '# Kestrel P2\n\n- [ ] Bring the torque spec sheet to Priya Nair\n- [ ] Order paint\n');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});
const shell = (): Page => mobius!.shell;
const app = () => shell().locator('.ct-view');
const people = () => app().getByRole('listbox', { name: 'People' });
const bar = () => shell().getByRole('toolbar', { name: 'Tools' });
const person = (name: string) => app().getByRole('article', { name });
const between = (name = 'Priya Nair') => person(name).getByRole('region', { name: 'Between you' });
const desk = () => shell().getByRole('region', { name: 'The Desk' });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `contacts-desk-${name}.png`) }); } };
const contacts = async () => {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).first().fill('Contacts');
  await shell().getByRole('option', { name: /^Contacts/ }).first().click();
  await expect(people().getByRole('option')).toHaveCount(5, { timeout: 15_000 });
};
/** A direct chat with Priya, on a service made up here. */
const chats = () => shell().evaluate(() => {
  const at = Date.now() - 3_600_000;
  const channels = [{ id: 'D1', account: 's', name: 'Priya Nair', kind: 'direct' as const, unread: 0, mentions: 0, last: at }];
  window.mobius.messages = {
    accounts: async () => [{ id: 's', service: 'slack', name: 'Northway', status: 'ready' }], channels: async () => channels,
    history: async () => [{ id: 'm1', channel: 'D1', author: { id: 'p', name: 'Priya Nair' }, text: 'See you Thursday.', at }],
    send: async () => { throw new Error('nothing is sent here'); }, markRead: async () => undefined, onChanged: () => () => undefined,
  } as unknown as typeof window.mobius.messages;
});
async function start(): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, desk: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await toDesk(shell());
  await expect(desk()).toBeVisible();
}

test('the card has Message first, then what is between you, each thing opening where it is', async () => {
  const raw = ['From: Priya Nair <priya@northway.example>', 'To: ada@example.com', 'Subject: P2 build dates', `Date: ${new Date(Date.now() - 7_200_000).toUTCString()}`, 'Message-ID: <p2@northway.example>', '', 'Can we hold the 14th?', ''].join('\r\n');
  const servers = await startMailServers('app-pass', [{ uid: 7, flags: '', raw }]);
  try {
    await start();
    await chats();
    await shell().evaluate(async ({ imap, smtp }) => {
      const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ada@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
      if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
      await window.mobius.mail!.sync(null);
    }, { imap: servers.imapPort, smtp: servers.smtpPort });
    await contacts();
    // The chat was an hour ago, so Priya is first, and open; everyone else follows from A to Z.
    await expect(people().getByRole('option').first()).toHaveAccessibleName(/Priya Nair/);
    await expect(app().locator('.ct-group')).toHaveText(['Lately', 'Everyone']);
    await expect(people().getByRole('option', { name: /Mei Tanaka/ })).toContainText('Birthday today');
    const ways = person('Priya Nair').getByRole('group', { name: 'Reach them' }).getByRole('button');
    await expect(ways).toHaveText(['Message', 'Call', 'Email', 'Meet']);
    // Only what is surely theirs: not the document that has both names apart.
    await expect(between().getByRole('button')).toHaveCount(5);
    for (const words of ['P2 build dates', 'One to one', 'Bring the torque spec sheet', 'Build plan', 'Design review']) await expect(between()).toContainText(words);
    await expect(between()).toContainText('Tomorrow, 30 minutes');
    await expect(between()).not.toContainText('Other plan');
    await expect(person('Priya Nair').getByRole('region', { name: 'Details' })).toContainText('Takes tea, not coffee');
    await shot('card');
    await shell().emulateMedia({ colorScheme: 'dark' });
    await shot('dark');
    await shell().emulateMedia({ colorScheme: 'light' });
    // Each opens where it is, and Contacts is as it was on the way back.
    await between().getByRole('button', { name: /Build plan/ }).click();
    await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('signs it off');
    await contacts();
    await between().getByRole('button', { name: /torque spec/ }).click();
    await expect(shell().getByRole('heading', { name: 'Kestrel P2' }).first()).toBeVisible();
    await contacts();
    await between().getByRole('button', { name: /P2 build dates/ }).click();
    await expect(shell().getByText('Can we hold the 14th?').first()).toBeVisible();
    await contacts();
    await between().getByRole('button', { name: /One to one/ }).click();
    await expect(shell().getByRole('dialog').or(shell().getByRole('complementary')).getByText('One to one').first()).toBeVisible();
    await contacts();
    await ways.first().click();
    await expect(shell().getByRole('log').getByText('See you Thursday.')).toBeVisible();
  } finally { await servers.close(); }
});

test('nothing Contacts can do is lost: search, places, edit, share, move and delete each have a place', async () => {
  await start();
  await contacts();
  // Met four days ago.
  await expect(people().getByRole('option').first()).toHaveAccessibleName(/Priya Nair/);
  await people().getByRole('option', { name: /Jonas Berg/ }).click();
  // With no chat and no number, Email is the main one.
  await expect(person('Jonas Berg').getByRole('group', { name: 'Reach them' }).getByRole('button')).toHaveText(['Email', 'Meet']);
  await shell().keyboard.press('Control+f');
  await shell().keyboard.type('north');
  await expect(people().getByRole('option')).toHaveCount(2);
  await app().getByRole('button', { name: 'Close search' }).click();
  await expect(people().getByRole('option')).toHaveCount(5);
  await bar().getByRole('button', { name: 'Search contacts' }).click();
  await expect(app().getByRole('searchbox', { name: 'Search contacts' })).toBeFocused();
  await app().getByRole('button', { name: 'Close search' }).click();
  const menu = async (row: string | RegExp) => { await expect(shell().getByRole('menu')).toHaveCount(0); await shell().locator('.one-name button').click(); await shell().getByRole('menuitem', { name: row }).or(shell().getByRole('menuitemcheckbox', { name: row })).first().click(); };
  await shell().locator('.one-name button').click();
  await shot('name-menu');
  await expect(shell().getByRole('menu')).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(shell().locator('.one-name button')).toBeFocused();
  await menu('Friends');
  await expect(people().getByRole('option')).toHaveCount(1);
  await expect(app().getByRole('heading', { name: 'Friends' })).toBeVisible();
  await app().locator('.ct-place').getByRole('button', { name: 'Everyone' }).click();
  await expect(people().getByRole('option')).toHaveCount(5);
  // The address books and the rest open over the page, from the same menu.
  await menu(/Address books/);
  await expect(shell().getByRole('dialog', { name: /Address book/ }).getByRole('button', { name: /^Birthdays soon/ })).toBeVisible();
  await shell().keyboard.press('Escape');
  await people().getByRole('option', { name: /Sam Okafor/ }).click();
  await shell().getByRole('button', { name: 'Edit', exact: true }).click();
  // Beside an open thread the form has little room: its fields go under each other, and none runs past its edge.
  const form = app().getByRole('form', { name: 'Edit Sam Okafor' });
  await form.evaluate((f) => { f.style.width = '260px'; });
  expect(await form.evaluate((f) => [...f.querySelectorAll('input, select, textarea')].filter((i) => i.getBoundingClientRect().right > f.getBoundingClientRect().right + 1).length)).toBe(0);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'ct-narrow.png') });
  await form.evaluate((f) => { f.style.width = ''; });
  await app().getByRole('form', { name: 'Edit Sam Okafor' }).getByRole('textbox', { name: 'Nickname' }).fill('Sammy');
  await app().getByRole('button', { name: 'Save' }).click();
  await expect(person('Sam Okafor')).toContainText('“Sammy”');
  await shell().getByRole('button', { name: 'Share', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Save this card as a file' }).click();
  await expect(app().getByRole('status')).toContainText(/Saved 1 contact as .*Sam Okafor.*\.vcf/);
  await person('Sam Okafor').getByRole('button', { name: 'More for this contact' }).click();
  await shell().getByRole('menuitem', { name: 'Delete' }).click();
  await shell().getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect(people().getByRole('option')).toHaveCount(4);
  await shell().getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(people().getByRole('option')).toHaveCount(5);
  // Several chosen: the bar has what is for all of them.
  await people().getByRole('option', { name: /Aisha/ }).click();
  await people().getByRole('option', { name: /Jonas/ }).click({ modifiers: ['Control'] });
  await expect(bar()).toContainText('2 chosen');
  await expect(bar().getByRole('button', { name: 'Merge 2 into one' })).toBeVisible();
});

test('someone emailed from their card is among the ones used lately the next time', async () => {
  await start();
  await contacts();
  await people().getByRole('option', { name: /Sam Okafor/ }).click();
  await person('Sam Okafor').getByRole('button', { name: 'Meet with Sam Okafor' }).click();
  await expect(shell().getByRole('combobox', { name: 'Invite' })).toHaveValue('Sam Okafor <sam@okafor.example>');
  await shell().reload();
  await expect(shell().locator('.app')).toBeVisible({ timeout: 15_000 });
  await contacts();
  await expect(app().locator('.ct-group')).toHaveText(['Lately', 'Everyone']);
  await expect(people().getByRole('option').first()).toHaveAccessibleName(/Sam Okafor/);
});

test('in a small window the list and the card take turns', async () => {
  await start();
  await contacts();
  await resizeWindow(mobius!.app, 1000, 760);
  await shot('1000');
  // With room for both, the list folds away; finding someone brings it back, and it stays folded after.
  await shell().getByRole('button', { name: 'Hide the list' }).click();
  await expect(people()).toBeHidden();
  await shot('folded');
  await shell().keyboard.press('Control+f');
  await expect(people()).toBeVisible();
  await shell().getByRole('button', { name: 'Close search' }).click();
  await expect(people()).toBeHidden();
  await shell().getByRole('button', { name: 'Show the list' }).click();
  await expect(people()).toBeVisible();
  await resizeWindow(mobius!.app, 640, 760);
  await expect(people()).toBeVisible();
  await expect(app().getByRole('article')).toHaveCount(0);
  await shot('small-list');
  await people().getByRole('option', { name: /Priya Nair/ }).click();
  await expect(person('Priya Nair')).toBeVisible();
  await expect(people()).toBeHidden();
  await expect(between()).toBeVisible();
  await shot('small-card');
  await app().getByRole('button', { name: 'People', exact: true }).click();
  await expect(people()).toBeVisible();
  // The keys go down the list without leaving it; Enter shows the card.
  await people().focus();
  await shell().keyboard.press('ArrowDown');
  await expect(people()).toBeVisible();
  await shell().keyboard.press('Enter');
  await expect(person('Aisha Rahman')).toBeVisible();
});
