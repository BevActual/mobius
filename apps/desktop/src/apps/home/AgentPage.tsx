import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ServerJobsList, useServerJobs } from '../../mobius/server-jobs';
import { MAIN_BOT_ID, MAX_BOT_INSTRUCTIONS, MAX_BOT_NAME, MAX_MAIL_FROM, botOfConversation, type Bot, type BotDraft, type BotResult, type ConversationInfo, type ScheduleInfo, type WatchInfo } from '@mobius/shared';
import { describeWhen } from '../../settings/Schedules';
import { relativeTime } from '../../common/time/relative-time';
import { dateTimeLabel } from '../../common/time/dates';
import './activity.css';
import { agentSchedules, mayTouch, modelChoices } from './bot-view';
import { loadApply, permissionOf } from '../../mobius/chat-mode';
import { DotCharacter, Segmented, Select, TimeField, type CharacterState } from '../../ui';
import { going, useWatches } from '../../common/watch/watches';
import { isoDay } from '../../common/time/calendar-view';
import { usePreferences } from '../../common/basics/usePreferences';
import './agents.css';

const STARTS = [{ value: 'ask', label: 'When you ask' }, { value: 'schedule', label: 'On a schedule' }, { value: 'mail', label: 'When mail comes' }, { value: 'watch', label: 'When something happens' }] as const;
type Starts = (typeof STARTS)[number]['value'];
const DAYS = [{ value: 'weekdays', label: 'Weekdays' }, { value: 'daily', label: 'Every day' }] as const;
/** What else an agent can start on, each with the one thing it needs to know. */
const HAPPENS = [
  { value: 'file', label: 'A file arrives in a folder', ask: 'Folder', hint: 'Downloads', made: (v: string) => ({ kind: 'file', folder: v, title: `A file arrives in ${v}` }) },
  { value: 'page', label: 'A web page changes', ask: 'Address', hint: 'https://', made: (v: string) => ({ kind: 'page', url: /^https?:/i.test(v) ? v : `https://${v}`, title: `${v.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0]} changes` }) },
  { value: 'row', label: 'A row is added to a workbook', ask: 'Workbook', hint: 'Orders', made: (v: string) => ({ kind: 'row', workbook: v, title: `A row is added to ${v}` }) },
  { value: 'event', label: 'A meeting ends', ask: 'Words in its name', hint: 'Client call', made: (v: string) => ({ kind: 'event', about: v, after: true, title: `${v} ends` }) },
] as const;
/** A schedule's "HH:MM" as minutes since midnight, and back. */
const minutesOfClock = (clock: string): number | null => { const m = /^(\d{1,2}):(\d{2})$/.exec(clock); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const clockOfMinutes = (minutes: number): string => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** What the Agents page shows: one agent (and whether it is being changed), or a new one being made. */
export type AgentView = { kind: 'show'; id: string; editing?: boolean } | { kind: 'new'; draft: BotDraft };

export const EMPTY_DRAFT: BotDraft = { name: '', instructions: '', model: '' };

/** The models Mobius can use, by name, for the Model field's suggestions. Empty until they are read, or if they cannot be. */
function useModelNames(): string[] {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    const providers = window.mobius.providers;
    const read = providers
      ? providers.catalog().then((catalog) => modelChoices(catalog))
      : window.mobius.agent.models().then((r) => (r.ok && Array.isArray(r.models) ? r.models : []));
    void read.then((list) => live && setNames(list), () => undefined);
    return () => { live = false; };
  }, []);
  return names;
}

/** The schedules there are, kept current. */
export function useSchedules(): ScheduleInfo[] {
  const [list, setList] = useState<ScheduleInfo[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => void window.mobius.schedules?.list().then((l) => live && setList(l)).catch(() => undefined);
    load();
    const off = window.mobius.schedules?.onChange(load);
    return () => { live = false; off?.(); };
  }, []);
  return list;
}

