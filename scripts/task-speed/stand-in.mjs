#!/usr/bin/env node
// A stand-in model for the task speed suite: an OpenAI-style server that does each task the shortest right way, at
// once. A run with it costs nothing and measures only Mobius's own time (tools, rounds, the window), the floor that a
// real model's time adds to.
//   node scripts/task-speed/stand-in.mjs [port]        then: run.mjs --agent-url http://127.0.0.1:<port>/v1
// It prints `TASK_SPEED_STAND_IN <port>` once listening. Every request is answered from the task the first message
// names and how many tool rounds the conversation has had.
import http from 'node:http';
import { TASKS, comingDays } from './tasks.mjs';

const pad = (n) => String(n).padStart(2, '0');
const call = (tool, args) => ({ tool, args });
const say = (text) => ({ say: text });

/** Each task's rounds: a round is one reply, a list of tool calls (made side by side) or words. */
function script(id) {
  const today = new Date();
  const [friday] = comingDays(today, 5);
  const [tuesday] = comingDays(today, 2);
  switch (id) {
    case 'warm-up': return [say('ready')];
    case 'answer': return [say('18% of 2,450 is 441.')];
    case 'note-find': return [[call('notes.search', { query: 'Northwind Packaging phone' })], say('Northwind Packaging: 0161 496 0732 (Ruth Okafor).')];
    case 'note-new': return [[call('files.write', { path: 'notes/Launch checklist.md', content: '# Launch checklist\n\n- Test on a clean machine\n- Write the store page\n- Set the price\n- Announce it\n- Watch the first reviews\n' })], say('Made the note Launch checklist.')];
    case 'task-add': return [[call('tasks.add', { list: 'Inbox', text: 'Call the bank', due: friday })], say(`Added "Call the bank", due Friday ${friday}.`)];
    case 'tasks-from-note': return [
      [call('files.read', { path: 'notes/Work/Team sync.md' })],
      [call('tasks.add', { list: 'Inbox', text: 'Priya: send the budget to finance' }), call('tasks.add', { list: 'Inbox', text: 'Order new chairs for the meeting room' }), call('tasks.add', { list: 'Inbox', text: 'Book the venue for March' })],
      say('Added 3 tasks.'),
    ];
    case 'event-add': return [[call('calendar.add', { calendar: 'Calendar', title: 'Dentist', start: `${tuesday}T15:00` })], say(`Added Dentist on ${tuesday} at 15:00.`)];
    case 'sheet-question': return [[call('sheets.read', { workbook: 'Expenses' })], say('August, at 3,125.')];
    case 'sheet-total': return [[call('sheets.write', { workbook: 'Expenses', cells: { A14: 'Total', B14: '=SUM(B2:B13)' } })], say('Added a total row.')];
    case 'files-rename': return [
      [call('files.rename', { folder: 'Lisbon trip', name: 'Lisbon {n}', match: 'IMG_*.jpg' })],
      say('Renamed the 20 photos.'),
    ];
    case 'doc-summary': return [
      [call('files.read', { path: 'Reports/Q3 review.txt' })],
      [call('files.write', { path: 'notes/Work/Q3 summary.md', content: '# Q3 summary\n\n- Revenue grew 18% to 2.4 million, mostly from the new Porto office\n- Costs rose 6%; margins held at 31%\n- The mobile app slipped from September to November\n' })],
      say('Made the note Q3 summary.'),
    ];
    case 'chain': return [
      [call('files.read', { path: 'notes/Work/Offsite plan.md' })],
      [call('calendar.add', { calendar: 'Calendar', title: 'Team offsite (Old Mill)', start: '2027-01-14' }), call('tasks.add', { list: 'Inbox', text: 'Book the hotel for the offsite', due: '2027-01-13' })],
      say('Added the offsite on 14 January and a task to book the hotel by the 13th.'),
    ];
    case 'web-summary': return [[call('web.read', { url: 'https://example.com' })], say('It is an example domain, for use in documentation.')];
    default: return [say('I do not know this task.')];
  }
}

/** Which task a conversation is: the first thing the person said in it. */
function taskOf(messages) {
  const first = messages.find((m) => m.role === 'user');
  const text = typeof first?.content === 'string' ? first.content : (first?.content ?? []).map((p) => p.text ?? '').join('');
  if (/single word: ready/.test(text)) return 'warm-up';
  return TASKS.find((t) => text.includes(t.say))?.id ?? '?';
}

const chunk = (value) => `data: ${JSON.stringify({ choices: [{ index: 0, ...value }] })}\n\n`;

const server = http.createServer((req, res) => {
  const parts = [];
  req.on('data', (c) => parts.push(c));
  req.on('end', () => {
    const where = (req.url ?? '').split('?')[0];
    if (req.method === 'GET' && where.endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'stand-in', object: 'model' }] }));
      return;
    }
    if (req.method === 'GET') { res.writeHead(404, { 'content-type': 'application/json' }).end('{}'); return; }
    let body = {};
    try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { /* answered below */ }
    const messages = body.messages ?? [];
    // Rounds since the person last wrote: each assistant reply with tool calls is one.
    const lastUser = messages.findLastIndex((m) => m.role === 'user' && !(typeof m.content === 'string' && m.content.startsWith('<<')));
    // A round that only asked for more tools (tools.add, as a model does for an app whose tools are held back) is not
    // one of the task's.
    const more = (m) => m.tool_calls.every((c) => c.function?.name?.replace(/-/g, '.') === 'tools.add');
    const rounds = messages.slice(lastUser + 1).filter((m) => m.role === 'assistant' && m.tool_calls?.length && !more(m)).length;
    const steps = script(taskOf(messages.slice(lastUser)));
    const step = steps[Math.min(rounds, steps.length - 1)];
    const wire = new Map((body.tools ?? []).map((t) => [t.function?.name?.replace(/-/g, '.'), t.function?.name]));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (Array.isArray(step)) {
      const missing = step.filter((c) => !wire.has(c.tool)).map((c) => c.tool);
      if (missing.length && wire.has('tools.add')) {
        const kinds = [...new Set(missing.map((t) => t.split('.')[0]))];
        res.write(chunk({ delta: { tool_calls: [{ index: 0, id: `call_more_${rounds}`, function: { name: wire.get('tools.add'), arguments: JSON.stringify({ kinds }) } }] } }));
        res.write(chunk({ delta: {}, finish_reason: 'tool_calls' }));
      } else if (missing.length) {
        res.write(chunk({ delta: { content: `The stand-in needs tools it was not offered: ${missing.join(', ')}.` } }));
        res.write(chunk({ delta: {}, finish_reason: 'stop' }));
      } else {
        res.write(chunk({ delta: { tool_calls: step.map((c, i) => ({ index: i, id: `call_${rounds}_${i}`, function: { name: wire.get(c.tool), arguments: JSON.stringify(c.args) } })) } }));
        res.write(chunk({ delta: {}, finish_reason: 'tool_calls' }));
      }
    } else {
      res.write(chunk({ delta: { content: step.say } }));
      res.write(chunk({ delta: {}, finish_reason: 'stop' }));
    }
    res.write('data: [DONE]\n\n');
    res.end();
  });
});
server.listen(Number(process.argv[2] ?? 0), '127.0.0.1', () => console.log(`TASK_SPEED_STAND_IN ${server.address().port}`));
