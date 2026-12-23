import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { launch, otherWindows, startFixture, toggleLauncherWindow, windowsOnScreen } from './harness';

// Which of Mobius's windows is in front, with the real keyboard: a page that is driven always believes it has the focus,
// so only keys pressed on the computer itself show where they go. It brings windows forward and types, so it runs on
// CI's machines, and elsewhere only when asked (MOBIUS_E2E_POINTER=1).
test.skip(process.env.MOBIUS_SHELL !== 'tauri' || process.platform !== 'win32' || !(process.env.CI || process.env.MOBIUS_E2E_POINTER), 'Types on the real keyboard');

/** Presses keys as a person does: they go to whatever has the keyboard. */
function type(keys: string): void {
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${keys}')`]);
}

test('the launcher\'s own window stays while you type in it, goes when you leave it, and the page you left has the keyboard again', async () => {
  const fixture = await startFixture();
  const mobius = await launch(fixture.origin + '/', { env: { MOBIUS_HIDE_WINDOW: '0' } });
  const toMain = () => mobius.shell.evaluate(() => (window as unknown as { mobius: { mini: { showMain(): Promise<void> } } }).mobius.mini.showMain());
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

    await toggleLauncherWindow(mobius.app);
    await expect.poll(async () => (await windowsOnScreen(mobius.app)).launcher).toEqual({ visible: true, front: true });
    await expect.poll(async () => (await otherWindows(mobius.app)).length).toBe(1);
    const box = (await otherWindows(mobius.app))[0]!.getByRole('combobox', { name: 'Find apps, pages and commands' });
    await expect(box).toBeVisible();
    // The launcher fills its window, no taller: what is at its end can be reached.
    expect(await box.evaluate((field) => Math.round(field.closest('.launcher')!.getBoundingClientRect().bottom) - window.innerHeight)).toBe(0);
    type('notes');
    await expect(box).toHaveValue('notes');
    const now = await windowsOnScreen(mobius.app);
    expect(now.launcher).toEqual({ visible: true, front: true });
    expect(now.main!.front).toBe(false);

    await toMain();
    await expect.poll(async () => (await windowsOnScreen(mobius.app)).launcher!.visible).toBe(false);
    await expect.poll(async () => (await windowsOnScreen(mobius.app)).main!.front).toBe(true);
    type(' size');
    await expect(field).toHaveValue('font size');
  } finally {
    await mobius.close();
    await fixture.close();
  }
});