/** Making or changing an agent: its name, instructions, model, how it starts, and what it may touch. */
export function BotForm({ initial, submitLabel, onSubmit, onSaved, onCancel, onOpenSafety }: { initial: BotDraft; submitLabel: string; onSubmit: (draft: BotDraft) => Promise<BotResult<{ bot: Bot }>>; onSaved: (bot: Bot) => void; onCancel: () => void; onOpenSafety?: () => void }) {
  const [draft, setDraft] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // How it starts: when you ask, or also at a time of day (a schedule, as in Settings › Schedules), or when mail comes
  // from someone it looks out for (then it works on that mail on its own, and its result lands on the Desk's Inbox).
  const [starts, setStarts] = useState<Starts>(initial.mailFrom ? 'mail' : 'ask');
  const [time, setTime] = useState('08:00');
  const [days, setDays] = useState<'weekdays' | 'daily'>('weekdays');
  const [happens, setHappens] = useState<(typeof HAPPENS)[number]['value']>('file'), [thing, setThing] = useState('');
  const on = HAPPENS.find((h) => h.value === happens)!;
  const made = useRef<Bot | null>(null);
  const preferences = usePreferences();
  const models = useModelNames();
  const canSchedule = submitLabel === 'Create' && window.mobius.schedules !== undefined;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    // One that was made while what starts it could not be: trying again makes no second one.
    const saved = made.current ? { ok: true as const, bot: made.current } : await onSubmit({ ...draft, mailFrom: starts === 'mail' ? (draft.mailFrom ?? '').trim() : '' });
    if (!saved.ok) { setProblem(saved.error); setSaving(false); return; }
    if (canSchedule) made.current = saved.bot;
    if (canSchedule && starts === 'schedule') {
      // The schedule runs as this agent: its instructions and model.
      const set = await window.mobius.schedules!.add({ title: draft.name.trim(), prompt: draft.instructions.trim() || draft.name.trim(), time, days: days === 'daily' ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5], enabled: true, bot: saved.bot.id }).catch(() => null);
      if (!set || !set.ok) { setProblem(set && !set.ok ? set.error : 'The agent was made, but its schedule was not.'); setSaving(false); return; }
    }
    if (canSchedule && starts === 'watch') {
      const set = await window.mobius.watches!.add({ ...on.made(thing.trim()), each_time: true, until: isoDay(new Date(Date.now() + 365 * 86_400_000)), then: draft.instructions.trim() || draft.name.trim(), bot: saved.bot.id }).catch(() => null);
      if (!set?.ok) { setProblem(`The agent was made, but it can’t start on that: ${set?.error ?? 'it could not be looked at.'}`); setSaving(false); return; }
    }
    setSaving(false);
    onSaved(saved.bot);
  };
  return (
    <form className="botform" aria-label={submitLabel === 'Create' ? 'New agent' : 'Edit agent'} onSubmit={submit} onKeyDown={(event) => event.key === 'Escape' && onCancel()}>
      <label>Name<input type="text" value={draft.name} maxLength={MAX_BOT_NAME} autoFocus placeholder="Weekly summary" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <label>Instructions<textarea rows={5} value={draft.instructions} maxLength={MAX_BOT_INSTRUCTIONS} placeholder="How this agent should behave. Added to the usual instructions." onChange={(e) => setDraft({ ...draft, instructions: e.target.value })} /></label>
      <label>Model
        <input type="text" list="agent-models" value={draft.model} spellCheck={false} placeholder="The one in settings" onChange={(e) => setDraft({ ...draft, model: e.target.value })} />
        <datalist id="agent-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
      </label>
      {(
        <div className="botform-starts" role="group" aria-label="How it starts">
          <span className="botform-label">How it starts</span>
          <Segmented label="How it starts" value={starts} choices={canSchedule || starts === 'schedule' ? STARTS : STARTS.filter((c) => c.value !== 'schedule' && c.value !== 'watch')} onChange={setStarts} />
          {starts !== 'ask' && <span className="botform-hint">It still starts whenever you ask, too.</span>}
          {starts === 'mail' && (
            <label className="botform-when">From
              <input type="text" value={draft.mailFrom ?? ''} maxLength={MAX_MAIL_FROM} spellCheck={false} placeholder="An address or a name, such as billing@ or Acme" onChange={(e) => setDraft({ ...draft, mailFrom: e.target.value })} />
            </label>
          )}
          {starts === 'mail' && <span className="botform-hint">When mail from them comes in, it reads it and does what its instructions say. What it changes waits for you on the Desk, and it never sends anything without asking.</span>}
          {starts === 'watch' && (
            <span className="botform-when">
              <Select label="What happens" hideLabel value={happens} choices={HAPPENS.map(({ value, label }) => ({ value, label }))} onChange={(v) => setHappens(v as typeof happens)} />
              <input type="text" aria-label={on.ask} value={thing} maxLength={300} spellCheck={false} placeholder={on.hint} onChange={(e) => setThing(e.target.value)} />
            </span>
          )}
          {starts === 'watch' && <span className="botform-hint">What it changes waits for you on the Desk, and it never sends anything without asking. For anything else, ask it in a thread: “when this happens, do that”.</span>}
          {starts === 'schedule' && (
            <span className="botform-when">
              <Segmented label="Which days" value={days} choices={DAYS} onChange={setDays} />
              <TimeField label="At" hideLabel placeholder="Time" value={minutesOfClock(time)} onChange={(m) => setTime(m === null ? '08:00' : clockOfMinutes(m))} />
            </span>
          )}
        </div>
      )}
      <p className="botform-touch"><b>What it may touch</b> {mayTouch(preferences.value.appAccess, permissionOf(preferences.value.approvalMode, loadApply()).name)}{' '}
        {onOpenSafety ? <button type="button" className="link-btn" onClick={onOpenSafety}>Change in What Mobius can do</button> : 'Change it in Settings › What Mobius can do.'}
      </p>
      {problem && <span className="field-error" role="alert">{problem}</span>}
      <span className="botform-actions">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn primary" disabled={saving || draft.name.trim() === '' || (starts === 'mail' && (draft.mailFrom ?? '').trim() === '') || (starts === 'watch' && thing.trim() === '')}>{submitLabel}</button>
      </span>
    </form>
  );
}

