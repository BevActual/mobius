import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { launch, moveWindow, startFixture, windowAt, windowsOnScreen, type Launched } from '../harness';

// Windows' own boxes for choosing a file, with the real keyboard: every other test answers in their place, so nobody
// would see one that does not open. They take the keyboard, so this runs on CI's machines, and elsewhere only when
// asked (MOBIUS_E2E_POINTER=1).
test.skip(process.env.MOBIUS_SHELL !== 'tauri' || process.platform !== 'win32' || !(process.env.CI || process.env.MOBIUS_E2E_POINTER), 'Types on the real keyboard');

const powershell = (script: string) => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).trim();

/** Presses keys as a person does. `text` is typed as it is, though a few of its characters mean keys to SendKeys. */
const type = (keys: string) => { powershell(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${keys.replaceAll("'", "''")}')`); };
const text = (words: string) => words.replace(/[+^%~(){}[\]]/g, '{$&}');

/** Presses the left button at a point of the screen, in pixels. */
const press = (x: number, y: number) => { powershell(`
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public static class Mouse{
 [DllImport("user32.dll")]public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
 [DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")]public static extern void mouse_event(uint f,uint x,uint y,uint d,UIntPtr e);
}
'@
[void][Mouse]::SetProcessDpiAwarenessContext([IntPtr]::new(-4)); [void][Mouse]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}); Start-Sleep -Milliseconds 80
[Mouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [Mouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 80`); };

/** The window in front, whether it is one of Windows' own boxes, and which window it is over, which then takes no press. */
interface Front { title: string; box: boolean; over: string; waits: boolean }
const front = (): Front => JSON.parse(powershell(`
Add-Type -TypeDefinition @'
using System;using System.Text;using System.Runtime.InteropServices;
public static class Front{
 [DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")]public static extern IntPtr GetWindow(IntPtr w,uint c);
 [DllImport("user32.dll")]public static extern bool IsWindowEnabled(IntPtr w);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr w,StringBuilder s,int n);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetClassName(IntPtr w,StringBuilder s,int n);
 public static string Title(IntPtr w){StringBuilder s=new StringBuilder(200);GetWindowText(w,s,200);return s.ToString();}
 public static string Kind(IntPtr w){StringBuilder s=new StringBuilder(200);GetClassName(w,s,200);return s.ToString();}
}
'@
$w = [Front]::GetForegroundWindow(); $o = [Front]::GetWindow($w, 4)
@{ title = [Front]::Title($w); box = ([Front]::Kind($w) -eq '#32770'); over = [Front]::Kind($o); waits = ($o -ne [IntPtr]::Zero -and -not [Front]::IsWindowEnabled($o)) } | ConvertTo-Json -Compress`)) as Front;

/** The middle of the button that takes what the box in front shows, in pixels. */
const okAt = () => JSON.parse(powershell(`
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public static class Ok{
 [StructLayout(LayoutKind.Sequential)]public struct R{public int l,t,r,b;}
 [DllImport("user32.dll")]public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
 [DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")]public static extern IntPtr GetDlgItem(IntPtr w,int id);
 [DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr w,out R r);
 public static R At(){R r;GetWindowRect(GetDlgItem(GetForegroundWindow(),1),out r);return r;}
}
'@
[void][Ok]::SetProcessDpiAwarenessContext([IntPtr]::new(-4)); $r = [Ok]::At()
@{ x = ($r.l + $r.r) / 2; y = ($r.t + $r.b) / 2 } | ConvertTo-Json -Compress`)) as { x: number; y: number };

/** What the field that has the keyboard holds, in whichever program it is. */
const held = () => powershell(`
Add-Type -TypeDefinition @'
using System;using System.Text;using System.Runtime.InteropServices;
public static class Held{
 [StructLayout(LayoutKind.Sequential)]public struct G{public int size,flags;public IntPtr active,focus,capture,menu,move,caret;public int l,t,r,b;}
 [DllImport("user32.dll")]public static extern bool GetGUIThreadInfo(uint thread,ref G g);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr SendMessage(IntPtr w,uint m,IntPtr n,StringBuilder s);
 public static string Text(){G g=new G();g.size=Marshal.SizeOf(g);GetGUIThreadInfo(0,ref g);StringBuilder s=new StringBuilder(2000);SendMessage(g.focus,0xD,(IntPtr)2000,s);return s.ToString();}
}
'@
[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([Held]::Text()))`);

/** Types words into the field that has the keyboard, again when a key was lost on the way: on a busy machine the first
 * ones sometimes are, and "garden.keyx" was saved as "arden.keyx". */
async function typeWhole(what: string, words: string): Promise<void> {
  await expect(async () => {
    type(`{HOME}+{END}${text(words)}`);
    const there = Buffer.from(held(), 'base64').toString();
    if (there !== words) console.log(`[boxes] ${what}: the field holds ${JSON.stringify(there)}`);
    expect(there).toBe(words);
  }).toPass({ timeout: 20_000 });
}

/** Waits for a box over Mobius's window, and answers it: with a path typed into the field `key` leads to, or Escape. */
async function answer(what: string, key: 'n' | 'f' | null, words = ''): Promise<void> {
  let there: Front | null = null;
  await expect.poll(() => { there = front(); return there.box; }, { timeout: 20_000, message: `${what}: a box opens` }).toBe(true);
  console.log(`[boxes] ${what}: ${JSON.stringify(there)}`);
  expect(there).toMatchObject({ over: 'Mobius Window', waits: true });
  type(key ? `%${key}` : '{ESC}');
  if (key) {
    await typeWhole(what, words);
    type('{ENTER}');
    // Enter goes into the folder that was typed, as Windows has it, and where to save sometimes stays open after it; the
    // box's own button then takes what was typed.
    await new Promise((r) => setTimeout(r, 1500));
    if (front().box) { const at = okAt(); press(at.x, at.y); }
  }
  await expect.poll(() => front().box, { timeout: 10_000, message: `${what}: the box closes` }).toBe(false);
}

/** Asks for something in Mobius's window and gives what comes of it, while a box is answered meanwhile. */
const asked = async <T>(mobius: Launched, ask: () => Promise<T>, meanwhile: () => Promise<void>): Promise<T> => {
  const [got] = await Promise.all([mobius.shell.evaluate(ask), meanwhile()]);
  return got as T;
};

test('Windows’ own boxes for a file, a folder, several files and where to save open over Mobius, and Escape chooses nothing', async () => {
  test.setTimeout(240_000);
  const fixture = await startFixture();
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0' } });
  const folder = path.join(mobius.userData, 'to choose');
  fs.mkdirSync(folder);
  const [one, two] = ['one.txt', 'two.txt'].map((name) => { const at = path.join(folder, name); fs.writeFileSync(at, `This is ${name}.`); return at; }) as [string, string];
  const { shell } = mobius;
  try {
    // In front, as when a person asks: pressed in the middle of the top row, which holds nothing.
    await moveWindow(mobius.app, 20, 20);
    await expect.poll(async () => { const at = await windowAt(mobius.app); press(at.x + 600, at.y + 6); return (await windowsOnScreen(mobius.app)).main?.front; }, { timeout: 20_000 }).toBe(true);

    // One file.
    const file = () => window.mobius.context!.file();
    expect(await asked(mobius, file, () => answer('a file', 'n', one))).toMatchObject({ ok: true, item: { text: 'This is one.txt.' } });
    expect(await asked(mobius, file, () => answer('a file, not chosen', null))).toEqual({ ok: true, item: null });

    // A folder.
    const where = () => window.mobius.browserSettings!.chooseFolder();
    expect(await asked(mobius, where, () => answer('a folder', 'f', folder)).then((at) => fs.realpathSync.native(at!))).toBe(fs.realpathSync.native(folder));
    expect(await asked(mobius, where, () => answer('a folder, not chosen', null))).toBeNull();

    // Where to save one: a vault's key file.
    const key = path.join(folder, 'garden.keyx');
    const save = () => window.mobius.passwords!.create('Garden', 'four quiet words here', true);
    expect(await asked(mobius, save, () => answer('where to save, not chosen', null))).toMatchObject({ ok: false, cancelled: true });
    expect(await asked(mobius, save, () => answer('where to save', 'n', key))).toMatchObject({ vaults: [{ name: 'Garden', keyFile: 'garden.keyx', keyFileThere: true }] });
    expect(fs.existsSync(key)).toBe(true);

    // Several at once, as Files, Mail and Sheets ask: the page's own field, for which Chromium opens the box.
    await shell.evaluate(() => {
      const button = Object.assign(document.createElement('button'), { textContent: 'Choose several here' });
      button.style.cssText = 'position:fixed;left:40%;top:40%;z-index:99999';
      const field = Object.assign(document.createElement('input'), { type: 'file', multiple: true, hidden: true });
      const said = window as unknown as { chosenHere?: string };
      field.onchange = () => { said.chosenHere = [...field.files!].map((f) => f.name).sort().join(' '); };
      field.oncancel = () => { said.chosenHere = 'nothing'; };
      button.onclick = () => { delete said.chosenHere; field.click(); };
      document.body.append(button, field);
    });
    const chosen = () => shell.evaluate(() => (window as unknown as { chosenHere?: string }).chosenHere);
    const several = shell.getByRole('button', { name: 'Choose several here' });
    await several.click();
    await answer('several files', 'n', `"${one}" "${two}"`);
    await expect.poll(chosen).toBe('one.txt two.txt');
    await several.click();
    await answer('several files, not chosen', null);
    await expect.poll(chosen).toBe('nothing');
  } finally {
    // Mobius can't close under a box that is still open, and the test would end on its time and not on what went wrong.
    if (front().box) type('{ESC}');
    await mobius.close();
    await fixture.close();
  }
});
