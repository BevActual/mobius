import { expect, test } from '@playwright/test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { launch, removeTestData, runInPage, views, type Launched } from '../../harness';

/** Ads and trackers left out of pages (ad_block.rs in the host, resource_request_handler in the shell, AdsButton in Browser.tsx). */
let server: http.Server;
let origin: string;
let mobius: Launched | undefined;
/** A real picture. */
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
/** What was asked for, in order. */
const asked: string[] = [];
const PAGE = '<!doctype html><title>Story</title><h1 id="h">Story</h1><div class="ad-box" style="height:90px">Advert</div><div data-ad>Advert</div><script src="/ads/show.js"></script><script src="/app.js"></script><img src="/ads/one.png" alt=""><script>fetch("/ads/count").then(() => { window.counted = "yes"; }, () => { window.counted = "no"; });</script>';
const shell = () => mobius!.shell;

test.beforeEach(async () => {
  asked.length = 0;
  server = http.createServer((req, res) => {
    const url = req.url ?? '/';
    asked.push(url);
    if (url.endsWith('/easylist.txt')) { res.end('[Adblock Plus 2.0]\n! Title: Test\n/ads/show.js$script\n/ads/*$image\n##.ad-box\n127.0.0.1##div[data-ad]\n'); return; }
    if (url.endsWith('/easyprivacy.txt')) { res.end('[Adblock Plus 2.0]\n! Title: Test\n/ads/count$xmlhttprequest\n/story\n'); return; }
    if (url.endsWith('.js')) { res.setHeader('Content-Type', 'text/javascript'); res.end(url.includes('/ads/') ? 'window.ad = true;' : 'window.app = true;'); return; }
    if (url.endsWith('.png')) { res.setHeader('Content-Type', 'image/png'); res.end(PICTURE); return; }
    res.setHeader('Content-Type', 'text/html');
    res.end(url === '/story' ? PAGE : 'ok');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterEach(async () => {
  const data = mobius?.userData;
  await mobius?.close();
  mobius = undefined;
  await new Promise((done) => server.close(done));
  if (data) removeTestData(data);
});

const tab = async () => (await views(mobius!.app)).find((t) => t.url.endsWith('/story'))!;
const inPage = async (script: string) => { const t = await tab(); return t ? runInPage(mobius!.app, t.id, script).catch(() => undefined) : undefined; };
/** Which of the boxes adverts sit in still take up room, and whether the story does. */
const boxes = () => inPage('JSON.stringify([".ad-box", "[data-ad]", "h1"].map((s) => document.querySelector(s).offsetHeight > 0))');
/** What the page ended up with: its own script, the advert's, and whether the tracker answered. */
const loaded = () => inPage('JSON.stringify([!!window.app, !!window.ad, window.counted])');

test('ads and trackers are left out of a page only when asked for, and one press allows them on its site', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  mobius = await launch(`${origin}/start`, { env: { MOBIUS_TEST_AD_LISTS: `${origin}/lists/` } });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Browser');
  await shell().keyboard.press('Enter');
  const address = shell().getByRole('textbox', { name: 'Address or question' });
  const go = async () => { await address.fill(`${origin}/story`); await address.press('Enter'); };

  // Off, as it starts: everything loads, no list is fetched, and nothing is said about it.
  await go();
  await expect.poll(loaded, { timeout: 15_000 }).toBe('[true,true,"yes"]');
  expect(await boxes()).toBe('[true,true,true]');
  expect(asked.some((u) => u.startsWith('/lists/'))).toBe(false);
  await expect(shell().getByRole('button', { name: /ads and trackers on/ })).toHaveCount(0);

  // On: the lists come with the next page, and from then on the page loads without what they name. The page itself
  // opens although its own address is on a list.
  await shell().evaluate(() => window.mobius.browserSettings!.set({ blockAds: true }));
  await inPage('window.before = true');
  await shell().getByRole('button', { name: 'Reload', exact: true }).click();
  await expect.poll(async () => (await shell().evaluate(async (id) => window.mobius.browserSettings!.blocking!(id), (await tab()).id)).ready, { timeout: 15_000 }).toBe(true);
  // That page, not the one before it, may still be loading what it asked for before the lists were ready.
  await expect.poll(() => inPage('window.before ? "before" : document.readyState + window.counted'), { timeout: 15_000 }).toMatch(/^complete(yes|no)$/);
  asked.length = 0;
  await shell().getByRole('button', { name: 'Reload', exact: true }).click();
  await expect.poll(loaded, { timeout: 15_000 }).toBe('[true,false,"no"]');
  expect(asked.filter((u) => u.startsWith('/ads/'))).toEqual([]);
  // The boxes the adverts would have been in close too.
  await expect.poll(boxes, { timeout: 15_000 }).toBe('[false,false,true]');
  const shield = shell().getByRole('button', { name: 'Allow ads and trackers on 127.0.0.1' });
  await expect(shield).toHaveAttribute('title', /^3 ads and trackers blocked on this page/, { timeout: 10_000 });

  // One press, and the page is loaded again with them; the next press leaves them out again.
  await shield.click();
  await expect.poll(loaded, { timeout: 15_000 }).toBe('[true,true,"yes"]');
  expect(await boxes()).toBe('[true,true,true]');
  await shell().getByRole('button', { name: 'Block ads and trackers on 127.0.0.1' }).click();
  await expect.poll(loaded, { timeout: 15_000 }).toBe('[true,false,"no"]');
});
