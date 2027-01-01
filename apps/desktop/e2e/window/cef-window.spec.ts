import { expect, test, type Page } from '@playwright/test';
import { goTo, launch, mainWindowAgain, resizeWindow, runInPage, startFixture, views, type Fixture, type Launched } from '../harness';

// Mobius's own window drawn by Chromium (docs/design/cef-window.md).
test.skip(process.env.MOBIUS_SHELL !== 'tauri' || process.platform !== 'win32', 'Chromium draws the window on Windows');

let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeEach(async () => { fixture = await startFixture(); });
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
});

test('the window comes back by itself when its page\'s process ends', async () => {
  mobius = await launch(fixture.origin + '/', { openMobius: true });
  await goTo(mobius.shell, 'Notes');
  const cdp = await mobius.shell.context().newCDPSession(mobius.shell);
  const ended = mobius.shell.waitForEvent('crash');
  void cdp.send('Page.crash').catch(() => undefined);
  await ended;
  let again: Page | undefined;
  await expect.poll(async () => { again = await mainWindowAgain(mobius!.app); return !!again; }, { timeout: 20_000 }).toBe(true);
  await again!.waitForSelector('html[data-keys-ready]', { state: 'attached', timeout: 20_000 });
  // It shows the app and reaches Rust: going to another app works.
  await goTo(again!, 'Tasks');
  await goTo(again!, 'Notes');
});

// Windows keeps a window with a frame style to about the size of the desktop, also when it is a page inside another
// window. Only on a desktop less than 1400 points high (CI's is 768) does this test say anything.
test('the interface and a web page fill a window larger than the desktop', async () => {
  mobius = await launch(fixture.origin + '/');
  await resizeWindow(mobius.app, 1400, 1400);
  const size = 'JSON.stringify([innerWidth, innerHeight])';
  const near = (have: number, want: number) => Math.abs(have - want) <= 2;
  await expect.poll(async () => {
    const [width, height] = await mobius!.shell.evaluate(() => [window.innerWidth, window.innerHeight]);
    return near(width!, 1400) && near(height!, 1400) ? 'fills' : `${width} x ${height}`;
  }).toBe('fills');
  await expect.poll(async () => {
    const tab = (await views(mobius!.app)).find((v) => v.visible);
    if (!tab) return 'no page';
    const [width, height] = JSON.parse(String(await runInPage(mobius!.app, tab.id, size))) as [number, number];
    return height > 1200 && near(width, tab.bounds.width) && near(height, tab.bounds.height) ? 'fills' : `${width} x ${height} in ${tab.bounds.width} x ${tab.bounds.height}`;
  }).toBe('fills');
});

// The window's pages are told the theme themselves: the profile's colour scheme does not reach them, so with Windows
// in dark mode Light did nothing (the PC check, 22 December 2026). CI's Windows is light, so Dark is what proves it here.
test('the theme chosen reaches the interface, whatever Windows uses', async () => {
  mobius = await launch(fixture.origin + '/', { openMobius: true });
  const { shell } = mobius;
  const choose = (theme: string) => shell.evaluate(async (theme) => {
    await (window as unknown as { mobius: { appearance: { set(change: object): Promise<unknown> } } }).mobius.appearance.set({ theme });
  }, theme);
  const dark = () => shell.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
  await choose('dark');
  await expect.poll(dark).toBe(true);
  await choose('light');
  await expect.poll(dark).toBe(false);
  await choose('cool');
  await expect.poll(dark).toBe(true);
});

test('a web page is told the theme chosen, as the interface is', async () => {
  mobius = await launch(fixture.origin + '/');
  const { shell, app } = mobius;
  const choose = (theme: string) => shell.evaluate(async (theme) => {
    await (window as unknown as { mobius: { appearance: { set(change: object): Promise<unknown> } } }).mobius.appearance.set({ theme });
  }, theme);
  const dark = async () => {
    const tab = (await views(app)).find((v) => v.visible);
    return tab ? String(await runInPage(app, tab.id, 'String(matchMedia("(prefers-color-scheme: dark)").matches)')) : 'no page';
  };
  await choose('dark');
  await expect.poll(dark).toBe('true');
  await choose('light');
  await expect.poll(dark).toBe('false');
  // A page opened after the choice is told as well, and one shown in its own colours (Code's preview) keeps them.
  const tab = await shell.evaluate((url) => window.mobius.browser!.open(url), fixture.origin + '/');
  await expect.poll(async () => (await views(app)).find((v) => v.visible)?.id).toBe(tab);
  const emulate = (emulation: { colorScheme?: 'dark' }) => shell.evaluate(([id, emulation]) => window.mobius.browser!.emulate!(id!, emulation), [tab, emulation] as const);
  await expect.poll(dark).toBe('false');
  await emulate({ colorScheme: 'dark' });
  await expect.poll(dark).toBe('true');
  await choose('cool');
  await choose('light');
  await expect.poll(dark).toBe('true');
  await emulate({});
  await expect.poll(dark).toBe('false');
});
