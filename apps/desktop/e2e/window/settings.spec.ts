import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { choose, findSetting, goToPlace, interfaceZoom, launch, openSettings as openSettingsIn, startFixture, views, windowIsDark, type Fixture, type Launched, goToSection } from '../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;

test.beforeEach(async () => {
  fixture = await startFixture();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
});

async function start(replies: ModelReply[], userData?: string, env: Record<string, string> = {}): Promise<Launched> {
  await model?.close();
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env }, ...(userData ? { userData } : {}) });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  return mobius;
}
const shell = () => mobius!.shell;
const composer = (): Locator => shell().getByRole('textbox', { name: 'Message Mobius' });
const log = (): Locator => shell().getByRole('log', { name: 'Conversation' });
const page = (): Locator => shell().getByRole('region', { name: 'Settings' });
const say = async (text: string) => {
  // A message typed while the previous turn is still finishing is not sent, so wait for it to end.
  await expect(mobius!.shell.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await composer().fill(text);
  await composer().press('Enter');
};
const openSettings = async () => {
  await openSettingsIn(shell());
  await expect(page()).toBeVisible();
};
const go = async (section: string, subpage?: string) => {
  await goToSection(shell(), section);
  if (subpage) await page().locator(`.settings-group[aria-label="${subpage}"]`).scrollIntoViewIfNeeded();
};
const visibleViews = async () => (await views(mobius!.app)).filter((v) => v.visible);
const allowAlways = async (tool: string) => shell().getByRole('group', { name: `Approval needed: ${tool}` }).getByRole('button', { name: 'Always allow' }).click();

test('every added app has its own page under Apps: what Mobius may do there, its options, and its accounts', async () => {
  await start([]);
  await openSettings();
  await go('Apps');
  const list = page().getByRole('list', { name: 'Apps' });
  await expect(list.getByRole('button', { name: /^Calendar/ })).toBeVisible();
  await list.getByRole('button', { name: /^Calendar/ }).click();
  await expect(page().locator('.settings-crumb')).toHaveText('Apps › Calendar');
  await expect(page().getByRole('radiogroup', { name: 'Calendar: what Mobius may do' })).toBeVisible();
  // An option here writes the store Calendar reads, so the app and Settings agree.
  await page().getByRole('switch', { name: 'Week numbers' }).click();
  await expect(page().getByRole('switch', { name: 'Week numbers' })).toBeChecked();
  expect(JSON.parse(await shell().evaluate(() => window.localStorage.getItem('mobius.calendar.view')) ?? '{}')).toMatchObject({ weekNumbers: true });
  // Its accounts are on the same page, not a second Calendar section in the sidebar.
  await expect(page().locator('[data-setting$=".calendar-accounts"]')).toBeVisible();
  await expect(shell().getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Calendar', exact: true })).toHaveCount(0);
  // Search finds an app's option and opens its page at it.
  await shell().getByRole('searchbox', { name: 'Search settings' }).fill('move ticked');
  await page().getByRole('button', { name: /Move ticked items to the bottom/ }).click();
  await expect(page().locator('.settings-crumb')).toHaveText('Apps › Notes');
  await expect(page().locator('[data-setting="apps.notes.checked-last"]')).toHaveAttribute('data-highlight', 'true');
});

test('the launcher finds a setting by name and opens Settings at it, on its app page when it has one', async () => {
  await start([]);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('week numbers');
  await shell().getByRole('option', { name: /Week numbers/ }).click();
  await expect(page().locator('.settings-crumb')).toHaveText('Apps › Calendar');
  await expect(page().locator('[data-setting="apps.calendar.week-numbers"]')).toHaveAttribute('data-highlight', 'true');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('dark mode');
  await shell().getByRole('option', { name: /^Theme/ }).click();
  await expect(page().locator('[data-setting="appearance.theme.theme"]')).toHaveAttribute('data-highlight', 'true');
});

test('Launcher lists what was made in the launcher, and Remove takes it out of the launcher too', async () => {
  await start([]);
  await shell().evaluate(() => window.localStorage.setItem('mobius.launcher.quicklinks', JSON.stringify([{ id: 'q1', name: 'wiki', url: 'https://en.wikipedia.org/w/index.php?search={query}' }])));
  await openSettings();
  await go('Launcher');
  const links = page().getByRole('list', { name: 'Quicklinks' });
  await expect(links.getByText('wiki', { exact: true })).toBeVisible();
  await links.getByRole('button', { name: 'Remove wiki' }).click();
  await expect(page().getByText('No quicklinks yet.')).toBeVisible();
  expect(await shell().evaluate(() => window.localStorage.getItem('mobius.launcher.quicklinks'))).toBe('[]');
  // One can be made here too, without the launcher's syntax.
  await page().getByRole('button', { name: 'New quicklink…' }).click();
  const form = page().getByRole('form', { name: 'New quicklink' });
  await form.getByRole('textbox', { name: 'Name' }).fill('maps');
  await form.getByRole('textbox', { name: 'Address' }).fill('maps.example.com/?q={query}');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(links.getByText('maps', { exact: true })).toBeVisible();
  await expect(links.getByText('https://maps.example.com/?q={query}')).toBeVisible();
  await page().getByRole('switch', { name: 'Clipboard history' }).click();
  expect(await shell().evaluate(() => window.localStorage.getItem('mobius.launcher.clipboard'))).toBe('1');
});

test('Settings opens as an app: its sections in the sidebar, the page name in the title row, the native page hidden, and Escape leaves', async () => {
  await start([]);
  expect(await visibleViews()).toHaveLength(1);
  await openSettings();
  await expect(shell().locator('.strip-title')).toHaveText('Settings');
  await expect(shell().locator('.toolbar-sub')).toHaveText('General');
  // One left panel: Settings' search and sections, not the last app's list beside them.
  await expect(shell().locator('.ui-dock[data-dock="left"]').getByRole('region', { name: 'Sections', exact: true }).getByRole('navigation', { name: 'Settings sections' })).toBeVisible();
  await expect(shell().getByRole('complementary', { name: 'Tabs' })).toHaveCount(0);
  await expect(page().getByRole('button', { name: 'Close settings' })).toHaveCount(0);
  expect(await visibleViews()).toHaveLength(0);
  // The sections are always there, as in System Settings: no Hide button, and Ctrl+\ leaves them.
  const sections = () => shell().getByRole('navigation', { name: 'Settings sections' });
  await expect(shell().getByRole('button', { name: 'Hide Sections' })).toHaveCount(0);
  await shell().keyboard.press('Control+Backslash');
  await expect(sections()).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(page()).toHaveCount(0);
  await expect.poll(async () => (await visibleViews()).length).toBe(1);
  await openSettings();
  await shell().keyboard.press('Escape');
  await expect(page()).toHaveCount(0);
  await shell().keyboard.press('Control+,');
  await expect(page()).toBeVisible();
});

test('an app chosen from the launcher while Settings is open is the one that shows', async () => {
  await start([]);
  await openSettings();
  await go('Keyboard and shortcuts');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  await expect(page()).toHaveCount(0);
  await expect(shell().locator('.app')).toHaveAttribute('data-app', 'tasks');
  await expect(shell().locator('.strip-title')).not.toHaveText('Keyboard');
});

test('the sections are the ones Mobius has, in order, and each shows its own page', async () => {
  await start([]);
  await openSettings();
  const nav = shell().getByRole('navigation', { name: 'Settings sections' });
  // Sections with icons in groups, search at the top of the sidebar.
  await expect(nav.getByRole('button')).toHaveText(['General', 'Appearance', 'Notifications', 'Keyboard and shortcuts', 'Models', 'What Mobius can do', 'Voice', 'Instructions and memory', 'Accounts', 'Apps', 'Computers and phones', 'Storage and backup', 'Privacy', 'About']);
  await expect(shell().getByRole('complementary', { name: 'Sections' }).getByRole('searchbox', { name: 'Search settings' })).toBeVisible();
  await expect(page().getByRole('switch', { name: 'Reopen the last thread' })).toBeVisible();
  await go('What Mobius can do');
  // A section's pages are its groups, one card each, all on the one page.
  await expect.poll(() => page().locator('.settings-group').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Permission', 'Where it differs', 'More in What Mobius can do', 'Always allowed and always asked', 'What it did']);
  await go('Instructions and memory');
  await expect(page().getByRole('heading', { name: 'What Mobius remembers' }).first()).toBeVisible();
  await go('Models');
  await expect.poll(() => page().locator('.settings-group').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['A model for each job', 'Smaller jobs', 'How it picks', 'Models on this computer', 'More in Models']);
  // The chat model is a pop-up of what the services offer; the server's address is in AI services, Custom server.
  await expect(page().getByRole('combobox', { name: 'Chat model' })).toBeVisible();
  // Less used pages are a row on the page they belong to, which stays marked in the sidebar and leads back.
  await page().getByRole('button', { name: /^AI services/ }).click();
  await expect(page().locator('.settings-crumb')).toHaveText('Models › AI services');
  await expect(nav.locator('[aria-current="page"]')).toHaveText('Models');
  await page().getByRole('button', { name: 'Custom server…' }).click();
  await expect(page().getByLabel('Server address')).toHaveValue(model!.url);
  await page().locator('.settings-crumb').getByRole('button', { name: 'Models' }).click();
  await expect(page().getByRole('combobox', { name: 'Chat model' })).toBeVisible();
  await go('Keyboard and shortcuts');
  await expect(page().getByText('Ctrl+K')).toBeVisible();
});

test('search finds a setting by what it is about and jumps to it', async () => {
  await start([]);
  await openSettings();
  const search = shell().getByRole('searchbox', { name: 'Search settings' });
  await search.fill('revoke');
  const hit = page().getByRole('button', { name: /Always allowed/ });
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(page().locator('.settings-group[aria-label="Always allowed and always asked"]')).toBeVisible();
  await expect(page().locator('[data-setting="safety.kept.always-allowed"]')).toHaveAttribute('data-highlight', 'true');
  await expect(search).toHaveValue('');
  await search.fill('qqqzzz');
  await expect(page().getByText('No settings match')).toBeVisible();
});

test('the arrow keys move through search results, and each section opens at its top', async () => {
  await start([]);
  await openSettings();
  const search = shell().getByRole('searchbox', { name: 'Search settings' });
  await search.fill('zoom');
  const results = page().getByRole('list', { name: 'Search results' }).getByRole('button');
  await expect(results.first()).toBeVisible();
  await search.press('ArrowDown');
  await expect(results.first()).toBeFocused();
  await shell().keyboard.press('ArrowUp');
  await expect(search).toBeFocused();
  await search.press('ArrowDown');
  await shell().keyboard.press('Enter');
  await expect(page().locator('[data-highlight="true"]')).toBeInViewport();
  // Scrolled down one section, the next one starts at its top, not where the last one was.
  const content = page().locator('.settings-content');
  await content.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect.poll(() => content.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await go('Advanced');
  await expect.poll(() => content.evaluate((el) => el.scrollTop)).toBe(0);
});

test('Keyboard lists the keys Mobius keeps, and the floating Mobius does not share Ctrl+Shift+M with showing Mobius', async () => {
  await start([]);
  await openSettings();
  await go('Keyboard and shortcuts');
  await expect(page().getByRole('button', { name: 'Show or hide Mobius beside the work: Ctrl+Shift+M, cannot be changed' })).toBeDisabled();
  await expect(page().getByTestId('keys-littleMobius')).toHaveText('Not set');
  // A shortcut can't take one of them.
  await page().getByRole('button', { name: 'Change Open or close the floating Mobius, with your thread' }).click();
  await shell().keyboard.press('Control+Shift+M');
  await expect(page().getByRole('alert')).toContainText('Mobius keeps these keys');
  await expect(page().getByTestId('keys-littleMobius')).toHaveText('Not set');
});

test('Back and Forward go between the sections visited, and Escape while typing leaves the field, not Settings', async () => {
  await start([]);
  await openSettings();
  const tools = shell().getByRole('group', { name: 'Settings', exact: true });
  const back = tools.getByRole('button', { name: 'Back' });
  const forward = tools.getByRole('button', { name: 'Forward' });
  const title = shell().locator('.toolbar-sub');
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();
  await go('Appearance');
  await go('Advanced');
  await expect(title).toHaveText('Advanced');
  // Advanced is a row on General, which was visited on the way.
  await back.click();
  await expect(title).toHaveText('General');
  await back.click();
  await expect(title).toHaveText('Appearance');
  await shell().keyboard.press('Alt+ArrowLeft');
  await expect(title).toHaveText('General');
  await expect(back).toBeDisabled();
  await forward.click();
  await expect(title).toHaveText('Appearance');
  // A new section after going back drops what was ahead, as in a browser.
  await go('Keyboard and shortcuts');
  await expect(forward).toBeDisabled();
  // Typing in a field, Escape leaves the field and Settings stays; the next Escape closes it.
  await go('Advanced');
  // Steps per request is tucked away until search asks for it.
  const steps = page().getByRole('spinbutton', { name: 'Steps per request' });
  await expect(steps).toHaveCount(0);
  await findSetting(shell(), 'Steps per request');
  await steps.click();
  await shell().keyboard.press('Escape');
  await expect(page()).toBeVisible();
  await expect(steps).not.toBeFocused();
  await shell().keyboard.press('Escape');
  await expect(page()).toHaveCount(0);
});

test('settings back up to a file in Exports, a backup loads back, and Reset settings asks first', async () => {
  await start([]);
  await openSettings();
  await go('Storage and backup', 'Settings only');
  await page().getByRole('button', { name: 'Save a backup' }).click();
  await expect(page().getByRole('status').filter({ hasText: 'Saved in Files as Exports/Mobius settings' })).toBeVisible();
  // The file it saved loads back: every value in it is one Mobius knows.
  const file = { name: 'Mobius settings.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'mobius-settings', version: 1, preferences: { keepAwake: true, nope: 1 }, apps: {} })) };
  await page().getByLabel('Choose a settings backup').setInputFiles(file);
  await expect(page().getByRole('status').filter({ hasText: 'Loaded 1 setting; 1 not used here were left out.' })).toBeVisible();
  await page().getByRole('button', { name: 'Reset settings…' }).click();
  await page().getByRole('group', { name: 'Confirm resetting settings' }).getByRole('button', { name: 'Yes, reset settings' }).click();
  await expect(page().getByRole('status').filter({ hasText: 'Every setting is back as it came.' })).toBeVisible();
  await expect.poll(() => shell().evaluate(() => (window as unknown as { mobius: { preferences: { get: () => Promise<{ stayAwake: string }> } } }).mobius.preferences.get().then((p) => p.stayAwake))).toBe('plugged');
});

test('theme: choosing dark changes the whole app, and it is remembered', async () => {
  await start([]);
  await openSettings();
  await go('Appearance', 'Theme');
  await page().getByRole('radio', { name: 'Dark', exact: true }).check();
  // A hidden window never repaints, so its media query does not update; the main process is the source of truth.
  await expect.poll(() => windowIsDark(mobius!.app)).toBe(true);
  expect(JSON.parse(fs.readFileSync(path.join(mobius!.userData, 'appearance.json'), 'utf8')).theme).toBe('dark');
  await page().getByRole('radio', { name: 'Light', exact: true }).check();
  // A hidden window never repaints, so its media query does not update; the main process is the source of truth.
  await expect.poll(() => windowIsDark(mobius!.app)).toBe(false);
});

test('zoom scales the window and the page stays exactly in its slot', async () => {
  await start([]);
  await openSettings();
  await go('Appearance', 'Typography');
  await page().getByRole('slider', { name: 'Interface zoom' }).fill('1.25');
  await expect.poll(() => interfaceZoom(mobius!.app)).toBeCloseTo(1.25, 2);
  await shell().keyboard.press('Escape');
  await expect.poll(async () => (await visibleViews()).length).toBe(1);
  const slot = (await shell().getByTestId('surface-slot').boundingBox())!;
  await expect.poll(async () => {
    const view = (await visibleViews())[0]!;
    return [view.bounds.x - slot.x * 1.25, view.bounds.y - slot.y * 1.25, view.bounds.width - slot.width * 1.25, view.bounds.height - slot.height * 1.25].map((d) => Math.abs(d)).every((d) => d <= 3);
  }).toBe(true);
});

test('conversation text size changes only the conversation', async () => {
  await start([says(['Hello.'])]);
  await say('hi');
  await expect(log().locator('.msg.assistant')).toBeVisible();
  const before = await log().locator('.msg.assistant').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const chrome = await shell().locator('.chat-title, .strip-title').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  await openSettings();
  await go('Appearance', 'Typography');
  await page().getByRole('slider', { name: 'Thread text size' }).fill('1.4');
  await shell().keyboard.press('Escape');
  // The change travels to the main process and back, so it lands a moment after the page closes.
  await expect.poll(() => log().locator('.msg.assistant').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(before * 1.3);
  expect(await shell().locator('.chat-title, .strip-title').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBe(chrome);
});

test('approvals: what you allowed for good is listed, and removing it makes the agent ask again', async () => {
  await start([callsTool('clock-now', {}), says(['one']), callsTool('clock-now', {}), says(['two'])]);
  await say('time');
  await allowAlways('clock.now');
  await expect(log().locator('.msg.assistant').last()).toHaveText('one');
  await openSettings();
  await go('What Mobius can do');
  const list = page().getByRole('list', { name: 'Always allowed' });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('clock.read');
  await list.getByRole('button', { name: /Remove/ }).click();
  await expect(list.getByRole('listitem')).toHaveCount(0);
  await expect(page().getByText('Nothing is always allowed')).toBeVisible();
  await shell().keyboard.press('Escape');
  await say('time again');
  await expect(shell().getByRole('group', { name: 'Approval needed: clock.now' })).toBeVisible();
});

test('activity lists what was asked, allowed and run, in plain words and never what was typed', async () => {
  await start([callsTool('clock-now', {}), says(['done'])]);
  await say('my secret request text');
  await shell().getByRole('group', { name: 'Approval needed: clock.now' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('done');
  await openSettings();
  await go('What Mobius can do', 'What it did');
  const rows = page().getByRole('list', { name: 'Activity log' });
  await expect(rows).toContainText('Asked you about clock.read');
  await expect(rows).toContainText('You allowed clock.read');
  await expect(rows).toContainText('Finished clock.now');
  expect(await rows.textContent()).not.toContain('secret');
});

test('browser: sites you allowed are listed by site and can be removed', async () => {
  await start([callsTool('browser-open', { url: fixture.origin + '/second' }), says(['opened'])]);
  await say('open it');
  await allowAlways('browser.open');
  await expect(log().locator('.msg.assistant')).toHaveText('opened');
  await openSettings();
  await go('Browser');
  const list = page().getByRole('list', { name: 'Allowed sites' });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText(fixture.origin);
  await list.getByRole('button', { name: /Remove/ }).click();
  await expect(page().getByText('No sites are always allowed')).toBeVisible();
});

/** A new conversation, from the panel's All threads list. */
async function newConversation(): Promise<void> {
  await shell().getByRole('button', { name: 'All threads' }).click();
  await shell().getByRole('menu', { name: 'Threads' }).getByRole('menuitem', { name: 'New thread' }).click();
}

test('conversations are saved across restarts, listed, reopened and deleted', async () => {
  await start([says(['First answer.']), says(['Second answer.'])]);
  await say('Plan the harbour walk');
  await expect(log().locator('.msg.assistant')).toHaveText('First answer.');
  await newConversation();
  await expect(log().locator('.msg')).toHaveCount(0);
  await say('Order new nets');
  await expect(log().locator('.msg.assistant')).toHaveText('Second answer.');

  const userData = mobius!.userData;
  await mobius!.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_AGENT_URL: model!.url, MOBIUS_AGENT_MODEL: 'fake-model' }, userData });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  await expect(log().locator('.msg.user')).toHaveText('Order new nets');

  await openSettings();
  await go('Threads');
  const list = page().getByRole('list', { name: 'Saved threads' });
  await expect(list.getByRole('listitem')).toHaveText([/Order new nets/, /Plan the harbour walk/]);
  await list.getByRole('listitem').nth(1).getByRole('button', { name: 'Open' }).click();
  await expect(page()).toHaveCount(0);
  await expect(log().locator('.msg.user')).toHaveText('Plan the harbour walk');
  await expect(log().locator('.msg.assistant')).toHaveText('First answer.');

  await openSettings();
  await go('Threads');
  const item = page().getByRole('list', { name: 'Saved threads' }).getByRole('listitem').filter({ hasText: 'Order new nets' });
  await item.getByRole('button', { name: /Delete/ }).click();
  await expect(item.getByRole('button', { name: 'Confirm delete' })).toBeVisible();
  await item.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(page().getByRole('list', { name: 'Saved threads' }).getByRole('listitem')).toHaveCount(1);
});

test('the conversation menu in the panel switches between conversations and starts a new one', async () => {
  await start([says(['Alpha reply.']), says(['Beta reply.'])]);
  await say('Alpha topic');
  await expect(log().locator('.msg.assistant')).toHaveText('Alpha reply.');
  await newConversation();
  await say('Beta topic');
  await expect(log().locator('.msg.assistant')).toHaveText('Beta reply.');
  await shell().getByRole('button', { name: 'All threads' }).click();
  const menu = shell().getByRole('menu', { name: 'Threads' });
  await expect(menu.getByRole('menuitem')).toContainText(['Beta topic', 'Alpha topic', 'New thread']);
  await menu.getByRole('menuitem', { name: /Alpha topic/ }).click();
  await expect(menu).toHaveCount(0);
  await expect(log().locator('.msg.user')).toHaveText('Alpha topic');
  await shell().getByRole('button', { name: 'All threads' }).click();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('menu')).toHaveCount(0);
});

test('a technical setting Mobius decides by itself is off its page, found by search, and on the page once changed', async () => {
  await start([]);
  await openSettings();
  await go('Appearance');
  const row = page().locator('[data-setting$=".panel-gaps"]');
  await expect(page().getByRole('radio', { name: 'Dark', exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(page().locator('[data-setting$=".key-hints"], [data-setting$=".text-direction"]')).toHaveCount(0);
  await findSetting(shell(), 'Panels on the frame');
  await expect(row).toBeVisible();
  await row.getByRole('switch').click();
  await go('General');
  await go('Appearance');
  await expect(row).toBeVisible();
  // As it came again, it stays until the page is left, so the switch isn't taken away from under the pointer.
  await row.getByRole('switch').click();
  await expect(row).toBeVisible();
  await go('General');
  await go('Appearance');
  await expect(page().getByRole('radio', { name: 'Dark', exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);
});

test('Advanced: at the step limit Mobius answers with what it found', async () => {
  await start([callsTool('clock-now', {}), says(['unreachable']), callsTool('clock-now', {}), says(['Found the time; nothing is left.'])]);
  await say('time');
  await allowAlways('clock.now');
  await expect(log().locator('.msg.assistant')).toHaveText('unreachable');
  await newConversation();
  model!.requests.length = 0;
  await openSettings();
  await findSetting(shell(), 'Steps per request');
  await page().getByRole('spinbutton', { name: 'Steps per request' }).fill('1');
  await page().getByRole('spinbutton', { name: 'Steps per request' }).press('Enter');
  await expect(page().getByText('Saved', { exact: true })).toBeVisible();
  // The first Escape leaves the field, the second closes Settings.
  await shell().keyboard.press('Escape');
  await shell().keyboard.press('Escape');
  await expect(page()).toHaveCount(0);
  await say('time again');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Found the time; nothing is left.');
  expect(JSON.stringify(model!.requests.at(-1))).toContain('used all its steps');
});

test('Model: changing the model name is used by the next request', async () => {
  await start([says(['ok'])]);
  await openSettings();
  await go('AI services');
  await page().getByRole('button', { name: 'Custom server…' }).click();
  await page().getByLabel('Model', { exact: true }).fill('another-model');
  await page().getByRole('button', { name: 'Save', exact: true }).click();
  await shell().keyboard.press('Escape');
  await say('hi');
  await expect(log().locator('.msg.assistant')).toHaveText('ok');
  expect(model!.requests[0]!.model).toBe('another-model');
});

test('About shows the versions, the core, and where the data is', async () => {
  await start([]);
  await openSettings();
  await go('About');
  await expect(page().getByText('Web engine')).toBeVisible();
  await expect(page().getByRole('row', { name: /Core/ })).toContainText(/\d+\.\d+\.\d+/);
  await expect(page().getByText(mobius!.userData, { exact: false })).toBeVisible();
  await expect(page().getByRole('button', { name: 'Open data folder' })).toBeVisible();
});

test('the approvals page lists everything that is asked about every time, including acting on web pages', async () => {
  await start([]);
  await openSettings();
  await go('What Mobius can do');
  const row = page().locator('[data-setting="safety.kept.each-time"]');
  await expect(row).toContainText('Running commands');
  await expect(row).toContainText('on a website or in another program');
});

/** Opens what a voice page keeps closed until asked. */
const advanced = (page_: 'Listening' | 'Speaking') => page().getByRole('region', { name: page_, exact: true }).getByRole('button', { name: 'Advanced' }).click();

test('Voice: who listens and who speaks are saved, checked, and still there after a restart', async () => {
  await start([]);
  await openSettings();
  await go('Voice', 'Listening');
  await advanced('Listening');
  // The chat model's server in these tests is a plain OpenAI-format one, so listening through it is offered.
  await expect(page().getByRole('combobox', { name: 'Listen with' })).toHaveText('Chat server');
  // Listening on this computer: the one-time download and the accuracy (Moonshine first), and no speech model to name.
  await choose(page(), 'Listen with', 'This computer (free)');
  await expect(page().getByTestId('voice-device')).toBeVisible();
  await expect(page().getByRole('combobox', { name: 'Accuracy' })).toHaveText('Quick and light (Moonshine)');
  // Parakeet, the most accurate, credits NVIDIA; who spoke in meetings is its own small download.
  await choose(page(), 'Accuracy', 'Most accurate (Parakeet)');
  await expect(page().getByText('Parakeet TDT 0.6B v3 by NVIDIA', { exact: false })).toBeVisible();
  await expect(page().getByTestId('voice-device-speakers')).toBeVisible();
  await choose(page(), 'Accuracy', 'Quick and light (Moonshine)');
  await expect(page().getByRole('textbox', { name: 'Speech model' })).toHaveCount(0);
  await choose(page(), 'Listen with', 'Speech server on this computer');
  const address = page().getByRole('textbox', { name: 'Listening server address' });
  await address.fill('ftp://nope');
  await expect(page().getByRole('alert')).toContainText('http:// or https://');
  await address.fill('http://127.0.0.1:9/v1');
  await address.press('Enter');
  // Not running: the test says so, with the address.
  await page().getByRole('button', { name: 'Try listening' }).click();
  await expect(page().locator('.settings-group[aria-label="Listening"]').getByRole('alert')).toContainText('127.0.0.1:9');
  await go('Voice', 'Speaking');
  await advanced('Speaking');
  // On this computer, Mobius's own voice is the one offered, with no voice list. Its voice box waits until it is set up.
  await choose(page(), 'Speak with', 'This computer (free)');
  await expect(page().getByRole('combobox', { name: 'Voice on this computer' })).toHaveText("Mobius's voice (expressive)");
  await expect(page().getByTestId('voice-box')).toHaveCount(0);
  await expect(page().getByRole('switch', { name: 'Listen back' })).toHaveCount(0);
  await expect(page().getByRole('combobox', { name: 'Voice', exact: true })).toHaveCount(0);
  await choose(page(), 'Speak with', 'ElevenLabs');
  await expect(page().getByText('ElevenLabs needs its key, added in Models, AI services.')).toBeVisible();
  await page().getByRole('button', { name: 'Try speaking' }).click();
  await expect(page().locator('.settings-group[aria-label="Speaking"]').getByRole('alert')).toContainText('AI services');
  // The field saves itself when you leave it.
  await page().getByRole('textbox', { name: 'Voice', exact: true }).fill('Rachel');
  await page().getByRole('textbox', { name: 'Voice', exact: true }).blur();
  await expect.poll(() => JSON.parse(fs.readFileSync(path.join(mobius!.userData, 'preferences.json'), 'utf8')).speakVoice).toBe('Rachel');

  const userData = mobius!.userData;
  await mobius!.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_AGENT_URL: model!.url, MOBIUS_AGENT_MODEL: 'fake-model' }, userData });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  await openSettings();
  await go('Voice', 'Listening');
  // With a speech server of the person's own in use, Advanced is open already.
  await expect(page().getByRole('combobox', { name: 'Listen with' })).toHaveText('Speech server on this computer');
  await expect(page().getByRole('textbox', { name: 'Listening server address' })).toHaveValue('http://127.0.0.1:9/v1');
  await go('Voice', 'Speaking');
  await expect(page().getByText('ElevenLabs is speaking.', { exact: false })).toBeVisible();
  await advanced('Speaking');
  await expect(page().getByRole('combobox', { name: 'Speak with' })).toHaveText('ElevenLabs');
  await expect(page().getByRole('textbox', { name: 'Voice', exact: true })).toHaveValue('Rachel');
});

test("the voice box: a voice described, tuned, saved under a name, and back with one pick after a restart", async () => {
  // The voice's models are 400 MB, so only their state is made up here. Everything else is the real thing.
  const ready = () => shell().evaluate(() => {
    const voice = window.mobius.voice!;
    voice.deviceStatus = (model) => Promise.resolve({ state: model === 'designer' ? 'absent' : 'ready', model: model ?? 'nano', available: true, bytes: 407_000_000 });
  });
  const saved = () => JSON.parse(fs.readFileSync(path.join(mobius!.userData, 'preferences.json'), 'utf8')) as Record<string, unknown>;
  const box = () => page().getByTestId('voice-box');
  const making = () => page().getByTestId('new-voice');
  const voice = (name: string) => page().getByRole('radio', { name, exact: true });
  await start([]);
  await ready();
  await openSettings();
  await go('Voice', 'Speaking');
  // Speaking is off at first. A press picks a voice, turns speaking on, and plays the sample kept with the app.
  await expect(page().getByText('Speaking is off. Pick a voice', { exact: false })).toBeVisible();
  await expect(voice('Rose')).toHaveCount(0);
  await voice('Miles').check();
  await expect(page().locator('.voice-card[data-playing]')).toContainText('Miles');
  await expect.poll(saved).toMatchObject({ speakWith: 'device', speakVoice: 'nano:miles' });
  await page().getByRole('button', { name: 'All voices' }).click();
  await expect(voice('Rose')).toBeAttached();
  await page().getByRole('button', { name: 'Fewer voices' }).click();
  // Without the voice maker, a description gets the closest voice, tuned to fit.
  await making().getByRole('textbox', { name: 'Describe a voice' }).fill('An old wizard, slow and a bit husky');
  await making().getByRole('button', { name: 'Make' }).click();
  await expect(making().getByText('Starting from Walter', { exact: false })).toBeVisible();
  await expect(voice('Walter')).toBeChecked();
  await expect(box()).toHaveCount(0);
  await page().getByRole('button', { name: 'Fine-tune' }).click();
  // The wizard is already lower than Walter, so the press is what is waited for, not any low pitch.
  const made = (saved().speakTune as Record<string, number>).pitch!;
  await box().getByRole('slider', { name: 'Pitch', exact: true }).press('ArrowLeft');
  await expect.poll(() => (saved().speakTune as Record<string, number>).pitch).toBeLessThan(made);
  const tune = saved().speakTune;
  // Another voice starts as it was made, and the tuning can be put back.
  await voice('Claire').check();
  await expect.poll(() => saved().speakTune).toEqual({});
  await page().getByRole('button', { name: 'Put back my fine-tuning' }).click();
  await expect.poll(saved).toMatchObject({ speakVoice: 'nano:claire', speakTune: tune });
  await voice('Walter').check();
  await page().getByRole('button', { name: 'Put back my fine-tuning' }).click();
  await expect.poll(saved).toMatchObject({ speakVoice: 'nano:walter', speakTune: tune });
  await box().getByRole('textbox', { name: 'Name this voice' }).fill('Grandad');
  await box().getByRole('button', { name: 'Save voice' }).click();
  await expect(voice('Grandad')).toBeChecked();
  // Changing it leaves the saved one as it was.
  await voice('Claire').check();
  await expect(voice('Grandad')).not.toBeChecked();
  await expect.poll(() => saved().speakVoice).toBe('nano:claire');

  const userData = mobius!.userData;
  await mobius!.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_AGENT_URL: model!.url, MOBIUS_AGENT_MODEL: 'fake-model' }, userData });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  await ready();
  await openSettings();
  await go('Voice', 'Speaking');
  await voice('Grandad').check();
  await expect.poll(saved).toMatchObject({ speakVoice: 'nano:walter', speakTune: tune });
  await page().getByRole('button', { name: 'Remove Grandad' }).click();
  await expect(voice('Grandad')).toHaveCount(0);
  // A kind of character brings its effects, and a voice outside the first six joins them while it is in use.
  await making().getByRole('textbox', { name: 'Describe a voice' }).fill('A masked villain');
  await making().getByRole('button', { name: 'Make' }).click();
  await expect(voice('Victor')).toBeChecked();
  await expect(making().getByText('as a villain', { exact: false })).toBeVisible();
  await expect.poll(() => saved().speakTune).toMatchObject({ mask: 0.7, breathing: 0.7, pitch: -4 });
});

test('a voice from a recording: a sound file becomes a voice kept under its name, and removing it takes the copy away', async () => {
  // Six seconds of bursts at 16 kHz, as loud as quiet talking, after two seconds of nothing.
  const rate = 16_000;
  const sound = Buffer.alloc(44 + rate * 8 * 2);
  sound.write('RIFF', 0); sound.writeUInt32LE(sound.length - 8, 4); sound.write('WAVEfmt ', 8); sound.writeUInt32LE(16, 16); sound.writeUInt16LE(1, 20); sound.writeUInt16LE(1, 22);
  sound.writeUInt32LE(rate, 24); sound.writeUInt32LE(rate * 2, 28); sound.writeUInt16LE(2, 32); sound.writeUInt16LE(16, 34); sound.write('data', 36); sound.writeUInt32LE(sound.length - 44, 40);
  for (let i = rate * 2; i < rate * 8; i++) if (i % 5600 < 4800) sound.writeInt16LE(Math.round(Math.sin(i / 12) * 1500), 44 + i * 2);
  const saved = () => JSON.parse(fs.readFileSync(path.join(mobius!.userData, 'preferences.json'), 'utf8')) as Record<string, unknown>;
  const box = () => page().getByTestId('new-voice');
  const voice = (name: string) => page().getByRole('radio', { name, exact: true });
  await start([]);
  // The models are 600 MB, so what needs them is made up; the file is really played, trimmed and handed over.
  await shell().evaluate(() => {
    const voice = window.mobius.voice!;
    const seen = window as unknown as { heard: string[]; forgot: string[] };
    seen.heard = []; seen.forgot = [];
    voice.deviceStatus = (model) => Promise.resolve({ state: 'ready', model: model ?? 'nano', available: true, bytes: 1 });
    voice.fromRecording = (wav) => { seen.heard.push(wav); return Promise.resolve({ ok: true, voice: 'nano:mine-0a1b2c' }); };
    voice.forget = (gone) => { seen.forgot.push(gone); return Promise.resolve({ ok: true }); };
  });
  await openSettings();
  await go('Voice', 'Speaking');
  await voice('Mobius').check();
  const file = box().getByLabel('Sound file to make a voice from');
  await file.setInputFiles({ name: 'empty.wav', mimeType: 'audio/wav', buffer: Buffer.concat([sound.subarray(0, 44), Buffer.alloc(sound.length - 44)]) });
  await expect(box().getByRole('alert')).toContainText('too little talking');
  await file.setInputFiles({ name: 'Aunt May.wav', mimeType: 'audio/wav', buffer: sound });
  await expect(voice('Aunt May')).toBeChecked();
  const heard = Buffer.from((await shell().evaluate(() => (window as unknown as { heard: string[] }).heard))[0]!, 'base64');
  expect([heard.readUInt16LE(22), heard.readUInt32LE(24), heard.length]).toEqual([1, 24_000, 44 + 24_000 * 5 * 2]);
  await expect.poll(() => saved().speakVoice).toBe('nano:mine-0a1b2c');
  await page().getByRole('button', { name: 'Remove Aunt May' }).click();
  await expect.poll(() => saved().speakVoice).toBe('mobius');
  expect(await shell().evaluate(() => (window as unknown as { forgot: string[] }).forgot)).toEqual(['nano:mine-0a1b2c']);
  // The microphone (a pretend one here): the words to read are shown until it is done.
  await box().getByRole('button', { name: 'Record a voice' }).click();
  await expect(box().getByText('Read this aloud', { exact: false })).toBeVisible();
  await box().getByRole('button', { name: 'Done reading' }).click();
  await expect(box().getByRole('alert')).toContainText('too little talking');
});

test('a brand new voice from a description: three takes to hear, and only the one kept is saved', async () => {
  const saved = () => JSON.parse(fs.readFileSync(path.join(mobius!.userData, 'preferences.json'), 'utf8')) as { speakVoice?: string; speakTune?: unknown; myVoices?: { name: string }[] };
  const box = () => page().getByTestId('new-voice');
  const voice = (name: string) => page().getByRole('radio', { name, exact: true });
  await start([]);
  // The voice maker is 1.4 GB, so its answers are made up: one that fails, then a voice each time.
  await shell().evaluate(() => {
    const voice = window.mobius.voice!;
    const seen = window as unknown as { forgot: string[] };
    seen.forgot = [];
    let take = 0;
    const silence = `data:audio/wav;base64,${btoa(String.fromCharCode(82, 73, 70, 70, 36, 62, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 128, 62, 0, 0, 2, 0, 16, 0, 100, 97, 116, 97, 0, 62, 0, 0) + '\0'.repeat(15_872))}`;
    voice.deviceStatus = (model) => Promise.resolve({ state: 'ready', model: model ?? 'nano', available: true, bytes: 1 });
    voice.make = () => Promise.resolve(take++ === 0 ? { ok: false, error: 'The computer ran out of memory.' } : { ok: true, voice: `nano:mine-0a${take}`, speakTune: { mask: 0.7 }, sample: silence });
    voice.forget = (gone) => { seen.forgot.push(gone); return Promise.resolve({ ok: true }); };
  });
  await openSettings();
  await go('Voice', 'Speaking');
  await voice('Mobius').check();
  await box().getByRole('button', { name: 'Masked villain' }).click();
  await expect(box().getByRole('textbox', { name: 'Describe a voice' })).toHaveValue(/^A masked villain/);
  const make = box().getByRole('button', { name: 'Make' });
  await make.click();
  await expect(box().getByText('The computer ran out of memory.')).toBeVisible();
  await make.click();
  await expect(box().getByRole('button', { name: 'Keep take 3' })).toBeVisible();
  await expect(box().getByRole('alert')).toHaveCount(0);
  // Hearing one saves nothing.
  await box().getByRole('button', { name: 'Hear take 2' }).click();
  await expect(box().locator('.voice-take[data-playing]')).toContainText('Take 2');
  expect(saved()).toMatchObject({ speakVoice: 'mobius' });
  await box().getByRole('button', { name: 'Keep take 2' }).click();
  await expect(voice('A masked villain')).toBeChecked();
  await expect(box().getByText('Kept as A masked villain')).toBeVisible();
  await expect.poll(saved).toMatchObject({ speakVoice: 'nano:mine-0a3', speakTune: { mask: 0.7 }, myVoices: [{ name: 'A masked villain' }] });
  // Another can be kept beside it, and starting over takes away only the one nobody kept.
  await box().getByRole('button', { name: 'Keep take 3' }).click();
  await expect(voice('A masked villain 2')).toBeChecked();
  await make.click();
  await expect(box().getByRole('button', { name: 'Keep take 3' })).toBeVisible();
  expect(await shell().evaluate(() => (window as unknown as { forgot: string[] }).forgot)).toEqual(['nano:mine-0a2']);
});

test('listening back says when it cannot run, and what would make it', async () => {
  await start([]);
  // What is set up here is made up: Mobius's voice and Whisper, and Moonshine once it is asked for.
  await shell().evaluate(async () => {
    const voice = window.mobius.voice!;
    const here = new Set(['nano', 'base.en']);
    const status = (model: string) => ({ state: here.has(model) ? 'ready' : 'absent', model, available: true, bytes: 141_000_000 }) as never;
    const listeners = new Set<(s: never) => void>();
    const tell = (s: never) => listeners.forEach((l) => l(s));
    voice.deviceStatus = (model) => Promise.resolve(status(model ?? 'base.en'));
    voice.onDevice = (l) => { listeners.add(l as never); return () => { listeners.delete(l as never); }; };
    voice.deviceSetup = (model) => { here.add(model ?? ''); tell(status(model ?? '')); return Promise.resolve(status(model ?? '')); };
    await window.mobius.preferences.set({ speakWith: 'device', speakVoice: 'mobius', listenModel: 'base.en' });
  });
  await openSettings();
  await go('Voice', 'Speaking');
  await advanced('Speaking');
  const row = page().getByRole('region', { name: 'Listen back before speaking', exact: true });
  await expect(row.getByRole('note')).toContainText('It needs Moonshine');
  await row.getByRole('button', { name: /^Set up/ }).click();
  await expect(row.getByRole('note')).toContainText('is the listener, to save memory');
  await row.getByRole('button', { name: 'Listen with Moonshine' }).click();
  await expect(row.getByRole('note')).toHaveCount(0);
  await expect.poll(async () => (await shell().evaluate(() => window.mobius.preferences.get())).listenModel).toBe('moonshine');
});

test('a voice is changed by saying so, undone, and kept as a voice of its own with the first one as it was', async () => {
  const saved = () => JSON.parse(fs.readFileSync(path.join(mobius!.userData, 'preferences.json'), 'utf8')) as Record<string, unknown>;
  const voice = (name: string) => page().getByRole('radio', { name, exact: true });
  const box = () => page().getByRole('group', { name: 'Change this voice' });
  await start([]);
  // The models are 340 MB, so they are only said to be here; the change itself is the real one.
  await shell().evaluate(() => { window.mobius.voice!.deviceStatus = (model) => Promise.resolve({ state: 'ready', model: model ?? 'nano', available: true, bytes: 1 }); });
  await openSettings();
  await go('Voice', 'Speaking');
  await voice('Miles').check();
  const say = async (words: string) => {
    await box().getByRole('textbox', { name: 'Say what to change' }).fill(words);
    await box().getByRole('button', { name: 'Change', exact: true }).click();
  };
  await say('purple');
  await expect(box().getByRole('alert')).toContainText('Try words like deeper');
  await say('deeper and a bit slower');
  await expect(box().getByText('Deeper, slower.')).toBeVisible();
  await expect.poll(saved).toMatchObject({ speakVoice: 'nano:miles', speakTune: { pitch: -1.75 }, speakSpeed: 0.95 });
  await box().getByRole('button', { name: 'Undo' }).click();
  await expect.poll(saved).toMatchObject({ speakTune: {}, speakSpeed: 1 });
  await say('warmer');
  await expect.poll(saved).toMatchObject({ speakTune: { warmth: 0.35 } });
  await box().getByRole('button', { name: 'Keep as a new voice' }).click();
  await expect(voice('Miles, warmer')).toBeChecked();
  await voice('Miles').check();
  await expect.poll(saved).toMatchObject({ speakVoice: 'nano:miles', speakTune: {}, myVoices: [{ name: 'Miles, warmer', voice: 'nano:miles', tune: { warmth: 0.35 }, speed: 1 }] });
});

test('search at the top of the sidebar finds settings by their old names too', async () => {
  await start([]);
  await openSettings();
  const search = shell().getByRole('searchbox', { name: 'Search settings' });
  await search.fill('providers');
  await expect(page().getByRole('list', { name: 'Search results' })).toContainText('AI services');
  await search.fill('kokoro');
  await page().getByRole('button', { name: /Voice model/ }).click();
  await expect(page().locator('.settings-group[aria-label="Speaking"]')).toBeVisible();
});

test('Software update: About shows the version and says the updater is off in this build; the switch is kept', { tag: '@shell', annotation: { type: 'needs the shell', description: "Software update is the shell's" } }, async () => {
  await start([]);
  await openSettings();
  await go('About');
  const status = page().locator('[data-update-state]');
  await expect(status).toHaveAttribute('data-update-state', 'off');
  await expect(status).toContainText('off');
  await expect(page().getByRole('button', { name: 'Check for updates' })).toBeDisabled();
  const auto = page().getByRole('switch', { name: 'Automatically install updates' });
  await expect(auto).toBeChecked();
  await auto.uncheck();
  await expect.poll(() => JSON.parse(fs.readFileSync(path.join(mobius!.userData, 'preferences.json'), 'utf8')).autoUpdate).toBe(false);
  // Nothing in the toolbar: there is no update waiting.
  await expect(shell().getByRole('button', { name: /Restart to install/ })).toHaveCount(0);
});

test('Usage counts a model call, groups it by model and app, and clears after asking', async () => {
  await start([says(['ok'])]);
  await say('hello');
  await expect(log().locator('.msg.assistant')).toHaveText('ok');
  await openSettings();
  await go('Usage');
  const totals = page().getByRole('region', { name: 'Totals' });
  await expect(totals).toContainText(/Requests\s*1(?!\d)/, { timeout: 10_000 });
  await expect(page().getByRole('table', { name: 'Usage by model' })).toContainText('fake-model');
  await page().getByRole('tab', { name: 'App' }).click();
  await expect(page().getByRole('table', { name: 'Usage by app' }).getByRole('row')).toHaveCount(2);
  await expect(page().getByRole('button', { name: 'Copy as CSV' })).toBeEnabled();
  await page().getByRole('button', { name: 'Clear usage…' }).click();
  await page().getByRole('group', { name: 'Confirm clearing usage' }).getByRole('button', { name: 'Clear all usage' }).click();
  await expect(page().getByText('Nothing used in this period.').first()).toBeVisible();
});

test('Accounts lists one row per account, opens its own page, and Add account offers each provider', async () => {
  await start([]);
  // An account signed in to once and switched off for every app stays listed, as Internet Accounts keeps it.
  await shell().evaluate(() => window.mobius.accounts!.remember({ provider: 'google', email: 'ana@gmail.com' }));
  await openSettings();
  await go('Accounts');
  await expect(shell().locator('.toolbar-sub')).toHaveText('Accounts');
  const list = page().getByRole('list', { name: 'Accounts' });
  const ana = list.getByRole('button', { name: /ana@gmail\.com/ });
  await expect(ana).toContainText('Not on for any app');
  // Model plans and connectors each have their own card below.
  await expect(page().getByRole('heading', { name: 'AI plans and keys' })).toBeVisible();
  await expect(page().getByRole('list', { name: 'AI plans and keys' })).toBeVisible();
  await expect(page().getByRole('list', { name: 'Connectors' })).toBeVisible();
  await expect(page().getByRole('button', { name: 'Find more in Store' })).toBeVisible();

  await ana.click();
  await expect(page().locator('.settings-crumb')).toHaveText('Accounts › ana@gmail.com');
  await expect(page().getByRole('heading', { name: 'ana@gmail.com' })).toBeVisible();
  await expect(page().getByText('Google · Connected')).toBeVisible();
  const apps = page().getByRole('list', { name: 'Apps' });
  await expect(apps.getByRole('switch')).toHaveCount(3);
  for (const app of ['Mail', 'Calendar', 'Files']) await expect(apps.getByRole('switch', { name: app })).not.toBeChecked();
  // An account's page is a step: Back returns to the list, Forward to the account.
  await shell().keyboard.press('Alt+ArrowLeft');
  await expect(ana).toBeVisible();
  await shell().keyboard.press('Alt+ArrowRight');
  await expect(page().getByRole('heading', { name: 'ana@gmail.com' })).toBeVisible();

  // Remove account… asks once more, then the account is gone.
  await page().getByRole('button', { name: 'Remove account…' }).click();
  const sheet = shell().getByRole('alertdialog', { name: 'Remove ana@gmail.com' });
  await expect(sheet).toContainText('stay with Google');
  await sheet.getByRole('button', { name: 'Remove' }).click();
  await expect(list.getByRole('button', { name: /ana@gmail\.com/ })).toHaveCount(0);
  expect(await shell().evaluate(() => window.mobius.accounts!.list())).toEqual([]);

  await list.getByRole('button', { name: 'Add account…' }).click();
  const add = shell().getByRole('dialog', { name: 'Add account' });
  // Each row's name, without its mark's letter.
  await expect(add.getByRole('list', { name: 'Providers' }).locator('.conn-account')).toHaveText(['Google', 'Microsoft', 'iCloud', 'Fastmail', 'Slack', 'Dropbox', 'Other account…']);
  // iCloud and Fastmail open their own form at once, with the provider chosen.
  await add.getByRole('button', { name: 'Fastmail' }).click();
  await expect(shell().getByRole('dialog', { name: 'Add a mail account' }).getByRole('combobox', { name: 'Provider' })).toHaveValue('fastmail');
  // The provider follows an address that says whose it is, until it is chosen by hand.
  const form = shell().getByRole('dialog', { name: 'Add a mail account' });
  await form.getByRole('textbox', { name: 'Email address' }).fill('ana@gmail.com');
  await expect(form.getByRole('combobox', { name: 'Provider' })).toHaveValue('gmail');
  await expect(form).toContainText('myaccount.google.com/apppasswords');
  await form.getByRole('combobox', { name: 'Provider' }).selectOption('yahoo');
  await form.getByRole('textbox', { name: 'Email address' }).fill('ana@icloud.com');
  await expect(form.getByRole('combobox', { name: 'Provider' })).toHaveValue('yahoo');
  await shell().keyboard.press('Escape');
  await list.getByRole('button', { name: 'Add account…' }).click();
  await add.getByRole('button', { name: 'Other account…' }).click();
  await expect(add.getByRole('list', { name: 'Kinds of account' }).locator('.conn-account')).toHaveText(['Mail account', 'CalDAV calendar', 'Calendar subscription', 'CardDAV contacts', 'WebDAV or S3 drive', 'Matrix', 'Telegram', 'Phone line']);
  await add.getByRole('button', { name: 'Back' }).click();
  await expect(add.getByRole('list', { name: 'Providers' })).toBeVisible();
  await add.getByRole('button', { name: 'Other account…' }).click();
  await add.getByRole('button', { name: 'CardDAV contacts' }).click();
  // Contacts' accounts are on the Contacts app's own page.
  await expect(page().locator('.settings-crumb')).toHaveText('Apps › Contacts');
  await expect(page().locator('[data-setting$=".contacts-accounts"]')).toBeVisible();
});

test('the morning brief: Write one now asks in Ask mode, and it lands on the Desk written, with Play and Done', async () => {
  await start([says(['## Today\n\n- Two tasks due, one overdue\n- Dentist at 15:00'])]);
  // The test window often does not have the focus, so a finished request says so in a notice, and the window coming to
  // the front just after opens that request's chat (the person most likely came for it). Here the Inbox is the point.
  await shell().evaluate(() => window.mobius.preferences.set({ notifyFinished: false }));
  await openSettings();
  await go('Schedules', 'Morning brief');
  const brief = page().getByRole('switch', { name: 'Morning brief' });
  // The tests start with it off, so nothing is asked on its own.
  await expect(brief).not.toBeChecked();
  await page().getByRole('button', { name: 'Write one now' }).click();
  await expect(page().getByRole('status').filter({ hasText: 'It will be on the Desk' })).toBeVisible();
  // It only reads, and only in the apps it looks at.
  await expect.poll(() => model!.requests.length).toBe(1);
  const request = model!.requests[0]!;
  expect(JSON.stringify(request.messages)).toContain('Give me my morning brief for');
  const tools = ((request.tools ?? []) as Array<{ function?: { name?: string }; name?: string }>).map((t) => t.function?.name ?? t.name ?? '');
  expect(tools.length).toBeGreaterThan(0);
  // Beside Mobius's own (its to-do list, asking you), only those apps' tools, and none that change them.
  const apps = tools.filter((t) => !['todo-write', 'ask-person'].includes(t));
  expect(apps.length).toBeGreaterThan(0);
  expect(apps.every((t) => /^(tasks|calendar|mail)-/.test(t))).toBe(true);
  expect(apps.some((t) => /add|delete|send|draft|move/.test(t))).toBe(false);

  await shell().keyboard.press('Escape');
  await expect(page()).toHaveCount(0);
  await goToPlace(shell(), 'Desk');
  const desk = shell().getByRole('region', { name: 'The Desk' });
  // It is listed once its chat is no longer working and what it wrote is read back (each a read of the core, which
  // takes most of a second on a busy Windows runner).
  const inbox = desk.getByRole('region', { name: 'Made for you' });
  await expect(inbox.getByRole('button', { name: 'Morning brief', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(inbox.getByRole('list').first().getByRole('listitem')).toHaveText(['Today', 'Two tasks due, one overdue', 'Dentist at 15:00']);
  // Nothing speaks until Play; with no voice chosen, it says so and how to set one up.
  await inbox.getByRole('button', { name: 'Play Morning brief' }).click();
  await expect(inbox.getByRole('alert')).toBeVisible();
  await inbox.getByRole('button', { name: 'Done with Morning brief' }).click();
  await expect(inbox.getByRole('button', { name: 'Morning brief', exact: true })).toHaveCount(0);
});

test('Foresight: turned on in Settings it reads what is there, asks no model for nothing, and turns off as easily', async () => {
  await start([says(['x'])]);
  await openSettings();
  await go('Foresight');
  const on = page().getByRole('switch', { name: 'Get things ready' });
  // The tests start with it off, so nothing is asked on its own.
  await expect(on).not.toBeChecked();
  await expect(page().getByRole('switch', { name: 'Messages' })).not.toBeChecked();
  await expect(page().getByRole('button', { name: 'Look now' })).toBeDisabled();
  // Off, the host asks no model, whatever the window sends.
  const ask = () => shell().evaluate(() => window.mobius.foresight!.ask({ step: 'look', system: 'Answer.', schema: { type: 'object' }, items: [{ id: 'a', prompt: 'Is it worth it?' }] }));
  expect(await ask()).toMatchObject({ ok: false, why: 'off' });
  await on.click();
  await expect(on).toBeChecked();
  // With no mail, events or bills there is nothing to ask a model about: it says so, and nothing is spent.
  await expect(page().locator('[data-setting$=".foresight-last"]')).toContainText('Nothing new to read', { timeout: 15_000 });
  expect(model!.requests.length).toBe(0);
  // It works with whatever service the person has: here their own server, whose model is asked and no other.
  const picked = () => shell().evaluate(async () => { const p = await window.mobius.preferences.get(); return [p.foresightModel, p.foresightWriter]; });
  expect(await picked()).toEqual(['server|fake-model', '']);
  await expect(page().getByRole('radio', { name: /Fake Model/ })).toBeChecked();
  await expect(page().locator('[data-setting$=".foresight-reads"]')).toContainText('Fake Model');
  expect(await ask()).toMatchObject({ ok: true });
  expect(model!.requests.length).toBeGreaterThan(0);
  // It takes off again as easily, and stays off.
  await on.click();
  await expect(on).not.toBeChecked();
  expect(await shell().evaluate(async () => (await window.mobius.preferences.get()).foresight)).toBe('off');
});

test('Browser › Privacy and Downloads keep their choices, choose a folder and clear browsing data', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-dl-'));
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_TEST_DOWNLOAD_FOLDER: folder } });
  await openSettings();
  const search = shell().getByRole('searchbox', { name: 'Search settings' });
  await search.fill('third-party cookies');
  await page().getByRole('button', { name: /Block third-party cookies/ }).click();
  await expect(page().locator('[data-setting="browser.privacy.third-party-cookies"]')).toHaveAttribute('data-highlight', 'true');
  const block = page().getByRole('switch', { name: 'Block third-party cookies' });
  await expect(block).not.toBeChecked();
  await block.click();
  await page().getByRole('switch', { name: 'Always use secure connections' }).click();
  await expect.poll(() => {
    try { return JSON.parse(fs.readFileSync(path.join(mobius!.userData, 'browser-settings.json'), 'utf8')) as Record<string, unknown>; } catch { return {}; }
  }).toMatchObject({ blockThirdPartyCookies: true, httpsOnly: true });
  // Blocking ads is off until asked for; a site where they are allowed can be taken off the list again.
  const ads = page().getByRole('switch', { name: 'Block ads and trackers' });
  await expect(ads).not.toBeChecked();
  await ads.click();
  await shell().evaluate(() => window.mobius.browserSettings!.set({ adsAllowedOn: ['news.example'] }));
  await page().getByRole('button', { name: 'Block on news.example again' }).click();
  await expect(page().getByRole('list', { name: 'Sites where ads are allowed' })).toHaveCount(0);
  await expect.poll(() => JSON.parse(fs.readFileSync(path.join(mobius!.userData, 'browser-settings.json'), 'utf8')) as Record<string, unknown>).toMatchObject({ blockAds: true, adsAllowedOn: [] });
  // Clear browsing data: cookies and cached files are ticked to start with.
  await page().getByRole('button', { name: 'Clear data' }).click();
  await expect(page().getByRole('status').filter({ hasText: /Cleared|nothing to clear/ })).toBeVisible();

  await search.fill('downloads folder');
  await page().getByRole('button', { name: /Save downloads in/ }).click();
  await expect(page().locator('[data-setting="browser.downloads.download-folder"]')).toHaveAttribute('data-highlight', 'true');
  await page().getByRole('button', { name: 'Change…' }).click();
  await expect(page().getByLabel('Download folder')).toHaveText(folder);
  await page().getByRole('switch', { name: 'Ask where to save each file' }).click();
  await expect.poll(() => JSON.parse(fs.readFileSync(path.join(mobius!.userData, 'browser-settings.json'), 'utf8')) as Record<string, unknown>).toMatchObject({ downloadFolder: folder, askWhereToSave: true });
  await page().getByRole('button', { name: 'Use Downloads' }).click();
  await expect(page().getByLabel('Download folder')).toHaveText('Your Downloads folder');

  await search.fill('page zoom');
  await page().getByRole('button', { name: /Page zoom/ }).first().click();
  await expect(page().locator('[data-setting="browser.general.default-zoom"]')).toHaveAttribute('data-highlight', 'true');
  await expect(page().getByRole('switch', { name: 'Check spelling in web pages' })).toBeChecked();
});

test('your instructions go with every message, and an app\'s own with them', async () => {
  await start([says(['Short.'])]);
  await openSettings();
  await go('Instructions and memory');
  await page().getByRole('textbox', { name: 'Your instructions' }).fill('Write short.\nNo jargon.');
  await page().getByRole('combobox', { name: 'Add instructions for an app' }).click();
  await shell().getByRole('option', { name: 'Mail', exact: true }).click();
  await page().getByRole('textbox', { name: 'Instructions for Mail' }).fill('Sign off with my first name.');
  await page().getByRole('heading', { name: 'Instructions and memory' }).click();
  await expect.poll(() => shell().evaluate(() => window.mobius.preferences.get().then((p) => [p.ownInstructions, p.appInstructions]))).toEqual(['Write short.\nNo jargon.', { mail: 'Sign off with my first name.' }]);
  await shell().keyboard.press('Escape');
  await expect(page()).toHaveCount(0);
  await say('hello');
  await expect(log()).toContainText('Short.', { timeout: 15_000 });
  const told = JSON.stringify(model!.requests[0]);
  expect(told).toContain('No jargon.');
  expect(told).toContain('For work in Mail: Sign off with my first name.');
});

test('a website has a rule of its own, and every website is asked about once for the job or every time', async () => {
  await start([]);
  await openSettings();
  await go('What Mobius can do');
  await page().getByRole('radio', { name: 'On websites' }).click();
  const kept = () => shell().evaluate(() => window.mobius.preferences.get().then((p) => [p.websiteUse, p.websiteRules]));
  await page().getByRole('combobox', { name: 'Fill in, tick and click' }).click();
  await shell().getByRole('option', { name: 'Ask every time' }).click();
  await expect.poll(kept).toEqual(['ask', []]);
  const site = page().getByRole('textbox', { name: 'Website' });
  await site.fill('not a site');
  await site.press('Enter');
  await expect(page().getByRole('alert')).toHaveText('Type the website’s address, such as mybank.example.');
  // An address pasted whole is kept as its site.
  await site.fill('https://www.MyBank.example/login?next=1');
  await site.press('Enter');
  await page().getByRole('combobox', { name: 'Rule for mybank.example' }).click();
  await shell().getByRole('option', { name: 'Only look' }).click();
  await expect.poll(kept).toEqual(['ask', [{ site: 'mybank.example', rule: 'look' }]]);
  await page().getByRole('button', { name: 'Remove the rule for mybank.example' }).click();
  await expect.poll(kept).toEqual(['ask', []]);
  // Searching for it opens the part it is in.
  await page().getByRole('radio', { name: 'In apps' }).click();
  await page().getByRole('searchbox').or(shell().getByRole('searchbox', { name: 'Search settings' })).first().fill('only look');
  await page().getByRole('button', { name: /Websites with their own rule/ }).first().click();
  await expect(page().locator('[data-setting="safety.differs.website-rules"]')).toHaveAttribute('data-highlight', 'true');
});

test('the microphone and the speaker are chosen by name, looked up only when reached for', async () => {
  await start([]);
  await shell().evaluate(() => {
    const w = window as unknown as { looked: number; asked: unknown[] };
    w.looked = 0; w.asked = [];
    navigator.mediaDevices.enumerateDevices = () => { w.looked += 1; return Promise.resolve([['audioinput', 'default', 'Default'], ['audioinput', 'm1', 'Desk microphone'], ['audiooutput', 's1', 'Headphones']].map(([kind, deviceId, label]) => ({ kind, deviceId, label, groupId: '', toJSON: () => ({}) })) as MediaDeviceInfo[]); };
    navigator.mediaDevices.getUserMedia = (ask) => { w.asked.push(ask?.audio); return Promise.reject(new DOMException('no', 'NotFoundError')); };
  });
  await openSettings();
  await go('Voice');
  const mic = page().getByRole('combobox', { name: 'Microphone' });
  await expect(mic).toHaveText('The one Windows uses');
  expect(await shell().evaluate(() => (window as unknown as { looked: number }).looked)).toBe(0);
  await mic.click();
  await expect(shell().getByRole('option')).toHaveText(['The one Windows uses', 'Desk microphone']);
  await shell().getByRole('option', { name: 'Desk microphone' }).click();
  await expect(mic).toHaveText('Desk microphone');
  await page().getByRole('combobox', { name: 'Speaker', exact: true }).click();
  await shell().getByRole('option', { name: 'Headphones' }).click();
  expect(await shell().evaluate(() => localStorage.getItem('mobius.sound-devices'))).toBe('{"microphone":{"id":"m1","name":"Desk microphone"},"speaker":{"id":"s1","name":"Headphones"}}');
});

test('a limit for the month shows how far it has come, says so, and stops what is paid for', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-e2e-month-'));
  const now = new Date(), day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  // A model with no known price is counted at $10 for a million tokens read.
  fs.writeFileSync(path.join(userData, 'usage.json'), JSON.stringify([{ day, gateway: 'openai', model: 'nobody-knows-it', app: 'agent', kind: 'chat', requests: 3, input: 1_650_000, output: 0, cached: 0 }]));
  await start([], userData);
  await openSettings();
  await go('Usage');
  const notice = () => shell().locator('.update-notice').filter({ visible: true });
  await expect(page().getByRole('meter')).toHaveCount(0);
  const pick = async (box: string, option: string) => { await page().getByRole('combobox', { name: box }).click(); await shell().getByRole('option', { name: option, exact: true }).click(); };
  await pick('Stop online models at', '$20 a month');
  await expect(page().getByRole('region', { name: 'This month' })).toContainText('About $16.50 of $20 this month');
  await expect(notice()).toHaveText('About $16 of this month’s $20 is used');
  await pick('Tell me at', '90%');
  await expect(notice()).toHaveCount(0);
  await pick('Stop online models at', '$10 a month');
  await expect(page().getByRole('region', { name: 'This month' })).toContainText('are stopped until');
  await expect(notice()).toHaveText('This month’s $10 is used · Online models are stopped');
  await notice().click();
  await expect(notice()).toHaveCount(0);
  await pick('Stop online models at', 'No limit');
  await expect(page().getByRole('meter')).toHaveCount(0);
});

test('everything is backed up to a folder, and Mobius goes back to it', async () => {
  const drive = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-drive-'));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-e2e-backup-'));
  await start([], userData, { MOBIUS_TEST_BACKUP_FOLDER: drive });
  const plan = path.join(userData, 'workspace', 'docs', 'Plan.md');
  fs.mkdirSync(path.dirname(plan), { recursive: true });
  fs.writeFileSync(plan, '# As it was');
  await openSettings();
  await go('Storage and backup');
  const row = (name: string) => page().getByRole('region', { name, exact: true });
  // Turning it on asks where, and makes the first one.
  await page().getByRole('combobox', { name: 'Back up everything' }).click();
  await shell().getByRole('option', { name: 'Every night' }).click();
  await expect(row('Where')).toContainText(/Last one: Today at/, { timeout: 30_000 });
  await expect.poll(() => shell().evaluate(() => window.mobius.preferences.get().then((p) => [p.backupWhen, p.backupTo]))).toEqual(['night', drive]);
  fs.writeFileSync(plan, '# Spoiled');
  await page().getByRole('button', { name: 'Choose…' }).click();
  const dialog = () => shell().getByRole('dialog', { name: 'Go back to a backup' });
  await expect(dialog().getByRole('radio')).toHaveCount(1);
  await shell().evaluate(() => { (window.mobius.backup as { restart: () => Promise<void> }).restart = () => Promise.resolve(); });
  await dialog().getByRole('button', { name: 'Go back and restart' }).click();
  await expect.poll(() => fs.existsSync(path.join(userData, 'go-back.json')), { timeout: 30_000 }).toBe(true);
  // Nothing is replaced while Mobius is open.
  expect(fs.readFileSync(plan, 'utf8')).toBe('# Spoiled');
  await mobius!.close({ keepUserData: true });
  await start([], userData, { MOBIUS_TEST_BACKUP_FOLDER: drive });
  expect(fs.readFileSync(plan, 'utf8')).toBe('# As it was');
  await openSettings();
  await go('Storage and backup');
  await expect(row('Go back to a backup').getByRole('status')).toContainText('Mobius went back to today at');
  // What was there before going back is the newest backup now.
  await page().getByRole('button', { name: 'Choose…' }).click();
  await expect(dialog().getByRole('radio')).toHaveCount(2);
});

