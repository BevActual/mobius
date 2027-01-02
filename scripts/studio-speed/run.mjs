#!/usr/bin/env node
// How quick 3D, Rooms, Paint and notebooks are to work in: whether they can be filmed in real time, and what to make
// quicker. Everything it opens is made up, by this script or from src/examples.
//
//   node scripts/studio-speed/run.mjs [options]
//     --exe <path>       the Mobius program (default target/release/mobius-shell, then target/debug)
//     --bridge           no window of Mobius's own: the development bridge and a browser (needs `npx vite preview`)
//     --page <url>       with --bridge, where the interface is served (default http://127.0.0.1:4173/)
//     --python <folder>  a folder with a python that has numpy and matplotlib, put first on the path
//     --release <label>  the release or commit, as the results name it
//     --only <ids>       these only, comma separated: 3d, rooms, paint, notebook
//     --patience <s>     how long to wait for a slow picture before going on (default 60)
//     --out <file>       where the results go (default studio-speed-<release or date>.json in the current folder)
//
// It never touches the person's own Mobius: the test copy has a new data folder (MOBIUS_TEST=1), thrown away after.
// The window has to be in sight and in front of others, because a hidden one is drawn less often. The mouse and the
// keys it uses are the page's own, so the computer's are left alone. It takes three to six minutes.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cameraFile, houseFile, notebookFile, pictureFile } from './work.mjs';
import { frames, sheet } from './numbers.mjs';

const root = path.resolve(import.meta.dirname, '..', '..');
const desktop = path.join(root, 'apps', 'desktop');
const { chromium } = createRequire(path.join(desktop, 'package.json'))('@playwright/test');
/** The usual keys (packages/shared/src/keys.ts), all of them or none count, without those that work from anywhere: the person's Ctrl+Space stays with their own Mobius. */
const KEYS = { launcher: 'mod+k', address: 'mod+l', newTab: 'mod+t', closeTab: 'mod+w', settings: 'mod+,', find: 'mod+f', splitView: 'mod+shift+\\', littleMobius: '', quickEntry: '', holdToTalk: 'mod+shift+space', launcherAnywhere: '', talkAnywhere: '', liveAnywhere: '' };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function options(argv) {
  const o = { patience: 60, page: 'http://127.0.0.1:4173/' };
  const known = new Set(['exe', 'page', 'python', 'release', 'only', 'patience', 'out']);
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (key === 'bridge') o.bridge = true;
    else if (known.has(key) && i + 1 < argv.length) o[key] = argv[++i];
    else throw new Error(`what is ${argv[i]}?`);
  }
  o.patience = Math.max(5, Number(o.patience) || 60) * 1000;
  return o;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
  });
}

/** A test copy with its window, driven over the window's debugging port. */
async function startShell(o, data, env) {
  const name = process.platform === 'win32' ? 'mobius-shell.exe' : 'mobius-shell';
  const release = path.join(root, 'target', 'release', name);
  const exe = path.resolve(o.exe ?? (fs.existsSync(release) ? release : path.join(root, 'target', 'debug', name)));
  const port = await freePort();
  const child = spawn(exe, [], { env: { ...env, MOBIUS_TEST: '1', MOBIUS_USER_DATA: data, MOBIUS_REMOTE_DEBUGGING_PORT: String(port) }, stdio: 'ignore' });
  const ended = new Promise((_, reject) => child.once('error', reject));
  const page = await Promise.race([ended, (async () => {
    for (const until = Date.now() + 60_000; Date.now() < until; await sleep(200)) {
      // Playwright sees the window's page only if it is there when it connects.
      const open = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
      if (!open.some((p) => p.url.includes('tauri.localhost'))) continue;
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
      const found = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('tauri.localhost'));
      if (found) return found;
      await browser.close();
    }
    throw new Error(`${exe} did not open a window in a minute`);
  })()]);
  const stop = async () => {
    await page.evaluate(() => window.mobius.window.close()).catch(() => undefined);
    for (const until = Date.now() + 8000; Date.now() < until && child.exitCode === null;) await sleep(200);
    // Only the copy this script started.
    if (child.exitCode === null) child.kill();
  };
  return { page, stop };
}

