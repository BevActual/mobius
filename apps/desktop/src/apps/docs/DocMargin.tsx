import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { NoteComment } from '@mobius/shared';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { markChosen } from '../../common/pages/chosen-words';
import { quoteAt, type NoteCommentsState } from '../../common/pages/NoteComments';
import { Face } from '../../common/people/Face';
import { relativeTime } from '../../common/time/relative-time';
import { stackCards } from './doc-stack';

/** Under this width the page keeps its room: only the comment being read shows, over the page under its words. */
const NARROW = 860;

const isMobius = (by: string) => by === 'Mobius';

/**
 * Comments beside what they are about (docs/design/guide.md, Comments): the box that writes one, and each open comment
 * level with its words. Comment itself stands with the chosen words' tools (DocBeside.tsx). Nothing shows when there is nothing to show, and
 * the page takes the middle again. The whole list, with the done ones, is the Comments panel.
 */
export function DocMargin({ state, text, page, composing, active, onActive, onClose, onShow, onAsk }: {
  state: NoteCommentsState;
  text: string;
  /** The page's own element, whose marked words the cards stand beside. */
  page: HTMLElement | null;
  composing: { quote: string } | null;
  active: string | null;
  onActive: (id: string | null) => void;
  onClose: () => void;
  onShow: (quote: string) => void;
  /** Hands a comment to Mobius, which answers in its thread. */
  onAsk?: ((c: NoteComment) => void) | undefined;
}) {
  const margin = useRef<HTMLElement>(null);
  // Where the chosen words are, kept while a comment on them is written: typing in its box takes the selection away.
  const chosenTop = useRef(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(t); }, []);
  const threads = useMemo(() => state.comments.filter((c) => !c.resolved && (!c.replyTo || !state.comments.some((p) => p.id === c.replyTo))), [state.comments]);

  const place = useCallback(() => {
    const el = margin.current;
    const sheet = el?.parentElement;
    if (!el || !sheet) return;
    // Run at every key: with nothing to place, a long page is not measured.
    if (!el.querySelector('[data-at]')) { el.setAttribute('data-placed', ''); return; }
    el.toggleAttribute('data-narrow', (sheet.parentElement?.clientWidth ?? 0) < NARROW);
    const top = sheet.getBoundingClientRect().top;
    const marks = new Map([...sheet.querySelectorAll<HTMLElement>('.note-commented[data-quote]')].reverse().map((m) => [m.dataset.quote!, m] as const));
    const chosenAt = () => {
      const range = document.getSelection();
      if (!range?.rangeCount || range.isCollapsed || !page?.contains(range.anchorNode)) return null;
      return range.getRangeAt(0).getBoundingClientRect();
    };
    const parts = [...el.querySelectorAll<HTMLElement>('[data-at]')].filter((p) => p.offsetParent !== null).map((p) => {
      const box = p.dataset.at === 'chosen' ? chosenAt() : marks.get(p.dataset.at!)?.getBoundingClientRect();
      if (box) p.dataset.top = String((el.hasAttribute('data-narrow') && p.dataset.part !== 'button' ? box.bottom + 8 : box.top - 6) - top);
      if (p.dataset.at === 'chosen') { if (box) chosenTop.current = Number(p.dataset.top); else p.dataset.top = String(chosenTop.current); }
      return { p, want: Number(p.dataset.top ?? 0), height: p.dataset.part === 'button' ? 0 : p.offsetHeight, first: p.dataset.active !== undefined };
    });
    stackCards(parts, 10).forEach((y, i) => { parts[i]!.p.style.transform = `translateY(${Math.round(y)}px)`; });
    el.setAttribute('data-placed', '');
  }, [page]);
  useLayoutEffect(place);
  useEffect(() => {
    const sheet = margin.current?.parentElement;
    if (!sheet || typeof ResizeObserver === 'undefined') return undefined;
    const sizes = new ResizeObserver(place);
    sizes.observe(sheet);
    if (page) sizes.observe(page);
    return () => sizes.disconnect();
  }, [place, page]);

  return (
    <aside ref={margin} className="doc-beside" aria-label="Comments on this document">
      {composing && <NewComment key={composing.quote} quote={composing.quote} state={state} onClose={onClose} onAsk={onAsk} />}
      {threads.map((c) => (
        <Card key={c.id} c={c} replies={state.comments.filter((r) => r.replyTo === c.id)} gone={quoteAt(text, c.quote) === null} now={now} active={active === c.id}
          onActive={() => { if (active !== c.id) { onActive(c.id); onShow(c.quote); } }} onDone={() => { void state.resolve(c.id); onActive(null); }} onReply={state.reply} onAsk={onAsk} />
      ))}
      {state.problem && <p className="review-problem" role="alert">{state.problem}</p>}
    </aside>
  );
}

