// The window side of the install and update test (.github/workflows/install-upgrade.yml), run on a throwaway Windows
// runner against an installed Mobius started with a debugging port. Two jobs:
//
//   node scripts/install-upgrade.mjs make  --port 9555 --out tabs.json --shot before.png
//     writes a note and opens it, opens a few work tabs (three apps from the launcher and a new tab), then writes what
//     the window shows.
//   node scripts/install-upgrade.mjs check --port 9555 --expect tabs.json --shot after.png --label new
//     reads what the window shows and fails unless the same tabs are open, in the same order, at the same side
//     (--order any: in any order). A version that opens to the Desk has no row of tabs: there the note must be among
//     what is open, and open with its words.
//   node scripts/install-upgrade.mjs tooltip --port 9555 --shot tip.png
//     opens Settings and puts the real pointer on its search field until one of Chromium's own tooltips shows (the
//     window an update must still close: e2e/window/quit-tooltip.spec.ts); fails when none shows.
//
// Only the debugging port on this computer is used: nothing here reaches the network.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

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

/** The note the older version writes, which every later start must still have. */
const NOTE = { title: 'Kept through updates', words: 'These words were written before the update.' };

let setupLooked = false;

/** The Desk, and what leads back to it from an app: one of them shows in a version that has it. The way back is found by
 * its class: 0.1.55 names it "The Desk", later versions do not, and on the Desk itself it is there but hidden. */
const deskOf = (page) => ({ desk: page.getByRole('region', { name: 'The Desk' }), back: page.locator('.dk-back').filter({ visible: true }) });

/** The open work, once it is there. On the one-row bar its row has no box of its own (display: contents), so a tab in it
 * is what to wait for, not the row. Where no AI was ever chosen, as here, setup covers the window the first time 0.1.44
 * or later starts: it is put off as a person would, with "Set up later". */
async function workRow(page) {
  const work = page.getByRole('tablist', { name: 'Open work' }).first();
  const tab = work.getByRole('tab').first();
  await putSetupOff(page, tab);
  await tab.waitFor({ timeout: 60_000 });
  return work;
}

/** Waits for `there` or setup, and puts setup off if it shows. */
async function putSetupOff(page, there) {
  const later = page.getByRole('button', { name: 'Set up later' });
  await there.or(later).first().waitFor({ timeout: 60_000 });
  // Setup can come a moment after the window's own content.
  await page.waitForTimeout(setupLooked ? 0 : 3000);
  setupLooked = true;
  if (await later.isVisible()) {
    await later.click();
    console.log('setup showed, and was put off');
  }
}

/** Whether this version opens to the Desk, once its window is up. */
async function hasDesk(page) {
  const { desk, back } = deskOf(page), onDesk = desk.or(back).first();
  await putSetupOff(page, onDesk.or(page.getByRole('tablist', { name: 'Open work' }).first().getByRole('tab').first()).first());
  return (await onDesk.count()) > 0;
}

/** On the Desk: the note is among what is open, and opens with its words. Ends on the Desk again. */
async function noteOnDesk(page) {
  const { desk } = deskOf(page);
  if (!(await desk.isVisible())) await page.keyboard.press('Alt+Home');
  await desk.waitFor({ timeout: 20_000 });
  await desk.getByRole('radio', { name: 'Open', exact: true }).click({ timeout: 20_000 });
  const open = desk.getByRole('list', { name: 'Open in Desk' });
  await open.getByRole('button', { name: `${NOTE.title}, in Notes`, exact: true }).waitFor({ timeout: 20_000 });
  const things = await open.locator('.dk-name, .dk-line-open').allInnerTexts();
  if (opts.shot) await page.screenshot({ path: opts.shot });
  await open.getByRole('button', { name: `${NOTE.title}, in Notes`, exact: true }).click();
  await page.locator('.ProseMirror', { hasText: NOTE.words }).first().waitFor({ timeout: 20_000 });
  await page.keyboard.press('Alt+Home');
  await desk.waitFor({ timeout: 20_000 });
  return things.map((t) => t.trim().split('\n')[0]);
}

