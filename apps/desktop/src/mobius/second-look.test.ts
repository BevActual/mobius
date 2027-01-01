import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalendarEvent, LookFound } from '@mobius/shared';
import { addressesIn, busyTimes, checkOf, heldChecks, lookAt, namesIn, writeClock } from './second-look';

const NOW = new Date(2027, 0, 6, 9, 0);
const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: 'e1', calendar: 'Work', title: 'Motor call', start: '2027-01-08T10:00', end: '2027-01-08T10:30', allDay: false, location: '', notes: '', repeats: false, ...over });
const count = (over = {}): LookFound => ({ kind: 'count', words: 'ten', to: 'eight', said: 'eight', what: 'packs', line: 2, text: 'We’ll have ten packs.', from: { in: 'sent', name: 'Priya Nair', email: 'priya@x.example', subject: 'P2', day: '2027-01-05' }, too: { in: 'received', name: 'Veltro Cells', email: 'v@x.example', subject: 'Quote', day: '2027-01-05' }, ...over } as LookFound);

describe('what was found, in words', () => {
  it('says who was told what, and offers the same word', () => {
    expect(checkOf(count(), false, NOW)).toMatchObject({ app: 'mail', title: 'You told Priya eight packs yesterday', detail: 'Veltro’s email says eight too.', fix: { do: 'swap', to: 'eight', label: 'Change to eight' } });
    expect(checkOf(count({ too: null }), false, NOW).detail).toBe('This message says ten.');
  });
  it('opens the other place when a document is shared, since either may be wrong', () => {
    const from = { in: 'cell', app: 'sheets', workbook: 'P2 budget', sheet: 'Costs', row: 4, title: 'P2 budget', day: null };
    expect(checkOf(count({ words: 'Eight', to: 'Ten', said: '10', from, too: null }), true, NOW)).toMatchObject({ app: 'sheets', title: 'P2 budget, row 4 says ten packs', detail: 'This document says eight.', fix: { do: 'open', target: { app: 'sheets', workbook: 'P2 budget', sheet: 'Costs' } } });
  });
  it('names the right weekday, and a missing file with or without a guess', () => {
    expect(checkOf({ kind: 'weekday', words: 'Friday, January 14', to: 'Thursday, January 14', day: '2027-01-14', right: 'Thursday', line: 0, text: '' }, false, NOW)).toMatchObject({ fix: { label: 'Change to Thursday' } });
    expect(checkOf({ kind: 'attach', words: 'attached', file: { path: 'P2/Build brief.md', title: 'Build brief' }, line: 0, text: '' }, false, NOW)).toMatchObject({ title: 'Nothing is attached yet', detail: 'You probably mean “Build brief”.', fix: { do: 'attach' } });
    expect(checkOf({ kind: 'attach', words: 'attached', file: null, line: 0, text: '' }, false, NOW).fix?.do).toBe('pick');
  });
});

describe('a time when something is on', () => {
  const busy = (text: string, events: CalendarEvent[], subject = 'P2 build', to = ['priya@x.example']) => busyTimes({ text, subject, to }, async () => events, NOW);
  it('says what is on and the next free time, written the same way', async () => {
    const [c, ...more] = await busy('I can walk you through the plan on Friday at 10:00.', [event()]);
    expect(more).toEqual([]);
    expect(c).toMatchObject({ words: '10:00', fix: { do: 'swap', to: '10:30' } });
    expect(c!.detail).toContain('Motor call, until');
  });
  it('leaves alone the event the message is about, and a free time', async () => {
    expect(await busy('See you at the motor review on Friday at 10:00.', [event({ title: 'Motor review' })])).toEqual([]);
    expect(await busy('Friday at 10:00 works.', [event({ attendees: [{ name: 'Priya', email: 'priya@x.example', status: 'accepted' }] as never })])).toEqual([]);
    expect(await busy('Friday at 11:00 works.', [event()])).toEqual([]);
  });
  it('leaves alone the meeting just booked with who it goes to, but not another at that time', async () => {
    const review = event({ id: 'review', title: 'P2 brake kit review with Priya' });
    const going = (more: object) => ({ text: 'Friday at 10:00 works. I’ve put it in for half an hour.', subject: 'Re: Brake kit', to: ['priya@x.example'], ...more });
    const told = (events: CalendarEvent[], more: object) => busyTimes(going(more), async () => events, NOW);
    expect(await told([review], {})).toHaveLength(1);
    expect(await told([review], { people: namesIn('priya@x.example') })).toEqual([]);
    expect(await told([event({ title: 'Review', with: [{ kind: 'mail', id: 'a/inbox/7', title: 'Brake kit' }] })], { replyTo: 'a/inbox/7' })).toEqual([]);
    const [clash, ...more] = await told([review, event()], { people: ['priya'] });
    expect(more).toEqual([]);
    expect(clash!.detail).toContain('Motor call');
  });
  it('reads the names of who it goes to', () => {
    expect(namesIn('Priya Nair <pn@x.example>, sales@y.example, sam.lee@z.example')).toEqual(['priya', 'nair', 'sam', 'lee']);
  });
  it('writes a time as it was written', () => {
    expect(writeClock('10:00', '2027-01-08T10:00', '2027-01-08T11:00')).toBe('11:00');
    expect(writeClock('3pm', '2027-01-08T15:00', '2027-01-08T16:00')).toBe('4pm');
    expect(writeClock('3 PM', '2027-01-08T15:00', '2027-01-08T16:30')).toBe('4:30 PM');
    expect(writeClock('11am', '2027-01-08T11:00', '2027-01-08T13:00')).toBe('1pm');
    expect(writeClock('14:00', '2027-01-08T14:00', '2027-01-08T15:15')).toBe('15:15');
  });
});

