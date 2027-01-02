import { expect, test } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expectVisibleView, launch, letFloatGo, moveWindow, otherWindows, runInPage, startFixture, toggleDeskOver, toggleFloatingMobius, windowAt, windowsOnScreen } from '../harness';
import { startModel } from '../model-fixture';

// Which of Mobius's windows is in front, with the real keyboard: a page that is driven always believes it has the focus,
// so only keys pressed on the computer itself show where they go. It brings windows forward and types, so it runs on
// CI's machines, and elsewhere only when asked (MOBIUS_E2E_POINTER=1).
test.skip(process.env.MOBIUS_SHELL !== 'tauri' || process.platform !== 'win32' || !(process.env.CI || process.env.MOBIUS_E2E_POINTER), 'Types on the real keyboard');

/** Presses keys as a person does: they go to whatever has the keyboard. */
function type(keys: string): void {
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${keys}')`]);
}

/** The window that took the last press, and all the windows then, from the front one back: said when a test fails, since a window left over by another program can lie there. */
let pressed = '';
const raised = new Set<string>();
test.afterEach(() => {
  if (test.info().errors.length) console.log(`[front] the last press went to ${pressed}`);
  if (raised.size) console.log(`[front] the other program's window: ${[...raised].join(', ')}`);
  raised.clear();
});

/**
 * Presses the left button at a point of the screen, in pixels, with the computer's own mouse; `right` drags it that far
 * first. `on` is the title of another program's window the press is for. Windows lets a program put its window over
 * others only when it is that program's turn, and forgets TopMost otherwise, so the window can lie behind Mobius's: it
 * is brought up first, by the one who holds the mouse, whom Windows lets do that.
 */
function press(at: { x: number; y: number }, right = 0, on = ''): void {
  pressed = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `
Add-Type -TypeDefinition @'
using System;using System.Text;using System.Threading;using System.Runtime.InteropServices;
public static class Mouse{
 [StructLayout(LayoutKind.Sequential)]struct Rect{public int L,T,R,B;}
 delegate bool Each(IntPtr w,IntPtr l);
 [DllImport("user32.dll")]static extern bool EnumWindows(Each f,IntPtr l);
 [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr w);
 [DllImport("user32.dll")]static extern bool IsIconic(IntPtr w);
 [DllImport("user32.dll")]static extern bool GetWindowRect(IntPtr w,out Rect r);
 [DllImport("user32.dll")]static extern int GetWindowLong(IntPtr w,int i);
 [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetClassName(IntPtr w,StringBuilder s,int n);
 [DllImport("dwmapi.dll")]static extern int DwmGetWindowAttribute(IntPtr w,int a,out int v,int n);
 [DllImport("user32.dll")]static extern bool SetWindowPos(IntPtr w,IntPtr after,int x,int y,int cx,int cy,uint f);
 [DllImport("user32.dll")]static extern bool SetForegroundWindow(IntPtr w);
 static IntPtr At(int x,int y){Point p;p.X=x;p.Y=y;return GetAncestor(WindowFromPoint(p),2);}
 static string Raise(int x,int y,string on){IntPtr other=IntPtr.Zero;
  EnumWindows(delegate(IntPtr w,IntPtr l){StringBuilder s=new StringBuilder(80);GetWindowText(w,s,80);if(!IsWindowVisible(w)||s.ToString().IndexOf(on)<0)return true;other=w;return false;},IntPtr.Zero);
  if(other==IntPtr.Zero)return " (not there yet)";if(At(x,y)==other)return "";
  mouse_event(1,0,0,0,UIntPtr.Zero);SetWindowPos(other,new IntPtr(-1),0,0,0,0,19);Thread.Sleep(60);if(At(x,y)==other)return " (brought up)";
  mouse_event(1,0,0,0,UIntPtr.Zero);SetForegroundWindow(other);SetWindowPos(other,new IntPtr(-1),0,0,0,0,19);Thread.Sleep(60);return At(x,y)==other?" (brought up, second way)":" (would not come up)";}
 static string Name(uint id){try{return System.Diagnostics.Process.GetProcessById((int)id).ProcessName;}catch{return "ended";}}
 static string All(){StringBuilder o=new StringBuilder();IntPtr front=GetForegroundWindow();
  EnumWindows(delegate(IntPtr w,IntPtr l){uint id;GetWindowThreadProcessId(w,out id);string name=Name(id);bool seen=IsWindowVisible(w);if(!seen&&name!="powershell"&&name!="msedge")return true;
   Rect r;GetWindowRect(w,out r);if(r.R-r.L<=1||r.B-r.T<=1)return true;StringBuilder s=new StringBuilder(80),c=new StringBuilder(80);GetWindowText(w,s,80);GetClassName(w,c,80);int hid;DwmGetWindowAttribute(w,14,out hid,4);
   o.Append("\\n  ").Append(name).Append(' ').Append(id).Append(" [").Append(s).Append("] ").Append(c).Append(' ').Append(r.L).Append(',').Append(r.T).Append(' ').Append(r.R-r.L).Append('x').Append(r.B-r.T);
   if((GetWindowLong(w,-20)&8)!=0)o.Append(" topmost");if(!seen)o.Append(" hidden");if(IsIconic(w))o.Append(" minimised");if(hid!=0)o.Append(" cloaked");if(w==front)o.Append(" front");return true;},IntPtr.Zero);
  return o.ToString();}
 [StructLayout(LayoutKind.Sequential)]struct Point{public int X,Y;}
 [DllImport("user32.dll")]static extern IntPtr WindowFromPoint(Point p);
 [DllImport("user32.dll")]static extern IntPtr GetAncestor(IntPtr w,uint f);
 [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr w,out uint id);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr w,StringBuilder s,int n);
 [DllImport("user32.dll")]static extern bool SetProcessDpiAwarenessContext(IntPtr c);
 [DllImport("user32.dll")]static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")]static extern void mouse_event(uint f,uint x,uint y,uint d,UIntPtr e);
 public static string Press(int x,int y,int right,string on){SetProcessDpiAwarenessContext(new IntPtr(-4));SetCursorPos(x,y);Thread.Sleep(80);
  string raised=on==""?"":Raise(x,y,on),all=All();IntPtr w=At(x,y);uint id;GetWindowThreadProcessId(w,out id);StringBuilder s=new StringBuilder(200);GetWindowText(w,s,200);
  mouse_event(2,0,0,0,UIntPtr.Zero);Thread.Sleep(60);
  if(right!=0){Thread.Sleep(140);for(int i=1;i<=20;i++){SetCursorPos(x+right*i/20,y);mouse_event(1,0,0,0,UIntPtr.Zero);Thread.Sleep(20);}Thread.Sleep(100);}
  mouse_event(4,0,0,0,UIntPtr.Zero);Thread.Sleep(80);return "["+s+"] of "+(id==0?"nothing":Name(id))+raised+all;}
}
'@
[Mouse]::Press(${Math.round(at.x)}, ${Math.round(at.y)}, ${Math.round(right)}, '${on}')`]).toString().trim();
  const how = /\((brought up.*?|would not come up)\)/.exec(pressed.split('\n')[0]!)?.[1];
  if (how) raised.add(how);
}

