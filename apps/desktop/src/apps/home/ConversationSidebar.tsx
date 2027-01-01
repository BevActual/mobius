import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenu, type ContextMenuItem } from '../../common/basics/ContextMenu';
import { MAIN_BOT_ID, botOfConversation, type Bot, type BotResult, type ConversationInfo, type ScheduleInfo } from '@mobius/shared';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { characterState, EMPTY_DRAFT, type AgentView } from './AgentPage';
import { describeWhen } from '../../settings/Schedules';
import { relativeTime } from '../../common/time/relative-time';
import { chatsByDay, DAY_HEADINGS_FROM } from '../../mobius/chat-days';
import { itemOfChat, readItemChats } from '../../mobius/itemChats';
import { activityBoard } from './activity-board';
import { FIRST_ROWS, MORE_ROWS, MoreRows } from '../../common/library/MoreRows';
import { KEPT_EVENT, keepTurn, keptTurns, movesIn, turnId } from '../../review/ReviewStrip';
import { ReviewActions } from '../../review/ReviewBar';
import { Turns } from '../../review/Rewind';
import { botFromConversation } from './bot-view';
import { SideNew } from '../../common/library/SideNew';
import { AppSidebar, DotCharacter, SidebarRow, SidebarSearch, SidebarSection, type CharacterState } from '../../ui';
import { discardFiles } from '../../review/discard-file';
import './conversation-sidebar.css';

interface Props {
  /** Open Settings › Schedules. */
  onOpenSchedules?: () => void;
  conversations: ConversationInfo[];
  active: string;
  canStartNew: boolean;
  onNew: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => Promise<string | null>;
  /** Conversations put away, and how to put one away or bring it back. Both absent when the shell has no archive. */
  archived?: string[];
  onArchive?: (id: string, archived: boolean) => void;
  /** The button that floats or attaches the list. */
  pin?: ReactNode;
  bots: Bot[];
  mode: SideMode;
  onMode: (mode: SideMode) => void;
  /** What the Agents page in the main area shows, and how to show something else there. */
  agentView: AgentView | null;
  onShowAgent: (view: AgentView) => void;
  onNewWithBot: (bot: string) => void;
  onRemoveBot: (id: string) => Promise<BotResult<{ removedSessions: number }>>;
  onMoveBot: (id: string, direction: 'up' | 'down') => Promise<BotResult>;
}

export type SideMode = 'sessions' | 'activity' | 'bots' | 'changes';

const COLLAPSED_KEY = 'mobius.sidebar.collapsed';
function readCollapsed(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string').slice(0, 50) : [];
  } catch {
    return [];
  }
}

const ACTIVITY_TEXT = { working: 'Working…', needs_you: 'Needs your answer', failed: 'Failed' } as const;
const ACTIVITY_TONE = { working: 'good', needs_you: 'mobius', failed: 'bad' } as const;

function Row({ conversation, current, onSelect, onDelete, onArchive, isArchived, onMakeBot }: { conversation: ConversationInfo; current: boolean; onSelect: () => void; onDelete: () => void; onArchive?: (archived: boolean) => void; isArchived?: boolean; onMakeBot?: () => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // The row's hover button first, then the rest; Delete last, in red, and undone from the bar it leaves.
  const items: ContextMenuItem[] = [
    ...(onArchive ? [{ label: isArchived ? 'Bring back' : 'Archive', run: () => onArchive(!isArchived) }] : []),
    ...(onMakeBot ? [{ label: 'Make into an agent', run: onMakeBot }] : []),
    { action: 'delete' as const, danger: true, separated: !!(onArchive || onMakeBot), run: onDelete },
  ];
  const openAt = (r: DOMRect) => setMenu({ x: r.left, y: r.bottom + 4 });
  return (
    <li className="clist-item" data-current={current || undefined}
      onContextMenu={(e) => { e.preventDefault(); setMenu(e.clientX === 0 && e.clientY === 0 ? (() => { const r = e.currentTarget.getBoundingClientRect(); return { x: r.left + 12, y: r.bottom }; })() : { x: e.clientX, y: e.clientY }); }}
      onKeyDown={(e) => { if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); openAt(e.currentTarget.getBoundingClientRect()); } }}>
      <button type="button" className="clist-main" aria-current={current ? 'true' : undefined} onClick={onSelect}>
        <span className="clist-title">{conversation.title}</span>
        <span className="clist-sub">
          {conversation.activity !== 'idle' && <span className="badge" data-tone={ACTIVITY_TONE[conversation.activity]}>{conversation.theirs ? 'You have control' : ACTIVITY_TEXT[conversation.activity]}</span>}
          {relativeTime(conversation.updated_ms, Date.now())}
          {itemOfChat(readItemChats(), conversation.id) && <span className="clist-about"> · {itemOfChat(readItemChats(), conversation.id)}</span>}
        </span>
      </button>
      {onArchive && (
        <button type="button" className="clist-delete" aria-label={`${isArchived ? 'Unarchive' : 'Archive'} ${conversation.title}`} title={isArchived ? 'Bring back' : 'Put away'} onClick={() => onArchive(!isArchived)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14v3H3zM4 8v8h12V8M8 11h4" /></svg>
        </button>
      )}
      <button type="button" className="clist-delete" aria-label={`More for ${conversation.title}`} aria-haspopup="menu" aria-expanded={menu !== null} title="More (Shift+F10)" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu((m) => (m ? null : { x: r.left, y: r.bottom + 4 })); }}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="10" r="1.2" /><circle cx="10" cy="10" r="1.2" /><circle cx="15" cy="10" r="1.2" /></svg>
      </button>
      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={conversation.title} items={items} onClose={() => setMenu(null)} />, document.body)}
    </li>
  );
}

