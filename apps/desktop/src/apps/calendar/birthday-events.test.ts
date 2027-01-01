import { describe, expect, it } from 'vitest';
import type { Contact } from '@mobius/shared';
import { birthdayEvents, birthdayOf } from './birthday-events';

const person = (id: string, name: string, birthday: string): Contact =>
  ({ book: '', id, name, emails: [], phones: [], org: '', title: '', note: '', birthday, addresses: [], urls: [], groups: [], photo: '' }) as unknown as Contact;

describe('birthdays in Calendar', () => {
  it('puts each birthday in the days shown, with the age when the year is known', () => {
    const got = birthdayEvents([person('a', 'Ana Ribeiro', '1990-12-12'), person('b', 'Ben', '--12-01'), person('c', 'Cai', '')], '2026-11-30', '2027-01-03', -540);
    expect(got.map((e) => [e.start, e.title, e.readOnly, e.alert, e.calendar])).toEqual([
      ['2026-12-01', "Ben's birthday", true, -540, 'Birthdays'],
      ['2026-12-12', "Ana Ribeiro's birthday (36)", true, -540, 'Birthdays'],
    ]);
    expect(got[0]!.end).toBe('2026-12-02');
    expect(birthdayEvents([person('z', 'Zoe', '--12-31')], '2026-12-31', '2026-12-31', null)[0]!.end).toBe('2027-01-01');
    expect(birthdayOf(got[1]!)).toEqual({ book: '', id: 'a' });
  });
  it('shows someone kept in two address books once', () => {
    const got = birthdayEvents([person('a', 'Ana Ribeiro', '1990-12-12'), { ...person('x', 'Ana Ribeiro', '1990-12-12'), book: 'Google' }, person('b', 'Ben', '--12-12')], '2026-12-01', '2026-12-31', null);
    expect(got.map((e) => e.title)).toEqual(["Ana Ribeiro's birthday (36)", "Ben's birthday"]);
  });
  it('keeps 29 February on the 28th in other years, and nothing before birth', () => {
    const leap = person('l', 'Leo', '2024-02-29');
    expect(birthdayEvents([leap], '2023-01-01', '2028-12-31', null).map((e) => e.start)).toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
    expect(birthdayEvents([leap], '2024-02-29', '2024-02-29', null)[0]!.title).toBe("Leo's birthday");
  });
});
