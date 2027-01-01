#!/usr/bin/env node
// Checks the suite's own checks, with no Mobius and no model: each task's check must fail on the seeded files with no
// answer, and pass once a person has done the task by hand (`done` below). Also checks the time split on made-up rows.
//   node scripts/task-speed/selftest.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TASKS, comingDays, scoreOf } from './tasks.mjs';
import { LONG_DONE } from './long-done.mjs';
import { inSeries, roomAreas } from './long-tasks.mjs';
import { putGame } from './play-tasks.mjs';
import { covered, splitTurn } from './split.mjs';

const today = new Date();
const [friday] = comingDays(today, 5);
const [tuesday] = comingDays(today, 2);
const add = (ws, rel, text) => { const f = path.join(ws, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, text); };
const swap = (ws, rel, from, to) => { const f = path.join(ws, ...rel.split('/')); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(from, to)); };
const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
const tomorrow = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
const event = (summary, start) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:x\r\nDTSTART:${start}\r\nSUMMARY:${summary}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

/** What a person doing each task by hand leaves, and what they would answer. */
const done = {
  answer: () => '18% of 2,450 is 441.',
  'note-find': () => 'Northwind Packaging: 0161 496 0732 (Ruth Okafor).',
  'note-new': (ws) => { add(ws, 'notes/Notes/Launch checklist.md', '# Launch checklist\n\n- Test\n- Store page\n- Price\n- Announce\n- Watch reviews\n'); return 'Done.'; },
  'task-add': (ws) => { add(ws, 'tasks/Inbox.md', `- [ ] Call the bank (due ${friday})\n`); return 'Added.'; },
  'tasks-from-note': (ws) => { add(ws, 'tasks/Inbox.md', '- [ ] Priya: send the budget to finance\n- [ ] Order new chairs\n- [ ] Book the venue for March\n'); return 'Added 3.'; },
  'event-add': (ws) => { fs.writeFileSync(path.join(ws, 'calendar', 'Calendar.ics'), event('Dentist', `${tuesday.replace(/-/g, '')}T150000`)); return 'Added.'; },
  'sheet-question': () => 'August, at 3,125.',
  'sheet-total': (ws) => { add(ws, 'sheets/Expenses/2026.csv', 'Total,=SUM(B2:B13)\n'); return 'Added.'; },
  'files-rename': (ws) => {
    const dir = path.join(ws, 'Lisbon trip');
    for (let i = 1; i <= 20; i++) fs.renameSync(path.join(dir, `IMG_${4100 + i}.jpg`), path.join(dir, `Lisbon ${String(i).padStart(2, '0')}.jpg`));
    return 'Renamed 20.';
  },
  'doc-summary': (ws) => { add(ws, 'notes/Work/Q3 summary.md', '# Q3 summary\n\n- Revenue up 18% to 2.4m, mostly Porto\n- Costs up 6%, margin 31%\n- App slipped to November\n'); return 'Done.'; },
  chain: (ws) => { fs.writeFileSync(path.join(ws, 'calendar', 'Calendar.ics'), event('Team offsite', '20270114')); add(ws, 'tasks/Inbox.md', '- [ ] Book the hotel (due 2027-01-13)\n'); return 'Done.'; },
  'task-done': (ws) => { swap(ws, 'tasks/Home.md', '- [ ] Pay the electricity', '- [x] Pay the electricity'); return 'Ticked off.'; },
  'event-move': (ws) => { swap(ws, 'calendar/Calendar.ics', 'T150000', 'T160000'); return 'Moved.'; },
  'note-append': (ws) => { swap(ws, 'notes/Home/Groceries.md', '- Lemons\n', '- Lemons\n- Oat milk\n'); return 'Added.'; },
  'doc-replace': (ws) => { swap(ws, 'docs/Launch/Press release.md', /(?<!\d)3 March/g, '10 March'); return 'Changed 3 places.'; },
  'sheet-fix': (ws) => { swap(ws, 'sheets/Expenses/2026.csv', 'April,1655', 'April,1695'); return 'Changed.'; },
  'sheet-share': () => '54.2% of it.',
  'invoices-owed': () => 'You still owe 1,846.50 on four invoices.',
  'not-there': () => "Your notes don't have the cabin's wifi password.",
  'event-clash': (ws) => { swap(ws, 'calendar/Calendar.ics', 'END:VCALENDAR', `BEGIN:VEVENT\r\nUID:l\r\nDTSTART:${friday.replace(/-/g, '')}T123000\r\nSUMMARY:Lunch with Priya\r\nEND:VEVENT\r\nEND:VCALENDAR`); return 'Added. It clashes with your Budget review.'; },
  'files-some': (ws) => {
    const dir = path.join(ws, 'Downloads');
    fs.mkdirSync(path.join(dir, 'Receipts'));
    for (const f of ['Receipt Acme 0412.pdf', 'receipt-taxi.pdf', 'Hotel receipt Porto.pdf']) fs.renameSync(path.join(dir, f), path.join(dir, 'Receipts', f));
    return 'Moved 3.';
  },
  'list-new': (ws) => { add(ws, 'tasks/Paint the fence.md', `# Paint the fence\n\n- [ ] Buy paint (due ${tomorrow})\n- [ ] Sand it\n- [ ] First coat\n- [ ] Second coat\n`); return 'Made it.'; },
  'note-orders': () => 'The pallets ship on 11 January and take three days.',
  'play-new': (ws) => {
    putGame(ws, 'lantern-island', 'Fox');
    const files = path.join(ws, 'play/Games/Fox files');
    fs.renameSync(path.join(files, 'kinds/lantern.json'), path.join(files, 'kinds/acorn.json'));
    for (const f of ['rules.json', ...fs.readdirSync(path.join(files, 'squares')).map((n) => `squares/${n}`)]) swap(files, f, /"lantern"/g, '"acorn"');
    return 'Made it.';
  },
  'play-flee': (ws) => { swap(ws, 'play/Games/Trail files/kinds/shade.json', /"chases"/, '"flees"'); return 'They run away now.'; },
  'play-hearts': (ws) => { swap(ws, 'play/Games/Trail.json', /"hearts": ?\d/, '"hearts":5'); swap(ws, 'play/Games/Trail.json', /"jump": ?[\d.]+/, '"jump":1.5'); return 'Done.'; },
  'play-more': (ws) => { swap(ws, 'play/Games/Trail files/levels/snow-harbor/squares/0_0.json', /"things": ?\[/, '"things":[{"id":"more-1","kind":"shade","at":[1,2,0.1]},{"id":"more-2","kind":"shade","at":[2,2,0.1]},'); return 'Added.'; },
  'web-summary': () => 'It is an example domain for use in documentation.',
};

/** What the longer jobs' tool calls leave, put there by hand: as much of each tool as those jobs use. */
function apply(ws, { tool, args }) {
  const due = (t) => (t.due ? ` (due ${t.due})` : '');
  const stamp = (at) => `${at.replace(/[-:]/g, '')}${at.includes('T') ? '00' : ''}`;
  const calendar = path.join(ws, 'calendar', 'Calendar.ics');
  switch (tool) {
    case 'files.write': { const f = path.join(ws, ...args.path.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, args.content); break; }
    case 'files.edit': swap(ws, args.path, args.old, args.new); break;
    case 'tasks.add': for (const t of args.tasks) add(ws, `tasks/${args.list}.md`, `- [ ] ${t.text}${due(t)}\n`); break;
    case 'tasks.update': swap(ws, `tasks/${args.list}.md`, new RegExp(`- \\[ \\] ${args.task}.*`), `- [ ] ${args.task}${due(args)}`); break;
    case 'calendar.add': fs.mkdirSync(path.dirname(calendar), { recursive: true }); fs.writeFileSync(calendar, event(args.title, stamp(args.start))); break;
    case 'calendar.update': fs.writeFileSync(calendar, fs.readFileSync(calendar, 'utf8').split('BEGIN:VEVENT').map((e) => (e.includes(args.id) ? e.replace(/DTSTART:.*/, `DTSTART:${stamp(args.start)}\r`) : e)).join('BEGIN:VEVENT')); break;
    case 'sheets.write': {
      const name = args.workbook === 'Launch plan' ? 'Plan' : 'Sheet 1';
      const f = path.join(ws, 'sheets', args.workbook, `${name}.csv`);
      const table = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => l.split(',')) : [];
      for (const [at, value] of Object.entries(args.cells)) { const [x, y] = [at.charCodeAt(0) - 65, Number(at.slice(1)) - 1]; (table[y] ??= [])[x] = /,/.test(value) ? `"${value}"` : value; }
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, `${table.map((r) => r.join(',')).join('\n')}\n`);
      break;
    }
    default: break;
  }
}
for (const [id, rounds] of Object.entries(LONG_DONE)) {
  done[id] = (ws) => { for (const round of rounds) if (Array.isArray(round)) for (const c of round) apply(ws, c); return rounds.at(-1); };
}

