import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { withSteps, isNotesFailure, type MemoryItem, type WikiChange, type WikiVersion } from '@mobius/shared';
import type { NotesState } from '../../../common/library/useNotes';
import { useSharedChanges, whenWords } from '../../../common/people/folder-sharing';
import { EmptyState } from '../../../common/basics/EmptyState';
import { PanelTab, UndoToast } from '../../../ui';
import { linkedFrom } from '../../../common/pages/note-links';
import { useBackToWall } from '../wall-back';
import { relativeTime } from '../../../common/time/relative-time';
import { DocEditor, type DocBarOwn } from '../../docs/Docs';
import { AddInfoBox, InfoBox } from './KnowledgeInfoBox';
import { wantedPages } from './wiki-links';
import { DraftBar } from './KnowledgeDrafts';
import { CONTENTS_FROM, DRAFTS, PAGE_KINDS, checkPrompt, draftPrompt, isoDay, joinPage, kindInfo, newHead, pageSections, splitPage, wikipediaPrompt, type PageHead } from './knowledge-page';
import { dayLabel, nearDayLabel, timeLabel } from '../../../common/time/dates';
import { diffCounts, diffLines } from '../../../editor/line-diff';
import { readable } from './knowledge-lines';
import { firstMention, linkMention, pageGraph, GRAPH, dotSize, recentChanges } from './knowledge-view';
import './knowledge.css';

/** Where the Wiki is: the changes waiting for it, a list or graph across its pages, or one of its pages. */
export type WikiPlace = { kind: 'shared' } | { kind: 'page' } | { kind: 'recent' } | { kind: 'graph' } | { kind: 'of'; of: string } | { kind: 'wanted' } | { kind: 'drafts' };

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

/** What Mobius learned about the person and they have not kept yet, for the Inbox on the Desk ("Remember this?"). */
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

/** Suggested changes to this wiki: changes offered by people, your own wiki and Mobius, each Edit / Decline / Keep, then Undo. */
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
                    <button type="button" className="review-btn" onClick={() => setEditing({ id: c.id, text: c.text })}>Edit</button>
                    <button type="button" className="review-btn" onClick={() => void decline(c)}>Decline</button>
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

export function LoadingRows({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div className="kn-loading" role="status" aria-label={`Loading ${label}`}>
      {Array.from({ length: rows }, (_, i) => <span key={i} className="kn-loading-bar" style={{ width: `${[72, 54, 64, 46][i % 4]}%` }} />)}
    </div>
  );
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
  useBackToWall('wiki', wiki.page?.path);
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
  const shown = useMemo<NotesState>(() => (head ? { ...wiki, text: body, textNow: () => splitPage(wiki.textNow()).body, edit: (text: string) => live.current.wiki.edit(joinPage(live.current.head, text)) } : wiki), [wiki, head, body]);
  const setHead = (next: PageHead | null) => { const now = splitPage(live.current.wiki.text); live.current.wiki.edit(joinPage(next, now.body)); };
  const title = /^#\s+(.+)$/m.exec(body)?.[1]?.trim() || wiki.page?.title || '';
  const sections = useMemo(() => pageSections(body), [body]);
  // Check against sources: Mobius re-reads the page's numbered sources and offers its fixes, dashed until kept.
  const check = path && onAsk ? (
    <button type="button" className="doc-tool" aria-label="Check against sources" title="Check against sources: Mobius re-reads each source and offers fixes" disabled={busy} onClick={() => onAsk(withSteps('Check this page against its sources', checkPrompt(`wiki/${path}`, isoDay(new Date()))))}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5 8 14.5 16 5.5" /><path d="M3.5 3.5h6M3.5 6.5h3" /></svg>
    </button>
  ) : null;
  const tools = <>{path && !head && <AddInfoBox onAdd={(k) => setHead(newHead(k))} />}{check}{button}</>;
  // The same three in the one-row bar: the check beside Style, an info box under Add, Versions under the page's name.
  const barOwn: DocBarOwn = {
    app: 'wiki',
    tools: path && onAsk ? [{ label: 'Check against sources', title: 'Check against sources: Mobius re-reads each source and offers fixes', icon: CHECK_ICON, disabled: busy, run: () => onAsk(withSteps('Check this page against its sources', checkPrompt(`wiki/${path}`, isoDay(new Date())))) }] : [],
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
      {onAsk && wanted.length > 0 && <div className="kn-drafts-acts"><button type="button" className="btn" disabled={busy} onClick={() => onAsk(withSteps(`Draft ${wanted.length === 1 ? 'the page that is missing' : 'the pages that are missing'}`, draftPrompt(isoDay(new Date()), wiki.notebooks.flatMap((nb) => nb.pages.map((pg) => pg.title)), wanted.slice(0, 5).map((w) => w.title))))}>Draft {wanted.length === 1 ? 'it' : wanted.length <= 5 ? 'them' : 'the first five'} with Mobius</button></div>}
      {wanted.length === 0 && <EmptyState app="wiki" title="Nothing wanted" line="Every page your pages link to is written." label="Nothing wanted" />}
      {wanted.length > 0 && (
        <ul className="wiki-lines" role="list" aria-label="Wanted pages">
          {wanted.map((w) => (
            <li key={w.path} className="wiki-line kn-recent" aria-label={w.title}>
              <div className="wiki-line-body">
                <span className="wiki-line-text kn-red">{w.title}</span>
                <span className="wiki-from-line">Linked from {w.from.map((f) => f.title).join(', ')}</span>
              </div>
              {onAsk && <button type="button" className="btn" disabled={busy} title="Mobius drafts it from the Wikipedia article, with credit" onClick={() => onAsk(withSteps(`Write a page about ${w.title} from Wikipedia`, wikipediaPrompt(w.title, isoDay(new Date()))))}>From Wikipedia</button>}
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
  const { width: W, height: H } = GRAPH;
  const r = dotSize;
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
            <g key={n.path} data-node={i} className="kn-graph-node" data-group={n.group === undefined ? undefined : n.group % 8} data-near={near.has(i) || undefined} data-current={wiki.page?.path === n.path || undefined}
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
