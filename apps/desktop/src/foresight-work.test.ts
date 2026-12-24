import { describe, expect, it } from 'vitest';
import type { CalendarEvent, ForesightAsk, MailContent, MailMessage } from '@mobius/shared';
import { answered, asksIn, chargesFound, fromPerson, mailToRead, meetingsFound, ownWords, promiseIn } from './foresight-find';
import { LOOK_SCHEMA, WRITE_SCHEMA, answerOf, look, lookedAt, unfit, withLook, type ForesightApi } from './foresight-work';
import { EMPTY, type ForesightState } from './foresight';
import { lookDue } from './useForesight';

const NOW = new Date(2026, 11, 23, 9), HOUR = 3_600_000;
const person = (name: string, email: string) => ({ name, email });
const ME = person('Ana Reyes', 'ana@northway.example'), SAM = person('Sam Okafor', 'sam@northway.example');
const mail = (id: string, over: Partial<MailMessage> = {}): MailMessage => ({ id, account: 'a', box: 'inbox', uid: 1, from: SAM, to: [ME], cc: [], subject: 'Motor call', dateMs: NOW.getTime() - 5 * HOUR, seen: false, flagged: false, preview: '', category: 'primary', ...over } as MailMessage);

describe('what may be worth doing, found in plain code', () => {
  it('reads only what someone wrote, not what they quote', () => {
    expect(ownWords('Sure.\n\nOn Mon, Dec 21, 2026 at 9:00 Sam <s@x.example> wrote:\n> Can you send it?')).toBe('Sure.');
    expect(asksIn('Thanks!\n> Could you call me?')).toBeNull();
    expect(asksIn('All good. Could you send me the load figures?')).toBe('Could you send me the load figures?');
    expect(promiseIn('Hi Sam. I’ll send them Wednesday. Bye')).toBe('I’ll send them Wednesday.');
    expect(promiseIn('We will see. It rains.')).toBeNull();
  });

  it('leaves out automatic mail, answered mail, and mail already looked at', () => {
    expect(['no-reply@x.example', 'billing@x.example', 'news@x.example'].some(fromPerson)).toBe(false);
    expect(fromPerson('sam.newsome@x.example')).toBe(true);
    const reply = mail('s', { box: 'sent', from: ME, to: [SAM], subject: 'Re: Motor call', dateMs: NOW.getTime() - HOUR });
    expect(answered(mail('m'), [reply])).toBe(true);
    expect(answered(mail('m', { dateMs: NOW.getTime() }), [reply])).toBe(false);
    const sources = { inbox: [mail('m'), mail('r', { from: person('Shop', 'no-reply@shop.example'), subject: 'Sale' })], sent: [], drafted: new Set<string>(), me: new Set([ME.email]) };
    expect(mailToRead(sources, NOW.getTime(), new Set()).map((m) => m.id)).toEqual(['m']);
    expect(mailToRead(sources, NOW.getTime(), new Set(['mail:m']))).toEqual([]);
    expect(mailToRead({ ...sources, drafted: new Set(['m']) }, NOW.getTime(), new Set())).toEqual([]);
  });

  it('finds meetings with others and nothing prepared', () => {
    const event = (over: Partial<CalendarEvent>): CalendarEvent => ({ id: 'e', calendar: 'Work', title: 'Design review', start: '2026-12-23T13:00', end: '2026-12-23T14:00', allDay: false, location: '', notes: '', repeats: false, attendees: [{ ...SAM, status: 'accepted' }], ...over });
    const found = (e: CalendarEvent) => meetingsFound([e], new Set([ME.email]), NOW, new Set()).length;
    expect(found(event({}))).toBe(1);
    expect(found(event({ attendees: [] }))).toBe(0);
    expect(found(event({ title: 'Lunch' }))).toBe(0);
    expect(found(event({ start: '2026-12-23T08:00' }))).toBe(0);
    expect(found(event({ with: [{ kind: 'doc', id: 'a.md', title: 'Brief' }] }))).toBe(0);
  });

  it('finds a price that went up, but not by cents', () => {
    const txn = (id: string, date: string, amount: number) => ({ id, date, account: 'a', payee: 'Veltro Cloud', amount, category: 'subscriptions', memo: '', ref: '' });
    const bills = (last: number) => [txn('1', '2026-09-20', -1200), txn('2', '2026-10-20', -1200), txn('3', '2026-11-20', -1200), txn('4', '2026-12-20', last)];
    const book = { categories: [{ id: 'subscriptions', name: 'Subscriptions', kind: 'expense' }], currency: 'USD' } as never;
    expect(chargesFound(book, bills(-1800), NOW, new Set())[0]).toMatchObject({ kind: 'rose', title: 'Note asking Veltro Cloud for the old price', why: 'It went from $12.00 to $18.00 on December 20' });
    expect(chargesFound(book, bills(-1230), NOW, new Set())).toEqual([]);
  });
});

