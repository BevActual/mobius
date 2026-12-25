import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { launch, runInPage, type Launched } from '../../harness';

// A page out of sight for a while gives its memory back and its tab stays as it was. Opened again, it loads where it was
// scrolled to, with Back and Forward leading where they did. A page with something typed in it never rests.
let server: http.Server;
let origin = '';
let loads: string[] = [];
let mobius: Launched | undefined;

test.beforeEach(async () => {
  loads = [];
  server = http.createServer((req, res) => {
    const url = req.url ?? '/';
    if (!url.startsWith('/page')) {
      res.writeHead(404).end();
      return;
    }
    loads.push(url);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    const asks = url === '/page/asks' ? '<script>window.onbeforeunload = () => "Not saved";</script>' : '';
    res.end(`<title>${url.slice(6)}</title>${asks}<input autofocus><p style="height: 4000px">Long</p>`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  // Pages at localhost itself never rest; a name under it is a site like any other, and still this computer.
  origin = `http://rest.localhost:${(server.address() as AddressInfo).port}/page`;
  mobius = await launch(`${origin}/one`, { tabsAt: 'top', env: {
    MOBIUS_REST_TABS_MS: '3000',
    // Without the harness's stand-in for the camera prompt: with it every page counts as allowed the camera, and such pages never rest.
    MOBIUS_CEF_SWITCHES: 'safebrowsing-disable-download-protection',
  } });
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const shell = () => mobius!.shell;
const state = () => shell().evaluate(() => window.mobius.browser.getState());
const tab = async (id: string) => (await state()).tabs.find((t) => t.id === id)!;
const open = async (path: string) => {
  const id = await shell().evaluate((url) => window.mobius.browser.open(url), `${origin}/${path}`);
  await expect.poll(async () => (await state()).tabs.find((t) => t.active)?.title).toBe(path);
  return id ?? (await state()).tabs.find((t) => t.active)!.id;
};

test('an idle page rests, and comes back where it was with Back and Forward', { tag: '@shell', annotation: { type: 'needs the shell', description: 'Chromium pages that are closed and made again' } }, async () => {
  test.skip(process.platform !== 'win32', 'Chromium drives the Browser on Windows');
  await expect.poll(async () => (await state()).tabs[0]?.title).toBe('one');
  const first = (await state()).tabs[0]!.id;
  await shell().evaluate(([id, url]) => window.mobius.browser.navigate(id!, url!), [first, `${origin}/two`]);
  await expect.poll(async () => (await tab(first)).title).toBe('two');
  await runInPage(mobius!.app, first, 'scrollTo(0, 1500)');

  const asks = await open('asks');
  await open('three');
  await expect.poll(async () => (await tab(first)).resting ?? false, { timeout: 30_000 }).toBe(true);
  expect(await tab(first)).toMatchObject({ title: 'two', url: `${origin}/two`, canGoBack: true });
  await expect(shell().locator('.tab[data-resting]')).toHaveCount(1);
  expect((await tab(asks)).resting ?? false, 'a page that asks before it is left stays').toBe(false);

  loads = [];
  await shell().evaluate((id) => window.mobius.browser.activate(id), first);
  await expect.poll(async () => (await tab(first)).resting ?? false).toBe(false);
  await expect.poll(() => loads).toEqual(['/page/two']);
  await expect.poll(() => runInPage(mobius!.app, first, 'scrollY')).toBe(1500);

  await shell().evaluate((id) => window.mobius.browser.back(id), first);
  await expect.poll(async () => (await tab(first)).title).toBe('one');
  expect(await tab(first)).toMatchObject({ canGoBack: false, canGoForward: true });
  await shell().evaluate((id) => window.mobius.browser.forward(id), first);
  await expect.poll(async () => (await tab(first)).title).toBe('two');
});
