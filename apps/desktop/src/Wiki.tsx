import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isNotesFailure, type MemoryCategory, type MemoryItem, type NoteHit, type WikiChange, type WikiVersion } from '@mobius/shared';
import type { NotesState } from './useNotes';
import type { Item } from './conversation';
import { createPortal } from 'react-dom';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { SharedMark, useFolderSharing, useSharedChanges, whenWords } from './folder-sharing';
import { trashLeft } from './NotesSidebar';
import { EmptyState } from './EmptyState';
import { SideNew } from './SideNew';
import { PanelTab, UndoToast } from './ui';
import { linkedFrom } from './note-links';
import { relativeTime } from './relative-time';
import { DocEditor, type DocBarOwn } from './Docs';
import { AddInfoBox, InfoBox } from './KnowledgeInfoBox';
import { wantedPages } from './wiki-links';
import { DraftBar } from './KnowledgeDrafts';
import { CONTENTS_FROM, DRAFTS, PAGE_KINDS, checkPrompt, draftPrompt, isoDay, joinPage, kindInfo, newHead, pageSections, splitPage, wikipediaPrompt, type PageHead } from './knowledge-page';
import { dayLabel, nearDayLabel, timeLabel } from './dates';
import { diffCounts, diffLines } from './line-diff';
import { readable } from './knowledge-lines';
import { PAGE_TEMPLATES, firstMention, linkMention, pageGraph, recentChanges, templateText } from './knowledge-view';
import './knowledge.css';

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

/** Where the Wiki is: your own How I work page, the changes waiting for this wiki, or one of its pages. */
export type WikiPlace = { kind: 'mine' } | { kind: 'shared' } | { kind: 'page' } | { kind: 'recent' } | { kind: 'graph' } | { kind: 'of'; of: string } | { kind: 'wanted' } | { kind: 'drafts' };

/** The changes offered to the wiki, kept here so the sidebar can count them and the page can act on them. */
export function useWikiIncoming() {
  const api = window.mobius.wiki;
  const [waiting, setWaiting] = useState<WikiChange[]>([]);
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    const got = await api?.incoming?.().catch(() => null);
    setWaiting(Array.isArray(got) ? got : []);
    setLoaded(true);
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => api?.onChanged(() => void load()), [api, load]);
  return { waiting, loaded, load };
}
export type WikiIncoming = ReturnType<typeof useWikiIncoming>;

