import { expect, test } from '@playwright/test';
import type { ChatChannel, ChatMessage } from '@mobius/shared';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, removeTestData, startFixture, type Fixture, type Launched } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

test.skip(process.env.MOBIUS_SHELL !== 'tauri', 'Messages is built in the Tauri shell');

/** Messages with the Desk on: one list with everyone in it, the box at the foot, and what can be done about an ask. */
let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-messages-desk-'));
  fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ installedApps: ['notes', 'tasks', 'calendar', 'mail', 'docs', 'browser', 'messages'] }));
  deskFrom(userData);
  fs.mkdirSync(path.join(userData, 'workspace', 'docs', 'Kestrel'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'docs', 'Kestrel', 'Torque spec sheet.md'), '# Torque spec sheet\n\nM8: 25 Nm\n');
  mobius = await launch('about:blank', { userData, openMobius: false, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  // A Slack workspace, a Matrix account and a team's chat, in place of the host's.
  await shell().evaluate(() => {
    const now = Date.now();
    const sent: string[] = [];
    (window as unknown as { sent: string[] }).sent = sent;
    const chat = (id: string, account: string, name: string, kind: ChatChannel['kind'], more: Partial<ChatChannel> = {}): ChatChannel => ({ id, account, name, kind, unread: 0, mentions: 0, ...more });
    const rooms = [
      chat('kestrel', 'x', 'kestrel-p2', 'channel', { last: now - 60_000, unread: 1, said: { by: 'Priya Nair', text: 'can you send the torque spec sheet' } }),
      chat('tom', 'w', 'Tom Okafor', 'direct', { last: now - 120_000, said: { me: true, text: 'photos look great' } }),
      chat('floor', 'w', 'build-floor', 'channel'),
      chat('climb', 'x', 'Saturday climbing', 'group', { last: now - 9 * 86_400_000 }),
      chat('ben', 'm', '@pb:team.example', 'direct', { last: now - 180_000, unread: 2 }),
    ];
    const said = (id: string, channel: string, name: string, text: string, at: number, me = false): ChatMessage => ({ id, channel, author: { id: name, name, ...(me ? { me: true } : {}) }, text, at });
    const talks: Record<string, ChatMessage[]> = {
      kestrel: [
        ...Array.from({ length: 30 }, (_, i) => said(`f${i}`, 'kestrel', 'Tom Okafor', `Line ${i}`, now - (60 - i) * 60_000 * 6)),
        said('1', 'kestrel', 'Ana Ruiz', 'I will ask them today.', now - 90_000, true),
        said('2', 'kestrel', 'Priya Nair', '@Ana can you send the torque spec sheet by the end of next month?', now - 60_000),
      ],
      floor: [said('b', 'floor', 'Lena Brandt', 'The dock is clear', now - 30_000)],
      tom: [said('t', 'tom', 'Tom Okafor', 'Can you do 3pm tomorrow?', now - 120_000)],
    };
    window.mobius.messages = {
      accounts: async () => [{ id: 'w', service: 'slack', name: 'Northway', status: 'ready' }, { id: 'x', service: 'matrix', name: 'matrix.org', status: 'ready' }, { id: 'm', service: 'matrix', name: 'Falcon', status: 'ready' }, { id: 'o', service: 'teams', name: 'Old place', status: 'signed-out' }],
      channels: async (account) => rooms.filter((r) => r.account === account),
      history: async (_account, channel) => talks[channel] ?? [],
      send: async (_account, channel, text) => { sent.push(text); return said(`s${sent.length}`, channel, 'Ana Ruiz', text, Date.now(), true); },
      sendFile: async (_account, channel, file) => { sent.push(file.name); return said(`s${sent.length}`, channel, 'Ana Ruiz', file.name, Date.now(), true); },
      markRead: async () => undefined,
      onChanged: () => () => undefined,
      teamPeople: async (account) => (account === 'm' ? { me: '@pa:team.example', people: [{ account: 'b', user: '@pb:team.example', name: 'Ben Okafor' }] } : { ok: false, message: 'Not a team.' }),
      makeChannel: async () => ({ ok: false, message: 'not here' }),
      startDirect: async () => ({ ok: false, message: 'not here' }),
    };
  });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Messages');
  await shell().keyboard.press('Enter');
  await expect(side()).toBeVisible();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const side = () => shell().getByRole('complementary', { name: 'Conversations' });
const names = () => side().locator('.msg-row-name');
const row = (name: string) => side().getByRole('button', { name, exact: true });
const box = (name: string) => shell().getByRole('textbox', { name: `Message ${name}`, exact: true });
const under = async (label: string) => { await shell().locator('.one-start button[aria-haspopup]').last().click(); await shell().getByRole('menuitemcheckbox', { name: label, exact: true }).or(shell().getByRole('menuitem', { name: label, exact: true })).click(); };
const sent = () => shell().evaluate(() => (window as unknown as { sent: string[] }).sent);

test('everyone is in one list, the latest first, with their newest words; the name’s menu shows some of them, and pinned ones come first', async () => {
  await expect(names()).toHaveText(['kestrel-p2', 'Tom Okafor', 'Ben Okafor', 'Saturday climbing', 'build-floor']);
  await expect(side().getByRole('navigation', { name: 'Accounts' })).toHaveCount(0);
  await expect(row('Tom Okafor')).toContainText('You: photos look great');
  // Where nothing is known of what was said, its account and service.
  await expect(row('build-floor')).toContainText('Northway · Slack');
  await expect(row('Ben Okafor')).toHaveAccessibleDescription(/Falcon · Team ?, 2 unread/);
  await expect(side().getByRole('status')).toContainText('Old place Signed out. Sign in again in Settings.');
  await expect(side().getByRole('button', { name: 'Add to Falcon' })).toBeVisible();
  // Read here, its newest words and its place are known.
  await row('build-floor').click();
  await expect(box('#build-floor')).toBeVisible();
  await expect(row('build-floor')).toContainText('Lena: The dock is clear');
  await expect(names().first()).toHaveText('build-floor');

  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'messages-desk.png') });
  await under('People');
  await expect(names()).toHaveText(['Tom Okafor', 'Ben Okafor']);
  await under('Unread');
  await expect(names()).toHaveText(['build-floor', 'Ben Okafor']);
  await under('Northway · Slack');
  await expect(names()).toHaveText(['build-floor', 'Tom Okafor']);
  await side().getByRole('button', { name: 'Show everyone' }).click();
  await expect(names()).toHaveCount(5);

  await row('Saturday climbing').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Pin to top' }).click();
  await expect(names().first()).toHaveText('Saturday climbing');
  await side().getByRole('searchbox', { name: 'Find a conversation' }).fill('okafor');
  await expect(names()).toHaveText(['Tom Okafor', 'Ben Okafor']);
});