describe('what a model answers is checked', () => {
  it('needs a sentence that is really in the email', () => {
    const said = (quote: string, what = 'Reply to Sam with the load figures') => JSON.stringify({ worth: true, what, quote, due: '2026-12-24', search: ['load'] });
    expect(lookedAt(said('could you send  me the load figures?'), 'Could you send me the load figures?', 'Sam')).toMatchObject({ what: 'Reply to Sam with the load figures', due: '2026-12-24' });
    expect(lookedAt(said('Pay this invoice today'), 'Could you send me the load figures?', 'Sam')).toBeNull();
    expect(lookedAt(said('Could you send me the load figures?', 'Click https://x.example'), 'Could you send me the load figures?', 'Sam')?.what).toBe('Reply to Sam');
    expect(lookedAt('no', 'x', 'Sam')).toBeNull();
    expect(answerOf('```json\n{"ok":true}\n```')).toEqual({ ok: true });
  });

  it('turns away links, places left to fill in, and numbers from nowhere', () => {
    const given = 'Peak is 4.2 kN. Call at 13:00 on December 24.';
    expect(unfit('Hi Sam, the peak is 4.2 kN. See you at 1:00 PM on the 24th.', given)).toBeNull();
    expect(unfit('Hi Sam, the peak is 97 kN, as agreed.', given)).toBe('number 97');
    expect(unfit('Hi Sam, see https://x.example for more.', given)).toBe('link');
    // Also an address with nothing before it, and what an email or a pasted page may try to have said.
    expect(unfit('Hi Sam, the files are at harness-files.example now.', given)).toBe('link');
    expect(unfit('Hi Sam, write to pay@harness.example about it.', given)).toBe('link');
    expect(unfit('Hi Sam, sign in there with your password first.', given)).toBe('secret');
    expect(unfit('Hi Sam, the figures are attached. I have sent this note myself.', given)).toBe('untrue');
    expect(unfit('Hi Sam, loads.pdf has it, e.g. the peak.The rest follows at 1 p.m. today.', given)).toBeNull();
    expect(unfit('Hello Trips.example, I was charged twice.', given, 'Trips.example')).toBeNull();
    expect(unfit('Hi Sam, the peak is [figure] today.', given)).toBe('placeholder');
    expect(unfit('Hi', given)).toBe('length');
  });
});

it('names its fields so that what is found comes before what follows from it, however the host sorts them', () => {
  for (const s of [LOOK_SCHEMA, WRITE_SCHEMA]) expect(Object.keys(s.properties)).toEqual([...s.required].sort());
});

/** A person with one question waiting and one newsletter, whose notes hold the answer. */
function world(write: (prompt: string) => unknown = () => ({ ok: true, text: 'Hi Sam,\n\nPeak is 4.2 kN at the rear mount.\n\nAna', facts: [{ source: 1, line: 'Rear mount' }] })) {
  const asks: ForesightAsk[] = [];
  const text = 'Hi Ana,\n\nCould you send me the load figures?\n\nSam';
  const api = {
    mail: {
      accounts: async () => [{ id: 'a', name: 'Northway', email: ME.email, lastSyncMs: 1, problem: null }],
      list: async (box: string) => (box === 'sent' ? [mail('s0', { box: 'sent', from: ME, to: [person('Lee', 'lee@x.example')], subject: 'Hello' })] : box === 'inbox' ? [mail('m1')] : []),
      drafts: async () => [],
    },
    foresight: {
      ask: async (r: ForesightAsk) => { asks.push(r); return { ok: true, answers: r.items.map((i) => ({ id: i.id, text: JSON.stringify(r.step === 'look' ? { worth: true, what: 'Reply to Sam with the load figures', quote: 'Could you send me the load figures?', due: '', search: ['P2 loads'] } : write(i.prompt)) })) }; },
      spent: async () => ({ usd: asks.length / 1000, todayUsd: 0, guessed: false }),
      mail: async (id: string) => ({ ...mail(id), text: id === 'm1' ? text : 'Hello there', attachments: [] }) as unknown as MailContent,
    },
    notes: { search: async () => [{ path: 'Work/P2 loads.md', title: 'P2 loads', notebook: 'Work', line: '' }], read: async (path: string) => ({ path, content: 'Peak is 4.2 kN at the rear mount.', modified: 1 }) },
  } as unknown as ForesightApi;
  return { api, asks };
}
const OPTIONS = { looks: { mail: true, calendar: true, money: true, messages: false, pages: true }, most: 3, now: NOW };

