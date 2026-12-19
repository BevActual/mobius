// The window side of the install and update test (.github/workflows/install-upgrade.yml), run on a throwaway Windows
// runner against an installed Mobius started with a debugging port. Two jobs:
//
//   node scripts/install-upgrade.mjs make  --port 9555 --out tabs.json --shot before.png
//     opens a few work tabs (three apps from the launcher and a new tab), then writes what the window shows.
//   node scripts/install-upgrade.mjs check --port 9555 --expect tabs.json --shot after.png --label webview
//     reads what the window shows and fails unless the same tabs are open, in the same order, at the same side
//     (--order any: in any order).
//
// Only the debugging port on this computer is used: nothing here reaches the network.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(path.join(import.meta.dirname, '..', 'apps', 'desktop', 'package.json'));
const { chromium } = require('@playwright/test');

const [job, ...rest] = process.argv.slice(2);
const opts = {};
for (let i = 0; i < rest.length; i += 2) opts[rest[i].replace(/^--/, '')] = rest[i + 1];
const port = Number(opts.port ?? 9555);

/** The window's own page: the one with Mobius's bridge, once the debugging port answers (up to two minutes). */
async function mobiusPage() {
  const until = Date.now() + 120_000;
  let last = 'the debugging port did not answer';
  while (Date.now() < until) {
    try {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 10_000 });
      for (const context of browser.contexts()) {
        for (const page of context.pages()) {
          if (await page.evaluate(() => typeof window.mobius === 'object').catch(() => false)) return { browser, page };
        }
      }
      last = 'no page with Mobius in it yet';
      await browser.close().catch(() => {});
    } catch (e) {
      last = String(e).split('\n')[0];
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`No Mobius window on port ${port}: ${last}`);
}

/** What the window shows: its engine, the open work in order, the chosen tab and where the tabs are. */
async function shown(page) {
  const work = page.getByRole('tablist', { name: 'Open work' });
  await work.first().waitFor({ timeout: 60_000 });
  // The saved tabs come back a moment after the window: wait until the list stops changing.
  let names = [];
  for (let same = 0, i = 0; same < 4 && i < 40; i++) {
    const now = await work.first().getByRole('tab').allInnerTexts();
    same = JSON.stringify(now) === JSON.stringify(names) ? same + 1 : 0;
    names = now;
    await page.waitForTimeout(500);
  }
  const tabs = names.map((n) => n.trim().split('\n')[0]);
  const chosen = (await work.first().getByRole('tab', { selected: true }).allInnerTexts()).map((n) => n.trim().split('\n')[0]);
  const at = await page.evaluate(() => (document.querySelector('.work-side') ? 'left' : document.querySelector('.work-row') ? 'top' : 'none'));
  const ua = await page.evaluate(() => navigator.userAgent);
  const engine = ua.includes(' Edg/') ? 'webview2' : ua.includes(' Chrome/') ? 'chromium' : 'other';
  const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  return { engine, tabs, chosen, at, size };
}

async function go(page, words) {
  await page.keyboard.press('Control+k');
  const box = page.getByRole('combobox', { name: 'Find apps, pages and commands' });
  await box.fill(words);
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
}

const { browser, page } = await mobiusPage();
try {
  if (job === 'make') {
    const count = () => page.getByRole('tablist', { name: 'Open work' }).first().getByRole('tab').count();
    await page.getByRole('tablist', { name: 'Open work' }).first().waitFor({ timeout: 60_000 });
    const start = await count();
    for (const app of ['Notes', 'Tasks', 'Calendar']) await go(page, app);
    await page.keyboard.press('Control+t');
    await page.waitForTimeout(1500);
    const made = await count();
    if (made < start + 3) throw new Error(`Only ${made - start} tabs opened (started with ${start}); expected at least 3`);
    const now = await shown(page);
    if (opts.shot) await page.screenshot({ path: opts.shot });
    fs.writeFileSync(opts.out, JSON.stringify(now, null, 2));
    console.log(`made: ${JSON.stringify(now)}`);
  } else if (job === 'check') {
    const want = JSON.parse(fs.readFileSync(opts.expect, 'utf8'));
    const now = await shown(page);
    if (opts.shot) await page.screenshot({ path: opts.shot });
    console.log(`${opts.label ?? 'check'}: ${JSON.stringify(now)}`);
    const wrong = [];
    if (opts.engine && now.engine !== opts.engine) wrong.push(`engine is ${now.engine}, not ${opts.engine}`);
    // --order any: the same tabs in any order, for a version from before the order was kept (#1672: up to 0.1.36 the New
    // tab moved to the end on a restart).
    const same = opts.order === 'any' ? (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort()) : (a, b) => JSON.stringify(a) === JSON.stringify(b);
    if (!same(now.tabs, want.tabs)) wrong.push(`tabs are ${JSON.stringify(now.tabs)}, were ${JSON.stringify(want.tabs)}`);
    if (JSON.stringify(now.chosen) !== JSON.stringify(want.chosen)) wrong.push(`chosen tab is ${JSON.stringify(now.chosen)}, was ${JSON.stringify(want.chosen)}`);
    if (now.at !== want.at) wrong.push(`tabs are at ${now.at}, were at ${want.at}`);
    if (now.size.width < 600 || now.size.height < 400) wrong.push(`window is only ${now.size.width}x${now.size.height}`);
    if (wrong.length) throw new Error(`${opts.label ?? 'check'}: ${wrong.join('; ')}`);
    // --save: what this step saw is what the next steps expect (the older version may have reordered the tabs).
    if (opts.save === 'yes') fs.writeFileSync(opts.expect, JSON.stringify(now, null, 2));
  } else {
    throw new Error(`Unknown job ${job}: make or check`);
  }
} catch (e) {
  // What the window showed when it went wrong, beside the pictures of the steps that passed.
  if (opts.shot) await page.screenshot({ path: opts.shot.replace(/\.png$/, '-failed.png') }).catch(() => {});
  throw e;
} finally {
  await browser.close().catch(() => {});
}
