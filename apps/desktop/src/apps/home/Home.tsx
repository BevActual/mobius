import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { jobLine, jobWaits, useServerJobs } from '../../mobius/server-jobs';
import type { AgentWaiting, CalendarEvent, ConversationInfo, MailFollowUp, ScheduleInfo } from '@mobius/shared';
import type { Activity } from '../../mobius/activity';
import { describeAction } from '../../common/work/actions';
import { appName, type AppId, type RecentItem } from '../../apps';
import type { HomeRow } from './home-apps';
import type { HubTarget } from '../../common/work/search-hub';
import type { ComingUp, SpaceOnHome } from '../../common/work/projects-view';
import { agoLabel, aheadLabel, homeGreeting, homeQuiet, eventWhen, partOfDay, upcoming, whenLabel } from '../../common/time/home-view';
import { longDateLabel } from '../../common/time/dates';
import { APP_ICONS } from '../../common/basics/Rail';
import { useFollowUps, waitingOn } from '../mail/mail-follow-ups';
import { doneText, type BackgroundDone } from '../../mobius/background';
import { ABILITY_MIN_STEPS } from '../store/ability-offer';
import { BRIEF_TITLE, briefLines } from './brief';
import { useSpeech } from '../../mobius/useSpeech';
import { OPEN_SPEAKING_SETTINGS } from '../../ui/Listen';
import { Foresight, type ForesightOnHome } from './ForesightHome';
import { useForesightState } from './foresight';
import { LATER, laterUntil, sortInbox, trimKept, type InboxItem, type InboxKept } from './inbox';
import { Menu } from '../../ui';
import { foldAway, unfold } from '../../common/basics/app-motion';
import './home.css';

export type { HomeRow } from './home-apps';

interface Props {
  /** What is open or due in each app right now. Apps with nothing to say are left out. */
  rows: readonly HomeRow[];
  /** What is left of today on the calendar, in order (home-apps.ts restOfToday). */
  today?: readonly CalendarEvent[];
  /** Apps Mobius changed while you were somewhere else. */
  changed: ReadonlySet<AppId>;
  activity: Activity | null;
  /** Live progress of chats working in the background (task-progress.ts), in a few words, by chat. */
  progress?: Readonly<Record<string, string>>;
  conversations: readonly ConversationInfo[];
  onOpenApp: (app: AppId) => void;
  /** Opens the thing a row names (an event's day, a task's list, a page, a message). */
  onOpenTarget?: (target: HubTarget) => void;
  onOpenConversation: (id: string) => void;
  /** Settings › Schedules, for a row under Next. */
  onOpenSchedules?: () => void;
  /** Where the message box puts its suggestions, under the greeting. */
  starters?: ReactNode;
  /** For someone starting out: their apps, and the choice of an AI (HomeStart.tsx). */
  start?: ReactNode;
  /**
   * First run: which of Mail and Calendar have no account yet, and where to connect each. While one is missing, the
   * desk offers it first, so the first answers can be about the person's own mail and days.
   */
  connect?: { mail: boolean; calendar: boolean; onMail: () => void; onCalendar: () => void };
  /** The last things opened in any app (a note, a message, a document), newest first, for Continue. */
  opened?: readonly RecentItem[];
  onOpenRecent?: (item: RecentItem) => void;
  /** Replies Mobius drafted in Mail that wait for the person, and where they are looked at. */
  suggested?: { count: number; onOpen: () => void };
  /**
   * The space the window is in (docs/design/spaces.md): what it holds, its threads and its links, above everything
   * else on Home, with the way back to Everything. Left out, Home is Everything.
   */
  space?: { info: SpaceOnHome; /** The ways of it (SpaceWays.tsx). While two are open they stand in place of the rest. */ ways?: { open: boolean; view: ReactNode }; /** What it holds, as cards (SpaceCards.tsx). */ cards: ReactNode; /** What is ahead in it. */ coming: readonly ComingUp[]; onLeave: () => void; /** Under all that: its links, threads and memory. */ more?: ReactNode; /** At the end of its heading: how far its Tasks list is, and its menu. */ tools?: ReactNode };
  /** A view pinned to Home (from Database's Views): its tiles, above the Inbox. */
  pinned?: ReactNode;
  /**
   * Once, after the Projects app was retired (docs/design/spaces.md): where its parts went. `spaces` is how many
   * projects came across as spaces; Show chooses the first, Got it puts the note away for good.
   */
  moved?: { spaces: number; onShow: () => void; onDismiss: () => void };
  /**
   * The rest of the Inbox: tasks due, invitations, mail to answer, project updates due and suggested Knowledge changes.
   * `onOpen` goes to an item; `onDone` does what Done means for it (a task is ticked off) and says whether it worked.
   */
  inbox?: { items: readonly InboxItem[]; onOpen: (item: InboxItem) => void; onDone: (item: InboxItem) => Promise<boolean> };
  /** Work handed to Mobius in the background that has finished: Open goes to its chat, Keep all keeps what it changed. */
  background?: { items: readonly BackgroundDone[]; /** The agent that did a run, when it is one of the person's own rather than Mobius. */ by?: (run: BackgroundDone) => string | undefined; /** Save a job that took several steps as an Ability (ability-offer.ts). */ onSaveAbility?: (run: BackgroundDone) => void; onOpen: (run: BackgroundDone) => void; onKeep: (run: BackgroundDone) => void; onDone: (run: BackgroundDone) => void; /** A run with a review of its own (a code task: Commit, Open a PR, Fix CI): its words and buttons, in place of Keep all and Done. */ review?: (run: BackgroundDone) => { text: string; acts: ReactNode } | null };
  /** What Mobius got ready before being asked (ForesightHome.tsx), right under the greeting. */
  foresight?: ForesightOnHome;
  now?: Date;
}

