import { expect, test } from '@playwright/test';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { launch, startFixture } from '../harness';
import { callsTool, says, startModel, type ModelReply } from '../model-fixture';

// What a model is shown of another program's window (computer.look), with real windows. They open on the screen, so this
// runs on CI's machines, and elsewhere only when asked (MOBIUS_E2E_POINTER=1).
test.skip(process.env.MOBIUS_SHELL !== 'tauri' || process.platform !== 'win32' || !(process.env.CI || process.env.MOBIUS_E2E_POINTER), 'Looks at real windows');

const SECRET = 'made-up-hunter2';
const EDGE = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe');

/** A look at the window with this title: its number is in the list of windows the model was given just before. */
function looksAt(app: string, title: string): ModelReply {
  const call = callsTool('computer-look', { app, window: `{{request:${title}[^0-9]{1,8}window ([0-9]+)}}` });
  // The number goes in as a number.
  return JSON.parse(JSON.stringify(call).replace(/\\"(\{\{request:.+?\)\}\})\\"/, '$1')) as ModelReply;
}

/** A program's window with a password that shows its letters, on magenta, and another field on green. */
function bank(): ChildProcess {
  return spawn('powershell', ['-NoProfile', '-Sta', '-Command', `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$form = New-Object System.Windows.Forms.Form -Property @{ Text = 'Made-up bank'; StartPosition = 'Manual'; Left = 40; Top = 40; Width = 420; Height = 260 }
$form.Controls.Add((New-Object System.Windows.Forms.TextBox -Property @{ AccessibleName = 'Bank password'; Text = '${SECRET}'; BackColor = [System.Drawing.Color]::FromArgb(255, 0, 255); Left = 40; Top = 40; Width = 300 }))
$form.Controls.Add((New-Object System.Windows.Forms.TextBox -Property @{ AccessibleName = 'Amount'; Text = '7'; BackColor = [System.Drawing.Color]::FromArgb(0, 255, 0); Left = 40; Top = 100; Width = 300 }))
[void]$form.ShowDialog()`], { stdio: 'ignore' });
}

/** The same in a page in Edge, below more links than an outline of the window holds. */
function shop(folder: string): ChildProcess {
  const page = path.join(folder, 'shop.html');
  fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><title>Made-up shop</title>
<style>input { display: block; width: 300px; height: 40px; margin: 20px; border: 0; } div { height: 60px; overflow: auto; }</style>
<div>${Array.from({ length: 600 }, (_, i) => `<a href="#${i}">Link ${i}</a> `).join('')}</div>
<input aria-label="Password" value="${SECRET}" style="background: rgb(255, 0, 255)"><input aria-label="Amount" value="7" style="background: rgb(0, 255, 0)">`);
  return spawn(EDGE, [`--user-data-dir=${path.join(folder, 'edge')}`, '--no-first-run', '--no-default-browser-check', '--window-position=60,60', '--window-size=700,500', `--app=file:///${page.replaceAll('\\', '/')}`], { stdio: 'ignore' });
}

for (const [where, app, title, open] of [['a program', 'powershell', 'Made-up bank', bank], ['a page in a browser', 'msedge', 'Made-up shop', shop]] as const) {
  test(`a password showing its letters in ${where} is covered in what a model sees`, async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-look-'));
    const fixture = await startFixture();
    const model = await startModel([callsTool('computer-windows', {}), looksAt(app, title), says(['Seen.'])]);
    const mobius = await launch(fixture.origin + '/', { openMobius: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
    const { shell } = mobius;
    const program = open(folder);
    try {
      await shell.evaluate(() => window.mobius.preferences.set({ computerUse: true, approvalMode: 'off' }));
      const titled = () => execFileSync('powershell', ['-NoProfile', '-Command', `@(Get-Process | Where-Object { $_.MainWindowTitle -like '*${title}*' }).Count`]).toString().trim();
      await expect.poll(titled, { timeout: 30_000 }).toBe('1');
      const box = shell.getByRole('textbox', { name: 'Message Mobius' });
      await expect(box).toBeEnabled({ timeout: 15_000 });
      await box.fill('look');
      await box.press('Enter');
      await expect.poll(() => model.requests.length, { timeout: 30_000 }).toBe(3);
      const sent = JSON.stringify(model.requests);
      const picture = /data:image\/png;base64,[A-Za-z0-9+/=]+/.exec(JSON.stringify(model.requests[2]));
      expect(picture, `no picture came: ${sent.slice(-1500)}`).not.toBeNull();
      const seen = await shell.evaluate(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
        const draw = canvas.getContext('2d')!;
        draw.drawImage(image, 0, 0);
        const { data } = draw.getImageData(0, 0, image.width, image.height);
        const count = { password: 0, amount: 0 };
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
          if (r > 200 && g < 60 && b > 200) count.password++;
          if (r < 60 && g > 200 && b < 60) count.amount++;
        }
        return count;
      }, picture![0]);
      expect(seen.password).toBe(0);
      expect(seen.amount).toBeGreaterThan(500);
      expect(sent).not.toContain(SECRET);
    } finally {
      try { execFileSync('taskkill', ['/PID', String(program.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* It has closed. */ }
      await mobius.close();
      await model.close();
      await fixture.close();
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    }
  });
}