interface Props {
  view: AgentView;
  bots: Bot[];
  /** The agents are still being read: placeholder bars rather than an empty page. */
  loading?: boolean;
  conversations: ConversationInfo[];
  onShow: (view: AgentView) => void;
  onCreate: (draft: BotDraft) => Promise<BotResult<{ bot: Bot }>>;
  onUpdate: (id: string, draft: BotDraft) => Promise<BotResult<{ bot: Bot }>>;
  /** Start a new session with this agent. */
  onNewSession: (bot: string) => void;
  onOpenSession: (conversation: string) => void;
  onOpenSafety?: () => void;
  onOpenSchedules?: () => void;
}

/** When an agent runs, in words, for the toolbar's grey line and the When it runs section. */
export function agentWhen(bot: { id: string; name: string; mailFrom?: string }, schedules: readonly ScheduleInfo[], watches: readonly WatchInfo[] = []): string {
  if (bot.id === MAIN_BOT_ID) return 'When you ask';
  const runs = agentSchedules(bot, schedules);
  const parts = [
    ...runs.map((s) => `${describeWhen(s.days, s.time).replace(/^(Every day|Weekdays|Weekends)/, (m) => m.toLowerCase())}${s.enabled ? '' : ' (off)'}`),
    ...(bot.mailFrom ? [`when mail comes from ${bot.mailFrom}`] : []),
    ...going(watches).filter((w) => w.bot === bot.id).map((w) => `when this happens: ${w.title}${w.state === 'paused' ? ' (paused)' : ''}`),
  ];
  return parts.length === 0 ? 'When you ask' : `When you ask, and ${parts.join('; ')}`;
}

/**
 * One of an agent's runs, as a row of Activity: a mark while it waits on you or is working, the line icon, its title
 * with its state under it, and when it was last active at the trailing edge. Open opens the session.
 */
function RunRow({ c, onOpen }: { c: ConversationInfo; onOpen: (id: string) => void }) {
  const waiting = c.activity === 'needs_you' || c.waiting > 0;
  const state = waiting ? (c.waiting > 1 ? `${c.waiting} questions need your answer` : 'Needs your answer') : c.theirs ? 'You have control' : c.activity === 'working' ? 'Working…' : c.activity === 'failed' ? 'Failed' : 'Finished';
  return (
    <li className="act-row agent-run">
      <button type="button" className="act-main" onClick={() => onOpen(c.id)}>
        {/* Every run here is this agent's, so no face repeats on each row: the state's dot leads it. */}
        <span className="act-mark" data-state={waiting ? 'needs' : c.activity} aria-hidden="true" />
        <span className="act-text">
          <span className="act-what">{c.title || 'A session'}</span>
          <span className="act-sub" data-needs={waiting || undefined} data-failed={(!waiting && c.activity === 'failed') || undefined}>{state}</span>
        </span>
        <time className="act-time" dateTime={new Date(c.updated_ms).toISOString()} title={dateTimeLabel(c.updated_ms)}>{relativeTime(c.updated_ms, Date.now())}</time>
      </button>
    </li>
  );
}

/**
 * How an agent is, for its character (ui/DotCharacter): working while a session runs, waiting while one needs you,
 * failed when its newest run failed, otherwise idle. Sessions come newest first.
 */
export function characterState(sessions: readonly Pick<ConversationInfo, 'activity' | 'waiting'>[]): CharacterState {
  if (sessions.some((c) => c.activity === 'needs_you' || c.waiting > 0)) return 'waiting';
  if (sessions.some((c) => c.activity === 'working')) return 'working';
  return sessions[0]?.activity === 'failed' ? 'failed' : 'idle';
}

const STATE_WORDS: Partial<Record<CharacterState, string>> = { idle: 'Idle', working: 'Working', waiting: 'Needs you', failed: 'Its last run failed' };

/** One titled part of the page: a plain heading over its content, parts divided by hairlines (no cards). */
function Part({ title, action, children, label }: { title: string; action?: ReactNode; children: ReactNode; label?: string }) {
  return (
    <section className="agent-part" aria-label={label ?? title}>
      <h2 className="agent-part-title"><span>{title}</span>{action}</h2>
      {children}
    </section>
  );
}

