/** Investing's small forms: finding a company, what was bought or sold, a broker's file, and connecting a practice account. */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { MoneyBroker } from '@mobius/shared';
import { Button, Dialog, Segmented, TextField } from '../../ui';
import { sharesWords, soldTooMany, withSplits } from './invest';
import { newTrades, readTrades } from './invest-import';
import { money, newId, type Trade, type Watched } from './money-format';
import { parseAmount } from './money-import';

export const dollars = (cents: number, whole = false) => money(cents, 'USD', { whole });
const longDay = (on: string) => new Date(`${on}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const LETTERS = /^[A-Za-z][A-Za-z0-9.]{0,9}$/;

/** A field that finds companies by name or letters. With no practice account there is no list to look in, and letters
 * alone will do. */
export function CompanyField({ connected, known, onPick, label = 'Company' }: { connected: boolean; /** Those already here, offered first. */ known: readonly Watched[]; onPick: (c: Watched) => void; label?: string }) {
  const [words, setWords] = useState('');
  const [found, setFound] = useState<{ words: string; list: Watched[]; problem?: string } | null>(null);
  const [at, setAt] = useState(0);
  const id = useId();
  const w = words.trim();
  useEffect(() => {
    if (!w || !connected) return undefined;
    let live = true;
    const t = setTimeout(() => { void window.mobius.money?.findCompanies?.(w).then((r) => { if (live) setFound(Array.isArray(r) ? { words: w, list: r } : { words: w, list: [], ...('message' in r ? { problem: r.message } : {}) }); }, () => undefined); }, 150);
    return () => { live = false; clearTimeout(t); };
  }, [w, connected]);
  const mine = known.filter((k) => w && (k.symbol.toLowerCase().startsWith(w.toLowerCase()) || k.name.toLowerCase().includes(w.toLowerCase())));
  const more = found && w ? found.list.filter((c) => !mine.some((k) => k.symbol === c.symbol)) : [];
  const list = [...mine, ...more, ...(!connected && LETTERS.test(w) && !mine.some((k) => k.symbol === w.toUpperCase()) ? [{ symbol: w.toUpperCase(), name: w.toUpperCase() }] : [])].slice(0, 8);
  const now = Math.min(at, list.length - 1);
  return (
    <div className="invest-find">
      <TextField label={label} value={words} autoFocus role="combobox" aria-expanded={list.length > 0} aria-controls={id} aria-autocomplete="list" aria-activedescendant={list.length ? `${id}-${now}` : undefined} autoComplete="off" spellCheck={false}
        placeholder={connected ? 'A name, or its letters' : 'Its letters, such as VTI'} onChange={(v) => { setWords(v); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, Math.min(list.length - 1, now + (e.key === 'ArrowDown' ? 1 : -1)))); }
          if (e.key === 'Enter' && list[now]) { e.preventDefault(); e.stopPropagation(); onPick(list[now]!); }
        }} />
      <ul id={id} role="listbox" aria-label="Companies">{list.map((c, i) => (
        <li key={c.symbol} id={`${id}-${i}`} role="option" aria-selected={i === now} onPointerMove={() => setAt(i)} onClick={() => onPick(c)}><Tile symbol={c.symbol} /><span>{c.name}<small>{c.symbol}</small></span></li>
      ))}</ul>
      {w && !list.length && (found?.problem ? <p className="money-none" role="alert">{found.problem}</p> : (found?.words === w || !connected) && <p className="money-none">{connected ? 'No US share or fund by that name.' : 'Type the letters it trades under.'}</p>)}
    </div>
  );
}

const TILE = ['blue', 'violet', 'coral', 'amber', 'teal', 'pink', 'green'];
/** A company's letters on a colour that is always its own. */
export function Tile({ symbol }: { symbol: string }) {
  const n = [...symbol].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7);
  return <span className="invest-tile" aria-hidden="true" data-long={symbol.length > 4 || undefined} style={{ '--c': `var(--chart-${TILE[n % TILE.length]})` } as never}>{symbol.slice(0, 5)}</span>;
}

export function FindDialog({ connected, known, title, onClose, onPick }: { connected: boolean; known: readonly Watched[]; title: string; onClose: () => void; onPick: (c: Watched) => void }) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={title} actions={<Button onClick={onClose}>Cancel</Button>}>
      <CompanyField connected={connected} known={known} onPick={onPick} />
    </Dialog>
  );
}

/** Shares bought or sold, written down by hand. */
export function TradeDialog({ trade, company, trades, connected, known, today, onClose, onSave }: {
  /** One to change; else a new one, of `company` when it is known. */
  trade?: Trade; company?: Watched; trades: readonly Trade[]; connected: boolean; known: readonly Watched[]; today: string;
  onClose: () => void; onSave: (t: Trade | null) => void;
}) {
  const [of, setOf] = useState<Watched | null>(trade ? { symbol: trade.symbol, name: trade.name } : company ?? null);
  const [side, setSide] = useState<'buy' | 'sell'>(trade?.sold ? 'sell' : 'buy');
  const [shares, setShares] = useState(trade ? String(trade.shares) : '');
  const [amount, setAmount] = useState(trade ? (trade.amount / 100).toFixed(2) : '');
  const [on, setOn] = useState(trade?.on ?? today);
  const n = Number(shares.replace(/,/g, '')), sum = parseAmount(amount, '.');
  const made: Trade | null = of && n > 0 && Number.isFinite(n) && sum !== null && sum >= 0 && /^\d{4}-\d{2}-\d{2}$/.test(on) && on <= today
    ? { id: trade?.id ?? newId('s'), on, symbol: of.symbol, name: of.name, ...(side === 'sell' ? { sold: true } : {}), shares: n, amount: sum } : null;
  const over = made && soldTooMany(withSplits([...trades.filter((t) => t.id !== made.id && t.symbol === made.symbol), made], []));
  const save = () => { if (made) onSave(made); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={trade ? `Change what you ${trade.sold ? 'sold' : 'bought'}` : of ? `${of.name}: bought or sold` : 'What did you buy?'}
      description={of ? undefined : 'Shares and funds you own, wherever you bought them.'}
      actions={<>{trade && <Button onClick={() => onSave(null)}>Remove</Button>}<Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!made} onClick={save}>{trade ? 'Save' : 'Add'}</Button></>}>
      {!of ? <CompanyField connected={connected} known={known} onPick={setOf} /> : (
        <div className="money-form" onKeyDown={(e) => { if (e.key === 'Enter' && made) { e.preventDefault(); save(); } }}>
          <Segmented<'buy' | 'sell'> label="Bought or sold" value={side} onChange={setSide} choices={[{ value: 'buy', label: 'Bought' }, { value: 'sell', label: 'Sold' }]} />
          <label><span>Shares</span><input inputMode="decimal" autoFocus value={shares} placeholder="20" onChange={(e) => setShares(e.target.value)} /></label>
          <label><span>{side === 'buy' ? 'What you paid for all of it, with fees' : 'What you got for all of it, after fees'}</span><input inputMode="decimal" value={amount} placeholder="$2,420.00" onChange={(e) => setAmount(e.target.value)} /></label>
          <label><span>On</span><input type="date" value={on} max={today} onChange={(e) => setOn(e.target.value)} /></label>
          {made && made.amount > 0 && <p className="money-none">{dollars(Math.round(made.amount / made.shares))} a share.{over ? ' That is more than the shares written down before it: is a purchase missing?' : ''}</p>}
        </div>
      )}
    </Dialog>
  );
}

/** What a broker's file says was bought and sold, before it is brought in. */
export function TradesFileDialog({ file, trades, onClose, onBringIn }: { file: { name: string; text: string }; trades: readonly Trade[]; onClose: () => void; onBringIn: (t: Trade[]) => void }) {
  const { read, fresh } = useMemo(() => { const r = readTrades(file.text); return { read: r, fresh: newTrades(r.trades, trades) }; }, [file.text, trades]);
  const over = useMemo(() => soldTooMany(withSplits([...trades, ...fresh.map((t, i) => ({ ...t, id: `f${i}` }))], [])), [trades, fresh]);
  const here = read.trades.length - fresh.length;
  return (
    <Dialog open wide onOpenChange={(o) => { if (!o) onClose(); }} title={`Bring in ${file.name}`} description="What you bought and sold, from your broker. Here is how it will come in."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!fresh.length} onClick={() => onBringIn(fresh.map((t) => ({ id: newId('s'), ...t })))}>Bring in {fresh.length}</Button></>}>
      <p className="money-import-count" role="status">{fresh.length} to bring in{here ? ` · ${here} already here` : ''}{read.left ? ` · ${read.left} row${read.left === 1 ? '' : 's'} left out: dividends, transfers and other things that are not shares bought or sold` : ''}</p>
      {over && <p className="money-none">The file sells more {over.name} on {longDay(over.on)} than was bought before it. Older purchases may be in another file.</p>}
      {fresh.length > 0 && <table className="money-table money-preview" aria-label="Preview">
        <thead><tr><th scope="col">Date</th><th scope="col">Company</th><th scope="col">What</th><th scope="col" className="money-num">Amount</th></tr></thead>
        <tbody>{fresh.slice(0, 8).map((t, i) => <tr key={i}><td className="money-date">{longDay(t.on)}</td><td>{t.name}</td><td>{t.sold ? 'Sold' : 'Bought'} {sharesWords(t.shares)}</td><td className="money-num">{dollars(t.amount)}</td></tr>)}</tbody>
      </table>}
    </Dialog>
  );
}

const SIGN_UP = 'https://app.alpaca.markets/signup', KEYS = 'https://app.alpaca.markets/paper/dashboard/overview';
/** Connecting a practice account: where to make the free key, and its two parts. */
export function ConnectDialog({ onClose, onDone }: { onClose: () => void; onDone: (b: MoneyBroker) => void }) {
  const [id, setId] = useState(''), [secret, setSecret] = useState(''), [problem, setProblem] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const go = async () => {
    setBusy(true); setProblem(null);
    const r = await Promise.resolve(window.mobius.money?.connectBroker?.(id.trim(), secret.trim())).catch(() => undefined);
    if (!live.current) return;
    setBusy(false);
    if (r && 'connected' in r) { setSecret(''); onDone(r); } else setProblem(r?.message ?? 'It could not be connected. Try again.');
  };
  const page = (url: string, words: string) => <button type="button" className="invest-link" onClick={() => { onClose(); void window.mobius.browser.open(url); }}>{words}</button>;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Connect prices and practice money" description="From Alpaca, a US broker. It is free, needs only an email address, and has no real money in it."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!id.trim() || !secret.trim() || busy} onClick={() => void go()}>{busy ? 'Checking…' : 'Connect'}</Button></>}>
      <form className="invest-connect" onSubmit={(e) => { e.preventDefault(); if (id.trim() && secret.trim() && !busy) void go(); }}>
        <ol className="invest-steps">
          <li>{page(SIGN_UP, 'Make a free account')} at Alpaca, if you have none.</li>
          <li>In {page(KEYS, 'its Paper account')}, find API Keys and make one.</li>
          <li>Paste both parts here.</li>
        </ol>
        <TextField label="Key" value={id} onChange={setId} autoComplete="off" spellCheck={false} />
        <TextField label="Secret" type="password" value={secret} onChange={setSecret} autoComplete="off" />
        {problem && <p className="field-error" role="alert">{problem}</p>}
        <p className="money-none">The key stays in this computer’s key store and is sent only to Alpaca. Mobius can’t read it, and it can’t reach real money.</p>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Dialog>
  );
}
