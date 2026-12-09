/**
 * Money (docs/design/new-apps.md): a household's money in plain files. A book (`money/<folder>/<book>.json`) holds the
 * accounts, the categories with their monthly budgets and the rules that file a payee; each year's transactions sit
 * beside it as CSV (`<book> files/<year>.csv`). Bank exports come in as CSV, OFX or QFX with a preview; nothing signs in
 * to a bank. Filing a payee once teaches the book, subscriptions are found in repeats, and Reports draws the months.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { onCommand } from './commands';
import { NotesSidebar, newItemIn, type SidebarWords } from './NotesSidebar';
import { EmptyState } from './EmptyState';
import type { NotesState } from './useNotes';
import { AppMenu, Button, Chart, Checkbox, Dialog, Segmented, ToolbarControls, ToolbarUndoFrom, type MenuEntry } from './ui';
import { byYear, money, newId, parseBook, readYear, writeBook, writeYear, type Account, type AccountKind, type Book, type Category, type Txn } from './money-format';
import { csvRows, guessColumns, isOfx, newOnes, parseAmount, readCsvRows, readOfx, type CsvColumns, type DateOrder, type Incoming } from './money-import';
import { balances, categoryFor, learn, monthName, monthSummary, monthlyTotals, monthsTo, payeeKeyOf, spendingByGroup, subscriptions, type Subscription } from './money-logic';
import './money-app.css';

export const MONEY_WORDS: SidebarWords = {
  app: 'Money', group: 'folder', groups: 'Folders', item: 'book', items: 'books', defaultGroup: 'Money',
  about: 'A book is your accounts, categories and budgets; its transactions are kept beside it as one CSV a year, so they open in Sheets or any spreadsheet. Nothing signs in to your bank.',
};

export function MoneySidebar(props: { books: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('./SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { books, ...rest } = props;
  return <NotesSidebar notes={books} words={MONEY_WORDS} {...rest} />;
}

type View = 'transactions' | 'budget' | 'subscriptions' | 'reports';
const EVERY_WORD: Record<Subscription['every'], string> = { week: 'Weekly', month: 'Monthly', quarter: 'Every 3 months', year: 'Yearly' };
const KIND_WORD: Record<AccountKind, string> = { checking: 'Current account', savings: 'Savings', credit: 'Credit card', cash: 'Cash', other: 'Other' };
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'JPY', 'CHF', 'SEK', 'NOK', 'DKK', 'INR', 'ZAR', 'BRL', 'MXN', 'SGD', 'HKD'];
/** How many transactions the list draws at first; more on asking. */
const FIRST_ROWS = 300;
const todayText = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** What Mobius is asked when the person says what they want with their money, with what it needs to start. */
export function moneyPrompt(words: string, path: string, book: Book, txns: readonly Txn[], month: string): string {
  const s = monthSummary(book, txns, month);
  const years = [...new Set(txns.map((t) => t.date.slice(0, 4)))].sort();
  const stem = path.replace(/\.json$/, '');
  const unfiled = txns.filter((t) => !t.category).length;
  const subs = subscriptions(txns, txns.reduce((m, t) => (t.date > m ? t.date : m), '') || todayText(), book.categories).filter((x) => !x.stopped);
  return [
    `Help with this money book: "${words.trim()}".`,
    `Read skills.read app:money for the format. The book is money/${path}; its transactions are in ${years.length ? years.map((y) => `money/${stem} files/${y}.csv`).join(', ') : `money/${stem} files/<year>.csv (none yet)`}.`,
    `${txns.length} transactions, ${unfiled} not filed yet. ${monthName(month)}: ${money(s.income, book.currency)} in, ${money(s.spent, book.currency)} spent.`,
    subs.length ? `Repeating charges: ${subs.slice(0, 12).map((x) => `${x.payee} ${money(x.amount, book.currency)} ${EVERY_WORD[x.every].toLowerCase()}`).join('; ')}.` : '',
    'Change only what is asked. Never change dates or amounts the bank gave; file transactions by their category column and add rules to the book for payees that come back.',
  ].filter(Boolean).join('\n');
}
export const MONEY_IDEAS = [
  'File the transactions that are not filed yet',
  'Where did my money go last month?',
  'Set budgets from my last three months',
  'Which subscriptions could I cancel?',
];

/** One step of Undo: the book's text and the transactions, as they were and became. */
interface Step { book?: readonly [string, string]; txns?: readonly [Txn[], Txn[]] }

