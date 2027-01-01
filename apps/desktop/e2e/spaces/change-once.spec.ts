import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goTo, launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { startModel, type ModelFixture } from '../model-fixture';

/** Change it once: a day moved in a document, and the other places that still have the old one. */
let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;

const OLD = new Date(); OLD.setDate(OLD.getDate() + 22);
// The next day, or the one before at the end of a week or a year, so it is the same week and year whenever this runs.
const NEW = new Date(OLD); NEW.setDate(NEW.getDate() + (OLD.getDay() === 0 || (OLD.getMonth() === 11 && OLD.getDate() === 31) ? -1 : 1));
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const long = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const weekday = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long' });
const short = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
/** The apps write the year only when it is not this one. */
const year = OLD.getFullYear() === new Date().getFullYear() ? '' : `, ${OLD.getFullYear()}`;

const put = (p: string, text: string) => { const f = path.join(userData, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const kept = (p: string) => fs.readFileSync(path.join(userData, 'workspace', p), 'utf8');

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-once-'));
  put('workspace/docs/Kestrel/Build brief.md', `# Build brief\n\nWhat everyone needs before the week starts.\n\n## Testing\n\nThe crash test is on ${long(OLD)}.\n\nSam brings the camera.\n`);
  put('workspace/slides/Kestrel/P2 build kickoff.md', `# P2 build kickoff\n\n---\n\n# The week\n\n- Crash test on ${long(OLD)}\n- Packs on pallets\n`);
  put('workspace/sheets/P2 budget/Timeline.csv', `Step,When,Cost\nCrash test,${short(OLD)},1200\nPaint,${short(OLD)},300\n`);
  put('workspace/notes/Kestrel/Supplier notes.md', `# Supplier notes\n\nDeposit due ${short(OLD)}\n`);
  put('workspace/tasks/Inbox.md', `# Inbox\n\n- [ ] Book the sled for the crash test (due ${iso(OLD)})\n`);
  const day = iso(OLD).replaceAll('-', '');
  put('workspace/calendar/Work.ics', `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Mobius//EN\r\nX-WR-CALNAME:Work\r\nBEGIN:VEVENT\r\nUID:crash\r\nDTSTART:${day}T090000\r\nDTEND:${day}T110000\r\nSUMMARY:Crash test\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  const sentAt = Date.now() - 2 * 86_400_000;
  put('mail/0a1b2c3d/sent/1.eml', `From: Ana <ana@northway.example>\r\nTo: Sam <sam@northway.example>, Priya <priya@northway.example>\r\nSubject: P2 test day\r\nMessage-ID: <day@northway.example>\r\nDate: ${new Date(sentAt).toUTCString()}\r\n\r\nHi both,\r\n\r\nThe crash test is on ${long(OLD)}.\r\n`);
  put('mail/mail.json', JSON.stringify({
    accounts: [{ id: '0a1b2c3d', name: 'Ana', email: 'ana@northway.example', imapHost: 'local', imapPort: 0, smtpHost: 'local', smtpPort: 0, lastSyncMs: sentAt, problem: null }],
    messages: [{ id: '0a1b2c3d/sent/1', account: '0a1b2c3d', box: 'sent', uid: 1, from: { name: 'Ana', email: 'ana@northway.example' }, to: [{ name: 'Sam', email: 'sam@northway.example' }, { name: 'Priya', email: 'priya@northway.example' }], cc: [], subject: 'P2 test day', dateMs: sentAt, seen: true, flagged: false, preview: '', category: 'primary', attachments: [], messageId: '<day@northway.example>' }],
    drafts: [{ id: 'draft1', account: '0a1b2c3d', to: 'hello@northfield.example', cc: '', subject: 'Northfield', body: `Hi,\n\nThe crash test is on ${long(OLD)}.\n\nThanks`, replyTo: null, by: 'you', why: '', updatedMs: sentAt }],
  }));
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
const text = (): Locator => shell().locator('.doc-editor').getByRole('textbox', { name: 'Document text' });

/** Mobius with the brief open, its crash test moved by a day as a person types it. */
async function moveTheDay(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, lists: 'shown', openMobius: false, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await goTo(shell(), 'Docs');
  await expect(text().getByText(`The crash test is on ${long(OLD)}.`)).toBeVisible();
  await text().getByText('The crash test is on').click();
  await shell().keyboard.press('End');
  // Until the whole day is gone: a key pressed just as a page has opened can be missed.
  const line = text().locator('p', { hasText: 'The crash test is on' });
  for (let i = 0; i < 40 && !/ on\s*$/.test(await line.innerText()); i++) await shell().keyboard.press('Backspace');
  await shell().keyboard.type(`${long(NEW)}.`);
}

/** The old words as they are marked on the page. */
const struck = () => shell().evaluate(() => [...((CSS as unknown as { highlights: Map<string, Iterable<Range>> }).highlights.get('mobius-once-old') ?? [])].map(String).join());

test('a day changed in a document is offered everywhere else it is, kept in one go and put back with Undo', async () => {
  await moveTheDay();
  const offer = shell().getByRole('status').filter({ hasText: `${weekday(OLD)} is in 5 other places` });
  await expect(offer).toBeVisible();
  // Nothing has been written yet.
  expect(kept('tasks/Inbox.md')).toContain(iso(OLD));
  await offer.getByRole('button', { name: 'Show' }).click();
  const list = shell().getByRole('dialog', { name: 'Also change it here' });
  await expect(list.getByRole('listitem')).toHaveCount(5);
  await expect(list).toContainText('P2 build kickoff, slide 2');
  await expect(list).toContainText('Draft: Northfield');
  await list.getByRole('button', { name: 'Keep all' }).click();
  const done = shell().getByRole('dialog', { name: 'Changed' });
  await expect(done).toContainText('Changed in 5 places');
  expect(kept('slides/Kestrel/P2 build kickoff.md')).toContain(`Crash test on ${long(NEW)}`);
  expect(kept('sheets/P2 budget/Timeline.csv')).toContain(`Crash test,${short(NEW)},1200`);
  expect(kept('sheets/P2 budget/Timeline.csv')).toContain(`Paint,${short(OLD)}`);
  expect(kept('tasks/Inbox.md')).toContain(iso(NEW));
  expect(kept('calendar/Work.ics')).toContain(`${iso(NEW).replaceAll('-', '')}T090000`);
  expect(fs.readFileSync(path.join(userData, 'mail/mail.json'), 'utf8')).toContain(`crash test is on ${long(NEW)}`);
  // What is about something else is left, and said.
  expect(kept('notes/Kestrel/Supplier notes.md')).toContain(short(OLD));
  await expect(done).toContainText('Supplier notes');
  await done.getByRole('button', { name: 'Undo' }).click();
  await expect(done).toHaveCount(0);
  expect(kept('slides/Kestrel/P2 build kickoff.md')).toContain(`Crash test on ${long(OLD)}`);
  expect(kept('tasks/Inbox.md')).toContain(iso(OLD));
  expect(kept('calendar/Work.ics')).toContain(`${iso(OLD).replaceAll('-', '')}T090000`);
  // The person's own change stays.
  expect(kept('docs/Kestrel/Build brief.md')).toContain(long(NEW));
});

test('each place opens where it lives, with its own Edit, Discard and Keep, and the people told are left a draft', async () => {
  await moveTheDay();
  await shell().getByRole('button', { name: 'Show', exact: true }).click();
  const list = shell().getByRole('dialog', { name: 'Also change it here' });
  await list.getByRole('button', { name: /P2 build kickoff, slide 2/ }).click();
  const bar = (name: string) => shell().getByRole('group', { name: `Change it here too: ${name}` });
  await expect(bar('P2 build kickoff, slide 2')).toContainText('1 of 5');
  // The deck opens on that slide, with the old day marked in its bullets.
  await expect(shell().getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('The week');
  await expect(shell().locator('.once-mark[data-kind="old"]').first()).toBeAttached();
  // Edit: the person's own words go in instead.
  await bar('P2 build kickoff, slide 2').getByRole('button', { name: 'Edit' }).click();
  await shell().getByRole('textbox', { name: 'Your own words' }).fill(`${long(NEW)}, 9 am`);
  await shell().keyboard.press('Enter');
  await expect(bar('P2 budget, Timeline')).toContainText('2 of 5');
  expect(kept('slides/Kestrel/P2 build kickoff.md')).toContain(`Crash test on ${long(NEW)}, 9 am`);
  await bar('P2 budget, Timeline').getByRole('button', { name: 'Discard' }).click();
  await expect.poll(struck).toBe(`${short(OLD)}${year}`);
  await bar('Book the sled for the crash test').getByRole('button', { name: 'Keep' }).click();
  // An event has no words to type over: its day moves, or it does not.
  await expect(bar('Crash test').getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect.poll(struck).toBe(`${long(OLD)}${year}`);
  await bar('Crash test').getByRole('button', { name: 'Keep' }).click();
  await bar('Draft: Northfield').getByRole('button', { name: 'Keep' }).click();
  const done = shell().getByRole('dialog', { name: 'Changed' });
  await expect(done).toContainText('Changed in 4 places');
  expect(kept('sheets/P2 budget/Timeline.csv')).toContain(`Crash test,${short(OLD)}`);
  await expect(done).toContainText('Sam and Priya still have');
  await done.getByRole('button', { name: 'Draft a note to them' }).click();
  await expect(done).toContainText('The note is in Drafts');
  await expect.poll(() => fs.readFileSync(path.join(userData, 'mail/mail.json'), 'utf8')).toContain('sam@northway.example, priya@northway.example');
  expect(model!.requests).toHaveLength(0);
});
