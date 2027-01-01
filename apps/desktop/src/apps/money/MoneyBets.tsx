/** Practice bets (drawn in design/looks/134, 4): one at today's odds beside a question, those that are open, and how good the guesses were. */
import { useState } from 'react';
import type { MoneyAnswer } from '@mobius/shared';
import { Button, Segmented, Slider } from '../../ui';
import { brings, ENOUGH, guesses, madeOf, type Bet, type BetSide } from './bets';
import { dollars } from './InvestDialogs';
import type { Followed } from './money-format';

const pc = (n: number) => `${Math.round(n * 100)}%`;
const signed = (cents: number) => (cents ? `${cents < 0 ? '−' : '+'}${dollars(Math.abs(cents), cents % 100 === 0)}` : '$0');
const MOST = 100;

export function BetCard({ answer, onPlace }: { answer: MoneyAnswer & { yes: number | null; no: number | null }; onPlace: (b: Pick<Bet, 'side' | 'amount' | 'price' | 'guess'>) => void }) {
  const [side, setSide] = useState<BetSide>('yes'), [amount, setAmount] = useState(20), [guess, setGuess] = useState<number | null>(null);
  const price = answer[side], own = guess ?? Math.round((price ?? 0.5) * 100), off = price === null ? 0 : own - Math.round(price * 100);
  const turn = (s: BetSide) => { setSide(s); setGuess(guess === null ? null : 100 - guess); };
  return (
    <aside className="invest-card" aria-label="Practice bet"><header><h3>Practice bet</h3><span className="invest-practice">Pretend money</span></header>
      <Segmented<BetSide> wide label="Your answer" value={side} onChange={turn} choices={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} />
      {price === null ? <p className="money-none">Nobody takes a bet on {side === 'yes' ? 'yes' : 'no'} now.</p> : <>
        <Slider label="Amount" value={amount} min={5} max={MOST} step={5} reset={20} format={(v) => dollars(v * 100, true)} onChange={setAmount} />
        <dl className="invest-facts"><div><dt>If you are right</dt><dd>you get {dollars(brings(amount * 100, price))}</dd></div><div><dt>If not</dt><dd>you lose {dollars(amount * 100, true)}</dd></div></dl>
        <Slider key={side} label="Your guess" value={own} min={1} max={99} step={1} reset={Math.round(price * 100)} format={(v) => `${v}%`} onChange={setGuess} />
        <p className="money-none">{off === 0 ? 'The same as what people are betting' : `${Math.abs(off)} ${Math.abs(off) === 1 ? 'point' : 'points'} ${off > 0 ? 'above' : 'below'} what people are betting`}</p>
        <Button kind="primary" onClick={() => { onPlace({ side, amount: amount * 100, price, guess: own / 100 }); setGuess(null); }}>Place the practice bet</Button></>}
    </aside>
  );
}
const betWords = (b: Bet) => `${dollars(b.amount, b.amount % 100 === 0)} on ${b.side}, at ${pc(b.price)}. You said ${pc(b.guess)}.`;

/** The bets on one question. */
export function BetsHere({ bets, onRemove }: { bets: readonly Bet[]; onRemove: (id: string) => void }) {
  if (!bets.length) return null;
  return (
    <div className="rule-record" role="group" aria-label="Your practice bets on this"><h3>Your practice bets on this</h3><ul>{bets.map((b) => { const m = madeOf(b); return (
      <li key={b.id}><small>{new Date(`${b.on}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small><span>{betWords(b)}<small>{m === null ? `Open: it would bring ${dollars(brings(b.amount, b.price))}` : 'Settled'}</small></span>
        {m === null ? <Button kind="quiet" onClick={() => onRemove(b.id)}>Take back</Button> : <span className="invest-change" data-down={m < 0 || undefined}>{signed(m)}</span>}</li>); })}</ul></div>
  );
}
export function GoodGuesses({ bets }: { bets: readonly Bet[] }) {
  const g = guesses(bets);
  if (!bets.length) return null;
  return (
    <div className="bet-guesses" role="group" aria-label="How good your guesses are"><h3>How good your guesses are</h3>
      <p>{g.settled === 0 ? 'None of your practice bets is settled yet.' : `${g.settled} settled. You are ${g.made < 0 ? 'down' : 'up'} ${dollars(Math.abs(g.made), g.made % 100 === 0)}.`} {g.words ?? `After ${ENOUGH} it says how good your guesses are.`}</p>
      {g.words && <ul>{g.steps.map((s) => <li key={s.said}><span className="bet-bar" aria-hidden="true"><i style={{ width: pc(s.came) }} /><b style={{ left: pc(s.said) }} /></span><strong>You said {pc(s.said)}</strong><small>It happened {pc(s.came)} of the time, of {s.of}</small></li>)}</ul>}
    </div>
  );
}
/** The bets among the cards of Investing. */
export function BetsCard({ bets, onOpen }: { bets: readonly Bet[]; onOpen: (q: Followed) => void }) {
  const g = guesses(bets), open = bets.filter((b) => b.paid === undefined);
  return (
    <section className="invest-card" aria-label="Practice bets"><header><h3>Practice bets</h3><span className="invest-practice">Pretend money</span></header>
      {open.length > 0 && <ul>{open.map((b) => <li key={b.id}><button type="button" className="invest-row" data-rule onClick={() => onOpen({ slug: b.slug, event: b.event, name: b.name })}><span className="money-row-name">{b.name}<small>{betWords(b)}</small></span></button></li>)}</ul>}
      <p className="money-none">{g.settled ? `${g.settled} settled, ${g.made < 0 ? 'down' : 'up'} ${dollars(Math.abs(g.made), g.made % 100 === 0)}. ${g.words ?? ''}` : 'None is settled yet.'}</p>
    </section>
  );
}
