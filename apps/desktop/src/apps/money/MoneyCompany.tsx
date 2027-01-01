/**
 * One company in Investing (drawn in design/looks/132-money-investing): its price large, its chart across the window,
 * and one card beside it. With the practice account the card is an order, looked over before it goes; with the person's
 * own shares it is what they bought and sold.
 */
import { useEffect, useMemo, useState } from 'react';
import type { MoneyOrder, MoneyPractice } from '@mobius/shared';
import { Button, Dialog, Segmented, Slider } from '../../ui';
import { orderFromWords, percent, RANGES, sharesText, sharesWords, type OrderKind, type Quote, type Range } from './invest';
import { InvestLine, type Mark } from './InvestChart';
import { dollars } from './InvestDialogs';
import type { Trade, Watched } from './money-format';
import { free, useBars, type Account } from './useInvesting';

const KIND: Record<'buy' | 'sell', Record<OrderKind, string>> = { buy: { now: 'Now', limit: 'At a price', stop: 'If it rises' }, sell: { now: 'Now', limit: 'At a price', stop: 'If it falls' } };
const KIND_PATH: Record<OrderKind, string> = { now: 'M16 21V5M11 10l5-5 5 5M4 9h5M23 9h5M4 17h5M23 17h5', limit: 'M7 5l6 6 3-3 9 11M4 13h4M14 13h5M24 13h4', stop: 'M6 20l6-4 4 2 9-13M4 7h4M12 7h5M24 7h4' };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "6:30 AM", "Monday at 6:30 AM": in the person's own time. */
function whenText(iso: string): string {
  const d = new Date(iso), now = new Date(), time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? `today at ${time}` : `${d.toLocaleDateString('en-US', { weekday: 'long' })} at ${time}`;
}
/** The day a price's change belongs to: "today", or the last day the market was open. */
export function changeDay(q: Pick<Quote, 'day'>, now = new Date()): string {
  const on = q.day?.slice(0, 10), here = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
  if (!on || on === here) return 'today';
  return `on ${new Date(`${on}T00:00:00Z`).toLocaleDateString('en-US', { ...(Date.parse(here) - Date.parse(on) < 6 * 86_400_000 ? { weekday: 'long' } : { month: 'long', day: 'numeric' }), timeZone: 'UTC' })}`;
}
export const Change = ({ part, places }: { part: number | null; places?: number }) => (part === null ? null : <span className="invest-change" data-down={part < 0 || undefined}>{percent(part, { sign: true, ...(places === undefined ? {} : { places }) })}</span>);

/** An order in a line: "Buy $500", "Sell 20 shares at $180.00". */
export function orderWords(o: Pick<MoneyOrder, 'side' | 'shares' | 'dollars' | 'price' | 'kind'>): string {
  const what = o.dollars !== null ? dollars(Math.round(o.dollars * 100)) : sharesWords(o.shares ?? 0);
  const at = o.price === null ? '' : o.kind === 'stop' ? ` if it ${o.side === 'buy' ? 'rises' : 'falls'} to ${dollars(Math.round(o.price * 100))}` : ` at ${dollars(Math.round(o.price * 100))}`;
  return `${o.side === 'buy' ? 'Buy' : 'Sell'} ${what}${at}`;
}
const STATUS: Record<string, string> = { filled: 'Done', partially_filled: 'Partly done', canceled: 'Taken back', expired: 'Its day ended', rejected: 'Refused' };

interface Ready { side: 'buy' | 'sell'; kind: OrderKind; shares?: number; dollars?: number; price?: number }

