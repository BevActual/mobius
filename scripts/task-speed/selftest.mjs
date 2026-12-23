#!/usr/bin/env node
// Checks the suite's own checks, with no Mobius and no model: each task's check must fail on the seeded files with no
// answer, and pass once a person has done the task by hand (`done` below). Also checks the time split on made-up rows.
//   node scripts/task-speed/selftest.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TASKS, comingDays, scoreOf } from './tasks.mjs';
import { covered, splitTurn } from './split.mjs';

const today = new Date();
const [friday] = comingDays(today, 5);
const [tuesday] = comingDays(today, 2);
const add = (ws, rel, text) => { const f = path.join(ws, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, text); };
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
  'web-summary': () => 'It is an example domain for use in documentation.',
};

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
  fs.rmSync(ws, { recursive: true, force: true });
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
