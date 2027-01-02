import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { bringForward, goTo, launch, mainWindowAgain, moveWindow, resizeWindow, runInPage, startFixture, views, windowAt, windowsOnScreen, type Fixture, type Launched } from '../harness';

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

/** The color of a point of the screen, in pixels, as "r,g,b". */
const colorAt = (x: number, y: number): string => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public static class Screen{
 [DllImport("user32.dll")]static extern bool SetProcessDpiAwarenessContext(IntPtr c);
 [DllImport("user32.dll")]static extern IntPtr GetDC(IntPtr h);
 [DllImport("gdi32.dll")]static extern uint GetPixel(IntPtr d,int x,int y);
 public static string At(int x,int y){SetProcessDpiAwarenessContext(new IntPtr(-4));uint c=GetPixel(GetDC(IntPtr.Zero),x,y);return (c&255)+","+((c>>8)&255)+","+((c>>16)&255);}
}
'@
[Screen]::At(${Math.round(x)}, ${Math.round(y)})`], { encoding: 'utf8' }).trim();

// A page that says nothing of its background lay on Chromium's own dark gray, its black words on it, in every theme
// (the PC check, 1 January 2027). Seen on the screen, as the page's own picture leaves out what is behind it. The gray
// is there when Windows is dark: CI's is light, so Chromium is told that it is dark. What a page gives: page-scripts.spec.ts.
test('a page with no background of its own is drawn on white, also in the dark', async () => {
  const plain = http.createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>Plain</title><p>Black words on nothing.</p>'); });
  await new Promise<void>((ready) => plain.listen(0, '127.0.0.1', ready));
  try {
    mobius = await launch(`http://127.0.0.1:${(plain.address() as AddressInfo).port}/`, { env: { MOBIUS_HIDE_WINDOW: '0', MOBIUS_CEF_SWITCHES: 'force-dark-mode' } });
    const { shell, app } = mobius;
    await resizeWindow(app, 900, 660);
    await moveWindow(app, 20, 20);
    for (const theme of ['dark', 'light']) {
      await shell.evaluate(async (theme) => {
        await (window as unknown as { mobius: { appearance: { set(change: object): Promise<unknown> } } }).mobius.appearance.set({ theme });
      }, theme);
      await expect.poll(async () => {
        const tab = (await views(app)).find((v) => v.visible);
        if (!tab) return 'no page';
        const at = await windowAt(app), scale = await shell.evaluate(() => window.devicePixelRatio), b = tab.bounds;
        return colorAt(at.x + (b.x + b.width / 2) * scale, at.y + (b.y + b.height / 2) * scale);
      }, { message: `on the screen, in the ${theme} theme`, timeout: 20_000 }).toBe('255,255,255');
    }
  } finally {
    plain.close();
  }
});

/** Minimizes the window of `pid` as a click on its taskbar button does: Windows is told, not Mobius. False when it has no window on the screen. */
const fromTheTaskbar = (pid: number): boolean => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public static class Bar{
 delegate bool Each(IntPtr h,IntPtr l);
 [DllImport("user32.dll")]static extern bool EnumWindows(Each e,IntPtr l);
 [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")]static extern int GetWindowLong(IntPtr h,int i);
 [DllImport("user32.dll")]static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
 public static bool Press(uint of){bool done=false;EnumWindows((h,l)=>{uint p;GetWindowThreadProcessId(h,out p);
  if(p!=of||!IsWindowVisible(h)||(GetWindowLong(h,-16)&0x20000)==0)return true;done=PostMessage(h,0x112,new IntPtr(0xF020),IntPtr.Zero);return false;},IntPtr.Zero);return done;}
}
'@
[Bar]::Press(${pid})`], { encoding: 'utf8' }).trim() === 'True';

// From the taskbar it went to the tray one time in nine (the PC check, 2 January 2027), so more than once is asked.
test('with Minimize to the tray, the taskbar sends the window there every time', async () => {
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0', MOBIUS_TEST_TRAY: '1' } });
  const { shell, app, pid } = mobius;
  const seen = async () => (await windowsOnScreen(app)).main?.visible;
  await shell.evaluate(async () => { await window.mobius.preferences.set({ minimizeToTray: true }); });
  for (let time = 1; time <= 4; time++) {
    await expect.poll(seen).toBe(true);
    expect(fromTheTaskbar(pid!), `a window to press, time ${time}`).toBe(true);
    await expect.poll(seen, { message: `hidden, time ${time}` }).toBe(false);
    // And it stays away: Windows showed it again a moment later.
    await new Promise((done) => setTimeout(done, 700));
    expect(await seen(), `still hidden, time ${time}`).toBe(false);
    await bringForward(app);
  }
});