const KEPT_KEY = 'mobius.inbox';
function readKept(): InboxKept {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEPT_KEY) ?? '{}') as Partial<InboxKept>;
    return { done: Array.isArray(v.done) ? v.done.filter((k): k is string => typeof k === 'string') : [], later: v.later && typeof v.later === 'object' ? v.later : {} };
  } catch { return { done: [], later: {} }; }
}

/** Done and Later, kept on this device; a Later whose time comes shows the item again (checked each minute). */
function useInboxKept() {
  const [kept, setKept] = useState<InboxKept>(readKept);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(t); }, []);
  // From what is kept now, not what this render saw: two rows done in quick succession both stay done.
  const put = (change: (was: InboxKept) => InboxKept) => setKept((was) => {
    const trimmed = trimKept(change(was), Date.now());
    try { window.localStorage.setItem(KEPT_KEY, JSON.stringify(trimmed)); } catch { /* Not kept. */ }
    return trimmed;
  });
  const without = (later: Readonly<Record<string, number>>, key: string) => Object.fromEntries(Object.entries(later).filter(([k]) => k !== key));
  return {
    kept, now,
    done: (key: string) => put((k) => ({ done: [...k.done.filter((d) => d !== key), key], later: without(k.later, key) })),
    later: (key: string, until: number) => put((k) => ({ ...k, later: { ...k.later, [key]: until } })),
    back: (key: string) => put((k) => ({ ...k, later: without(k.later, key) })),
  };
}

/** Up and Down (or J and K) move through Needs you and Today as one list; E is Done and H is Later (tomorrow). */
function inboxKeys(e: KeyboardEvent<HTMLUListElement>, act: (key: string, what: 'done' | 'later') => void) {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const rows = [...document.querySelectorAll<HTMLElement>('.desk [data-inbox] > li:not([data-leaving]) > :is(.desk-open, button.desk-row)')];
  const at = rows.findIndex((r) => r === document.activeElement);
  const k = e.key.toLowerCase();
  if (k === 'arrowdown' || k === 'j' || k === 'arrowup' || k === 'k') {
    if (at < 0) return;
    e.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, at + (k === 'arrowdown' || k === 'j' ? 1 : -1)))]?.focus();
    return;
  }
  const key = (document.activeElement?.closest('li[data-key]') as HTMLElement | null)?.dataset.key;
  if (!key || (k !== 'e' && k !== 'h')) return;
  e.preventDefault();
  // Focus goes to the row that takes this one's place.
  const next = rows[at + 1] ?? rows[at - 1];
  act(key, k === 'e' ? 'done' : 'later');
  requestAnimationFrame(() => next?.focus());
}

/** The first thing each waiting conversation asks for, so it can be allowed from the desk. Questions have no approval. */
function useFirstApprovals(waiting: readonly ConversationInfo[]): Record<string, AgentWaiting | null> {
  const [found, setFound] = useState<Record<string, AgentWaiting | null>>({});
  const key = waiting.map((c) => `${c.id}:${c.waiting}`).join('|');
  useEffect(() => {
    let live = true;
    void Promise.all(waiting.map(async (c) => [c.id, (await window.mobius.agent.waiting(c.id).catch(() => []))[0] ?? null] as const))
      .then((pairs) => { if (live) setFound(Object.fromEntries(pairs)); });
    return () => { live = false; };
    // The key stands for the list: it changes only when what waits changes.
  }, [key]);
  return found;
}

