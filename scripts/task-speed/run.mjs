#!/usr/bin/env node
// The task speed suite (docs/design/task-speed-suite.md): everyday tasks said to Mobius on seeded test data, each
// timed from the message to the turn being over, checked from the files it left, and split into model, own and wait
// time from turn-timings.jsonl.
//
//   node scripts/task-speed/run.mjs [options]
//     --exe <path>          the Mobius program (default target/release/mobius-shell, then target/debug)
//     --bridge              drive the development bridge (target/debug/mobius-dev-bridge) instead of a window
//     --data <folder>       a test copy's data folder, made by this script (default <temp>/mobius-task-speed); kept
//                           between runs so a model chosen once with --setup stays chosen
//     --setup               open the test copy's window and wait for it to close: choose the model there once
//     --claude <path>       the Claude Code program the test copy may use (it uses none otherwise)
//     --agent-url <url>     an OpenAI-style server for the model, e.g. a local llama-server (http://127.0.0.1:8080/v1)
//     --agent-model <name>  its model name
//     --model <label>       the model, as the results name it (default: what the test copy says)
//     --release <label>     the Mobius release or commit, as the results name it
//     --variant <label>     what this run tries (an A/B arm), as the results name it
//     --only <ids>          these tasks only, comma separated (see tasks.mjs)
//     --hard                the harder tasks instead (hard-tasks.mjs): is it right, more than is it quick
//     --long                longer jobs that cross several apps (long-tasks.mjs), each judged part by part
//     --play                games made and changed by words in Play (play-tasks.mjs); MOBIUS_PLAY names the engine that plays them
//     --no-checks           Mobius does not look over what it changed (A/B: what the apps' checks are worth)
//     --extra               also the tasks that need the network
//     --only-needed-tools   offer each task only its apps' tools (A/B: fewer tools per call)
//     --one-chat            every task in one conversation (A/B: a growing context), not a fresh one each
//     --repeat <n>          run each task n times; the result is the median time (default 1)
//     --timeout <s>         give up on a task after this long (default 120)
//     --out <file>          where the results go (default task-speed-<release or date>.json in the data folder)
//
// It never touches the person's own Mobius: the test copy has its own data folder (MOBIUS_TEST=1), and the folder is
// emptied before each task only when this script made it.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { TASKS, scoreOf } from './tasks.mjs';
import { splitTurn } from './split.mjs';

const root = path.resolve(import.meta.dirname, '..', '..');
const MARK = '.task-speed-data';

function options(argv) {
  const o = { repeat: 1, timeout: 120 };
  const flags = new Set(['bridge', 'setup', 'extra', 'hard', 'long', 'play', 'no-checks', 'only-needed-tools', 'one-chat']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`what is ${a}?`);
    const key = a.slice(2);
    if (flags.has(key)) o[key] = true;
    else if (i + 1 < argv.length) o[key] = argv[++i];
    else throw new Error(`${a} needs a value`);
  }
  o.repeat = Math.max(1, Number(o.repeat) || 1);
  o.timeout = Math.max(5, Number(o.timeout) || 120);
  return o;
}

/** The data folder, made by this script (it says so in a mark file), or refused: it is emptied before each task. */
function dataFolder(where) {
  const dir = path.resolve(where ?? path.join(os.tmpdir(), 'mobius-task-speed'));
  if (fs.existsSync(dir) && fs.readdirSync(dir).length && !fs.existsSync(path.join(dir, MARK))) {
    throw new Error(`${dir} has files this script did not make: give an empty or new folder with --data`);
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, MARK), 'Made by scripts/task-speed/run.mjs: its workspace is emptied before each task.\n');
  return dir;
}

/** Empties the test copy's workspace and puts in what the task starts from. */
function seed(data, task, today) {
  const ws = path.join(data, 'workspace');
  fs.mkdirSync(ws, { recursive: true });
  for (const entry of fs.readdirSync(ws)) {
    // Mobius's own state in the workspace stays; the person's files go.
    if (entry.startsWith('.')) continue;
    fs.rmSync(path.join(ws, entry), { recursive: true, force: true });
  }
  task.seed(ws, today);
  return ws;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
  });
}
const exeName = (name) => (process.platform === 'win32' ? `${name}.exe` : name);

