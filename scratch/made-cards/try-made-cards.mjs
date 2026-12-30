// Asks a local model for made cards (show.card) with made-up mail, tasks and sheets, and writes down what it gave.
// node try-made-cards.mjs <server address> <output file> [numbers of the questions, such as 6,7,9]
// The checks are Mobius's own (crates/mobius-host/src/bridge/made.rs, mobius-center/src/assistant/made.rs), written again
// here, so nothing of Mobius, and nothing of the person's, is needed or read.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const [server = 'http://127.0.0.1:8123', outPath = 'made-cards-answers.jsonl', only] = process.argv.slice(2);
const { system, tools } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'try-made-cards.json'), 'utf8'));
const TODAY = '2026-12-30';

const TASKS = { Launch: [['Stand and signs', true], ['Film cut', false], ['Dock 2 deposit', false], ['Call Sam about the sled', false]], Home: [['Renew passport', false], ['Fix the gate', false]] };
const EVENTS = [['ev-91', 'Design review', '2026-12-30T13:00', 'Rooms'], ['ev-93', 'Battery packs arrive', '2026-12-31T08:40', 'Dock 2'], ['ev-92', 'Crash test', '2026-12-31T09:00', 'Track'], ['ev-94', 'Lunch with Mei', '2027-01-02T12:00', '']].map(([id, title, start, location]) => ({ id, title, start, location }));
const MAIL = [
  ['m-501', 'Priya Nair', 'Build week: I need a yes', 'Can you confirm the week of the 4th? I need a yes from you by tonight.'],
  ['m-601', 'Halden Rentals', 'Your van for the build', 'The long van is $84 a day. You collect it from dock 2 at 7:00.'],
  ['m-602', 'Northfield Hire', 'Van quote', 'We can do $70 a day, plus $60 once for the drop-off. We are 2 miles from you.'],
  ['m-603', 'CityVan', 'Van offer', 'A van with a lift is $95 a day and we bring it to you.'],
  ['m-503', 'Sam Ortiz', 'Sled for Friday', 'Call me tomorrow, the sled is held for you.'],
].map(([id, from, subject, text]) => ({ id, from, subject, text }));
const FILES = {
  'docs/Work/Build brief.md': '# Build brief\nCrash test Thursday Dec 31. Sled hire is booked. Motor at full load is not done: call Sam.',
  'docs/Work/Launch plan.md': '# Launch plan\nKestrel launches January 8, 2027.',
  'notes/Work/Scooter names.md': '# Scooter names\nWe are down to three: Merlin, Swift and Plover. Merlin is taken by a bike maker in Leeds.',
  'sheets/P2 budget/Costs.csv': 'Item,Count,Unit price,Cost,Paid',
};
const SHEET = [['Item', 'Count', 'Unit price', 'Cost', 'Paid'], ['Battery packs', '8', '1450', '=B2*C2', 'no'], ['Sled hire', '1', '6500', '=B3*C3', 'yes'], ['Dock 2 deposit', '1', '900', '=B4*C4', 'no'], ['Motor rig', '1', '2100', '=B5*C5', 'no'], ['Total', '', '', '=SUM(D2:D5)', ''], ['Budget', '', '', '24000', '']];
const WORKED = { '=B2*C2': '11600', '=B3*C3': '6500', '=B4*C4': '900', '=B5*C5': '2100', '=SUM(D2:D5)': '21100' };

/** A list by its name, also with "list" said after it. */
const listNamed = (name) => [name, String(name ?? '').replace(/\s+(list|tasks)$/i, '')].map((n) => Object.keys(TASKS).find((l) => low(l) === low(n).replace(/\.md$/, ''))).find(Boolean);
const low = (s) => String(s ?? '').trim().toLowerCase();
const written = (words, n) => words.split(/[^0-9.,]/).filter(Boolean).some((t) => Math.abs(Number(t.replace(/^[.,]+|[.,]+$/g, '').replace(/,/g, '')) - n) < 0.005);
const amount = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/[^0-9.]/g, '')) : null);

