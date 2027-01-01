import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { teamName, useTeamChats } from './messages-team';
import { channelGroups, newestFrom, newestOf, toggled, type Newest } from './messages-view';
import { conversationKey, messagesPrefs } from './messages-prefs';
import { answers, asksMobius, type Asked } from './messages-mobius';
import { isNotesFailure, type ChatAccount, type ChatChannel, type ChatFile, type ChatMessage } from '@mobius/shared';

export interface OpenChannel { account: string; channel: string; thread?: string; /** The message to show, when it was opened for one. */ message?: string }

/** The conversation last open, so Messages opens on it again rather than on an empty page. Only its ids are kept. */
const LAST_KEY = 'mobius.messages.last';
const readLast = (): OpenChannel | null => {
  try { const v = JSON.parse(window.localStorage.getItem(LAST_KEY) ?? 'null') as unknown; return v && typeof v === 'object' && typeof (v as OpenChannel).account === 'string' && typeof (v as OpenChannel).channel === 'string' ? { account: (v as OpenChannel).account, channel: (v as OpenChannel).channel } : null; } catch { return null; }
};
const keepLast = (to: OpenChannel | null) => { try { if (to) window.localStorage.setItem(LAST_KEY, JSON.stringify({ account: to.account, channel: to.channel })); } catch { /* not kept */ } };

/**
 * The Messages app's state: accounts, their channels, and the open channel's messages. Messages are read from the
 * services as they are shown; nothing is kept by Mobius beyond what the service gives back.
 */