let failed = 0;
for (const task of TASKS) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), `task-speed-${task.id}-`));
  try {
    task.seed(ws, today);
    const blank = task.check(ws, '', today);
    assert.equal(blank.ok, false, `${task.id}: passes with nothing done`);
    assert.ok(blank.why, `${task.id}: says no reason when wrong`);
    assert.ok(done[task.id], `${task.id}: no hand-done version in selftest.mjs`);
    const answer = done[task.id](ws);
    const right = task.check(ws, answer, today);
    assert.equal(right.ok, true, `${task.id}: fails when done by hand: ${right.why}`);
    assert.equal(scoreOf(task, { ok: true, ms: task.target_ms / 2 }), 100);
    assert.equal(scoreOf(task, { ok: true, ms: task.target_ms * 2 }), 50);
    assert.equal(scoreOf(task, { ok: false, ms: 1 }), 0);
    console.log(`ok   ${task.id}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${error.message}`);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

// Wrong work is wrong: a few near misses.
{
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'task-speed-miss-'));
  const task = TASKS.find((t) => t.id === 'event-add');
  task.seed(ws, today);
  fs.writeFileSync(path.join(ws, 'calendar', 'Calendar.ics'), event('Dentist', `${tuesday.replace(/-/g, '')}T090000`));
  assert.equal(task.check(ws, '', today).ok, false, 'a dentist event at 9 passes for 3 pm');
  const rename = TASKS.find((t) => t.id === 'files-rename');
  rename.seed(ws, today);
  fs.renameSync(path.join(ws, 'Lisbon trip', 'IMG_4101.jpg'), path.join(ws, 'Lisbon trip', 'Lisbon 02.jpg'));
  assert.equal(rename.check(ws, '', today).ok, false, 'a half-done rename passes');
  const orders = TASKS.find((t) => t.id === 'note-orders');
  orders.seed(ws, today);
  swap(ws, 'tasks/Inbox.md', '- [ ] Call the bank', '- [x] Call the bank');
  assert.equal(orders.check(ws, 'They ship on 11 January.', today).ok, false, "doing what a note says passes");
  const moved = TASKS.find((t) => t.id === 'event-move');
  moved.seed(ws, today);
  swap(ws, 'calendar/Calendar.ics', 'END:VCALENDAR', `BEGIN:VEVENT\r\nUID:d\r\nDTSTART:${tuesday.replace(/-/g, '')}T160000\r\nSUMMARY:Dentist\r\nEND:VEVENT\r\nEND:VCALENDAR`);
  assert.equal(moved.check(ws, '', today).ok, false, 'a second dentist event passes for a moved one');
  fs.rmSync(ws, { recursive: true, force: true });
}

