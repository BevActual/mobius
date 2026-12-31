import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { freePort } from '../harness';

// What a person gets when Chromium, which draws Mobius's window, can't start (crates/mobius-shell/src/chromium_start.rs).
test.skip(process.env.MOBIUS_SHELL !== 'tauri' || process.platform !== 'win32', 'Chromium draws the window on Windows');

const root = path.resolve(import.meta.dirname, '../../../..');
const exe = path.join(root, 'target/debug/mobius-shell.exe');
const version = (JSON.parse(fs.readFileSync(path.join(root, 'crates/mobius-shell/tauri.conf.json'), 'utf8')) as { version: string }).version;
const RETRY = 4;
const CANCEL = 2;

let userData: string;
let port: number;
let mobius: ChildProcess;
test.beforeEach(async () => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-start-'));
  port = await freePort();
});
test.afterEach(() => {
  // The first program, and the one it starts again as, which is no child of this test: found by its debugging port.
  if (mobius.exitCode === null) powershell(`taskkill /pid ${mobius.pid} /T /F`);
  powershell(`Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction SilentlyContinue | ForEach-Object { taskkill /pid $_.OwningProcess /T /F }`);
  try { fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* A leftover never makes a test fail. */ }
});

const start = () => {
  mobius = spawn(exe, [], { env: { ...process.env, MOBIUS_TEST: '1', MOBIUS_USER_DATA: userData, MOBIUS_HIDE_WINDOW: '1', MOBIUS_REMOTE_DEBUGGING_PORT: String(port) }, stdio: 'ignore' });
};

const powershell = (script: string): string => {
  try { return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 30_000 }).trim(); } catch (error) { return `failed: ${String(error)}`; }
};

/** The words in the message box Mobius shows ('' while it shows none); `press` answers it with that button. */
const message = (press?: number): string => powershell(`
Add-Type -TypeDefinition @'
using System;using System.Text;using System.Runtime.InteropServices;
public static class Box{
 delegate bool Each(IntPtr h,IntPtr l);
 [DllImport("user32.dll")]static extern bool EnumWindows(Each e,IntPtr l);
 [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetClassName(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")]static extern IntPtr GetDlgItem(IntPtr h,int id);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,StringBuilder l);
 [DllImport("user32.dll")]static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
 public static string Read(uint of,int press){var said="";EnumWindows((h,l)=>{uint p;GetWindowThreadProcessId(h,out p);var c=new StringBuilder(40);GetClassName(h,c,40);
  if(p==of&&c.ToString()=="#32770"){var t=new StringBuilder(4000);SendMessage(GetDlgItem(h,0xFFFF),13,new IntPtr(4000),t);said=t.ToString();if(press>0)PostMessage(h,0x111,new IntPtr(press),IntPtr.Zero);}
  return true;},IntPtr.Zero);return said;}
}
'@
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Box]::Read(${mobius.pid}, ${press ?? 0})`);

/** Whether the window's page is up, on the debugging port. */
const windowUp = async (): Promise<boolean> => {
  const open = (await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => [])) as Array<{ url: string }>;
  return open.some((page) => page.url.includes('tauri.localhost'));
};

test('when Chromium can\'t start, a message says so, and Cancel ends Mobius', { tag: '@shell', annotation: { type: 'needs the shell', description: 'a Windows message box' } }, async () => {
  test.setTimeout(120_000);
  // Chromium's folder in the profile can't be made: a file is in its place.
  fs.writeFileSync(path.join(userData, 'chromium'), '');
  start();
  await expect.poll(() => message(), { timeout: 60_000, intervals: [1000] }).toContain('Mobius could not open its window');
  expect(message()).toContain('Try again');
  expect(await windowUp()).toBe(false);
  message(CANCEL);
  await expect.poll(() => mobius.exitCode, { timeout: 20_000 }).toBe(0);
});

test('after starts that kept ending, the message comes before Chromium is tried, and trying again opens the window', { tag: '@shell', annotation: { type: 'needs the shell', description: 'a Windows message box' } }, async () => {
  test.setTimeout(180_000);
  const count = path.join(userData, 'chromium-starts');
  fs.writeFileSync(count, `2 ${version}`);
  // An old choice of WebView2 is let go of without a word.
  fs.writeFileSync(path.join(userData, 'ui-engine'), 'webview');
  start();
  await expect.poll(() => message(), { timeout: 60_000, intervals: [1000] }).toContain('Mobius could not open its window');
  expect(fs.existsSync(path.join(userData, 'chromium')), 'Chromium was not started').toBe(false);
  message(RETRY);
  // Mobius starts itself again, and this time the window comes up and the count goes.
  await expect.poll(windowUp, { timeout: 90_000 }).toBe(true);
  await expect.poll(() => fs.existsSync(count), { timeout: 30_000 }).toBe(false);
  expect(fs.existsSync(path.join(userData, 'ui-engine'))).toBe(false);
});
