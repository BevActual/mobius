/**
 * Bringing a bank's export into Money: CSV (columns guessed, with a preview the person can correct), OFX and QFX (our
 * own reader: OFX 1 is SGML with optional closing tags, OFX 2 is XML; QFX is OFX with Quicken's extras). Nothing signs
 * in to a bank. What was already imported (the same bank id, or the same day, amount and payee) is skipped.
 */
import { parseCsv, type Txn } from './money-format';
import { payeeKeyOf } from './money-logic';

export type DateOrder = 'ymd' | 'dmy' | 'mdy';
export interface CsvColumns {
  /** The row the column names are on (0 when the first row is one); -1 when the file has none. */
  header: number;
  date: number;
  /** One column of signed amounts, or debit and credit columns. */
  amount: number;
  debit: number;
  credit: number;
  payee: number;
  memo: number;
  ref: number;
  order: DateOrder;
  /** The decimal mark amounts use. */
  decimal: '.' | ',';
  /** Money out is written as a positive number (many credit card exports): turn every sign round. */
  flip: boolean;
}
/** A transaction read from a file, before it has an id, an account or a category. */
export type Incoming = Pick<Txn, 'date' | 'payee' | 'amount' | 'memo' | 'ref'>;

/** A date in one of the usual ways ("2026-03-04", "04/03/2026", "4.3.26", "20260304"), as YYYY-MM-DD; null when it is not one. */
export function parseDate(text: string, order: DateOrder): string | null {
  const t = text.trim();
  let y: number; let m: number; let d: number;
  const compact = /^(\d{4})(\d{2})(\d{2})/.exec(t);
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t);
  const parts = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})\b/.exec(t);
  const named = /^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ,]+(\d{2,4})/.exec(t) ?? /^([A-Za-z]{3})[a-z]*[- ](\d{1,2}),?[- ](\d{2,4})/.exec(t);
  if (iso) { y = +iso[1]!; m = +iso[2]!; d = +iso[3]!; }
  else if (compact && t.length >= 8) { y = +compact[1]!; m = +compact[2]!; d = +compact[3]!; }
  else if (parts) {
    const [a, b] = [+parts[1]!, +parts[2]!];
    y = +parts[3]!;
    [d, m] = order === 'mdy' ? [b, a] : [a, b];
  } else if (named) {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const first = /^\d/.test(named[1]!);
    m = months.indexOf((first ? named[2]! : named[1]!).toLowerCase()) + 1;
    d = +(first ? named[1]! : named[2]!);
    y = +named[3]!;
  } else return null;
  if (y < 100) y += y < 70 ? 2000 : 1900;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** How a column's dates are written: day first when a first part is over 12, month first when a second one is. */
export function guessOrder(values: readonly string[]): DateOrder {
  let dayFirst = false; let monthFirst = false; let yearFirst = false;
  for (const v of values) {
    const p = /^(\d{1,4})[-/. ](\d{1,2})[-/. ](\d{2,4})/.exec(v.trim());
    if (!p) continue;
    if (p[1]!.length === 4) { yearFirst = true; continue; }
    if (+p[1]! > 12) dayFirst = true;
    if (+p[2]! > 12) monthFirst = true;
  }
  return yearFirst ? 'ymd' : monthFirst && !dayFirst ? 'mdy' : dayFirst ? 'dmy' : 'mdy';
}

/** Whether the file's dates could be read day first or month first alike: neither part ever passes 12, and they differ. */
export function datesUnsure(rows: readonly string[][], cols: Pick<CsvColumns, 'date' | 'header' | 'order'>): boolean {
  if (cols.date < 0 || cols.order === 'ymd') return false;
  const parts = rows.slice(cols.header + 1).flatMap((r) => { const p = /^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}/.exec((r[cols.date] ?? '').trim()); return p ? [[+p[1]!, +p[2]!] as const] : []; });
  return parts.some(([a, b]) => a !== b) && parts.every(([a, b]) => a <= 12 && b <= 12);
}