test('what takes space is counted, and the largest files can go', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-e2e-space-'));
  const work = path.join(userData, 'workspace');
  fs.mkdirSync(path.join(work, 'recordings'), { recursive: true });
  fs.writeFileSync(path.join(work, 'recordings', 'Long talk.wav'), Buffer.alloc(3_000_000));
  fs.writeFileSync(path.join(work, 'recordings', 'Short talk.wav'), Buffer.alloc(1_000_000));
  await start([], userData);
  await openSettings();
  await go('Storage and backup');
  const media = page().getByRole('region', { name: 'Recordings and renders' });
  await expect(media).toContainText('4.0 MB');
  await expect(page().getByText(/ used, .* free$/)).toBeVisible();
  await media.getByRole('button', { name: 'Show largest' }).click();
  const list = shell().getByRole('dialog', { name: 'Your largest recordings and renders' });
  await expect(list.locator('.space-name')).toHaveText(['Long talk.wav', 'Short talk.wav']);
  await list.getByRole('button', { name: 'Move Long talk.wav to the Trash' }).click();
  await expect(list).toContainText('In the Trash');
  await list.getByRole('button', { name: 'Put back Long talk.wav' }).click();
  await list.getByRole('button', { name: 'Move Long talk.wav to the Trash' }).click();
  await expect(list).toContainText('In the Trash');
  await list.getByRole('button', { name: 'Done' }).click();
  await expect(media).toContainText('1.0 MB');
  const trash = page().getByRole('region', { name: 'Trash', exact: true });
  await expect(trash).toContainText('3.0 MB');
  await trash.getByRole('button', { name: 'Empty…' }).click();
  await shell().getByRole('dialog', { name: 'Empty the Trash?' }).getByRole('button', { name: 'Empty the Trash' }).click();
  await expect(trash).toContainText('0 B');
  expect(fs.existsSync(path.join(work, 'recordings', 'Long talk.wav'))).toBe(false);
});