/** What Mobius learned about the person and they have not kept yet, for the Inbox on Home ("Remember this?"). */
export function useLearnedMemory(): MemoryItem[] {
  const api = window.mobius.memory;
  const [learned, setLearned] = useState<MemoryItem[]>([]);
  const load = useCallback(async () => {
    const got = await api?.items().catch(() => null);
    setLearned(Array.isArray(got) ? got.filter((m) => m.learned) : []);
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => api?.onChange(() => void load()), [api, load]);
  return learned;
}

export function WikiSidebar({ wiki, place, onPlace, incoming, pin }: { wiki: NotesState; place: WikiPlace; onPlace: (p: WikiPlace) => void; incoming: WikiIncoming; pin?: ReactNode }) {
  const [naming, setNaming] = useState(false);
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const [template, setTemplate] = useState('blank');
  // Search reads inside the pages too (as Obsidian and Notion do): what the titles don't match, the text may.
  const [hits, setHits] = useState<NoteHit[] | null>(null);
  useEffect(() => {
    if (!query.trim()) { setHits(null); return undefined; }
    let live = true;
    const t = window.setTimeout(() => void wiki.search(query).then((h) => { if (live) setHits(h); }), 150);
    return () => { live = false; window.clearTimeout(t); };
  }, [query, wiki.search, wiki.notebooks]);
  // A page's menu (right-click, or Shift+F10 on its row): open it, move it to another folder, or move it to the Trash.
  const [menu, setMenu] = useState<{ x: number; y: number; path: string; title: string } | null>(null);
  // A section is a folder of wiki/: shared with people, it is a team's wiki (its pages sync and are written together).
  const sharing = useFolderSharing();
  const [sectionMenu, setSectionMenu] = useState<{ x: number; y: number; name: string } | null>(null);
  const [trashMenu, setTrashMenu] = useState<{ x: number; y: number; id: string; title: string } | null>(null);
  const [emptying, setEmptying] = useState(false);
  const now = Date.now();
  // A project's memory page belongs to its project (Projects reads it by name): it is not moved or deleted from here.
  const ownedByProject = (path: string) => path.split('/')[0] === 'Projects';
  const nav = useRef<HTMLElement>(null);
  /** Into the Trash, then focus goes to the row after it (or before), so the keyboard stays in the list. */
  const trashPage = (path: string) => {
    const rows = [...(nav.current?.querySelectorAll<HTMLButtonElement>('button.list-row[data-path]') ?? [])];
    const at = rows.findIndex((b) => b.dataset.path === path);
    const near = (rows[at + 1] ?? rows[at - 1])?.dataset.path;
    void wiki.trash?.(path).then(() => { if (near) requestAnimationFrame(() => nav.current?.querySelector<HTMLButtonElement>(`button.list-row[data-path="${CSS.escape(near)}"]`)?.focus()); });
  };
  const create = async () => {
    const name = title.trim() || 'New page';
    if (!wiki.notebooks.some((n) => n.name === 'Pages')) await wiki.createNotebook('Pages');
    const body = templateText(template, name, new Date());
    await wiki.createPage('Pages', name, body || undefined);
    setNaming(false); setTitle(''); setTemplate('blank'); onPlace({ kind: 'page' });
  };
  const wanted = useMemo(() => wantedPages(wiki.notebooks).length, [wiki.notebooks]);
  const kinds = useMemo(() => PAGE_KINDS.map((k) => ({ ...k, count: wiki.notebooks.reduce((n, nb) => n + (nb.name === DRAFTS ? 0 : nb.pages.filter((pg) => pg.kind === k.id).length), 0) })).filter((k) => k.count > 0), [wiki.notebooks]);
  const row = (label: string, current: boolean, onClick: () => void, count?: number) => (
    <li>
      <button type="button" className="list-row" aria-current={current ? 'page' : undefined} onClick={onClick}>
        <span className="list-name">{label}</span>
        {count ? <span className="list-count">{count}</span> : null}
      </button>
    </li>
  );
  return (
    <aside className="side wiki-side" aria-label="Knowledge">
      <div className="side-head">
        <span className="side-title">Knowledge</span>
        {pin && <span className="side-actions">{pin}</span>}
      </div>
      {/* New first, then Search, then the places and the pages: the order every app's sidebar has. */}
      <SideNew item="page" onNew={() => setNaming(true)} />
      <input className="side-search" type="search" aria-label="Search knowledge" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
      {naming && (
        <form className="notes-name" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <input autoFocus aria-label="Page title" placeholder="Page title" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(false); }} />
          {/* What the page starts with, as Notion's templates: Blank, or a page already laid out for a person, a meeting, a how-to or a decision. */}
          <div className="kn-templates" role="radiogroup" aria-label="Start from">
            {PAGE_TEMPLATES.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={template === t.id} className="kn-template" onClick={() => setTemplate(t.id)}>{t.name}</button>
            ))}
          </div>
        </form>
      )}
      <nav className="task-lists" aria-label="Knowledge">
        <ul role="list">
          {row('How I work', place.kind === 'mine', () => onPlace({ kind: 'mine' }))}
          {row('From Mobius', place.kind === 'drafts', () => onPlace({ kind: 'drafts' }), wiki.notebooks.find((nb) => nb.name === DRAFTS)?.pages.length)}
          {row('Suggested changes', place.kind === 'shared', () => onPlace({ kind: 'shared' }), incoming.waiting.length)}
          {row('Recent changes', place.kind === 'recent', () => onPlace({ kind: 'recent' }))}
          {row('Graph', place.kind === 'graph', () => onPlace({ kind: 'graph' }))}
          {/* As Wikipedia's Random article: another of your pages, for rediscovering what you wrote. */}
          {randomPick(wiki.notebooks, wiki.page?.path ?? null) && row('Random page', false, () => {
            const pg = randomPick(wiki.notebooks, wiki.page?.path ?? null);
            if (pg) { void wiki.open(pg.path, pg.title); onPlace({ kind: 'page' }); }
          })}
          {wanted > 0 && row('Wanted pages', place.kind === 'wanted', () => onPlace({ kind: 'wanted' }), wanted)}
        </ul>
      </nav>
      {/* As Wikipedia's categories: the pages about people, organisations, projects…, once any page says what it is about. */}
      {kinds.length > 0 && (
        <nav className="task-lists kn-kinds" aria-label="Kinds">
          <h2 className="kn-side-heading">By kind</h2>
          <ul role="list">
            {kinds.map((k) => row(k.plural, place.kind === 'of' && place.of === k.id, () => onPlace({ kind: 'of', of: k.id }), k.count))}
          </ul>
        </nav>
      )}
      <nav className="task-lists wiki-pages" aria-label="Pages" ref={nav}>
        {sections(wiki.notebooks, query).map((nb) => (
          <section key={nb.name} className="kn-side-section" aria-label={nb.name}>
            <h2 className="kn-side-heading kn-side-shared" onContextMenu={(e) => { if (sharing.entries(`wiki/${nb.name}`).length === 0) return; e.preventDefault(); setSectionMenu({ x: e.clientX, y: e.clientY, name: nb.name }); }}>
              <span>{nb.name}</span>
              {sharing.sharedAt(`wiki/${nb.name}`) && <SharedMark share={sharing.sharedAt(`wiki/${nb.name}`)!} />}
              {sharing.entries(`wiki/${nb.name}`).length > 0 && (
                <button type="button" className="strip-btn" aria-label={`Section options for ${nb.name}`} title="Share this section with people" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setSectionMenu({ x: r.left, y: r.bottom, name: nb.name }); }}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h.01M10 10h.01M15 10h.01" /></svg>
                </button>
              )}
            </h2>
            <ul role="list">
              {nb.pages.map((pg) => (
                <li key={pg.path}>
                  <button type="button" className="list-row" data-path={pg.path} aria-current={place.kind === 'page' && wiki.page?.path === pg.path ? 'page' : undefined} onClick={() => { void wiki.open(pg.path, pg.title); onPlace({ kind: 'page' }); }}
                    onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, path: pg.path, title: pg.title }); }}
                    onKeyDown={(e) => {
                      if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') { e.preventDefault(); const b = e.currentTarget.getBoundingClientRect(); setMenu({ x: b.left + 16, y: b.bottom, path: pg.path, title: pg.title }); }
                      else if (e.key === 'Delete' && wiki.trash && !ownedByProject(pg.path)) { e.preventDefault(); trashPage(pg.path); }
                    }}>
                    <span className="list-name">{pg.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {hits !== null && (() => {
          // Pages whose title already matched are listed above; here is only where the words are in the text.
          const titled = new Set(sections(wiki.notebooks, query).flatMap((nb) => nb.pages.map((pg) => pg.path)));
          const inText = hits.filter((h) => !titled.has(h.path));
          const none = titled.size === 0 && inText.length === 0;
          if (inText.length === 0 && !none) return null;
          return (
            <section className="kn-side-section" aria-label="In the text">
              <h2 className="kn-side-heading">In the text</h2>
              <ul role="list">
                {none && <li className="side-empty">No page mentions “{query.trim()}”.</li>}
                {inText.map((h) => (
                  <li key={h.path}>
                    <button type="button" className="list-row kn-hit" data-path={h.path} aria-current={place.kind === 'page' && wiki.page?.path === h.path ? 'page' : undefined} onClick={() => { void wiki.open(h.path, h.title); onPlace({ kind: 'page' }); }}>
                      <span className="list-name">{h.title}</span>
                      {h.line && <span className="kn-hit-line">{marked(h.line, query)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })()}
        {/* The Trash, as in Notes: pages deleted here wait 30 days, to put back or delete for good. */}
        {wiki.trashed.length > 0 && (
          <section className="kn-side-section" aria-label="Trash">
            <h2 className="kn-side-heading kn-trash-head">
              <span>Trash</span>
              {emptying ? (
                <button type="button" autoFocus className="note-delete confirm" aria-label="Confirm empty Trash" onClick={() => { setEmptying(false); void wiki.forget(null); }} onBlur={() => setEmptying(false)} onKeyDown={(e) => { if (e.key === 'Escape') setEmptying(false); }}>Empty</button>
              ) : (
                <button type="button" className="strip-btn" aria-label="Empty Trash" title="Empty Trash" onClick={() => setEmptying(true)}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6h11M8 6V4.5h4V6M6 6l.8 10h6.4L14 6" /></svg>
                </button>
              )}
            </h2>
            <ul role="list">
              {wiki.trashed.map((item) => (
                <li key={item.id}>
                  <button type="button" className="list-row kn-trashed" aria-label={`${item.title}, in the Trash, ${trashLeft(item.deletedMs, now).toLowerCase()}`}
                    onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setTrashMenu({ x: b.left + 16, y: b.bottom, id: item.id, title: item.title }); }}
                    onContextMenu={(e) => { e.preventDefault(); setTrashMenu({ x: e.clientX, y: e.clientY, id: item.id, title: item.title }); }}>
                    <span className="list-name">{item.title}</span>
                    <span className="list-count">{trashLeft(item.deletedMs, now)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </nav>
      {/* An open page shows its own Undo (in the editor); elsewhere in Knowledge it shows here. */}
      {wiki.justTrashed && place.kind !== 'page' && createPortal(
        <UndoToast text={wiki.justTrashed.text} onUndo={() => void wiki.restore(wiki.justTrashed!.id)} onDismiss={wiki.clearJustTrashed} />,
        document.body,
      )}
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={menu.title} onClose={() => setMenu(null)} items={([
          { action: 'open', run: () => { void wiki.open(menu.path, menu.title); onPlace({ kind: 'page' }); } },
          ...(ownedByProject(menu.path) ? [] : [
            ...wiki.notebooks.filter((nb) => nb.name !== menu.path.split('/')[0] && nb.name !== 'Projects').map((nb, i) => ({ action: 'move', label: `Move to ${nb.name}`, separated: i === 0, run: () => void wiki.move?.(menu.path, nb.name) })),
            { action: 'delete', label: 'Move to Trash', keys: 'Del', danger: true, separated: true, run: () => trashPage(menu.path) },
          ]),
          ...sharing.fileEntries(`wiki/${menu.path}`),
        ] as ContextMenuItem[])} />,
        document.body,
      )}
      {sectionMenu && createPortal(
        <ContextMenu x={sectionMenu.x} y={sectionMenu.y} label={sectionMenu.name} onClose={() => setSectionMenu(null)} items={sharing.entries(`wiki/${sectionMenu.name}`).map((e) => ({ ...e, separated: false })) as ContextMenuItem[]} />,
        document.body,
      )}
      {sharing.problem && <p className="field-error" role="alert">{sharing.problem} <button type="button" className="review-btn" onClick={sharing.clearProblem}>OK</button></p>}
      {sharing.dialogs}
      {trashMenu && createPortal(
        <ContextMenu x={trashMenu.x} y={trashMenu.y} label={trashMenu.title} onClose={() => setTrashMenu(null)} items={([
          { action: 'undo', label: 'Put back', run: () => { void wiki.restore(trashMenu.id); onPlace({ kind: 'page' }); } },
          { action: 'delete', label: 'Delete forever', danger: true, run: () => void wiki.forget(trashMenu.id) },
        ] as ContextMenuItem[])} />,
        document.body,
      )}
    </aside>
  );
}

/**
 * Your wiki: How I work, the page only you and your Mobius see. It is what Mobius remembers about you, from the same
 * store Mobius reads before every turn (memory.md): what Mobius learned is dashed until you Keep it, or say Not true (it is forgotten). A line can
 * be shared to this wiki, where it waits like any other change.
 */
export function HowIWork({ asking = [], onAnswer }: { asking?: readonly Item[]; onAnswer?: (requestId: number, approve: boolean) => void }) {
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
  if (!api) return <section className="skills-page empty" aria-label="How I work"><p className="note-empty">Knowledge is not available here.</p></section>;
  const done = async (r: { ok: boolean; error?: string } | undefined, next: { label: string; run: () => Promise<unknown> } | null) => {
    if (r && !r.ok) { setProblem(r.error ?? 'That could not be done.'); return; }
    setProblem(null); setUndo(next); await load();
  };
  const keep = (m: MemoryItem) => { const to = besideIfFocused(m.text); return api.keep?.(m.text, true).then((r) => done(r, { label: `Kept “${m.text}”.`, run: () => api.keep!(m.text, false) })).then(() => focusLine(to)); };
  const notTrue = (m: MemoryItem) => { const to = besideIfFocused(m.text); return api.forget(m.text).then((r) => done(r, { label: `Forgot “${m.text}”.`, run: () => api.restore!(m.text, m.category, m.source) })).then(() => focusLine(to)); };
  const share = async (m: MemoryItem) => {
    const r = await window.mobius.wiki?.offer?.('your knowledge', m.text).catch(() => null);
    if (!r || ('ok' in r && r.ok === false)) { setProblem('That line could not be shared.'); return; }
    setUndo({ label: `Shared “${m.text}” with Knowledge. It waits there until it is kept.`, run: async () => { if ('id' in r) await window.mobius.wiki?.declineChange?.(r.id); } });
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
        <form className="wiki-edit" onSubmit={(e) => { e.preventDefault(); const now = editing.text.trim() || editing.old; void api.edit(editing.old, editing.text, editing.category).then((r) => done(r, null)).then(() => { setEditing(null); focusLine(now); }); }}>
          <input autoFocus aria-label="Line" value={editing.text} maxLength={300} onChange={(e) => setEditing({ ...editing, text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { setEditing(null); focusLine(m.text); } }} />
          <span className="kn-popup"><select aria-label="Kind" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value as MemoryCategory })}>{MEMORY_KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></span>
          <button type="button" className="review-btn" onClick={() => { setEditing(null); focusLine(m.text); }}>Cancel</button>
          <button type="submit" className="review-btn" data-kind="keep">Save</button>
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
              <button type="button" className="review-btn" onClick={() => void notTrue(m)}>Not true</button>
              <button type="button" className="review-btn" data-kind="keep" onClick={() => void keep(m)}>Keep</button>
            </span>
          ) : (
            <span className="wiki-line-actions">
              <button type="button" className="review-btn" onClick={() => setEditing({ old: m.text, text: m.text, category: m.category })}>Edit</button>
              <button type="button" className="review-btn" title="Offer this line to the Knowledge others share" onClick={() => void share(m)}>Share</button>
              <button type="button" className="review-btn" aria-label={`Forget: ${m.text}`} title="Forget this line (Del)" onClick={() => void forget(m)}>Forget</button>
            </span>
          )}
        </>
      )}
      {menu?.text === m.text && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={m.text} onClose={() => setMenu((x) => (x?.text === m.text ? null : x))} items={m.learned ? [
          { label: 'Keep', keys: 'Enter', run: () => void keep(m) },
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
    <section ref={page} className="skills-page wiki-page" aria-label="How I work">
      <header className="kn-head">
        <h1>How I work</h1>
        <span className="kn-about" role="img" tabIndex={0} aria-label="Only you and your Mobius see this page. Mobius reads it before every reply." title="Only you and your Mobius see this page. Mobius reads it before every reply."><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="M10 9v4.5M10 6.6v.1" /></svg></span>
      </header>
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
      {loadedItems === null && <LoadingRows label="How I work" />}
      {loadedItems !== null && items.length === 0 && asks.length === 0 && (
        <EmptyState app="wiki" title="Nothing here yet" line="Add how you work below. What Mobius learns waits here until you keep it." label="Nothing here yet" />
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
    </section>
  );
}

/** Suggested changes to this wiki: changes offered by people, your own wiki and Mobius, each Decline / Edit first / Keep, then Undo. */
export function SharedQueue({ incoming }: { incoming: WikiIncoming }) {
  const api = window.mobius.wiki;
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [undo, setUndo] = useState<{ label: string; change: WikiChange; line: string | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!api?.incoming) return <section className="skills-page empty" aria-label="Suggested changes"><p className="note-empty">Knowledge is not available here.</p></section>;
  const keep = async (c: WikiChange, text?: string) => {
    const r = await api.keepChange!(c.id, text).catch(() => null);
    if (!r || !r.ok) { setProblem(r && !r.ok ? r.message : 'That could not be kept.'); return; }
    setEditing(null); setProblem(null);
    setUndo({ label: `Kept on ${pageName(c.page)}.`, change: c, line: r.line });
    await incoming.load();
  };
  const decline = async (c: WikiChange) => {
    const r = await api.declineChange!(c.id).catch(() => null);
    if (!r || !r.ok) { setProblem(r && !r.ok ? r.message : 'That could not be declined.'); return; }
    setUndo({ label: 'Declined.', change: c, line: null });
    await incoming.load();
  };
  const undoLast = async () => {
    if (!undo) return;
    await api.undoChange!(undo.change, undo.line).catch(() => null);
    setUndo(null);
    await incoming.load();
  };
  const at = Date.now();
  return (
    <section className="skills-page wiki-page" aria-label="Suggested changes">
      <header className="kn-head">
        <h1>Suggested changes</h1>
        <span className="kn-about" role="img" tabIndex={0} aria-label="Lines offered by people, by your own How I work and by Mobius. Nothing reaches a page until you keep it." title="Lines offered by people, by your own How I work and by Mobius. Nothing reaches a page until you keep it."><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="M10 9v4.5M10 6.6v.1" /></svg></span>
      </header>
      {undo && <UndoToast text={undo.label} onUndo={() => void undoLast()} onDismiss={() => setUndo(null)} />}
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {!incoming.loaded && <LoadingRows label="Suggested changes" />}
      {incoming.loaded && incoming.waiting.length === 0 && <EmptyState app="wiki" title="Nothing is waiting" line="When someone, or Mobius, offers a line for a page, it waits here for you." label="Nothing is waiting" />}
      {incoming.waiting.length > 0 && (
        <ul className="wiki-lines kn-changes" role="list" aria-label="Waiting">
          {incoming.waiting.map((c) => (
            <li key={c.id} className="wiki-line wiki-change" data-proposed aria-label={`From ${fromName(c.from)}: ${c.text}`}>
              {editing?.id === c.id ? (
                <form className="wiki-edit" onSubmit={(e) => { e.preventDefault(); void keep(c, editing.text); }}>
                  <input autoFocus aria-label="Edit the line" value={editing.text} onChange={(e) => setEditing({ id: c.id, text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); }} />
                  <button type="button" className="review-btn" onClick={() => setEditing(null)}>Cancel</button>
                  <button type="submit" className="review-btn" data-kind="keep">Keep</button>
                </form>
              ) : (
                <>
                  <span className="wiki-line-body">
                    <span className="wiki-from">From {fromName(c.from)} · for {pageName(c.page)}{c.whenMs ? ` · ${relativeTime(c.whenMs, at)}` : ''}</span>
                    <span className="wiki-line-text">{c.text}</span>
                  </span>
                  <span className="wiki-line-actions" data-always>
                    <button type="button" className="review-btn" onClick={() => void decline(c)}>Decline</button>
                    <button type="button" className="review-btn" onClick={() => setEditing({ id: c.id, text: c.text })}>Edit first</button>
                    <button type="button" className="review-btn" data-kind="keep" onClick={() => void keep(c)}>Keep</button>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** While something loads: grey bars the shape of the rows that are coming, never a spinner. */
/** A page at random from the person's own sections (not Mobius's drafts), never the one open now. */
export function randomPick(notebooks: NotesState['notebooks'], open: string | null, pick: (n: number) => number = (n) => Math.floor(Math.random() * n)): { path: string; title: string } | null {
  const pages = notebooks.filter((nb) => nb.name !== DRAFTS).flatMap((nb) => nb.pages).filter((pg) => pg.path !== open);
  return pages.length ? pages[Math.min(pages.length - 1, pick(pages.length))]! : null;
}

function LoadingRows({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div className="kn-loading" role="status" aria-label={`Loading ${label}`}>
      {Array.from({ length: rows }, (_, i) => <span key={i} className="kn-loading-bar" style={{ width: `${[72, 54, 64, 46][i % 4]}%` }} />)}
    </div>
  );
}

/** The sidebar's sections: Pages first, then each project's memory, then what is shared, then any other folder. Empty ones are left out. */
function sections(notebooks: NotesState['notebooks'], query = ''): NotesState['notebooks'] {
  const order = ['Pages', 'Projects', 'Shared'];
  const rank = (name: string) => { const i = order.indexOf(name); return i < 0 ? order.length : i; };
  const q = query.trim().toLowerCase();
  return notebooks
    .map((nb) => (q ? { ...nb, pages: nb.pages.filter((pg) => pg.title.toLowerCase().includes(q)) } : nb))
    // Mobius's drafts wait under From Mobius, not among the pages.
    .filter((nb) => nb.pages.length > 0 && nb.name !== DRAFTS)
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

/** A Markdown line as it reads: links as their words, no list marks, emphasis or code ticks. */
const plainLine = (line: string) => line.replace(/^[#>\-*+\s]+/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '');

/** A found line with the words searched for marked, as search results everywhere show them. */
function marked(line: string, query: string): ReactNode {
  const q = query.trim().toLowerCase();
  const at = q ? line.toLowerCase().indexOf(q) : -1;
  if (at < 0) return line;
  // A long line is cut to show the match, not its start.
  const from = Math.max(0, at - 24);
  return <>{from > 0 ? '…' : ''}{line.slice(from, at)}<mark>{line.slice(at, at + q.length)}</mark>{line.slice(at + q.length)}</>;
}

const pageName = (path: string) => path.split('/').pop()?.replace(/\.md$/, '') ?? path;

const CHECK_ICON = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5 8 14.5 16 5.5" /><path d="M3.5 3.5h6M3.5 6.5h3" /></svg>;
/**
 * A Knowledge page: the shared document editor, with Versions as one more button at the end of its toolbar. Versions
 * opens in place of the page, as History does in Docs and Notes.
 */
export function WikiPage({ wiki, autoFocus, busy, onAsk }: { wiki: NotesState; autoFocus: boolean; busy: boolean; /** Sends Mobius a request about the open page, with the page attached. */ onAsk?: (prompt: string) => void }) {
  const path = wiki.page?.path ?? null;
  const [open, setOpen] = useState(false);
  // The last version put back, so it can be undone: the page as it was, and when the version was from.
  const [putBack, setPutBack] = useState<{ was: string; label: string } | null>(null);
  useEffect(() => { setOpen(false); setPutBack(null); }, [path]);
  const canLook = Boolean(path && window.mobius.wiki?.versions);
  const button = canLook ? (
    <button type="button" className="doc-tool" aria-label="Versions" aria-pressed={open} title="Versions" onClick={() => setOpen((o) => !o)}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10a6 6 0 1 0 1.8-4.3M4 4v3.5h3.5M10 6.5V10l2.5 1.5" /></svg>
    </button>
  ) : null;
  // A page about one thing keeps its kind and info box in front matter: the editor shows the rest, and the box sits
  // beside it. What the editor writes is put back under the same front matter.
  const { head, body } = useMemo(() => splitPage(wiki.text), [wiki.text]);
  const live = useRef({ wiki, head });
  live.current = { wiki, head };
  const shown = useMemo<NotesState>(() => (head ? { ...wiki, text: body, edit: (text: string) => live.current.wiki.edit(joinPage(live.current.head, text)) } : wiki), [wiki, head, body]);
  const setHead = (next: PageHead | null) => { const now = splitPage(live.current.wiki.text); live.current.wiki.edit(joinPage(next, now.body)); };
  const title = /^#\s+(.+)$/m.exec(body)?.[1]?.trim() || wiki.page?.title || '';
  const sections = useMemo(() => pageSections(body), [body]);
  // Check against sources: Mobius re-reads the page's numbered sources and offers its fixes, dashed until kept.
  const check = path && onAsk ? (
    <button type="button" className="doc-tool" aria-label="Check against sources" title="Check against sources: Mobius re-reads each source and offers fixes" disabled={busy} onClick={() => onAsk(checkPrompt(`wiki/${path}`, isoDay(new Date())))}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5 8 14.5 16 5.5" /><path d="M3.5 3.5h6M3.5 6.5h3" /></svg>
    </button>
  ) : null;
  const tools = <>{path && !head && <AddInfoBox onAdd={(k) => setHead(newHead(k))} />}{check}{button}</>;
  // The same three in the one-row bar: the check beside Style, an info box under Add, Versions under the page's name.
  const barOwn: DocBarOwn = {
    app: 'wiki',
    tools: path && onAsk ? [{ label: 'Check against sources', title: 'Check against sources: Mobius re-reads each source and offers fixes', icon: CHECK_ICON, disabled: busy, run: () => onAsk(checkPrompt(`wiki/${path}`, isoDay(new Date()))) }] : [],
    add: path && !head ? PAGE_KINDS.map((k, i) => ({ label: `Info box: ${k.name}`, separated: i === 0, run: () => setHead(newHead(k.id)) })) : [],
    name: canLook ? [{ label: 'Versions', checked: open, run: () => setOpen((o) => !o) }] : [],
  };
  return (
    <div className="wiki-doc" data-draft={path?.startsWith(`${DRAFTS}/`) || undefined}>
      {path?.startsWith(`${DRAFTS}/`) && <DraftBar wiki={wiki} path={path} />}
      <DocEditor docs={shown} autoFocus={autoFocus} busy={busy} toolbarEnd={tools} barOwn={barOwn} inFrame flush besidePage={(head && head.kind !== undefined) || sections.length >= CONTENTS_FROM ? (
        <div className="kn-beside">
          {head && head.kind !== undefined && <InfoBox title={title} head={head} onChange={setHead} />}
          {sections.length >= CONTENTS_FROM && <PageContents sections={sections} />}
        </div>
      ) : null} afterPage={<><LastChangedBy path={path} /><LinkedFrom wiki={wiki} path={path} /><UnlinkedMentions wiki={wiki} path={path} /></>} />
      {putBack && !open && (
        <UndoToast text={`Put back the version from ${putBack.label}.`} onUndo={() => { wiki.edit(putBack.was); setPutBack(null); }} onDismiss={() => setPutBack(null)} />
      )}
      <PanelTab id="links" name="Links here"><LinksHere wiki={wiki} path={path} /></PanelTab>
      {open && path && <WikiVersions path={path} text={wiki.text} onPutBack={(v) => { setPutBack({ was: wiki.text, label: whenLabel(v.whenMs) }); wiki.edit(v.content); setOpen(false); }} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** A long page's Contents box, as Wikipedia's: its sections by level; a click brings that heading into view. */
function PageContents({ sections }: { sections: readonly { at: number; level: number; text: string }[] }) {
  const box = useRef<HTMLElement>(null);
  const go = (at: number) => {
    const heads = box.current?.closest('.doc-sheet')?.querySelectorAll<HTMLElement>('.ProseMirror :is(h2, h3, h4, h5, h6)');
    heads?.[at]?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const top = Math.min(...sections.map((x) => x.level));
  const numbers: number[] = [];
  return (
    <nav ref={box} className="kn-contents" aria-label="Contents">
      <h2 className="kn-contents-head">Contents</h2>
      <ol>
        {sections.map((x) => {
          const depth = x.level - top;
          numbers.length = depth + 1;
          numbers[depth] = (numbers[depth] ?? 0) + 1;
          for (let i = 0; i < depth; i += 1) numbers[i] ??= 1;
          return (
            <li key={x.at} style={{ paddingLeft: `calc(${depth} * var(--sp-3))` }}>
              <button type="button" onClick={() => go(x.at)}><span className="kn-contents-n">{numbers.join('.')}</span>{x.text}</button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Under a page in a section shared with people: who changed it last, and when. Nothing for a page of one's own. */
function LastChangedBy({ path }: { path: string | null }) {
  const by = useSharedChanges('wiki');
  const last = path ? by.get(`wiki/${path}`) : undefined;
  if (!last) return null;
  return <p className="kn-byline" aria-label="Last changed">Last changed by {last.name === 'You' ? 'you' : last.name} · {whenWords(last.at)}</p>;
}

/** Linked from, under a page as in Notes: the pages that link to this one; a click opens one. Nothing when none do. */
function LinkedFrom({ wiki, path }: { wiki: NotesState; path: string | null }) {
  const pages = useMemo(() => (path ? linkedFrom(wiki.notebooks, path) : []), [wiki.notebooks, path]);
  if (pages.length === 0) return null;
  return (
    <section className="note-backlinks kn-linked-from" aria-label="Linked from">
      <h2>Linked from</h2>
      <ul>
        {pages.map((pg) => (
          <li key={pg.path}>
            <button type="button" onClick={() => void wiki.open(pg.path, pg.title)}>
              <span className="note-link-title">{pg.title}</span>
              <span className="note-link-book">{pg.notebook}{pg.preview ? ` · ${pg.preview}` : ''}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Unlinked mentions, under Linked from as in Obsidian: other pages that name this page without linking to it. Link makes
 * the first mention on that page a link here, kept as it was written; Undo puts that page back.
 */
function UnlinkedMentions({ wiki, path }: { wiki: NotesState; path: string | null }) {
  const api = window.mobius.wiki;
  const title = wiki.page?.title ?? '';
  const [found, setFound] = useState<{ path: string; title: string; notebook: string; line: string }[]>([]);
  const [undo, setUndo] = useState<{ path: string; was: string; title: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const look = useCallback(async () => {
    if (!api || !path || title.trim().length < 3) { setFound([]); return; }
    const hits = (await wiki.search(title)).filter((h) => h.path !== path).slice(0, 20);
    const linked = new Set(linkedFrom(wiki.notebooks, path).map((pg) => pg.path));
    const out: typeof found = [];
    for (const h of hits) {
      if (linked.has(h.path)) continue;
      const got = await api.read(h.path).catch(() => null);
      if (!got || isNotesFailure(got)) continue;
      const at = firstMention(got.content, title);
      if (at < 0) continue;
      const start = got.content.lastIndexOf('\n', at) + 1;
      const end = got.content.indexOf('\n', at);
      out.push({ path: h.path, title: h.title, notebook: h.notebook, line: plainLine(got.content.slice(start, end < 0 ? undefined : end)) });
    }
    setFound(out);
  }, [api, path, title, wiki.search, wiki.notebooks]);
  useEffect(() => { setUndo(null); setProblem(null); }, [path]);
  useEffect(() => { const t = window.setTimeout(() => void look(), 300); return () => window.clearTimeout(t); }, [look]);
  if (!api || !path) return null;
  const link = async (from: string, name: string) => {
    const got = await api.read(from).catch(() => null);
    if (!got || isNotesFailure(got)) { setProblem(`${name} could not be read.`); return; }
    const next = linkMention(got.content, title, from, path);
    if (next === null) { await look(); return; }
    const saved = await api.save(from, next, got.modified).catch(() => null);
    if (!saved || isNotesFailure(saved)) { setProblem(`${name} changed meanwhile. Try again.`); await look(); return; }
    setProblem(null); setUndo({ path: from, was: got.content, title: name });
    setFound((f) => f.filter((x) => x.path !== from));
  };
  const undoLink = async () => {
    if (!undo) return;
    const got = await api.read(undo.path).catch(() => null);
    await api.save(undo.path, undo.was, got && !isNotesFailure(got) ? got.modified : null).catch(() => null);
    setUndo(null); await look();
  };
  if (found.length === 0 && !undo && !problem) return null;
  return (
    <section className="note-backlinks kn-mentions" aria-label="Unlinked mentions">
      <h2>Unlinked mentions</h2>
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {undo && <UndoToast text={`Linked “${title}” on ${undo.title}.`} onUndo={() => void undoLink()} onDismiss={() => setUndo(null)} />}
      <ul>
        {found.map((m) => (
          <li key={m.path} className="kn-mention">
            <button type="button" onClick={() => void wiki.open(m.path, m.title)}>
              <span className="note-link-title">{m.title}</span>
              <span className="note-link-book">{marked(m.line, title)}</span>
            </button>
            <button type="button" className="review-btn kn-mention-link" aria-label={`Link the mention on ${m.title}`} onClick={() => void link(m.path, m.title)}>Link</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Links here (right, hidden until asked for): the pages that link to this one, newest first; a click opens one. */
function LinksHere({ wiki, path }: { wiki: NotesState; path: string | null }) {
  const pages = useMemo(() => (path ? linkedFrom(wiki.notebooks, path) : []), [wiki.notebooks, path]);
  if (pages.length === 0) return <p className="wiki-links-empty">No other page links here yet.</p>;
  return (
    <ul className="wiki-links" aria-label="Pages that link here">
      {pages.map((pg) => (
        <li key={pg.path}>
          <button type="button" onClick={() => void wiki.open(pg.path, pg.title)}>
            <span className="wiki-link-title">{pg.title}</span>
            <span className="wiki-link-book">{pg.notebook}{pg.preview ? ` · ${pg.preview}` : ''}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * A page's earlier versions, from the workspace checkpoints, newest first under their day. The chosen one is shown as
 * what putting it back would change: lines that come back, and lines that go.
 */
function WikiVersions({ path, text, onPutBack, onClose }: { path: string; text: string; onPutBack: (version: WikiVersion) => void; onClose: () => void }) {
  const [versions, setVersions] = useState<WikiVersion[] | null>(null);
  const [shown, setShown] = useState<WikiVersion | null>(null);
  useEffect(() => {
    let live = true;
    void window.mobius.wiki?.versions?.(path).then((v) => { if (live) setVersions(Array.isArray(v) ? v : []); }).catch(() => { if (live) setVersions([]); });
    return () => { live = false; };
  }, [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const now = Date.now();
  const days: { day: string; versions: WikiVersion[] }[] = [];
  for (const v of versions ?? []) {
    const day = nearDayLabel(v.whenMs, now) ?? dayLabel(v.whenMs, { weekday: 'long', now });
    const last = days[days.length - 1];
    if (last?.day === day) last.versions.push(v); else days.push({ day, versions: [v] });
  }
  const lines = shown ? diffLines(text, shown.content) : [];
  const counts = diffCounts(lines);
  return (
    <section className="kn-versions" aria-label="Versions">
      <header className="kn-versions-head">
        <h2>Versions</h2>
        <button type="button" className="btn" onClick={onClose}>Done</button>
      </header>
      <div className="kn-versions-body">
        <nav className="kn-versions-list" aria-label="Earlier versions">
          {versions === null && <LoadingRows label="Versions" rows={3} />}
          {versions?.length === 0 && <p className="note-empty">No earlier versions yet. A version is kept each time Mobius starts a turn.</p>}
          {days.map((d) => (
            <div key={d.day} className="kn-versions-day">
              <h3 className="kn-side-heading">{d.day}</h3>
              <ul role="list">
                {d.versions.map((v) => (
                  <li key={v.checkpoint}>
                    <button type="button" className="list-row" aria-current={shown?.checkpoint === v.checkpoint ? 'true' : undefined} onClick={() => setShown(v)}>
                      <span className="list-name">{timeLabel(v.whenMs)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="kn-version">
          {!shown && versions && versions.length > 0 && <p className="note-empty">Choose a version to see how it differs from the page now.</p>}
          {shown && (
            <>
              <div className="kn-version-bar">
                <span className="kn-version-sum">{summary(counts)} You can undo it afterwards.</span>
                <button type="button" className="btn primary" onClick={() => onPutBack(shown)}>Put this version back</button>
              </div>
              <div className="kn-diff" aria-label="That version" role="document">
                {lines.map((l, i) => { const r = readable(l.text); return <div key={i} className="kn-diff-line" data-kind={l.kind} data-block={r.block}><span className="kn-diff-mark" aria-hidden="true">{l.kind === 'added' ? '+' : l.kind === 'removed' ? '−' : ''}</span><span className="kn-diff-text">{r.text || ' '}</span></div>; })}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/** "Today, 10:06 PM" or "12 Nov, 10:06 PM": when a version is from. */
function whenLabel(ms: number): string {
  return `${nearDayLabel(ms) ?? dayLabel(ms)}, ${timeLabel(ms)}`;
}

/** What putting a version back changes, in words: "1 line comes back, 1 line goes". */
function summary({ added, removed }: { added: number; removed: number }): string {
  const parts = [
    added ? `${added} ${added === 1 ? 'line comes' : 'lines come'} back` : '',
    removed ? `${removed} ${removed === 1 ? 'line goes' : 'lines go'}` : '',
  ].filter(Boolean);
  return parts.length ? `${parts.join(', ')}.` : 'The same as the page now.';
}

/** Who offered a change, in today's words: lines shared before Knowledge was renamed say they came from "your wiki". */
function fromName(from: string): string {
  return from === 'your wiki' ? 'your knowledge' : from;
}

/** Recent changes, as Wikipedia's: every page by when it last changed, newest first, under its day. A click opens one. */
export function RecentChanges({ wiki, onOpen }: { wiki: NotesState; onOpen: (path: string, title: string) => void }) {
  const days = useMemo(() => recentChanges(wiki.notebooks, new Date()), [wiki.notebooks]);
  // In a section shared with people, a page says who changed it last.
  const by = useSharedChanges('wiki');
  return (
    <section className="skills-page wiki-page" aria-label="Recent changes">
      <header className="kn-head"><h1>Recent changes</h1></header>
      {!wiki.loaded && <LoadingRows label="Recent changes" />}
      {wiki.loaded && days.length === 0 && <EmptyState app="wiki" title="No pages yet" line="Pages show here, newest first, each time one changes." label="No pages yet" />}
      {days.map((d) => (
        <section key={d.day} className="kn-group" aria-label={d.day}>
          <h2 className="kn-group-head">{d.day} <span className="kn-badge">{d.pages.length}</span></h2>
          <ul className="wiki-lines" role="list" aria-label={d.day}>
            {d.pages.map((pg) => (
              <li key={pg.path} className="wiki-line kn-recent">
                <button type="button" className="wiki-line-body kn-recent-open" onClick={() => onOpen(pg.path, pg.title)}>
                  <span className="wiki-line-text">{pg.title}</span>
                  <span className="wiki-from-line">{pg.notebook} · {by.get(`wiki/${pg.path}`) ? `${by.get(`wiki/${pg.path}`)!.name} · ` : ''}{timeLabel(pg.modified)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

/**
 * Wanted pages, as Wikipedia's: pages that other pages link to but nobody has written yet, most wanted first. Write
 * makes the page, with its title, and opens it.
 */
export function WantedPages({ wiki, onOpen, onAsk, busy = false }: { wiki: NotesState; onOpen: (path: string, title: string) => void; /** Has Mobius draft the wanted pages, under From Mobius. */ onAsk?: (prompt: string) => void; busy?: boolean }) {
  const wanted = useMemo(() => wantedPages(wiki.notebooks), [wiki.notebooks]);
  const write = async (path: string, title: string) => {
    const [book] = path.split('/');
    if (!wiki.notebooks.some((nb) => nb.name === book)) await wiki.createNotebook(book!);
    const made = await wiki.createPage(book!, title, `# ${title}\n\n`);
    if (made) onOpen(made, title);
  };
  return (
    <section className="skills-page wiki-page" aria-label="Wanted pages">
      <header className="kn-head"><h1>Wanted pages</h1></header>
      <p className="kn-lede">Pages your pages link to that are not written yet. Their links show red until they are.</p>
      {onAsk && wanted.length > 0 && <div className="kn-drafts-acts"><button type="button" className="btn" disabled={busy} onClick={() => onAsk(draftPrompt(isoDay(new Date()), wiki.notebooks.flatMap((nb) => nb.pages.map((pg) => pg.title)), wanted.slice(0, 5).map((w) => w.title)))}>Draft {wanted.length === 1 ? 'it' : wanted.length <= 5 ? 'them' : 'the first five'} with Mobius</button></div>}
      {wanted.length === 0 && <EmptyState app="wiki" title="Nothing wanted" line="Every page your pages link to is written." label="Nothing wanted" />}
      {wanted.length > 0 && (
        <ul className="wiki-lines" role="list" aria-label="Wanted pages">
          {wanted.map((w) => (
            <li key={w.path} className="wiki-line kn-recent" aria-label={w.title}>
              <div className="wiki-line-body">
                <span className="wiki-line-text kn-red">{w.title}</span>
                <span className="wiki-from-line">Linked from {w.from.map((f) => f.title).join(', ')}</span>
              </div>
              {onAsk && <button type="button" className="btn" disabled={busy} title="Mobius drafts it from the Wikipedia article, with credit" onClick={() => onAsk(wikipediaPrompt(w.title, isoDay(new Date())))}>From Wikipedia</button>}
              <button type="button" className="btn" onClick={() => void write(w.path, w.title)}>Write it</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The pages of one kind (People, Places…), as a Wikipedia category: A to Z, each with how it starts. A click opens one. */
export function KindPages({ wiki, of, onOpen }: { wiki: NotesState; of: string; onOpen: (path: string, title: string) => void }) {
  const info = kindInfo(of);
  const name = info?.plural ?? of;
  const pages = useMemo(() => wiki.notebooks.filter((nb) => nb.name !== DRAFTS).flatMap((nb) => nb.pages.filter((pg) => pg.kind === of).map((pg) => ({ ...pg, notebook: nb.name }))).sort((a, b) => a.title.localeCompare(b.title)), [wiki.notebooks, of]);
  return (
    <section className="skills-page wiki-page" aria-label={name}>
      <header className="kn-head"><h1>{name}</h1></header>
      {!wiki.loaded && <LoadingRows label={name} />}
      {wiki.loaded && pages.length === 0 && <EmptyState app="wiki" title={`No ${name.toLowerCase()} yet`} line={`A page shows here once its info box says it is about a ${(info?.name ?? of).toLowerCase()}.`} label={`No ${name.toLowerCase()} yet`} />}
      {pages.length > 0 && (
        <ul className="wiki-lines" role="list" aria-label={name}>
          {pages.map((pg) => (
            <li key={pg.path} className="wiki-line kn-recent">
              <button type="button" className="wiki-line-body kn-recent-open" onClick={() => onOpen(pg.path, pg.title)}>
                <span className="wiki-line-text">{pg.title}</span>
                <span className="wiki-from-line">{pg.preview || pg.notebook}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The graph, as Obsidian's: each page a dot sized by its links, each link a line. Pointing at a page lights it and its
 * neighbours; a click opens it. Arrow keys move between pages in reading order; Enter opens one.
 */
export function PageGraph({ wiki, onOpen }: { wiki: NotesState; onOpen: (path: string, title: string) => void }) {
  const graph = useMemo(() => pageGraph(wiki.notebooks), [wiki.notebooks]);
  const [hot, setHot] = useState<number | null>(null);
  const near = useMemo(() => {
    const set = new Set<number>();
    if (hot === null) return set;
    set.add(hot);
    for (const [a, b] of graph.edges) { if (a === hot) set.add(b); if (b === hot) set.add(a); }
    return set;
  }, [graph, hot]);
  const order = useMemo(() => graph.nodes.map((_, i) => i).sort((a, b) => graph.nodes[a]!.title.localeCompare(graph.nodes[b]!.title)), [graph]);
  const svg = useRef<SVGSVGElement>(null);
  const focusNode = (i: number) => svg.current?.querySelector<SVGGElement>(`g[data-node="${i}"]`)?.focus();
  const W = 1000, H = 700;
  const r = (deg: number) => 5 + Math.min(10, Math.sqrt(deg) * 3);
  return (
    <section className="skills-page wiki-page kn-graph-page" aria-label="Graph">
      <header className="kn-head">
        <h1>Graph</h1>
        <span className="kn-graph-sum">{graph.nodes.length} {graph.nodes.length === 1 ? 'page' : 'pages'}, {graph.edges.length} {graph.edges.length === 1 ? 'link' : 'links'}</span>
      </header>
      {wiki.loaded && graph.nodes.length === 0 && <EmptyState app="wiki" title="No pages yet" line="Each page shows as a dot, each link as a line between two." label="No pages yet" />}
      {graph.nodes.length > 0 && (
        <svg ref={svg} className="kn-graph" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Pages and their links" data-hot={hot !== null || undefined}>
          {graph.edges.map(([a, b]) => {
            const A = graph.nodes[a]!, B = graph.nodes[b]!;
            return <line key={`${a}:${b}`} className="kn-graph-edge" data-near={(hot !== null && (a === hot || b === hot)) || undefined} x1={A.x * W} y1={A.y * H} x2={B.x * W} y2={B.y * H} />;
          })}
          {graph.nodes.map((n, i) => (
            <g key={n.path} data-node={i} className="kn-graph-node" data-near={near.has(i) || undefined} data-current={wiki.page?.path === n.path || undefined}
              role="button" tabIndex={order[0] === i ? 0 : -1} aria-label={`${n.title}, ${n.degree} ${n.degree === 1 ? 'link' : 'links'}`}
              transform={`translate(${n.x * W} ${n.y * H})`}
              onPointerEnter={() => setHot(i)} onPointerLeave={() => setHot(null)} onFocus={() => setHot(i)} onBlur={() => setHot(null)}
              onClick={() => onOpen(n.path, n.title)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(n.path, n.title); return; }
                const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
                if (!step) return;
                e.preventDefault();
                const at = order.indexOf(i);
                const to = order[(at + step + order.length) % order.length]!;
                focusNode(to);
              }}>
              <circle r={r(n.degree)} />
              <text y={r(n.degree) + 14}>{n.title}</text>
            </g>
          ))}
        </svg>
      )}
    </section>
  );
}
