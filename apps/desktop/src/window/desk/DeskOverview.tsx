import { createContext, useContext, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { MadeCard, MailMessage } from '@mobius/shared';
import { Menu, type MenuEntry } from '../../ui';
import { foldWhile } from '../../common/basics/app-motion';
import { aheadLabel, eventWhen, upcoming, whenLabel } from '../../common/time/home-view';
import { appName } from '../../apps';
import { restOfToday } from '../../apps/home/home-apps';
import { useSchedules } from '../../apps/home/home-state';
import { BRIEF_TITLE, briefLines } from '../../apps/home/brief';
import { DeskWidgets, useWidgets } from './DeskWidgets';
import type { useMadeSpot } from '../../common/made/useMadeSpot';
import { DeskAway } from './DeskAway';
import { DeskMade } from './DeskMade';
import { BriefPlay } from '../../apps/home/BriefPlay';
import { comingUp } from '../../common/work/projects-view';
import { DeskJobs, type DeskJob } from './DeskJobs';
import { Few } from './DeskFew';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { going, useWatches } from '../../common/watch/watches';
import { useGlide } from './desk-glide';
import { DeskIcon, DeskLook, Dots, hostOf, thingName } from './DeskParts';
import type { DeskThing } from './desk-view';
import { WATCHING } from '../../common/watch/open-told';
import type { DeskNeeds, Need } from './useDeskNeeds';
import type { DeskWindow } from './DeskLayer';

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
        <span className="dk-two"><b>{need.title}</b>{' '}<span data-late={need.late || undefined}>{need.line}</span></span>
        {need.space && <span className="dk-from">{need.space}</span>}
      </button>
      {need.more.length > 0 && <Menu label={`More for ${need.title}`} align="end" entries={need.more} trigger={<button type="button" className="dk-dots" aria-label={`More for ${need.title}`}><Dots /></button>} />}
      <button type="button" className="dk-pill" disabled={needs.busy.has(need.key)} aria-label={`${need.verb}: ${need.title}`} onClick={act}>{need.verb}</button>
    </li>
  );
}

/** Up and Down go through the rows as one list. Letters type into the field, as everywhere on the Desk. */
function upAndDown(e: KeyboardEvent<HTMLElement>) {
  if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.altKey || e.ctrlKey || e.metaKey) return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('.dk-need-open')], at = rows.findIndex((r) => r === document.activeElement);
  if (at < 0) return;
  e.preventDefault();
  rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
}

const PinMark = () => <svg className="dk-pin" viewBox="0 0 20 20" role="img" aria-label="Pinned"><path d="M7 3.500h6l-.7 5 2.200 2.500v1h-9v-1l2.200-2.500zM10 12v5" /></svg>;
/** The Browser's own number for the page a thing is, for its icon. */
const pageId = (thing: DeskThing): string => (thing.app === 'browser' && thing.ref ? (() => { try { return String((JSON.parse(thing.ref) as { tab?: unknown }).tab ?? ''); } catch { return ''; } })() : '');

/** What the answer over the Desk is about: those cards stay clear while the rest steps back. */
export const AboutContext = createContext<ReadonlySet<string>>(new Set());

const NONE: readonly MailMessage[] = [];
/** Unread mail from people, newest first: what Mail's card is about. */
const newMail = (all: readonly MailMessage[]) => all.filter((m) => m.box === 'inbox' && !m.seen && !m.archived && !m.trashed && !m.laterMs && m.category === 'primary').sort((a, b) => b.dateMs - a.dateMs);
const MailNews = ({ mail }: { mail: readonly MailMessage[] }) => (
  <span className="dk-words"><b>{mail.length} unread</b>{mail.slice(0, 2).map((m) => <span key={m.id} data-lines="2">{m.from.name || m.from.email}: {m.subject || 'No subject'}</span>)}</span>
);

