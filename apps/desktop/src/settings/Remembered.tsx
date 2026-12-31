import { useCallback, useEffect, useRef, useState } from 'react';
import type { MemoryCategory, MemoryItem } from '@mobius/shared';
import type { Item } from '../mobius/conversation';
import { createPortal } from 'react-dom';
import { ContextMenu } from '../common/basics/ContextMenu';
import { LoadingRows } from '../apps/notes/knowledge/Wiki';
import { askWhy, setAskWhy } from '../review/review-learn';
import { UndoToast } from '../ui';
import '../apps/notes/knowledge/knowledge.css';

/** The kinds of things Mobius remembers. */
export const MEMORY_KINDS: { id: MemoryCategory; name: string }[] = [
  { id: 'you', name: 'About you' },
  { id: 'prefs', name: 'Preferences' },
  { id: 'work', name: 'Projects' },
  { id: 'people', name: 'People' },
  { id: 'skills', name: 'Learned skills' },
];

/** A line's kind; a line from an older memory.md without one counts as About you, so it is never hidden. */
const kindOf = (m: MemoryItem): MemoryCategory => (MEMORY_KINDS.some((k) => k.id === m.category) ? m.category : 'you');

/**
 * What Mobius remembers, in Settings: short facts by kind, each to change, share or forget, with what it learned by
 * itself waiting first until it is kept. The same memory.md Mobius reads before every reply. A line can be shared with
 * the pages others see, where it waits like any other suggested change.
 */
