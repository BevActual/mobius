import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { conversationIdFor, type Bot, type ConversationInfo, type Message, type ProjectDetails, type ProjectInfo, type ProjectUpdateText, type ProjectLevel, type ProjectPriority, type ProjectStatus, type TaskListInfo, type WikiChange } from '@mobius/shared';
import { appName, isInstalled, type AppId } from './apps';
import { APP_ICONS } from './Rail';
import { ContextMenu } from './ContextMenu';
import { PointMenu, ToolbarControls } from './ui';
import { progressOf, projectSummary, projectThreads, ruleApps, threadLine } from './projects-view';
import './projects.css';
import type { WikiIncoming } from './Wiki';
import { changeTarget } from './actions';
import { bringPiecesOf, forgetPiecesOf, keepPiecesWith, projectPieces, usePieces } from './pieces';


/** The apps a project can set a level for, as Settings lists them. Levels use the composer's Permission names. */
const RULE_APPS: readonly AppId[] = ['notes', 'docs', 'sheets', 'slides', 'tasks', 'calendar', 'mail', 'browser', 'research', 'reader', 'code', 'database', 'design', 'board', 'photo', 'studio', 'video', 'skills'];
const LEVELS: readonly { id: ProjectLevel | 'follow'; name: string }[] = [
  { id: 'follow', name: 'As in Settings' },
  { id: 'ask', name: 'Ask each time' },
  { id: 'propose', name: 'Review changes' },
  { id: 'act', name: 'Auto' },
];

/** A project's name being changed, or its deletion being confirmed, on the page. */
interface Asking { id: string; kind: 'rename' | 'delete' }

