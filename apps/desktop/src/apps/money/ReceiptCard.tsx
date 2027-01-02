/**
 * A receipt dropped on Money finds its payment: it is read on this computer, matched to the payment it is for, kept
 * with it and filed, and the card says why it is that one. When it can't be sure it asks, and it never guesses.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { money, type Book, type Txn } from './money-format';
import { categoryFor } from './money-logic';
import { paymentFor, readReceipt, sells, shopName, whyWords, type Found, type Receipt } from './receipt-match';
import { formatWith } from '../../common/time/dates';
import { localDate } from '../../common/time/calendar-view';
import { Button } from '../../ui';
import './receipt-card.css';

export interface DroppedReceipt { file: File; at?: { x: number; y: number } }

const PICTURE = /\.(png|jpe?g|gif|webp|heic|bmp)$/i;
export const isReceipt = (f: File) => f.type.startsWith('image/') || PICTURE.test(f.name) || /\.pdf$/i.test(f.name);
const MOST = 20 * 1024 * 1024;
const dayWords = (d: string) => formatWith(localDate(d), { month: 'long', day: 'numeric' });

async function base64Of(f: File): Promise<string> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Keeps a receipt in the book's files folder under its payment's day and name; the name it was kept under, or why not. */
export async function keepReceipt(path: string, f: File, date: string, payee: string): Promise<{ name: string } | { problem: string }> {
  if (f.size > MOST) return { problem: 'That receipt is too big (20 MB at most).' };
  const ext = f.name.includes('.') ? f.name.slice(f.name.lastIndexOf('.')) : '';
  const r = await window.mobius.money?.attach?.(path, `Receipt ${date} ${payee}`.replace(/[^\w .-]+/g, ' ').trim().slice(0, 60) + ext, await base64Of(f));
  return !r || 'message' in r ? { problem: `The receipt was not kept${r && 'message' in r ? `: ${r.message}` : '.'}` } : { name: r.name };
}

type State =
  | { at: 'reading' }
  | { at: 'found'; was: Txn; now: Txn; why: string; rules: Book['rules'] }
  | { at: 'which'; from: Found['txn'][]; read: boolean }
  | { at: 'none'; receipt: Receipt }
  | { at: 'problem'; text: string };

export function ReceiptCard({ book, path, txns, dropped, category, onKeep, onFile, onUndo, onAdd, onClose }: {
  book: Book; path: string; txns: readonly Txn[]; dropped: DroppedReceipt;
  /** The category picker, drawn by Money. */
  category: (value: string, onChange: (c: string) => void) => ReactNode;
  /** The payment with its receipt and category: written, shown and marked. */
  onKeep: (t: Txn) => void;
  onFile: (t: Txn, category: string) => void;
  /** Puts the payment (and the book's rules) back as they were. */
  onUndo: (was: Txn, rules: Book['rules']) => void;
  onAdd: (start: { date?: string; payee: string; amount: number }) => void;
  onClose: () => void;
}) {
  const [state, setState] = useState<State>({ at: 'reading' });
  const [lines, setLines] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const live = useRef(true);
  const card = useRef<HTMLDivElement>(null);
  const { file } = dropped;
  const recent = () => txns.filter((t) => t.amount < 0 && !t.receipt).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);

  const keep = useCallback(async (t: Txn, why: string, receipt?: Receipt) => {
    setBusy(true);
    const kept = await keepReceipt(path, file, t.date, t.payee);
    if (!live.current) return;
    setBusy(false);
    if ('problem' in kept) { setState({ at: 'problem', text: kept.problem }); return; }
    const now: Txn = { ...t, receipt: kept.name, ...(t.category || t.splits?.length ? {} : { category: categoryFor(book, t.payee, t.amount) || sells(receipt ?? { shop: '' }, t.payee, new Set(book.categories.map((c) => c.id))) }) };
    onKeep(now);
    setState({ at: 'found', was: t, now, why, rules: book.rules });
  }, [path, file, book, onKeep]);

  useEffect(() => {
    live.current = true;
    if (!started.current) {
      started.current = true;
      void (async () => {
        if (file.size > MOST) { setState({ at: 'problem', text: 'That receipt is too big (20 MB at most).' }); return; }
        const said = await window.mobius.money?.readReceipt?.(file.name, await base64Of(file)).catch(() => null);
        if (!live.current) return;
        const found = said && 'lines' in said ? said.lines : [];
        setLines(found);
        const receipt = readReceipt(found);
        // A picture or a scan with no words in it: which payment it is, is the person's to say.
        if (!receipt.totals.length) { setState({ at: 'which', from: recent(), read: false }); return; }
        const { one, maybe } = paymentFor(receipt, txns);
        if (one) { await keep(one.txn, whyWords(one), receipt); return; }
        setState(maybe.length ? { at: 'which', from: maybe.map((m) => m.txn), read: true } : { at: 'none', receipt });
      })();
    }
    return () => { live.current = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (state.at !== 'reading') card.current?.focus({ preventScroll: true }); }, [state.at]);

  const cur = book.currency;
  let head = '';
  let line: ReactNode = null;
  let body: ReactNode = null;
  let acts: ReactNode = null;
  if (state.at === 'found') {
    const t = state.now;
    head = t.payee || 'That payment';
    line = <>{state.why}</>;
    body = <p className="receipt-filed">{t.splits?.length ? 'Kept with its parts as they were.' : <><span>{t.category ? 'Filed under' : 'What was it for?'}</span>{category(t.category, (c) => { const now = { ...t, category: c }; setState({ ...state, now }); onFile(now, c); })}</>}</p>;
    acts = <><Button kind="primary" onClick={onClose}>Done</Button><Button onClick={() => { onUndo(state.was, state.rules); onClose(); }}>Undo</Button></>;
  } else if (state.at === 'which') {
    head = 'Which payment is it?';
    line = state.read ? 'More than one fits.' : state.from.length ? 'Its words could not be read here.' : 'There is no payment here to keep it with.';
    body = (
      <ul className="receipt-which">
        {state.from.map((t) => <li key={t.id}><button type="button" disabled={busy} onClick={() => void keep(t, 'You chose it')}><span>{t.payee || '—'}<small>{dayWords(t.date)}</small></span><b>{money(-t.amount, cur)}</b></button></li>)}
      </ul>
    );
    acts = <Button onClick={onClose}>Not now</Button>;
  } else if (state.at === 'none') {
    const { receipt } = state;
    const name = shopName(receipt.shop);
    const date = receipt.days.length === 1 ? receipt.days[0]! : null;
    head = `No payment of ${money(receipt.totals[0]!, cur)} yet`;
    line = [name, date && dayWords(date)].filter(Boolean).join(', ');
    body = <p className="receipt-filed">A bank can take a few days to list one. If you paid in cash, add it.</p>;
    acts = <><Button kind="primary" onClick={() => onAdd({ ...(date ? { date } : {}), payee: name, amount: receipt.totals[0]! })}>Add the payment…</Button><Button onClick={onClose}>Not now</Button></>;
  } else if (state.at === 'problem') {
    head = 'The receipt was not kept';
    line = state.text;
    acts = <Button onClick={onClose}>Close</Button>;
  }

  return (
    <>
      <Paper dropped={dropped} lines={lines} to={state.at === 'found' ? state.now.id : null} away={state.at !== 'reading' && state.at !== 'found'} />
      {state.at === 'reading' ? <p className="sr-only" role="status">Reading the receipt…</p> : (
        <div ref={card} tabIndex={-1} className="receipt-card" role="group" aria-label="Receipt" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
          <div className="receipt-head" role="status"><b>{head}</b><span>{line}</span></div>
          {body}
          <div className="receipt-acts">{acts}</div>
        </div>
      )}
    </>
  );
}

