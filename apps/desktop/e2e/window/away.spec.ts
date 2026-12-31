import { expect, test } from '@playwright/test';
import path from 'node:path';
import { launch, resizeWindow, startFixture, toDesk, type Fixture, type Launched } from '../harness';
import { startMailServers, type MailFixture } from '../mail-fixture';
import { says, startModel, type ModelFixture } from '../model-fixture';

/** While you were away (docs/design/desk.md), with the real host: what is ready and when the person was last here are put in the window's own store. */
let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let servers: MailFixture | undefined;
test.beforeEach(async () => { fixture = await startFixture(); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await model.close(); await fixture.close(); await servers?.close(); servers = undefined; });

const shell = () => mobius!.shell;
const desk = () => shell().getByRole('region', { name: 'The Desk' });
const card = () => desk().getByRole('group', { name: 'While you were away' });
const needs = () => desk().getByRole('region', { name: 'Needs you' });
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  for (const colorScheme of ['light', 'dark'] as const) {
    await shell().emulateMedia({ colorScheme });
    await shell().waitForTimeout(500);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `away-${name}-${colorScheme}.png`) });
  }
  await shell().emulateMedia({ colorScheme: null });
};

/** Mobius as it is when the person comes back after `hours`. */
async function back(hours: number) {
  model = await startModel([says(['The packs fit. Two need a longer cable.'])]);
  mobius = await launch(fixture.origin + '/', { desk: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await toDesk(shell());
  await shell().evaluate(async () => {
    const hour = 3_600_000, now = Date.now();
    const sent = await window.mobius.agent.send('away-1', 'Check that the packs fit');
    if (!sent.ok) throw new Error(sent.error);
    window.localStorage.setItem('mobius.background', JSON.stringify([{ conversation: 'away-1', ask: 'Check that the packs fit', at: now - 3 * hour }]));
    const base = { until: now + 1e9, ref: {}, source: '', about: 'dana', aboutLabel: 'Dana' }, body = 'Thursday at 2 works for me. I’ll bring the drawings.\n\nAna';
    window.localStorage.setItem('mobius.foresight', JSON.stringify({
      ready: [
        { ...base, at: now - hour, id: 'fs-1', key: '1', kind: 'question', title: 'Reply to Dana', why: 'Written, for Thursday at 2', from: 'From Dana’s email', written: body, work: { type: 'mail', to: 'dana@example.com', cc: '', subject: 'Thursday', replyTo: null, body } },
        { ...base, at: now - 9 * hour, id: 'fs-2', key: '2', kind: 'rose', title: 'Note to Veltro Cloud', why: 'It went from $12 to $18', from: 'From your payments', written: 'Hello', work: { type: 'mail', to: '', cc: '', subject: 'Price', replyTo: null, body: 'Hello' } },
      ],
      waiting: [], made: { day: '', count: 0 }, looked: [], leaves: [], discards: [], rewrites: [], last: null,
    }));
    await window.mobius.preferences.set({ foresight: 'on' });
  });
  await expect.poll(() => model.requests.length).toBeGreaterThan(0);
  await expect.poll(() => shell().evaluate(async () => (await window.mobius.agent.conversations()).find((c) => c.id === 'away-1')?.activity ?? '')).not.toBe('working');
  if (servers) {
    const problem = await shell().evaluate(async ({ imap, smtp }) => {
      const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
      return 'message' in done ? done.message : null;
    }, { imap: servers.imapPort, smtp: servers.smtpPort });
    expect(problem).toBeNull();
  }
  await shell().evaluate((hours) => { window.localStorage.setItem('mobius.away', 'null'); window.localStorage.setItem('mobius.here', String(Date.now() - hours * 3_600_000)); }, hours);
  await shell().reload();
  await toDesk(shell());
  await shell().mouse.move(300, 700);
  await shell().mouse.move(320, 710);
}

test('what happened in two hours or more is one card, what needs a yes is opened before it is sent, and the rest goes to Needs you', async () => {
  await back(4);
  await expect(card()).toBeVisible({ timeout: 15_000 });
  await expect(card().getByText('One thing needs a yes')).toBeVisible();
  const rows = card().getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Reply to Dana');
  await expect(rows.last()).toContainText('Check that the packs fit');
  // Said once: the older one is where it was, and these are not under Needs you as well.
  await expect(needs()).toContainText('Note to Veltro Cloud');
  await expect(needs()).not.toContainText('Reply to Dana');
  await shot('card');
  // The words are there before Send is.
  await expect(card().getByRole('button', { name: /^Send/ })).toHaveCount(0);
  await card().getByRole('button', { name: 'Read: Reply to Dana' }).click();
  await expect(card().getByText('Thursday at 2 works for me.')).toBeVisible();
  await expect(card().getByRole('button', { name: 'Send: Reply to Dana' })).toBeVisible();
  await shot('open');
  // Looked at in full and changed there, it is still the person's to send.
  await card().getByRole('button', { name: 'Edit: Reply to Dana' }).click();
  await shell().getByRole('textbox', { name: 'Reply to Dana' }).fill('Friday is better for me.');
  await shell().keyboard.press('Escape');
  await expect(card().getByText('Friday is better for me.')).toBeVisible();
  // Done: what is left goes to Needs you, and stays there after a restart.
  await card().getByRole('button', { name: 'Done with While you were away' }).click();
  await expect(card()).toHaveCount(0);
  await expect(needs()).toContainText('Reply to Dana');
  await expect(needs()).toContainText('Check that the packs fit');
  await shell().reload();
  await toDesk(shell());
  await shell().mouse.move(300, 700);
  await expect(needs()).toContainText('Reply to Dana');
  await expect(card()).toHaveCount(0);
});

test('an hour away brings no card', async () => {
  await back(1);
  await expect(needs()).toContainText('Reply to Dana', { timeout: 15_000 });
  await expect(card()).toHaveCount(0);
});

test('a reply is sent from the card only by Send, after a moment to take it back', async () => {
  servers = await startMailServers('app-pass', []);
  await back(4);
  await card().getByRole('button', { name: 'Read: Reply to Dana' }).click({ timeout: 15_000 });
  await card().getByRole('button', { name: 'Send: Reply to Dana' }).click();
  await expect(shell().getByText('Sending “Reply to Dana”')).toBeVisible();
  await expect(shell().getByRole('button', { name: 'Undo' })).toBeVisible();
  expect(servers.sent).toEqual([]);
  await expect(card()).not.toContainText('Reply to Dana');
  await expect.poll(() => servers!.sent.length, { timeout: 20_000 }).toBe(1);
  expect(servers.sent[0]).toContain('dana@example.com');
});
