import { expect, test } from '@playwright/test';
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
  await new Promise((r) => setTimeout(r, 15_000));
  await mobius.shell.evaluate(() => window.dispatchEvent(new Event('focus')));
  await new Promise((r) => setTimeout(r, 1000));
  log('extensions after', await mobius.shell.getByRole('group', { name: 'Extensions' }).getByRole('button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label'))).catch(String));
  log('buttons after', await runInPage(mobius.app, view.id, `[...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean).slice(0, 30)`).catch(String));
  expect(true).toBe(true);
});
