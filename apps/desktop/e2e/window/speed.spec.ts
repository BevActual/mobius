import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { SourceMapConsumer, type RawSourceMap } from 'source-map-js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { corePid, launch, removeTestData, resizeWindow, type Launched } from '../harness';
import { startModel } from '../model-fixture';

// Speed budgets: how long Mobius takes to start, to switch apps and to open a long list, and how much memory it holds
// after a long stretch of use. Every pull request measures them here, on the CI machine's debug build; each figure is
// kept with the test (the run summary prints them, see scripts/e2e-summary.mjs) and one over its budget fails the
// test. Budgets live in speed-budgets.json and are explained in docs/developers/speed.md.
test.skip(process.env.MOBIUS_SHELL !== 'tauri', 'Measured on the Tauri shell');
test.describe.configure({ timeout: 300_000 });
// Playwright's trace recorder walks the whole page around every key it presses, inside the time measured here: it added
// a quarter to a half to each switch, most in the app with the most on screen. Nothing here needs a trace to explain it:
// the figures and the profile are in the log.
test.use({ trace: 'off' });

const budgets = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../speed-budgets.json'), 'utf8')) as Record<string, number>;
type Name = string;

/** Keeps one figure with the test and checks it against its budget. A budget of 0 is measured only. */
function measured(name: Name, value: number, unit: 'ms' | 'MB' | 'kB' | 'nodes'): void {
  const budget = budgets[name] ?? 0;
  const rounded = Math.round(value * 10) / 10;
  test.info().annotations.push({ type: 'speed', description: JSON.stringify({ name, value: rounded, unit, budget }) });
  console.log(`[speed] ${name}: ${rounded} ${unit} (budget ${budget || 'none'})`);
  if (budget > 0) expect.soft(rounded, `${name} is over its budget`).toBeLessThanOrEqual(budget);
}

/** The apps a switch goes between, each with the list, or the page, that shows it has drawn. */
const APPS: Array<[string, string]> = [
  ['Notes', 'Notebooks'],
  ['Tasks', 'Lists'],
  ['Calendar', 'Calendars'],
  ['Mail', 'Mailboxes'],
  ['Docs', 'Document text'],
  ['Files', 'Places'],
];

/**
 * Opens an app from the launcher and gives how long it took, in the page's own clock: from the Enter that chooses it to
 * the first frame drawn with the app's panel showing. Playwright's polling is not in the figure.
 */
async function switchTo(shell: Page, name: string, panel: string): Promise<number> {
  await shell.keyboard.press('Control+k');
  const field = shell.getByRole('combobox', { name: 'Find apps, pages and commands' });
  await field.fill(name);
  await expect(shell.getByRole('dialog', { name: 'Launcher' }).getByRole('group', { name: 'Apps' }).getByRole('option', { name: new RegExp(`^${name}(,|$)`) }).first()).toBeVisible();
  // The listener is in place before Enter is pressed (an evaluate still on its way when the key arrives would miss it).
  await shell.evaluate(() => {
    const w = window as unknown as { speedPressed: number; speedListening?: boolean };
    w.speedPressed = -1;
    if (!w.speedListening) window.addEventListener('keydown', (event) => { if (event.key === 'Enter' && w.speedPressed < 0) w.speedPressed = event.timeStamp; }, { capture: true });
    w.speedListening = true;
  });
  await field.press('Enter');
  return shell.evaluate(
    ({ name, panel }) =>
      new Promise<number>((resolve, reject) => {
        const w = window as unknown as { speedPressed: number };
        const shown = () => {
          const side = document.querySelector<HTMLElement>(`:is(aside, [role="textbox"])[aria-label="${panel}"]`);
          const app = document.querySelector<HTMLElement>('.app')?.dataset.app;
          return w.speedPressed >= 0 && !!side?.checkVisibility() && app === name.toLowerCase();
        };
        const given = performance.now();
        const look = () => {
          if (shown()) requestAnimationFrame(() => resolve(performance.now() - w.speedPressed));
          else if (performance.now() - given > 15_000) reject(new Error(`${name} did not show its ${panel} panel (Enter seen: ${w.speedPressed >= 0})`));
          else requestAnimationFrame(look);
        };
        look();
      }),
    { name, panel },
  );
}

/** The everyday start on CI's faster machines (21 November 2026): the yardstick the slowest switch is scaled to. */
const START_ON_A_FAST_MACHINE = 1500;

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const p90 = (values: number[]) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * 0.9))] ?? 0;

