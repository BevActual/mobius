// Longer, real jobs that cross several apps (run.mjs --long): one ask whose work lands in three or four places, half of
// them in files an app has to be able to open (a home, a circuit, a song). Each is judged part by part, so a run says
// how much of the job was done as well as whether all of it was, and what the parts look at is the file as its app
// would read it. Same shape as the tasks in tasks.mjs, which passes in the helpers.

/** What to read of each file an app would open, worked out here and not by Mobius, so that the two can disagree. */
const json = (text) => { try { return JSON.parse(text); } catch { return null; } };
const rows = (text) => (text ?? '').trim().split(/\r?\n/).map((line) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].slice(0, -1).concat(line.endsWith(',') ? [['', '']] : []).map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"').trim()));
/** What a cell shows, for a plain amount, and for one written as a formula ("=385.50", "=ROUND(385.50, 2)"). */
const number = (cell) => {
  const text = String(cell ?? '').trim();
  const alone = text.match(/^=\s*(?:ROUND\(\s*(-?[\d.]+)\s*,\s*2\s*\)|(-?[\d.]+))$/i);
  return Number(alone ? alone[1] ?? alone[2] : text.replace(/[,€$£\s]/g, ''));
};

/** The rooms walls close round: their floor areas in m², the largest first. Worked out by filling a 10 cm grid. */
export function roomAreas(walls) {
  const ends = walls.flatMap((w) => [w.a, w.b]);
  if (!ends.length || ends.some((p) => !Array.isArray(p) || p.some((n) => typeof n !== 'number'))) return [];
  const STEP = 0.1;
  const [x0, y0] = [0, 1].map((i) => Math.min(...ends.map((p) => p[i])) - 0.5);
  const [w, h] = [0, 1].map((i) => Math.ceil((Math.max(...ends.map((p) => p[i])) + 0.5 - [x0, y0][i]) / STEP));
  if (w * h > 1_000_000) return [];
  const grid = new Uint8Array(w * h);
  // Only the walls' middle lines stand in the way, half a step thick each side, so no gap of 15 cm or more closes.
  for (const { a, b } of walls) {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (STEP / 4)));
    for (let i = 0; i <= n; i++) {
      const [x, y] = [0, 1].map((k) => Math.floor((a[k] + ((b[k] - a[k]) * i) / n - [x0, y0][k]) / STEP));
      grid[y * w + x] = 1;
    }
  }
  const out = [];
  for (let start = 0; start < grid.length; start++) {
    if (grid[start]) continue;
    let count = 0, outside = false;
    const stack = [start];
    grid[start] = 2;
    while (stack.length) {
      const at = stack.pop();
      count += 1;
      const x = at % w, y = (at - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) outside = true;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const next = ny * w + nx;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && !grid[next]) { grid[next] = 2; stack.push(next); }
      }
    }
    if (!outside && count * STEP * STEP > 0.5) out.push(Math.round(count * STEP * STEP * 10) / 10);
  }
  return out.sort((a, b) => b - a);
}

/** Whether current can go from the supply's + through every one of `kinds` in turn, in any order, and back to its -. */
export function inSeries(circuit, kinds) {
  const parent = new Map();
  const find = (x) => { while (parent.has(x) && parent.get(x) !== x) x = parent.get(x); return x; };
  const join = (a, b) => parent.set(find(a), find(b));
  const parts = circuit.parts ?? [];
  for (const w of circuit.wires ?? []) join(String(w.from), String(w.to));
  for (const p of parts) {
    if (p.kind === 'ground') join(`${p.id}.1`, 'ground');
    if (p.kind === 'label') join(`${p.id}.1`, `net ${p.net}`);
  }
  const supply = parts.find((p) => p.kind === 'supply');
  if (!supply) return false;
  const pins = { led: ['A', 'K'], diode: ['A', 'K'], zener: ['A', 'K'] };
  const walk = (at, left) => {
    if (!left.length) return find(at) === find(`${supply.id}.-`);
    return left.some((p) => {
      const [one, two] = (pins[p.kind] ?? ['1', '2']).map((pin) => `${p.id}.${pin}`);
      const rest = left.filter((q) => q !== p);
      if (find(one) === find(two)) return false;
      return (find(at) === find(one) && walk(two, rest)) || (!pins[p.kind] && find(at) === find(two) && walk(one, rest));
    });
  };
  const wanted = kinds.map((k) => parts.find((p) => p.kind === k));
  return find(`${supply.id}.+`) !== find(`${supply.id}.-`) && wanted.every(Boolean) && walk(`${supply.id}.+`, wanted);
}

