#!/usr/bin/env node
// Has a released Mobius make a small data folder: a little of everything it keeps, and what it answers about it. The
// tests then open that folder with the Mobius of today (crates/mobius-host/tests/older_data.rs, docs/developers/saving.md).
//
//   git worktree add --detach ../mobius-0.1.47 v0.1.47
//   (cd ../mobius-0.1.47 && cargo build -p mobius-host --bin mobius-dev-bridge --features dev-bridge -p mobius-cored)
//   node scripts/older-data.mjs ../mobius-0.1.47/target/debug/mobius-dev-bridge 0.1.47
//
// A call the older version doesn't know is said and left out, so the same list serves every version.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const [program, version] = process.argv.slice(2);
if (!program || !version) throw new Error('give the older mobius-dev-bridge and its version');
const out = path.resolve(import.meta.dirname, '../crates/mobius-host/tests/fixtures/older', version);
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-older-'));

/** A model that says one thing to everything. */
const model = http.createServer((req, res) => {
  req.resume().on('end', () => {
    if (req.method !== 'POST') return res.writeHead(404).end('{}');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const choice of [{ delta: { content: 'The ferry leaves at nine.' } }, { delta: {}, finish_reason: 'stop' }]) res.write(`data: ${JSON.stringify({ choices: [{ index: 0, ...choice }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
await new Promise((r) => model.listen(0, '127.0.0.1', r));

const child = spawn(path.resolve(program), {
  stdio: ['pipe', 'pipe', 'inherit'],
  env: { ...process.env, MOBIUS_TEST: '1', MOBIUS_USER_DATA: data, MOBIUS_TEST_VERSION: version, MOBIUS_AGENT_URL: `http://127.0.0.1:${model.address().port}/v1`, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_DOWNLOADS_DIR: path.join(data, 'got') },
});
const [, port, token] = await new Promise((done) => readline.createInterface({ input: child.stdout }).on('line', (line) => line.startsWith('MOBIUS_DEV_BRIDGE ') && done(line.split(' '))));

const call = async (namespace, method, ...args) => {
  const reply = await fetch(`http://127.0.0.1:${port}/bridge?t=${token}`, { method: 'POST', body: JSON.stringify({ namespace, method, args }) });
  const { ok, error } = await reply.json();
  const refused = error?.message ?? (ok?.ok === false ? ok.message ?? ok.error ?? 'refused' : null);
  if (refused) console.log(`left out: ${namespace}.${method}: ${refused}`);
  return refused ? null : ok;
};

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Until the core is there, what goes to it is refused.
while ((await call('core', 'getStatus')) !== 'ready') await new Promise((r) => setTimeout(r, 100));

await call('appearance', 'set', { theme: 'dark' });
await call('preferences', 'set', { approvalMode: 'smart' });
await call('memory', 'add', 'Takes the nine o’clock ferry', 'prefs');
const bot = await call('bots', 'create', { name: 'Harbour', instructions: 'Answer about boats.', model: '' });
await call('schedules', 'add', { title: 'Morning', prompt: 'What is on today?', time: '08:00', days: [1, 2, 3], enabled: false });
const space = await call('projects', 'create', 'Harbour move');
if (space?.id) {
  await call('projects', 'setRule', space.id, 'mail', 'ask');
  await call('projects', 'addMilestone', space.id, 'Boat sold', '2027-03-01');
  await call('projects', 'addLink', space.id, 'Timetable', 'https://example.org/ferry');
}
const pages = [];
for (const [app, notebook, title, text] of [
  ['notes', 'Boat', 'Repairs', '# Repairs\n\nThe hull needs **paint**.\n'],
  ['docs', 'Letters', 'To the harbour', '# To the harbour\n\nWe leave in March.\n'],
  ['slides', 'Talks', 'The move', '# The move\n\n---\n\n# When\n\nIn March\n'],
  ['wiki', 'People', 'Ana', '# Ana\n\nRuns the ferry.\n'],
  ['money', 'Boat', 'Costs', null],
  ['forms', 'Crew', 'Sign up', null],
  ['cards', 'Knots', 'Bowline', null],
  ['circuits', 'Boat', 'Bilge light', null],
  ['cad', 'Boat', 'Bracket', null],
  ['scene', 'Boat', 'Hull', null],
  ['views', 'Boat', 'Overview', null],
]) {
  await call(app, 'createNotebook', notebook);
  const page = await call(app, 'createPage', notebook, title);
  if (page?.path) pages.push([app, 'read', page.path]);
  if (page?.path && text) {
    const read = await call(app, 'read', page.path);
    await call(app, 'save', page.path, text, read?.modified ?? null);
  }
}
await call('notes', 'setComments', 'Boat/Repairs.md', [{ id: 'c1', quote: 'paint', by: 'person', text: 'Blue?', whenMs: 1766000000000, resolved: false, replies: [] }]);
await call('tasks', 'createList', 'Boat');
await call('tasks', 'add', 'Boat', 'Buy paint', '2027-01-10', {});
await call('tasks', 'add', 'Boat', 'Call Ana', '', {});
await call('calendar', 'create', 'Boat');
await call('calendar', 'add', 'Boat', { title: 'Survey', start: '2027-01-12T09:00', end: '2027-01-12T10:00', allDay: false, location: 'Quay 3', notes: '' });
await call('contacts', 'addBook', 'Harbour');
await call('contacts', 'save', 'Harbour', null, { name: 'Ana Silva', emails: [{ label: 'work', value: 'ana@example.org' }], phones: [], notes: 'Runs the ferry' });
await call('sheets', 'createWorkbook', 'Costs');
await call('sheets', 'set', 'Costs', 'Sheet 1', [{ row: 0, col: 0, text: 'Paint' }, { row: 0, col: 1, text: '40' }, { row: 1, col: 0, text: 'Total' }, { row: 1, col: 1, text: '=SUM(B1:B1)*2' }], null);
await call('sheets', 'styles', 'Costs', 'Sheet 1', { A1: { b: true } });
await call('sheets', 'names', 'Costs', 'Sheet 1', [{ name: 'paint', range: 'B1:B1' }]);
await call('paint', 'save', 'Sketch', { width: 4, height: 4, layers: [{ id: 'a', name: 'Sky', visible: true, opacity: 1, blend: 'normal', data: png }], merged: png, thumbnail: png }, null);
await call('photos', 'createAlbum', 'Boat');
await call('photos', 'add', 'Boat', 'hull.png', png);
await call('papers', 'add', { type: 'article-journal', title: 'On hulls', author: [{ family: 'Silva', given: 'Ana' }], issued: { 'date-parts': [[2020]] } });
await call('video', 'createProject', 'Launch day');
await call('code', 'createProject', 'Tide table');
await call('code', 'save', 'Tide table', 'main.py', 'print("high at nine")\n', null);
await call('agent', 'send', 'older00001', 'When does the ferry leave?', null, null);
for (let i = 0; i < 100 && !JSON.stringify(await call('agent', 'conversations')).includes('older00001'); i++) await new Promise((r) => setTimeout(r, 200));
await new Promise((r) => setTimeout(r, 3000));

const reads = [
  ['appearance', 'get'], ['preferences', 'get'], ['memory', 'items'], ['bots', 'get'], ['schedules', 'list'], ['projects', 'list'],
  ...['notes', 'docs', 'slides', 'wiki', 'money', 'forms', 'cards', 'circuits', 'cad', 'scene', 'views', 'paint', 'papers'].map((app) => [app, 'list']),
  ...pages, ['notes', 'comments', 'Boat/Repairs.md'],
  ['tasks', 'lists'], ['tasks', 'read', 'Boat'], ['calendar', 'calendars'], ['calendar', 'events', '2027-01-01', '2027-02-01'], ['contacts', 'books'], ['contacts', 'list', 'Harbour'],
  ['sheets', 'list'], ['sheets', 'read', 'Costs', 'Sheet 1'], ['paint', 'read', 'Sketch'], ['photos', 'albums'], ['video', 'projects'], ['code', 'projects'], ['code', 'read', 'Tide table', 'main.py'],
];
const answers = [];
for (const [namespace, method, ...args] of reads) {
  const answer = await call(namespace, method, ...args);
  if (answer !== null) answers.push({ namespace, method, args, answer });
}
child.stdin.end();
await new Promise((r) => child.on('exit', r));
model.close();

// What is made again at every start, or belongs to this computer, stays out.
fs.rmSync(out, { recursive: true, force: true });
const away = new Set(['checkpoints', 'got', 'models', 'engine', 'usage-prices.json', 'pages-address.json', 'mobius.log', 'index.sqlite', 'turn-timings.jsonl', 'test-secrets.json', 'homeserver', 'mail']);
fs.cpSync(data, path.join(out, 'data'), { recursive: true, filter: (from) => !away.has(path.relative(data, from)) });
// Git keeps no empty folder, and one may be a thing (a film with nothing in it yet): the test makes these again.
const kept = path.join(out, 'data');
const empty = fs.readdirSync(kept, { recursive: true, withFileTypes: true }).filter((e) => e.isDirectory() && fs.readdirSync(path.join(e.parentPath, e.name)).length === 0);
fs.writeFileSync(path.join(out, 'empty-folders.txt'), empty.map((e) => `${path.relative(kept, path.join(e.parentPath, e.name)).replaceAll('\\', '/')}\n`).sort().join(''));
fs.writeFileSync(path.join(out, 'answers.json'), `${JSON.stringify(answers, null, 1).replaceAll(JSON.stringify(data).slice(1, -1), '<data>')}\n`);
fs.rmSync(data, { recursive: true, force: true });
console.log(`${answers.length} answers kept in ${out}`);