export function MoneyView({ books: notes, onAsk }: { books: NotesState; onAsk?: (prompt: string) => void }) {
  const path = notes.page?.path ?? null;
  const parsed = useMemo(() => parseBook(notes.text), [notes.text]);
  const book = 'book' in parsed ? parsed.book : null;
  const [txns, setTxns] = useState<Txn[] | null>(null);
  const [view, setView] = useState<View>('transactions');
  const [month, setMonth] = useState(() => todayText().slice(0, 7));
  const [account, setAccount] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editingAccounts, setEditingAccounts] = useState(false);
  const [importing, setImporting] = useState<{ name: string; text: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const txnsNow = useRef(txns);
  txnsNow.current = txns;
  const textNow = useRef(notes.text);
  textNow.current = notes.text;
  const stack = useRef<{ undo: Step[]; redo: Step[] }>({ undo: [], redo: [] });

  // The transactions, read from the year files when the book opens and when something else changes them.
  const load = useCallback(async (p: string, keepMonth = false) => {
    const years = await window.mobius.money?.years(p);
    if (!Array.isArray(years)) { setTxns([]); return; }
    const all = years.flatMap((y) => readYear(y.text));
    setTxns(all);
    if (!keepMonth) {
      const latest = all.reduce((m, t) => (t.date > m ? t.date : m), '');
      setMonth((latest || todayText()).slice(0, 7));
    }
  }, []);
  useEffect(() => {
    setTxns(null); setAccount(null); setNote(null); stack.current = { undo: [], redo: [] };
    if (path) void load(path);
  }, [path, load]);
  useEffect(() => {
    if (!path) return undefined;
    const stem = path.replace(/\.json$/, '');
    return window.mobius.money?.onChanged((c) => {
      if (c.by === 'person' || !c.path) return;
      if (c.path === path || c.path.startsWith(`${stem} files/`)) void load(path, true);
    });
  }, [path, load]);
  useEffect(() => { if (!note) return undefined; const t = setTimeout(() => setNote(null), 4000); return () => clearTimeout(t); }, [note]);

  // Writes the years whose transactions changed, each whole.
  const writeTxns = useCallback(async (next: Txn[], before: readonly Txn[]) => {
    if (!path) return;
    setTxns(next);
    const now = byYear(next);
    const was = byYear(before);
    for (const year of new Set([...now.keys(), ...was.keys()])) {
      const text = writeYear(now.get(year) ?? []);
      if (text !== writeYear(was.get(year) ?? [])) {
        const r = await window.mobius.money?.setYear(path, year, text);
        if (r && 'ok' in r && r.ok === false) setNote(`Could not save ${year}: ${'message' in r ? r.message : ''}`);
      }
    }
  }, [path]);

  const apply = useCallback((s: Step, back: boolean) => {
    if (s.book) notes.edit(back ? s.book[0] : s.book[1]);
    if (s.txns) void writeTxns(back ? s.txns[0] : s.txns[1], back ? s.txns[1] : s.txns[0]);
  }, [notes, writeTxns]);
  /** One change the person made: the book, the transactions or both, as one step of Undo. */
  const change = useCallback((next: { book?: Book; txns?: Txn[] }) => {
    const step: Step = {
      ...(next.book ? { book: [textNow.current, writeBook(next.book)] as const } : {}),
      ...(next.txns && txnsNow.current ? { txns: [txnsNow.current, next.txns] as const } : {}),
    };
    if (step.book && step.book[0] === step.book[1]) delete step.book;
    if (!step.book && !step.txns) return;
    stack.current.undo.push(step);
    stack.current.redo = [];
    apply(step, false);
  }, [apply]);
  const undo = useCallback(() => { const s = stack.current.undo.pop(); if (s) { stack.current.redo.push(s); apply(s, true); } }, [apply]);
  const redo = useCallback(() => { const s = stack.current.redo.pop(); if (s) { stack.current.undo.push(s); apply(s, false); } }, [apply]);
  const undoNow = useRef({ undo, redo });
  undoNow.current = { undo, redo };
  useEffect(() => {
    const offUndo = onCommand('undo', () => { undoNow.current.undo(); });
    const offRedo = onCommand('redo', () => { undoNow.current.redo(); });
    return () => { offUndo(); offRedo(); };
  }, []);

  if (!notes.page || !path) {
    return (
      <section className="money-view money-empty-view" aria-label="Money">
        <EmptyState app="money" label="No book open" title={notes.notebooks.some((n) => n.pages.length) ? 'No book open' : 'No money books yet'} line="Bring in your bank's exports, see where the money goes, set monthly budgets and find the subscriptions you pay for." action={{ label: 'New book', run: () => newItemIn(notes, null, MONEY_WORDS.defaultGroup), keys: 'Ctrl+N' }} />
      </section>
    );
  }
  if (!book) return <section className="money-view" aria-label="Money"><p className="money-problem" role="alert">{'problem' in parsed ? parsed.problem : 'This book could not be read.'}</p></section>;
  const all = txns ?? [];
  const cur = book.currency;

  /** Files one transaction, learns the payee, and files the others from that payee that were not filed yet. */
  const file = (t: Txn, category: string) => {
    const key = payeeKeyOf(t.payee);
    let more = 0;
    const next = all.map((x) => {
      if (x.id === t.id) return { ...x, category };
      if (category && !x.category && key && payeeKeyOf(x.payee) === key) { more += 1; return { ...x, category }; }
      return x;
    });
    change({ book: { ...book, rules: learn(book.rules, t.payee, category) }, txns: next });
    if (more) setNote(`Filed ${more} more from ${t.payee} the same way.`);
  };
  const remove = (t: Txn) => change({ txns: all.filter((x) => x.id !== t.id) });
  const fileAllNow = () => {
    let n = 0;
    const next = all.map((t) => { if (t.category) return t; const c = categoryFor(book, t.payee, t.amount); if (c) n += 1; return c ? { ...t, category: c } : t; });
    change({ txns: next });
    setNote(n ? `Filed ${n} by your rules.` : 'Nothing more could be filed by your rules.');
  };
  const budgetsFromSpending = () => {
    const months = monthsTo(month, 3);
    const sums = new Map<string, number>();
    for (const m of months) for (const r of monthSummary(book, all, m).rows) sums.set(r.category.id, (sums.get(r.category.id) ?? 0) + r.spent);
    const categories = book.categories.map((c) => {
      if (c.income || c.transfer) return c;
      const avg = (sums.get(c.id) ?? 0) / months.length;
      const budget = avg > 0 ? Math.ceil(avg / 1000) * 1000 : 0;
      const { budget: _old, ...rest } = c;
      return budget ? { ...rest, budget } : rest;
    });
    change({ book: { ...book, categories } });
    setNote(`Budgets set from ${monthName(months[0]!)} to ${monthName(months[2]!)}.`);
  };
  const bringIn = (to: Account, isNew: boolean, fresh: readonly Incoming[]) => {
    const nextBook = isNew ? { ...book, accounts: [...book.accounts, to] } : book;
    const made = fresh.map((t): Txn => ({ ...t, id: newId('t'), account: to.id, category: categoryFor(nextBook, t.payee, t.amount) }));
    change({ ...(isNew ? { book: nextBook } : {}), txns: [...all, ...made] });
    const latest = made.reduce((m, t) => (t.date > m ? t.date : m), '');
    if (latest) setMonth(latest.slice(0, 7));
    setImporting(null);
    setNote(`Brought in ${made.length} transaction${made.length === 1 ? '' : 's'} to ${to.name}.`);
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { setNote('That file is too big (20 MB at most).'); return; }
    setImporting({ name: f.name, text: await f.text() });
  };
  const bal = balances(book, all);
  const shown = account ? all.filter((t) => t.account === account) : all;
  const menu: MenuEntry[] = [
    ...(onAsk ? [{ label: 'Money with Mobius…', run: () => setAsking(true) }] : []),
    { label: 'Bring in a bank file…', run: () => picker.current?.click(), separated: !!onAsk },
    { label: 'Add a transaction…', run: () => setAdding(true) },
    { label: 'File what is not filed', run: fileAllNow },
    { label: 'Budgets from the last 3 months', run: budgetsFromSpending, separated: true },
    { label: 'Accounts and currency…', run: () => setEditingAccounts(true) },
  ];

  return (
    <section className="money-view" aria-label={`Money: ${notes.page.title}`}>
      <ToolbarUndoFrom undo={undo} redo={redo} />
      <ToolbarControls label="Bring in">
        <button type="button" className="strip-btn bar-tool-btn" title="Bring in a bank export: CSV, OFX or QFX" onClick={() => picker.current?.click()}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9M6 8.5 10 12.5l4-4M4 15.5h12" /></svg><span>Bring in</span>
        </button>
        <button type="button" className="strip-btn bar-tool-btn" title="Add a transaction by hand" onClick={() => setAdding(true)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>Transaction</span>
        </button>
      </ToolbarControls>
      <ToolbarControls label="Show" place="view">
        <Segmented<View> label="Show" value={view} onChange={setView} choices={[{ value: 'transactions', label: 'Transactions' }, { value: 'budget', label: 'Budget' }, { value: 'subscriptions', label: 'Subscriptions' }, { value: 'reports', label: 'Reports' }]} />
      </ToolbarControls>
      {onAsk && <ToolbarControls label="Mobius">
        <button type="button" className="strip-btn bar-text-btn" title="Ask about your spending, budgets or subscriptions; Mobius reads this book" onClick={() => setAsking(true)}>With Mobius…</button>
      </ToolbarControls>}
      <AppMenu label="Money" entries={menu} />
      <input ref={picker} type="file" hidden aria-label="Bank file to bring in" accept=".csv,.ofx,.qfx,.txt,text/csv" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />

      <aside className="money-accounts" aria-label="Accounts">
        <button type="button" className="money-account" aria-pressed={account === null} onClick={() => setAccount(null)}>
          <span className="money-account-name">All accounts</span>
          <span className="money-account-sum">{money([...bal.values()].reduce((a, b) => a + b, 0), cur)}</span>
        </button>
        {book.accounts.map((a) => (
          <button key={a.id} type="button" className="money-account" aria-pressed={account === a.id} onClick={() => setAccount(a.id)}>
            <span className="money-account-name" title={a.name}><span>{a.name}</span><small>{KIND_WORD[a.kind]}</small></span>
            <span className="money-account-sum" data-low={(bal.get(a.id) ?? 0) < 0 || undefined}>{money(bal.get(a.id) ?? 0, cur)}</span>
          </button>
        ))}
        <Button kind="quiet" onClick={() => setEditingAccounts(true)}>Accounts…</Button>
      </aside>

      <div className="money-main">
        {txns === null ? null
          : all.length === 0 && view !== 'budget' ? <Welcome onBringIn={() => picker.current?.click()} onAdd={() => setAdding(true)} />
          : view === 'transactions' ? <Transactions book={book} txns={shown} month={month} onMonth={setMonth} showAccount={!account && book.accounts.length > 1} onFile={file} onRemove={remove} onFileAll={fileAllNow} />
          : view === 'budget' ? <Budget book={book} txns={shown} month={month} onMonth={setMonth} onBook={(b) => change({ book: b })} onFromSpending={budgetsFromSpending} />
          : view === 'subscriptions' ? <Subscriptions book={book} txns={shown} onFile={(s) => { const key = s.key; change({ book: { ...book, rules: learn(book.rules, s.payee, 'subscriptions') }, txns: all.map((t) => (payeeKeyOf(t.payee) === key && t.amount < 0 ? { ...t, category: 'subscriptions' } : t)) }); }} />
          : <Reports book={book} txns={shown} month={month} />}
      </div>
      {note && <p className="money-note" role="status">{note}</p>}

      <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => { setAsking(false); onAsk?.(moneyPrompt(words, path, book, all, month)); }} />
      {adding && <AddDialog book={book} account={account} onClose={() => setAdding(false)} onAdd={(t) => { setAdding(false); change({ txns: [...all, t], ...(t.category ? { book: { ...book, rules: learn(book.rules, t.payee, t.category) } } : {}) }); setMonth(t.date.slice(0, 7)); }} />}
      {editingAccounts && <AccountsDialog book={book} used={new Set(all.map((t) => t.account))} onClose={() => setEditingAccounts(false)} onSave={(b) => { setEditingAccounts(false); change({ book: b }); }} />}
      {importing && <ImportDialog book={book} txns={all} file={importing} account={account} onClose={() => setImporting(null)} onBringIn={bringIn} />}
    </section>
  );
}