// CI's screens are 1024 by 768 pixels and Mobius's window is 1440 wide. The mouse stops at the screen's edge, so the
// window is moved until the place to press is on the screen, clear of the other program's window.
const LEFT = -460, TOP = 60;

/** Another program's window, small and over the others at the screen's top left, with a field that takes the typing. `fills`: as a game does, over the whole screen without a border. */
function anotherProgram(fills = false): { press: () => void; typed: () => string; close: () => void } {
  const kept = path.join(os.tmpdir(), `mobius-another-program-${process.pid}-${Date.now()}.txt`);
  const program = spawn('powershell', ['-NoProfile', '-Sta', '-Command', `
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object System.Windows.Forms.Form -Property @{ Text = 'Another program'; TopMost = $true; StartPosition = 'Manual'; Left = 0; Top = 0; Width = 180; Height = 120 }
${fills ? "$form.FormBorderStyle = 'None'; $form.Bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds" : ''}
$field = New-Object System.Windows.Forms.TextBox -Property @{ Multiline = $true; Dock = 'Fill' }
$field.Add_TextChanged({ [IO.File]::WriteAllText('${kept}', $field.Text) })
$field.Add_KeyDown({ if ($_.KeyCode -eq 'F2') { $field.SelectAll() } })
$form.Controls.Add($field)
[void]$form.ShowDialog()`], { stdio: 'ignore' });
  return {
    press: () => press({ x: 90, y: 80 }, 0, 'Another program'),
    typed: () => (fs.existsSync(kept) ? fs.readFileSync(kept, 'utf8') : ''),
    close: () => { program.kill(); fs.rmSync(kept, { force: true }); },
  };
}

