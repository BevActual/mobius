import { useEffect, useId, useState } from 'react';
import type { ChatChannel } from '@mobius/shared';
import { AppSidebar, PointMenu, SidebarSearch, type MenuEntry } from '../../ui';
import { Face } from '../../common/people/Face';
import { TeamChatAdd } from './messages-team';
import { conversationMenu } from './messages-menu';
import { conversationKey, hasDraft, useMessagesPrefs } from './messages-prefs';
import { setRailChoice, useRailChoice } from './messages-rail';
import { SERVICE_NAMES, accountsFor, channelLabel, isSpaceAccount, listed, railEntries, rowTime, unreadLabel, SHOWN, type Shown } from './messages-view';
import type { MessagesState } from './useMessages';
import { useSpace } from './useSpace';

/** A room's mark: a # on a soft tile, the size of a face. */
const RoomTile = () => <span className="msg-tile" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M6 2.5 4.5 13.5M11.5 2.5 10 13.5M3 6h10.5M2.5 10H13" /></svg></span>;

/** Calls nobody has to look at. */
const QuietCalls = () => <span className="msg-tile" data-round aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M6.800 3.500 8.600 7.300 6.900 8.900M9 11.100c.9.900 1.300 1.300 2.100 1.900l1.600-1.700 3.800 1.800v2.400a1.500 1.500 0 0 1-1.600 1.500C12 16.700 10 15.700 8 14M5.700 11.500A13 13 0 0 1 3 5.100 1.500 1.500 0 0 1 4.500 3.500h2.300M16.500 3.500l-13 13" /></svg></span>;
const CALL_IN = <svg className="msg-row-call" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.500 3.500h2.300l1.800 3.800-1.700 1.600a10 10 0 0 0 4.200 4.100l1.600-1.700 3.800 1.800v2.400a1.500 1.500 0 0 1-1.600 1.500A13 13 0 0 1 3 5.100 1.500 1.500 0 0 1 4.500 3.500ZM16.500 3.500 12 8M12 4.500V8h3.500" /></svg>;

/** What the list shows, as rows of the menu under the app's name (the Desk): everyone, some of them, or one account's. */
export function shownEntries(messages: MessagesState, rail: string, onAddAccount?: () => void): MenuEntry[] {
  const places = railEntries(messages.accounts).filter((e) => e.id !== 'all');
  const now = rail in SHOWN || places.some((e) => e.id === rail) ? rail : 'all';
  const pick = (id: string, label: string, separated = false): MenuEntry => ({ label, checked: now === id, separated, run: () => setRailChoice(id) });
  return [
    ...Object.entries(SHOWN).map(([id, label]) => pick(id, label)),
    ...[...places.filter((e) => e.id !== 'space'), ...places.filter((e) => e.id === 'space')].map((e, i) => pick(e.id, e.label, i === 0)),
    ...(onAddAccount ? [{ label: 'Add an account…', run: onAddAccount }] : []),
  ];
}

/**
 * The list on the Desk: everyone in one list, the latest first, whichever service they are on, each with the newest
 * words said there. What it shows (everyone, unread, one account) is chosen under the app's name (`shownEntries`).
 */
