import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { choose, clickNotice, holdingAwake, launch, recordedNotices, startFixture, type Fixture, type Launched, openSettings, goToSection } from '../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let downloads: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-notice-dl-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  fs.rmSync(downloads, { recursive: true, force: true });
});

async function start(replies: ModelReply[]): Promise<Launched> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_DOWNLOADS_DIR: downloads, MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  return mobius;
}
const shell = () => mobius!.shell;
const composer = (): Locator => shell().getByRole('textbox', { name: 'Message Mobius' });
const page = (): Locator => shell().getByRole('region', { name: 'Settings' });
const log = (): Locator => shell().getByRole('log', { name: 'Conversation' });
const say = async (text: string) => {
  await expect(shell().getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await composer().fill(text);
  await composer().press('Enter');
};
type Seen = { kind: string; title: string; body: string; silent: boolean };
// The test window is hidden, so it never has the focus: every notice that would be shown is recorded instead.
const notices = (): Promise<Seen[]> => recordedNotices<Seen>(mobius!.app);
const awake = (): Promise<boolean> => holdingAwake(mobius!.app);
const openPage = async (section: string, tab?: string) => {
  // The Settings button closes Settings when it is already open, so only press it to open.
  if ((await page().count()) === 0) await openSettings(shell());
  await expect(page()).toBeVisible();
  await goToSection(shell(), section);
  if (tab) await page().locator(`.settings-group[aria-label="${tab}"]`).scrollIntoViewIfNeeded();
};
const closeSettings = async () => {
  await shell().keyboard.press('Escape');
  await expect(page()).toHaveCount(0);
};

test('a notice appears when the agent needs you, and again when it finishes, without saying what was asked', async () => {
  await start([callsTool('browser-tabs', {}), says(['Done now.'])]);
  await say('please list my tabs');
  await shell().getByRole('group', { name: /Approval needed/ }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('Done now.');
  await expect.poll(async () => (await notices()).map((n) => n.kind)).toEqual(['needs-you', 'finished']);
  const all = await notices();
  expect(all[0]).toMatchObject({ title: 'Mobius needs you', body: 'It is waiting to use browser.tabs.' });
  expect(JSON.stringify(all)).not.toContain('please list my tabs');
});

test('each kind of alert can be turned off, and sounds can be muted', async () => {
  await start([callsTool('browser-tabs', {}), says(['One.']), says(['Two.'])]);
  await openPage('Notifications', 'Alerts');
  await page().getByRole('switch', { name: 'When it needs you' }).uncheck();
  await openPage('Notifications', 'Sounds');
  await page().getByRole('switch', { name: 'Mute notification sounds' }).check();
  await closeSettings();
  await say('go');
  await shell().getByRole('group', { name: /Approval needed/ }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('One.');
  await expect.poll(async () => (await notices()).map((n) => n.kind)).toEqual(['finished']);
  expect((await notices())[0]?.silent).toBe(true);
  await openPage('Notifications', 'Alerts');
  await page().getByRole('switch', { name: 'When a request finishes' }).uncheck();
  await closeSettings();
  await say('again');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Two.');
  expect(await notices()).toHaveLength(1);
});

test('each app tells with a sound, without one or not at all, and mail names who wrote but not what', async () => {
  await start([]);
  const remind = (title: string, app: string) => shell().evaluate(([t, a]) => window.mobius.notices!.remind(t!, 'x', a as 'calendar'), [title, app]);
  await remind('Lunch', 'calendar');
  expect(await notices()).toMatchObject([{ kind: 'reminder', title: 'Lunch', silent: false }]);
  await openPage('Notifications', 'By app');
  await choose(page(), 'Calendar notifications', 'Off');
  await choose(page(), 'Tasks notifications', 'Without sound');
  await choose(page(), 'Whose mail', 'Everyone');
  await expect.poll(() => shell().evaluate(() => window.mobius.preferences.get().then((p) => [p.appNotices, p.mailNoticesFrom]))).toEqual([{ calendar: 'off', tasks: 'silent' }, 'everyone']);
  await remind('Dinner', 'calendar');
  await remind('Call Ana', 'tasks');
  expect((await notices()).slice(1)).toMatchObject([{ title: 'Call Ana', silent: true }]);
  // Mail that comes while another window is in front.
  await shell().evaluate(async () => {
    document.hasFocus = () => false;
    const one = (id: string) => ({ id, from: { name: 'Ana Ruiz', email: 'ana@example.com' }, seen: false, subject: 'The secret plan' });
    let inbox = [one('1')];
    window.mobius.mail!.list = () => Promise.resolve(inbox as never);
    await window.mobius.mail!.saveDraft({ to: 'a@example.com', body: 'x' });
    await new Promise((done) => setTimeout(done, 500));
    inbox = [one('2'), ...inbox];
    await window.mobius.mail!.saveDraft({ to: 'b@example.com', body: 'x' });
  });
  await expect.poll(async () => (await notices()).at(-1)).toMatchObject({ title: 'Ana Ruiz', body: 'New mail', silent: true });
  expect(JSON.stringify(await notices())).not.toContain('secret');
});

test('a notice that is clicked opens what it is about, with Settings out of the way', async () => {
  await start([]);
  await shell().evaluate(() => window.mobius.tasks!.add('Inbox', 'Call Ana', null));
  await openPage('Notifications', 'By app');
  await shell().evaluate(() => window.mobius.notices!.remind('Call Ana', 'Due now', 'tasks', { app: 'tasks', list: 'Inbox', task: 'Call Ana' }));
  await expect(page()).toBeVisible();
  await clickNotice(mobius!.app);
  await expect(page()).toHaveCount(0);
  await expect(shell().locator('.tasks-page')).toContainText('Call Ana');
  await expect(shell().locator('.tasks-page').getByRole('heading', { level: 1 })).toContainText('Inbox');
});

test('a finished download is announced ', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start([]);
  const address = shell().getByRole('textbox', { name: 'Address or question' });
  await address.fill(fixture.origin + '/file.txt');
  await address.press('Enter');
  await expect(shell().getByRole('region', { name: 'Downloads' })).toContainText('Done');
  await expect.poll(async () => (await notices()).map((n) => `${n.kind}:${n.body}`)).toEqual(['download:file.txt']);
});

test('keeping the computer awake follows the setting and the work', { tag: '@shell', annotation: { type: 'needs the shell', description: "keeping the computer awake is the shell's" } }, async () => {
  await start([callsTool('browser-tabs', {}), says(['Done ', 'slowly ', 'now.'], 700)]);
  expect(await awake()).toBe(false);
  await openPage('General');
  await choose(page(), 'Keep the computer awake while working', 'Always');
  await closeSettings();
  await say('go');
  // While the agent waits for an answer the computer may sleep.
  await expect(shell().getByRole('group', { name: /Approval needed/ })).toBeVisible();
  expect(await awake()).toBe(false);
  await shell().getByRole('group', { name: /Approval needed/ }).getByRole('button', { name: 'Allow once' }).click();
  await expect.poll(awake).toBe(true);
  await expect(log().locator('.msg.assistant')).toHaveText('Done slowly now.');
  await expect.poll(awake).toBe(false);
  // Turned off, nothing is held even while working.
  await openPage('General');
  await choose(page(), 'Keep the computer awake while working', 'Never');
  await closeSettings();
  expect(await awake()).toBe(false);
});
