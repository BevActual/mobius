import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { ConversationInfo } from '@mobius/shared';
import { relativeTime } from '../common/time/relative-time';
import { ITEM_CHATS_EVENT, itemOfChat, readItemChats } from './itemChats';

/** How the Desk lists threads: by the space they are in, with a new one at the foot (docs/design/desk.md). */
export interface ThreadsLook { groups: (query: string) => { label: string; chats: ConversationInfo[] }[]; /** The keys for a new one. */ newKeys?: string; /** What the open one is called until it has a name. */ until?: string }

/** The chat list's groups: what waits for you first, then by day (Today, Yesterday, Earlier), newest first. */
export function chatGroups(list: readonly ConversationInfo[], now: number, query = ''): { label: string; chats: ConversationInfo[] }[] {
  const q = query.trim().toLowerCase();
  const shown = list.filter((c) => !q || c.title.toLowerCase().includes(q)).slice().sort((a, b) => b.updated_ms - a.updated_ms);
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const today = day.getTime();
  const yesterday = today - 86_400_000;
  const waits = (c: ConversationInfo) => c.activity === 'needs_you' || c.waiting > 0;
  const groups = [
    { label: 'Waiting for you', chats: shown.filter(waits) },
    { label: 'Today', chats: shown.filter((c) => !waits(c) && c.updated_ms >= today) },
    { label: 'Yesterday', chats: shown.filter((c) => !waits(c) && c.updated_ms < today && c.updated_ms >= yesterday) },
    { label: 'Earlier', chats: shown.filter((c) => !waits(c) && c.updated_ms < yesterday) },
  ];
  return groups.filter((g) => g.chats.length > 0);
}

/**
 * The chat switcher: the panel's title is the open chat's name, and it opens every chat, with a search, New chat first,
 * then what waits for you and the rest by day. The one way to go back to a chat in the panel.
 */
export function ConversationMenu({ conversations, active, onSelect, onNew, extra = [], asTitle = false, newKeys, look }: { /** Set while the Desk is on. */ look?: ThreadsLook | undefined; conversations: ConversationInfo[]; active: string; onSelect: (id: string) => void; onNew: () => void; /** The panel's title is the button: the open chat's name with a chevron. */ asTitle?: boolean; extra?: Array<{ label: string; onSelect: () => void }>; /** New chat's keys, as written for this computer. */ newKeys?: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => { if (!open) setQuery(''); }, [open]);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  useEffect(() => {
    const again = () => redraw((n) => n + 1);
    window.addEventListener(ITEM_CHATS_EVENT, again);
    return () => window.removeEventListener(ITEM_CHATS_EVENT, again);
  }, []);
  const chats = readItemChats();
  // A chat on an item is named by it until it has words of its own.
  const title = conversations.find((c) => c.id === active)?.title || itemOfChat(chats, active) || (look ? look.until || 'New thread' : 'New chat');
  // The list opens under its button, moved left as far as it takes to stay inside the window (the panel is on the right).
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (!open || !menu.current || !trigger.current) { setShift(0); return; }
    // Where the list starts with no shift: the left edge of what it is placed in.
    const start = menu.current.offsetParent?.getBoundingClientRect().left ?? trigger.current.getBoundingClientRect().left;
    setShift(Math.max(8 - start, Math.min(0, window.innerWidth - 8 - menu.current.offsetWidth - start)));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    (menu.current?.querySelector<HTMLElement>('.convo-search') ?? menu.current?.querySelector<HTMLElement>('[role="menuitem"]'))?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    const onPointer = (event: MouseEvent) => {
      if (!menu.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onPointer);
    };
  }, [open]);

  const choose = (action: () => void) => {
    setOpen(false);
    action();
  };
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    if (event.key === 'Enter' && document.activeElement?.classList.contains('convo-search')) {
      // Enter in the search opens the first chat it found.
      event.preventDefault();
      items.find((el) => el.dataset.chat)?.click();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1 + (at < 0 ? 1 : 0))) % items.length]?.focus();
  };
  const groups = look ? look.groups(query) : chatGroups(conversations, Date.now(), query);
  const all = look ? 'all threads' : 'all chats', find = look ? 'Find a thread' : 'Search chats', keys = look?.newKeys ?? newKeys;
  const fresh = (
    <button type="button" role="menuitem" className="convo-item convo-new" onClick={() => choose(onNew)}>
      <span className="convo-item-title">{look ? 'New thread' : 'New chat'}</span>
      {keys && <span className="convo-item-time">{keys}</span>}
    </button>
  );

  return (
    <div className="convo">
      <button ref={trigger} type="button" className={asTitle ? 'chat-title chat-title-btn chat-switch' : 'head-icon'} aria-label={asTitle ? `${title}: ${all}` : 'All chats'} aria-haspopup="menu" aria-expanded={open} title={asTitle ? `${title}: ${all}` : 'History'} onClick={() => setOpen((value) => !value)}>
        {asTitle
          ? <><span className="chat-switch-name">{title}</span><svg className="chat-switch-chevron" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3" /></svg></>
          : <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5" /><path d="M10 6.5V10l2.5 1.8" /></svg>}
      </button>
      {open && (
        <div ref={menu} className="convo-menu" role="menu" aria-label={look ? 'Threads' : 'Conversations'} data-threads={look ? true : undefined} onKeyDown={move} style={shift ? { left: shift } : undefined}>
          {conversations.length > 6 && (
            <input className="convo-search" type="search" placeholder={find} aria-label={find} value={query} onChange={(e) => setQuery(e.target.value)} />
          )}
          {!look && fresh}
          {conversations.length === 0 && <p className="convo-empty">Nothing saved yet</p>}
          {query && groups.length === 0 && <p className="convo-empty">{look ? 'No thread matches' : 'No chat matches'}</p>}
          {groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label}>
              <p className="convo-group" aria-hidden="true">{group.label}</p>
              {group.chats.map((conversation) => {
                const waits = conversation.activity === 'needs_you' || conversation.waiting > 0;
                return (
                  <button key={conversation.id} type="button" role="menuitem" className="convo-item" data-chat={conversation.id} aria-current={conversation.id === active ? 'true' : undefined} onClick={() => choose(() => onSelect(conversation.id))}>
                    <span className="convo-item-title">{conversation.title}</span>
                    {itemOfChat(chats, conversation.id) && <span className="convo-item-about">{itemOfChat(chats, conversation.id)}</span>}
                    <span className="convo-item-time" data-waits={waits || undefined}>{waits ? (conversation.waiting > 1 ? `${conversation.waiting} questions` : 'Needs you') : look && conversation.activity === 'working' ? 'Working' : relativeTime(conversation.updated_ms, Date.now())}</span>
                  </button>
                );
              })}
            </div>
          ))}
          {(extra.length > 0 || look) && <div className="convo-sep" role="separator" />}
          {extra.map((item) => <button key={item.label} type="button" role="menuitem" className="convo-item" onClick={() => choose(item.onSelect)}>{item.label}</button>)}
          {look && fresh}
        </div>
      )}
    </div>
  );
}
