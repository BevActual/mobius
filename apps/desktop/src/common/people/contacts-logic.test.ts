import { describe, expect, it } from 'vitest';
import type { Contact } from '@mobius/shared';
import { cardWords, dialOf, birthdaysSoon, changedFields, daysToBirthday, draftOf, duplicates, initialsOf, keeperOf, letterOf, mergedDraft, shownIn, turning, timeThere } from './contacts-logic';

const person = (id: string, more: Partial<Contact> = {}): Contact => ({
  book: 'Contacts', id, name: id, emails: [], phones: [], org: '', title: '', note: '', birthday: '', addresses: [], urls: [], groups: [], photo: '', version: 'v', ...more,
});

describe('contacts logic', () => {
  it('makes initials and files names under a letter', () => {
    expect(initialsOf('Priya Raman')).toBe('PR');
    expect(initialsOf('ana')).toBe('A');
    expect(initialsOf('')).toBe('?');
    expect(letterOf('Émile Zola')).toBe('E');
    expect(letterOf('+44 7700')).toBe('#');
  });

  it('counts days to a birthday, wrapping the year, and the age turned', () => {
    const now = new Date(2026, 11, 10, 15, 0);
    expect(daysToBirthday('1985-12-10', now)).toBe(0);
    expect(daysToBirthday('--12-24', now)).toBe(14);
    expect(daysToBirthday('1990-01-02', now)).toBe(23);
    expect(daysToBirthday('', now)).toBeNull();
    expect(daysToBirthday('2000-02-29', new Date(2027, 1, 1))).toBe(27);
    expect(turning('1990-01-02', now)).toBe(37);
    expect(turning('--01-02', now)).toBeNull();
    const soon = birthdaysSoon([person('a', { birthday: '--12-24' }), person('b', { birthday: '1990-01-02' }), person('c', { birthday: '--03-01' })], now);
    expect(soon.map((s) => s.contact.id)).toEqual(['a', 'b']);
  });

  it('finds people who are likely the same by email, phone or name', () => {
    const people = [
      person('Priya Raman', { emails: [{ value: 'priya@northway.example', label: '' }] }),
      person('P. Raman', { emails: [{ value: 'PRIYA@northway.example', label: '' }] }),
      person('Sam', { phones: [{ value: '+44 7700 900123', label: '' }] }),
      person('Samuel O', { phones: [{ value: '07700 900123', label: '' }] }),
      person('Ana Lima'),
      person('ana lima'),
      person('Ben'),
      person('ben'),
    ];
    expect(duplicates(people).map((s) => s.map((c) => c.id))).toEqual([['Priya Raman', 'P. Raman'], ['Sam', 'Samuel O'], ['Ana Lima', 'ana lima']]);
  });

  it('merges a set into the fullest card without losing anything', () => {
    const a = person('a', { name: 'Priya', emails: [{ value: 'p@x.example', label: 'work' }], note: 'Met at the fair.' });
    const b = person('b', { name: 'Priya Raman', emails: [{ value: 'P@x.example', label: '' }, { value: 'priya@home.example', label: 'home' }], phones: [{ value: '+1 555 0100', label: 'cell' }], org: 'Northway', note: 'Met at the fair.', groups: ['Work'] });
    const keep = keeperOf([a, b]);
    expect(keep.id).toBe('b');
    const merged = mergedDraft(keep, [a]);
    expect(merged.name).toBe('Priya Raman');
    expect(merged.emails?.map((e) => (typeof e === 'string' ? e : e.value))).toEqual(['P@x.example', 'priya@home.example']);
    expect(merged.note).toBe('Met at the fair.');
    expect(merged.groups).toEqual(['Work']);
  });

  it('shows a place and finds by words, phone digits or group', () => {
    const people = [person('Ana Lima', { book: 'Work', groups: ['Book club'], phones: [{ value: '+351 21 555 1234', label: '' }] }), person('Sam Okafor', { org: 'Axion' })];
    const now = new Date(2026, 0, 1);
    expect(shownIn(people, 'book:Work', '', now).map((c) => c.id)).toEqual(['Ana Lima']);
    expect(shownIn(people, 'group:book club', '', now).map((c) => c.id)).toEqual(['Ana Lima']);
    expect(shownIn(people, 'all', 'axion', now).map((c) => c.id)).toEqual(['Sam Okafor']);
    expect(shownIn(people, 'all', '5551234', now).map((c) => c.id)).toEqual(['Ana Lima']);
  });

  it('sends only the fields an edit changed', () => {
    const c = person('x', { name: 'Ana', org: 'Lima' });
    expect(changedFields(c, { ...draftOf(c), org: 'Rocha' })).toEqual({ org: 'Rocha' });
    expect(changedFields(c, draftOf(c))).toEqual({});
    // The host's JSON has its keys A to Z; the form's in its own order. Neither is a change.
    const fromHost = person('y', { addresses: [JSON.parse('{"label":"work","value":"1 Dock Road"}') as { value: string; label: string }] });
    expect(changedFields(fromHost, { ...draftOf(fromHost), addresses: [{ value: '1 Dock Road', label: 'work' }] })).toEqual({});
  });
});

