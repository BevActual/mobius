import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goTo, launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { startModel, type ModelFixture } from '../model-fixture';

/** Second look: what does not add up, before a message is sent or a document shared. */
let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;

// The Friday that "on Friday" means today (never today itself), with something on at 10:00.
const FRIDAY = new Date(); FRIDAY.setDate(FRIDAY.getDate() + ((5 - FRIDAY.getDay() + 7) % 7 || 7));
const day = `${FRIDAY.getFullYear()}-${String(FRIDAY.getMonth() + 1).padStart(2, '0')}-${String(FRIDAY.getDate()).padStart(2, '0')}`;
const ME = { name: 'Ana', email: 'ana@northway.example' }, PRIYA = { name: 'Priya Nair', email: 'priya@northway.example' };

const put = (p: string, text: string) => { const f = path.join(userData, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const mailFile = () => JSON.parse(fs.readFileSync(path.join(userData, 'mail/mail.json'), 'utf8')) as { drafts: { body: string; files?: { name: string }[] }[] };

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-look-'));
  put('workspace/docs/P2 build/Build brief.md', '# Build brief\n\nWhat everyone needs before the week starts.\n\n## Packs\n\nEight packs from Veltro for the build.\n\nThey go on the sled at Northfield.\n');
  put('workspace/sheets/P2 budget/Costs.csv', 'Item,Qty,Cost\nVeltro packs for the build,10,9000\nPaint,2,40\n');
  const stamp = day.replaceAll('-', '');
  put('workspace/calendar/Work.ics', `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Mobius//EN\r\nX-WR-CALNAME:Work\r\nBEGIN:VEVENT\r\nUID:motor\r\nDTSTART:${stamp}T100000\r\nDTEND:${stamp}T110000\r\nSUMMARY:Motor call\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  const ago = (days: number) => Date.now() - days * 86_400_000;
  const mail = [
    { box: 'sent', uid: 1, from: ME, to: [PRIYA], subject: 'P2 build', dateMs: ago(1), text: 'Hi Priya,\r\n\r\nWe need eight packs on site for the build.\r\n' },
    { box: 'inbox', uid: 1, from: PRIYA, to: [ME], subject: 'P2 build dates', dateMs: ago(0), text: 'Hi,\r\n\r\nCan you confirm the build week?\r\n\r\nPriya\r\n' },
    { box: 'inbox', uid: 2, from: { name: 'Lena Ortiz', email: 'lena@northfield.example' }, to: [ME], subject: 'Tests', dateMs: ago(7), text: 'Hi Ana,\r\n\r\nPlease do not mention us by name yet.\r\n' },
  ];
  for (const m of mail) put(`mail/0a1b2c3d/${m.box}/${m.uid}.eml`, `From: ${m.from.name} <${m.from.email}>\r\nTo: ${m.to.map((p) => `${p.name} <${p.email}>`).join(', ')}\r\nSubject: ${m.subject}\r\nMessage-ID: <${m.box}${m.uid}@x.example>\r\nDate: ${new Date(m.dateMs).toUTCString()}\r\n\r\n${m.text}`);
  put('mail/mail.json', JSON.stringify({
    accounts: [{ id: '0a1b2c3d', ...ME, imapHost: 'local', imapPort: 0, smtpHost: 'local', smtpPort: 0, lastSyncMs: ago(0), problem: null }],
    messages: mail.map(({ text: _text, ...m }) => ({ ...m, id: `0a1b2c3d/${m.box}/${m.uid}`, account: '0a1b2c3d', cc: [], seen: true, flagged: false, preview: '', category: 'primary', attachments: [], messageId: `<${m.box}${m.uid}@x.example>` })),
    drafts: [{ id: 'draft1', account: '0a1b2c3d', to: 'priya@northway.example', cc: '', subject: 'Re: P2 build dates', body: 'Hi Priya,\n\nThe build week is confirmed, and we\u2019ll have ten packs on site by Monday. I can walk you through the plan on Friday at 10:00. The brief is attached.\n\nAna', replyTo: '0a1b2c3d/inbox/1', by: 'you', why: '', updatedMs: ago(0) }],
  }));
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, lists: 'shown', openMobius: false, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const card = (name: string): Locator => shell().getByRole('dialog', { name });
const body = () => shell().getByRole('textbox', { name: 'Message' });
const underlined = () => shell().evaluate(() => [...((CSS as unknown as { highlights: Map<string, Iterable<Range>> }).highlights.get('mobius-look') ?? [])].map(String).sort().join());

async function openDraft(): Promise<void> {
  await goTo(shell(), 'Mail');
  await shell().getByRole('button', { name: /^Drafts/ }).first().click();
  await shell().getByText('Re: P2 build dates').first().click();
  await expect(body()).toContainText('ten packs');
}

test('a message with three things to check says so while it is written, and Send asks before it goes', async () => {
  await openDraft();
  await expect(shell().getByRole('button', { name: '3 things to check' })).toBeVisible();
  await expect.poll(underlined).toBe('10:00,attached,ten');
  await shell().getByRole('button', { name: 'Send', exact: true }).last().click();
  const ask = card('Before you send');
  await expect(ask).toContainText('You told Priya eight packs yesterday');
  await expect(ask).toContainText('Motor call');
  await expect(ask).toContainText('You probably mean \u201cBuild brief\u201d.');
  await ask.getByRole('button', { name: 'Change to eight' }).click();
  await expect(body()).toContainText('eight packs on site');
  await ask.getByRole('button', { name: 'Undo' }).click();
  await expect(body()).toContainText('ten packs on site');
  await ask.getByRole('button', { name: 'Change to eight' }).click();
  await ask.getByRole('button', { name: 'Change to 11:00' }).click();
  await ask.getByRole('button', { name: 'Attach it' }).click();
  await expect(ask).toContainText('Attached Build brief');
  await expect(shell().getByRole('list', { name: 'Attached' })).toContainText('Build brief.docx');
  await expect(ask).toContainText('All checked');
  await expect(body()).toContainText('eight packs on site by Monday. I can walk you through the plan on Friday at 11:00.');
  await ask.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(shell().getByText('Sending \u201cRe: P2 build dates\u201d')).toBeVisible();
  expect(mailFile().drafts[0]!.body).toContain('eight packs');
  expect(model!.requests).toHaveLength(0);
});

test('what is left as it is is not asked again, and Send anyway sends', async () => {
  await openDraft();
  await shell().getByRole('button', { name: '3 things to check' }).click();
  const ask = card('Before you send');
  await ask.getByRole('button', { name: 'Leave it' }).first().click();
  await shell().keyboard.press('Escape');
  await expect(ask).toBeHidden();
  await expect(shell().getByRole('button', { name: '2 things to check' })).toBeVisible();
  await body().press('Control+Enter');
  await expect(ask).toContainText('2 things to check');
  await ask.getByRole('button', { name: 'Send anyway' }).click();
  await expect(shell().getByText('Sending \u201cRe: P2 build dates\u201d')).toBeVisible();
});

test('Send on a reply kept under its message asks first, in the message it opens', async () => {
  await goTo(shell(), 'Mail');
  await shell().getByText('P2 build dates').first().click();
  await shell().getByRole('region', { name: 'Your draft reply' }).getByRole('button', { name: 'Send', exact: true }).click();
  const ask = card('Before you send');
  await expect(ask).toContainText('You told Priya eight packs yesterday');
  await ask.getByRole('button', { name: 'Change to eight' }).click();
  await expect(body()).toContainText('eight packs on site');
  await ask.getByRole('button', { name: 'Send anyway' }).click();
  await expect(shell().getByText('Sending \u201cRe: P2 build dates\u201d')).toBeVisible();
});

test('a document is held against the budget and a name someone asked to keep out, before it is exported', async () => {
  await goTo(shell(), 'Docs');
  await expect(shell().getByText('Eight packs from Veltro for the build.')).toBeVisible();
  const share = async () => { await shell().getByRole('button', { name: 'Share', exact: true }).click(); await shell().getByRole('menuitem', { name: 'Export as Markdown' }).click(); };
  await share();
  const ask = card('Before you share');
  await expect(ask).toContainText('P2 budget, row 2 says ten packs');
  await expect(ask).toContainText('Lena asked you not to name Northfield');
  await ask.getByRole('button', { name: 'Show me' }).click();
  await expect.poll(underlined).toBe('Northfield');
  await ask.getByRole('button', { name: 'Open it' }).click();
  await expect(shell().getByRole('grid', { name: 'Costs' })).toBeVisible();
  await goTo(shell(), 'Docs');
  await share();
  await ask.getByRole('button', { name: 'Share anyway' }).click();
  await expect(shell().getByText(/^Saved to Exports/)).toBeVisible();
});
