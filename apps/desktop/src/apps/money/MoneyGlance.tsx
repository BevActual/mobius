/**
 * What Money shows at a glance: what was spent this month against the last one as two lines, where it went by group in
 * the group's own colour, and what comes out next. A category keeps one icon and its group's colour everywhere in the
 * app (its tile in the list, its budget bar, its share of the month), so the eye finds it without reading.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { CHART_ORDER } from '../../ui';
import { money, type AccountKind, type Book, type Category, type Txn } from './money-format';
import { monthName, monthSummary, monthsTo, spendingByDay, spendingByGroup, type Upcoming } from './money-logic';

/** The colour a group is drawn in: its place among the book's spending groups, so it never changes by month. */
export function groupColor(book: Pick<Book, 'categories'>, group: string): string {
  const groups = [...new Set(book.categories.filter((c) => !c.income && !c.transfer).map((c) => c.group))];
  const i = groups.indexOf(group);
  return i < 0 ? 'var(--chart-stone)' : `var(--chart-${CHART_ORDER[i % CHART_ORDER.length]!})`;
}

const ICONS: Record<string, ReactNode> = {
  in: <path d="M10 4v11M5.5 10.5 10 15l4.5-4.5" />,
  move: <path d="M4 7.5h11M12 4.5l3 3-3 3M16 13H5M8 10l-3 3 3 3" />,
  home: <path d="M3.5 9.5 10 4l6.5 5.5M5.5 8v8h9V8M8.5 16v-4h3v4" />,
  power: <path d="M11 3 5.5 11H10l-1 6 5.5-8H10z" />,
  basket: <path d="M3.5 8h13l-1.3 7.5H4.8zM7 8l2-4M13 8l-2-4" />,
  food: <path d="M6.5 3.5v13M4.5 3.5V7a2 2 0 0 0 4 0V3.5M13.5 16.5v-13c-2 1-2.5 3-2.5 6h2.5" />,
  transport: <><rect x="4.5" y="3.5" width="11" height="10.5" rx="2" /><path d="M4.5 9h11M7 11.5h.01M13 11.5h.01M6.5 14v2.5M13.5 14v2.5" /></>,
  bag: <path d="M5 7h10l1 9.5H4zM7.5 9V6a2.5 2.5 0 0 1 5 0v3" />,
  health: <path d="M10 16S3.5 12.3 3.5 8A3.3 3.3 0 0 1 10 6.6 3.3 3.3 0 0 1 16.5 8c0 4.3-6.5 8-6.5 8z" />,
  fun: <path d="M3.5 7V5.5h13V7a1.8 1.8 0 0 0 0 6v1.5h-13V13a1.8 1.8 0 0 0 0-6zM11.5 7.5v5" />,
  repeat: <path d="M15.5 8A6 6 0 0 0 5 6.5L3.5 8M3.5 4.5V8H7M4.5 12A6 6 0 0 0 15 13.5l1.5-1.5M16.5 15.5V12H13" />,
  travel: <path d="m3.5 11 13-6.5-4 12-3-4.5zM9.5 12l7-7.5" />,
  unknown: <path d="M7.5 7.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M10 14.5h.01" />,
  other: <><path d="m3.5 10.5 7-7H16V9l-7 7z" /><path d="M13 6.5h.01" /></>,
  card: <><rect x="3" y="5" width="14" height="10" rx="1.5" /><path d="M3 8.5h14" /></>,
  savings: <path d="M10 16.5V9M10 9c0-3 2-4.5 5.5-4.5C15.5 7.5 13.5 9 10 9zM10 11.5C10 9 8.3 7.5 5 7.5c0 2.7 1.7 4 5 4z" />,
  bank: <path d="M3.5 8 10 4l6.5 4zM5.5 8v6M10 8v6M14.5 8v6M3.5 16h13" />,
};
/** Which icon a category takes, from what it is called; one the person made falls to a plain tag. */
const WORDS: readonly (readonly [RegExp, string])[] = [
  [/groc|supermarket|market/, 'basket'], [/eat|food|restaurant|dining|coffee|lunch/, 'food'], [/rent|mortgage|home|house|garden/, 'home'],
  [/util|electric|power|water|gas|internet|phone|bill/, 'power'], [/transport|car|fuel|bus|train|parking|taxi|around/, 'transport'], [/health|doctor|medic|dentist|pharm|gym|life/, 'health'],
  [/subscri|member/, 'repeat'], [/travel|holiday|vacation|flight|hotel/, 'travel'], [/fun|film|cinema|music|game|hobb/, 'fun'], [/shop|cloth|gift/, 'bag'], [/saving/, 'savings'],
];
export function iconFor(c: Category | undefined): string {
  if (!c) return 'unknown';
  if (c.transfer) return 'move';
  if (c.income) return 'in';
  const name = `${c.id} ${c.name}`.toLowerCase();
  return WORDS.find(([re]) => re.test(name))?.[1] ?? 'other';
}

export function CategoryTile({ book, id }: { book: Book; id: string }) {
  const c = book.categories.find((x) => x.id === id);
  const color = c?.income ? 'var(--success)' : c ? groupColor(book, c.group) : 'var(--chart-stone)';
  return <span className="money-tile" data-unfiled={!c || undefined} style={{ '--of': color } as CSSProperties} aria-hidden="true"><svg viewBox="0 0 20 20">{ICONS[iconFor(c)]}</svg></span>;
}
/** A whole group: the icon its own name asks for, else that of its first category. */
export function GroupTile({ book, group }: { book: Book; group: string }) {
  const first = book.categories.find((x) => x.group === group && !x.income && !x.transfer);
  const named = first && iconFor({ ...first, id: '', name: group });
  return <span className="money-tile" data-unfiled={!first || undefined} style={{ '--of': groupColor(book, group) } as CSSProperties} aria-hidden="true"><svg viewBox="0 0 20 20">{ICONS[named && named !== 'other' ? named : iconFor(first)]}</svg></span>;
}
export function AccountIcon({ kind }: { kind: AccountKind }) {
  return <svg className="money-account-icon" viewBox="0 0 20 20" aria-hidden="true">{ICONS[kind === 'credit' ? 'card' : kind === 'savings' ? 'savings' : kind === 'cash' ? 'bag' : 'bank']}</svg>;
}

