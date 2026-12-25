import { describe, expect, it } from 'vitest';
import { decimal, money, parseBook, partsOf, readYear, starterBook, writeBook, writeYear, type Txn } from './money-format';
import { csvRows, datesUnsure, guessColumns, isOfx, isQif, readQif, newOnes, parseAmount, parseDate, readCsvRows, readOfx } from './money-import';
import { balances, categoryFor, fileAll, goalProgress, learn, lookAhead, oddCharges, reportCsv, yearReport, yearsOf, monthSummary, monthsTo, payeeKeyOf, spendingByDay, spendingByGroup, subscriptions, thingWorth, unfiledPart, upcoming, worthByMonth } from './money-logic';

const tx = (date: string, payee: string, amount: number, extra: Partial<Txn> = {}): Txn => ({ id: `t${date}${payee}`, date, account: 'a1', payee, amount, category: '', memo: '', ref: '', ...extra });

describe('Money files', () => {
  it('keeps a book through its file, one item a line', () => {
    const b = starterBook();
    b.categories[2]!.budget = 150000;
    b.rules.push({ match: 'acme rent', category: 'rent', learned: true });
    const text = writeBook(b);
    expect(text).toContain('\n    {"id":"rent","name":"Rent or mortgage","group":"Home","budget":150000},\n');
    const back = parseBook(text);
    expect('book' in back && back.book).toEqual(b);
    expect(parseBook('nope')).toEqual({ problem: 'This book is not JSON.' });
  });
  it('fills in what a hand-written book leaves out', () => {
    const back = parseBook('{"accounts":[{"id":"x"}],"currency":"eur"}');
    expect('book' in back && back.book.accounts).toEqual([{ id: 'x', name: 'x', kind: 'checking', opening: 0 }]);
    expect('book' in back && back.book.currency).toBe('USD');
    expect('book' in back && back.book.categories.length).toBeGreaterThan(5);
  });
  it('writes a year as CSV a spreadsheet opens, and reads it back', () => {
    const txns = [tx('2026-03-02', 'Café "Bleu", Paris', -1250, { category: 'eating-out', memo: 'lunch' }), tx('2026-03-01', 'Payroll', 300000, { ref: 'F1' })];
    const text = writeYear(txns);
    expect(text.split('\n')[0]).toBe('id,date,account,payee,amount,category,memo,ref,splits,receipt');
    // Files from before splits and receipts read the same.
    expect(readYear('id,date,account,payee,amount,category,memo,ref\nt1,2026-01-02,a1,Shop,-5.00,fun,,\n')).toEqual([{ id: 't1', date: '2026-01-02', account: 'a1', payee: 'Shop', amount: -500, category: 'fun', memo: '', ref: '' }]);
    expect(text.split('\n')[1]).toContain('3000.00');
    expect(text).toContain('"Café ""Bleu"", Paris",-12.50');
    expect(readYear(text)).toEqual([txns[1], txns[0]]);
  });
  it('keeps splits and a receipt, and files each part on its own', () => {
    const shop = tx('2026-03-05', 'Superstore', -6000, { category: 'groceries', splits: [{ category: 'fun', amount: -1500 }, { category: 'health', amount: -500 }], receipt: 'Superstore 5 March.jpg' });
    const back = readYear(writeYear([shop]));
    expect(back).toEqual([shop]);
    expect(writeYear([shop])).toContain('fun:-15.00;health:-5.00,Superstore 5 March.jpg');
    expect(partsOf(shop)).toEqual([{ category: 'fun', amount: -1500 }, { category: 'health', amount: -500 }, { category: 'groceries', amount: -4000 }]);
    const sum = monthSummary(starterBook(), [shop], '2026-03');
    expect(sum.spent).toBe(6000);
    expect(sum.rows.find((r) => r.category.id === 'groceries')!.spent).toBe(4000);
    expect(sum.rows.find((r) => r.category.id === 'fun')!.spent).toBe(1500);
    // A split whose remainder is not filed still counts as not filed.
    expect(unfiledPart({ ...shop, category: '' })).toBe(true);
    expect(unfiledPart({ amount: -500, category: '', splits: [{ category: 'fun', amount: -500 }] })).toBe(false);
  });
  it('keeps goals in the book and works out how far each has got', () => {
    const book = { ...starterBook(), accounts: [...starterBook().accounts, { id: 'a2', name: 'Savings', kind: 'savings' as const, opening: 50000 }], goals: [{ id: 'g1', name: 'Holiday', target: 200000, by: '2026-12', account: 'a2' }, { id: 'g2', name: 'Bike', target: 60000, saved: 60000 }] };
    expect(parseBook(writeBook(book))).toEqual({ book });
    expect(writeBook(starterBook())).not.toContain('goals');
    const [holiday, bike] = goalProgress(book, [tx('2026-02-01', 'Transfer', 50000, { account: 'a2' })], '2026-03-15');
    expect(holiday).toMatchObject({ have: 100000, left: 100000, share: 0.5, months: 10, perMonth: 10000, done: false });
    expect(bike).toMatchObject({ have: 60000, left: 0, done: true });
  });
  it('shows money in the book currency', () => {
    expect(decimal(-5)).toBe('-0.05');
    expect(money(-123456, 'USD')).toBe('−$1,234.56');
    expect(money(500, 'EUR', { sign: true })).toBe('+€5.00');
    expect(money(99900, 'USD', { whole: true })).toBe('$999');
  });
});