/** The receipt itself where it was let go: it waits while it is read, then goes to its payment. */
function Paper({ dropped, lines, to, away }: { dropped: DroppedReceipt; lines: readonly string[]; to: string | null; away: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  /** A picture the window cannot draw (HEIC from an iPhone): its words stand for it. */
  const [undrawn, setUndrawn] = useState(false);
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    const { file } = dropped;
    if (!file.type.startsWith('image/') || file.size > MOST) return undefined;
    let live = true;
    // As a data: address: the window's rules let pictures load from those, not from blob: ones.
    void base64Of(file).then((b) => { if (live) setPicture(`data:${file.type};base64,${b}`); }, () => undefined);
    return () => { live = false; };
  }, [dropped]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || (!to && !away)) return undefined;
    const styles = getComputedStyle(el);
    const ms = parseFloat(styles.getPropertyValue('--dur-slow')) || 600;
    const easing = styles.getPropertyValue('--ease').trim() || 'ease';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setGone(true); return undefined; }
    // After the list has drawn the payment and brought it into view.
    const frame = requestAnimationFrame(() => {
      const row = to ? document.querySelector(`tr[data-found] .money-payee`)?.getBoundingClientRect() : null;
      const from = el.getBoundingClientRect();
      const end = row ? `translate(${row.left + 24 - (from.left + from.width / 2)}px, ${row.top + row.height / 2 - (from.top + from.height / 2)}px) scale(0.12) rotate(0deg)` : 'scale(0.9)';
      const run = el.animate([{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.7 }, { transform: end, opacity: 0 }], { duration: row ? ms : ms / 3, delay: row ? ms / 2 : 0, easing, fill: 'forwards' });
      run.onfinish = () => setGone(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [to, away]);
  if (gone) return null;
  const at = dropped.at;
  return (
    <div ref={ref} className="receipt-paper" aria-hidden="true" data-reading={(!to && !away) || undefined} style={at ? { left: at.x, top: at.y } : undefined}>
      {picture && !undrawn ? <img src={picture} alt="" onError={() => setUndrawn(true)} /> : lines.length ? lines.slice(0, 9).map((l, i) => <span key={i}>{l}</span>) : <><i /><i /><i /><i /><i /></>}
    </div>
  );
}
