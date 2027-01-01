import { describe, expect, it } from 'vitest';
import { saysFound } from './DbLinks';

const found = (f: Partial<Parameters<typeof saysFound>[0]>) => saysFound({ ok: true, names: 0, found: 0, missing: [], missingCount: 0, twice: [], ...f }, 'suppliers');

describe('what linking a column of names would find', () => {
  it('says how many names are there, which are not, and which are there more than once', () => {
    expect(found({})).toBe('');
    expect(found({ names: 4, found: 4 })).toBe('All 4 names are in suppliers.');
    expect(found({ names: 1, found: 1, by: 'Email' })).toBe('The one name here is in suppliers, by Email.');
    expect(found({ names: 5, found: 0, missing: ['a'], missingCount: 5 })).toBe('None of the 5 names here is in suppliers.');
    expect(found({ names: 5, found: 3, missing: ['Lumen', 'Pike'], missingCount: 2 })).toBe('3 of 5 names are in suppliers. Not there: Lumen and Pike.');
    expect(found({ names: 90, found: 30, missing: ['a', 'b', 'c', 'd'], missingCount: 60 })).toBe('30 of 90 names are in suppliers. Not there: a, b, c and 57 more.');
    expect(found({ names: 2, found: 1, twice: ['Pike'] })).toBe('1 of 2 names are in suppliers. More than one row is called Pike, so that one waits for you to pick.');
  });
});
