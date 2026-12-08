import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expectVisibleView, launch, runInPage, type Launched } from './harness';

// TEMPORARY probe (PR #1320, removed before merge): what the Chrome Web Store offers inside Mobius's Chromium, and
// whether its install button installs. It only logs; it checks nothing.
let mobius: Launched | undefined;
test.afterEach(async () => { await mobius?.close(); mobius = undefined; });

test('probe: the Chrome Web Store page in a tab', { tag: '@shell' }, async () => {
  test.setTimeout(120_000);
  test.fixme(process.env.MOBIUS_ENGINE === 'webview', 'Chromium only');
  const url = 'https://chromewebstore.google.com/detail/bitwarden-password-manage/nngceckbapebfimnlniiiahkandclblb';
  mobius = await launch(url, { realNetworkRules: true });
  const view = await expectVisibleView(mobius.app);
  const log = (what: string, value: unknown) => console.log(`[e2e webstore] ${what}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
  let buttons: unknown = [];
  for (let i = 0; i < 20; i += 1) {
    buttons = await runInPage(mobius.app, view.id, `[...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean).slice(0, 30)`).catch((e) => String(e));
    if (Array.isArray(buttons) && buttons.some((b) => /chrome/i.test(String(b)))) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  log('url', await runInPage(mobius.app, view.id, 'location.href').catch(String));
  log('user agent', await runInPage(mobius.app, view.id, 'navigator.userAgent').catch(String));
  log('buttons', buttons);
  log('webstorePrivate in page', await runInPage(mobius.app, view.id, `typeof chrome !== 'undefined' && !!chrome.webstorePrivate`).catch(String));
  const clicked = await runInPage(mobius.app, view.id, `(() => { const b = [...document.querySelectorAll('button')].find((b) => /add to chrome/i.test(b.innerText)); if (!b) return 'no Add to Chrome button'; b.click(); return 'clicked'; })()`).catch(String);
  log('click', clicked);
  await new Promise((r) => setTimeout(r, 5_000));
  // Which windows are on screen now (a dialog asking to add the extension would be one), and a picture of the screen,
  // published by the screens job to ci-screens/<branch>/webstore-probe-light.png.
  const screens = path.join(import.meta.dirname, '..', 'screens');
  fs.mkdirSync(screens, { recursive: true });
  const script = `
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class W {
  public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  public struct RECT { public int L, T, R, B; }
}
'@
$found = New-Object System.Collections.ArrayList
[void][W]::EnumWindows({ param($h, $l) if ([W]::IsWindowVisible($h)) { $t = New-Object Text.StringBuilder 256; $c = New-Object Text.StringBuilder 256; [void][W]::GetWindowText($h, $t, 256); [void][W]::GetClassName($h, $c, 256); $p = 0; [void][W]::GetWindowThreadProcessId($h, [ref]$p); $r = New-Object W+RECT; [void][W]::GetWindowRect($h, [ref]$r); $n = (Get-Process -Id $p -ErrorAction SilentlyContinue).ProcessName; [void]$found.Add("$n | $c | $t | $($r.L),$($r.T),$($r.R),$($r.B)") }; $true }, [IntPtr]::Zero)
$found
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$bmp.Save($env:PROBE_SHOT)
`;
  // The dialog asking to add it: its "Add extension" button pressed through UI Automation, as a person would.
  const press = `
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class M {
  public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  public struct RECT { public int L, T, R, B; }
}
'@
$hit = $null
[void][M]::EnumWindows({ param($h, $l) if ([M]::IsWindowVisible($h)) { $c = New-Object Text.StringBuilder 256; [void][M]::GetClassName($h, $c, 256); $p = 0; [void][M]::GetWindowThreadProcessId($h, [ref]$p); $n = (Get-Process -Id $p -ErrorAction SilentlyContinue).ProcessName; if ($n -eq 'mobius-shell' -and $c.ToString() -eq 'Chrome_WidgetWin_1') { $script:hit = $h } }; $true }, [IntPtr]::Zero)
if (-not $hit) { 'no dialog'; exit }
$r = New-Object M+RECT; [void][M]::GetWindowRect($hit, [ref]$r)
[void][M]::SetForegroundWindow($hit); Start-Sleep -Milliseconds 300
# "Add extension" sits left of Cancel at the dialog's lower right (seen at 290,220 in a 462x268 dialog).
$x = $r.L + [int](($r.R - $r.L) * 0.63); $y = $r.T + [int](($r.B - $r.T) * 0.82)
[void][M]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 100
[M]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [M]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
"clicked at $x,$y in $($r.L),$($r.T),$($r.R),$($r.B)"
`;
  try { log('press', execFileSync('powershell', ['-NoProfile', '-Command', press], { encoding: 'utf8', timeout: 60_000 }).trim()); } catch (e) { log('press failed', String(e).slice(0, 400)); }
  await new Promise((r) => setTimeout(r, 15_000));
  const walk = (dir: string, depth: number): string[] => { try { return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? [path.relative(mobius!.userData, path.join(dir, d.name)), ...(depth > 0 ? walk(path.join(dir, d.name), depth - 1) : [])] : []); } catch { return []; } };
  log('extension folders', walk(path.join(mobius.userData, 'chromium'), 3).filter((d) => /extension/i.test(d)));
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout: 30_000, env: { ...process.env, PROBE_SHOT: path.join(screens, 'webstore-probe-light.png') } });
    for (const line of out.split(/\r?\n/).filter((l) => l.trim() && !/^(explorer|TextInputHost|ApplicationFrameHost|SystemSettings) \|/.test(l))) log('window', line);
  } catch (e) { log('windows failed', String(e).slice(0, 400)); }
  await new Promise((r) => setTimeout(r, 10_000));
  await mobius.shell.evaluate(() => window.dispatchEvent(new Event('focus')));
  await new Promise((r) => setTimeout(r, 1000));
  log('extensions after', await mobius.shell.getByRole('group', { name: 'Extensions' }).getByRole('button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label'))).catch(String));
  log('buttons after', await runInPage(mobius.app, view.id, `[...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean).slice(0, 30)`).catch(String));
  expect(true).toBe(true);
});
