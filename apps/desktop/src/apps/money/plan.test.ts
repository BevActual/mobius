import { describe, expect, it } from 'vitest';
import type { MoneyTested } from '@mobius/shared';
import { because, missing, readPlans, ruleOf, said, sameRule, starts, toKnow, verdict, type Plan } from './plan';
import { parseBook, starterBook, writeBook } from './money-format';

const PLAN = starts([])[0]!.make('p1');
const tested = (o: Partial<MoneyTested> = {}): MoneyTested => ({ line: [], first: { from: '2016-04-01', rule: 1.02, fund: 0.69, sales: 160 }, last: { from: '2023-12-29', rule: 0.01, fund: 0.29, sales: 54 }, worst: [-0.22, -0.12], buys: 215, sales: 214, won: 110, half: 6, costs: 107, looked: 1400, gone: 210, tried: 1, fund: 'the fund', ...o });

describe('rules in the book', () => {
  it('says a rule as a sentence', () => {
    expect(said(PLAN)).toBe('When one of the 500 most traded US companies falls 8% or more in a week and its sales are growing, buy $200. Sell after 30 days, or if it falls 10%. Have at most $1,000 in it.');
    expect(said(starts([])[2]!.make('p'))).toBe('When the month begins, buy $200 of Vanguard Total Stock Market ETF. Never sell. Have at most $1,000 in it.');
    expect(said({ ...PLAN, of: { kind: 'these', companies: [{ symbol: 'A', name: 'Alder' }, { symbol: 'B', name: 'Birch' }] }, when: [{ kind: 'edge', high: false, days: 63 }, { kind: 'average', above: true, days: 200 }, { kind: 'sales', by: 12.5 }], sell: { up: 20 } }))
      .toBe('When Alder or Birch is at its lowest in three months, is above its average of 200 trading days and its sales grew more than 12.5% in a year, buy $200. Sell if it rises 20%. Have at most $1,000 in it.');
  });
  it('is kept in the book and read back the same', () => {
    const plans = starts([{ symbol: 'HBR', name: 'Harbor' }]).map((s, i) => s.make(`p${i}`)), read = parseBook(writeBook({ ...starterBook(), plans }));
    expect('book' in read && read.book.plans).toEqual(plans);
    expect(writeBook(starterBook())).not.toContain('plans');
  });
  it('leaves out a rule with a part it cannot read, never only that part', () => {
    const raw = JSON.parse(JSON.stringify(PLAN)) as Record<string, unknown>;
    expect(readPlans([raw])).toHaveLength(1);
    for (const bad of [{ when: [...PLAN.when, { kind: 'moon' }] }, { when: [] }, { buy: 200_000 }, { of: { kind: 'traded', most: 9000 } }, { when: [{ kind: 'moved', by: 0, days: 5 }] }, { id: '' }]) expect(readPlans([{ ...raw, ...bad }])).toEqual([]);
  });
  it('knows the same rule however it is written', () => {
    const a = ruleOf(PLAN);
    expect(a).toMatchObject({ buy: 200, limit: 1000, sell: { days: 30, down: 10 } });
    expect(sameRule(a, JSON.parse('{"limit":1000.0,"buy":200.0,"sell":{"down":10.0,"days":30},"when":[{"days":5,"kind":"moved","by":-8.0},{"by":0.0,"kind":"sales"}],"of":{"most":500,"kind":"traded"}}'))).toBe(true);
    expect(sameRule(a, ruleOf({ ...PLAN, limit: 200_000 }))).toBe(false);
    expect(sameRule(a, ruleOf({ ...PLAN, name: 'Other' }))).toBe(true);
  });
  it('says why a company fits', () => {
    expect(because(PLAN.when, [-11.23, 12.4])).toBe('It fell 11.2% in a week, and its sales grew 12% in a year.');
    expect(because([{ kind: 'monthly' }], [0])).toBe('A new month began.');
    expect(because(PLAN.when, [])).toBe('');
  });
  it('asks for companies before it can be followed', () => {
    const none: Plan = { ...PLAN, of: { kind: 'these', companies: [] } };
    expect(missing(none)).toBeTruthy();
    expect(missing(PLAN)).toBeNull();
  });
});

describe('what a test says', () => {
  it('holds a rule against the fund, most of all in the years kept apart', () => {
    expect(verdict(tested())).toMatchObject({ title: 'It looked good, then stopped working.', good: false, words: 'Over its last three years, kept apart from the rest, it made 1%. Just holding the fund made 29%.' });
    const last = { from: '2023-12-29', rule: 0.4, fund: 0.29, sales: 54 };
    expect(verdict(tested({ last }))).toMatchObject({ title: 'It held up, so far.', good: true });
    expect(verdict(tested({ last, sales: 12 })).title).toBe('It did better, but too few times to tell.');
    expect(verdict(tested({ last, first: { from: '2016-04-01', rule: 0.1, fund: 0.69, sales: 9 } })).title).toBe('It only did well lately.');
    expect(verdict(tested({ first: { from: '2016-04-01', rule: 0.1, fund: 0.69, sales: 9 } })).title).toBe('Just holding the fund did better.');
    expect(verdict(tested({ buys: 0, sales: 0 })).title).toBe('It never bought anything.');
  });
  it('says what to weigh it by', () => {
    const all = toKnow(tested({ tried: 4 }), PLAN).join(' ');
    expect(all).toContain('Half of what it gained came from 6 of its 214 sales.');
    expect(all).toContain('version 4');
    expect(all).toContain('210 of 1400');
    expect(toKnow(tested({ gone: 0 }), PLAN).join(' ')).toContain('could not be found');
    expect(toKnow(tested(), { ...PLAN, of: { kind: 'these', companies: [] } }).join(' ')).toContain('You chose these companies knowing how they did since');
  });
});