test('Escape in the floating Mobius gives the keyboard back to the program it was opened over, the first time and after its window was let go', async () => {
  const fixture = await startFixture();
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0' } });
  const other = anotherProgram();
  try {
    await expect.poll(() => { other.press(); type('a'); return other.typed(); }, { timeout: 20_000 }).toContain('a');
    let typed = other.typed();
    const openAndLeave = async (word: string) => {
      const from = Date.now();
      await toggleFloatingMobius(mobius.app);
      await expect.poll(async () => (await otherWindows(mobius.app)).length).toBe(1);
      const box = (await otherWindows(mobius.app))[0]!.getByRole('combobox', { name: 'Find apps, pages and commands' });
      await expect(box).toBeFocused();
      console.log(`[float] ready ${Date.now() - from} ms after its key (${word})`);
      await expect.poll(async () => (await windowsOnScreen(mobius.app)).float).toEqual({ visible: true, front: true });
      // The computer's own keys reach it, the first time too, when its page was only now made.
      type('zq');
      await expect(box).toHaveValue('zq');
      type('{BACKSPACE 2}');
      await expect(box).toHaveValue('');
      type('{ESC}');
      await expect.poll(async () => (await windowsOnScreen(mobius.app)).float!.visible).toBe(false);
      type(word);
      typed += word;
      await expect.poll(other.typed).toBe(typed);
    };
    await openAndLeave('first');
    await openAndLeave('again');
    await letFloatGo(mobius.app);
    await expect.poll(async () => (await windowsOnScreen(mobius.app)).float).toBeUndefined();
    await expect.poll(async () => (await otherWindows(mobius.app)).length).toBe(0);
    await openAndLeave('anew');
  } finally {
    other.close();
    await mobius.close();
    await fixture.close();
  }
});

test('the Desk comes over the program you are in, and Escape or a press beside its cards gives the keyboard back', async () => {
  const fixture = await startFixture();
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0' } });
  const other = anotherProgram();
  const over = async () => (await windowsOnScreen(mobius.app))['desk-over'];
  try {
    await expect.poll(() => { other.press(); type('a'); return other.typed(); }, { timeout: 20_000 }).toContain('a');
    let typed = other.typed();
    const openAndLeave = async (word: string, leave: () => void) => {
      await toggleDeskOver(mobius.app);
      await expect.poll(async () => (await otherWindows(mobius.app)).length).toBe(1);
      const page = (await otherWindows(mobius.app))[0]!;
      await expect(page.getByRole('region', { name: 'Needs you' })).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Find apps, pages and commands' })).toBeFocused();
      await expect.poll(over).toEqual({ visible: true, front: true });
      expect((await windowsOnScreen(mobius.app))['desk-over-dim']?.visible).toBe(true);
      // A press in the first half second was meant for the program.
      await new Promise((next) => setTimeout(next, 700));
      leave();
      await expect.poll(async () => (await over())!.visible).toBe(false);
      expect((await windowsOnScreen(mobius.app))['desk-over-dim']?.visible).toBe(false);
      type(word);
      typed += word;
      await expect.poll(other.typed).toBe(typed);
    };
    await openAndLeave('first', () => type('{ESC}'));
    // The screen's very corner is no card: the press is on what is dimmed, never on the program.
    await openAndLeave('again', () => press({ x: 3, y: 3 }));
  } finally {
    other.close();
    await mobius.close();
    await fixture.close();
  }
});

test('a program that fills the screen keeps Ctrl+Space, and Alt+Home lays the Desk over it and takes it away', async () => {
  const fixture = await startFixture();
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0' } });
  const shown = async (name: string) => (await windowsOnScreen(mobius.app))[name]?.visible ?? false;
  const other = anotherProgram(true);
  let small: ReturnType<typeof anotherProgram> | undefined;
  try {
    await expect.poll(() => { other.press(); type('a'); return other.typed(); }, { timeout: 20_000 }).toContain('a');
    // Mobius sees it within two seconds.
    await expect.poll(async () => { if (!(await shown('desk-over'))) type('%{HOME}'); await new Promise((next) => setTimeout(next, 700)); return shown('desk-over'); }, { timeout: 15_000 }).toBe(true);
    type('%{HOME}');
    await expect.poll(() => shown('desk-over')).toBe(false);
    const typed = other.typed();
    type('^ ');
    type('b');
    await expect.poll(other.typed, 'the program has the keyboard, and the keys').toMatch(/b$/);
    expect(other.typed().length).toBeGreaterThan(typed.length);
    expect(await shown('float')).toBe(false);
    // Gone again, the keys are Mobius's from anywhere. In Mobius itself they open its own search, so: from another program.
    other.close();
    small = anotherProgram();
    await expect.poll(() => { small!.press(); type('c'); return small!.typed(); }, { timeout: 20_000 }).toContain('c');
    await expect.poll(async () => { if (!(await shown('float'))) type('^ '); await new Promise((next) => setTimeout(next, 700)); return shown('float'); }, { timeout: 15_000 }).toBe(true);
  } finally {
    small?.close();
    other.close();
    await mobius.close();
    await fixture.close();
  }
});