/** A card that shows a thing and its name: the same one in both views. */
export function ThingCard({ thing, w, open, small, mark, children }: { thing: DeskThing; w: DeskWindow; open: () => void; /** A small picture with the name beside it. */ small?: boolean; mark?: ReactNode; children?: ReactNode }) {
  const about = useContext(AboutContext);
  const chat = thing.conversation ? w.conversation.list.find((c) => c.id === thing.conversation) : undefined;
  const unread = thing.app === 'mail' && !thing.ref ? newMail(w.inbox) : NONE;
  if (small) {
    const where = thing.url !== undefined ? hostOf(thing.url) || appName(thing.app) : thing.conversation ? 'Thread' : appName(thing.app);
    return (
      <div className="dk-thing" data-glide={`thing:${thing.key}`} data-thing={thing.key} data-about={about.has(thing.key) || undefined}>
        <button type="button" className="dk-card" data-app={thing.app} aria-label={thingName(thing)} onClick={open}>{thing.path ? <DeskLook thing={thing} /> : <span className="dk-web"><DeskIcon app={thing.app} size={28} /></span>}</button>
        <span className="dk-two"><b title={thing.label}>{thing.label || where}</b>{(thing.label !== where || thing.space) && <span title={thing.space}>{thing.label === where ? thing.space : thing.space ? `${where} · ${thing.space}` : where}</span>}</span>
      </div>
    );
  }
  return (
    <div className="dk-thing" data-glide={`thing:${thing.key}`} data-thing={thing.key} data-about={about.has(thing.key) || undefined}>
      <button type="button" className="dk-card" data-app={thing.app} aria-label={thingName(thing)} onClick={open}>{unread.length > 0 && thing.writing === undefined ? <MailNews mail={unread} /> : <DeskLook thing={thing} moved={chat?.updated_ms ?? 0} icon={w.pageIcons.get(pageId(thing))} />}</button>
      <div className="dk-name"><DeskIcon app={thing.app} /><span title={thing.label}>{thing.label}</span>{thing.pinned && <PinMark />}{thing.space && <em className="dk-from" title={thing.space}>{thing.space}</em>}{thing.away && <em className="dk-from">Own window</em>}{mark}{children}</div>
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
        <b title={thing.label}>{thing.label || app}</b>{thing.pinned && <PinMark />}{thing.label !== where && <span>{where}</span>}{thing.away && <span>Own window</span>}
      </button>
      {mark}{children}
    </div>
  );
}