/** The names of the open tabs, the chosen one, and how they are drawn: a list of names, or one icon for each app (from
 * 0.1.44, on pages with the one-row bar), whose names are in the menu that Down opens on it. */
async function openWork(page) {
  const work = await workRow(page);
  const icons = page.locator('.work-tiles').getByRole('tablist', { name: 'Open work' }).getByRole('tab');
  const line = (all) => all.map((n) => n.trim().split('\n')[0]);
  if (!(await icons.count())) {
    return { drawn: 'names', tabs: line(await work.getByRole('tab').allInnerTexts()), chosen: line(await work.getByRole('tab', { selected: true }).allInnerTexts()) };
  }
  const tabs = [], chosen = [];
  for (let i = 0; i < (await icons.count()); i++) {
    await icons.nth(i).press('ArrowDown');
    const menu = page.getByRole('menu', { name: /: open now$/ });
    await menu.waitFor({ timeout: 10_000 });
    tabs.push(...line(await menu.getByRole('menuitemradio').allInnerTexts()));
    chosen.push(...line(await menu.getByRole('menuitemradio', { checked: true }).allInnerTexts()));
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden', timeout: 10_000 });
  }
  return { drawn: 'icons', tabs, chosen };
}

/** What the window shows: its engine, the open work in order, the chosen tab and where the tabs are. */
async function shown(page) {
  if (await hasDesk(page)) return { ...(await frame(page)), drawn: 'desk', things: await noteOnDesk(page) };
  // The saved tabs come back a moment after the window: wait until they stop changing.
  let open = await openWork(page);
  for (let same = 0, i = 0; same < 4 && i < 40; i++) {
    await page.waitForTimeout(500);
    const now = await openWork(page);
    same = JSON.stringify(now) === JSON.stringify(open) ? same + 1 : 0;
    open = now;
  }
  const at = await page.evaluate(() => (document.querySelector('.work-side') ? 'left' : document.querySelector('.work-row') ? 'top' : 'none'));
  return { ...(await frame(page)), ...open, at };
}

/** The window itself: its engine and its size. */
async function frame(page) {
  const ua = await page.evaluate(() => navigator.userAgent);
  const engine = ua.includes(' Edg/') ? 'webview2' : ua.includes(' Chrome/') ? 'chromium' : 'other';
  const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  return { engine, size };
}

/** Puts the real pointer on a point of the screen, in pixels, and says how many of Chromium's own tooltips then show
 * (windows of class Chrome_WidgetWin_1 owned by the Mobius window), waiting up to five seconds for one. */
