import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { deskFrom, launch, removeTestData, startFixture, type Fixture, type Launched } from '../harness';
import { startMailServers, type FakeMessage, type MailFixture } from '../mail-fixture';
import { says, startModel, type ModelFixture } from '../model-fixture';
import { canPhone, phoneCode, RELAY, startPhone, type PhoneFixture } from '../phone-fixture';

/** The apps on a phone, the whole way (docs/design/phone.md): the built page, a relay, and the real host, window and mail. */
test.skip(!canPhone, 'needs a relay and the built page');

let fixture: Fixture, servers: MailFixture, model: ModelFixture, mobius: Launched | undefined, page: PhoneFixture, userData: string;
const SHOTS = process.env.MOBIUS_SCREENS;
const shot = async (name: string) => { if (SHOTS) { await page.phone.waitForTimeout(450); await page.phone.screenshot({ path: path.join(SHOTS, `phone-${name}.png`) }); } };
const now = Date.now();
const raw = (id: string, from: string, subject: string, hours: number, text: string, more: string[] = []) => [`From: ${from}`, 'To: Ana <ana@example.com>', `Subject: ${subject}`, `Message-ID: <${id}@example.com>`, `Date: ${new Date(now - hours * 3_600_000).toUTCString()}`, ...more, '', text, ''].join('\r\n');
const MAIL: FakeMessage[] = [
  { uid: 1, flags: '\\Seen', raw: raw('p1', 'Priya Nair <priya@example.com>', 'P2 build dates', 60, 'Do we have a week for the build yet?') },
  { uid: 2, flags: '', raw: raw('p2', 'Priya Nair <priya@example.com>', 'Re: P2 build dates', 9, 'Hi,\r\n\r\nCan you confirm the build week and send the plan to the team? I’d like to tell Northfield by Thursday.\r\n\r\nPriya', ['In-Reply-To: <p1@example.com>', 'References: <p1@example.com>']) },
  { uid: 3, flags: '\\Seen', raw: raw('v1', 'Veltro Cells <sales@veltro.example>', 'Quote: 8 × 60 kWh packs', 30, 'Six weeks from order to your dock. The price holds until Friday. Shall we book it?') },
  { uid: 4, flags: '', raw: raw('l1', 'Lena Brandt <lena@example.com>', 'Pallets are at Dock 2', 3, 'All four are in. Nothing to do on your side.') },
  { uid: 6, flags: '', raw: raw('r1', 'TAP <noreply@flytap.com>', 'Your booking LX7Q2M', 20, 'Your booking is confirmed. Total: EUR 240.00') },
];
const start = async () => { mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_PHONE_RELAY: RELAY } }); };

test.beforeEach(async () => {
  fixture = await startFixture();
  servers = await startMailServers('app-pass', MAIL);
  model = await startModel([says(['Yes, the week of January 11 is free.'])]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-phone-apps-'));
  deskFrom(userData);
  await start();
  page = await startPhone();
  await mobius!.shell.evaluate(async ({ imap, smtp }) => {
    const m = window.mobius, ok = <T>(v: T) => { if (v && typeof v === 'object' && 'ok' in v && v.ok === false) throw new Error(JSON.stringify(v)); return v as Exclude<T, { ok: false }>; };
    ok(await m.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp }));
    for (let i = 0; i < 40; i++) { const l = await m.mail!.list('inbox', 'all', ''); if (Array.isArray(l) && l.length === 5) break; await new Promise((r) => setTimeout(r, 200)); }
    const all = ok(await m.mail!.list('inbox', 'all', '')) as { id: string; subject: string }[];
    ok(await m.mail!.keepPlan!({ archive: [], todos: [], later: [], reply: all.filter((x) => /^Re: P2|^Quote/.test(x.subject)).map((x) => ({ id: x.id, from: '', subject: x.subject })) }));
    const d = new Date(), two = (n: number) => String(n).padStart(2, '0'), iso = (x: Date) => `${x.getFullYear()}-${two(x.getMonth() + 1)}-${two(x.getDate())}`, day = iso(d), yesterday = iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
    ok(await m.calendar!.add('Calendar', { title: 'Lunch with Sam', start: `${day}T23:00`, end: `${day}T23:45`, location: 'Canteen' }));
    ok(await m.tasks!.add('Inbox', 'Pay the parking fine', yesterday));
    ok(await m.tasks!.add('Inbox', 'Print the brackets', null, { when: day }));
    for (const [title, text] of [['Groceries', '- [ ] Oats\n- [ ] Lemons\n- [x] Candles'], ['Supplier notes', '8 × 60 kWh packs, six weeks from order to the dock. The price holds until Friday.'], ['Walk home', 'Ask Hollis if the sled can come on Sunday night.']]) {
      if (!(ok(await m.notes!.list()) as { name: string }[]).some((b) => b.name === 'Notes')) ok(await m.notes!.createNotebook('Notes'));
      const p = ok(await m.notes!.createPage('Notes', title!)) as { path: string; modified: number };
      ok(await m.notes!.save(p.path, `# ${title}\n\n${text}\n`, p.modified));
    }
    await m.projects!.create('Kestrel P2 build');
  }, { imap: servers.imapPort, smtp: servers.smtpPort });
});
test.afterEach(async () => { await page?.close(); await mobius?.close(); mobius = undefined; await model.close(); await servers.close(); await fixture.close(); removeTestData(userData); });

