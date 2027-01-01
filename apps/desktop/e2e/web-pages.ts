import http from 'node:http';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import { chromium, type Page } from '@playwright/test';

/**
 * Real pages for the Browser in a local run (`npm run e2e:local`), which has no window to hold them: the dev bridge asks
 * here for each tab (crates/mobius-host/src/dev_pages.rs), and each tab is a page in a Chromium of its own. Give `env` to
 * `launch`. Scripts run in the page's own world here, not in a world apart as they do in the app.
 */
export interface WebPages { env: Record<string, string>; /** The page at this address, once a tab shows it. */ page(url: RegExp): Promise<Page>; close(): Promise<void> }

interface Ask { do: string; tab?: string; url?: string; script?: string }

export async function startWebPages(size = { width: 960, height: 800 }): Promise<WebPages> {
  const chrome = process.env.MOBIUS_E2E_CHROMIUM ?? (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'], ...(chrome ? { executablePath: chrome } : {}) });
  const context = await browser.newContext({ viewport: size });
  const tabs = new Map<string, { page: Page; loading: boolean }>();
  const answer = async (ask: Ask): Promise<unknown> => {
    if (ask.do === 'state') return Promise.all([...tabs].map(async ([tab, t]) => ({ tab, url: t.page.url(), title: await t.page.title().catch(() => ''), loading: t.loading })));
    const tab = ask.tab ?? '';
    let t = tabs.get(tab);
    if (ask.do === 'go' && !t) {
      t = { page: await context.newPage(), loading: false };
      tabs.set(tab, t);
      const mine = t;
      t.page.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === mine.page.mainFrame()) mine.loading = true; });
      t.page.on('load', () => { mine.loading = false; });
      t.page.on('requestfailed', (r) => { if (r.isNavigationRequest()) mine.loading = false; });
    }
    if (!t) throw new Error('no page');
    switch (ask.do) {
      case 'go': if (ask.url) { t.loading = true; void t.page.goto(ask.url).catch(() => undefined).finally(() => { t!.loading = false; }); } return null;
      case 'back': await t.page.goBack(); return null;
      case 'forward': await t.page.goForward(); return null;
      case 'reload': await t.page.reload(); return null;
      case 'close': tabs.delete(tab); await t.page.close(); return null;
      case 'eval': return (await t.page.evaluate(ask.script!)) ?? null;
      case 'capture': return (await t.page.screenshot()).toString('base64');
      default: throw new Error(`no ${ask.do}`);
    }
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => { body += c.toString(); });
    req.on('end', () => {
      answer(JSON.parse(body) as Ask).then((ok) => ({ ok }), (e: unknown) => ({ error: String(e) })).then((said) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(said));
      }, () => res.end());
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    env: { MOBIUS_TEST_PAGES: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` },
    page: async (url) => {
      for (let i = 0; i < 200; i++) {
        const found = [...tabs.values()].find((t) => url.test(t.page.url()));
        if (found) return found.page;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`no tab shows ${url}`);
    },
    close: async () => { server.closeAllConnections(); server.close(); await browser.close(); },
  };
}
