import { describe, expect, it } from 'vitest';
import { AWAY_MS, awayLine, splitAway, wasAway } from './away';

const away = { from: 100, to: 200 };
const row = (key: string, at: number | undefined, more: { yes?: boolean; finished?: boolean } = {}) => ({ key, at, ...more });
const keys = (rows: readonly { key: string }[]) => rows.map((r) => r.key).join(' ');

describe('while you were away', () => {
  it('is after two hours or more without the person, and never the first time', () => {
    expect(wasAway(1000, 1000 + AWAY_MS - 1)).toBeNull();
    expect(wasAway(1000, 1000 + AWAY_MS)).toEqual({ from: 1000, to: 1000 + AWAY_MS });
    expect(wasAway(null, AWAY_MS * 9)).toBeNull();
    expect(wasAway(AWAY_MS * 9, 5)).toBeNull();
  });

  it('holds what happened then, what needs a yes first, and leaves the rest where it was', () => {
    const got = splitAway([row('old', 50), row('done', 150, { finished: true }), row('mail', 150), row('reply', 180, { yes: true }), row('new', 250), row('setup', undefined)], away);
    expect([keys(got.shown), keys(got.more), keys(got.rest)]).toEqual(['reply mail done', '', 'old new setup']);
    expect(splitAway([row('a', 150)], null)).toEqual({ shown: [], more: [], rest: [row('a', 150)] });
  });

  it('hides nothing that waits: what does not fit stays under Needs you, and only what finished is counted', () => {
    const rows = [...['a', 'b', 'c', 'd', 'e'].map((k) => row(k, 150, { yes: true })), row('f', 150, { finished: true }), row('g', 150, { finished: true })];
    const got = splitAway(rows, away);
    expect([keys(got.shown), keys(got.more), keys(got.rest)]).toEqual(['a b c d', 'f g', 'e']);
  });

  it('says how many need a yes', () => expect([awayLine(0), awayLine(1), awayLine(2), awayLine(12)]).toEqual(['Nothing needs a yes', 'One thing needs a yes', 'Two things need a yes', '12 things need a yes']));
});