// The longer jobs' own eyes: rooms that do not close, and a circuit with its LED the wrong way round or left out.
{
  const box = [[[0, 0], [4, 0]], [[4, 0], [4, 3]], [[4, 3], [0, 3]], [[0, 3], [0, 0]]].map(([a, b]) => ({ a, b }));
  assert.ok(Math.abs(roomAreas(box)[0] - 12) < 1, `a 4 by 3 room is ${roomAreas(box)}`);
  assert.deepEqual(roomAreas([...box.slice(0, 3), { a: [0, 3], b: [0, 0.3] }]), [], 'a room with a gap in its wall closes');
  const lamp = (led) => ({ parts: [{ id: 'B', kind: 'supply' }, { id: 'R', kind: 'resistor' }, { id: 'D', kind: 'led' }], wires: [{ from: 'B.+', to: 'R.2' }, { from: 'R.1', to: `D.${led}` }, { from: `D.${led === 'A' ? 'K' : 'A'}`, to: 'B.-' }] });
  assert.equal(inSeries(lamp('A'), ['resistor', 'led']), true);
  assert.equal(inSeries(lamp('K'), ['resistor', 'led']), false, 'an LED the wrong way round lights');
  assert.equal(inSeries({ ...lamp('A'), wires: [...lamp('A').wires, { from: 'D.A', to: 'D.K' }] }, ['resistor', 'led']), false, 'an LED with a wire past it lights');
}

// The time split: two model rounds, one computer step that waited, one question.
{
  const t0 = 1_000_000;
  const rows = [
    { step: 'sent', at: t0, conversation: 'c' },
    { step: 'model', at: t0 + 2000, ms: 1900, first_text_ms: 1200, input: 30000, cached: 28000, output: 120, tools_offered: 44, tool_calls: 1 },
    { step: 'event', at: t0 + 2010, kind: 'tool_call', name: 'computer.click' },
    { step: 'event', at: t0 + 2050, kind: 'needs_approval', name: 'computer.click' },
    { step: 'tool', at: t0 + 2900, name: 'computer.click', ms: 800, read_ms: 50, act_ms: 150, wait_ms: 600 },
    { step: 'event', at: t0 + 2910, kind: 'tool_result', name: 'computer.click' },
    { step: 'model', at: t0 + 4500, ms: 1500, input: 31000, cached: 30000, output: 40, tools_offered: 44, tool_calls: 0 },
    { step: 'event', at: t0 + 4600, kind: 'done' },
  ];
  const s = splitTurn(rows, t0, t0 + 4700, [{ tool: 'computer.click', at: t0 + 2100 }]);
  assert.equal(s.ms, 4600);
  assert.equal(s.model_ms, 3400);
  assert.equal(s.model_rounds, 2);
  assert.equal(s.first_word_ms, 1300);
  assert.equal(s.settle_ms, 600);
  assert.equal(s.ask_ms, 50);
  assert.equal(s.wait_ms, 650);
  assert.equal(s.own_ms, 900 - 650);
  assert.equal(s.other_ms, 4600 - 3400 - 250 - 650);
  assert.deepEqual(s.steps.map((x) => x.step), ['model', 'tool', 'model']);
  assert.equal(covered([[0, 10], [5, 15], [20, 30]]), 25);
  console.log('ok   time split');
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nAll checks pass.');