function testEnv(o, data) {
  const env = { ...process.env, MOBIUS_TEST: '1', MOBIUS_USER_DATA: data };
  if (o['no-checks']) env.MOBIUS_TEST_NO_CHECKS = '1';
  if (o.claude) env.MOBIUS_TEST_CLAUDE = path.resolve(o.claude);
  if (o['agent-url']) { env.MOBIUS_AGENT_URL = o['agent-url']; if (o['agent-model']) env.MOBIUS_AGENT_MODEL = o['agent-model']; }
  return env;
}

/** The development bridge: the real host behind a web server; calls go straight to it. */
async function startBridge(o, data) {
  const exe = path.resolve(o.exe ?? path.join(root, 'target', 'debug', exeName('mobius-dev-bridge')));
  const child = spawn(exe, [], { env: testEnv(o, data), stdio: ['pipe', 'pipe', 'pipe'] });
  child.stderr.on('data', () => {});
  const [port, token] = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('the dev bridge did not start in 15 s')), 15_000);
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`the dev bridge ended at start (code ${code})`)); });
    child.stdout.on('data', (chunk) => {
      out += chunk;
      const found = /MOBIUS_DEV_BRIDGE (\d+) ([0-9a-f]+)/.exec(out);
      if (found) { clearTimeout(timer); resolve([found[1], found[2]]); }
    });
  });
  const call = async (namespace, method, args) => {
    const reply = await (await fetch(`http://127.0.0.1:${port}/bridge?t=${token}`, { method: 'POST', body: JSON.stringify({ namespace, method, args }), headers: { 'content-type': 'text/plain' } })).json();
    if ('error' in reply) throw new Error(JSON.stringify(reply.error));
    return reply.ok;
  };
  return { call, stop: async () => { child.stdin.end(); await sleep(500); if (child.exitCode === null) child.kill(); } };
}

/** A test copy of Mobius with its window, driven over the window's debugging port, as the end-to-end tests do. */
async function startShell(o, data) {
  const require = createRequire(path.join(root, 'apps', 'desktop', 'package.json'));
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('@playwright/test')); }
  const release = path.join(root, 'target', 'release', exeName('mobius-shell'));
  const exe = path.resolve(o.exe ?? (fs.existsSync(release) ? release : path.join(root, 'target', 'debug', exeName('mobius-shell'))));
  const port = await freePort();
  const env = {
    ...testEnv(o, data),
    MOBIUS_REMOTE_DEBUGGING_PORT: String(port),
    ...(o.setup ? {} : { MOBIUS_HIDE_WINDOW: '1' }),
  };
  const child = spawn(exe, [], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.on('data', () => {});
  if (o.setup) {
    console.log('The test copy is open: choose the model in Settings, then close its window.');
    await new Promise((resolve) => child.once('exit', resolve));
    return null;
  }
  let browser = null;
  for (const until = Date.now() + 30_000; Date.now() < until && !browser;) {
    await sleep(200);
    const open = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
    if (!open.some((p) => p.url.includes('tauri.localhost'))) continue;
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
  }
  if (!browser) { child.kill(); throw new Error(`the test copy (${exe}) did not start`); }
  let page = null;
  for (const until = Date.now() + 30_000; Date.now() < until && !page;) {
    page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('tauri.localhost')) ?? null;
    if (!page) await sleep(100);
  }
  if (!page) { child.kill(); throw new Error('the test copy\'s window did not appear'); }
  await page.waitForLoadState('domcontentloaded');
  await page.waitForFunction(() => !!window.mobius?.agent, null, { timeout: 30_000 });
  const call = (namespace, method, args) => page.evaluate(([n, m, a]) => window.mobius[n][m](...a), [namespace, method, args]);
  return { call, stop: async () => { await browser.close().catch(() => {}); child.kill(); } };
}

function timingRows(data, conversation, since) {
  const file = path.join(data, 'turn-timings.jsonl');
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  return text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((r) => r && r.at >= since - 50 && (r.conversation === conversation || r.conversation == null && r.step === 'reflex'));
}

const lastAnswer = (history) => history.filter((m) => m.role === 'assistant' && m.text).at(-1)?.text ?? '';

/** One task, once: seed, say it, answer what Mobius asks, wait until the turn is over, check. */
/** Judges what was done. A file so odd that the judge trips over it is a wrong answer, with none of its parts done. */
function look(task, ws, answer, today) {
  try { return task.check(ws, answer, today); } catch (error) {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'task-speed-empty-'));
    try { return { ...task.check(empty, '', today), parts_done: 0, ok: false, why: `what it made can't be read (${error.message})` }; } finally { fs.rmSync(empty, { recursive: true, force: true }); }
  }
}