export function MessagesList({ messages }: { messages: MessagesState }) {
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<{ channel: ChatChannel; x: number; y: number } | null>(null);
  const prefs = useMessagesPrefs();
  const rail = useRailChoice();
  const space = useSpace();
  const { accounts, open, newest, teams } = messages;
  const entry = railEntries(accounts).find((e) => e.id === rail);
  const chosen = entry || rail in SHOWN ? rail : 'all';
  // Choosing the space (now, or on coming back to it) starts it; never before that.
  const openSpace = space.open;
  useEffect(() => { if (chosen === 'space') openSpace(); }, [chosen, openSpace]);
  const from = accountsFor(chosen, accounts);
  const isOpen = (c: ChatChannel) => open?.account === c.account && open.channel === c.id;
  const list = listed(messages.channels.filter((c) => from.some((a) => a.id === c.account)), {
    shown: chosen in SHOWN ? chosen as Shown : 'all', query, pinned: prefs.pinned, newest, keep: isOpen,
  });
  const serviceOf = (c: ChatChannel) => {
    if (c.bridge) return c.bridge;
    const a = accounts.find((x) => x.id === c.account);
    return !a ? '' : isSpaceAccount(a) ? 'Mobius space' : teams.has(a.id) ? `${a.name} · Team` : `${a.name} · ${SERVICE_NAMES[a.service] ?? a.service}`;
  };
  const spaceWaiting = chosen === 'space' && (space.status.state !== 'running' || list.length === 0);
  const name = chosen in SHOWN ? SHOWN[chosen as Shown] : entry!.label;
  const none = !messages.available ? 'Accounts are not set up yet.' : accounts.length === 0 ? 'No accounts yet.'
    : query.trim() ? 'No one by that name.' : chosen === 'unread' ? 'You’ve read everything.' : 'No conversations here.';
  return (
    <AppSidebar label="Conversations" className="messages-side" data-desk>
      <div className="msg-list-top">
        <SidebarSearch label="Find a conversation" value={query} onChange={setQuery} />
        {from.map((account) => {
          const team = teams.get(account.id);
          return team && account.status === 'ready'
            ? <TeamChatAdd key={account.id} account={account} team={team} onOpen={(room) => { void messages.refresh().then(() => messages.choose({ account: account.id, channel: room })); }} />
            : null;
        })}
      </div>
      {chosen !== 'all' && <p className="msg-list-shown"><span>{name}</span><button type="button" onClick={() => setRailChoice('all')}>Show everyone</button></p>}
      {from.filter((a) => a.status !== 'ready').map((a) => (
        <p key={a.id} className="msg-list-problem" role="status"><strong>{a.name}</strong> {a.message ?? (a.status === 'signed-out' ? 'Signed out. Sign in again in Settings.' : 'This account cannot be reached.')}</p>
      ))}
      {spaceWaiting
        ? <p className="side-empty">{space.available ? 'Channels appear here once it’s ready.' : 'Your Mobius space runs in the desktop app.'}</p>
        : list.length === 0 && messages.loaded && <p className="side-empty">{none}</p>}
      <ul className="msg-rows">
        {list.map((c) => {
          const key = conversationKey(c.account, c.id);
          return (
            <ConversationRow key={key} channel={c} current={isOpen(c)} muted={prefs.muted.includes(key)} pinned={prefs.pinned.includes(key)}
              draft={!isOpen(c) && hasDraft(prefs, key)} service={serviceOf(c)} last={newest(c).last} said={newest(c).said}
              onSelect={() => messages.choose({ account: c.account, channel: c.id })} onMenu={(x, y) => setMenu({ channel: c, x, y })} />
          );
        })}
      </ul>
      {menu && <PointMenu x={menu.x} y={menu.y} label={channelLabel(menu.channel)} onClose={() => setMenu(null)} entries={conversationMenu(messages, menu.channel, prefs)} />}
    </AppSidebar>
  );
}

/** One conversation: its face, its name and when it last spoke, and under them its newest words, or its service where they aren't known. */
function ConversationRow({ channel: c, current, muted, pinned, draft, service, last, said, onSelect, onMenu }: {
  channel: ChatChannel; current: boolean; muted: boolean; pinned: boolean; draft: boolean; service: string;
  last?: number | undefined; said?: ChatChannel['said'] | undefined; onSelect: () => void; onMenu: (x: number, y: number) => void;
}) {
  const about = useId();
  const unread = c.unread > 0 && !muted;
  const who = !said ? '' : said.me ? 'You: ' : c.kind !== 'direct' && said.by ? `${said.by.split(/\s+/)[0]}: ` : '';
  return (
    <li>
      <button type="button" className="list-row msg-row" aria-label={c.name.replace(/^#/, '')} aria-describedby={about} aria-current={current ? 'page' : undefined}
        data-unread={unread || undefined} data-quiet={muted || undefined}
        title={[channelLabel(c), service, unreadLabel(c), pinned ? 'Pinned' : '', muted ? 'Muted' : '', draft ? 'Draft not sent' : ''].filter(Boolean).join(' · ')}
        onClick={onSelect} onContextMenu={(e) => { e.preventDefault(); onMenu(e.clientX, e.clientY); }}>
        {c.phone?.quiet ? <QuietCalls /> : c.kind === 'direct' ? <Face name={c.name} size={42} /> : <RoomTile />}
        <span className="msg-row-name">{c.name.replace(/^#/, '')}</span>
        {last !== undefined && <time className="msg-row-time" dateTime={new Date(last).toISOString()}>{rowTime(last)}</time>}
        <span className="msg-row-said" id={about}>
          {draft ? <span className="msg-draft-mark">Draft</span> : said ? <>{c.phone && !c.phone.quiet && CALL_IN}{who}{said.text}</> : service}
          {unread && <span className="msg-row-count">{`, ${unreadLabel(c)}`}</span>}
        </span>
        {unread ? <span className="msg-row-dot" aria-hidden="true" /> : pinned ? <svg className="msg-row-pin" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 3.5h4l-.5 5 2.5 2.5H6L8.5 8.5 8 3.5ZM10 11v5.5" /></svg> : null}
      </button>
    </li>
  );
}
