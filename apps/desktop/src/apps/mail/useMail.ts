import { senderMailSoon } from './sender-mail';
import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import { formatWith } from '../../common/time/dates';
import { usePreferences } from '../../common/basics/usePreferences';
import { threadKey, threads } from './mail-threads';
import { asksFirst, foldedOf, nothingIn, oneList, sentIn, withAsks, type Folded } from './mail-needs';
import { useOlder } from './useOlder';
import { undoSendMs } from './mail-prefs';
import { mailLabel, sayMail } from './mail-gone';
import { noteWrote } from './sender-mail';
import { addressesIn } from '../../mobius/second-look';
import { listOf } from '../../common/between/handing';
import { fileAsBase64, workspaceFile } from '../../common/between/file-out';
import { isNotesFailure, type MailAccount, type MailCategory, type MailContent, type MailCounts, type MailDraft, type MailGroup, type MailMessage } from '@mobius/shared';

/** How long Send waits, with Undo, before the message goes, unless Settings › Apps › Mail says otherwise. */
export const UNDO_SEND_MS = 5000; // The usual wait; see mail-prefs.ts.

/**
 * Inbox and Sent are mirrored mailboxes; Flagged, Later and Done (archive) are picked from all mail. The inbox splits
 * as Superhuman's split inbox does: Important (the Primary label), Other (the rest), and Waiting, sent mail that waits
 * on a reply.
 */
export type MailBox = 'inbox' | 'sent' | 'flagged' | 'later' | 'archive' | 'trash';
export type MailView = { kind: 'box'; box: MailBox; category: MailCategory | 'all' | 'other'; /** One of the inbox's own split tabs, by name. */ split?: string } | { kind: 'drafts'; only?: 'mobius' } | { kind: 'waiting' };

/** The most an email carries, more than most mail servers take. */
const MOST_ATTACHED = 25 * 1024 * 1024;

/** Where Mail opens: the inbox's Important tab. */
export const IMPORTANT: MailView = { kind: 'box', box: 'inbox', category: 'primary' };

/** What the list shows for a mailbox: Flagged, Later and Done are read from all mail and picked here. */
export function inBox(box: MailBox, all: readonly MailMessage[], category: MailCategory | 'all' | 'other' = 'all', now = Date.now()): MailMessage[] {
  if (box === 'trash') return [...all];
  if (box === 'flagged') return all.filter((m) => m.flagged);
  if (box === 'archive') return all.filter((m) => m.archived && m.box === 'inbox');
  if (box === 'later') return all.filter((m) => m.box === 'inbox' && !m.archived && (m.laterMs ?? 0) > now).sort((a, b) => (a.laterMs ?? 0) - (b.laterMs ?? 0));
  if (category === 'other') return all.filter((m) => m.category !== 'primary');
  return [...all];
}

