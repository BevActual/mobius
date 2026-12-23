import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expectVisibleView, launch, startFixture, tauriPages, windowAt } from './harness';
const ps = (s: string) => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', s], { encoding: 'utf8' }).trim();
const dot = (x: number, y: number) => ps(`
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public static class Dot{
 [DllImport("user32.dll")]static extern bool SetProcessDpiAwarenessContext(IntPtr c);
 [DllImport("user32.dll")]static extern IntPtr GetDC(IntPtr w);
 [DllImport("gdi32.dll")]static extern uint GetPixel(IntPtr dc,int x,int y);
 public static string At(int x,int y){SetProcessDpiAwarenessContext(new IntPtr(-4));uint c=GetPixel(GetDC(IntPtr.Zero),x,y);return (c&255)+","+((c>>8)&255)+","+((c>>16)&255);}
}
'@
[Dot]::At(${Math.round(x)}, ${Math.round(y)})`);
for (const [name, dark, env] of [['dark', 0, {}], ['light', 1, {}], ['dark no gpu', 0, { MOBIUS_CEF_SWITCHES: 'disable-gpu disable-gpu-compositing' }], ['dark, plain start', 0, { MOBIUS_NO_TELL: '1' }], ['dark, alloy', 0, { MOBIUS_ALLOY: '1' }], ['dark, visible from the start', 0, { MOBIUS_VISIBLE: '1' }]] as Array<[string, number, Record<string, string>]>) test(`probe ${name}`, async () => {
  test.setTimeout(120_000);
  const say = (what: string, value: unknown) => console.log(`[probe] ${name} | ${what}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
  const fixture = await startFixture();
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(req.url === '/both' ? '<!doctype html><meta name="color-scheme" content="light dark"><p>both' : '<!doctype html><p>plain ' + req.url); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port, origin = `http://127.0.0.1:${port}`;
  ps(`Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize' -Name AppsUseLightTheme -Value ${dark} -Type DWord`);
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0', ...env } });
  try {
    const { shell, app } = mobius;
    await shell.evaluate(() => (window as any).mobius.mini.showMain());
    await shell.evaluate((url) => window.mobius.browser!.open(url), origin + '/plain');
    await new Promise((r) => setTimeout(r, 2500));
    const { bounds } = await expectVisibleView(app);
    const at = await windowAt(app);
    const seen = () => dot(at.x + bounds.x + 200, at.y + bounds.y + 300);
    const pages = await tauriPages(app);
    const page = pages.find((p) => p.page.url().includes(`:${port}`))!.page;
    const cdp = await page.context().newCDPSession(page);
    const send = async (method: string, params: object = {}) => { try { return await (cdp as any).send(method, params); } catch (e) { return `ERROR ${String(e).slice(0, 200)}`; } };
    const look = async (what: string) => {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const rgba = typeof shot === 'string' ? shot : await shell.evaluate(async (data) => { const i = new Image(); i.src = 'data:image/png;base64,' + data; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d')!; g.drawImage(i, 0, 0); return [...g.getImageData(200, 300, 1, 1).data].join(','); }, shot.data).catch((e) => String(e).slice(0, 150));
      say(what, `screen ${seen()} | capture ${rgba}`);
    };
    await look('as opened');
    say('version', await send('Browser.getVersion'));
    say('scheme', await page.evaluate(() => [matchMedia('(prefers-color-scheme: dark)').matches, matchMedia('(forced-colors: active)').matches, getComputedStyle(document.documentElement).colorScheme, getComputedStyle(document.documentElement).backgroundColor, document.visibilityState, String((window as any).documentPictureInPicture)]));
    say('override red', await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 255, g: 0, b: 0, a: 1 } }));
    await new Promise((r) => setTimeout(r, 500)); await look('override red');
    await page.evaluate(() => { document.body.append('more'); }); await new Promise((r) => setTimeout(r, 500)); await look('red, drawn again');
    say('override off', await send('Emulation.setDefaultBackgroundColorOverride'));
    await new Promise((r) => setTimeout(r, 500)); await look('override off');
    await page.goto(origin + '/second'); await new Promise((r) => setTimeout(r, 700)); await look('second page');
    await page.goto(origin.replace('127.0.0.1', 'localhost') + '/away'); await new Promise((r) => setTimeout(r, 700)); await look('another site');
    await page.goto(origin + '/both'); await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await new Promise((r) => setTimeout(r, 700)); await look('both, dark');
    await page.goto('data:text/html,<style>html{background:white}</style>white'); await new Promise((r) => setTimeout(r, 700)); await look('a page that says white');
  } catch (e) { say('failed', String(e).slice(0, 400)); } finally { await mobius.close(); server.close(); await fixture.close(); }
});