/** The core's memory, as the system counts it (its working set), in MB. */
function processMB(pid: number): number {
  if (process.platform === 'win32') {
    const line = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
    const kb = Number((/"([\d,.\s]+) K"/.exec(line)?.[1] ?? '0').replace(/[^\d]/g, ''));
    return kb / 1024;
  }
  return Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).trim()) / 1024;
}

/** The interface's own memory after a garbage collection: the JavaScript heap in MB, and how many DOM nodes it holds. */
async function pageMemory(shell: Page): Promise<{ heapMB: number; nodes: number }> {
  const cdp = await shell.context().newCDPSession(shell);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('Performance.enable');
  const { metrics } = await cdp.send('Performance.getMetrics');
  await cdp.detach();
  const metric = (name: string) => metrics.find((m) => m.name === name)?.value ?? 0;
  return { heapMB: metric('JSHeapUsedSize') / 1024 / 1024, nodes: metric('Nodes') };
}

/**
 * Where the interface spends its time while switching apps: a CPU profile of `run`, its self time added up by source
 * file and by function (through the build's source maps), printed as `[speed profile]` lines. A guide for fixing the
 * slowest, not a budget.
 */
async function profile(shell: Page, run: () => Promise<void>): Promise<void> {
  const cdp = await shell.context().newCDPSession(shell);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  await run();
  const { profile: taken } = await cdp.send('Profiler.stop');
  await cdp.detach();
  const dist = path.resolve(import.meta.dirname, '../../dist/tauri/assets');
  const maps = new Map<string, SourceMapConsumer | null>();
  const mapFor = (url: string) => {
    const file = url.split('/').pop() ?? '';
    if (!maps.has(file)) {
      const map = path.join(dist, `${file}.map`);
      maps.set(file, fs.existsSync(map) ? new SourceMapConsumer(JSON.parse(fs.readFileSync(map, 'utf8')) as RawSourceMap) : null);
    }
    return maps.get(file) ?? null;
  };
  // Each sample's time goes to the node it landed in (self time).
  const self = new Map<number, number>();
  const deltas = taken.timeDeltas ?? [];
  (taken.samples ?? []).forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (deltas[i] ?? 0) / 1000));
  const byFile = new Map<string, number>();
  const byFunction = new Map<string, number>();
  let total = 0;
  for (const node of taken.nodes) {
    const ms = self.get(node.id) ?? 0;
    if (ms === 0) continue;
    total += ms;
    const { url, functionName, lineNumber, columnNumber } = node.callFrame;
    let file = url ? (url.split('/').pop() ?? url) : `(${functionName || 'native'})`;
    let fn = functionName || '(anonymous)';
    const map = url ? mapFor(url) : null;
    if (map) {
      const at = map.originalPositionFor({ line: lineNumber + 1, column: columnNumber });
      if (at.source) {
        const source = at.source.replace(/^(\.\.\/)+/, '');
        const pkg = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(source)?.[1];
        // A library counts as one file, by its package; the app's own code by its path.
        file = pkg ?? source;
        fn = `${at.name ?? fn} (${source.replace(/^.*node_modules\//, '')}:${at.line})`;
      }
    }
    byFile.set(file, (byFile.get(file) ?? 0) + ms);
    byFunction.set(fn, (byFunction.get(fn) ?? 0) + ms);
  }
  const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  console.log(`[speed profile] ${Math.round(total)} ms of samples`);
  for (const [file, ms] of top(byFile, 15)) console.log(`[speed profile] file ${Math.round(ms)} ms ${file}`);
  for (const [fn, ms] of top(byFunction, 30)) console.log(`[speed profile] fn ${Math.round(ms)} ms ${fn}`);
}

let userData: string;
let mobius: Launched | undefined;
test.beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-speed-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  removeTestData(userData);
});