test('it knows the words selected in the program under it, and Insert puts an answer there without sending it', async () => {
  const fixture = await startFixture();
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0' } });
  const other = anotherProgram();
  try {
    const under = async () => {
      await toggleFloatingMobius(mobius.app);
      await expect.poll(async () => (await windowsOnScreen(mobius.app)).float).toEqual({ visible: true, front: true });
      await expect.poll(async () => (await otherWindows(mobius.app)).length).toBe(1);
      const page = (await otherWindows(mobius.app))[0]!;
      return { page, here: (await page.evaluate(() => window.mobius.float!.shows())).here ?? null };
    };
    await expect.poll(() => { other.press(); type('a'); return other.typed(); }, { timeout: 20_000 }).toContain('a');
    const typed = other.typed();
    // Without their own "Let Mobius use this computer", nothing is looked at.
    expect((await under()).here).toBeNull();
    await toggleFloatingMobius(mobius.app);
    await expect.poll(async () => (await windowsOnScreen(mobius.app)).float!.visible).toBe(false);
    await mobius.shell.evaluate(() => window.mobius.preferences.set({ computerUse: true }));
    // The other program selects all it holds.
    type('{F2}');
    let { page, here } = await under();
    // A program asked for the first time what it holds can take longer than the field waits, which then opens knowing
    // nothing (float_here.rs). Opened again, it knows.
    if (!here) {
      console.log('[front] nothing was seen the first time');
      await toggleFloatingMobius(mobius.app);
      await expect.poll(async () => (await windowsOnScreen(mobius.app)).float!.visible).toBe(false);
      ({ page, here } = await under());
    }
    expect(here).toMatchObject({ selected: typed, writes: true });
    expect(await page.evaluate(() => window.mobius.float!.insert('Monday works.'))).toEqual({ ok: true });
    await expect.poll(other.typed).toBe('Monday works.');
    expect((await windowsOnScreen(mobius.app)).float!.visible).toBe(false);
  } finally {
    other.close();
    await mobius.close();
    await fixture.close();
  }
});

