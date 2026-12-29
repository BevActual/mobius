import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { Menu } from '../../ui';
import { foldWhile } from '../../common/basics/app-motion';
import { aheadLabel, eventWhen, upcoming, whenLabel } from '../../common/time/home-view';
import { appName } from '../../apps';
import { restOfToday } from '../../apps/home/home-apps';
import { useSchedules } from '../../apps/home/home-state';
import { BRIEF_TITLE, briefLines } from '../../apps/home/brief';
import { PinnedView } from '../../apps/database/views/Views';
import { BriefPlay } from '../../apps/home/Home';
import { comingUp } from '../../common/work/projects-view';
import { progressText, type TaskProgress } from '../../apps/tasks/task-progress';
import { DeskIcon, DeskLook, Dots, hostOf, thingName } from './DeskParts';
import type { DeskThing } from './desk-view';
import type { DeskNeeds, Need } from './useDeskNeeds';
import type { DeskWindow } from './DeskLayer';

/** One piece of work Mobius has in hand. Today each is a chat; a job shared between helpers is one too. */
interface DeskJob { id: string; title: string; line: string; step?: { done: number; total: number } | null | undefined; open: () => void; stop: () => void }

const FIRST = 3;

/** Rows that fold after the first few. One row over is shown: a button that hides a single row saves nothing. */
function Few({ label, rows, first = FIRST }: { label: string; rows: readonly ReactNode[]; first?: number }) {
  const [all, setAll] = useState(false);
  const folds = rows.length > first + 1;
  return (
    <>
      <ul className="dk-rows">{folds && !all ? rows.slice(0, first) : rows}</ul>
      {folds && <button type="button" className="dk-quiet" aria-expanded={all} aria-label={all ? `Show fewer in ${label}` : `Show ${rows.length - first} more in ${label}`} onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show ${rows.length - first} more`}</button>}
    </>
  );
}

function NeedRow({ need, needs, done }: { need: Need; needs: DeskNeeds; done: () => void }) {
  const row = useRef<HTMLLIElement>(null);
  const act = () => void needs.hold(need.key, async () => {
    if (!need.here) { await need.act(); return; }
    await foldWhile(row.current, async () => { await need.act(); });
    done();
  });
  return (
    <li ref={row} className="dk-need" data-key={need.key}>
      <button type="button" className="dk-need-open" aria-label={`${need.title}: ${need.line}${need.space ? `, in ${need.space}` : ''}`} onClick={need.open}>
        <DeskIcon app={need.app} size={22} />
        <span className="dk-two"><b>{need.title}</b><span data-late={need.late || undefined}>{need.line}</span></span>
        {need.space && <span className="dk-from">{need.space}</span>}
      </button>
      {need.more.length > 0 && <Menu label={`More for ${need.title}`} align="end" entries={need.more} trigger={<button type="button" className="dk-dots" aria-label={`More for ${need.title}`}><Dots /></button>} />}
      <button type="button" className="dk-pill" disabled={needs.busy.has(need.key)} aria-label={`${need.verb}: ${need.title}`} onClick={act}>{need.verb}</button>
    </li>
  );
}

const PinMark = () => <svg className="dk-pin" viewBox="0 0 20 20" role="img" aria-label="Pinned"><path d="M7 3.500h6l-.7 5 2.200 2.500v1h-9v-1l2.200-2.500zM10 12v5" /></svg>;
/** The Browser's own number for the page a thing is, for its icon. */
const pageId = (thing: DeskThing): string => (thing.app === 'browser' && thing.ref ? (() => { try { return String((JSON.parse(thing.ref) as { tab?: unknown }).tab ?? ''); } catch { return ''; } })() : '');

/** What the answer over the Desk is about: those cards stay clear while the rest steps back. */
export const AboutContext = createContext<ReadonlySet<string>>(new Set());

/** A card that shows a thing and its name: the same one in both views. */
export function ThingCard({ thing, w, open, mark, children }: { thing: DeskThing; w: DeskWindow; open: () => void; mark?: ReactNode; children?: ReactNode }) {
  const about = useContext(AboutContext);
  const chat = thing.conversation ? w.conversation.list.find((c) => c.id === thing.conversation) : undefined;
  return (
    <div className="dk-thing" data-thing={thing.key} data-about={about.has(thing.key) || undefined}>
      <button type="button" className="dk-card" data-app={thing.app} aria-label={thingName(thing)} onClick={open}><DeskLook thing={thing} moved={chat?.updated_ms ?? 0} icon={w.pageIcons.get(pageId(thing))} /></button>
      <div className="dk-name"><DeskIcon app={thing.app} /><span title={thing.label}>{thing.label}</span>{thing.pinned && <PinMark />}{mark}{children}</div>
    </div>
  );
}

/** The same thing as one line, for a space with many open. */
export function ThingRow({ thing, w, open, mark, children }: { thing: DeskThing; w: DeskWindow; open: () => void; mark?: ReactNode; children?: ReactNode }) {
  const app = appName(thing.app);
  const where = thing.url !== undefined ? hostOf(thing.url) || app : thing.conversation ? 'Thread' : app;
  return (
    <div className="dk-line" data-thing={thing.key}>
      <button type="button" className="dk-line-open" aria-label={thingName(thing)} onClick={open}>
        {thing.app === 'browser' && w.pageIcons.get(pageId(thing)) ? <img src={w.pageIcons.get(pageId(thing))} alt="" /> : <DeskIcon app={thing.app} size={22} />}
        <b title={thing.label}>{thing.label || app}</b>{thing.pinned && <PinMark />}{thing.label !== where && <span>{where}</span>}
      </button>
      {mark}{children}
    </div>
  );
}

/** The Overview: what needs the person, what is ahead, what Mobius is doing, what to go on with, and the one thing Mobius made for them. */
export function DeskOverview({ w, space, needs, carry, open, now }: { w: DeskWindow; space: string; needs: DeskNeeds; carry: readonly DeskThing[]; open: (t: DeskThing) => void; now: Date }) {
  const { calendar, tasks, conversation, ahead, openTarget, spaceInfo, taskProgress, activity, openSettingsAt } = w;
  const [aside, setAside] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  // The row that was acted on has gone: the keys go on from the first that waits.
  const next = () => setTimeout(() => { if (document.activeElement === document.body) (page.current?.querySelector<HTMLElement>('.dk-need-open') ?? document.querySelector<HTMLElement>('.dk-field input'))?.focus(); }, 0);

  const showing = (e: { calendar: string }) => !calendar.hidden.has(e.calendar);
  const events = space ? [] : restOfToday(calendar.events.filter(showing), now).filter((e) => !needs.invited.has(`invite:${e.id}:${e.start}`));
  const coming = space && spaceInfo ? comingUp(spaceInfo, tasks.all[spaceInfo.list ?? ''] ?? [], ahead.filter(showing), now) : [];
  const day = [
    ...events.map((e) => (
      <li key={`${e.id}:${e.start}`}><button type="button" className="dk-time" onClick={() => openTarget({ app: 'calendar', date: e.start.slice(0, 10), event: e.id })}>
        <span>{eventWhen(e, now)}</span><span className="dk-two"><b>{e.title || 'Event'}</b>{e.location && <span>{e.location}</span>}</span>
      </button></li>
    )),
    ...coming.map((c) => (
      <li key={c.key}><button type="button" className="dk-time" onClick={() => openTarget(c.target)}>
        <span>{aheadLabel(c.at, c.timed, now)}</span><span className="dk-two"><b>{c.name}</b>{c.text && <span>{c.text}</span>}</span>
      </button></li>
    )),
    ...needs.due.map((t) => (
      <li key={t.key} className="dk-due" data-key={t.key}>
        <button type="button" className="dk-tick" disabled={needs.busy.has(t.key)} aria-label={`Complete ${t.title}`} title="Tick it off" onClick={(e) => { const row = e.currentTarget.closest('li'); void needs.hold(t.key, () => foldWhile(row, async () => { await t.act(); })).then(next); }} />
        <button type="button" className="dk-time" onClick={t.open}><span className="dk-two"><b>{t.title}</b><span data-late={t.late || undefined}>{t.line}</span></span></button>
        <Menu label={`More for ${t.title}`} align="end" entries={t.more} trigger={<button type="button" className="dk-dots" aria-label={`More for ${t.title}`}><Dots /></button>} />
      </li>
    )),
  ];

  const mine = (id: string) => !space || !!spaceInfo?.threads.includes(id);
  const working = conversation.list.filter((c) => c.activity === 'working' && c.waiting === 0 && mine(c.id));
  const planned = upcoming(useSchedules(), now);
  const jobs = working.map((c): DeskJob => {
    const p = taskProgress[c.id] ?? (c.id === conversation.state.conversation && activity && !activity.needsYou ? activity : undefined);
    const title = c.title.trim() || 'New thread';
    return { id: c.id, title, line: p ? ('calls' in p ? progressText(p as TaskProgress) : p.label) : 'Working', step: p?.step, open: () => conversation.select(c.id), stop: () => void window.mobius.agent.cancel(c.id) };
  });
  const doing = jobs.map((j) => (
    <li key={j.id} className="dk-work">
      <button type="button" className="dk-work-open" onClick={j.open}><b>{j.title}</b><span role="status">{j.line}</span></button>
      <button type="button" className="dk-dots dk-stop" aria-label={`Stop ${j.title}`} title="Stop" onClick={j.stop}><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="6" width="8" height="8" rx="1.5" /></svg></button>
      {j.step && <span className="dk-done" aria-hidden="true"><span style={{ width: `${Math.round((j.step.done / Math.max(1, j.step.total)) * 100)}%` }} /></span>}
    </li>
  ));
  const later = space ? [] : planned.map(({ schedule, at }) => (
    <li key={schedule.id}><button type="button" className="dk-time" onClick={() => openSettingsAt('schedules')}><span className="dk-two"><b>{schedule.title}</b><span>{whenLabel(at, now)}</span></span></button></li>
  ));
  const mobius = doing.length > 0 ? { head: 'Mobius is working on', rows: doing } : later.length > 0 ? { head: 'Mobius does next', rows: later } : null;
  const { brief } = needs;
  return (
    <div className="dk-overview" ref={page}>
      <section className="dk-panel dk-needs" data-fades aria-label="Needs you">
        <h2>Needs you</h2>
        {needs.needs.length > 0 ? <Few label="Needs you" rows={needs.needs.map((n) => <NeedRow key={n.key} need={n} needs={needs} done={next} />)} /> : <p className="dk-none">Nothing is waiting for you.</p>}
        {needs.aways.length > 0 && <button type="button" className="dk-quiet" aria-expanded={aside} onClick={() => setAside((v) => !v)}>{aside ? 'Hide what is set aside' : `${needs.aways.length} set aside for later`}</button>}
        {aside && needs.aways.length > 0 && <ul className="dk-rows" aria-label="Set aside for later">{needs.aways.map((n) => <NeedRow key={n.key} need={n} needs={needs} done={next} />)}</ul>}
      </section>
      <section className="dk-panel dk-day" data-fades data-wide={!mobius || undefined} aria-label={space ? 'Coming up' : 'Today'}>
        <h2>{space ? 'Coming up' : 'Today'}</h2>
        {day.length > 0 ? <Few label={space ? 'Coming up' : 'Today'} rows={day} /> : <p className="dk-none">{space ? 'Nothing is planned.' : 'Nothing more today.'}</p>}
      </section>
      {mobius && <section className="dk-panel dk-doing" data-fades aria-label={mobius.head}><h2>{mobius.head}</h2><Few label={mobius.head} rows={mobius.rows} /></section>}
      {carry.length > 0 && (
        <section className="dk-carry" data-wide={!brief || undefined} aria-label="Carry on">
          <h2>Carry on</h2>
          <div className="dk-carry-cards">{carry.slice(0, brief ? 3 : 4).map((t) => <ThingCard key={t.key} thing={t} w={w} open={() => open(t)} />)}</div>
        </section>
      )}
      {brief && (
        <section className="dk-made" data-fades aria-label="Made for you">
          <h2>Made for you</h2>
          <div className="dk-panel">
            <h3><button type="button" onClick={() => needs.openRun(brief)}>{BRIEF_TITLE}</button></h3>
            <ul>{briefLines(brief.text!, 5).map((line, i) => <li key={i}>{line}</li>)}</ul>
            <div className="dk-made-foot"><BriefPlay id={`brief:${brief.conversation}`} text={brief.text!} /><button type="button" className="dk-pill" aria-label={`Done with ${BRIEF_TITLE}`} onClick={() => w.handoffs.drop(brief.conversation)}>Done</button></div>
          </div>
        </section>
      )}
      {!space && w.homeView && <section className="dk-pinned" data-fades aria-label="Pinned view"><PinnedView path={w.homeView} apps={w.viewApps} onOpen={w.openViewTarget} onOpenView={(path, title) => { w.openApp('views'); void w.views.open(path, title); }} /></section>}
    </div>
  );
}