/** The projects, and the one open. */
export function useProjects() {
  const api = window.mobius.projects;
  const [list, setList] = useState<ProjectInfo[]>([]);
  // Whether the list has been read once: an empty list before then is not "no spaces".
  const [read, setRead] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const got = await api?.list().catch(() => null);
    if (Array.isArray(got)) { setList(got); setRead(true); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => api?.onChanged(() => void load()), [api, load]);
  // A bot's side thread that finishes reports back: its last answer is kept for the thread it was asked from.
  const sides = useRef(list);
  sides.current = list;
  useEffect(() => window.mobius.agent.onNotification((n) => {
    if (n.method !== 'agent.event' || !['done', 'failed'].includes(n.params.event.kind)) return;
    const side = sides.current.flatMap((p) => p.sides ?? []).find((s) => s.conversation === n.params.conversation && !s.report);
    if (!side) return;
    void window.mobius.agent.history(side.conversation).then((history: Message[]) => {
      const last = history.findLast((m) => m.role === 'assistant' && m.text.trim() !== '');
      const text = last && last.role === 'assistant' ? last.text : n.params.event.kind === 'failed' ? 'It could not finish.' : 'Done.';
      return api?.report(side.conversation, text);
    }).then(() => load()).catch(() => undefined);
  }), [api, load]);
  const failed = (r: unknown): string | null => (r && typeof r === 'object' && 'ok' in r && (r as { ok: unknown }).ok === false ? String((r as { message?: unknown }).message ?? 'That could not be done.') : null);
  const create = async (name: string) => {
    const r = await api?.create(name).catch(() => null);
    const why = r ? failed(r) : 'Projects are not available here.';
    setProblem(why);
    if (!why && r && 'id' in r) { await load(); setOpenId(r.id); }
    return why === null;
  };
  /** Its status, target day or task list (an empty string clears one). */
  const setDetails = async (id: string, details: ProjectDetails) => {
    const r = await api?.setDetails?.(id, details).catch(() => null);
    setProblem(r ? failed(r) : 'That cannot be set here.');
    await load();
  };
  /** Post an update, change one (`update` is its id) or delete one; true when it was done. */
  const postUpdate = async (id: string, text: ProjectUpdateText, update?: string) => {
    const r = await (update ? api?.editUpdate?.(id, update, text) : api?.addUpdate?.(id, text))?.catch(() => null);
    const why = r ? failed(r) : 'Updates are not available here.';
    setProblem(why);
    await load();
    return why === null;
  };
  /** A milestone or link changed: true when it was done. */
  const settle = async (r: Promise<unknown> | undefined) => {
    const got = await r?.catch(() => null);
    const why = got ? failed(got) : 'That cannot be done here.';
    setProblem(why);
    await load();
    return why === null;
  };
  const addMilestone = (id: string, name: string, target?: string) => settle(api?.addMilestone?.(id, name, target));
  const editMilestone = (id: string, milestone: string, change: { name?: string; target?: string; done?: boolean }) => settle(api?.editMilestone?.(id, milestone, change));
  const removeMilestone = (id: string, milestone: string) => settle(api?.removeMilestone?.(id, milestone));
  const addLink = (id: string, title: string, url: string) => settle(api?.addLink?.(id, title, url));
  const removeLink = (id: string, link: string) => settle(api?.removeLink?.(id, link));
  const addItem = (id: string, app: string, ref: string, label: string) => settle(api?.addItem?.(id, app, ref, label));
  const removeItem = (id: string, item: string) => settle(api?.removeItem?.(id, item));
  const removeUpdate = async (id: string, update: string) => { const r = await api?.removeUpdate?.(id, update).catch(() => null); setProblem(r ? failed(r) : 'Updates are not available here.'); await load(); };
  const setRule = async (id: string, app: AppId, level: ProjectLevel | 'follow') => { setProblem(failed(await api?.setRule(id, app, level).catch(() => null))); await load(); };
  const addThread = async (id: string, conversation: string) => { const r = await api?.addThread(id, conversation).catch(() => null); setProblem(failed(r)); await load(); return failed(r) === null; };
  /** A thread leaves the project (with the side threads asked from it); the conversation itself is kept. */
  const removeThread = async (id: string, conversation: string) => {
    const r = await api?.removeThread?.(id, conversation).catch(() => null);
    const why = r ? failed(r) : 'That cannot be done here.';
    setProblem(why);
    await load();
    return why === null;
  };
  const rename = async (id: string, name: string) => { const r = await api?.rename(id, name).catch(() => null); const why = r ? failed(r) : 'Projects are not available here.'; setProblem(why); await load(); return why === null; };
  /** Ask a bot, from a project thread, to do something on the side: a conversation of its own, under the project's rules. */
  const askBot = async (project: ProjectInfo, parent: string, bot: Bot, ask: string) => {
    const conversation = conversationIdFor(bot.id, crypto.randomUUID());
    const r = await api?.addSide(project.id, parent, conversation, bot.id, bot.name, ask).catch(() => null);
    const why = r ? failed(r) : 'Projects are not available here.';
    setProblem(why);
    if (why) return false;
    await load();
    const sent = await window.mobius.agent.send(conversation, ask).catch(() => null);
    if (!sent || !sent.ok) { setProblem(sent && !sent.ok ? sent.error : 'The agent could not be asked.'); return false; }
    return true;
  };
  /** Delete the project only: its threads, its folder in Files and its memory page in Knowledge are kept. */
  const remove = async (id: string) => {
    const r = await api?.remove(id).catch(() => null);
    const why = r ? failed(r) : 'Projects are not available here.';
    setProblem(why);
    if (!why) { setOpenId(null); setAsking(null); forgetPiecesOf(id); }
    await load();
    return why === null;
  };
  // Rename and Delete are asked for from the page's More menu or a sidebar row's menu, and answered on the page.
  const [asking, setAsking] = useState<Asking | null>(null);
  const ask = (id: string, kind: Asking['kind']) => { setOpenId(id); setProblem(null); setAsking({ id, kind }); };
  const open = list.find((p) => p.id === openId) ?? list[0] ?? null;
  // The timeline of every project, in place of one project's page.
  const [timeline, setTimeline] = useState(false);
  const choose = useCallback((id: string | null) => { setTimeline(false); setOpenId(id); }, []);
  return { available: api !== undefined, read, list, open, setOpenId: choose, timeline, showTimeline: () => setTimeline(true), create, rename, setRule, setDetails, postUpdate, removeUpdate, addMilestone, editMilestone, removeMilestone, addLink, removeLink, addItem, removeItem, addThread, removeThread, askBot, remove, problem, asking, ask, stopAsking: () => setAsking(null) };
}
export type ProjectsState = ReturnType<typeof useProjects>;

const Chevron = () => <svg className="proj-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg>;
const ThreadGlyph = () => <svg className="proj-glyph" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h9A1.5 1.5 0 0 1 16 5.5v6a1.5 1.5 0 0 1-1.5 1.5H9l-3.5 3v-3h0A1.5 1.5 0 0 1 4 11.5z" /></svg>;
/** An app's line glyph in a row: colour tiles are only for the launcher. */
const AppTile = ({ app }: { app: string }) => <svg className="proj-glyph" viewBox="0 0 20 20" aria-hidden="true">{APP_ICONS[app]}</svg>;

