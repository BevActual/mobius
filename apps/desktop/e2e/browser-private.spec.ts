import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { launch, type Launched } from './harness';

// Ctrl+Shift+N opens a private tab: it is marked as one, its cookies stay apart from the ordinary tabs and are gone once
// the last private tab closes, and nothing it visits goes to history or can be reopened.
let server: http.Server;
let origin = '';
let mobius: Launched | undefined;

test.beforeEach(async () => {
  server = http.createServer((req, res) => {
    const url = req.url ?? '/';
    const headers: http.OutgoingHttpHeaders = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };
    if (url.startsWith('/set')) headers['set-cookie'] = 'who=private; Path=/; Max-Age=3600';
    res.writeHead(200, headers);
    const cookie = (req.headers.cookie ?? '').includes('who=private') ? 'kept' : 'none';
    res.end(url.startsWith('/set') ? '<title>set</title>' : `<title>cookie ${cookie}</title>`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  mobius = await launch(`${origin}/show`, { tabsAt: 'top' });
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const shell = () => mobius!.shell;
const titles = () => shell().locator('.tab-title');
const address = () => shell().getByRole('textbox', { name: 'Address or question' });
const go = async (url: string) => {
  await address().fill(url);
  await address().press('Enter');
};
const state = () => shell().evaluate(() => window.mobius.browser.getState());

test('Ctrl+Shift+N opens a marked private tab whose cookies, history and closed tabs are its own', { tag: '@shell', annotation: { type: 'needs the shell', description: "Chromium's in-memory request context" } }, async () => {
  test.skip(process.platform !== 'win32', 'Chromium drives the Browser on Windows');
  test.fixme(process.env.MOBIUS_ENGINE === 'webview', 'the system web view has no private pages');
  await expect(titles()).toHaveText(['cookie none']);

  await address().click();
  await address().press('Control+Shift+N');
  await expect(titles()).toHaveCount(2);
  await expect(shell().locator('.tab[data-private]')).toHaveCount(1);
  await expect(shell().locator('.private-chip')).toBeVisible();

  await go(`${origin}/set`);
  await expect(titles().nth(1)).toHaveText('set');
  await go(`${origin}/show`);
  await expect(titles().nth(1)).toHaveText('cookie kept');
  // The star shows once the address is not being typed in: a private page cannot be bookmarked.
  await expect(shell().getByRole('button', { name: 'Bookmark this page' })).toBeDisabled();

  // The ordinary tab never sees the private tab's cookie.
  const plain = (await state()).tabs.find((t) => !t.private)!;
  await shell().evaluate((id) => window.mobius.browser.activate(id), plain.id);
  await expect(shell().locator('.private-chip')).toBeHidden();
  await shell().evaluate((id) => window.mobius.browser.reload(id), plain.id);
  await expect(titles().first()).toHaveText('cookie none');

  // Nothing the private tab visited is in history.
  const history = await shell().evaluate(() => window.mobius.history.get(''));
  expect(history.entries.filter((e) => e.url.includes('/set'))).toHaveLength(0);

  // Closed, it cannot be reopened, and the next private tab starts with no cookie.
  const priv = (await state()).tabs.find((t) => t.private)!;
  await shell().evaluate((id) => window.mobius.browser.close(id), priv.id);
  await expect(titles()).toHaveCount(1);
  expect(await shell().evaluate(() => window.mobius.browser.reopenClosed?.() ?? null)).toBeNull();
  const again = await shell().evaluate((url) => window.mobius.browser.openPrivate?.(url) ?? null, `${origin}/show`);
  expect(again).not.toBeNull();
  await expect(titles().nth(1)).toHaveText('cookie none');
  await expect(shell().locator('.tab[data-private]')).toHaveCount(1);
});
