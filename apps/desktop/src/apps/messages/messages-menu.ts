import type { ChatChannel } from '@mobius/shared';
import type { MenuEntry } from '../../ui';
import { conversationKey, setMuted, setPinned, type MessagesPrefs } from './messages-prefs';
import type { MessagesState } from './useMessages';

/** What can be done to a conversation from its row or the toolbar: pin, mute, mark read. */
export function conversationMenu(messages: MessagesState, c: ChatChannel, prefs: MessagesPrefs): MenuEntry[] {
  const key = conversationKey(c.account, c.id);
  const pinned = prefs.pinned.includes(key);
  const muted = prefs.muted.includes(key);
  const unreadHere = messages.channels.filter((x) => x.account === c.account && x.unread > 0 && !x.encrypted);
  return [
    { label: pinned ? 'Unpin' : 'Pin to top', run: () => setPinned(key, !pinned) },
    { label: muted ? 'Unmute' : 'Mute', run: () => setMuted(key, !muted) },
    { label: 'Mark as read', disabled: c.unread === 0, run: () => void messages.markRead([c]) },
    { label: 'Mark all in this account as read', disabled: unreadHere.length === 0, run: () => void messages.markRead(unreadHere) },
  ];
}