function Welcome({ onBringIn, onAdd }: { onBringIn: () => void; onAdd: () => void }) {
  return (
    <div className="money-welcome">
      <h2>Bring in your bank's export</h2>
      <p>Download your transactions from your bank's website as CSV, OFX or QFX, and bring the file in here. Mobius files them by category, and learns from each one you change. Nothing signs in to your bank.</p>
      <div className="money-welcome-actions"><Button kind="primary" onClick={onBringIn}>Bring in a bank file…</Button><Button onClick={onAdd}>Add a transaction</Button></div>
    </div>
  );
}

function MonthBar({ month, onMonth, children }: { month: string; onMonth: (m: string) => void; children?: ReactNode }) {
  const step = (n: number) => { const [m] = monthsTo(month, 1); const y = +m!.slice(0, 4); const k = y * 12 + +m!.slice(5, 7) - 1 + n; onMonth(`${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`); };
  return (
    <div className="money-month">
      <button type="button" className="money-month-step" aria-label="Previous month" onClick={() => step(-1)}>‹</button>
      <h2 className="money-month-name">{monthName(month)}</h2>
      <button type="button" className="money-month-step" aria-label="Next month" onClick={() => step(1)}>›</button>
      <div className="money-month-end">{children}</div>
    </div>
  );
}

