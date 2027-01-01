import { useEffect, useState, useSyncExternalStore } from 'react';
import type { MailCategory, MailContent } from '@mobius/shared';
import { assignEntries, mailAssignment } from '../../common/people/assign';
import type { MailMarks } from './MailBody';
import { REMIND_AFTER, remindAt, useFollowUps } from './mail-follow-ups';
import type { RuleDraft } from './MailRules';
import { printMessage } from './mail-print';
import { useIn } from '../../common/between/handing';
import { showPiece } from '../../common/between/pieces';
import { mailParcel } from './mail-lines';
import { BAR_ICONS as I, Menu, oneBarNow, whenOneBar, ListenButton, useOneBarShell, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry, type ToolList } from '../../ui';
import type { MailState } from './useMail';

/**
 * Mail's tools in the one-row bar (docs/design/guide.md, The top bar): Write first, then Reply, Done, Later and
 * Delete for the message that is open, the tools for the ones that are ticked, or the marks for one being written. What is
 * done now and then stands under the ⋯ on the message itself (`EmailMore`); what is for all mail is under the place's name.
 */
type Many = Parameters<MailState['many']>[0];
type Format = 'bold' | 'italic' | 'link' | 'bullets' | 'numbers';

export function MailBar({ mail, chosen, onMany, onClear, moveItems, outOfList, onLater, onTask, onEvent, onRules, onAway, onSplit, rowFor }: {
  mail: MailState;
  /** How many conversations are ticked in the list. */
  chosen: number;
  onMany: (action: Many) => void;
  onClear: () => void;
  moveItems: (id: string, now: MailCategory | undefined, then: () => void) => MenuEntry[];
  outOfList: (id: string, work: () => Promise<unknown>) => void;
  onLater: (id: string) => void;
  /** Offers a task about the open email. */
  onTask: () => void;
  onEvent: () => void;
  onRules: (start?: Partial<RuleDraft>) => void;
  onAway: () => void;
  /** Makes a split of the inbox: with no side bar its tabs are gone, and so is their +. */
  onSplit: () => void;
  rowFor: (id: string) => HTMLElement | null | undefined;
}) {
  const none = mail.accounts.length === 0;
  const open: MailContent | null = mail.open && !mail.editing ? mail.open : null;
  const row = open ? mail.messages.find((m) => m.id === open.id) ?? mail.older.messages.find((m) => m.id === open.id) : undefined;
  // Only on its server: it is read and answered here, and stays there as it is.
  const older = Boolean(open?.older);
  const follow = useFollowUps(row?.box === 'sent' && !older);
  // Read aloud, chosen from More: its button stands in the bar while it reads, to stop it.
  const [reading, setReading] = useState<string | null>(null);
  useEffect(() => setReading(null), [open?.id]);
  // With no side bar (docs/design/desk.md) the search is with the folders, over the page.
  const shell = useOneBarShell();
  const look = shell.panels ? [[{ label: 'Search', name: 'Search mail', title: 'Search mail (Ctrl+F)', icon: I.find, run: () => shell.panels?.toggle('list') } satisfies BarTool]] : [];
  // The message being written has the bar to itself (MailDraftBar).
  if (mail.editing) return null;

  const write: BarTool = { label: 'Write', name: 'Write a new message', title: none ? 'Add a mail account first' : 'Write a new message (C)', icon: I.write, disabled: none, run: () => mail.compose() };
  // What is for all of Mail stands under the place's name.
  const place: MenuEntry[] = [
    { label: mail.syncing ? 'Checking for mail…' : 'Check for mail', icon: I.check, disabled: none || mail.syncing, run: () => void mail.sync() },
    { label: 'Rules…', disabled: none, separated: true, run: () => onRules() },
    { label: 'Away reply…', disabled: none, run: onAway },
    ...(mail.splits.length < 8 ? [{ label: 'New split…', disabled: none, run: onSplit }] : []),
  ];
  if (chosen > 0) return (
    <OneBarTools app="mail" first={write} note={`${chosen} chosen`} name={place} groups={[[
      { label: 'Done', name: 'Done with all of them', title: 'Done with all of them (E)', icon: I.done, run: () => onMany('done') },
      { label: 'Delete', name: 'Delete all of them', title: 'Delete all of them (#)', icon: I.trash, run: () => onMany('delete') },
    ], [
      { label: 'Read', name: 'Mark all of them read', icon: I.read, run: () => onMany('read') },
      { label: 'Unread', name: 'Mark all of them unread', icon: I.unread, run: () => onMany('unread') },
      { label: 'Flag', name: 'Flag all of them', icon: I.flag, run: () => onMany('flag') },
    ], [{ label: 'Clear', name: 'Clear: choose none', title: 'Choose none (Esc)', icon: I.cross, run: onClear }]]} />
  );
  if (!open) return <OneBarTools app="mail" first={write} groups={look} name={place} />;

  const id = open.id;
  const flagged = row?.flagged ?? false;
  const inBox = (box: string) => mail.view.kind === 'box' && mail.view.box === box;
  const archived = row?.archived ?? inBox('archive');
  const trashed = row?.trashed ?? inBox('trash');
  const sent = row?.box === 'sent';
  const waiting = follow.of(id);
  const move = older ? [] : moveItems(id, open.category, () => void mail.read(id)).map(({ separated: _line, ...e }) => e);
  const unread = () => { void mail.flag(id, 'seen', false); mail.setOpen(null); };
  const toInbox = () => { if (trashed) outOfList(id, () => mail.trash(id, false)); else void mail.archive(id, false); };
  const done = () => outOfList(id, () => mail.archive(id));
  const bin = () => outOfList(id, () => mail.trash(id));
  const flag = () => void mail.flag(id, 'flagged', !flagged);
  const remind: MenuEntry[] = sent && !older && follow.available ? [
    ...REMIND_AFTER.map((r) => ({ label: `Remind me if no reply: ${r.label.toLowerCase()}`, checked: waiting?.remindMs === remindAt(r.days), run: () => void follow.set(id, remindAt(r.days)) })),
    ...(waiting ? [{ label: 'Stop waiting for a reply', run: () => void follow.set(id, null) }] : []),
  ] : [];
  const groups: BarTool[][] = [[
    { label: 'Reply', title: 'Reply (R)', icon: I.reply, run: () => void mail.reply(open) },
    ...(older ? [] : [trashed || archived ? { label: 'Inbox', name: 'Move to Inbox', icon: I.done, run: toInbox } : { label: 'Done', title: 'Done (E)', icon: I.done, run: done }]),
    ...(!older && !archived && !trashed && !sent ? [{ label: 'Later', title: 'Later (H)', icon: I.later, run: () => onLater(id) }] : []),
    ...(older || trashed ? [] : [{ label: 'Delete', title: 'Delete (#)', icon: I.trash, run: bin }]),
  ]];
  // The email's own ⋯, in its head: read from here by EmailMore, and found with Ctrl+K.
  const line = (entries: MenuEntry[]): MenuEntry[] => entries.map((e, i) => (i === 0 ? { ...e, separated: true } : e));
  const email: MenuEntry[] = [
    { label: 'Reply all', icon: I.replyAll, keys: 'Shift+R', run: () => void mail.reply(open, true) },
    // Reply goes on with the one already begun: this starts a second.
    ...(!mail.editing && mail.drafts.some((d) => d.by === 'you' && d.replyTo === id && !d.sendAtMs) ? [{ label: 'Write another reply', run: () => void mail.reply(open, false, true) }] : []),
    { label: 'Forward', icon: I.forward, keys: 'F', run: () => mail.forward(open) },
    ...(older ? [] : [{ label: flagged ? 'Unflag' : 'Flag', icon: I.flag, keys: 'S', separated: true, run: flag },
    { label: 'Mark as unread', icon: I.unread, keys: 'U', run: unread }]),
    { label: 'Print…', keys: 'Ctrl+P', separated: older, run: () => printMessage(open) },
    { label: 'Read aloud', run: () => setReading(id) },
    { label: 'Use in…', run: () => useIn([mailParcel(open)]) },
    { label: 'Show beside other apps', run: () => showPiece('mail.thread', id, 'you', open.subject || '(no subject)') },
    ...line(move), ...line(remind),
    ...line([...(window.mobius.tasks ? [{ label: 'Make a task…', run: onTask }] : []), ...(window.mobius.calendar ? [{ label: 'Make an event…', run: onEvent }] : []), ...(sent ? [] : assignEntries(() => mailAssignment(open), () => rowFor(id)).map(({ separated: _line, ...e }) => e)),
      ...(open.from.email ? [{ label: 'Make a rule for mail like this…', run: () => onRules({ from: open.from.email }) }] : [])]),
  ];
  const tools: ToolList[] = [{ label: THIS_EMAIL, entries: email }, { label: 'Message', entries: groups[0]!.map((t) => ({ label: t.name ?? t.label, icon: t.icon, run: t.run! })) }];
  return <>
    {reading === id && <OneBarEnd><ListenButton id={`mail:${id}`} className="one-tool one-listen" startNow text={() => `${open.subject || ''}.\n\n${open.text}`} /></OneBarEnd>}
    {/* With no side bar a reply starts at the foot of the email, and what puts the email away stands over it, at the bar's end. */}
    {shell.app === 'mail' && !older && <OneBarEnd><span className="one-group mail-put-away">{groups[0]!.slice(1).map((t) => <OneTool key={t.label} tool={t} align="end" />)}</span></OneBarEnd>}
    <OneBarTools app="mail" first={write} groups={look} name={place} tools={tools} />
  </>;
}

