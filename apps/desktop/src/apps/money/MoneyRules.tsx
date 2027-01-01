/**
 * Rules (drawn in design/looks/134-finance-rules-and-testing): a rule in plain words whose parts can be pressed, with what
 * fits it now; the same rule tested on past years beside simply holding a fund; and at work with practice money, with
 * why it did each thing, its limit, and one button that stops every rule. A rule never touches real money.
 */
import { useId, useState, type ReactNode } from 'react';
import type { MoneyRuleWhen, MoneyRun, MoneyTested } from '@mobius/shared';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { Button, FootField, Menu, Popover, Progress, Segmented, Select } from '../../ui';
import { percent } from './invest';
import { CompanyField, dollars, Tile } from './InvestDialogs';
import { Change } from './MoneyCompany';
import type { Watched } from './money-format';
import { because, missing, ruleOf, said, sameRule, sentence, starts, STRETCHES, stretch, toKnow, verdict, type Part, type Plan } from './plan';
import { RuleChart } from './RuleChart';
import { useMatches, useTest, type Worked } from './useRules';

const usd = (n: number, whole = true) => dollars(Math.round(n * 100), whole);
const signed = (n: number) => Math.abs(n) < 0.005 ? '$0' : `${n < 0 ? '−' : '+'}${usd(Math.abs(n), Math.abs(n) >= 100)}`;
const longDay = (iso: string) => new Date(iso.length > 10 ? iso : `${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(iso.length > 10 ? {} : { timeZone: 'UTC' }) });
const PLUS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>;

/** How a rule stands: "Practice orders", "Tells you", "Stopped", or nothing yet. */
const stands = (run: MoneyRun | undefined) => (!run ? 'Not started' : run.stopped ? 'Stopped' : run.does === 'practice' ? 'Practice orders' : 'Tells you');

export function RulesCard({ plans, runs, watching, onOpen, onNew, onStopAll }: { plans: readonly Plan[]; runs: readonly MoneyRun[]; watching: readonly Watched[]; onOpen: (id: string) => void; onNew: (make: (id: string) => Plan) => void; onStopAll: () => void }) {
  const on = runs.filter((r) => !r.stopped), lost = runs.filter((r) => !r.stopped && !plans.some((p) => p.id === r.id));
  return (
    <section className="invest-card" aria-label="Your rules"><header><h3>Your rules</h3>
      <Menu label="New rule" align="end" entries={starts(watching).map((s) => ({ label: s.label, run: () => onNew(s.make) }))} trigger={<button type="button" className="invest-star" aria-label="New rule" title="New rule">{PLUS}</button>} /></header>
      {plans.length + lost.length === 0 ? <p>Say what to buy and when, see how that would have done, then follow it with practice money.</p> : <ul>
        {[...plans, ...lost].map((p) => { const run = runs.find((r) => r.id === p.id); return (
          <li key={p.id}><button type="button" className="invest-row" data-rule onClick={() => onOpen(p.id)}><span className="money-row-name">{p.name}<small>{stands(run)}{run && !run.stopped && run.does === 'tell' && run.found.length > 0 ? `: ${run.found.length} began to fit` : ''}</small></span>
            {run && run.does === 'practice' && <b data-down={run.made < 0 || undefined} data-none={Math.abs(run.made) < 0.005 || undefined}>{signed(run.made)}</b>}</button></li>); })}
      </ul>}
      {on.length > 0 && <Button danger onClick={onStopAll}>{on.length > 1 ? 'Stop all rules' : 'Stop the rule'}</Button>}
    </section>
  );
}

// ---- The sentence, and the small forms its parts open.

function Figure({ label, value, unit, min, max, onChange }: { label: string; value: number; unit: '$' | '%' | 'days'; min: number; max: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const n = Number(text.replace(/[$,%\s]/g, '')), ok = text.trim() !== '' && Number.isFinite(n) && n >= min && n <= max;
  return (
    <label className="invest-field"><span>{label}</span><span className="rule-figure">{unit === '$' && '$'}<input inputMode="decimal" value={text} aria-invalid={!ok || undefined} onChange={(e) => { setText(e.target.value); const v = Number(e.target.value.replace(/[$,%\s]/g, '')); if (e.target.value.trim() && Number.isFinite(v) && v >= min && v <= max) onChange(unit === 'days' ? Math.round(v) : v); }} />{unit !== '$' && (unit === '%' ? '%' : 'days')}</span></label>
  );
}
const KINDS = [
  { value: 'falls', label: 'It falls' }, { value: 'rises', label: 'It rises' }, { value: 'highest', label: 'It is at its highest' }, { value: 'lowest', label: 'It is at its lowest' },
  { value: 'above', label: 'It is above its average' }, { value: 'below', label: 'It is below its average' }, { value: 'sales', label: 'Its sales are growing' }, { value: 'monthly', label: 'The month begins' },
] as const;
type Kind = typeof KINDS[number]['value'];
const kindOf = (w: MoneyRuleWhen): Kind => (w.kind === 'moved' ? (w.by < 0 ? 'falls' : 'rises') : w.kind === 'edge' ? (w.high ? 'highest' : 'lowest') : w.kind === 'average' ? (w.above ? 'above' : 'below') : w.kind);
function asKind(k: Kind, was: MoneyRuleWhen): MoneyRuleWhen {
  const by = was.kind === 'moved' ? Math.abs(was.by) : 8, d = 'days' in was ? was.days : null;
  if (k === 'falls' || k === 'rises') return { kind: 'moved', by: k === 'falls' ? -Math.min(by, 99) : by, days: was.kind === 'moved' ? was.days : 5 };
  if (k === 'highest' || k === 'lowest') return { kind: 'edge', high: k === 'highest', days: was.kind === 'edge' ? d! : 252 };
  if (k === 'above' || k === 'below') return { kind: 'average', above: k === 'above', days: was.kind === 'average' ? d! : 200 };
  return k === 'sales' ? { kind: 'sales', by: was.kind === 'sales' ? was.by : 0 } : { kind: 'monthly' };
}
const SPANS: Record<'moved' | 'edge' | 'average', readonly number[]> = { moved: [1, 5, 21, 63, 252], edge: [21, 63, 126, 252], average: [21, 50, 100, 200] };

function WhenForm({ when, onChange, onRemove }: { when: MoneyRuleWhen; onChange: (w: MoneyRuleWhen) => void; onRemove?: (() => void) | undefined }) {
  const spans = when.kind === 'moved' || when.kind === 'edge' || when.kind === 'average' ? [...new Set([...SPANS[when.kind], when.days])].sort((a, b) => a - b) : null;
  return (
    <div className="rule-form">
      <Select<Kind> label="When" value={kindOf(when)} choices={KINDS} onChange={(k) => onChange(asKind(k, when))} />
      {when.kind === 'moved' && <Figure key={when.by < 0 ? 'f' : 'r'} label="By at least" unit="%" value={Math.abs(when.by)} min={0.1} max={when.by < 0 ? 99 : 1000} onChange={(n) => onChange({ ...when, by: when.by < 0 ? -n : n })} />}
      {when.kind === 'sales' && <Figure label="By more than" unit="%" value={when.by} min={0} max={1000} onChange={(n) => onChange({ kind: 'sales', by: n })} />}
      {spans && <Select label={when.kind === 'moved' ? 'In' : 'Of'} value={String((when as { days: number }).days)} choices={spans.map((d) => ({ value: String(d), label: STRETCHES.some((s) => s.days === d) ? stretch(d) : `${d} trading days` }))} onChange={(d) => onChange({ ...when, days: Number(d) } as MoneyRuleWhen)} />}
      {onRemove && <Button kind="quiet" danger onClick={onRemove}>Take this part out</Button>}
    </div>
  );
}
function OfForm({ plan, watching, known, connected, onChange }: { plan: Plan; watching: readonly Watched[]; known: readonly Watched[]; connected: boolean; onChange: (p: Plan) => void }) {
  const { of } = plan, chosen = of.kind === 'these' ? of.companies : [];
  const pick = (v: string) => onChange({ ...plan, of: v === 'these' ? { kind: 'these', companies: chosen.length ? chosen : [...watching] } : { kind: 'traded', most: Number(v) } });
  return (
    <div className="rule-form">
      <Select label="Companies" value={of.kind === 'these' ? 'these' : String(of.most)} choices={[...[...new Set([100, 500, ...(of.kind === 'traded' ? [of.most] : [])])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: `The ${n} most traded in the US` })), { value: 'these', label: 'Ones I choose' }]} onChange={pick} />
      {of.kind === 'these' && <>
        {chosen.length > 0 && <ul className="rule-companies" aria-label="Chosen companies">{chosen.map((c) => <li key={c.symbol}><span>{c.name}</span><button type="button" className="invest-star" aria-label={`Take out ${c.name}`} title="Take out" onClick={() => onChange({ ...plan, of: { kind: 'these', companies: chosen.filter((x) => x.symbol !== c.symbol) } })}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg></button></li>)}</ul>}
        <CompanyField key={chosen.length} label="Add a company or fund" connected={connected} known={known.filter((k) => !chosen.some((c) => c.symbol === k.symbol))} onPick={(c) => { if (!chosen.some((x) => x.symbol === c.symbol)) onChange({ ...plan, of: { kind: 'these', companies: [...chosen, { symbol: c.symbol, name: c.name }] } }); }} />
      </>}
    </div>
  );
}
function SellForm({ plan, onChange }: { plan: Plan; onChange: (p: Plan) => void }) {
  const { sell } = plan, put = (s: Plan['sell']) => onChange({ ...plan, sell: s });
  const row = (key: 'days' | 'down' | 'up', name: string, first: number, unit: 'days' | '%', max: number) => {
    const { [key]: now, ...rest } = sell;
    return <div className="rule-sell"><label><input type="checkbox" checked={now !== undefined} onChange={(e) => put(e.target.checked ? { ...rest, [key]: first } : rest)} /> <span>{name}</span></label>{now !== undefined && <Figure label="" unit={unit} value={now} min={unit === 'days' ? 1 : 0.5} max={max} onChange={(n) => put({ ...rest, [key]: n })} />}</div>;
  };
  return <div className="rule-form"><strong>Sell</strong>{row('days', 'After', 30, 'days', 3650)}{row('down', 'If it falls', 10, '%', 99)}{row('up', 'If it rises', 20, '%', 1000)}<p className="money-none">With none of these it is never sold.</p></div>;
}

function Sentence({ plan, watching, known, connected, onChange }: { plan: Plan; watching: readonly Watched[]; known: readonly Watched[]; connected: boolean; onChange: (p: Plan) => void }) {
  const setWhen = (i: number, w: MoneyRuleWhen | null) => onChange({ ...plan, when: w ? plan.when.map((x, k) => (k === i ? w : x)) : plan.when.filter((_, k) => k !== i) });
  const form = (part: Part): ReactNode => {
    if (typeof part === 'number') return <WhenForm when={plan.when[part]!} onChange={(w) => setWhen(part, w)} onRemove={plan.when.length > 1 ? () => setWhen(part, null) : undefined} />;
    if (part === 'of') return <OfForm plan={plan} watching={watching} known={known} connected={connected} onChange={onChange} />;
    if (part === 'buy') return <div className="rule-form"><Figure label="Buy each time" unit="$" value={plan.buy / 100} min={1} max={plan.limit / 100} onChange={(n) => onChange({ ...plan, buy: Math.round(n * 100) })} /><p className="money-none">Up to its limit of {dollars(plan.limit, true)}.</p></div>;
    if (part === 'limit') return <div className="rule-form"><Figure label="Have at most" unit="$" value={plan.limit / 100} min={plan.buy / 100} max={1_000_000} onChange={(n) => onChange({ ...plan, limit: Math.round(n * 100) })} /><p className="money-none">It never has more than this in shares at once.</p></div>;
    return <SellForm plan={plan} onChange={onChange} />;
  };
  return (
    <p className="rule-say">{sentence(plan).map((x, i) => ('text' in x ? <span key={i}>{x.text}</span>
      : <Popover key={`${i} ${String(x.part)}`} label={`Change: ${x.words}`} trigger={<button type="button">{x.words}</button>}>{form(x.part)}</Popover>))}
      {plan.when.length < 4 && plan.when.every((w) => w.kind !== 'monthly') && <button type="button" className="rule-and" onClick={() => onChange({ ...plan, when: [...plan.when, plan.when.some((w) => w.kind === 'sales') ? { kind: 'average', above: true, days: 200 } : { kind: 'sales', by: 0 }] })}>and…</button>}
    </p>
  );
}

function Working({ of, name }: { of: Worked<object>; name: string }) {
  if (of.problem) return <p role="alert">{of.problem} <button type="button" className="invest-link" onClick={of.again}>Try again</button></p>;
  return <div className="rule-working" role="status"><Progress label={name} value={of.part ?? 0} /><p>{of.doing || 'Working it out'}…{of.doing.includes('past') || of.doing.includes('quarter') ? ' The first time takes a few minutes; after that it is quick.' : ''}</p></div>;
}

// ---- One rule: what it says, how it would have done, what it does.

type Tab = 'rule' | 'test' | 'work';
export function MoneyRule({ plan, run, book, watching, known, connected, others, onChange, onRemove, onAsk, onOpen, onConnect, onNote, onRuns }: {
  /** Null for one that runs and is no longer in the book. */
  plan: Plan | null; run: MoneyRun | undefined; book: string; watching: readonly Watched[]; known: readonly Watched[]; connected: boolean; /** Whether other rules run too. */ others: boolean;
  onChange: (p: Plan) => void; onRemove: () => void; onAsk?: ((words: string, facts: string) => void) | undefined; onOpen: (c: Watched) => void; onConnect: () => void; onNote: (n: string) => void; onRuns: () => void;
}) {
  const [chosen, setTab] = useState<Tab | null>(null);
  const tab: Tab = !plan ? 'work' : chosen ?? (run && !run.stopped ? 'work' : 'rule');
  const [does, setDoes] = useState<'tell' | 'practice'>(run?.does ?? 'tell');
  const [words, setWords] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
  const rule = plan && !missing(plan) ? ruleOf(plan) : null;
  const fits = useMatches(connected && tab === 'rule' ? rule : null), test = useTest(plan?.id ?? '', connected && tab === 'test' ? rule : null);
  const running = !!run && !run.stopped, changed = !!run && !!rule && !sameRule(run.rule, rule), asIs = running && !changed && run.does === does;
  const id = useId();
  const act = async (what: Promise<object> | undefined, done: (r: object) => string | null) => {
    setBusy(true); setProblem(null);
    const r = await Promise.resolve(what).catch(() => undefined);
    setBusy(false); onRuns();
    if (!r || ('ok' in r && r.ok === false)) { setProblem((r as { message?: string } | undefined)?.message ?? 'That did not work. Try again.'); return; }
    const n = done(r); if (n) onNote(n);
  };
  const start = () => { if (plan && rule) void act(window.mobius.money?.runRule?.({ book, id: plan.id, name: plan.name, rule, does }), () => { setTab('work'); return does === 'practice' ? 'The rule is on, with practice money.' : 'The rule is on. It tells you when something begins to fit.'; }); };
  const stop = (all: boolean) => void act(all ? window.mobius.money?.stopRules?.() : window.mobius.money?.stopRule?.(book, run!.id), (r) => { const p = (r as { problem?: string | null }).problem; return p ? `Stopped, but an order could not be taken back: ${p}` : all ? 'Every rule is stopped.' : 'The rule is stopped.'; });
  const name = plan?.name ?? run?.name ?? 'Rule';
  const facts = plan ? [
    `The question is about the rule “${plan.name}” (id ${plan.id}) in this book's \`plans\`. It says: ${said(plan)}`,
    'If the person asks to change the rule, change only that entry of `plans` in the book, as docs/agent/money.md describes. Changing it there starts nothing: the person tests and starts it in Finance.',
    ...(run ? [`It ${running ? 'runs' : 'is stopped'}. Practice money made or lost: ${signed(run.made)}. Its latest record: ${run.record.slice(0, 12).map((e) => entryWords(e, run)).join(' ')}`] : []),
    'Do not say what to buy or sell.',
  ].join('\n') : '';
  const ask = () => { if (words.trim() && onAsk) { onAsk(words, facts); setWords(''); } };

  return (
    <div className="invest-company rule-page" data-tab={tab}>
      <section className="invest-main" aria-label={name}>
        <div className="invest-name rule-name">{plan ? <input key={plan.id} aria-label="Name of the rule" defaultValue={plan.name} onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== plan.name) onChange({ ...plan, name: n }); else e.target.value = plan.name; }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /> : <h2>{name}</h2>}
          {plan && <Segmented<Tab> label="Look at" value={tab} onChange={(t) => { setTab(t); setProblem(null); }} choices={[{ value: 'rule', label: 'Rule' }, { value: 'test', label: 'Test' }, ...(run ? [{ value: 'work' as const, label: 'At work' }] : [])]} />}</div>
        {tab === 'rule' && plan && <>
          <Sentence plan={plan} watching={watching} known={known} connected={connected} onChange={onChange} />
          {!connected ? <p>Connect prices to see what fits it now, and how it would have done. <Button onClick={onConnect}>Connect…</Button></p>
            : !rule ? <p>{missing(plan)}</p>
            : !fits.value ? <Working of={fits} name="Looking for what fits" />
            : <div className="rule-fits" role="group" aria-label="What fits now"><h3>{fits.value.matches.length || 'None'} {fits.value.matches.length === 1 ? 'fits' : 'fit'} <small>of {fits.value.looked} {fits.value.looked === 1 ? 'company or fund' : 'companies'}, at {longDay(fits.value.on)}’s closing prices</small></h3>
              <ul>{fits.value.matches.slice(0, 40).map((m) => <li key={m.symbol}><button type="button" className="invest-row" data-fit onClick={() => onOpen({ symbol: m.symbol, name: m.name })}><Tile symbol={m.symbol} /><span className="money-row-name">{m.name}<small>{because(plan.when, m.facts)}{m.fresh ? ' New that day.' : ''}</small></span><span className="money-row-sum">{m.price === null ? '' : usd(m.price, false)}</span></button></li>)}</ul></div>}
        </>}
        {tab === 'test' && plan && (!connected ? <p>Connect prices to test it. <Button onClick={onConnect}>Connect…</Button></p> : !rule ? <p>{missing(plan)}</p> : test.value ? <TestResult test={test.value} plan={plan} /> : <Working of={test} name="Testing the rule" />)}
        {tab === 'work' && run && <AtWork run={run} />}
        {onAsk && plan && tab === 'rule' && <FootField label="Change the rule in your own words" example="Change the rule in your own words" value={words} onChange={setWords} onEnter={ask} />}
      </section>
      <div className="invest-beside">
        {tab === 'test' && test.value && plan && <TestFacts test={test.value} plan={plan} />}
        {tab === 'work' && run && <section className="invest-card" aria-label="Limit"><header><h3>Limit</h3><span>{usd(run.used)} of {usd(run.rule.limit)} used</span></header>
          <Progress label="Limit used" value={run.used} max={run.rule.limit} /><p className="money-none">It never has more than this in shares. It stops by itself if it is down {usd(run.floor)}.</p></section>}
        {tab !== 'test' && plan && connected && (!asIs || tab === 'rule') && <section className="invest-card" aria-label="When something fits"><header><h3>When something fits</h3>{running && <span className="invest-practice">On</span>}</header>
          <div className="rule-does" role="radiogroup" aria-label="What it does">{([['tell', 'Tell me', 'It says so here, and nothing is bought.'], ['practice', 'Place a practice order', 'Pretend money, within its limit. Test the rule first.']] as const).map(([v, l, w]) => (
            <label key={v}><input type="radio" name={id} checked={does === v} onChange={() => { setDoes(v); setProblem(null); }} /><span>{l}<small>{w}</small></span></label>))}</div>
          {changed && running && <p className="money-none">You changed the rule. It still runs as it was.</p>}
          {!asIs && rule && <Button disabled={busy} onClick={start}>{running ? (changed ? 'Go on with the changed rule' : 'Change what it does') : run ? 'Start it again' : 'Start the rule'}</Button>}
          {problem && <p className="field-error" role="alert">{problem}</p>}</section>}
        {tab === 'rule' && plan && connected && rule && <Button className="rule-main" kind={asIs ? 'secondary' : 'primary'} onClick={() => { setTab('test'); setProblem(null); }}>Test it on past years</Button>}
        {tab === 'test' && plan && <Button className="rule-main" kind={test.value && verdict(test.value).good ? 'secondary' : 'primary'} onClick={() => setTab('rule')}>{test.value && verdict(test.value).good ? 'Back to the rule' : 'Change the rule'}</Button>}
        {tab === 'test' && plan && test.value && !(running && !changed && run.does === 'practice') && <Button className="rule-main" kind={verdict(test.value).good ? 'primary' : 'secondary'} disabled={busy} onClick={() => { setDoes('practice'); void act(window.mobius.money?.runRule?.({ book, id: plan.id, name: plan.name, rule: ruleOf(plan), does: 'practice' }), () => { setTab('work'); return 'The rule is on, with practice money.'; }); }}>{verdict(test.value).good ? 'Follow it with practice money' : 'Try it on practice money anyway'}</Button>}
        {tab === 'test' && problem && <p className="field-error" role="alert">{problem}</p>}
        {running && <Button className="rule-main" danger disabled={busy} onClick={() => stop(false)}>Stop the rule</Button>}
        {running && others && <Button className="rule-main" danger disabled={busy} onClick={() => stop(true)}>Stop all rules</Button>}
        {tab === 'work' && onAsk && plan && <form className="invest-say" onSubmit={(e) => { e.preventDefault(); ask(); }}><input aria-label="Ask why it did something" placeholder="Ask why it did something" value={words} onChange={(e) => setWords(e.target.value)} /><button type="submit" aria-label="Go" disabled={!words.trim()}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4.500M5.500 9 10 4.500 14.500 9" /></svg></button></form>}
        {!running && tab !== 'test' && <Button kind="quiet" className="rule-main" onClick={onRemove}>Remove the rule</Button>}
        <p className="invest-foot">{tab === 'test' ? 'Worked out on this computer, from Alpaca’s past prices.' : 'It looks once a day after the market closes, while Mobius is open, and orders go in the next morning. Never with real money.'}</p>
      </div>
    </div>
  );
}