/** An amount as cents ("1,234.56", "-12,50", "(12.00)", "$ 4.00 DR", "12.00-"); null when it is not one. */
export function parseAmount(text: string, decimal: '.' | ','): number | null {
  let t = text.trim();
  if (!t) return null;
  let negative = false;
  if (/^\(.*\)$/.test(t)) { negative = true; t = t.slice(1, -1); }
  if (/\bDR\b|\bdebit\b/i.test(t)) negative = true;
  t = t.replace(/\b(CR|DR|credit|debit)\b/gi, '').replace(/[^\d.,+\-]/g, '');
  if (/-$/.test(t)) { negative = !negative; t = t.slice(0, -1); }
  if (t.startsWith('-')) { negative = !negative; t = t.slice(1); } else if (t.startsWith('+')) t = t.slice(1);
  const thousands = decimal === '.' ? /,/g : /\./g;
  t = t.replace(thousands, '');
  if (decimal === ',') t = t.replace(',', '.');
  if (!/^\d*\.?\d*$/.test(t) || !/\d/.test(t)) return null;
  const c = Math.round(Number(t) * 100);
  return negative ? -c : c;
}

/** The decimal mark a column of amounts uses: a comma when amounts end ",dd" and none end ".dd". */
export function guessDecimal(values: readonly string[]): '.' | ',' {
  const comma = values.filter((v) => /\d,\d{1,2}\b(?!\d)/.test(v) && !/\.\d{1,2}$/.test(v.trim())).length;
  const dot = values.filter((v) => /\d\.\d{1,2}\b(?!\d)/.test(v)).length;
  return comma > dot ? ',' : '.';
}

const HEADS: [keyof Omit<CsvColumns, 'header' | 'order' | 'decimal' | 'flip'>, RegExp][] = [
  ['date', /\b(date|posted|booked|booking|transaction date|value date|datum|fecha)\b/i],
  ['debit', /\b(debit|withdrawal|withdrawals|paid out|money out|out|spent)\b/i],
  ['credit', /\b(credit|deposit|deposits|paid in|money in|in|received)\b/i],
  ['amount', /\b(amount|value|sum|betrag|importe|montant)\b/i],
  ['payee', /\b(payee|description|name|merchant|details|narrative|counterparty|beneficiary|to|from|transaction)\b/i],
  ['memo', /\b(memo|notes?|reference|category|type)\b/i],
  ['ref', /\b(id|fitid|transaction id|reference number|ref)\b/i],
];

/** The columns of a bank's CSV, guessed from their names, or from what they hold when there are none. */
export function guessColumns(rows: readonly string[][]): CsvColumns {
  const looksLikeData = (r: readonly string[]) => r.some((c) => parseDate(c, 'dmy') !== null || parseDate(c, 'mdy') !== null) && r.some((c) => /\d/.test(c) && parseAmount(c, '.') !== null && !/[-/]\d/.test(c.slice(1)));
  // The header is the last row before the first that looks like a transaction, when it holds words.
  const firstData = rows.findIndex(looksLikeData);
  const header = firstData > 0 && rows[firstData - 1]!.some((c) => /[a-z]/i.test(c)) ? firstData - 1 : -1;
  const cols: CsvColumns = { header, date: -1, amount: -1, debit: -1, credit: -1, payee: -1, memo: -1, ref: -1, order: 'mdy', decimal: '.', flip: false };
  const taken = new Set<number>();
  if (header >= 0) {
    const names = rows[header]!.map((n) => n.trim());
    for (const [key, re] of HEADS) {
      const i = names.findIndex((n, k) => !taken.has(k) && re.test(n));
      if (i >= 0 && cols[key] === -1) { cols[key] = i; taken.add(i); }
    }
  }
  const data = rows.slice(Math.max(0, firstData)).slice(0, 200);
  const width = Math.max(0, ...data.map((r) => r.length));
  const column = (i: number) => data.map((r) => r[i] ?? '');
  if (cols.date < 0) cols.date = [...Array(width).keys()].find((i) => !taken.has(i) && column(i).filter((v) => parseDate(v, 'mdy') ?? parseDate(v, 'dmy')).length > data.length / 2) ?? -1;
  if (cols.date >= 0) taken.add(cols.date);
  if (cols.amount < 0 && cols.debit < 0) cols.amount = [...Array(width).keys()].find((i) => !taken.has(i) && column(i).filter((v) => /\d/.test(v) && parseAmount(v, '.') !== null).length > data.length / 2) ?? -1;
  if (cols.amount >= 0) taken.add(cols.amount);
  // Debit and credit both found, but also an "amount": one signed amount is enough.
  if (cols.amount >= 0) { cols.debit = -1; cols.credit = -1; }
  if (cols.payee < 0) {
    // The column with the most words in it.
    const wordy = [...Array(width).keys()].filter((i) => !taken.has(i)).map((i) => ({ i, n: column(i).reduce((s, v) => s + (v.match(/[a-z]{2,}/gi)?.length ?? 0), 0) })).sort((a, b) => b.n - a.n)[0];
    if (wordy && wordy.n > 0) cols.payee = wordy.i;
  }
  if (cols.date >= 0) cols.order = guessOrder(column(cols.date));
  const amounts = [cols.amount, cols.debit, cols.credit].filter((i) => i >= 0).flatMap(column);
  cols.decimal = guessDecimal(amounts);
  return cols;
}

