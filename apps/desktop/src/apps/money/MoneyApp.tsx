/**
 * Finance, once called Money, as its id and files still are (docs/design/new-apps.md): a household's money in plain files. A book (`money/<folder>/<book>.json`) holds the
 * accounts, the categories with their monthly budgets and the rules that file a payee; each year's transactions sit
 * beside it as CSV (`<book> files/<year>.csv`). Bank exports come in as CSV, OFX or QFX with a preview; nothing signs in
 * to a bank. Filing a payee once teaches the book, subscriptions are found in repeats, and Reports draws the months.
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { withSteps } from '@mobius/shared';
import { NotesSidebar, newItemIn, type SidebarWords } from '../../common/library/NotesSidebar';
import { EmptyState } from '../../common/basics/EmptyState';
import type { NotesState } from '../../common/library/useNotes';
import { useWideWindow } from '../../common/basics/wide-window';
import { useUndoKeys } from '../../common/basics/undo-keys';
import { AppMenu, BAR_ICONS, Button, Chart, Checkbox, Dialog, ONE_BAR, OneBarTools, OverViews, Segmented, SidebarRow, SidebarSection, ToolbarControls, useNoSide, useOneBar, useStepBack, ToolbarUndoFrom, type MenuEntry } from '../../ui';
import { byYear, money, newId, parseBook, partsOf, readYear, writeBook, writeYear, type Account, type AccountKind, type Book, type Category, type Goal, type Split, type Thing, type Txn } from './money-format';
import { csvRows, datesUnsure, guessColumns, isOfx, isQif, newOnes, parseAmount, readCsvRows, readOfx, readQif, type CsvColumns, type DateOrder, type Incoming } from './money-import';
import { balances, categoryFor, goalProgress, learn, lookAhead, monthName, monthSummary, monthlyTotals, monthsTo, oddCharges, payeeKeyOf, reportCsv, yearReport, yearsOf, spendingByGroup, subscriptions, thingWorth, unfiledPart, upcoming, worthByMonth, type Subscription } from './money-logic';
import { InMoneySide, useMoneySide } from './MoneySide';
import { AccountIcon, CategoryTile, MoneyGlance, groupColor } from './MoneyGlance';
import { isTrades } from './invest-import';
import { MoneyInvesting, type InvestAsk } from './MoneyInvesting';
import { useExpects } from './MoneyQuestions';
import { MoneyMonth, type Look } from './MoneyMonth';
import { isReceipt, keepReceipt, ReceiptCard, type DroppedReceipt } from './ReceiptCard';
import './money-app.css';

export const MONEY_WORDS: SidebarWords = {
  app: 'Finance', group: 'folder', groups: 'Folders', item: 'book', items: 'books', defaultGroup: 'Money',
  about: 'A book is your accounts, categories and budgets; its transactions are kept beside it as one CSV a year, so they open in Sheets or any spreadsheet. Nothing signs in to your bank.',
};

export function MoneySidebar(props: { books: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { books, ...rest } = props;
  return <NotesSidebar notes={books} words={MONEY_WORDS} {...rest} />;
}

type View = 'month' | 'investing' | 'transactions' | 'budget' | 'goals' | 'subscriptions' | 'reports';
const VIEW_NAME: Record<View, string> = { month: 'Month', investing: 'Investing', transactions: 'Transactions', budget: 'Budget', goals: 'Goals', subscriptions: 'Subscriptions', reports: 'Reports' };
const EVERY_WORD: Record<Subscription['every'], string> = { week: 'Weekly', fortnight: 'Every 2 weeks', month: 'Monthly', quarter: 'Every 3 months', year: 'Yearly' };
const KIND_WORD: Record<AccountKind, string> = { checking: 'Checking', savings: 'Savings', credit: 'Credit card', cash: 'Cash', other: 'Other' };
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'JPY', 'CHF', 'SEK', 'NOK', 'DKK', 'INR', 'ZAR', 'BRL', 'MXN', 'SGD', 'HKD'];
/** How many transactions the list draws at first; more on asking. */
const FIRST_ROWS = 300;
const CARRY = 'Carry over what is left each month';
const todayText = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** What Mobius is asked when the person says what they want with their money: their words, and behind Details what it
 * needs to start. `about` is what they looked at. */
