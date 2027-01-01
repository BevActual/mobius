import { describe, expect, it } from 'vitest';
import { fitsSmart, parseSmart, smartSummary, withSmart } from './notes-smart';

describe('smart folders', () => {
  it('reads words, tags and an edited window from a search', () => {
    expect(parseSmart('budget  #Work #q1 edited:7d plan')).toEqual({ words: 'budget plan', tags: ['work', 'q1'], days: 7 });
    expect(parseSmart('#work #work')).toEqual({ words: '', tags: ['work'] });
    expect(smartSummary(parseSmart('budget #work edited:7d'))).toBe('“budget” · #work · edited in the last 7 days');
  });
  it('keeps notes with every tag, edited in the window', () => {
    const now = Date.parse('2026-12-18T12:00:00Z');
    const f = parseSmart('#work edited:7d');
    expect(fitsSmart({ tags: ['work', 'home'], modified: now - 86_400_000 }, f, now)).toBe(true);
    expect(fitsSmart({ tags: ['home'], modified: now }, f, now)).toBe(false);
    expect(fitsSmart({ tags: ['work'], modified: now - 8 * 86_400_000 }, f, now)).toBe(false);
  });
  it('a folder with the same name takes the old one’s place', () => {
    const a = withSmart([], { name: 'Work', words: '', tags: ['work'] });
    expect(withSmart(a, { name: ' work ', words: 'x', tags: [] })).toEqual([{ name: 'work', words: 'x', tags: [] }]);
  });
});