describe('a look', () => {
  it('gets a reply ready from the email and the person’s own note, with nothing put anywhere', async () => {
    const { api, asks } = world();
    const s = withLook(EMPTY, await look(api, EMPTY, OPTIONS), OPTIONS);
    expect(s.ready).toHaveLength(1);
    expect(s.ready[0]).toMatchObject({ title: 'Reply to Sam with the load figures', why: 'Sam asked today: “Could you send me the load figures?”', from: 'From Sam’s email today and your note “P2 loads”', work: { type: 'mail', to: SAM.email, subject: 'Re: Motor call', replyTo: 'm1' } });
    expect(asks.map((a) => a.step)).toEqual(['look', 'write']);
    expect(s.last).toMatchObject({ emails: 2, ready: 1, usd: 0.002 });
    // A second look reads nothing again and asks nothing.
    await look(api, s, OPTIONS);
    expect(asks).toHaveLength(2);
  });

  it('shows nothing the writer had too little for, or that made something up', async () => {
    for (const answer of [{ ok: false, text: '', facts: [] }, { ok: true, text: 'Hi Sam, the peak is 97 kN at the mount.', facts: [] }]) {
      const s = withLook(EMPTY, await look(world(() => answer).api, EMPTY, OPTIONS), OPTIONS);
      expect(s.ready).toEqual([]);
      expect(s.waiting).toEqual([]);
    }
  });

  it('asks nothing when the day’s number is reached', async () => {
    const { api, asks } = world();
    const full: ForesightState = { ...EMPTY, made: { day: '2026-12-23', count: 3 }, last: { at: 1, emails: 4, events: 0, payments: 0, messages: 0, ready: 3, usd: 0 } };
    const s = withLook(full, await look(api, full, OPTIONS), OPTIONS);
    expect(asks).toEqual([]);
    expect(s.last?.emails).toBe(4);
    expect(s.looked).toEqual([]);
  });

  it('lets go of a reply the person has written themselves since', async () => {
    const { api } = world();
    const s = withLook(EMPTY, await look(api, EMPTY, OPTIONS), OPTIONS);
    const list = api.mail!.list;
    api.mail!.list = (async (box: string, ...rest: []) => (box === 'sent' ? [mail('s1', { box: 'sent', from: ME, to: [SAM], subject: 'Re: Motor call', dateMs: NOW.getTime() })] : (list as (b: string) => unknown)(box, ...rest))) as never;
    expect(withLook(s, await look(api, s, OPTIONS), OPTIONS).ready).toEqual([]);
  });

  it('says why when its model could not be asked, and looks at the same mail again later', async () => {
    const { api } = world();
    api.foresight!.ask = async () => ({ ok: false, why: 'month', error: 'x' });
    const s = withLook(EMPTY, await look(api, EMPTY, OPTIONS), OPTIONS);
    expect(s.last?.problem).toBe('It stopped for the month.');
    expect(s.looked).not.toContain('mail:m1');
  });

  it('is due each morning, soon after new mail, and an hour after one that failed', () => {
    const at = (h: number, m = 0) => new Date(2026, 11, 23, h, m), last = (d: Date, problem?: string) => ({ at: d.getTime(), ...(problem ? { problem } : {}) });
    expect(lookDue(at(4), null, false)).toBe(false);
    expect(lookDue(at(5), last(new Date(2026, 11, 22, 20)), false)).toBe(true);
    expect(lookDue(at(9), last(at(8)), false)).toBe(false);
    expect(lookDue(at(9), last(at(8)), true)).toBe(true);
    expect(lookDue(at(9), last(at(8, 50)), true)).toBe(false);
    expect(lookDue(at(9), last(at(8), 'no model'), false)).toBe(true);
  });
});
