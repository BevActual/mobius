import type { CalendarEvent, Contact } from '@mobius/shared';
import { assignEntries, mailAssignment } from '../../common/people/assign';
import { usePreferences } from '../../common/basics/usePreferences';
import { showPiece, usePieces } from '../../common/between/pieces';
import { openWebLink } from '../../common/between/web-link';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { EmptyState as AppEmptyState } from '../../common/basics/EmptyState';
import { SignatureNews } from './SignatureNews';
import { TakenCare } from './TakenCare';
import type { HubTarget } from '../../common/work/search-hub';
import { firstTime, timeInMail, TimedText, TimeGlance, underlineTimes, type PickedDay, type PickedTime } from './MailTimes';
import { taskAbout } from './mail-days';
import { TaskOffer } from '../../common/time/TaskOffer';
import { pickFromMobius } from '../../common/between/PickFromMobius';
import { AppMenu, AppSidebar, Button, Confirm, Dialog, TextField, EmptyState, IconButton, KeyHintBar, ListenButton, Menu, PointMenu, Popover, SidebarRow, SidebarSearch, SidebarSection, TOOL_ICONS, ToolbarControls, ToolbarItem, ToolGroup, UndoToast, useContextualTab, useListFolded, useNoSide, useOneBar, useOneBarShell, useStepBack, useToolbarTabs } from '../../ui';
import { findSenderMail, senderMailNow, type SenderMail } from './sender-mail';
import { MailDay } from './MailDay';
import { Invite } from './MailInvite';
import { EmailMore, MailBar, MailDraftBar } from './MailBar';
import { SnippetsDialog, SnippetsMenu } from './MailSnippets';
import { RulesDialog, type RuleDraft } from './MailRules';
import { AwayDialog } from './MailAway';
import { fillSnippet, type Snippet } from './mail-snippets';
import { ContactPanel, useAddressSuggestions, useKnownPerson, useMeetingsWith } from '../../common/people/ContactPanel';
import { newNumber } from './signature-news';
import { keyOf } from '../../common/people/contacts-logic';
import { isNotesFailure, type MailCategory, type MailContent, type MailDraft, type MailFollowUp, type MailMessage, type LookGoing } from '@mobius/shared';
import { SecondLookCard, useLookMarks, useSecondLook } from '../../mobius/SecondLook';
import { addressesIn, lookAt, namesIn, type Check } from '../../mobius/second-look';
import { backAt, IMPORTANT, type MailBox, type MailSplit, type MailState, type MailView } from './useMail';
import { laterChoices, parseLater } from './mail-later';
import { localDate } from '../../common/time/calendar-view';
import { ChangeBar } from '../../review/ReviewBar';
import { SideNew, newKeys, type Start } from '../../common/library/SideNew';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { REMIND_AFTER, remindAt, remindDay, useFollowUps, waitingOn } from './mail-follow-ups';

import './mail.css';
import { foldWhile, unfold } from '../../common/basics/app-motion';
import { AccountDialog } from './MailAccounts';
import { dayLabel, formatWith, timeLabel, weekdayLabel } from '../../common/time/dates';
import { Face } from '../../common/people/Face';
import { earlierIn, previewFor, type Thread } from './mail-threads';
import { oneList, readyFor, type Folded } from './mail-needs';
import { hasOwnLook, hasWebPictures, picturesFrom, placeOf, shownHtml } from './mail-pictures';
import { printMessage } from './mail-print';
import { useLinesMenu } from './useLinesMenu';
import { onPrintKey } from '../../ui/find-box';
import { MailFiles } from './MailFiles';
import { MailBody, type MailBodyHandle, type MailMarks } from './MailBody';
import { joinBody, splitBody, tailParts } from './mail-body';

const CATEGORIES: { id: MailCategory | 'all'; label: string }[] = [
  { id: 'primary', label: 'Primary' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'updates', label: 'Updates' },
  { id: 'all', label: 'All' },
];

/** The message list's keys, shown in the key-hint bar until they are learned. */
const MAIL_KEYS = [{ keys: 'E', label: 'Done' }, { keys: 'R', label: 'Reply' }, { keys: 'H', label: 'Later' }, { keys: 'S', label: 'Flag' }, { keys: 'C', label: 'New' }] as const;

/** The biggest file that goes on a message: most mail servers take no more. */
const MOST_ATTACHED = 25 * 1024 * 1024;

/** The Draft tab's formatting buttons, with their keys (as in Gmail, but Ctrl+K is Mobius's launcher). */
const FORMATS = [
  { how: 'bold', label: 'Bold', keys: 'Ctrl+B', icon: <path d="M5 3h4a2.5 2.5 0 0 1 0 5H5zM5 8h4.5a2.5 2.5 0 0 1 0 5H5z" /> },
  { how: 'italic', label: 'Italic', keys: 'Ctrl+I', icon: <path d="M7 3h5M4 13h5M10 3 6 13" /> },
  { how: 'link', label: 'Link', keys: 'Ctrl+Shift+K', icon: <path d="M7 9a2.5 2.5 0 0 0 3.5 0l2-2A2.5 2.5 0 0 0 9 3.5l-.5.5M9 7a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 7 12.5l.5-.5" /> },
  { how: 'bullets', label: 'Bulleted list', keys: 'Ctrl+Shift+8', icon: <path d="M6.5 4.5h7M6.5 8h7M6.5 11.5h7M3 4.5h.5M3 8h.5M3 11.5h.5" /> },
  { how: 'numbers', label: 'Numbered list', keys: 'Ctrl+Shift+7', icon: <path d="M6.5 4.5h7M6.5 8h7M6.5 11.5h7M2.5 3.5l1-.5v3M2.5 9.5c0-1 2-1 2 0s-2 1.5-2 2.5h2" /> },
] as const;

/** Where G then a key goes, as in Superhuman and Gmail. */
export function goPlace(key: string): MailView | null {
  switch (key.toLowerCase()) {
    case 'i': return IMPORTANT;
    case 's': return { kind: 'box', box: 'flagged', category: 'all' };
    case 't': return { kind: 'box', box: 'sent', category: 'all' };
    case 'd': return { kind: 'drafts' };
    case 'e': return { kind: 'box', box: 'archive', category: 'all' };
    case 'h': return { kind: 'box', box: 'later', category: 'all' };
    case 'w': return { kind: 'waiting' };
    case '#': return { kind: 'box', box: 'trash', category: 'all' };
    default: return null;
  }
}

/**
 * The inbox's split, as Superhuman's split inbox: Important (from people), your own splits (each a search, in the
 * order made), Waiting (sent, no reply yet), Other. An own split is `own:<name>`.
 */
type Split = 'important' | 'waiting' | 'other' | `own:${string}`;
export function splitsFor(own: readonly MailSplit[] = []): { id: Split; label: string; view: MailView }[] {
  return [
    { id: 'important', label: 'Important', view: IMPORTANT },
    ...own.map((s) => ({ id: `own:${s.name}` as const, label: s.name, view: { kind: 'box', box: 'inbox', category: 'all', split: s.name } as MailView })),
    { id: 'waiting', label: 'Waiting', view: { kind: 'waiting' } },
    { id: 'other', label: 'Other', view: { kind: 'box', box: 'inbox', category: 'other' } },
  ];
}
/** Which split tab a view is, or null when the list shows something else (a label, Sent, Drafts…). */
/** A conversation leaving the list (Done, Later) folds its row away first; the open one is the selected row. */
const mailRow = (id: string) => document.querySelector<HTMLElement>(`.mail-row[data-id="${CSS.escape(id)}"]`) ?? document.querySelector<HTMLElement>('.mail-row[aria-selected="true"][data-id]');
/** The row that last left the list, so Undo can open it back out; and the rows to open out as they come back. */
let lastOut: string | null = null;
const returning = new Set<string>();
const outOfList = async (id: string, work: () => Promise<unknown>) => {
  const row = mailRow(id);
  const rowId = row?.dataset.id ?? id;
  // Where the keyboard goes when it was on that row (or nowhere): the row after it, or the one before at the end.
  const after = row ? [...document.querySelectorAll<HTMLElement>('.mail-row[data-id]')] : [];
  const at = row ? after.indexOf(row) : -1;
  const nextId = (after[at + 1] ?? after[at - 1])?.dataset.id ?? null;
  // (From the row's menu, the menu has the keys until it closes.)
  const hadFocus = row?.contains(document.activeElement) || document.activeElement === document.body || Boolean(document.activeElement?.closest('[role=menu]'));
  await foldWhile(row, work);
  lastOut = rowId;
  if (hadFocus && nextId) requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body && !document.activeElement.closest('.mail-row')) return;
    document.querySelector<HTMLElement>(`.mail-row[data-id="${CSS.escape(nextId)}"]`)?.focus();
  });
};
/** Undo, from the toast or Z: the row that left comes back opening out, as it went. */
let focusBack = false;
const undoing = (run: (() => Promise<unknown>) | undefined, outOfList = true, fromToast = false) => {
  if (lastOut && outOfList) { returning.add(lastOut); focusBack = fromToast; }
  lastOut = null;
  void run?.();
};
/** On a row's first time on the page: opens out if it is one coming back. */
const comingBack = (id: string) => (el: HTMLButtonElement | null) => {
  if (!el || 'seen' in el.dataset) return;
  el.dataset.seen = '';
  if (!returning.delete(id)) return;
  void unfold(el);
  // From the toast the keys were on its button, which goes: they go to the row that came back.
  if (focusBack) { focusBack = false; requestAnimationFrame(() => { if (!document.activeElement || document.activeElement === document.body || document.activeElement.closest('[role=status]')) el.focus(); }); }
};

export function splitOf(v: MailView): Split | null {
  if (v.kind === 'waiting') return 'waiting';
  if (v.kind === 'box' && v.box === 'inbox' && v.split) return `own:${v.split}`;
  if (v.kind === 'box' && v.box === 'inbox') return v.category === 'primary' ? 'important' : v.category === 'other' ? 'other' : null;
  return null;
}

/** "9:02" today, "Thu" this week, "3 Nov" before. */
export function when(ms: number, now = new Date()): string {
  if (!ms) return '';
  const d = new Date(ms);
  if (d.toDateString() === now.toDateString()) return timeLabel(d);
  if (now.getTime() - ms < 6 * 86_400_000 && ms <= now.getTime()) return weekdayLabel(d);
  return dayLabel(d, { now });
}

/** Mail's own toolbar glyphs, drawn like the standard action icons (20 units, stroked). */
const MAIL_ICONS = {
  inbox: <><path d="M3 11.5 5 4.5h10l2 7v3.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 15z" /><path d="M3 11.5h4l1 2h4l1-2h4" /></>,
  drafts: <><path d="M5.5 3h6l3.5 3.5v9a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 4 15.5v-11A1.5 1.5 0 0 1 5.5 3z" /><path d="M11 3v4h4M7 10.5h6M7 13.5h4" /></>,
  sent: <path d="M17 3 3 9l5.5 2.5L11 17zM8.5 11.5 17 3" />,
  reply: <path d="M8 5 3.5 9.5 8 14M3.5 9.5h7a6 6 0 0 1 6 6v.5" />,
  replyAll: <><path d="M10 5 5.5 9.5 10 14M5.5 9.5h5.5a5.5 5.5 0 0 1 5.5 5.5v.5" /><path d="M6 5 1.5 9.5 6 14" /></>,
  forward: <path d="M12 5l4.5 4.5L12 14M16.5 9.5h-7a6 6 0 0 0-6 6v.5" />,
  archive: <><rect x="3" y="4" width="14" height="3.5" rx="1" /><path d="M4.5 7.5v7A1.5 1.5 0 0 0 6 16h8a1.5 1.5 0 0 0 1.5-1.5v-7M8.5 10.5h3" /></>,
  trash: <path d="M4 6h12M8 6V4.5h4V6M6 6l.8 10h6.4L14 6M8.7 9v4.5M11.3 9v4.5" />,
  unarchive: <><rect x="3" y="4" width="14" height="3.5" rx="1" /><path d="M4.5 7.5v7A1.5 1.5 0 0 0 6 16h8a1.5 1.5 0 0 0 1.5-1.5v-7M10 14v-4.5M8 11.5l2-2 2 2" /></>,
  flag: <path d="M5 17V3.5M5 4h9l-2 3.5 2 3.5H5" />,
  unread: <><rect x="3" y="5" width="14" height="10.5" rx="2" /><path d="m3.5 6 6.5 5 6.5-5" /><circle cx="16" cy="5" r="2.6" data-dot /></>,
  later: <><circle cx="10" cy="10.5" r="6.5" /><path d="M10 7v3.5l2.5 1.5" /></>,
  move: <><path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h3l1.5 1.5h5.5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z" /><path d="M8.5 10.5h5M11.5 8.5l2 2-2 2" /></>,
} as const;
function Glyph({ name, filled = false }: { name: keyof typeof MAIL_ICONS; filled?: boolean }) {
  return <svg viewBox="0 0 20 20" aria-hidden="true" data-filled={filled || undefined}>{MAIL_ICONS[name]}</svg>;
}


/** Where a mailbox's list comes from, as the sidebar names it. */
export const BOX_NAMES: Record<MailBox, string> = { inbox: 'Inbox', sent: 'Sent', flagged: 'Flagged', later: 'Later', archive: 'Done', trash: 'Trash' };

/** One of eight colors for a person, always the same one: their face in the list and on their mail. */
const shownName = (p: { name: string; email: string }) => p.name || p.email;


/** The window title's place: the mailbox, the label, or the drafts shown. */
export function mailPlace(v: MailState['view']): string {
  // With what needs an answer and the rest in one list, Important is the whole inbox.
  if (oneList.on && v === IMPORTANT) return 'Inbox';
  if (v.kind === 'drafts') return v.only === 'mobius' ? 'Suggested replies' : 'Drafts';
  const split = splitOf(v);
  if (split) return split.startsWith('own:') ? split.slice(4) : splitsFor().find((x) => x.id === split)!.label;
  if (v.kind !== 'box') return 'Inbox';
  if (v.box === 'inbox' && v.category !== 'all') return CATEGORIES.find((c) => c.id === v.category)?.label ?? 'Inbox';
  return BOX_NAMES[v.box];
}

/** A folder's mark in the Mailboxes panel, drawn like Tasks' smart lists. */
function FolderIcon({ of }: { of: MailBox | 'drafts' | 'label' }) {
  const glyph = of === 'label' ? <><path d="M3.5 4.5v5l7 7 6-6-7-7z" /><circle cx="7" cy="8" r="1" /></> : of === 'later' ? MAIL_ICONS.later : of === 'flagged' ? MAIL_ICONS.flag : of === 'archive' ? MAIL_ICONS.archive : of === 'trash' ? MAIL_ICONS.trash : of === 'sent' ? MAIL_ICONS.sent : of === 'drafts' ? MAIL_ICONS.drafts : MAIL_ICONS.inbox;
  return <span className="mail-folder-icon" aria-hidden="true"><svg viewBox="0 0 20 20">{glyph}</svg></span>;
}