/** The Overview: what needs the person, what is ahead, what Mobius is doing, what to go on with, and the one thing Mobius made for them. */
export function DeskOverview({ w, space, needs, carry, made, widgets, add, open, onSay, now }: { w: DeskWindow; space: string; needs: DeskNeeds; carry: readonly DeskThing[]; /** The card Mobius made, waiting in the spot. */ made: ReturnType<typeof useMadeSpot>; /** The view with this space's widgets. */ widgets: string | null; /** What can be added to them. */ add: readonly MenuEntry[]; open: (t: DeskThing) => void; /** Asks here with a made card's button, the card going along. */ onSay: (words: string, card: MadeCard) => void; now: Date }) {
  const { calendar, tasks, conversation, ahead, openTarget, spaceInfo, taskProgress, activity, openSettingsAt, cardsDue } = w;
  const [aside, setAside] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  useGlide(page, space);
  // The row that was acted on has gone: the keys go on from the first that waits.
  const next = () => setTimeout(() => { if (document.activeElement === document.body) (page.current?.querySelector<HTMLElement>('.dk-need-open') ?? document.querySelector<HTMLElement>('.dk-field input'))?.focus(); }, 0);

  const watching = going(useWatches().watches);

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
    ...(!space && cardsDue && cardsDue.count > 0 ? [
      <li key="cards"><button type="button" className="dk-time" onClick={() => { const d = cardsDue.deck; if (d) openTarget({ app: 'cards', path: d.path, title: d.title }); else w.openApp('cards'); }}>
        <span className="dk-two"><b>{cardsDue.count === 1 ? '1 card' : `${cardsDue.count} cards`} to study</b>{cardsDue.deck && <span>{cardsDue.deck.title}</span>}</span>
      </button></li>] : []),
    ...needs.due.map((t) => (
      <li key={t.key} className="dk-due" data-key={t.key}>
        <button type="button" className="dk-tick" disabled={needs.busy.has(t.key)} aria-label={`Complete ${t.title}`} title="Tick it off" onClick={(e) => { const row = e.currentTarget.closest('li'); void needs.hold(t.key, () => foldWhile(row, async () => { await t.act(); })).then(next); }} />
        <button type="button" className="dk-time" onClick={t.open}><span className="dk-two"><b>{t.title}</b><span data-late={t.late || undefined}>{t.line}</span></span></button>
        <Menu label={`More for ${t.title}`} align="end" entries={t.more} trigger={<button type="button" className="dk-dots" aria-label={`More for ${t.title}`}><Dots /></button>} />
      </li>
    )),
  ];

  // One of the person's agents asked from a thread of the space works in a thread of its own, which is the space's too.
  const mine = (id: string) => !space || !!spaceInfo?.threads.includes(id) || !!spaceInfo?.sides?.some((s) => s.conversation === id);
  const working = conversation.list.filter((c) => c.activity === 'working' && c.waiting === 0 && mine(c.id));
  const planned = upcoming(useSchedules(), now);
  const jobs = working.map((c): DeskJob => ({ id: c.id, title: c.title.trim() || 'New thread', space: space ? undefined : w.projects.list.find((p) => p.threads.includes(c.id))?.name, progress: taskProgress[c.id] ?? (c.id === conversation.state.conversation && activity && !activity.needsYou ? { ...activity, calls: 0 } : undefined) }));
  const later = (space ? [] : planned).map(({ schedule, at }) => (
    <li key={schedule.id}><button type="button" className="dk-time" onClick={() => openSettingsAt('schedules')}><span className="dk-two"><b>{schedule.title}</b><span>{whenLabel(at, now)}</span></span></button></li>
  ));
  const mobius = jobs.length > 0 || later.length > 0;
  const { brief } = needs;
  // What happened while they were away has the brief's place, with the brief a press away.
  const away = needs.away.shown.length > 0, [briefToo, setBriefToo] = useState(false);
  const spot = away || !!brief || !!made.spot;
  // With widgets, what to go on with is one line of small pictures under them. While a space's own are first read there is
  // the line already; the first one kept in a space brings it once it is there.
  const kept = useWidgets(widgets), had = useRef({ space, some: widgets !== null });
  if (had.current.space !== space) had.current = { space, some: widgets !== null };
  const line = kept.tiles.length > 0 || (kept.loading && had.current.some);
  const carryOn = carry.length > 0 && (
    <section key="carry" className="dk-carry" data-wide={!spot || line || undefined} data-line={line || undefined} aria-label="Carry on">
      <h2 data-glide="carry">Carry on</h2>
      <div className="dk-carry-cards">{carry.slice(0, spot && !line ? 3 : 4).map((t) => <ThingCard key={t.key} thing={t} w={w} small={line} open={() => open(t)} />)}</div>
    </section>
  );
  // Named, so each stays the same thing on the page when they change places.
  const madeHere = spot && (
    <section key="made" className="dk-made" data-fades aria-label="Made for you">
        <h2 data-glide="made-head">Made for you</h2>
        {away && <DeskAway needs={needs} brief={brief && { name: BRIEF_TITLE, shown: briefToo, show: () => setBriefToo(true) }} />}
        {brief && (!away || briefToo) && <div className="dk-panel" data-glide="brief">
          <h3><button type="button" onClick={() => needs.openRun(brief)}>{BRIEF_TITLE}</button></h3>
          <ul>{briefLines(brief.text!, 5).map((line, i) => <li key={i}>{line}</li>)}</ul>
          <div className="dk-made-foot"><BriefPlay id={`brief:${brief.conversation}`} text={brief.text!} /><button type="button" className="dk-pill" aria-label={`Done with ${BRIEF_TITLE}`} onClick={() => w.handoffs.drop(brief.conversation)}>Done</button></div>
        </div>}
        <DeskMade made={made} name={spaceInfo?.name ?? 'Widgets'} needs={needs} onSay={onSay} onProblem={w.setToast} />
      </section>
  );
  return (
    <div className="dk-overview" ref={page}>
      <section className="dk-panel dk-needs" data-glide="needs" data-fades aria-label="Needs you" onKeyDown={upAndDown}>
        <h2>Needs you</h2>
        {needs.needs.length > 0 ? <Few label="Needs you" rows={needs.needs.map((n) => <NeedRow key={n.key} need={n} needs={needs} done={next} />)} /> : <p className="dk-none">Nothing is waiting for you.</p>}
        {needs.aways.length > 0 && <button type="button" className="dk-quiet" aria-expanded={aside} onClick={() => setAside((v) => !v)}>{aside ? 'Hide what is set aside' : `${needs.aways.length} set aside for later`}</button>}
        {aside && needs.aways.length > 0 && <ul className="dk-rows" aria-label="Set aside for later">{needs.aways.map((n) => <NeedRow key={n.key} need={n} needs={needs} done={next} />)}</ul>}
      </section>
      <section className="dk-panel dk-day" data-glide="day" data-fades data-wide={!mobius || undefined} aria-label={space ? 'Coming up' : 'Today'}>
        <h2>{space ? 'Coming up' : 'Today'}</h2>
        {day.length > 0 ? <Few label={space ? 'Coming up' : 'Today'} rows={day} /> : <p className="dk-none">{space ? 'Nothing is planned.' : 'Nothing more today.'}</p>}
        {!space && watching.length > 0 && <button type="button" className="dk-watching" aria-haspopup="dialog" onClick={() => window.dispatchEvent(new Event(WATCHING))}>
          <MobiusMark size={20} className="dk-mark" /><b>Watching for {watching.length === 1 ? '1 thing' : `${watching.length} things`}</b>{watching.some((x) => x.trouble && x.state === 'on') && <span>One can’t be seen</span>}
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3.500 4.500 4.500L6 12.500" /></svg>
        </button>}
      </section>
      {jobs.length > 0 ? <DeskJobs w={w} jobs={jobs} later={later} /> : later.length > 0 && <section className="dk-panel dk-doing" data-glide="doing" data-fades aria-label="Mobius does next"><h2>Mobius does next</h2><Few label="Mobius does next" rows={later} /></section>}
      {line && <DeskWidgets w={w} space={space} widgets={kept} add={add} room={spot ? 3 : 4} needs={needs} onSay={onSay} now={now} />}
      {line ? [madeHere, carryOn] : [carryOn, madeHere]}
    </div>
  );
}
