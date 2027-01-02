import { useEffect, useRef, useState } from 'react';
import { MAIN_BOT_ID, botOfConversation, isNotesFailure, type AgentWaiting, type ConversationInfo } from '@mobius/shared';
import type { AppId } from '../../apps';
import { appName } from '../../apps';
import { folderOf, keyOfFile } from '../../things';
import { waitingByApp } from '../../mobius/useWaiting';
import { targetLabel } from '../../common/work/search-hub';
import { listsOf } from '../../common/work/projects-view';
import { APP_ICONS } from '../../common/basics/Rail';
import { changeTarget, describeAction } from '../../common/work/actions';
import { memoryPage } from '../../common/work/Projects';
import { whenLabel } from '../../common/time/home-view';
import { FORESIGHT, KIND_APP, changeForesight, discard, edited, kept as keptReady, leave, putBack, reasons, foresightState, useForesightState, type Ready } from '../../apps/home/foresight';
import { keepWork } from '../../apps/home/foresight-keep';
import { useFirstApprovals, useInboxKept } from '../../apps/home/home-state';
import { LATER, inboxItems, laterUntil, sortInbox, type InboxItem } from '../../apps/home/inbox';
import { undoSendMs } from '../../apps/mail/mail-prefs';
import { splitBody } from '../../apps/mail/mail-body';
import { useFollowUps, waitingOn } from '../../apps/mail/mail-follow-ups';
import { useWatches } from '../../common/watch/watches';
import { useCallsWaiting } from '../../apps/messages/calls-waiting';
import { openTold, WATCHING } from '../../common/watch/open-told';
import { appForFile } from '../../common/between/open-file';
import { changesText, doneText, type BackgroundDone } from '../../mobius/background';
import { jobLine, jobWaits, useServerJobs } from '../../mobius/server-jobs';
import { smartView } from '../../common/time/tasks-view';
import { codeTaskOf } from '../../apps/code/code-task';
import { ABILITY_MIN_STEPS } from '../../apps/store/ability-offer';
import { abilityKept, saveAsAbility } from './save-ability';
import type { MenuEntry } from '../../ui';
import { splitAway, useAway } from './away';
import { useReplyTo } from './reply-to';
import { fileInSpace } from '../work-tabs';
import { askToLook } from '../../common/work/look';
import type { DeskWindow } from './DeskLayer';

/** One thing that waits for the person: what it is, the one button that answers it, and the rest behind its menu. */
export interface Need {
  key: string;
  app: AppId;
  title: string;
  line: string;
  /** The space it is from, said on the Desk only. */
  space?: string | undefined;
  /** For a task on a day before today. */
  late?: boolean;
  /** The one button's word, and what it does. A press on the row opens the thing. */
  verb: string;
  act: () => void | Promise<unknown>;
  open: () => void;
  more: MenuEntry[];
  /** Its button does the thing here, so the row goes away once it has. */
  here?: boolean;
  /** Setting Mobius up: not work that waits, so it doesn't fill an empty Desk. */
  setup?: boolean;
  /** When it came about, for the card of what happened while the person was away; `yes` waits for theirs, `finished` for nothing. */
  at?: number;
  yes?: boolean;
  finished?: boolean;
  /** The button's word on that card, where it opens the thing and not what it does here. */
  away?: string;
  /** What is opened there before it is sent, kept or allowed. One that `stays` is no answer yet. */
  look?: { /** Who it goes to, as it will be sent. */ to?: { to: string; cc: string }; words?: string; /** Reads the words, where they are not at hand. */ load?: () => Promise<string>; /** Changes the words, where they are the person's to change. */ change?: (words: string) => void; files?: readonly string[]; /** Where it came from, and where it goes. */ said?: string; acts: { label: string; run: () => void | Promise<unknown>; stays?: boolean }[] };
}

/** Whether an account's problem is one only the person can put right: its password or its sign-in, not the connection. */
export const signInProblem = (problem: string): boolean => !/^could not reach/i.test(problem) && /password|sign(ed)?[ -]in|expired|ended/i.test(problem);