function useSchedules(): ScheduleInfo[] {
  const [list, setList] = useState<ScheduleInfo[]>([]);
  useEffect(() => {
    const api = window.mobius.schedules;
    if (!api) return undefined;
    let live = true;
    const load = () => void api.list().then((l) => { if (live) setList(l); }).catch(() => undefined);
    load();
    const off = api.onChange(load);
    return () => { live = false; off(); };
  }, []);
  return list;
}

/** An app's coloured tile (app-tiles.css), the same one as in the launcher and the tabs. */
const Icon = ({ app }: { app: AppId }) => <svg viewBox="0 0 20 20" aria-hidden="true" className="desk-glyph" data-app={app}>{APP_ICONS[app]}</svg>;

/** How many rows a group shows before the rest fold under "Show more". */
const SHORT = 3;

/** A group of rows on Home: a small heading over one card. Past a few rows the rest wait under one button. */
function Group({ label, rows, short = SHORT, onKeyDown }: { label: string; rows: readonly ReactNode[]; short?: number; onKeyDown?: (e: KeyboardEvent<HTMLUListElement>) => void }) {
  const [all, setAll] = useState(false);
  // One row over is simply shown: a button that hides a single row saves nothing.
  const folds = rows.length > short + 1;
  return (
    <div className="desk-group" role="group" aria-label={label}>
      <h3 className="desk-head">{label}</h3>
      {rows.length > 0 && <ul className="desk-rows" data-inbox={onKeyDown ? '' : undefined} onKeyDown={onKeyDown}>{folds && !all ? rows.slice(0, short) : rows}</ul>}
      {folds && <button type="button" className="btn link desk-fold" aria-expanded={all} aria-label={all ? `Show fewer in ${label}` : `Show ${rows.length - short} more in ${label}`} onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show ${rows.length - short} more`}</button>}
    </div>
  );
}

/**
 * Home (docs/design/home.md): what an empty conversation shows. The greeting and the date, then what needs the person,
 * then what is left of today, then what Mobius is doing; each row can be answered where it is. Notices come under
 * those, and then what was open. Each thing is said once.
 */
export function Home({ space, moved, rows, today = [], changed, activity, progress, conversations, onOpenApp, onOpenTarget, onOpenConversation, onOpenSchedules, starters, start, connect, opened = [], onOpenRecent, suggested, inbox, background, pinned, foresight, now = new Date() }: Props) {
  // On a space's front page only what is the space's: its threads, and what its Tasks list asks. The rest is counted,
  // so nothing that waits is hidden without a word.
  const ours = (id: string) => !space || space.info.threads.some((t) => t.id === id);
  const waiting = conversations.filter((c) => c.waiting > 0 && ours(c.id));
  const working = conversations.filter((c) => c.activity === 'working' && c.waiting === 0 && ours(c.id));
  const approvals = useFirstApprovals(waiting);
  const planned = upcoming(useSchedules(), now), next = space ? [] : planned;
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  // Sent mail whose reminder came with no answer: it waits on the person to nudge or let go.
  const follow = useFollowUps();
  const noReply: MailFollowUp[] = space ? [] : follow.due;
  const drafted = !space && suggested && suggested.count > 0 ? suggested : null;
  const kept = useInboxKept();
  // An email Foresight has an answer ready for is said there, not again as one to reply to.
  const { ready } = useForesightState();
  const answeredThere = new Set(!space && foresight?.preferences.foresight === 'on' ? ready.flatMap((r) => (r.ref.mail ? [`reply:${r.ref.mail}`] : [])) : []);
  // Jobs that ran on the person's server and wait on them: done, or stopped on a question.
  const serverJobs = useServerJobs();
  const jobsWaiting = space ? [] : serverJobs.jobs.filter(jobWaits);
  const inSpace = (i: InboxItem) => !space || (i.task ? i.task.list === space.info.list : i.project === space.info.id);
  const { shown: more, later: setAside } = sortInbox((inbox?.items ?? []).filter((i) => inSpace(i) && !answeredThere.has(i.key)), kept.kept, kept.now);
  const elsewhere = space ? conversations.filter((c) => c.waiting > 0 && !ours(c.id)).length + sortInbox((inbox?.items ?? []).filter((i) => !inSpace(i)), kept.kept, kept.now).shown.length : 0;
  const [showLater, setShowLater] = useState(false);
  // Said to screen readers once Done or Later has acted, since the row itself goes.
  const [said, setSaid] = useState('');
  // A row that goes leaves the focus on the first row that waits, not on the page.
  // `gone`: the row that is going, waited for first (a finished run's row goes once its list is read again), so the
  // focus does not land on it as it leaves. With nothing waiting, the message box takes it, not some other button.
  const focusInbox = (gone?: string) => {
    let waited = 0;
    const go = () => {
      if (gone && rowOf(gone) && waited++ < 30) { setTimeout(go, 30); return; }
      (document.querySelector<HTMLElement>('.desk [data-inbox] button:not([disabled])') ?? document.querySelector<HTMLElement>('[aria-label="Message Mobius"]') ?? document.querySelector<HTMLElement>('.desk button'))?.focus();
    };
    setTimeout(go, 0);
  };
  const finishRun = (run: BackgroundDone, keep: boolean) => {
    if (keep) background?.onKeep(run); else background?.onDone(run);
    setSaid(keep ? `Kept everything from ${run.ask}` : `Done with ${run.ask}`);
    focusInbox(`background:${run.conversation}`);
  };
  // A row that goes folds away first, so the rows under it slide up rather than jump.
  const rowOf = (key: string) => document.querySelector<HTMLElement>(`li[data-key="${CSS.escape(key)}"]`);
  // Rows folded for a Done that has not come back yet: if the list draws such a row anew (ticking a task off takes it
  // out at once and puts it back when the write fails), it opens out from nothing as it is put on the page, before it
  // is ever painted at full size.
  const folded = useRef(new Set<string>());
  const reopen = (key: string) => (el: HTMLLIElement | null) => {
    if (!el || 'leaving' in el.dataset || !folded.current.has(key)) return;
    folded.current.delete(key);
    void unfold(el);
  };
  const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
  const doneWith = (item: InboxItem) => hold(item.key, async () => {
    // Fold first: ticking a task off takes it out of the list at once, which would leave nothing to fold.
    await foldAway(rowOf(item.key));
    folded.current.add(item.key);
    if (!(await inbox!.onDone(item))) {
      // It did not happen: the row comes back, says so, and takes the focus again.
      setSaid(`Couldn't ${item.kind === 'task' ? 'complete' : 'clear'} ${item.name}`);
      await frame();
      // Still the folded row (the list did not draw it anew): open it out here.
      const still = rowOf(item.key);
      if (still && 'leaving' in still.dataset && folded.current.delete(item.key)) void unfold(still);
      // After the keyboard's own move to the next row, and once the row is back on the page.
      for (let i = 0; i < 20 && !rowOf(item.key); i++) await frame();
      rowOf(item.key)?.querySelector<HTMLElement>('.desk-open')?.focus();
      return;
    }
    folded.current.delete(item.key);
    kept.done(item.key);
    setSaid(`${item.kind === 'task' ? 'Completed' : 'Done with'} ${item.name}`);
  });
  const setAsideUntil = async (item: InboxItem, choice: string) => {
    const until = laterUntil(choice, new Date());
    await foldAway(rowOf(item.key));
    kept.later(item.key, until);
    setSaid(`${item.name} set aside, back ${whenLabel(new Date(until), new Date()).replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())}`);
  };
  const act = (key: string, what: 'done' | 'later') => {
    const item = more.find((i) => i.key === key);
    if (!item) return;
    if (what === 'done') doneWith(item); else void setAsideUntil(item, 'tomorrow');
  };
  // What is due today or late is under Today, with the day's events; the rest that waits is under Needs you.
  const due = more.filter((i) => i.kind === 'task');
  const asks = more.filter((i) => i.kind !== 'task');
  const handedOff = (background?.items ?? []).filter((run) => ours(run.conversation));
  // An invitation still to answer is under Needs you, so not under Today as well.
  const invited = new Set(asks.filter((i) => i.kind === 'invite').map((i) => i.key));
  const events = space ? [] : today.filter((e) => !invited.has(`invite:${e.id}:${e.start}`));
  // In a space, Home is the space's: what is open in every app, and what was last open anywhere, wait in Everything.
  // Chats are in the Chats panel; Continue is what was open in the other apps.
  const resume = onOpenRecent && !space ? opened.filter((r) => r.app !== 'agent').slice(0, 5) : [];
  // Said once: the day is under Today, and a page that Continue lists is not under In your apps too.
  const resumed = new Set(resume.map((r) => `${r.app}:${r.ref}`));
  const apps = space ? [] : rows.filter((r) => r.app !== 'calendar' && !(r.target && 'path' in r.target && resumed.has(`${r.app}:${r.target.path}`)));
  const hold = (id: string, run: () => Promise<unknown>) => {
    setBusy((cur) => new Set(cur).add(id));
    void run().finally(() => setBusy((cur) => { const left = new Set(cur); left.delete(id); return left; }));
  };
  const name = (c: ConversationInfo) => c.title.trim() || 'New chat';
  // A quiet word at the row's end on hover says what a press does.
  const go = (word: string) => <span className="desk-go" aria-hidden="true">{word}</span>;
  const itemRow = (item: InboxItem) => (
    <li key={item.key} ref={reopen(item.key)} className="desk-row" data-key={item.key} data-kind={item.kind}>
        <button type="button" className="desk-open" aria-label={`${item.name}: ${item.text}`} aria-keyshortcuts="E H" title="E: Done · H: Later" onClick={() => inbox?.onOpen(item)}>
          <Icon app={item.app} />
          <span className="desk-name">{item.name}</span>
          <span className="desk-text" data-late={item.text.startsWith('Overdue') || undefined}>{item.text}</span>
          {go(item.go)}
        </button>
        <Menu label={`Later: ${item.name}`} align="end" entries={LATER.map((l) => ({ label: l.label, run: () => void setAsideUntil(item, l.id) }))}
          trigger={<button type="button" className="desk-act" aria-label={`Later: ${item.name}`} aria-keyshortcuts="H" title="Set it aside until later (H)">Later</button>} />
        <button type="button" className="desk-act" disabled={busy.has(item.key)} aria-label={`${item.kind === 'task' ? 'Complete' : 'Done with'} ${item.name}`} aria-keyshortcuts="E" title={item.kind === 'task' ? 'Tick it off (E)' : 'Clear it from Home (E)'} onClick={() => doneWith(item)}>Done</button>
      </li>
  );
  const needs: ReactNode[] = [
    ...waiting.map((c) => {
      const ask = approvals[c.id];
      const plain = ask ? describeAction(ask.tool, ask.arguments) : null;
      return (
        <li key={c.id} className="desk-row" data-needs aria-label={`${name(c)}: needs you`}>
          <button type="button" className="desk-open" aria-label={`Answer ${name(c)}`} onClick={() => onOpenConversation(c.id)}>
            <Icon app="agent" />
            <span className="desk-name">{name(c)}</span>
            <span className="desk-text">{ask ? `Wants to ${plain ?? `use ${ask.tool}`}` : 'Mobius has a question'}</span>
            {ask ? go('Answer') : <span className="desk-answer" aria-hidden="true">Answer</span>}
          </button>
          {ask && <button type="button" className="desk-act" data-primary disabled={busy.has(c.id)} aria-label={`Allow ${name(c)} once`} onClick={() => hold(c.id, () => window.mobius.agent.resolve(ask.requestId, true, 'once'))}>Allow</button>}
        </li>
      );
    }),
    ...handedOff.map((run) => run.kind && run.text && !run.stopped && !run.failed ? (
      // The morning brief: what it wrote, as a few lines under its name.
      <li key={`background:${run.conversation}:${run.at}`} data-key={`background:${run.conversation}`} className="desk-row desk-brief" data-background>
        <button type="button" className="desk-open" aria-label={`Open ${run.ask}`} onClick={() => background?.onOpen(run)}>
          <Icon app="agent" />
          <span className="desk-name">{run.ask}</span>
          {go('Open')}
        </button>
        <BriefPlay id={`brief:${run.conversation}`} text={run.text} />
        <button type="button" className="desk-act" aria-label={`Done with ${run.ask}`} title="Clear it from Home" onClick={() => finishRun(run, false)}>Done</button>
        <ul className="desk-brief-text" aria-label={`${run.ask}, as written`}>
          {briefLines(run.text).map((line, i) => <li key={i}>{line}</li>)}
        </ul>
      </li>
    ) : ((review) => (
      <li key={`background:${run.conversation}:${run.at}`} data-key={`background:${run.conversation}`} className="desk-row" data-changed={run.files.length > 0 || undefined} data-background>
        <button type="button" className="desk-open" aria-label={`Open ${run.ask}: ${review?.text ?? doneText(run.files, run, background?.by?.(run))}`} onClick={() => background?.onOpen(run)}>
          <Icon app={review ? 'code' : 'agent'} />
          <span className="desk-name">{run.ask}</span>
          <span className="desk-text">{review?.text ?? doneText(run.files, run, background?.by?.(run))}</span>
          {go('Open')}
        </button>
        {review ? review.acts : <>
        {background?.onSaveAbility && (run.steps ?? 0) >= ABILITY_MIN_STEPS && <button type="button" className="desk-act" aria-label={`Save ${run.ask} as an Ability`} title="Keep how this was done, to have it done the same way again" onClick={() => background.onSaveAbility?.(run)}>Save as Ability</button>}
        {run.files.length > 0
          ? <button type="button" className="desk-act" data-primary aria-label={`Keep all of ${run.ask}`} title="Keep everything it changed" onClick={() => finishRun(run, true)}>Keep all</button>
          : <button type="button" className="desk-act" aria-label={`Done with ${run.ask}`} title="Clear it from Home" onClick={() => finishRun(run, false)}>Done</button>}
        </>}
      </li>
    ))(background?.review?.(run) ?? null)),
    ...jobsWaiting.map((job) => (
      <li key={`job:${job.id}`} data-key={`job:${job.id}`} className="desk-row" data-needs={job.state === 'needs-you' || undefined} data-changed={(job.changed?.length ?? 0) > 0 || undefined} aria-label={`${job.ask}: ${jobLine(job)}, on your server`}>
        <span className="desk-open" role="presentation">
          <Icon app={job.app && job.app in APP_ICONS ? job.app as AppId : 'agent'} />
          <span className="desk-name">{job.ask}</span>
          <span className="desk-text">{jobLine(job)}</span>
        </span>
        <button type="button" className="desk-act" disabled={busy.has(`job:${job.id}`)} aria-label={`Discard ${job.ask}`} title="Put back what it changed" onClick={() => hold(`job:${job.id}`, () => serverJobs.discard(job))}>Discard</button>
        <button type="button" className="desk-act" data-primary disabled={busy.has(`job:${job.id}`)} aria-label={`Keep ${job.ask}`} title="Keep what it changed" onClick={() => hold(`job:${job.id}`, () => serverJobs.keep(job))}>Keep</button>
      </li>
    )),
    ...(space ? [] : [...changed]).map((app) => (
      <li key={`changed:${app}`}>
        <button type="button" className="desk-row" data-changed aria-label={`${appName(app)}: changed by Mobius while you were away`} onClick={() => onOpenApp(app)}>
          <Icon app={app} />
          <span className="desk-name">{appName(app)}</span>
          <span className="desk-text">Changed by Mobius while you were away</span>
          {go('Look')}
        </button>
      </li>
    )),
    ...(drafted ? [
      <li key="drafted">
        <button type="button" className="desk-row" data-changed aria-label={`${drafted.count} suggested ${drafted.count === 1 ? 'reply' : 'replies'} in Mail`} onClick={drafted.onOpen}>
          <Icon app="mail" />
          <span className="desk-name">{drafted.count === 1 ? '1 suggested reply' : `${drafted.count} suggested replies`}</span>
          <span className="desk-text">Drafted by Mobius, not sent</span>
          {go('Look')}
        </button>
      </li>,
    ] : []),
    ...noReply.map((f) => (
      <li key={`noreply:${f.messageId}`} className="desk-row" data-kind="noreply">
        <button type="button" className="desk-open" aria-label={`Open ${f.subject || 'the message'}, no reply from ${waitingOn(f.to)}`} disabled={!f.sentId || !onOpenTarget} onClick={() => { if (f.sentId && onOpenTarget) onOpenTarget({ app: 'mail', id: f.sentId }); }}>
          <Icon app="mail" />
          <span className="desk-name">{f.subject || '(no subject)'}</span>
          <span className="desk-text">No reply from {waitingOn(f.to)}</span>
          {go('Open')}
        </button>
        <button type="button" className="desk-act" disabled={busy.has(f.messageId)} aria-label={`Stop waiting for a reply to ${f.subject || 'this message'}`} onClick={() => hold(f.messageId, () => follow.set(f.messageId, null))}>Stop waiting</button>
      </li>
    )),
    ...asks.map(itemRow),
  ];
  const day: ReactNode[] = [
    ...events.map((e) => (
      <li key={`event:${e.id}:${e.start}`}>
        <button type="button" className="desk-row" onClick={() => (onOpenTarget ? onOpenTarget({ app: 'calendar', date: e.start.slice(0, 10), event: e.id }) : onOpenApp('calendar'))}>
          <Icon app="calendar" />
          <span className="desk-name">{e.title || 'Event'}</span>
          <span className="desk-text">{e.location || 'Calendar'}</span>
          <span className="desk-when">{eventWhen(e, now)}</span>
          {go('Open')}
        </button>
      </li>
    )),
    ...due.map(itemRow),
  ];
  const quiet = needs.length === 0 && day.length === 0 && working.length === 0;
  return (
    <section className="desk" aria-label="Desk" data-part={partOfDay(now.getHours())}>
      {/* Said whether or not the Inbox is still shown: clearing its last row takes the Inbox away. */}
      <span className="sr-only" role="status">{said}</span>
      {space ? (
        <div className="desk-space" role="group" aria-label={space.info.name}>
          <header className="desk-hello">
            <h2 className="greeting">{space.info.name}</h2>
            <div className="space-line">
              {space.info.line && <span className="desk-space-line" data-late={space.info.late || undefined}>{space.info.line}</span>}
              {space.tools}
              <button type="button" className="link-btn desk-space-leave" title="Home for everything, not this space alone" onClick={space.onLeave}>{elsewhere > 0 ? `Show everything, ${elsewhere} more waiting` : 'Show everything'}</button>
            </div>
            {starters}
          </header>
          {space.ways?.view}
          {!space.ways?.open && space.cards}
        </div>
      ) : (
      <header className="desk-hello">
        <h2 className="greeting">{homeGreeting(now)}</h2>
        <p className="desk-title">{longDateLabel(now, { year: false })}{quiet && <span><span aria-hidden="true"> · </span>{homeQuiet(rows)}</span>}</p>
        {starters}
      </header>
      )}
      {!space && foresight && <Foresight {...foresight} />}
      {!space && pinned}
      {space?.ways?.open ? null : space ? (
        <div className="space-pair" data-one={(needs.length + day.length === 0) !== (space.coming.length === 0) || undefined}>
          {needs.length + day.length > 0 && <Group label="Needs you" rows={[...needs, ...day]} onKeyDown={(e) => inboxKeys(e, act)} />}
          {space.coming.length > 0 && <Group label="Coming up" rows={space.coming.map((c) => (
            <li key={c.key}>
              <button type="button" className="desk-row" onClick={() => onOpenTarget?.(c.target)}>
                <Icon app={c.app} />
                <span className="desk-name">{c.name}</span>
                <span className="desk-text">{c.text}</span>
                <span className="desk-when">{aheadLabel(c.at, c.timed, now)}</span>
                {go('Open')}
              </button>
            </li>
          ))} />}
        </div>
      ) : <>
        {needs.length > 0 && <Group label="Needs you" rows={needs} onKeyDown={(e) => inboxKeys(e, act)} />}
        {day.length > 0 && <Group label="Today" rows={day} onKeyDown={(e) => inboxKeys(e, act)} />}
      </>}
      {setAside.length > 0 && (
        <div className="desk-group desk-aside" role="group" aria-label="Set aside">
          <button type="button" className="btn link desk-later-toggle" aria-expanded={showLater} aria-controls={showLater ? 'desk-set-aside' : undefined} onClick={() => setShowLater((v) => !v)}>
            {showLater ? 'Hide what is set aside' : `${setAside.length} set aside for later`}
          </button>
          {showLater && (
            <ul id="desk-set-aside" className="desk-rows" aria-label="Set aside for later">
              {setAside.map((item) => (
                <li key={item.key} className="desk-row" data-later>
                  <button type="button" className="desk-open" aria-label={`${item.name}, back ${whenLabel(new Date(item.until), now).replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())}`} onClick={() => inbox?.onOpen(item)}>
                    <Icon app={item.app} />
                    <span className="desk-name">{item.name}</span>
                    <span className="desk-text">Back {whenLabel(new Date(item.until), now).replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())}</span>
                    {go(item.go)}
                  </button>
                  <button type="button" className="desk-act" aria-label={`Bring back ${item.name}`} onClick={() => kept.back(item.key)}>Bring back</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {working.length > 0 && (
        <div className="desk-group" role="group" aria-label="Working">
          <h3 className="desk-head">Working</h3>
          <ul className="desk-rows">
            {working.map((c, i) => (
              <li key={c.id} className="desk-row" data-working aria-label={`${name(c)}: Mobius is working`}>
                <button type="button" className="desk-open" aria-label={`Open ${name(c)}`} onClick={() => onOpenConversation(c.id)}>
                  <Icon app="agent" />
                  <span className="desk-name">{name(c)}</span>
                  <span className="desk-text" role="status">{progress?.[c.id] ?? (i === 0 && activity && !activity.needsYou ? `${activity.label}${activity.step ? ` · step ${activity.step.done + 1} of ${activity.step.total}` : ''}` : 'Working')}</span>
                  {go('Open')}
                </button>
                <button type="button" className="desk-act" disabled={busy.has(c.id)} aria-label={`Stop ${name(c)}`} onClick={() => hold(c.id, () => window.mobius.agent.cancel(c.id))}>Stop</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!space?.ways?.open && space?.more}
      {!space && start}
      {!space && connect && (connect.mail || connect.calendar) && (
        <div className="desk-group" role="group" aria-label="Get started">
          <h3 className="desk-head">Get started</h3>
          <ul className="desk-rows">
            <li className="desk-row" data-connect>
              <Icon app={connect.mail ? 'mail' : 'calendar'} />
              <span className="desk-stack">
                <span className="desk-name">{connect.mail && connect.calendar ? 'Connect your mail and calendar' : connect.mail ? 'Connect your mail' : 'Connect your calendar'}</span>
                <span className="desk-sub">{start ? 'Read, answer and plan here, beside your other work.' : 'Mobius can then plan around your real days.'}</span>
              </span>
              {connect.mail && <button type="button" className="desk-act" data-primary onClick={connect.onMail}>Add mail</button>}
              {connect.calendar && <button type="button" className="desk-act" {...(connect.mail ? {} : { 'data-primary': true })} onClick={connect.onCalendar}>Add calendar</button>}
            </li>
          </ul>
        </div>
      )}
      {moved && !space && (
        <div className="desk-group desk-moved" role="group" aria-label="Projects are spaces now">
          <h3 className="desk-head">Projects are spaces now</h3>
          <ul className="desk-rows">
            <li className="desk-row" data-connect>
              <Icon app="tasks" />
              <span className="desk-stack">
                <span className="desk-name">{moved.spaces === 1 ? 'Your project is a space' : `Your ${moved.spaces} projects are spaces`}, chosen at the top of the list on the left</span>
                <span className="desk-sub">Choose it to see its chats, links and files on Home. Its goal and milestones are in Tasks, and its name and rules in Space settings. The timeline is gone.</span>
              </span>
              <button type="button" className="desk-act" data-primary onClick={moved.onShow}>Show</button>
              <button type="button" className="desk-act" onClick={moved.onDismiss}>Got it</button>
            </li>
          </ul>
        </div>
      )}
      {apps.length > 0 && (
        <Group label="In your apps" rows={apps.map(({ app, item, about, text, more, target }) => (
          <li key={app}>
            <button type="button" className="desk-row" onClick={() => (target && onOpenTarget ? onOpenTarget(target) : onOpenApp(app))}>
              <Icon app={app} />
              <span className="desk-name" title={item}>{item ?? appName(app)}</span>
              {item && <span className="desk-text" title={about}>{about ?? appName(app)}</span>}
              <span className="desk-when">{text}{more && <span className="desk-more">{more}</span>}</span>
              {go('Open')}
            </button>
          </li>
        ))} />
      )}
      {resume.length > 0 && (
        <Group label="Continue" short={3} rows={resume.map((r) => (
          <li key={`${r.app}:${r.ref}`}>
            <button type="button" className="desk-row" onClick={() => onOpenRecent?.(r)}>
              <Icon app={r.app} />
              <span className="desk-name">{r.label}</span>
              <span className="desk-text">{appName(r.app)}</span>
              <span className="desk-when">{agoLabel(r.at, now)}</span>
              {go('Open')}
            </button>
          </li>
        ))} />
      )}
      {next.length > 0 && (
        <Group label="Next" rows={next.map(({ schedule, at }) => (
          <li key={schedule.id}>
            <button type="button" className="desk-row" onClick={onOpenSchedules} disabled={!onOpenSchedules}>
              <svg viewBox="0 0 20 20" aria-hidden="true" className="desk-glyph"><circle cx="10" cy="10" r="6.5" /><path d="M10 6.5V10l2.5 1.6" /></svg>
              <span className="desk-name">{schedule.title}</span>
              <span className="desk-text">Mobius does this by itself</span>
              <span className="desk-when">{whenLabel(at, now)}</span>
              {go('Edit')}
            </button>
          </li>
        ))} />
      )}
    </section>
  );
}

/** Play on the morning brief: it reads it aloud with whoever is chosen to speak; pressed again, or Esc, it stops. */
function BriefPlay({ id, text }: { id: string; text: string }) {
  const { speech, speak, stop, dismiss } = useSpeech('page');
  const mine = speech.state !== 'idle' && speech.id === id;
  const loading = mine && speech.state === 'loading';
  const playing = mine && (speech.state === 'speaking' || loading);
  return (
    <>
      <button type="button" className="desk-act" data-primary aria-label={playing ? `Stop reading ${BRIEF_TITLE}` : `Play ${BRIEF_TITLE}`} aria-pressed={playing} aria-busy={loading || undefined} title={playing ? 'Stop (Esc)' : 'Read it aloud'} onClick={() => (playing ? stop() : void speak(id, text))}>
        {loading ? 'Getting the voice…' : playing ? 'Stop' : 'Play'}
      </button>
      {mine && speech.state === 'failed' && (
        <span className="listen-problem desk-brief-problem" role="alert">
          {speech.error}
          {speech.setup && <> <button type="button" className="link-btn" onClick={() => { dismiss(); window.dispatchEvent(new CustomEvent(OPEN_SPEAKING_SETTINGS)); }}>Set up speaking</button></>}
          <button type="button" className="link-btn" aria-label="Dismiss" onClick={dismiss}>×</button>
        </span>
      )}
    </>
  );
}
