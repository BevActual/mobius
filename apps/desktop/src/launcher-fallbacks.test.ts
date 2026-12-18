import { describe, expect, it } from 'vitest';
import { fallbackName, moveFallback, searchUrl, settleFallbacks } from './launcher-fallbacks';

const links = [{ id: 'w', name: 'wiki', url: 'https://en.wikipedia.org/w/index.php?search={query}' }, { id: 'h', name: 'home', url: 'https://example.com' }];

describe('launcher fallbacks', () => {
  it('starts with Ask Mobius, Start a task, then Search the web, and offers quicklinks that take words, off', () => {
    expect(settleFallbacks([], links)).toEqual([{ id: 'ask', on: true }, { id: 'task', on: true }, { id: 'web', on: true }, { id: 'ql:w', on: false }]);
  });

  it('keeps the chosen order, drops a quicklink that has gone, and keeps each once', () => {
    const kept = [{ id: 'ql:w', on: true }, { id: 'ql:gone', on: true }, { id: 'web', on: false }, { id: 'ql:w', on: false }];
    expect(settleFallbacks(kept, links)).toEqual([{ id: 'ql:w', on: true }, { id: 'web', on: false }, { id: 'ask', on: true }, { id: 'task', on: true }]);
    expect(moveFallback(settleFallbacks(kept, links), 'ask', -1).map((c) => c.id)).toEqual(['ql:w', 'ask', 'web', 'task']);
  });

  it('builds the search address and names each one', () => {
    expect(searchUrl('duckduckgo', ' red & blue ')).toBe('https://duckduckgo.com/?q=red%20%26%20blue');
    expect(searchUrl('google', 'x')).toBe('https://www.google.com/search?q=x');
    expect(fallbackName('ql:w', links)).toBe('Search wiki');
    expect(fallbackName('web', links)).toBe('Search the web');
  });
});
