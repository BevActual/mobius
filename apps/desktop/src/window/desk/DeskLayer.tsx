import { useEffect, useLayoutEffect, useRef, useState, type WheelEvent } from 'react';
import { recentItems } from '../../apps';
import { homeGreeting } from '../../common/time/home-view';
import { targetOfRef } from '../../common/work/search-hub';
import { madeTitle, useMade } from '../../common/work/Projects';
import { changeTarget } from '../../common/work/actions';
import { useAnyMenuOpen, Menu, Segmented, UndoToast, WindowButtons, type MenuEntry } from '../../ui';
import { UpdateNotice } from '../../settings/UpdateNotice';
import type { ProjectInfo } from '@mobius/shared';
import { grouped, pageOf, pinned } from '../work-tabs';
import { CORE_LABEL, SPACE_KEY } from '../parts';
import type { WithRequests } from '../useRequests';
import { DeskBar } from './DeskBar';
import { DeskOpen } from './DeskOpen';
import { DeskOverview } from './DeskOverview';
import { DeskReady } from './DeskReady';
import { cameFrom, growInto, moveOn, placesOf, type Places } from './desk-motion';
import { alsoIn, keepRows, keepView, needWords, openIn, readRows, readView, thingOf, type DeskThing, type DeskView } from './desk-view';
import { useDeskNeeds } from './useDeskNeeds';
import './desk.css';

/** Everything the window has, and what a card's menu does with a tab. */
export type DeskWindow = WithRequests & { pinWork: (id: string, on: boolean) => void };

const NO_SPACE = { id: '', name: '', threads: [], items: [] } as unknown as ProjectInfo;

/** How far a sideways swipe goes before the next space comes. */
const SWIPE = 140;

/**
 * The Desk (docs/design/desk.md): one place to start from. It covers the window while the switch is on and Home has no
 * chat begun; asking in its field begins one, and opening anything goes there.
 */
