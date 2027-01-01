/**
 * Investing (drawn in design/looks/132-money-investing): what the person holds, as one number and its line, each company
 * in a row; beside it what is worth knowing, what they watch and how it is spread. It says facts and never what to buy.
 * Their own shares and the practice account are never added together: a switch shows one or the other.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { Button, CHART_ORDER, Segmented, useStepBack } from '../../ui';
import { grownLarge, percent, RANGES, sharesWords, spread, type Range } from './invest';
import { InvestLine, Spark } from './InvestChart';
import { ConnectDialog, dollars, FindDialog, Tile, TradeDialog, TradesFileDialog } from './InvestDialogs';
import { Change, changeDay, MoneyCompany, Waiting } from './MoneyCompany';
import { ExpectCard, FollowDialog, MoneyQuestion, useExpected } from './MoneyQuestions';
import { MoneyRule, RulesCard } from './MoneyRules';
import { newId, type Book, type Followed, type Trade, type Watched } from './money-format';
import { BetsCard } from './MoneyBets';
import { settle, type Bet } from './bets';
import { starts, type Plan } from './plan';
import { useRuns } from './useRules';
import { heldNow, useBars, useBroker, usePractice, usePracticeAccount, useQuotes, useYours } from './useInvesting';
import './money-investing.css';

const NONE: never[] = [];
const AGO: Record<Range, string> = { '1D': 'at the start of the day', '1W': 'a week ago', '1M': 'a month ago', '6M': 'six months ago', '1Y': 'a year ago', All: '' };
/** What the bar asks Investing to open; a new `n` each time it is pressed. */
export interface InvestAsk { what: 'find' | 'add' | 'follow' | 'rule'; n: number }