const H = 100;
const W = 300;

/** The month's spending as it adds up, over the month before. Moving along it reads any day of both. */
function Curve({ now, before, month, currency }: { now: readonly number[]; before: readonly number[]; month: string; currency: string }) {
  const [at, setAt] = useState<number | null>(null);
  const days = Math.max(now.length, before.length, 28);
  const most = Math.max(1, ...now, ...before);
  const x = (i: number) => (i / (days - 1)) * W;
  const y = (v: number) => H - 3 - (Math.max(0, v) / most) * (H - 10);
  const line = (list: readonly number[]) => list.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const end = Math.min(at ?? now.length - 1, days - 1);
  const value = now[Math.min(end, now.length - 1)] ?? 0;
  const last = before[Math.min(end, before.length - 1)] ?? 0;
  const day = (m: string, i: number) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, i + 1)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const whole = (v: number) => money(v, currency, { whole: true });
  return (
    <div className="money-curve" role="img" aria-label={`Spending as it adds up: ${whole(now[now.length - 1] ?? 0)} by ${day(month, now.length - 1)}`}
      onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(days - 1, Math.round(((e.clientX - r.left) / r.width) * (days - 1))))); }} onPointerLeave={() => setAt(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        {now.length > 1 && <path className="money-curve-fill" d={`${line(now)}L${x(now.length - 1)} ${H}L0 ${H}Z`} />}
        {before.length > 1 && <path className="money-curve-before" d={line(before)} />}
        {now.length > 1 && <path className="money-curve-now" d={line(now)} />}
      </svg>
      {end < now.length && <i style={{ left: `${(x(end) / W) * 100}%`, top: `${(y(value) / H) * 100}%` }} />}
      <p>{at === null
        ? <><span data-now>{monthName(month).split(' ')[0]}</span>{before.some(Boolean) && <span>{monthName(monthsTo(month, 2)[0]!).split(' ')[0]}</span>}</>
        : <><span data-now>{end < now.length ? `${day(month, end)}: ${whole(value)}` : day(month, end)}</span><span>Month before: {whole(last)}</span></>}</p>
    </div>
  );
}

export function MoneyGlance({ book, txns, month, today, soon, group, onGroup, onSoon }: {
  book: Book; txns: readonly Txn[]; month: string; today: string; soon: readonly Upcoming[]; group: string | null; onGroup: (g: string | null) => void; onSoon: () => void;
}) {
  const s = monthSummary(book, txns, month);
  const groups = spendingByGroup(book, txns, [month]);
  if (s.unfiled > 0) groups.push({ group: '', spent: s.unfiled });
  if (s.spent <= 0 || groups.length === 0) return null;
  const running = month === today.slice(0, 7);
  const now = spendingByDay(book, txns, month).slice(0, running ? +today.slice(8, 10) : undefined);
  const before = spendingByDay(book, txns, monthsTo(month, 2)[0]!);
  const then = running ? before[Math.min(now.length, before.length) - 1] ?? 0 : before[before.length - 1] ?? 0;
  const diff = s.spent - then;
  const all = groups.reduce((n, g) => n + g.spent, 0);
  const whole = (v: number) => money(v, book.currency, { whole: true });
  return (
    <section className="money-glance" aria-label="This month at a glance">
      <div className="money-glance-top">
        <div className="money-glance-sum">
          <span>{running ? 'Spent so far' : 'Spent'}</span>
          <strong>{money(s.spent, book.currency)}</strong>
          {then > 0 && <p>{Math.abs(diff) < 100 ? 'The same as' : <><b>{whole(Math.abs(diff))} {diff > 0 ? 'more' : 'less'}</b> than</>} {running ? 'by this day last month' : 'the month before'}</p>}
          {s.income > 0 && <p><b data-in>{money(s.income, book.currency)}</b> came in</p>}
        </div>
        <Curve now={now} before={before} month={month} currency={book.currency} />
      </div>
      <div className="money-where">
        <div className="money-where-bar" aria-hidden="true">{groups.map((g) => <span key={g.group} data-off={(group !== null && group !== g.group) || undefined} style={{ flexGrow: g.spent / all, background: g.group ? groupColor(book, g.group) : 'var(--chart-stone)' }} />)}</div>
        <div className="money-where-list" role="group" aria-label="Where it went">
          {groups.map((g) => (
            <button key={g.group} type="button" aria-pressed={group === g.group} title={group === g.group ? 'Show everything' : `Show only ${g.group || 'what is not filed'}`} onClick={() => onGroup(group === g.group ? null : g.group)}>
              <i style={{ background: g.group ? groupColor(book, g.group) : 'var(--chart-stone)' }} />{g.group || 'Not filed'}<span>{whole(g.spent)}</span>
            </button>
          ))}
        </div>
      </div>
      {running && soon.length > 0 && (
        <button type="button" className="money-next" onClick={onSoon} title="Open Subscriptions">
          <span>Coming up</span>
          {soon.slice(0, 3).map((u) => <span key={`${u.payee}-${u.date}`} className="money-next-one"><b>{u.payee}</b> {new Date(`${u.date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })} · {whole(Math.abs(u.amount))}</span>)}
        </button>
      )}
    </section>
  );
}