function pointAt(x, y) {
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
 static int Tips(){int n=0;EnumWindows((h,l)=>{if(IsWindowVisible(h)&&Name(h)=="Chrome_WidgetWin_1"&&(Name(GetWindow(h,4))=="Mobius Window"||Name(GetWindow(h,4))=="Tauri Window"))n++;return true;},IntPtr.Zero);return n;}
 public static int At(int x,int y){SetProcessDpiAwarenessContext(new IntPtr(-4));for(int d=6;d>=0;d-=2){SetCursorPos(x+d,y);Thread.Sleep(60);}for(int i=0;i<50;i++){if(Tips()>0)return Tips();Thread.Sleep(100);}return 0;}
}
'@
[Pointer]::At(${Math.round(x)}, ${Math.round(y)})`;
  return Number(execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).trim());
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
    const count = async () => (await openWork(page)).tabs.length;
    // From 0.1.55 Mobius opens to the Desk, which has no row of tabs to count: there, the note is what must be open.
    const onDesk = await hasDesk(page);
    const start = onDesk ? 0 : await count();
    await page.evaluate(async ({ title, words }) => {
      const api = window.mobius.notes, ok = (r) => { if (!r || r.ok === false) throw new Error(`the note could not be written: ${r?.message}`); return r; };
      const made = ok(await api.createPage(ok(await api.createNotebook('Kept')).name, title));
      ok(await api.save(made.path, `${words}\n`, made.modified));
    }, NOTE);
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(NOTE.title);
    // By its own row: the one that asks Mobius holds the same words.
    await page.getByRole('option', { name: new RegExp(`^${NOTE.title}`) }).first().click({ timeout: 20_000 });
    await page.locator('.ProseMirror', { hasText: NOTE.words }).first().waitFor({ timeout: 20_000 });
    // Not Notes or another app of documents: from 0.1.46, one of those with nothing open in it is not open work, and its
    // tab goes when another is shown.
    for (const app of ['Files', 'Tasks', 'Calendar']) await go(page, app);
    if (!onDesk) {
      await page.keyboard.press('Control+t');
      await page.waitForTimeout(1500);
      const made = await count();
      if (made < start + 4) throw new Error(`Only ${made - start} tabs opened (started with ${start}); expected at least 4`);
    }
    const now = await shown(page);
    if (opts.shot) await page.screenshot({ path: opts.shot });
    fs.writeFileSync(opts.out, JSON.stringify(now, null, 2));
    console.log(`made: ${JSON.stringify(now)}`);
  } else if (job === 'tooltip') {
    await page.keyboard.press('Control+,');
    const field = page.getByRole('searchbox', { name: 'Search settings' });
    await field.waitFor({ timeout: 20_000 });
    const box = await field.boundingBox();
    const at = await page.evaluate(() => ({ x: window.screenX, y: window.screenY, scale: window.devicePixelRatio }));
    const tips = pointAt((at.x + box.x + box.width / 2) * at.scale, (at.y + box.y + box.height / 2) * at.scale);
    if (opts.shot) await page.screenshot({ path: opts.shot });
    console.log(`${opts.label ?? 'tooltip'}: ${tips} of Chromium's tooltips showing`);
    if (tips < 1) throw new Error(`${opts.label ?? 'tooltip'}: no tooltip of Chromium's showed with the pointer on Search settings`);
  } else if (job === 'check') {
    const want = JSON.parse(fs.readFileSync(opts.expect, 'utf8'));
    const now = await shown(page);
    if (opts.shot && now.drawn !== 'desk') await page.screenshot({ path: opts.shot });
    console.log(`${opts.label ?? 'check'}: ${JSON.stringify(now)}`);
    const wrong = [];
    if (opts.engine && now.engine !== opts.engine) wrong.push(`engine is ${now.engine}, not ${opts.engine}`);
    if (now.drawn !== 'desk') {
      // --order any: the same tabs in any order, for a version from before the order was kept (#1672: up to 0.1.36 the New
      // tab moved to the end on a restart).
      // The icons put an app's tabs together, so against a list of names only which tabs are open can be compared.
      const anyOrder = opts.order === 'any' || now.drawn !== (want.drawn ?? 'names');
      const same = anyOrder ? (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort()) : (a, b) => JSON.stringify(a) === JSON.stringify(b);
      if (!same(now.tabs, want.tabs)) wrong.push(`tabs are ${JSON.stringify(now.tabs)}, were ${JSON.stringify(want.tabs)}`);
      if (JSON.stringify(now.chosen) !== JSON.stringify(want.chosen)) wrong.push(`chosen tab is ${JSON.stringify(now.chosen)}, was ${JSON.stringify(want.chosen)}`);
      if (now.at !== want.at) wrong.push(`tabs are at ${now.at}, were at ${want.at}`);
    }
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
  console.log(`The window then showed: ${JSON.stringify((await page.evaluate(() => document.body.innerText).catch(() => '')).slice(0, 1500))}`);
  throw e;
} finally {
  await browser.close().catch(() => {});
}
