import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../model-fixture';

/** What Mobius makes in a list or a week is seen arriving there (src/common/basics/arrive.ts), and what the person makes is not. */
let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
const shell = () => mobius!.shell;
const now = new Date();
const TODAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-arrive-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  await fixture.close();
  removeTestData(userData);
});

const keep = (rel: string, text: string) => {
  const file = path.join(userData, 'workspace', rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
async function start(app: string, call: ModelReply): Promise<void> {
  // The answer comes slowly, so what the call made lands while Mobius is still at work.
  model = await startModel([call, says(['Done ', 'now.'], 2000)]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await resizeWindow(mobius.app, 1440, 900);
  // The test window is hidden, where nothing animates; this one is watched. Only arrivals carry the tint.
  await shell().evaluate(() => {
    document.documentElement.setAttribute('data-motion-always', '');
    const played: string[] = [];
    Object.assign(window, { played });
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, frames, options) {
      if ((frames as Keyframe[])[0]?.backgroundColor) played.push(`${this.className} ${(this.textContent ?? '').trim()}`);
      return animate.call(this, frames, options);
    };
    return window.mobius.preferences.set({ approvalMode: 'off' });
  });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
  await shell().keyboard.press('Enter');
}
const played = () => shell().evaluate(() => (window as unknown as { played: string[] }).played);
const ask = async () => {
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('please');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
};
/** Until Mobius is done, and what it finds then has been read. */
const done = async () => { await expect(shell().getByText('Done now.').first()).toBeVisible({ timeout: 15_000 }); await shell().waitForTimeout(500); };

test('an event opens from its start in the week that is shown, once', async () => {
  keep('calendar/Calendar.ics', `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:old@test\r\nSUMMARY:Standup\r\nDTSTART:${TODAY.replace(/-/g, '')}T090000\r\nDTEND:${TODAY.replace(/-/g, '')}T093000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start('Calendar', callsTool('calendar-add', { calendar: 'Calendar', title: 'Dentist', start: `${TODAY}T11:00`, end: `${TODAY}T12:00` }));
  await expect(shell().locator('.cal-event', { hasText: 'Standup' })).toBeVisible();
  expect(await played()).toEqual([]);
  await ask();
  await expect(shell().locator('.cal-event', { hasText: 'Dentist' })).toBeVisible();
  await done();
  expect(await played()).toEqual([expect.stringMatching(/^cal-event .*Dentist/)]);
});

test('an event at an hour that is scrolled away comes into view', async () => {
  await start('Calendar', callsTool('calendar-add', { calendar: 'Calendar', title: 'Night train', start: `${TODAY}T01:00`, end: `${TODAY}T02:00` }));
  const box = shell().locator('.cal-scroll');
  await box.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await ask();
  await done();
  await expect(shell().locator('.cal-event', { hasText: 'Night train' })).toBeInViewport();
  expect(await played()).toEqual([expect.stringMatching(/^cal-event .*Night train/)]);
});

test('tasks open their rows in turn; one the person adds while Mobius works does not', async () => {
  keep('tasks/Home.md', '- [ ] Water the plants\n');
  await start('Tasks', callsTool('tasks-add', { list: 'Home', tasks: [{ text: 'Buy soil' }, { text: 'Sow the beans' }] }));
  await shell().getByRole('complementary', { name: 'Lists' }).getByRole('button', { name: /^Home/ }).first().click();
  const rows = shell().locator('.tasks-main .task');
  await expect(rows).toHaveCount(1);
  await ask();
  await expect(rows).toHaveCount(3);
  await shell().getByRole('textbox', { name: 'New task', exact: true }).fill('My own');
  await shell().getByRole('textbox', { name: 'New task', exact: true }).press('Enter');
  await expect(rows).toHaveCount(4);
  await done();
  expect(await played()).toEqual([expect.stringMatching(/^task .*Buy soil/), expect.stringMatching(/^task .*Sow the beans/)]);
});

test('a file arrives in the folder that is open', async () => {
  keep('docs/Trips/Lisbon.md', '# Lisbon\n');
  await start('Files', callsTool('files-write', { path: 'docs/Trips/Porto.md', content: '# Porto\n\nTwo days.\n' }));
  await shell().evaluate(() => window.dispatchEvent(new Event('focus')));
  await shell().getByRole('grid', { name: 'Files in this folder' }).getByRole('row', { name: /^Docs/ }).dblclick();
  await shell().getByRole('grid', { name: 'Files in this folder' }).getByRole('row', { name: /^Trips/ }).dblclick();
  await expect(shell().getByRole('row', { name: /Lisbon/ })).toBeVisible();
  await ask();
  await expect(shell().getByRole('row', { name: /Porto/ })).toBeVisible();
  await done();
  expect(await played()).toEqual([expect.stringMatching(/^files-row files-thing Porto/)]);
});

test('a person added to Contacts arrives among the others', async () => {
  keep('contacts/Contacts/ann.vcf', 'BEGIN:VCARD\r\nVERSION:3.0\r\nUID:ann\r\nFN:Ann Berg\r\nEND:VCARD\r\n');
  await start('Contacts', callsTool('contacts-save', { book: 'Contacts', name: 'Bo Lind', emails: [{ value: 'bo@example.com' }] }));
  const people = shell().getByRole('listbox', { name: 'People' }).getByRole('option');
  await expect(people).toHaveCount(1);
  await ask();
  await expect(people).toHaveCount(2);
  await done();
  expect(await played()).toEqual([expect.stringMatching(/^ct-row .*Bo Lind/)]);
});