async function runOnce(app, o, data, task, conversation) {
  const today = new Date();
  const ws = seed(data, task, today);
  // Let the index see the new files before the clock starts: the person's files are there long before they ask.
  await sleep(1500);
  const before = (await app.call('agent', 'history', [conversation])).length;
  const sentAt = Date.now();
  const sendOptions = { runEverything: true, ...(o['only-needed-tools'] ? { tools: task.apps } : {}), ...(task.play ? { app: 'play' } : {}) };
  const sent = await app.call('agent', 'send', [conversation, task.say, [], sendOptions]);
  if (!sent?.ok) return { ok: false, why: `not sent: ${sent?.error ?? 'no reply'}`, ms: 0 };
  const asks = [];
  let doneAt = 0;
  let state = 'working';
  let failedWhy;
  for (const until = sentAt + o.timeout * 1000; Date.now() < until;) {
    await sleep(80);
    const info = (await app.call('agent', 'conversations', [])).find((c) => c.id === conversation);
    state = info?.activity ?? 'working';
    failedWhy = info?.why;
    if (state === 'needs_you') {
      // Yes to each question, as a person who asked for the task would; the time it waits counts as waiting.
      for (const w of await app.call('agent', 'waiting', [conversation])) {
        asks.push({ tool: w.tool, at: Date.now() });
        await app.call('agent', 'resolve', [w.requestId, true, 'once']);
      }
      const q = await app.call('agent', 'question', [conversation]);
      if (q) { asks.push({ tool: 'question', at: Date.now() }); await app.call('agent', 'answer', [conversation, q.callId, q.choices?.[0] ?? 'Yes, go ahead.']); }
      continue;
    }
    if ((state === 'idle' || state === 'failed') && Date.now() - sentAt > 300) {
      const history = await app.call('agent', 'history', [conversation]);
      // A failed first turn leaves nothing in the history.
      if (state === 'failed' || history.length > before) { doneAt = Date.now(); break; }
    }
  }
  if (!doneAt) {
    await app.call('agent', 'cancel', [conversation]).catch(() => {});
    // What it had done by then still counts as parts of a long job.
    const parts = task.long ? look(task, ws, '', today) : {};
    return { ...parts, ok: false, why: `not done in ${o.timeout} s${parts.why ? ` (${parts.why})` : ''}`, ms: 0 };
  }
  const history = await app.call('agent', 'history', [conversation]);
  const answer = lastAnswer(history);
  const rows = timingRows(data, conversation, sentAt);
  const split = splitTurn(rows, sentAt, doneAt, asks);
  const checked = state === 'failed' ? { ...(task.long ? look(task, ws, answer, today) : {}), ok: false, why: `the turn failed: ${failedWhy ?? 'no reason given'}` } : look(task, ws, answer, today);
  // How often a tool's answer said that the change left something to put right.
  const checksSaid = JSON.stringify(history.slice(before)).match(/heck \(Mobius looked at the result\)/g)?.length ?? 0;
  // A wrong run keeps what was said and done in it: a rare one is hard to have again.
  return { ...checked, ...split, asks: asks.length, checks_said: checksSaid, answer: answer.slice(0, 400), ...(checked.ok ? {} : { said: history.slice(before) }) };
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

async function main() {
  const o = options(process.argv.slice(2));
  const data = dataFolder(o.data);
  const app = o.bridge ? await startBridge(o, data) : await startShell(o, data);
  if (!app) return;
  try {
    for (const until = Date.now() + 60_000; Date.now() < until;) {
      if ((await app.call('core', 'getStatus', []).catch(() => 'starting')) === 'ready') break;
      await sleep(250);
    }
    const settings = await app.call('agent', 'getSettings', []);
    if (!settings?.configured) throw new Error('the test copy has no model: run once with --setup and choose one, or give --agent-url or --claude');
    const wanted = o.only ? new Set(o.only.split(',').map((s) => s.trim())) : null;
    const tasks = TASKS.filter((t) => (wanted ? wanted.has(t.id) : o.play ? t.play : o.long ? t.long : o.hard ? t.hard : !t.hard && !t.long && !t.play && (!t.extra || o.extra)));
    if (!tasks.length) throw new Error('no tasks to run');
    const model = o.model ?? settings.model;
    console.log(`task speed: ${tasks.length} tasks, model ${model}, ${o.bridge ? 'dev bridge' : 'window'}, data ${data}`);
    const shared = `c-${crypto.randomUUID()}`;
    // One turn before the clock: the model's program and connection are warm, as they are for someone using Mobius.
    await runOnce(app, o, data, { id: 'warm-up', apps: [], say: 'Reply with the single word: ready.', seed() {}, check: () => ({ ok: true }) }, o['one-chat'] ? shared : `c-${crypto.randomUUID()}`);
    const results = [];
    for (const task of tasks) {
      const runs = [];
      for (let i = 0; i < o.repeat; i++) runs.push(await runOnce(app, o, data, task, o['one-chat'] ? shared : `c-${crypto.randomUUID()}`));
      const right = runs.filter((r) => r.ok);
      // The median run of those that were right (or of all, when none was), with how many were right.
      const pool = right.length ? right : runs;
      const pick = pool.find((r) => r.ms === median(pool.map((x) => x.ms))) ?? pool[0];
      const ok = right.length * 2 >= runs.length && right.length > 0;
      const wrong = runs.filter((r) => !r.ok).map(({ why, ms, answer, said }) => ({ why, ms, answer, said }));
      // Each run by itself too, so a difference between two builds can be told from the spread within one.
      const each = runs.map((r) => ({ ok: r.ok, ms: r.ms, ...(task.long ? { parts: r.parts, parts_done: r.parts_done ?? 0, why: r.why, tool_calls: r.steps?.filter((x) => x.step === 'tool').length, checks_said: r.checks_said } : {}), model_rounds: r.model_rounds, tokens_in: r.tokens_in, tokens_cached: r.tokens_cached, tokens_out: r.tokens_out }));
      const { said: _, ...picked } = pick;
      const result = { task: task.id, kind: task.kind, target_ms: task.target_ms, ...picked, ok, right: right.length, runs: runs.length, each, ...(wrong.length ? { wrong } : {}) };
      result.score = scoreOf(task, result);
      results.push(result);
      const s = (ms) => `${(ms / 1000).toFixed(1)} s`;
      console.log(`${task.id.padEnd(16)} ${ok ? 'right' : 'WRONG'} ${String(result.score).padStart(3)}  ${s(result.ms ?? 0).padStart(7)} (target ${s(task.target_ms)}): model ${s(result.model_ms ?? 0)} in ${result.model_rounds ?? 0} rounds, own ${s(result.own_ms ?? 0)}, wait ${s(result.wait_ms ?? 0)}, other ${s(result.other_ms ?? 0)}${ok ? '' : ` - ${result.why}`}${ok && wrong.length ? ` - ${wrong.length} of ${runs.length} wrong: ${wrong[0].why}` : ''}`);
    }
    // A long job is many parts: how many of them were done says more than how many jobs were done whole.
    const jobs = results.flatMap((r) => r.each.filter((e) => e.parts));
    const [done, parts] = ['parts_done', 'parts'].map((k) => jobs.reduce((a, e) => a + e[k], 0));
    const score = Math.round(results.reduce((a, r) => a + r.score, 0) / results.length);
    const out = {
      suite: 'task-speed', version: 1, when: new Date().toISOString(), model, release: o.release ?? null, variant: o.variant ?? null,
      window: o.bridge ? 'dev-bridge' : 'chromium', only_needed_tools: !!o['only-needed-tools'], one_chat: !!o['one-chat'], checks: !o['no-checks'], repeat: o.repeat,
      speed_score: score, right: results.filter((r) => r.ok).length, ...(parts ? { parts_done: done, parts } : {}), tasks: results,
    };
    const file = path.resolve(o.out ?? path.join(data, `task-speed-${o.release ?? new Date().toISOString().slice(0, 10)}${o.variant ? `-${o.variant}` : ''}.json`));
    fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
    console.log(`\nSpeed score ${score} (${out.right}/${results.length} right)${parts ? `, ${done} of ${parts} parts done, ${jobs.filter((e) => e.ok).length} of ${jobs.length} runs all right` : ''}. Results: ${file}`);
  } finally {
    await app.stop();
  }
}

main().catch((error) => { console.error(error.message ?? error); process.exit(1); });