/** Starts Mobius and gives how long until it can be used: the window drawn shortcuts ready. */
async function start(env: Record<string, string> = {}): Promise<number> {
  const began = Date.now();
  mobius = await launch('about:blank', { userData, env });
  await expect(mobius.shell.locator('.one-bar, .dk').filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  await mobius.shell.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
  const took = Date.now() - began;
  // A laptop-sized window, wide enough that Mail and Calendar show their panels (they hide them below 1200 px).
  await resizeWindow(mobius.app, 1440, 900);
  return took;
}

test('start, switching apps, a long list and memory after long use stay within their budgets', async () => {
  // A long notebook: 2,000 pages, as someone who has kept notes for years has.
  const big = path.join(userData, 'workspace', 'notes', 'Archive');
  fs.mkdirSync(big, { recursive: true });
  for (let i = 1; i <= 2000; i++) {
    const n = String(i).padStart(4, '0');
    fs.writeFileSync(path.join(big, `Page ${n}.md`), `# Page ${n}\n\nA note kept on day ${i}, with a #tag and a [link](https://example.com/${i}).\n`);
  }
  // Docs opens on a document.
  fs.mkdirSync(path.join(userData, 'workspace', 'docs', 'Work'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'docs', 'Work', 'Plan.md'), '# Plan\n\nThree days.\n');

  // Start. The first start on a new folder makes the web view's profile; the second is the start a person has every day.
  measured('first start', await start(), 'ms');
  await mobius!.close({ keepUserData: true });
  mobius = undefined;
  const started = await start();
  measured('start', started, 'ms');
  const shell = mobius!.shell;

  // A long list: Notes opens with the 2,000-page notebook in its panel. Scaled as the slowest switch is (below): CI's
  // machines differ about twofold, and unscaled this failed on main on a slow one (618 ms, start 3,784 ms).
  const longList = await switchTo(shell, 'Notes', 'Notebooks');
  console.log(`[speed] open a long list, as measured: ${Math.round(longList)} ms (start ${Math.round(started)} ms)`);
  measured('open a long list', longList * Math.min(1, START_ON_A_FAST_MACHINE / started), 'ms');
  // It draws the first pages, and more as the list is scrolled to its end.
  const archive = shell.getByRole('complementary', { name: 'Notebooks' }).getByRole('region', { name: 'Archive' });
  await expect(archive.getByRole('listitem')).toHaveCount(100);
  await archive.getByRole('listitem').last().scrollIntoViewIfNeeded();
  await expect.poll(() => archive.getByRole('listitem').count()).toBeGreaterThan(100);

  // Switching apps: the first visit to each, then visits to apps already open.
  const first: number[] = [];
  for (const [name, panel] of APPS.slice(1)) first.push(await switchTo(shell, name, panel));
  measured('switch to an app, first visit', median(first), 'ms');
  const before = await pageMemory(shell);
  const pid = await corePid(mobius!.app);
  const coreBefore = pid ? processMB(pid) : 0;
  // The program that holds the engine of every app.
  const main = mobius!.pid;
  const mainBefore = main ? processMB(main) : 0;

  // Long use, compressed: twenty rounds through six apps (120 switches), then memory again. What grows here and is
  // never given back is what an hour of use would pile up.
  const again: number[] = [];
  for (let round = 0; round < 20; round++) {
    for (const [name, panel] of APPS) again.push(await switchTo(shell, name, panel));
  }
  // Which app a slow switch goes to, in the log, so the slowest one is plain.
  for (const [i, [name]] of APPS.entries()) console.log(`[speed] switch to ${name}: median ${Math.round(median(again.filter((_, j) => j % APPS.length === i)))} ms`);
  // Scaled as the slowest switch is (below): unscaled this tipped unrelated PRs red on slow runners (203 ms, start
  // about 4 s) while a fast one measured 80 ms.
  console.log(`[speed] switch apps, as measured: ${Math.round(median(again))} ms (start ${Math.round(started)} ms)`);
  measured('switch apps', median(again) * Math.min(1, START_ON_A_FAST_MACHINE / started), 'ms');
  // Two more rounds under the profiler, to show where switching spends its time.
  await profile(shell, async () => { for (let round = 0; round < 2; round++) for (const [name, panel] of APPS) await switchTo(shell, name, panel); });
  measured('switch apps, slowest tenth', p90(again), 'ms');

  const after = await pageMemory(shell);
  measured('interface memory after long use', after.heapMB, 'MB');
  measured('interface memory growth over long use', after.heapMB - before.heapMB, 'MB');
  measured('DOM nodes after long use', after.nodes, 'nodes');
  measured('DOM node growth over long use', after.nodes - before.nodes, 'nodes');
  if (pid) {
    const core = processMB(pid);
    measured('core memory after long use', core, 'MB');
    measured('core memory growth over long use', core - coreBefore, 'MB');
  }
  if (main) {
    const now = processMB(main);
    measured('main program memory after long use', now, 'MB');
    measured('main program memory growth over long use', now - mainBefore, 'MB');
  }

  // The slowest app to switch to (its median over the 20 rounds) has a budget of its own, so one app getting slower
  // is caught even while the others keep the overall median down. CI's machines differ about twofold from run to run,
  // and every figure here with them, so this one is scaled to a machine that starts Mobius in START_ON_A_FAST_MACHINE:
  // on a machine that starts it in twice the time, half the time counts. (Start has its own budget, so a slower start
  // cannot hide a slower switch for long.)
  const slowest = Math.max(...APPS.map((_, i) => median(again.filter((_v, j) => j % APPS.length === i))));
  console.log(`[speed] switch to the slowest app, as measured: ${Math.round(slowest)} ms (start ${Math.round(started)} ms)`);
  measured('switch to the slowest app', slowest * Math.min(1, START_ON_A_FAST_MACHINE / started), 'ms');
});

/** Types a sentence a key at a time and gives how long each took, in the page's own clock: from the key to the frame that shows it. */
async function typing(shell: Page): Promise<number[]> {
  await shell.evaluate(() => {
    const w = window as unknown as { speedKeys: number[] };
    w.speedKeys = [];
    // After the frame's own work: the message is handled once the frame is drawn.
    const drawn = (then: () => void) => requestAnimationFrame(() => { const { port1, port2 } = new MessageChannel(); port1.onmessage = then; port2.postMessage(null); });
    window.addEventListener('keydown', (event) => drawn(() => w.speedKeys.push(performance.now() - event.timeStamp)), { capture: true });
  });
  const words = 'The ferry leaves at nine and we all meet on the quay before that. ';
  for (const key of words) {
    await shell.keyboard.press(key === ' ' ? 'Space' : key);
    // Faster than most people type, so a key that takes long is still there when the next one comes.
    await shell.waitForTimeout(60);
  }
  await expect.poll(() => shell.evaluate(() => (window as unknown as { speedKeys: number[] }).speedKeys.length)).toBe(words.length);
  return shell.evaluate(() => (window as unknown as { speedKeys: number[] }).speedKeys);
}

for (const [where, open] of [
  ['a long document', async (shell: Page) => {
    await switchTo(shell, 'Docs', 'Documents');
    await shell.getByRole('complementary', { name: 'Documents' }).getByText('Long report', { exact: true }).first().click();
    const text = shell.locator('.doc-editor').getByRole('textbox', { name: 'Document text' });
    await text.getByText('Paragraph 3 of', { exact: false }).first().click();
    await shell.keyboard.press('End');
  }],
  ['a message to Mobius', async (shell: Page) => {
    await shell.getByRole('textbox', { name: 'Message Mobius' }).click();
  }],
] as const) {
  test(`typing in ${where} stays within its budget`, async () => {
    const docs = path.join(userData, 'workspace', 'docs', 'Documents');
    fs.mkdirSync(docs, { recursive: true });
    fs.writeFileSync(path.join(docs, 'Long report.md'), `# Long report\n\n${Array.from({ length: 1000 }, (_, i) => `Paragraph ${i + 1} of the report, with a **bold** word and enough beside it to fill a line or two of the page as people write them.`).join('\n\n')}\n`);
    // The box for a message takes no words until there is a model to answer.
    const model = await startModel([]);
    const started = await start({ MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' });
    const shell = mobius!.shell;
    await open(shell);
    // What opening set going is over before the first key.
    await shell.waitForTimeout(1500);
    const keys = await typing(shell);
    console.log(`[speed] typing in ${where}, as measured: ${Math.round(median(keys))} ms, slowest tenth ${Math.round(p90(keys))} ms (start ${Math.round(started)} ms)`);
    measured(`typing in ${where}`, median(keys) * Math.min(1, START_ON_A_FAST_MACHINE / started), 'ms');
    measured(`typing in ${where}, slowest tenth`, p90(keys) * Math.min(1, START_ON_A_FAST_MACHINE / started), 'ms');
    await model.close();
  });
}

test('the script read at every start stays within its budget', { tag: '@shell', annotation: { type: 'needs the shell', description: 'the interface as the shell carries it (dist/tauri)' } }, () => {
  const dist = path.resolve(import.meta.dirname, '../../dist/tauri');
  const page = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  // What the page names, and what those name in turn: the rest is read when it is first needed (lazy-apps.tsx).
  const files = new Set([...page.matchAll(/(?:src|href)="\/?(?:\.\/)?(assets\/[^"]+\.js)"/g)].map((m) => m[1]!));
  for (const file of files) for (const [, next] of fs.readFileSync(path.join(dist, file), 'utf8').matchAll(/(?:^|;|})\s*import(?:[^'"();]*?from)?\s*["']\.\/([^"']+\.js)["']/g)) files.add(`assets/${next}`);
  expect(files.size).toBeGreaterThan(0);
  measured('script read at start', [...files].reduce((sum, f) => sum + fs.statSync(path.join(dist, f)).size, 0) / 1000, 'kB');
});