test('it knows the words selected in a page in Edge, and never what a password field holds', async () => {
  test.setTimeout(120_000);
  const SECRET = 'made-up-hunter2';
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-under-'));
  const file = path.join(folder, 'dock.html');
  // Each part is as wide as the page, so a press at its height is on it.
  fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>Made-up dock</title>
<style>body { margin: 0; font: 20px sans-serif; } p, input { display: block; box-sizing: border-box; width: 100%; height: 60px; margin: 0; border: 0; padding: 16px; }</style>
<p>Dock 2 opens at 8:40.</p><input aria-label="Reply" value="See you there">
<input type="password" aria-label="Password" value="${SECRET}"><input aria-label="Password" value="${SECRET}">`);
  const fixture = await startFixture();
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0' } });
  const program = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  const edge = spawn(program, [`--user-data-dir=${path.join(folder, 'edge')}`, '--no-first-run', '--no-default-browser-check', '--window-position=0,0', '--window-size=700,500', `--app=file:///${file.replaceAll('\\', '/')}`], { stdio: 'ignore' });
  let top = 0;
  const part = (n: number) => ({ x: 200, y: top + n * 60 + 30 });
  try {
    await mobius.shell.evaluate(() => window.mobius.preferences.set({ computerUse: true }));
    const titled = () => execFileSync('powershell', ['-NoProfile', '-Command', `@(Get-Process msedge -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like '*Made-up dock*' }).Count`]).toString().trim();
    await expect.poll(titled, { timeout: 30_000 }).toBe('1');
    const seen = async () => {
      await toggleFloatingMobius(mobius.app);
      await expect.poll(async () => (await windowsOnScreen(mobius.app)).float).toEqual({ visible: true, front: true });
      await expect.poll(async () => (await otherWindows(mobius.app)).length).toBe(1);
      const { here } = await (await otherWindows(mobius.app))[0]!.evaluate(() => window.mobius.float!.shows());
      type('{ESC}');
      await expect.poll(async () => (await windowsOnScreen(mobius.app)).float!.visible).toBe(false);
      return here ?? null;
    };
    // The window's own title row is above the page: how tall it is differs, so the page's first line is looked for.
    await expect(async () => {
      top = top >= 60 ? 20 : top + 10;
      press(part(1), 0, 'Made-up dock');
      type('^a');
      expect(await seen()).toMatchObject({ app: 'msedge', selected: 'See you there', writes: true });
    }).toPass({ timeout: 60_000 });
    // A page's own words, with all of it selected: a password that shows its letters is left out.
    press(part(0), 0, 'Made-up dock');
    type('^a');
    const all = await seen();
    expect(all).toMatchObject({ app: 'msedge', writes: false });
    expect(all!.selected).toContain('Dock 2 opens at 8:40.');
    expect(JSON.stringify(all)).not.toContain(SECRET);
    // In a password field nothing is looked at, dots or letters.
    for (const field of [2, 3]) {
      press(part(field), 0, 'Made-up dock');
      type('^a');
      expect(await seen()).toBeNull();
    }
  } finally {
    try { execFileSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* It has closed. */ }
    await mobius.close();
    await fixture.close();
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});

test('closing Mobius Live\'s card gives the keyboard back to the program you were in, with Live on, ended or never started', async () => {
  const fixture = await startFixture();
  // Without a model the card's message box can't be typed in.
  const model = await startModel([]);
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0', MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const { shell } = mobius;
  const other = anotherProgram();
  const windows = () => windowsOnScreen(mobius.app);
  // The Live bar as the main window puts it over another program: resting as the mark, or gone.
  const live = (on: boolean) => shell.evaluate(async (on) => {
    const bar = window.mobius.liveBar!;
    if (!on) { await bar.hide(); return; }
    await bar.push({ state: 'Listening', step: '', mode: 'listening', voice: 0, line: null, countdown: null, canTakeOver: false, canHandBack: false, canStop: false, rest: true });
    await bar.show();
  }, on);
  const working = (on: boolean) => shell.evaluate((on) => window.mobius.liveBar!.push({ state: on ? 'Working' : 'Listening', step: '', mode: on ? 'working' : 'listening', voice: 0, line: null, countdown: null, canTakeOver: on, canHandBack: false, canStop: on, rest: !on }), on);
  try {
    await expect.poll(() => { other.press(); type('a'); return other.typed(); }, { timeout: 20_000 }).toContain('a');
    let typed = other.typed();
    const cardThenAway = async (word: string, away: () => Promise<void> | void) => {
      await shell.evaluate(() => window.mobius.liveBar!.card!());
      await expect.poll(async () => (await windows()).float, { timeout: 20_000 }).toEqual({ visible: true, front: true });
      await expect.poll(async () => (await Promise.all((await otherWindows(mobius.app)).map((page) => page.evaluate(() => document.activeElement?.matches('.float textarea') ?? false)))).some(Boolean)).toBe(true);
      await away();
      await expect.poll(async () => (await windows()).float?.visible ?? false).toBe(false);
      type(word);
      typed += word;
      await expect.poll(other.typed).toBe(typed);
    };
    const escape = () => type('{ESC}');
    await live(true);
    await expect.poll(async () => (await windows())['live-bar']).toEqual({ visible: true, front: false });
    // Pressing the mark opens the card without taking the keyboard, also once its page is there.
    await shell.evaluate(() => window.mobius.liveBar!.act('card'));
    await expect.poll(async () => (await windows()).float).toEqual({ visible: true, front: false });
    await expect.poll(async () => (await Promise.all((await otherWindows(mobius.app)).map((page) => page.locator('.float textarea:enabled').count()))).some(Boolean)).toBe(true);
    type('beside');
    typed += 'beside';
    await expect.poll(other.typed).toBe(typed);
    expect((await windows()).float).toEqual({ visible: true, front: false });
    // Live's buttons at the card's top are pressed where they are drawn: nothing may lie over them. The presses are only
    // noted, so Live stays as it is.
    const pages = await otherWindows(mobius.app);
    const card = pages[(await Promise.all(pages.map((page) => page.locator('.float').count()))).indexOf(1)]!;
    await working(true);
    await expect(card.locator('.float-live').getByRole('button', { name: 'Take over' })).toBeVisible();
    await card.evaluate(() => {
      const pressed: string[] = [];
      Object.assign(window, { pressed });
      window.addEventListener('click', (event) => { event.stopPropagation(); const at = event.target as Element, button = at.closest('button'); pressed.push(button ? button.getAttribute('aria-label') ?? button.textContent! : at.className); }, true);
    });
    const buttons = await card.locator('.float-live button').all();
    const drawn: string[] = [];
    for (const button of buttons) {
      const at = (await button.boundingBox())!;
      drawn.push(await button.evaluate((el) => el.getAttribute('aria-label') ?? el.textContent!));
      await card.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    }
    expect(drawn).toEqual(expect.arrayContaining(['Take over', 'Stop Mobius', 'Mute Mobius Live', 'End Mobius Live']));
    expect(await card.evaluate(() => (window as unknown as { pressed: string[] }).pressed)).toEqual(drawn);
    await working(false);
    await shell.evaluate(() => window.mobius.float!.close());
    await expect.poll(async () => (await windows()).float?.visible ?? false).toBe(false);
    await expect.poll(async () => (await windows())['live-bar']).toEqual({ visible: true, front: false });
    await cardThenAway('live', escape);
    // The mark is back, and stays behind the program that is typed in.
    await expect.poll(async () => (await windows())['live-bar']).toEqual({ visible: true, front: false });
    type('still');
    typed += 'still';
    await expect.poll(other.typed).toBe(typed);
    await cardThenAway('closed', () => shell.evaluate(() => window.mobius.float!.close()));
    // Live ends while its card is open, and then the card with Live off from the start.
    await cardThenAway('ended', async () => { await live(false); escape(); });
    await cardThenAway('off', escape);
  } finally {
    other.close();
    await mobius.close();
    await model.close();
    await fixture.close();
  }
});

test('the floating Mobius stays while you type in it, goes when you leave it, and the page you left has the keyboard again', async () => {
  const fixture = await startFixture();
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0' } });
  const toMain = () => mobius.shell.evaluate(() => (window as unknown as { mobius: { float: { showMain(): Promise<void> } } }).mobius.float.showMain());
  try {
    await mobius.shell.keyboard.press('Control+,');
    const field = mobius.shell.getByRole('searchbox', { name: 'Search settings' });
    await field.focus();
    await toMain();
    await expect.poll(async () => (await windowsOnScreen(mobius.app)).main).toEqual({ visible: true, front: true });
    // Typing puts the keyboard on Chromium's page inside the window; the window is still the one in front.
    type('font');
    await expect(field).toHaveValue('font');
    expect((await windowsOnScreen(mobius.app)).main!.front).toBe(true);

    await toggleFloatingMobius(mobius.app);
    await expect.poll(async () => (await windowsOnScreen(mobius.app)).float).toEqual({ visible: true, front: true });
    await expect.poll(async () => (await otherWindows(mobius.app)).length).toBe(1);
    const box = (await otherWindows(mobius.app))[0]!.getByRole('combobox', { name: 'Find apps, pages and commands' });
    await expect(box).toBeVisible();
    // It fills its window, no taller: what is at its end can be reached.
    await expect.poll(() => box.evaluate((field) => Math.round(field.closest('.float')!.getBoundingClientRect().bottom) - window.innerHeight)).toBe(0);
    type('notes');
    await expect(box).toHaveValue('notes');
    const now = await windowsOnScreen(mobius.app);
    expect(now.float).toEqual({ visible: true, front: true });
    expect(now.main!.front).toBe(false);

    await toMain();
    await expect.poll(async () => (await windowsOnScreen(mobius.app)).float!.visible).toBe(false);
    await expect.poll(async () => (await windowsOnScreen(mobius.app)).main!.front).toBe(true);
    type(' size');
    await expect(field).toHaveValue('font size');
  } finally {
    await mobius.close();
    await fixture.close();
  }
});

test('a web page you were typing in has the keyboard again when you come back to Mobius', async () => {
  test.setTimeout(120_000);
  const fixture = await startFixture();
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0' } });
  const { shell } = mobius;
  const other = anotherProgram();
  const front = async () => (await windowsOnScreen(mobius.app)).main!.front;
  try {
    await shell.evaluate((url) => window.mobius.browser.open(url), fixture.origin + '/');
    await expect.poll(() => shell.evaluate(async () => (await window.mobius.browser.getState()).tabs.find((t) => t.active)?.loading)).toBe(false);
    const tab = await shell.evaluate(async () => (await window.mobius.browser.getState()).tabs.find((t) => t.active)!.id);
    // The page is one field, so a press anywhere on it puts the keyboard there.
    await runInPage(mobius.app, tab, `document.body.innerHTML = '<textarea style="position:fixed;inset:0;width:100%;height:100%"></textarea>'; true`);
    const typed = () => runInPage(mobius.app, tab, `document.querySelector('textarea').value`);
    await moveWindow(mobius.app, LEFT, TOP);
    const { bounds } = await expectVisibleView(mobius.app);
    const onScreen = async (x: number, y: number) => {
      const at = await windowAt(mobius.app), scale = await shell.evaluate(() => window.devicePixelRatio);
      return { x: at.x + x * scale, y: at.y + y * scale };
    };
    const page = await onScreen(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    // Where the title row is empty: nothing of it is under this point but the row itself.
    const empty = await shell.evaluate(() => {
      for (let y = 4; y < 60; y += 4) for (let x = window.innerWidth - 160; x > 260; x -= 8) if (document.elementFromPoint(x, y)?.hasAttribute('data-tauri-drag-region')) return { x, y };
      return null;
    });
    expect(empty).not.toBeNull();
    const row = await onScreen(empty!.x, empty!.y);
    const away = async () => { other.press(); await expect.poll(front, { timeout: 15_000 }).toBe(false); type('elsewhere '); };

    await shell.evaluate(() => (window as unknown as { mobius: { float: { showMain(): Promise<void> } } }).mobius.float.showMain());
    await expect.poll(front).toBe(true);
    press(page);
    type('one ');
    await expect.poll(typed).toBe('one ');
    // Away and back by bringing the window forward, as its taskbar button does.
    await away();
    await shell.evaluate(() => (window as unknown as { mobius: { float: { showMain(): Promise<void> } } }).mobius.float.showMain());
    await expect.poll(front).toBe(true);
    type('two ');
    await expect.poll(typed).toBe('one two ');
    // Away and back by pressing the title row where it is empty.
    await away();
    press(row);
    await expect.poll(front).toBe(true);
    type('three ');
    await expect.poll(typed).toBe('one two three ');
    // The gap in the Browser's own bar, between the address and the end, is title row too.
    const gap = await shell.evaluate(() => {
      const from = document.querySelector('.browser-chrome .address')!.getBoundingClientRect(), to = document.querySelector('.one-end')!.getBoundingClientRect(), y = from.top + from.height / 2;
      const empty: number[] = [];
      for (let x = Math.ceil(from.right); x < to.left; x++) if (document.elementFromPoint(x, y)?.hasAttribute('data-tauri-drag-region')) empty.push(x);
      return { x: empty[Math.floor(empty.length / 2)]!, y, wide: empty.length };
    });
    expect(gap.wide).toBeGreaterThan(4);
    await away();
    press(await onScreen(gap.x, gap.y));
    await expect.poll(front).toBe(true);
    type('and ');
    await expect.poll(typed).toBe('one two three and ');
    // The title row pressed with Mobius already in front takes nothing from the page either.
    press(row);
    type('four');
    await expect.poll(typed).toBe('one two three and four');
  } finally {
    other.close();
    await mobius.close();
    await fixture.close();
  }
});

test('the empty places of the bar move the window, also while you are typing in a web page', async () => {
  test.setTimeout(180_000);
  const fixture = await startFixture();
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0' } });
  const { shell } = mobius;
  const other = anotherProgram();
  const front = async () => (await windowsOnScreen(mobius.app)).main!.front;
  try {
    await shell.evaluate((url) => window.mobius.browser.open(url), fixture.origin + '/');
    await expect.poll(() => shell.evaluate(async () => (await window.mobius.browser.getState()).tabs.find((t) => t.active)?.loading)).toBe(false);
    const tab = await shell.evaluate(async () => (await window.mobius.browser.getState()).tabs.find((t) => t.active)!.id);
    await runInPage(mobius.app, tab, `document.body.innerHTML = '<textarea style="position:fixed;inset:0;width:100%;height:100%"></textarea>'; window.presses = []; addEventListener('pointerdown', (e) => window.presses.push(Math.round(e.clientX) + ',' + Math.round(e.clientY)), true); true`);
    const typed = () => runInPage(mobius.app, tab, `document.querySelector('textarea').value`);
    const { bounds } = await expectVisibleView(mobius.app);
    await shell.evaluate(() => (window as unknown as { mobius: { float: { showMain(): Promise<void> } } }).mobius.float.showMain());
    await expect.poll(front).toBe(true);

    const scale = await shell.evaluate(() => window.devicePixelRatio);
    const onScreen = async (x: number, y: number) => { const at = await windowAt(mobius.app); return { x: at.x + x * scale, y: at.y + y * scale }; };
    let went = '';
    const intoPage = async () => {
      const middle = await onScreen(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      // On the screen and on the page: with the window far to the left, only the page's right part is there, and Mobius's panel beside it.
      const at = { x: Math.min(980, Math.max(40, middle.x)), y: middle.y };
      expect(at.x).toBeLessThan((await onScreen(bounds.x + bounds.width, 0)).x - 10);
      press(at);
      went = `${Math.round(at.x)},${Math.round(at.y)} went to ${pressed.split('\n')[0]}`;
    };
    // One place in each part of the bar that is empty at the height of its middle, where people take hold of it.
    const places = await shell.evaluate(() => {
      const bar = document.querySelector('.one-bar')!.getBoundingClientRect(), y = Math.round(bar.top + bar.height / 2);
      const found = new Map<string, { x: number; y: number; wide: number }>();
      let part = '', from = 0;
      for (let x = 190; x < window.innerWidth; x++) {
        const el = document.elementFromPoint(x, y), now = el?.hasAttribute('data-tauri-drag-region') ? el.className : '';
        if (now === part) continue;
        if (part && x - from > (found.get(part)?.wide ?? 5)) found.set(part, { x: Math.round((from + x) / 2), y, wide: x - from });
        part = now; from = x;
      }
      return [...found].map(([name, p]) => ({ name, x: p.x, y: p.y }));
    });
    expect(places.length).toBeGreaterThan(1);
    console.log(`[front] the page is at ${JSON.stringify(bounds)}, the places: ${places.map((p) => `${p.name} ${p.x},${p.y}`).join('; ')}`);

    // Everything that went wrong, so one run says which places and which moments.
    const wrong: string[] = [];
    let way = 1;
    const drag = async (name: string, p: { x: number; y: number }) => {
      const before = await windowAt(mobius.app);
      press(await onScreen(p.x, p.y), 80 * way * scale);
      // Windows moves it while the button is down, so it is where it will be.
      const by = Math.round(((await windowAt(mobius.app)).x - before.x) / scale);
      if (Math.abs(by - 80 * way) >= 12) wrong.push(`${name}: moved ${by} of ${80 * way}`);
      way = -way;
    };
    const typing = async (name: string) => {
      const before = await typed();
      type('a ');
      await expect.poll(typed, { timeout: 3000 }).toBe(`${before}a `).catch(async () => {
        // Where the press on the page went, what the page saw of it, and who has the keyboard now.
        const page = await runInPage(mobius.app, tab, `[window.presses.slice(-3).join(' '), document.hasFocus(), document.activeElement.tagName, innerWidth, document.querySelector('textarea').value.length].join(' | ')`);
        const ours = await shell.evaluate(() => `${document.hasFocus()} ${document.activeElement?.tagName}.${document.activeElement?.className} "${document.activeElement?.getAttribute('aria-label') ?? ''}"`);
        const at = await windowAt(mobius.app);
        console.log(`[front] ${name}: window at ${at.x},${at.y}; the press at ${went}; the page: ${page}; Mobius: ${ours}`);
        wrong.push(`${name}: the page did not get what was typed`);
      });
    };
    for (const p of places) {
      await moveWindow(mobius.app, Math.round(500 - p.x * scale), TOP);
      await drag(`${p.name}, before typing`, p);
      await intoPage();
      await typing(`${p.name}, the page pressed`);
      await drag(`${p.name}, typing in the page`, p);
      await typing(`${p.name}, after a drag`);
      other.press();
      await expect.poll(front, { timeout: 15_000 }).toBe(false);
      await drag(`${p.name}, from another program`, p);
      await expect.poll(front).toBe(true);
      await typing(`${p.name}, back from another program`);
    }
    expect(wrong).toEqual([]);

    // Its pages know where they are now, and open their own menus and lists there. Both count from the window's unseen edge.
    const at = Math.round((await windowAt(mobius.app)).x / scale);
    await expect.poll(async () => Math.abs(await shell.evaluate(() => window.screenX) - at)).toBeLessThan(20);
    await expect.poll(async () => Math.abs(Number(await runInPage(mobius.app, tab, 'window.screenX')) - at)).toBeLessThan(20);
  } finally {
    other.close();
    await mobius.close();
    await fixture.close();
  }
});
