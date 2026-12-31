/**
 * The month Money opens on with the Desk on (docs/design/apps-and-the-desk.md; drawn in design/looks/123-app-redesigns):
 * one number for "am I all right", its line through the month and where it went; beside it what is to be sorted, what
 * comes out next and the latest payments. Everything else is one press from here, or under the book's name.
 */
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { Button } from '../../ui';
import { CategoryTile, GroupTile, groupColor } from './MoneyGlance';
import { money, type Book, type Txn } from './money-format';
import { monthName, monthSummary, monthsTo, spendingByDay, subscriptions, unfiledPart, upcoming } from './money-logic';
import { leftToSpend, likelyCategory, toSort, usualSpending, whereItWent } from './money-month';
import './money-month.css';

const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
/** How many rows each list shows here; the whole of it is a press away. */
const SORT = 3, SOON = 3, LATELY = 5;
const SOON_DAYS = 14;
/** From this much of a budget its bar says it is nearly gone. */
const NEARLY = 0.9;

const utc = (date: string, how: Intl.DateTimeFormatOptions) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { ...how, timeZone: 'UTC' });
/** When, as it is said: "Yesterday", "Sunday" within the week, else "December 1". */
function when(date: string, today: string): string {
  const days = (Date.parse(today) - Date.parse(date)) / 86_400_000;
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days > 1 && days < 7 ? utc(date, { weekday: 'long' }) : utc(date, { month: 'long', day: 'numeric' });
}
const W = 300, H = 100;
/** The number through the month, from its first day to today, or to its end once it is over. Pointing at a day reads it. */
function MonthLine({ name, values, before, month, running, currency }: { name: string; /** At the month's start, then at the end of each day. */ values: readonly number[]; before?: readonly number[]; month: string; running: boolean; currency: string }) {
  const [at, setAt] = useState<number | null>(null);
  const last = values.length - 1, days = running ? Math.max(1, last) : new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  const top = Math.max(1, ...values, ...(before ?? [])), low = Math.min(0, ...values);
  const x = (d: number) => (d / days) * W, y = (v: number) => H - ((v - low) / (top - low)) * H;
  const line = (list: readonly number[]) => list.slice(0, days + 1).map((v, d) => `${d ? 'L' : 'M'}${x(d).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const end = Math.min(at ?? last, last);
  const whole = (v: number) => money(v, currency, { whole: true });
  const day = (d: number) => utc(`${month}-${String(Math.max(1, d)).padStart(2, '0')}`, { month: 'short', day: 'numeric' });
  // The last day's name takes the place of a mark it would stand on.
  const marks = [1, 15].filter((d) => last - d > (d === 1 ? 5 : 3) || d === last);
  return (
    <div className="money-line" role="img" aria-label={`${name}: ${whole(values[0]!)} on ${day(1)}, ${whole(values[last]!)} ${running ? 'today' : `on ${day(last)}`}`}>
      <div className="money-line-plot" onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(last, Math.round(((e.clientX - r.left) / r.width) * days)))); }} onPointerLeave={() => setAt(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {before?.some(Boolean) && <path data-before d={line(before)} />}
          {last > 0 && <path data-under d={`${line(values)}L${x(Math.min(last, days)).toFixed(1)} ${H}L0 ${H}Z`} />}
          <path d={line(values)} />
        </svg>
        <i style={{ left: `${(x(end) / W) * 100}%`, top: `${y(values[end]!)}%` }} />
        {at !== null && <b data-end={end > days * 0.8 || undefined} style={{ left: `${(x(end) / W) * 100}%`, top: `${y(values[end]!)}%` }}>{day(end)} · {whole(values[end]!)}</b>}
      </div>
      <p>{marks.map((d) => <small key={d} data-first={d === 1 || undefined} style={{ left: `${d === 1 ? 0 : (d / days) * 100}%` }}>{day(d)}{d === 1 && values[0] !== 0 && `, ${whole(values[0]!)}`}</small>)}{!marks.includes(last) && <small data-last={last > days * 0.9 || undefined} style={{ left: `${(last / days) * 100}%` }}>{running ? 'Today' : day(last)}</small>}</p>
    </div>
  );
}

function Row({ tile, payee, under, amount, income, label, onOpen }: { tile: ReactNode; payee: string; under: string; amount: string; income?: boolean; label?: string; onOpen: () => void }) {
  return (
    <li><button type="button" className="money-row" title={label} onClick={onOpen}>
      {tile}
      <span className="money-row-name">{payee || 'No name'}<small>{under}</small></span>
      <span className="money-row-sum" data-in={income || undefined}>{amount}</span>
    </button></li>
  );
}
const Part = ({ title, all, onAll, children }: { title: string; all: string; onAll: () => void; children: ReactNode }) => (
  <section className="money-part" aria-label={title}><header><h3>{title}</h3><Button kind="quiet" title={all} onClick={onAll}>See all</Button></header>{children}</section>
);

/** What of the payments to look at when the list opens: a group, or only what is not filed. */
export interface Look { group?: string; unfiled?: boolean; find?: boolean }

export function MoneyMonth({ book, txns, all, month, today, account, category, onMonth, onAccount, onFile, onOpen, onPayments, onBudget, onSubscriptions }: {
  book: Book;
  /** The payments of the account that is chosen, or all of them. */
  txns: readonly Txn[]; all: readonly Txn[]; month: string; today: string;
  account: string | null;
  /** The list to choose a category from. */
  category: (value: string, label: string, onChange: (id: string) => void) => ReactNode;
  onMonth: (m: string) => void; onAccount: (id: string | null) => void; onFile: (t: Txn, category: string) => void; onOpen: (t: Txn) => void;
  onPayments: (look: Look) => void; onBudget: () => void; onSubscriptions: () => void;
}) {
  const running = month === today.slice(0, 7), named = monthName(month).split(' ')[0]!;
  const said = month.slice(0, 4) === today.slice(0, 4) ? named : monthName(month);
  const cur = book.currency, whole = (v: number) => money(v, cur, { whole: true });
  // Budgets are for the whole book: with one account chosen the number is what was spent from it.
  const budget = account ? null : leftToSpend(book, txns, month);
  const usual = useMemo(() => usualSpending(book, txns, month), [book, txns, month]);
  const sum = monthSummary(book, txns, month);
  const spent = [0, ...spendingByDay(book, txns, month).slice(0, running ? +today.slice(8, 10) : undefined)];
  const past = [0, ...spendingByDay(book, txns, monthsTo(month, 2)[0]!)];
  const where = whereItWent(account ? { categories: book.categories.map(({ budget: _b, ...c }) => c) } : book, txns, month);
  const loose = where.find((g) => !g.group);
  const most = Math.max(1, ...where.map((g) => g.spent));
  const waiting = useMemo(() => toSort(txns), [txns]);
  const offers = waiting.slice(0, SORT).map((t) => ({ t, guess: t.splits?.length ? null : likelyCategory(book, all, t) }));
  const soon = useMemo(() => (running ? upcoming(subscriptions(txns, today, book.categories), today, SOON_DAYS, 0) : []), [txns, today, book.categories, running]);
  const lately = txns.filter((t) => t.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).slice(0, LATELY);
  const names = new Map(book.categories.map((c) => [c.id, c.name])), accounts = new Map(book.accounts.map((a) => [a.id, a.name]));
  const fileOf = (payee: string) => txns.filter((t) => t.payee === payee && t.category).at(-1)?.category ?? '';
  const step = (n: number) => { const k = +month.slice(0, 4) * 12 + +month.slice(5, 7) - 1 + n; onMonth(`${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`); };
  const diff = sum.spent - (running ? past[Math.min(spent.length, past.length) - 1]! : past.at(-1)!);
  const title = budget ? `${budget.left < 0 ? 'Over budget' : month >= today.slice(0, 7) ? 'Left to spend' : 'Left over'} in ${said}` : `Spent ${running ? 'so far ' : ''}in ${said}`;
  return (
    <div className="money-now">
      <section className="money-now-main" aria-label={title}>
        <div className="money-now-title"><h2>{title}</h2>
          <button type="button" className="money-month-step" aria-label="Previous month" onClick={() => step(-1)}>‹</button>
          <button type="button" className="money-month-step" aria-label="Next month" onClick={() => step(1)}>›</button>
          {account && <button type="button" className="money-chip" title="Show all accounts again" onClick={() => onAccount(null)}>{accounts.get(account)} ×</button>}
        </div>
        <strong className="money-now-sum" data-low={(budget && budget.left < 0) || undefined}>{whole(budget ? Math.abs(budget.left) : sum.spent)}</strong>
        {budget ? <p>{whole(budget.budget)} budgeted{budget.carried > 0 ? `, ${whole(budget.carried)} of it carried in` : budget.carried < 0 ? ` after ${whole(-budget.carried)} overspent before` : ''}, {whole(budget.spent)} spent.</p>
          : past.some(Boolean) && <p>{Math.abs(diff) < 100 ? 'The same as' : `${whole(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than`} {running ? 'by this day last month' : 'the month before'}.{sum.income > 0 && ` ${whole(sum.income)} came in.`}</p>}
        {usual !== null && usual > 0 && <p>You usually spend {whole(usual)} in a month.</p>}
        <MonthLine name={budget ? 'Left of the budgets' : 'Spending as it adds up'} values={budget ? spent.map((v) => budget.budget - v) : spent} {...(budget ? {} : { before: past })} month={month} running={running} currency={cur} />
      </section>

      {waiting.length > 0 && (
        <section className="money-sort" aria-label="To sort">
          <header><h3><MobiusMark size={16} />{COUNT[waiting.length] ?? waiting.length.toLocaleString('en-US')} to sort</h3>
            {waiting.length > SORT ? <Button kind="quiet" onClick={() => onPayments({ unfiled: true })}>See all</Button> : offers.some((o) => o.guess) && <span>Mobius suggests</span>}</header>
          <ul>{offers.map(({ t, guess }) => (
            <li key={t.id}>
              <CategoryTile book={book} id={guess?.id ?? ''} />
              <button type="button" className="money-link" title={`${utc(t.date, { month: 'long', day: 'numeric' })}: details`} onClick={() => onOpen(t)}><b>{t.payee || 'No name'}</b> <span>{money(Math.abs(t.amount), cur)}</span></button>
              {t.splits?.length ? <Button onClick={() => onOpen(t)}>Finish the split</Button> : category(guess?.id ?? '', `Category of ${t.payee} on ${t.date}`, (c) => { if (c) onFile(t, c); })}
              {guess && <button type="button" className="money-yes" aria-label={`File ${t.payee} under ${guess.name}`} title={`File under ${guess.name}`} onClick={() => onFile(t, guess.id)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.500 10.500 3.500 3.500 7.500-8" /></svg></button>}
            </li>
          ))}</ul>
        </section>
      )}

      <div className="money-now-where">
        <section className="money-part" aria-label="Where it went"><header><h3>Where it went</h3><Button kind="quiet" onClick={onBudget}>{book.categories.some((c) => c.budget) ? 'Budgets' : 'Set budgets'}</Button></header>
          {where.length === 0 ? <p className="money-none">Nothing spent{running ? ' yet' : ''}.</p> : <div className="money-tiles">{where.filter((g) => g.group).map((g) => {
            const part = g.budget > 0 ? g.spent / g.budget : g.spent / most;
            return (
              <button key={g.group} type="button" className="money-went" style={{ '--of': groupColor(book, g.group) } as CSSProperties} title={`Show the payments in ${g.group}`} onClick={() => onPayments({ group: g.group })}>
                <GroupTile book={book} group={g.group} />
                <span>{g.group}</span>
                <b>{whole(g.spent)}</b>{g.budget > 0 && <small> of {whole(g.budget)}</small>}
                {/* With budgets in the book, a bar is how much of one is used, so a group without one has none. */}
                {(!budget || g.budget > 0) && <span className="money-went-bar" data-nearly={(g.budget > 0 && part >= NEARLY && part <= 1) || undefined} data-over={(g.budget > 0 && part > 1) || undefined}><span style={{ width: `${Math.min(1, part) * 100}%` }} /></span>}
              </button>
            );
          })}</div>}
          {loose && <button type="button" className="money-loose" title="Show what is not filed" onClick={() => onPayments({ unfiled: true })}>{whole(loose.spent)} is not filed yet.</button>}
        </section>
      </div>

      <div className="money-now-side">
        {soon.length > 0 && <Part title="Coming up" all="Every charge that repeats, and what is ahead" onAll={onSubscriptions}><ul>{soon.slice(0, SOON).map((u) => (
          <Row key={`${u.payee}-${u.date}`} tile={<CategoryTile book={book} id={fileOf(u.payee)} />} payee={u.payee} under={[names.get(fileOf(u.payee)), `about ${utc(u.date, { month: 'short', day: 'numeric' })}`].filter(Boolean).join(', ').replace(/^a/, 'A')} amount={money(Math.abs(u.amount), cur)} onOpen={onSubscriptions} />
        ))}</ul></Part>}
        <Part title={running ? 'Lately' : `The latest in ${said}`} all="All payments" onAll={() => onPayments({})}>{lately.length === 0 ? <p className="money-none">No payments in {said}.</p> : <ul>{lately.map((t) => (
          <Row key={t.id} tile={<CategoryTile book={book} id={t.splits?.length ? '' : t.category} />} payee={t.payee} under={`${when(t.date, today)}, ${t.splits?.length ? 'split' : unfiledPart(t) ? accounts.get(t.account) ?? 'not filed' : names.get(t.category) ?? t.category}`} amount={`${t.amount > 0 ? '+' : ''}${money(Math.abs(t.amount), cur)}`} income={t.amount > 0} label="Details: split it, add a receipt, change the payee" onOpen={() => onOpen(t)} />
        ))}</ul>}</Part>
      </div>
    </div>
  );
}
