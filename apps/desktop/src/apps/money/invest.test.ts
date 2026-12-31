import { describe, expect, it } from 'vitest';
import { askFor, changeToday, grownLarge, heldAfter, holdings, orderFromWords, percent, roundLines, sharesWords, shown, soldTooMany, spread, withSplits, worthOver, type Bar, type Quote } from './invest';
import { isTrades, newTrades, readTrades } from './invest-import';
import { parseBook, starterBook, writeBook, type Trade } from './money-format';

const trade = (on: string, symbol: string, shares: number, amount: number, sold = false): Trade => ({ id: `${on}${symbol}${shares}`, on, symbol, name: symbol, ...(sold ? { sold } : {}), shares, amount });
const quote = (price: number, before: number | null = null, day = '2026-12-21T05:00:00Z'): Quote => ({ price, before, at: day, day });

describe('what is held', () => {
  it('is kept in the book, a trade a line, and read back', () => {
    const book = { ...starterBook(), trades: [{ ...trade('2026-03-02', 'HBR', 20, 242000), name: 'Harbor Semiconductors' }, trade('2026-08-03', 'HBR', 5, 90000, true)], watching: [{ symbol: 'CDR', name: 'Cedar Robotics' }] };
    const text = writeBook(book);
    expect(text).toContain('"trades": [\n    {"id":"2026-03-02HBR20","on":"2026-03-02","symbol":"HBR"');
    expect(parseBook(text)).toEqual({ book });
    expect(writeBook(starterBook())).not.toContain('trades');
    const bad = parseBook(text.replace('"shares":20', '"shares":-20'));
    expect('book' in bad && bad.book.trades).toHaveLength(1);
  });
  it('costs what it did on average, and selling takes its share of that', () => {
    const held = heldAfter([trade('2026-01-05', 'A', 10, 100000), trade('2026-02-05', 'A', 10, 300000), trade('2026-03-05', 'A', 5, 150000, true)]);
    expect(held.get('A')).toMatchObject({ shares: 15, paid: 300000 });
    expect(heldAfter([trade('2026-01-05', 'A', 0.3, 100), trade('2026-01-06', 'A', 0.1, 100), trade('2026-02-05', 'A', 0.4, 100, true)]).get('A')).toMatchObject({ shares: 0, paid: 0 });
  });
  it('counts a split since for shares bought before it, and not for those bought on the day', () => {
    const t = withSplits([trade('2026-06-10', 'A', 10, 100), trade('2026-06-09', 'A', 10, 100)], [{ symbol: 'A', on: '2026-06-10', times: 10 }, { symbol: 'B', on: '2026-06-10', times: 3 }]);
    expect(t.map((x) => [x.on, x.shares])).toEqual([['2026-06-09', 100], ['2026-06-10', 10]]);
  });
  it('knows a sale of more than was there', () => {
    expect(soldTooMany([trade('2026-01-05', 'A', 1, 1), trade('2026-01-06', 'A', 2, 1, true)])?.on).toBe('2026-01-06');
    expect(soldTooMany([trade('2026-01-05', 'A', 2, 1), trade('2026-01-06', 'A', 2, 1, true)])).toBeNull();
  });
  it('is worth what the prices say, or what was paid where there is none', () => {
    const h = holdings([trade('2026-01-05', 'A', 2, 1000), trade('2026-01-05', 'B', 1, 5000), trade('2026-01-05', 'C', 1, 500), trade('2026-01-06', 'C', 1, 500, true)], { A: quote(20, 19) });
    expect(h.map((x) => [x.symbol, x.worth, x.price])).toEqual([['B', 5000, null], ['A', 4000, 20]]);
  });
  it('says today’s change without the money put in today', () => {
    const quotes = { A: quote(110, 100) };
    expect(changeToday([trade('2026-12-01', 'A', 1, 9000)], quotes)).toBe(1000);
    // One more bought today at 105: it has made 5 since.
    expect(changeToday([trade('2026-12-01', 'A', 1, 9000), trade('2026-12-21', 'A', 1, 10500)], quotes)).toBe(1500);
    // Sold today at 108: 8 more than last night, though none is held.
    expect(changeToday([trade('2026-12-01', 'A', 1, 9000), trade('2026-12-21', 'A', 1, 10800, true)], quotes)).toBe(800);
    expect(changeToday([trade('2026-12-01', 'B', 1, 9000)], quotes)).toBeNull();
  });
});

