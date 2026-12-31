import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarEvent, MailDraft, MailMessage, PhoneCalendar, PhoneDesk, PhoneMail, PhoneNoteCard, PhoneTasks, TaskItem } from '@mobius/shared';
import { answerPhone } from './phone-answers';
import { ownWords } from './phone-apps';
import { changeForesight, EMPTY } from '../apps/home/foresight';

const now = new Date(2026, 11, 31, 9, 0), today = '2026-12-31';
const mailOf = (id: string, over: Partial<MailMessage> = {}): MailMessage => ({ id, account: 'a1', box: 'inbox', uid: 1, from: { name: id, email: `${id}@example.com` }, to: [], cc: [], subject: `About ${id}`, dateMs: now.getTime() - 1000, seen: false, flagged: false, preview: '', category: 'primary', attachments: [], ...over });
const draftOf = (over: Partial<MailDraft> = {}): MailDraft => ({ id: 'd1', account: 'a1', to: 'priya@example.com', toName: 'Priya', cc: '', subject: 'Re: About priya', body: 'Hi Priya\n\n-- \nAna\n\nOn Wed, Priya wrote:\n> Hi', replyTo: 'priya', by: 'mobius', why: '', updatedMs: 1, ...over });
const task = (text: string, line: number, over: Partial<TaskItem> = {}): TaskItem => ({ text, line, done: false, due: null, ...over });
const eventOf = (title: string, start: string, end: string): CalendarEvent => ({ id: title, calendar: 'Home', title, start, end, allDay: false, location: '', notes: '', repeats: false });

function apis() {
  const files: Record<string, string> = { 'Notes/Shop.md': '# Shop\n\n- [ ] Oats\n- [x] Tea\n', 'Notes/Trip.md': 'Pack the blue bag\n' };
  let inbox = [mailOf('sam'), mailOf('priya', { dateMs: 5 }), mailOf('shop', { category: 'updates' })], drafts = [draftOf()];
  const lists: Record<string, TaskItem[]> = { Inbox: [task('Pay the fine', 2, { due: '2026-12-30' }), task('Print', 3, { when: today }), task('Some day', 4)], Home: [task('Water', 1, { done: true, doneOn: today })] };
  return {
    files, setDrafts: (d: MailDraft[]) => { drafts = d; }, setInbox: (m: MailMessage[]) => { inbox = m; },
    mail: {
      accounts: vi.fn(async () => [{ id: 'a1', name: 'Ana', email: 'ana@example.com', lastSyncMs: 0, problem: null }]),
      list: vi.fn(async (box: string) => (box === 'sent' ? [] : inbox)), drafts: vi.fn(async () => drafts),
      read: vi.fn(async (id: string) => ({ id, from: { name: 'Priya', email: 'priya@example.com' }, to: [], cc: [], subject: 'Dates', dateMs: 5, text: 'Hi', html: null, attachments: [] })),
      saveDraft: vi.fn(async (d: object) => ({ id: 'd9', ...d })), send: vi.fn(async () => ({ ok: true }) as object), deleteDraft: vi.fn(async () => ({ ok: true })), archive: vi.fn(async () => ({ ok: true })), flag: vi.fn(async () => ({ ok: true })),
    },
    calendar: {
      calendars: vi.fn(async () => ['Home']), sources: vi.fn(async () => [{ name: 'Holidays', account: 'x', readOnly: true }, { name: 'Home', account: null, readOnly: false }]),
      events: vi.fn(async () => [eventOf('Lunch', `${today}T13:00`, `${today}T14:00`), eventOf('Early', `${today}T07:00`, `${today}T08:00`)]),
      add: vi.fn(async (calendar: string, d: { title: string; start: string }) => ({ ...eventOf(d.title, d.start, d.start), calendar })), remove: vi.fn(async () => ({ removed: 'x' })),
    },
    tasks: { lists: vi.fn(async () => Object.keys(lists).map((name) => ({ name, open: 1, done: 0 }))), read: vi.fn(async (list: string) => ({ list, tasks: lists[list], version: '1' })), add: vi.fn(async () => ({})), update: vi.fn(async () => ({})) },
    notes: {
      list: vi.fn(async () => [{ name: 'Notes', pages: Object.keys(files).map((path, i) => ({ path, title: path.slice(6, -3), modified: 10 - i, preview: '' })) }]),
      read: vi.fn(async (path: string) => ({ path, content: files[path], modified: 7 })), save: vi.fn(async (path: string, content: string) => { files[path] = content; return { path, modified: 8 }; }), search: vi.fn(async () => []),
    },
    projects: { list: vi.fn(async () => [{ id: 'p1', name: 'Kestrel', rules: {}, threads: ['c-1'], items: [{ id: 'i', app: 'notes', ref: '{"path":"Notes/Trip.md"}', label: 'Trip' }] }]) },
    agent: { conversations: vi.fn(async () => [{ id: 'c-1', title: 'Pick a driver', updated_ms: 5, messages: 2, waiting: 0 }, { id: 'c-2', title: 'Other', updated_ms: 6, messages: 2, waiting: 0 }]), waiting: vi.fn(async () => []), send: vi.fn(async () => ({ ok: true })) },
  };
}
let api: ReturnType<typeof apis>;
const moved = vi.fn();
const say = async <T>(v: object): Promise<T> => { const r = await answerPhone(v, async () => null, api as never, { moved }); if ('error' in r) throw new Error(r.error); return r.ok as T; };
const act = (v: object, once = 'word-word') => say<{ said: string }>({ kind: 'do', once, ...v });