/** The transactions in a CSV's rows, read as `cols` says; the rows it could not read, by number, for the preview. */
export function readCsvRows(rows: readonly string[][], cols: CsvColumns): { txns: Incoming[]; skipped: number[] } {
  const txns: Incoming[] = [];
  const skipped: number[] = [];
  rows.forEach((r, n) => {
    if (n <= cols.header) return;
    const get = (i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
    const date = parseDate(get(cols.date), cols.order);
    let amount: number | null;
    if (cols.amount >= 0) amount = parseAmount(get(cols.amount), cols.decimal);
    else {
      const out = parseAmount(get(cols.debit), cols.decimal);
      const inn = parseAmount(get(cols.credit), cols.decimal);
      amount = out === null && inn === null ? null : (inn ?? 0) - Math.abs(out ?? 0);
    }
    if (!date || amount === null) { skipped.push(n); return; }
    txns.push({ date, amount: cols.flip ? -amount : amount, payee: get(cols.payee).replace(/\s+/g, ' '), memo: get(cols.memo).replace(/\s+/g, ' '), ref: get(cols.ref) });
  });
  return { txns, skipped };
}

/** The cells of a CSV file, its separator guessed (comma, semicolon or tab). */
export function csvRows(text: string): string[][] {
  const first = text.split(/\r?\n/).slice(0, 5).join('\n');
  const count = (ch: string) => first.split(ch).length - 1;
  const sep = count('\t') > count(',') && count('\t') > count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
  return parseCsv(text, sep);
}

/** Whether a file's text is OFX (or QFX) rather than CSV. */
export const isOfx = (text: string) => /OFXHEADER|<OFX>/i.test(text.slice(0, 2000));

/** An OFX or QFX file's transactions, with its account id and currency when it says. */
export function readOfx(text: string): { txns: Incoming[]; account: string | null; currency: string | null } {
  const field = (block: string, tag: string): string => {
    const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block);
    return m ? m[1]!.trim().replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>') : '';
  };
  const txns: Incoming[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>/i)[0]!);
  for (const b of blocks) {
    const date = parseDate(field(b, 'DTPOSTED'), 'ymd');
    const raw = field(b, 'TRNAMT');
    const amount = parseAmount(raw, /,\d{1,2}$/.test(raw) ? ',' : '.');
    if (!date || amount === null) continue;
    const name = field(b, 'NAME') || field(b, 'PAYEE');
    const memo = field(b, 'MEMO');
    txns.push({ date, amount, payee: name || memo, memo: name ? memo : '', ref: field(b, 'FITID') });
  }
  return { txns, account: field(text, 'ACCTID') || null, currency: field(text, 'CURDEF') || null };
}