export function Remembered({ asking = [], onAnswer }: { asking?: readonly Item[] | undefined; onAnswer?: ((requestId: number, approve: boolean) => void) | undefined }) {
  const [why, setWhy] = useState(askWhy);
  useEffect(() => { const sync = () => setWhy(askWhy()); window.addEventListener('mobius:ask-why-changed', sync); return () => window.removeEventListener('mobius:ask-why-changed', sync); }, []);
  const api = window.mobius.memory;
  const [loadedItems, setItems] = useState<MemoryItem[] | null>(null);
  const items = loadedItems ?? [];
  const addRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<MemoryCategory>('you');
  const [editing, setEditing] = useState<{ old: string; text: string; category: MemoryCategory } | null>(null);
  // What Mobius would like to remember waits here too, as it waits in the conversation.
  const waiting = asking.filter((i): i is Extract<Item, { kind: 'tool' }> => i.kind === 'tool' && i.name === 'memory.remember' && i.status === 'waiting' && i.requestId !== undefined);
  const [undo, setUndo] = useState<{ label: string; run: () => Promise<unknown> } | null>(null);
  const [adding, setAdding] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ text: string; x: number; y: number } | null>(null);
  const load = useCallback(async () => { setItems(await api?.items().catch(() => []) ?? []); }, [api]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => api?.onChange(() => void load()), [api, load]);
  // The keyboard moves line to line, and stays in the list when a line is kept, forgotten or edited.
  const page = useRef<HTMLElement>(null);
  const lineEls = () => [...(page.current?.querySelectorAll<HTMLElement>('.wiki-line[data-line]') ?? [])];
  const focusLine = (text: string | null) => window.requestAnimationFrame(() => { if (text !== null) lineEls().find((el) => el.dataset.line === text)?.focus(); });
  /** The line next to this one (after it, or before at the end), when the keyboard is on this one. */
  const besideIfFocused = (text: string) => {
    const rows = lineEls();
    const at = rows.findIndex((el) => el.dataset.line === text);
    if (at < 0 || !rows[at]!.contains(document.activeElement)) return null;
    return (rows[at + 1] ?? rows[at - 1])?.dataset.line ?? null;
  };
  if (!api) return <p className="srow-text">Memory is not available here.</p>;
  const done = async (r: { ok: boolean; error?: string } | undefined, next: { label: string; run: () => Promise<unknown> } | null) => {
    if (r && !r.ok) { setProblem(r.error ?? 'That could not be done.'); return; }
    setProblem(null); setUndo(next); await load();
  };
  const keep = (m: MemoryItem) => { const to = besideIfFocused(m.text); return api.keep?.(m.text, true).then((r) => done(r, { label: `Kept “${m.text}”.`, run: () => api.keep!(m.text, false) })).then(() => focusLine(to)); };
  const notTrue = (m: MemoryItem) => { const to = besideIfFocused(m.text); return api.forget(m.text).then((r) => done(r, { label: `Forgot “${m.text}”.`, run: () => api.restore!(m.text, m.category, m.source) })).then(() => focusLine(to)); };
  const share = async (m: MemoryItem) => {
    const r = await window.mobius.wiki?.offer?.('your knowledge', m.text).catch(() => null);
    if (!r || ('ok' in r && r.ok === false)) { setProblem('That line could not be shared.'); return; }
    setUndo({ label: `Shared “${m.text}”. It waits in Notes, under Suggested changes, until it is kept.`, run: async () => { if ('id' in r) await window.mobius.wiki?.declineChange?.(r.id); } });
  };
  const learned = items.filter((m) => m.learned);
  // Every learned line at once, as the Changes card keeps all; one Undo puts them all back.
  const keepAll = async (these: readonly MemoryItem[]) => {
    for (const m of these) { const r = await api.keep?.(m.text, true); if (r && !r.ok) { setProblem(r.error ?? 'That could not be kept.'); break; } }
    await done(undefined, { label: `Kept ${these.length} lines.`, run: () => Promise.all(these.map((m) => api.keep!(m.text, false))) });
  };
  const notTrueAll = async (these: readonly MemoryItem[]) => {
    for (const m of these) { const r = await api.forget(m.text); if (r && !r.ok) { setProblem(r.error ?? 'That could not be forgotten.'); break; } }
    await done(undefined, { label: `Forgot ${these.length} lines.`, run: () => Promise.all(these.map((m) => api.restore!(m.text, m.category, m.source))) });
  };
  const forget = (m: MemoryItem) => { const to = besideIfFocused(m.text); return api.forget(m.text).then((r) => done(r, { label: `Forgot “${m.text}”.`, run: () => api.restore!(m.text, m.category, m.source) })).then(() => focusLine(to)); };
  const saveLine = async () => {
    if (!editing) return;
    const now = editing.text.trim() || editing.old;
    await done(await api.edit(editing.old, editing.text, editing.category), null);
    setEditing(null);
    focusLine(now);
  };
  // Something Mobius learned, changed before it is kept: your version is kept, and Undo puts Mobius's line back to wait.
  const keepEdited = async (m: MemoryItem) => {
    if (!editing) return;
    const now = editing.text.trim() || m.text;
    const changed = now !== m.text || editing.category !== m.category;
    const r = changed ? await api.edit(m.text, now, editing.category) : undefined;
    if (r && !r.ok) { setProblem(r.error ?? 'That could not be done.'); return; }
    const kept = await api.keep?.(now, true);
    setEditing(null);
    await done(kept, { label: `Kept “${now}”.`, run: async () => { await api.keep!(now, false); if (changed) await api.edit(now, m.text, m.category); } });
    focusLine(now);
  };
  const line = (m: MemoryItem) => (
    <li key={m.text} className="wiki-line" data-line={m.text} data-proposed={m.learned || undefined} data-editing={editing?.old === m.text || undefined} aria-label={m.learned ? `${m.text}, Mobius learned this` : m.text}
      onContextMenu={(e) => { if (editing?.old === m.text) return; e.preventDefault(); setMenu({ text: m.text, x: e.clientX, y: e.clientY }); }}
      tabIndex={editing?.old === m.text ? undefined : 0}
      onKeyDown={(e) => {
        if (editing?.old === m.text) return;
        if (e.key === 'F10' && e.shiftKey) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ text: m.text, x: r.left + 24, y: r.bottom - 4 }); return; }
        // The keys the menu shows, on the line itself: Enter edits (or keeps what Mobius learned), Delete forgets.
        if (e.target !== e.currentTarget) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const rows = lineEls();
          const to = rows[rows.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)];
          if (to) { to.focus(); to.scrollIntoView({ block: 'nearest' }); } else if (e.key === 'ArrowDown') addRef.current?.focus();
        } else if (e.key === 'Enter') { e.preventDefault(); if (m.learned) void keep(m); else setEditing({ old: m.text, text: m.text, category: m.category }); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); void (m.learned ? notTrue(m) : forget(m)); }
      }}>
      {editing?.old === m.text ? (
        <form className="wiki-edit" onSubmit={(e) => { e.preventDefault(); void (m.learned ? keepEdited(m) : saveLine()); }}>
          <input autoFocus aria-label="Line" value={editing.text} maxLength={300} onChange={(e) => setEditing({ ...editing, text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { setEditing(null); focusLine(m.text); } }} />
          <span className="kn-popup"><select aria-label="Kind" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value as MemoryCategory })}>{MEMORY_KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></span>
          <button type="button" className="review-btn" onClick={() => { setEditing(null); focusLine(m.text); }}>Cancel</button>
          <button type="submit" className="review-btn" data-kind="keep">{m.learned ? 'Keep' : 'Save'}</button>
        </form>
      ) : (
        <>
          <span className="wiki-line-body">
            <span className="wiki-line-text">{m.text}</span>
            {m.learned
              ? m.source && <span className="wiki-learned">From {m.source}</span>
              : m.source && m.source !== 'you added it' && <span className="wiki-from-line">From {m.source}</span>}
          </span>
          {m.learned ? (
            <span className="wiki-line-actions" data-always>
              <button type="button" className="review-btn" onClick={() => setEditing({ old: m.text, text: m.text, category: m.category })}>Edit</button>
              <button type="button" className="review-btn" onClick={() => void notTrue(m)}>Not true</button>
              <button type="button" className="review-btn" data-kind="keep" onClick={() => void keep(m)}>Keep</button>
            </span>
          ) : (
            <span className="wiki-line-actions">
              <button type="button" className="review-btn" onClick={() => setEditing({ old: m.text, text: m.text, category: m.category })}>Edit</button>
              <button type="button" className="review-btn" title="Offer this line to the pages others share, in Notes" onClick={() => void share(m)}>Share</button>
              <button type="button" className="review-btn" aria-label={`Forget: ${m.text}`} title="Forget this line (Del)" onClick={() => void forget(m)}>Forget</button>
            </span>
          )}
        </>
      )}
      {menu?.text === m.text && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={m.text} onClose={() => setMenu((x) => (x?.text === m.text ? null : x))} items={m.learned ? [
          { label: 'Keep', keys: 'Enter', run: () => void keep(m) },
          { action: 'rename', label: 'Edit', run: () => setEditing({ old: m.text, text: m.text, category: m.category }) },
          { label: 'Not true', keys: 'Del', run: () => void notTrue(m) },
        ] : [
          { action: 'rename', label: 'Edit', keys: 'Enter', run: () => setEditing({ old: m.text, text: m.text, category: m.category }) },
          { action: 'share', label: 'Share', run: () => void share(m) },
          // Forgetting can be undone, so it is in ink like the rest; red is for what can't be.
          { action: 'delete', label: 'Forget', separated: true, keys: 'Del', run: () => void forget(m) },
        ]} />,
        document.body,
      )}
    </li>
  );
  const asks = onAnswer ? waiting : [];
  return (
    <section ref={page} className="memory-body wiki-page" aria-label="What Mobius remembers">
      {undo && <UndoToast text={undo.label} onUndo={() => { const u = undo; setUndo(null); void u.run().then(load); }} onDismiss={() => setUndo(null)} />}
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {(asks.length > 0 || learned.length > 0) && (
        // Named for what it holds, so its count never reads as the panel's Suggested changes (offers for the pages).
        <section className="kn-group" aria-label="Mobius learned" data-waiting>
          <h2 className="kn-group-head">Mobius learned <span className="kn-badge" aria-label={`${asks.length + learned.length} waiting`}>{asks.length + learned.length}</span>
            {learned.length >= 2 && (
              <span className="kn-group-actions">
                <button type="button" className="review-btn" onClick={() => void notTrueAll(learned)}>Not true</button>
                <button type="button" className="review-btn" data-kind="keep" onClick={() => void keepAll(learned)}>Keep all</button>
              </span>
            )}
          </h2>
          {asks.map((w) => {
            const args = (w.args ?? {}) as { text?: string; source?: string };
            return (
              <div key={w.callId} className="wiki-line wiki-ask" data-proposed role="group" aria-label="Mobius would like to remember">
                <span className="wiki-line-body">
                  <span className="wiki-line-text">“{args.text ?? ''}”</span>
                  {args.source && <span className="wiki-learned">Noticed in {args.source}</span>}
                </span>
                <span className="wiki-line-actions" data-always>
                  <button type="button" className="review-btn" onClick={() => onAnswer!(w.requestId!, false)}>Don’t</button>
                  <button type="button" className="review-btn" data-kind="keep" onClick={() => onAnswer!(w.requestId!, true)}>Remember</button>
                </span>
              </div>
            );
          })}
          {learned.length > 0 && <ul className="wiki-lines" role="list" aria-label="Mobius learned">{learned.map(line)}</ul>}
        </section>
      )}
      {loadedItems === null && <LoadingRows label="What Mobius remembers" />}
      {loadedItems !== null && items.length === 0 && asks.length === 0 && (
        <p className="srow-text">Nothing yet. When Mobius learns something worth keeping, such as a preference you mention or why you discarded a change, it shows here.</p>
      )}
      {MEMORY_KINDS.map((k) => {
        const these = items.filter((m) => !m.learned && kindOf(m) === k.id);
        if (these.length === 0) return null;
        return (
          <section key={k.id} className="kn-group" aria-label={k.name}>
            <h2 className="kn-group-head">{k.name} <span className="kn-badge">{these.length}</span>
              <button type="button" className="kn-group-add" aria-label={`Add to ${k.name}`} title={`Add to ${k.name}`} onClick={() => { setKind(k.id); addRef.current?.focus(); }}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg></button>
            </h2>
            <ul className="wiki-lines" role="list" aria-label={k.name}>{these.map(line)}</ul>
          </section>
        );
      })}
      <form className="wiki-add" onSubmit={(e) => { e.preventDefault(); const t = adding.trim(); if (!t) return; void api.add(t, kind).then((r) => done(r, null)).then(() => setAdding('')); }}>
        <span className="wiki-add-plus" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M10 4v12M4 10h12" /></svg></span>
        <input ref={addRef} aria-label="Add a line" placeholder="Add how you work, in one line" value={adding} maxLength={300} onChange={(e) => setAdding(e.target.value)} />
        <span className="kn-popup"><select aria-label="Kind of line" value={kind} onChange={(e) => setKind(e.target.value as MemoryCategory)}>{MEMORY_KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></span>
        {adding.trim() && <button type="submit" className="review-btn" data-kind="keep">Add</button>}
      </form>
      <label className="memory-ask">
        <input type="checkbox" checked={why} onChange={(e) => { setAskWhy(e.target.checked); setWhy(e.target.checked); }} />
        Ask why when I discard a change, and remember what I say
      </label>
      <p className="srow-text memory-where">Kept in memory.md in the data folder, as plain text you can edit.</p>
    </section>
  );
}