function NewComment({ quote, state, onClose, onAsk }: { quote: string; state: NoteCommentsState; onClose: () => void; onAsk?: ((c: NoteComment) => void) | undefined }) {
  const [words, setWords] = useState('');
  const [mobius, setMobius] = useState(false);
  useEffect(() => () => markChosen(null), []);
  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = words.trim();
    if (!text) return;
    if (!(await state.add(quote, text))) return;
    if (mobius) onAsk?.({ id: '', quote, text, by: 'you', whenMs: 0, resolved: false });
    onClose();
  };
  return (
    <form className="doc-card" data-at="chosen" data-active="" role="dialog" aria-label="New comment" onSubmit={(e) => void send(e)}>
      <textarea autoFocus rows={2} aria-label="Comment" placeholder={mobius ? 'What should Mobius do?' : 'Write a comment'} value={words} onChange={(e) => setWords(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
        }} />
      {onAsk && (
        <div className="doc-card-who" role="radiogroup" aria-label="Who is this for?">
          <span>Who is this for?</span>
          <button type="button" role="radio" aria-checked={!mobius} onClick={() => setMobius(false)}>Just a note</button>
          <button type="button" role="radio" aria-checked={mobius} onClick={() => setMobius(true)}><MobiusMark size={14} />Mobius</button>
        </div>
      )}
      <div className="doc-card-foot">
        <button type="button" className="one-pill" onClick={onClose}>Cancel</button>
        <button type="submit" className="one-pill" data-main disabled={!words.trim()}>{mobius ? 'Ask' : 'Add'}</button>
      </div>
    </form>
  );
}

function Card({ c, replies, gone, now, active, onActive, onDone, onReply, onAsk }: {
  c: NoteComment; replies: NoteComment[]; gone: boolean; now: number; active: boolean; onActive: () => void; onDone: () => void;
  onReply: NoteCommentsState['reply']; onAsk?: ((c: NoteComment) => void) | undefined;
}) {
  const [words, setWords] = useState('');
  const withMobius = isMobius(c.by) || replies.some((r) => isMobius(r.by));
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = words.trim();
    if (!text || !(await onReply(c, text))) return;
    setWords('');
    // Mobius is in this thread: a reply is said to it, and it answers here.
    if (withMobius) onAsk?.({ ...c, text: `${c.text}\nReply: ${text}` });
  };
  const line = (m: NoteComment) => (
    <div key={m.id} className="doc-card-line">
      <span className="doc-card-by">{isMobius(m.by) ? <MobiusMark size={16} /> : m.by !== 'you' && <Face name={m.by} size={22} />}<b>{m.by === 'you' ? 'You' : m.by}</b><time>{relativeTime(m.whenMs, Math.max(now, m.whenMs))}</time></span>
      <span className="doc-card-text">{m.text}</span>
    </div>
  );
  return (
    <article className="doc-card" data-at={c.quote || undefined} data-active={active ? '' : undefined} data-by={isMobius(c.by) ? 'mobius' : undefined} aria-label={`Comment on “${c.quote.slice(0, 80)}”`} onPointerDown={onActive} onFocus={onActive}>
      {gone && <p className="doc-card-gone">The words this was about are gone: “{c.quote.slice(0, 80)}”</p>}
      {line(c)}
      {replies.map(line)}
      <form className="doc-card-foot" onSubmit={(e) => void send(e)}>
        <input type="text" aria-label="Reply" placeholder="Reply" value={words} onChange={(e) => setWords(e.target.value)} />
        {words.trim() ? <button type="submit" className="one-pill" data-main>Send</button> : <>
          {onAsk && !withMobius && active && <button type="button" className="one-pill" title="Have Mobius answer this comment" onClick={() => onAsk(c)}>Ask Mobius</button>}
          <button type="button" className="one-pill" title="Done: put this comment away" onClick={onDone}>Done</button></>}
      </form>
    </article>
  );
}