function CategorySelect({ book, value, label, onChange }: { book: Book; value: string; label: string; onChange: (id: string) => void }) {
  const groups = [...new Set(book.categories.map((c) => c.group))];
  return (
    <select className="money-select" aria-label={label} value={value} data-empty={!value || undefined} onChange={(e) => onChange(e.target.value)}>
      <option value="">Not filed</option>
      {groups.map((g) => <optgroup key={g} label={g}>{book.categories.filter((c) => c.group === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
      {value && !book.categories.some((c) => c.id === value) && <option value={value}>{value}</option>}
    </select>
  );
}

function Transactions({ book, txns, month, onMonth, showAccount, onFile, onRemove, onFileAll }: { book: Book; txns: readonly Txn[]; month: string; onMonth: (m: string) => void; showAccount: boolean; onFile: (t: Txn, c: string) => void; onRemove: (t: Txn) => void; onFileAll: () => void }) {
  const [find, setFind] = useState('');
  const [unfiledOnly, setUnfiledOnly] = useState(false);
  const [rows, setRows] = useState(FIRST_ROWS);
  useEffect(() => setRows(FIRST_ROWS), [month, find, unfiledOnly]);
  const words = find.trim().toLowerCase();
  // Searching looks through every month; otherwise the month that is chosen.
  const list = txns
    .filter((t) => (words ? `${t.payee} ${t.memo} ${t.amount / 100}`.toLowerCase().includes(words) : t.date.startsWith(month)))
    .filter((t) => !unfiledOnly || !t.category)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const unfiled = txns.filter((t) => !t.category && (words || t.date.startsWith(month))).length;
  const names = new Map(book.accounts.map((a) => [a.id, a.name]));
  const inSum = list.reduce((s, t) => s + Math.max(0, t.amount), 0);
  const outSum = list.reduce((s, t) => s + Math.min(0, t.amount), 0);
  return (
    <div className="money-pane">
      <MonthBar month={month} onMonth={onMonth}>
        <input className="money-find" type="search" aria-label="Find transactions" placeholder="Find in all months" value={find} onChange={(e) => setFind(e.target.value)} />
        <button type="button" className="money-chip" aria-pressed={unfiledOnly} onClick={() => setUnfiledOnly((u) => !u)}>Not filed{unfiled ? ` (${unfiled})` : ''}</button>
        {unfiled > 0 && <Button kind="quiet" onClick={onFileAll}>File by rules</Button>}
      </MonthBar>
      <p className="money-sums"><span>{list.length} transaction{list.length === 1 ? '' : 's'}</span><span>In {money(inSum, book.currency)}</span><span>Out {money(-outSum, book.currency)}</span></p>
      {list.length === 0 ? <p className="money-none">{words ? 'Nothing matches.' : unfiledOnly ? 'Everything this month is filed.' : 'No transactions this month.'}</p> : (
        <table className="money-table" aria-label="Transactions">
          <thead><tr><th scope="col">Date</th><th scope="col">Payee</th>{showAccount && <th scope="col">Account</th>}<th scope="col">Category</th><th scope="col" className="money-num">Amount</th><th scope="col"><span className="sr-only">Delete</span></th></tr></thead>
          <tbody>
            {list.slice(0, rows).map((t) => (
              <tr key={t.id} data-unfiled={!t.category || undefined}>
                <td className="money-date">{new Date(`${t.date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(words ? { year: 'numeric' } : {}), timeZone: 'UTC' })}</td>
                <td className="money-payee">{t.payee || '—'}{t.memo && <small>{t.memo}</small>}</td>
                {showAccount && <td className="money-acct">{names.get(t.account) ?? t.account}</td>}
                <td><CategorySelect book={book} value={t.category} label={`Category of ${t.payee} on ${t.date}`} onChange={(c) => onFile(t, c)} /></td>
                <td className="money-num" data-in={t.amount > 0 || undefined}>{money(t.amount, book.currency, { sign: true })}</td>
                <td><button type="button" className="money-x" aria-label={`Delete ${t.payee} on ${t.date}`} title="Delete" onClick={() => onRemove(t)}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.length > rows && <Button kind="quiet" onClick={() => setRows((r) => r + FIRST_ROWS)}>Show {Math.min(FIRST_ROWS, list.length - rows)} more</Button>}
    </div>
  );
}

function AmountField({ label, value, currency, onChange }: { label: string; value: number; currency: string; onChange: (cents: number) => void }) {
  const [text, setText] = useState(value ? (value / 100).toFixed(2) : '');
  useEffect(() => setText(value ? (value / 100).toFixed(2) : ''), [value]);
  const commit = () => { const c = text.trim() ? parseAmount(text, '.') : 0; if (c !== null && Math.abs(c) !== value) onChange(Math.abs(c)); else setText(value ? (value / 100).toFixed(2) : ''); };
  return <input className="money-amount" inputMode="decimal" aria-label={label} placeholder={money(0, currency, { whole: true }).replace(/0$/, '—')} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}

function Budget({ book, txns, month, onMonth, onBook, onFromSpending }: { book: Book; txns: readonly Txn[]; month: string; onMonth: (m: string) => void; onBook: (b: Book) => void; onFromSpending: () => void }) {
  const s = monthSummary(book, txns, month);
  const [adding, setAdding] = useState<{ name: string; group: string } | null>(null);
  const budgeted = s.rows.reduce((a, r) => a + r.budget, 0);
  const groups = [...new Set(s.rows.map((r) => r.category.group))];
  const setBudget = (c: Category, cents: number) => onBook({ ...book, categories: book.categories.map((x) => { if (x.id !== c.id) return x; const { budget: _b, ...rest } = x; return cents > 0 ? { ...rest, budget: cents } : rest; }) });
  const addCategory = () => {
    if (!adding?.name.trim()) return;
    const base = adding.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'category';
    let id = base; let n = 2;
    while (book.categories.some((c) => c.id === id)) id = `${base}-${n++}`;
    onBook({ ...book, categories: [...book.categories, { id, name: adding.name.trim(), group: adding.group.trim() || 'Other' }] });
    setAdding(null);
  };
  return (
    <div className="money-pane">
      <MonthBar month={month} onMonth={onMonth}><Button kind="quiet" onClick={onFromSpending}>Budgets from the last 3 months</Button></MonthBar>
      <div className="money-stats" role="group" aria-label="This month">
        <Stat label="Came in" value={money(s.income, book.currency)} />
        <Stat label="Spent" value={money(s.spent, book.currency)} />
        <Stat label="Budgeted" value={money(budgeted, book.currency)} />
        <Stat label="Left over" value={money(s.income - s.spent, book.currency)} low={s.income - s.spent < 0} />
      </div>
      {s.unfiled > 0 && <p className="money-none">{money(s.unfiled, book.currency)} spent this month is not filed yet.</p>}
      {groups.map((g) => (
        <section key={g} className="money-group" aria-label={g}>
          <h3>{g}</h3>
          {s.rows.filter((r) => r.category.group === g).map((r) => {
            const over = r.budget > 0 && r.spent > r.budget;
            const part = r.budget > 0 ? Math.min(1, Math.max(0, r.spent) / r.budget) : 0;
            return (
              <div key={r.category.id} className="money-budget-row" data-over={over || undefined}>
                <span className="money-budget-name">{r.category.name}</span>
                <span className="money-bar" role="meter" aria-label={`${r.category.name} spent of budget`} aria-valuemin={0} aria-valuemax={Math.max(r.budget, 1)} aria-valuenow={Math.max(0, r.spent)}><span style={{ width: `${part * 100}%` }} /></span>
                <span className="money-budget-spent">{money(r.spent, book.currency)}</span>
                <AmountField label={`Budget for ${r.category.name}`} value={r.budget} currency={book.currency} onChange={(c) => setBudget(r.category, c)} />
                <span className="money-budget-left" data-low={r.budget > 0 && r.left < 0 || undefined}>{r.budget > 0 ? (r.left >= 0 ? `${money(r.left, book.currency)} left` : `${money(-r.left, book.currency)} over`) : ''}</span>
              </div>
            );
          })}
        </section>
      ))}
      {adding ? (
        <div className="money-add-category">
          <input aria-label="New category's name" placeholder="Name" autoFocus value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') addCategory(); if (e.key === 'Escape') setAdding(null); }} />
          <input aria-label="New category's group" placeholder="Group" list="money-groups" value={adding.group} onChange={(e) => setAdding({ ...adding, group: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') addCategory(); }} />
          <datalist id="money-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
          <Button kind="primary" disabled={!adding.name.trim()} onClick={addCategory}>Add</Button>
          <Button onClick={() => setAdding(null)}>Cancel</Button>
        </div>
      ) : <Button kind="quiet" onClick={() => setAdding({ name: '', group: groups[groups.length - 1] ?? 'Life' })}>+ Category</Button>}
    </div>
  );
}

function Stat({ label, value, low }: { label: string; value: string; low?: boolean }) {
  return <div className="money-stat" data-low={low || undefined}><span>{label}</span><strong>{value}</strong></div>;
}

function Subscriptions({ book, txns, onFile }: { book: Book; txns: readonly Txn[]; onFile: (s: Subscription) => void }) {
  // Whether a charge has stopped is judged from the newest transaction brought in, not the clock: a book not brought up
  // to date would otherwise show everything as stopped.
  const latest = txns.reduce((m, t) => (t.date > m ? t.date : m), '') || todayText();
  const list = subscriptions(txns, latest, book.categories);
  const live = list.filter((s) => !s.stopped);
  const yearly = live.reduce((a, s) => a + s.yearly, 0);
  const of = (s: Subscription) => txns.find((t) => payeeKeyOf(t.payee) === s.key && t.date === s.last)?.category ?? '';
  return (
    <div className="money-pane">
      <div className="money-month"><h2 className="money-month-name">Subscriptions</h2></div>
      <div className="money-stats" role="group" aria-label="Subscriptions">
        <Stat label="Repeating charges" value={String(live.length)} />
        <Stat label="A year" value={money(yearly, book.currency, { whole: true })} />
        <Stat label="A month" value={money(Math.round(yearly / 12), book.currency, { whole: true })} />
      </div>
      {list.length === 0 ? <p className="money-none">No repeating charges found yet. They show once a payee charges about the same each week, month or year, three times running.</p> : (
        <ul className="money-subs" aria-label="Repeating charges">
          {list.map((s) => (
            <li key={s.key} className="money-sub" data-stopped={s.stopped || undefined}>
              <span className="money-sub-name">{s.payee}<small>{EVERY_WORD[s.every]} · {s.count} charges · last {s.last}</small></span>
              <span className="money-sub-tags">
                {s.rose && <span className="money-tag" data-kind="rose">Went up</span>}
                {s.stopped && <span className="money-tag">Looks stopped</span>}
              </span>
              <span className="money-sub-next">{s.stopped ? '' : `Next about ${new Date(`${s.next}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`}</span>
              <span className="money-num">{money(-s.amount, book.currency)}<small>{money(s.yearly, book.currency, { whole: true })} a year</small></span>
              {of(s) !== 'subscriptions' && book.categories.some((c) => c.id === 'subscriptions') ? <Button kind="quiet" onClick={() => onFile(s)}>File as subscription</Button> : <span />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Reports({ book, txns, month }: { book: Book; txns: readonly Txn[]; month: string }) {
  const months = monthsTo(month, 12);
  const totals = monthlyTotals(book, txns, months);
  const groups = spendingByGroup(book, txns, months);
  const most = Math.max(1, ...groups.map((g) => g.spent));
  const fmt = (v: number) => money(Math.round(v * 100), book.currency, { whole: true });
  const short = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 1)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  return (
    <div className="money-pane">
      <div className="money-month"><h2 className="money-month-name">The last 12 months</h2></div>
      <Chart label="Money in and spent by month" kind="column" categories={months.map(short)} format={fmt} height={260}
        series={[{ name: 'Came in', values: totals.map((t) => t.income / 100), color: 'teal' }, { name: 'Spent', values: totals.map((t) => t.spent / 100), color: 'coral' }]} />
      <section className="money-group" aria-label="Spending by group">
        <h3>Where it went</h3>
        {groups.length === 0 ? <p className="money-none">Nothing filed in these months yet.</p> : groups.map((g) => (
          <div key={g.group} className="money-budget-row money-share">
            <span className="money-budget-name">{g.group}</span>
            <span className="money-bar"><span style={{ width: `${(g.spent / most) * 100}%` }} /></span>
            <span className="money-budget-spent">{money(g.spent, book.currency, { whole: true })}</span>
          </div>
        ))}
      </section>
    </div>
  );
}

function AskDialog({ open, onOpenChange, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Money with Mobius" description="Ask about your spending, budgets or subscriptions. Mobius reads this book; what it changes waits for you to keep."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="money-words">
        <span>What would you like?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="How much did I spend eating out this year?" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="money-ideas" role="group" aria-label="Ideas">
        {MONEY_IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}
      </div>
    </Dialog>
  );
}

function AddDialog({ book, account, onClose, onAdd }: { book: Book; account: string | null; onClose: () => void; onAdd: (t: Txn) => void }) {
  const [date, setDate] = useState(todayText());
  const [payee, setPayee] = useState('');
  const [amount, setAmount] = useState('');
  const [way, setWay] = useState<'out' | 'in'>('out');
  const [acct, setAcct] = useState(account ?? book.accounts[0]?.id ?? '');
  const [category, setCategory] = useState('');
  const [touched, setTouched] = useState(false);
  const cents = parseAmount(amount, '.');
  useEffect(() => { if (!touched) setCategory(categoryFor(book, payee, way === 'in' ? 1 : -1)); }, [payee, way, book, touched]);
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(date) && payee.trim() && cents !== null && cents !== 0 && acct;
  const add = () => { if (ok) onAdd({ id: newId('t'), date, account: acct, payee: payee.trim(), amount: way === 'out' ? -Math.abs(cents!) : Math.abs(cents!), category, memo: '', ref: '' }); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Add a transaction" description="Cash, a cheque, or anything the bank file left out."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={add}>Add</Button></>}>
      <div className="money-form" onKeyDown={(e) => { if (e.key === 'Enter' && ok) { e.preventDefault(); add(); } }}>
        <label><span>Date</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label><span>Payee</span><input value={payee} autoFocus placeholder="Corner shop" onChange={(e) => setPayee(e.target.value)} /></label>
        <div className="money-form-row">
          <label><span>Amount</span><input inputMode="decimal" value={amount} placeholder="12.50" onChange={(e) => setAmount(e.target.value)} /></label>
          <Segmented<'out' | 'in'> label="Money" value={way} onChange={setWay} choices={[{ value: 'out', label: 'Money out' }, { value: 'in', label: 'Money in' }]} />
        </div>
        <label><span>Account</span><select className="money-select" value={acct} onChange={(e) => setAcct(e.target.value)}>{book.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label><span>Category</span><CategorySelect book={book} value={category} label="Category" onChange={(c) => { setTouched(true); setCategory(c); }} /></label>
      </div>
    </Dialog>
  );
}

function AccountsDialog({ book, used, onClose, onSave }: { book: Book; used: ReadonlySet<string>; onClose: () => void; onSave: (b: Book) => void }) {
  const [accounts, setAccounts] = useState<Account[]>(() => book.accounts.map((a) => ({ ...a })));
  const [currency, setCurrency] = useState(book.currency);
  const [openings, setOpenings] = useState<string[]>(() => book.accounts.map((a) => (a.opening / 100).toFixed(2)));
  const set = (i: number, a: Partial<Account>) => setAccounts((l) => l.map((x, k) => (k === i ? { ...x, ...a } : x)));
  const save = () => onSave({ ...book, currency, accounts: accounts.map((a, i) => ({ ...a, name: a.name.trim() || 'Account', opening: parseAmount(openings[i] ?? '0', '.') ?? 0 })) });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Accounts" description="Each account's balance starts from what it held before its first transaction." wide
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" onClick={save}>Save</Button></>}>
      <div className="money-accounts-edit">
        {accounts.map((a, i) => (
          <div key={a.id} className="money-form-row">
            <input aria-label={`Name of account ${i + 1}`} value={a.name} onChange={(e) => set(i, { name: e.target.value })} />
            <select className="money-select" aria-label={`Kind of ${a.name}`} value={a.kind} onChange={(e) => set(i, { kind: e.target.value as AccountKind })}>
              {(Object.keys(KIND_WORD) as AccountKind[]).map((k) => <option key={k} value={k}>{KIND_WORD[k]}</option>)}
            </select>
            <input className="money-amount" inputMode="decimal" aria-label={`Opening balance of ${a.name}`} value={openings[i] ?? ''} onChange={(e) => setOpenings((o) => o.map((x, k) => (k === i ? e.target.value : x)))} />
            <Button kind="quiet" disabled={used.has(a.id) || accounts.length < 2} onClick={() => { setAccounts((l) => l.filter((_, k) => k !== i)); setOpenings((o) => o.filter((_, k) => k !== i)); }}>Remove</Button>
          </div>
        ))}
        <Button kind="quiet" onClick={() => { setAccounts((l) => [...l, { id: newId('a'), name: 'New account', kind: 'checking', opening: 0 }]); setOpenings((o) => [...o, '0.00']); }}>+ Account</Button>
        <label className="money-currency"><span>Currency</span>
          <select className="money-select" value={currency} onChange={(e) => setCurrency(e.target.value)}>{[...new Set([currency, ...CURRENCIES])].map((c) => <option key={c} value={c}>{c}</option>)}</select>
        </label>
      </div>
    </Dialog>
  );
}

const COLUMN_PARTS: { key: keyof Pick<CsvColumns, 'date' | 'payee' | 'amount' | 'debit' | 'credit' | 'memo'>; label: string }[] = [
  { key: 'date', label: 'Date' }, { key: 'payee', label: 'Payee' }, { key: 'amount', label: 'Amount' }, { key: 'debit', label: 'Money out' }, { key: 'credit', label: 'Money in' }, { key: 'memo', label: 'Memo' },
];

function ImportDialog({ book, txns, file, account, onClose, onBringIn }: { book: Book; txns: readonly Txn[]; file: { name: string; text: string }; account: string | null; onClose: () => void; onBringIn: (to: Account, isNew: boolean, fresh: readonly Incoming[]) => void }) {
  const ofx = useMemo(() => (isOfx(file.text) ? readOfx(file.text) : null), [file.text]);
  const rows = useMemo(() => (ofx ? [] : csvRows(file.text)), [ofx, file.text]);
  const [cols, setCols] = useState<CsvColumns>(() => guessColumns(rows));
  // The account it goes to: the one chosen in the list, one whose name ends with the file's account number, or a new one.
  const [to, setTo] = useState<string>(() => {
    const tail = ofx?.account?.slice(-4);
    return (tail && book.accounts.find((a) => a.name.endsWith(tail))?.id) || account || (book.accounts.length === 1 && txns.length === 0 ? book.accounts[0]!.id : '') || 'new';
  });
  const [newName, setNewName] = useState(() => (ofx?.account ? `Account ${ofx.account.slice(-4)}` : file.name.replace(/\.[^.]+$/, '').slice(0, 40)));
  const read = useMemo(() => (ofx ? { txns: ofx.txns, skipped: [] as number[] } : readCsvRows(rows, cols)), [ofx, rows, cols]);
  const existing = to === 'new' ? [] : txns.filter((t) => t.account === to);
  const { fresh, duplicates } = newOnes(read.txns, existing);
  const names = new Map(book.categories.map((c) => [c.id, c.name]));
  const width = Math.max(0, ...rows.slice(0, 50).map((r) => r.length));
  const headers = cols.header >= 0 ? rows[cols.header]! : Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
  const go = () => {
    const acct = to === 'new' ? { id: newId('a'), name: newName.trim() || 'Account', kind: 'checking' as const, opening: 0 } : book.accounts.find((a) => a.id === to)!;
    onBringIn(acct, to === 'new', fresh);
  };
  const differentCurrency = ofx?.currency && ofx.currency !== book.currency;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={`Bring in ${file.name}`} wide
      description={ofx ? 'An OFX statement: its dates, amounts and bank ids are read as they are.' : 'Check the columns: the preview below shows how the rows will be read.'}
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={fresh.length === 0 || (to === 'new' && !newName.trim())} onClick={go}>Bring in {fresh.length}</Button></>}>
      <div className="money-import">
        <div className="money-form-row">
          <label><span>Into</span>
            <select className="money-select" value={to} onChange={(e) => setTo(e.target.value)}>
              {book.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              <option value="new">A new account…</option>
            </select>
          </label>
          {to === 'new' && <label><span>New account's name</span><input value={newName} onChange={(e) => setNewName(e.target.value)} /></label>}
        </div>
        {!ofx && (
          <div className="money-import-cols" role="group" aria-label="Columns">
            {COLUMN_PARTS.filter((p) => (cols.amount >= 0 ? p.key !== 'debit' && p.key !== 'credit' : p.key !== 'amount')).map((p) => (
              <label key={p.key}><span>{p.label}</span>
                <select className="money-select" value={cols[p.key]} onChange={(e) => setCols({ ...cols, [p.key]: Number(e.target.value) })}>
                  <option value={-1}>None</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
            <label><span>Amounts</span>
              <select className="money-select" value={cols.amount >= 0 ? 'one' : 'two'} onChange={(e) => setCols(e.target.value === 'one' ? { ...cols, amount: cols.debit >= 0 ? cols.debit : 0, debit: -1, credit: -1 } : { ...cols, debit: cols.amount, credit: -1, amount: -1 })}>
                <option value="one">One column, money out negative</option>
                <option value="two">Money out and money in apart</option>
              </select>
            </label>
            <label><span>Dates</span>
              <select className="money-select" value={cols.order} onChange={(e) => setCols({ ...cols, order: e.target.value as DateOrder })}>
                <option value="mdy">Month, day, year</option><option value="dmy">Day, month, year</option><option value="ymd">Year, month, day</option>
              </select>
            </label>
            <label><span>Decimal mark</span>
              <select className="money-select" value={cols.decimal} onChange={(e) => setCols({ ...cols, decimal: e.target.value as '.' | ',' })}>
                <option value=".">1,234.56</option><option value=",">1.234,56</option>
              </select>
            </label>
            <Checkbox label="Money out is written as positive (a card statement)" checked={cols.flip} onChange={(flip) => setCols({ ...cols, flip })} />
          </div>
        )}
        <p className="money-import-count" role="status">
          {fresh.length} to bring in{duplicates ? ` · ${duplicates} already here` : ''}{read.skipped.length ? ` · ${read.skipped.length} row${read.skipped.length === 1 ? '' : 's'} not read` : ''}
          {differentCurrency ? ` · this file is in ${ofx!.currency}, the book in ${book.currency}` : ''}
        </p>
        {fresh.length > 0 && (
          <table className="money-table money-preview" aria-label="Preview">
            <thead><tr><th scope="col">Date</th><th scope="col">Payee</th><th scope="col">Category</th><th scope="col" className="money-num">Amount</th></tr></thead>
            <tbody>
              {fresh.slice(0, 8).map((t, i) => (
                <tr key={i}><td className="money-date">{t.date}</td><td className="money-payee">{t.payee}</td><td>{names.get(categoryFor(book, t.payee, t.amount)) ?? <span className="money-faint">Not filed</span>}</td><td className="money-num" data-in={t.amount > 0 || undefined}>{money(t.amount, book.currency, { sign: true })}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Dialog>
  );
}
