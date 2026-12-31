import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import { isNotesFailure, type NumberHeld } from '@mobius/shared';
import { APP_ICONS } from '../../common/basics/Rail';
import { OPEN_SOURCE_EVENT, targetOfSource } from '../../mobius/second-look';
import { AnchoredPopover } from '../../ui';
import { follow, fromsOf, keyOf, tellHeld, unlinked, type FromHere } from './doc-from';
import '../../common/work/change-once.css';
import './doc-from.css';

/** What a source is called: "Costs, row 4", "Pendulum". */
const nameOf = (h: NumberHeld | undefined, f: FromHere): string => (h?.source?.in === 'cell' ? `${h.source.title}, row ${h.source.row}` : h?.source && 'title' in h.source ? h.source.title : f.from.path.split('/').pop()!.replace(/\.\w+$/, ''));
const open = (h: NumberHeld | undefined) => { const target = h?.source ? targetOfSource(h.source) : null; if (target) window.dispatchEvent(new CustomEvent(OPEN_SOURCE_EVENT, { detail: target })); };

/**
 * A document's linked numbers (doc-from.ts) held against their sheets and notebooks: when it opens, when one of those is
 * saved, and when the window comes back. What says something else now is offered; nothing changes until it is kept.
 */
export function DocFroms({ editor, path, text, viewing, pressed, onPressed }: { editor: Editor; path: string; text: string; viewing: boolean; pressed: FromHere | null; onPressed: (here: FromHere | null) => void }) {
  const [held, setHeld] = useState<Map<string, NumberHeld>>(() => new Map());
  /** Offers put away: the number and what it would have become. Its source changing again asks again. */
  const [left, setLeft] = useState<ReadonlySet<string>>(() => new Set());
  const asked = useRef(0);
  const look = useCallback(() => {
    const api = window.mobius.follow;
    if (!api || editor.isDestroyed) return;
    const all = fromsOf(editor.state.doc), mine = ++asked.current;
    if (!all.length) { setHeld((h) => (h.size ? new Map() : h)); return; }
    void api.sources(all.map(({ from, text: said }) => ({ from, text: said }))).then((got) => {
      if (mine !== asked.current || isNotesFailure(got) || editor.isDestroyed) return;
      const next = new Map(all.map((f, i) => [keyOf(f), got.held[i] ?? {}]));
      setHeld((h) => (JSON.stringify([...h]) === JSON.stringify([...next]) ? h : next));
    }).catch(() => undefined);
  }, [editor]);
  useEffect(() => { setLeft(new Set()); }, [path]);
  // A moment after the page is filled, which may be after this is drawn, and after typing stops.
  useEffect(() => { const t = window.setTimeout(look, 300); return () => window.clearTimeout(t); }, [look, path, text]);
  useEffect(() => {
    let t = 0;
    const soon = () => { window.clearTimeout(t); t = window.setTimeout(look, 300); };
    const off = [window.mobius.sheets?.onChanged(soon), window.mobius.notebooks?.onChanged(soon)];
    window.addEventListener('focus', soon);
    return () => { window.clearTimeout(t); off.forEach((f) => f?.()); window.removeEventListener('focus', soon); };
  }, [look]);

  const moved = [...new Map(fromsOf(editor.state.doc).flatMap((f) => { const to = held.get(keyOf(f))?.to; return to ? [[keyOf(f), { here: f, to }] as const] : []; }))].map(([key, m]) => ({ key, ...m }));
  const offered = viewing ? [] : moved.filter((m) => !left.has(`${m.key}>${m.to}`));
  const shown = JSON.stringify(offered.map((m) => m.key));
  useEffect(() => {
    if (editor.isDestroyed) return;
    const on = new Set(JSON.parse(shown) as string[]);
    editor.view.dispatch(tellHeld(editor.state, new Map([...held].map(([key, h]) => [key, h.to && !on.has(key) ? { ...h, to: '' } : h]))));
  }, [editor, held, shown]);

  /** Every place that says it, since the same number may stand in the text and in a table. */
  const keep = (these: readonly { key: string; to: string }[]) => {
    const all = fromsOf(editor.state.doc).flatMap((here) => { const m = these.find((t) => t.key === keyOf(here)); return m ? [{ here, to: m.to }] : []; });
    if (all.length) editor.view.dispatch(follow(editor.state, all));
  };
  const leave = (these: readonly { key: string; to: string }[]) => setLeft((l) => new Set([...l, ...these.map((t) => `${t.key}>${t.to}`)]));
  const show = (here: FromHere) => {
    const at = editor.view.domAtPos(here.pos).node;
    (at instanceof Element ? at : at.parentElement)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const at = pressed && fromsOf(editor.state.doc).find((f) => f.pos === pressed.pos);
  const now = at ? held.get(keyOf(at)) : undefined;

  return (<>
    {offered.length > 0 && !at && createPortal(
      <div className="once-card doc-froms" data-once role="dialog" aria-label="Numbers that changed" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); leave(offered); editor.commands.focus(undefined, { scrollIntoView: false }); } }}>
        <h2>{offered.length === 1 ? 'A number changed' : `${offered.length} numbers changed`}</h2>
        <ul role="list">
          {offered.map((m) => (
            <li key={m.key} className="doc-froms-row">
              <button type="button" className="once-row" title="Show it on the page" onClick={() => show(m.here)}>
                <span className="hub-icon with-tile once-tile" data-app={m.here.from.at ? 'sheets' : 'code'} aria-hidden="true"><svg viewBox="0 0 20 20">{APP_ICONS[m.here.from.at ? 'sheets' : 'code']}</svg></span>
                <span className="once-words"><b>{nameOf(held.get(m.key), m.here)}</b><span className="once-swap"><s>{m.here.text}</s> <b>{m.to}</b></span></span>
              </button>
              {offered.length > 1 && <span className="doc-froms-acts">
                <button type="button" className="review-btn" aria-label={`Discard ${m.to}`} onClick={() => leave([m])}>Discard</button>
                <button type="button" className="review-btn" aria-label={`Keep ${m.to}`} onClick={() => keep([m])}>Keep</button>
              </span>}
            </li>
          ))}
        </ul>
        <div className="once-foot">
          <span />
          <button type="button" className="review-btn" onClick={() => leave(offered)}>{offered.length === 1 ? 'Discard' : 'Discard all'}</button>
          <button type="button" className="review-btn" data-kind="keep" onClick={() => keep(offered)}>{offered.length === 1 ? 'Keep' : 'Keep all'}</button>
        </div>
      </div>, document.body)}
    {at && (
      <AnchoredPopover label="Where this number comes from" className="doc-cite-card" onClose={() => { onPressed(null); editor.commands.focus(undefined, { scrollIntoView: false }); }}
        where={() => { const a = editor.view.coordsAtPos(at.pos), b = editor.view.coordsAtPos(at.end); return DOMRect.fromRect({ x: a.left, y: a.top, width: Math.max(0, b.left - a.left), height: a.bottom - a.top }); }}>
        <section className="doc-cited" aria-label={nameOf(now, at)}>
          <h3>From {nameOf(now, at)}</h3>
          <p>{!now ? 'Looking…' : now.gone ? 'It isn’t there any more, so this number no longer keeps up.' : now.to ? `It says ${now.to} there now.` : 'It’s the same there now. If it changes, you’ll be asked here.'}</p>
          <div className="doc-cited-acts">
            {now?.source && <button type="button" onClick={() => { onPressed(null); open(now); }}>Open {at.from.at ? 'the sheet' : 'the notebook'}</button>}
            {!viewing && now?.to && <button type="button" onClick={() => { keep([{ key: keyOf(at), to: now.to! }]); onPressed(null); }}>Change to {now.to}</button>}
            {!viewing && <button type="button" onClick={() => { editor.view.dispatch(unlinked(editor.state, at)); onPressed(null); }}>Make it plain text</button>}
          </div>
        </section>
      </AnchoredPopover>
    )}
  </>);
}