const WEEK = 7 * 86_400_000;
const failedKey = (c: ConversationInfo) => `failed:${c.id}:${c.updated_ms}`;

/** Taken back for a while after it is discarded or kept. */
export interface DeskUndo { text: string; undo: () => void | Promise<void>; open?: () => void; /** How long it can be. */ ms?: number }

const UNDO_MS = 10_000;

/** Everything Home lists under Needs you, Today and Foresight, as rows of the Desk: from every space on the Desk itself, or one space's own. */
export function useDeskNeeds(w: DeskWindow, space: string, now: Date) {
  const { projects, conversation, tasks, calendar, mail, ahead, wikiIncoming, learnedMemory, myAddresses, handoffs, mobiusChanged, workProjects, preferences, settings,
    openTarget, openApp, setWikiPlace, openRemembered, chooseSpace, codeReview, bots, botIds, launch, setSetup, openSettingsAt, setFocusToken, setToast, docs } = w;
  const kept = useInboxKept();
  const { ready } = useForesightState();
  const follow = useFollowUps();
  const jobs = useServerJobs();
  const { told } = useWatches();
  const calls = useCallsWaiting();
  const [undo, setUndo] = useState<DeskUndo | null>(null);
  useEffect(() => { if (!undo) return undefined; const t = window.setTimeout(() => setUndo(null), undo.ms ?? UNDO_MS); return () => window.clearTimeout(t); }, [undo]);
  const away = useAway();
  const mailUndo = useRef(mail.undo);
  mailUndo.current = mail.undo;
  /** The row that is open where it is, and whether its words are being changed. */
  const [opened, setOpened] = useState<{ key: string; change?: boolean | undefined } | null>(null);
  useEffect(() => setOpened(null), [space]);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const hold = async (key: string, run: () => Promise<unknown>) => {
    setBusy((b) => new Set(b).add(key));
    try { await run(); } finally { setBusy((b) => { const left = new Set(b); left.delete(key); return left; }); }
  };
  const nameOf = (id: string | null | undefined) => (space ? undefined : projects.list.find((p) => p.id === id)?.name);
  const threadIn = (id: string) => projects.list.find((p) => p.threads.includes(id))?.id ?? null;
  const ours = (id: string | null) => !space || id === space;

  const waiting = conversation.list.filter((c) => c.waiting > 0 && ours(threadIn(c.id)));
  const approvals: Record<string, AgentWaiting | null> = useFirstApprovals(waiting);

  // A thread that stopped without an answer, and is not said below as work handed over. It waits here until it is tried
  // again, or put away; one from longer ago is found under its name.
  const failed = conversation.list.filter((c) => c.activity === 'failed' && c.retry && c.waiting === 0 && now.getTime() - c.updated_ms < WEEK && !kept.kept.done.includes(failedKey(c)) && !handoffs.done.some((r) => r.conversation === c.id));
  const failedNeed = (c: ConversationInfo): Need => {
    const again = () => window.mobius.agent.send(c.id, c.retry!).then((r) => { if (r.ok) handoffs.start(c.id, c.title.trim() || 'New thread'); else setToast(r.error); }).finally(() => conversation.refresh());
    return { key: failedKey(c), at: c.updated_ms, app: 'agent', title: c.title.trim() || 'New thread', line: `Stopped${c.why ? `: ${c.why}` : ' before it was finished'}`, space: nameOf(threadIn(c.id)), verb: 'Try again', here: true, open: () => conversation.select(c.id), act: again,
      more: [{ label: 'Open the thread', run: () => conversation.select(c.id) }, { label: 'Put away', run: () => kept.done(failedKey(c)) }] };
  };

  // ---- What Mobius learned in a space's threads: each line is kept on the space's memory page, or discarded, from here.
  const learnedIn = (page: string) => projects.list.find((p) => memoryPage(p) === page);
  const lines = wikiIncoming.waiting.filter((c) => { const p = learnedIn(c.page); return p && ours(p.id); });
  const settleLine = (c: typeof lines[number], keep: boolean) => hold(`line:${c.id}`, async () => {
    const wiki = window.mobius.wiki, r = await (keep ? wiki?.keepChange?.(c.id) : wiki?.declineChange?.(c.id))?.catch(() => null);
    if (!r?.ok) { setToast(r ? r.message : 'That could not be done.'); return; }
    await wikiIncoming.load();
    const line = 'line' in r ? String(r.line) : null;
    setUndo({ text: `${keep ? 'Kept in the memory of' : 'Discarded for'} ${learnedIn(c.page)?.name ?? 'the space'}`, undo: async () => { await wiki?.undoChange?.(c, line)?.catch(() => null); await wikiIncoming.load(); } });
  });
  const lineNeed = (c: typeof lines[number]): Need => {
    const open = () => { setWikiPlace({ kind: 'shared' }); openApp('wiki'); };
    return { key: `line:${c.id}`, app: 'wiki', title: c.text, line: 'Learned for this space, not kept yet', space: nameOf(learnedIn(c.page)?.id), verb: 'Keep', here: true, open, act: () => settleLine(c, true),
      more: [{ label: 'Edit in Notes', run: open }, { label: 'Discard', separated: true, run: () => void settleLine(c, false) }] };
  };

  // ---- The inbox: mail to answer, invitations, updates due, suggested changes; tasks due go under Today.
  const { inbox } = w;
  const items = inboxItems({ dueToday: smartView('today', tasks.all, now), projects: projects.list, suggested: wikiIncoming.waiting.filter((c) => !learnedIn(c.page)), learned: learnedMemory, mail: inbox, events: ahead.filter((e) => !calendar.hidden.has(e.calendar)), me: myAddresses }, now);
  // A task is its list's: of the space whose list it is, or that holds it among its things, this one first.
  const taskIn = (list: string) => { const its = projects.list.filter((p) => listsOf(p).includes(list)); return (its.find((p) => p.id === space) ?? its.find((p) => p.list === list) ?? its[0])?.id; };
  const spaceOf = (i: InboxItem) => i.project ?? (i.task && taskIn(i.task.list)) ?? null;
  const foresight = !space && preferences.value.foresight === 'on';
  const answered = new Set(foresight ? ready.flatMap((r) => (r.ref.mail ? [`reply:${r.ref.mail}`] : [])) : []);
  const { shown, later } = sortInbox(items.filter((i) => ours(spaceOf(i)) && !answered.has(i.key)), kept.kept, kept.now);
  const openItem = (item: InboxItem) => {
    if (item.target) openTarget(item.target);
    else if (item.project) { const p = projects.list.find((x) => x.id === item.project); if (p?.list) openTarget({ app: 'tasks', list: p.list }); else if (p) chooseSpace(p.id); }
    else if (item.kind === 'suggested') { setWikiPlace({ kind: 'shared' }); openApp('wiki'); }
    else if (item.kind === 'learned') openRemembered();
  };
  const finish = async (item: InboxItem) => {
    if (item.task && !(await tasks.complete(item.task.list, item.task.task))) { setToast(`Couldn’t complete ${item.name}`); return; }
    kept.done(item.key);
  };
  const aside = (item: InboxItem): MenuEntry[] => LATER.map((l, i) => ({ label: i === 0 ? 'Later today' : l.label, separated: i === 0, run: () => kept.later(item.key, laterUntil(l.id, new Date())) }));
  /** An email that waits for an answer is read where it is; its answer is written in Mail. */
  const mailLook = (item: InboxItem, id: string): NonNullable<Need['look']> => ({
    load: () => window.mobius.mail!.read(id).then((m) => (isNotesFailure(m) ? 'It could not be read here. Open it in Mail.' : splitBody(m.text).own)),
    acts: [{ label: item.go, run: () => openItem(item), stays: true }, { label: 'Done', run: () => finish(item) }],
  });
  const inboxNeed = (item: InboxItem): Need => ({
    key: item.key, ...(item.kind === 'reply' ? { at: item.at } : {}), app: item.app, title: item.name, line: item.text, space: item.kind === 'update' ? undefined : nameOf(spaceOf(item)), late: item.text.startsWith('Overdue'), verb: item.task ? 'Done' : item.go, here: !!item.task,
    ...(item.kind === 'reply' && item.target?.app === 'mail' && item.target.id ? { look: mailLook(item, item.target.id) } : {}),
    open: () => openItem(item), act: item.task ? () => finish(item) : () => openItem(item),
    more: [...(item.task ? [{ label: 'Open', run: () => openItem(item) }] : [{ label: 'Done', run: () => void finish(item) }]), ...aside(item)],
  });

  // ---- What Mobius has ready before being asked: read and changed in place, then kept or discarded.
  const doDiscard = (r: Ready, less?: ReturnType<typeof reasons>[number]) => {
    const was = foresightState(), at = was.ready.findIndex((x) => x.id === r.id);
    const first = discard(was, r.id, Date.now());
    const next = less ? leave(first.state, less) : first.state, learned = less ?? first.learned;
    changeForesight(() => next);
    setUndo({ text: learned ? `Discarded. Mobius will leave out “${learned.label}” from now on` : `Discarded “${r.title}”`,
      undo: () => changeForesight((s) => putBack(s, r, at, learned, was.ready.filter((x) => x.id !== r.id && !next.ready.includes(x)))) });
  };
  const doKeep = (id: string) => hold(id, async () => {
    const r = foresightState().ready.find((x) => x.id === id), at = foresightState().ready.findIndex((x) => x.id === id);
    if (!r) return;
    const result = await keepWork(r, window.mobius).catch(() => ({ error: 'It could not be kept.' }));
    if ('error' in result) { setToast(result.error); return; }
    const moved = () => { if (r.work.type === 'mail') void mail.refresh(); else if (r.work.type === 'doc') { void docs.refresh(); void calendar.refresh(); } };
    moved();
    changeForesight((s) => keptReady(s, r, Date.now()));
    setUndo({ text: `${r.title}: ${result.said}`, open: () => { if (result.open === 'drafts') { openApp('mail'); mail.setView({ kind: 'drafts' }); } else openTarget(result.open); },
      undo: async () => { await result.undo(); moved(); changeForesight((s) => putBack(s, r, at, null)); } });
  });
  /** Sends a reply that is ready, as Mail's own Send does: it waits a few seconds, and Undo opens it again. */
  const doSend = async (r: Ready, to: string, cc: string) => {
    const now = foresightState().ready.find((x) => x.id === r.id);
    if (now?.work.type !== 'mail') return;
    const { subject, replyTo, body } = now.work;
    const problem = await mail.send({ id: '', account: '', to, cc, subject, body, replyTo, by: 'you', why: '', updatedMs: 0 });
    if (problem) { setToast(problem); return; }
    changeForesight((s) => keptReady(s, now, Date.now()));
    setUndo({ text: `Sending “${now.title}”`, ms: undoSendMs(), undo: () => mailUndo.current?.run() });
  };
  const replyTo = useReplyTo(ready, mail);
  const lookAt = (r: Ready): NonNullable<Need['look']> => {
    const { work } = r, change = (body: string) => changeForesight((s) => edited(s, r.id, body)), away = { label: 'Discard', run: () => doDiscard(r) };
    if (work.type !== 'mail') return { ...(work.type === 'message' ? { to: { to: work.name, cc: '' } } : {}), words: work.body, change, said: `${r.from}. ${work.type === 'doc' ? 'Keep saves it in Docs, in Meetings, and puts it with the event.' : `Keep puts it in your chat with ${work.name}. Only you can send it.`}`, acts: [{ label: 'Keep', run: () => doKeep(r.id) }, away] };
    // It goes to exactly who is shown over its words; with nobody known there is no Send.
    const to = replyTo(r), cc = work.cc.trim();
    return { to: { to, cc }, words: work.body, change, said: to ? r.from : `${r.from}. Keep puts it in Drafts. Only you can send it.`, acts: [to ? { label: 'Send', run: () => doSend(r, to, cc) } : { label: 'Keep', run: () => doKeep(r.id) }, away] };
  };
  const readyNeed = (r: Ready): Need => ({
    key: `ready:${r.id}`, at: r.at, yes: true, look: lookAt(r), app: r.work.type === 'doc' ? 'docs' : KIND_APP[r.kind], title: r.title, line: r.why, verb: 'Read', open: () => setOpened({ key: `ready:${r.id}` }), act: () => setOpened({ key: `ready:${r.id}` }),
    more: [{ label: 'Edit', run: () => setOpened({ key: `ready:${r.id}`, change: true }) }, { label: 'Keep', disabled: !r.work.body.trim(), run: () => void doKeep(r.id) }, { label: 'Discard', separated: true, run: () => doDiscard(r) },
      ...reasons(r, Date.now()).map((l) => ({ label: `Discard, and leave out ${l.label}`, run: () => doDiscard(r, l) }))],
  });

  // ---- Work handed to Mobius that has finished.
  // Read is done with: only one with changes to keep still waits once it has been opened, and a code task, whose review goes on from its row.
  const openRun = (run: BackgroundDone) => { if (run.kind !== 'brief' && run.files.length === 0 && !codeTaskOf(run.item)) handoffs.drop(run.conversation); conversation.select(run.conversation); setFocusToken((n) => n + 1); };
  const runs = handoffs.done.filter((run) => ours(threadIn(run.conversation)));
  const brief = space ? undefined : runs.find((run) => run.kind === 'brief' && run.text && !run.stopped && !run.failed);
  /** One of the person's own agents did it, when it was not Mobius itself. */
  const agentOf = (run: BackgroundDone) => { const on = botOfConversation(run.conversation, botIds); return on === MAIN_BOT_ID ? undefined : bots.bots.find((b) => b.id === on)?.name; };
  const onlyDone = (run: BackgroundDone) => run.files.length === 0 && !run.failed && !codeReview(run);
  // What waits to be kept or discarded, an app at a time, whichever thread made it and also after Mobius was started
  // again: asked of the engine, never remembered by this window. Not what finished work, or a job, has a row of its own
  // for: each thing is said once.
  const keepIn = (id: string) => {
    const at = id ? workProjects.find((p) => p.id === id) : undefined;
    const said = [...handoffs.done.filter((r) => r.kind !== 'brief' && (!id || threadIn(r.conversation) === id)).flatMap((r) => r.files), ...(id ? [] : jobs.jobs.filter(jobWaits).flatMap((job) => job.changed ?? []))];
    return waitingByApp(id ? w.waits.marks.files.filter((f) => at && fileInSpace(f, at, w.work.tabs, workProjects)) : w.waits.marks.files, said);
  };
  // A space lists what waits in the things it holds; the whole Desk, all of it.
  const toKeep = keepIn(space);
  // An app that keeps no files has nothing to say so by: it was changed while the person was elsewhere.
  const changedApps = [...toKeep.keys(), ...(space ? [] : [...mobiusChanged].filter((app) => !folderOf(app)))];
  const changedNeed = (app: AppId): Need => {
    const files = toKeep.get(app), target = files && new Set(files.map(keyOfFile)).size === 1 ? changeTarget(files[0]!) : null;
    const open = () => { if (!target) { openApp(app); return; } askToLook(files![0]!); openTarget(target); };
    return { key: `changed:${app}`, app, title: target && target.app !== 'calendar' ? targetLabel(target) : appName(app), line: files ? changesText(files.length) : 'Changed by Mobius while you were away', verb: 'Look', open, act: open, more: [] };
  };
  const runNeed = (run: BackgroundDone): Need => {
    const review = codeReview(run), keeps = !review && run.files.length > 0, look = !!review || (!!run.failed && !keeps);
    const at = conversation.list.find((c) => c.id === run.conversation)?.updated_ms;
    return {
      ...(at !== undefined ? { at } : {}), ...(keeps ? { yes: true, away: 'See', look: { files: run.files, acts: [{ label: 'Keep all', run: () => { abilityKept(run); handoffs.keep(run); } }, { label: 'Open', run: () => openRun(run), stays: true }] } } : { away: 'Open', finished: onlyDone(run) }),
      key: `run:${run.conversation}`, app: review ? 'code' : 'agent', title: run.ask, line: review?.text ?? doneText(run.files, run, agentOf(run)), space: nameOf(threadIn(run.conversation)),
      verb: look ? 'Open' : keeps ? 'Keep all' : 'Put away', here: !look, open: () => openRun(run),
      act: () => { if (look) openRun(run); else if (keeps) { abilityKept(run); handoffs.keep(run); } else handoffs.drop(run.conversation); },
      more: [{ label: 'Open', run: () => openRun(run) }, ...((run.steps ?? 0) >= ABILITY_MIN_STEPS && !review ? [{ label: 'Save as Ability', run: () => void saveAsAbility(w, run) }] : []), ...(keeps || look ? [{ label: keeps ? 'Put away, keep nothing yet' : 'Put away', run: () => handoffs.drop(run.conversation) }] : [])],
    };
  };

  // An account that no longer lets Mobius in. One that could not be reached is tried again by itself, so it isn't said here.
  const lockedOut: Need[] = space ? [] : ([['mail', mail.accounts.map((a) => ({ ...a, name: a.email }))], ['calendar', calendar.accounts]] as const).flatMap(([app, accounts]) => accounts.filter((a) => a.problem && signInProblem(a.problem)).map((a): Need => {
    const open = () => openSettingsAt(app);
    return { key: `account:${app}:${a.id}`, app, title: `Connect ${a.name} again`, line: 'It can’t be signed in to, so nothing new comes in', verb: 'Connect', open, act: open, more: [] };
  }));

  // ---- What the person asked to be told of, newest first. It is read once it was opened.
  const toldNeed = (t: typeof told[number]): Need => {
    const api = window.mobius.watches, page = t.open?.url, file = t.open?.file;
    const read = () => api?.read(t.id).catch(() => undefined);
    const open = () => void openTold(t, w);
    return { key: `told:${t.id}`, at: t.at, app: t.app as AppId, title: t.title, line: t.line || whenLabel(new Date(t.at), now), verb: t.blind ? 'Look' : t.open?.from ? 'Write' : file && !file.startsWith('files/') && !appForFile(file) ? 'Show' : 'Open', open, act: open,
      more: [...(file && !file.startsWith('files/') ? [{ label: 'Show in its folder', run: () => void api?.show(t.id) }] : []), ...(page || !t.blind ? [{ label: 'What Mobius watches for', run: () => { window.dispatchEvent(new Event(WATCHING)); } }] : []), { label: 'Put away', separated: true, run: () => void read() }] };
  };

  // ---- Calls Mobius answered with something in them for the person. Opening one reads it.
  const callNeed = (c: typeof calls[number]): Need => {
    const open = () => openTarget({ app: 'messages', account: c.account, channel: c.channel, message: c.id, title: c.name });
    return { key: `call:${c.id}`, at: c.at, app: 'messages', title: c.title, line: [`${c.name} called`, c.line].filter(Boolean).join('. '), verb: 'Open', open, act: open, more: [{ label: 'Put away', run: () => void window.mobius.messages?.markRead(c.account, c.channel, c.id) }] };
  };

  const needsAi = settings !== null && !settings.configured && (!settings.baseUrl || settings.setupFailed === true);
  const noMail = mail.accounts.length === 0, noCalendar = calendar.accounts.length === 0;
  const setup: Need[] = space ? [] : [
    ...(needsAi ? [{ key: 'setup:ai', app: 'agent' as AppId, title: settings.setupFailed === true && settings.baseUrl ? 'The AI you chose could not be set up' : 'Choose an AI for Mobius', line: 'Every app works without one', verb: 'Choose', open: () => setSetup('open'), act: () => setSetup('open'), more: [], setup: true }] : []),
    ...((settings?.configured || needsAi) && (noMail || noCalendar) ? [{ key: 'setup:accounts', app: (noMail ? 'mail' : 'calendar') as AppId, title: noMail && noCalendar ? 'Connect your mail and calendar' : noMail ? 'Connect your mail' : 'Connect your calendar', line: 'Mobius can then plan around your real days',
      verb: 'Add', open: () => openSettingsAt(noMail ? 'mail' : 'calendar'), act: () => openSettingsAt(noMail ? 'mail' : 'calendar'), more: [], setup: true }] : []),
    ...(preferences.loaded && preferences.value.foresight === '' && settings?.configured === true && !noMail ? [{ key: 'setup:foresight', app: 'agent' as AppId, title: `Let Mobius get things ready: ${FORESIGHT}`, line: 'Up to three a day. You keep or discard them',
      verb: 'Look', open: () => openSettingsAt('foresight'), act: () => openSettingsAt('foresight'), more: [{ label: 'Not now', run: () => void preferences.set({ foresight: 'off' }) }], setup: true }] : []),
  ];

  // The one that finished last is the one still in mind, so it comes first.
  const finished = runs.filter((r) => r !== brief && onlyDone(r)).sort((a, b) => b.at - a.at);
  const needs: Need[] = [
    ...waiting.map((c): Need => {
      const ask = approvals[c.id], open = () => conversation.select(c.id);
      const no = () => hold(`chat:${c.id}`, () => window.mobius.agent.resolve(ask!.requestId, false, 'once'));
      return { key: `chat:${c.id}`, at: c.updated_ms, yes: true, ...(ask ? { away: 'See', look: { words: `Mobius wants to ${describeAction(ask.tool, ask.arguments) ?? `use ${ask.tool}`}.`, acts: [{ label: 'Allow', run: () => window.mobius.agent.resolve(ask.requestId, true, 'once') }, { label: 'Don’t allow', run: no }, { label: 'Open', run: open, stays: true }] } } : {}), app: 'agent', title: c.title.trim() || 'New thread', line: ask ? `Wants to ${describeAction(ask.tool, ask.arguments) ?? `use ${ask.tool}`}` : 'Mobius has a question', space: nameOf(threadIn(c.id)),
        verb: ask ? 'Allow' : 'Answer', here: !!ask, open, act: ask ? () => window.mobius.agent.resolve(ask.requestId, true, 'once') : open,
        more: ask ? [{ label: 'Open the thread', run: open }, { label: 'Don’t allow', run: () => void no() }] : [] };
    }),
    ...(space ? [] : [...told].reverse()).map(toldNeed),
    ...(space ? [] : [...calls].reverse()).map(callNeed),
    ...lockedOut,
    ...failed.filter((c) => ours(threadIn(c.id))).map(failedNeed),
    ...(foresight ? ready.map(readyNeed) : []),
    ...runs.filter((r) => r !== brief && !onlyDone(r)).sort((a, b) => b.at - a.at).map(runNeed),
    ...(space ? [] : jobs.jobs.filter(jobWaits)).map((job): Need => ({
      key: `job:${job.id}`, at: job.updated, yes: true, away: 'See', look: { files: job.changed ?? [], ...(job.result ? { words: job.result } : {}), acts: [{ label: 'Keep', run: () => jobs.keep(job) }, { label: 'Discard', run: () => jobs.discard(job) }] }, app: job.app && job.app in APP_ICONS ? job.app as AppId : 'agent', title: job.ask, line: jobLine(job), verb: 'Keep', here: true, open: () => launch.places.activity?.(), act: () => jobs.keep(job),
      more: [{ label: 'Discard', run: () => void hold(`job:${job.id}`, () => jobs.discard(job)) }],
    })),
    ...changedApps.map(changedNeed),
    ...(!space && mail.counts.suggested > 0 ? [((open: () => void): Need => ({ key: 'drafted', app: 'mail', title: mail.counts.suggested === 1 ? '1 suggested reply' : `${mail.counts.suggested} suggested replies`, line: 'Drafted by Mobius, not sent', verb: 'Read', open, act: open, more: [] }))(() => { openApp('mail'); mail.setView({ kind: 'drafts', only: 'mobius' }); })] : []),
    ...(space ? [] : follow.due).map((f): Need => {
      const open = () => { if (f.sentId) openTarget({ app: 'mail', id: f.sentId }); };
      return { key: `noreply:${f.messageId}`, app: 'mail', title: f.subject || '(no subject)', line: `No reply from ${waitingOn(f.to)}`, verb: 'Open', open, act: open, more: [{ label: 'Stop waiting', run: () => void follow.set(f.messageId, null) }] };
    }),
    ...lines.map(lineNeed),
    ...shown.filter((i) => i.kind !== 'task').map(inboxNeed),
    // Finished with nothing to answer or keep: said, but below what waits.
    ...finished.map((r) => { const n = runNeed(r); return finished.length > 1 ? { ...n, more: [...n.more, { label: `Put away all ${finished.length} finished`, separated: true, run: () => { for (const f of finished) handoffs.drop(f.conversation); } }] } : n; }),
    ...setup,
  ];
  const aways: Need[] = later.map((i) => ({ ...inboxNeed(i), line: `Back ${whenLabel(new Date(i.until), now).replace(/^(Today|Tomorrow)/, (d) => d.toLowerCase())}`, late: false, verb: 'Bring back', here: true, act: () => kept.back(i.key), more: [] }));
  const due = shown.filter((i) => i.kind === 'task').map(inboxNeed);
  // How many wait in each space, for the list under the name. The Desk shows them all, so its number is all of them.
  const drafting = preferences.value.foresight === 'on' ? ready : [], drafted = new Set(drafting.flatMap((r) => (r.ref.mail ? [`reply:${r.ref.mail}`] : [])));
  const all = sortInbox(items, kept.kept, kept.now).shown.filter((i) => i.kind !== 'task' && !drafted.has(i.key));
  const done = handoffs.done.filter((r) => r.kind !== 'brief');
  const count = (id: string) => (id ? conversation.list.filter((c) => c.waiting > 0 && threadIn(c.id) === id).length + failed.filter((c) => threadIn(c.id) === id).length + all.filter((i) => spaceOf(i) === id).length + done.filter((r) => threadIn(r.conversation) === id).length + wikiIncoming.waiting.filter((c) => learnedIn(c.page)?.id === id).length + keepIn(id).size
    : conversation.list.filter((c) => c.waiting > 0).length + failed.length + drafting.length + done.length + jobs.jobs.filter(jobWaits).length + keepIn('').size + [...mobiusChanged].filter((app) => !folderOf(app)).length + (mail.counts.suggested > 0 ? 1 : 0) + follow.due.length + told.length + calls.length + lockedOut.length + lines.length + all.length);

  // The row that was open has gone: come back by Undo, it is a row again.
  const gone = opened !== null && ![...needs, ...aways].some((n) => n.key === opened.key);
  useEffect(() => { if (gone) setOpened(null); }, [gone]);

  // What happened while the person was away is on its own card on the Desk, and not said twice.
  const { rest, ...happened } = splitAway(needs, space ? null : away);

  return { needs: rest, away: happened, due, aways, brief, count, busy, hold, undo, setUndo, doKeep, doDiscard, opened, setOpened, openRun, invited: new Set(shown.filter((i) => i.kind === 'invite').map((i) => i.key)) };
}
export type DeskNeeds = ReturnType<typeof useDeskNeeds>;
