import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { launch, runInPage, type Launched } from '../../harness';

// A link in a note to words on a page that is already open in a tab: that tab comes forward at those words, and the page
// is not loaded again.
let server: http.Server;
let loads = 0;
let mobius: Launched | undefined;

test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  server?.closeAllConnections();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
});

test('a link to words on an open page shows them in its tab', { tag: '@shell', annotation: { type: 'needs the shell', description: 'Chromium moves the page to the words' } }, async () => {
  test.skip(process.platform !== 'win32', 'Chromium drives the Browser on Windows');
  server = http.createServer((req, res) => {
    if (req.url !== '/lamp') { res.writeHead(404).end(); return; }
    loads += 1;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end('<title>Lamp</title><p style="height: 4000px">Long</p><p>The shop recommends LED bulb E27 globe opal white.</p><p style="height: 4000px">Long</p>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const page = `http://127.0.0.1:${(server.address() as AddressInfo).port}/lamp`;
  mobius = await launch(page);
  const tabs = () => mobius!.shell.evaluate(() => window.mobius.browser.getState().then((s) => s.tabs));
  await expect.poll(async () => (await tabs())[0]?.title).toBe('Lamp');
  const [lamp] = await tabs();
  // What a pressed link in a note says to the window (web-link.ts).
  await mobius.shell.evaluate((url) => window.dispatchEvent(new CustomEvent('mobius:web-link', { detail: { url, background: false } })), `${page}#:~:text=E27%20globe%20opal%20white`);
  await expect.poll(() => runInPage(mobius!.app, lamp!.id, 'scrollY > 1000')).toBe(true);
  // With Ctrl (`background`) the page goes there too, and the app in front stays.
  await runInPage(mobius.app, lamp!.id, 'scrollTo(0, 0)');
  await mobius.shell.evaluate((url) => window.dispatchEvent(new CustomEvent('mobius:web-link', { detail: { url, background: true } })), `${page}#:~:text=E27%20globe%20opal%20white`);
  await expect.poll(() => runInPage(mobius!.app, lamp!.id, 'scrollY > 1000')).toBe(true);
  expect((await tabs()).length).toBe(1);
  expect(loads).toBe(1);
});
