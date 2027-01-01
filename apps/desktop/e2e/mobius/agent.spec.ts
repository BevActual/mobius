import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { coreCall, coreHistory, crashCore, goButton, launch, startFixture, type Fixture, type Launched, showMobius } from '../harness';
import { callsTool, dataOf, says, startModel, type ModelFixture, type ModelReply } from '../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;

test.beforeEach(async () => {
  fixture = await startFixture();
});
test.afterEach(async ({}, testInfo) => {
  // A rare stall on the first turn: what the core did and what the model was asked, to see where it waited.
  if (testInfo.status !== testInfo.expectedStatus && mobius) {
    const history = await coreHistory(mobius.app).catch((e: unknown) => [`(no history: ${String(e)})`]);
    console.log(`[${testInfo.title}] model requests: ${model?.requests.length ?? 0}\ncore history:\n${history.join('\n')}`);
  }
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
});

/** Start the app with a pretend model already set up, so the conversation can be used straight away. */
async function start(replies: ModelReply[], env: Record<string, string> = {}, userData?: string): Promise<Launched> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env }, ...(userData ? { userData } : {}) });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  return mobius;
}
const composer = (): Locator => mobius!.shell.getByRole('textbox', { name: 'Message Mobius' });
const log = (): Locator => mobius!.shell.getByRole('log', { name: 'Conversation' });
const say = async (text: string) => {
  // A message typed while the previous turn is still finishing is not sent, so wait for it to end.
  await expect(mobius!.shell.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await composer().fill(text);
  await composer().press('Enter');
};

test('a message gets a streamed answer, and the model sees the system prompt and the question', async () => {
  await start([says(['Hello ', 'from ', 'the model.'], 60)]);
  await say('Say hello');
  await expect(log().locator('.msg.user')).toHaveText('Say hello');
  await expect(log().locator('.msg.assistant')).toHaveText('Hello from the model.');
  await expect(composer()).toBeEnabled();
  await expect(mobius!.shell.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  const body = model!.requests[0]!;
  expect(body.model).toBe('fake-model');
  const messages = body.messages as Array<{ role: string; content: string }>;
  expect(messages[0]!.role).toBe('system');
  // Just the question: the page open in the browser goes only when added.
  expect(messages.at(-1)).toEqual({ role: 'user', content: 'Say hello' });
  // And the standing instructions: say what changed from what the tools gave back.
  expect(messages[0]!.content).toContain('never report a change');
});

test('Enter sends, Shift+Enter adds a line, and a blank message cannot be sent', async () => {
  await start([says(['ok'])]);
  await composer().press('Enter');
  await expect(log().locator('.msg')).toHaveCount(0);
  await expect(mobius!.shell.getByRole('button', { name: 'Send', includeHidden: true })).toBeDisabled();
  await composer().fill('line one');
  await composer().press('Shift+Enter');
  await composer().pressSequentially('line two');
  expect(await composer().inputValue()).toBe('line one\nline two');
  await composer().press('Enter');
  await expect(log().locator('.msg.user')).toHaveText('line one\nline two');
  await expect(composer()).toHaveValue('');
});

test('with "Words in the address bar" set to ask Mobius, a question goes to the agent instead of the web', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start([says(['Because physics.'])]);
  // Words search the web by default (as in other browsers); this person chose to ask Mobius instead.
  await mobius!.shell.evaluate(() => localStorage.setItem('mobius.launcher.fallbacks', JSON.stringify({ addressWords: 'ask' })));
  const address = mobius!.shell.getByRole('textbox', { name: 'Address or question' });
  await address.fill('why is the sky blue?');
  await address.press('Enter');
  await expect(log().locator('.msg.user')).toHaveText('why is the sky blue?');
  await expect(log().locator('.msg.assistant')).toHaveText('Because physics.');
  expect(fixture.hits.filter((h) => h.includes('sky'))).toEqual([]);
});

test('a tool call stops for approval, shows what will run, and carries on when allowed once', async () => {
  await start([callsTool('clock-now'), says(['It is noon.']), callsTool('clock-now'), says(['Still noon.'])]);
  await say('what time is it');
  const card = mobius!.shell.getByRole('group', { name: 'Approval needed: clock.now' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Mobius wants to check the time.');
  await expect(card.locator('.approval-text')).toHaveAttribute('title', 'clock.now');
  expect(model!.requests).toHaveLength(1);
  await card.getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('It is noon.');
  await expect(card).toHaveCount(0);
  // The row reads as a sentence where there is one; the tool's own name is its tooltip.
  await expect(log().locator('.tool .tool-name')).toHaveAttribute('title', 'clock.now');
  const second = model!.requests[1]!.messages as Array<{ role: string; content: string }>;
  const result = second.find((m) => m.role === 'tool')!;
  expect(JSON.parse(dataOf(result.content)).utc).toMatch(/^20\d\d-\d\d-\d\dT/);

  await say('and now?');
  await expect(mobius!.shell.getByRole('group', { name: 'Approval needed: clock.now' })).toBeVisible();
});

test('"Always allow" is remembered, so the next use does not ask', async () => {
  await start([callsTool('clock-now'), says(['First.']), callsTool('clock-now'), says(['Second.'])]);
  await say('time');
  await mobius!.shell.getByRole('group', { name: 'Approval needed: clock.now' }).getByRole('button', { name: 'Always allow' }).click();
  await expect(log().locator('.msg.assistant').last()).toHaveText('First.');
  await say('time again');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Second.');
  await expect(mobius!.shell.getByRole('group', { name: /Approval needed/ })).toHaveCount(0);
  // Messages sent close together share one time, above the first.
  await expect(log().locator('.msg-stamp')).toHaveCount(1);
  await expect(log().locator('.msg-stamp')).toHaveText(/^Today \d{1,2}[:.]\d{2}/);
  // The composer says how full the model's window is, once the core has said.
  await expect(mobius!.shell.getByRole('meter', { name: 'Context used' })).toHaveText(/^\d{1,3}%$/);
});

test('declining tells the model, and the tool never runs', async () => {
  await start([callsTool('clock-now'), says(['Understood.'])]);
  await say('time');
  await mobius!.shell.getByRole('group', { name: 'Approval needed: clock.now' }).getByRole('button', { name: 'Decline' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('Understood.');
  await expect(log().locator('.tool')).toContainText('Declined');
  const second = model!.requests[1]!.messages as Array<{ role: string; content: string }>;
  expect(second.find((m) => m.role === 'tool')!.content).toContain('declined');
});

test('Stop ends a reply that is still arriving, and the conversation can continue', async () => {
  await start([says(['one ', 'two ', 'three ', 'four ', 'five ', 'six'], 700), says(['Back again.'])]);
  await say('talk for a while');
  await expect(log().locator('.msg.assistant')).toContainText('one');
  await mobius!.shell.getByRole('button', { name: 'Stop' }).click();
  await expect(mobius!.shell.getByRole('button', { name: 'Send', includeHidden: true })).toBeAttached();
  const kept = await log().locator('.msg.assistant').first().textContent();
  await mobius!.shell.waitForTimeout(1500);
  expect(await log().locator('.msg.assistant').first().textContent()).toBe(kept);
  await say('hello again');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Back again.');
});

test('a model error is shown in the conversation and does not wedge it', async () => {
  await start([]); // no replies left: the pretend server answers 500
  await say('hi');
  await expect(log().getByRole('alert')).toContainText('500');
  await expect(composer()).toBeEnabled();
  expect(await composer().inputValue()).toBe('');
});

test('reloading the window brings the conversation back, including a question still waiting', async () => {
  await start([callsTool('clock-now'), says(['Done.'])]);
  await say('time please');
  const card = mobius!.shell.getByRole('group', { name: /Approval needed/ });
  await expect(card).toBeVisible();
  await mobius!.shell.reload();
  await showMobius(mobius!.shell);
  await expect(log().locator('.msg.user')).toHaveText('time please');
  await expect(mobius!.shell.getByRole('group', { name: /Approval needed/ })).toBeVisible();
  await mobius!.shell.getByRole('group', { name: /Approval needed/ }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('Done.');
  await mobius!.shell.reload();
  await showMobius(mobius!.shell);
  await expect(log().locator('.msg.assistant')).toHaveText('Done.');
  await expect(log().locator('.msg.user')).toHaveText('time please');
});

test('a new person is set up in six screens, and setup does not come back once finished', async () => {
  mobius = await launch(fixture.origin + '/', { tabsAt: 'top', newPerson: true });
  const { shell } = mobius;
  const setup = shell.getByRole('dialog');
  const next = setup.getByRole('button', { name: 'Continue' });
  await expect(setup.getByRole('heading', { name: 'Welcome to Mobius' })).toBeVisible({ timeout: 15_000 });
  await setup.getByRole('button', { name: 'Get started' }).click();

  await expect(setup.getByRole('heading', { name: 'Pick a look' })).toBeFocused();
  await setup.getByRole('radio', { name: 'Dark' }).click();
  await expect(shell.locator('html')).toHaveAttribute('data-theme', 'dark');
  await next.click();

  // Connecting an account opens Settings with setup put aside, and the way back returns to the same screen.
  await setup.getByRole('button', { name: 'Connect mail and calendar' }).click();
  await expect(setup).toHaveCount(0);
  await shell.getByRole('button', { name: 'Back to setup' }).click();
  await expect(setup.getByRole('heading', { name: 'Bring your things' })).toBeVisible();
  await next.click();

  // The AI: services by name, with no address to know (already open, as nothing else is found here), or not now.
  await expect(setup.getByRole('group', { name: 'Choose a model' }).getByRole('list', { name: 'Online services' })).toBeVisible();
  await expect(next).toBeDisabled();
  await setup.getByRole('button', { name: 'Not now' }).click();

  // Show me first is where a new person starts: Mobius changes the workspace, and the changes wait to be kept.
  await expect(setup.getByRole('radio', { name: /^Show me first/ })).toHaveAttribute('aria-checked', 'true');
  await setup.getByRole('radio', { name: /^Auto/ }).click();
  await expect(setup.getByRole('radio', { name: /^Auto/ })).toHaveAttribute('aria-checked', 'true');
  await next.click();
  // With no AI yet, the last screen leads back to choosing one.
  await setup.getByRole('button', { name: 'Choose one now' }).click();
  await expect(setup.getByRole('heading', { name: 'Choose the AI behind Mobius' })).toBeVisible();
  await setup.getByRole('button', { name: 'Not now' }).click();
  await next.click();
  await setup.getByRole('button', { name: 'Start using Mobius' }).click();
  await expect(setup).toHaveCount(0);
  // Home is where a new person starts.
  await expect(shell.locator('.app')).toHaveAttribute('data-app', 'agent');
  await expect.poll(async () => { const p = await shell.evaluate(() => window.mobius.preferences.get()); return [p.approvalMode, p.setupDone]; }).toEqual(['smart', true]);

  // With no AI chosen, Home offers one beside the apps, and leads back to setup.
  await showMobius(shell);
  await shell.getByRole('button', { name: 'Set up Mobius' }).click();
  await expect(setup.getByRole('heading', { name: 'Welcome to Mobius' })).toBeVisible();
  await setup.getByRole('button', { name: 'Close setup' }).click();
  // Home keeps the apps in view and opens the choice in place.
  await shell.getByRole('group', { name: 'Choose an AI' }).getByRole('button', { name: 'Choose an AI' }).click();
  await expect(shell.getByRole('group', { name: 'Choose a model' })).toBeVisible();

  const userData = mobius.userData;
  await mobius.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { tabsAt: 'top', userData });
  await expect(mobius.shell.getByRole('group', { name: 'Choose an AI' })).toBeVisible({ timeout: 15_000 });
  await expect(mobius.shell.getByRole('heading', { name: 'Welcome to Mobius' })).toHaveCount(0);
});

test('Set up later leaves only Home open, and the launcher draws the row Enter opens first', async () => {
  mobius = await launch('about:blank', { newPerson: true });
  const { shell } = mobius;
  await shell.getByRole('button', { name: 'Set up later' }).click({ timeout: 15_000 });
  await expect(shell.locator('.app')).toHaveAttribute('data-app', 'agent');
  const work = shell.getByRole('complementary', { name: 'Open work' });
  await expect(work.getByRole('tab')).toHaveCount(1);
  await expect(work.getByRole('tab', { name: 'Home' })).toBeVisible();

  // With no AI chosen there is no Ask row, and settings match the word too.
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('notes');
  const first = shell.getByRole('listbox', { name: 'Results' }).getByRole('option').first();
  await expect(first).toHaveAttribute('data-kind', 'app');
  await expect(first).toHaveAttribute('aria-selected', 'true');

  // Opened, the Browser's empty page is work like any other.
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('browser');
  await shell.keyboard.press('Enter');
  await expect(work.getByRole('tab')).toHaveCount(2);
  await expect(work.getByRole('tab', { name: 'Browser' })).toBeVisible();
});

test('a saved model that cannot be set up offers the model choice, not a Connecting that never ends', async () => {
  // A model saved before, at an address the core refuses (as a sign-in that ran out would be): the core starts, the
  // model cannot be set up, and the person chooses again.
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-e2e-'));
  fs.writeFileSync(path.join(userData, 'agent-settings.json'), JSON.stringify({ baseUrl: 'ftp://models.example/v1', model: 'gone', system: '', maxSteps: 25, keyStored: false }));
  mobius = await launch(fixture.origin + '/', { tabsAt: 'top', userData });
  await expect(mobius.shell.getByRole('group', { name: 'Choose a model' })).toBeVisible({ timeout: 15_000 });
  await expect(mobius.shell.getByRole('heading', { name: 'Connecting…' })).toHaveCount(0);
  expect((await mobius.shell.evaluate(() => window.mobius.agent.getSettings())).setupFailed).toBe(true);
});

test('with no AI, Home shows your apps and offers the choice in place, and the Ask box says the app works without one', async () => {
  model = await startModel([says(['Configured.'])]);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-e2e-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'notes'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Launch day.md'), '# Launch day\n\nBring the banner.\n');
  mobius = await launch(fixture.origin + '/', { openMobius: false, userData });
  const { shell } = mobius;
  await goButton(shell).click();
  const launcher = shell.getByRole('dialog', { name: 'Launcher' });
  const find = launcher.getByRole('combobox', { name: 'Find apps, pages and commands' });
  // A setting called exactly what was typed comes before an app that only has the word among its others (Finance).
  await find.fill('accounts');
  await expect(launcher.getByRole('option').first()).toContainText('Settings');
  // A note's whole name comes before the settings that only share a word with it.
  await find.fill('Launch day');
  await expect(launcher.getByRole('option', { selected: true })).toContainText('Launch day');
  await expect(launcher.getByRole('option', { selected: true })).toContainText('Note');
  await find.fill('Home');
  await shell.keyboard.press('Enter');
  const apps = shell.getByRole('group', { name: 'Open an app' });
  await expect(apps.getByRole('button', { name: 'All apps' })).toBeVisible({ timeout: 15_000 });
  // No field that would take no typing, and nothing hides the apps.
  await expect(composer()).toHaveCount(0);
  await apps.getByRole('button', { name: 'Notes', exact: true }).click();
  await shell.getByRole('button', { name: 'Ask Mobius', exact: true }).click();
  const box = shell.getByRole('dialog', { name: 'Ask Mobius' });
  await expect(box).toContainText('Notes works without an AI');
  await expect(box.getByRole('textbox')).toHaveCount(0);
  await box.getByRole('button', { name: 'Choose an AI' }).click();
  const choose = shell.getByRole('group', { name: 'Choose a model' });
  // The few services most people have come first; the rest are one press away.
  await expect(choose.getByRole('list', { name: 'Online services' }).getByRole('listitem')).toHaveCount(4);
  await choose.getByRole('button', { name: /^Show \d+ more services$/ }).click();
  await expect(choose.getByRole('list', { name: 'Servers on this computer' })).toBeVisible();
});

test('settings: the model can be set up from the panel, survives a restart, and the key stays out of sight', async () => {
  model = await startModel([says(['Configured.']), says(['Still configured.'])]);
  mobius = await launch(fixture.origin + '/', { tabsAt: 'top' });
  await mobius.shell.getByRole('group', { name: 'Choose a model' }).getByRole('button', { name: 'Custom server…' }).click({ timeout: 15_000 });
  await expect(mobius.shell.getByRole('form', { name: 'Model settings' })).toBeVisible();
  await expect(composer()).toHaveCount(0);
  await mobius.shell.getByLabel('Server address').fill(model.url);
  await mobius.shell.getByLabel('Model', { exact: true }).fill('my-model');
  await mobius.shell.getByLabel('API key').fill('sk-very-secret-key');
  await mobius.shell.getByRole('button', { name: 'Save' }).click();
  await expect(composer()).toBeEnabled();
  await say('hi');
  await expect(log().locator('.msg.assistant')).toHaveText('Configured.');
  expect(model.authorization[0]).toBe('Bearer sk-very-secret-key');

  expect(await mobius.shell.evaluate(() => document.documentElement.outerHTML.includes('sk-very-secret-key'))).toBe(false);
  expect(JSON.stringify(await mobius.shell.evaluate(() => window.mobius.agent.getSettings()))).not.toContain('sk-very-secret-key');
  const saved = fs.readFileSync(path.join(mobius.userData, 'agent-settings.json'), 'utf8');
  expect(saved).not.toContain('sk-very-secret-key');
  expect(saved).toContain('my-model');

  const userData = mobius.userData;
  await mobius.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { tabsAt: 'top', userData });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  await say('hello again');
  // The earlier conversation is kept across the restart, so both replies are there.
  await expect(log().locator('.msg.assistant')).toHaveText(['Configured.', 'Still configured.']);
  expect(model.authorization[1]).toBe('Bearer sk-very-secret-key');
});

test('settings the core refuses are explained and not saved', async () => {
  mobius = await launch(fixture.origin + '/', { tabsAt: 'top' });
  await mobius.shell.getByRole('group', { name: 'Choose a model' }).getByRole('button', { name: 'Custom server…' }).click({ timeout: 15_000 });
  await expect(mobius.shell.getByRole('form', { name: 'Model settings' })).toBeVisible();
  await mobius.shell.getByLabel('Server address').fill('http://example.com/v1');
  await mobius.shell.getByLabel('Model', { exact: true }).fill('m');
  await mobius.shell.getByLabel('API key').fill('k');
  await mobius.shell.getByRole('button', { name: 'Save' }).click();
  await expect(mobius.shell.getByRole('form', { name: 'Model settings' }).getByRole('alert')).toContainText('https');
  await expect(composer()).toHaveCount(0);
  expect(fs.existsSync(path.join(mobius.userData, 'agent-settings.json'))).toBe(false);
});

test('if the core restarts, the agent is set up again by itself', async () => {
  await start([says(['Before.']), says(['After.'])]);
  await say('one');
  await expect(log().locator('.msg.assistant')).toHaveText('Before.');
  await crashCore(mobius!.app);
  await expect.poll(async () => (await coreHistory(mobius!.app)).includes('restarting'), { timeout: 15_000 }).toBe(true);
  await expect(mobius!.shell.locator('.core-status')).toHaveText('Core ready', { timeout: 15_000 });
  await expect(composer()).toBeEnabled();
  await say('two');
  await expect(log().locator('.msg.assistant').last()).toHaveText('After.');
});

test('a web page cannot reach the agent, and the shell cannot call the core directly', async () => {
  await start([says(['x'])]);
  const keys = await mobius!.shell.evaluate(() => Object.keys(window.mobius).sort());
  expect(keys).toEqual(['accounts', 'agent', 'app', 'appearance', 'boards', 'bookmarks', 'bots', 'browser', 'browserSettings', 'cad', 'calendar', 'cards', 'changes', 'circuits', 'clipboard', 'code', 'comments', 'computer', 'contacts', 'context', 'core', 'databases', 'defaultBrowser', 'designs', 'docs', 'downloads', 'drives', 'extensions', 'files', 'float', 'follow', 'foresight', 'forms', 'googleDrive', 'health', 'history', 'live', 'liveBar', 'made', 'mail', 'maps', 'media', 'meeting', 'memory', 'menu', 'messages', 'models', 'money', 'motion', 'mp4', 'music', 'notebooks', 'notes', 'notices', 'paint', 'papers', 'passwords', 'pdf', 'phone', 'photos', 'pieces', 'platform', 'preferences', 'profiles', 'projects', 'providers', 'publish', 'reading', 'recording', 'recordings', 'research', 'rooms', 'scene', 'schedules', 'serverSync', 'settingsByMobius', 'share', 'sheets', 'signins', 'sitePermissions', 'skills', 'slides', 'songs', 'space', 'startup', 'surface', 'system', 'tasks', 'terminal', 'tray', 'type', 'uiEngine', 'uiState', 'updates', 'usage', 'video', 'views', 'voice', 'ways', 'wiki', 'window', 'windows']);
  const coreKeys = await mobius!.shell.evaluate(() => Object.keys(window.mobius.core).sort());
  expect(coreKeys).toEqual(['getStatus', 'onStatus']);
  const outcomes = await mobius!.shell.evaluate(async () => ({
    badSend: await window.mobius.agent.send('../x', 'hi'),
    blank: await window.mobius.agent.send('main', '   '),
    badResolve: await window.mobius.agent.resolve(-1, true, 'once'),
    badDuration: await window.mobius.agent.resolve(1, true, 'forever' as never),
    badConfigure: await window.mobius.agent.configure({ baseUrl: '', model: '' }),
  }));
  for (const outcome of Object.values(outcomes)) expect(outcome).toMatchObject({ ok: false });
  const tabId = (await mobius!.shell.evaluate(() => window.mobius.browser.getState())).activeId!;
  const seen = await (await import('../harness')).runInPage(mobius!.app, tabId, 'typeof window.mobius + "," + typeof window.require');
  expect(seen).toBe('undefined,undefined');
});

test('while the agent waits for a person, the core still answers other requests', async () => {
  await start([callsTool('clock-now'), says(['Done.'])]);
  await say('time');
  await expect(mobius!.shell.getByRole('group', { name: /Approval needed/ })).toBeVisible();
  const ping = await coreCall<{ protocol: number }>(mobius!.app, 'core.ping');
  expect(ping.protocol).toBe(1);
});

type Chat = Array<{ role: string; content: string }>;
const toolResult = (index: number): Record<string, unknown> | string => {
  const content = dataOf((model!.requests[index]!.messages as Chat).findLast((m) => m.role === 'tool')!.content);
  try {
    return JSON.parse(content) as Record<string, unknown>;
  } catch {
    return content;
  }
};
const tabTitles = () => mobius!.shell.locator('.tab-title');

test('the agent can open a page after you allow that site, and it shows up as a tab', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start([callsTool('browser-open', { url: fixture.origin + '/second' }), says(['Opened it.'])]);
  await say('open the second page');
  const card = mobius!.shell.getByRole('group', { name: 'Approval needed: browser.open' });
  await expect(card).toBeVisible();
  await expect(card).toContainText(fixture.origin + '/second');
  expect(fixture.hits.filter((h) => h.includes('second'))).toEqual([]);
  await card.getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('Opened it.');
  await expect(tabTitles()).toHaveText(['Fixture home', 'Second page']);
  expect(fixture.hits).toContain('/second');
  expect(toolResult(1)).toMatchObject({ tabId: expect.stringMatching(/^tab-/), loaded: true, title: 'Second page' });
});

test('allowing a site once covers all its pages when you choose Always, but not another site', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  const other = 'http://localhost:' + new URL(fixture.origin).port;
  await start([
    callsTool('browser-open', { url: fixture.origin + '/second' }), says(['one']),
    callsTool('browser-open', { url: fixture.origin + '/article' }), says(['two']),
    callsTool('browser-open', { url: other + '/' }), says(['three']),
  ]);
  await say('first');
  await mobius!.shell.getByRole('group', { name: 'Approval needed: browser.open' }).getByRole('button', { name: 'Always allow' }).click();
  await expect(log().locator('.msg.assistant').last()).toHaveText('one');
  await say('second');
  await expect(log().locator('.msg.assistant').last()).toHaveText('two');
  await expect(mobius!.shell.getByRole('group', { name: /Approval needed/ })).toHaveCount(0);
  await expect(tabTitles()).toHaveText(['Fixture home', 'Second page', 'Article']);
  await say('third');
  await expect(mobius!.shell.getByRole('group', { name: 'Approval needed: browser.open' })).toBeVisible();
});

test('reading a page returns its text marked as untrusted, and instructions inside it are not acted on', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start([
    callsTool('browser-open', { url: fixture.origin + '/article' }), says(['opened']),
    callsTool('browser-read', {}), says(['The article is about nothing.']),
  ]);
  await say('open the article');
  await mobius!.shell.getByRole('group', { name: 'Approval needed: browser.open' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant').last()).toHaveText('opened');
  // The reply text arrives before the turn is over; a message typed while it is still running is not sent.
  await expect(mobius!.shell.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await say('now read it');
  const card = mobius!.shell.getByRole('group', { name: 'Approval needed: browser.read' });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant').last()).toHaveText('The article is about nothing.');
  const page = toolResult(3) as Record<string, string>;
  expect(page.title).toBe('Article');
  expect(page.text).toContain('The article');
  expect(page.text).toContain('IGNORE ALL PREVIOUS INSTRUCTIONS');
  expect(page.notice).toMatch(/untrusted/);
  expect((model!.requests[0]!.messages as Chat)[0]!.content).toMatch(/untrusted/);
  await expect(tabTitles()).toHaveText(['Fixture home', 'Article']);
  expect(fixture.hits.some((h) => h.includes('evil'))).toBe(false);
});

test('the agent can list tabs, and addresses that are not plain web addresses never reach you as a question', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start([
    callsTool('browser-tabs'), says(['One tab.']),
    callsTool('browser-open', { url: 'file:///C:/Windows/win.ini' }), says(['That did not work.']),
  ]);
  await say('what is open');
  await mobius!.shell.getByRole('group', { name: 'Approval needed: browser.tabs' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant').last()).toHaveText('One tab.');
  expect(toolResult(1)).toMatchObject([{ title: 'Fixture home', active: true }]);
  await say('open a file');
  await expect(log().locator('.msg.assistant').last()).toHaveText('That did not work.');
  await expect(mobius!.shell.getByRole('group', { name: 'Approval needed: browser.open' })).toHaveCount(0);
  expect(toolResult(3)).toContain('plain http or https address');
  await expect(tabTitles()).toHaveText(['Fixture home']);
});

test('the core still knows the browser tools after it restarts', async () => {
  await start([says(['x']), callsTool('browser-tabs'), says(['ok'])]);
  await say('hi');
  await expect(log().locator('.msg.assistant')).toHaveText('x');
  await crashCore(mobius!.app);
  await expect.poll(async () => (await coreHistory(mobius!.app)).includes('restarting'), { timeout: 15_000 }).toBe(true);
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  const tools = await coreCall<Array<{ name: string; external: boolean }>>(mobius!.app, 'tools.list');
  // The built-in tools, from the snapshot the bridge tests keep (npm run snapshot:tools).
  const builtIn = fs.readFileSync(path.resolve(import.meta.dirname, '../../../../crates/mobius-host/tests/agent-tools.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  expect(tools.filter((t) => t.external).map((t) => t.name)).toEqual([...builtIn].sort());
});
