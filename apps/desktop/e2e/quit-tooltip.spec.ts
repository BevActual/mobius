import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { launch, startFixture } from './harness';

// Chromium's own tooltip is a window that the Mobius window owns. Quitting while one showed left Mobius running unseen,
// its main thread and Chromium's waiting for each other. Only a real pointer brings that tooltip up, so this runs on
// CI's machines, and elsewhere only when asked (MOBIUS_E2E_POINTER=1): it moves the mouse of whoever is at the computer.
test.skip(process.env.MOBIUS_SHELL !== 'tauri' || process.platform !== 'win32' || !(process.env.CI || process.env.MOBIUS_E2E_POINTER), 'Moves the real pointer');

/** Puts the pointer on a point of the screen, in pixels, and says how many tooltips of Chromium's then show. */
function pointAt(x: number, y: number): number {
  const script = `
Add-Type -TypeDefinition @'
using System;using System.Text;using System.Threading;using System.Runtime.InteropServices;
public static class Pointer{
 delegate bool Each(IntPtr h,IntPtr l);
 [DllImport("user32.dll")]static extern bool SetProcessDpiAwarenessContext(IntPtr c);
 [DllImport("user32.dll")]static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")]static extern bool EnumWindows(Each e,IntPtr l);
 [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")]static extern IntPtr GetWindow(IntPtr h,uint c);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetClassName(IntPtr h,StringBuilder s,int n);
 static string Name(IntPtr h){var s=new StringBuilder(80);GetClassName(h,s,80);return s.ToString();}
 static int Tips(){int n=0;EnumWindows((h,l)=>{if(IsWindowVisible(h)&&Name(h)=="Chrome_WidgetWin_1"&&Name(GetWindow(h,4))=="Tauri Window")n++;return true;},IntPtr.Zero);return n;}
 public static int At(int x,int y){SetProcessDpiAwarenessContext(new IntPtr(-4));for(int d=6;d>=0;d-=2){SetCursorPos(x+d,y);Thread.Sleep(60);}for(int i=0;i<50;i++){if(Tips()>0)return Tips();Thread.Sleep(100);}return 0;}
}
'@
[Pointer]::At(${Math.round(x)}, ${Math.round(y)})`;
  return Number(execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).trim());
}

test('Mobius ends when it quits with one of Chromium\'s own tooltips showing', async () => {
  const fixture = await startFixture();
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_UI_ENGINE: 'cef', MOBIUS_HIDE_WINDOW: '0' } });
  let ended = false;
  try {
    // A text field keeps the system's tooltip (ui/Tooltip.tsx draws the others).
    await mobius.shell.keyboard.press('Control+,');
    const field = mobius.shell.getByRole('searchbox', { name: 'Search settings' });
    await expect(field).toHaveAttribute('title', /.+/);
    const box = (await field.boundingBox())!;
    const at = await mobius.shell.evaluate(() => ({ x: window.screenX, y: window.screenY, scale: window.devicePixelRatio }));
    expect(pointAt((at.x + box.x + box.width / 2) * at.scale, (at.y + box.y + box.height / 2) * at.scale)).toBeGreaterThan(0);
  } finally {
    // False when it had to be killed.
    ended = await mobius.close();
    await fixture.close();
  }
  expect(ended).toBe(true);
});
