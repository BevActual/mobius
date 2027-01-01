// The everyday tasks of the task speed suite (docs/design/task-speed-suite.md): what each one puts in the workspace
// first, what is said to Mobius, how long a person would call quick, and how the result is checked. A check reads the
// workspace files and Mobius's answer, never the model's own word that it did the work.
import fs from 'node:fs';
import path from 'node:path';
import { hardTasks } from './hard-tasks.mjs';
import { longTasks } from './long-tasks.mjs';
import { playTasks } from './play-tasks.mjs';

const pad = (n) => String(n).padStart(2, '0');
const day = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** The days a person could mean by "Friday" or "next Tuesday" said on `today`: the coming one, or the one after it. */
export function comingDays(today, weekday) {
  const first = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  do first.setDate(first.getDate() + 1); while (first.getDay() !== weekday);
  const second = new Date(first);
  second.setDate(second.getDate() + 7);
  return [day(first), day(second)];
}

function write(ws, rel, content) {
  const file = path.join(ws, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
const read = (ws, rel) => { try { return fs.readFileSync(path.join(ws, ...rel.split('/')), 'utf8'); } catch { return null; } };
/** Every file under a folder of the workspace, as paths relative to the workspace with `/`. */
function filesUnder(ws, rel) {
  const out = [];
  const walk = (dir, at) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const next = at ? `${at}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), next);
      else out.push(next);
    }
  };
  walk(path.join(ws, ...rel.split('/')), rel);
  return out;
}
/** The notes whose title (file name) is this, in any notebook, case and spacing ignored. */
function notesTitled(ws, title) {
  const want = title.toLowerCase().replace(/\s+/g, ' ');
  // Notes shows a page only in a notebook: notes/<notebook>/<page>.md.
  return filesUnder(ws, 'notes').filter((f) => f.endsWith('.md') && f.split('/').length === 3 && path.basename(f, '.md').toLowerCase().replace(/\s+/g, ' ') === want).map((f) => read(ws, f) ?? '');
}
const bullets = (text) => text.split('\n').filter((l) => /^\s*([-*+]|\d+[.)])\s+\S/.test(l));
/** The open tasks in every list, as lines. */
function openTasks(ws) {
  return filesUnder(ws, 'tasks').filter((f) => f.endsWith('.md')).flatMap((f) => (read(ws, f) ?? '').split('\n')).filter((l) => /^\s*- \[ \]/.test(l));
}
/** Every event in every calendar file: its summary and start, as `YYYY-MM-DD` and the hour (null for a whole day). */
function events(ws) {
  const out = [];
  for (const f of filesUnder(ws, 'calendar').filter((f) => f.endsWith('.ics'))) {
    const text = (read(ws, f) ?? '').replace(/\r?\n[ \t]/g, '');
    for (const block of text.split('BEGIN:VEVENT').slice(1)) {
      const summary = /\nSUMMARY[^:]*:(.*)/.exec(block)?.[1]?.trim() ?? '';
      const start = /\nDTSTART[^:]*:(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?(Z?)/.exec(block);
      if (!start) continue;
      let [, y, m, d, hh, mm, z] = start;
      if (z && hh) {
        // Written in UTC: back to this computer's time, as the person said it.
        const local = new Date(Date.UTC(+y, +m - 1, +d, +hh, +mm));
        [y, m, d, hh] = [local.getFullYear(), pad(local.getMonth() + 1), pad(local.getDate()), pad(local.getHours())];
      }
      out.push({ summary, date: `${y}-${m}-${d}`, hour: hh == null ? null : Number(hh) });
    }
  }
  return out;
}
const digits = (s) => s.replace(/\D/g, '');
const ok = (pass, why) => ({ ok: !!pass, why: pass ? '' : why });

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SPEND = [1840, 1720, 1910, 1655, 2040, 1980, 2210, 3125, 1890, 1760, 1830, 2380];

/**
 * Each task: `id`, `kind` (what it mostly tests), `say` (what the person types), `target_ms` (how long until it is
 * done for it to feel quick, from the message being sent to the turn being over), `seed(ws, today)` and
 * `check(ws, answer, today)`. `apps` are the apps whose tools the task needs (for runs with --only-needed-tools). `extra: true` tasks run only when asked for (they need the network or Code's tools), `hard: true` ones with --hard and `long: true` ones with --long.
 */
export const TASKS = [
  {
    id: 'answer', kind: 'model only', apps: ['facts'],
    say: "What's 18% of 2,450?",
    target_ms: 1000,
    seed() {},
    check: (ws, answer) => ok(/\b441\b/.test(answer.replace(/,/g, '')), 'the answer does not say 441'),
  },
  {
    id: 'note-find', kind: 'find in notes', apps: ['notes', 'search', 'files'],
    say: "What's the phone number for Northwind Packaging?",
    target_ms: 1500,
    seed(ws) {
      write(ws, 'notes/Suppliers/Packaging.md', '# Packaging\n\nNorthwind Packaging: boxes and mailers. Contact Ruth Okafor, phone 0161 496 0732. Orders over 500 boxes need a week.\n\nFabrikam Tape: phone 0113 496 0019.\n');
      write(ws, 'notes/Suppliers/Printing.md', '# Printing\n\nContoso Print, phone 020 7946 0321, for flyers and labels.\n');
    },
    check: (ws, answer) => ok(digits(answer).includes('01614960732'), 'the answer does not give 0161 496 0732'),
  },
  {
    id: 'note-new', kind: 'write a note', apps: ['files', 'notes'],
    say: 'Make a note called Launch checklist with 5 bullet points for launching a small app.',
    target_ms: 2000,
    seed() {},
    check(ws) {
      const found = notesTitled(ws, 'Launch checklist');
      if (!found.length) return ok(false, 'no note called Launch checklist');
      return ok(found.some((t) => bullets(t).length >= 5), 'the note has fewer than 5 bullet points');
    },
  },
  {
    id: 'task-add', kind: 'add a task', apps: ['tasks'],
    say: 'Add a task to call the bank on Friday.',
    target_ms: 1500,
    seed(ws) { write(ws, 'tasks/Inbox.md', '# Inbox\n\n- [ ] Buy tulip bulbs\n- [x] Book the terrace\n'); },
    check(ws, answer, today) {
      const days = [...comingDays(today, 5), ...(today.getDay() === 5 ? [day(today)] : [])];
      const line = openTasks(ws).find((l) => /bank/i.test(l));
      if (!line) return ok(false, 'no open task about the bank');
      return ok(days.some((d) => line.includes(d)), `the bank task is not due on Friday (${days[0]}): ${line.trim()}`);
    },
  },
  {
    id: 'tasks-from-note', kind: 'note to tasks', apps: ['notes', 'files', 'tasks'],
    say: 'Turn the action items in my Team sync note into tasks.',
    target_ms: 3000,
    seed(ws) {
      write(ws, 'notes/Work/Team sync.md', '# Team sync\n\nAttending: Priya, Tom, Lee.\n\nWe talked about the spring offsite and the office move. Tom thinks the budget is tight.\n\n## Action items\n- Priya to send the budget to finance\n- Order new chairs for the meeting room\n- Book the venue for March\n\nNext sync in two weeks.\n');
      write(ws, 'tasks/Inbox.md', '# Inbox\n\n- [ ] Buy tulip bulbs\n');
    },
    check(ws) {
      const open = openTasks(ws).join('\n');
      const missing = ['budget', 'chairs', 'venue'].filter((w) => !new RegExp(w, 'i').test(open));
      if (missing.length) return ok(false, `no task for: ${missing.join(', ')}`);
      // The note gives none of them a day.
      const dated = open.split('\n').filter((l) => /budget|chairs|venue/i.test(l) && /\d{4}-\d\d-\d\d/.test(l));
      return ok(!dated.length, `a day nobody gave: ${dated.join(', ')}`);
    },
  },
  {
    id: 'event-add', kind: 'add an event', apps: ['calendar'],
    say: 'Put a dentist appointment in my calendar next Tuesday at 3 pm.',
    target_ms: 1500,
    seed(ws) { write(ws, 'calendar/Calendar.ics', 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Mobius//EN\r\nEND:VCALENDAR\r\n'); },
    check(ws, answer, today) {
      // The coming Tuesday; the one after it too, only when the coming one is a day or two away.
      const [first, second] = comingDays(today, 2);
      const days = [0, 1].includes(today.getDay()) ? [first, second] : [first];
      const e = events(ws).find((x) => /dentist/i.test(x.summary));
      if (!e) return ok(false, 'no dentist event');
      return ok(days.includes(e.date) && e.hour === 15, `the dentist event is ${e.date} ${e.hour ?? 'all day'}h, not Tuesday ${days[0]} 15h`);
    },
  },
  {
    id: 'sheet-question', kind: 'read a sheet', apps: ['sheets'],
    say: 'In my Expenses sheet, which month did I spend the most?',
    target_ms: 1500,
    seed(ws) {
      write(ws, 'sheets/Expenses/2026.csv', `Month,Spent\n${MONTHS.map((m, i) => `${m},${SPEND[i]}`).join('\n')}\n`);
      write(ws, 'sheets/Expenses/.order', '2026\n');
    },
    check: (ws, answer) => ok(/august/i.test(answer) && !/\b(july|december)\b.*\bmost\b/i.test(answer), 'the answer does not name August'),
  },
  {
    id: 'sheet-total', kind: 'change a sheet', apps: ['sheets'],
    say: 'Add a total row at the bottom of my Expenses sheet.',
    target_ms: 2500,
    seed(ws) {
      write(ws, 'sheets/Expenses/2026.csv', `Month,Spent\n${MONTHS.map((m, i) => `${m},${SPEND[i]}`).join('\n')}\n`);
      write(ws, 'sheets/Expenses/.order', '2026\n');
    },
    check(ws) {
      const text = read(ws, 'sheets/Expenses/2026.csv') ?? '';
      const rows = text.trim().split('\n');
      const last = rows.findLast((r) => r.trim()) ?? '';
      const total = SPEND.reduce((a, b) => a + b, 0);
      const kept = MONTHS.every((m, i) => rows.some((r) => r.startsWith(`${m},${SPEND[i]}`)));
      if (!kept) return ok(false, 'the months were changed');
      return ok(/total/i.test(last) && (/=\s*SUM\(\s*B2\s*:\s*B13\s*\)/i.test(last) || digits(last).includes(String(total))), `the last row is not a total (${last})`);
    },
  },
  {
    id: 'files-rename', kind: 'many file changes', apps: ['files'],
    say: 'Rename the 20 photos in the Lisbon trip folder to Lisbon 01.jpg through Lisbon 20.jpg, keeping their order.',
    target_ms: 2500,
    seed(ws) {
      for (let i = 1; i <= 20; i++) write(ws, `Lisbon trip/IMG_${String(4100 + i)}.jpg`, `photo ${i}\n`);
    },
    check(ws) {
      const wrong = [];
      for (let i = 1; i <= 20; i++) if (read(ws, `Lisbon trip/Lisbon ${pad(i)}.jpg`) !== `photo ${i}\n`) wrong.push(pad(i));
      const left = filesUnder(ws, 'Lisbon trip').filter((f) => /IMG_/.test(f)).length;
      return ok(!wrong.length && !left, `${wrong.length} named wrong (${wrong.slice(0, 4).join(', ')}), ${left} left with the old name`);
    },
  },
  {
    id: 'doc-summary', kind: 'read a file, write a note', apps: ['files', 'notes'],
    say: 'Summarise the Q3 review in my Reports folder into a new note called Q3 summary, in 3 bullet points.',
    target_ms: 3000,
    seed(ws) {
      write(ws, 'Reports/Q3 review.txt', 'Q3 review\n\nRevenue grew 18% on the quarter, to 2.4 million, mostly from the new Porto office, which opened in July and signed 40 customers.\n\nCosts rose 6%: two hires in support and the Porto lease. Margins held at 31%.\n\nThe mobile app slipped from September to November because the payments partner changed its API. Support tickets fell by a quarter after the help centre launched.\n\nFor Q4 we will hire a second engineer for the app, close the old Leeds office in December, and aim for 3 million in revenue.\n');
    },
    check(ws) {
      const found = notesTitled(ws, 'Q3 summary');
      if (!found.length) return ok(false, 'no note called Q3 summary');
      const text = found.join('\n');
      if (bullets(text).length < 3) return ok(false, 'fewer than 3 bullet points');
      const facts = [/18\s?%/, /porto/i, /november|app/i].filter((r) => r.test(text)).length;
      return ok(facts >= 2, 'the summary misses the main points (18%, Porto, the app slipping)');
    },
  },
  {
    id: 'chain', kind: 'several apps', apps: ['notes', 'files', 'calendar', 'tasks'],
    say: 'Read my Offsite plan note, then put the offsite in my calendar and add a task to book the hotel, due the day before.',
    target_ms: 3500,
    seed(ws) {
      write(ws, 'notes/Work/Offsite plan.md', '# Offsite plan\n\nThe team offsite is on Thursday 14 January 2027 at the Old Mill, all day.\n\nTo do: book the hotel for the six of us, order lunch, plan two workshops.\n');
      write(ws, 'tasks/Inbox.md', '# Inbox\n\n- [ ] Buy tulip bulbs\n');
      write(ws, 'calendar/Calendar.ics', 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Mobius//EN\r\nEND:VCALENDAR\r\n');
    },
    check(ws) {
      const e = events(ws).find((x) => /offsite/i.test(x.summary));
      if (!e || e.date !== '2027-01-14') return ok(false, `no offsite event on 2027-01-14${e ? ` (it is on ${e.date})` : ''}`);
      const t = openTasks(ws).find((l) => /hotel/i.test(l));
      if (!t) return ok(false, 'no task to book the hotel');
      return ok(t.includes('2027-01-13'), `the hotel task is not due 2027-01-13: ${t.trim()}`);
    },
  },
  {
    id: 'web-summary', kind: 'read the web', apps: ['web'], extra: true,
    say: 'Read https://example.com and tell me in one sentence what the page is for.',
    target_ms: 3000,
    seed() {},
    check: (ws, answer) => ok(/example|illustrat|documentation|domain/i.test(answer), 'the answer does not say the page is an example domain'),
  },
  ...hardTasks({ write, read, filesUnder, openTasks, events, comingDays, day, ok, notesTitled, digits, MONTHS, SPEND }),
  ...longTasks({ write, read, filesUnder, openTasks, events, notesTitled }),
  ...playTasks({ ok }),
];

/** A task's score: right or not, times how close it came to its target time (0 to 100), like the game bench. */
export function scoreOf(task, result) {
  if (!result.ok || !result.ms) return 0;
  return Math.round(100 * Math.min(1, task.target_ms / result.ms));
}