/**
 * A project's status as Linear draws it: a dashed ring for Backlog, a ring for Planned, a half-filled ring In progress,
 * two bars Paused, a tick Completed and a cross Canceled. Grey, except the work moving (ink) and done (ink, filled).
 */
export function StatusIcon({ status }: { status: ProjectStatus | undefined }) {
  const ring = <circle cx="10" cy="10" r="6.5" />;
  return (
    <svg className="proj-status-icon" data-status={status ?? 'none'} viewBox="0 0 20 20" aria-hidden="true">
      {(!status || status === 'backlog') && <circle cx="10" cy="10" r="6.5" strokeDasharray="2.6 2.4" />}
      {status === 'planned' && ring}
      {status === 'started' && <>{ring}<path className="fill" d="M10 5.5a4.5 4.5 0 0 1 0 9z" /></>}
      {status === 'paused' && <>{ring}<path d="M8.5 7.5v5M11.5 7.5v5" /></>}
      {status === 'completed' && <><circle className="fill" cx="10" cy="10" r="7" /><path className="on-fill" d="m7 10.2 2 2 4-4.4" /></>}
      {status === 'canceled' && <>{ring}<path d="m7.8 7.8 4.4 4.4m0-4.4-4.4 4.4" /></>}
    </svg>
  );
}

/** A priority as Linear draws it: a filled square with ! for Urgent, else three bars filled to its level; dashes for none. */
export function PriorityIcon({ priority }: { priority: ProjectPriority | undefined }) {
  if (priority === 'urgent') return <svg className="proj-priority-icon" data-priority="urgent" viewBox="0 0 20 20" aria-hidden="true"><rect className="fill" x="4" y="4" width="12" height="12" rx="3" /><path className="on-fill" d="M10 7v3.5M10 13h.01" /></svg>;
  const level = priority === 'high' ? 3 : priority === 'medium' ? 2 : priority === 'low' ? 1 : 0;
  return (
    <svg className="proj-priority-icon" data-priority={priority ?? 'none'} viewBox="0 0 20 20" aria-hidden="true">
      {level === 0 ? <path d="M4.5 10h2M9 10h2M13.5 10h2" /> : [0, 1, 2].map((i) => <rect key={i} className={i < level ? 'fill' : 'dim'} x={4.5 + i * 4} y={13 - i * 3} width="2.6" height={3 + i * 3} rx="0.8" />)}
    </svg>
  );
}

/**
 * Under the project's line, as Linear's project properties: its status, its target day and its progress from a Tasks
 * list (done out of all, with a bar). Each is set in place; a list opens in Tasks.
 */
/** The Tasks lists, kept current: a project's progress is counted from its own. */
export function useTaskLists() {
  const [lists, setLists] = useState<TaskListInfo[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => void window.mobius.tasks?.lists().then((got) => { if (live && Array.isArray(got)) setLists(got); }).catch(() => undefined);
    load();
    const off = window.mobius.tasks?.onChanged?.(load);
    return () => { live = false; off?.(); };
  }, []);
  return lists;
}

/** How far a project has come, from its linked list: null without one (or before the lists are read). */
const projectProgress = (project: ProjectInfo, lists: readonly TaskListInfo[] | null) => progressOf(project.list ? lists?.find((l) => l.name === project.list) : undefined);




/** Move a conversation that is in no project into this one: from then on, the project's rules count in it. */
function MoveHere({ projects, project, conversations }: { projects: ProjectsState; project: ProjectInfo; conversations: readonly ConversationInfo[] }) {
  const taken = new Set(projects.list.flatMap((x) => x.threads));
  const free = conversations.filter((c) => !taken.has(c.id) && c.messages > 0);
  if (free.length === 0) return null;
  return (
    <select className="popup proj-move" aria-label={`Move a conversation into ${project.name}`} value="" onChange={(e) => { if (e.target.value) void projects.addThread(project.id, e.target.value); }}>
      <option value="">Move a conversation here…</option>
      {free.map((c) => <option key={c.id} value={c.id}>{c.title || 'A conversation'}</option>)}
    </select>
  );
}