test('the everyday apps on a phone: read, answer, plan and write, and what waits when the computer is off', async () => {
  test.setTimeout(120_000);
  const { phone, origin } = page, code = await phoneCode(mobius!.shell);
  const back = (to: string) => phone.getByRole('button', { name: `Back to ${to}` }).filter({ visible: true }).click();
  const field = (name: string) => phone.getByRole('textbox', { name }).filter({ visible: true });
  const say = async (name: string, text: string) => { await field(name).fill(text); await phone.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).click(); };
  await phone.goto(origin + code);

  // The Desk: what needs an answer, today, and what to go on with.
  await expect(phone.getByRole('button', { name: 'Read: Reply to Veltro Cells' })).toBeVisible({ timeout: 20_000 });
  await expect(phone.getByRole('button', { name: /Lunch with Sam/ })).toBeVisible();
  await expect(phone.getByRole('button', { name: /Late.*Pay the parking fine/ })).toBeVisible();
  await shot('desk');
  await phone.getByRole('button', { name: 'All apps' }).click();
  await shot('apps');
  await phone.getByRole('button', { name: 'Mail', exact: true }).click();

  // Mail: what needs an answer first; a reply goes from the person's own account.
  await expect(phone.getByRole('region', { name: 'Needs an answer' }).getByRole('button')).toHaveCount(2);
  await expect(phone.getByRole('region', { name: 'Other mail' })).toContainText('Lena Brandt');
  await shot('mail');
  await phone.getByRole('button', { name: /Priya Nair/ }).click();
  await expect(phone.getByRole('paragraph').filter({ hasText: 'Can you confirm the build week' })).toBeVisible();
  await phone.getByRole('button', { name: 'Reply to Priya' }).click();
  await field('Reply to Priya Nair').fill('Hi Priya, the build is the week of January 11.');
  await shot('email');
  await phone.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(phone.getByText('Sent', { exact: true })).toBeVisible({ timeout: 20_000 });
  expect(servers.sent).toHaveLength(1);
  expect(servers.sent[0]).toMatch(/In-Reply-To: <p2@example\.com>/);
  await expect(phone.getByRole('region', { name: 'Needs an answer' }).getByRole('button')).toHaveCount(1, { timeout: 20_000 });
  // Archived, and back.
  await phone.getByRole('button', { name: /Lena Brandt/ }).click();
  await phone.getByRole('button', { name: 'Archive' }).click();
  await expect(phone.getByRole('button', { name: /Lena Brandt/ })).toHaveCount(0);
  await phone.getByRole('button', { name: 'Undo' }).click();
  await expect(phone.getByRole('button', { name: /Lena Brandt/ })).toBeVisible();
  await back('Desk');

  // Calendar and Tasks: a sentence adds, a press ticks.
  await phone.getByRole('button', { name: 'All apps' }).click();
  await phone.getByRole('button', { name: 'Calendar', exact: true }).click();
  await expect(phone.getByRole('button', { name: /Lunch with Sam Canteen|Lunch with Sam/ }).filter({ visible: true })).toBeVisible();
  await say('Lunch with Ana Friday at 1', 'Pick up the prints today at 22:00');
  await expect(phone.getByRole('button', { name: /Pick up the prints/ }).filter({ visible: true })).toBeInViewport();
  await shot('calendar');
  await phone.getByRole('button', { name: 'What is open' }).filter({ visible: true }).click();
  await shot('between');
  await phone.keyboard.press('Escape');
  await back('Desk');
  await phone.getByRole('button', { name: 'All apps' }).click();
  await phone.getByRole('button', { name: 'Tasks', exact: true }).click();
  await say('Call the bank tomorrow at 9', 'Order the cells');
  await expect(phone.getByRole('checkbox', { name: 'Order the cells' })).toBeVisible();
  await phone.getByRole('checkbox', { name: 'Print the brackets' }).click();
  await expect(phone.getByRole('region', { name: 'Done today' }).getByRole('checkbox', { name: 'Print the brackets' })).toBeChecked();
  await shot('tasks');
  await back('Desk');

  // Notes: written, ticked, changed.
  await phone.getByRole('button', { name: 'All apps' }).click();
  await phone.getByRole('button', { name: 'Notes', exact: true }).click();
  await say('Write a note', 'Harness, not loom');
  await expect(phone.getByRole('button', { name: /^Harness, not loom/ })).toBeVisible();
  await shot('notes');
  await phone.getByRole('button', { name: /^Groceries/ }).click();
  await phone.getByRole('checkbox', { name: 'Oats' }).click();
  await expect.poll(() => mobius!.shell.evaluate(async () => { const n = await window.mobius.notes!.read('Notes/Groceries.md'); return 'content' in n ? n.content : ''; })).toContain('- [x] Oats');
  await shot('note');
  await phone.getByRole('button', { name: 'Edit' }).click();
  await field('Groceries').fill('# Groceries\n\n- [ ] Tea');
  await phone.getByRole('button', { name: 'Save' }).click();
  await expect(phone.getByRole('checkbox', { name: 'Tea' })).toBeVisible();
  await back('Notes');
  await back('Desk');

  // Found from the Desk, and asked.
  await field('Find, open or ask').fill('Supplier');
  await expect(phone.getByRole('button', { name: /^Supplier notes/ }).first()).toBeVisible();
  await shot('find');
  await field('Find, open or ask').fill('Is the week of January 11 free?');
  await phone.getByRole('button', { name: /^Ask Mobius/ }).click();
  await expect(phone.getByText('Yes, the week of January 11 is free.')).toBeVisible({ timeout: 20_000 });
  await back('Desk');
  // Long enough for the copy to be filled.
  await expect.poll(() => phone.evaluate(async () => new Promise<number>((done) => { const r = indexedDB.open('mobius'); r.onsuccess = () => { const q = r.result.transaction('seen').objectStore('seen').getAllKeys(); q.onsuccess = () => { r.result.close(); done(q.result.filter((k) => /"email"/.test(String(k))).length); }; }; })), { timeout: 20_000 }).toBeGreaterThanOrEqual(3);

  // The computer goes off: the copy is here, and what is written waits.
  await mobius!.close({ keepUserData: true });
  await phone.reload();
  await expect(phone.getByText(/Your computer can’t be reached. This is from/)).toBeVisible({ timeout: 30_000 });
  await shot('off-desk');
  await phone.getByRole('button', { name: 'Read: Reply to Veltro Cells' }).click();
  await expect(phone.getByText('Six weeks from order to your dock.')).toBeVisible();
  await phone.getByRole('button', { name: 'Reply to Veltro' }).click();
  await field('Reply to Veltro Cells').fill('Please hold the price. The order comes today.');
  await phone.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(phone.getByText('Goes when you open Mobius here and your computer is on')).toBeVisible();
  await shot('off-email');
  await back('Desk');
  await expect(phone.getByText('Waiting', { exact: true })).toBeVisible();
  await phone.getByRole('button', { name: 'All apps' }).click();
  await phone.getByRole('button', { name: 'Tasks', exact: true }).click();
  await say('Call the bank tomorrow at 9', 'Ring the supplier');
  await expect(phone.getByText('Added when your computer is on')).toBeVisible();
  await back('Desk');
  expect(servers.sent).toHaveLength(1);

  // Back on: it goes, once.
  await start();
  await expect.poll(() => servers.sent.length, { timeout: 60_000 }).toBe(2);
  await expect(phone.getByText(/can’t be reached/)).toHaveCount(0, { timeout: 30_000 });
  await expect(phone.getByRole('button', { name: 'Read: Reply to Veltro Cells' })).toHaveCount(0);
  expect(await mobius!.shell.evaluate(async () => { const l = await window.mobius.tasks!.read('Inbox'); return 'tasks' in l ? l.tasks.filter((t) => t.text === 'Ring the supplier').length : -1; })).toBe(1);
  expect(servers.sent).toHaveLength(2);
});
