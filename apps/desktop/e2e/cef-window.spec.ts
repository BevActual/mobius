import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expectVisibleView, goTo, launch, mainWindowAgain, resizeWindow, runInPage, startFixture, views, windowAt, type Fixture, type Launched } from './harness';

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

/** Runs PowerShell and gives back what it printed. */
const powershell = (script: string) => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).trim();

/** The colour the screen itself shows there, 0 to 255 for each of red, green and blue: a page's own answer leaves out what lies behind it. */
const colourAt = (x: number, y: number) => powershell(`
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public static class Dot{
 [DllImport("user32.dll")]static extern bool SetProcessDpiAwarenessContext(IntPtr c);
 [DllImport("user32.dll")]static extern IntPtr GetDC(IntPtr w);
 [DllImport("gdi32.dll")]static extern uint GetPixel(IntPtr dc,int x,int y);
 public static string At(int x,int y){SetProcessDpiAwarenessContext(new IntPtr(-4));uint c=GetPixel(GetDC(IntPtr.Zero),x,y);return (c&255)+","+((c>>8)&255)+","+((c>>16)&255);}
}
'@
[Dot]::At(${Math.round(x)}, ${Math.round(y)})`).split(',').map(Number);

// With Windows in dark mode, a page that says no colour of its own had Windows' dark grey behind its black text (found on
// the PC, 23 December 2026). It sets Windows' own theme, so it runs on CI's machines alone.
test('behind a web page that says no colour of its own it is white, and dark only when the page is drawn dark', async () => {
  test.skip(!process.env.CI, "Changes Windows' own theme");
  const key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';
  const windows = (light: 0 | 1) => powershell(`foreach ($name in 'AppsUseLightTheme', 'SystemUsesLightTheme') { New-ItemProperty -Force -PropertyType DWord -Path '${key}' -Name $name -Value ${light} | Out-Null }`);
  // Each page, and what is behind it while Mobius is dark; while it is light that is white for all of them.
  const pages: Record<string, { type: string; body: string; dark: 'white' | 'dark' }> = {
    '/plain': { type: 'text/html', body: '<!doctype html><title>Plain</title><p>Black on white', dark: 'white' },
    '/drawing.svg': { type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="5" cy="5" r="4"/></svg>', dark: 'white' },
    '/notes.txt': { type: 'text/plain', body: 'Plain text', dark: 'dark' },
    '/data.json': { type: 'application/json', body: '{"a":1}', dark: 'dark' },
    '/both': { type: 'text/html', body: '<!doctype html><title>Both</title><meta name="color-scheme" content="light dark"><p>Follows the theme', dark: 'dark' },
  };
  const server = http.createServer((req, res) => {
    const page = pages[req.url ?? ''];
    res.writeHead(page ? 200 : 404, { 'content-type': `${page?.type ?? 'text/plain'}; charset=utf-8` });
    res.end(page?.body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  windows(0);
  try {
    mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0' } });
    const { shell, app } = mobius;
    const choose = (theme: string) => shell.evaluate(async (theme) => {
      await (window as unknown as { mobius: { appearance: { set(change: object): Promise<unknown> } } }).mobius.appearance.set({ theme });
    }, theme);
    await shell.evaluate(() => (window as unknown as { mobius: { mini: { showMain(): Promise<void> } } }).mobius.mini.showMain());
    const wrong: string[] = [];
    for (const [address, page] of Object.entries(pages)) {
      const tab = await shell.evaluate((url) => window.mobius.browser!.open(url), origin + address);
      await expect.poll(async () => (await views(app)).find((v) => v.visible)?.id).toBe(tab);
      await expect.poll(() => shell.evaluate(async () => (await window.mobius.browser!.getState()).tabs.find((t) => t.active)?.loading)).toBe(false);
      const { bounds } = await expectVisibleView(app);
      const scale = await shell.evaluate(() => window.devicePixelRatio);
      // Chosen once the page is there: what drives the test tells a page a scheme of its own as it opens.
      for (const theme of ['light', 'dark']) {
        await choose(theme);
        const wanted = theme === 'light' ? 'white' : page.dark;
        let seen: number[] = [];
        await expect.poll(async () => {
          const at = await windowAt(app);
          seen = colourAt(at.x + (bounds.x + 200) * scale, at.y + (bounds.y + 300) * scale);
          return seen.every((c) => c === 255) ? 'white' : seen.every((c) => c < 80) ? 'dark' : 'neither';
        }, { timeout: 6000 }).toBe(wanted).catch(() => wrong.push(`${address} in ${theme}: ${seen.join(', ')}`));
      }
    }
    expect(wrong).toEqual([]);
  } finally {
    windows(1);
    server.close();
  }
});
