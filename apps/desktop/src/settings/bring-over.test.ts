import { describe, expect, it } from 'vitest';
import { broughtOverLine, webStorePage } from './sections';

describe('bringing pages over from another browser', () => {
  it('says what came over, in plain words', () => {
    expect(broughtOverLine({ ok: true, bookmarks: 1, history: 340 })).toBe('Added 1 bookmark and 340 pages of history.');
    expect(broughtOverLine({ ok: true, bookmarks: 12 })).toBe('Added 12 bookmarks.');
    expect(broughtOverLine({ ok: true, bookmarks: 0, history: 0 })).toBe('Added 0 bookmarks and 0 pages of history. Everything was already here.');
  });
  it('keeps the part that worked and says what did not', () => {
    expect(broughtOverLine({ ok: true, bookmarks: 3, problems: ['This profile has no history.'] })).toBe('Added 3 bookmarks. This profile has no history.');
  });
  it('links an extension to its store page', () => {
    expect(webStorePage('abcdefghijklmnopabcdefghijklmnop')).toBe('https://chromewebstore.google.com/detail/abcdefghijklmnopabcdefghijklmnop');
  });
});