export function moneyPrompt(words: string, path: string, book: Book, txns: readonly Txn[], month: string, about = ''): string {
  const s = monthSummary(book, txns, month);
  const years = [...new Set(txns.map((t) => t.date.slice(0, 4)))].sort();
  const stem = path.replace(/\.json$/, '');
  const unfiled = txns.filter((t) => !t.category).length;
  const subs = subscriptions(txns, txns.reduce((m, t) => (t.date > m ? t.date : m), '') || todayText(), book.categories).filter((x) => !x.stopped);
  return withSteps(words.trim(), [
    'This is about a money book in Finance.',
    `Read skills.read app:money for the format. The book is money/${path}; its transactions are in ${years.length ? years.map((y) => `money/${stem} files/${y}.csv`).join(', ') : `money/${stem} files/<year>.csv (none yet)`}.`,
    `${txns.length} transactions, ${unfiled} not filed yet. ${monthName(month)}: ${money(s.income, book.currency)} in, ${money(s.spent, book.currency)} spent.`,
    subs.length ? `Repeating charges: ${subs.slice(0, 12).map((x) => `${x.payee} ${money(x.amount, book.currency)} ${EVERY_WORD[x.every].toLowerCase()}`).join('; ')}.` : '',
    'Change only what is asked. Never change dates or amounts the bank gave; file transactions by their category column and add rules to the book for payees that come back.',
    about,
  ].filter(Boolean).join('\n'));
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
  const [view, setView] = useState<View>('month');
  const [look, setLook] = useState<Look>({});
  const [month, setMonth] = useState(() => todayText().slice(0, 7));
  const [account, setAccount] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const beside = useMoneySide();
  const [adding, setAdding] = useState<AddStart | null>(null);
  const [receipts, setReceipts] = useState<DroppedReceipt[]>([]);
  const [found, setFound] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [editingAccounts, setEditingAccounts] = useState(false);
  const [importing, setImporting] = useState<{ name: string; text: string } | null>(null);
  const [investAsk, setInvestAsk] = useState<InvestAsk | null>(null);
  const expects = useExpects();
  const [tradesFile, setTradesFile] = useState<{ name: string; text: string } | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const receiptPicker = useRef<HTMLInputElement>(null);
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
    setTxns(null); setAccount(null); setNote(null); setDetail(null); setReceipts([]); setFound(null); setInvestAsk(null); setTradesFile(null); stack.current = { undo: [], redo: [] };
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
  useUndoKeys('.money-view', undo, redo);
  const one = useOneBar();
  // With no side bar (docs/design/apps-and-the-desk.md) Money opens on the month; without, on the list, as it always did.
  const noSide = useNoSide() && one, roomy = useWideWindow(1000);
  const at: View = view === 'month' && !noSide ? 'transactions' : view;
  // The button at the top left goes back to the month first.
  useStepBack('money', noSide && (at === 'transactions' || at === 'budget' || at === 'subscriptions') ? { label: 'Month', run: () => setView('month') } : null);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { setNote('That file is too big (20 MB at most).'); return; }
    const text = await f.text();
    // The first file brought in makes the book it goes in.
    if (!path) {
      const folder = notes.notebooks[0]?.name ?? (await notes.createNotebook(MONEY_WORDS.defaultGroup ?? 'Money'));
      if (!folder || !(await notes.createPage(folder, 'My money'))) return;
    }
    // A broker's list of what was bought and sold goes to Investing; anything else is a bank's.
    if (isTrades(text)) { setView('investing'); setTradesFile({ name: f.name, text }); return; }
    if (view === 'investing') { setNote('That file does not say which shares were bought and sold, so it was read as a bank’s.'); }
    setImporting({ name: f.name, text });
  };
  const bankFile = <input ref={picker} type="file" hidden aria-label="Bank file to bring in" accept=".csv,.ofx,.qfx,.qif,.txt,text/csv" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />;

  /** Files let go on Money: receipts find their payments, one after another; anything else is a bank's export. */
  const drop = (files: readonly File[], at?: { x: number; y: number }) => {
    const kept = path ? files.filter(isReceipt) : [];
    if (kept.length) { setDetail(null); setReceipts((l) => [...l, ...kept.map((file) => ({ file, ...(at ? { at } : {}) }))]); }
    const bank = files.find((f) => !isReceipt(f));
    if (bank) void pick(bank);
    else if (!path && files.length) setNote('Bring in a bank file first; then a receipt can find its payment.');
  };
  const dropped = {
    'data-dropping': dropping || undefined,
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false); },
    onDrop: (e: DragEvent) => { setDropping(false); if (e.dataTransfer.files.length) { e.preventDefault(); drop([...e.dataTransfer.files], { x: e.clientX, y: e.clientY }); } },
  };

  if (!notes.page || !path) {
    return (
      <section {...dropped} className="money-view money-empty-view" aria-label="Finance">
        <EmptyState waiting={!notes.arrived} app="money" label="No book open" title={notes.notebooks.some((n) => n.pages.length) ? 'No book open' : 'No money books yet'} line="Bring in your bank's exports, see where the money goes, set monthly budgets and find the subscriptions you pay for." action={{ label: 'Bring in a bank file…', run: () => picker.current?.click() }}
          also={{ label: 'Start an empty book', run: () => newItemIn(notes, null, MONEY_WORDS.defaultGroup) }} />
        {bankFile}
        {note && <p className="money-note" role="status">{note}</p>}
      </section>
    );
  }
  if (!book) return <section className="money-view" aria-label="Finance"><p className="money-problem" role="alert">{'problem' in parsed ? parsed.problem : 'This book could not be read.'}</p></section>;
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
  /** One transaction changed in its details (payee, memo, splits, receipt). */
  const update = (t: Txn) => change({ txns: all.map((x) => (x.id === t.id ? t : x)) });
  /** A payment changed by its receipt: written, and brought into view with a ring round it. */
  const show = (t: Txn) => {
    setView('transactions'); setLook({});
    setAccount((a) => (a && a !== t.account ? null : a));
    setMonth(t.date.slice(0, 7));
    setFound(t.id);
  };
  const addOne = async (made: Txn, receipt?: File) => {
    setAdding(null);
    const kept = receipt ? await keepReceipt(path, receipt, made.date, made.payee) : null;
    if (kept && 'problem' in kept) setNote(kept.problem);
    const t = kept && 'name' in kept ? { ...made, receipt: kept.name } : made;
    change({ txns: [...(txnsNow.current ?? []), t], ...(t.category ? { book: { ...book, rules: learn(book.rules, t.payee, t.category) } } : {}) });
    setMonth(t.date.slice(0, 7));
  };
  const nextReceipt = () => { setReceipts((l) => l.slice(1)); setFound(null); };
  const opened = detail ? all.find((t) => t.id === detail) ?? null : null;
  const fileAllNow = () => {
    let n = 0;
    const next = all.map((t) => { if (t.category || t.splits?.length) return t; const c = categoryFor(book, t.payee, t.amount); if (c) n += 1; return c ? { ...t, category: c } : t; });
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
  const bal = balances(book, all);
  const shown = account ? all.filter((t) => t.account === account) : all;
  const setRollover = () => { const { rollover, ...rest } = book; change({ book: rollover ? rest : { ...rest, rollover: true } }); };
  const menu: MenuEntry[] = [
    ...(onAsk ? [{ label: 'Finance with Mobius…', run: () => setAsking(true) }] : []),
    { label: 'Bring in a bank file…', run: () => picker.current?.click(), separated: !!onAsk },
    { label: 'Add a transaction…', run: () => setAdding({}) },
    { label: 'Add a receipt…', run: () => receiptPicker.current?.click() },
    { label: 'Add shares you own…', run: () => invest('add') },
    { label: 'Make a buying rule…', run: () => invest('rule') },
    ...(expects ? [{ label: 'Follow a question…', run: () => invest('follow') }] : []),
    { label: 'File what is not filed', run: fileAllNow },
    { label: 'Budgets from the last 3 months', run: budgetsFromSpending, separated: true },
    { label: CARRY, checked: !!book.rollover, run: setRollover },
    { label: 'Accounts and currency…', run: () => setEditingAccounts(true) },
  ];

  /** What each account holds, across the top: the one pressed is what every view below is about. */
  const accounts = (
    <aside className="money-accounts" aria-label="Accounts">
      <button type="button" className="money-account" aria-pressed={account === null} onClick={() => setAccount(null)}>
        <small>All accounts</small>
        <span className="money-account-sum">{money([...bal.values()].reduce((a, b) => a + b, 0), cur)}</span>
      </button>
      {book.accounts.map((a) => (
        <button key={a.id} type="button" className="money-account" aria-pressed={account === a.id} title={a.name === KIND_WORD[a.kind] ? undefined : KIND_WORD[a.kind]} onClick={() => setAccount(a.id)}>
          <small><AccountIcon kind={a.kind} /><span>{a.name}</span></small>
          <span className="money-account-sum" data-low={(a.kind !== 'credit' && (bal.get(a.id) ?? 0) < 0) || undefined}>{money(bal.get(a.id) ?? 0, cur)}</span>
        </button>
      ))}
    </aside>
  );
  /** The same at the left, with the views that are not in the bar. */
  const side = noSide && (
    <InMoneySide>
      <SidebarSection title="Accounts">
        <SidebarRow label="All accounts" sub={money([...bal.values()].reduce((a, b) => a + b, 0), cur)} current={account === null && at !== 'transactions' && at !== 'budget' && at !== 'subscriptions'} onSelect={() => { setAccount(null); setView('month'); }} />
        {book.accounts.map((a) => <SidebarRow key={a.id} icon={<AccountIcon kind={a.kind} />} label={a.name} sub={money(bal.get(a.id) ?? 0, cur)} current={account === a.id} onSelect={() => setAccount(a.id)} />)}
      </SidebarSection>
      <SidebarSection title="Views">
        <SidebarRow label="All transactions" current={at === 'transactions'} onSelect={() => payments({})} />
        <SidebarRow label="Budget" current={at === 'budget'} onSelect={() => setView('budget')} />
        <SidebarRow label="Subscriptions" current={at === 'subscriptions'} onSelect={() => setView('subscriptions')} />
      </SidebarSection>
    </InMoneySide>
  );
  const views = <Segmented<View> label="Show" value={at} onChange={setView} choices={(noSide ? ['month', 'investing', 'goals', 'reports'] as const : ['transactions', 'budget', 'goals', 'subscriptions', 'investing', 'reports'] as const).map((v) => ({ value: v, label: VIEW_NAME[v] }))} />;
  const invest = (what: InvestAsk['what']) => { setView('investing'); setInvestAsk((a) => ({ what, n: (a?.n ?? 0) + 1 })); };
  const payments = (l: Look) => { setLook(l); setView('transactions'); };
  /** What the side bar and the row of views had, under the book's name: which account it is about, and the other views. */
  const places: MenuEntry[] = !noSide ? [] : [
    { label: 'All accounts', detail: money([...bal.values()].reduce((a, b) => a + b, 0), cur), checked: account === null, run: () => setAccount(null) },
    ...book.accounts.map((a) => ({ label: a.name, detail: money(bal.get(a.id) ?? 0, cur), checked: account === a.id, run: () => setAccount(a.id) })),
    { label: 'All transactions', separated: true, run: () => payments({}) },
    { label: 'Budget', run: () => setView('budget') },
    { label: 'Subscriptions', run: () => setView('subscriptions') },
  ];
  return (
    <section {...dropped} className="money-view" aria-label={`Finance: ${notes.page.title}`}>
      <ToolbarUndoFrom undo={undo} redo={redo} canUndo={stack.current.undo.length > 0} canRedo={stack.current.redo.length > 0} />
      {one && <OneBarTools app="money" add={[{ label: 'Transaction…', run: () => setAdding({}) }, { label: 'Receipt…', run: () => receiptPicker.current?.click() }, { label: 'Bank file…', run: () => picker.current?.click() }, { label: 'Shares you own…', run: () => invest('add') }, { label: 'Buying rule…', run: () => invest('rule') }, ...(expects ? [{ label: 'Question to follow…', run: () => invest('follow') }] : [])]}
        {...(noSide ? { fixed: [{ label: 'Find', name: 'Find transactions', title: 'Find transactions', icon: BAR_ICONS.find, run: () => payments({ find: true }) }].map((f) => (at === 'investing' ? { ...f, name: 'Find a company', title: 'Find a company', run: () => invest('find') } : f)) } : {})}
        name={[
          ...places,
          { label: 'Accounts and currency…', run: () => setEditingAccounts(true), separated: noSide },
          { label: 'File what is not filed', run: fileAllNow },
          { label: 'Budgets from the last 3 months', run: budgetsFromSpending },
          { label: CARRY, checked: !!book.rollover, run: setRollover },
          ...(onAsk ? [{ label: 'Finance with Mobius…', run: () => setAsking(true) }] : []),
        ]} />}
      {noSide && roomy && <ToolbarControls label="Show" tab={ONE_BAR}><div className="one-bar-field money-bar-views">{views}</div></ToolbarControls>}
      {!one && <>
      <ToolbarControls label="Bring in">
        <button type="button" className="strip-btn bar-tool-btn" title="Bring in a bank export: CSV, OFX or QFX" onClick={() => picker.current?.click()}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9M6 8.5 10 12.5l4-4M4 15.5h12" /></svg><span>Bring in</span>
        </button>
        <button type="button" className="strip-btn bar-tool-btn" title="Add a transaction by hand" onClick={() => setAdding({})}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>Transaction</span>
        </button>
      </ToolbarControls>
      <ToolbarControls label="Show" place="view">
        {views}
      </ToolbarControls>
      {onAsk && <ToolbarControls label="Mobius">
        <button type="button" className="strip-btn bar-text-btn" title="Ask about your spending, budgets or subscriptions; Mobius reads this book" onClick={() => setAsking(true)}>With Mobius…</button>
      </ToolbarControls>}
      <AppMenu label="Finance" entries={menu} />
      </>}
      {bankFile}
      <input ref={receiptPicker} type="file" hidden multiple aria-label="Receipt to find the payment of" accept="image/*,.pdf" onChange={(e) => { drop([...(e.target.files ?? [])]); e.target.value = ''; }} />

      {side}
      <div className="money-main">
        {one && !(noSide && roomy) && <OverViews>{views}</OverViews>}
        {at !== 'month' && at !== 'investing' && !beside && accounts}
        {txns === null ? null
          : at === 'investing' ? <MoneyInvesting key={path} path={path} book={book} today={todayText()} ask={investAsk} expects={expects} file={tradesFile} onFile={setTradesFile} onPickFile={() => picker.current?.click()} onBook={(b) => change({ book: b })} onNote={setNote} onAsk={onAsk && ((words, about) => onAsk(moneyPrompt(words, path, book, all, month, about)))} />
          : all.length === 0 && at !== 'budget' && at !== 'goals' ? <Welcome onBringIn={() => picker.current?.click()} onAdd={() => setAdding({})} />
          : at === 'month' ? <MoneyMonth book={book} txns={shown} all={all} month={month} today={todayText()} account={account} onMonth={setMonth} onAccount={setAccount} onFile={file} onOpen={(t) => setDetail(t.id)} onPayments={payments} onBudget={() => setView('budget')} onSubscriptions={() => setView('subscriptions')}
              category={(value, label, onChange) => <CategorySelect book={book} value={value} label={label} onChange={onChange} />} />
          : at === 'transactions' ? <Transactions key={JSON.stringify(look)} look={look} book={book} txns={shown} month={month} found={found} onMonth={setMonth} showAccount={!account && book.accounts.length > 1} onFile={file} onRemove={remove} onFileAll={fileAllNow} onOpen={(t) => setDetail(t.id)} onSoon={() => setView('subscriptions')} />
          : at === 'budget' ? <Budget book={book} txns={shown} month={month} onMonth={setMonth} onBook={(b) => change({ book: b })} onFromSpending={budgetsFromSpending} />
          : at === 'goals' ? <Goals book={book} txns={all} onBook={(b) => change({ book: b })} />
          : at === 'subscriptions' ? <Subscriptions book={book} txns={shown} balance={book.accounts.filter((a) => (account ? a.id === account : a.kind === 'checking' || a.kind === 'cash')).reduce((n, a) => n + (bal.get(a.id) ?? 0), 0)} onFile={(s) => { const key = s.key; change({ book: { ...book, rules: learn(book.rules, s.payee, 'subscriptions') }, txns: all.map((t) => (payeeKeyOf(t.payee) === key && t.amount < 0 ? { ...t, category: 'subscriptions' } : t)) }); }} />
          : <Reports book={book} account={account} txns={shown} month={month} path={path} onBook={(b) => change({ book: b })} onOpen={(t) => setDetail(t.id)} onNote={setNote} />}
      </div>
      {note && <p className="money-note" role="status">{note}</p>}

      <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => { setAsking(false); onAsk?.(moneyPrompt(words, path, book, all, month)); }} />
      {receipts[0] && txns && <ReceiptCard key={`${receipts[0].file.name} ${receipts.length}`} book={book} path={path} txns={txns} dropped={receipts[0]} onClose={nextReceipt}
        category={(value, onChange) => <CategorySelect book={book} value={value} label="Category of this payment" onChange={onChange} />}
        onKeep={(t) => { update(t); show(t); }}
        onFile={(t, c) => change({ book: { ...book, rules: learn(book.rules, t.payee, c) }, txns: all.map((x) => (x.id === t.id ? t : x)) })}
        onUndo={(was, rules) => change({ book: { ...book, rules }, txns: all.map((x) => (x.id === was.id ? was : x)) })}
        onAdd={(start) => { setAdding({ ...start, receipt: receipts[0]!.file }); nextReceipt(); }} />}
      {adding && <AddDialog book={book} account={account} start={adding} onClose={() => setAdding(null)} onAdd={(t) => void addOne(t, adding.receipt)} />}
      {editingAccounts && <AccountsDialog book={book} used={new Set(all.map((t) => t.account))} onClose={() => setEditingAccounts(false)} onSave={(b) => { setEditingAccounts(false); change({ book: b }); }} />}
      {opened && <TxnDialog book={book} path={path} txn={opened} onClose={() => setDetail(null)} onSave={(t) => { setDetail(null); update(t); }} onNote={setNote} />}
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
      <h2 className="money-month-name">{monthName(month)}</h2>
      <button type="button" className="money-month-step" aria-label="Previous month" onClick={() => step(-1)}>‹</button>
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

/** The heading of a day's transactions: "Today", "Mon, Dec 21", with the year once it is not this one. */
/** A date in a line of its own: "Dec 9", with its year when that is not this one. */
function shortDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(date.slice(0, 4) === todayText().slice(0, 4) ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}

function dayName(date: string, today: string): string {
  if (date === today) return 'Today';
  const d = new Date(`${date}T00:00:00Z`);
  if (Date.parse(`${today}T00:00:00Z`) - d.getTime() === 86_400_000) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}

function Transactions({ look, book, txns, month, found, onMonth, showAccount, onFile, onRemove, onFileAll, onOpen, onSoon }: { /** What was pressed to come here. */ look: Look; book: Book; txns: readonly Txn[]; month: string; /** The payment a receipt has just found. */ found: string | null; onMonth: (m: string) => void; showAccount: boolean; onFile: (t: Txn, c: string) => void; onRemove: (t: Txn) => void; onFileAll: () => void; onOpen: (t: Txn) => void; onSoon: () => void }) {
  const [find, setFind] = useState('');
  const [unfiledOnly, setUnfiledOnly] = useState(look.unfiled ?? false);
  const [rows, setRows] = useState(FIRST_ROWS);
  const [group, setGroup] = useState<string | null>(look.group ?? null);
  useEffect(() => setRows(FIRST_ROWS), [month, find, unfiledOnly, group]);
  const monthWas = useRef(month);
  useEffect(() => { if (monthWas.current !== month) setGroup(null); monthWas.current = month; }, [month]);
  const foundRow = useRef<HTMLTableRowElement>(null);
  useEffect(() => { if (found) { setFind(''); setUnfiledOnly(false); setGroup(null); setRows(Infinity); } }, [found]);
  useLayoutEffect(() => { if (found) foundRow.current?.scrollIntoView({ block: 'center' }); }, [found, month, rows]);
  const today = todayText();
  const soon = useMemo(() => upcoming(subscriptions(txns, today, book.categories), today, 14, 0), [txns, today, book.categories]);
  const groupOf = new Map(book.categories.filter((c) => !c.income && !c.transfer).map((c) => [c.id, c.group]));
  const words = find.trim().toLowerCase();
  // Searching looks through every month; otherwise the month that is chosen.
  const list = txns
    .filter((t) => (words ? `${t.payee} ${t.memo} ${t.amount / 100}`.toLowerCase().includes(words) : t.date.startsWith(month)))
    .filter((t) => !unfiledOnly || unfiledPart(t))
    .filter((t) => words || group === null || (group ? partsOf(t).some((p) => groupOf.get(p.category) === group) : unfiledPart(t)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const unfiled = txns.filter((t) => unfiledPart(t) && (words || t.date.startsWith(month))).length;
  // The month as a whole says what came in and went out by itself; a search or a filter adds up what it found.
  const glance = !words && !unfiledOnly && monthSummary(book, txns, month).spent > 0;
  const names = new Map(book.accounts.map((a) => [a.id, a.name]));
  const inSum = list.reduce((s, t) => s + Math.max(0, t.amount), 0);
  const outSum = list.reduce((s, t) => s + Math.min(0, t.amount), 0);
  return (
    <div className="money-pane">
      <MonthBar month={month} onMonth={onMonth}>
        <input className="money-find" type="search" aria-label="Find transactions" placeholder="Find in all months" autoFocus={look.find} value={find} onChange={(e) => setFind(e.target.value)} />
        <button type="button" className="money-chip" aria-pressed={unfiledOnly} onClick={() => setUnfiledOnly((u) => !u)}>Not filed{unfiled ? ` (${unfiled})` : ''}</button>
        {unfiled > 0 && <Button kind="quiet" onClick={onFileAll}>File by rules</Button>}
      </MonthBar>
      {glance && <MoneyGlance book={book} txns={txns} month={month} today={today} soon={soon} group={group} onGroup={setGroup} onSoon={onSoon} />}
      <p className="money-sums"><span>{list.length} transaction{list.length === 1 ? '' : 's'}</span>{(!glance || group !== null) && <><span>In {money(inSum, book.currency)}</span><span>Out {money(-outSum, book.currency)}</span></>}</p>
      {list.length === 0 ? <p className="money-none">{words ? 'Nothing matches.' : unfiledOnly ? 'Everything this month is filed.' : 'No transactions this month.'}</p> : (
        <table className="money-table" aria-label="Transactions">
          <thead className="sr-only"><tr><th scope="col">Date</th><th scope="col">Payee</th>{showAccount && <th scope="col">Account</th>}<th scope="col">Category</th><th scope="col" className="money-num">Amount</th><th scope="col"><span className="sr-only">Delete</span></th></tr></thead>
          <tbody>
            {list.slice(0, rows).map((t, i) => (<Fragment key={t.id}>
              {t.date !== list[i - 1]?.date && <tr className="money-day"><th scope="rowgroup" colSpan={showAccount ? 6 : 5}>{dayName(t.date, today)}</th></tr>}
              <tr ref={t.id === found ? foundRow : undefined} data-found={t.id === found || undefined} data-unfiled={unfiledPart(t) || undefined}>
                <td className="money-date"><span className="sr-only">{dayName(t.date, today)}</span><CategoryTile book={book} id={t.splits?.length ? partsOf(t)[0]!.category : t.category} /></td>
                <td className="money-payee"><button type="button" className="money-payee-btn" title="Details: split it, add a receipt, change the payee" onClick={() => onOpen(t)}>{t.payee || '—'}{t.receipt && <svg className="money-clip" viewBox="0 0 20 20" role="img" aria-label="Has a receipt"><path d="M13 7.5 8.2 12.3a1.6 1.6 0 0 0 2.3 2.3l5.2-5.2a3 3 0 0 0-4.3-4.3L6 10.6a4.4 4.4 0 0 0 6.2 6.2l4.3-4.3" /></svg>}</button>{t.memo && <small>{t.memo}</small>}</td>
                {showAccount && <td className="money-acct">{names.get(t.account) ?? t.account}</td>}
                <td>{t.splits?.length
                  ? <button type="button" className="money-split-btn" onClick={() => onOpen(t)}>Split, {partsOf(t).length} parts</button>
                  : <CategorySelect book={book} value={t.category} label={`Category of ${t.payee} on ${t.date}`} onChange={(c) => onFile(t, c)} />}</td>
                <td className="money-num" data-in={t.amount > 0 || undefined}>{money(t.amount, book.currency, { sign: true })}</td>
                <td><button type="button" className="money-x" aria-label={`Delete ${t.payee} on ${t.date}`} title="Delete" onClick={() => onRemove(t)}>×</button></td>
              </tr>
            </Fragment>))}
          </tbody>
        </table>
      )}
      {list.length > rows && <Button kind="quiet" onClick={() => setRows((r) => r + FIRST_ROWS)}>Show {Math.min(FIRST_ROWS, list.length - rows)} more</Button>}
    </div>
  );
}

function AmountField({ label, value, currency, onChange }: { label: string; value: number; currency: string; onChange: (cents: number) => void }) {
  // Kept as money, "$600.00", and typed over as it stands or as a bare number.
  const said = value ? money(value, currency) : '';
  const [text, setText] = useState(said);
  useEffect(() => setText(said), [said]);
  const commit = () => { const c = text.trim() ? parseAmount(text, '.') : 0; if (c !== null && Math.abs(c) !== value) onChange(Math.abs(c)); else setText(said); };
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
      <MonthBar month={month} onMonth={onMonth}>
        {budgeted === 0 && <Button onClick={onFromSpending}>Set budgets from the last 3 months</Button>}
      </MonthBar>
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
            const avail = Math.max(0, r.budget + r.carried);
            const over = r.budget > 0 && r.left < 0;
            const part = avail > 0 ? Math.min(1, Math.max(0, r.spent) / avail) : r.budget > 0 && r.spent > 0 ? 1 : 0;
            return (
              <div key={r.category.id} className="money-budget-row" data-over={over || undefined} style={{ '--of': groupColor(book, g) } as CSSProperties}>
                <CategoryTile book={book} id={r.category.id} /><span className="money-budget-name">{r.category.name}</span>
                <span className="money-bar" role="meter" aria-label={`${r.category.name} spent of budget`} aria-valuemin={0} aria-valuemax={Math.max(avail, 1)} aria-valuenow={Math.max(0, r.spent)}><span style={{ width: `${part * 100}%` }} /></span>
                <span className="money-budget-spent">{money(r.spent, book.currency)} of</span>
                <AmountField label={`Budget for ${r.category.name}`} value={r.budget} currency={book.currency} onChange={(c) => setBudget(r.category, c)} />
                <span className="money-budget-left" data-low={r.budget > 0 && r.left < 0 || undefined}>{r.budget > 0 ? (r.left >= 0 ? `${money(r.left, book.currency)} left` : `${money(-r.left, book.currency)} over`) : ''}
                  {r.budget > 0 && r.carried !== 0 && <small>{r.carried > 0 ? `${money(r.carried, book.currency)} carried in` : `${money(-r.carried, book.currency)} overspent before`}</small>}</span>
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

function Subscriptions({ book, txns, balance, onFile }: { book: Book; txns: readonly Txn[]; balance: number; onFile: (s: Subscription) => void }) {
  // Whether a charge has stopped is judged from the newest transaction brought in, not the clock: a book not brought up
  // to date would otherwise show everything as stopped.
  const latest = txns.reduce((m, t) => (t.date > m ? t.date : m), '') || todayText();
  const list = subscriptions(txns, latest, book.categories);
  const live = list.filter((s) => !s.stopped);
  const yearly = live.reduce((a, s) => a + s.yearly, 0);
  const of = (s: Subscription) => txns.find((t) => payeeKeyOf(t.payee) === s.key && t.date === s.last)?.category ?? '';
  const [days, setDays] = useState(30);
  const ahead = lookAhead(book, txns, latest, days, balance);
  const whole = (v: number) => money(v, book.currency, { whole: true });
  const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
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
              <CategoryTile book={book} id={of(s)} /><span className="money-sub-name">{s.payee}<small>{EVERY_WORD[s.every]} · {s.count} charges · last {shortDay(s.last)}</small></span>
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
      {ahead.coming.length > 0 && (
        <section className="money-group" aria-label="Coming up">
          <div className="money-month"><h3>Coming up</h3>
            <select className="money-period money-ahead" aria-label="Look ahead" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={30}>The next 30 days</option><option value={91}>The next 3 months</option><option value={365}>The next 12 months</option>
            </select>
          </div>
          <p className="money-none">What your everyday accounts may hold, counting the charges and pay that repeat{ahead.usual > 0 ? ` and your usual ${whole(ahead.usual)} a month of other spending` : ''}.{' '}
            <b data-low={ahead.low.balance < 0 || undefined}>{ahead.low.date === latest ? `Not below today’s ${whole(ahead.low.balance)}.` : `Lowest: ${whole(ahead.low.balance)} ${days > 100 ? `in ${monthName(ahead.low.date.slice(0, 7))}` : `about ${day(ahead.low.date)}`}.`}</b></p>
          <Chart label="What your everyday accounts may hold" kind="area" height={200} format={(v) => whole(Math.round(v * 100))}
            categories={ahead.line.map((p) => new Date(`${p.date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', ...(days > 100 ? {} : { day: 'numeric' }), timeZone: 'UTC' }))}
            series={[{ name: 'Held', values: ahead.line.map((p) => p.balance / 100), color: 'teal' }]} />
          {days <= 100 && <table className="money-table money-soon" aria-label="Charges and pay coming up">
            <tbody>
              {ahead.coming.map((u) => (
                <tr key={`${u.payee}-${u.date}`}>
                  <td>{day(u.date)}</td>
                  <td>{u.payee}</td>
                  <td className="money-num">{money(u.amount, book.currency)}</td>
                  <td className="money-num" data-low={u.balance < 0 || undefined}>{money(u.balance, book.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>}
        </section>
      )}
    </div>
  );
}

function Reports({ book, account, txns, month, path, onBook, onOpen, onNote }: { book: Book; account: string | null; txns: readonly Txn[]; month: string; path: string; onBook: (b: Book) => void; onOpen: (t: Txn) => void; onNote: (n: string) => void }) {
  const years = yearsOf(txns);
  const [period, setPeriod] = useState<string>('last');
  const [choosingTax, setChoosingTax] = useState(false);
  const year = years.includes(period) ? period : null;
  const every = period === 'all' && years.length > 1;
  const recent = monthsTo(month, 12);
  // Every year at once is drawn a year at a time: a year's text starts all its dates, as a month's does.
  const months = every ? [...years].sort() : year ? Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`) : recent;
  const plain = { categories: book.categories };
  const totals = monthlyTotals(plain, txns, months);
  const groups = spendingByGroup(plain, txns, months);
  const most = Math.max(1, ...groups.map((g) => g.spent));
  const fmt = (v: number) => money(Math.round(v * 100), book.currency, { whole: true });
  const short = (m: string) => m.length === 4 ? m : new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 1)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const latest = txns.reduce((m, t) => (t.date > m ? t.date : m), '');
  const odd = oddCharges(book, txns, latest || month + '-28').filter((o) => (every ? recent : months).includes(o.txn.date.slice(0, 7)));
  const report = year ? yearReport(book, txns, year) : null;
  const saveCsv = async () => {
    if (!report) return;
    const bytes = new TextEncoder().encode(reportCsv(report));
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const r = await window.mobius.money?.attach?.(path, `Report ${report.year}.csv`, btoa(bin));
    onNote(!r || 'message' in r ? `The report was not saved${r && 'message' in r ? `: ${r.message}` : '.'}` : `Saved ${r.name} with this book’s files.`);
  };
  return (
    <div className="money-pane">
      <div className="money-month">
        <h2 className="sr-only">{every ? 'All years' : year ? `The year ${year}` : 'The last 12 months'}</h2>
        <span className="money-period-pick"><select className="money-period" aria-label="Period" value={every ? 'all' : year ?? 'last'} onChange={(e) => setPeriod(e.target.value)}>
          <option value="last">The last 12 months</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
          {years.length > 1 && <option value="all">All years</option>}
        </select><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg></span>
        {report && <Button kind="quiet" onClick={() => void saveCsv()} title="A line a category, a column a month, then what counts for taxes: for a spreadsheet or an accountant">Save as CSV</Button>}
      </div>
      {odd.length > 0 && (
        <section className="money-group money-odd" aria-label="Worth a look">
          <h3>Worth a look</h3>
          {odd.map((o) => (
            <div key={o.txn.id} className="money-odd-row" data-kind={o.kind}>
              <span className="money-odd-date">{shortDay(o.txn.date)}</span>
              <button type="button" className="money-link" onClick={() => onOpen(o.txn)}>{o.txn.payee}</button>
              <span className="money-odd-why">{o.kind === 'twice' ? 'Charged twice? ' : o.kind === 'bigger' ? 'Bigger than usual: ' : ''}{o.why}</span>
              <span className="money-odd-amount">{money(o.txn.amount, book.currency)}</span>
              <Button kind="quiet" onClick={() => onBook({ ...book, fine: [...(book.fine ?? []), o.txn.id] })}>Looks fine</Button>
            </div>
          ))}
        </section>
      )}
      {report && (
        <div className="money-stats" role="group" aria-label="This year">
          <Stat label="Came in" value={money(report.income, book.currency)} />
          <Stat label="Spent" value={money(report.spent, book.currency)} />
          <Stat label="Left over" value={money(report.income - report.spent, book.currency)} low={report.income - report.spent < 0} />
        </div>
      )}
      <Chart label={`Money in and spent by ${every ? 'year' : 'month'}`} kind="column" categories={months.map(short)} format={fmt} height={260}
        series={[{ name: 'Came in', values: totals.map((t) => t.income / 100), color: 'teal' }, { name: 'Spent', values: totals.map((t) => t.spent / 100), color: 'coral' }]} />
      <NetWorth book={book} account={account} txns={txns} months={every || year ? months : null} month={month} onBook={onBook} />
      <section className="money-group" aria-label="Spending by group">
        <h3>Where it went</h3>
        {groups.length === 0 ? <p className="money-none">Nothing filed in these months yet.</p> : groups.map((g) => (
          <div key={g.group} className="money-budget-row money-share" style={{ '--of': groupColor(book, g.group) } as CSSProperties}>
            <span className="money-budget-name">{g.group}</span>
            <span className="money-bar"><span style={{ width: `${(g.spent / most) * 100}%` }} /></span>
            <span className="money-budget-spent">{money(g.spent, book.currency, { whole: true })}</span>
          </div>
        ))}
      </section>
      {report && (
        <section className="money-group" aria-label="By category">
          <h3>By category</h3>
          <table className="money-year-table">
            <thead><tr><th scope="col">Category</th><th scope="col">Group</th><th scope="col">A month</th><th scope="col">The year</th></tr></thead>
            <tbody>
              {[...report.rows].sort((a, b) => b.total - a.total).map((r) => <tr key={r.category.id}><td>{r.category.name}</td><td>{r.category.group}</td><td>{money(Math.round(r.total / 12), book.currency)}</td><td>{money(r.total, book.currency)}</td></tr>)}
              {report.unfiled > 0 && <tr><td>Not filed yet</td><td /><td /><td>{money(report.unfiled, book.currency)}</td></tr>}
            </tbody>
          </table>
        </section>
      )}
      {report && (
        <section className="money-group" aria-label="For taxes">
          <h3>For taxes <Button kind="quiet" onClick={() => setChoosingTax(true)}>Choose categories…</Button></h3>
          {report.tax.length === 0 ? <p className="money-none">{book.categories.some((c) => c.tax) ? `Nothing in ${report.year} under the categories that count for taxes.` : 'Mark the categories that count for taxes (gifts to charity, work costs, medical) to list them here for the year.'}</p>
            : report.tax.map((t) => (
              <details key={t.category.id} className="money-tax">
                <summary><span>{t.category.name}</span><span>{t.lines.length} payment{t.lines.length === 1 ? '' : 's'}</span><span className="money-tax-total">{money(-t.total, book.currency)}</span></summary>
                <ul>{t.lines.map((l, i) => <li key={i}><span>{shortDay(l.date)}</span><span>{l.payee}{l.memo ? ` · ${l.memo}` : ''}</span><span>{l.receipt ? 'Receipt kept' : ''}</span><span>{money(-l.amount, book.currency)}</span></li>)}</ul>
              </details>
            ))}
        </section>
      )}
      {choosingTax && <TaxDialog book={book} onClose={() => setChoosingTax(false)} onSave={(b) => { setChoosingTax(false); onBook(b); }} />}
    </div>
  );
}

/**
 * Net worth by month: the accounts together with what the person owns and owes besides. One account shows its own balance.
 * `months` is the period shown (years when it is every year), or null for the last twelve months.
 */
function NetWorth({ book, account, txns, months, month, onBook }: { book: Book; account: string | null; txns: readonly Txn[]; months: readonly string[] | null; month: string; onBook: (b: Book) => void }) {
  const [editing, setEditing] = useState<Thing | null>(null);
  const things = account ? [] : book.things ?? [];
  const known = [...txns.map((t) => t.date.slice(0, 7)), ...things.flatMap((t) => t.worth.map((w) => w.on.slice(0, 7)))].sort();
  const latest = known.at(-1) ?? month;
  const every = months?.[0]?.length === 4;
  const spanOf = (from: string, to: string) => (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + +to.slice(5, 7) - +from.slice(5, 7) + 1;
  // A worth said this month shows although the newest transaction is older.
  const newest = things.flatMap((t) => t.worth.map((w) => w.on.slice(0, 7))).reduce((a, b) => (b > a ? b : a), month);
  const shown = every ? monthsTo(latest, spanOf(known[0]!, latest)) : months ?? monthsTo(newest, 12);
  const worth = worthByMonth({ accounts: account ? book.accounts.filter((a) => a.id === account) : book.accounts, things }, txns, shown);
  const last = worth.at(-1);
  if (!last || (account && worth.length < 2)) return null;
  const change = last.worth - worth[0]!.worth;
  const whole = (v: number) => money(v, book.currency, { whole: true });
  const now = things.flatMap((t) => { const w = thingWorth(t, last.month); return w ? [{ thing: t, ...w }] : []; });
  // A thing first said within the months shown makes a step in the line, which is no gain: say so.
  const joined = now.filter((n) => n.thing.worth[0]!.on.slice(0, 7) > worth[0]!.month);
  const label = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', ...(every ? { year: 'numeric' } : {}), timeZone: 'UTC' });
  const title = account ? 'What you have' : 'Net worth';
  const save = (t: Thing | null, id: string) => {
    const old = book.things ?? [];
    const { things: _things, ...rest } = book;
    const next = !t ? old.filter((x) => x.id !== id) : old.some((x) => x.id === id) ? old.map((x) => (x.id === id ? t : x)) : [...old, t];
    onBook(next.length ? { ...rest, things: next } : rest);
    setEditing(null);
  };
  return (
    <section className="money-group" aria-label={title}>
      <h3>{title}</h3>
      <p className="money-none">{account ? 'In this account' : things.length ? 'Everything you have, less what you owe' : 'All accounts together, less what is owed on cards'}, at the end of {worth.length > 1 ? 'each month' : monthName(last.month)}: <b>{whole(last.worth)}</b>{worth.length < 2 ? '' : change === 0 ? `, the same as at the end of ${monthName(worth[0]!.month)}` : `, ${whole(Math.abs(change))} ${change > 0 ? 'more' : 'less'} than at the end of ${monthName(worth[0]!.month)}`}.{joined.map((n) => ` ${n.thing.name} counts from ${monthName(n.thing.worth[0]!.on.slice(0, 7))}.`).join('')}</p>
      {worth.length > 1 && <Chart label={`${title} by month`} kind="area" categories={worth.map((w) => label(w.month))} format={(v) => whole(Math.round(v * 100))} height={200} series={[{ name: title, values: worth.map((w) => w.worth / 100), color: 'blue' }]} />}
      {!account && (
        <div className="money-worth">
          {now.length > 0 && <div className="money-worth-row"><span>Accounts</span><span>{whole(last.worth - now.reduce((n, t) => n + t.amount, 0))}</span></div>}
          {now.map((n) => (
            <button key={n.thing.id} type="button" className="money-worth-row" title={`Change what ${n.thing.name} is worth`} onClick={() => setEditing(n.thing)}>
              <span>{n.thing.name}<small>{n.thing.owe ? 'Owed' : 'Worth'} on {shortDay(n.on)}</small></span><span>{whole(n.amount)}</span>
            </button>
          ))}
          <Button kind="quiet" onClick={() => setEditing({ id: newId('w'), name: '', worth: [{ on: todayText(), amount: 0 }] })}>+ Something you own or owe</Button>
        </div>
      )}
      {editing && <ThingDialog thing={editing} currency={book.currency} onClose={() => setEditing(null)} onSave={(t) => save(t, editing.id)} />}
    </section>
  );
}

/** What something owned or owed is worth, on each day the person says. */
function ThingDialog({ thing, currency, onClose, onSave }: { thing: Thing; currency: string; onClose: () => void; onSave: (t: Thing | null) => void }) {
  const today = todayText();
  const [name, setName] = useState(thing.name);
  const [owe, setOwe] = useState(!!thing.owe);
  const [worth, setWorth] = useState(() => [...thing.worth].reverse().map((w, key) => ({ ...w, key })));
  const next = useRef(worth.length);
  const set = (key: number, w: Partial<Thing['worth'][number]>) => setWorth((l) => l.map((x) => (x.key === key ? { ...x, ...w } : x)));
  const days = worth.map((w) => w.on);
  const twice = new Set(days).size < days.length;
  const late = days.some((d) => d > today);
  const ok = !!name.trim() && worth.length > 0 && !twice && !late && days.every(Boolean) && worth.some((w) => w.amount > 0);
  const save = () => { if (ok) onSave({ id: thing.id, name: name.trim(), ...(owe ? { owe: true } : {}), worth: worth.map(({ on, amount }) => ({ on, amount })).sort((a, b) => a.on.localeCompare(b.on)) }); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={thing.name ? `Change ${thing.name}` : 'Something you own or owe'} description="A house, a car, a pension, a loan: anything your accounts here don't hold. It counts towards your net worth from its first date."
      actions={<>{thing.name && <Button kind="quiet" danger onClick={() => onSave(null)}>Remove</Button>}<Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={save}>Save</Button></>}>
      <div className="money-form">
        <label><span>Name</span><input value={name} autoFocus placeholder="House" onChange={(e) => setName(e.target.value)} /></label>
        <Segmented<'own' | 'owe'> label="Own or owe" value={owe ? 'owe' : 'own'} onChange={(v) => setOwe(v === 'owe')} choices={[{ value: 'own', label: 'I own it' }, { value: 'owe', label: 'I owe it' }]} />
        <div className="money-splits">
          <h3>{owe ? 'What you owed' : 'What it was worth'}</h3>
          {worth.map((w, i) => (
            <div key={w.key} className="money-form-row money-split-row">
              <input type="date" aria-label={`Date ${i + 1}`} max={today} value={w.on} onChange={(e) => set(w.key, { on: e.target.value })} />
              <AmountField label={`Amount ${i + 1}`} value={w.amount} currency={currency} onChange={(amount) => set(w.key, { amount })} />
              {worth.length > 1 && <button type="button" className="money-x" aria-label={`Remove date ${i + 1}`} onClick={() => setWorth((l) => l.filter((x) => x.key !== w.key))}>×</button>}
            </div>
          ))}
          <Button kind="quiet" onClick={() => setWorth((l) => [{ key: next.current++, on: days.includes(today) ? '' : today, amount: 0 }, ...l])}>+ Another date</Button>
          {(twice || late) && <p className="money-faint" role="status">{twice ? 'Two of these are the same day.' : 'A date can’t be after today.'}</p>}
        </div>
      </div>
    </Dialog>
  );
}

/** Which categories count for taxes. */
function TaxDialog({ book, onClose, onSave }: { book: Book; onClose: () => void; onSave: (b: Book) => void }) {
  const [on, setOn] = useState(() => new Set(book.categories.filter((c) => c.tax).map((c) => c.id)));
  const list = book.categories.filter((c) => !c.transfer);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Categories that count for taxes" description="A year’s report lists every payment under these, with its receipt if one is kept, for your tax return or an accountant."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" onClick={() => onSave({ ...book, categories: book.categories.map((c) => { const { tax: _t, ...rest } = c; return on.has(c.id) ? { ...rest, tax: true } : rest; }) })}>Save</Button></>}>
      <div className="money-tax-pick">
        {list.map((c) => <Checkbox key={c.id} label={`${c.name} (${c.group})`} checked={on.has(c.id)} onChange={(v) => setOn((s) => { const n = new Set(s); if (v) n.add(c.id); else n.delete(c.id); return n; })} />)}
      </div>
    </Dialog>
  );
}

/** A transaction's details: its payee and note, its parts filed apart, and a receipt kept with the book. */
function TxnDialog({ book, path, txn, onClose, onSave, onNote }: { book: Book; path: string; txn: Txn; onClose: () => void; onSave: (t: Txn) => void; onNote: (n: string) => void }) {
  const [payee, setPayee] = useState(txn.payee);
  const [memo, setMemo] = useState(txn.memo);
  const [category, setCategory] = useState(txn.category);
  const [splits, setSplits] = useState<Split[]>(() => (txn.splits ?? []).map((p) => ({ ...p })));
  const [receipt, setReceipt] = useState(txn.receipt ?? '');
  const [picture, setPicture] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const sign = txn.amount < 0 ? -1 : 1;
  const left = txn.amount - splits.reduce((s, p) => s + p.amount, 0);
  const over = splits.length > 0 && (Math.sign(left) === -sign && left !== 0);
  useEffect(() => {
    let live = true;
    setPicture(null);
    if (receipt && /\.(png|jpe?g|gif|webp|heic|bmp)$/i.test(receipt)) {
      const stem = path.split('/').pop()!.replace(/\.json$/, '');
      void window.mobius.money?.asset?.(path, `${stem} files/${receipt}`.replace(/ /g, '%20')).then((r) => { if (live && r && 'dataUrl' in r) setPicture(r.dataUrl); });
    }
    return () => { live = false; };
  }, [path, receipt]);
  const attach = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    const r = await keepReceipt(path, f, txn.date, txn.payee);
    setBusy(false);
    if ('problem' in r) { onNote(r.problem); return; }
    setReceipt(r.name);
  };
  const save = () => {
    const kept = splits.filter((p) => p.amount !== 0);
    const t: Txn = { ...txn, payee: payee.trim() || txn.payee, memo: memo.trim(), category };
    if (kept.length) t.splits = kept; else delete t.splits;
    if (receipt) t.receipt = receipt; else delete t.receipt;
    onSave(t);
  };
  const setPart = (i: number, p: Partial<Split>) => setSplits((l) => l.map((x, k) => (k === i ? { ...x, ...p } : x)));
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={`${txn.payee || 'Transaction'}, ${money(txn.amount, book.currency, { sign: true })}`} description={new Date(`${txn.date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })} wide
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={over || busy} onClick={save}>Save</Button></>}>
      <div className="money-form">
        <label><span>Payee</span><input value={payee} onChange={(e) => setPayee(e.target.value)} /></label>
        <label><span>Note</span><input value={memo} placeholder="What it was for" onChange={(e) => setMemo(e.target.value)} /></label>
        <section className="money-splits" aria-label="Parts">
          <h3>{splits.length ? 'Split into parts' : 'Category'}</h3>
          {splits.map((p, i) => (
            <div key={i} className="money-form-row money-split-row">
              <CategorySelect book={book} value={p.category} label={`Category of part ${i + 1}`} onChange={(c) => setPart(i, { category: c })} />
              <AmountField label={`Amount of part ${i + 1}`} value={Math.abs(p.amount)} currency={book.currency} onChange={(c) => setPart(i, { amount: sign * c })} />
              <button type="button" className="money-x" aria-label={`Remove part ${i + 1}`} onClick={() => setSplits((l) => l.filter((_, k) => k !== i))}>×</button>
            </div>
          ))}
          <div className="money-form-row money-split-row">
            <CategorySelect book={book} value={category} label={splits.length ? 'Category of the rest' : 'Category'} onChange={setCategory} />
            {splits.length > 0 && <span className="money-split-left" data-low={over || undefined}>{over ? `${money(Math.abs(left), book.currency)} more than the payment` : `${money(Math.abs(left), book.currency)} ${left === 0 ? 'left' : 'is the rest'}`}</span>}
          </div>
          <Button kind="quiet" onClick={() => setSplits((l) => [...l, { category: '', amount: 0 }])}>{splits.length ? '+ Another part' : 'Split this payment…'}</Button>
        </section>
        <section className="money-receipt" aria-label="Receipt">
          <h3>Receipt</h3>
          {receipt ? (
            <div className="money-receipt-kept">
              {picture ? <img src={picture} alt={`Receipt for ${txn.payee}`} /> : <span className="money-receipt-name">{receipt}</span>}
              <Button kind="quiet" onClick={() => setReceipt('')}>Remove from this payment</Button>
            </div>
          ) : <Button disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Keeping it…' : 'Add a receipt…'}</Button>}
          <input ref={file} type="file" hidden aria-label="Receipt to keep" accept="image/*,.pdf" onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = ''; }} />
          <p className="money-faint">Kept beside the book, in its files folder.</p>
        </section>
      </div>
    </Dialog>
  );
}

/** How far a goal has got, as a ring that fills. */
function GoalRing({ share }: { share: number }) {
  const round = 2 * Math.PI * 27;
  return (
    <span className="money-ring" aria-hidden="true">
      <svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" /><circle cx="32" cy="32" r="27" data-have strokeDasharray={`${round * Math.min(1, share)} ${round}`} /></svg>
      <b>{Math.round(share * 100)}%</b>
    </span>
  );
}

/** Goals: what is being saved up for, each with how far it has got and what a month it still needs. */
function Goals({ book, txns, onBook }: { book: Book; txns: readonly Txn[]; onBook: (b: Book) => void }) {
  const [editing, setEditing] = useState<Goal | null>(null);
  const today = todayText();
  const list = goalProgress(book, txns, today);
  const names = new Map(book.accounts.map((a) => [a.id, a.name]));
  const save = (g: Goal) => {
    const goals = book.goals ?? [];
    onBook({ ...book, goals: goals.some((x) => x.id === g.id) ? goals.map((x) => (x.id === g.id ? g : x)) : [...goals, g] });
    setEditing(null);
  };
  return (
    <div className="money-pane">
      <div className="money-month"><h2 className="money-month-name">Goals</h2><div className="money-month-end"><Button kind="primary" onClick={() => setEditing({ id: newId('g'), name: '', target: 0 })}>New goal</Button></div></div>
      {list.length === 0 ? <p className="money-none">Save up for something: a holiday, a deposit, a rainy day. Tie a goal to a savings account and it fills as the account grows.</p> : (
        <ul className="money-goals" aria-label="Goals">
          {list.map((p) => (
            <li key={p.goal.id} className="money-goal" data-done={p.done || undefined}>
              <GoalRing share={p.share} />
              <div className="money-goal-head">
                <strong>{p.goal.name}</strong>
                <span>{money(p.have, book.currency)} of {money(p.goal.target, book.currency)}</span>
              </div>
              <span className="money-bar" role="meter" aria-label={`${p.goal.name} saved`} aria-valuemin={0} aria-valuemax={p.goal.target} aria-valuenow={p.have}><span style={{ width: `${p.share * 100}%` }} /></span>
              <p className="money-faint">
                {p.done ? 'Reached.' : p.perMonth ? `${money(p.perMonth, book.currency)} a month to reach it by ${monthName(p.goal.by!)}.` : `${money(p.left, book.currency)} to go.`}
                {p.goal.account ? ` From ${names.get(p.goal.account) ?? 'an account'}.` : ''}
              </p>
              <div className="money-goal-actions">
                <Button kind="quiet" onClick={() => setEditing(p.goal)}>Change</Button>
                <Button kind="quiet" onClick={() => onBook({ ...book, goals: (book.goals ?? []).filter((x) => x.id !== p.goal.id) })}>Remove</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <GoalDialog book={book} goal={editing} onClose={() => setEditing(null)} onSave={save} />}
    </div>
  );
}

function GoalDialog({ book, goal, onClose, onSave }: { book: Book; goal: Goal; onClose: () => void; onSave: (g: Goal) => void }) {
  const [name, setName] = useState(goal.name);
  const [target, setTarget] = useState(goal.target);
  const [by, setBy] = useState(goal.by ?? '');
  const [account, setAccount] = useState(goal.account ?? '');
  const [saved, setSaved] = useState(goal.saved ?? 0);
  const ok = name.trim() && target > 0;
  const save = () => { if (!ok) return; const g: Goal = { id: goal.id, name: name.trim(), target }; if (by) g.by = by; if (account) g.account = account; else if (saved > 0) g.saved = saved; onSave(g); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={goal.name ? `Change ${goal.name}` : 'New goal'} description="What you are saving for, how much, and by when."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={save}>Save</Button></>}>
      <div className="money-form" onKeyDown={(e) => { if (e.key === 'Enter' && ok && !(e.target as HTMLElement).classList.contains('money-amount')) { e.preventDefault(); save(); } }}>
        <label><span>Name</span><input value={name} autoFocus placeholder="Holiday" onChange={(e) => setName(e.target.value)} /></label>
        <label><span>How much</span><AmountField label="How much" value={target} currency={book.currency} onChange={setTarget} /></label>
        <label><span>By (optional)</span><input type="month" aria-label="By when" value={by} onChange={(e) => setBy(e.target.value)} /></label>
        <label><span>Saved in</span>
          <select className="money-select" value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="">No account: I'll say what I've put by</option>
            {book.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        {!account && <label><span>Put by so far</span><AmountField label="Put by so far" value={saved} currency={book.currency} onChange={setSaved} /></label>}
      </div>
    </Dialog>
  );
}

function AskDialog({ open, onOpenChange, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Finance with Mobius" description="Ask about your spending, budgets or subscriptions. Mobius reads this book; what it changes waits for you to keep."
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

/** What a new transaction starts with, when a receipt says it. */
interface AddStart { date?: string; payee?: string; amount?: number; receipt?: File }

function AddDialog({ book, account, start, onClose, onAdd }: { book: Book; account: string | null; start: AddStart; onClose: () => void; onAdd: (t: Txn) => void }) {
  const [date, setDate] = useState(start.date ?? todayText());
  const [payee, setPayee] = useState(start.payee ?? '');
  const [amount, setAmount] = useState(start.amount ? (start.amount / 100).toFixed(2) : '');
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

/** "Mar 4, 2026": the month in words, so a day and month read the wrong way round shows at once. */
const dayWords = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

function ImportDialog({ book, txns, file, account, onClose, onBringIn }: { book: Book; txns: readonly Txn[]; file: { name: string; text: string }; account: string | null; onClose: () => void; onBringIn: (to: Account, isNew: boolean, fresh: readonly Incoming[]) => void }) {
  // A statement read as it is (OFX/QFX or QIF), rather than columns to check.
  const qif = useMemo(() => !isOfx(file.text) && isQif(file.text), [file.text]);
  const ofx = useMemo(() => (isOfx(file.text) ? readOfx(file.text) : qif ? readQif(file.text) : null), [file.text, qif]);
  const rows = useMemo(() => (ofx ? [] : csvRows(file.text)), [ofx, file.text]);
  const [cols, setCols] = useState<CsvColumns>(() => guessColumns(rows));
  // The account it goes to: the one chosen in the list, one whose name ends with the file's account number, or a new one.
  const [to, setTo] = useState<string>(() => {
    const tail = ofx?.account?.slice(-4);
    return (tail && book.accounts.find((a) => a.name.endsWith(tail))?.id) || account || (book.accounts.length === 1 && txns.length === 0 ? book.accounts[0]!.id : '') || 'new';
  });
  const [newName, setNewName] = useState(() => (ofx?.account ? `Account ${ofx.account.slice(-4)}` : file.name.replace(/\.[^.]+$/, '').slice(0, 40)));
  const read = useMemo(() => (ofx ? { txns: ofx.txns, skipped: [] as number[] } : readCsvRows(rows, cols)), [ofx, rows, cols]);
  // The choices are out of the way when the file was read whole, and open when a part was not found, a row was left out,
  // or its dates could be read either way round (no day after the 12th).
  const [asked] = useState(() => !ofx && (cols.date < 0 || cols.payee < 0 || (cols.amount < 0 && cols.debit < 0) || !read.txns.length || read.skipped.length > 0 || datesUnsure(rows, cols)));
  // Money only ever coming in is most likely a card's statement, which writes what was spent as positive.
  const onlyIn = read.txns.length > 1 && read.txns.every((t) => t.amount > 0);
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
      description={qif ? 'A QIF file: its dates, amounts and payees are read as they are.' : ofx ? 'An OFX statement: its dates, amounts and bank ids are read as they are.' : asked ? 'Check how the dates, payees and amounts are read below.' : 'Here is how it will come in.'}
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
        {!ofx && (cols.flip || onlyIn) && <Checkbox label="These are payments, not money coming in (a card statement)" checked={cols.flip} onChange={(flip) => setCols({ ...cols, flip })} />}
        <p className="money-import-count" role="status">
          {fresh.length} to bring in{duplicates ? ` · ${duplicates} already here` : ''}{read.skipped.length ? ` · ${read.skipped.length} row${read.skipped.length === 1 ? '' : 's'} not read` : ''}
          {differentCurrency ? ` · this file is in ${ofx!.currency}, the book in ${book.currency}` : ''}
        </p>
        {fresh.length > 0 && (
          <table className="money-table money-preview" aria-label="Preview">
            <thead><tr><th scope="col">Date</th><th scope="col">Payee</th><th scope="col">Category</th><th scope="col" className="money-num">Amount</th></tr></thead>
            <tbody>
              {fresh.slice(0, 8).map((t, i) => (
                <tr key={i}><td className="money-date">{dayWords(t.date)}</td><td className="money-payee">{t.payee}</td><td>{names.get(categoryFor(book, t.payee, t.amount)) ?? <span className="money-faint">Not filed</span>}</td><td className="money-num" data-in={t.amount > 0 || undefined}>{money(t.amount, book.currency, { sign: true })}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        {!ofx && (
          <details className="money-import-how" open={asked}>
            <summary>Something wrong? Change how it is read</summary>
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
          </div>
          </details>
        )}
      </div>
    </Dialog>
  );
}
