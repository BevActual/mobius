import { describe, expect, it } from 'vitest';
import { DEFAULT_GENERATOR, WORDS, entryTitle, findEntries, generate, groupAndBelow, randomBelow, siteOf, strengthBits, strengthWords, type PasswordEntry } from './passwords-format';

const entry = (title: string, more: Partial<PasswordEntry> = {}): PasswordEntry => ({ id: title, group: null, title, username: '', url: '', notes: '', tags: [], hasPassword: true, hasOtp: false, modified: null, expires: null, ...more });

describe('passwords', () => {
  it('makes passwords with every kind of character asked for', () => {
    for (let i = 0; i < 50; i++) {
      const p = generate(DEFAULT_GENERATOR);
      expect(p).toHaveLength(20);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/\d/);
      expect(p).toMatch(/[^a-zA-Z\d]/);
    }
    expect(generate({ kind: 'characters', length: 12, digits: false, symbols: false })).toMatch(/^[a-zA-Z]{12}$/);
    expect(generate({ kind: 'characters', length: 2, digits: false, symbols: false })).toHaveLength(8);
    const phrase = generate({ kind: 'words', length: 5, digits: false, symbols: true });
    expect(phrase.split('-')).toHaveLength(5);
    expect(phrase.split('-').every((w) => WORDS.includes(w))).toBe(true);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    expect(WORDS.length).toBeGreaterThan(300);
  });

  it('draws evenly, throwing away the uneven top', () => {
    const seq = [0xffff_fffe, 7];
    let i = 0;
    const fake = (b: Uint32Array) => { b[0] = seq[i++]!; return b; };
    // 0xfffffffe is above the largest multiple of 10, so it is thrown away; 7 is kept.
    expect(randomBelow(10, fake)).toBe(7);
    expect(randomBelow(1)).toBe(0);
  });

  it('judges strength', () => {
    expect(strengthWords(strengthBits('password'))).toBe('Weak');
    expect(strengthWords(strengthBits('aaaaaaaaaaaaaaaaaaaa'))).toBe('Weak');
    expect(strengthWords(strengthBits('Tr0ub4dor&3x'))).toBe('Strong');
    expect(strengthBits('acorn-bacon-cabin-dance-eagle')).toBeGreaterThanOrEqual(40);
    expect(strengthWords(strengthBits(generate(DEFAULT_GENERATOR)))).toBe('Very strong');
  });

  it('finds entries by title, site, name and tag', () => {
    const list = [entry('Bank', { url: 'https://www.mybank.example/login', username: 'ann' }), entry('Mail', { username: 'ann@x.example', tags: ['work'] }), entry('', { url: 'shop.example' })];
    expect(siteOf('https://www.mybank.example/login')).toBe('mybank.example');
    expect(siteOf('shop.example')).toBe('shop.example');
    expect(siteOf('')).toBe('');
    expect(findEntries(list, '').map(entryTitle)).toEqual(['Bank', 'Mail', 'shop.example']);
    expect(findEntries(list, 'mybank').map((e) => e.title)).toEqual(['Bank']);
    expect(findEntries(list, 'ann').map((e) => e.title)).toEqual(['Bank', 'Mail']);
    expect(findEntries(list, 'work').map((e) => e.title)).toEqual(['Mail']);
    expect(groupAndBelow([{ id: 'a', name: 'A', parent: null }, { id: 'b', name: 'B', parent: 'a' }, { id: 'c', name: 'C', parent: 'b' }, { id: 'd', name: 'D', parent: null }], 'a')).toEqual(new Set(['a', 'b', 'c']));
  });
});

describe('the security check in words', () => {
  it('puts the most serious finding first and says nothing when all is well', async () => {
    const { issuesOf, issueRank } = await import('./passwords-format');
    expect(issuesOf({ weak: true, reused: 2, breached: 1200 })).toEqual(['Found in data breaches 1,200 times', 'Also used for 2 other entries', 'Weak']);
    expect(issuesOf({ weak: false, reused: 0, breached: null })).toEqual([]);
    expect(issueRank({ weak: true, reused: 0, breached: null })).toBeLessThan(issueRank({ weak: false, reused: 1, breached: null }));
  });
});