/** Mailboxes, labels and what Mobius wrote, as plain rows. Accounts are in Settings › Mail. */
export function MailSidebar({ mail, pin }: { mail: MailState; pin?: ReactNode; starts?: readonly Start[]; onStart?: (prompt: string) => void }) {
  const one = useOneBar();
  const v = mail.view;
  // Another mailbox opens with nothing read beside it: a message of the one before would look like part of it.
  const go = (to: typeof v) => { mail.setOpen(null); mail.setView(to); };
  const inBox = (b: MailBox, category: MailCategory | 'all' = 'all') => v.kind === 'box' && v.box === b && (b !== 'inbox' || v.category === category);
  // Inbox opens on Important, and stays the current row on any of its split tabs.
  const box = (b: MailBox, count?: number) => <SidebarRow icon={<FolderIcon of={b} />} label={BOX_NAMES[b]} {...(count ? { count } : {})} current={b === 'inbox' ? splitOf(v) !== null || inBox('inbox') : inBox(b)} onSelect={() => go(b === 'inbox' ? IMPORTANT : { kind: 'box', box: b, category: 'all' })} />;
  const suggested = mail.drafts.filter((d) => d.by === 'mobius').length;
  const noSide = useNoSide();
  const [adding, setAdding] = useState(false);
  return (
    <AppSidebar label="Mailboxes">
      {/* The one-row bar starts with Write. */}
      {!one && <SideNew item="message" onNew={mail.compose} disabled={mail.accounts.length === 0} title={mail.accounts.length === 0 ? 'Add a mail account first' : 'New message'} />}
      <SidebarSearch label="Search mail" value={mail.query} onChange={mail.setQuery} />
      {/* Searching: the operators it also takes, until one is used. */}
      {mail.query.trim() && !mail.query.includes(':') && <p className="side-empty mail-search-hint">Also: from:, to:, subject:, has:attachment, is:unread, before:2026-12-01</p>}
      <SidebarSection title="Folders" action={<>
        {pin}
        <button type="button" className="strip-btn" aria-label="Get mail" title="Get mail now" disabled={mail.syncing || mail.accounts.length === 0} onClick={() => void mail.sync()}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16 10a6 6 0 1 1-1.8-4.3M16 3v4h-4" /></svg>
        </button>
      </>}>
        {box('inbox', mail.counts.all)}
        {box('later')}
        {noSide && <SidebarRow icon={<FolderIcon of="sent" />} label="Waiting for a reply" current={v.kind === 'waiting'} onSelect={() => go({ kind: 'waiting' })} />}
        <SidebarRow icon={<FolderIcon of="drafts" />} label="Drafts" {...(mail.counts.drafts ? { count: mail.counts.drafts } : {})} current={v.kind === 'drafts' && !v.only} onSelect={() => go({ kind: 'drafts' })} />
        {box('sent')}
        {box('flagged')}
        {box('archive')}
        {box('trash')}
      </SidebarSection>
      {/* Mobius sorts the Inbox into these; a message moves to another from its toolbar or right-click menu. */}
      <SidebarSection title="Labels" {...(one ? { foldable: true, defaultOpen: v.kind === 'box' && v.box === 'inbox' && v.category !== 'primary' && v.category !== 'all' } : {})}>
        {/* What Primary holds is the one list itself, which Inbox opens. */}
        {CATEGORIES.filter((c) => c.id !== 'all' && !(mail.grouped && c.id === 'primary')).map((c) => (
          <SidebarRow key={c.id} icon={<FolderIcon of="label" />} label={c.label} {...(mail.counts[c.id as MailCategory] ? { count: mail.counts[c.id as MailCategory] } : {})} current={c.id !== 'primary' && inBox('inbox', c.id)} onSelect={() => go(c.id === 'primary' ? IMPORTANT : { kind: 'box', box: 'inbox', category: c.id })} />
        ))}
      </SidebarSection>
      {noSide && mail.accounts.length > 0 && (
        <SidebarSection title="Accounts">
          {/* With more than one, a press shows that one's mail alone, and again all of it. */}
          {mail.accounts.map((a) => <SidebarRow key={a.id} icon={<FolderIcon of="inbox" />} label={a.email} title={a.problem ?? (mail.accounts.length > 1 ? (mail.only === a.id ? 'Show mail from every account' : 'Show only this account’s mail') : a.email)} current={mail.only === a.id} onSelect={() => { mail.setOpen(null); mail.setOnly(mail.accounts.length > 1 && mail.only !== a.id ? a.id : null); }} />)}
          <SidebarRow icon={<span className="mail-folder-icon"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg></span>} label="Add a mail account…" current={false} onSelect={() => setAdding(true)} />
        </SidebarSection>
      )}
      {adding && <AccountDialog connect={mail.connect} onClose={() => setAdding(false)} />}
      <SidebarSection title="From Mobius">
        <SidebarRow icon={<span className="mail-folder-icon"><MobiusMark size={16} /></span>} label="Suggested replies" {...(suggested ? { count: suggested } : {})} title={suggested ? `${suggested} to review` : 'Suggested replies'} current={v.kind === 'drafts' && v.only === 'mobius'} onSelect={() => go({ kind: 'drafts', only: 'mobius' })} />
      </SidebarSection>
    </AppSidebar>
  );
}

/** An email's HTML, shown without scripts and without loading anything from the web (no tracking pixels). */
// With `pictures`, its pictures from the web load too (https only, telling no site where they are shown), less its
// tracking pixels. The HTML is changed before it goes in (shownHtml): the frame's policy alone let pictures through.
function HtmlBody({ html, pictures = false, onPage }: { html: string; pictures?: boolean; /** Its page is in: said once each time it is drawn. */ onPage?: (d: Document, frame: HTMLIFrameElement) => void }) {
  const drawn = useRef(onPage);
  drawn.current = onPage;
  const doc = useMemo(() => `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: cid:${pictures ? ' https:' : ''}; style-src 'unsafe-inline'; font-src data:"><meta name="referrer" content="no-referrer"><base target="_blank"><style>body{font:14px/1.5 system-ui,sans-serif;margin:0;color:#1d1d1f;word-wrap:break-word}img{max-width:100%;height:auto}html[data-plain] a{color:var(--link)}</style></head><body>${shownHtml(html, pictures)}</body></html>`, [html, pictures]);
  const [height, setHeight] = useState(400);
  const own = useMemo(() => hasOwnLook(html), [html]);
  // Plain words wear the theme's ink, read again when the theme changes.
  const inkIn = useCallback(() => {
    const el = frame.current, d = el?.contentDocument;
    if (!el || !d?.body) return;
    const css = getComputedStyle(el);
    d.body.style.color = own ? '' : css.color;
    d.documentElement.style.setProperty('--link', css.getPropertyValue('--accent'));
    if (own) delete d.documentElement.dataset.plain; else d.documentElement.dataset.plain = 'true';
  }, [own]);
  useEffect(() => {
    const watch = new MutationObserver(inkIn);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    dark.addEventListener('change', inkIn);
    return () => { watch.disconnect(); dark.removeEventListener('change', inkIn); };
  }, [inkIn]);
  // Its web links open in the Browser, in the tab already showing them or a new one (Ctrl or a middle click: without
  // leaving Mail), as a link in a note does. The frame itself may open nothing: it has no scripts and no pop-ups.
  const links = (d: Document) => {
    const go = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || (e.type === 'auxclick' && e.button !== 1)) return;
      e.preventDefault();
      if (/^https?:/i.test(a.href)) openWebLink(a.href, e.ctrlKey || e.metaKey || e.button === 1);
    };
    d.addEventListener('click', go);
    d.addEventListener('auxclick', go);
    // Keys pressed while the message has focus (after a click in it) reach the window, so Ctrl+K and Mail's own keys
    // still work there.
    d.addEventListener('keydown', (e) => {
      const copy = new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey, repeat: e.repeat, bubbles: true, cancelable: true });
      if (!(frame.current ?? window).dispatchEvent(copy)) e.preventDefault();
    });
    d.documentElement.dataset.links = 'on';
  };
  // Read once the frame's own document is in. Its load event does not always reach us (the frame may run no script),
  // so it is looked for until the message's document replaces the blank one, for a few seconds at most.
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const el = frame.current;
    if (!el) return undefined;
    let tries = 0;
    let timer = 0;
    let sizer: ResizeObserver | undefined;
    const ready = () => {
      const d = el.contentDocument;
      if (d && d.URL !== 'about:blank' && d.body) {
        if (d.documentElement.dataset.links !== 'on') {
          links(d);
          inkIn();
          drawn.current?.(d, el);
          // Fit the frame to the whole page, body margins included, and grow it as images come in.
          const fit = () => {
            const tall = Math.ceil(d.documentElement.getBoundingClientRect().height);
            d.documentElement.style.overflow = tall <= 6000 ? 'hidden' : '';
            setHeight(Math.min(6000, tall));
          };
          fit();
          sizer = new ResizeObserver(fit);
          sizer.observe(d.documentElement);
        }
        return;
      }
      if (tries++ < 50) timer = window.setTimeout(ready, 60);
    };
    ready();
    el.addEventListener('load', ready);
    return () => { window.clearTimeout(timer); sizer?.disconnect(); el.removeEventListener('load', ready); };
  }, [doc, inkIn]);
  return <iframe ref={frame} className="mail-html" data-plain={own ? undefined : true} title="Message" sandbox="allow-same-origin" srcDoc={doc} style={{ height }} />;
}

const sendTime = (ms: number) => formatWith(ms, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** `hour`:00 on the next `weekday` (0 Sunday … 6 Saturday), or tomorrow when there is none. */
export function nextAt(hour: number, weekday: number | null, now = new Date()): number {
  const at = new Date(now);
  at.setHours(hour, 0, 0, 0);
  if (weekday === null) at.setDate(at.getDate() + 1);
  else { let add = (weekday - now.getDay() + 7) % 7; if (add === 0) add = 7; at.setDate(at.getDate() + add); }
  return at.getTime();
}

/** Send later: tomorrow at 8:00, Monday at 9:00, or when the person it is to is usually on mail (Mobius's suggestion). */
function SendLater({ mail, draft, before, onScheduled }: { mail: MailState; draft: MailDraft; /** Second look, before it is left to go by itself. */ before: (go: () => void) => void; onScheduled: (at: number) => void }) {
  const [open, setOpen] = useState(false);
  const [suggested, setSuggested] = useState<{ atMs: number; why: string } | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void window.mobius.mail?.suggestSend?.(draft.id).then((s) => { if (live) setSuggested(s); }).catch(() => undefined);
    return () => { live = false; };
  }, [open, draft.id]);
  const pick = (at: number) => { setOpen(false); before(() => void mail.schedule(draft.id, at).then((ok) => { if (ok) onScheduled(at); })); };
  return (
    <span className="mail-later">
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Send later</button>
      {open && (
        <span className="mail-later-menu" role="group" aria-label="Send later">
          <button type="button" className="btn" onClick={() => void pick(nextAt(8, null))}>Tomorrow 8:00</button>
          <button type="button" className="btn" onClick={() => void pick(nextAt(9, 1))}>Monday 9:00</button>
          {suggested && <button type="button" className="btn mail-later-suggested" data-proposed title={suggested.why} onClick={() => void pick(suggested.atMs)}>{sendTime(suggested.atMs)} · {suggested.why}</button>}
        </span>
      )}
    </span>
  );
}

/** Remind if no reply, beside Send later: once sent, Mail brings it back on that day unless someone has answered. */
function RemindNoReply({ at, onPick }: { at: number | null | undefined; onPick: (at: number | null) => void }) {
  return (
    <Menu label="Remind if no reply" entries={[
      ...REMIND_AFTER.map((r) => ({ label: r.label, checked: at === remindAt(r.days), run: () => onPick(remindAt(r.days)) })),
      ...(at ? [{ label: 'Don’t remind me', separated: true, run: () => onPick(null) }] : []),
    ]} trigger={<button type="button" className="btn mail-remind" aria-pressed={Boolean(at)} title="Remind me if no one replies">{at ? `No reply by ${remindDay(at)}` : 'Remind if no reply'}</button>} />
  );
}