describe('round 2: people from Mail, anniversaries', () => {
  it('suggests people written to twice who are on no card and not put aside, and names them from their address', async () => {
    const { suggestionsFrom, nameFromEmail, yearsOn } = await import('./contacts-logic');
    const known = [person('priya', { emails: [{ value: 'Priya@Northway.example', label: '' }] })];
    const found = [
      { email: 'priya@northway.example', name: 'Priya', count: 9, lastMs: 0 },
      { email: 'lena.ortiz@studio.example', name: '', count: 3, lastMs: 0 },
      { email: 'dev@x.example', name: 'Dev', count: 4, lastMs: 0 },
      { email: 'once@x.example', name: 'Once', count: 1, lastMs: 0 },
    ];
    expect(suggestionsFrom(found, known, ['DEV@x.example']).map((c) => c.email)).toEqual(['lena.ortiz@studio.example']);
    expect(nameFromEmail({ email: 'lena.ortiz@studio.example', name: '' })).toBe('Lena Ortiz');
    expect(nameFromEmail({ email: 'a@b.example', name: 'Ana Lima' })).toBe('Ana Lima');
    expect(yearsOn('2012-06-09', new Date(2026, 5, 1))).toBe(14);
    expect(yearsOn('--06-09', new Date(2026, 5, 1))).toBeNull();
  });

  it('puts anniversaries in the Birthdays calendar beside birthdays', async () => {
    const { birthdayEvents, birthdayOf } = await import('../../apps/calendar/birthday-events');
    const events = birthdayEvents([person('priya', { name: 'Priya Raman', birthday: '1985-06-09', anniversary: '2012-06-09' })], '2026-06-01', '2026-06-30', null);
    expect(events.map((e) => e.title)).toEqual(["Priya Raman's anniversary (14)", "Priya Raman's birthday (41)"]);
    expect(events.map((e) => birthdayOf(e))).toEqual([{ book: 'Contacts', id: 'priya' }, { book: 'Contacts', id: 'priya' }]);
  });
});

describe('what Mobius is told of the open card', () => {
  it('says who they are and how to write to them, and only that there is a number and an address', () => {
    const words = cardWords(person('priya', { name: 'Priya Raman', title: 'Buyer', org: 'Northway', emails: [{ value: 'priya@northway.example', label: 'work' }], phones: [{ value: '+44 7700 900123', label: 'cell' }], addresses: [{ value: '1 Dock Road', label: '' }], note: 'Likes mornings' }));
    for (const said of ['Name: Priya Raman', 'Work: Buyer, Northway', 'Email: priya@northway.example (work)', 'Note: Likes mornings', 'also has phone numbers and postal addresses']) expect(words).toContain(said);
    for (const kept of ['7700', 'Dock Road', 'Birthday']) expect(words).not.toContain(kept);
  });
});

describe('the time where someone is', () => {
  const at = new Date('2026-12-23T20:30:00Z');
  it('comes from a country that keeps one time, with the day when it is another one', () => {
    const berlin = at.toLocaleTimeString(undefined, { timeZone: 'Europe/Berlin', hour: 'numeric', minute: '2-digit' });
    if (new Date().getTimezoneOffset() !== -60) expect(timeThere([{ value: '+49 30 5550 1123' }], at)).toContain(berlin);
    expect(timeThere([{ value: '+81 3 5550 4410' }], at)).toMatch(/Thu/);
  });
  it('says nothing for a country with several times, or a number without its country', () => {
    expect(timeThere([{ value: '+1 415 555 0142' }, { value: '030 5550' }], at)).toBeNull();
  });
});

it('a number is dialed as digits, without its extension', () => {
  expect(dialOf('+44 (0)7700 900-123')).toBe('+447700900123');
  expect(dialOf('(555) 010-0199 ext. 12')).toBe('5550100199');
  expect(dialOf('555 010 0199 x12')).toBe('5550100199');
  expect(dialOf('ask Sam')).toBe('');
});