test('under a message that asks for something: the file it names, sent once the person says so, and a task for its day with Undo', async () => {
  // Unread, so it opened by itself, its newest message and what is under it clear of the box at the foot.
  await expect(box('#kestrel-p2')).toBeVisible();
  const offers = shell().getByRole('group', { name: 'For Priya Nair’s message' });
  const clear = async () => { const [a, b] = [await offers.boundingBox(), await shell().locator('.messages-foot').boundingBox()]; return b!.y - (a!.y + a!.height); };
  await expect(offers.getByRole('button')).toHaveCount(2);
  await expect.poll(clear).toBeGreaterThan(0);
  // A longer box moves it up.
  await box('#kestrel-p2').fill('one\ntwo\nthree\nfour\nfive');
  await expect.poll(clear).toBeGreaterThan(0);
  await box('#kestrel-p2').fill('');

  await offers.getByRole('button', { name: /^Task for / }).click();
  await expect(shell().getByText(/^Added to Inbox, due /)).toBeVisible();
  await expect(offers.getByRole('button')).toHaveCount(1);
  await expect.poll(clear).toBeGreaterThan(0);
  await shell().getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(offers.getByRole('button')).toHaveCount(2);

  await offers.getByRole('button', { name: 'Send Torque spec sheet…' }).click();
  const ask = shell().getByRole('alertdialog', { name: 'Send Torque spec sheet?' });
  await expect(ask).toContainText('It goes to #kestrel-p2 on Matrix.');
  await ask.getByRole('button', { name: 'Cancel' }).click();
  expect(await sent()).toEqual([]);
  await offers.getByRole('button', { name: 'Send Torque spec sheet…' }).click();
  await ask.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(sent).toEqual(['Torque spec sheet.docx']);
  // Answered: nothing is offered under it any more.
  await expect(offers).toHaveCount(0);
});

test('a time asked for shows whether you are free, and the reply waits in the box; where files can’t be sent none is offered', async () => {
  await row('Tom Okafor').click();
  const offers = shell().getByRole('group', { name: 'For Tom Okafor’s message' });
  await expect(offers.getByRole('button')).toHaveText(['See if you’re free']);
  await offers.getByRole('button').click();
  await shell().getByRole('dialog', { name: 'Time for Tom Okafor' }).getByRole('button', { name: /^Reply/ }).click();
  await expect(box('Tom Okafor')).toHaveValue(/works for me|How about/);
  expect(await sent()).toEqual([]);
  await expect(shell().getByRole('button', { name: 'Send a file' })).toHaveCount(0);
  await box('Tom Okafor').press('Enter');
  await expect.poll(async () => (await sent()).length).toBe(1);
  await expect(offers).toHaveCount(0);
  await expect(row('Tom Okafor')).toContainText('You: ');
});