/**
 * Delete with Undo: the chat leaves the list at once, and is deleted only once the bar has gone (or another is deleted,
 * or the list closes). Undo puts it back as it was.
 */
function useUndoableDelete(onDelete: (id: string) => Promise<string | null>) {
  const [gone, setGone] = useState<{ id: string; title: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const pending = useRef<{ id: string; timer: number } | null>(null);
  const run = useRef(onDelete);
  run.current = onDelete;
  const flush = () => {
    const p = pending.current;
    if (!p) return;
    window.clearTimeout(p.timer);
    pending.current = null;
    void run.current(p.id).then((error) => { if (error) setProblem(error); });
  };
  useEffect(() => flush, []); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = (c: ConversationInfo) => {
    flush();
    setProblem(null);
    const timer = window.setTimeout(() => { flush(); setGone(null); }, 6000);
    pending.current = { id: c.id, timer };
    setGone({ id: c.id, title: c.title });
  };
  const undo = () => {
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
    setGone(null);
  };
  const bar = (
    <>
      {gone && (
        <p className="clist-undo" role="status">
          <span>Deleted “{gone.title}”</span>
          <button type="button" className="review-btn" onClick={undo}>Undo</button>
        </p>
      )}
      {problem && <p className="field-error clist-undo" role="alert">{problem}</p>}
    </>
  );
  return { hidden: gone?.id ?? null, remove, bar };
}

/** How many sessions, in words: "No sessions", "1 session", "4 sessions". */
const sessionCount = (n: number) => (n === 0 ? 'No sessions' : n === 1 ? '1 session' : `${n} sessions`);

/** An agent in the sidebar: a plain row with its name. Its actions are in the More menu (or a right-click). */
function BotRow({ bot, sessions, state, current, first, last, onOpen, onEdit, onNew, onRemove, onMove }: { bot: Bot; sessions: number; /** How its sessions stand, drawn as its character. */ state: CharacterState; current: boolean; first: boolean; last: boolean; onOpen: () => void; onEdit: () => void; onNew: () => void; onRemove: Props['onRemoveBot']; onMove: Props['onMoveBot'] }) {
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const main = bot.id === MAIN_BOT_ID;
  // Shift+F10 or the Menu key on the row opens its menu, under the row.
  const more = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const row = more.current?.parentElement;
    if (!row) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return;
      e.preventDefault();
      const r = row.getBoundingClientRect();
      setMenu({ x: r.left + 12, y: r.bottom });
    };
    row.addEventListener('keydown', onKey);
    return () => row.removeEventListener('keydown', onKey);
  }, []);
  const items: ContextMenuItem[] = [
    { label: 'New session', run: onNew },
    ...(main ? [] : [
      { action: 'rename' as const, label: 'Edit…', run: onEdit },
      { label: 'Move up', disabled: first, separated: true, run: () => void onMove(bot.id, 'up') },
      { label: 'Move down', disabled: last, run: () => void onMove(bot.id, 'down') },
      { action: 'delete' as const, label: 'Remove…', danger: true, separated: true, run: () => setConfirming(true) },
    ]),
  ];
  return (
    // Each agent has its character beside its name, showing how its sessions stand; Mobius's own row has its mark, so
    // the names line up.
    <SidebarRow icon={main ? <span className="bot-mark"><MobiusMark size={16} /></span> : <DotCharacter name={bot.name} state={state} size="small" />} label={bot.name} current={current} onSelect={onOpen} title={`${main ? 'Built in' : bot.model || 'Model from settings'} · ${sessionCount(sessions)}`}
      onContextMenu={(e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu(e.clientX === 0 && e.clientY === 0 ? { x: r.left + 12, y: r.bottom } : { x: e.clientX, y: e.clientY }); }}
      trail={<>
        <button ref={more} type="button" className="bot-more" aria-label={`More for ${bot.name}`} aria-haspopup="menu" aria-expanded={menu !== null} title="More (Shift+F10)" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu((m) => (m ? null : { x: r.left, y: r.bottom + 4 })); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="10" r="1.2" /><circle cx="10" cy="10" r="1.2" /><circle cx="15" cy="10" r="1.2" /></svg>
        </button>
        {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={bot.name} items={items} onClose={() => setMenu(null)} />, document.body)}
        {confirming && (
          <div className="bot-confirm" role="alertdialog" aria-label={`Remove ${bot.name}?`}>
            <p>{sessions > 0 ? `Remove ${bot.name} and its ${sessions === 1 ? 'session' : `${sessions} sessions`}?` : `Remove ${bot.name}?`}</p>
            <span className="botform-actions">
              <button type="button" className="btn" autoFocus onClick={() => setConfirming(false)}>Keep</button>
              <button type="button" className="btn danger" onClick={() => void onRemove(bot.id).then((r) => { if (!r.ok) setProblem(r.error); setConfirming(false); })}>Remove</button>
            </span>
          </div>
        )}
        {problem && <span className="field-error" role="alert">{problem}</span>}
      </>} />
  );
}