describe('Bringing in a bank export', () => {
  it('reads the usual date and amount shapes', () => {
    expect(parseDate('2026-03-04', 'ymd')).toBe('2026-03-04');
    expect(parseDate('04/03/2026', 'dmy')).toBe('2026-03-04');
    expect(parseDate('03/04/26', 'mdy')).toBe('2026-03-04');
    expect(parseDate('20260304120000[-5:EST]', 'ymd')).toBe('2026-03-04');
    expect(parseDate('4 Mar 2026', 'dmy')).toBe('2026-03-04');
    expect(parseDate('31/02/2026', 'dmy')).toBeNull();
    expect(parseAmount('-1,234.56', '.')).toBe(-123456);
    expect(parseAmount('1.234,56', ',')).toBe(123456);
    expect(parseAmount('(12.00)', '.')).toBe(-1200);
    expect(parseAmount('$ 7.5 CR', '.')).toBe(750);
    expect(parseAmount('abc', '.')).toBeNull();
  });
  it('guesses a CSV export’s columns, separator and date order', () => {
    const text = 'Transaction Date;Description;Debit;Credit;Transaction ID\n13/03/2026;TESCO STORES 3021;12,40;;A1\n14/03/2026;SALARY ACME;;2.100,00;A2\n';
    const rows = csvRows(text);
    const cols = guessColumns(rows);
    expect(cols).toMatchObject({ header: 0, date: 0, payee: 1, debit: 2, credit: 3, amount: -1, ref: 4, order: 'dmy', decimal: ',' });
    expect(readCsvRows(rows, cols).txns).toEqual([
      { date: '2026-03-13', payee: 'TESCO STORES 3021', amount: -1240, memo: '', ref: 'A1' },
      { date: '2026-03-14', payee: 'SALARY ACME', amount: 210000, memo: '', ref: 'A2' },
    ]);
  });
  it('reads OFX 1 (SGML) and QFX', () => {
    const ofx = `OFXHEADER:100\nDATA:OFXSGML\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>GBP<BANKACCTFROM><ACCTID>12345678</BANKACCTFROM>
<BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260305<TRNAMT>-9.99<FITID>9001<NAME>NETFLIX.COM<MEMO>Card 1234</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260306120000<TRNAMT>25.00<FITID>9002<NAME>Refund &amp; Co</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    expect(isOfx(ofx)).toBe(true);
    expect(readOfx(ofx)).toEqual({
      account: '12345678', currency: 'GBP',
      txns: [{ date: '2026-03-05', amount: -999, payee: 'NETFLIX.COM', memo: 'Card 1234', ref: '9001' }, { date: '2026-03-06', amount: 2500, payee: 'Refund & Co', memo: '', ref: '9002' }],
    });
  });
  it('skips what was already brought in, by bank id or by day, amount and payee', () => {
    const have = [tx('2026-03-05', 'NETFLIX.COM 866', -999, { ref: '9001' }), tx('2026-03-06', 'Pret A Manger', -450)];
    const incoming = [
      { date: '2026-03-05', amount: -999, payee: 'Netflix', memo: '', ref: '9001' },
      { date: '2026-03-06', amount: -450, payee: 'PRET A MANGER #22', memo: '', ref: '' },
      { date: '2026-03-06', amount: -450, payee: 'PRET A MANGER #22', memo: '', ref: '' },
    ];
    expect(newOnes(incoming, have)).toEqual({ fresh: [incoming[2]], duplicates: 2 });
  });

  it('asks about dates only when they read either way round', () => {
    const unsure = (...dates: string[]) => { const rows = [['Date', 'Payee', 'Amount'], ...dates.map((d) => [d, 'Shop', '-3.00'])]; return datesUnsure(rows, guessColumns(rows)); };
    expect(unsure('03/04/2026', '05/06/2026')).toBe(true);
    expect(unsure('03/04/2026', '25/06/2026')).toBe(false);
    expect(unsure('2026-03-04')).toBe(false);
    expect(unsure('04/04/2026')).toBe(false); // the same day either way
  });
});

describe('Filing and subscriptions', () => {
  it('takes the bank’s noise out of a payee', () => {
    expect(payeeKeyOf('POS VISA DEBIT 1234 STARBUCKS #0921 SEATTLE WA')).toBe('starbucks seattle wa');
    expect(payeeKeyOf('SQ *BLUE BOTTLE COFFEE 03/04')).toBe('blue bottle coffee');
    expect(payeeKeyOf('12345')).toBe('');
  });
  it('files by the person’s rules first, then well-known names, and learns from a change', () => {
    const book = starterBook();
    expect(categoryFor(book, 'UBER *EATS 8821')).toBe('eating-out');
    expect(categoryFor(book, 'UBER *TRIP')).toBe('transport');
    expect(categoryFor(book, 'AMAZON MKTPLACE', 1999)).toBe('');
    expect(categoryFor(book, 'Corner Shop')).toBe('');
    expect(categoryFor(book, 'ACME LTD PAYROLL', 300000)).toBe('salary');
    book.rules = learn(book.rules, 'CORNER SHOP 22', 'groceries');
    expect(book.rules).toEqual([{ match: 'corner shop', category: 'groceries', learned: true }]);
    expect(categoryFor(book, 'Corner Shop #3')).toBe('groceries');
    book.rules = learn(book.rules, 'Uber Trip', 'travel');
    expect(categoryFor(book, 'UBER TRIP HELP')).toBe('travel');
    expect(fileAll(book, [tx('2026-01-01', 'Corner shop', -100), tx('2026-01-02', 'Corner shop', -100, { category: 'fun' })]).map((t) => t.category)).toEqual(['groceries', 'fun']);
  });
  it('finds the charges that repeat, and which have stopped or gone up', () => {
    const txns = [
      ...['2026-01-03', '2026-02-03', '2026-03-03', '2026-04-03'].map((d, i) => tx(d, `NETFLIX.COM ${i}`, i === 3 ? -1799 : -1549)),
      ...['2025-05-10', '2026-05-09'].map((d) => tx(d, 'Domain renewal', -2000)),
      ...['2025-10-01', '2025-11-01', '2025-12-01'].map((d) => tx(d, 'Gym Club', -4000)),
      ...['2026-01-05', '2026-01-19', '2026-03-02'].map((d) => tx(d, 'Corner Shop', -800)),
      ...['2026-01-01', '2026-02-01', '2026-03-01'].map((d) => tx(d, 'Payroll', 300000)),
    ];
    const subs = subscriptions(txns, '2026-05-10');
    expect(subs.map((s) => [s.key, s.every, s.next, s.rose, s.stopped])).toEqual([
      ['netflix', 'month', '2026-05-03', true, false],
      ['domain renewal', 'year', '2027-05-09', false, false],
      ['gym club', 'month', '2026-01-01', false, true],
    ]);
    expect(subs[0]!.yearly).toBe(1799 * 12);
  });
});

describe('Budgets and reports', () => {
  const book = starterBook();
  book.categories.find((c) => c.id === 'groceries')!.budget = 40000;
  book.accounts.push({ id: 'a2', name: 'Savings', kind: 'savings', opening: 100000 });
  const txns = [
    tx('2026-03-01', 'Payroll', 300000, { category: 'salary' }),
    tx('2026-03-02', 'Aldi', -12000, { category: 'groceries' }),
    tx('2026-03-09', 'Aldi', 2000, { category: 'groceries' }),
    tx('2026-03-10', 'To savings', -50000, { category: 'transfer' }),
    tx('2026-03-10', 'From current', 50000, { category: 'transfer', account: 'a2' }),
    tx('2026-03-12', 'Mystery', -700),
    tx('2026-04-01', 'Aldi', -3000, { category: 'groceries' }),
  ];
  it('sums a month against each budget, refunds taken off and transfers left out', () => {
    const s = monthSummary(book, txns, '2026-03');
    expect([s.income, s.spent, s.unfiled]).toEqual([300000, 10700, 700]);
    expect(s.rows.find((r) => r.category.id === 'groceries')).toMatchObject({ spent: 10000, budget: 40000, left: 30000 });
    expect(s.rows.some((r) => r.category.income || r.category.transfer)).toBe(false);
  });
  it('keeps each account’s balance', () => {
    expect(Object.fromEntries(balances(book, txns))).toEqual({ a1: 300000 - 12000 + 2000 - 50000 - 700 - 3000, a2: 150000 });
  });
  it('counts months back and groups spending', () => {
    expect(monthsTo('2026-02', 3)).toEqual(['2025-12', '2026-01', '2026-02']);
    expect(spendingByGroup(book, txns, ['2026-03', '2026-04'])).toEqual([{ group: 'Food', spent: 13000 }]);
  });
});

describe('Carrying budgets over, and what comes up', () => {
  it('carries what is left, and what was overspent, into the next month when the book says so', () => {
    const b = starterBook();
    b.categories.find((c) => c.id === 'groceries')!.budget = 40000;
    b.categories.find((c) => c.id === 'fun')!.budget = 10000;
    const txns = [
      tx('2026-01-05', 'Market', -30000, { category: 'groceries' }),
      tx('2026-01-09', 'Cinema', -15000, { category: 'fun' }),
      tx('2026-02-05', 'Market', -35000, { category: 'groceries' }),
      tx('2026-03-02', 'Market', -10000, { category: 'groceries' }),
    ];
    const row = (m: string, id: string, book = b) => monthSummary(book, txns, m).rows.find((r) => r.category.id === id)!;
    expect(row('2026-03', 'groceries')).toMatchObject({ carried: 0, left: 30000 });
    const on = { ...b, rollover: true };
    expect(row('2026-02', 'groceries', on)).toMatchObject({ carried: 10000, left: 15000 });
    expect(row('2026-03', 'groceries', on)).toMatchObject({ carried: 15000, left: 45000 });
    expect(row('2026-02', 'fun', on)).toMatchObject({ carried: -5000, left: 5000 });
    expect(row('2026-01', 'fun', on)).toMatchObject({ carried: 0, left: -5000 });
    expect(parseBook(writeBook(on))).toEqual({ book: on });
    expect(writeBook(b)).not.toContain('rollover');
  });
  it('lists the repeating charges due soon, with the balance after each', () => {
    const txns = [
      tx('2026-02-03', 'StreamCo', -1500), tx('2026-03-03', 'StreamCo', -1500), tx('2026-04-03', 'StreamCo', -1500),
      tx('2026-01-20', 'Gym', -4000), tx('2026-02-20', 'Gym', -4000), tx('2026-03-20', 'Gym', -4000), tx('2026-04-20', 'Gym', -4000),
    ];
    const subs = subscriptions(txns, '2026-04-20');
    expect(upcoming(subs, '2026-04-20', 30, 10000)).toEqual([
      { payee: 'StreamCo', date: '2026-05-03', amount: -1500, balance: 8500 },
      { payee: 'Gym', date: '2026-05-20', amount: -4000, balance: 4500 },
    ]);
    expect(upcoming(subs, '2026-04-20', 70, 0).map((u) => u.date)).toEqual(['2026-05-03', '2026-05-20', '2026-06-03', '2026-06-20']);
  });
});

describe('looking ahead and back', () => {
  const cats = starterBook().categories;
  const pay = ['2026-02-06', '2026-02-20', '2026-03-06', '2026-03-20', '2026-04-03', '2026-04-17'].map((d) => tx(d, 'ACME PAYROLL', 100000, { category: 'salary' }));
  const rent = ['2026-02-01', '2026-03-01', '2026-04-01'].map((d) => tx(d, 'Harbour Homes', -120000, { category: 'rent' }));
  const food = ['2026-02-10', '2026-02-27', '2026-03-13', '2026-04-08'].map((d, i) => tx(d, 'Corner shop', -[9000, 30000, 14000, 25000][i]!, { category: 'groceries' }));
  const moved = tx('2026-04-10', 'Savings pot', -50000, { category: 'transfer' });
  const all = [...rent, ...pay, ...food, moved];

  it('counts pay every two weeks, rent and the usual other spending, and finds the lowest day', () => {
    const a = lookAhead({ categories: cats }, all, '2026-04-20', 30, 100000);
    expect(a.coming.map((c) => [c.date, c.payee, c.amount])).toEqual([['2026-05-01', 'ACME PAYROLL', 100000], ['2026-05-01', 'Harbour Homes', -120000], ['2026-05-15', 'ACME PAYROLL', 100000]]);
    // $780 of food over the 78 days since the first transaction: $10 a day; what moved to savings is not spending.
    expect(a.usual).toBe(30417);
    expect(a.coming[2]!.balance).toBe(100000 + 80000 - 25 * 1000);
    expect(a.low).toEqual({ date: '2026-05-14', balance: 80000 - 24 * 1000 });
    expect(a.line.map((p) => p.date)).toEqual(['2026-04-20', '2026-04-27', '2026-05-04', '2026-05-11', '2026-05-18', '2026-05-20']);
  });
  it('looks a year on by the month, and guesses no usual spending from a few days', () => {
    const y = lookAhead({ categories: cats }, all, '2026-04-20', 365, 0);
    expect(y.line).toHaveLength(14);
    expect(y.line[1]!.date).toBe('2026-04-30');
    expect(lookAhead({ categories: cats }, [tx('2026-04-18', 'Corner shop', -9000)], '2026-04-20', 30, 500)).toEqual({ coming: [], usual: 0, line: expect.anything(), low: { date: '2026-04-20', balance: 500 } });
  });
  it('adds up what all accounts held at the end of each month', () => {
    const accounts = [{ id: 'a1', name: 'Checking', kind: 'checking' as const, opening: 100000 }, { id: 'a2', name: 'Card', kind: 'credit' as const, opening: -20000 }];
    const t = [tx('2026-02-10', 'Shop', -5000), tx('2026-02-20', 'Shop', -1000, { account: 'a2' }), tx('2026-04-01', 'Pay', 30000), tx('2026-04-02', 'Gone', -999, { account: 'closed' })];
    expect(worthByMonth({ accounts }, t, monthsTo('2026-05', 6))).toEqual([{ month: '2026-02', worth: 74000 }, { month: '2026-03', worth: 74000 }, { month: '2026-04', worth: 104000 }]);
    expect(worthByMonth({ accounts }, [], ['2026-05'])).toEqual([]);
  });
  it('counts what is owned and owed from the day it was first said, at its last said worth', () => {
    const accounts = [{ id: 'a1', name: 'Checking', kind: 'checking' as const, opening: 100000 }];
    const things = [
      { id: 'w1', name: 'House', worth: [{ on: '2026-03-15', amount: 30000000 }, { on: '2026-06-01', amount: 31000000 }] },
      { id: 'w2', name: 'Mortgage', owe: true, worth: [{ on: '2026-03-15', amount: 20000000 }] },
    ];
    const t = [tx('2026-02-10', 'Shop', -5000), tx('2026-04-01', 'Pay', 30000)];
    expect(worthByMonth({ accounts, things }, t, monthsTo('2026-07', 7))).toEqual([
      { month: '2026-02', worth: 95000 }, { month: '2026-03', worth: 10095000 }, { month: '2026-04', worth: 10125000 }, { month: '2026-05', worth: 10125000 }, { month: '2026-06', worth: 11125000 },
    ]);
    expect(thingWorth(things[1]!, '2026-05')).toEqual({ on: '2026-03-15', amount: -20000000 });
    expect(thingWorth(things[0]!, '2026-02')).toBeNull();
  });
  it('keeps what is owned and owed in the book, oldest first, and leaves out what is not one', () => {
    const things = [{ id: 'w1', name: 'House', worth: [{ on: '2026-06-01', amount: 31000000 }, { on: '2025-03-15', amount: 30000000 }] }, { id: 'w2', name: 'Loan', owe: true, worth: [{ on: '2026-01-01', amount: 5000 }] }];
    const read = parseBook(writeBook({ ...starterBook(), things }));
    expect('book' in read && read.book.things?.map((x) => [x.name, x.owe, x.worth.map((w) => w.on)])).toEqual([['House', undefined, ['2025-03-15', '2026-06-01']], ['Loan', true, ['2026-01-01']]]);
    const bad = parseBook(JSON.stringify({ ...starterBook(), things: [{ id: 'x', name: 'No worth' }, { id: 'y', worth: [{ on: 'June', amount: 1 }, { on: '2026-01-01', amount: -5 }] }, 7] }));
    expect('book' in bad && bad.book.things).toBeUndefined();
  });
});

describe('QIF', () => {
  it('reads bank transactions from a QIF file, month first, splits as one payment, other sections left out', () => {
    const qif = ['!Account', 'NChecking 1234', 'TBank', '^', '!Type:Bank', "D1/15'26", 'T-42.50', 'PCORNER SHOP', 'MWeekly shop', 'LGroceries', 'SGroceries', '$-30.00', 'SHousehold', '$-12.50', '^',
      'D01/31/2026', 'U3,000.00', 'PACME PAYROLL', '^', 'D2/1/26', 'T-9.99', 'MStreaming', '^', '!Type:Cat', 'NGroceries', '^'].join('\r\n');
    expect(isQif(qif)).toBe(true);
    expect(isQif('Date,Amount\n')).toBe(false);
    expect(readQif(qif)).toEqual({ account: 'Checking 1234', currency: null, txns: [
      { date: '2026-01-15', amount: -4250, payee: 'CORNER SHOP', memo: 'Weekly shop', ref: '' },
      { date: '2026-01-31', amount: 300000, payee: 'ACME PAYROLL', memo: '', ref: '' },
      { date: '2026-02-01', amount: -999, payee: 'Streaming', memo: '', ref: '' },
    ] });
  });
});

describe('A new book', () => {
  it('is the same from the host as from the window', async () => {
    const fs = await import('node:fs');
    const source = fs.readFileSync(new URL('../../../../../crates/mobius-workspace/src/notes.rs', import.meta.url), 'utf8');
    const body = source.slice(source.indexOf('pub fn money_starter'), source.indexOf('.to_owned()', source.indexOf('pub fn money_starter')));
    const text = [...body.matchAll(/^\s*"((?:[^"\\]|\\.)*)",?$/gm)].map((m) => JSON.parse(`"${m[1]}"`) as string).join('');
    expect(text).toBe(writeBook(starterBook()));
  });
});

describe('A year, taxes and charges worth a look (round 3)', () => {
  const book = () => {
    const b = starterBook();
    b.categories.push({ id: 'charity', name: 'Gifts to charity', group: 'Life', tax: true });
    return b;
  };
  it('reads and writes the tax mark and the fine list', () => {
    const b = { ...book(), fine: ['t1', 't1', 't2'] };
    const back = parseBook(writeBook(b));
    expect('book' in back && back.book.categories.find((c) => c.id === 'charity')?.tax).toBe(true);
    expect('book' in back && back.book.fine).toEqual(['t1', 't2']);
    expect(writeBook(starterBook())).not.toContain('fine');
  });
  it('sums a year by category and month, with taxes apart', () => {
    const txns = [
      tx('2026-01-05', 'Payroll', 300000, { category: 'salary' }),
      tx('2026-01-07', 'Grocer', -5000, { category: 'groceries' }),
      tx('2026-02-07', 'Grocer', -7000, { category: 'groceries' }),
      tx('2026-02-08', 'Red Cross', -2500, { category: 'charity', receipt: 'r.pdf' }),
      tx('2026-03-01', 'Shop', -4000, { category: 'shopping', splits: [{ category: 'charity', amount: -1000 }] }),
      tx('2026-03-02', 'Savings', -50000, { category: 'transfer' }),
      tx('2026-03-03', 'Mystery', -300, {}),
      tx('2025-12-30', 'Grocer', -9900, { category: 'groceries' }),
    ];
    const r = yearReport(book(), txns, '2026');
    expect(r.income).toBe(300000);
    expect(r.spent).toBe(5000 + 7000 + 2500 + 4000 + 300);
    expect(r.unfiled).toBe(300);
    const groceries = r.rows.find((x) => x.category.id === 'groceries')!;
    expect(groceries.months.slice(0, 3)).toEqual([5000, 7000, 0]);
    expect(groceries.total).toBe(12000);
    expect(r.rows.find((x) => x.category.id === 'shopping')!.total).toBe(3000);
    expect(r.tax).toHaveLength(1);
    expect(r.tax[0]!.total).toBe(-3500);
    expect(r.tax[0]!.lines.map((l) => [l.payee, l.amount, l.receipt])).toEqual([['Red Cross', -2500, 'r.pdf'], ['Shop', -1000, undefined]]);
    const csv = reportCsv(r).split('\n');
    expect(csv[0]).toBe('Category,Group,Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec,Year');
    expect(csv).toContain('Groceries,Food,-50.00,-70.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0.00,-120.00');
    expect(csv).toContain('Gifts to charity,2026-02-08,Red Cross,-25.00,,r.pdf');
    expect(yearsOf(txns)).toEqual(['2026', '2025']);
  });
  it('finds double charges, unusually big ones and repeating ones that went up', () => {
    const txns = [
      tx('2026-01-03', 'Corner Cafe', -450, { id: 'c1' }),
      tx('2026-01-10', 'Corner Cafe', -500, { id: 'c2' }),
      tx('2026-01-17', 'Corner Cafe', -480, { id: 'c3' }),
      tx('2026-01-24', 'Corner Cafe', -9500, { id: 'c4' }),
      tx('2026-02-01', 'Gym Club', -3000, { id: 'g1' }),
      tx('2026-02-02', 'Gym Club', -3000, { id: 'g2' }),
      tx('2026-01-05', 'Streamly', -999, { id: 's1' }),
      tx('2026-02-05', 'Streamly', -999, { id: 's2' }),
      tx('2026-03-05', 'Streamly', -1299, { id: 's3' }),
      tx('2026-03-06', 'Savings', -50000, { id: 'x1', category: 'transfer' }),
      tx('2026-03-07', 'Savings', -50000, { id: 'x2', category: 'transfer' }),
    ];
    const odd = oddCharges(book(), txns, '2026-03-10');
    expect(odd.map((o) => [o.txn.id, o.kind])).toEqual([['s3', 'rose'], ['g2', 'twice'], ['c4', 'bigger']]);
    expect(odd.find((o) => o.kind === 'bigger')!.why).toBe('19.8× the usual $4.80');
    expect(oddCharges({ ...book(), fine: ['g2'] }, txns, '2026-03-10').map((o) => o.txn.id)).toEqual(['s3', 'c4']);
  });
  it('adds a month up day by day to what the month spent, transfers and pay left out', () => {
    const txns = [
      tx('2026-02-02', 'Shop', -2000, { category: 'groceries' }), tx('2026-02-02', 'Acme', 90000, { category: 'salary' }),
      tx('2026-02-10', 'Shop', 500, { category: 'groceries' }), tx('2026-02-11', 'Somebody', -700), tx('2026-02-12', 'Savings', -5000, { category: 'transfer' }), tx('2026-03-01', 'Shop', -100),
    ];
    const days = spendingByDay(starterBook(), txns, '2026-02');
    expect(days).toHaveLength(28);
    expect([days[0], days[1], days[9], days[27]]).toEqual([0, 2000, 1500, 2200]);
    expect(days[27]).toBe(monthSummary(starterBook(), txns, '2026-02').spent);
  });
});
