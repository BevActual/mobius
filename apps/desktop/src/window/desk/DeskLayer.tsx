import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type WheelEvent } from 'react';
import { recentItems } from '../../apps';
import { homeGreeting } from '../../common/time/home-view';
import { targetOfRef } from '../../common/work/search-hub';
import { madeTitle, memoryPage, useMade } from '../../common/work/Projects';
import { changeTarget } from '../../common/work/actions';
import { useAnyMenuOpen, Menu, PointMenu, Segmented, UndoToast, WindowButtons, type MenuEntry } from '../../ui';
import { MonthNotice, NoBackupNotice, NoCopyNotice, UpdateNotice } from '../../settings/UpdateNotice';
import type { MailMessage, ProjectInfo, MadeCard } from '@mobius/shared';
import { grouped, pageOf, pinned } from '../work-tabs';
import { CORE_LABEL, SPACE_KEY } from '../parts';
import type { WithRequests } from '../useRequests';
import { bringPiecesOf, forgetPiecesOf, keepPiecesWith, projectPieces, usePieces } from '../../common/between/pieces';
import { SpaceWays } from '../spaces/SpaceWays';
import { waysChoice } from '../spaces/useWays';
import { useAddWidgets } from './desk-add';
import { DeskBar } from './DeskBar';
import { UNASKED } from '../../launcher/unasked';
import { DeskOpen } from './DeskOpen';
import { splitBody } from '../../apps/mail/mail-body';
import { WatchList } from '../../common/watch/WatchList';
import { going, useWatches } from '../../common/watch/watches';
import { AboutContext, DeskOverview } from './DeskOverview';
import { DeskThread, ThreadBar } from './DeskThread';
import { barArrived, barLeaving } from './desk-glide';
import { cameFrom, growInto, handLeaving, moveOn, placesOf, type Places } from './desk-motion';
import { alsoIn, byUse, isBlank, keepRows, keepView, needWords, noteUsed, openIn, readRows, readUsed, readView, thingOf, withReply, withSpaces, type DeskThing, type DeskView } from './desk-view';
import { ProfileButton } from '../../ui/ProfileButton';
import { useInbox } from './useInbox';
import { addressOf } from '../../apps/browser/web-address';
import { keyOfFile } from '../../things';
import { madeItem } from '../../common/made/made-format';
import { useMadeSpot } from '../../common/made/useMadeSpot';
import { usePinnedView } from '../../apps/database/views/Views';
import { WATCHING } from '../../common/watch/open-told';
import { MadeBody } from '../../common/made/MadeParts';
import { useAskable, useWidgets } from './DeskWidgets';
import { foldBack, namedIn, TakenContext } from './about';
import type { AboutCard } from './DeskAbout';
import { useDeskNeeds } from './useDeskNeeds';
import type { DeskThreadState } from './useDeskThread';
import './desk.css';

/** Everything the window has, and what a card's menu does with a tab. */
export type DeskWindow = WithRequests & { pinWork: (id: string, on: boolean) => void; /** The inbox itself, whatever Mail shows. */ inbox: readonly MailMessage[] };

const NO_SPACE = { id: '', name: '', threads: [], items: [] } as unknown as ProjectInfo;

/** How many spaces the name lists before it keeps to those last used. */
const MANY = 12;
/** Whether the keys are writing somewhere already. */
const typing = (el: Element | null) => el instanceof HTMLElement && (el.isContentEditable || el.matches('input, textarea, select'));
/** The message box of the thread in hand. */
const threadBox = () => document.querySelector<HTMLElement>('.dk-thread .composer :is(textarea, [contenteditable="true"])');
/** How far a sideways swipe goes before the next space comes. */
const SWIPE = 140;

/**
 * The Desk (docs/design/desk.md): one place to start from. It covers the window in Home's place while the switch is on;
 * asking in its field is answered over it, a thread opened is a page of it, and opening anything else goes there.
 */
