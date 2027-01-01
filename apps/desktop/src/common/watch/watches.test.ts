import { describe, expect, test } from 'vitest';
import type { WatchInfo, WatchTold } from '@mobius/shared';
import { going, howOften, lookedLabel, offerOf, past, placeOf, targetOfTold, watchLine } from './watches';

const NOW = new Date('2027-01-06T15:00:00').getTime(), MIN = 60_000;
const w = (own: Partial<WatchInfo>): WatchInfo => ({ id: 'a', title: 'The chair costs under $200', app: 'browser', what: { kind: 'page', url: 'https://www.shop.example/chair' }, state: 'on', each: false, untilMs: NOW, saw: '$249', lookedMs: NOW - 12 * MIN, conversation: 'c', asked: { url: 'x', below: 200 }, then: '', steps: [], ...own } as WatchInfo);
const t = (open: object | null): WatchTold => ({ id: 't', watch: 'a', title: '', line: '', app: 'mail', at: NOW, open, blind: false } as unknown as WatchTold);

describe('watches', () => {
  test('a line says what was seen, and when only where that is not always', () => {
    expect(watchLine(w({}), NOW)).toBe('$249, looked 12 minutes ago');
    expect(watchLine(w({ what: { kind: 'cell' } as WatchInfo['what'], saw: 'It is 12' }), NOW)).toBe('It is 12');
    expect(watchLine(w({ state: 'paused' }), NOW)).toBe('Paused');
    expect(watchLine(w({ trouble: { said: 'The page is gone' } as WatchInfo['trouble'] }), NOW)).toBe('The page is gone');
    expect(watchLine(w({ saw: '', lookedMs: 0 }), NOW)).toBe('Nothing yet');
  });
  test('how long ago', () => {
    expect([10_000, MIN, 40 * MIN].map((ago) => lookedLabel(NOW - ago, NOW))).toEqual(['looked just now', 'looked a minute ago', 'looked 40 minutes ago']);
    expect(lookedLabel(NOW - 180 * MIN, NOW)).toMatch(/^looked at 12/);
  });
  test('an offer is found by what was asked in its thread, the newest first', () => {
    const all = [w({ id: '1' }), w({ id: '2' }), w({ id: '3', conversation: 'other' })];
    expect(offerOf(all, 'c', { below: 200, url: 'x' })?.id).toBe('2');
    expect(offerOf(all, 'c', { below: 150, url: 'x' })).toBeUndefined();
  });
  test('the list keeps what goes on apart from what is over, and leaves offers out', () => {
    const all = [w({ id: '1' }), w({ id: '2', state: 'paused' }), w({ id: '3', state: 'offered' }), w({ id: '4', state: 'told' }), w({ id: '5', state: 'declined' })];
    expect(going(all).map((x) => x.id)).toEqual(['1', '2']);
    expect(past(all).map((x) => x.id)).toEqual(['4']);
  });
  test('the small words, and what opens', () => {
    expect(placeOf(w({}))).toBe('shop.example');
    expect(howOften(w({}))).toContain('every hour');
    expect(howOften(w({ then: 'Add a row' }))).toBe('Each one waits for your Keep');
    expect(targetOfTold(t({ mail: 'm1' }))).toEqual({ app: 'mail', id: 'm1' });
    expect(targetOfTold(t({ url: 'https://a.example' }))).toEqual({ app: 'browser', url: 'https://a.example' });
    expect(targetOfTold(t(null))).toBeNull();
  });
});
