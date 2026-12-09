import { describe, expect, it } from 'vitest';
import { decimal, money, parseBook, partsOf, readYear, starterBook, writeBook, writeYear, type Txn } from './money-format';
import { csvRows, guessColumns, isOfx, newOnes, parseAmount, parseDate, readCsvRows, readOfx } from './money-import';
import { balances, categoryFor, fileAll, goalProgress, learn, monthSummary, monthsTo, payeeKeyOf, spendingByGroup, subscriptions, unfiledPart } from './money-logic';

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

describe('A new book', () => {
  it('is the same from the host as from the window', async () => {
    const fs = await import('node:fs');
    const source = fs.readFileSync(new URL('../../../crates/mobius-workspace/src/notes.rs', import.meta.url), 'utf8');
    const body = source.slice(source.indexOf('pub fn money_starter'), source.indexOf('.to_owned()', source.indexOf('pub fn money_starter')));
    const text = [...body.matchAll(/^\s*"((?:[^"\\]|\\.)*)",?$/gm)].map((m) => JSON.parse(`"${m[1]}"`) as string).join('');
    expect(text).toBe(writeBook(starterBook()));
  });
});
