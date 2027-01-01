import { expect, test } from '@playwright/test';
import { expectVisibleView, launch, resizeWindow, runInPage, startFixture, views, type Fixture, type Launched } from '../harness';

let fixture: Fixture;
let mobius: Launched;

test.beforeEach(async () => {
  fixture = await startFixture();
  mobius = await launch(fixture.origin + '/');
});
test.afterEach(async () => {
  await mobius.close();
  await fixture.close();
});

const address = () => mobius.shell.getByRole('textbox', { name: 'Address or question' });
const tabTitles = () => mobius.shell.locator('.tab-title');

test('opens one window with a single visible page glued to the slot', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await expect(mobius.shell.getByRole('button', { name: 'File: Fixture home' })).toBeVisible();
  const view = await expectVisibleView(mobius.app);
  expect(view.url).toBe(fixture.origin + '/');
  await expect(tabTitles()).toHaveText(['Fixture home']);
  await expect(address()).toHaveValue(fixture.origin + '/');
  // Mobius, pinned beside the page in these tests, opens once the saved layout is read: the page follows the slot.
  await expect.poll(async () => {
    const slot = (await mobius.shell.getByTestId('surface-slot').boundingBox())!;
    const shown = (await views(mobius.app)).find((v) => v.visible)!;
    return Math.max(...(['x', 'y', 'width', 'height'] as const).map((key) => Math.abs(shown.bounds[key] - slot[key])));
  }).toBeLessThanOrEqual(2);
});

test('the page stays glued to the slot when the window resizes and the panel toggles', async () => {
  await expectVisibleView(mobius.app);
  // Hide the tabs while the window is wide: below 1200 px with Mobius docked the list already starts folded.
  await mobius.shell.getByRole('button', { name: 'Hide the list' }).click();
  await resizeWindow(mobius.app, 1000, 700);
  await expect.poll(async () => {
    const slot = (await mobius.shell.getByTestId('surface-slot').boundingBox())!;
    const view = (await views(mobius.app)).find((v) => v.visible);
    // Between two sizes no page is shown for a moment: that is not there yet, so it is asked again.
    if (!view) return Infinity;
    return Math.max(...(['x', 'y', 'width', 'height'] as const).map((key) => Math.abs(view.bounds[key] - slot[key])));
  }).toBeLessThanOrEqual(2);
  await expect(mobius.shell.getByRole('complementary', { name: 'Tabs' })).toHaveCount(0);
});

test('the address field navigates, and the tab list follows the page title', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  // Wait for the first page to finish loading, or the navigation below would replace it instead of following it.
  await expect(tabTitles()).toHaveText(['Fixture home']);
  await address().fill(fixture.origin.replace('http://', '') + '/second');
  await address().press('Enter');
  await expect(tabTitles()).toHaveText(['Second page']);
  await expect(mobius.shell.getByRole('button', { name: 'Back', exact: true })).toBeEnabled();
  await mobius.shell.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(tabTitles()).toHaveText(['Fixture home']);
  await expect(mobius.shell.getByRole('button', { name: 'Forward' })).toBeEnabled();
});

test('words search the web with your engine, or ask Mobius when chosen, and non-web schemes are refused', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  // Wait for the first page to finish loading, or its own request would be counted as a navigation below.
  await expect(tabTitles()).toHaveText(['Fixture home']);
  // The engine is the fixture's own page, kept as one brought over from another browser would be.
  const engine = (extra: Record<string, unknown>) => mobius.shell.evaluate(({ url, extra }) => {
    localStorage.setItem('mobius.launcher.fallbacks', JSON.stringify({ engine: 'custom', custom: { label: 'Fixture search', url }, ...extra }));
  }, { url: fixture.origin + '/search?q={query}', extra });
  await engine({});
  await address().fill('what is a webview');
  await address().press('Enter');
  await expect.poll(async () => (await views(mobius.app))[0]!.url).toBe(fixture.origin + '/search?q=what%20is%20a%20webview');
  expect(fixture.hits).toContain('/search?q=what%20is%20a%20webview');
  // Chosen to ask Mobius instead: with no model set up, it says how, and the page stays.
  await engine({ addressWords: 'ask' });
  const before = fixture.hits.length;
  await address().fill('is this a question');
  await address().press('Enter');
  await expect(mobius.shell.getByRole('status').filter({ hasText: 'to ask questions' })).toBeVisible();
  for (const bad of ['javascript:alert(1)', 'file:///C:/Windows/win.ini', 'data:text/html,<b>x</b>', 'chrome://gpu']) {
    await address().fill(bad);
    await address().press('Enter');
    await expect(mobius.shell.getByRole('status').filter({ hasText: 'only opens web addresses' })).toBeVisible();
  }
  expect((await views(mobius.app))[0]!.url).toBe(fixture.origin + '/search?q=what%20is%20a%20webview');
  expect(fixture.hits.length).toBe(before);
});

test('web pages cannot see Node, Electron, or the Mobius bridge', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await address().fill(fixture.origin + '/probe');
  await address().press('Enter');
  await expect(tabTitles()).toHaveText(['probe:undefined,undefined,undefined,undefined,undefined']);
});