function OrderCard({ company, price, parts, practice, onAsk, onNote, onPlaced }: { company: Watched; price: number | null; /** Whether parts of a share can be bought. */ parts: boolean; practice: MoneyPractice; onAsk?: ((words: string) => void) | undefined; onNote: (n: string) => void; onPlaced: () => void }) {
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [kind, setKind] = useState<OrderKind>('now');
  // Dollars when buying now, shares for everything else.
  const [amount, setAmount] = useState('');
  const [at, setAt] = useState('');
  const [words, setWords] = useState('');
  const [review, setReview] = useState<{ id: string; order: Ready } | null>(null);
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
  const { cash, shares: have } = free(practice, company.symbol, price);
  const inDollars = side === 'buy' && kind === 'now' && parts;
  const whole = kind !== 'now' || (side === 'buy' && !parts);
  const waitsFor = kind === 'now' ? null : Number(at.replace(/[$,]/g, '')) || null;
  const each = waitsFor ?? price;
  const top = side === 'sell' ? (whole ? Math.floor(have) : have) : inDollars ? Math.floor(cash) : each ? Math.floor(cash / each) : 0;
  const typed = Number(amount.replace(/[$,]/g, '')) || 0;
  const step = inDollars ? (top > 20_000 ? 100 : top > 2000 ? 10 : 1) : whole ? 1 : have / 100;
  const n = Math.min(typed, top), buys = inDollars ? (each ? n / each : 0) : n, comes = inDollars ? n : each ? n * each : 0;
  const holds = practice.holds.find((h) => h.symbol === company.symbol), all = practice.worth ?? 0;
  const share = (more: number) => (all > 0 ? percent(Math.max(0, (holds?.worth ?? 0) + more) / all, { places: 0 }) : '0%');
  const wrong = practice.blocked ? 'Alpaca has paused this practice account.'
    : typed > top ? (side === 'buy' ? `That is more than the ${dollars(Math.round(cash * 100))} of practice cash.` : `You have ${sharesWords(have)} to sell.`)
    : inDollars && typed > 0 && typed < 1 ? 'The least is $1.'
    : whole && !Number.isInteger(typed) ? `${kind === 'now' ? 'This one is sold' : 'An order that waits is'} in whole shares.` : null;
  const ok = !wrong && n > 0 && price !== null && (kind === 'now' || waitsFor !== null);
  const pick = (k: OrderKind, s = side) => {
    setKind(k); setProblem(null);
    if (k !== 'now' && price) { const p = price * (k === 'limit' ? (s === 'buy' ? 0.95 : 1.05) : s === 'buy' ? 1.05 : 0.95); setAt(p.toFixed(2)); }
    if ((k === 'now') !== (kind === 'now') || s !== side) setAmount('');
  };
  const turn = (s: 'buy' | 'sell') => { setSide(s); pick(kind, s); };
  const look = (order: Ready) => { setProblem(null); setReview({ id: crypto.randomUUID(), order }); };
  const say = () => {
    const said = orderFromWords(words);
    if (!said) { if (words.trim()) { onAsk?.(words); setWords(''); } return; }
    const priceIn = said.price ?? price;
    let much = said.part !== undefined ? have * said.part : said.shares ?? said.dollars ?? 0;
    const nowDollars = said.side === 'buy' && said.kind === 'now' && parts;
    if (said.dollars !== undefined && !nowDollars && priceIn) much = said.dollars / priceIn;
    if (said.shares !== undefined && nowDollars && priceIn) much = Math.round(said.shares * priceIn * 100) / 100;
    if (said.kind !== 'now' || (said.side === 'buy' && !parts)) much = Math.floor(much + 1e-9);
    setSide(said.side); setKind(said.kind); setAt(said.price ? String(said.price) : ''); setAmount(much ? String(much) : ''); setWords(''); setProblem(null);
  };
  const place = async () => {
    if (!review || busy) return;
    setBusy(true); setProblem(null);
    const r = await Promise.resolve(window.mobius.money?.practiceOrder?.({ id: review.id, symbol: company.symbol, ...review.order })).catch(() => undefined);
    setBusy(false); onPlaced();
    if (!r || 'message' in r) { setProblem(r && 'message' in r ? r.message : 'The order did not go in. Look at what waits before trying again.'); return; }
    setReview(null); setAmount('');
    onNote(practice.open ? (review.order.kind === 'now' ? 'The practice order is in.' : 'The practice order waits for its price.') : 'The practice order waits for the market to open.');
  };
  const o = review?.order;
  const about = o ? (o.dollars !== undefined ? o.dollars / (price ?? 1) : o.shares!) : 0, sum = o ? o.dollars ?? o.shares! * (o.price ?? price ?? 0) : 0;
  const label = side === 'sell' || !inDollars ? 'Shares' : 'Amount';
  return (
    <aside className="invest-card" aria-label="Practice order">
      <header><h3>{company.name}</h3><span className="invest-practice">Practice</span></header>
      <Segmented<'buy' | 'sell'> wide label="Buy or sell" value={side} onChange={turn} choices={[{ value: 'buy', label: 'Buy' }, { value: 'sell', label: 'Sell', disabled: have <= 0 }]} />
      <div className="invest-kinds" role="group" aria-label="When">{(['now', 'limit', 'stop'] as const).map((k) => (
        <button key={k} type="button" aria-pressed={kind === k} onClick={() => pick(k)}><svg viewBox="0 0 32 26" aria-hidden="true"><path d={KIND_PATH[k]} /></svg><span>{KIND[side][k]}</span></button>
      ))}</div>
      {kind !== 'now' && <label className="invest-field"><span>{kind === 'limit' ? (side === 'buy' ? 'Buy at this or less' : 'Sell at this or more') : side === 'buy' ? 'Buy once it rises to' : 'Sell once it falls to'}</span><input inputMode="decimal" value={at} onChange={(e) => setAt(e.target.value)} /></label>}
      <div className="invest-amount">
        <label className="invest-field"><span>{label}</span><input inputMode="decimal" value={inDollars && amount ? `$${amount}` : amount} placeholder={inDollars ? '$0' : '0'} onChange={(e) => setAmount(e.target.value.replace(/\$/g, ''))} /></label>
        <Slider label={label} hideLabel hideValue min={0} max={Math.max(step || 1, top)} step={step || 1} value={Math.min(n, top)} disabled={top <= 0} format={(v) => (inDollars ? dollars(v * 100, true) : sharesWords(v))} onChange={(v) => setAmount(v > 0 ? (inDollars || whole ? String(Math.round(v)) : v >= top - step / 2 ? String(have) : String(Math.round(v * 1e4) / 1e4)) : '')} />
      </div>
      <dl className="invest-facts">
        <div><dt>{inDollars ? 'About' : side === 'buy' ? 'Costs about' : 'Brings about'}</dt><dd>{inDollars ? sharesWords(Math.round(buys * 1e4) / 1e4) : dollars(Math.round(comes * 100))}</dd></div>
        <div><dt>{side === 'buy' ? 'Cash left' : 'Shares left'}</dt><dd>{side === 'buy' ? dollars(Math.round((cash - comes) * 100)) : sharesText(Math.max(0, have - n))}</dd></div>
        <div><dt>Its share of the account</dt><dd>{share(0)}{n > 0 && share(0) !== share(side === 'buy' ? comes : -comes) ? ` to ${share(side === 'buy' ? comes : -comes)}` : ''}</dd></div>
      </dl>
      {wrong && <p className="field-error" role="alert">{wrong}</p>}
      <Button kind="primary" disabled={!ok} onClick={() => look({ side, kind, ...(inDollars ? { dollars: n } : { shares: n }), ...(waitsFor === null ? {} : { price: waitsFor }) })}>Review the order</Button>
      <form className="invest-say" onSubmit={(e) => { e.preventDefault(); say(); }}><input aria-label="Ask about this, or say an order" placeholder={onAsk ? 'Ask about this, or say an order' : 'Say an order: buy $500'} value={words} onChange={(e) => setWords(e.target.value)} /><button type="submit" aria-label="Go" disabled={!words.trim()}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4.500M5.500 9 10 4.500 14.500 9" /></svg></button></form>
      {o && (
        <Dialog open onOpenChange={(open) => { if (!open && !busy) setReview(null); }} title={`${orderWords({ side: o.side, kind: o.kind, shares: o.shares ?? null, dollars: o.dollars ?? null, price: o.price ?? null })} of ${company.name}?`}
          description={`With practice money. ${practice.open === false ? `The market is closed${practice.opens ? `: it goes in when it opens, ${whenText(practice.opens)}` : ''}.` : o.kind === 'now' ? 'It goes in at once, at the price of the moment.' : `It waits until the market closes${practice.closes ? `, ${whenText(practice.closes)}` : ' today'}, and then ends.`}`}
          actions={<><Button disabled={busy} onClick={() => setReview(null)}>Cancel</Button><Button kind="primary" disabled={busy} onClick={() => void place()}>{busy ? 'Placing…' : 'Place practice order'}</Button></>}>
          <dl className="invest-facts">
            <div><dt>Price now</dt><dd>{dollars(Math.round((price ?? 0) * 100))}</dd></div>
            <div><dt>About</dt><dd>{sharesWords(Math.round(about * 1e4) / 1e4)}</dd></div>
            <div><dt>{o.side === 'buy' ? 'You pay about' : 'You get about'}</dt><dd>{dollars(Math.round(sum * 100))}</dd></div>
          </dl>
          {o.price !== undefined && price !== null && ((o.kind === 'limit') === (o.side === 'buy') ? o.price >= price : o.price <= price) && <p className="money-none">The price is already past that, so it goes in at once.</p>}
          {problem && <p className="field-error" role="alert">{problem}</p>}
        </Dialog>
      )}
    </aside>
  );
}

