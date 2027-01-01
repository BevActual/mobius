import { describe, expect, it } from 'vitest';
import type { CalendarEvent, Contact, MailMessage, TaskItem } from '@mobius/shared';
import { dayWords, docRows, eventRows, inOrder, lengthWords, mailRows, saysEmail, saysName, taskRows, whomOf, type Whom } from './between';
import { latelyOf } from './lately';

const now = new Date(2026, 11, 30, 12, 0);
const person = (id: string, name: string, email = ''): Contact => ({ book: 'Contacts', id, name, emails: email ? [{ value: email, label: '' }] : [], phones: [], addresses: [], urls: [], org: '', title: '', note: '', birthday: '', groups: [], photo: '', version: '1' }) as unknown as Contact;
const priya = person('p', 'Priya Nair', 'Priya@Northway.example');
const whom: Whom = whomOf(priya, [priya], [{ account: 'a', channel: 'c', name: 'priya nair', last: 1 }]);
const mail = (id: string, more: Partial<MailMessage>): MailMessage => ({ id, account: 'x', box: 'inbox', uid: 1, from: { name: 'Priya', email: 'priya@northway.example' }, to: [{ name: '', email: 'me@x.example' }], cc: [], subject: id, dateMs: now.getTime() - 3_600_000, seen: true, flagged: false, preview: '', category: 'primary', attachments: [], ...more });
const event = (id: string, start: string, end: string, more: Partial<CalendarEvent> = {}): CalendarEvent => ({ id, calendar: 'Personal', title: id, start, end, allDay: false, location: '', notes: '', repeats: false, attendees: [{ name: '', email: 'priya@northway.example', status: 'accepted' }], ...more });
const task = (text: string, more: Partial<TaskItem> = {}): TaskItem => ({ line: 1, text, done: false, due: null, ...more });

describe('who is looked for', () => {
  it('a whole name or address, never a part of another', () => {
    expect(saysName('Send the plan to Priya  NAIR.', 'Priya Nair')).toBe(true);
    expect(saysName('Priya Nairobi', 'Priya Nair')).toBe(false);
    expect(saysEmail('to ana@x.com.', 'ana@x.com')).toBe(true);
    expect(saysEmail('to susana@x.com', 'ana@x.com')).toBe(false);
    expect(saysEmail('to ana@x.com.au', 'ana@x.com')).toBe(false);
  });
  it('a first name alone, or a name two cards have, is not enough', () => {
    expect(whomOf(person('a', 'Ana'), [], []).name).toBe('');
    expect(whomOf(priya, [priya, person('q', 'priya nair')], [{ account: 'a', channel: 'c', name: 'Priya Nair', last: 1 }])).toMatchObject({ name: '', chats: [] });
    expect(whom).toMatchObject({ name: 'Priya Nair', emails: ['priya@northway.example'], chats: [{ channel: 'c' }] });
  });
});

describe('between you', () => {
  it('has the newest message of each conversation, and says only what is known', () => {
    const rows = mailRows([
      mail('old', { dateMs: 1, messageId: '<1>' }), mail('new', { messageId: '<2>', references: ['<1>'], needsReply: true }), mail('mine', { box: 'sent', from: { name: '', email: 'me@x.example' }, to: [{ name: '', email: 'PRIYA@northway.example' }], messageId: '<3>', dateMs: 2 }),
      mail('other', { from: { name: '', email: 'notpriya@northway.example' } }),
    ], whom, now);
    expect(rows.map((r) => [r.title, r.sub])).toEqual([['new', 'Waits for your answer'], ['mine', 'From you']]);
  });
  it('has the next meetings first, then the past ones newest first', () => {
    const rows = eventRows([event('past', '2026-12-01T10:00', '2026-12-01T11:00'), event('later', '2027-01-08T10:00', '2027-01-08T11:30'), event('today', '2026-12-30T15:00', '2026-12-30T15:30'), event('hers', '2026-12-30T15:00', '2026-12-30T15:30', { attendees: [] })], whom, now);
    expect(rows.map((r) => r.title)).toEqual(['today', 'later', 'past']);
    expect(rows[0]!.sub).toBe('Today, 30 minutes');
    expect(rows[1]!.sub).toMatch(/, 1 h 30 min$/);
  });
  it('has tasks that name them or came from their mail, meeting or chat, and none that are done', () => {
    const rows = taskRows([{ list: 'Work', tasks: [
      task('Call Priya Nair'), task('Done with Priya Nair', { done: true }), task('Priya something'), task('Answer', { due: '2026-12-31', from: { kind: 'mail', id: 'm1', title: '' } }), task('Chat', { from: { kind: 'message', id: 'a/c/9', title: '' } }), task('Not hers', { from: { kind: 'mail', id: 'm2', title: '' } }),
    ] }], whom, { mail: new Set(['m1']), events: new Set() }, now);
    expect(rows.map((r) => [r.title, r.sub, r.when])).toEqual([['Answer', 'From your email, in Work', 'Tomorrow'], ['Call Priya Nair', 'In Work', ''], ['Chat', 'From your chat, in Work', '']]);
  });
  it('puts what waits first, then the newest', () => {
    const letters = mailRows([mail('ask', { needsReply: true, dateMs: 5 }), mail('new', {})], whom, now);
    const meets = eventRows([event('next', '2026-12-31T10:00', '2026-12-31T11:00'), event('after', '2027-01-02T10:00', '2027-01-02T11:00')], whom, now);
    const docs = docRows([{ path: 'd', title: 'Plan', notebook: 'Work', line: '' }], new Map([['d', now.getTime() - 86_400_000]]), now);
    expect(inOrder(letters, meets, [], docs).map((r) => r.title)).toEqual(['ask', 'next', 'new', 'Plan', 'after']);
  });
  it('says days and lengths in words', () => {
    expect(dayWords(new Date(2026, 11, 29, 23), now)).toBe('Yesterday');
    expect(dayWords(new Date(2025, 5, 2), now)).toContain('2025');
    expect(lengthWords({ start: '2026-12-30', end: '2026-12-31', allDay: true })).toBe('all day');
  });
});

describe('used lately', () => {
  it('goes by mail written, meetings held, chats and what was done from the card, the newest first', () => {
    const people = [priya, person('s', 'Sam Okafor', 'sam@x.example'), person('m', 'Mei Tanaka'), person('g', 'Grace Lee'), person('o', 'Old Friend', 'old@x.example')];
    const ago = (days: number) => now.getTime() - days * 86_400_000;
    expect(latelyOf(people, {
      wrote: [{ email: 'SAM@x.example', name: '', count: 1, lastMs: ago(3) }, { email: 'old@x.example', name: '', count: 9, lastMs: ago(90) }],
      events: [event('met', '2026-12-29T10:00', '2026-12-29T11:00'), event('ahead', '2027-01-05T10:00', '2027-01-05T11:00', { attendees: [{ name: '', email: 'old@x.example', status: '' }] })],
      chats: [{ account: 'a', channel: 'm', name: 'Mei Tanaka', last: ago(2) }], used: { 'Contacts/g': ago(0.1) },
    }, now)).toEqual(['Contacts/g', 'Contacts/p', 'Contacts/m', 'Contacts/s']);
  });
});