describe('over time', () => {
  const bars: Record<string, Bar[]> = { A: [['2026-12-01T05:00:00Z', 10, 1], ['2026-12-02T05:00:00Z', 11, 1], ['2026-12-03T05:00:00Z', 12, 1]], B: [['2026-12-02T05:00:00Z', 5, 1]] };
  it('starts with the first purchase and counts each from its day', () => {
    expect(worthOver([trade('2026-12-02', 'A', 1, 1000), trade('2026-12-03', 'B', 2, 900), trade('2026-12-03', 'X', 1, 700)], bars, null).map((p) => p.v)).toEqual([1100, 1200 + 1000 + 700]);
  });
  it('ends on what it is worth now', () => {
    const now = { t: Date.parse('2026-12-03T18:00:00Z'), worth: 1300 };
    expect(worthOver([trade('2026-11-02', 'A', 1, 1000)], { A: bars.A! }, now).map((p) => p.v)).toEqual([1000, 1100, 1200, 1300]);
  });
  it('shows one day as the last day the market was open, in its own hours', () => {
    const b = (t: string): Bar => [t, 1, 1];
    const list = [b('2026-12-17T20:00:00Z'), b('2026-12-18T14:00:00Z'), b('2026-12-18T14:30:00Z'), b('2026-12-18T20:55:00Z'), b('2026-12-18T21:00:00Z')];
    expect(shown(list, '1D').map((x) => x[0])).toEqual(['2026-12-18T14:30:00Z', '2026-12-18T20:55:00Z']);
    expect(shown(list, '1W')).toHaveLength(3);
    expect(shown(list, '1Y')).toHaveLength(5);
    expect(askFor('1D', '2026-12-21')).toEqual({ every: '5Min', from: '2026-12-16' });
    expect(askFor('All', '2026-12-21', '2020-05-01')).toEqual({ every: '1Day', from: '2020-05-01' });
    expect(askFor('All', '2026-12-21', '2011-05-01').from).toBe('2016-01-01');
  });
});

describe('said plainly', () => {
  const hold = (name: string, worth: number, paid: number) => ({ symbol: name, name, shares: 1, paid, worth, price: 1, before: 1 });
  it('spreads the whole, with small ones as one', () => {
    const s = spread(['a', 'b', 'c', 'd', 'e', 'f'].map((n, i) => hold(n, 600 - i * 100, 1)), 900);
    expect(s.map((x) => x.name)).toEqual(['a', 'b', 'c', 'd', '2 others', 'Cash']);
    expect(s.reduce((n, x) => n + x.part, 0)).toBeCloseTo(1);
    expect(spread([], 0)).toEqual([]);
  });
  it('says when one has become a large part', () => {
    expect(grownLarge([hold('a', 700, 800), hold('b', 300, 200)])).toEqual({ name: 'b', now: 0.3, paid: 0.2 });
    expect(grownLarge([hold('a', 700, 700), hold('b', 300, 300)])).toBeNull();
    expect(grownLarge([hold('a', 700, 100)])).toBeNull();
  });
  it('writes shares and percents', () => {
    expect(sharesWords(1)).toBe('1 share');
    expect(sharesWords(1250.43219)).toBe('1,250.4322 shares');
    expect(percent(0.021, { sign: true })).toBe('+2.10%');
    expect(percent(-0.00001)).toBe('0.00%');
    expect(roundLines(105, 215)).toEqual([150, 200]);
    expect(roundLines(5, 5)).toEqual([]);
  });
});