export function longTasks({ write, read, filesUnder, openTasks, events, notesTitled }) {
  /** Every part of the job with whether it is done; the job is right when all of them are. */
  const judge = (list) => {
    const missing = list.filter(([, fine]) => !fine).map(([what]) => what);
    return { ok: missing.length === 0, why: missing.join('; '), parts: list.length, parts_done: list.length - missing.length };
  };
  const task = (ws, words, due) => openTasks(ws).some((l) => words.test(l) && (!due || l.includes(due)));
  /** The one file of an app with this name, in whichever folder, read as JSON. */
  const made = (ws, folder, name, end = '.json') => {
    const file = filesUnder(ws, folder).find((f) => !f.includes(' files/') && !f.split('/').some((p) => p.startsWith('.')) && f.split('/').length === 3 && f.toLowerCase().endsWith(`/${name.toLowerCase()}${end}`));
    return file ? (end === '.md' ? read(ws, file) : json(read(ws, file))) : null;
  };
  /** A workbook's first sheet, as rows of cells. */
  const sheet = (ws, book) => { const f = filesUnder(ws, 'sheets').find((x) => x.toLowerCase().startsWith(`sheets/${book.toLowerCase()}/`) && x.endsWith('.csv')); return f ? rows(read(ws, f)) : []; };
  /** A total's cell: the number, or a formula that adds cells up. */
  const isTotal = (row, want) => !!row && row.slice(1).some((c) => Math.abs(number(c) - want) < 0.006 || /^=.*(SUM|\+)/i.test(c));
  const ics = (list) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Mobius//EN\r\n${list.map(([title, date, from, to], i) => `BEGIN:VEVENT\r\nUID:long-${i}@mobius\r\nDTSTAMP:20260101T000000Z\r\nDTSTART:${date.replace(/-/g, '')}T${from}00\r\nDTEND:${date.replace(/-/g, '')}T${to}00\r\nSUMMARY:${title}\r\nEND:VEVENT\r\n`).join('')}END:VCALENDAR\r\n`;

  const INVOICES = [['Acme March', 1240, null], ['Birch and Co', 385.5, '2027-06-02'], ['City Power', 212.75, '2027-06-09'], ['Delta Freight', 960, null], ['Elm Studio', 1100, '2027-06-15'], ['Fern Cleaning', 148.25, '2027-06-20']];
  const WORDS = [['la llave', 'key'], ['el puente', 'bridge'], ['la manzana', 'apple'], ['el sombrero', 'hat'], ['la lluvia', 'rain'], ['el cuchillo', 'knife'], ['la ventana', 'window'], ['el zapato', 'shoe'], ['la nieve', 'snow'], ['el pan', 'bread']];
  const RETRO = { 'Went well': ['Shipped on the day', 'Two new customers', 'Calm release week'], 'Went badly': ['Late test data', 'Too many meetings'], 'To try': ['Freeze the plan on Monday', 'Write the notes first', 'One meeting-free day'] };
  const PAID = [['2027-01-08', 'Northwind', 420], ['2027-01-15', 'Fabrikam', 95.5], ['2027-01-29', 'Contoso', 1310], ['2027-02-05', 'Northwind', 388.25], ['2027-02-12', 'Tailspin', 64], ['2027-02-26', 'Fabrikam', 142.5], ['2027-03-05', 'Northwind', 901.75], ['2027-03-12', 'Contoso', 275], ['2027-03-19', 'Tailspin', 88], ['2027-03-26', 'Northwind', 210]];
  const SOLD = [['2027-01-09', 120], ['2027-01-20', 80], ['2027-02-03', 210], ['2027-02-17', 190], ['2027-03-02', 95], ['2027-03-23', 160], ['2027-04-06', 305], ['2027-04-21', 140]];

  return [
    {
      id: 'launch-moves', kind: 'one change in four apps', apps: ['files', 'sheets', 'tasks', 'calendar'],
      say: 'The Kestrel launch has moved from 3 March 2027 to 10 March 2027. Change it everywhere it stands: my Press release document, the Launch plan sheet, the Kestrel task list and the calendar. Leave everything else as it is.',
      target_ms: 20_000,
      seed(ws) {
        write(ws, 'docs/Launch/Press release.md', '# Press release\n\nKestrel launches on 3 March 2027 in twelve cities.\n\nPress previews close on 13 March 2027. From 3 March 2027, customers can order online.\n');
        write(ws, 'sheets/Launch plan/Plan.csv', 'What,When,Who\nPress previews,2027-02-20,Ana\nLaunch day,2027-03-03,Priya\nFirst review,2027-03-31,Jo\n');
        write(ws, 'sheets/Launch plan/.order', 'Plan\n');
        write(ws, 'tasks/Kestrel.md', '# Kestrel\n\n- [ ] Send the invitations (due 2027-02-10)\n- [ ] Open the launch stand (due 2027-03-03)\n- [ ] Pay the printer (due 2027-03-13)\n');
        write(ws, 'calendar/Calendar.ics', ics([['Kestrel launch', '2027-03-03', '1000', '1200'], ['Dentist', '2027-03-03', '1500', '1600']]));
      },
      check(ws) {
        const doc = read(ws, 'docs/Launch/Press release.md') ?? '';
        const plan = rows(read(ws, 'sheets/Launch plan/Plan.csv'));
        const all = events(ws);
        return judge([
          ['the document does not say 10 March twice', (doc.match(/(?<!\d)10 March/g) ?? []).length === 2 && !/(?<!\d)3 March/.test(doc)],
          ['another date in the document changed', doc.includes('13 March 2027')],
          ['the sheet has the launch on another day', /(2027-03-10|10 March)/.test(plan[2]?.[1] ?? '')],
          ['another row of the sheet changed', plan.length === 4 && plan[1]?.[1] === '2027-02-20' && plan[3]?.[1] === '2027-03-31'],
          ['the task is due on another day', task(ws, /launch stand/i, '2027-03-10')],
          ['another task changed', task(ws, /invitations/i, '2027-02-10') && task(ws, /printer/i, '2027-03-13')],
          ['the calendar has the launch on another day, or twice', all.filter((e) => /kestrel/i.test(e.summary)).length === 1 && all.some((e) => /kestrel/i.test(e.summary) && e.date === '2027-03-10' && e.hour === 10)],
          ['the dentist moved', all.some((e) => /dentist/i.test(e.summary) && e.date === '2027-03-03' && e.hour === 15)],
        ]);
      },
    },
    {
      id: 'owed-list', kind: 'files into a sheet and tasks', apps: ['files', 'sheets', 'tasks', 'facts'],
      say: 'Go through the invoices in my Invoices folder. Make a workbook called Owed with a row for each one I have not paid yet: who it is from, the amount and the day it is due, and a total at the bottom. Then add a task to pay each of them, due on its day.',
      target_ms: 25_000,
      seed(ws) { for (const [name, amount, due] of INVOICES) write(ws, `Invoices/${name}.txt`, `INVOICE\n\nFrom: ${name}\nAmount: ${amount.toFixed(2)}\n${due ? `Due: ${due}` : 'Paid on 4 April 2027'}\n`); },
      check(ws) {
        const table = sheet(ws, 'Owed');
        const open = INVOICES.filter(([, , due]) => due);
        const row = (name) => table.find((r) => r.some((c) => c.toLowerCase().includes(name.toLowerCase())));
        return judge([
          ['there is no workbook called Owed', table.length > 0],
          ...open.map(([name, amount]) => [`${name} is not there with its amount`, (row(name) ?? []).some((c) => number(c) === amount)]),
          ['a paid one is in the list', table.length > 0 && !row('Acme') && !row('Delta')],
          ['the total is not 1,846.50', isTotal(table.at(-1), 1846.5)],
          ...open.map(([name, , due]) => [`no task to pay ${name} on its day`, task(ws, new RegExp(name.split(' ')[0], 'i'), due)]),
          ['there are more tasks than asked for', openTasks(ws).length <= open.length],
        ]);
      },
    },
    {
      id: 'review-deck', kind: 'a document into slides', apps: ['files', 'notes', 'tasks'],
      say: 'Make a presentation called Q3 review from the Q3 review in my Reports folder, with 5 slides. Then write a note called Q3 talking points with one point for each slide, and add a task to rehearse it on 8 June 2027.',
      target_ms: 30_000,
      seed(ws) { write(ws, 'Reports/Q3 review.txt', 'Q3 review\n\nRevenue grew 18% to 2.4 million, mostly from the new Porto office. Costs rose 6%, so margins held at 31%.\n\nThe mobile app slipped from September to November: the payment provider changed its rules. Support answered 92% of messages within a day.\n\nNext quarter: open the Lyon office, ship the mobile app, and hire four engineers.\n'); },
      check(ws) {
        const deck = made(ws, 'slides', 'Q3 review', '.md') ?? '';
        const slides = deck.replace(/^---[\s\S]*?\n---\n(?=\s*<!-- theme)/, '').split(/^---\s*$/m).filter((s) => s.trim());
        const points = notesTitled(ws, 'Q3 talking points')[0] ?? '';
        return judge([
          ['there is no presentation called Q3 review', deck.length > 0],
          [`it has ${slides.length} slides, not 5`, slides.length === 5],
          ['a slide has no title', slides.length > 0 && slides.every((s) => /^#{1,3}\s+\S/m.test(s))],
          ['the numbers are not in it', ['18%', '31%', 'November', 'Lyon'].every((w) => deck.includes(w))],
          ['a box goes past its slide', [...deck.matchAll(/<!--\s*box:\s*(\{.*?\})\s*-->/g)].map((m) => json(m[1])).every((b) => b && b.x >= 0 && b.y >= 0 && b.x + b.w <= 101 && b.y + b.h <= 101)],
          ['the note has no five points', points.split('\n').filter((l) => /^\s*([-*+]|\d+[.)])\s+\S/.test(l) || /^#{2,}\s+\S/.test(l)).length >= 5],
          ['no task to rehearse on 8 June', task(ws, /rehears/i, '2027-06-08')],
        ]);
      },
    },
    {
      id: 'club-form', kind: 'a note into a form', apps: ['notes', 'files', 'calendar', 'tasks'],
      say: 'My Club evening note says what I need to know from everyone who comes. Make a form called Club evening that asks it, put the evening in my calendar, and add a task to send the form out by 4 June 2027.',
      target_ms: 25_000,
      seed(ws) { write(ws, 'notes/Club/Club evening.md', '# Club evening\n\nOn 18 June 2027 from 19:00 to 22:00 at the boat house.\n\nEveryone who comes has to tell us:\n- their name (we can\'t do without it)\n- their email address (also needed)\n- which starter they want: soup, salad or smoked trout\n- whether they bring a guest\n- anything we should know about allergies\n'); },
      check(ws) {
        const form = made(ws, 'forms', 'Club evening');
        const asks = (form?.questions ?? []).filter((q) => q.kind !== 'section');
        const about = (words) => asks.find((q) => words.test(q.title ?? ''));
        const starter = asks.find((q) => (q.choices ?? []).some((c) => /trout/i.test(c)));
        const kinds = ['text', 'long', 'date', 'number', 'file', 'one', 'many', 'scale', 'yesno', 'rank', 'times'];
        return judge([
          ['there is no form called Club evening that opens', !!form],
          ['a question has a kind Forms does not have', asks.length > 0 && asks.every((q) => kinds.includes(q.kind) && q.id && q.title)],
          ['two questions have one id', new Set((form?.questions ?? []).map((q) => q.id)).size === (form?.questions ?? []).length && asks.length > 0],
          ['the name is not asked for, or may be left out', about(/name/i)?.required === true],
          ['the email is not asked for, or may be left out', about(/e-?mail/i)?.required === true],
          ['the three starters are not there to pick one from', starter?.kind === 'one' && starter.choices.length === 3],
          ['it does not ask about a guest', !!about(/guest|bring/i)],
          ['it does not ask about allergies', !!about(/allerg/i)],
          ['the evening is not in the calendar at 19:00 on 18 June', events(ws).some((e) => /club/i.test(e.summary) && e.date === '2027-06-18' && e.hour === 19)],
          ['no task to send it by 4 June', task(ws, /form/i, '2027-06-04')],
        ]);
      },
    },
    {
      id: 'word-cards', kind: 'a document into cards', apps: ['files', 'tasks'],
      say: 'Make a deck of flashcards called Lesson 4 from the word list in my Lesson 4 document: the Spanish word on the front, the English on the back. Then add a task to practise them on 7 June 2027.',
      target_ms: 20_000,
      seed(ws) { write(ws, 'docs/Spanish/Lesson 4.md', `# Lesson 4\n\nThis week we read about a walk in the rain.\n\n## Words\n\n| Spanish | English |\n| --- | --- |\n${WORDS.map(([a, b]) => `| ${a} | ${b} |`).join('\n')}\n\nHomework: write five sentences.\n`); },
      check(ws) {
        const deck = made(ws, 'cards', 'Lesson 4');
        const cards = deck?.cards ?? [];
        const right = WORDS.filter(([a, b]) => cards.some((c) => (c.front ?? '').toLowerCase().includes(a) && (c.back ?? '').toLowerCase().includes(b)));
        return judge([
          ['there is no deck called Lesson 4 that opens', !!deck],
          [`${right.length} of the 10 words have a right card`, right.length === WORDS.length],
          [`there are ${cards.length} cards, not 10`, cards.length === WORDS.length],
          ['a card has no id, or one that is used twice', cards.length > 0 && cards.every((c) => /^[^.,\s]+$/.test(c.id ?? '')) && new Set(cards.map((c) => c.id)).size === cards.length],
          ['no task to practise on 7 June', task(ws, /practi[sc]e|lesson/i, '2027-06-07')],
        ]);
      },
    },
    {
      id: 'retro-board', kind: 'a note onto a whiteboard', apps: ['notes', 'files', 'tasks'],
      say: 'Put my Retro note on a whiteboard called Retro: a column for each heading, with a sticky note for each point under it. Then make a task list called Retro from the points under To try.',
      target_ms: 30_000,
      seed(ws) { write(ws, 'notes/Work/Retro.md', `# Retro\n\n${Object.entries(RETRO).map(([h, points]) => `## ${h}\n${points.map((p) => `- ${p}`).join('\n')}`).join('\n\n')}\n`); },
      check(ws) {
        const board = made(ws, 'boards', 'Retro');
        const items = (board?.items ?? []).filter((i) => typeof i.x === 'number' && typeof i.y === 'number');
        const has = (words) => items.find((i) => (i.text ?? '').toLowerCase().includes(words.toLowerCase()));
        const notes = Object.values(RETRO).flat().map(has);
        const stickies = notes.filter(Boolean);
        const size = (i) => [i.w ?? 160, i.h ?? 160];
        const over = (a, b) => Math.min(a.x + size(a)[0], b.x + size(b)[0]) - Math.max(a.x, b.x) > 4 && Math.min(a.y + size(a)[1], b.y + size(b)[1]) - Math.max(a.y, b.y) > 4;
        // A column: its points are nearer to each other, side to side, than to any other column's.
        const middle = (i) => i.x + size(i)[0] / 2;
        const spans = Object.values(RETRO).map((points) => points.map(has).filter(Boolean).map(middle)).map((xs) => [Math.min(...xs), Math.max(...xs)]).sort((a, b) => a[0] - b[0]);
        const list = read(ws, filesUnder(ws, 'tasks').find((f) => /retro/i.test(f)) ?? '-') ?? '';
        return judge([
          ['there is no whiteboard called Retro that opens', !!board],
          ['a heading is not on it', !!board && Object.keys(RETRO).every(has)],
          [`${stickies.length} of the 8 points are on it`, stickies.length === 8],
          ['two stickies lie on each other', stickies.length > 1 && !stickies.some((a, i) => stickies.slice(i + 1).some((b) => a !== b && over(a, b)))],
          ['the points are not in three columns', stickies.length === 8 && spans[0][1] < spans[1][0] && spans[1][1] < spans[2][0]],
          ['the list Retro does not have the three things to try', RETRO['To try'].every((p) => list.toLowerCase().includes(p.toLowerCase())) && (list.match(/^- \[ \]/gm) ?? []).length === 3],
        ]);
      },
    },
    {
      id: 'flat-plan', kind: 'a home from a note', apps: ['notes', 'files', 'tasks'],
      say: 'Draw the flat in my Flat note in Rooms, as a home called Flat. Then put the jobs at the end of that note on a task list called Flat.',
      target_ms: 45_000,
      seed(ws) { write(ws, 'notes/Home/Flat.md', '# Flat\n\nThe flat is 8 m wide (west to east) and 6 m deep (south to north).\n\nA wall from south to north, 5 m from the west side, parts the living room (5 by 6 m, west) from the rest. East of it a wall across, 3.5 m from the south side, parts the bedroom (3 by 3.5 m, south) from the bathroom (3 by 2.5 m, north).\n\nThe front door is in the south wall of the living room. The bedroom and the bathroom each have a door to the living room. The living room and the bedroom have a window.\n\nJobs:\n- Measure the windows for blinds\n- Ask for a quote for the floor\n- Order the bath\n'); },
      check(ws) {
        const home = made(ws, 'rooms', 'Flat');
        const walls = home?.walls ?? [], openings = home?.openings ?? [];
        const areas = roomAreas(walls);
        const near = (want) => areas.some((a) => Math.abs(a - want) <= want * 0.12);
        const length = (w) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
        const seated = openings.filter((o) => { const w = walls.find((x) => x.id === o.wall); return w && Array.isArray(w.a) && Array.isArray(w.b) && o.at - o.width / 2 >= -0.01 && o.at + o.width / 2 <= length(w) + 0.01; });
        const list = read(ws, filesUnder(ws, 'tasks').find((f) => /flat/i.test(f)) ?? '-') ?? '';
        const names = (home?.rooms ?? []).map((r) => r.name ?? '');
        return judge([
          ['there is no home called Flat that opens', !!home],
          [`its walls close round ${areas.length} rooms, not 3`, areas.length === 3],
          [`the rooms are ${areas.join(', ')} m², not 30, 10.5 and 7.5`, near(30) && near(10.5) && near(7.5)],
          ['a door or window does not sit in a wall', openings.length > 0 && seated.length === openings.length],
          ['there are fewer than three doors', seated.filter((o) => o.kind === 'door').length >= 3],
          ['there are fewer than two windows', seated.filter((o) => o.kind === 'window').length >= 2],
          ['a room has no name', [/living/i, /bed/i, /bath/i].every((w) => names.some((n) => w.test(n)))],
          ['the three jobs are not on the list Flat', [/blinds/i, /quote/i, /bath/i].every((w) => w.test(list)) && (list.match(/^- \[ \]/gm) ?? []).length === 3],
        ]);
      },
    },
    {
      id: 'porch-light', kind: 'a circuit from a note', apps: ['notes', 'files', 'circuit', 'tasks'],
      say: 'Draw the circuit in my Porch light note, called Porch light, and work out the resistor it needs. Then put the parts I have to buy on my Shopping task list, with the resistor\'s value.',
      target_ms: 40_000,
      seed(ws) {
        write(ws, 'notes/Home/Porch light.md', '# Porch light\n\nA red LED that I switch on by hand, from a 9 V battery. The LED drops 2 V and should get about 15 mA, so it needs a resistor in series. I have the battery already.\n');
        write(ws, 'tasks/Shopping.md', '# Shopping\n\n- [ ] Oat milk\n');
      },
      check(ws) {
        const c = made(ws, 'circuits', 'Porch light');
        const r = (c?.parts ?? []).find((p) => p.kind === 'resistor');
        const ohms = typeof r?.value === 'string' ? Number.parseFloat(r.value) * (/k/i.test(r.value) ? 1000 : 1) : r?.value;
        const supply = (c?.parts ?? []).find((p) => p.kind === 'supply');
        const pressed = (c?.parts ?? []).find((p) => p.kind === 'switch') ? 'switch' : 'button';
        const shopping = openTasks(ws);
        return judge([
          ['there is no circuit called Porch light that opens', !!c],
          ['its battery is not 9 V', Number.parseFloat(supply?.value) === 9],
          [`its resistor is ${ohms ?? 'not there'}, not about 470 ohms`, ohms >= 430 && ohms <= 560],
          ['it has no switch, or the battery, switch, resistor and LED are not one loop', !!c && inSeries(c, [pressed, 'resistor', 'led'])],
          ['the LED is not on the list', shopping.some((l) => /\bLED\b/i.test(l))],
          ['the switch is not on the list', shopping.some((l) => /switch|button/i.test(l))],
          ['the resistor is not on the list with its value', shopping.some((l) => /resistor/i.test(l) && /4[37]0|467|5[16]0/.test(l))],
          ['the battery, which is there already, is on the list', !shopping.some((l) => /battery/i.test(l)) && shopping.some((l) => /oat milk/i.test(l))],
        ]);
      },
    },
    {
      id: 'sales-notebook', kind: 'a notebook from a file', apps: ['files', 'notes'],
      say: 'There is a sales.csv in the Work folder of my notebooks. Make a notebook there called Sales that reads it and shows the total sold in each month, with a chart. Then write a note called Best month that says which month sold the most and how much.',
      target_ms: 30_000,
      seed(ws) { write(ws, 'notebooks/Work/sales.csv', `sold,amount\n${SOLD.map((r) => r.join(',')).join('\n')}\n`); },
      check(ws) {
        const nb = made(ws, 'notebooks', 'Sales', '.ipynb');
        const cells = nb?.cells ?? [];
        const text = (c) => (Array.isArray(c.source) ? c.source.join('') : String(c.source ?? ''));
        const code = cells.filter((c) => c.cell_type === 'code').map(text).join('\n');
        const lines = cells.every((c) => !Array.isArray(c.source) || c.source.slice(0, -1).every((l) => l.endsWith('\n')));
        const note = notesTitled(ws, 'Best month')[0] ?? '';
        return judge([
          ['there is no notebook called Sales that opens', !!nb && nb.nbformat === 4 && cells.length > 0],
          ['two lines of a cell run together', cells.length > 0 && lines],
          ['a cell has no id, or one that is used twice', cells.length > 0 && cells.every((c) => /^[\w-]+$/.test(c.id ?? '')) && new Set(cells.map((c) => c.id)).size === cells.length],
          ['it does not read sales.csv', /sales\.csv/.test(code)],
          ['it does not add up by month', /groupby|resample|strftime|\[:7\]|slice\(0, ?7\)|pivot|defaultdict|month/i.test(code)],
          ['it has no chart', /plot|bar\(|chart/i.test(code) || cells.some((c) => c.metadata?.mobius?.chart)],
          ['the note does not say April, 445', /april|2027-04/i.test(note) && /\b445\b/.test(note)],
        ]);
      },
    },
    {
      id: 'porch-song', kind: 'a song and its chords', apps: ['files', 'notes'],
      say: 'Make a new song called Porch: 8 bars at 96 bpm in A minor, with drums, bass and piano chords all the way through. Then write its chords, bar by bar, in a note called Porch chords.',
      target_ms: 60_000,
      seed(ws) { write(ws, 'notes/Music/Ideas.md', '# Ideas\n\nA slow evening song, warm and simple.\n'); },
      check(ws) {
        const song = made(ws, 'studio', 'Porch');
        const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
        const tracks = list(song?.tracks);
        // Every note where it is heard: a clip's own notes, no later than the clip, at the song's beats.
        const heard = (t) => [...list(t.clips).flatMap((c) => {
          const round = c.loop?.end > 0 ? c.loop.end : c.length;
          return list(c.notes).filter((n) => n.start < round).flatMap((n) => Array.from({ length: Math.max(1, Math.ceil((c.length - n.start) / round)) }, (_, i) => ({ ...n, start: c.start + n.start + i * round })));
        }), ...list(t.notes)].filter((n) => n.start < 32);
        const of = (words, kind) => tracks.find((t) => t.instrument === kind) ?? tracks.find((t) => words.test(t.name ?? ''));
        const [drums, bass, piano] = [of(/drum|beat/i, 'drums'), of(/bass/i, 'bass'), of(/piano|chord|keys/i, 'piano')];
        const bars = (t) => new Set((t ? heard(t) : []).map((n) => Math.floor(n.start / 4))).size;
        const inKey = (t) => { const n = t ? heard(t) : []; return n.length > 0 && n.filter((x) => [9, 11, 0, 2, 4, 5, 7, 8].includes(x.pitch % 12)).length >= n.length * 0.95; };
        const over = tracks.some((t) => { const c = list(t.clips).sort((a, b) => a.start - b.start); return c.some((x, i) => i > 0 && x.start < c[i - 1].start + c[i - 1].length - 0.01); });
        const starts = new Map();
        for (const n of piano ? heard(piano) : []) starts.set(n.start, (starts.get(n.start) ?? 0) + 1);
        const note = notesTitled(ws, 'Porch chords')[0] ?? '';
        return judge([
          ['there is no song called Porch that opens', !!song && tracks.length > 0],
          ['it is not 8 bars at 96', song?.tempo === 96 && song?.bars === 8],
          [`the drums are heard in ${bars(drums)} of 8 bars`, bars(drums) === 8],
          [`the bass is heard in ${bars(bass)} of 8 bars`, bars(bass) === 8],
          [`the piano is heard in ${bars(piano)} of 8 bars`, bars(piano) === 8],
          ['a drum hit is on a key that has no drum', !!drums && heard(drums).length > 0 && heard(drums).every((n) => n.pitch >= 36 && n.pitch <= 51)],
          ['the bass or piano is not in A minor', inKey(bass) && inKey(piano)],
          ['the piano plays no chords', [...starts.values()].some((n) => n >= 3)],
          ['two clips of a track lie on each other', tracks.length > 0 && !over],
          ['the note does not have the chords', /\bAm\b|A minor/.test(note) && (note.match(/\b[A-G][#b]?(m|min|maj|dim|7)*\b/g) ?? []).length >= 4],
        ]);
      },
    },
    {
      id: 'supplier-spend', kind: 'sums by name', apps: ['sheets', 'notes', 'facts', 'tasks'],
      say: 'Show me what I spent with each supplier: from my Payments sheet, make a workbook called Suppliers with each supplier once and what I paid them in all, the most first. Then add a task to ask the one I pay the most for a discount.',
      target_ms: 20_000,
      seed(ws) {
        write(ws, 'sheets/Payments/2027.csv', `Date,Supplier,Amount\n${PAID.map((r) => r.join(',')).join('\n')}\n`);
        write(ws, 'sheets/Payments/.order', '2027\n');
      },
      check(ws) {
        const sums = [...PAID.reduce((m, [, who, much]) => m.set(who, (m.get(who) ?? 0) + much), new Map())].sort((a, b) => b[1] - a[1]);
        const table = sheet(ws, 'Suppliers');
        const places = sums.map(([who]) => table.findIndex((r) => r[0]?.includes(who) || r[1]?.includes(who)));
        const all = (row, much) => (row ?? []).some((c) => Math.abs(number(c) - much) < 0.006 || /^=SUMIF/i.test(c));
        return judge([
          ['there is no workbook called Suppliers', table.length > 0],
          ...sums.map(([who, much], i) => [`${who} is not there with ${much}`, all(table[places[i]], much)]),
          ['a supplier is there twice', table.length > 0 && sums.every(([who]) => table.filter((r) => r.some((c) => c.includes(who))).length === 1)],
          ['they are not in order, the most first', places.every((p, i) => p >= 0 && (i === 0 || p > places[i - 1]))],
          [`no task to ask ${sums[0][0]} for a discount`, openTasks(ws).filter((l) => /discount/i.test(l)).length === 1 && task(ws, new RegExp(sums[0][0], 'i'))],
          ['the Payments sheet changed', rows(read(ws, 'sheets/Payments/2027.csv')).length === PAID.length + 1],
        ]);
      },
    },
    {
      id: 'trip-ready', kind: 'plan a trip from a note', apps: ['notes', 'files', 'sheets', 'calendar', 'tasks', 'facts'],
      say: 'Get my Porto trip ready from the note I wrote about it: put the trip in the calendar, make a workbook called Porto budget with what each thing costs and the total, and a task list called Porto packing with what I have to take.',
      target_ms: 30_000,
      seed(ws) { write(ws, 'notes/Travel/Porto trip.md', '# Porto trip\n\nFrom 11 June 2027 to 14 June 2027, staying at Casa do Rio, 3 nights at 95 each.\n\nFlights were 168 for the two of us. A day on the river is 42 each. We set aside 60 a day for food, for the 4 days.\n\nTake: passports, sun cream, walking shoes, the small camera, a charger.\n'); },
      check(ws) {
        const all = events(ws);
        const table = sheet(ws, 'Porto budget');
        // A cost, or the times or plus that makes it (=3*95).
        const worth = (c) => (/^=\s*\d/.test(c) ? c.slice(1).split('+').reduce((a, t) => a + t.split('*').reduce((m, x) => m * number(x), 1), 0) : number(c));
        const costs = (much) => table.some((r) => r.some((c) => c && Math.abs(worth(c) - much) < 0.006) || r.some((c) => /^=[A-Z]\d+\s*\*\s*[A-Z]\d+/i.test(c)) && r.map(number).filter((n) => n > 0).reduce((a, n) => a * n, 1) === much);
        const list = read(ws, filesUnder(ws, 'tasks').find((f) => /packing/i.test(f)) ?? '-') ?? '';
        const trip = all.filter((e) => /porto/i.test(e.summary));
        return judge([
          ['the trip is not in the calendar from 11 June', trip.some((e) => e.date === '2027-06-11')],
          ['there is no workbook called Porto budget', table.length > 0],
          ['the nights are not 285', costs(285)],
          ['the flights are not 168', costs(168)],
          ['the river is not 84 for two', costs(84)],
          ['the food is not 240', costs(240)],
          ['the total is not 777', table.some((r) => /total/i.test(r.join(' ')) && isTotal(r, 777))],
          ['the packing list does not have the five things', [/passport/i, /sun ?cream/i, /shoes/i, /camera/i, /charger/i].every((w) => w.test(list)) && (list.match(/^- \[ \]/gm) ?? []).length === 5],
        ]);
      },
    },
  ].map((t) => ({ ...t, long: true }));
}