test('a page asks before it uses the location, and Don\'t allow refuses it', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await address().fill(fixture.origin + '/perm');
  await address().press('Enter');
  // Chromium (Windows) waits for the person on the strip; the system web view on Linux refuses without asking.
  const prompt = mobius.shell.getByRole('alertdialog', { name: /wants to use your location/ });
  await expect.poll(async () => (await prompt.isVisible()) || (await tabTitles().allTextContents()).includes('perm:denied'), { timeout: 15_000 }).toBe(true);
  if (await prompt.isVisible()) {
    await expect(prompt).toContainText('127.0.0.1');
    await prompt.getByRole('button', { name: "Don't allow" }).click();
    await expect(prompt).toBeHidden();
  }
  await expect(tabTitles()).toHaveText(['perm:denied']);
});

test('window.open becomes a new tab for web addresses only, and pages cannot navigate to files', async () => {
  const [first] = await views(mobius.app);
  await runInPage(mobius.app, first!.id, "window.open('/popup')");
  await expect(tabTitles()).toHaveText(['Fixture home', 'Popup page']);
  await runInPage(mobius.app, first!.id, "window.open('file:///C:/Windows/win.ini')");
  await runInPage(mobius.app, first!.id, "location.href = 'file:///C:/Windows/win.ini'");
  await new Promise((resolve) => setTimeout(resolve, 600));
  await expect(tabTitles()).toHaveText(['Fixture home', 'Popup page']);
  expect((await views(mobius.app)).find((v) => v.id === first!.id)!.url).toBe(fixture.origin + '/');
});

test('a new tab shows the start page instead of a page view, and closing the last tab opens a fresh one', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await mobius.shell.getByTitle('New tab (Ctrl+T)').first().click();
  await expect(tabTitles()).toHaveCount(2);
  // Mobius draws the start page itself: no page view shows, so nothing of it reaches a web page.
  const start = mobius.shell.getByRole('region', { name: 'New tab' });
  await expect(start).toBeVisible();
  await expect.poll(async () => (await views(mobius.app)).filter((v) => v.visible).length).toBe(0);
  // The site visited before is offered, and opens in this tab.
  const host = new URL(fixture.origin).hostname;
  await start.getByRole('region', { name: 'Frequently visited' }).getByRole('button', { name: host }).click();
  await expect(start).toBeHidden();
  await expect.poll(async () => (await views(mobius.app)).filter((v) => v.visible).length).toBe(1);
  // From the list: the button on a page in the bar shows only under the pointer.
  await mobius.shell.locator('.tab', { hasText: 'Fixture home' }).locator('.tab-x').first().click();
  await expect(tabTitles()).toHaveCount(1);
  await mobius.shell.locator('.tab .tab-x').click();
  await expect(tabTitles()).toHaveCount(1);
  await expect(mobius.shell.getByRole('region', { name: 'New tab' })).toBeVisible();
});

test('the launcher hides the native page while open and returns focus on Escape', async () => {
  await expectVisibleView(mobius.app);
  const opener = mobius.shell.getByRole('textbox', { name: 'Address or question' });
  await opener.focus();
  await mobius.shell.keyboard.press('Control+K');
  const dialog = mobius.shell.getByRole('dialog', { name: 'Launcher' });
  await expect(dialog).toBeVisible();
  await expect.poll(async () => (await views(mobius.app)).filter((v) => v.visible).length).toBe(0);
  await expect(mobius.shell.getByRole('combobox', { name: /Find apps/ })).toBeFocused();
  await mobius.shell.keyboard.type('canvas');
  await expect(mobius.shell.getByRole('option', { name: /^Paint/ }).first()).toBeVisible();
  await mobius.shell.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await views(mobius.app)).filter((v) => v.visible).length).toBe(1);
  await expect(opener).toBeFocused();
});

test('the launcher finds an open page and activates it', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await mobius.shell.getByTitle('New tab (Ctrl+T)').first().click();
  await expect(tabTitles()).toHaveCount(2);
  await mobius.shell.keyboard.press('Control+K');
  await mobius.shell.keyboard.type('fixture');
  await expect(mobius.shell.getByRole('option', { name: /Fixture home/ })).toBeVisible();
  await mobius.shell.keyboard.press('Enter');
  await expect(mobius.shell.getByRole('dialog', { name: 'Launcher' })).toBeHidden();
  await expect(mobius.shell.locator('.tab[aria-current="page"] .tab-title')).toHaveText('Fixture home');
});

test('the launcher finds menu commands by name, and offers to ask Mobius only once a model is set up', async () => {
  await mobius.shell.keyboard.press('Control+K');
  await mobius.shell.keyboard.type('split');
  await expect(mobius.shell.getByRole('option', { name: /^Split view/ })).toHaveAttribute('aria-selected', 'true');
  await expect(mobius.shell.getByRole('option', { name: /Ask Mobius/ })).toHaveCount(0);
  await mobius.shell.keyboard.press('Escape');
});
