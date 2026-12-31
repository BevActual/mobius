import { linesOf, useIn } from '../../common/between/handing';
import { Fragment, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ContextType, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { AppSidebar, BAR_ICONS, OneBarEnd, OneBarTools, OneTool, useOneBar, useNoSide, Confirm, Menu, PanelLayout, PointMenu, Popover, UndoToast, SidebarRow, SidebarSearch, SidebarSection, ToolbarControls, type MenuEntry, type PanelSpec } from '../../ui';
import { EmptyState } from '../../common/basics/EmptyState';
import { MAX_FILE, type MessagesState } from './useMessages';
import { pickFromMobius } from '../../common/between/PickFromMobius';
import { TeamChatAdd } from './messages-team';
import { CallBar, CallElsewhere, joinCall, useCall, useCallPeople } from './messages-call';
import { SERVICE_NAMES, accountsFor, channelGroups, isSpaceAccount, railEntries, spaceSizeText, spaceStatusText, type RailEntry, channelLabel, firstUnread, lastReplyLabel, mentionParts, myName, runs, unreadLabel } from './messages-view';
import { dayLabel, nearDayLabel, timeLabel } from '../../common/time/dates';
import { type ChatChannel, type ChatFile, type ChatMessage, type FoundEntry, type SpaceStatus } from '@mobius/shared';
import { conversationKey, hasDraft, setDraft as keepDraft, setMuted, setPinned, useMessagesPrefs, messagesPrefs } from './messages-prefs';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { MobiusAnswerReview, MobiusWorking } from './messages-mobius';
import { siteHue } from '../browser/browser-spaces';
import { useSpace } from './useSpace';
import { ContactPanel } from '../../common/people/ContactPanel';
import { Asked, AskedText, FreeFor, type PickedAsk, type PickedTask } from './FreeFor';
import { TaskOffer } from '../../common/time/TaskOffer';
import { taskSaid } from '../../common/time/days-said';
import { makeTasks } from '../../common/time/make-tasks';
import { messagePieces, plainText, type TextPiece } from './messages-text';
import { complete, completingAt, emojiFor, peopleFor } from './messages-complete';
import { Face, hueOf } from '../../common/people/Face';
import { ForwardDialog, forwardedText } from './messages-forward';
import type { HubTarget } from '../../common/work/search-hub';
import { clipToNotes } from '../browser/reader/clip';
import { MessageFoot } from './MessageFoot';
import { Offers, useOffers } from './MessageOffers';
import type { Offer } from './messages-do';
import { workspaceFile } from '../../common/between/file-out';
import { shownName } from '../../common/library/files-view';
import { MessagesList, shownEntries } from './MessagesList';
import { conversationMenu } from './messages-menu';
import { setRailChoice, useRailChoice } from './messages-rail';
import './messages.css';

export { useRailChoice };

/** A conversation's leading slot: a # for a channel, the person's initials for a direct message or group. */
function ConversationLead({ name, kind }: { name: string; kind: 'channel' | 'direct' | 'group' }) {
  return <span className="msg-lead" aria-hidden="true">{kind !== 'direct' ? <svg viewBox="0 0 16 16"><path d="M6 2.5 4.5 13.5M11.5 2.5 10 13.5M3 6h10.5M2.5 10H13" /></svg> : <Face name={name} size={18} />}</span>;
}

/** A rail entry's mark: the Mobius mark for your own space, stacked inboxes for All, the account's initial otherwise. */
function RailMark({ entry }: { entry: RailEntry }) {
  if (entry.id === 'space') return <MobiusMark size={18} />;
  if (entry.id === 'all') return <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 8.5h12v7.5H4zM4 12.5h3.5l1 1.5h3l1-1.5H16M5.5 6h9M7 3.5h6" /></svg>;
  return <span className="msg-rail-chip" data-hue={siteHue(entry.label)} aria-hidden="true">{entry.label.slice(0, 1).toUpperCase()}</span>;
}

/** The space while it is not running yet: what it is doing (the first download with its size), or why not and Try again. */
function SpaceStatusRow({ status, onRetry, className = 'msg-space-status' }: { status: SpaceStatus; onRetry: () => void; className?: string }) {
  const text = spaceStatusText(status);
  if (!text) return null;
  const failed = status.state === 'failed';
  const size = spaceSizeText(status);
  return (
    <div className={className} role={failed ? 'alert' : 'status'}>
      <p>{text}</p>
      {status.state === 'downloading' && status.total > 0 && <progress aria-label="Downloading your Mobius space" max={status.total} value={status.done} />}
      {size && <p className="msg-space-size">{size}</p>}
      {failed && <button type="button" className="btn" onClick={onRetry}>Try again</button>}
    </div>
  );
}

/**
 * The Messages list panel, Conversations: a rail down the left (All, your own Mobius space, then each account, as in
 * Discord), and beside it the chosen one's channels and people, unread ones in medium weight. Choosing the Mobius space
 * starts it, and the first time downloads it, with its progress shown here.
 */
export function MessagesSidebar(props: { messages: MessagesState; pin?: ReactNode }) {
  return useNoSide() ? <MessagesList messages={props.messages} /> : <RailSidebar {...props} />;
}

function RailSidebar({ messages, pin }: { messages: MessagesState; pin?: ReactNode }) {
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<{ channel: ChatChannel; x: number; y: number } | null>(null);
  const prefs = useMessagesPrefs();
  const rail = useRailChoice();
  const space = useSpace();
  const teams = messages.teams;
  const entries = railEntries(messages.accounts);
  const chosen = entries.some((e) => e.id === rail) ? rail : 'all';
  // Choosing the space (now, or on coming back to it) starts it; never before that.
  const openSpace = space.open;
  useEffect(() => { if (chosen === 'space') openSpace(); }, [chosen, openSpace]);
  const q = query.trim().toLowerCase();
  const groups = channelGroups(accountsFor(chosen, messages.accounts), messages.channels);
  const spaceWaiting = chosen === 'space' && (space.status.state !== 'running' || groups.length === 0);
  const isPinned = (c: ChatChannel) => prefs.pinned.includes(conversationKey(c.account, c.id));
  const matches = (c: ChatChannel) => !q || c.name.toLowerCase().includes(q);
  // Pinned conversations from every account shown, in the order they were pinned.
  const pinned = prefs.pinned.flatMap((k) => groups.flatMap((g) => g.channels).filter((c) => conversationKey(c.account, c.id) === k && matches(c)));
  const row = (c: ChatChannel, service?: string) => {
    const key = conversationKey(c.account, c.id);
    const muted = prefs.muted.includes(key);
    const count = muted ? 0 : c.mentions || c.unread;
    const draft = hasDraft(prefs, key) && !(messages.open?.account === c.account && messages.open.channel === c.id);
    const sub = draft ? <span className="msg-draft-mark">Draft</span> : (c.bridge ?? service);
    return (
      <SidebarRow key={key} icon={<ConversationLead name={c.name} kind={c.kind} />} label={c.name.replace(/^#/, '')} {...(count ? { count } : {})} {...(sub ? { sub } : {})} quiet={muted}
        title={[unreadLabel(c) || channelLabel(c), muted ? 'Muted' : '', draft ? 'Draft not sent' : ''].filter(Boolean).join(' · ')}
        current={messages.open?.account === c.account && messages.open.channel === c.id}
        onSelect={() => messages.choose({ account: c.account, channel: c.id })}
        onContextMenu={(e) => { e.preventDefault(); setMenu({ channel: c, x: e.clientX, y: e.clientY }); }} />
    );
  };
  const serviceOf = (c: ChatChannel) => { const a = messages.accounts.find((x) => x.id === c.account); return a ? (teams.has(a.id) ? 'Team' : SERVICE_NAMES[a.service]) : undefined; };
  return (
    <AppSidebar label="Conversations" className="messages-side">
      <div className="msg-rail-wrap">
        <nav className="msg-rail" aria-label="Accounts">
          {entries.map((e) => (
            <button key={e.id} type="button" className="msg-rail-entry" aria-label={e.label} title={e.label} aria-pressed={chosen === e.id} onClick={() => setRailChoice(e.id)}>
              <RailMark entry={e} />
            </button>
          ))}
        </nav>
        <div className="msg-rail-list">
          <SidebarSearch label="Find a conversation" value={query} onChange={setQuery} />
          {chosen === 'space' && !space.available && <p className="side-empty">Your Mobius space runs in the desktop app.</p>}
          {chosen === 'space' && space.available && spaceWaiting && <p className="side-empty">Channels appear here once it’s ready.</p>}
          {chosen !== 'space' && groups.length === 0 && <p className="side-empty">{messages.available ? 'No accounts yet.' : 'Accounts are not set up yet.'}</p>}
          {pinned.length > 0 && (
            <SidebarSection title="Pinned" {...(pin ? { action: pin } : {})}>
              {pinned.map((c) => row(c, groups.length > 1 ? serviceOf(c) : undefined))}
            </SidebarSection>
          )}
          {groups.map(({ account, channels }, i) => {
            const shown = channels.filter((c) => matches(c) && !isPinned(c));
            if (q && shown.length === 0) return null;
            const team = teams.get(account.id);
            // A team's own chat: named as the team, with a new channel or a direct message from its "+".
            const add = team && account.status === 'ready'
              ? <TeamChatAdd account={account} team={team} onOpen={(room) => { void messages.refresh().then(() => messages.choose({ account: account.id, channel: room })); }} />
              : null;
            const first = i === 0 && pin && pinned.length === 0 ? pin : null;
            const action = add && first ? <>{first}{add}</> : add ?? first;
            return (
              <SidebarSection key={account.id} title={`${account.name} · ${team ? 'Team' : SERVICE_NAMES[account.service]}`} {...(action ? { action } : {})}>
                {account.status !== 'ready' && <li className="side-empty">{account.message ?? (account.status === 'signed-out' ? 'Signed out. Sign in again in Settings.' : 'This account cannot be reached.')}</li>}
                {shown.map((c) => row(c))}
              </SidebarSection>
            );
          })}
        </div>
      </div>
      {menu && <PointMenu x={menu.x} y={menu.y} label={channelLabel(menu.channel)} onClose={() => setMenu(null)} entries={conversationMenu(messages, menu.channel, prefs)} />}
    </AppSidebar>
  );
}

/** What Find in conversation looks for, so each place it is found is marked. */
const FindText = createContext('');

/** Words with each place Find found marked. */
function Found({ text }: { text: string }) {
  const q = useContext(FindText);
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  const out: ReactNode[] = [];
  let at = 0;
  for (let i = lower.indexOf(q); i >= 0; i = lower.indexOf(q, i + q.length)) {
    if (i > at) out.push(text.slice(at, i));
    out.push(<mark key={i} className="messages-found">{text.slice(i, i + q.length)}</mark>);
    at = i + q.length;
  }
  if (at < text.length) out.push(text.slice(at));
  return <>{out}</>;
}

/** Words with each mention of the person as a chip. */
function Mentions({ text, me }: { text: string; me: string | null }) {
  const { parts } = mentionParts(text, me);
  return <>{parts.map((p, i) => (p.me ? <span key={i} className="messages-mention"><Found text={p.text} /></span> : <Found key={i} text={p.text} />))}</>;
}

/** Opens a link from a message in Mobius's browser. */
const openLink = (url: string) => { void window.mobius.browser.open(url); };

function Pieces({ list, me }: { list: readonly TextPiece[]; me: string | null }) {
  return <>{list.map((p, i) => {
    switch (p.kind) {
      case 'text': return <AskedText key={i} text={p.text} draw={(words) => <Mentions text={words} me={me} />} />;
      case 'bold': return <strong key={i}><Pieces list={p.pieces} me={me} /></strong>;
      case 'italic': return <em key={i}><Pieces list={p.pieces} me={me} /></em>;
      case 'strike': return <s key={i}><Pieces list={p.pieces} me={me} /></s>;
      case 'code': return <code key={i} className="messages-code"><Found text={p.text} /></code>;
      case 'block': return <pre key={i} className="messages-block"><code><Found text={p.text} /></code></pre>;
      case 'quote': return <blockquote key={i} className="messages-quote"><Pieces list={p.pieces} me={me} /></blockquote>;
      case 'link': return <a key={i} className="messages-link" href={p.url} title={p.url} onClick={(e) => { e.preventDefault(); openLink(p.url); }}><Found text={p.text} /></a>;
    }
  })}</>;
}

/** The text of a message: links, bold, italic, struck-out, code and quotes, each mention of the person as a chip. */
function MessageText({ text, me }: { text: string; me: string | null }) {
  const pieces = useMemo(() => messagePieces(text), [text]);
  return <Pieces list={pieces} me={me} />;
}

/** A thread under a message: who replied (their initials), how many replies, and when the last came. Opens it beside. */
function ThreadLink({ m, onOpen }: { m: ChatMessage; onOpen: () => void }) {
  const n = m.replies ?? 0;
  const who = (m.repliers ?? []).slice(0, 3);
  return (
    <button type="button" className="messages-thread" onClick={onOpen}>
      {who.length > 0 && <span className="messages-thread-who" aria-hidden="true">{who.map((r) => <Face key={r.name} name={r.name} size={20} />)}</span>}
      <span className="messages-thread-count">{n} {n === 1 ? 'reply' : 'replies'}</span>
      {m.lastReply !== undefined && <span className="messages-thread-last">{lastReplyLabel(m.lastReply)}</span>}
    </button>
  );
}

/** What can be done to a message besides replying and copying, where its service allows it. */
export interface MessageActions {
  react?: (m: ChatMessage, emoji: string) => void;
  link?: (m: ChatMessage) => Promise<string | null>;
  unread?: (m: ChatMessage) => void;
  /** A task from its words, or one for each line of a list in it. */
  task?: (m: ChatMessage) => void;
  /** Its words on a page in Notes. */
  note?: (m: ChatMessage) => void;
  /** Its lines in a document, a slide, a note or a whiteboard. */
  use?: (m: ChatMessage) => void;
  /** Its words in another conversation's box, for the person to send. */
  forward?: (m: ChatMessage) => void;
  /** The person's own messages only. */
  edit?: (m: ChatMessage) => void;
  remove?: (m: ChatMessage) => void;
}

/** The quick reactions offered on a message. */
export const QUICK_REACTIONS = ['👍', '❤️', '😄', '🎉', '👀', '✅'] as const;

/** What a message's More menu holds. The words of a file are only its name, so they are not offered. */
function moreEntries(m: ChatMessage, actions: MessageActions | undefined, copyLink: { label: string; run: () => void }): MenuEntry[] {
  const words = !m.file && m.text.trim() !== '';
  const own: MenuEntry[] = [
    ...(m.author.me && actions?.edit ? [{ label: 'Edit message', run: () => actions.edit!(m) }] : []),
    ...(m.author.me && actions?.remove ? [{ label: 'Delete message…', danger: true, run: () => actions.remove!(m) }] : []),
  ];
  return [
    ...(words && actions?.task ? [{ label: 'Make a task', run: () => actions.task!(m) }] : []),
    ...(words && actions?.note ? [{ label: 'Save to Notes', run: () => actions.note!(m) }] : []),
    ...(words && actions?.use ? [{ label: 'Use in…', run: () => actions.use!(m) }] : []),
    ...(words && actions?.forward ? [{ label: 'Forward…', run: () => actions.forward!(m) }] : []),
    ...(actions?.link ? [copyLink] : []),
    ...(actions?.unread ? [{ label: 'Mark unread', run: () => actions.unread!(m) }] : []),
    ...own.map((e, i) => ({ ...e, separated: i === 0 })),
  ];
}
/** A message's words without the marks that shape them. */
const wordsOf = (m: ChatMessage): string => plainText(messagePieces(m.text));
const copyWords = (text: string) => navigator.clipboard?.writeText(text).catch(() => undefined);

/** A message's tools, shown while the pointer or the keyboard is on it: react, reply in its thread, copy, and more. */
function MessageTools({ m, onThread, actions }: { m: ChatMessage; onThread?: (id: string) => void; actions?: MessageActions }) {
  const [copied, setCopied] = useState<'text' | 'link' | null>(null);
  const [picking, setPicking] = useState(false);
  const flash = (what: 'text' | 'link') => { setCopied(what); window.setTimeout(() => setCopied(null), 1200); };
  const copy = () => { void navigator.clipboard?.writeText(m.text).then(() => flash('text')).catch(() => undefined); };
  const copyLink = async () => {
    const url = await actions?.link?.(m);
    if (url) await navigator.clipboard?.writeText(url).then(() => flash('link')).catch(() => undefined);
  };
  const more = moreEntries(m, actions, { label: copied === 'link' ? 'Link copied' : 'Copy link', run: () => { void copyLink(); } });
  return (
    <span className="messages-tools" role="toolbar" aria-label="Message" data-open={picking || undefined}>
      {actions?.react && (
        <Popover label="React" side="top" align="end" open={picking} onOpenChange={setPicking} className="messages-react-pick"
          trigger={<button type="button" className="icon-btn" aria-label="React" title="React"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" /><path d="M5.8 9.4c.5.8 1.3 1.2 2.2 1.2s1.7-.4 2.2-1.2M6 6.4h.01M10 6.4h.01" /></svg></button>}>
          {QUICK_REACTIONS.map((e) => {
            const mine = (m.reactions ?? []).some((r) => r.emoji === e && r.mine);
            return <button key={e} type="button" aria-pressed={mine} aria-label={mine ? `Take back ${e}` : `React ${e}`} onClick={() => { setPicking(false); actions.react!(m, e); }}>{e}</button>;
          })}
        </Popover>
      )}
      {onThread && !m.thread && (
        <button type="button" className="icon-btn" aria-label="Reply in thread" title="Reply in thread" onClick={() => onThread(m.id)}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3.5h10v7H7l-3 2.5v-2.5H3z" /></svg>
        </button>
      )}
      <button type="button" className="icon-btn" aria-label={copied === 'text' ? 'Copied' : 'Copy text'} title={copied === 'text' ? 'Copied' : 'Copy text'} onClick={copy}>
        {copied === 'text'
          ? <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg>
          : <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5" /><path d="M10.5 3.5v-.5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v5.5a1 1 0 0 0 1 1h.5" /></svg>}
      </button>
      {more.length > 0 && (
        <Menu label="More for this message" side="bottom" align="end" entries={more}
            trigger={<button type="button" className="icon-btn" aria-label="More for this message" title="More"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h.01M8 8h.01M12.5 8h.01" strokeWidth="2.4" /></svg></button>} />
      )}
    </span>
  );
}

/**
 * Messages by sender, oldest first, stacked against the box to write in and kept scrolled to the newest; `onThread`
 * opens a message's replies. `newFrom` is the first message not read when the conversation opened, under a "New" line.
 */
/** Opening and saving a message's attachment, where the conversation's service allows it (Matrix). */
interface FileOps { data: (file: ChatFile) => Promise<string | null>; save: (file: ChatFile) => void }
const Files = createContext<FileOps | null>(null);
/** Pictures shown in the log are read once per address while Mobius is open. */
const pictures = new Map<string, Promise<string | null>>();
const PICTURE_MOST = 10 * 1024 * 1024;

const sizeText = (n?: number) => (n === undefined ? '' : n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** A picture, video, sound or file in a message: a picture shown in the log, anything else a card; Save puts it with the Browser's downloads. */
function MessageFile({ file }: { file: ChatFile }) {
  const ops = useContext(Files);
  const [src, setSrc] = useState<string | null>(null);
  const picture = file.kind === 'picture' && (file.size ?? 0) <= PICTURE_MOST;
  useEffect(() => {
    if (!picture || !ops) return undefined;
    let live = true;
    let made = pictures.get(file.url);
    if (!made) {
      made = ops.data(file).then((data) => {
        if (!data) { pictures.delete(file.url); return null; }
        // A data: address: the shell's CSP lets pictures come from data: but not blob:.
        const mime = /^image\/[\w.+-]+$/.test(file.mime ?? '') ? file.mime! : 'image/png';
        return `data:${mime};base64,${data}`;
      });
      pictures.set(file.url, made);
    }
    void made.then((url) => { if (live) setSrc(url); });
    return () => { live = false; };
  }, [picture, ops, file]);
  const save = ops ? <button type="button" className="btn quiet messages-file-save" aria-label={`Save ${file.name}`} title="Save to your downloads" onClick={() => ops.save(file)}>Save</button> : null;
  if (picture) return (
    <figure className="messages-picture">
      {src ? <img src={src} alt={file.name} /> : <span className="messages-picture-wait" role="img" aria-label={`${file.name}, loading`} />}
      <figcaption><span>{file.name}</span>{save}</figcaption>
    </figure>
  );
  return (
    <div className="messages-file" role="group" aria-label={file.name}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 2.5h6l3 3v12h-9zM11.5 2.5v3h3" /></svg>
      <span className="messages-file-name">{file.name}</span>
      {file.size !== undefined && <span className="messages-file-size">{sizeText(file.size)}</span>}
      {save}
    </div>
  );
}

function MessageLog({ label, list, onThread, onPerson, newFrom = null, actions, found = null, earlier, working, workingAtEnd = false, beginning, onAsked, onTask, under }: { /** What can be done about a message, under it. */ under?: (m: ChatMessage) => ReactNode; /** A deadline in someone's message was picked. */ onTask?: (m: ChatMessage, p: PickedTask) => void; /** A time asked for in someone's message was picked. */ onAsked?: (p: PickedAsk) => void; /** What stands over the first message. */ beginning?: ReactNode; label: string; list: readonly ChatMessage[]; onThread?: (id: string) => void; actions?: MessageActions; /** Messages that asked Mobius, still being worked on: a line under each. */ working?: ReadonlySet<string>; /** Mobius is working on an answer for this thread: a line at its end. */ workingAtEnd?: boolean; /** Shows who wrote a run in the Person panel. */ onPerson?: (author: ChatMessage['author']) => void; newFrom?: string | null; /** The message Find is on, brought into view. */ found?: string | null; /** Older messages: read when the log is scrolled to its top. */ earlier?: { more: boolean; reading: boolean; read: () => void } }) {
  const log = useRef<HTMLDivElement>(null);
  const grouped = useMemo(() => runs(list), [list]);
  const me = useMemo(() => myName(list), [list]);
  // One for each message, kept while it is the same one, so its words are read once.
  const asked = useRef(new Map<string, { m: string; by: typeof onTask; with: NonNullable<ContextType<typeof Asked>> }>());
  const askedBy = (m: ChatMessage) => {
    const was = asked.current.get(m.id);
    if (was && was.with.onPick === onAsked && was.by === onTask && was.m === m.text) return was.with;
    const now = { who: m.author.name, sent: m.at, text: wordsOf(m), onPick: onAsked!, ...(onTask ? { onTask: (p: PickedTask) => onTask(m, p) } : {}) };
    asked.current.set(m.id, { m: m.text, by: onTask, with: now });
    return now;
  };
  // A new message at the end scrolls to it; older ones put above keep what was in view where it was.
  const shape = useRef<{ first?: string; last?: string; height: number }>({ height: 0 });
  useLayoutEffect(() => {
    const el = log.current;
    if (!el) return;
    const was = shape.current;
    const first = list[0]?.id;
    const last = list[list.length - 1]?.id;
    if (was.last === last && was.first !== first && was.first !== undefined) el.scrollTop += el.scrollHeight - was.height;
    else el.scrollTop = el.scrollHeight;
    shape.current = { first, last, height: el.scrollHeight };
  }, [list]);
  // The newest message stays in view when the log gets shorter: a line about something saved, a box grown by its words.
  const atEnd = useRef(true);
  useEffect(() => {
    const el = log.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(() => { if (atEnd.current) el.scrollTop = el.scrollHeight; });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const onScroll = () => {
    const el = log.current;
    if (el) atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    if (el && earlier?.more && !earlier.reading && el.scrollTop < 80) earlier.read();
  };
  // It may be read only after it was asked for (a conversation opened at a message).
  const foundHere = !!found && list.some((m) => m.id === found);
  useEffect(() => {
    if (!found) return;
    const el = log.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(found)}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [found, foundHere]);
  // The same menu as More, with the hover tools' own actions over it, and Copy for words picked in the message.
  const [menu, setMenu] = useState<{ x: number; y: number; m: ChatMessage; picked: string } | null>(null);
  const openMenu = (e: React.MouseEvent, m: ChatMessage) => {
    e.preventDefault();
    const s = window.getSelection();
    const picked = s && !s.isCollapsed && e.currentTarget.contains(s.anchorNode) && e.currentTarget.contains(s.focusNode) ? s.toString() : '';
    setMenu({ x: e.clientX, y: e.clientY, m, picked });
  };
  const menuEntries = ({ m, picked }: { m: ChatMessage; picked: string }): MenuEntry[] => {
    const more = moreEntries(m, actions, { label: 'Copy link', run: () => { void actions?.link?.(m).then((url) => { if (url) void copyWords(url); }); } });
    return [
      ...(onThread && !m.thread ? [{ label: 'Reply in thread', run: () => onThread(m.id) }] : []),
      { label: picked ? 'Copy' : 'Copy text', run: () => void copyWords(picked || m.text) },
      ...more.map((e, i) => (i === 0 ? { ...e, separated: true } : e)),
    ];
  };
  return (
    <div ref={log} className="messages-log" role="log" aria-label={label} onScroll={onScroll}>
      {earlier?.more && (
        <div className="messages-earlier">
          <button type="button" className="btn" disabled={earlier.reading} onClick={earlier.read}>{earlier.reading ? 'Reading earlier messages…' : 'Show earlier messages'}</button>
        </div>
      )}
      {grouped.length > 0 && !earlier?.more && beginning}
      {grouped.length === 0 && !workingAtEnd && <p className="messages-none">No messages here yet.</p>}
      {grouped.map((run, i) => {
        const isNew = newFrom !== null && run.messages.some((m) => m.id === newFrom);
        return (
        <Fragment key={run.messages[0]!.id}>
        {/* Each day starts under its name ("Today", "Yesterday", "Thu, 12 Nov"), so a run says only its time. */}
        {(i === 0 || new Date(grouped[i - 1]!.at).toDateString() !== new Date(run.at).toDateString()) && (
          <div className="messages-day" role="separator"><span>{nearDayLabel(run.at) ?? dayLabel(run.at, { weekday: 'short' })}</span></div>
        )}
        {isNew && run.messages[0]!.id === newFrom && <div className="messages-new" role="separator" aria-label="New messages"><span>New</span></div>}
        <article className="messages-run" data-me={run.author.me || undefined} data-mention={!run.author.me && run.messages.some((m) => mentionParts(m.text, me).mine) ? true : undefined}>
          {!run.author.me && <Face name={run.author.name} size={32} className="messages-face" />}
          <header style={{ '--hue': hueOf(run.author.name) } as CSSProperties}>{onPerson && !run.author.me ? <button type="button" className="messages-author" title={`About ${run.author.name}`} onClick={() => onPerson(run.author)}><strong>{run.author.name}</strong></button> : <strong>{run.author.name}</strong>} <time dateTime={new Date(run.at).toISOString()}>{timeLabel(new Date(run.at))}</time></header>
          {run.messages.map((m, j) => (
            <Fragment key={m.id}>
            {isNew && j > 0 && m.id === newFrom && <div className="messages-new" role="separator" aria-label="New messages"><span>New</span></div>}
            <div className="messages-one" data-id={m.id} data-found={found === m.id || undefined} data-mobius={m.mobius ? true : undefined} onContextMenu={(e) => openMenu(e, m)}>
              {/* Mobius's answer to an "@Mobius", posted as the person who asked: said so, in Mobius's dashed edge. */}
              {m.mobius && <span className="messages-mobius-by"><MobiusMark size={12} />Mobius{m.author.me ? '' : ` for ${m.author.name}`}</span>}
              {m.file ? <MessageFile file={m.file} /> : <div className="messages-text" data-emoji={onlyEmoji(m.text) || undefined}>{m.author.me || m.mobius || !onAsked ? <MessageText text={m.text} me={m.author.me ? null : me} /> : <Asked.Provider value={askedBy(m)}><MessageText text={m.text} me={me} /></Asked.Provider>}{m.edited && <span className="messages-edited"> (edited)</span>}</div>}
              {m.mobius && m.author.me && m.mobius.changed > 0 && <MobiusAnswerReview conversation={m.mobius.conversation} />}
              {(m.reactions?.length ?? 0) > 0 && (
                <ul className="messages-reactions" aria-label="Reactions">{m.reactions!.map((r) => (
                  <li key={r.emoji} data-mine={r.mine || undefined}>
                    {actions?.react
                      ? <button type="button" aria-pressed={r.mine ?? false} aria-label={`${r.emoji} ${r.count}${r.mine ? ', yours: take back' : ''}`} onClick={() => actions.react!(m, r.emoji)}>{r.emoji} {r.count}</button>
                      : <>{r.emoji} {r.count}</>}
                  </li>
                ))}</ul>
              )}
              {onThread && (m.replies ?? 0) > 0 && <ThreadLink m={m} onOpen={() => onThread(m.id)} />}
              {under?.(m)}
              <MessageTools m={m} onThread={onThread} actions={actions} />
            </div>
            {working?.has(m.id) && <MobiusWorking />}
            </Fragment>
          ))}
        </article>
        </Fragment>
        );
      })}
      {workingAtEnd && <MobiusWorking />}
      {menu && <PointMenu x={menu.x} y={menu.y} label="Message" entries={menuEntries(menu)} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** Up to three emoji and nothing else: shown large, without a bubble. */
const onlyEmoji = (text: string) => /^(?:\s*(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})[\p{Emoji_Modifier}\u200d\ufe0f\p{Extended_Pictographic}]*){1,3}\s*$/u.test(text);

/** Where a conversation begins: whose it is, large, over its first message. */
function Beginning({ name, kind, on, people }: { name: string; kind: 'channel' | 'direct' | 'group'; on: string; people: readonly string[] }) {
  return (
    <div className="messages-beginning" aria-hidden="true">
      {kind === 'direct' ? <Face name={name} size={64} /> : <span className="messages-faces">{people.slice(0, 4).map((n) => <Face key={n} name={n} size={44} />)}</span>}
      <strong>{kind === 'channel' ? `#${name.replace(/^#/, '')}` : name}</strong>
      <span>{on}</span>
    </div>
  );
}

const HINT = 'Enter sends, Shift+Enter new line, @ for people, : for emoji';

/**
 * A box to write in; Enter sends, Shift+Enter starts a new line. Only the person sends. Opening a channel from the list
 * puts the keyboard here, as in Slack, unless something else (Mobius's box, a search) has it.
 */
function Compose({ label, reset, onSend, put, onFiles, people = [], editing = null, onSave, onCancelEdit, onEditLast }: {
  label: string; reset: string; onSend: (text: string) => Promise<boolean>;
  /** Words to put in the box, after what is there: a reply that was picked. */
  put?: { text: string; n: number } | null;
  /** Files chosen, dropped or pasted, sent one by one; none where the service can't take them. */
  onFiles?: (files: File[]) => Promise<void>;
  /** Names offered after @, most recent writers first. */
  people?: readonly string[];
  /** One of the person's own messages being changed: the box holds its words until saved or Esc. */
  editing?: ChatMessage | null; onSave?: (m: ChatMessage, text: string) => Promise<boolean>; onCancelEdit?: () => void;
  /** Up in an empty box changes the person's last message, as in Slack. */
  onEditLast?: () => void;
}) {
  // What was written and not sent stays with its conversation (or thread), on this computer, until it is sent.
  const [draft, setDraftNow] = useState(() => messagesPrefs().drafts[reset] ?? '');
  const [changed, setChanged] = useState('');
  const [sending, setSending] = useState(false);
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const value = editing ? changed : draft;
  const setDraft = (text: string) => { setDraftNow(text); keepDraft(reset, text); };
  const setValue = (text: string) => { if (editing) setChanged(text); else setDraft(text); };
  useEffect(() => {
    setDraftNow(messagesPrefs().drafts[reset] ?? '');
    const on = document.activeElement;
    if (!on || on === document.body || on.matches('main.stage') || on.closest('.app-side, .messages-log')) box.current?.focus({ preventScroll: true });
  }, [reset]);
  useEffect(() => {
    if (!editing) return;
    setChanged(editing.text);
    const el = box.current;
    if (el) { el.focus({ preventScroll: true }); requestAnimationFrame(() => el.setSelectionRange(editing.text.length, editing.text.length)); }
  }, [editing]);
  useEffect(() => {
    if (!put) return;
    setDraft([draft.trimEnd(), put.text].filter(Boolean).join(' '));
    requestAnimationFrame(() => { const el = box.current; el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); });
  }, [put]); // eslint-disable-line react-hooks/exhaustive-deps
  // @people and :emoji: suggestions for what is just before the caret.
  const at = completingAt(value, caret);
  const choices = !at || dismissed === value ? [] : at.kind === 'person'
    ? peopleFor(at.query, people).map((p) => ({ key: p, label: p, put: `@${p}`, lead: <Face name={p} size={18} /> }))
    : emojiFor(at.query).map((e) => ({ key: e.name, label: `:${e.name}:`, put: e.emoji, lead: <span className="messages-suggest-emoji" aria-hidden="true">{e.emoji}</span> }));
  const chosen = Math.min(pick, Math.max(0, choices.length - 1));
  useEffect(() => setPick(0), [at?.kind, at?.query]);
  const take = (put: string) => {
    if (!at) return;
    const next = complete(value, at, caret, put);
    setValue(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(next.caret, next.caret); });
  };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (sending || !value.trim()) return;
    setSending(true);
    if (editing) {
      const ok = value.trim() === editing.text.trim() ? true : await (onSave?.(editing, value) ?? Promise.resolve(false));
      setSending(false);
      if (ok) onCancelEdit?.();
      return;
    }
    const ok = await onSend(draft);
    setSending(false);
    if (ok) setDraft('');
  };
  const listId = `${reset}-suggest`;
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const sendFiles = async (list: File[]) => {
    if (!onFiles || list.length === 0 || editing) return;
    setSending(true);
    await onFiles(list);
    setSending(false);
  };
  return (
    <form className="messages-compose" onSubmit={(e) => void send(e)} data-editing={editing ? true : undefined} data-drop={over || undefined}
      {...(onFiles ? {
        onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true); } },
        onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); },
        onDrop: (e: React.DragEvent) => { setOver(false); if (e.dataTransfer.files.length) { e.preventDefault(); void sendFiles(Array.from(e.dataTransfer.files)); } },
      } : {})}>
      {editing && <p className="messages-editing" role="status">Changing your message <span>Enter saves, Esc cancels</span></p>}
      {choices.length > 0 && (
        <ul className="messages-suggest" role="listbox" id={listId} aria-label={at?.kind === 'person' ? 'People' : 'Emoji'}>
          {choices.map((c, i) => (
            <li key={c.key} id={`${listId}-${i}`} role="option" aria-label={c.label} aria-selected={i === chosen} onMouseDown={(e) => { e.preventDefault(); take(c.put); }} onMouseEnter={() => setPick(i)}>
              {c.lead}<span>{c.label}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="messages-box">
        {onFiles && !editing && <>
          <Menu label="Send a file" side="top" align="start"
            entries={[
              { label: 'From this computer…', run: () => picker.current?.click() },
              { label: 'From Mobius…', run: () => void pickFromMobius({ many: true, most: MAX_FILE, action: 'Send' }).then(sendFiles) },
            ]}
            trigger={<button type="button" className="messages-attach" aria-label="Send a file" title="Send a file or picture (or drop one here)" disabled={sending}>
              <svg viewBox="0 0 16 16" className="messages-attach-plus" aria-hidden="true"><path d="M8 2.500v11M2.500 8h11" /></svg>
              <svg viewBox="0 0 16 16" className="messages-attach-clip" aria-hidden="true"><path d="M10.5 4.5 5.8 9.2a1.4 1.4 0 0 0 2 2L12.6 6.4a2.8 2.8 0 0 0-4-4L3.6 7.4a4.2 4.2 0 0 0 6 6l4-4" /></svg>
            </button>} />
          <input ref={picker} type="file" multiple hidden aria-label="Files to send" onChange={(e) => { const list = Array.from(e.target.files ?? []); e.target.value = ''; void sendFiles(list); }} />
        </>}
        {/* One box for each conversation: a file still being pasted when another is opened has nowhere to go, not the wrong place. */}
        <textarea key={reset} ref={box} aria-label={editing ? 'Change message' : label} placeholder={label} title={HINT} rows={1} value={value}
          aria-controls={choices.length ? listId : undefined} aria-autocomplete="list"
          aria-activedescendant={choices.length ? `${listId}-${chosen}` : undefined}
          onChange={(e) => { setValue(e.target.value); setCaret(e.target.selectionStart); }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onPaste={onFiles ? (e) => { const list = Array.from(e.clipboardData.files); if (list.length) { e.preventDefault(); void sendFiles(list); } } : undefined}
          onKeyDown={(e) => {
            if (choices.length > 0) {
              if (e.key === 'ArrowDown') { e.preventDefault(); setPick((chosen + 1) % choices.length); return; }
              if (e.key === 'ArrowUp') { e.preventDefault(); setPick((chosen - 1 + choices.length) % choices.length); return; }
              if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); take(choices[chosen]!.put); return; }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDismissed(value); return; }
            }
            if (e.key === 'Escape' && editing) { e.preventDefault(); e.stopPropagation(); onCancelEdit?.(); return; }
            if (e.key === 'ArrowUp' && !value && !editing && onEditLast) { e.preventDefault(); onEditLast(); return; }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); }
          }} />
        <button type="submit" className="messages-send" aria-label={editing ? 'Save' : 'Send'} title={editing ? 'Save (Enter)' : 'Send (Enter)'} disabled={sending || !value.trim()}>
          {editing
            ? <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" /></svg>
            : <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3.5M3.5 8 8 3.5 12.5 8" /></svg>}
        </button>
      </div>
      {!value && <p className="messages-hint" aria-hidden="true">{HINT}</p>}
    </form>
  );
}

/** The ids of the messages whose words hold `q` (case ignored), oldest first. */
export function findIn(list: readonly ChatMessage[], q: string): string[] {
  const want = q.trim().toLowerCase();
  if (!want) return [];
  return list.filter((m) => plainText(messagePieces(m.text)).toLowerCase().includes(want)).map((m) => m.id);
}

/** Find in conversation (Ctrl+F): a box over the messages, how many it found, and older/newer. Esc closes it. */
function FindBar({ text, onText, at, count, onMove, onClose }: { text: string; onText: (t: string) => void; at: number; count: number; onMove: (by: 1 | -1) => void; onClose: () => void }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { box.current?.focus(); box.current?.select(); }, []);
  return (
    <div className="messages-find" role="search">
      <input ref={box} type="search" aria-label="Find in conversation" placeholder="Find in conversation" value={text} onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          else if (e.key === 'Enter') { e.preventDefault(); onMove(e.shiftKey ? 1 : -1); }
        }} />
      <span className="messages-find-count" aria-live="polite">{text.trim() ? (count ? `${at + 1} of ${count}` : 'Not found') : ''}</span>
      <button type="button" className="icon-btn" aria-label="Older match" title="Older match (Enter)" disabled={count < 2} onClick={() => onMove(-1)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4" /></svg></button>
      <button type="button" className="icon-btn" aria-label="Newer match" title="Newer match (Shift+Enter)" disabled={count < 2} onClick={() => onMove(1)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg></button>
      <button type="button" className="icon-btn" aria-label="Close find" title="Close (Esc)" onClick={onClose}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg></button>
    </div>
  );
}

/** How long a line about something done stays. */
const NOTICE_MS = 8000;
/** Anywhere but where the message is; an encrypted room this device can't read has no box to write in. */
const canForwardTo = (c: ChatChannel, from: ChatChannel) => !c.encrypted && !(c.account === from.account && c.id === from.id);

/** The open channel: its messages by sender, threads to open beside it, and a box to write in. Only the person sends. */
export function MessagesPage({ messages, onAddAccount, listPanels = [], onOpen, clipTo = '' }: { messages: MessagesState; /** Opens something kept in another app. */ onOpen?: (t: HubTarget) => void; /** The page Save to Notes keeps things on, when one was chosen. */ clipTo?: string; /** Opens Settings at Messages' accounts. */ onAddAccount?: () => void; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[] }) {
  const { account, channel, open, thread } = messages;
  const one = useOneBar();
  // The Desk: one list, calmer messages, the box floating at the foot.
  const desk = useNoSide() || undefined;
  const rail = useRailChoice();
  const space = useSpace();
  const spaceChosen = rail === 'space' && space.available;
  const spaceAccount = messages.accounts.find(isSpaceAccount);
  const spaceFirst = spaceAccount ? messages.channels.find((c) => c.account === spaceAccount.id) : undefined;
  const spaceReady = space.status.state === 'running' && !!spaceFirst;
  // Once the space is ready, choosing it opens its first channel, unless one of its channels is open already.
  const choose = messages.choose;
  useEffect(() => {
    if (spaceChosen && spaceReady && spaceAccount && spaceFirst && open?.account !== spaceAccount.id) choose({ account: spaceAccount.id, channel: spaceFirst.id });
  }, [spaceChosen, spaceReady, spaceAccount, spaceFirst, open?.account, choose]);
  // The set-up state stays until one of the space's channels is open (never a blank page between the two), and once
  // that has happened it never comes back this session, even while the list of channels is read again.
  const spaceOpen = !!spaceAccount && open?.account === spaceAccount.id && !!channel && account?.id === spaceAccount.id;
  const spaceShown = useRef(false);
  if (spaceOpen) spaceShown.current = true;
  const spaceSetup = spaceChosen && !spaceOpen && !spaceShown.current;
  // Person (right, while someone is picked): who wrote a message, from the address book when they are in it.
  const [person, setPerson] = useState<ChatMessage['author'] | null>(null);
  // A team call (team conversations only): the one this computer is in, and who is in this conversation's call now.
  const call = useCall();
  const teamHere = account ? messages.teams.get(account.id) : undefined;
  const inCallHere = useCallPeople(account, channel, !!teamHere && !!window.mobius?.messages?.callJoin);
  useEffect(() => setPerson(null), [open?.account, open?.channel]);
  // Find in conversation: what is looked for, and which of the places found is shown (newest first).
  const prefs = useMessagesPrefs();
  const [finding, setFinding] = useState(false);
  const [findText, setFindText] = useState('');
  const [findAt, setFindAt] = useState(0);
  const found = useMemo(() => (finding ? findIn(messages.messages, findText) : []), [finding, findText, messages.messages]);
  useEffect(() => { setFindAt(found.length - 1); }, [findText]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setFinding(false); setFindText(''); }, [open?.account, open?.channel]);
  const foundAt = found.length ? Math.min(Math.max(findAt, 0), found.length - 1) : -1;
  const moveFind = (by: 1 | -1) => { if (found.length) setFindAt((foundAt + by + found.length) % found.length); };
  const hasConversation = !!account && !!channel && !channel.encrypted;
  // Changing one of the person's own messages (in the box), and the one they asked to delete, waiting on Confirm.
  const [editing, setEditing] = useState<{ m: ChatMessage; inThread: boolean } | null>(null);
  const [deleting, setDeleting] = useState<ChatMessage | null>(null);
  // What was just done with a message, and where to see it.
  const [notice, setNotice] = useState<{ text: string; see?: { label: string; run: () => void } } | null>(null);
  useEffect(() => { if (!notice) return undefined; const t = window.setTimeout(() => setNotice(null), NOTICE_MS); return () => window.clearTimeout(t); }, [notice]);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  // A time someone asked for, picked in their message, and the reply taken from it (FreeFor.tsx).
  const [asking, setAsking] = useState<(PickedAsk & { inThread: boolean }) | null>(null);
  const [put, setPut] = useState<{ text: string; n: number; inThread: boolean } | null>(null);
  const pickAsk = useCallback((p: PickedAsk) => setAsking({ ...p, inThread: false }), []);
  const pickAskInThread = useCallback((p: PickedAsk) => setAsking({ ...p, inThread: true }), []);
  // A deadline picked in a message: the task it would make, offered at its words.
  const [tasking, setTasking] = useState<(PickedTask & { m: ChatMessage }) | null>(null);
  const pickTask = useCallback((m: ChatMessage, p: PickedTask) => setTasking({ ...p, m }), []);
  useEffect(() => { setAsking(null); setPut(null); setTasking(null); }, [open?.account, open?.channel]);
  useEffect(() => { setEditing(null); setDeleting(null); setNotice(null); setForwarding(null); }, [open?.account, open?.channel]);
  useEffect(() => {
    if (!hasConversation) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f' && !e.defaultPrevented) {
        e.preventDefault();
        if (finding) document.querySelector<HTMLInputElement>('input[aria-label="Find in conversation"]')?.select();
        else setFinding(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [hasConversation, finding]);
  // Show conversations brings the list back when it is hidden; while it shows, the line points at it instead.
  const [reveal, setReveal] = useState(0);
  const lists = useMemo(() => listPanels.map((p) => (p.dock !== 'left' ? p : { ...p, ...(reveal ? { reveal } : {}), ...(desk ? { size: 320, min: { ...p.min, width: 240 } } : {}) })), [listPanels, reveal, desk]);
  const showing = desk ? shownEntries(messages, rail, messages.available ? onAddAccount : undefined) : [];
  // What stands under the messages that wait on the person, and what of it was done or is about to be.
  const offers = useOffers(messages.messages, channel?.kind ?? null, { on: !!desk && hasConversation, files: messages.can.files });
  const [tasked, setTasked] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState<FoundEntry | null>(null);
  const openAt = useRef('');
  openAt.current = `${open?.account}/${open?.channel}`;
  useEffect(() => setSending(null), [open?.account, open?.channel]);
  const empty = (title: string, line: string, action?: { label: string; run: () => void }, choose = false) => (
    <PanelLayout app="messages" panels={lists}>
      {one && <OneBarTools app="messages" name={showing} />}
      <section className="messages-page empty" aria-label="Messages" data-choose={choose || undefined}>
        <EmptyState app="messages" title={title} line={line} action={action} />
        {choose && <p className="empty-state-line messages-with-list">Choose a channel or a person on the left.</p>}
        {choose && <button type="button" className="btn primary messages-without-list" onClick={() => setReveal((n) => n + 1)}>Show conversations</button>}
      </section>
    </PanelLayout>
  );
  // The space, chosen and not ready yet: a quiet centred state with its progress, in place of a conversation.
  if (spaceSetup) return (
    <PanelLayout app="messages" panels={lists}>
      {desk && <OneBarTools app="messages" name={showing} />}
      <section className="messages-page empty" aria-label="Messages: Mobius space">
        <div className="msg-space-setup">
          <MobiusMark size={28} />
          {space.status.state === 'running'
            ? <div className="msg-space-status" role="status"><p>Setting up your Mobius space…</p></div>
            : <SpaceStatusRow status={space.status} onRetry={space.open} />}
        </div>
      </section>
    </PanelLayout>
  );
  if (!messages.loaded) return <PanelLayout app="messages" panels={lists}><section className="messages-page" aria-label="Messages" /></PanelLayout>;
  if (messages.accounts.length === 0) return empty('No accounts yet', messages.available ? 'Add a Slack, Matrix or Teams account to see your channels here.' : 'Slack, Matrix, Teams and Telegram accounts are on their way. Your channels will show here.', messages.available && onAddAccount ? { label: 'Add an account…', run: onAddAccount } : undefined);
  // The last conversation opens again by itself, so this shows only before one has ever been chosen.
  // The first unread conversation, or the last one open, opens by itself, so this shows only when there is neither.
  if (!account || !channel) return empty('No conversation open', '', undefined, true);
  const name = channelLabel(channel);
  /** What a task keeps to come back by: the message, or for a reply the one its thread is under. */
  const madeFrom = (m: ChatMessage) => ({ kind: 'message' as const, id: [account.id, channel.id, m.thread ?? m.id].map(encodeURIComponent).join('/'), title: `${m.author.name} in ${name}` });
  const actions: MessageActions = {
    ...(messages.can.react ? { react: (m: ChatMessage, e: string) => { void messages.react(m, e); } } : {}),
    ...(messages.can.link ? { link: messages.permalink } : {}),
    ...(window.mobius.tasks ? { task: (m: ChatMessage) => void makeTask(m) } : {}),
    ...(window.mobius.notes ? { note: (m: ChatMessage) => void saveNote(m) } : {}),
    use: (m: ChatMessage) => { const lines = linesOf(wordsOf(m)); if (lines.length) useIn([{ from: { title: `${m.author.name} in ${name}` }, lines }]); },
    ...(messages.channels.some((c) => canForwardTo(c, channel)) ? { forward: setForwarding } : {}),
    ...(messages.can.markUnread ? { unread: (m: ChatMessage) => { void messages.markUnread(m); } } : {}),
    ...(messages.can.edit ? { edit: (m: ChatMessage) => setEditing({ m, inThread: false }) } : {}),
    ...(messages.can.remove ? { remove: (m: ChatMessage) => setDeleting(m) } : {}),
  };
  // Files: sent from the box, opened and saved from the log (Matrix rooms).
  const fileOps: FileOps | null = messages.can.files ? { data: messages.fileData, save: (f) => void saveFile(f) } : null;
  const saveFile = async (f: ChatFile) => {
    const done = await messages.saveFile(f);
    if (!done) return;
    const { downloads } = window.mobius;
    // A program is only shown in its folder, never opened from here.
    setNotice({ text: `Saved ${done.name} to ${done.folder}`, see: done.risky ? { label: 'Show in folder', run: () => downloads.show(done.id) } : { label: 'Open', run: () => downloads.open(done.id) } });
  };
  // Said in this page's own line: the one at the window's foot would lie over the box to write in.
  const makeTask = async (m: ChatMessage) => {
    const made = await makeTasks(taskSaid(wordsOf(m), new Date(m.at)), { from: madeFrom(m) });
    const undo = async () => { if (!(await made.undo())) setNotice({ text: 'Not every task could be taken out. Look in Tasks.' }); };
    setNotice({ text: made.words, ...(made.added.length ? { see: { label: 'Undo', run: () => void undo() } } : {}) });
  };
  const makeOffered = async (m: ChatMessage, { text, due, time }: NonNullable<Offer['task']>) => {
    const made = await makeTasks([{ text, due, ...(time ? { time } : {}) }], { from: madeFrom(m) });
    const mark = (on: boolean) => setTasked((had) => { const next = new Set(had); if (on) next.add(m.id); else next.delete(m.id); return next; });
    if (made.added.length) mark(true);
    const undo = async () => { if (await made.undo()) mark(false); else setNotice({ text: 'The task could not be taken out. Look in Tasks.' }); };
    setNotice({ text: made.words, ...(made.added.length ? { see: { label: 'Undo', run: () => void undo() } } : {}) });
  };
  const sendOffered = async (file: FoundEntry) => {
    const to = openAt.current;
    const got = await workspaceFile(file.path, { most: MAX_FILE }).catch((why: unknown) => (why instanceof Error ? why.message : 'The file could not be read.'));
    // Another conversation was opened while it was read: it goes nowhere.
    if (to !== openAt.current) return;
    if (typeof got === 'string') setNotice({ text: got }); else await messages.sendFiles([got], false);
  };
  const saveNote = async (m: ChatMessage) => {
    const done = await clipToNotes({ kind: 'page', title: `${m.author.name} in ${name}`, source: '', text: wordsOf(m) }, clipTo, new Date(m.at));
    if (!done.ok) { setNotice({ text: done.error }); return; }
    const title = (done.path.split('/').pop() ?? '').replace(/\.md$/, '');
    setNotice({ text: `Saved to ${title} in Notes`, ...(onOpen ? { see: { label: 'Open', run: () => onOpen({ app: 'notes', path: done.path, title }) } } : {}) });
  };
  // Its words wait in the other conversation's box, after anything already written there; the person sends them.
  const forward = (m: ChatMessage, to: ChatChannel) => {
    const at = `${to.account}/${to.id}`;
    keepDraft(at, [messagesPrefs().drafts[at]?.trimEnd(), forwardedText(m)].filter(Boolean).join('\n\n'));
    messages.choose({ account: to.account, channel: to.id });
  };
  const sendFiles = messages.can.files ? (inThread: boolean) => (list: File[]) => messages.sendFiles(list, inThread) : null;
  const threadActions: MessageActions = { ...actions, ...(actions.edit ? { edit: (m: ChatMessage) => setEditing({ m, inThread: true }) } : {}) };
  // Who has written here, newest first, for @ in the box.
  const people = [...new Set([...messages.messages, ...messages.replies].filter((m) => !m.author.me).sort((a, b) => b.at - a.at).map((m) => m.author.name))];
  const lastMine = (list: readonly ChatMessage[]) => [...list].reverse().find((m) => m.author.me);
  const editProps = (inThread: boolean) => ({
    people,
    editing: editing && editing.inThread === inThread ? editing.m : null,
    onSave: messages.edit,
    onCancelEdit: () => setEditing(null),
    ...(messages.can.edit ? { onEditLast: () => { const m = lastMine(inThread ? messages.replies : messages.messages); if (m) setEditing({ m, inThread }); } } : {}),
  });
  const where = `${open?.account}/${open?.channel}`;
  // "@Mobius" asks in this conversation still being answered: a line under each one asked in it, and at the end of its thread.
  const askedHere = messages.asked.filter((a) => a.account === account.id && a.channel === channel.id);
  const workingUnder = new Set(askedHere.filter((a) => a.answerIn === a.about).map((a) => a.about));
  const from = thread ? messages.messages.find((m) => m.id === thread) : undefined;
  // Thread (right dock, while one is open): the message it hangs from, its replies, and a box to reply in.
  const threadPanel: PanelSpec | null = thread ? { id: 'thread', name: 'Thread', dock: 'right', group: 'side', shown: true, onHide: () => messages.openThread(null), render: () => (
    <div className="messages-thread-panel" data-desk={desk}>
      <Files.Provider value={fileOps}><MessageLog label={`Thread in ${name}`} list={from ? [from, ...messages.replies.filter((r) => r.id !== from.id)] : messages.replies} actions={threadActions} workingAtEnd={askedHere.some((a) => a.answerIn === thread)} onAsked={pickAskInThread} {...(window.mobius.tasks ? { onTask: pickTask } : {})} /></Files.Provider>
      <Compose label="Reply in thread" reset={`${where}/${thread}`} put={put?.inThread ? put : null} onSend={(text) => messages.send(text, true)} {...(sendFiles ? { onFiles: sendFiles(true) } : {})} {...editProps(true)} />
    </div>
  ) } : null;
  const personPanel: PanelSpec | null = person ? { id: 'person', name: 'Person', dock: 'right', group: 'side', shown: true, onHide: () => setPerson(null), render: () => <ContactPanel person={{ name: person.name, email: '' }} on={`On ${SERVICE_NAMES[account.service] ?? account.service}`} /> } : null;
  const panels = [...lists, ...(threadPanel ? [threadPanel] : []), ...(personPanel ? [personPanel] : [])];
  const under = (m: ChatMessage) => {
    const offer = offers.get(m.id);
    if (!offer) return null;
    const { task, ...rest } = offer;
    return <Offers m={m} offer={tasked.has(m.id) || !task ? rest : offer} {...(window.mobius.calendar ? { onAsk: pickAsk } : {})} {...(window.mobius.tasks ? { onTask: (t: NonNullable<Offer['task']>) => void makeOffered(m, t) } : {})} onFile={setSending} />;
  };
  const key = conversationKey(account.id, channel.id);
  const callHere = !!call && call.account === account.id && call.room === channel.id;
  const pinned = prefs.pinned.includes(key);
  const muted = prefs.muted.includes(key);
  return (
    <PanelLayout app="messages" panels={panels}>
    {tasking && <TaskOffer words={tasking.words} due={tasking.due} from={madeFrom(tasking.m)} where={tasking.where} onClose={() => setTasking(null)} onShow={onOpen} />}
    {asking && <FreeFor picked={asking} onClose={() => setAsking(null)} onReply={(text) => { const { inThread } = asking; setPut((p) => ({ text, n: (p?.n ?? 0) + 1, inThread })); }} />}
    {one ? <>
      <OneBarTools app="messages"
        groups={[[{ label: 'Find', name: 'Find in conversation', title: 'Find in conversation (Ctrl+F)', icon: BAR_ICONS.find, pressed: finding, disabled: channel.encrypted, run: () => setFinding((f) => !f) }]]}
        name={[
          ...showing,
          { label: 'Pin to the top', separated: showing.length > 0, icon: BAR_ICONS.pin, checked: pinned, run: () => setPinned(key, !pinned) },
          { label: 'Mute', icon: BAR_ICONS.mute, checked: muted, run: () => setMuted(key, !muted) },
          ...conversationMenu(messages, channel, prefs).slice(2).map((e, i) => ({ ...e, separated: i === 0 })),
        ]}
        tools={[{ label: 'Conversation', entries: [{ label: 'Find in conversation', icon: BAR_ICONS.find, keys: 'Ctrl+F', disabled: channel.encrypted, run: () => setFinding(true) }] }]} />
      {teamHere && !callHere && <OneBarEnd last><OneTool align="end" tool={{ label: 'Call', name: inCallHere.length > 0 ? `Join call (${inCallHere.length} in it)` : 'Call: start a call', title: inCallHere.length > 0 ? `Join the call: ${inCallHere.length} in it` : 'Start a call in this conversation',
        icon: BAR_ICONS.call, disabled: channel.encrypted, ...(inCallHere.length > 0 ? { count: inCallHere.length } : {}), run: () => void joinCall(account.id, channel.id, name) }} /></OneBarEnd>}
    </> : <ToolbarControls label="Conversation">
      {teamHere && !callHere && (
        <button type="button" className="strip-btn messages-call-start" aria-label={inCallHere.length > 0 ? `Join call (${inCallHere.length} in it)` : 'Start a call'} title={inCallHere.length > 0 ? `Join the call: ${inCallHere.length} in it` : 'Start a call in this conversation'} data-live={inCallHere.length > 0 || undefined} disabled={channel.encrypted} onClick={() => void joinCall(account.id, channel.id, name)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.2 3.5h2l1.2 3.2-1.6 1.1a8 8 0 0 0 4.4 4.4l1.1-1.6 3.2 1.2v2a1.6 1.6 0 0 1-1.7 1.6A12.5 12.5 0 0 1 4.6 5.2 1.6 1.6 0 0 1 6.2 3.5Z" /></svg>
          {inCallHere.length > 0 && <span className="messages-call-count">{inCallHere.length}</span>}
        </button>
      )}
      <button type="button" className="strip-btn" aria-label="Find in conversation" title="Find in conversation (Ctrl+F)" aria-pressed={finding} disabled={channel.encrypted} onClick={() => setFinding((f) => !f)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="4.5" /><path d="M12.5 12.5 16 16" /></svg>
      </button>
      <button type="button" className="strip-btn" aria-label={pinned ? 'Unpin conversation' : 'Pin conversation'} title={pinned ? 'Unpin from the top of the list' : 'Pin to the top of the list'} aria-pressed={pinned} onClick={() => setPinned(key, !pinned)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 3.5h4l-.5 5 2.5 2.5H6L8.5 8.5 8 3.5ZM10 11v5.5" /></svg>
      </button>
      <button type="button" className="strip-btn" aria-label={muted ? 'Unmute conversation' : 'Mute conversation'} title={muted ? 'Unmute: show its unread count again' : 'Mute: no unread count, never opens by itself'} aria-pressed={muted} onClick={() => setMuted(key, !muted)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 13.5h8l-1.2-2V8.5a2.8 2.8 0 0 0-5.6 0v3L6 13.5ZM9 15.5h2" />{muted && <path d="M4.5 4.5l11 11" />}</svg>
      </button>
      <Menu label="Mark read" entries={conversationMenu(messages, channel, prefs).slice(2)}
        trigger={<button type="button" className="strip-btn" aria-label="Mark read" title="Mark read"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 10.5 6.5 13.5 12 7M9.5 13.5 16.5 6.5" /></svg></button>} />
    </ToolbarControls>}
    <section className="messages-page" data-desk={desk} aria-label={`Messages: ${name}`}>
      {call && callHere && <CallBar call={{ ...call, name }} team={teamHere} />}
      {call && !callHere && call.status !== 'ended' && <CallElsewhere call={call} onOpen={() => messages.choose({ account: call.account, channel: call.room })} />}
      {finding && !channel.encrypted && <FindBar text={findText} onText={setFindText} at={foundAt} count={found.length} onMove={moveFind} onClose={() => { setFinding(false); setFindText(''); }} />}
      {channel.encrypted
        // A Matrix room this device can't read yet: one line, not a placeholder for each message.
        ? <p className="messages-encrypted" role="status">Encrypted: verify this device in Settings &gt; Messages to read</p>
        : (
          <>
            <FindText.Provider value={finding ? findText.trim().toLowerCase() : ''}>
              <Files.Provider value={fileOps}>
              <MessageLog label={name} list={messages.messages} onAsked={pickAsk} {...(window.mobius.tasks ? { onTask: pickTask } : {})} under={under} beginning={<Beginning name={name} kind={channel.kind} on={`${account.name} · ${SERVICE_NAMES[account.service] ?? account.service}`} people={people} />} onThread={messages.openThread} onPerson={setPerson} working={workingUnder} newFrom={firstUnread(messages.messages, messages.unreadAtOpen)} actions={actions} found={foundAt >= 0 ? found[foundAt] : messages.pointed} earlier={{ more: messages.more, reading: messages.reading, read: () => void messages.earlier() }} />
              </Files.Provider>
            </FindText.Provider>
            <MessageFoot floats={!!desk}>
            {messages.message && <p className="tasks-message" role="alert">{messages.message}</p>}
            {notice && <div className="messages-notice"><UndoToast text={notice.text} {...(notice.see ? { undoLabel: notice.see.label, onUndo: () => { notice.see!.run(); setNotice(null); } } : {})} onDismiss={() => setNotice(null)} /></div>}
            <Compose label={`Message ${name}`} reset={where} put={put && !put.inThread ? put : null} onSend={(text) => messages.send(text)} {...(sendFiles ? { onFiles: sendFiles(false) } : {})} {...editProps(false)} />
            </MessageFoot>
          </>
        )}
      {forwarding && <ForwardDialog message={forwarding} channels={messages.channels.filter((c) => canForwardTo(c, channel))} accountOf={(c) => messages.accounts.find((a) => a.id === c.account)?.name ?? ''} onClose={() => setForwarding(null)} onPick={(c) => { const m = forwarding; setForwarding(null); forward(m, c); }} />}
      <Confirm open={!!sending} title={`Send ${sending ? shownName(sending) : ''}?`} description={`It goes to ${name} on ${SERVICE_NAMES[account.service] ?? account.service}.`} action="Send"
        onConfirm={() => { const f = sending; setSending(null); if (f) void sendOffered(f); }} onCancel={() => setSending(null)} />
      <Confirm open={!!deleting} title="Delete this message?" description={`It is deleted on ${SERVICE_NAMES[account.service] ?? account.service} for everyone in ${name}.`} action="Delete message" permanent
        onConfirm={() => { const m = deleting; setDeleting(null); if (m) void messages.remove(m).then((ok) => { if (ok && editing?.m.id === m.id) setEditing(null); }); }}
        onCancel={() => setDeleting(null)} />
    </section>
    </PanelLayout>
  );
}