export function DeskLayer({ w: window_ }: { w: WithRequests }) {
  const w: DeskWindow = {
    ...window_,
    pinWork: (id, on) => {
      window_.setWork((s) => pinned(s, id, on));
      const tab = window_.work.tabs.find((t) => t.id === id), page = tab ? pageOf(tab) : null;
      if (page !== null) window.mobius.browser.pin?.(page, on);
    },
  };
  const { space, spaceInfo, workProjects, work, conversation, launcherOpen, closeLauncher, setSpaceSheet, projects, coreStatus, settings, setSetup, sendAsked } = w;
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
  const from = useRef<Places | null>(null);
  // Come from an app: its card starts at the size the app had.
  useState(() => { from.current = cameFrom(); });
  const choose = (next: DeskView) => { if (next === view) return; from.current = placesOf(page.current); setView(next); keepView(space, next); };
  // Cards and lines share no shape, so going between them only fades.
  const chooseRows = (on: boolean) => { from.current = new Map(); setRows(on); keepRows(space, on); };
  const spaceWas = useRef(space);
  if (spaceWas.current !== space) { spaceWas.current = space; from.current = new Map(); setView(readView(space)); setRows(readRows(space)); }
  useLayoutEffect(() => { if (from.current) moveOn(page.current, from.current); from.current = null; }, [view, space, rows]);

  // ---- What there is.
  const needs = useDeskNeeds(w, space, now);
  const recent = recentItems(40);
  const made = useMade(spaceInfo ?? NO_SPACE, conversation.list);
  const things = openIn(work.tabs, workProjects, space);
  const also = alsoIn(things, workProjects, space, conversation.list, recent, work.tabs);
  const list = spaceInfo?.list ? `tasks/${spaceInfo.list}.md` : null;
  const carry: DeskThing[] = [];
  for (const t of spaceInfo
    ? [...(spaceInfo.items ?? []).map(thingOf), ...(made ?? []).filter((m) => m.path !== list).map((m): DeskThing => ({ key: m.path, app: m.app, ref: JSON.stringify(changeTarget(m.path)), label: madeTitle(m.path), path: m.path }))]
    : recent.filter((r) => r.app !== 'agent').map(thingOf)) {
    // The open one with the same key stands for it, so its card is the same in both views.
    if (!carry.some((c) => c.key === t.key)) carry.push(things.find((o) => o.key === t.key) ?? t);
  }
  // Then what is open and was not among them: a document chosen inside its app, say.
  carry.push(...things.filter((t) => t.app !== 'agent' && !carry.some((c) => c.key === t.key)));
  const open = (t: DeskThing) => {
    growInto(t.key);
    if (t.tab !== undefined) { w.chooseWork(t.tab); return; }
    const target = targetOfRef(t.ref);
    if (target) w.openTarget(target, t.label); else w.goToWork({ app: t.app, ref: t.ref, label: t.label });
  };
  const ask = (text: string) => {
    if (!text.trim()) return;
    if (settings?.configured !== true) { setSetup('open'); return; }
    sendAsked(text.trim(), []);
  };

  // ---- Keys: Ctrl+K and typing anywhere go to the field.
  useEffect(() => { focusField(); }, []);
  useLayoutEffect(() => { if (launcherOpen) { focusField(); w.opener.current = field.current?.querySelector('input') ?? null; closeLauncher(); } }, [launcherOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const menuOpen = useAnyMenuOpen();
  useEffect(() => {
    const typed = (e: KeyboardEvent) => {
      // Esc with nothing open or typed goes back to where the person was (the field answers its own, in DeskBar).
      if (e.key === 'Escape' && !e.defaultPrevented && !menuOpen && !document.querySelector('dialog[open], .dk-all')) { if (w.stepForward()) e.preventDefault(); return; }
      if (!menuOpen && document.activeElement === document.body && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) focusField();
    };
    window.addEventListener('keydown', typed);
    return () => window.removeEventListener('keydown', typed);
  }, [menuOpen, w.stepForward]);

  // ---- A swipe sideways goes to the space beside this one: one space a swipe.
  const swipe = useRef({ x: 0, at: 0, went: false });
  const spaces = ['', ...workProjects.map((p) => p.id)];
  const onWheel = (e: WheelEvent) => {
    const s = swipe.current, t = performance.now();
    if (t - s.at > 200) { s.x = 0; s.went = false; }
    s.at = t;
    if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY) || s.went) return;
    s.x += e.deltaX;
    const next = spaces[spaces.indexOf(space) + Math.sign(s.x)];
    if (Math.abs(s.x) > SWIPE) { s.went = true; if (next !== undefined) look(next); }
  };

  const spaceRows: MenuEntry[] = [
    ...spaces.map((id): MenuEntry => { const n = needWords(needs.count(id)); return { label: workProjects.find((p) => p.id === id)?.name ?? 'Desk', checked: id === space, run: () => look(id), ...(n ? { keys: n } : {}) }; }),
    ...(projects.available ? [{ label: 'New space…', separated: true, run: () => setSpaceSheet('new') }] : []),
    ...(spaceInfo ? [
      { label: 'Space settings…', separated: true, run: () => setSpaceSheet('settings') },
      { label: 'The making of…', run: () => setSpaceSheet('making') },
      { label: 'Show the folder in Files', run: () => { w.files.setPlace({ kind: 'folder', path: `projects/${spaceInfo.name}` }); w.openApp('files'); } },
    ] : []),
  ];
  const empty = !space && carry.length === 0 && things.length === 0 && needs.due.length === 0 && !needs.brief && needs.needs.every((n) => n.setup);
  return (
    <div className="dk" data-empty={empty || undefined} role="region" aria-label="The Desk" onWheel={onWheel}>
      <div className="dk-top" data-tauri-drag-region>
        <UpdateNotice />
        {coreStatus !== 'ready' && <span className="dk-core" role="status">{CORE_LABEL[coreStatus]}</span>}
        <WindowButtons />
      </div>
      <div className="dk-scroll">
        <div className="dk-page" ref={page}>
          <header className="dk-head">
            {empty ? <h1 className="dk-hello">{homeGreeting(now)}</h1> : (
              <h1><Menu label="Spaces" entries={spaceRows} trigger={<button type="button" className="dk-space" aria-label={`Space: ${name}`}>{name}<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 7.500 9 11.500l4-4" /></svg></button>} /></h1>
            )}
            {!empty && view === 'open' && things.length > 0 && (
              <button type="button" className="dk-shape" aria-pressed={rows} aria-label="Compact list" title={rows ? 'Show cards' : 'Show a compact list'} onClick={() => chooseRows(!rows)}>
                <svg viewBox="0 0 20 20" aria-hidden="true">{rows ? <><rect x="3.500" y="3.500" width="5" height="5" rx="1" /><rect x="11.500" y="3.500" width="5" height="5" rx="1" /><rect x="3.500" y="11.500" width="5" height="5" rx="1" /><rect x="11.500" y="11.500" width="5" height="5" rx="1" /></> : <path d="M3.500 5.500h13M3.500 10h13M3.500 14.500h13" />}</svg>
              </button>
            )}
            {!empty && <Segmented label="View" className="dk-views" choices={[{ value: 'overview', label: 'Overview' }, { value: 'open', label: 'Open' }]} value={view} onChange={choose} />}
          </header>
          {empty ? null : view === 'overview' ? <DeskOverview w={w} space={space} needs={needs} carry={carry} open={open} now={now} /> : <DeskOpen w={w} space={space} name={name} things={things} also={also} open={open} rows={rows} />}
        </div>
      </div>
      <DeskBar w={w} name={name} field={field} onAsk={ask} onBack={w.stepForward} />
      {empty && needs.needs.length > 0 && <div className="dk-begin">{needs.needs.map((n) => <button key={n.key} type="button" className="dk-pill" onClick={n.open}>{n.title}</button>)}</div>}
      <DeskReady needs={needs} />
      {needs.undo && <UndoToast key={needs.undo.text} text={needs.undo.text} onOpen={needs.undo.open && (() => { const u = needs.undo!; needs.setUndo(null); u.open!(); })} onUndo={() => { const u = needs.undo!; needs.setUndo(null); void u.undo(); }} onDismiss={() => needs.setUndo(null)} />}
    </div>
  );
}