/** Writing a message. `inline`: a reply in the box under the message it answers, as Gmail and Superhuman open one. */
/** A file's bytes as base64, to hand to the host. */
async function fileBase64(f: File): Promise<string> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** "12 KB", "3.4 MB". */
export const fileSize = (n: number): string => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`);

/** Under the message box: the signature as it will go, and the quoted or forwarded message folded until asked for. */
function MailTail({ tail }: { tail: string }) {
  const { signature, quote } = tailParts(tail);
  const [open, setOpen] = useState(false);
  const forward = quote.startsWith('Begin forwarded message:');
  return (
    <div className="mail-tail">
      {signature && <pre className="mail-tail-signature" aria-label="Signature">{signature}</pre>}
      {quote && <>
        <button type="button" className="mail-tail-more" aria-expanded={open} title={open ? 'Hide it' : 'Show it'} onClick={() => setOpen(!open)}>
          {forward ? 'Forwarded message' : 'Quoted message'}
        </button>
        {open && <pre className="mail-tail-quote" aria-label={forward ? 'Forwarded message' : 'Quoted message'}>{quote}</pre>}
      </>}
    </div>
  );
}

/** What has been written in a draft since it was opened to edit, by the draft it was opened from: going to another app and
 *  back draws the editor anew, and it goes on from there. */
const written = new WeakMap<MailDraft, MailDraft>();

/** What is being written is saved this long after the typing stops, and this often while it goes on. */
const SAVE_AFTER_MS = 600;
const SAVE_EVERY_MS = 3000;
const wordsOf = (m: MailDraft): string => JSON.stringify([m.to, m.cc, m.subject, m.body]);

function DraftEditor({ mail, draft, inline = false }: { mail: MailState; draft: MailDraft; inline?: boolean }) {
  const one = useOneBar();
  const [d, setD] = useState(() => written.get(draft) ?? draft);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  useEffect(() => setD(written.get(draft) ?? draft), [draft.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const form = useRef<HTMLFormElement>(null);
  const to = useRef<HTMLInputElement>(null);
  const body = useRef<MailBodyHandle>(null);
  const [marks, setMarks] = useState<MailMarks>({});
  // The draft as last changed, at once: a snippet put in is kept with it before React has drawn it.
  const latest = useRef(d);
  latest.current = d;
  if (d !== draft) written.set(draft, d);
  const toPeople = useAddressSuggestions(d.to);
  const ccPeople = useAddressSuggestions(d.cc);
  // Ready to type as it opens, a new reply or a draft opened again with Edit: at the top of the message, or at To.
  useEffect(() => {
    if (draft.to) body.current?.focusStart(); else to.current?.focus({ preventScroll: true });
    // A reply opened from the bar at the top is under the message: brought into view, whole when it fits.
    if (inline) form.current?.scrollIntoView({ block: 'nearest' });
  }, [draft.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The id the draft was saved under, at once: Close right after a field lets go saves over it, not beside it.
  const savedAs = useRef<{ id: string; account: string } | null>(null);
  // Formatting: shown as it goes out (MailBody); kept as Markdown, which the host sends as HTML beside the plain text.
  const format = (how: 'bold' | 'italic' | 'link' | 'bullets' | 'numbers') => body.current?.format(how);
  // What the person writes is edited formatted; the signature and any quote under it stay as Mail put them.
  const parts = splitBody(d.body);
  const writeOwn = (own: string) => {
    const next = { ...latest.current, body: joinBody({ own, tail: splitBody(latest.current.body).tail }) };
    latest.current = next;
    setD(next);
  };
  // The words last saved, since when others wait, and the save under way. Once the message is sent or thrown away,
  // nothing more of it is saved.
  const kept = useRef(wordsOf(d));
  const waiting = useRef(0);
  const saving = useRef<Promise<void> | null>(null);
  const over = useRef(false);
  const keep = (next: MailDraft, typing = false): Promise<void> => {
    if (over.current) return Promise.resolve();
    mail.wrote(next);
    const words = wordsOf(next);
    kept.current = words;
    waiting.current = 0;
    const run = (async () => {
      const known = !next.id && savedAs.current ? { ...next, ...savedAs.current } : next;
      const saved = await mail.saveDraft({ ...known, by: 'you' }, typing);
      // Not saved: the next change, or leaving the message, tries again.
      if (!saved) { if (kept.current === words) kept.current = ''; return; }
      savedAs.current = { id: saved.id, account: saved.account };
      // Opened again after going to another app, it goes on as this draft, not a second one.
      written.set(draft, { ...(written.get(draft) ?? next), id: saved.id, account: saved.account });
      setD((cur) => (cur.id === saved.id && cur.account === saved.account ? cur : { ...cur, id: saved.id, account: saved.account }));
    })();
    saving.current = run;
    return run;
  };
  // Saved while the person writes, so what is typed is not lost if Mobius or the computer stops.
  useEffect(() => {
    if (over.current || wordsOf(d) === kept.current) return undefined;
    waiting.current ||= Date.now();
    const due = Math.max(0, Math.min(SAVE_AFTER_MS, waiting.current + SAVE_EVERY_MS - Date.now()));
    const t = window.setTimeout(() => void keep(latest.current, true), due);
    return () => window.clearTimeout(t);
  }, [d.to, d.cc, d.subject, d.body]); // eslint-disable-line react-hooks/exhaustive-deps
  // Another message or app opened within that moment: what is not saved yet goes now.
  const leave = useRef(() => {});
  leave.current = () => { if (!over.current && wordsOf(latest.current) !== kept.current) void keep(latest.current); };
  useEffect(() => () => leave.current(), []);
  const [attaching, setAttaching] = useState(0);
  const sendNow = async () => {
    setSending(true);
    over.current = true;
    const wrong = await mail.send({ ...latest.current, ...(latest.current.id ? {} : savedAs.current), by: 'you' });
    if (wrong !== null) over.current = false;
    setProblem(wrong);
    setSending(false);
  };
  // Second look: what does not add up is asked before it goes, by Send, Ctrl+Enter or Send later alike.
  const second = useSecondLook(draft.id || 'new', goingOut(d), attaching === 0);
  useLookMarks(() => form.current?.querySelector('.mail-body') ?? null, second.checks, d.body);
  const [checking, setChecking] = useState<{ checks: Check[]; go: (() => void) | null } | null>(null);
  // Send was pressed on the kept reply, and there is something to check: it opens here, asking.
  useEffect(() => {
    if (!askOnOpen || askOnOpen.id !== draft.id) return undefined;
    const { checks } = askOnOpen;
    const t = window.setTimeout(() => { askOnOpen = null; setChecking({ checks, go: () => void sendNow() }); }, 120);
    return () => window.clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const before = async (go: () => void) => {
    setSending(true);
    const checks = await second.before(goingOut(latest.current));
    setSending(false);
    if (checks.length > 0) setChecking({ checks, go }); else go();
  };
  const send = () => { if (!checking) void before(() => void sendNow()); };
  const putRight = async (c: Check): Promise<boolean> => {
    if (c.fix?.do === 'swap') return body.current?.swap(c.words, c.fix.to, c.text) ?? false;
    if (c.fix?.do === 'pick') { picker.current?.click(); setChecking(null); return true; }
    if (c.fix?.do !== 'attach') return false;
    if (!(latest.current.id || savedAs.current)) await keep(latest.current);
    const id = latest.current.id || savedAs.current?.id;
    const got = id ? await window.mobius.follow?.attach(id, c.fix.path) : undefined;
    if (!got || isNotesFailure(got)) return false;
    setD((cur) => ({ ...cur, id: got.id, files: got.files ?? [] }));
    return true;
  };
  const putBack = async (c: Check) => {
    if (c.fix?.do === 'swap') body.current?.swap(c.fix.to, c.words, c.text);
    const file = c.fix?.do === 'attach' ? latest.current.files?.at(-1)?.name : undefined;
    if (file) await detach(file);
  };
  // Attach: files picked or dropped go with the draft (kept first, so they have a draft to belong to).
  const picker = useRef<HTMLInputElement>(null);
  const [dropping, setDropping] = useState(false);
  const attach = async (files: readonly File[]) => {
    const api = window.mobius.mail;
    if (!api?.attach || files.length === 0) return;
    let id = d.id || savedAs.current?.id;
    if (!id) { await keep(d); id = savedAs.current?.id; }
    if (!id) return;
    setAttaching((n) => n + files.length);
    for (const f of files) {
      const got = f.size > MOST_ATTACHED
        ? { ok: false as const, message: `${f.name} is more than 25 MB, more than most mail servers take. Share a link to it instead.` }
        : await api.attach(id, f.name, await fileBase64(f));
      setAttaching((n) => n - 1);
      if (isNotesFailure(got)) { setProblem(got.message); continue; }
      setProblem(null);
      setD((cur) => ({ ...cur, id: got.id, files: got.files ?? [] }));
    }
  };
  const attachWork = async () => attach(await pickFromMobius({ many: true, most: MOST_ATTACHED }));
  const detach = async (name: string) => {
    const got = d.id ? await window.mobius.mail?.detach?.(d.id, name) : undefined;
    if (got && !isNotesFailure(got)) setD((cur) => ({ ...cur, files: got.files ?? [] }));
  };
  // Snippets: put in at the caret (what is chosen is replaced), from the bar's Snippets or Ctrl+; in the message.
  const [snippetsAt, setSnippetsAt] = useState<{ x: number; y: number } | null>(null);
  const [managing, setManaging] = useState<{ start?: string } | null>(null);
  const putSnippet = (sn: Snippet) => {
    body.current?.put(fillSnippet(sn.body, d.to));
    void keep(latest.current);
  };
  const openSnippets = (x: number, y: number) => setSnippetsAt({ x, y });
  // Esc closes an empty message; one with words in it asks first: Discard, or Keep as draft.
  const [leaving, setLeaving] = useState(false);
  const close = () => { void keep(d); mail.setEditing(null); };
  // Thrown away: also the draft a save still under way is making of it.
  const discard = () => {
    over.current = true;
    mail.setEditing(null);
    void (async () => {
      if (!latest.current.id && !savedAs.current) await saving.current;
      const id = latest.current.id || savedAs.current?.id;
      if (id) await mail.deleteDraft(id);
    })();
  };
  const answering = d.replyTo ? mail.messages.find((m) => m.id === d.replyTo) : undefined;
  const heading = d.replyTo ? `Reply to ${answering ? answering.from.name || answering.from.email : d.to || 'message'}` : 'New message';
  return (
    <>
    {one ? <MailDraftBar marks={marks} format={format} saved={!!d.id} canSend={!sending && !!d.to.trim()} onSend={() => void send()} onClose={close} onDiscard={discard}
      {...(window.mobius.mail?.attach ? { onAttach: () => picker.current?.click(), onAttachWork: () => void attachWork() } : {})} onSnippet={() => { const r = document.querySelector<HTMLElement>('.mail-compose .mail-body')?.getBoundingClientRect(); openSnippets(r?.left ?? 320, (r?.top ?? 200) + 24); }} /> : <>
    <DraftTab />
    <ToolbarControls label="Send" tab="draft">
      {mailText(sending ? 'Sending…' : 'Send', 'Send it now (Ctrl+Enter)', () => void send(), { disabled: sending || !d.to.trim() })}
      {mailText('Close', 'Close and keep it as a draft (Esc)', close)}
    </ToolbarControls>
    <ToolbarControls label="Draft" tab="draft">
      <ToolGroup label="Format">
        {FORMATS.map((f) => <IconButton key={f.how} label={f.label} keys={f.keys} icon={<svg viewBox="0 0 16 16" aria-hidden="true">{f.icon}</svg>} pressed={!!marks[f.how]} onClick={() => format(f.how)} />)}
      </ToolGroup>
      {mailText(d.id ? 'Delete draft' : 'Discard', 'Throw this message away', discard, { danger: true })}
    </ToolbarControls>
    </>}
    {checking && createPortal(<SecondLookCard title="Before you send" checks={checking.checks} goText="Send" anywayText="Send anyway" onFix={putRight} onUndo={putBack} onLeave={(c) => second.leave(c.key)}
      onGo={() => { const go = checking.go; setChecking(null); if (go) go(); else void sendNow(); }} onClose={() => { setChecking(null); body.current?.focus(); }} />, document.body)}
    <form ref={form} className="mail-compose" data-inline={inline || undefined} data-drop={dropping || undefined} aria-label={d.replyTo ? 'Reply' : 'New message'} onSubmit={(e) => e.preventDefault()}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false); }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setDropping(false); void attach([...e.dataTransfer.files]); } }}
      // A picture or files on the clipboard go with the message. Words copied from Word or Excel carry a picture of themselves: the words are meant.
      onPasteCapture={(e) => { const files = [...e.clipboardData.files]; if (files.length && !e.clipboardData.types.includes('text/plain')) { e.preventDefault(); e.stopPropagation(); void attach(files); } }}
      onKeyDown={(e) => {
        // Enter in To, Cc or Subject takes what was typed and no more: only Send and Ctrl+Enter send.
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.defaultPrevented && (e.target as HTMLElement).closest('.mail-field')) {
          e.preventDefault();
          if (!sending && latest.current.to.trim()) send();
          return;
        }
        if (e.key !== 'Escape' || e.defaultPrevented || (e.target as HTMLElement).closest('.mail-later-menu')) return;
        e.preventDefault();
        // A new message left as it opened (its signature, or a quote) goes without asking; nothing is kept of it.
        if (!draft.id && d.body === draft.body && d.to === draft.to && d.cc === draft.cc && d.subject === draft.subject) discard();
        else if (!d.body.trim()) close(); else setLeaving(true);
      }}>
      {inline ? <p className="mail-reply-head"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7 4 3 8l4 4M3 8h6a4 4 0 0 1 4 4" /></svg><span className="mail-reply-name">{heading}</span></p> : <h1 className="mail-subject mail-compose-title">{heading}</h1>}
      <label className="mail-field"><span>To</span><input ref={to} data-bare aria-label="To" list="mail-to-people" autoComplete="off" value={d.to} onChange={(e) => setD({ ...d, to: e.target.value })} onBlur={() => void keep(d)} /></label>
      <label className="mail-field"><span>Cc</span><input data-bare aria-label="Cc" list="mail-cc-people" autoComplete="off" value={d.cc} onChange={(e) => setD({ ...d, cc: e.target.value })} onBlur={() => void keep(d)} /></label>
      {/* Names from the address book as an address is typed. */}
      <datalist id="mail-to-people">{toPeople.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="mail-cc-people">{ccPeople.map((v) => <option key={v} value={v} />)}</datalist>
      <label className="mail-field"><span>Subject</span><input data-bare aria-label="Subject" value={d.subject} onChange={(e) => setD({ ...d, subject: e.target.value })} onBlur={() => void keep(d)} /></label>
      {/* A reply or forward starts above the quoted message, ready to type; a new message starts at To. */}
      <MailBody handle={body} onMarks={(m) => setMarks((was) => (Object.keys(m).every((k) => !!was[k as keyof MailMarks] === !!m[k as keyof MailMarks]) ? was : m))} value={parts.own} onChange={writeOwn} onBlur={() => void keep(latest.current)} onSnippets={openSnippets} onSend={() => void send()} />
      {parts.tail && <MailTail tail={parts.tail} />}
      {second.checks.length > 0 && !checking && (
        <div className="mail-look"><button type="button" className="review-btn" onClick={() => setChecking({ checks: second.checks, go: null })}>{second.checks.length === 1 ? '1 thing to check' : `${second.checks.length} things to check`}</button></div>
      )}
      {((d.files?.length ?? 0) > 0 || attaching > 0) && (
        <ul className="mail-attached" aria-label="Attached">
          {(d.files ?? []).map((f) => (
            <li key={f.name}>
              <span className="mail-attached-name">{f.name}</span><span className="mail-attached-size">{fileSize(f.size)}</span>
              <button type="button" className="icon-btn" aria-label={`Remove ${f.name}`} title="Remove" onClick={() => void detach(f.name)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg></button>
            </li>
          ))}
          {attaching > 0 && <li className="mail-attached-busy" role="status">Attaching…</li>}
        </ul>
      )}
      {problem && <p className="tasks-message" role="alert">{problem}</p>}
      {/* One bar at the foot of the pane, the same for a new message and a reply: Send first, then Close. */}
      {leaving ? (
        <div className="mail-compose-bar" role="alertdialog" aria-label="Close this message?">
          <span className="mail-compose-ask">Close this message?</span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={discard}>Discard</button>
          <button type="button" className="btn primary" autoFocus onClick={close}>Keep as draft</button>
        </div>
      ) : (
        <div className="mail-compose-bar">
          {/* Not a submit button: with one, Enter in To or Subject would press it and send a message not finished yet. */}
          <button type="button" className="btn primary" disabled={sending || !d.to.trim()} onClick={() => send()}>{sending ? 'Sending…' : 'Send'}</button>
          {/* Close sits next to Send: Send later appears once the draft is saved, and must not move Close under the pointer. */}
          <button type="button" className="btn" title="Close (Esc)" onClick={close}>Close</button>
          {window.mobius.mail?.attach && <>
            <Menu label="Attach" side="top" entries={[{ label: 'From this computer…', run: () => picker.current?.click() }, { label: 'From Mobius…', run: () => void attachWork() }]} trigger={
              <button type="button" className="btn mail-attach" aria-label="Attach files" title="Attach files (or drop or paste them here)">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 5 6 9.5a1.2 1.2 0 0 0 1.7 1.7l4.6-4.6a2.6 2.6 0 0 0-3.7-3.7L4 7.5a4 4 0 0 0 5.7 5.7L13 9.9" /></svg>
              </button>} />
            <input ref={picker} type="file" multiple hidden aria-label="Files to attach" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void attach(files); }} />
          </>}
          <button type="button" className="btn mail-attach" aria-label="Snippets" aria-haspopup="menu" title="Put in a snippet (Ctrl+;)" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openSnippets(r.left, r.top - 4); }}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h6l2.5 2.5v8.5H4zM6 7h5M6 9.5h5M6 12h3" /></svg>
          </button>
          {d.id && d.by === 'you' && <SendLater mail={mail} draft={d} before={(go) => void before(go)} onScheduled={(at) => setD((cur) => ({ ...cur, sendAtMs: at }))} />}
          <RemindNoReply at={d.remindMs} onPick={(at) => { const next = { ...d, remindMs: at }; setD(next); void keep(next); }} />
          <span className="spacer" />
          {d.id && <button type="button" className="btn cal-delete" onClick={discard}>Delete draft</button>}
        </div>
      )}
      {snippetsAt && <SnippetsMenu x={snippetsAt.x} y={snippetsAt.y} body={d.body} onPut={putSnippet} onManage={(start) => setManaging({ start })} onClose={() => setSnippetsAt(null)} />}
      {managing && <SnippetsDialog start={managing.start} onClose={() => { setManaging(null); body.current?.focus(); }} />}
      {d.sendAtMs ? (
        <p className="mail-scheduled" role="status">
          <span>Scheduled by you for {sendTime(d.sendAtMs)}</span>
          <button type="button" className="review-btn" onClick={() => void mail.schedule(d.id, null).then((ok) => { if (ok) setD((cur) => ({ ...cur, sendAtMs: null })); })}>Unschedule</button>
        </p>
      ) : null}
    </form>
    </>
  );
}

/**
 * A reply Mobius suggested, under the message: one dashed block until the person keeps it (it opens as their draft to
 * change and send), discards it or asks for another. Mobius never sends.
 */
function Suggested({ mail, draft }: { mail: MailState; draft: MailDraft }) {
  return (
    <section className="mail-suggested" aria-label="Suggested reply">
      <p className="mail-suggested-body">{draft.body}</p>
      {/* One line under the draft, as Notes and Docs mark a change: who, then Discard, Try another and Keep and edit. */}
      <ChangeBar
        who={<span className="mail-suggested-head" title={draft.why ? `Why this: ${draft.why}. Mobius never sends; you press Send.` : 'Mobius never sends; you press Send.'}><MobiusMark size={14} />Mobius drafted this</span>}
        onDiscard={() => mail.deleteDraft(draft.id)} discardTitle="Delete this suggestion"
        onKeep={() => mail.setEditing({ ...draft, by: 'you' })} keepText="Edit and send" keepTitle="It opens as your draft, to change and send" />
    </section>
  );
}

/** Undo send with the seconds left in view, so it is plain how long Undo still takes it back. */
function SendCountdown({ text, until, onUndo, onDismiss }: { text: string; until: number; onUndo: () => void; onDismiss: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return <UndoToast text={left > 0 ? `${text} in ${left} s` : text} onUndo={onUndo} onDismiss={onDismiss} />;
}

/** What there is to check in a kept reply whose Send was pressed, for the message to ask as it opens. */
let askOnOpen: { id: string; checks: Check[] } | null = null;
/** A message as Second look reads it: the person's own words, not what is quoted under them. */
const goingOut = (m: MailDraft): LookGoing => ({ text: splitBody(m.body).own, subject: m.subject, to: addressesIn(`${m.to}, ${m.cc}`), people: namesIn(`${m.to}, ${m.cc}`), ...(m.replyTo ? { replyTo: m.replyTo } : {}), bare: (m.files?.length ?? 0) === 0 });

/** A reply written and not sent, under the message it answers, ready to send: one the person kept, or (with no side bar) one Mobius wrote. */
function KeptReply({ mail, draft }: { mail: MailState; draft: MailDraft }) {
  const parts = splitBody(draft.body);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const wrote = draft.by === 'mobius', yours = wrote ? { ...draft, by: 'you' as const } : draft;
  const send = async () => {
    setSending(true);
    const checks = await Promise.race([lookAt(goingOut(draft)).catch(() => []), new Promise<Check[]>((r) => { window.setTimeout(() => r([]), 1500); })]);
    if (checks.length > 0) { askOnOpen = { id: draft.id, checks }; mail.setEditing(yours); return; }
    setProblem(await mail.send(yours));
    setSending(false);
  };
  return (
    <section className="mail-kept" aria-label={wrote ? 'Suggested reply' : 'Your draft reply'} data-by={draft.by}>
      {!wrote && <span className="mail-kept-head">Your draft reply{draft.to && <> · To: {draft.to}</>}</span>}
      <div className="mail-kept-words">
        {parts.own.trim() && <p className="mail-suggested-body">{parts.own.trim()}</p>}
        {parts.tail && <MailTail tail={parts.tail} />}
      </div>
      {(draft.files?.length ?? 0) > 0 && <ul className="mail-attached" aria-label="Attached">{draft.files!.map((f) => <li key={f.name}><span className="mail-attached-name">{f.name}</span><span className="mail-attached-size">{fileSize(f.size)}</span></li>)}</ul>}
      <div className="mail-suggested-actions">
        {wrote && <span className="mail-kept-by" title={`${draft.why ? `Why this: ${draft.why}. ` : ''}Mobius never sends; you press Send.`}><MobiusMark size={14} />Written by Mobius{draft.to && <> · To: {draft.to}</>}</span>}
        <button type="button" className="btn primary" disabled={sending || !draft.to.trim()} onClick={() => void send()}>{sending ? 'Sending…' : 'Send'}</button>
        <button type="button" className="btn" title={wrote ? 'It opens as your draft, to change and send' : undefined} onClick={() => mail.setEditing(yours)}>{wrote ? 'Change' : 'Edit'}</button>
        {wrote && <button type="button" className="btn" title="Delete this suggestion" onClick={() => void mail.deleteDraft(draft.id)}>Discard</button>}
      </div>
      {problem && <p className="mail-kept-problem" role="alert">{problem}</p>}
    </section>
  );
}

/** The categories a message can move to, as menu items. */
const moveItems = (mail: MailState, id: string, now: MailCategory | undefined, then?: () => void) => CATEGORIES.filter((c) => c.id !== 'all').map((c, i) => ({
  label: `Move to ${c.label}`, disabled: (now ?? 'primary') === c.id, separated: i === 0,
  run: () => void mail.sort(id, c.id as MailCategory).then(then),
}));

/**
 * The open message's actions, in the window's toolbar row as in Apple Mail, in three capsules:
 * reply, reply all, forward | archive, flag, unread | remind me, move to.
 */
function MailToolbar({ mail, onLater, onRules, onAway }: { mail: MailState; onLater: (id: string) => void; /** Rules, or a new rule from what the open message is from. */ onRules: (start?: Partial<RuleDraft>) => void; /** The away reply, kept on the mail server. */ onAway: () => void }) {
  useToolbarTabs(MAIL_TABS);
  const none = mail.accounts.length === 0;
  const open = mail.open && !mail.editing ? mail.open : null;
  return (
    <>
      {/* Home: writing and getting mail, then the open message's own actions. */}
      <ToolbarControls label="New">
        {mailText('Compose', none ? 'Add a mail account first' : 'Write a new message (C)', () => mail.compose(), { disabled: none })}
        <ToolbarItem priority="low">{mailText(mail.syncing ? 'Checking…' : 'Check for mail', 'Get new mail now', () => void mail.sync(), { disabled: none || mail.syncing })}</ToolbarItem>
      </ToolbarControls>
      {open && <ToolbarControls label="Mail"><MessageTools mail={mail} content={open} onLater={onLater} /></ToolbarControls>}
      {/* Organise: where the open message goes, read or unread, beside the work. */}
      {open && (
        <>
          <ToolbarControls label="Move" tab="organise">
            {CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
              <ToolbarItem key={c.id}>{mailText(c.label, `Move to ${c.label}`, () => void mail.sort(open.id, c.id as MailCategory).then(() => void mail.read(open.id)), { pressed: (open.category ?? 'primary') === c.id })}</ToolbarItem>
            ))}
          </ToolbarControls>
          <ToolbarControls label="Mark" tab="organise">
            {mailText('Mark as unread', 'Mark as unread and close it (U)', () => { void mail.flag(open.id, 'seen', false); mail.setOpen(null); })}
            <ToolbarItem priority="low">{mailText('Show beside', 'Keep this thread beside other apps', () => showPiece('mail.thread', open.id, 'you', open.subject || '(no subject)'))}</ToolbarItem>
          </ToolbarControls>
        </>
      )}
      {!open && (
        <ToolbarControls label="Organize" tab="organise">
          <span className="mail-tab-note">Open a message to move or mark it.</span>
        </ToolbarControls>
      )}
      {/* Rules: mail like this, filed as it comes. */}
      <ToolbarControls label="Rules" tab="organise">
        {open && open.from.email && mailText('Make a rule…', `A rule for mail from ${open.from.email}`, () => onRules({ from: open.from.email }))}
        {mailText('Rules…', 'File, mark and move new mail as it comes', () => onRules(), { disabled: none })}
      </ToolbarControls>
      {/* Away: the reply your mail server sends while you're away (Mobius sends nothing). */}
      <ToolbarControls label="Away" tab="organise">
        {mailText('Away reply…', 'An automatic reply your mail server sends while you are away', onAway, { disabled: none })}
      </ToolbarControls>
    </>
  );
}

/** Mail's own tabs in the top bar (View is the shell's): Home and Organise; Draft comes while writing. */
const MAIL_TABS = [{ id: 'home', label: 'Home', key: 'H' }, { id: 'organise', label: 'Organize', key: 'O' }] as const;
const mailText = (label: string, title: string, onClick: () => void, extra: { pressed?: boolean; disabled?: boolean; danger?: boolean } = {}) => (
  <button type="button" className="strip-btn bar-text-btn" title={title} disabled={extra.disabled} data-danger={extra.danger || undefined}
    {...(extra.pressed === undefined ? {} : { 'aria-pressed': extra.pressed })} onClick={onClick}>{label}</button>
);
const draftIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 15.5 1-3.5 7.8-7.8a1.6 1.6 0 0 1 2.3 2.3l-7.8 7.8zM12 5.5 14.5 8" /></svg>;
/** The Draft tab, while a message is being written. */
function DraftTab() {
  useContextualTab({ id: 'draft', label: 'Draft', icon: draftIcon, key: 'J', when: true });
  return null;
}

function MessageTools({ mail, content, onLater }: { mail: MailState; content: MailContent; onLater: (id: string) => void }) {
  const row = mail.messages.find((m) => m.id === content.id);
  const flagged = row?.flagged ?? false;
  const archived = row?.archived ?? (mail.view.kind === 'box' && mail.view.box === 'archive');
  const trashed = row?.trashed ?? (mail.view.kind === 'box' && mail.view.box === 'trash');
  const follow = useFollowUps(row?.box === 'sent');
  const waiting = follow.of(content.id);
  // Icons for the familiar actions, from the shared set; the tooltip names each and its key ("Done (E)").
  return (
    <div className="mail-tools" role="toolbar" aria-label="Message">
      <ToolGroup label="Reply">
        <IconButton label="Reply" keys="R" icon={TOOL_ICONS.reply} onClick={() => void mail.reply(content)} />
        <IconButton label="Reply all" keys="Shift+R" icon={TOOL_ICONS.replyAll} onClick={() => void mail.reply(content, true)} />
        <IconButton label="Forward" keys="F" icon={TOOL_ICONS.forward} onClick={() => mail.forward(content)} />
      </ToolGroup>
      <ToolGroup label="Listen">
        <ListenButton id={`mail:${content.id}`} className="ui-icon-button" text={() => `${content.subject || ''}.\n\n${content.text}`} />
      </ToolGroup>
      <ToolGroup label="Triage">
        {trashed
          ? <IconButton label="Move to Inbox" icon={TOOL_ICONS.done} onClick={() => void outOfList(content.id, () => mail.trash(content.id, false))} />
          : archived ? <IconButton label="Move to Inbox" icon={TOOL_ICONS.done} onClick={() => void mail.archive(content.id, false)} /> : <IconButton label="Done" keys="E" icon={TOOL_ICONS.done} onClick={() => void outOfList(content.id, () => mail.archive(content.id))} />}
        {!trashed && <IconButton label="Delete" keys="#" icon={TOOL_ICONS.trash} onClick={() => void outOfList(content.id, () => mail.trash(content.id))} />}
        {!archived && !trashed && row?.box !== 'sent' && <IconButton label="Later" keys="H" icon={TOOL_ICONS.later} onClick={() => onLater(content.id)} />}
        <IconButton label={flagged ? 'Unflag' : 'Flag'} pressed={flagged} icon={TOOL_ICONS.flag} onClick={() => void mail.flag(content.id, 'flagged', !flagged)} />
        {row?.box === 'sent' && follow.available && (
          <Menu label="Remind if no reply" entries={[
            ...REMIND_AFTER.map((r) => ({ label: r.label, checked: waiting?.remindMs === remindAt(r.days), run: () => void follow.set(content.id, remindAt(r.days)) })),
            ...(waiting ? [{ label: 'Stop waiting for a reply', separated: true, run: () => void follow.set(content.id, null) }] : []),
          ]} trigger={<IconButton label="Remind if no reply" pressed={Boolean(waiting)} icon={TOOL_ICONS.later} title={waiting ? `Reminding you ${remindDay(waiting.remindMs).toLowerCase()} if no one replies` : 'Remind if no reply'} />} />
        )}
        {/* The rest, used less often, go at the top of the toolbar's one ⋯ (the shell's), which opens on them. */}
        <AppMenu label="Message" entries={[
          { label: 'Show beside', run: () => showPiece('mail.thread', content.id, 'you', content.subject || '(no subject)') },
          { label: 'Print…', keys: 'Ctrl+P', run: () => printMessage(content) },
          { label: 'Mark as unread', icon: <Glyph name="unread" />, keys: 'U', run: () => { void mail.flag(content.id, 'seen', false); mail.setOpen(null); } },
          ...moveItems(mail, content.id, content.category, () => void mail.read(content.id)),
          // Shell: Assign to Mobius (assign.ts).
          ...(row?.box !== 'sent' ? assignEntries(() => mailAssignment(content), () => rowFor(content.id)) : []),
        ]} />
      </ToolGroup>
    </div>
  );
}

/** What Mail knows around the sender, as it is now. */
function useSenderMail(email: string, id: string): SenderMail {
  const [found, setFound] = useState<{ of: string; mail: SenderMail } | null>(null);
  useEffect(() => {
    let live = true;
    void findSenderMail(email, id).then((mail) => { if (live) setFound({ of: `${email} ${id}`, mail }); });
    return () => { live = false; };
  }, [email, id]);
  return found?.of === `${email} ${id}` ? found.mail : senderMailNow(email, id);
}

/**
 * Who a message is from. A press opens their card in Contacts when they have one (held, it shows it: Peek.tsx), and
 * otherwise shows who they are here, with Add to contacts.
 */
function From({ content, onOpen }: { content: MailContent; onOpen?: ((t: HubTarget) => void) | undefined }) {
  const { from } = content;
  const mine = content.id.split('/')[1] === 'sent';
  const [known] = useKnownPerson(mine ? null : from);
  const [open, setOpen] = useState(false);
  const name = <b>{shownName(from)}</b>;
  const card = known.state === 'known' ? known.contact : null;
  const openCard = onOpen && ((c: Contact) => onOpen({ app: 'contacts', person: keyOf(c) }));
  // Once added, the card stays under the name until it is closed.
  if (open || known.state === 'unknown' || known.state === 'namesake') {
    return (
      <Popover label={shownName(from)} open={open} onOpenChange={setOpen} className="mail-from-card" trigger={<button type="button" className="mail-from-name" title={from.email}>{name}</button>}>
        <ContactPanel person={from} phone={newNumber(content.text, { name: from.name, phones: [] })} {...(openCard ? { onOpenCard: openCard } : {})} />
      </Popover>
    );
  }
  if (!card || !openCard) return <b title={from.email}>{shownName(from)}</b>;
  return <button type="button" className="mail-from-name" title={`${from.email}: open their card`} data-person={card.name} onClick={() => openCard(card)}>{name}</button>;
}

/** What Mail knows around the sender, as small pills under their name: earlier mail, your last note, the next meeting. */
function Facts({ mail, content }: { mail: MailState; content: MailContent }) {
  const { earlier, wrote } = useSenderMail(content.from.email, content.id);
  const meeting = useMeetingsWith(content.from.email)[0];
  if (!earlier && !wrote && !meeting) return null;
  return (
    <ul className="mail-facts" aria-label="About the sender">
      {earlier > 0 && <li><button type="button" className="mail-fact" title={`Find mail from ${content.from.email}`} onClick={() => mail.setQuery(content.from.email)}>{earlier} earlier message{earlier === 1 ? '' : 's'}</button></li>}
      {wrote !== null && <li><span className="mail-fact">You wrote {when(wrote)}</span></li>}
      {meeting && <li><span className="mail-fact">Meeting {formatWith(localDate(meeting.start).getTime(), { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span></li>}
    </ul>
  );
}

/**
 * The reply box under the message, as Gmail and Superhuman open a reply: one quiet box to start writing in, with
 * Draft with Mobius inside it. R opens it, as does a click; the reply is written right here.
 */
function ReplyBox({ mail, content, onDraftReply }: { mail: MailState; content: MailContent; onDraftReply: ((m: MailContent) => void) | undefined }) {
  const name = shownName(content.from);
  return (
    <div className="mail-reply-box" data-closed>
      <button type="button" className="mail-reply-start" aria-keyshortcuts="R" onClick={() => void mail.reply(content)}>
        <span className="mail-reply-head"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7 4 3 8l4 4M3 8h6a4 4 0 0 1 4 4" /></svg><span className="mail-reply-name">Reply to {name}</span></span>
        <span className="mail-reply-hint">Write a reply…</span>
      </button>
      {onDraftReply && <button type="button" className="btn mail-draft-it" onClick={() => onDraftReply(content)}><MobiusMark size={14} />Draft with Mobius</button>}
    </div>
  );
}

/**
 * The conversation's earlier messages, above the one open, each one line (who, when, its first words) as Gmail folds
 * them; a click opens one in place, again folds it.
 */
function Earlier({ content }: { content: MailContent }) {
  const [list, setList] = useState<MailMessage[]>([]);
  const [shown, setShown] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState('');
  const noSide = useNoSide();
  useEffect(() => {
    const api = window.mobius.mail;
    setShown({});
    setSummary('');
    if (!api) { setList([]); return undefined; }
    let live = true;
    void api.list('all', 'all', '').then((all) => {
      if (!live || isNotesFailure(all)) return;
      const self = all.find((m) => m.id === content.id);
      const earlier = self ? earlierIn(all, self) : [];
      setList(earlier);
      // Three or more messages: one line on what it is about and where it stands (quick model, kept once made).
      if (earlier.length >= 2 && api.summary) {
        void api.summary([...earlier.map((m) => m.id), content.id]).then((got) => {
          if (live && !isNotesFailure(got) && got.summary) setSummary(got.summary);
        }).catch(() => undefined);
      }
    }).catch(() => undefined);
    return () => { live = false; };
  }, [content.id]);
  if (list.length === 0) return null;
  const toggle = async (m: MailMessage) => {
    if (shown[m.id] !== undefined) { setShown(({ [m.id]: _, ...rest }) => rest); return; }
    const got = await window.mobius.mail?.read(m.id);
    if (got && !isNotesFailure(got)) setShown((cur) => ({ ...cur, [m.id]: got.text }));
  };
  return (
    <>
    {summary && <p className="mail-summary" role="note" aria-label="Summary" title="Summed up by Mobius from this conversation"><MobiusMark size={14} /><span>{summary}</span></p>}
    <ol className="mail-earlier" aria-label={`${list.length} earlier message${list.length === 1 ? '' : 's'} in this conversation`}>
      {list.map((m) => (
        <li key={m.id}>
          <button type="button" className="mail-earlier-head" aria-expanded={shown[m.id] !== undefined} onClick={() => void toggle(m)}>
            {noSide && <Face name={shownName(m.from)} size={26} />}
            <b>{m.box === 'sent' ? 'You' : shownName(m.from)}</b>
            <span className="mail-earlier-preview">{shown[m.id] === undefined ? m.preview : ''}</span>
            <span className="mail-when">{when(m.dateMs)}</span>
          </button>
          {shown[m.id] !== undefined && <pre className="mail-text mail-earlier-text">{shown[m.id]}</pre>}
        </li>
      ))}
    </ol>
    </>
  );
}

/**
 * Unsubscribe, for mail from a list that says how (as Gmail shows it beside the sender). Asked once; with a one-click
 * address it is done at once, else the sender's page opens, or a message to them is ready to send.
 */
function Unsubscribe({ mail, content }: { mail: MailState; content: MailContent }) {
  const [asking, setAsking] = useState(false);
  const [state, setState] = useState<'idle' | 'working' | 'done'>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const sender = content.from.name || content.from.email;
  useEffect(() => { setState('idle'); setProblem(null); }, [content.id]);
  const go = async () => {
    setAsking(false);
    setState('working');
    const got = await window.mobius.mail?.unsubscribe?.(content.id);
    if (!got || isNotesFailure(got)) { setState('idle'); setProblem(got ? got.message : 'Not available.'); return; }
    if ('done' in got) { setState('done'); return; }
    setState('idle');
    if ('web' in got) { void window.mobius.browser.open(got.web); return; }
    mail.setOpen(null);
    mail.setEditing({ id: '', account: '', to: got.mail, cc: '', subject: got.subject, body: '', replyTo: null, by: 'you', why: '', updatedMs: 0 });
  };
  return (
    <>
      {state === 'done'
        ? <span className="mail-unsubscribed" role="status">Unsubscribed</span>
        : <button type="button" className="btn mail-unsubscribe" disabled={state === 'working'} title={content.unsubscribe?.oneClick ? `Stop mail from ${sender}` : `Stop mail from ${sender}: opens how they ask you to`} onClick={() => setAsking(true)}>{state === 'working' ? 'Unsubscribing…' : 'Unsubscribe'}</button>}
      {problem && <span className="mail-unsubscribe-problem" role="alert">{problem}</span>}
      <Confirm open={asking} title={`Unsubscribe from ${sender}?`} description={content.unsubscribe?.oneClick ? 'Mobius tells them now. Mail already here stays.' : content.unsubscribe?.web ? 'Their page opens to finish it. Mail already here stays.' : 'A message to them is ready for you to send. Mail already here stays.'} action="Unsubscribe" onConfirm={() => void go()} onCancel={() => setAsking(false)} />
    </>
  );
}

function Reader({ mail, content, replying, onDraftReply, onEvent, onOpen, taskAsked, eventAsked, onEventAsked }: { /** An event was asked for from a menu, until it is seen to. */ eventAsked: boolean; onEventAsked: () => void; /** Goes up each time a task about the message is asked for from its menu. */ taskAsked: number; /** Opens what Mobius made from the message. */ onOpen?: ((t: HubTarget) => void) | undefined; mail: MailState; content: MailContent; replying: MailDraft | null; onDraftReply?: (m: MailContent) => void; /** Opens an event in Calendar. */ onEvent?: ((e: CalendarEvent) => void) | undefined }) {
  // A time in the message that was picked: its day opens under it (MailTimes.tsx).
  const [picked, setPicked] = useState<PickedTime & { choose?: boolean } | null>(null);
  // A deadline in it, or the message itself, offered as a task.
  const [task, setTask] = useState<Omit<PickedDay, 'due'> & { due: string | null } | null>(null);
  useEffect(() => { setPicked(null); setTask(null); }, [content.id]);
  const lines = useLinesMenu(content);
  const askedBefore = useRef(taskAsked);
  const head = useRef<HTMLElement>(null);
  const atMore = () => (head.current?.querySelector('.mail-email-more') ?? head.current)?.getBoundingClientRect() ?? new DOMRect();
  useEffect(() => {
    if (taskAsked === askedBefore.current) return;
    askedBefore.current = taskAsked;
    setTask({ ...taskAbout(content.subject, content.text, new Date(content.dateMs)), where: atMore });
  }, [taskAsked, content]);
  useEffect(() => {
    if (!eventAsked) return;
    onEventAsked();
    setPicked({ ...firstTime(content, atMore), choose: true });
  }, [eventAsked, content]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ctrl+P prints the open message, whichever bar is above it.
  useEffect(() => onPrintKey(() => document.querySelector('.mail-reader'), () => printMessage(content)), [content]);
  const one = useOneBar(), noSide = useNoSide();
  const suggestions = mail.drafts.filter((d) => d.by === 'mobius' && d.replyTo === content.id);
  const kept = mail.drafts.filter((d) => d.by === 'you' && d.replyTo === content.id);
  const [showHtml, setShowHtml] = useState(true);
  // Pictures from the web: held back unless asked for this message, or always for its sender (or their place).
  const { value: preferences, set: setPreferences } = usePreferences();
  const always = picturesFrom(preferences.mailImagesFrom, content.from.email);
  const [asked, setAsked] = useState<string | null>(null);
  const pictures = always || asked === content.id;
  const held = Boolean(content.html) && showHtml && !pictures && hasWebPictures(content.html ?? '');
  const alwaysFor = (key: string) => void setPreferences({ mailImagesFrom: [...(preferences.mailImagesFrom ?? []).filter((k) => k !== key), key].slice(-500) });
  // The keyboard follows the message opened: E, R and H act on it straight away, whatever was clicked to open it.
  const reader = useRef<HTMLElement>(null);
  // Each read (a click on a row, even the one already open) gives the message the keyboard again.
  useEffect(() => { if (!replying) reader.current?.focus({ preventScroll: true }); }, [content]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <article ref={reader} tabIndex={-1} className="mail-reader" aria-label={content.subject || 'Message'} data-comment-id={content.id} data-comment-label={content.subject || 'Message'}>
      <h1 className="mail-subject">{content.subject || '(no subject)'}</h1>
      <Earlier content={content} />
      <header ref={head} className="mail-reader-head">
        <Face name={content.from.name || content.from.email} size={34} />
        <div className="mail-reader-who">
          <div><From content={content} onOpen={onOpen} /> <span className="mail-to">to {content.to.map(shownName).join(', ') || 'you'}{content.cc.length > 0 && <>, cc {content.cc.map(shownName).join(', ')}</>}</span></div>
          <div className="mail-when">{content.dateMs ? sendTime(content.dateMs) : ''}</div>
          <Facts mail={mail} content={content} />
        </div>
        {content.unsubscribe && window.mobius.mail?.unsubscribe && <Unsubscribe mail={mail} content={content} />}
        {content.html && <button type="button" className="btn mail-format" aria-pressed={!showHtml} onClick={() => setShowHtml((s) => !s)}>{showHtml ? 'Plain text' : 'Formatted'}</button>}
        {one && <EmailMore />}
      </header>
      {content.invite && <Invite mail={mail} content={content} invite={content.invite} />}
      {held && (
        <div className="mail-pictures" role="note">
          <span>Pictures are hidden, so {shownName(content.from)} can't tell you opened this.</span>
          <button type="button" className="btn" onClick={() => setAsked(content.id)}>Show pictures</button>
          <Menu label="Always show pictures" trigger={<button type="button" className="btn" aria-label="Always show pictures">Always…</button>} entries={[
            { label: `Always from ${content.from.email.toLowerCase()}`, run: () => alwaysFor(content.from.email.toLowerCase()) },
            ...(placeOf(content.from.email) ? [{ label: `Always from everyone at ${placeOf(content.from.email).slice(1)}`, run: () => alwaysFor(placeOf(content.from.email)) }] : []),
          ]} />
        </div>
      )}
      {always && content.html && showHtml && hasWebPictures(content.html) && (() => {
        // Pictures shown because of an Always: said once, quietly, with the way to stop it.
        const e = content.from.email.toLowerCase();
        const key = (preferences.mailImagesFrom ?? []).includes(e) ? e : placeOf(e);
        return (
          <div className="mail-pictures mail-pictures-shown" role="note">
            <span>Pictures always show from {key.startsWith('@') ? `everyone at ${key.slice(1)}` : key}.</span>
            <button type="button" className="btn" onClick={() => void setPreferences({ mailImagesFrom: (preferences.mailImagesFrom ?? []).filter((k) => k !== key) })}>Stop</button>
          </div>
        );
      })()}
      {content.html && showHtml ? <HtmlBody html={content.html} pictures={pictures} onPage={(d, frame) => { lines.inFrame(d, frame); if (window.mobius.calendar) underlineTimes(d, frame, content.dateMs, setPicked, setTask); }} />
        : <div onContextMenu={lines.onContextMenu}>{window.mobius.calendar ? <TimedText text={content.text} sent={content.dateMs} onPick={setPicked} onDay={setTask} /> : <pre className="mail-text">{content.text}</pre>}</div>}
      {lines.menu}
      {picked && <TimeGlance key={`${picked.time.start}${picked.choose ?? ''}`} choose={picked.choose ?? false} picked={picked} source={timeInMail(content, picked)} onClose={() => setPicked(null)} onEvent={onEvent} />}
      {task && <TaskOffer key={`${task.words} ${task.due}`} words={task.words} due={task.due} from={{ kind: 'mail', id: content.id, title: content.subject || '(no subject)' }} where={task.where} onClose={() => setTask(null)} onShow={onOpen} />}
      <MailFiles content={content} />
      <SignatureNews key={`sign ${content.id}`} content={content} />
      {onOpen && <TakenCare key={content.id} content={content} onOpen={onOpen} />}
      {/* What Mobius wrote, and what the person kept, come after the message, where a reply goes; with no side bar at the
          foot of the page, over the message, whatever its length. */}
      <div className={noSide && one ? 'mail-foot' : 'mail-replies'}>
        {/* While a reply is being written here, its saved copy is that reply: it is not shown again above it. */}
        {!(noSide && one && replying) && suggestions.map((d) => (noSide && one ? <KeptReply key={d.id} mail={mail} draft={d} /> : <Suggested key={d.id} mail={mail} draft={d} />))}
        {!replying && kept.map((d) => <KeptReply key={d.id} mail={mail} draft={d} />)}
        {replying ? <DraftEditor key={replying.id || (replying.replyAll ? 'reply-all' : 'reply')} mail={mail} draft={replying} inline />
          : suggestions.length === 0 && kept.length === 0 && <ReplyBox mail={mail} content={content} onDraftReply={onDraftReply} />}
      </div>
    </article>
  );
}

/** The Waiting tab: sent mail that waits on an answer, those past their day first. Opens the sent message. */
function WaitingList({ mail, waiting, onStop }: { mail: MailState; waiting: readonly MailFollowUp[]; onStop: (f: MailFollowUp, x: number, y: number) => void }) {
  const shown = [...waiting].sort((a, b) => Number(b.status === 'due') - Number(a.status === 'due') || a.remindMs - b.remindMs);
  return (
    <div role="listbox" aria-label="Waiting on a reply" className="mail-list">
      {shown.map((f) => (
        <button key={f.messageId} type="button" role="option" aria-selected={Boolean(f.sentId) && mail.open?.id === f.sentId} className="mail-row" data-due={f.status === 'due' || undefined}
          onClick={() => { if (f.sentId) void mail.read(f.sentId); }}
          onContextMenu={(e) => { e.preventDefault(); onStop(f, e.clientX, e.clientY); }}>
          <span className="mail-row-who">To {waitingOn(f.to)}</span>
          <span className="mail-row-what"><span className="mail-row-subject">{f.subject || '(no subject)'}</span><span className="mail-row-preview">{f.status === 'due' ? 'No reply yet' : `Reminding you ${remindDay(f.remindMs).toLowerCase()} if no reply`}</span></span>
          <span className="mail-row-end"><span className="mail-when">{when(f.sentMs)}</span></span>
        </button>
      ))}
    </div>
  );
}

/**
 * One conversation in the list: its latest message, how many there are, unread or flagged if any is. On hover, Done
 * and Later sit at its end, as in Superhuman; the keyboard has E and H, and the row's menu has both.
 */
function Row({ t, on, ready, grouped = false, onOpen, onMenu, onDone, onLater, chosen = false, onChoose, onDelete, many = false }: { /** Some are chosen: E and # act on all of them, not on this row. */ many?: boolean; t: Thread; on: boolean; /** The reply written to it and not sent. */ ready?: MailDraft | undefined; /** In the one list: what needs an answer stands together, so no row says it. */ grouped?: boolean; onOpen: () => void; onMenu: (x: number, y: number) => void; onDone?: (() => void) | undefined; onLater?: (() => void) | undefined; /** Chosen for an action on many (Ctrl+click, Shift+click or X). */ chosen?: boolean; onChoose?: (range: boolean) => void; onDelete?: (() => void) | undefined }) {
  const noSide = useNoSide();
  const m = t.latest;
  const n = t.messages.length;
  const face = m.box === 'sent' ? m.to[0] : m.from;
  const who = m.box === 'sent' ? `To ${m.to.map(shownName).join(', ')}` : shownName(m.from);
  const act = (run: () => void) => (e: ReactMouseEvent) => { e.stopPropagation(); e.preventDefault(); run(); };
  return (
    <button ref={comingBack(m.id)} type="button" role="option" aria-selected={on} className="mail-row" aria-keyshortcuts={onDone || onLater ? [onDone && 'E', onLater && 'H'].filter(Boolean).join(' ') : undefined} data-unread={t.unread || undefined} data-flagged={t.flagged || undefined} data-id={m.id} data-count={n > 1 ? n : undefined} data-chosen={chosen || undefined} aria-checked={onChoose ? chosen : undefined}
      onClick={(e) => { if (onChoose && (e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); onChoose(e.shiftKey); } else onOpen(); }}
      onContextMenu={(e) => { e.preventDefault(); onMenu(e.clientX, e.clientY); }}
      onKeyDown={(e) => {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); onMenu(r.left + 16, r.bottom); return; }
        // # or Delete deletes the row the keyboard is on.
        if (many && e.key.toLowerCase() !== 'x') return;
        if ((e.key === '#' || e.key === 'Delete') && onDelete && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); onDelete(); return; }
        // E and H act on the row the keyboard is on, as its Done and Later buttons do, whichever message is open.
        if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
        const key = e.key.toLowerCase();
        if (key === 'e' && onDone) { e.preventDefault(); onDone(); }
        else if (key === 'h' && onLater) { e.preventDefault(); onLater(); }
        else if (key === 'x' && onChoose) { e.preventDefault(); onChoose(false); }
      }}>
      <Face name={face?.name || face?.email || '?'} size={noSide ? 40 : 34} className="mail-row-face" />
      {onChoose && <span className="mail-row-check" aria-hidden="true">{chosen && <svg viewBox="0 0 16 16"><path d="m3.5 8.5 3 3 6-7" /></svg>}</span>}
      <span className="mail-row-who">{who}{n > 1 && <span className="mail-row-count"><span aria-hidden="true">{n}</span><span className="sr-only">, {n} messages, </span></span>}</span>
      <span className="mail-row-what"><span className="mail-row-subject">{m.subject || '(no subject)'}</span>{m.needsReply && !grouped && <span className="mail-needs-reply"> · Reply</span>}{ready ? <span className="mail-row-preview mail-row-ready">{ready.by === 'mobius' ? <><MobiusMark size={13} />Reply ready</> : 'Your reply, not sent'}</span> : <span className="mail-row-preview">{previewFor(m.subject, m.preview)}</span>}</span>
      <span className="mail-row-end">
        {t.flagged && <span className="mail-row-flag" role="img" aria-label="Flagged"><Glyph name="flag" filled /></span>}
        <span className="mail-when">{(m.laterMs ?? 0) > Date.now() ? `Back ${backAt(m.laterMs!)}` : when(m.dateMs)}</span>
        {(onDone || onLater) && (
          <span className="mail-row-acts" aria-hidden="true">
            {onDone && <span className="mail-row-act" title="Done (E)" data-act="done" onClick={act(onDone)}><svg viewBox="0 0 16 16"><path d="m3.5 8.5 3 3 6-7" /></svg></span>}
            {onLater && <span className="mail-row-act" title="Later (H)" data-act="later" onClick={act(onLater)}><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3l2 1.5" /></svg></span>}
          </span>
        )}
      </span>
    </button>
  );
}

/** The moment before a message is read: its name and who wrote it, as the list has them, so the pane is not empty. */
function Coming({ m }: { m: MailMessage | undefined }) {
  return m ? (
    <div className="mail-reader" aria-hidden="true">
      <div className="mail-subject">{m.subject || '(no subject)'}</div>
      <div className="mail-reader-head"><Face name={m.from.name || m.from.email} size={34} /><div className="mail-reader-who"><div>{shownName(m.from)}</div><div className="mail-when">{m.dateMs ? sendTime(m.dateMs) : ''}</div></div></div>
    </div>
  ) : null;
}

/** A message row's right-click menu: what the toolbar does, without opening it first. */
/** A message's row in the list, or the open one's: where the keyboard goes back to after a menu that moves nothing. */
const rowFor = (id: string) => document.querySelector<HTMLElement>(`.mail-row[data-id="${CSS.escape(id)}"]`) ?? document.querySelector<HTMLElement>('.mail-row[aria-selected="true"]');

function rowItems(mail: MailState, m: MailMessage, onLater: (id: string) => void, onEvent: (id: string) => void, onRule?: (start: Partial<RuleDraft>) => void) {
  const reopen = () => { if (mail.open?.id === m.id) void mail.read(m.id); };
  return [
    { label: 'Open', run: () => void mail.read(m.id) },
    // Pieces (docs/design/pieces.md): the conversation beside whatever app is open.
    { label: 'Show beside', run: () => showPiece('mail.thread', m.id, 'you', m.subject || '(no subject)') },
    { label: m.seen ? 'Mark as unread' : 'Mark as read', keys: 'U', separated: true, run: () => void mail.flag(m.id, 'seen', !m.seen) },
    { label: m.flagged ? 'Unflag' : 'Flag', run: () => void mail.flag(m.id, 'flagged', !m.flagged) },
    m.trashed ? { label: 'Move to Inbox', run: () => void outOfList(m.id, () => mail.trash(m.id, false)) } : m.archived ? { label: 'Move to Inbox', run: () => void mail.archive(m.id, false) } : { label: 'Done', keys: 'E', run: () => void outOfList(m.id, () => mail.archive(m.id)) },
    ...(m.trashed ? [] : [{ label: 'Delete', keys: '#', run: () => void outOfList(m.id, () => mail.trash(m.id)) }]),
    ...(m.box === 'inbox' && !m.archived && !m.trashed ? [(m.laterMs ?? 0) > Date.now() ? { label: 'Back to Inbox now', run: () => void mail.later(m.id, null) } : { label: 'Later…', keys: 'H', run: () => onLater(m.id) }] : []),
    ...(m.box === 'inbox' ? moveItems(mail, m.id, m.category, reopen) : []),
    ...(window.mobius.calendar ? [{ label: 'Make an event…', separated: true, run: () => onEvent(m.id) }] : []),
    ...(m.box === 'inbox' && onRule && m.from.email ? [{ label: 'Make a rule from this…', separated: !window.mobius.calendar, run: () => onRule({ from: m.from.email }) }] : []),
    // Shell: Assign to Mobius (assign.ts) prepares what it needs in the background, sending nothing.
    ...(m.box === 'inbox' ? assignEntries(() => mailAssignment(m), () => rowFor(m.id)) : []),
  ];
}

/** While the first list is on its way: grey bars the shape of the rows that are coming, not a spinner. */
function ListLoading() {
  return (
    <div className="mail-loading" role="status" aria-label="Loading mail">
      {[62, 48, 70, 55, 66].map((w, i) => <span key={i} className="mail-loading-row" aria-hidden="true"><span className="mail-bar" style={{ width: '24%' }} /><span className="mail-bar" style={{ width: `${w - 24}%` }} /><span className="mail-bar mail-bar-when" /></span>)}
    </div>
  );
}

/** A draft's address as a name, when a message from that address says who it is. */
export function nameFor(address: string, messages: readonly MailMessage[]): string {
  const first = address.split(',')[0]!.trim();
  const email = (/<([^>]+)>/.exec(first)?.[1] ?? first).toLowerCase();
  const known = messages.find((m) => m.from.email.toLowerCase() === email && m.from.name)?.from.name;
  return known ?? (/^"?([^"<]+?)"?\s*</.exec(first)?.[1] ?? first);
}

/** What a view says when it is empty, and, quieter, under a short list: one plain line and New message. */
export function listEndLine(v: MailState['view'], count: number, query: string): string {
  if (query) return count === 0 ? 'Nothing matches.' : 'That’s everything that matches.';
  if (v.kind === 'drafts') return v.only ? (count === 0 ? 'No suggested replies to review.' : 'That’s every suggested reply.') : (count === 0 ? 'No drafts.' : 'That’s every draft.');
  if (v.kind === 'waiting') return count === 0 ? 'Nothing waiting on a reply. Pick Remind if no reply when you send.' : 'That’s everything waiting on a reply.';
  if (v.box === 'inbox' && v.category === 'primary') return count > 0 ? 'That’s everything that matters.' : 'Nothing important left. You’re done.';
  if (v.box === 'inbox' && v.category === 'other') return count > 0 ? 'That’s everything else.' : 'Nothing else in your inbox.';
  if (count > 0 && oneList.on && v.box === 'inbox' && v !== IMPORTANT) return `That’s everything in ${mailPlace(v)}.`;
  if (count > 0) return v.box === 'inbox' ? 'That’s everything in your inbox.' : `That’s everything in ${BOX_NAMES[v.box]}.`;
  if (v.box === 'flagged') return 'No flagged mail. Flag a message to keep it here.';
  if (v.box === 'later') return 'Nothing put off. Press H on a message to bring it back later.';
  if (v.box === 'archive') return 'Nothing done yet. Press E on a message when you’re done with it.';
  if (v.box === 'sent') return 'Nothing sent yet.';
  if (v.box === 'trash') return 'Trash is empty. Press # on a message to delete it.';
  return 'Your inbox is empty.';
}

/** An empty view's line as the shared empty state's words: its first sentence is the title, the rest the line under it. */
export function listEndWords(line: string): { title: string; line?: string } {
  const cut = line.indexOf('. ');
  if (cut < 0) return { title: line.replace(/\.$/, '') };
  return { title: line.slice(0, cut), line: line.slice(cut + 2) };
}

function ListEnd({ mail, count }: { mail: MailState; count: number }) {
  const said = listEndLine(mail.view, count, mail.query);
  // Under a short list, one quiet line. With nothing to list, the same empty state as every other app.
  if (count > 0) return <EmptyState className="mail-list-end" quiet>{said}</EmptyState>;
  const canWrite = mail.accounts.length > 0 && !mail.query;
  return (
    <div className="mail-list-end">
      <AppEmptyState app="mail" {...listEndWords(said)} {...(canWrite ? { action: { label: 'New message', run: mail.compose, keys: newKeys() } } : {})} />
    </div>
  );
}

/**
 * Later (H): when it comes back. The quick choices, each with its time, and a field that takes a time in words
 * ("monday 9am", "in 2 hours"), as Superhuman's Remind Me does.
 */
function LaterPicker({ onPick, onClose }: { onPick: (at: number) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const choices = useMemo(() => laterChoices(), []);
  const typed = text.trim() ? parseLater(text) : null;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector('button')?.focus(); }, []);
  return (
    <div className="mail-later-picker" role="dialog" aria-label="Later" ref={box}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onClose(); }}>
      <p className="mail-later-title">Bring it back</p>
      {choices.map((c) => (
        <button key={c.id} type="button" className="mail-later-choice" onClick={() => onPick(c.at)}>
          <span>{c.label}</span><span className="mail-when">{c.id === 'today' ? formatWith(c.at, { hour: 'numeric', minute: '2-digit' }) : formatWith(c.at, c.at - Date.now() > 6 * 86_400_000 ? { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span>
        </button>
      ))}
      <form className="mail-later-words" onSubmit={(e) => { e.preventDefault(); if (typed) onPick(typed); }}>
        <input aria-label="When, in words" placeholder="Monday 9am, in 2 hours…" value={text} onChange={(e) => setText(e.target.value)} />
        <span className="mail-when" role="status">{text.trim() ? (typed ? sendTime(typed) : 'Not a time I know') : ''}</span>
      </form>
    </div>
  );
}

/** A split to make (null), or to change (its name). */
type SplitAsked = string | null | undefined;

/** The list's header: the inbox's split tabs with their counts, or the name of what the list shows. */
function ListHead({ mail, waiting, setEditing }: { mail: MailState; waiting: number; setEditing: (split: SplitAsked) => void }) {
  const split = splitOf(mail.view);
  const [menu, setMenu] = useState<{ name: string; x: number; y: number } | null>(null);
  const only = mail.only && mail.accounts.find((a) => a.id === mail.only);
  if (mail.grouped) {
    // The one list needs no name: it is in the bar. The bar leads back to it from what it folded away.
    return <>
      {!mail.whole && <div className="mail-list-head">
        <h2 className="mail-list-name">{mail.view === IMPORTANT ? 'Found' : split === 'waiting' ? 'Waiting for a reply' : mailPlace(mail.view)}</h2>
      </div>}
      {only && <p className="mail-list-only"><span>Only {only.email}</span><button type="button" className="mail-list-all" onClick={() => mail.setOnly(null)}>Show all</button></p>}
    </>;
  }
  if (!split) return <div className="mail-list-head"><h2 className="mail-list-name">{mailPlace(mail.view)}</h2></div>;
  const sc = mail.splitCounts;
  const count = (id: Split) => (id === 'important' ? Math.max(0, mail.counts.primary - sc.primary) : id === 'other' ? Math.max(0, mail.counts.transactions + mail.counts.updates - sc.other) : id === 'waiting' ? waiting : sc.each[id.slice(4)] ?? 0);
  return (
    <div className="mail-list-head" role="tablist" aria-label="Inbox" aria-keyshortcuts="Tab Shift+Tab">
      {splitsFor(mail.splits).map((x) => (
        <button key={x.id} type="button" role="tab" className="mail-split" aria-selected={split === x.id} title={`${x.label} (Tab, Shift+Tab)`} onClick={() => mail.setView(x.view)}
          onContextMenu={x.id.startsWith('own:') ? (e) => { e.preventDefault(); setMenu({ name: x.label, x: e.clientX, y: e.clientY }); } : undefined}>
          {x.label}{count(x.id) > 0 && <span className="mail-split-count">{count(x.id)}</span>}
        </button>
      ))}
      {mail.splits.length < 8 && <button type="button" className="icon-btn mail-split-new" aria-label="New split" title="New split: a tab of its own for mail a search finds" onClick={() => setEditing(null)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg></button>}
      {menu && <PointMenu x={menu.x} y={menu.y} label={`${menu.name} menu`} onClose={() => setMenu(null)} entries={[
        { label: 'Change split…', run: () => setEditing(menu.name) },
        { label: 'Remove split', separated: true, run: () => void mail.setSplit(menu.name, null) },
      ]} />}
    </div>
  );
}

/** The one list's last rows: a split of your own, a label, and what waits for a reply, each as one row that opens it. */
function TheRest({ mail, waiting, setEditing }: { mail: MailState; waiting: readonly MailFollowUp[]; setEditing: (split: SplitAsked) => void }) {
  const [menu, setMenu] = useState<{ name: string; x: number; y: number } | null>(null);
  if (mail.folded.length === 0 && waiting.length === 0) return null;
  const go = (to: MailView) => { mail.setOpen(null); mail.setView(to); };
  const nameOf = (f: Folded) => f.split ?? CATEGORIES.find((c) => c.id === f.label)!.label;
  const row = (key: string, name: string, faces: readonly string[], end: ReactNode, to: MailView, split?: string) => (
    <li key={key}><button type="button" className="mail-fold" onClick={() => go(to)} onContextMenu={split === undefined ? undefined : (e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ name: split, x: e.clientX || r.left + 16, y: e.clientY || r.bottom }); }}>
      <span className="mail-fold-faces" aria-hidden="true">{faces.map((f, i) => <Face key={i} name={f} size={28} />)}</span>
      <span className="mail-fold-name">{name}</span>{end}
    </button></li>
  );
  return (
    <nav className="mail-rest" aria-label="The rest">
      <h3 className="mail-group-name">The rest</h3>
      <ul>
        {waiting.length > 0 && row('waiting', 'Waiting for a reply', [...new Set(waiting.map((f) => waitingOn(f.to.slice(0, 1))))].slice(0, 3), <span className="mail-fold-count">{waiting.length}</span>, { kind: 'waiting' })}
        {mail.folded.map((f) => row(`${f.split ?? ''}|${f.label ?? ''}`, nameOf(f), f.faces.map(shownName), f.unread > 0 && <span className="mail-fold-count">{f.unread}<span className="sr-only"> unread</span></span>,
          { kind: 'box', box: 'inbox', category: f.label ?? 'all', ...(f.split === undefined ? {} : { split: f.split }) }, f.split))}
      </ul>
      {menu && <PointMenu x={menu.x} y={menu.y} label={`${menu.name} menu`} onClose={() => setMenu(null)} entries={[
        { label: 'Change split…', run: () => setEditing(menu.name) },
        { label: 'Remove split', separated: true, run: () => void mail.setSplit(menu.name, null) },
      ]} />}
    </nav>
  );
}

/** Makes or changes an own split: a name and the search that fills it, with the search's words told under it. */
function SplitDialog({ was, splits, onClose, onSave }: { was: string | null; splits: readonly MailSplit[]; onClose: () => void; onSave: (s: MailSplit) => void }) {
  const old = was === null ? undefined : splits.find((s) => s.name === was);
  const [name, setName] = useState(old?.name ?? '');
  const [query, setQuery] = useState(old?.query ?? '');
  const n = name.trim();
  const taken = ['important', 'waiting', 'other'].includes(n.toLowerCase()) || splits.some((s) => s.name.toLowerCase() === n.toLowerCase() && s.name !== was);
  const ok = n.length > 0 && [...n].length <= 30 && query.trim().length > 0 && [...query].length <= 200 && !taken;
  const save = () => { if (ok) onSave({ name: n, query: query.trim() }); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={was === null ? 'New split' : `Change ${was}`}
      description="A tab of its own for the mail a search finds, taken out of Important and Other."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={save}>{was === null ? 'Make split' : 'Save'}</Button></>}>
      <form className="mail-split-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <TextField label="Name" value={name} maxLength={30} placeholder="GitHub" onChange={setName} error={taken ? 'There is a tab by that name.' : undefined} />
        <TextField label="Mail it holds" value={query} maxLength={200} placeholder="from:github.com" onChange={setQuery} />
        <p className="mail-split-words">Search words: from:, to:, subject:, has:attachment, is:unread, or any words in the mail.</p>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/** The Mail app: the list with its split tabs, and the message (with its reply box) or a draft beside it. */
export function MailPage({ mail, onDraftReply, today, onEvent, onOpen }: { onOpen?: (t: HubTarget) => void; mail: MailState; onDraftReply?: (m: MailContent) => void; /** What is still on today, for the page with no message open. */ today?: readonly CalendarEvent[]; onEvent?: (e: CalendarEvent) => void }) {
  const one = useOneBar(), desk = useNoSide() && one;
  const listFolded = useListFolded('mail', desk && !mail.query.trim() && Boolean(mail.open || mail.editing));
  const { group } = mail;
  const { panels } = useOneBarShell();
  const openSearch = useRef(() => {});
  openSearch.current = () => panels?.toggle('list');
  useEffect(() => { group(desk); }, [group, desk]);
  const [splitAsked, setSplitAsked] = useState<SplitAsked>(undefined);
  const v = mail.view;
  // The bar's button at the top left goes back inside Mail first: from an email that has taken the list's place in a
  // narrow window (700px, as in mail.css), from a search, and from what the one list folded away.
  const page = useRef<HTMLElement | null>(null);
  const [narrow, setNarrow] = useState(false);
  const ready = mail.available && mail.accounts.length + mail.drafts.length > 0;
  useEffect(() => {
    if (!desk || !page.current) return undefined;
    const look = new ResizeObserver(([e]) => setNarrow((e?.contentRect.width ?? 999) <= 700));
    look.observe(page.current);
    return () => look.disconnect();
  }, [desk, ready]);
  const folded = v.kind === 'waiting' || (v.kind === 'box' && v.box === 'inbox' && v !== IMPORTANT);
  useStepBack('mail', !desk ? null
    : narrow && (mail.open || mail.editing) ? { label: mailPlace(v), run: () => { if (mail.editing) mail.setEditing(null); else mail.setOpen(null); } }
    : mail.query.trim() ? { label: mailPlace(v), run: () => { mail.setOpen(null); mail.setQuery(''); } }
    : folded ? { label: 'Inbox', run: () => { mail.setOpen(null); mail.setView(IMPORTANT); } } : null);
  const [adding, setAdding] = useState(false);
  /** The message an event was asked for from a menu: its form opens as soon as the message is there. */
  const [eventFor, setEventFor] = useState<string | null>(null);
  const [rowMenu, setRowMenu] = useState<{ m: MailMessage; x: number; y: number } | null>(null);
  // Rules (MailRules.tsx): open with a new rule to begin, or none.
  const [rules, setRules] = useState<{ start?: Partial<RuleDraft> } | null>(null);
  const [awaySet, setAwaySet] = useState(false);
  const [waitMenu, setWaitMenu] = useState<{ f: MailFollowUp; x: number; y: number } | null>(null);
  const [laterFor, setLaterFor] = useState<string | null>(null);
  // Counts the times a task about the open email was asked for from its menu; the reader shows the offer.
  const [taskAsked, setTaskAsked] = useState(0);
  // Conversations chosen for one action on all of them, by their key; the last one chosen anchors Shift.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string | null>(null);
  useEffect(() => { setChosen(new Set()); anchor.current = null; }, [v.kind, v.kind === 'box' ? v.box : '', v.kind === 'box' ? v.category : '', v.kind === 'box' ? v.split : '', mail.query]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (key: string, range: boolean) => {
    const keys = mail.rows.map((t) => t.key);
    setChosen((cur) => {
      const next = new Set(cur);
      if (range && anchor.current && keys.includes(anchor.current)) {
        const [a, b] = [keys.indexOf(anchor.current), keys.indexOf(key)].sort((x, y) => x - y);
        for (const k of keys.slice(a!, b! + 1)) next.add(k);
      } else if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    anchor.current = key;
  };
  const chosenIds = mail.rows.filter((t) => chosen.has(t.key)).map((t) => t.latest.id);
  const onMany = (action: Parameters<MailState['many']>[0]) => { const ids = chosenIds; setChosen(new Set()); void mail.many(action, ids); };
  // Esc chooses none, while some are chosen and nothing else wants Esc.
  const anyChosen = chosen.size > 0;
  useEffect(() => {
    if (!anyChosen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as HTMLElement | null)?.closest('input, textarea, [role="dialog"], [role="menu"]')) { e.preventDefault(); setChosen(new Set()); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [anyChosen]);
  const follow = useFollowUps();
  const waiting = follow.list.filter((f) => f.status !== 'replied');
  const drafts = v.kind === 'drafts' && v.only ? mail.drafts.filter((d) => d.by === v.only) : mail.drafts;
  // A reply to the open message is written in its box under it; any other draft takes the pane.
  const replying = mail.editing && mail.open && mail.editing.replyTo === mail.open.id ? mail.editing : null;
  // A reply being written in its conversation's piece beside the work is written there only, not here as well.
  const pieces = usePieces();
  const inPiece = !replying && !!mail.editing?.replyTo && pieces.some((p) => p.kind === 'mail.thread' && p.item === mail.editing!.replyTo);
  // J and K (or the arrows) move through the list. E is Done, R replies (Shift+R to all), F forwards, U marks unread, H
  // asks when to bring the open message back. Tab and Shift+Tab move between Important, Waiting and Other. Not while
  // typing, and not with Ctrl or Alt.
  // As in Superhuman: C writes a new message, / searches, S flags, and G then a letter goes to a place (G I Inbox,
  // G S Flagged, G T Sent, G D Drafts, G E Done, G H Later, G W Waiting, G # Trash). With conversations chosen
  // (X), E, #, S and U act on all of them.
  const keys = useRef({ mail, setLaterFor, chosenIds, onMany });
  keys.current = { mail, setLaterFor, chosenIds, onMany };
  useEffect(() => {
    let goAt = 0;
    const onKey = (e: KeyboardEvent) => {
      const { mail: m, setLaterFor: later, chosenIds: picked, onMany: many } = keys.current;
      const t = e.target instanceof HTMLElement ? e.target : null;
      const typing = t?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role=menu]');
      // Ctrl+Z (or Z, as in Gmail) takes back the Done, Later or send the toast offers to undo.
      if (m.undo && !typing && !m.editing && !e.defaultPrevented && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undoing(m.undo.run, !m.undo.until); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing || m.editing) return;
      const go = goAt > Date.now() - 1500;
      goAt = 0;
      if (go) {
        const to = goPlace(e.key);
        if (to) { e.preventDefault(); m.setOpen(null); m.setView(to); }
        return;
      }
      if (e.key === 'g' && !e.shiftKey) { goAt = Date.now(); return; }
      if (e.key === 'c' && !e.shiftKey && m.accounts.length > 0) { e.preventDefault(); m.compose(); return; }
      if (e.key === '/') {
        const search = document.querySelector<HTMLInputElement>('input.side-search[aria-label="Search mail"]');
        if (search) { e.preventDefault(); search.focus(); search.select(); }
        // With no side bar it is in the list under the name, which gives it the keys as it opens.
        else if (m.grouped) { e.preventDefault(); openSearch.current(); }
        return;
      }
      if (picked.length > 0) {
        const action = e.key === '#' || e.key === 'Delete' ? 'delete' : ({ e: 'done', s: 'flag', u: 'unread' } as const)[e.key.toLowerCase() as 'e' | 's' | 'u'];
        if (action && !e.shiftKey) { e.preventDefault(); many(action); return; }
      }
      const onList = !t || t === document.body || t.matches('main.stage') || Boolean(t.closest('.mail-page'));
      // Tab moves between the split tabs, from the list or the open message (not from the page's other buttons). The one
      // list has none: Tab is its own there.
      const split = m.grouped ? null : splitOf(m.view);
      if (e.key === 'Tab' && split && (!t || t === document.body || t.matches('main.stage, .mail-reader, .mail-row, .mail-split'))) {
        e.preventDefault();
        const all = splitsFor(m.splits);
        const i = all.findIndex((x) => x.id === split);
        m.setView(all[(i + (e.shiftKey ? all.length - 1 : 1)) % all.length]!.view);
        return;
      }
      // The up and down arrows (or J and K, as in Gmail) open the message before or after the one open, as in Apple
      // Mail's list. Also from the stage itself, which has the keys once Mail is opened from Ctrl+K.
      // In the message being read the arrows scroll it, as in other mail apps; J and K still move on.
      const reading = Boolean(t?.closest('.mail-reader, article'));
      const down = (e.key === 'ArrowDown' && !reading) || (e.key === 'j' && !e.shiftKey);
      const up = (e.key === 'ArrowUp' && !reading) || (e.key === 'k' && !e.shiftKey);
      if ((down || up) && m.view.kind === 'box' && m.rows.length > 0 && onList) {
        e.preventDefault();
        const i = m.open ? m.rows.findIndex((t) => t.messages.some((x) => x.id === m.open!.id)) : -1;
        const next = m.rows[i < 0 ? 0 : Math.max(0, Math.min(m.rows.length - 1, i + (down ? 1 : -1)))]!.latest;
        if (next.id !== m.open?.id) void m.read(next.id).then(() => {
          const row = document.querySelector<HTMLElement>(`.mail-row[data-id="${CSS.escape(next.id)}"]`);
          row?.scrollIntoView({ block: 'nearest' });
          // The keys go with it when they were in the list, so E and H on the row act on the one now open.
          if (row && (!document.activeElement || document.activeElement === document.body || document.activeElement.closest('.mail-row'))) row.focus({ preventScroll: true });
        });
        return;
      }
      if (!m.open) return;
      const key = e.key.toLowerCase();
      if (key === 'e') { e.preventDefault(); const id = m.open.id; void outOfList(id, () => m.archive(id)); }
      else if (e.key === '#' || e.key === 'Delete') { e.preventDefault(); const id = m.open.id; if (!m.messages.find((x) => x.id === id)?.trashed) void outOfList(id, () => m.trash(id)); }
      else if (key === 'r') { e.preventDefault(); void m.reply(m.open, e.shiftKey); }
      else if (key === 'f') { e.preventDefault(); m.forward(m.open); }
      else if (key === 'u') { e.preventDefault(); void m.flag(m.open.id, 'seen', false); m.setOpen(null); }
      else if (key === 's' && !e.shiftKey) { e.preventDefault(); const id = m.open.id; void m.flag(id, 'flagged', !m.messages.find((x) => x.id === id)?.flagged); }
      else if (key === 'h') { e.preventDefault(); later(m.open.id); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!mail.available) return <section className="mail-page empty" aria-label="Mail"><AppEmptyState app="mail" label="Mail is not available here" title="Mail is not available here" /></section>;
  // With no account and no drafts there is nothing to show; a draft Mobius kept before any account was added is shown.
  if (mail.accounts.length === 0 && mail.drafts.length === 0) {
    return (
      <section className="mail-page empty" aria-label="Mail">
        {/* First run reads as every app's empty page does: its icon, a title, a line and the button. */}
        <AppEmptyState app="mail" label="No account yet" title="No account yet" line="Add an account to see your mail here. Mobius reads and drafts; only you send." action={{ label: 'Add a mail account…', run: () => setAdding(true) }} />
        {adding && <AccountDialog connect={mail.connect} onClose={() => setAdding(false)} />}
      </section>
    );
  }
  const listed = (t: Thread) => {
      const m = t.latest;
      const inInbox = m.box === 'inbox' && !m.archived;
      return <Row key={t.key} t={t} grouped={mail.whole} ready={mail.whole ? readyFor(t, mail.drafts) : undefined} on={Boolean(mail.open && t.messages.some((x) => x.id === mail.open!.id))} onOpen={() => void mail.read(m.id)} onMenu={(x, y) => setRowMenu({ m, x, y })}
        chosen={chosen.has(t.key)} many={chosen.size > 0} onChoose={(range) => choose(t.key, range)} onDelete={m.trashed ? undefined : () => void outOfList(m.id, () => mail.trash(m.id))}
        onDone={inInbox ? () => void outOfList(m.id, () => mail.archive(m.id)) : undefined} onLater={inInbox && (m.laterMs ?? 0) <= Date.now() ? () => setLaterFor(m.id) : undefined} />;
  };
  const count = v.kind === 'drafts' ? drafts.length : v.kind === 'waiting' ? waiting.length : mail.rows.length;
  const pickLater = (at: number) => { const id = laterFor; setLaterFor(null); if (id) void outOfList(id, () => mail.later(id, at)); };
  return (
    <>
    {chosenIds.length > 0 && !one && (
      <ToolbarControls label="Chosen">
        <span className="mail-chosen-count" role="status">{chosenIds.length} chosen</span>
        {mailText('Done', 'Done with all of them (E)', () => onMany('done'))}
        {mailText('Delete', 'Delete all of them (#)', () => onMany('delete'))}
        {mailText('Read', 'Mark all of them read', () => onMany('read'))}
        {mailText('Unread', 'Mark all of them unread', () => onMany('unread'))}
        {mailText('Flag', 'Flag all of them', () => onMany('flag'))}
        {mailText('Clear', 'Choose none (Esc)', () => setChosen(new Set()))}
      </ToolbarControls>
    )}
    <section ref={page} className="mail-page" aria-label="Mail" data-open={mail.open || mail.editing ? true : undefined} data-list-folded={listFolded || undefined}>
      <div className="mail-list-pane">
        <ListHead mail={mail} waiting={waiting.length} setEditing={setSplitAsked} />
        {v.kind === 'drafts' ? (
          <div role="listbox" aria-label={mailPlace(v)} className="mail-list">
            {drafts.map((d) => (
              <button key={d.id} type="button" role="option" aria-selected={mail.editing?.id === d.id} className="mail-row" data-suggested={d.by === 'mobius' || undefined} onClick={() => { mail.setOpen(null); mail.setEditing(d); }}>
                <span className="mail-row-who">{d.by === 'mobius' && <MobiusMark size={12} className="mail-row-mark" label="From Mobius" />}{d.to ? `To ${d.toName ?? nameFor(d.to, mail.messages)}` : 'No one yet'}</span>
                <span className="mail-row-what"><span className="mail-row-subject">{d.subject || '(no subject)'}</span><span className="mail-row-preview">{d.body.slice(0, 160)}</span></span>
                <span className="mail-row-end"><span className="mail-when">{when(d.updatedMs)}</span></span>
              </button>
            ))}
          </div>
        ) : v.kind === 'waiting' ? (
          <WaitingList mail={mail} waiting={waiting} onStop={(f, x, y) => setWaitMenu({ f, x, y })} />
        ) : (
          <div role="listbox" aria-label="Messages" className="mail-list" aria-keyshortcuts="E R Shift+R F U H">
            {mail.asks > 0 ? <>
              <div role="group" aria-label={`Needs an answer, ${mail.asks}`}><h3 className="mail-group-name" aria-hidden="true">Needs an answer<span>{mail.asks}</span></h3>{mail.rows.slice(0, mail.asks).map(listed)}</div>
              {mail.rows.length > mail.asks && <div role="group" aria-label="Other mail"><h3 className="mail-group-name" aria-hidden="true">Other mail</h3>{mail.rows.slice(mail.asks).map(listed)}</div>}
            </> : mail.rows.map(listed)}
          </div>
        )}
        {!mail.loaded ? <ListLoading /> : !(mail.whole && count > 0) && <ListEnd mail={mail} count={count} />}
        {mail.loaded && mail.whole && <TheRest mail={mail} waiting={waiting} setEditing={setSplitAsked} />}
      </div>
      <div className="mail-reading-pane">
        {/* Too narrow for the list and a readable message side by side: the message takes the list's place, with Back. */}
        {(mail.open || (mail.editing && !inPiece)) && !desk && <button type="button" className="btn mail-back" onClick={() => { if (mail.editing) mail.setEditing(null); else mail.setOpen(null); }}>‹ Back to {mailPlace(v)}</button>}
        {mail.message && <p className="tasks-message" role="alert">{mail.message}</p>}
        {mail.editing && !replying && !inPiece ? <DraftEditor key={mail.editing.id || 'new'} mail={mail} draft={mail.editing} />
          : mail.open ? <Reader mail={mail} content={mail.open} taskAsked={taskAsked} eventAsked={mail.open.id === eventFor} onEventAsked={() => setEventFor(null)} replying={replying} onEvent={onEvent} onOpen={onOpen} {...(onDraftReply ? { onDraftReply } : {})} />
            : mail.accounts.length === 0
              ? <AppEmptyState app="mail" title="No account yet" line="Drafts are kept here on this computer. Add an account to send them." action={{ label: 'Add a mail account…', run: () => setAdding(true) }} />
              // Nothing open: the list says where things stand; the reading panel waits quietly with the keys.
              : mail.opening ? <Coming m={mail.messages.find((m) => m.id === mail.opening)} /> : one && !mail.query.trim() && onEvent ? <MailDay mail={mail} today={today ?? []} onEvent={onEvent} />
              : count > 0 && <p className="mail-reading-idle">Choose a message to read it here</p>}
        {laterFor && <LaterPicker onPick={pickLater} onClose={() => {
          // Closed without a choice: the keys go back to the row it was for.
          const id = laterFor;
          setLaterFor(null);
          requestAnimationFrame(() => { if (!document.activeElement || document.activeElement === document.body) mailRow(id)?.focus(); });
        }} />}
        {adding && mail.accounts.length === 0 && <AccountDialog connect={mail.connect} onClose={() => setAdding(false)} />}
        {/* The keys act on the open message, so their bar sits at the foot of the pane that shows it, and only then. */}
        {/* Not under the Undo toast: both sit at the foot of the message. */}
        {!one && mail.open && !mail.editing && !mail.undo && <KeyHintBar id="mail" label="Mail keys" hints={MAIL_KEYS} />}
      </div>
      {rowMenu && <PointMenu x={rowMenu.x} y={rowMenu.y} label={`${rowMenu.m.subject || 'Message'} menu`} onClose={() => setRowMenu(null)} entries={rowItems(mail, rowMenu.m, setLaterFor, (id) => {
        setEventFor(id);
        // Not opened after all: the form doesn't wait for the next time it is.
        if (mail.open?.id !== id || mail.editing) void mail.read(id).then((shown) => { if (!shown) setEventFor((cur) => (cur === id ? null : cur)); });
      }, (start) => setRules({ start }))} />}
      {waitMenu && <PointMenu x={waitMenu.x} y={waitMenu.y} label={`${waitMenu.f.subject || 'Message'} menu`} onClose={() => setWaitMenu(null)} entries={[
        ...(waitMenu.f.sentId ? [{ label: 'Open', run: () => void mail.read(waitMenu.f.sentId!) }] : []),
        { label: 'Stop waiting for a reply', separated: Boolean(waitMenu.f.sentId), run: () => void follow.set(waitMenu.f.messageId, null) },
      ]} />}
      {mail.undo && (mail.undo.until ? <SendCountdown key={mail.undo.until} text={mail.undo.text} until={mail.undo.until} onUndo={() => void mail.undo?.run()} onDismiss={mail.clearUndo} /> : <UndoToast text={mail.undo.text} onUndo={() => undoing(mail.undo?.run, true, true)} onDismiss={mail.clearUndo} />)}
      {splitAsked !== undefined && <SplitDialog was={splitAsked} splits={mail.splits} onClose={() => setSplitAsked(undefined)} onSave={(next) => { const was = splitAsked; setSplitAsked(undefined); void mail.setSplit(was, next); }} />}
      {rules && <RulesDialog start={rules.start} onClose={() => setRules(null)} onRan={() => void mail.refresh()} />}
      {awaySet && <AwayDialog accounts={mail.accounts} onClose={() => setAwaySet(false)} />}
      {one ? <MailBar mail={mail} chosen={chosenIds.length} onMany={onMany} onClear={() => setChosen(new Set())} moveItems={(id, now, then) => moveItems(mail, id, now, then)} outOfList={(id, work) => void outOfList(id, work)}
        onLater={setLaterFor} onTask={() => setTaskAsked((n) => n + 1)} onEvent={() => setEventFor(mail.open?.id ?? null)} onRules={(start) => setRules(start ? { start } : {})} onAway={() => setAwaySet(true)} onSplit={() => setSplitAsked(null)} rowFor={rowFor} /> : <MailToolbar mail={mail} onLater={setLaterFor} onRules={(start) => setRules({ start })} onAway={() => setAwaySet(true)} />}
    </section>
    </>
  );
}

/**
 * The Mail thread piece (docs/design/pieces.md): one conversation beside any app, its earlier messages folded above
 * the latest, with Reply in place, drawn from the same parts as Mail's reader. The shell draws its header (the
 * subject, Open in Mail, Put away).
 */
export function MailThreadPiece({ mail, id, onGone }: { mail: MailState; id: string; /** The message is no longer here: the piece goes. */ onGone?: () => void }) {
  const [content, setContent] = useState<MailContent | null | 'gone'>(null);
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    let live = true;
    void window.mobius.mail?.read(id).then((got) => {
      if (!live) return;
      const missing = !got || isNotesFailure(got);
      setContent(missing ? 'gone' : got);
      if (missing) gone.current?.();
    });
    return () => { live = false; };
  }, [id]);
  if (content === null) return <div className="mail-piece"><ListLoading /></div>;
  if (content === 'gone') return <p className="mail-piece-gone">This message is no longer here.</p>;
  const replying = mail.editing && mail.editing.replyTo === content.id ? mail.editing : null;
  const suggestions = mail.drafts.filter((d) => d.by === 'mobius' && d.replyTo === content.id);
  const kept = mail.drafts.filter((d) => d.by === 'you' && d.replyTo === content.id);
  return (
    <article className="mail-piece mail-reader" aria-label={content.subject || 'Message'}>
      <Earlier content={content} />
      <header className="mail-reader-head">
        <Face name={content.from.name || content.from.email} size={34} />
        <div className="mail-reader-who">
          <div><From content={content} /></div>
          <div className="mail-when">{content.dateMs ? sendTime(content.dateMs) : ''}</div>
        </div>
      </header>
      <pre className="mail-text">{content.text}</pre>
      {suggestions.map((d) => <Suggested key={d.id} mail={mail} draft={d} />)}
      {!replying && kept.map((d) => <KeptReply key={d.id} mail={mail} draft={d} />)}
      {replying ? <DraftEditor key={replying.id || (replying.replyAll ? 'reply-all' : 'reply')} mail={mail} draft={replying} inline />
        : suggestions.length === 0 && kept.length === 0 && <ReplyBox mail={mail} content={content} onDraftReply={undefined} />}
    </article>
  );
}