/**
 * In a project thread, above the conversation: the bots asked from it to do something on the side, and what each
 * reported back. Ask a bot starts one.
 */
export function SideThreads({ projects, conversation, bots, onOpen }: { projects: ProjectsState; conversation: string; bots: readonly Bot[]; onOpen: (conversation: string) => void }) {
  const project = projects.list.find((p) => p.threads.includes(conversation));
  const [bot, setBot] = useState('');
  const [ask, setAsk] = useState('');
  const helpers = bots.filter((b) => b.id !== 'main');
  if (!project) return null;
  const sides = (project.sides ?? []).filter((s) => s.parent === conversation);
  if (helpers.length === 0 && sides.length === 0) return null;
  const chosen = helpers.find((b) => b.id === bot) ?? helpers[0];
  return (
    <section className="side-threads" aria-label="Side threads">
      {sides.map((s) => (
        <div key={s.conversation} className="side-thread" role="group" aria-label={`From ${s.botName}`} data-working={s.report ? undefined : true}>
          <span className="side-thread-head">{s.report ? `From ${s.botName}` : `${s.botName} is working on it`} · “{s.ask}”</span>
          {s.report && <p className="side-thread-report">{s.report}</p>}
          <button type="button" className="review-btn" onClick={() => onOpen(s.conversation)}>Open</button>
        </div>
      ))}
      {chosen && (
        <form className="side-thread-ask" onSubmit={(e) => { e.preventDefault(); const t = ask.trim(); if (t) void projects.askBot(project, conversation, chosen, t).then((ok) => { if (ok) setAsk(''); }); }}>
          <select aria-label="Agent" value={chosen.id} onChange={(e) => setBot(e.target.value)}>{helpers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          <input aria-label="Ask an agent" placeholder={`Ask ${chosen.name} to do something on the side`} value={ask} onChange={(e) => setAsk(e.target.value)} />
        </form>
      )}
    </section>
  );
}

/**
 * The top of a project's page: one quiet line about it. Its name is the toolbar's title; New thread is in the toolbar,
 * and Rename, the folder, the memory page and Delete are in the toolbar's ⋯. Renaming and the delete check take the
 * line's place.
 */
function ProjectHead({ project, summary, lists, onNewThread, onOpenFiles, onOpenMemory, onOpenList, onSettings }: {
  project: ProjectInfo; summary: string; lists: TaskListInfo[] | null; onNewThread: () => void; onOpenFiles: () => void; onOpenMemory: () => void; onOpenList: (list: string) => void;
  /** The space's name, goal and rules are in Space settings, so the head is the tools and one line. */
  onSettings: () => void;
}) {
  // Pieces kept with the space (pieces.ts): the menu says how many, and offers to forget them.
  const beside = usePieces().filter((p) => p.by === 'you').length;
  const [kept, setKept] = useState(() => projectPieces(project.id).length);
  const [more, setMore] = useState<{ x: number; y: number } | null>(null);
  const progress = projectProgress(project, lists);
  return (
    <div className="proj-head">
      <ToolbarControls label="Space">
        <button type="button" className="btn" title={`New thread in ${project.name}`} onClick={onNewThread}>New thread</button>
      </ToolbarControls>
      <p className="proj-summary">{summary}</p>
      <span className="proj-head-actions">
        {project.list && (
          <button type="button" className="link-btn proj-head-list" title={`Open ${project.list} in Tasks, where this space's goal is`} onClick={() => onOpenList(project.list!)}>
            Tasks: {project.list}{progress && progress.total > 0 ? ` · ${progress.done} of ${progress.total} done` : ''}
          </button>
        )}
        <button type="button" className="strip-btn proj-more" aria-haspopup="menu" aria-expanded={more !== null} aria-label={`More for ${project.name}`} title="Settings, files and memory of this space"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMore({ x: r.right - 200, y: r.bottom + 2 }); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="10" r="1.2" /><circle cx="10" cy="10" r="1.2" /><circle cx="15" cy="10" r="1.2" /></svg>
        </button>
      </span>
      {more && (
        <PointMenu x={more.x} y={more.y} label={`More for ${project.name}`} onClose={() => setMore(null)} entries={[
          { label: 'Space Settings…', run: onSettings },
          { label: 'Show the folder in Files', run: onOpenFiles },
          { label: 'Open memory in Knowledge', run: onOpenMemory },
          { label: 'Keep what’s beside with this space', separated: true, disabled: beside === 0, run: () => setKept(keepPiecesWith(project.id)) },
          ...(kept > 0 ? [{ label: kept === 1 ? 'Forget its piece' : `Forget its ${kept} pieces`, run: () => { forgetPiecesOf(project.id); setKept(0); } }] : []),
        ]} />
      )}
    </div>
  );
}

/** The project's memory page, as Markdown in the Wiki. */
export const memoryPage = (project: ProjectInfo) => `Projects/${project.name.trim().replace(/\.+$/, '')}.md`;

/** While a list loads: three quiet placeholder bars, never a spinner. */
const Loading = ({ label }: { label: string }) => (
  <div className="proj-loading" role="status" aria-label={label}>
    <span /><span /><span />
  </div>
);

/** What the project is for, as Linear's project description: a few lines, typed in place and kept when the field is left. */
export function ProjectAbout({ projects, project, noun = 'project' }: { projects: ProjectsState; project: ProjectInfo; /** What the words call it: Space settings says "space". */ noun?: 'project' | 'space' }) {
  const [text, setText] = useState(project.about ?? '');
  useEffect(() => { setText(project.about ?? ''); }, [project.id, project.about]);
  const keep = () => { if (text.trim() !== (project.about ?? '').trim()) void projects.setDetails(project.id, { about: text }); };
  return (
    <section className="proj-about" aria-label={`About this ${noun}`}>
      <textarea className="proj-about-field" aria-label="Description" rows={Math.min(10, Math.max(2, text.split('\n').length + 1))} maxLength={20000}
        placeholder={`What this ${noun} is for, and what done looks like`} value={text} onChange={(e) => setText(e.target.value)} onBlur={keep}
        onKeyDown={(e) => { if (e.key === 'Escape') { setText(project.about ?? ''); e.currentTarget.blur(); } }} />
    </section>
  );
}

/** Links the project keeps at hand, as Linear's resources: a spec, a design, a site. Each opens in Browser. */
export function ProjectLinks({ projects, project, onOpen }: { projects: ProjectsState; project: ProjectInfo; onOpen?: (url: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const links = project.links ?? [];
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const typed = url.trim();
    const address = /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`;
    void projects.addLink(project.id, title, address).then((ok) => { if (ok) { setUrl(''); setTitle(''); setAdding(false); } });
  };
  return (
    <Group label="Links" heading="Links" link={{ label: 'Add link', run: () => setAdding(true), expanded: adding }}>
      {links.length === 0 && !adding && <p className="proj-empty">No links yet. Keep the spec, the design or the site here.</p>}
      {links.length > 0 && (
        <ul className="proj-rows" role="list" aria-label="Links">
          {links.map((l) => (
            <li key={l.id} className="proj-link">
              <button type="button" className="proj-row" title={l.url} onClick={() => (onOpen ? onOpen(l.url) : undefined)}>
                <svg className="proj-glyph" viewBox="0 0 20 20" aria-hidden="true"><path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.3-2.3a3 3 0 0 0-4.2-4.2l-.8.8M11.5 8.5a3 3 0 0 0-4.2 0L5 10.8A3 3 0 0 0 9.2 15l.8-.8" /></svg>
                <span className="proj-row-text"><span className="proj-row-title">{l.title}</span><span className="proj-row-sub">{l.url.replace(/^https?:\/\/(www\.)?/, '')}</span></span>
              </button>
              <button type="button" className="proj-prop proj-clear" aria-label={`Remove ${l.title}`} title="Remove link" onClick={() => void projects.removeLink(project.id, l.id)}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7 7 6 6m0-6-6 6" /></svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <form className="proj-add-row" aria-label="New link" onSubmit={add}>
          <input autoFocus aria-label="Address" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setAdding(false); }} />
          <input aria-label="Title" placeholder="Title (optional)" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
          <button type="submit" className="btn primary" disabled={!url.trim()}>Add</button>
          <button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button>
        </form>
      )}
    </Group>
  );
}

/** A section of the page, as in Apple's grouped lists: a heading outside, with one link at its right, and a card. */
function Group({ label, heading, link, children, tone, id }: { label: string; heading: string; link?: { label: string; run: () => void; expanded?: boolean }; children: ReactNode; tone?: 'attention'; id?: string }) {
  return (
    <section className="proj-group" aria-label={label} data-tone={tone} id={id}>
      <div className="proj-group-head">
        <h2 className="proj-group-title">{heading}</h2>
        {link && <button type="button" className="btn link" aria-expanded={link.expanded} onClick={link.run}>{link.label}</button>}
      </div>
      <div className="proj-card">{children}</div>
    </section>
  );
}

/**
 * What the project knows: its memory page's lines, and what Mobius proposed for it in the project's threads, dashed
 * until kept (Keep adds the line to the page; Discard drops it).
 */
function ProjectMemory({ project, incoming, onOpen, quiet }: { project: ProjectInfo; incoming: WikiIncoming; onOpen: () => void; /** Nothing is drawn until there is something to show. */ quiet?: boolean }) {
  const page = memoryPage(project);
  const [lines, setLines] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const proposed = incoming.waiting.filter((c) => c.page === page);
  const load = useCallback(async () => {
    const got = await window.mobius.wiki?.read(page).catch(() => null);
    const content = got && 'content' in got ? got.content : '';
    setLines(content.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#')).map((l) => l.replace(/^[-*]\s+/, '')));
  }, [page]);
  useEffect(() => { void load(); }, [load, incoming.waiting.length]);
  useEffect(() => window.mobius.wiki?.onChanged(() => void load()), [load]);
  const act = async (c: WikiChange, keep: boolean) => {
    const api = window.mobius.wiki;
    const r = await (keep ? api?.keepChange?.(c.id) : api?.declineChange?.(c.id))?.catch(() => null);
    setProblem(r && r.ok ? null : r && !r.ok ? r.message : 'That could not be done.');
    await incoming.load();
    await load();
  };
  if (quiet && (lines ?? []).length === 0 && proposed.length === 0) return null;
  return (
    <Group label="Space memory" heading="Memory" link={{ label: 'Open in Knowledge', run: onOpen }}>
      {problem && <p className="field-error proj-row-note" role="alert">{problem}</p>}
      <ul className="proj-rows" role="list" aria-label="What this space knows">
        {(lines ?? []).map((l, i) => <li key={`${i}-${l}`} className="proj-row proj-fact"><span className="proj-row-title">{l}</span></li>)}
        {proposed.map((c) => (
          <li key={c.id} className="proj-row proj-fact" data-proposed aria-label={`${c.text}, proposed by ${c.from}`}>
            <span className="proj-row-text"><span className="proj-row-title">{c.text}</span><span className="proj-row-sub">Proposed by {c.from}</span></span>
            <span className="proj-row-actions">
              <button type="button" className="btn" onClick={() => void act(c, false)}>Discard</button>
              <button type="button" className="btn primary" onClick={() => void act(c, true)}>Keep</button>
            </span>
          </li>
        ))}
      </ul>
      {lines === null && proposed.length === 0 && <Loading label="Loading what this space knows" />}
      {lines !== null && lines.length === 0 && proposed.length === 0 && <p className="proj-empty">Nothing yet. What Mobius learns in this space's threads waits here for you to keep.</p>}
    </Group>
  );
}

/** What the project's threads made or changed, newest first, each opening in its app. */
function ProjectMade({ items, onOpenMade, onOpenFiles, quiet }: { items: readonly { path: string; app: AppId }[] | null; onOpenMade: (path: string) => void; onOpenFiles: () => void; quiet?: boolean }) {
  if (quiet && (items ?? []).length === 0) return null;
  return (
    <Group label="Made in this space" heading="Made in this space" link={{ label: "Open the space's folder", run: onOpenFiles }}>
      {items === null && <Loading label="Loading what this space made" />}
      {items !== null && items.length === 0 && <p className="proj-empty">Nothing yet. What Mobius makes or changes in this space's threads shows here.</p>}
      {items !== null && items.length > 0 && (
        <ul className="proj-rows" role="list" aria-label="Made in this space">
          {items.map(({ path, app }) => (
            <li key={path}>
              <button type="button" className="proj-row" onClick={() => onOpenMade(path)}>
                <AppTile app={app} />
                <span className="proj-row-text"><span className="proj-row-title">{madeTitle(path)}</span><span className="proj-row-sub">{appName(app)}</span></span>
                <Chevron />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Group>
  );
}

/** The paths the project's threads made, asked again when a thread grows, since a finished turn may have made something. */
function useMade(project: ProjectInfo, conversations: readonly ConversationInfo[]) {
  const [made, setMade] = useState<string[] | null>(null);
  const growth = conversations.filter((c) => project.threads.includes(c.id)).reduce((n, c) => n + c.messages, 0);
  // The page is keyed by the project, so a new project starts from nothing; a thread that grows asks again.
  useEffect(() => {
    let live = true;
    void window.mobius.projects?.made?.(project.id).then((got) => { if (live) setMade(Array.isArray(got) ? got : []); }).catch(() => { if (live) setMade([]); });
    return () => { live = false; };
  }, [project.id, growth]);
  return made === null ? null : made.map((path) => ({ path, target: changeTarget(path) })).filter((m) => m.target !== null).map((m) => ({ path: m.path, app: (m.target!.app === 'open' ? 'files' : m.target!.app) as AppId }));
}

/** A made item's name: the file's name without its kind, or the workbook for a sheet. */
export function madeTitle(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/');
  if (parts[0] === 'sheets' && parts[1]) return parts[1];
  if (parts[0] === 'code' && parts[1]) return parts.slice(1).join('/');
  return (parts.pop() ?? path).replace(/\.(md|json|csv|sqlite)$/i, '');
}

/** The project's rules, folded into one line until asked for: most projects keep what Settings says. */
export function ProjectRules({ projects, project: p, noun = 'project' }: { projects: ProjectsState; project: ProjectInfo; noun?: 'project' | 'space' }) {
  const apps = ruleApps(RULE_APPS, p.rules, isInstalled);
  const changed = apps.filter((app) => (p.rules[app] ?? 'follow') !== 'follow');
  const [open, setOpen] = useState(false);
  const summary = changed.length === 0 ? 'Every app as in Settings' : changed.map((app) => `${appName(app)}: ${LEVELS.find((l) => l.id === p.rules[app])?.name ?? ''}`).join(' · ');
  return (
    <Group label={`Rules for this ${noun}`} heading="Rules" link={{ label: open ? 'Done' : 'Change', run: () => setOpen((o) => !o), expanded: open }}>
      {!open && <p className="proj-row proj-rules-summary"><span className="proj-row-title">{summary}</span></p>}
      {open && (
        <>
          <p className="proj-row-note">How much Mobius may do in each app here. Paying, sending, deleting and commands always ask.</p>
          <ul className="proj-rows proj-rules" role="list">
            {apps.map((app) => (
              <li key={app} className="proj-row">
                <AppTile app={app} />
                <span className="proj-row-title">{appName(app)}</span>
                <select className="popup" aria-label={`${appName(app)} in ${p.name}`} value={p.rules[app] ?? 'follow'} onChange={(e) => void projects.setRule(p.id, app, e.target.value as ProjectLevel | 'follow')}>
                  {LEVELS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </>
      )}
    </Group>
  );
}

/**
 * A project as a place: what waits on you, its threads and what they made first, then its memory (a Knowledge page)
 * and its rules (how much Mobius may do in each app there), folded into one line.
 */
/** What the space's page on Home is given: the space, and where its threads, memory, files and links open. */
interface SpacePageProps {
  projects: ProjectsState;
  project: ProjectInfo;
  /** A space's link, opened in Browser. */
  onOpenLink?: (url: string) => void;
  /** Delete a conversation Mobius was asked in for a draft, and drop it from the lists. */
  onForget?: (conversation: string) => void;
  incoming: WikiIncoming;
  conversations: readonly ConversationInfo[];
  onOpenThread: (conversation: string) => void;
  onNewThread: (project: string) => void;
  onOpenMemory: (project: ProjectInfo) => void;
  onOpenFiles: (project: ProjectInfo) => void;
  onOpenMade: (path: string) => void;
  /** Opens Space settings. */
  onSettings: () => void;
}

/** One project's page. On Home it is the overview of the space the window is in (`SpaceOverview`). */
function OpenProject({ projects, project: p, conversations, incoming, onOpenThread, onNewThread, onOpenMemory, onOpenFiles, onOpenMade, onOpenLink, onSettings }: SpacePageProps) {
  // The page is lean: what waits, the threads, and what has something in it. The rest is in Space settings and Tasks.
  const made = useMade(p, conversations);
  const lists = useTaskLists();
  const now = Date.now();
  const threads = projectThreads(p, conversations);
  const waiting = threads.filter((t) => (t.info?.waiting ?? 0) > 0);
  const sides = p.sides ?? [];
  const [threadMenu, setThreadMenu] = useState<{ x: number; y: number; id: string; title: string } | null>(null);
  // Opening the project brings back the pieces kept with it (keyed by project, so once each time it is opened).
  useEffect(() => { bringPiecesOf(p.id); }, [p.id]);
  return (
    <section className="skills-page project-page" aria-label={p.name}>
      <ProjectHead project={p} lists={lists} summary={threads.length === 0 ? '' /* the Threads group says so */ : projectSummary(p, conversations, made?.length ?? 0, now)}
        onNewThread={() => onNewThread(p.id)} onOpenFiles={() => onOpenFiles(p)} onOpenMemory={() => onOpenMemory(p)} onOpenList={(list) => onOpenMade(`tasks/${list}.md`)} onSettings={onSettings} />
      {waiting.length > 0 && (
        <Group label="Waiting on you" heading="Waiting on you" tone="attention">
          <ul className="proj-rows" role="list">
            {waiting.map((t) => (
              <li key={t.id}>
                <button type="button" className="proj-row" onClick={() => onOpenThread(t.id)}>
                  <span className="proj-dot" aria-hidden="true" />
                  <span className="proj-row-text"><span className="proj-row-title">{t.info?.title || 'A thread'}</span><span className="proj-row-sub">{t.info?.waiting === 1 ? '1 question' : `${t.info?.waiting} questions`}</span></span>
                  <Chevron />
                </button>
              </li>
            ))}
          </ul>
        </Group>
      )}
      {(p.links ?? []).length > 0 && <ProjectLinks projects={projects} project={p} onOpen={onOpenLink} />}
      <Group label="Chat and threads" heading="Threads">
        {threads.length === 0 && (
          <div className="proj-empty proj-empty-new">
            <span>No threads yet.</span>
            <button type="button" className="btn" onClick={() => onNewThread(p.id)}>New thread</button>
          </div>
        )}
        <ul className="proj-rows" role="list" aria-label="Threads">
          {threads.map((t) => (
            <li key={t.id} onContextMenu={(e) => { e.preventDefault(); setThreadMenu({ x: e.clientX, y: e.clientY, id: t.id, title: t.info?.title || 'New thread' }); }}>
              <button type="button" className="proj-row" onClick={() => onOpenThread(t.id)}>
                <ThreadGlyph />
                <span className="proj-row-text"><span className="proj-row-title">{t.info?.title || 'New thread'}</span><span className="proj-row-sub">{threadLine(t.info, now)}</span></span>
                <Chevron />
              </button>
              {sides.filter((s) => s.parent === t.id).map((s) => (
                <button key={s.conversation} type="button" className="proj-row project-side" data-working={s.report ? undefined : true} onClick={() => onOpenThread(s.conversation)}>
                  <svg className="proj-glyph" viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="7" width="11" height="8.5" rx="2.5" /><path d="M10 7V4.5M8 11h.01M12 11h.01" /></svg>
                  <span className="proj-row-text"><span className="proj-row-title">{s.botName}</span><span className="proj-row-sub">{s.report ? 'Reported back' : 'Working'} · {s.ask}</span></span>
                  <Chevron />
                </button>
              ))}
            </li>
          ))}
        </ul>
        {projects.problem && !projects.asking && <p className="field-error proj-row-note" role="alert">{projects.problem}</p>}
        <MoveHere projects={projects} project={p} conversations={conversations} />
      </Group>
      {threadMenu && createPortal(
        <ContextMenu x={threadMenu.x} y={threadMenu.y} label={threadMenu.title} onClose={() => setThreadMenu(null)} items={[
          { action: 'open', run: () => onOpenThread(threadMenu.id) },
          { action: 'move', label: 'Remove from space', separated: true, run: () => void projects.removeThread(p.id, threadMenu.id) },
        ]} />,
        document.body,
      )}
      <ProjectMade items={made} onOpenMade={onOpenMade} onOpenFiles={() => onOpenFiles(p)} quiet />
      <ProjectMemory project={p} incoming={incoming} onOpen={() => onOpenMemory(p)} quiet />
    </section>
  );
}

/**
 * The space the window is in, on Home: what waits on you there, its threads, and its links, what Mobius made and what
 * it remembers once there is any. Its name, goal, rules and tracking are not repeated here (Space settings, Tasks).
 */
export function SpaceOverview(props: SpacePageProps) {
  return <OpenProject key={props.project.id} {...props} />;
}