export function useMessages(active = true) {
  const api = window.mobius.messages;
  const [accounts, setAccounts] = useState<ChatAccount[]>([]);
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [open, setOpen] = useState<OpenChannel | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // The open thread, beside its channel: the message it hangs from and its replies.
  const [thread, setThread] = useState<string | null>(null);
  // The message the conversation was opened for (a link to it from somewhere else), brought into view.
  const [pointed, setPointed] = useState<string | null>(null);
  const [replies, setReplies] = useState<ChatMessage[]>([]);
  const threadNow = useRef(thread);
  threadNow.current = thread;
  // "@Mobius" asks from this person's own Send, while Mobius works on them (messages-mobius.tsx).
  const [asked, setAsked] = useState<Asked[]>([]);
  const askedNow = useRef(asked);
  askedNow.current = asked;
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const openNow = useRef(open);
  openNow.current = open;
  const messagesNow = useRef(messages);
  messagesNow.current = messages;
  const channelsNow = useRef(channels);
  channelsNow.current = channels;
  // How many messages were unread when the conversation was opened: reading it marks them read at once, but the
  // "New" line and Catch me up still need to know where the unread ones began.
  const [unreadAtOpen, setUnreadAtOpen] = useState(0);
  // Whether there may be older messages than those read, and whether they are being read now.
  const [more, setMore] = useState(false);
  const [reading, setReading] = useState(false);
  const counted = useRef('');

  const refresh = useCallback(async () => {
    if (!api) { setLoaded(true); return; }
    const got = await api.accounts();
    if (isNotesFailure(got)) { setMessage(got.message); setLoaded(true); return; }
    setAccounts(got);
    const lists = await Promise.all(got.filter((a) => a.status === 'ready').map((a) => api.channels(a.id)));
    setChannels(lists.flatMap((l) => (isNotesFailure(l) ? [] : l)));
    setLoaded(true);
  }, [api]);

  const read = useCallback(async (to: OpenChannel | null) => {
    if (!api || !to) { setMessages([]); return; }
    const got = await api.history(to.account, to.channel, { limit: 200, ...(to.thread ? { thread: to.thread } : {}) });
    const now = openNow.current;
    if (!now || now.account !== to.account || now.channel !== to.channel || now.thread !== to.thread) return;
    if (isNotesFailure(got)) { setMessage(got.message); return; }
    setMessage(null);
    // Read again after a change: older messages already shown stay, the newest page is put in place of its own.
    setMessages((had) => {
      const first = got[0];
      const older = first && had.length > 0 && had[0]!.channel === first.channel ? had.filter((m) => m.at < first.at && !got.some((g) => g.id === m.id)) : [];
      return older.length ? [...older, ...got] : got;
    });
    const key = `${to.account}/${to.channel}`;
    if (counted.current !== key) {
      counted.current = key;
      setUnreadAtOpen(channelsNow.current.find((c) => c.account === to.account && c.id === to.channel)?.unread ?? 0);
      setMore(got.length >= 200);
    }
    const last = got[got.length - 1];
    if (last && !to.thread) {
      void api.markRead(to.account, to.channel, last.id);
      setChannels((list) => list.map((c) => (c.account === to.account && c.id === to.channel ? { ...c, unread: 0, mentions: 0 } : c)));
    }
  }, [api]);

  const readThread = useCallback(async (to: OpenChannel | null, id: string | null) => {
    if (!api || !to || !id) { setReplies([]); return; }
    const got = await api.history(to.account, to.channel, { limit: 200, thread: id });
    const now = openNow.current;
    if (!now || now.account !== to.account || now.channel !== to.channel || threadNow.current !== id) return;
    if (isNotesFailure(got)) { setMessage(got.message); return; }
    setReplies(got);
  }, [api]);

  useEffect(() => { if (active) void refresh(); }, [active, refresh]);
  // Once the channels are in, the first conversation with something unread opens, in the list's order; failing that,
  // the one last open, if it is still there.
  const restored = useRef(false);
  useEffect(() => {
    if (!active || !loaded || restored.current || openNow.current) return;
    restored.current = true;
    const muted = messagesPrefs().muted;
    const unread = channelGroups(accounts, channels).flatMap((g) => g.channels).find((c) => c.unread > 0 && !c.encrypted && !muted.includes(conversationKey(c.account, c.id)));
    const last = readLast();
    if (unread) setOpen({ account: unread.account, channel: unread.id });
    else if (last && channels.some((c) => c.account === last.account && c.id === last.channel)) setOpen(last);
  }, [active, loaded, accounts, channels]);
  useEffect(() => { void read(open); }, [open, read]);
  useEffect(() => { void readThread(openNow.current, thread); }, [open, thread, readThread]);
  // An ask is answered once its answer is in its thread: read there when the conversation changes, unless that thread
  // is open (its replies are read anyway, and looked at below).
  const settleAsked = useCallback(async (change: { account: string; channel?: string | null }) => {
    if (!api) return;
    for (const a of askedNow.current) {
      if (a.account !== change.account || (change.channel && change.channel !== a.channel)) continue;
      const now = openNow.current;
      if (now && now.account === a.account && now.channel === a.channel && threadNow.current === a.answerIn) continue;
      const got = await api.history(a.account, a.channel, { limit: 50, thread: a.answerIn }).catch(() => null);
      if (Array.isArray(got) && got.some((m) => answers(m, a))) setAsked((list) => list.filter((x) => x.about !== a.about));
    }
  }, [api]);
  useEffect(() => {
    const shown = [...messages, ...replies];
    if (asked.some((a) => shown.some((m) => answers(m, a)))) setAsked((list) => list.filter((a) => !shown.some((m) => answers(m, a))));
  }, [messages, replies, asked]);
  useEffect(() => api?.onChanged((change) => {
    void refresh();
    const now = openNow.current;
    if (now && now.account === change.account && (!change.channel || change.channel === now.channel)) { void read(now); void readThread(now, threadNow.current); }
    if (askedNow.current.length > 0) void settleAsked(change);
  }), [api, refresh, read, readThread, settleAsked]);

  /** Opens a channel; with `thread`, that thread opens beside it. */
  const choose = useCallback((to: OpenChannel | null) => {
    const same = to && openNow.current && to.account === openNow.current.account && to.channel === openNow.current.channel;
    if (!same) { setMessages([]); setMore(false); setUnreadAtOpen(0); counted.current = ''; setOpen(to ? { account: to.account, channel: to.channel } : null); }
    restored.current = true;
    keepLast(to);
    setPointed(to?.message ?? null);
    setReplies([]);
    setThread(to?.thread ?? null);
  }, []);
  const openThread = useCallback((id: string | null) => { setReplies([]); setThread(id); }, []);

  /** Sends what the person wrote. Only ever called from the person's own Send. */
  const send = useCallback(async (text: string, inThread = false): Promise<boolean> => {
    const to = openNow.current;
    const id = inThread ? threadNow.current : null;
    if (!api || !to || !text.trim() || (inThread && !id)) return false;
    const sent = await api.send(to.account, to.channel, text.trim(), id ?? undefined);
    if (isNotesFailure(sent)) { setMessage(sent.message); return false; }
    // The service may already have said it changed, and the channel been read again with it in: it is not added twice.
    const add = (list: ChatMessage[]) => (list.some((m) => m.id === sent.id) ? list : [...list, sent]);
    if (id) {
      setReplies(add);
      setMessages((list) => list.map((m) => (m.id === id ? { ...m, replies: (m.replies ?? 0) + 1 } : m)));
    } else setMessages(add);
    if (asksMobius(text) && api.askMobius) ask(to, sent, id, text.trim());
    return true;
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * "@Mobius …": asked of Mobius on this computer once the person's own message has gone, never from anyone else's.
   * Asked in the conversation, its thread opens beside it, where Mobius works and answers.
   */
  const ask = (to: OpenChannel, sent: ChatMessage, inThread: string | null, text: string) => {
    if (!api?.askMobius) return;
    const entry: Asked = { account: to.account, channel: to.channel, about: sent.id, answerIn: inThread ?? sent.id, conversation: null, at: sent.at };
    setAsked((list) => [...list, entry]);
    if (!inThread) { setReplies([]); setThread(sent.id); }
    void api.askMobius(to.account, to.channel, { ask: text, about: sent.id, ...(inThread ? { thread: inThread } : {}) })
      .catch(() => ({ ok: false as const, message: 'Mobius could not be asked.' }))
      .then((got) => {
        if (!('conversation' in got)) { setMessage(got.message); setAsked((list) => list.filter((a) => a.about !== sent.id)); return; }
        const { conversation } = got;
        setAsked((list) => list.map((a) => (a.about === sent.id ? { ...a, conversation } : a)));
      });
  };

  /** Sends a file the person chose (Matrix rooms). Only ever called from their own choice of a file. */
  const sendFile = useCallback(async (file: File, to: OpenChannel, id: string | null): Promise<boolean> => {
    if (!api?.sendFile) return false;
    if (file.size > MAX_FILE) { setMessage(`“${file.name}” is too large to send (50 MB at most).`); return false; }
    const data = await base64Of(file).catch(() => null);
    if (data === null) { setMessage(`“${file.name}” could not be read.`); return false; }
    const sent = await api.sendFile(to.account, to.channel, { name: file.name, mime: file.type, data, ...(id ? { thread: id } : {}) });
    if (isNotesFailure(sent)) { setMessage(sent.message); return false; }
    // Another conversation or thread may be open by now: it is shown only where it went.
    const now = openNow.current;
    if (now?.account !== to.account || now.channel !== to.channel) return true;
    const add = (list: ChatMessage[]) => (list.some((m) => m.id === sent.id) ? list : [...list, sent]);
    if (id) {
      if (threadNow.current === id) setReplies(add);
      setMessages((list) => list.map((m) => (m.id === id ? { ...m, replies: (m.replies ?? 0) + 1 } : m)));
    } else setMessages(add);
    return true;
  }, [api]);

  /** Several, one after another, all to the conversation (or thread) open when they were chosen. Stops at one that can't go. */
  const sendFiles = useCallback(async (files: readonly File[], inThread = false): Promise<void> => {
    const to = openNow.current;
    const id = inThread ? threadNow.current : null;
    if (!to || (inThread && !id)) return;
    for (const f of files) if (!(await sendFile(f, to, id))) break;
  }, [sendFile]);

  /** An attachment's bytes (base64), or null with the reason shown. */
  const fileData = useCallback(async (file: ChatFile): Promise<string | null> => {
    const to = openNow.current;
    if (!api?.file || !to) return null;
    const got = await api.file(to.account, file);
    if (isNotesFailure(got)) { setMessage(got.message); return null; }
    return got.data;
  }, [api]);

  /** Saves an attachment where the Browser's downloads go, or answers null with the reason shown. */
  const saveFile = useCallback(async (file: ChatFile) => {
    const to = openNow.current;
    if (!api?.saveFile || !to) return null;
    const got = await api.saveFile(to.account, file);
    if (!got.ok) { setMessage(got.message); return null; }
    return got;
  }, [api]);

  /** Reads the page of messages before the oldest shown, and puts it above them. */
  const earlier = useCallback(async () => {
    const to = openNow.current;
    const first = messagesNow.current[0];
    if (!api || !to || !first || reading) return;
    setReading(true);
    const got = await api.history(to.account, to.channel, { limit: 100, before: first.id });
    setReading(false);
    const now = openNow.current;
    if (!now || now.account !== to.account || now.channel !== to.channel) return;
    if (isNotesFailure(got)) { setMessage(got.message); return; }
    setMore(got.length >= 100);
    setMessages((list) => [...got.filter((m) => !list.some((x) => x.id === m.id) && m.at <= first.at), ...list]);
  }, [api, reading]);

  /** Changes the words of one of the person's own messages. Only ever called from their own Save. */
  const edit = useCallback(async (m: ChatMessage, text: string): Promise<boolean> => {
    const to = openNow.current;
    if (!api?.edit || !to || !text.trim()) return false;
    const done = await api.edit(to.account, to.channel, m.id, text.trim());
    if (isNotesFailure(done)) { setMessage(done.message); return false; }
    const put = (list: ChatMessage[]) => list.map((x) => (x.id === m.id ? { ...x, text: text.trim(), edited: true } : x));
    setMessages(put); setReplies(put);
    return true;
  }, [api]);

  /** Deletes one of the person's own messages, on the service, for everyone. Only from their own Delete. */
  const remove = useCallback(async (m: ChatMessage): Promise<boolean> => {
    const to = openNow.current;
    if (!api?.deleteMessage || !to) return false;
    const done = await api.deleteMessage(to.account, to.channel, m.id);
    if (isNotesFailure(done)) { setMessage(done.message); return false; }
    const drop = (list: ChatMessage[]) => list.filter((x) => x.id !== m.id);
    setMessages(drop); setReplies(drop);
    if (threadNow.current === m.id) setThread(null);
    return true;
  }, [api]);

  /** Adds or takes back the person's own reaction, shown at once and put back if the service says no. */
  const react = useCallback(async (m: ChatMessage, emoji: string) => {
    const to = openNow.current;
    if (!api?.react || !to) return;
    const on = !(m.reactions ?? []).some((r) => r.emoji === emoji && r.mine);
    const flip = (list: ChatMessage[]) => list.map((x) => (x.id === m.id ? { ...x, reactions: toggled(x.reactions ?? [], emoji, on) } : x));
    const undo = (list: ChatMessage[]) => list.map((x) => (x.id === m.id ? { ...x, reactions: toggled(x.reactions ?? [], emoji, !on) } : x));
    setMessages(flip); setReplies(flip);
    const done = await api.react(to.account, to.channel, m.id, emoji, on);
    if (isNotesFailure(done)) { setMessages(undo); setReplies(undo); setMessage(done.message); }
  }, [api]);

  /** A link to one message, or null when the service gives none (the reason is shown). */
  const permalink = useCallback(async (m: ChatMessage): Promise<string | null> => {
    const to = openNow.current;
    if (!api?.permalink || !to) return null;
    const got = await api.permalink(to.account, to.channel, m.id);
    if (isNotesFailure(got)) { setMessage(got.message); return null; }
    return got.url;
  }, [api]);

  /** Unread from this message on. The conversation closes, since reading it would mark it read again. */
  const markUnread = useCallback(async (m: ChatMessage) => {
    const to = openNow.current;
    if (!api?.markUnread || !to) return;
    const done = await api.markUnread(to.account, to.channel, m.id);
    if (isNotesFailure(done)) { setMessage(done.message); return; }
    const after = messagesNow.current.filter((x) => x.at >= m.at).length;
    setChannels((list) => list.map((c) => (c.account === to.account && c.id === to.channel ? { ...c, unread: Math.max(c.unread, after) } : c)));
    setMessages([]); setUnreadAtOpen(0); counted.current = ''; setReplies([]); setThread(null); setOpen(null);
  }, [api]);

  /**
   * Marks conversations read up to their newest message, on the service too: one, an account's, or every one.
   * Answers how many were marked.
   */
  const markRead = useCallback(async (which: readonly { account: string; id: string }[]): Promise<number> => {
    if (!api) return 0;
    const unread = channelsNow.current.filter((c) => c.unread > 0 && !c.encrypted && which.some((w) => w.account === c.account && w.id === c.id));
    let marked = 0;
    await Promise.all(unread.map(async (c) => {
      const got = await api.history(c.account, c.id, { limit: 1 });
      const last = isNotesFailure(got) ? undefined : got[got.length - 1];
      if (!last) return;
      await api.markRead(c.account, c.id, last.id);
      marked += 1;
      setChannels((list) => list.map((x) => (x.account === c.account && x.id === c.id ? { ...x, unread: 0, mentions: 0 } : x)));
    }));
    return marked;
  }, [api]);

  // A team's own chat (messages-team.tsx): its direct conversations go by the names the team knows people by.
  const teams = useTeamChats(accounts);
  const named = useMemo(() => (teams.size === 0 ? channels : channels.map((c) => {
    const name = teamName(c, teams.get(c.account));
    return name === c.name ? c : { ...c, name };
  })), [channels, teams]);
  // The newest words read here, for the one list: the words only while Mobius is open, the times kept, as Slack gives none.
  const [seen, setSeen] = useState<ReadonlyMap<string, Newest>>(readTimes);
  useEffect(() => {
    const got = newestFrom(messages);
    if (!open || !got || messages[0]!.channel !== open.channel) return;
    const key = conversationKey(open.account, open.channel);
    setSeen((had) => {
      const next = new Map(had);
      next.delete(key);
      next.set(key, got);
      keepTimes(next);
      return next;
    });
  }, [open, messages]);
  const newest = useCallback((c: ChatChannel): Newest => newestOf(c, seen.get(conversationKey(c.account, c.id))), [seen]);
  const account = accounts.find((a) => a.id === open?.account) ?? null;
  const channel = named.find((c) => c.account === open?.account && c.id === open?.channel) ?? null;
  // Reacting and marking unread are Slack's; a link to a message, Slack's and Matrix's.
  const can = {
    react: api?.react !== undefined && account?.service === 'slack',
    markUnread: api?.markUnread !== undefined && account?.service === 'slack',
    link: api?.permalink !== undefined && (account?.service === 'slack' || account?.service === 'matrix'),
    // Changing and deleting the person's own messages: Slack's and Matrix's.
    edit: api?.edit !== undefined && (account?.service === 'slack' || account?.service === 'matrix'),
    remove: api?.deleteMessage !== undefined && (account?.service === 'phone' || account?.service === 'slack' || account?.service === 'matrix'),
    // Sending and opening files: Matrix's for now.
    files: api?.sendFile !== undefined && account?.service === 'matrix',
  };
  return { newest, available: api !== undefined, asked, loaded, accounts, channels: named, teams, open, account, channel, messages, message, unreadAtOpen, choose, send, sendFiles, fileData, saveFile, pointed, refresh, thread, replies, openThread, react, permalink, markUnread, markRead, earlier, more, reading, edit, remove, can };
}

export type MessagesState = ReturnType<typeof useMessages>;

const TIMES_KEY = 'mobius.messages.times';
/** When each conversation last spoke, as read here. No words are kept. */
function readTimes(): ReadonlyMap<string, Newest> {
  try {
    const kept = JSON.parse(localStorage.getItem(TIMES_KEY) ?? '[]') as unknown;
    return new Map(Array.isArray(kept) ? kept.flatMap((x) => (Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'number' ? [[x[0], { last: x[1] }] as const] : [])) : []);
  } catch { return new Map(); }
}
function keepTimes(all: ReadonlyMap<string, Newest>) {
  try { localStorage.setItem(TIMES_KEY, JSON.stringify([...all].slice(-500).map(([k, n]) => [k, n.last]))); } catch { /* kept for this session only */ }
}

/** The largest file a room takes (as the host's MAX_FILE). */
export const MAX_FILE = 50 * 1024 * 1024;
const base64Of = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => { const url = String(reader.result ?? ''); resolve(url.slice(url.indexOf(',') + 1)); };
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});
