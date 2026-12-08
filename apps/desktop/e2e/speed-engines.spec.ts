import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const shells = () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq mobius-shell.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' }).split(/\r?\n/).filter((l) => l.includes('mobius-shell')).length;
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, resizeWindow, type Launched } from './harness';

// TEMPORARY probe: the long list and app switches with Chromium on and off, alternating, in one job.
test.skip(process.env.MOBIUS_SHELL !== 'tauri', 'Measured on the Tauri shell');
test.describe.configure({ timeout: 900_000 });

const APPS: Array<[string, string]> = [['Notes', 'Notebooks'], ['Tasks', 'Lists'], ['Calendar', 'Calendars'], ['Mail', 'Mailboxes'], ['Docs', 'Documents'], ['Files', 'Places']];

async function switchTo(shell: Page, name: string, panel: string): Promise<number> {
  await shell.keyboard.press('Control+k');
  const field = shell.getByRole('combobox', { name: 'Find apps, pages and commands' });
  await field.fill(name);
  await expect(shell.getByRole('dialog', { name: 'Launcher' }).getByRole('group', { name: 'Apps' }).getByRole('option', { name: new RegExp(`^${name}(,|$)`) }).first()).toBeVisible();
  await shell.evaluate(() => {
    const w = window as unknown as { speedPressed: number; speedListening?: boolean };
    w.speedPressed = -1;
    if (!w.speedListening) window.addEventListener('keydown', (event) => { if (event.key === 'Enter' && w.speedPressed < 0) w.speedPressed = event.timeStamp; }, { capture: true });
    w.speedListening = true;
  });
  await field.press('Enter');
  return shell.evaluate(({ name, panel }) => new Promise<number>((resolve, reject) => {
    const w = window as unknown as { speedPressed: number };
    const shown = () => { const side = document.querySelector<HTMLElement>(`aside[aria-label="${panel}"]`); const go = document.querySelector('.strip-left .go-button')?.getAttribute('aria-label') ?? ''; return w.speedPressed >= 0 && !!side?.checkVisibility() && go.startsWith(`${name}.`); };
    const given = performance.now();
    const look = () => { if (shown()) requestAnimationFrame(() => resolve(performance.now() - w.speedPressed)); else if (performance.now() - given > 15_000) reject(new Error('no panel')); else requestAnimationFrame(look); };
    look();
  }), { name, panel });
}
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;

test('long list and switches, Chromium on and off', async () => {
  for (let i = 0; i < 4; i++) {
    for (const engine of ['webview', 'cef']) {
      const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-probe-'));
      const big = path.join(userData, 'workspace', 'notes', 'Archive');
      fs.mkdirSync(big, { recursive: true });
      for (let n = 1; n <= 2000; n++) fs.writeFileSync(path.join(big, `Page ${String(n).padStart(4, '0')}.md`), `# Page ${n}\n\nA note kept on day ${n}, with a #tag and a [link](https://example.com/${n}).\n`);
      const env: Record<string, string> = engine === 'webview' ? { MOBIUS_ENGINE: 'webview' } : { MOBIUS_PROBE_CEF_START: '1' };
      const logFile = path.join(os.tmpdir(), `probe-${engine}-${i}.log`);
      process.env.MOBIUS_TAURI_LOG = logFile;
      let mobius: Launched = await launch('about:blank', { userData, env });
      await expect(mobius.shell.locator('.strip-left .go-button')).toBeVisible({ timeout: 60_000 });
      await mobius.close({ keepUserData: true });
      const began = Date.now();
      mobius = await launch('about:blank', { userData, env });
      await expect(mobius.shell.locator('.strip-left .go-button')).toBeVisible({ timeout: 60_000 });
      await mobius.shell.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
      const started = Date.now() - began;
      await resizeWindow(mobius.app, 1440, 900);
      const atStart = shells();
      const long = await switchTo(mobius.shell, 'Notes', 'Notebooks');
      const first: number[] = [];
      for (const [name, panel] of APPS.slice(1)) first.push(await switchTo(mobius.shell, name, panel));
      const again: number[][] = APPS.map(() => []);
      for (let round = 0; round < 6; round++) for (const [k, [name, panel]] of APPS.entries()) again[k]!.push(await switchTo(mobius.shell, name, panel));
      console.log(`[probe] ${engine} round ${i}: start ${started} long ${Math.round(long)} first ${Math.round(median(first))} ${APPS.map(([n], k) => `${n} ${Math.round(median(again[k]!))}`).join(' ')} all ${Math.round(median(again.flat()))} shells at start ${atStart} after ${shells()}`);
      try {
        const ps = execFileSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'mobius-shell.exe','msedgewebview2.exe','mobius-cored.exe' } | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; $t = if ($_.CommandLine -match '--type=([a-z-]+)') { $Matches[1] } else { 'main' }; $sub = if ($_.CommandLine -match '--utility-sub-type=([A-Za-z.]+)') { $Matches[1] } else { '' }; '{0} {1} {2} cpu {3:N1}s ws {4:N0}MB' -f $_.Name, $t, $sub, $p.CPU, ($p.WorkingSet64/1MB) }"], { encoding: 'utf8', timeout: 30_000 });
        for (const line of ps.split(/\r?\n/).filter((l) => l.trim())) console.log(`[probe] ${engine} round ${i} process: ${line.trim()}`);
      } catch (e) { console.log(`[probe] processes failed ${String(e).slice(0, 200)}`); }
      await mobius.close();
      removeTestData(userData);
      const said = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
      const at = said.indexOf('[cef start]');
      if (at >= 0) console.log(`[probe] ${engine} round ${i} start trace: ${said.slice(at, at + 6000).replace(/\r?\n/g, ' | ')}`);
    }
  }
});