/** The schedules, read once and again whenever they change. */
function useScheduleList(): ScheduleInfo[] {
  const [list, setList] = useState<ScheduleInfo[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => void window.mobius.schedules?.list().then((l) => live && setList(l)).catch(() => undefined);
    load();
    const off = window.mobius.schedules?.onChange(load);
    return () => { live = false; off?.(); };
  }, []);
  return list;
}

/** What is scheduled, as a list with when each runs: the Activity page's card. Choosing one opens Settings › Schedules. */
export function ScheduledList({ onOpen, glyph }: { onOpen: () => void; /** Activity: the clock in its icon column. */ glyph?: ReactNode }) {
  const list = useScheduleList();
  if (list.length === 0) return null;
  return (
    <section aria-label="Scheduled">
      <h3 className="clist-group"><span className="group-toggle"><span>Scheduled</span><span className="group-count">{list.filter((s) => s.enabled).length}</span></span></h3>
      <ul className="clist" role="list" aria-label="Scheduled requests">
        {list.map((s) => (
          <li key={s.id}>
            <button type="button" className="clist-item scheduled-item" data-off={!s.enabled || undefined} onClick={onOpen} title="Change in Settings">
              {glyph}
              <span className="scheduled-text">
                <span className="clist-title">{s.title}</span>
                <span className="scheduled-when">{describeWhen(s.days, s.time)}{s.enabled ? '' : ' · Off'}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What is scheduled, under the conversations in the Agent sidebar: a shared section, when each runs on hover. */
function ScheduledSection({ onOpen }: { onOpen: () => void }) {
  const list = useScheduleList();
  if (list.length === 0) return null;
  return (
    <SidebarSection title="Scheduled">
      {list.map((s) => (
        // Like a chat row: the name, then when it runs on the line under it (no icon, so both start at the same edge).
        <SidebarRow key={s.id} label={s.title} sub={`${describeWhen(s.days, s.time)}${s.enabled ? '' : ' · Off'}`} title="Change in Settings." onSelect={onOpen} />
      ))}
    </SidebarSection>
  );
}

/**
 * Changes not yet kept or discarded, from today's conversations, one row per conversation: the design's Activity
 * history with Undo, for each conversation's last turn. Keep and Discard do what they do in the strip.
 */
export function ChangesWaiting({ conversations, onSelect, onRows, glyph }: {
  conversations: ConversationInfo[];
  /** Activity: the icon for a row's changes, in its icon column. */
  glyph?: (files: string[]) => ReactNode;
  onSelect: (id: string) => void;
  /** Activity (marked, Activity only): which conversations are listed, so it doesn't list them twice. */
  onRows?: (ids: string[]) => void;
}) {
  // `count`: what changed, a moved file once though both its paths changed (as the chat's strip counts it).
  const [rows, setRows] = useState<{ conversation: ConversationInfo; turn: string | null; files: string[]; count: number }[]>([]);
  const listed = rows.map((r) => r.conversation.id).join(',');
  useEffect(() => { onRows?.(listed ? listed.split(',') : []); }, [listed]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tick, setTick] = useState(0);
  const ids = conversations.map((c) => c.id).join(',');
  useEffect(() => {
    let live = true;
    void Promise.all(conversations.map(async (conversation) => {
      const r = await window.mobius.changes?.lastTurn(conversation.id).catch(() => null);
      const changes = r && 'files' in r ? r : null;
      const turn = turnId(conversation.id, changes?.checkpoint ?? null);
      const files = changes && !(turn && keptTurns().includes(turn)) ? changes.files : [];
      const sources = new Set(movesIn(files, changes?.moves).values());
      return { conversation, turn, files, count: files.filter((f) => !sources.has(f)).length };
    })).then((all) => live && setRows(all.filter((r) => r.files.length > 0)));
    const again = () => setTick((n) => n + 1);
    window.addEventListener(KEPT_EVENT, again);
    return () => { live = false; window.removeEventListener(KEPT_EVENT, again); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, tick]);
  if (rows.length === 0) return null;
  const discard = async (id: string, files: string[], turn: string | null) => {
    // Refused (one changed again since): the row stays, as its changes do.
    if (!await discardFiles(id, files)) { window.dispatchEvent(new CustomEvent(KEPT_EVENT)); return; }
    // The row goes at once (reading the turns again is slow on some computers). The core still lists a turn after it
    // is put back: settle it, and everything showing it reads it again.
    setRows((cur) => cur.filter((r) => r.conversation.id !== id));
    if (turn) keepTurn(turn); else window.dispatchEvent(new CustomEvent(KEPT_EVENT));
  };
  return (
    <section aria-label="Changes to review">
      <h3 className="clist-group"><span className="group-toggle"><span>Changes to review</span><span className="group-count">{rows.length}</span></span></h3>
      <ul className="clist" role="list" aria-label="Changes to review">
        {rows.map(({ conversation, turn, files, count }) => (
          <li key={conversation.id} className="clist-item change-row">
            {glyph?.(files)}
            <button type="button" className="clist-main" onClick={() => onSelect(conversation.id)}>
              <span className="clist-title">{conversation.title}</span>
              <span className="clist-sub">Changed {count === 1 ? '1 item' : `${count} items`}</span>
            </button>
            <span className="change-actions">
              <ReviewActions onDiscard={() => discard(conversation.id, files, turn)} onKeep={() => { if (turn) keepTurn(turn); }} discardLabel={`Discard the changes from ${conversation.title}`} keepLabel={`Keep the changes from ${conversation.title}`} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The Activity tab: what needs you, what is running, what is scheduled, and what finished today. */
function ActivityBoard({ conversations, active, onSelect, onDelete, onOpenSchedules }: { conversations: ConversationInfo[]; active: string; onSelect: (id: string) => void; onDelete: (conversation: ConversationInfo) => void; onOpenSchedules?: () => void }) {
  const board = activityBoard(conversations, new Date());
  const group = (label: string, list: ConversationInfo[]) => list.length > 0 && (
    <section aria-label={label}>
      <h3 className="clist-group"><span className="group-toggle"><span>{label}</span><span className="group-count">{list.length}</span></span></h3>
      <ul className="clist" role="list" aria-label={label}>
        {list.map((conversation) => <Row key={conversation.id} conversation={conversation} current={conversation.id === active} onSelect={() => onSelect(conversation.id)} onDelete={() => onDelete(conversation)} />)}
      </ul>
    </section>
  );
  const quiet = board.needsYou.length + board.running.length + board.doneToday.length === 0;
  const recent = [...board.doneToday].slice(0, 10);
  return (
    <>
      {group('Needs you', board.needsYou)}
      {group('Running', board.running)}
      {onOpenSchedules && <ScheduledList onOpen={onOpenSchedules} />}
      <ChangesWaiting conversations={recent} onSelect={onSelect} />
      {active && <Turns conversation={active} busy={conversations.find((c) => c.id === active)?.activity === 'working'} version={conversations.find((c) => c.id === active)?.updated_ms ?? 0} />}
      {group('Done today', board.doneToday)}
      {quiet && <p className="srow-empty side-empty">Nothing is running or waiting. Ask Mobius something, or schedule it for later.</p>}
    </>
  );
}

/** Rows of a long list, a part of them until it is scrolled near its end: there is no limit on saved chats. */
function InParts({ rows, children }: { rows: ConversationInfo[]; children: (rows: ConversationInfo[]) => ReactNode }) {
  const [drawn, setDrawn] = useState(FIRST_ROWS);
  const more = useCallback(() => setDrawn((n) => n + MORE_ROWS), []);
  return (
    <>
      {children(rows.slice(0, drawn))}
      {rows.length > drawn && <ul className="clist"><MoreRows onMore={more} /></ul>}
    </>
  );
}

export function ConversationSidebar({ conversations: everything, archived = [], onArchive, active, canStartNew, onNew, onSelect, onDelete, pin, bots, mode, onMode, agentView, onShowAgent, onNewWithBot, onRemoveBot, onMoveBot, onOpenSchedules }: Props) {
  const makeBot = async (conversation: ConversationInfo) => {
    const history = await window.mobius.agent.history(conversation.id).catch(() => []);
    const first = history.find((m) => m.role === 'user');
    // The New agent page opens filled in from it.
    onShowAgent({ kind: 'new', draft: botFromConversation(conversation.title, first && first.role === 'user' ? first.text : null) });
    onMode('bots');
  };
  const [collapsed, setCollapsed] = useState<string[]>(readCollapsed);
  const [query, setQuery] = useState('');
  const toggle = (id: string) => setCollapsed((now) => {
    const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
    try { window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch { /* kept for this session */ }
    return next;
  });
  const needle = query.trim().toLowerCase();
  const now = Date.now();
  const known = bots.map((bot) => bot.id);
  const activeBot = botOfConversation(active, known);
  // The agent whose page is open: the one chosen, or else the one you are talking to.
  const shownBot = agentView === null ? activeBot : agentView.kind === 'show' ? agentView.id : null;
  const del = useUndoableDelete(onDelete);
  const shown = everything.filter((c) => c.id !== del.hidden);
  const conversations = shown.filter((c) => !archived.includes(c.id));
  const putAway = shown.filter((c) => archived.includes(c.id));
  // Deleting the open chat moves to the next one straight away (or a new chat), as deleting it outright did.
  const removeChat = (c: ConversationInfo) => {
    if (c.id === active) { const next = conversations.find((x) => x.id !== c.id); if (next) onSelect(next.id); else onNew(); }
    del.remove(c);
  };
  // Agents' groups only once more than one agent has chats: with one, its heading only repeats the panel's.
  const grouped = bots.filter((bot) => conversations.some((c) => botOfConversation(c.id, known) === bot.id)).length > 1;
  const [showArchived, setShowArchived] = useState(false);
  const searchable = mode !== 'bots' && everything.length > 0;
  const sessionsOf = (id: string) => conversations.filter((c) => botOfConversation(c.id, known) === id);
  // Runs that are waiting for you, Mobius's own among them, as From Mobius counts everywhere else.
  const waiting = conversations.filter((c) => c.activity === 'needs_you' || c.waiting > 0).length;
  return (
    <AppSidebar label="Threads" className="agent-side">
      {/* Agents and Activity open from the rail; the sidebar shows the list of the one you are in. */}
      {/* Search on its own row, as in Mail; the pin goes on the first section's quiet heading. */}
      {searchable && <SidebarSearch label="Search threads" placeholder="Search threads" value={query} onChange={setQuery} />}
      {mode === 'activity' && pin && <div className="side-head"><span className="side-title">Activity</span><span className="side-actions">{pin}</span></div>}
      {mode === 'activity' ? (
        <ActivityBoard conversations={conversations} active={active} onSelect={onSelect} onDelete={removeChat} onOpenSchedules={onOpenSchedules} />
      ) : mode === 'bots' ? (
        <>
          <SideNew item="agent" onNew={() => onShowAgent({ kind: 'new', draft: EMPTY_DRAFT })} />
          <SidebarSection title="Agents" {...(pin ? { action: pin } : {})}>
            {bots.map((bot, index) => (
              <BotRow key={bot.id} bot={bot} first={index <= 1} last={index === bots.length - 1} onMove={onMoveBot} sessions={sessionsOf(bot.id).length} state={characterState(sessionsOf(bot.id))} current={shownBot === bot.id} onOpen={() => onShowAgent({ kind: 'show', id: bot.id })} onEdit={() => onShowAgent({ kind: 'show', id: bot.id, editing: true })} onNew={() => { onNewWithBot(bot.id); onMode('sessions'); }} onRemove={onRemoveBot} />
            ))}
          </SidebarSection>
          {/* What agents did that waits for you, as Mail's Suggested replies: it opens in Activity. */}
          <SidebarSection title="From Mobius">
            <SidebarRow label="Runs waiting for you" count={waiting} title={waiting > 0 ? `${waiting} to review` : 'Nothing waiting'} onSelect={() => onMode('activity')} />
          </SidebarSection>
        </>
      ) : shown.length === 0 ? (
        <p className="srow-empty side-empty">Nothing yet. Threads appear here once you send a message.</p>
      ) : (
        <>
          {pin && <div className="side-head"><span className="side-actions">{pin}</span></div>}
          {bots.map((bot) => {
            const all = sessionsOf(bot.id);
            const rows = needle ? all.filter((c) => c.title.toLowerCase().includes(needle)) : all;
            if (rows.length === 0) return null;
            const shut = grouped && !needle && collapsed.includes(bot.id);
            const headed = !needle && rows.length >= DAY_HEADINGS_FROM;
            const working = all.filter((c) => c.activity === 'working').length;
            const waiting = all.filter((c) => c.activity === 'needs_you').length;
            return (
              <section key={bot.id} aria-label={grouped ? bot.name : undefined}>
                {grouped && (
                  <h3 className="clist-group">
                    <button type="button" className="group-toggle" aria-expanded={!shut} onClick={() => toggle(bot.id)}>
                      <svg className="chev" viewBox="0 0 12 12" aria-hidden="true" data-open={!shut || undefined}><path d="M4.5 3 7.5 6 4.5 9" /></svg>
                      <span>{bot.name}</span>
                      {shut && waiting > 0 && <span className="badge" data-tone="warn">Needs you</span>}
                      {shut && waiting === 0 && working > 0 && <span className="badge" data-tone="good">Working…</span>}
                      <span className="group-count">{rows.length}</span>
                    </button>
                  </h3>
                )}
                {/* Newest first; a long list gets day headings (not while searching). */}
                {!shut && <InParts key={needle} rows={rows}>{(part) => chatsByDay(part, now).map((day) => (
                  <div key={day.label} className="clist-dayset">
                    {headed && <h4 className="clist-day">{day.label}</h4>}
                    <ul className="clist" role="list" aria-label={headed ? day.label : undefined}>
                      {day.rows.map((conversation) => (
                        <Row key={conversation.id} conversation={conversation} current={conversation.id === active} onSelect={() => onSelect(conversation.id)} onDelete={() => removeChat(conversation)} {...(onArchive ? { onArchive: (on: boolean) => onArchive(conversation.id, on) } : {})} onMakeBot={() => void makeBot(conversation)} />
                      ))}
                    </ul>
                  </div>
                ))}</InParts>}
              </section>
            );
          })}
          {onOpenSchedules && !needle && <ScheduledSection onOpen={onOpenSchedules} />}
          {onArchive && putAway.length > 0 && (
            <section aria-label="Archived">
              <h3 className="clist-group">
                <button type="button" className="group-toggle" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)}>
                  <svg className="chev" viewBox="0 0 12 12" aria-hidden="true" data-open={showArchived || undefined}><path d="M4.5 3 7.5 6 4.5 9" /></svg>
                  <span>Archived</span>
                  <span className="group-count">{putAway.length}</span>
                </button>
              </h3>
              {showArchived && (
                <InParts rows={putAway}>{(part) => <ul className="clist" role="list" aria-label="Archived sessions">
                  {part.map((conversation) => (
                    <Row key={conversation.id} conversation={conversation} current={conversation.id === active} isArchived onSelect={() => onSelect(conversation.id)} onDelete={() => removeChat(conversation)} onArchive={(on) => onArchive(conversation.id, on)} />
                  ))}
                </ul>}</InParts>
              )}
            </section>
          )}
          {needle && bots.every((bot) => !sessionsOf(bot.id).some((c) => c.title.toLowerCase().includes(needle))) && <p className="srow-empty side-empty">No thread matches “{query.trim()}”.</p>}
        </>
      )}
      {del.bar}
    </AppSidebar>
  );
}
