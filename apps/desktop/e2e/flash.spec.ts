import { expect, test } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expectVisibleView, launch, runInPage, startFixture, windowAt } from './harness';
for (const old of [true, false]) test(`what is seen while a dark page opens, ${old ? 'before' : 'after'}`, async () => {
  const fixture = await startFixture();
  const server = http.createServer((req, res) => { setTimeout(() => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><style>html{background:#102030}</style>dark'); }, 400); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  execFileSync('powershell', ['-NoProfile', '-Command', `Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize' -Name AppsUseLightTheme -Value 0 -Type DWord`]);
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0', ...(old ? { MOBIUS_NO_WHITE: '1' } : {}) } });
  const { shell, app } = mobius;
  await shell.evaluate(async () => { await (window as any).mobius.appearance.set({ theme: 'dark' }); await (window as any).mobius.mini.showMain(); });
  await shell.evaluate((url) => window.mobius.browser!.open(url), origin + '/first');
  await new Promise((r) => setTimeout(r, 4000));
  const { bounds } = await expectVisibleView(app);
  const at = await windowAt(app);
  for (const how of ['new tab', 'new tab again', 'same tab']) {
    const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', `
Add-Type -TypeDefinition @'
using System;using System.Diagnostics;using System.Runtime.InteropServices;
public static class Dot{
 [DllImport("user32.dll")]static extern bool SetProcessDpiAwarenessContext(IntPtr c);
 [DllImport("user32.dll")]static extern IntPtr GetDC(IntPtr w);
 [DllImport("gdi32.dll")]static extern uint GetPixel(IntPtr dc,int x,int y);
 public static void Watch(int x,int y){SetProcessDpiAwarenessContext(new IntPtr(-4));var dc=GetDC(IntPtr.Zero);var w=Stopwatch.StartNew();uint had=1;Console.WriteLine("on");while(w.ElapsedMilliseconds<6000){uint c=GetPixel(dc,x,y);if(c!=had){Console.WriteLine(w.ElapsedMilliseconds+"ms "+(c&255)+","+((c>>8)&255)+","+((c>>16)&255));had=c;}}}
}
'@
[Dot]::Watch(${Math.round(at.x + bounds.x + 200)}, ${Math.round(at.y + bounds.y + 300)})`]);
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    const ended = new Promise((r) => p.once('exit', r));
    await expect.poll(() => out, { timeout: 20000 }).toContain('on');
    await new Promise((r) => setTimeout(r, 1000));
    if (how === 'same tab') await runInPage(app, await shell.evaluate(async () => (await window.mobius.browser!.getState()).tabs.find((t) => t.active)!.id), `setTimeout(() => { location.href = '${origin}/same'; }, 50); true`);
    else await shell.evaluate((url) => window.mobius.browser!.open(url), origin + '/' + how.length);
    await ended;
    console.log(`[flash] ${old ? 'before' : 'after'} ${how}: ${out.replace(/\s+/g, ' ')}`);
  }
  await mobius.close(); server.close(); await fixture.close();
});