export function MoneyInvesting({ book, path, today, ask, file, onFile, onPickFile, expects, onBook, onAsk, onNote }: {
  book: Book; /** The book's file. */ path: string; today: string; ask: InvestAsk | null;
  /** A broker's file waiting to be brought in. */
  file: { name: string; text: string } | null; onFile: (f: null) => void; onPickFile: () => void;
  /** Whether this version shows what people expect. */
  expects: boolean;
  onBook: (b: Book) => void; onAsk?: ((words: string, about: string) => void) | undefined; onNote: (n: string) => void;
}) {
  const { broker, set: setBroker } = useBroker();
  const connected = broker?.connected === true;
  const trades = book.trades ?? NONE, watching = book.watching ?? NONE;
  const [chosen, setChosen] = useState<'yours' | 'practice' | null>(null);
  const practising = connected && (chosen ?? (trades.length ? 'yours' : 'practice')) === 'practice';
  const [range, setRange] = useState<Range>('1Y');
  const [company, setCompany] = useState<Watched | null>(null);
  const [open, setOpen] = useState<{ kind: 'find' | 'watch' | 'connect' | 'follow' } | { kind: 'trade'; id?: string; of?: Watched } | null>(null);
  const asked = useRef<() => void>(undefined);
  useEffect(() => { if (ask?.what === 'rule') asked.current?.(); else if (ask) setOpen(ask.what === 'add' ? { kind: 'trade' } : { kind: ask.what }); }, [ask]);
  const [question, setQuestion] = useState<Followed | null>(null);
  const plans = book.plans ?? NONE, { runs, again: runsAgain } = useRuns(path);
  const [ruleId, setRule] = useState<string | null>(null);
  const rule = plans.find((p) => p.id === ruleId) ?? null, run = runs.find((r) => r.id === ruleId);
  const ruled = !!ruleId && (!!rule || !!run);
  // A company looked at from a rule goes back to the rule.
  useStepBack('money', company && ruled ? { label: rule?.name ?? run!.name, run: () => setCompany(null) } : ruled ? { label: 'Investing', run: () => setRule(null) } : company || question ? { label: 'Investing', run: () => { setCompany(null); setQuestion(null); } } : null);
  const following = expects ? book.following ?? NONE : NONE, bets = expects ? book.bets ?? NONE : NONE;
  const expected = useExpected([...following, ...bets.filter((b) => b.paid === undefined)]);
  const putBets = (l: readonly Bet[]) => { const { bets: _was, ...plain } = book; onBook(l.length ? { ...plain, bets: [...l] } : plain); };
  const settled = settle(bets, expected.chances, today), put = useRef(putBets);
  put.current = putBets;
  useEffect(() => { if (settled !== bets) put.current(settled); }, [settled, bets]);

  const said = usePractice(connected);
  const mine = useMemo(() => heldNow(trades), [trades]);
  const theirs = said.value?.holds.map((h) => h.symbol) ?? NONE;
  const listed = [...(practising ? theirs : mine), ...watching.map((w) => w.symbol)];
  const quotes = useQuotes(connected, [...trades.map((t) => t.symbol), ...listed, ...(company ? [company.symbol] : [])]);
  const prices = quotes.value ?? {};
  const month = useBars(connected, listed, '1M', today);
  const yours = useYours(connected, trades, range, today, prices), practice = usePracticeAccount(connected, range, said);
  const account = practising && practice ? practice : yours;
  const known = useMemo(() => { const m = new Map<string, Watched>(); for (const c of [...watching, ...trades, ...(practice?.holds ?? [])]) if (!m.has(c.symbol) || c.name !== c.symbol) m.set(c.symbol, { symbol: c.symbol, name: c.name }); return [...m.values()]; }, [watching, trades, practice?.holds]);

  const save = (t: Trade | null) => {
    const old = open?.kind === 'trade' ? open.id : undefined, rest = trades.filter((x) => x.id !== (t?.id ?? old));
    const { trades: _was, ...plain } = book, next = t ? [...rest, t].sort((a, b) => a.on.localeCompare(b.on)) : rest;
    onBook(next.length ? { ...plain, trades: next } : plain);
    setOpen(null);
    if (t) setChosen('yours');
  };
  const watch = (c: Watched) => { const { watching: _was, ...plain } = book, on = watching.some((w) => w.symbol === c.symbol), next = on ? watching.filter((w) => w.symbol !== c.symbol) : [...watching, c]; onBook(next.length ? { ...plain, watching: next } : plain); };
  const follow = (q: Followed) => { const { following: was = [], ...plain } = book, next = was.some((f) => f.slug === q.slug) ? was.filter((f) => f.slug !== q.slug) : [...was, q]; onBook(next.length ? { ...plain, following: next } : plain); };
  const planned = (l: readonly Plan[]) => { const { plans: _was, ...plain } = book; onBook(l.length ? { ...plain, plans: [...l] } : plain); };
  const newRule = (make: (id: string) => Plan) => { const p = make(newId('p')); planned([...plans, p]); setCompany(null); setQuestion(null); setRule(p.id); };
  asked.current = () => newRule(starts(watching)[0]!.make);
  const dropRule = async (id: string) => { const r = await window.mobius.money?.removeRule?.(path, id); runsAgain(); if (r && 'message' in r) { onNote(r.message); return; } planned(plans.filter((p) => p.id !== id)); setRule(null); onNote('The rule was removed.'); };
  const stopAll = async () => { const r = await window.mobius.money?.stopRules?.(); runsAgain(); onNote(!r ? 'The rules could not be stopped.' : 'message' in r ? r.message : r.problem ? `Stopped, but an order could not be taken back: ${r.problem}` : 'Every rule is stopped.'); };
  // What a rule bought or sold is in the practice account too.
  const did = runs.map((x) => x.record.length + x.holds.length).join(), seen = useRef(did);
  useEffect(() => { if (seen.current === did) return; seen.current = did; said.again(); }, [did, said]);
  // An order is done a moment after it goes in, so it is looked for a few times.
  const placed = () => { for (const ms of [0, 1500, 4000, 9000]) setTimeout(said.again, ms); };
  const back = async (id?: string) => { const r = await window.mobius.money?.cancelPractice?.(id); onNote(r && 'message' in r ? r.message : id ? 'The order was taken back.' : 'All waiting orders were taken back.'); placed(); };
  const about = (c?: Watched) => [
    practising ? 'This is about a practice account with pretend money.' : 'This is about the shares the person wrote down in this book.',
    `It holds: ${account.holds.map((h) => `${h.name} (${h.symbol}) ${sharesWords(h.shares)}, paid ${dollars(h.paid)}, worth ${dollars(h.worth)}`).join('; ') || 'nothing yet'}.`,
    ...(c ? [`The question is about ${c.name} (${c.symbol})${prices[c.symbol] ? `, now ${dollars(Math.round(prices[c.symbol]!.price * 100))}` : ''}.`] : []),
    'Give facts and explain; do not say what to buy or sell. You cannot place orders: the person does that in Finance.',
  ].join('\n');

  const dialogs = <>
    {(open?.kind === 'find' || open?.kind === 'watch') && <FindDialog connected={connected} known={known} title={open.kind === 'find' ? 'Find a company' : 'What would you like to watch?'} onClose={() => setOpen(null)} onPick={(c) => { if (open.kind === 'find') { setQuestion(null); setCompany(c); } else if (!watching.some((w) => w.symbol === c.symbol)) watch(c); setOpen(null); }} />}
    {open?.kind === 'connect' && <ConnectDialog onClose={() => setOpen(null)} onDone={(b) => { setBroker(b); setOpen(null); }} />}
    {open?.kind === 'trade' && (() => { const t = open.id ? trades.find((x) => x.id === open.id) : undefined; return <TradeDialog key={open.id ?? 'new'} {...(t ? { trade: t } : {})} {...(open.of ? { company: open.of } : {})} trades={trades} connected={connected} known={known} today={today} onClose={() => setOpen(null)} onSave={save} />; })()}
    {open?.kind === 'follow' && <FollowDialog onClose={() => setOpen(null)} onPick={(q) => { if (!following.some((f) => f.slug === q.slug)) follow(q); setCompany(null); setQuestion(q); setOpen(null); }} />}
    {file && <TradesFileDialog file={file} trades={trades} onClose={() => onFile(null)} onBringIn={(l) => { onBook({ ...book, trades: [...trades, ...l].sort((a, b) => a.on.localeCompare(b.on)) }); onFile(null); setChosen('yours'); onNote(`Brought in ${l.length} ${l.length === 1 ? 'purchase or sale' : 'purchases and sales'}.`); }} />}
  </>;

  if (broker === null) return dialogs;
  if (question) {
    return <>{dialogs}<MoneyQuestion key={question.slug} question={question} range={range} today={today} following={following.some((f) => f.slug === question.slug)} most={account.holds[0] ?? null} connected={connected}
      bets={bets} onUnbet={(id) => putBets(bets.filter((b) => b.id !== id))} onBet={(b) => { putBets([...bets, { id: newId('b'), on: today, slug: question.slug, event: question.event, name: question.name, ...b }]); onNote('The practice bet is in, with pretend money.'); }}
      onRange={setRange} onFollow={() => follow(question)} onTurn={setQuestion} onAsk={onAsk && ((w, facts) => onAsk(w, `${about()}\n${facts}`))} /></>;
  }
  if (company) {
    return <>{dialogs}<MoneyCompany key={company.symbol} company={company} account={account} practice={said.value} quote={prices[company.symbol] ?? null} connected={connected} range={range} today={today} watching={watching.some((w) => w.symbol === company.symbol)}
      onRange={setRange} onWatch={() => watch(company)} onAsk={onAsk && ((w) => onAsk(w, about(company)))} onAdd={() => setOpen({ kind: 'trade', of: company })} onEdit={(id) => setOpen({ kind: 'trade', id })} onPractice={() => setChosen('practice')} onNote={onNote} onPlaced={placed} /></>;
  }

  if (ruled) {
    return <>{dialogs}<MoneyRule key={ruleId} plan={rule} run={run} book={path} watching={watching} known={known} connected={connected} others={runs.some((r) => !r.stopped && r.id !== ruleId)}
      onChange={(p) => planned(plans.map((x) => (x.id === p.id ? p : x)))} onRemove={() => void dropRule(ruleId)} onAsk={onAsk && ((w, facts) => onAsk(w, facts))} onOpen={setCompany} onConnect={() => setOpen({ kind: 'connect' })} onNote={onNote} onRuns={() => { runsAgain(); said.again(); }} /></>;
  }

  const { holds, cash, worth, paid, line } = account, held = holds.reduce((n, h) => n + h.worth, 0);
  const empty = !practising && holds.length === 0, more = held - paid;
  const large = grownLarge(holds), parts = spread(holds, cash ?? 0);
  const problem = account.problem ?? quotes.problem, priced = holds.some((h) => h.price !== null);
  const someday = holds.map((h) => prices[h.symbol]).find(Boolean), start = line?.[0];
  return (
    <div className="money-now invest" data-app="money">
      <section className="money-now-main" aria-label={practising ? 'Practice account' : 'What you hold'}>
        <div className="money-now-title"><h2>{practising ? 'Practice account' : 'What you hold'}</h2>
          {connected && <Segmented<'yours' | 'practice'> label="Whose" value={practising ? 'practice' : 'yours'} onChange={setChosen} choices={[{ value: 'yours', label: 'Yours' }, { value: 'practice', label: 'Practice' }]} />}
        </div>
        {empty ? (
          <div className="invest-start">
            <p>{trades.length ? 'Everything written down here has been sold.' : 'Write down the shares and funds you own, wherever you bought them, or bring in your broker’s list of what you bought and sold.'}</p>
            <div><Button kind="primary" onClick={() => setOpen({ kind: 'trade' })}>Add what you own…</Button><Button onClick={onPickFile}>Bring in a broker’s file…</Button></div>
          </div>
        ) : practising && !said.value ? <p role={said.problem ? 'alert' : undefined}>{said.problem ?? 'Reading the practice account…'}</p> : <>
          <strong className="money-now-sum">{dollars(worth, true)}</strong>
          <p>{account.today !== null && (Math.abs(account.today) < 50 ? <>No change {practising || !someday ? 'today' : changeDay(someday)}</> : <><span className="invest-change" data-down={account.today < 0 || undefined}>{money$(account.today)}</span> {practising || !someday ? 'today' : changeDay(someday)}</>)}{account.today !== null && priced && holds.length > 0 && ' · '}{priced && holds.length > 0 && (Math.abs(more) < 100 ? 'worth what you paid' : `${dollars(Math.abs(more), true)} ${more > 0 ? 'more' : 'less'} than you paid`)}{!connected && 'At what you paid. Connect prices to see what it is worth.'}</p>
          {line && line.length > 1 && <InvestLine live name={practising ? 'The practice account' : 'What you hold'} points={line} range={range} format={(v) => dollars(v, true)} />}
          {connected && <div className="invest-under"><Segmented<Range> label="How far back" value={range} onChange={setRange} choices={RANGES.map((r) => ({ value: r, label: r }))} />{start && <span>{dollars(start.v, true)} {begun(start.t, range, Date.now()) ? 'when you started' : AGO[range]}</span>}</div>}
          <ul className="invest-rows" aria-label="Companies">
            {holds.map((h) => (
              <li key={h.symbol}><button type="button" className="invest-row" onClick={() => setCompany({ symbol: h.symbol, name: h.name })}>
                <Tile symbol={h.symbol} /><span className="money-row-name">{h.name}<small>{sharesWords(h.shares)}</small></span>
                <Spark values={month.value?.[h.symbol]?.map((b) => b[1]) ?? NONE} />
                {h.price !== null ? <Change part={h.before ? h.price / h.before - 1 : null} /> : <small className="money-faint">{connected ? 'No price' : ''}</small>}
                <span className="money-row-sum">{dollars(h.worth)}</span>
              </button></li>
            ))}
            {cash !== null && <li className="invest-row" data-cash><span className="invest-tile" aria-hidden="true">$</span><span className="money-row-name">Cash<small>Pretend money, ready to invest</small></span><span className="money-row-sum">{dollars(cash)}</span></li>}
          </ul>
          {practising && holds.length === 0 && <p className="invest-first">Nothing bought yet. <Button onClick={() => setOpen({ kind: 'find' })}>Find a company…</Button></p>}
        </>}
      </section>

      <div className="invest-side">
        {!connected && <section className="invest-card" aria-label="Prices and practice money"><header><h3>Prices and practice money</h3></header>
          <p>See what your shares are worth, and try buying and selling with pretend money first. Free, with a practice account from Alpaca.</p><Button {...(empty ? {} : { kind: 'primary' as const })} onClick={() => setOpen({ kind: 'connect' })}>Connect…</Button></section>}
        {large && priced && <section className="invest-card" data-know aria-label="Worth knowing"><header><h3><MobiusMark size={18} /> Worth knowing</h3></header>
          <p>{large.name} is now {percent(large.now, { places: 0 })} of your shares. It was {percent(large.paid, { places: 0 })} of the money you put in.</p></section>}
        {account.waiting.length > 0 && <section className="invest-card" aria-label="Waiting orders"><header><h3>Waiting</h3>{account.waiting.length > 1 && <Button kind="quiet" onClick={() => void back()}>Take all back</Button>}</header><Waiting orders={account.waiting} names={new Map(known.map((k) => [k.symbol, k.name]))} onBack={(id) => void back(id)} /></section>}
        <section className="invest-card" aria-label="Watching"><header><h3>Watching</h3><button type="button" className="invest-star" aria-label="Watch a company" title="Watch a company" onClick={() => setOpen({ kind: 'watch' })}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg></button></header>
          {watching.length === 0 ? <p>Companies and funds to keep an eye on.</p> : <ul>{watching.map((w) => { const q = prices[w.symbol]; return (
            <li key={w.symbol}><button type="button" className="invest-row" data-small onClick={() => setCompany(w)}><Tile symbol={w.symbol} /><span className="money-row-name">{w.name}<small>{w.symbol}</small></span><Spark values={month.value?.[w.symbol]?.map((b) => b[1]) ?? NONE} />
              <span className="money-row-sum">{q ? dollars(Math.round(q.price * 100)) : <small>{connected ? 'No price' : ''}</small>}{q?.before ? <small><Change part={q.price / q.before - 1} /></small> : null}</span></button></li>); })}</ul>}
        </section>
        {(practising || plans.length > 0 || runs.some((r) => !r.stopped)) && <RulesCard plans={plans} runs={runs} watching={watching} onOpen={setRule} onNew={newRule} onStopAll={() => void stopAll()} />}
        {bets.length > 0 && <BetsCard bets={bets} onOpen={setQuestion} />}
        {following.length > 0 && <ExpectCard following={following} expected={expected} onOpen={setQuestion} onAdd={() => setOpen({ kind: 'follow' })} />}
        {parts.length > 1 && <section className="invest-card" aria-label="How it is spread"><header><h3>How it is spread</h3></header>
          <div className="invest-spread" aria-hidden="true">{parts.map((p, i) => <span key={p.name} style={{ flexGrow: p.part, background: p.cash ? 'var(--chart-stone)' : `var(--chart-${CHART_ORDER[i]})` }} />)}</div>
          <ul className="invest-key">{parts.map((p, i) => <li key={p.name}><i style={{ background: p.cash ? 'var(--chart-stone)' : `var(--chart-${CHART_ORDER[i]})` }} /><span>{p.name}</span><b>{percent(p.part, { places: 0 })}</b></li>)}</ul></section>}
        {connected && <p className="invest-foot">{problem ? <span role="alert">{problem}</span> : <>{practising ? 'Pretend money. ' : ''}Prices in US dollars from one exchange, IEX, so they can differ a little from your broker’s.</>} <button type="button" className="invest-link" onClick={() => { void window.mobius.money?.disconnectBroker?.().then((b) => { if ('connected' in b) { setBroker(b); setChosen(null); } }); }}>Disconnect Alpaca</button></p>}
      </div>
      {dialogs}
    </div>
  );
}
const DAYS: Record<Range, number> = { '1D': 0, '1W': 7, '1M': 31, '6M': 183, '1Y': 366, All: 0 };
/** Whether a line begins well inside its stretch of time, because there was nothing before. */
const begun = (first: number, range: Range, now: number) => range === 'All' || (range !== '1D' && first > now - (DAYS[range] - 5) * 86_400_000);
const money$ = (c: number) => `${c < 0 ? '−' : '+'}${dollars(Math.abs(c), true)}`;