const quoteDate = (ms: number) => (ms ? formatWith(ms, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const who = (p: { name: string; email: string }) => (p.name ? `${p.name} <${p.email}>` : p.email);

/** A reply's body: room to write, then the message quoted, as Apple Mail does. */
export function quoted(m: MailContent): string {
  const lines = m.text.replace(/\s+$/, '').split('\n').map((l) => (l ? `> ${l}` : '>'));
  return `\n\nOn ${quoteDate(m.dateMs)}, ${who(m.from)} wrote:\n${lines.join('\n')}`;
}

/** A body with the account's signature under where the person writes, above any quoted or forwarded message. */
export function withSignature(body: string, signature: string | undefined): string {
  const sig = signature?.trim();
  return sig ? `\n\n-- \n${sig}${body}` : body;
}

/** A forward's body: room to write, then the message with who it was from and to. */
export function forwarded(m: MailContent): string {
  const head = ['Begin forwarded message:', '', `From: ${who(m.from)}`, `Subject: ${m.subject}`, `Date: ${quoteDate(m.dateMs)}`, `To: ${m.to.map(who).join(', ')}`];
  if (m.cc.length) head.push(`Cc: ${m.cc.map(who).join(', ')}`);
  return `\n\n${head.join('\n')}\n\n${m.text.replace(/\s+$/, '')}`;
}

/** Everyone on a message except you, for Reply all: the sender in To, the rest in Cc. */
export function replyAllTo(m: MailContent, mine: readonly string[]): { to: string; cc: string } {
  const me = new Set(mine.map((e) => e.toLowerCase()));
  const seen = new Set<string>();
  const keep = (p: { email: string }) => { const e = p.email.toLowerCase(); if (!e || me.has(e) || seen.has(e)) return false; seen.add(e); return true; };
  const to = [m.from].filter(keep).map((p) => p.email);
  const cc = [...m.to, ...m.cc].filter(keep).map((p) => p.email);
  return { to: to.join(', ') || m.from.email, cc: cc.join(', ') };
}
export const reSubject = (s: string) => (/^re:/i.test(s) ? s : `Re: ${s}`);
const fwdSubject = (s: string) => (/^(fwd?|fw):/i.test(s) ? s : `Fwd: ${s}`);
/** "tomorrow at 8:00", "Sat at 9:00", "at 13:15": when a put-off message comes back, for its Undo toast and its row. */
export function backAt(at: number, now = new Date()): string {
  const d = new Date(at);
  const time = formatWith(at, { hour: 'numeric', minute: '2-digit' });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(d) - day(now)) / 86_400_000);
  if (days === 0) return `at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  if (days < 7) return `${formatWith(at, { weekday: 'short' })} at ${time}`;
  return `${formatWith(at, { day: 'numeric', month: 'short' })} at ${time}`;
}
/** One of the inbox's own split tabs: what it is called and the search that fills it. */
export interface MailSplit { name: string; query: string }
/** What the own split tabs hold: each one's unread, and the unread they take out of Important and Other. */
export interface SplitCounts { each: Record<string, number>; primary: number; other: number }

/**
 * Sorts the inbox's own splits: each tab's unread count, and which messages they take out of Important and Other
 * (a message goes in the first split that finds it, as Superhuman's split inbox does).
 */
export function sortSplits(splits: readonly MailSplit[], found: readonly (readonly MailMessage[])[]): { taken: Set<string>; counts: SplitCounts } {
  const taken = new Set<string>();
  const counts: SplitCounts = { each: {}, primary: 0, other: 0 };
  splits.forEach((s, i) => {
    let unread = 0;
    for (const m of found[i] ?? []) {
      if (taken.has(m.id)) continue;
      taken.add(m.id);
      if (m.seen) continue;
      unread += 1;
      if (m.category === 'primary') counts.primary += 1; else counts.other += 1;
    }
    counts.each[s.name] = unread;
  });
  return { taken, counts };
}

const NO_COUNTS: MailCounts = { primary: 0, transactions: 0, updates: 0, all: 0, drafts: 0, suggested: 0 };

/**
 * Whether a reply was begun with Reply all. One kept before drafts said so, or made by Mobius, is taken for one when it goes
 * to someone Reply would leave out: `all` is what Reply all gives.
 */
export function isToAll(draft: Pick<MailDraft, 'replyAll' | 'to' | 'cc'>, all: { to: string; cc: string }, one: string): boolean {
  if (draft.replyAll !== undefined) return draft.replyAll;
  const each = (list: string) => list.split(/[,;]/).map((x) => (/<([^>]+)>/.exec(x)?.[1] ?? x).trim().toLowerCase()).filter(Boolean);
  const more = new Set([...each(all.to), ...each(all.cc)].filter((x) => x !== one.trim().toLowerCase()));
  return [...each(draft.to), ...each(draft.cc)].some((x) => more.has(x));
}

/** What a message not saved yet is known by: what it answers, and whether to all, or what it forwards. */
const firstKey = (draft: Partial<MailDraft>): string => `new:${draft.replyTo ?? ''}:${draft.replyAll ? 'all' : ''}:${draft.forwardOf ?? ''}`;

/** The Mail app's state: accounts, the list on screen, the message open, and drafts. */
export function useMail() {
  const api = window.mobius.mail;
  const [accounts, setAccounts] = useState<MailAccount[]>([]);
  const [view, setView] = useState<MailView>(IMPORTANT);
  const [query, setQuery] = useState('');
  const [messages, setMessages] = useState<MailMessage[]>([]);
  const [counts, setCounts] = useState<MailCounts>(NO_COUNTS);
  const [drafts, drawDrafts] = useState<MailDraft[]>([]);
  /** The drafts as they are at once, before they are drawn: Reply goes on with the one there is. */
  const draftsNow = useRef<readonly MailDraft[]>([]);
  const setDrafts = useCallback((next: (cur: readonly MailDraft[]) => MailDraft[]) => { const list = next(draftsNow.current); draftsNow.current = list; drawDrafts(list); }, []);
  const [open, setShown] = useState<MailContent | null>(null);
  // The newest open or close wins: a message that comes back from the host after the person closed it (Mark as
  // Unread closes it) or opened another stays closed.
  const opens = useRef(0);
  /** A message is on its way: nothing is said of there being none to read. */
  const [opening, setOpening] = useState<string | null>(null);
  const setOpen = useCallback((next: SetStateAction<MailContent | null>) => { opens.current += 1; setOpening(null); setShown(next); }, []);
  const [editing, setEditing] = useState<MailDraft | null>(null);
  const editingNow = useRef(editing);
  editingNow.current = editing;
  /** What has been written of the message in hand, as it was last kept: `editing` stays as it was opened. */
  const [written, wrote] = useState<Pick<MailDraft, 'subject' | 'body'> | null>(null);
  useEffect(() => wrote(null), [editing]);
  const [syncing, setSyncing] = useState(false);
  /** False until the first list has come back: the list shows placeholder bars until then. */
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('');
  /** What the last archive or Remind me did, offered back for a while in the shared Undo toast. */
  const [undo, setUndo] = useState<{ text: string; run: () => Promise<void>; /** When a held send goes out: the toast counts down to it. */ until?: number } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 8000);
    return () => clearTimeout(t);
  }, [undo]);
  const clearUndo = useCallback(() => setUndo(null), []);
  const subjectOf = (id: string) => (messages.find((m) => m.id === id) ?? live.current.older.messages.find((m) => m.id === id))?.subject || live.current.open?.subject || 'the message';
  // The inbox's own split tabs, from Settings (or made from the list head).
  const { value: prefs, set: setPrefs } = usePreferences();
  const splits = useMemo(() => prefs.mailSplits ?? [], [prefs.mailSplits]);
  const sorts = prefs.sortMail === 'on';
  const [splitCounts, setSplitCounts] = useState<SplitCounts>({ each: {}, primary: 0, other: 0 });
  /** The inbox as one list (mail-needs.ts), as Mail's page asks for it with no side bar; and only one account's mail. */
  const [grouped, group] = useState(false);
  const [only, setOnly] = useState<string | null>(null);
  oneList.on = grouped;
  /** What the one list is made with beside its messages: when each conversation was last written in, and its folded rows. */
  const [around, setAround] = useState<{ sent: ReadonlyMap<string, number>; folded: Folded[] }>({ sent: new Map(), folded: [] });
  const older = useOlder(view, query, only, accounts.some((a) => !a.local && (!only || a.id === only)));
  const dropOlder = older.drop;
  const live = useRef({ view, query, open, splits, grouped, only, older, sorts });
  live.current = { view, query, open, splits, grouped, only, older, sorts };

  // Several reads of the list can be under way at once (after a change, and when Mail says it changed). Only the
  // newest is shown: one that began before a change would bring back what the change took out of the inbox.
  const reading = useRef(0);
  const refresh = useCallback(async () => {
    if (!api) return;
    const mine = ++reading.current;
    // A search from the one list looks through all of the inbox, what is folded away too.
    const v: MailView = live.current.grouped && live.current.view === IMPORTANT && live.current.query.trim() ? { kind: 'box', box: 'inbox', category: 'all' } : live.current.view;
    const own = live.current.splits;
    const split = v.kind === 'box' && v.split ? own.find((x) => x.name === v.split) : undefined;
    const q = split ? `${split.query} ${live.current.query}`.trim() : live.current.query;
    const { grouped: one, only: from } = live.current;
    const whole = one && v.kind === 'box' && v.box === 'inbox' && v.category === 'primary' && !v.split && !q;
    const [a, list, c, d, found, inbox, sent] = await Promise.all([api.accounts(), v.kind === 'box' ? (v.box === 'inbox' || v.box === 'sent' ? api.list(v.box, v.category === 'other' ? 'all' : v.category, q) : api.list(v.box === 'trash' ? 'trash' : 'all', 'all', q)) : Promise.resolve([] as MailMessage[]), api.counts(), api.drafts(),
      Promise.all(own.map((x) => api.list('inbox', 'all', x.query))), whole ? api.list('inbox', 'all', '') : null, whole ? api.list('sent', 'all', '') : null]);
    if (mine !== reading.current) return;
    const sorted = sortSplits(own, found.map((f) => (isNotesFailure(f) ? [] : f)));
    setSplitCounts(sorted.counts);
    if (!isNotesFailure(a)) setAccounts(a);
    // Important and Other leave out what the own splits took; a split shows only what is its own.
    const mineOnly = (l: MailMessage[]) => {
      if (v.kind !== 'box' || v.box !== 'inbox' || !own.length) return l;
      if (split) { const before = sortSplits(own.slice(0, own.indexOf(split)), found.slice(0, own.indexOf(split)).map((f) => (isNotesFailure(f) ? [] : f))).taken; return l.filter((m) => !before.has(m.id)); }
      if (v.category === 'primary' || v.category === 'other' || (one && v.category !== 'all')) return l.filter((m) => !sorted.taken.has(m.id));
      return l;
    };
    const ofOne = (l: readonly MailMessage[]) => (from ? l.filter((m) => m.account === from) : [...l]);
    if (!isNotesFailure(list)) {
      const shown = ofOne(v.kind === 'box' ? mineOnly(inBox(v.box, list, v.category)) : list);
      if (inbox && sent && !isNotesFailure(inbox) && !isNotesFailure(sent)) {
        // Turned off, where the person once put an email is kept and not shown.
        const plain = (l: readonly MailMessage[]) => (live.current.sorts ? [...l] : l.map(({ sorted: _was, ...m }) => m));
        const last = sentIn(sent), all = plain(ofOne(inbox)), nothing = nothingIn(all.filter((m) => !sorted.taken.has(m.id)));
        setMessages(withAsks(plain(shown), all, isNotesFailure(d) ? draftsNow.current : d, last, nothing));
        const gone = new Set(nothing.map((m) => m.id));
        setAround({ sent: last, folded: foldedOf(all.filter((m) => !gone.has(m.id)), own, found.map((f) => (isNotesFailure(f) ? [] : ofOne(f)))) });
      } else setMessages(shown);
    }
    if (!isNotesFailure(c)) setCounts(c);
    if (!isNotesFailure(d)) setDrafts(() => d);
    setLoaded(true);
  }, [api]);

  useEffect(() => { void refresh(); }, [view, query, splits, grouped, only, sorts, refresh]);
  /** Makes, changes (`was`: its old name) or removes (`next` null) one of the inbox's own split tabs. */
  const setSplit = useCallback(async (was: string | null, next: MailSplit | null) => {
    const cur = live.current.splits;
    const at = was === null ? -1 : cur.findIndex((x) => x.name === was);
    const list = next === null ? cur.filter((x) => x.name !== was) : at >= 0 ? cur.map((x, i) => (i === at ? next : x)) : [...cur, next];
    await setPrefs({ mailSplits: list.slice(0, 8) });
    if (next) setView({ kind: 'box', box: 'inbox', category: 'all', split: next.name });
    else if (live.current.view.kind === 'box' && live.current.view.split === was) setView(IMPORTANT);
  }, [setPrefs]);
  useEffect(() => api?.onChanged(() => void refresh()), [api, refresh]);

  // Counts Flag and Mark as unread / Read. A message opening shows as read only if neither came while it opened:
  // Mark as unread pressed then is the person's last word, and the open must not paint it read again.
  const marking = useRef(0);
  /** Opens a message; says whether it is the one showing now. */
  const read = useCallback(async (id: string): Promise<boolean> => {
    const before = marking.current, writing = editingNow.current;
    const mine = ++opens.current;
    setOpening(id);
    const got = await api?.read(id);
    if (got && !isNotesFailure(got) && mine === opens.current) await senderMailSoon(got.from.email, got.id);
    if (mine === opens.current) setOpening(null);
    if (!got) return false;
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    if (mine !== opens.current) return false;
    setShown(got);
    // Reply pressed while it was on its way stays open.
    setEditing((cur) => (cur !== writing && cur?.replyTo === id ? cur : null));
    if (marking.current === before) setMessages((cur) => cur.map((m) => (m.id === id ? { ...m, seen: true } : m)));
    void api?.counts().then((c) => { if (!isNotesFailure(c)) setCounts(c); });
    return true;
  }, [api]);

  const connect = useCallback(async (account: Parameters<NonNullable<typeof api>['connect']>[0]): Promise<string | null> => {
    if (!api) return 'Mail is not available.';
    const result = await api.connect(account);
    if (isNotesFailure(result)) return result.message;
    await refresh();
    return null;
  }, [api, refresh]);

  const sync = useCallback(async () => {
    if (!api) return;
    setSyncing(true);
    try { await api.sync(null); await refresh(); } finally { setSyncing(false); }
  }, [api, refresh]);

  const removeAccount = useCallback(async (id: string) => { await api?.removeAccount(id); setOpen(null); await refresh(); }, [api, refresh]);
  const sort = useCallback(async (id: string, category: MailCategory) => { await api?.sort(id, category); await refresh(); }, [api, refresh]);
  /** Puts a conversation in another group of the sorted inbox: its newest email, and any other in it that stood for an answer. */
  const place = async (id: string, group: MailGroup) => {
    const ids = sameThread(id).map((one) => messages.find((m) => m.id === one)).filter((m) => m !== undefined && m.box === 'inbox').map((m) => m!);
    const newest = ids.reduce<MailMessage | undefined>((a, b) => (a && a.dateMs >= b.dateMs ? a : b), undefined)?.id ?? id;
    for (const m of ids) if (m.id !== newest && m.needsReply && group !== 'reply') await window.mobius.helpers?.place(m.id, 'later');
    const done = await window.mobius.helpers?.place(newest, group);
    if (done && !done.ok) setMessage(done.message ?? '');
    await refresh();
    return done?.ok === true;
  };
  /** Flag, or Mark as unread / Read: shown at once, then kept. */
  const flag = useCallback(async (id: string, which: 'flagged' | 'seen', on: boolean) => {
    marking.current += 1;
    // A read of the list already under way began before this mark: dropped, so it cannot paint the old state back
    // over the one shown here. The read after the host has kept the mark is the one shown.
    reading.current += 1;
    setMessages((cur) => cur.map((m) => (m.id === id ? { ...m, [which]: on } : m)));
    const done = await api?.flag(id, which, on);
    if (done && isNotesFailure(done)) setMessage(done.message);
    await refresh();
  }, [api, refresh]);

  /** Saves a draft (the person's), returning it as kept. */
  // A draft not saved yet can be saved twice at once (its field loses focus as Close is pressed, or a reply is open
  // both in Mail and in its piece beside): the second waits for the first and saves over the draft it made, so one
  // Close never leaves two drafts.
  const firstSaves = useRef(new Map<string, Promise<MailDraft | null>>());
  // Saves, Send and Delete reach the host one after another, in the order they were asked for: an older save never lands
  // on a newer one. A draft being sent, or deleted, takes no more saves: one still on its way would bring it back.
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const saves = useRef(0);
  const inLine = useCallback(<T,>(run: () => Promise<T>): Promise<T> => {
    saves.current += 1;
    const next = line.current.then(run, run);
    line.current = next.catch(() => undefined).finally(() => { saves.current -= 1; });
    return next;
  }, []);
  const gone = useRef(new Set<string>());
  /** `typing`: a save while the person goes on writing, which the rest of Mobius need not hear of. */
  const saveDraft = useCallback(async (draft: Partial<MailDraft>, typing = false) => {
    // A forward is its own new draft, not the one just closed.
    const fresh = draft.id ? null : firstKey(draft);
    const first = fresh ? firstSaves.current.get(fresh) : undefined;
    if (first) {
      const made = await first;
      if (made) draft = { ...draft, id: made.id, account: draft.account || made.account };
    }
    const run = inLine(async () => {
      if (draft.id && gone.current.has(draft.id)) return null;
      const got = await api?.saveDraft(draft, typing);
      if (!got) return null;
      if (isNotesFailure(got)) { setMessage(got.message); return null; }
      setDrafts((cur) => [got, ...cur.filter((d) => d.id !== got.id)]);
      return got;
    });
    if (fresh && !draft.id) {
      firstSaves.current.set(fresh, run);
      void run.finally(() => window.setTimeout(() => { if (firstSaves.current.get(fresh) === run) firstSaves.current.delete(fresh); }, 1000));
    }
    return run;
  }, [api, inLine]);

  const deleteDraft = useCallback(async (id: string) => {
    gone.current.add(id);
    await inLine(async () => api?.deleteDraft(id));
    setDrafts((cur) => cur.filter((d) => d.id !== id));
    setEditing((cur) => (cur?.id === id ? null : cur));
  }, [api, inLine]);

  /**
   * Sends, only when the person presses Send, and only after the undo-send wait (UNDO_SEND_MS unless changed): until then Undo takes it back and opens it
   * again, as in Gmail. It waits as a saved draft, so if Mobius closes in those seconds it stays in Drafts, unsent.
   */
  const [holding, setHolding] = useState<ReadonlySet<string>>(() => new Set());
  const send = useCallback(async (draft: MailDraft): Promise<string | null> => {
    if (!api) return 'Mail is not available.';
    // A field that lost focus as Send was pressed may still be saving this message for the first time: sent as that
    // draft, or the one it makes would stay behind as a second copy.
    const made = draft.id ? null : await firstSaves.current.get(firstKey(draft));
    const saved = await inLine(() => api.saveDraft(made ? { ...draft, id: made.id, account: draft.account || made.account } : draft));
    if (isNotesFailure(saved)) return saved.message;
    gone.current.add(saved.id);
    setEditing(null);
    const hold = (on: boolean) => setHolding((cur) => { const next = new Set(cur); if (on) next.add(saved.id); else next.delete(saved.id); return next; });
    hold(true);
    const label = mailLabel(saved.subject);
    let undone = false;
    const wait = undoSendMs();
    const timer = setTimeout(() => {
      if (undone) return;
      setUndo((cur) => (cur?.text.startsWith('Sending') && cur.text.includes(label) ? null : cur));
      void api.send(saved.id).then(async (done) => {
        hold(false);
        if (isNotesFailure(done)) {
          // Deleted, or sent another way, just before its turn: there is nothing in Drafts to lead to.
          const kept = await api.drafts();
          if (!isNotesFailure(kept) && !kept.some((d) => d.id === saved.id)) { await refresh(); return; }
          gone.current.delete(saved.id);
          sayMail({ id: saved.id, subject: saved.subject, problem: done.message });
          return;
        }
        // Said once the server has taken it, which can be a while after Undo is gone.
        noteWrote(addressesIn(`${saved.to}, ${saved.cc}`));
        sayMail({ id: saved.id, subject: saved.subject });
        await refresh();
      });
    }, wait);
    setUndo({ text: `Sending ${label}`, until: Date.now() + wait, run: async () => { undone = true; clearTimeout(timer); setUndo(null); hold(false); gone.current.delete(saved.id); setEditing(saved); } });
    return null;
  }, [api, refresh, inLine]);

  /** The list as conversations, as Gmail and Superhuman show it: one row for each, its latest message on top. */
  const whole = grouped && view === IMPORTANT && !query.trim();
  const { rows: first, asks, nothing } = useMemo(() => (whole ? asksFirst(threads(messages), drafts, around.sent) : { rows: threads(messages), asks: 0, nothing: [] }), [messages, whole, drafts, around]);
  // What holds nothing to do is among the rows, at their end, while it is unfolded: the keys and a choice reach it there.
  const [nothingOpen, setNothingOpen] = useState(false);
  const rows = useMemo(() => (nothingOpen ? [...first, ...nothing] : first), [first, nothing, nothingOpen]);
  /** Every message in the list that is in the same conversation as this one (just this one if it is not listed). */
  const sameThread = (id: string): string[] => {
    const m = messages.find((x) => x.id === id);
    if (!m) return [id];
    const key = threadKey(m);
    return messages.filter((x) => threadKey(x) === key).map((x) => x.id);
  };
  /** The conversation after this one in the list (or the one before, at the end), to open when this one leaves it. */
  const after = (id: string): string | null => {
    const i = rows.findIndex((t) => t.messages.some((m) => m.id === id));
    if (i < 0) return null;
    return rows[i + 1]?.latest.id ?? rows[i - 1]?.latest.id ?? null;
  };
  /**
   * E: the whole conversation out of the inbox (still in Archive and search), or back in it. The next one opens.
   * Undo puts back just what this took out.
   */
  /**
   * The same to several conversations at once (chosen in the list): Done, Delete, read or unread, flag. Done and
   * Delete get one Undo for all of them.
   */
  const many = useCallback(async (action: 'done' | 'delete' | 'read' | 'unread' | 'flag' | 'unflag', ids: readonly string[]) => {
    if (!api) return;
    const all = [...new Set(ids.flatMap((id) => sameThread(id)))];
    reading.current += 1;
    const run = async (one: string, on: boolean) => {
      const done = action === 'done' ? await api.archive?.(one, on)
        : action === 'delete' ? await api.trash?.(one, on)
          : action === 'read' || action === 'unread' ? await api.flag(one, 'seen', action === 'read' ? on : !on)
            : await api.flag(one, 'flagged', action === 'flag' ? on : !on);
      if (done && isNotesFailure(done)) setMessage(done.message);
    };
    for (const one of all) await run(one, true);
    if (action === 'done' || action === 'delete') dropOlder(all);
    if (all.some((one) => live.current.open?.id === one) && (action === 'done' || action === 'delete')) setOpen(null);
    const n = ids.length;
    const what = `${n} conversation${n === 1 ? '' : 's'}`;
    if (action === 'done' || action === 'delete') setUndo({ text: action === 'done' ? `Done: ${what}` : `Deleted ${what}`, run: async () => { setUndo(null); for (const one of all) await run(one, false); await refresh(); } });
    await refresh();
  }, [api, refresh, messages]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * #: the whole conversation to Trash (the server's too), or back in the inbox. The next one opens; Undo puts back
   * just what this deleted.
   */
  const trash = useCallback(async (id: string, on = true) => {
    const ids = sameThread(id);
    const open = live.current.open?.id;
    const next = open && ids.includes(open) ? after(id) : null;
    reading.current += 1;
    for (const one of ids) {
      const done = await api?.trash?.(one, on);
      if (!done || isNotesFailure(done)) { if (done) setMessage(done.message); return; }
    }
    if (!next) setOpen((cur) => (cur && ids.includes(cur.id) ? null : cur));
    dropOlder(ids);
    setUndo({ text: on ? `Deleted “${subjectOf(id)}”` : `Moved “${subjectOf(id)}” to Inbox`, run: async () => { setUndo(null); for (const one of ids) await api?.trash?.(one, !on); await refresh(); } });
    await refresh();
    if (next) await read(next);
  }, [api, refresh, read, messages, rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const archive = useCallback(async (id: string, on = true) => {
    const ids = sameThread(id);
    const open = live.current.open?.id;
    const next = open && ids.includes(open) ? after(id) : null;
    reading.current += 1;
    for (const one of ids) {
      const done = await api?.archive?.(one, on);
      if (!done || isNotesFailure(done)) { if (done) setMessage(done.message); return; }
    }
    // With a next one to open, the reading pane goes straight to it: closed for a frame first, the list shifts.
    if (!next) setOpen((cur) => (cur && ids.includes(cur.id) ? null : cur));
    dropOlder(ids);
    setUndo(on ? { text: `Done: “${subjectOf(id)}”`, run: async () => { setUndo(null); for (const one of ids) await api?.archive?.(one, false); await refresh(); } } : null);
    await refresh();
    if (next) await read(next);
  }, [api, refresh, read, messages, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  /** H: the whole conversation out of the inbox until `at`, then back at its top (null: back now). The next one opens. */
  const later = useCallback(async (id: string, at: number | null) => {
    const ids = sameThread(id);
    const open = live.current.open?.id;
    const next = at !== null && open && ids.includes(open) ? after(id) : null;
    reading.current += 1;
    for (const one of ids) {
      const done = await api?.remind?.(one, at);
      if (!done || isNotesFailure(done)) { if (done) setMessage(done.message); return; }
    }
    if (at !== null) {
      if (!next) setOpen((cur) => (cur && ids.includes(cur.id) ? null : cur));
      dropOlder(ids);
      setUndo({ text: `“${subjectOf(id)}” comes back ${backAt(at)}`, run: async () => { setUndo(null); for (const one of ids) await api?.remind?.(one, null); await refresh(); } });
    }
    await refresh();
    if (next) await read(next);
  }, [api, refresh, read, messages, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Send later, as the person chose (null: unschedule). True when it is set. */
  const schedule = useCallback(async (id: string, at: number | null) => {
    const done = await api?.schedule?.(id, at);
    if (!done || isNotesFailure(done)) { if (done) setMessage(done.message); return false; }
    setDrafts((cur) => cur.map((d) => (d.id === id ? done : d)));
    return true;
  }, [api]);

  // Each account's signature, from Settings › Mail; a reply goes from the first account unless the host picks another.
  const signatures = prefs.mailSignatures;
  const signatureOf = useCallback((account: string) => signatures?.[account || accounts[0]?.id || ''] ?? '', [signatures, accounts]);
  /**
   * A reply to a message: goes on with the one already begun, if there is one, unless `another` is asked for. Reply and
   * Reply all are two answers: each goes on with its own, so Reply never opens one that goes to everyone.
   */
  const reply = useCallback(async (to: MailContent, all = false, another = false) => {
    const everyone = replyAllTo(to, accounts.map((a) => a.email)), one = { to: to.from.email, cc: '' };
    // With nobody more to add they are the same.
    const same = !everyone.cc.trim() && everyone.to.trim().toLowerCase() === one.to.trim().toLowerCase();
    const toAll = all && !same;
    const ofThis = (d: MailDraft) => d.replyTo === to.id && (same || isToAll(d, everyone, one.to) === toAll);
    if (editingNow.current && ofThis(editingNow.current)) return;
    if (another) firstSaves.current.delete(firstKey({ replyTo: to.id, replyAll: toAll }));
    else {
      // The last words of one just closed may still be on their way.
      if (saves.current > 0) {
        const at = opens.current, was = editingNow.current;
        await line.current;
        // Something else was opened meanwhile.
        if (opens.current !== at || editingNow.current !== was) return;
      }
      // One waiting for its Send later time is finished: that is not the one to go on with.
      const begun = draftsNow.current.filter((d) => d.by === 'you' && ofThis(d) && !d.sendAtMs && !gone.current.has(d.id)).sort((a, b) => b.updatedMs - a.updatedMs)[0];
      if (begun) { setEditing(begun); return; }
    }
    setEditing({ id: '', account: '', ...(toAll ? everyone : one), subject: reSubject(to.subject), body: withSignature(quoted(to), signatureOf('')), replyTo: to.id, replyAll: toAll, by: 'you', why: '', updatedMs: 0 });
  }, [accounts, signatureOf]);
  // A forward carries the message's files: kept at once with them, so they show on it straight away.
  const forward = useCallback((m: MailContent) => {
    const fresh: MailDraft = { id: '', account: accounts[0]?.id ?? '', to: '', cc: '', subject: fwdSubject(m.subject), body: withSignature(forwarded(m), signatureOf(accounts[0]?.id ?? '')), replyTo: null, by: 'you', why: '', updatedMs: 0 };
    setEditing(fresh);
    if ((m.files?.length ?? 0) > 0) void saveDraft({ ...fresh, forwardOf: m.id }).then((kept) => { if (kept) setEditing((cur) => (cur === fresh ? kept : cur)); });
  }, [accounts, signatureOf, saveDraft]);
  const compose = useCallback(() => {
    setOpen(null);
    setEditing({ id: '', account: accounts[0]?.id ?? '', to: '', cc: '', subject: '', body: withSignature('', signatureOf(accounts[0]?.id ?? '')), replyTo: null, by: 'you', why: '', updatedMs: 0 });
  }, [accounts, signatureOf]);

  /** A new message with a file on it that was made to go with it (Share › Email in Docs, Sheets and Slides). Answers what went wrong, or null. */
  const composeWith = useCallback(async (file: string, title: string): Promise<string | null> => {
    const account = accounts[0]?.id ?? '';
    const made = await api?.saveDraft({ account, to: '', cc: '', subject: title, body: withSignature('', signatureOf(account)), replyTo: null });
    if (!made) return 'Mail is not available.';
    if (isNotesFailure(made)) return made.message;
    const got = await api?.attachMade?.(made.id, file, title) ?? { ok: false as const, message: 'The file could not be attached.' };
    // Without its file the message is not what was asked for: no empty draft stays behind.
    if (isNotesFailure(got)) { await api?.deleteDraft(made.id); return got.message; }
    setDrafts((cur) => [got, ...cur.filter((d) => d.id !== got.id)]);
    setOpen(null);
    setEditing(got);
    return null;
  }, [api, accounts, signatureOf]);

  /** A new message with work from the workspace on it, as other people open it; or why not, with no draft left behind. */
  const composeWithWork = useCallback(async (paths: readonly string[], /** What another app handed over ("Use in…"). */ handed?: { files: readonly File[]; lines: readonly string[]; title: string }): Promise<string | null> => {
    if (!api?.attach) return 'Mail is not available.';
    const files: File[] = [...(handed?.files ?? [])];
    try { for (const path of paths) files.push(await workspaceFile(path, { most: MOST_ATTACHED })); } catch (e) { return e instanceof Error ? e.message : 'The file could not be attached.'; }
    const account = accounts[0]?.id ?? '';
    // One file names the message; several are for the person to say.
    const title = handed && files.length < 2 ? handed.title : files.length === 1 ? files[0]!.name.replace(/\.[a-z0-9]{1,5}$/i, '') : '';
    const made = await api.saveDraft({ account, to: '', cc: '', subject: title, body: (handed?.lines.length ? listOf(handed.lines) : '') + withSignature('', signatureOf(account)), replyTo: null });
    if (isNotesFailure(made)) return made.message;
    let draft = made;
    for (const f of files) {
      const got = await api.attach(made.id, f.name, await fileAsBase64(f));
      if (isNotesFailure(got)) { await api.deleteDraft(made.id); return got.message; }
      draft = got;
    }
    setDrafts((cur) => [draft, ...cur.filter((d) => d.id !== draft.id)]);
    setOpen(null);
    setEditing(draft);
    return null;
  }, [api, accounts, signatureOf]);

  // A message waiting out its Undo seconds is not shown as a draft.
  const shownDrafts = useMemo(() => (holding.size === 0 ? drafts : drafts.filter((d) => !holding.has(d.id))), [drafts, holding]);
  return { older, splits, splitCounts, setSplit, available: api !== undefined, loaded, accounts, view, setView, query, setQuery, messages, rows, grouped, group, only, setOnly, whole, asks, nothing, nothingOpen, setNothingOpen, place, folded: around.folded, counts, drafts: shownDrafts, open, setOpen, read, opening, editing, setEditing, written, wrote, connect, sync, syncing, removeAccount, sort, flag, saveDraft, deleteDraft, send, reply, forward, compose, composeWith, composeWithWork, undo, clearUndo, message, refresh, archive, trash, many, later, schedule };
}

export type MailState = ReturnType<typeof useMail>;