const THIS_EMAIL = 'This email';
/** The open email's own ⋯, in its head: what is done to it now and then (Reply all, Forward, Move, a rule). */
export function EmailMore() {
  const { tools } = useSyncExternalStore(whenOneBar, oneBarNow, oneBarNow);
  const entries = tools.find((g) => g.label === THIS_EMAIL)?.entries;
  if (!entries?.length) return null;
  return <Menu label="This email" align="end" entries={entries} trigger={<button type="button" className="mail-email-more" aria-label="More for this email" title="Reply all, forward, move and more"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4.5" cy="10" r="1.500" /><circle cx="10" cy="10" r="1.500" /><circle cx="15.500" cy="10" r="1.500" /></svg></button>} />;
}

/** The bar while a message is being written: its formatting. Send, Attach and Snippets stand at the message's own foot. */
export function MailDraftBar({ marks, format, saved, canSend, onSend, onClose, onDiscard, onAttach, onAttachWork, onSnippet }: {
  marks: MailMarks; format: (how: Format) => void; saved: boolean; canSend: boolean;
  onSend: () => void; onClose: () => void; onDiscard: () => void; onAttach?: () => void; /** Attach something made in Mobius. */ onAttachWork?: () => void; onSnippet: () => void;
}) {
  const f = (how: Format, label: string, icon: BarTool['icon'], keys: string, name = label): BarTool => ({ label, name, title: `${name} (${keys})`, icon, pressed: Boolean(marks[how]), run: () => format(how) });
  const words = [f('bold', 'Bold', I.bold, 'Ctrl+B'), f('italic', 'Italic', I.italic, 'Ctrl+I'), f('link', 'Link', I.link, 'Ctrl+Shift+K')];
  const lists = [f('bullets', 'List', I.list, 'Ctrl+Shift+8', 'Bulleted list'), f('numbers', 'Numbers', I.ordered, 'Ctrl+Shift+7', 'Numbered list')];
  const put: BarTool[] = [...(onAttach ? [{ label: 'Attach', name: 'Attach files', icon: I.attach, run: onAttach }] : []), ...(onAttachWork ? [{ label: 'Attach from Mobius', name: 'Attach from Mobius…', icon: I.attach, run: onAttachWork }] : []), { label: 'Snippet', name: 'Put in a snippet', title: 'Put in a snippet (Ctrl+;)', icon: I.snippet, run: onSnippet }];
  const entry = (t: BarTool): MenuEntry => ({ label: t.name ?? t.label, icon: t.icon, run: t.run!, ...(t.pressed === undefined ? {} : { checked: t.pressed }) });
  const away = saved ? 'Delete draft' : 'Discard';
  return <OneBarTools app="mail" groups={[words, lists, [{ label: saved ? 'Delete' : 'Discard', name: away, title: 'Throw this message away', icon: I.trash, run: onDiscard }]]}
    tools={[{ label: 'Words', entries: [...words, ...lists].map(entry) }, { label: 'Message', entries: [...put.map(entry), { label: 'Send', keys: 'Ctrl+Enter', disabled: !canSend, run: onSend }, { label: 'Close and keep as a draft', keys: 'Esc', run: onClose }, { label: away, icon: I.trash, danger: true, run: onDiscard }] }]} />;
}