export function DeskLayer({ w: window_, thread, panel, back }: { w: WithRequests; thread: DeskThreadState; /** The thread in hand: its messages and its message box. */ panel: ReactNode; /** What the button back to the space says. */ back: { waiting: number; menu: readonly MenuEntry[]; keys?: string; findKeys?: string } }) {
  const inbox = useInbox(window_.mail);
  const w: DeskWindow = {
    ...window_,
    inbox,
    pinWork: (id, on) => {
      window_.setWork((s) => pinned(s, id, on));
      const tab = window_.work.tabs.find((t) => t.id === id), page = tab ? pageOf(tab) : null;
      if (page !== null) window.mobius.browser.pin?.(page, on);
    },
  };
  const { space, spaceInfo, workProjects, work, conversation, launcherOpen, closeLauncher, setSpaceSheet, projects, coreStatus, settings, setSetup, sendAsked } = w;
  const { shape } = thread;
  const now = new Date();
  const name = spaceInfo?.name ?? 'Desk';
  const [view, setView] = useState<DeskView>(() => readView(space));
  const [rows, setRows] = useState(() => readRows(space));
  const page = useRef<HTMLDivElement>(null), field = useRef<HTMLDivElement>(null);
  const focusField = () => field.current?.querySelector('input')?.focus();

  // ---- The space, and the view it was left in. A Home not begun yet goes along, so what is asked next is kept there.
  const look = (id: string) => {
    w.setSpaceChosen(id);
    try { localStorage.setItem(SPACE_KEY, id); } catch { /* kept while Mobius is open */ }
    const here = work.tabs.find((t) => t.id === work.active);
    if (here && here.app === 'agent' && !here.ref) w.setWork((s) => grouped(s, here.id, id || null));
  };
  /** The card asked about, by its `data-glide`. */
  const [grownFrom, setGrownFrom] = useState<string | null>(null);
  const from = useRef<Places | null>(null);
  // Come from an app: its card starts at the size the app had.
  useState(() => { from.current = cameFrom(); });
  const choose = (next: DeskView) => { if (next === view) return; from.current = placesOf(page.current); setView(next); keepView(space, next); };
  // Cards and lines share no shape, so going between them only fades.
  const chooseRows = (on: boolean) => { from.current = new Map(); setRows(on); keepRows(space, on); };
  const spaceWas = useRef(space);
  if (spaceWas.current !== space) { spaceWas.current = space; from.current = new Map(); setView(readView(space)); setRows(readRows(space)); }
  // Back from a thread's page, as from an app; an answer put away leaves the Desk as it was under it.
  const shapeWas = useRef(shape), toPage = useRef<Places | null>(null);
  const desk = useRef<HTMLDivElement>(null);
  if (shapeWas.current !== shape) {
    barLeaving(desk.current, shapeWas.current);
    if (shapeWas.current === 'card' && shape === 'none') foldBack(desk.current, grownFrom);
    // What the thread was about goes between the Desk and its place beside the thread.
    const beside = shapeWas.current === 'page' ? placesOf(document.querySelector('.dk-beside')) : null;
    if (beside && shape === 'none') from.current = new Map([...cameFrom(), ...beside]);
    if (shapeWas.current === 'card' && shape === 'page') toPage.current = placesOf(page.current);
    shapeWas.current = shape;
  }
  useLayoutEffect(() => { barArrived(desk.current, shape); }, [shape]);
  const first = useRef(true);
  useLayoutEffect(() => { if (from.current) moveOn(page.current, from.current, first.current); from.current = null; first.current = false; }, [view, space, rows, shape]);

  // ---- What there is.
  const needs = useDeskNeeds(w, space, now);
  const recent = recentItems(40);
  const made = useMade(spaceInfo ?? NO_SPACE, conversation.list);
  const reply = w.mail.editing && (w.mail.written ?? w.mail.editing);
  const things = withReply(openIn(work.tabs, workProjects, space), work.tabs, reply && { subject: reply.subject, body: splitBody(reply.body).own }, space);
  const also = alsoIn(things, workProjects, space, conversation.list, recent, work.tabs);
  const list = spaceInfo?.list ? `tasks/${spaceInfo.list}.md` : null;
  const all: DeskThing[] = [];
  for (const t of spaceInfo
    ? [...(spaceInfo.items ?? []).map(thingOf), ...(made ?? []).filter((m) => m.path !== list).map((m): DeskThing => ({ key: keyOfFile(m.path), app: m.app, ref: JSON.stringify(changeTarget(m.path)), label: madeTitle(m.path), path: m.path }))]
    : recent.filter((r) => r.app !== 'agent' && !isBlank(r)).map(thingOf)) {
    // The open one with the same key stands for it, so its card is the same in both views.
    if (!all.some((c) => c.key === t.key)) all.push(things.find((o) => o.key === t.key) ?? t);
  }
  // Then what is open and was not among them: a document chosen inside its app, say.
  all.push(...things.filter((t) => t.app !== 'agent' && !all.some((c) => c.key === t.key)));
  // The Desk has all of them, so what is open in the spaces is there to go on with too.
  if (!spaceInfo) for (const p of workProjects) all.push(...openIn(work.tabs, workProjects, p.id).filter((t) => t.app !== 'agent' && !all.some((c) => c.key === t.key)));
  // A space's events are under Coming up, and are said once.
  const carry = byUse(spaceInfo ? all.filter((t) => t.app !== 'calendar') : withSpaces(all, work.tabs, workProjects), readUsed());
  const open = (t: DeskThing) => {
    // In a window of its own: that one comes forward, and the Desk stays as it is.
    if (t.away && t.tab !== undefined) { w.chooseWork(t.tab); return; }
    if (shape !== 'none') handLeaving();
    growInto(t.key);
    if (t.tab !== undefined) { w.chooseWork(t.tab); return; }
    const target = targetOfRef(t.ref);
    if (target) w.openTarget(target, t.label); else w.goToWork({ app: t.app, ref: t.ref, label: t.label });
  };
  /** The card a press under the answer was on: the Desk under it takes no presses itself. */
  const under = (e: MouseEvent) => {
    const at = [...placesOf(page.current)].find(([, r]) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)?.[0];
    const thing = at === undefined ? undefined : [...things, ...carry, ...also].find((t) => t.key === at);
    if (thing && thing.app !== 'agent') open(thing); else thread.close();
  };
  const card = useMadeSpot(space), widgets = usePinnedView(space), kept = useWidgets(widgets);
  /** What a button on the card that has grown says goes on in its own thread. */
  const sayOn = (words: string) => sendAsked(words, []);
  const askable: AboutCard[] = [
    ...(card.spot ? [((spot): AboutCard => ({ key: 'made', title: spot.card.title, card: spot.card, item: madeItem(spot.card), put: (next) => card.restore({ ...spot, card: { ...next, title: spot.card.title } }), body: (as, onTick) => <MadeBody card={as ?? spot.card} onSay={sayOn} onTick={as ? onTick : card.tick} /> }))(card.spot)] : []),
    ...useAskable(w, kept, sayOn, now),
  ];
  /** Opens a card up, with room to ask about it; a question that names one is asked about it. */
  const askAbout = (key: string) => {
    const about = askable.find((c) => c.key === key);
    if (!about) return;
    if (settings?.configured !== true) { setSetup('open'); return; }
    if (conversation.state.busy) conversation.startFresh();
    setGrownFrom(key);
    thread.askHere('');
    w.setIncoming({ token: Date.now(), item: about.item });
    w.setFocusToken((n) => n + 1);
  };
  const takeChange = async (next: MadeCard) => {
    const about = askable.find((c) => c.key === grownFrom), was = about?.card;
    if (!about?.put || !was) return;
    await about.put(next);
    needs.setUndo({ text: `Changed “${about.title}”`, undo: () => void about.put!(was) });
    thread.close();
  };
  const ask = (text: string, said?: MadeCard) => {
    if (!text.trim()) return;
    const named = said ? askable.find((c) => c.card === said) : addressOf(text) ? null : namedIn(text, askable), about = said ?? null;
    // An address needs no model: it opens as a page (sendAsked).
    if (settings?.configured !== true && !addressOf(text)) { UNASKED.current = text.trim(); setSetup('open'); return; }
    UNASKED.current = '';
    // The thread in hand still works, though nothing of it shows (begun elsewhere, or before Mobius was opened again): this
    // is a new one, and the other goes on.
    if (conversation.state.busy || conversation.list.some((c) => c.id === conversation.id && c.activity === 'working')) { setNext({ text, after: conversation.id, ...(about ? { about } : {}) }); conversation.startFresh(); return; }
    setGrownFrom(named?.key ?? null);
    thread.askHere(text.trim());
    sendAsked(text.trim(), about ? [madeItem(about)] : named ? [named.item] : []);
    w.setFocusToken((n) => n + 1);
  };

  const [next, setNext] = useState<{ text: string; after: string; about?: MadeCard } | null>(null);
  useEffect(() => { if (next && conversation.state.conversation !== next.after) { setNext(null); ask(next.text, next.about); } }, [next, conversation.state.conversation]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Keys: Ctrl+K and typing anywhere go to the field, or to the thread's message box while one is in hand.
  useEffect(() => { if (shape === 'none') focusField(); }, [shape]);
  useLayoutEffect(() => { if (launcherOpen && shape === 'none') { focusField(); w.opener.current = field.current?.querySelector('input') ?? null; closeLauncher(); } }, [launcherOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const menuOpen = useAnyMenuOpen();
  useEffect(() => {
    const typed = (e: KeyboardEvent) => {
      // Esc with nothing open or typed goes back to where the person was (the field answers its own, in DeskBar).
      if (e.key === 'Escape' && !e.defaultPrevented && !menuOpen && !document.querySelector('dialog[open], .dk-all')) {
        if (shape === 'card') { e.preventDefault(); thread.close(); } else if (shape === 'none' && w.stepForward()) e.preventDefault();
        return;
      }
      if (!menuOpen && !typing(document.activeElement) && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) { if (shape === 'none') focusField(); else threadBox()?.focus(); }
    };
    window.addEventListener('keydown', typed);
    return () => window.removeEventListener('keydown', typed);
  }, [menuOpen, w.stepForward, shape, thread.close]);

  // ---- A swipe sideways goes to the space beside this one: one space a swipe.
  const swipe = useRef({ x: 0, at: 0, went: false });
  const spaces = ['', ...workProjects.map((p) => p.id)];
  const onWheel = (e: WheelEvent) => {
    if (shape !== 'none') return;
    const s = swipe.current, t = performance.now();
    if (t - s.at > 200) { s.x = 0; s.went = false; }
    s.at = t;
    if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY) || s.went) return;
    s.x += e.deltaX;
    const next = spaces[spaces.indexOf(space) + Math.sign(s.x)];
    if (Math.abs(s.x) > SWIPE) { s.went = true; if (next !== undefined) look(next); }
  };

  // Many spaces: those last used, in the order they always have, and the field finds the rest by name.
  useEffect(() => { if (space) noteUsed(`space:${space}`); }, [space]);
  const lately = byUse(spaces.map((id) => ({ key: `space:${id}`, id })), readUsed()).map((s) => s.id);
  const listed = spaces.length > MANY ? spaces.filter((id) => !id || id === space || lately.indexOf(id) < MANY - 2) : spaces;
  const addable = useAddWidgets(space, spaceInfo?.name ?? 'Widgets', needs, w.setToast), [adding, setAdding] = useState<{ x: number; y: number } | null>(null);
  const addHere = () => { choose('overview'); const at = page.current?.closest('.dk')?.querySelector('.dk-space')?.getBoundingClientRect(); if (at) window.setTimeout(() => setAdding({ x: at.left, y: at.bottom + 6 }), 0); };
  // What is kept beside the work in a space comes back with it.
  useEffect(() => { bringPiecesOf(space); }, [space]);
  const beside = usePieces().filter((p) => p.by === 'you').length, keptBeside = projectPieces(space).length;
  const way = waysChoice(w.ways);
  const spaceRows: MenuEntry[] = [
    ...listed.map((id): MenuEntry => { const n = needWords(needs.count(id)); return { label: workProjects.find((p) => p.id === id)?.name ?? 'Desk', checked: id === space, run: () => look(id), ...(n ? { keys: n } : {}) }; }),
    ...(listed.length < spaces.length ? [{ label: 'Find a space…', detail: `${spaces.length - listed.length} more, by name`, separated: true, run: () => window.setTimeout(focusField, 60) }] : []),
    { label: 'Add a widget…', separated: true, run: addHere },
    ...(projects.available ? [{ label: 'New space…', run: () => setSpaceSheet('new') }] : []),
    ...(spaceInfo ? [
      ...(spaceInfo.links ?? []).map((l, i) => ({ label: l.title || l.url, detail: 'Link', separated: i === 0, run: () => w.openTarget({ app: 'browser', url: l.url }) })),
      { label: 'Space settings…', separated: true, run: () => setSpaceSheet('settings') },
      { label: 'The making of…', run: () => setSpaceSheet('making') },
      { label: 'Show the folder in Files', run: () => { w.files.setPlace({ kind: 'folder', path: `projects/${spaceInfo.name}` }); w.openApp('files'); } },
      { label: 'Open its memory in Notes', run: () => { w.setWikiPlace({ kind: 'page' }); w.openApp('wiki'); void w.wiki.open(memoryPage(spaceInfo), spaceInfo.name); } },
      ...(window.mobius.ways && w.ways.open.length < 2 ? [{ label: 'Try it another way…', run: () => w.startWithMobius('What if ', { way: true }) }] : []),
      ...(beside > 0 ? [{ label: 'Keep what’s beside with this space', separated: true, run: () => { keepPiecesWith(space); } }] : []),
      ...(keptBeside > 0 ? [{ label: keptBeside === 1 ? 'Forget its piece' : `Forget its ${keptBeside} pieces`, separated: beside === 0, run: () => forgetPiecesOf(space) }] : []),
    ] : []),
  ];
  const grown = shape === 'card' ? askable.find((c) => c.key === grownFrom) ?? null : null;
  const about = new Set(shape === 'card' ? thread.things.map((t) => t.thing.key) : []);
  const watching = going(useWatches().watches).length > 0, [watchList, setWatchList] = useState(false);
  useEffect(() => { const on = () => setWatchList(true); window.addEventListener(WATCHING, on); return () => window.removeEventListener(WATCHING, on); }, []);
  const empty = !space && !card.spot && !widgets && workProjects.length === 0 && carry.length === 0 && things.length === 0 && needs.due.length === 0 && !watching && !needs.brief && needs.needs.every((n) => n.setup) && !conversation.list.some((c) => c.activity === 'working');
  return (
    <div ref={desk} className="dk" data-empty={(empty && shape === 'none') || undefined} data-hand={shape === 'none' ? undefined : shape} role="region" aria-label="The Desk" onWheel={onWheel}>
      <div className="dk-top" data-tauri-drag-region>
        {shape === 'page' && <ThreadBar w={w} thread={thread} back={back} />}
        <UpdateNotice /><NoCopyNotice /><NoBackupNotice /><MonthNotice onOpen={() => w.openSettingsAt('usage')} />
        {coreStatus !== 'ready' && <span className="dk-core" role="status">{CORE_LABEL[coreStatus]}</span>}
        <WindowButtons />
      </div>
      {shape !== 'page' && <div className="dk-scroll" inert={shape === 'card'}>
        <div className="dk-page" ref={page}>
          <header className="dk-head">
            {empty ? <h1 className="dk-hello">{homeGreeting(now)}</h1> : (
              <h1>{adding && <PointMenu x={adding.x} y={adding.y} label="Add a widget" entries={addable} onClose={() => setAdding(null)} />}<Menu label="Spaces" entries={spaceRows} trigger={<button type="button" className="dk-space" aria-label={`Space: ${name}`}>{name}<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 7.500 9 11.500l4-4" /></svg></button>} /></h1>
            )}
            <ProfileButton onManage={() => w.openSettingsAt('profiles')} />
            {!empty && view === 'open' && things.length > 0 && (
              <button type="button" className="dk-shape" aria-pressed={rows} aria-label="Compact list" title={rows ? 'Show cards' : 'Show a compact list'} onClick={() => chooseRows(!rows)}>
                <svg viewBox="0 0 20 20" aria-hidden="true">{rows ? <><rect x="3.500" y="3.500" width="5" height="5" rx="1" /><rect x="11.500" y="3.500" width="5" height="5" rx="1" /><rect x="3.500" y="11.500" width="5" height="5" rx="1" /><rect x="11.500" y="11.500" width="5" height="5" rx="1" /></> : <path d="M3.500 5.500h13M3.500 10h13M3.500 14.500h13" />}</svg>
              </button>
            )}
            {!empty && <Segmented label="View" className="dk-views" choices={[{ value: 'overview', label: 'Overview' }, { value: 'open', label: 'Open' }]} value={view} onChange={choose} />}
          </header>
          {spaceInfo && (way || w.ways.last.length > 0) && (
            <div className="dk-ways" data-fades>
              {way && <Segmented label="Which way every app shows" choices={way.choices} value={way.value} onChange={way.choose} />}
              <SpaceWays key={space} ways={w.ways} onOpen={(path, day) => { const target = changeTarget(path); if (day) w.calendar.showChosen(); if (target) w.openTarget(day && target.app === 'calendar' ? { ...target, date: day } : target); }} />
            </div>
          )}
          <TakenContext.Provider value={grown?.key ?? null}><AboutContext.Provider value={about}>{empty ? null : view === 'overview' ? <DeskOverview w={w} space={space} needs={needs} carry={carry} made={card} kept={kept} add={addable} open={open} onSay={ask} onAbout={askAbout} now={now} /> : <DeskOpen w={w} space={space} name={name} things={things} also={also} open={open} rows={rows} />}</AboutContext.Provider></TakenContext.Provider>
        </div>
      </div>}
      {/* A press on the Desk under an answer puts the answer away; on a card there, it opens and the thread comes along. */}
      {shape === 'card' && <div className="dk-under" onClick={under} />}
      <DeskThread w={w} thread={thread} panel={panel} open={open} from={toPage} about={grown} onPut={(c) => void takeChange(c)} />
      {shape === 'none' && <DeskBar w={w} name={name} field={field} open={open} onAsk={ask} onBack={w.stepForward} />}
      {empty && shape === 'none' && needs.needs.length > 0 && <div className="dk-begin">{needs.needs.map((n) => <button key={n.key} type="button" className="dk-pill" onClick={n.open}>{n.title}</button>)}</div>}
      <WatchList open={watchList} onOpenChange={setWatchList} onNew={() => { setWatchList(false); w.startWithMobius('Tell me when '); }} onUrl={(url) => { setWatchList(false); w.openTarget({ app: 'browser', url }); }} onUndo={(text, undo) => needs.setUndo({ text, undo })} onProblem={w.setToast} />
      {needs.undo && <UndoToast key={needs.undo.text} text={needs.undo.text} onOpen={needs.undo.open && (() => { const u = needs.undo!; needs.setUndo(null); u.open!(); })} onUndo={() => { const u = needs.undo!; needs.setUndo(null); void u.undo(); }} onDismiss={() => needs.setUndo(null)} />}
    </div>
  );
}
