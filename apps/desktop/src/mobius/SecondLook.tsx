import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LookGoing } from '@mobius/shared';
import { findOnScreen, marked, paint } from '../common/pages/on-screen';
import { APP_ICONS } from '../common/basics/Rail';
import { lookAt, OPEN_SOURCE_EVENT, type Check } from './second-look';
import '../common/work/change-once.css';
import './second-look.css';

/** Looking again waits for typing to stop. */
const SETTLE_MS = 900;
/** Send never waits longer than this for the answer: what was found by then is what is asked. */
const MOST_MS = 1500;

/** What there is to check in `going`, kept up while it is written. `id` is whose it is: another draft starts afresh. */
export function useSecondLook(id: string, going: LookGoing, on = true) {
  const [checks, setChecks] = useState<Check[]>([]);
  const left = useRef(new Set<string>());
  const known = useRef<Check[]>([]);
  const asked = useRef(0);
  const text = JSON.stringify(going);
  useEffect(() => { left.current.clear(); known.current = []; setChecks([]); }, [id]);
  const look = useCallback(async (what: LookGoing): Promise<Check[]> => {
    const mine = ++asked.current;
    const found = (await lookAt(what)).filter((c) => !left.current.has(c.key));
    if (mine === asked.current) { known.current = found; setChecks(found); }
    return found;
  }, []);
  useEffect(() => {
    if (!on) return undefined;
    const t = window.setTimeout(() => void look(JSON.parse(text) as LookGoing), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [id, text, on, look]);
  /** The answer for what is written now, or the last one when that takes too long. */
  const before = useCallback((what: LookGoing) => Promise.race([look(what).catch(() => []), new Promise<Check[]>((r) => { window.setTimeout(() => r(known.current), MOST_MS); })]), [look]);
  const leave = useCallback((key: string) => { left.current.add(key); setChecks((c) => c.filter((x) => x.key !== key)); known.current = known.current.filter((x) => x.key !== key); }, []);
  return { checks, before, leave };
}

/** The doubtful words underlined where they stand, until they are put right or left. */
export function useLookMarks(root: () => Element | null, checks: readonly Check[], text: string): void {
  useEffect(() => {
    const draw = () => {
      const at = root();
      paint('mobius-look', at ? checks.flatMap((c) => { const f = findOnScreen(at, c.words, c.text); return f && 'range' in f ? [f.range] : []; }) : null);
    };
    // After the editor has drawn what was typed.
    const t = window.setTimeout(draw, 60);
    return () => window.clearTimeout(t);
  }, [checks, text]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => paint('mobius-look', null), []);
}

/** Brings a check's words into sight and marks them for a moment. */
export function showWords(root: Element | null, c: Check): boolean {
  const at = root && findOnScreen(root, c.words, c.text);
  return Boolean(at && 'range' in at && showRange(at.range));
}
export function showRange(range: Range): boolean {
  range.startContainer.parentElement?.scrollIntoView({ block: 'center' });
  paint('mobius-look', range);
  window.setTimeout(() => paint('mobius-look', null), 6000);
  return true;
}

const Tile = ({ app }: { app: Check['app'] }) => <span className="hub-icon with-tile once-tile" data-app={app} aria-hidden="true"><svg viewBox="0 0 20 20">{APP_ICONS[app]}</svg></span>;

/**
 * What to check before it goes: one press puts each right, or leaves it. `go` is what was asked for (Send, Send later,
 * Share): it goes ahead at any time, and by the plain word once everything is dealt with.
 */
export function SecondLookCard({ title, checks, goText, anywayText, onFix, onUndo, onLeave, onGo, onClose }: {
  title: string; checks: readonly Check[]; goText: string; anywayText: string;
  /** Does what the check offers; false when it could not, and more to check when looking brought some. */ onFix: (c: Check) => Promise<boolean | Check[]>;
  /** Puts a fix back; absent where there is nothing to put back. */ onUndo: (c: Check) => Promise<void>;
  onLeave: (c: Check) => void; onGo: () => void; onClose: () => void;
}) {
  // As they were when it opened: a line put right stays, saying so, with its Undo.
  const [rows, setRows] = useState(checks);
  const [state, setState] = useState<Record<string, 'done' | 'left' | 'failed' | undefined>>({});
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  // At the top of the window, or at its foot where the doubtful words would be under it.
  const [low, setLow] = useState(false);
  useLayoutEffect(() => {
    const box = card.current?.getBoundingClientRect();
    if (box) setLow(marked('mobius-look').some((r) => r.right > box.left && r.top < box.bottom && r.bottom > box.top) && !marked('mobius-look').some((r) => r.bottom > window.innerHeight - box.height - 96));
    card.current?.focus({ preventScroll: true });
  }, []);
  const open = rows.filter((c) => state[c.key] === undefined || state[c.key] === 'failed').length;
  const go = useRef<HTMLButtonElement>(null);
  // The button pressed goes away with its line: the keyboard stays in the card, on Send once all is dealt with.
  useEffect(() => { if (open === 0) go.current?.focus({ preventScroll: true }); else if (!card.current?.contains(document.activeElement)) card.current?.focus({ preventScroll: true }); }, [open, state]);
  const mark = (c: Check, to: 'done' | 'left' | 'failed' | undefined) => setState((s) => ({ ...s, [c.key]: to }));
  const fix = async (c: Check) => {
    if (!c.fix || busy) return;
    if (c.fix.do === 'open') { window.dispatchEvent(new CustomEvent(OPEN_SOURCE_EVENT, { detail: c.fix.target })); onClose(); return; }
    setBusy(true);
    const ok = await onFix(c).catch(() => false);
    setBusy(false);
    // What was looked up takes the place of the offer to look.
    if (Array.isArray(ok) && ok.length) { setRows((all) => all.flatMap((r) => (r.key === c.key ? ok : [r]))); return; }
    mark(c, ok ? 'done' : 'failed');
  };
  const undo = async (c: Check) => { setBusy(true); await onUndo(c); setBusy(false); mark(c, undefined); };
  return (
    <div className="once-card look-card" data-once data-low={low || undefined} ref={card} role="dialog" aria-label={title} tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <h2>{title}<span role="status">{open === 0 ? 'All checked' : open === 1 ? '1 thing to check' : `${open} things to check`}</span></h2>
      <ul role="list">
        {rows.map((c) => (
          <li key={c.key} className="look-row" data-state={state[c.key]}>
            <Tile app={c.app} />
            <div>
              <b>{c.title}</b>
              <p>{c.detail}</p>
              {state[c.key] === 'done' ? <div className="look-acts"><span>{c.fix?.done}</span>{(c.fix?.do === 'swap' || c.fix?.do === 'attach') && <button type="button" className="look-leave" disabled={busy} onClick={() => void undo(c)}>Undo</button>}</div>
                : state[c.key] === 'left' ? <div className="look-acts"><span>Left as it is</span></div>
                : <div className="look-acts">
                    {c.fix && <button type="button" className="btn" disabled={busy} onClick={() => void fix(c)}>{c.fix.label}</button>}
                    <button type="button" className="look-leave" disabled={busy} onClick={() => { mark(c, 'left'); onLeave(c); }}>Leave it</button>
                  </div>}
              {state[c.key] === 'failed' && <p role="alert">That could not be changed here. The words may have changed since.</p>}
            </div>
          </li>
        ))}
      </ul>
      <div className="look-foot">
        <button type="button" className="btn" onClick={onClose}>Close</button>
        <button type="button" ref={go} className={open === 0 ? 'btn primary' : 'btn'} disabled={busy} onClick={onGo}>{open === 0 ? goText : anywayText}</button>
      </div>
    </div>
  );
}