/** Where a place leads, or why it does not: { at } or { why }. */
function opens(asked) {
  let p = String(asked).replace(/\\/g, '/').replace(/^(\.?\/)+|\/+$/g, '');
  if (p.includes('://')) return { why: "only the person's own things open from a card; put a web address in your reply" };
  p = p.replace(/^tasks\/list\//, 'tasks/').replace(/^calendar\/day\//, 'calendar/');
  const cut = p.indexOf('/');
  if (cut < 0) return { why: 'give the whole path, with its folder' };
  const app = p.slice(0, cut), rest = p.slice(cut + 1);
  if (app === 'mail') return MAIL.some((m) => m.id === rest) ? { at: p } : { why: 'there is no message with that id; mail.list gives them' };
  if (app === 'calendar') {
    if (/^\d{4}-\d\d-\d\d$/.test(rest) || rest === 'today') { const day = rest === 'today' ? TODAY : rest; return { at: `calendar/${day}`, empty: !EVENTS.some((e) => e.start.startsWith(day)) }; }
    return EVENTS.some((e) => e.id === rest.split('/').pop()) ? { at: p } : { why: 'there is no event with that id; calendar.list gives them' };
  }
  if (app === 'tasks') {
    const [name, ...words] = rest.split('/'), list = listNamed(name);
    if (!list) return { why: 'there is no list of that name; tasks.list gives their names' };
    if (!words.length) return { at: `tasks/${list}.md` };
    return TASKS[list].some(([t]) => low(t).includes(low(words.join('/')))) ? { at: p } : { why: 'there is no such task in that list; tasks.list gives them' };
  }
  if (!['docs', 'notes', 'sheets', 'files'].includes(app)) return { why: 'no app opens that; give a file an app keeps, as files.list has it' };
  const whole = ['', '.md', '.csv'].map((end) => p + end).find((x) => FILES[x]);
  return whole || p === 'sheets/P2 budget' ? { at: whole ?? p } : { why: 'there is no such file; files.list gives their paths' };
}

/** What Mobius would say to the card: { said } or { error }. */
function card(a) {
  const each = (v, as) => (v ?? []).map((one) => (typeof one === 'string' ? { [as]: one } : one));
  let rows, choices, buttons;
  try { rows = each(a.rows, 'text'); choices = each(a.choices, 'name'); buttons = each(a.buttons, 'label'); if (rows.some((r) => !r.text) || choices.some((c) => !c.name) || buttons.some((b) => !b.label)) throw 0; } catch { return { error: 'The card doesn\'t read. rows are {"text", "note", "open"}, buttons are {"label"}.' }; }
  if (!low(a.title)) return { error: 'Give the card a title: what it is, in a few words.' };
  if (a.until && !/^\d{4}-\d\d-\d\d$/.test(a.until)) return { error: 'until must be a day written YYYY-MM-DD' };
  if (a.until && a.until < TODAY) { const next = [2026, 2027].map((y) => `${y}${a.until.slice(4)}`).find((d) => d >= TODAY); return { error: `Nothing was shown: until is ${a.until}, which is over; today is ${TODAY}. If they mean the next one, give ${next}.` }; }
  if (!rows.length && !a.shows && !buttons.length && !choices.length && !a.what_if) return { error: 'The card is empty. Give it rows, a live part (shows), choices, a what_if or buttons.' };
  if (rows.length > 6) return { error: `${rows.length} rows is too many to take in: give the 6 that matter most, and say in your reply that there are more.` };
  if (choices.length === 1 || choices.length > 4) return { error: 'Choices are 2 to 4: give the ones worth choosing between.' };
  const priced = choices.filter((c) => amount(c.price) !== null).length;
  if (priced && priced < choices.length) return { error: 'Give every choice its price, or none, so that they can be compared.' };
  const inNote = choices.find((c) => amount(c.price) === null && /[$€£¥]\s*\d|\d\s*[€£¥]/.test(c.note ?? ''));
  if (inNote) return { error: `"${inNote.name}" has its price in the note. Give each choice its price in \`price\`, for one and as it is written where you found it, and how many in \`count\`; the card works out the totals.` };
  if (buttons.length > 3) return { error: 'Give at most 3 buttons, the likeliest first.' };
  const wrong = [], real = [], desk = low(a.on) === 'desk';
  let kept = 0;
  for (const r of rows) {
    const list = Object.keys(TASKS).find((n) => TASKS[n].some(([t]) => low(t) === low(r.text)));
    const place = r.open || (list && `tasks/${list}/${r.text}`);
    if (!place) { if (typeof r.done === 'boolean') real.push(`"${r.text}"`); else wrong.push(`"${r.text}" doesn't say where you found it`); continue; }
    const got = opens(place);
    if (got.why || got.empty) wrong.push(`"${r.text}" can't open ${place}: ${got.why ?? 'nothing is in the calendar that day'}`); else { real.push(`"${r.text}"`); kept++; }
  }
  let picked = 0;
  for (const c of choices) {
    const price = amount(c.price), once = amount(c.once);
    if (!c.open) { if (price !== null) wrong.push(`"${c.name}" has a price and doesn't say where you found it`); else { real.push(`"${c.name}"`); picked++; } continue; }
    const got = opens(c.open);
    if (got.why) { wrong.push(`"${c.name}" can't open ${c.open}: ${got.why}`); continue; }
    const mail = MAIL.find((m) => got.at === `mail/${m.id}`), words = mail ? `${mail.subject} ${mail.text}` : got.at.endsWith('.md') ? FILES[got.at] : null;
    const off = words && [price, once].find((n) => n > 0 && !written(words, n));
    if (off) wrong.push(`"${c.name}" costs ${off} on the card, and ${c.open} doesn't say ${off}: give the price as it is written there`); else { real.push(`"${c.name}"`); picked++; }
  }
  let trying = false;
  if (a.what_if) {
    const why = whatIf(a.what_if);
    if (why) wrong.push(`the what-if on ${a.what_if.sheet}: ${why}`); else trying = true;
  }
  for (const b of buttons) { const got = b.open && opens(b.open); if (got?.why) wrong.push(`the button "${b.label}" can't open ${b.open}: ${got.why}`); }
  let live = false;
  if (a.shows) {
    const { from, of } = a.shows;
    if (from === 'tasks/list') { live = !!listNamed(of); if (!live) wrong.push(`the live part tasks/list of "${of}": there is no list of that name; tasks.list gives their names`); }
    else if (from === 'calendar/day') { live = /^(\d{4}-\d\d-\d\d|today)$/.test(low(of)); if (!live) wrong.push(`the live part calendar/day of "${of}": give "today" or a day written YYYY-MM-DD`); }
    else return { error: `There is no live part "${from}". There is: calendar/day, tasks/list.` };
  }
  if (wrong.length && !(desk && (kept || picked > 1 || trying || live))) return { error: `Nothing was shown: ${wrong.join('; ')}. Look for it once (tasks.list, calendar.list, mail.search, files.search) and say in \`open\` where it is, or ${real.length ? `call it again with only these: ${real.join(', ')}` : 'leave it out'}.` };
  if (!desk) return { said: 'The card is under your answer. Now say in one or two sentences what matters, without repeating its rows.' };
  return { said: `The card is on the person's Desk, under Made for you. It goes away unless they press Keep there.${wrong.length ? ` Left out: ${wrong.join('; ')}. Don't say that is on it.` : ''} Say in one sentence that it is there.` };
}

function whatIf(w) {
  const at = String(w.sheet ?? '').replace(/^\/+|\/+$/g, '').replace(/^sheets\//, '').replace(/\.csv$/, ''), [book, sheet] = at.split('/');
  if (low(book) !== 'p2 budget') return 'there is no workbook of that name; sheets.list gives them';
  if (sheet !== undefined && low(sheet) !== 'costs') return 'its sheets are: Costs';
  const heads = SHEET[0].map(low), column = (name) => { const n = low(name); return heads.indexOf(n) >= 0 ? heads.indexOf(n) : heads.findIndex((h) => n.length > 2 && (h.includes(n) || n.includes(h))) >= 0 ? heads.findIndex((h) => n.length > 2 && (h.includes(n) || n.includes(h))) : /^[a-e]$/.test(n) ? 'abcde'.indexOf(n) : -1; };
  const missing = (name) => `there is no column "${name}"; the sheet has: ${SHEET[0].join(', ')}`;
  const values = column(w.values);
  if (values < 0) return missing(w.values);
  if (![1, 2, 3].includes(values)) return `the column "${w.values}" has no numbers with a name beside them`;
  if (low(w.change)) { const c = column(w.change); if (c < 0) return missing(w.change); if (values === 3 && ![1, 2].includes(c)) return 'none of its bars has a typed number behind it to change; name the typed column in `change`'; }
  if (low(w.limit) && !/^\$?[0-9][0-9,.]*$/.test(low(w.limit)) && !/^d[2-7]$/.test(low(w.limit)) && !['budget', 'total', ...SHEET.slice(1, 5).map((r) => low(r[0]))].some((l) => l.includes(low(w.limit)))) return `there is no number for the limit "${w.limit}"; give its cell, such as B12`;
  return null;
}

/** What a tool gives, near enough to what Mobius's own does. */
function run(name, a) {
  const words = (q) => low(q).split(/\s+/).filter((x) => x.length > 2);
  switch (name) {
    case 'show-card': { const got = card(a); return got.error ? `error: ${got.error}` : got.said; }
    case 'tasks-list': { const lists = Object.entries(TASKS).filter(([n]) => !a.list || low(n) === low(a.list)).map(([n, t]) => ({ list: n, tasks: t.map(([text, done]) => ({ text, done })) })); return lists.length ? JSON.stringify(lists) : 'error: there is no list of that name'; }
    case 'calendar-list': { const from = a.from ?? TODAY, to = a.to ?? '2027-01-06'; return JSON.stringify(EVENTS.filter((e) => (a.find ? low(e.title).includes(low(a.find)) : e.start.slice(0, 10) >= from && e.start.slice(0, 10) <= to))); }
    case 'mail-search': { const q = words(a.query); return JSON.stringify(MAIL.filter((m) => !q.length || q.some((x) => low(`${m.from} ${m.subject} ${m.text}`).includes(x.replace(/s$/, '')))).map(({ id, from, subject, text }) => ({ id, from, subject, preview: text.slice(0, 60) }))); }
    case 'mail-read': return JSON.stringify(MAIL.find((m) => m.id === a.id) ?? { error: 'no such message' });
    case 'files-list': return JSON.stringify(Object.keys(FILES).filter((p) => !a.path || low(p).startsWith(low(a.path).replace(/\/$/, ''))));
    case 'files-search': case 'notes-search': { const q = words(a.query); return JSON.stringify(Object.entries(FILES).filter(([p, t]) => q.some((x) => low(`${p} ${t}`).includes(x.replace(/s$/, '')))).map(([p, t]) => ({ path: p, line: 2, text: t.split('\n')[1] ?? t }))); }
    case 'files-read': { const p = String(a.path ?? '').replace(/^\/+/, ''); return FILES[p] ? (p.endsWith('.csv') ? SHEET.map((r) => r.join(',')).join('\n') : FILES[p]) : 'error: there is no such file'; }
    case 'sheets-list': return JSON.stringify([{ name: 'P2 budget', sheets: ['Costs'] }]);
    case 'sheets-read': return low(a.workbook) !== 'p2 budget' ? 'error: that workbook is not there' : JSON.stringify({ workbook: 'P2 budget', sheet: 'Costs', sheets: ['Costs'], cells: SHEET.flatMap((r, i) => r.map((t, c) => (t ? { cell: `${'ABCDE'[c]}${i + 1}`, value: WORKED[t] ?? t, ...(t.startsWith('=') ? { formula: t } : {}) } : null)).filter(Boolean)), next_empty_row: 8 });
    case 'mail-draft': return 'The draft is in Mail. It is not sent.';
    case 'tasks-add': case 'tasks-update': case 'calendar-add': return 'Done.';
    default: return name.startsWith('show-') ? 'It is shown beside their work now.' : 'error: that did not work';
  }
}

// What each question should end in: rows (or a live part), choices, a what-if, or no card at all.
const ASKS = [
  ['rows', "What is left before Thursday's crash test?"],
  ['desk', 'Keep an eye on the launch list for me on my Desk.'],
  ['desk', 'Put a countdown to the Kestrel launch on my Desk, January 8, with the Launch tasks.'],
  ['rows', 'Which things in the P2 budget are not paid yet? Give me something I can act on.'],
  ['choices', 'Which of the van offers in my mail should I take? I need one for 3 days.'],
  ['choices', 'Help me pick the name for the scooter.'],
  ['what_if', 'What happens to the P2 budget if the battery packs cost more?'],
  ['what_if', 'Let me play with the prices in the P2 budget and see if we stay under it.'],
  ['none', 'How much is the motor rig in the P2 budget?'],
  ['none', 'Thanks, that is all.'],
];
const holds = (a) => [...(a.choices?.length ? ['choices'] : []), ...(a.what_if ? ['what_if'] : []), ...(a.rows?.length || a.shows ? ['rows'] : [])];

/** Not fetch: that gives up after five minutes, and a processor may read the first question for longer. */
const post = (body) => new Promise((resolve, reject) => {
  const to = http.request(`${server.replace(/\/$/, '')}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' } }, (from) => {
    let text = '';
    from.setEncoding('utf8').on('data', (part) => { text += part; }).on('end', () => resolve({ status: from.statusCode, text })).on('error', reject);
  });
  to.on('error', reject).end(JSON.stringify(body));
});

const chosen = only ? only.split(',').map(Number) : ASKS.map((_, i) => i + 1);
let good = 0;
for (const n of chosen) {
  const [want, ask] = ASKS[n - 1], messages = [...system, { role: 'user', content: ask }], calls = [], cards = [], began = Date.now();
  let said = '';
  for (let turn = 0; turn < 9; turn++) {
    const send = () => post({ messages, tools, temperature: 0.2, max_tokens: 900, cache_prompt: true, chat_template_kwargs: { enable_thinking: false } });
    let reply = await send();
    // The server says 503 while it loads the model.
    while (reply.status === 503) { await new Promise((done) => setTimeout(done, 3000)); reply = await send(); }
    if (reply.status !== 200) { said = `the server said ${reply.status}: ${reply.text.slice(0, 300)}`; break; }
    const m = JSON.parse(reply.text).choices[0].message;
    messages.push({ role: 'assistant', content: m.content ?? '', ...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) });
    if (!m.tool_calls?.length) { said = m.content ?? ''; break; }
    for (const call of m.tool_calls) {
      let args = {};
      try { args = JSON.parse(call.function.arguments); } catch { /* Told below as an empty call. */ }
      const got = run(call.function.name, args);
      calls.push(call.function.name + (got.startsWith('error') ? '!' : ''));
      if (call.function.name === 'show-card') cards.push({ args, got });
      messages.push({ role: 'tool', tool_call_id: call.id, content: got });
    }
  }
  const shown = cards.findLast((c) => !c.got.startsWith('error'));
  const day = n !== 3 || shown?.args.until === '2027-01-08';
  const right = day && (want === 'none' ? !shown : !!shown && (want === 'desk' ? low(shown.args.on) === 'desk' : low(shown.args.on) !== 'desk' && holds(shown.args).includes(want)));
  if (right) good++;
  const line = { n, want, ask, right, tries: cards.length, seconds: Math.round((Date.now() - began) / 1000), calls, said, cards };
  fs.appendFileSync(outPath, `${JSON.stringify(line)}\n`);
  console.log(`${n} ${right ? 'right' : 'WRONG'} (${want}) ${line.seconds} s: ${calls.join(' ')} | ${said.slice(0, 140).replace(/\s+/g, ' ')}`);
}
console.log(`${good} of ${chosen.length} right`);
