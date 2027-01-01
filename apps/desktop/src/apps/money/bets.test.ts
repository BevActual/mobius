import { describe, expect, it } from 'vitest';
import { brings, guesses, madeOf, readBets, settle, type Bet } from './bets';
import { parseBook, starterBook, writeBook } from './money-format';

const bet = (o: Partial<Bet> = {}): Bet => ({ id: 'b1', on: '2026-12-01', slug: 'gulls', event: 'gulls-foxes', name: 'Will the Gulls win?', side: 'yes', amount: 2000, price: 0.57, guess: 0.65, ...o });
const now = (o: object) => ({ gulls: { chance: 0.5, rough: false, over: false, result: null, ...o } });

describe('practice bets', () => {
  it('pays what the odds were, and loses what was bet', () => {
    expect(brings(2000, 0.57)).toBe(3509);
    expect(madeOf(bet())).toBeNull();
    expect(madeOf(bet({ paid: 1 }))).toBe(1509);
    expect(madeOf(bet({ paid: 0 }))).toBe(-2000);
    expect(madeOf(bet({ side: 'no', price: 0.4, paid: 0 }))).toBe(3000);
    // Half back on each side when a game is not played.
    expect(madeOf(bet({ price: 0.5, paid: 0.5 }))).toBe(0);
  });
  it('is settled once by what the market says, and never before', () => {
    const open = [bet()];
    expect(settle(open, null, '2026-12-31')).toBe(open);
    expect(settle(open, now({ over: true }), '2026-12-31')).toBe(open);
    expect(settle(open, now({ over: true, result: 'yes' }), '2026-12-31')).toEqual([bet({ paid: 1, settled: '2026-12-31' })]);
    expect(settle(open, now({ over: true, settled: 0.5 }), '2026-12-31')[0]).toMatchObject({ paid: 0.5 });
    const done = [bet({ paid: 0, settled: '2026-12-02' })];
    expect(settle(done, now({ result: 'yes' }), '2026-12-31')).toBe(done);
  });
  it('is kept in the book', () => {
    const bets = [bet(), bet({ id: 'b2', side: 'no', paid: 0, settled: '2026-12-09' })], back = parseBook(writeBook({ ...starterBook(), bets }));
    expect('book' in back && back.book.bets).toEqual(bets);
    expect(readBets([{ ...bet(), price: 0 }, { ...bet(), side: 'both' }, { ...bet(), guess: 65 }, null])).toEqual([]);
  });
  it('says how good the guesses were only when there are enough', () => {
    const many = (n: number, right: number, guess: number, price = 0.5) => Array.from({ length: n }, (_, i) => bet({ id: `x${guess}${i}`, guess, price, paid: i < right ? 1 : 0 }));
    expect(guesses(many(9, 3, 0.8)).words).toBeNull();
    const sure = guesses([...many(10, 5, 0.8), ...many(4, 1, 0.2), bet({ id: 'open' })]);
    expect(sure).toMatchObject({ settled: 14, open: 1, words: 'You are too sure when you feel sure. The people betting guessed better than you.' });
    expect(sure.steps.map((s) => [Math.round(s.said * 100), Math.round(s.came * 100), s.of])).toEqual([[20, 25, 4], [80, 50, 10]]);
    expect(guesses(many(20, 14, 0.7)).words).toBe('What you say comes true about as often as you say it. You guessed better than the people betting, so far.');
    expect(guesses(many(10, 10, 0.6)).words).toContain('right more often than you say');
  });
});
