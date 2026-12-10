import { describe, expect, it } from 'vitest';
import type { Contact } from '@mobius/shared';
import { birthdaysSoon, changedFields, daysToBirthday, draftOf, duplicates, initialsOf, keeperOf, letterOf, mergedDraft, shownIn, turning } from './contacts-logic';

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