function TradesCard({ company, trades, today, onAdd, onEdit, onPractice }: { company: Watched; trades: readonly Trade[]; today: string; onAdd: () => void; onEdit: (id: string) => void; onPractice?: (() => void) | undefined }) {
  const mine = [...trades].reverse();
  return (
    <aside className="invest-card" aria-label="What you bought and sold">
      <header><h3>{company.name}</h3></header>
      {mine.length === 0 ? <p className="money-none">You have none of it written down.</p> : <ul className="invest-trades">{mine.map((t) => (
        <li key={t.id}><button type="button" title="Change or remove it" onClick={() => onEdit(t.id)}><span>{t.sold ? 'Sold' : 'Bought'} {sharesWords(t.shares)}<small>{new Date(`${t.on}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(t.on.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }), timeZone: 'UTC' })}, {dollars(Math.round(t.amount / t.shares))} a share</small></span><b>{dollars(t.amount)}</b></button></li>
      ))}</ul>}
      <Button onClick={onAdd}>Bought or sold some…</Button>
      {onPractice && <Button kind="quiet" onClick={onPractice}>Try an order with practice money</Button>}
    </aside>
  );
}

export function MoneyCompany({ company, account, practice, quote, connected, range, today, watching, onRange, onWatch, onAsk, onAdd, onEdit, onPractice, onNote, onPlaced }: {
  company: Watched; account: Account; practice: MoneyPractice | null; quote: Quote | null; connected: boolean; range: Range; today: string; watching: boolean;
  onRange: (r: Range) => void; onWatch: () => void; onAsk?: ((words: string) => void) | undefined; onAdd: () => void; onEdit: (id: string) => void; onPractice: () => void; onNote: (n: string) => void; onPlaced: () => void;
}) {
  const bars = useBars(connected, [company.symbol], range, today);
  const [parts, setParts] = useState(true);
  useEffect(() => {
    let live = true;
    if (connected && account.practice) void window.mobius.money?.findCompanies?.(company.symbol).then((l) => { const c = Array.isArray(l) ? l.find((x) => x.symbol === company.symbol) : undefined; if (live && c) setParts(c.parts); }, () => undefined);
    return () => { live = false; };
  }, [company.symbol, connected, account.practice]);
  const hold = account.holds.find((h) => h.symbol === company.symbol), price = quote?.price ?? hold?.price ?? null;
  const trades = useMemo(() => account.trades.filter((t) => t.symbol === company.symbol), [account.trades, company.symbol]);
  const points = useMemo(() => {
    const l = bars.value?.[company.symbol]?.map((b) => ({ t: Date.parse(b[0]), v: b[1], volume: b[2] })) ?? [];
    const at = Date.parse(quote?.at ?? '');
    return quote && l.length && at > l.at(-1)!.t ? [...l, { t: at, v: quote.price, volume: 0 }] : l;
  }, [bars.value, company.symbol, quote]);
  const marks = trades.map((t): Mark => ({ t: Date.parse(`${t.on}T23:59:00Z`), label: `${t.sold ? 'Sold' : 'Bought'} ${sharesWords(Math.round(t.shares * 1e4) / 1e4)}` }));
  const average = hold && hold.shares > 0 ? hold.paid / hold.shares / 100 : null;
  const more = hold ? hold.worth - hold.paid : 0;
  const waiting = account.waiting.filter((o) => o.symbol === company.symbol), done = account.practice ? practice?.orders.filter((o) => o.symbol === company.symbol && o.filled === 0).slice(0, 2) ?? [] : [];
  const back = async (id: string) => { const r = await window.mobius.money?.cancelPractice?.(id); onNote(r && 'message' in r ? r.message : 'The order was taken back.'); onPlaced(); };
  const price$ = (v: number) => dollars(Math.round(v * 100));
  return (
    <div className="invest-company">
      <section className="invest-main" aria-label={company.name}>
        <div className="invest-name"><h2>{company.name}</h2>
          <button type="button" className="invest-star" aria-pressed={watching} aria-label={watching ? `Stop watching ${company.name}` : `Watch ${company.name}`} title={watching ? 'Stop watching' : 'Watch'} onClick={onWatch}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m10 3 2.1 4.500 4.900.6-3.600 3.400.9 4.900L10 14l-4.300 2.400.9-4.900L3 8.100l4.900-.6z" /></svg></button>
        </div>
        <strong className="invest-price">{price === null ? (connected ? '–' : 'No price') : price$(price)}</strong>
        <p>{quote?.before ? <><Change part={quote.price / quote.before - 1} /> {changeDay(quote)}</> : null}{hold ? <>{quote?.before ? ' · ' : ''}You hold {sharesWords(hold.shares)}, {dollars(hold.worth, true)}{hold.price !== null && Math.abs(more) >= 100 ? `, ${dollars(Math.abs(more), true)} ${more > 0 ? 'more' : 'less'} than you paid` : ''}</> : null}</p>
        {points.length > 1 ? <InvestLine full live={!!quote} name={company.name} points={points} range={range} format={price$} marks={marks} across={average ? { v: average, label: `You paid ${price$(average)} on average` } : null} />
          : <p className="invest-empty">{!connected ? 'Connect a practice account to see its prices.' : bars.problem ?? (bars.value ? `Alpaca has no prices for ${company.symbol} in this time.` : '')}</p>}
        <div className="invest-ranges"><Segmented<Range> label="How far back" value={range} onChange={onRange} choices={RANGES.map((r) => ({ value: r, label: r }))} /></div>
      </section>
      <div className="invest-beside">
        {account.practice && practice ? <OrderCard key={company.symbol} company={company} price={price} parts={parts} practice={practice} onAsk={onAsk} onNote={onNote} onPlaced={onPlaced} />
          : <TradesCard company={company} trades={trades} today={today} onAdd={onAdd} onEdit={onEdit} onPractice={connected ? onPractice : undefined} />}
        {(waiting.length > 0 || done.length > 0) && <section className="invest-card" aria-label="Orders"><header><h3>{waiting.length ? 'Waiting' : 'Lately'}</h3></header><Waiting orders={waiting} onBack={(id) => void back(id)} />
          {done.map((o) => <p key={o.id} className="money-none">{orderWords(o)}: {(STATUS[o.status] ?? cap(o.status.replace(/_/g, ' '))).toLowerCase()}.</p>)}</section>}
      </div>
    </div>
  );
}

/** Orders that wait, each with a way to take it back. */
export function Waiting({ orders, names, onBack }: { orders: readonly MoneyOrder[]; names?: ReadonlyMap<string, string>; onBack: (id: string) => void }) {
  return <ul className="invest-waiting">{orders.map((o) => <li key={o.id}><span>{orderWords(o)}{names && <small>{names.get(o.symbol) ?? o.symbol}</small>}{o.filled > 0 && <small>{sharesWords(o.filled)} done so far</small>}</span><Button kind="quiet" onClick={() => onBack(o.id)}>Take back</Button></li>)}</ul>;
}
