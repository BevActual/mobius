import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DesignComment, DesignDoc } from './design-format';
import { apartId } from '../../common/basics/apart-id';

/**
 * Comments pinned on the canvas, as in Figma: the Comment tool (C) drops a pin where you click and asks for the words;
 * a pin on a frame moves with it. Pins keep their size at any zoom. Each opens to its words, to change them, resolve
 * (hidden until resolved ones are shown) or delete. Mobius can leave them too, with `"by": "mobius"`.
 */

/** Where a comment sits on the canvas, in world units. */
export function commentAt(doc: DesignDoc, c: Pick<DesignComment, 'frame' | 'x' | 'y'>): { x: number; y: number } {
  const f = c.frame ? doc.frames.find((x) => x.id === c.frame) : undefined;
  return f ? { x: f.x + c.x, y: f.y + c.y } : { x: c.x, y: c.y };
}

/** A new comment's id, not used by another. */
export function freshCommentId(doc: DesignDoc): string {
  const used = new Set((doc.comments ?? []).map((c) => c.id));
  return apartId('c', used.size + 1, used);
}

/** The comments shown: open ones, and resolved ones too when asked, in the order they were left. */
export function shownComments(doc: DesignDoc, resolved: boolean): DesignComment[] {
  return (doc.comments ?? []).filter((c) => resolved || !c.done);
}

export type CommentDraft = { frame?: string; x: number; y: number };

interface PinsProps {
  doc: DesignDoc;
  pan: { x: number; y: number };
  zoom: number;
  resolved: boolean;
  open: string | null;
  draft: CommentDraft | null;
  onOpen: (id: string | null) => void;
  onPost: (text: string) => void;
  onCancelDraft: () => void;
  onEdit: (id: string, text: string) => void;
  onResolve: (id: string, done: boolean) => void;
  onDelete: (id: string) => void;
}

export function CommentPins({ doc, pan, zoom, resolved, open, draft, onOpen, onPost, onCancelDraft, onEdit, onResolve, onDelete }: PinsProps) {
  const list = shownComments(doc, resolved);
  const screen = (w: { x: number; y: number }) => ({ left: pan.x + w.x * zoom, top: pan.y + w.y * zoom });
  return (
    <div className="design-comments" aria-label="Comments on the canvas">
      {list.map((c, i) => {
        const at = screen(commentAt(doc, c));
        const isOpen = open === c.id;
        return (
          <div key={c.id} className="design-comment" style={at} data-done={c.done || undefined} data-mobius={c.by === 'mobius' || undefined} onPointerDown={(e) => e.stopPropagation()}>
            <button type="button" className="design-comment-pin" aria-label={`Comment ${i + 1}${c.by === 'mobius' ? ' from Mobius' : ''}: ${c.text}`} aria-expanded={isOpen} onClick={() => onOpen(isOpen ? null : c.id)}>{i + 1}</button>
            {isOpen && <CommentCard comment={c} onEdit={(t) => onEdit(c.id, t)} onResolve={() => onResolve(c.id, !c.done)} onDelete={() => onDelete(c.id)} onClose={() => onOpen(null)} />}
          </div>
        );
      })}
      {draft && (
        <div className="design-comment" style={screen(commentAt(doc, draft))} onPointerDown={(e) => e.stopPropagation()}>
          <span className="design-comment-pin" aria-hidden="true">{list.length + 1}</span>
          <NewComment onPost={onPost} onCancel={onCancelDraft} />
        </div>
      )}
    </div>
  );
}

/** A pin's card opens to its right, or to its left where the page's edge or the card beside the page would cover it, and downward near the top. */
function useClearSide() {
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = card.current;
    const pin = el?.parentElement?.getBoundingClientRect();
    const page = el?.closest('.design-comments')?.getBoundingClientRect();
    if (!el || !pin || !page) return;
    const beside = el.closest('.app')?.querySelector('.dock.inspector[data-beside]:not([hidden])')?.getBoundingClientRect();
    const edge = beside && beside.width > 0 ? Math.min(page.right, beside.left) : page.right;
    const pinWide = el.parentElement!.querySelector('.design-comment-pin')!.getBoundingClientRect().width;
    const wide = el.offsetWidth + 8;
    el.toggleAttribute('data-low', pin.top - el.offsetHeight < page.top);
    el.toggleAttribute('data-left', pin.left + pinWide + wide > edge && pin.left - wide > page.left);
  });
  return card;
}

function NewComment({ onPost, onCancel }: { onPost: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const card = useClearSide();
  useEffect(() => { box.current?.focus(); }, []);
  const post = () => { if (text.trim()) onPost(text.trim()); else onCancel(); };
  return (
    <div ref={card} className="design-comment-card" role="dialog" aria-label="New comment">
      <textarea ref={box} aria-label="Comment" placeholder="Add a comment" value={text} rows={3} maxLength={4000} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); post(); } if (e.key === 'Escape') { e.preventDefault(); onCancel(); } }} />
      <div className="design-comment-actions">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn primary" disabled={!text.trim()} onClick={post}>Post</button>
      </div>
    </div>
  );
}

function CommentCard({ comment, onEdit, onResolve, onDelete, onClose }: { comment: DesignComment; onEdit: (t: string) => void; onResolve: () => void; onDelete: () => void; onClose: () => void }) {
  const [text, setText] = useState(comment.text);
  const card = useClearSide();
  useEffect(() => setText(comment.text), [comment.text]);
  const save = () => { if (text.trim() && text.trim() !== comment.text) onEdit(text.trim()); else setText(comment.text); };
  return (
    <div ref={card} className="design-comment-card" role="dialog" aria-label="Comment">
      <div className="design-comment-by">{comment.by === 'mobius' ? 'Mobius' : 'You'}{comment.done ? ' · resolved' : ''}</div>
      <textarea aria-label="Comment" value={text} rows={3} maxLength={4000} onChange={(e) => setText(e.target.value)} onBlur={save}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); (e.target as HTMLTextAreaElement).blur(); } if (e.key === 'Escape') { e.preventDefault(); setText(comment.text); onClose(); } }} />
      <div className="design-comment-actions">
        <button type="button" className="btn danger" onClick={onDelete}>Delete</button>
        <button type="button" className="btn" onClick={onResolve}>{comment.done ? 'Reopen' : 'Resolve'}</button>
      </div>
    </div>
  );
}

/** The inspector's list of comments (nothing picked): each opens its pin; resolved ones can be shown. */
export function CommentList({ doc, resolved, onResolved, onOpen }: { doc: DesignDoc; resolved: boolean; onResolved: (on: boolean) => void; onOpen: (id: string) => void }) {
  const all = doc.comments ?? [];
  if (all.length === 0) return <p className="design-hint">No comments yet. Press C, then click where one should go.</p>;
  const done = all.filter((c) => c.done).length;
  const list = shownComments(doc, resolved);
  return (
    <>
      <ul className="design-comment-list" aria-label="Comments">
        {list.map((c, i) => (
          <li key={c.id}>
            <button type="button" data-done={c.done || undefined} onClick={() => onOpen(c.id)}>
              <span className="design-comment-num" data-mobius={c.by === 'mobius' || undefined}>{i + 1}</span>
              <span className="design-comment-text">{c.text}</span>
            </button>
          </li>
        ))}
      </ul>
      {done > 0 && <button type="button" className="btn" aria-pressed={resolved} onClick={() => onResolved(!resolved)}>{resolved ? 'Hide resolved' : `Show resolved (${done})`}</button>}
    </>
  );
}