test('Mobius is locked when nobody is there, and opens for the person', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-e2e-lock-'));
  const away = path.join(userData, 'away.json');
  const says = (is: object) => fs.writeFileSync(away, JSON.stringify(is));
  says({ idle: 0, who: 'refused' });
  await start([], userData, { MOBIUS_TEST_AWAY: away });
  await openSettings();
  await go('Privacy');
  await page().getByRole('combobox', { name: 'Lock Mobius when I am away' }).click();
  await shell().getByRole('option', { name: 'After 15 minutes' }).click();
  const cover = () => shell().getByRole('dialog', { name: 'Mobius is locked' });
  // A film keeps the screen on, so it is not locked then.
  says({ idle: 3600, watching: true, who: 'refused' });
  await shell().waitForTimeout(600);
  await expect(cover()).toHaveCount(0);
  says({ idle: 3600, who: 'refused' });
  await expect(cover()).toBeVisible();
  // Nothing under it is reached: not by a shortcut, not by what reads the window out.
  await shell().keyboard.press('Control+k');
  await expect(shell().locator('dialog.launcher[open]')).toHaveCount(0);
  await expect(page()).toHaveCount(0);
  await cover().getByRole('button', { name: 'Open' }).click();
  await expect(cover()).toContainText('Still locked. Try again.');
  // Closing it is no way in.
  await mobius!.close({ keepUserData: true });
  mobius = await launch('about:blank', { userData, env: { MOBIUS_TEST_AWAY: away }, openMobius: false });
  await expect(cover()).toBeVisible();
  says({ idle: 0, who: 'them' });
  await cover().getByRole('button', { name: 'Open' }).click();
  await expect(cover()).toHaveCount(0);
  await shell().keyboard.press('Control+k');
  const find = shell().getByRole('combobox', { name: /Find apps/ });
  await expect(find).toBeVisible();
  // With the launcher open it is covered too, and is there again after.
  await shell().evaluate(() => window.mobius.lock!.now());
  await expect(cover()).toBeVisible();
  await expect(find).toBeHidden();
  await cover().getByRole('button', { name: 'Open' }).click();
  await expect(cover()).toHaveCount(0);
  await expect(find).toBeVisible();
});