/**
 * The Agents page: in the main area while the sidebar shows Agents. Its name and Run now are in the toolbar; the page is
 * plain parts between hairlines, as in Mail: what it does, when it runs, what it can use, and its recent runs.
 */
export function AgentPage({ view, bots, loading = false, conversations, onShow, onCreate, onUpdate, onNewSession, onOpenSession, onOpenSafety, onOpenSchedules }: Props) {
  const preferences = usePreferences();
  const schedules = useSchedules(), { watches } = useWatches();
  // Jobs sent to the person's runner, shown on Mobius's own page.
  const serverJobs = useServerJobs();
  if (view.kind === 'new') {
    return (
      <section className="agent-page" aria-label="New agent">
        <p className="agent-lede">Mobius with its own instructions, and its own model if you like.</p>
        <BotForm key={`new:${view.draft.name}`} initial={view.draft} submitLabel="Create" {...(onOpenSafety ? { onOpenSafety } : {})}
          onCancel={() => onShow({ kind: 'show', id: MAIN_BOT_ID })}
          onSubmit={onCreate} onSaved={(made) => onNewSession(made.id)} />
      </section>
    );
  }
  const bot = bots.find((b) => b.id === view.id) ?? bots.find((b) => b.id === MAIN_BOT_ID) ?? bots[0];
  if (!bot || loading) {
    return (
      <section className="agent-page" aria-label="Agents" aria-busy="true">
        <div className="agent-loading" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <span key={i} />)}</div>
      </section>
    );
  }
  const main = bot.id === MAIN_BOT_ID;
  const known = bots.map((b) => b.id);
  const sessions = conversations.filter((c) => botOfConversation(c.id, known) === bot.id).sort((a, b) => b.updated_ms - a.updated_ms);
  const runs = main ? [] : agentSchedules(bot, schedules);
  if (view.editing && !main) {
    return (
      <section className="agent-page" aria-label={`Edit ${bot.name}`}>
        <BotForm key={`edit:${bot.id}`} initial={{ name: bot.name, instructions: bot.instructions, model: bot.model, ...(bot.mailFrom ? { mailFrom: bot.mailFrom } : {}) }} submitLabel="Save" {...(onOpenSafety ? { onOpenSafety } : {})}
          onCancel={() => onShow({ kind: 'show', id: bot.id })}
          onSubmit={(draft) => onUpdate(bot.id, draft)} onSaved={() => onShow({ kind: 'show', id: bot.id })} />
      </section>
    );
  }
  return (
    <section className="agent-page" aria-label={bot.name}>
      <h1 className="agent-title">{bot.name}</h1>
      {!main && (() => {
        const state = characterState(sessions);
        return (
          <div className="agent-hero">
            <DotCharacter name={bot.name} state={state} size="large" />
            <span className="agent-hero-state" data-state={state}>{STATE_WORDS[state]}</span>
          </div>
        );
      })()}
      <Part title="What it does" action={!main && <button type="button" className="link-btn" onClick={() => onShow({ kind: 'show', id: bot.id, editing: true })}>Edit</button>}>
        {bot.instructions ? <p className="agent-text">{bot.instructions}</p> : <p className="agent-text agent-muted">{main ? 'Mobius’s usual instructions, with nothing added.' : 'Nothing added to the usual instructions yet.'}</p>}
        <p className="agent-meta">{bot.model ? `Uses ${bot.model}` : 'Uses the model in settings'}{main ? '. Built in.' : ''}</p>
      </Part>
      <Part title="When it runs" action={runs.length > 0 && onOpenSchedules && <button type="button" className="link-btn" onClick={onOpenSchedules}>Schedules</button>}>
        <p className="agent-text agent-when">{agentWhen(bot, schedules, watches)}</p>
      </Part>
      <Part title="What it can use" action={onOpenSafety && <button type="button" className="quiet-btn agent-go" onClick={onOpenSafety}>What Mobius can do<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 3 7.5 6 4.5 9" /></svg></button>}>
        <p className="agent-text">{mayTouch(preferences.value.appAccess, permissionOf(preferences.value.approvalMode, loadApply()).name)}</p>
      </Part>
      {main && <ServerJobsList jobs={serverJobs} />}
      {/* New session is the top bar's; with no runs yet, the empty line offers it too. */}
      <Part title="Recent runs" label="Recent runs">
        {sessions.length === 0 ? (
          <p className="agent-text agent-muted agent-empty">No runs yet.<button type="button" className="btn" onClick={() => onNewSession(bot.id)}>New session</button></p>
        ) : (
          <ul className="act-list" role="list" aria-label={`Sessions with ${bot.name}`}>
            {sessions.slice(0, 20).map((c) => <RunRow key={c.id} c={c} onOpen={onOpenSession} />)}
          </ul>
        )}
      </Part>
    </section>
  );
}