beforeEach(() => {
  vi.useFakeTimers({ now });
  const kept = new Map<string, string>(), localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
  vi.stubGlobal('window', { localStorage, addEventListener: () => undefined });
  vi.stubGlobal('localStorage', localStorage);
  changeForesight(() => EMPTY);
  moved.mockClear();
  api = apis();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the apps on a phone', () => {
  it('shows the Desk: what needs an answer, the rest of today, and what to go on with', async () => {
    const d = await say<PhoneDesk>({ kind: 'look', at: 'desk' });
    expect(d.items).toEqual([{ key: 'mail:priya', app: 'mail', title: 'Reply to priya', text: 'Mobius wrote one for you' }]);
    expect(d.today).toEqual([{ app: 'calendar', title: 'Lunch', start: `${today}T13:00`, end: `${today}T14:00` }, { app: 'tasks', title: 'Pay the fine', start: null, late: true }, { app: 'tasks', title: 'Print', start: null }]);
    expect(d.carry.map((c) => c.title)).toEqual(['Shop', 'Trip', 'Other', 'Pick a driver']);
    expect(d.spaces).toEqual([{ id: 'p1', name: 'Kestrel' }]);
  });

  it('shows a space’s own things alone', async () => {
    const d = await say<PhoneDesk>({ kind: 'look', at: 'desk', space: 'p1' });
    expect(d.carry.map((c) => c.title)).toEqual(['Trip', 'Pick a driver']);
    await expect(say({ kind: 'look', at: 'desk', space: 'gone' })).rejects.toThrow('isn’t there');
  });

  it('still shows the Desk when an app can’t answer', async () => {
    api.mail.list.mockRejectedValue(new Error('x'));
    expect((await say<PhoneDesk>({ kind: 'look', at: 'desk' })).carry).toHaveLength(4);
  });

  it('lists mail as Mail does: what needs an answer, the other mail, and the rest by its label', async () => {
    const m = await say<PhoneMail>({ kind: 'look', at: 'mail' });
    expect([m.asks.map((r) => [r.id, r.ready]), m.other.map((r) => r.id), m.rest]).toEqual([[['priya', 'mobius']], ['sam'], [{ label: 'updates', count: 1 }]]);
    expect((await say<PhoneMail>({ kind: 'look', at: 'mail', label: 'updates' })).other.map((r) => r.id)).toEqual(['shop']);
  });

  it('leaves out of the inbox what was put off, archived or deleted', async () => {
    api.setInbox([mailOf('a', { archived: true }), mailOf('b', { trashed: true }), mailOf('c', { laterMs: now.getTime() + 1e6 }), mailOf('d')]);
    expect((await say<PhoneMail>({ kind: 'look', at: 'mail' })).other.map((r) => r.id)).toEqual(['d']);
  });

  it('shows a reply without its signature and quote, and sends it with them', async () => {
    expect(await say({ kind: 'look', at: 'email', id: 'priya' })).toMatchObject({ reply: { draft: 'd1', by: 'mobius', to: 'Priya', body: 'Hi Priya' } });
    expect(await act({ act: 'reply', id: 'priya', draft: 'd1', body: 'Yes, Monday.' })).toEqual({ said: 'Sent' });
    expect(api.mail.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1', to: 'priya@example.com', body: 'Yes, Monday.\n\n-- \nAna\n\nOn Wed, Priya wrote:\n> Hi' }));
    expect(moved).toHaveBeenCalledWith('mail');
  });

  it('sends an email once for one press, and says why when it could not go', async () => {
    api.mail.send.mockResolvedValueOnce({ ok: false, message: 'No connection.' });
    await expect(act({ act: 'reply', id: 'priya', body: 'Yes' })).rejects.toThrow('It wasn’t sent: No connection. It’s in Drafts.');
    await act({ act: 'reply', id: 'priya', body: 'Yes' }); await act({ act: 'reply', id: 'priya', body: 'Yes' });
    expect(api.mail.send).toHaveBeenCalledTimes(2);
    expect(api.mail.saveDraft).toHaveBeenLastCalledWith(expect.objectContaining({ to: 'priya@example.com', subject: 'Re: Dates', replyTo: 'priya', body: expect.stringMatching(/^Yes\n\nOn [^\n]+ wrote:\n> Hi$/) }));
  });

  it('writes only to what is an address, and never sends a reply that is gone', async () => {
    await expect(act({ act: 'write', to: 'sam', subject: '', body: 'x' })).rejects.toThrow('isn’t an email address');
    api.setDrafts([]);
    await expect(act({ act: 'reply', id: 'priya', draft: 'd1', body: 'x' })).rejects.toThrow('isn’t there any more');
    expect(api.mail.send).not.toHaveBeenCalled();
  });

  it('lays out seven days, and reads a sentence as Calendar does', async () => {
    const c = await say<PhoneCalendar>({ kind: 'look', at: 'calendar', from: today });
    expect([c.days.length, c.days[0]!.events.map((e) => [e.title, e.top, e.height])]).toEqual([7, [['Early', 420, 60], ['Lunch', 780, 60]]]);
    expect(await act({ act: 'event', text: 'Lunch with Ana at 1', day: '2027-01-01' })).toEqual({ said: 'Added “Lunch with Ana”', event: { calendar: 'Home', id: 'Lunch with Ana', day: '2027-01-01' } });
    expect(api.calendar.add).toHaveBeenCalledWith('Home', expect.objectContaining({ start: '2027-01-01T13:00' }));
    await expect(act({ act: 'event', text: 'Lunch with Ana', day: today })).rejects.toThrow('Say when');
    await expect(say({ kind: 'look', at: 'calendar', from: '2026-13-40' })).rejects.toThrow();
  });

  it('plans today around its events', async () => {
    const t = await say<PhoneTasks>({ kind: 'look', at: 'tasks', view: 'today' });
    expect([t.left, t.groups.map((g) => [g.title, g.rows.map((r) => ('task' in r ? r.task.text : r.event.title))])]).toEqual([2, [['Before 1:00', ['Pay the fine', 'Print']], ['', ['Lunch']], ['Done today', ['Water']]]]);
    expect((await say<PhoneTasks>({ kind: 'look', at: 'tasks', view: 'list:Home' })).name).toBe('Home');
    await expect(say({ kind: 'look', at: 'tasks', view: 'list:toString' })).rejects.toThrow('isn’t there');
  });

  it('adds a task from a sentence, for today when typed in Today', async () => {
    expect(await act({ act: 'task', text: 'Call the bank tomorrow at 9', view: 'today' })).toEqual({ said: 'Added to Inbox, due tomorrow at 9:00 AM' });
    expect(api.tasks.add).toHaveBeenCalledWith('Inbox', 'Call the bank', '2027-01-01', { time: '09:00' });
    await act({ act: 'task', text: 'Print', view: 'today' });
    expect(api.tasks.add).toHaveBeenLastCalledWith('Inbox', 'Print', null, { when: today });
  });

  it('ticks a task that has moved by its words, never another one on its line', async () => {
    await act({ act: 'tick', list: 'Inbox', line: 9, text: 'Print', done: true });
    expect(api.tasks.update).toHaveBeenCalledWith('Inbox', 3, 'Print', { done: true });
    await expect(act({ act: 'tick', list: 'Inbox', line: 2, text: 'Something else', done: true })).rejects.toThrow('isn’t there any more');
    expect(await act({ act: 'tick', list: 'Home', line: 1, text: 'Water', done: true })).toEqual({ said: 'Done' });
    expect(api.tasks.update).toHaveBeenCalledTimes(1);
  });

  it('shows notes as the wall does, ticks a line, and refuses words written over a newer note', async () => {
    expect((await say<PhoneNoteCard[]>({ kind: 'look', at: 'notes' })).map((c) => [c.title, c.lines.map((l) => l.text)])).toEqual([['Shop', ['Oats', 'Tea']], ['Trip', ['Pack the blue bag']]]);
    await act({ act: 'notetick', path: 'Notes/Shop.md', at: 2, text: 'Oats', done: true });
    expect(api.files['Notes/Shop.md']).toContain('- [x] Oats');
    await expect(act({ act: 'notesave', path: 'Notes/Shop.md', content: 'x', base: 3 })).rejects.toThrow('changed on your computer');
    await act({ act: 'notesave', path: 'Notes/Shop.md', content: 'New', base: 7 });
    expect(api.files['Notes/Shop.md']).toBe('New');
    // A phone is sent only the start of a very long note, so it can't put its words back whole.
    const long = 'x'.repeat(200_001);
    api.files['Notes/Shop.md'] = long;
    await expect(act({ act: 'notesave', path: 'Notes/Shop.md', content: long.slice(0, 200_000), base: 7 })).rejects.toThrow('too long to change here');
    expect(api.files['Notes/Shop.md']).toBe(long);
  });

  it('tells Mobius what the phone had open, and shows only the person’s words', async () => {
    await say({ kind: 'ask', text: 'Is this fine?', about: { app: 'mail', id: 'priya' } });
    expect(api.agent.send).toHaveBeenCalledWith(expect.any(String), expect.stringMatching(/^Is this fine\?\n\n<steps>\nI am writing this on my phone, with the email with the id "priya" open in Mail/), undefined, { app: 'phone' });
    await say({ kind: 'ask', text: 'And this?', about: { app: 'terminal', id: 'x' } });
    expect(api.agent.send).toHaveBeenLastCalledWith(expect.any(String), 'And this?', undefined, { app: 'phone' });
  });

  it('takes a draft’s own words from what stands under them', () => {
    expect(ownWords('Hi\n\n-- \nAna')).toEqual({ words: 'Hi', under: '\n\n-- \nAna' });
    expect(ownWords('Just words')).toEqual({ words: 'Just words', under: '' });
    expect(ownWords('\n\n-- \nAna').words).toBe('');
  });
});