describe('an order in words', () => {
  it.each([
    ['Buy $500', { side: 'buy', kind: 'now', dollars: 500 }],
    ['buy 1,500 dollars worth', { side: 'buy', kind: 'now', dollars: 1500 }],
    ['buy 2 shares at $190', { side: 'buy', kind: 'limit', shares: 2, price: 190 }],
    ['buy 2 if it falls to 190', { side: 'buy', kind: 'limit', shares: 2, price: 190 }],
    ['buy 2 when it rises above 230.50', { side: 'buy', kind: 'stop', shares: 2, price: 230.5 }],
    ['sell half', { side: 'sell', kind: 'now', part: 0.5 }],
    ['Sell all if it drops below $180.', { side: 'sell', kind: 'stop', part: 1, price: 180 }],
    ['sell 20 shares if it reaches 250', { side: 'sell', kind: 'limit', shares: 20, price: 250 }],
  ])('%s', (words, order) => { expect(orderFromWords(words)).toEqual(order); });
  it.each(['how has it done this year?', 'should I buy it?', 'buy', 'buy all', 'buy the dip', 'sell $0', 'buy 2 shares at $0'])('%s is not one', (words) => { expect(orderFromWords(words)).toBeNull(); });
});

describe('a broker’s file', () => {
  const schwab = `"Transactions for account ...123 as of 12/20/2026"
"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"
"12/01/2026 as of 11/30/2026","Buy","HBR","HARBOR SEMICONDUCTORS INC","1,020","$12.50","$1.00","-$12751.00"
"12/02/2026","Reinvest Shares","TMF","TOTAL MARKET FUND ETF","0.5","$200.00","","-$100.00"
"12/02/2026","Reinvest Dividend","TMF","TOTAL MARKET FUND ETF","","","","$100.00"
"12/03/2026","Sell","HBR","HARBOR SEMICONDUCTORS INC","20","$13.00","$0.05","$259.95"
"12/04/2026","Buy to Open","HBR 01/16/2027 15.00 C","CALL HARBOR","1","$1.00","","-$100.00"
"Transactions Total","","","","","","","$1.00"`;
  it('gives its purchases and sales of shares', () => {
    const { trades, left } = readTrades(schwab);
    expect(isTrades(schwab)).toBe(true);
    expect(trades).toEqual([
      { on: '2026-12-01', symbol: 'HBR', name: 'Harbor Semiconductors Inc', shares: 1020, amount: 1275100 },
      { on: '2026-12-02', symbol: 'TMF', name: 'Total Market Fund ETF', shares: 0.5, amount: 10000 },
      { on: '2026-12-03', symbol: 'HBR', name: 'Harbor Semiconductors Inc', sold: true, shares: 20, amount: 25995 },
    ]);
    expect(left).toBe(2);
  });
  it('reads Fidelity’s and Robinhood’s words, and works out an amount that is not there', () => {
    const fidelity = 'Run Date,Action,Symbol,Description,Type,Quantity,Price ($),Commission ($),Fees ($),Amount ($)\n12/15/2026,YOU SOLD HARBOR SEMI (HBR) (Cash),HBR,HARBOR SEMI,Cash,-10,13,1,0.02,\n';
    expect(readTrades(fidelity).trades).toEqual([{ on: '2026-12-15', symbol: 'HBR', name: 'Harbor Semi', sold: true, shares: 10, amount: 12898 }]);
    const robinhood = 'Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n12/15/2026,12/15/2026,12/16/2026,HBR,"Harbor Semi\nCUSIP: 1",Buy,2,$13.00,($26.00)\n12/16/2026,12/16/2026,12/16/2026,HBR,Cash Div,CDIV,,,$1.00\n';
    expect(readTrades(robinhood)).toEqual({ trades: [{ on: '2026-12-15', symbol: 'HBR', name: 'Harbor Semi', shares: 2, amount: 2600 }], left: 1 });
  });
  it('is told from a bank’s, and adds nothing twice', () => {
    expect(isTrades('Date,Description,Amount\n2026-12-01,Shop,-5.00\n')).toBe(false);
    const { trades } = readTrades(schwab), two = [...trades, trades[0]!];
    const have = trades.map((t, i) => ({ ...t, id: `t${i}` }));
    expect(newTrades(trades, have)).toEqual([]);
    expect(newTrades(two, have)).toEqual([trades[0]]);
  });
});