describe('looking', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('reads addresses, and asks nothing when it is off or there is nothing written', async () => {
    expect(addressesIn('Priya <Priya@x.example>, sam@y.example')).toEqual(['priya@x.example', 'sam@y.example']);
    const look = vi.fn().mockResolvedValue({ ok: true, found: [count()] });
    const store = new Map<string, string>();
    vi.stubGlobal('window', { mobius: { follow: { look } }, localStorage: { getItem: (k: string) => store.get(k) ?? null } });
    expect(await lookAt({ text: ' ', subject: '' })).toEqual([]);
    expect(await lookAt({ text: 'ten packs', subject: '' })).toHaveLength(1);
    store.set('mobius.secondLook', 'off');
    expect(await lookAt({ text: 'ten packs', subject: '' })).toEqual([]);
    expect(look).toHaveBeenCalledTimes(1);
  });
  it('lets a message go when the search fails', async () => {
    vi.stubGlobal('window', { mobius: { follow: { look: () => Promise.reject(new Error('gone')) } }, localStorage: { getItem: () => null } });
    expect(await lookAt({ text: 'ten packs', subject: '' })).toEqual([]);
  });
});

describe('what can be worked out again', () => {
  const chance = (over = {}): LookFound => ({ kind: 'chance', words: '= .012', to: '= .025', test: 't(22) = 2.41', half: true, crosses: false, swap: true, math: false, line: 2, text: 't(22) = 2.41, p = .012', ...over });
  it('says what the test gives, and offers it where it can be written over', () => {
    expect(checkOf(chance(), true)).toMatchObject({ title: 't(22) = 2.41 gives p = .025', detail: 'This document says p = .012. It’s right only if you expected one side before you looked.', fix: { do: 'swap', to: '= .025', label: 'Change to .025' } });
    expect(checkOf(chance({ words: '< .05', to: '= .230', half: false, crosses: true }), false)).toMatchObject({ detail: 'This message says p < .05. That is on the other side of .05.', fix: { label: 'Change to .230' } });
    expect(checkOf(chance({ swap: false }), true).fix?.do).toBe('show');
    expect(checkOf(chance({ swap: false, math: true }), true).fix).toBeNull();
  });
  it('asks before papers are looked up, and says which are not as they should be', () => {
    expect(checkOf({ kind: 'papers', ids: ['a', 'b'], words: 'a', line: 0, text: '' }, true)).toMatchObject({ title: '2 papers haven’t been looked up', fix: { do: 'papers', ids: ['a', 'b'] } });
    const held = heldChecks([{ id: 'a', title: 'One', state: 'right' }, { id: 'b', title: 'Two', state: 'withdrawn' }, { id: 'c', title: 'Three', state: 'other', is: 'Four' }], 'As shown [@a].\nAnd [@b; @c].');
    expect(held.map((h) => [h.title, h.paper, h.text])).toEqual([['This paper was withdrawn', 'b', 'And [@b; @c].'], ['This DOI is another paper’s', 'c', 'And [@b; @c].']]);
  });
});