async function startBridge(o, data, env) {
  const { startDevBridge, shellStandIn } = await import(pathToFileURL(path.join(desktop, 'e2e', 'dev-bridge.ts')).href);
  const bridge = await startDevBridge(data, env);
  const own = '/opt/pw-browsers/chromium';
  const browser = await chromium.launchPersistentContext(path.join(data, 'webview'), { ...(fs.existsSync(own) ? { executablePath: own } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'], viewport: { width: 1440, height: 900 }, bypassCSP: true });
  await browser.addInitScript(shellStandIn, { url: bridge.url, token: bridge.token });
  const page = browser.pages()[0] ?? await browser.newPage();
  await page.goto(o.page);
  return { page, stop: async () => { await browser.close(); await bridge.stop(); } };
}

/** In the page: when each frame came, when a picture was drawn into a canvas on the graphics card, and what held it up. */
function watch() {
  const w = { frames: [], drawn: [], long: [] };
  window.__speed = w;
  const tick = (t) => { w.frames.push(t); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  new PerformanceObserver((list) => { for (const e of list.getEntries()) w.long.push([e.startTime, e.duration]); }).observe({ entryTypes: ['longtask'] });
  // Drawn into the canvas itself, not into a texture kept for later.
  for (const P of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    const bind = P.bindFramebuffer;
    P.bindFramebuffer = function (target, buffer) { if (target !== this.READ_FRAMEBUFFER || target === undefined) this.__away = buffer !== null; return bind.call(this, target, buffer); };
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'blitFramebuffer']) {
      const real = P[name];
      if (real) P[name] = function (...given) { if (!this.__away && this.canvas.isConnected && w.at !== w.frames.length) { w.at = w.frames.length; w.drawn.push(performance.now()); } return real.apply(this, given); };
    }
  }
}

async function main() {
  const o = options(process.argv.slice(2));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-studio-speed-'));
  const put = (where, what) => { const file = path.join(data, 'workspace', ...where); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, what); };
  fs.writeFileSync(path.join(data, 'preferences.json'), JSON.stringify({ setupDone: true, approvalMode: 'manual', morningBrief: false, checkInApps: false, keybindings: KEYS }));
  put(['scene', 'Scenes', 'Camera.json'], cameraFile(desktop));
  put(['rooms', 'Homes', 'House.json'], houseFile(desktop));
  put(['canvas', 'Bay.ora'], pictureFile(2400, 1600));
  put(['notebooks', 'Sunflower', 'Sunflower.ipynb'], notebookFile());
  const env = { ...process.env, ...(o.python ? { PATH: path.resolve(o.python) + path.delimiter + (process.env.PATH ?? process.env.Path) } : {}) };
  const { page, stop } = await (o.bridge ? startBridge : startShell)(o, data, env);
  const results = [], missing = [];
  let machine = {};
  try {
    page.setDefaultTimeout(15_000);
    await page.waitForSelector('html[data-keys-ready]', { state: 'attached', timeout: 60_000 });
    await sleep(2500);
    await page.evaluate(watch);
    machine = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2'), more = gl?.getExtension('WEBGL_debug_renderer_info');
      return { card: gl ? gl.getParameter(more ? more.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'none', window: `${innerWidth} × ${innerHeight}`, pixels: devicePixelRatio, inSight: document.visibilityState };
    });
    console.log(machine);
    const now = () => page.evaluate(() => performance.now());
    const say = (app, what, value) => { results.push({ app, what, ...value }); console.log(sheet([{ app, what, ...value }])); };
    /** Works while `work` runs, and says how the frames and the pictures came meanwhile. */
    const during = async (app, what, work) => {
      const from = await now();
      await work();
      const to = await now();
      say(app, what, frames(await page.evaluate(([a, b]) => {
        const w = window.__speed, within = (l) => l.filter((t) => t >= a && t <= b);
        return { frames: within(w.frames), drawn: within(w.drawn), long: w.long.filter(([t]) => t >= a && t <= b).map(([, d]) => d) };
      }, [from, to]), to - from));
    };
    /** From `act` until `there` holds, or how long it was waited for. */
    const until = async (app, what, act, there, patience = o.patience) => {
      const from = await now();
      await act();
      const done = await there(patience).then(() => true, () => false);
      say(app, what, done ? { ms: Math.round(await now() - from) } : { over: patience });
      return done;
    };
    const go = async (app) => {
      await page.keyboard.press('Control+k');
      await page.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
      await sleep(400);
      await page.keyboard.press('Enter');
    };
    const drag = async (box, seconds) => {
      const x = box.x + box.width / 2, y = box.y + box.height / 2, start = Date.now();
      for (let t = 0; t < seconds; t = (Date.now() - start) / 1000) { await page.mouse.move(x + Math.sin(t * 1.6) * box.width * 0.25, y + Math.sin(t * 2.3) * box.height * 0.12); await sleep(6); }
    };
    const turn = async (box, button) => { await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down({ button }); await drag(box, 3); await page.mouse.up({ button }); };
    // The bar is there from a twentieth on, and goes once the picture is finished.
    const refined = (part) => (patience) => page.waitForFunction((part) => {
      const bar = document.querySelector('.scene-refining');
      if (bar) { window.__begun = true; return Number(bar.getAttribute('aria-valuenow')) >= part; }
      return window.__begun === true;
    }, part, { timeout: patience });
    /** The Rendered look from standing still to a clean picture. */
    const refining = async (app) => {
      await page.evaluate(() => { window.__begun = false; });
      if (await until(app, 'Rendered: from standing still to clean enough to film (15%)', () => sleep(0), refined(15))) await until(app, 'Rendered: from there to finished', () => sleep(0), refined(100));
    };

    const jobs = {
      '3d': async () => {
        await until('3D', 'Open a camera of 80 parts', () => go('3D'), (t) => page.locator('.scene-stage').first().waitFor({ timeout: t }));
        await sleep(3000);
        const box = await page.locator('.scene-stage').first().boundingBox();
        // From where its camera stands, near enough for it to fill the view.
        await page.locator('.scene-stage').first().focus();
        await page.keyboard.press('0');
        await sleep(800);
        await during('3D', 'Turn it, in the Lit look', () => turn(box, 'left'));
        const look = page.getByRole('radiogroup', { name: 'Work on' }).getByRole('radio', { name: 'Look', exact: true });
        await look.click();
        const rendered = page.getByRole('button', { name: 'Rendered', exact: true });
        if (!(await rendered.first().isVisible().catch(() => false))) { missing.push('3D: the Rendered look'); return; }
        const there = await until('3D', 'Rendered: to the first picture', () => rendered.first().click(), (t) => page.waitForSelector('.scene-stage[data-rendered="true"]', { timeout: t }));
        if (!there) return;
        await during('3D', 'Turn it, in the Rendered look', () => turn(box, 'left'));
        await refining('3D');
      },
      rooms: async () => {
        await go('Rooms');
        const three = page.getByRole('radio', { name: '3D', exact: true }), house = page.getByRole('button', { name: 'House', exact: true }).first();
        // Rooms opens on the home worked on last; before 0.1.57 it opened on a page to choose one.
        await three.or(house).first().waitFor();
        if (!(await three.isVisible())) await house.click();
        await three.waitFor();
        await sleep(1500);
        await until('Rooms', 'From the plan to 3D', () => three.click(), (t) => page.locator('.rooms-3d').first().waitFor({ timeout: t }));
        await sleep(3000);
        const box = await page.locator('.rooms-3d').first().boundingBox();
        const hour = page.getByRole('slider', { name: 'Time of day' }), rendered = page.getByRole('button', { name: 'Rendered', exact: true });
        const newer = await hour.isVisible().catch(() => false);
        const day = async () => { await hour.focus(); await page.keyboard.press('Home'); for (const start = Date.now(); Date.now() - start < 3000; await sleep(40)) await page.keyboard.press('ArrowRight'); };
        if (!newer) { await during('Rooms', 'Turn the home', () => turn(box, 'left')); missing.push('Rooms: time of day and the Rendered look'); return; }
        const isRendered = async () => (await rendered.getAttribute('aria-pressed')) === 'true';
        if (await isRendered()) await rendered.click();
        await sleep(1500);
        await during('Rooms', 'Turn the home, in the Lit look', () => turn(box, 'left'));
        await during('Rooms', 'Morning to evening, in the Lit look', day);
        await until('Rooms', 'Rendered: to the first picture', () => rendered.click(), (t) => page.waitForSelector('.rooms-canvas[data-behind]', { timeout: t }));
        await during('Rooms', 'Turn the home, in the Rendered look', () => turn(box, 'left'));
        await during('Rooms', 'Morning to evening, in the Rendered look', day);
        await refining('Rooms');
      },
      paint: async () => {
        await go('Paint');
        // Canvas until 0.1.46.
        const row = page.getByRole('button', { name: /^Bay/ }).first();
        if (!(await row.waitFor({ timeout: 6000 }).then(() => true, () => false))) { await page.keyboard.press('Escape'); await go('Canvas'); }
        const screen = page.getByRole('img', { name: 'Bay, 2400 × 1600' });
        await until('Paint', 'Open a picture of 2400 × 1600', () => row.click(), (t) => screen.waitFor({ timeout: t }));
        await sleep(2500);
        const box = await screen.boundingBox();
        const stroke = async () => { await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await drag(box, 3); await page.mouse.up(); };
        const brush = page.getByRole('button', { name: /^Brush: / });
        for (const kind of ['Round', 'Oil', 'Watercolor', 'Charcoal']) {
          await brush.click();
          const choice = page.getByRole('radio', { name: kind });
          const has = await choice.first().waitFor({ timeout: 3000 }).then(() => true, () => false);
          if (has) await choice.first().click();
          await page.keyboard.press('Escape');
          if (!has) { missing.push(`Paint: ${kind}`); continue; }
          await during('Paint', `Paint for three seconds: ${kind}, on 2400 × 1600`, stroke);
          await sleep(800);
          await page.keyboard.press('Control+z');
          await sleep(800);
        }
        await page.getByRole('radiogroup', { name: 'Edit' }).getByRole('radio', { name: 'Adjust' }).click();
        await page.getByRole('button', { name: 'Filters' }).click();
        const item = page.getByRole('menuitem', { name: 'Turn into a painting…' });
        if (!(await item.waitFor({ timeout: 3000 }).then(() => true, () => false))) { await page.keyboard.press('Escape'); missing.push('Paint: Turn into a painting'); return; }
        await item.click();
        const bar = page.getByRole('toolbar', { name: 'Turn into a painting' });
        await during('Paint', 'Turn into a painting, stroke by stroke', () => until('Paint', 'Turn into a painting: start to finish', () => bar.getByRole('button', { name: 'Paint', exact: true }).click(), (t) => bar.waitFor({ state: 'detached', timeout: t }), 4 * o.patience));
      },
      notebook: async () => {
        await go('Notebook');
        await page.getByRole('button', { name: 'Sunflower', exact: true }).first().click();
        const view = page.getByRole('region', { name: 'Notebook: Sunflower' }), out = view.getByLabel('Output of cell 3', { exact: true });
        await view.waitFor();
        const picture = () => out.locator('img, svg').first().evaluate((e) => (e.getAttribute('src') ?? e.outerHTML)).catch(() => '');
        const drawn = (was) => async (patience) => { for (const end = Date.now() + patience; Date.now() < end; await sleep(15)) { const is = await picture(); if (is && is !== was) return; if (await view.locator('.nb-missing').count()) break; } throw new Error('no picture'); };
        if (!(await until('Notebook', 'Run all, Python starting with it', () => page.getByRole('button', { name: /^Run all/ }).first().click(), drawn('')))) { missing.push(`Notebook: no chart (it said: ${(await view.locator('.nb-missing p, .nb-note').first().innerText({ timeout: 500 }).catch(() => '') || await out.innerText({ timeout: 500 }).catch(() => '')).trim().slice(-160) || 'nothing'})`); return; }
        const slider = view.getByRole('slider', { name: 'Degrees between seeds' });
        if (!(await slider.isVisible().catch(() => false))) { missing.push('Notebook: numbers as sliders'); return; }
        await slider.focus();
        for (let i = 1; i <= 3; i++) { const was = await picture(); await until('Notebook', `One step of the slider to the new chart, ${i} of 3`, () => page.keyboard.press('ArrowRight'), drawn(was)); await sleep(700); }
        let charts = 0, was = await picture(), on = true;
        const count = (async () => { while (on) { const is = await picture(); if (is && is !== was) { was = is; charts++; } await sleep(10); } })();
        const from = Date.now();
        await during('Notebook', 'Drag the slider for three seconds', async () => { while (Date.now() - from < 3000) { await page.keyboard.press('ArrowRight'); await sleep(40); } });
        on = false; await count;
        say('Notebook', 'New charts while it is dragged', { each: +(charts / 3).toFixed(1) });
      },
    };
    const wanted = o.only ? o.only.split(',') : Object.keys(jobs);
    for (const id of wanted) {
      if (!jobs[id]) throw new Error(`there is no ${id}: ${Object.keys(jobs).join(', ')}`);
      try { await jobs[id](); } catch (e) { missing.push(`${id}: stopped (${String(e).split('\n')[0].slice(0, 200)})`); await page.keyboard.press('Escape').catch(() => undefined); }
    }
  } finally {
    await stop();
    try { fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { console.log(`Left behind: ${data}`); }
  }
  const label = o.release ?? new Date().toISOString().slice(0, 10);
  const file = path.resolve(o.out ?? `studio-speed-${label}.json`);
  fs.writeFileSync(file, JSON.stringify({ release: label, computer: { processor: os.cpus()[0]?.model, memory: Math.round(os.totalmem() / 2 ** 30), system: `${os.type()} ${os.release()}` }, ...machine, results, missing }, null, 2) + '\n');
  console.log(`\n${sheet(results)}${missing.length ? `\n\nNot measured:\n${missing.map((m) => `- ${m}`).join('\n')}` : ''}\n\nKept in ${file}`);
}
await main();
