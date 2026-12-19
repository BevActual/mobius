import { expect, test, type Page } from '@playwright/test';
import { goTo, launch, mainWindowAgain, startFixture, type Fixture, type Launched } from './harness';

// Mobius's own window drawn by Chromium (docs/design/cef-window.md).
test.skip(process.env.MOBIUS_SHELL !== 'tauri' || process.env.MOBIUS_UI_ENGINE !== 'cef', 'Only when Chromium draws the window');

let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeEach(async () => { fixture = await startFixture(); });
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
});

test('the window comes back by itself when its page\'s process ends', async () => {
  mobius = await launch(fixture.origin + '/', { openMobius: true });
  await goTo(mobius.shell, 'Notes');
  const cdp = await mobius.shell.context().newCDPSession(mobius.shell);
  const ended = mobius.shell.waitForEvent('crash');
  void cdp.send('Page.crash').catch(() => undefined);
  await ended;
  let again: Page | undefined;
  await expect.poll(async () => { again = await mainWindowAgain(mobius!.app); return !!again; }, { timeout: 20_000 }).toBe(true);
  // It shows the app and reaches Rust: going to another app works.
  await goTo(again!, 'Tasks');
  await goTo(again!, 'Notes');
});