/** Whether a file's text is QIF (Quicken Interchange Format), as Quicken and many banks still give. */
export const isQif = (text: string) => /^\s*!(Type|Account|Option)/im.test(text.slice(0, 2000));

/**
 * A QIF file's bank, cash or card transactions: records end with `^`; D date (Quicken writes 1/15'26 or 01/15/2026,
 * month first unless a day is over 12), T or U amount, P payee, M memo, N number. Investment and list sections
 * (!Type:Invst, !Type:Cat, …) are left out, and a split's parts (S/$) count as the one payment.
 */
export function readQif(text: string): { txns: Incoming[]; account: string | null; currency: string | null } {
  const records: Record<string, string>[] = [];
  let kind = '';
  let account: string | null = null;
  let inAccount = false;
  let rec: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line) continue;
    if (line.startsWith('!')) {
      const head = line.slice(1).toLowerCase();
      inAccount = head === 'account';
      if (head.startsWith('type:')) kind = head.slice(5).trim();
      rec = {};
      continue;
    }
    if (line === '^') {
      if (inAccount) { if (rec.N) account = rec.N; inAccount = false; }
      else if (['bank', 'cash', 'ccard', 'oth a', 'oth l'].includes(kind)) records.push(rec);
      rec = {};
      continue;
    }
    const code = line[0]!;
    // A split's own lines (S, E, $) belong to the payment's parts; the payment's total is in T.
    if (code === 'S' || code === 'E' || code === '$') continue;
    rec[code] ??= line.slice(1).trim();
  }
  const order = guessOrder(records.map((r) => (r.D ?? '').replace(/'/g, '/')));
  const txns: Incoming[] = [];
  for (const r of records) {
    const date = parseDate((r.D ?? '').replace(/'\s*/g, '/').replace(/\s+/g, ''), order);
    const rawAmount = r.T ?? r.U ?? '';
    const amount = parseAmount(rawAmount, /,\d{1,2}$/.test(rawAmount) ? ',' : '.');
    if (!date || amount === null) continue;
    const payee = r.P ?? '';
    const memo = r.M ?? '';
    txns.push({ date, amount, payee: payee || memo, memo: payee ? memo : '', ref: '' });
  }
  return { txns, account, currency: null };
}

/**
 * What is new in `incoming` against what an account has: a transaction with a bank id already there is skipped, and
 * so is one with the same day, amount and payee, as many times as it is already there (two coffees on one day stay two).
 */
export function newOnes(incoming: readonly Incoming[], existing: readonly Pick<Txn, 'date' | 'amount' | 'payee' | 'ref'>[]): { fresh: Incoming[]; duplicates: number } {
  // A "reference" a bank repeats (the same text on many rows) is no id: only refs unique in the file count.
  const counts = new Map<string, number>();
  for (const t of incoming) if (t.ref) counts.set(t.ref, (counts.get(t.ref) ?? 0) + 1);
  const unique = (ref: string) => !!ref && counts.get(ref) === 1;
  const refs = new Set(existing.map((t) => t.ref).filter(Boolean));
  const seen = new Map<string, number>();
  const key = (t: Pick<Txn, 'date' | 'amount' | 'payee'>) => `${t.date}|${t.amount}|${payeeKeyOf(t.payee)}`;
  for (const t of existing) seen.set(key(t), (seen.get(key(t)) ?? 0) + 1);
  const fresh: Incoming[] = [];
  let duplicates = 0;
  for (const t of incoming) {
    if (unique(t.ref) && refs.has(t.ref)) { duplicates += 1; continue; }
    const k = key(t);
    const left = seen.get(k) ?? 0;
    if (left > 0) { seen.set(k, left - 1); duplicates += 1; continue; }
    fresh.push(t);
  }
  return { fresh, duplicates };
}