function TestResult({ test: t, plan }: { test: MoneyTested; plan: Plan }) {
  const v = verdict(t), end = t.line.at(-1)!;
  return <>
    <h3 className="rule-verdict">{v.title}</h3>
    <p>{v.words}</p>
    <p className="rule-key"><span><i />The rule, {dollars(plan.limit, true)} became {usd(end[1])}</span><span><i data-fund />Just holding the fund, {usd(end[2])}</span></p>
    <RuleChart name={plan.name} line={t.line} apart={t.first.from === t.last.from ? undefined : t.last.from} format={(n) => usd(n)} />
  </>;
}
function TestFacts({ test: t, plan }: { test: MoneyTested; plan: Plan }) {
  const p = (n: number) => percent(n, { sign: true, places: 0 }) || '0%', apart = t.first.from !== t.last.from;
  const rows: [string, string, string][] = [
    ...(apart ? [['Before that', p(t.first.rule), p(t.first.fund)] as [string, string, string]] : []), [apart ? 'Last three years' : 'All of it', p(t.last.rule), p(t.last.fund)],
    ['Deepest fall', p(t.worst[0]), p(t.worst[1])], ['Purchases', t.buys.toLocaleString('en-US'), '1'], ['Costs taken out', usd(t.costs), usd(t.line[0]![2] ? plan.limit / 100 * 0.001 : 0)],
  ];
  return <>
    <section className="invest-card" aria-label="Beside the fund"><table className="rule-table"><thead><tr><th /><th scope="col">Rule</th><th scope="col">Fund</th></tr></thead><tbody>{rows.map(([a, b, c]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td><td>{c}</td></tr>)}</tbody></table>
      <p className="money-none">The fund is {t.fund}, all of the US market.</p></section>
    <section className="invest-card" data-know aria-label="What to know"><header><h3><MobiusMark size={18} /> What to know</h3></header>{toKnow(t, plan).map((w) => <p key={w}>{w}</p>)}</section>
  </>;
}

const WHY = { days: 'Its days were up.', down: 'It had fallen as far as you allow.', up: 'It had risen as far as you wanted.', gone: 'It left the market.' };
function entryTitle(e: MoneyRun['record'][number]): string {
  const n = e.name ?? '';
  return e.what === 'bought' ? `Bought ${usd(e.sum ?? 0)} of ${n}` : e.what === 'sold' ? `Sold ${n}` : e.what === 'skipped' ? `Did not trade ${n}` : e.what === 'fits' ? `${n} began to fit` : e.words ?? '';
}
const entryWhy = (e: MoneyRun['record'][number], run: MoneyRun) => (e.what === 'note' ? '' : e.what === 'sold' && e.why ? WHY[e.why] : [e.facts?.length ? because(run.rule.when, e.facts) : '', e.words ?? ''].filter(Boolean).join(' '));
const entryWords = (e: MoneyRun['record'][number], run: MoneyRun) => `${longDay(e.at)}: ${entryTitle(e)}. ${entryWhy(e, run)}`;
function when(iso: string): string {
  const d = new Date(iso), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
  return days === 0 ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : days === 1 ? 'Yesterday' : d.toLocaleDateString('en-US', days < 6 ? { weekday: 'short' } : { month: 'short', day: 'numeric' });
}
const SHORT_DAYS = 125;
function AtWork({ run }: { run: MoneyRun }) {
  const end = run.line.at(-1), fund = end ? end[2] - run.rule.limit : 0, practice = run.does === 'practice';
  return <>
    {practice ? <>
      <p>{run.stopped ?? `On since ${longDay(run.started)}`} <span className="invest-practice">Practice</span></p>
      <strong className="invest-price">{signed(run.made)}</strong>
      <p>{end ? `The fund ${fund < 0 ? 'lost' : 'made'} ${usd(Math.abs(fund), Math.abs(fund) >= 100)} in the same time.${run.line.length < SHORT_DAYS ? ' That is too short a time to tell.' : ''}` : 'It looks for the first time after the market’s next close.'}</p>
      <RuleChart small name={run.name} line={run.line} format={(n) => usd(n)} />
      {run.line.length > 1 && <p className="rule-key"><span><i />The rule</span><span><i data-fund />The fund</span></p>}
    </> : <p>{run.stopped ?? (run.looked ? `Last looked at ${longDay(run.looked)}’s closing prices` : 'It looks for the first time in a minute')}</p>}
    {run.holds.length > 0 && <div className="rule-record"><h3>What it holds</h3><ul>{run.holds.map((h, i) => <li key={`${h.symbol} ${i}`}><Tile symbol={h.symbol} /><span>{h.name}<small>{h.waits ? 'The order waits for the market' : `${usd(h.paid, false)} paid`}</small></span>{h.waits ? <span /> : <Change part={h.paid ? h.worth / h.paid - 1 : null} places={1} />}</li>)}</ul></div>}
    <div className="rule-record" role="group" aria-label="What it did, and why"><h3>What it did, and why</h3><ul>{run.record.map((e, i) => <li key={`${e.at} ${i}`}><small>{when(e.at)}</small><span>{entryTitle(e)}<small>{entryWhy(e, run)}</small></span>{e.what === 'sold' && e.sum !== undefined ? <span className="invest-change" data-down={e.sum < 0 || undefined}>{`${e.sum < 0 ? '−' : '+'}${usd(Math.abs(e.sum), false)}`}</span> : <span />}</li>)}</ul></div>
  </>;
}
