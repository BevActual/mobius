// The main window, part 8: spaces, which group the open work, and what each one keeps.
import { useMemo, useRef, useEffect, useState } from 'react';
import { botOfConversation, MAIN_BOT_ID, type CalendarEvent } from '@mobius/shared';
import { EVENT_GONE, EVENT_MADE, eventTarget } from '../common/work/projects-view';
import { appName, type AppId } from '../apps';
import { thingOf } from '../things';
import { type PagesMoved, PAGES_MOVED } from '../common/library/useNotes';
import { type PageMoved, followed as spaceFollowed } from './spaces/space-follow';
import { keepSpaces, followSpace, watchSpace } from '../apps/browser/Browser';
import { type WorkProject, joined as workJoined, projectOf as workProjectOf, spaceTab as workSpaceTab, grouped as workGrouped, pageOf as workPageOf, keepable as workKeepable, keptAs as workKeptAs, inSpace as workInSpace, keptClosed as workKeptClosed, marksOf as workMarksOf } from './work-tabs';
import { useWays } from './spaces/useWays';
import { loadBar } from '../ui/toolbarTabs';
import { MOVED_KEY, SPACE_KEY, WORK_WINDOW } from './parts';
import { deskOn, useDeskOn } from './desk/desk-on';
import { thingOf as deskThing } from './desk/desk-view';
import type { WithHandedWork } from './useHandedWork';

export function useSpaces(w: WithHandedWork) {
  const {
    browser, projects, spaceChosen, work, setWork, setSpaceChosen, chooseWork, docs, notes, slides, designs, boards,
    filed, app, settingsOpen, conversation, botIds, busyIn, turnMarks, waiting,
  } = w;
  const pageIcons = new Map(browser.tabs.filter((t) => t.icon).map((t) => [t.id, t.icon!]));
  // Where Mobius is, tab by tab: the document it changed carries the mark, not every tab of its app.
  // Projects, as the list of open work at the left groups its tabs.
  const workProjects = useMemo<WorkProject[]>(() => projects.list.map((p) => ({ id: p.id, name: p.name, threads: p.threads, ...(p.list ? { list: p.list } : {}), ...(p.links ? { links: p.links } : {}), ...(p.items ? { items: p.items } : {}) })), [projects.list]);
  // A space that has gone (its project deleted) is Everything again.
  const space = workProjects.some((p) => p.id === spaceChosen) ? spaceChosen : '';
  // A tab opened while a space shows at the left is the space's. What was open before the space was chosen stays where it was.
  // So is a new thing in a tab that only held what the app had opened by itself, or nothing.
  const knownWork = useRef<Map<string, { key: string; loose: boolean }> | null>(null);
  useEffect(() => {
    const were = knownWork.current, bar = loadBar();
    knownWork.current = new Map(work.tabs.map((t) => [t.id, { key: deskThing(t).key, loose: !t.ref || !!t.passing }]));
    if (!were || !space || (!deskOn() && (!bar.work || bar.workAt !== 'left'))) return;
    const known = new Set(work.tabs.filter((t) => { const was = were.get(t.id); return was && !(deskOn() && t.ref && was.loose && was.key !== deskThing(t).key); }).map((t) => t.id));
    const next = workJoined(work, known, space, workProjects);
    if (next !== work) setWork(next);
  }, [work, space, workProjects]);
  // The tab each space showed last, to come back to it.
  const lastInSpace = useRef<Record<string, string>>({});
  useEffect(() => {
    const tab = work.tabs.find((t) => t.id === work.active);
    if (tab && space && workProjectOf(tab, workProjects) === space) lastInSpace.current[space] = tab.id;
  }, [work, space, workProjects]);
  // The Projects app is retired (its projects are spaces): Home says once where its parts went, until Got it.
  const [movedSeen, setMovedSeen] = useState(() => { try { return localStorage.getItem(MOVED_KEY) === '1'; } catch { return true; } });
  const seeMoved = () => { setMovedSeen(true); try { localStorage.setItem(MOVED_KEY, '1'); } catch { /* shown again next start */ } };
  const chooseSpace = (id: string) => {
    setSpaceChosen(id);
    try { localStorage.setItem(SPACE_KEY, id); } catch { /* kept while Mobius is open */ }
    const to = id ? workSpaceTab(work.tabs, workProjects, id, lastInSpace.current[id]) : null;
    if (to && to.id !== work.active) chooseWork(to.id);
  };
  // With the Desk on, the space goes with the thing: one opened or chosen that another space holds is that space's, so the
  // way back leads to where it is kept.
  const deskNow = useDeskOn() && !WORK_WINDOW;
  const followed = useRef(work.active);
  useEffect(() => {
    if (followed.current === work.active) return;
    followed.current = work.active;
    const tab = work.tabs.find((t) => t.id === work.active), its = tab && tab.app !== 'agent' ? workProjectOf(tab, workProjects) : null;
    if (!deskNow || !its || its === space) return;
    setSpaceChosen(its);
    try { localStorage.setItem(SPACE_KEY, its); } catch { /* kept while Mobius is open */ }
  }, [work, deskNow, workProjects, space]); // eslint-disable-line react-hooks/exhaustive-deps
  // The Browser keeps a space of tabs for each of the window's spaces: it follows the window's choice (once the
  // projects are read, so that a start does not take it for Everything), and a space chosen in its own panel is the
  // window's choice too, without leaving the page on screen.
  const spaceName = workProjects.find((p) => p.id === space)?.name ?? '';
  const projectsRead = projects.list.length > 0 || !spaceChosen;
  // A chosen space whose project is gone is forgotten, once there are projects to check it against.
  useEffect(() => { if (spaceChosen && projects.list.length > 0 && !projects.list.some((p) => p.id === spaceChosen)) { setSpaceChosen(''); try { localStorage.setItem(SPACE_KEY, ''); } catch { /* kept while Mobius is open */ } } }, [spaceChosen, projects.list]);
  useEffect(() => { if (projects.read) keepSpaces(projects.list.map((p) => p.id)); }, [projects.read, projects.list]);
  useEffect(() => { if (projectsRead) followSpace(space ? { id: space, name: spaceName } : null); }, [space, spaceName, projectsRead]);
  const known = useRef(workProjects);
  known.current = workProjects;
  useEffect(() => {
    watchSpace((project) => {
      const id = known.current.some((p) => p.id === project) ? project : '';
      setSpaceChosen(id);
      try { localStorage.setItem(SPACE_KEY, id); } catch { /* kept while Mobius is open */ }
    });
    return () => watchSpace(null);
  }, []);
  // New space and Space settings, asked from the switcher. A space just made is the one the window goes to.
  const [spaceSheet, setSpaceSheet] = useState<'new' | 'settings' | 'making' | null>(null);
  const spaceWanted = useRef<{ name: string; had: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    const want = spaceWanted.current;
    const made = want && projects.list.find((p) => p.name === want.name && !want.had.has(p.id));
    if (made) { spaceWanted.current = null; chooseSpace(made.id); }
  }, [projects.list]); // eslint-disable-line react-hooks/exhaustive-deps
  const makeSpace = async (name: string) => {
    // Someone making spaces knows them: the note about where Projects went is not for them.
    seeMoved();
    spaceWanted.current = { name, had: new Set(projects.list.map((p) => p.id)) };
    const ok = await projects.create(name);
    if (!ok) spaceWanted.current = null;
    return ok;
  };
  // A tab put in a space: the tab is listed there at once, and its thing is kept by the space, so that it is the
  // space's when the tab is closed (a document, a note, a sheet; a Browser page is kept as a link). Taken out, both go.
  const setWorkGroup = (id: string, group: string) => {
    const tab = work.tabs.find((t) => t.id === id);
    if (!tab) return;
    const was = workProjects.find((p) => p.id === workProjectOf(tab, workProjects));
    setWork((w) => workGrouped(w, id, group));
    if (group) {
      const page = workPageOf(tab) !== null ? (() => { try { return (JSON.parse(tab.ref) as { url?: unknown }).url; } catch { return null; } })() : null;
      if (typeof page === 'string' && /^https?:/.test(page)) void projects.addLink(group, tab.label, page);
      else if (workKeepable(tab)) void projects.addItem(group, tab.app, tab.ref, tab.label || appName(tab.app as AppId));
    } else if (was) {
      const kept = workKeptAs(was, tab);
      if (kept) void projects.removeItem(was.id, kept.id);
    }
  };
  // A space's things follow their documents (docs/design/spaces.md): one the person moves, or whose folder is renamed,
  // is held at its new place, and one whose title changed is listed under it. Kept in place in the space's list.
  const pagesMoved = useRef<Partial<Record<string, PageMoved[]>>>({});
  const [movedCount, setMovedCount] = useState(0);
  useEffect(() => {
    const heard = (e: Event) => {
      const { kind, from, to } = (e as CustomEvent<PagesMoved>).detail;
      const t = thingOf(kind), id = t?.page ? t.app : undefined;
      if (!id) return;
      pagesMoved.current[id] = [...(pagesMoved.current[id] ?? []), { from, to }];
      setMovedCount((n) => n + 1);
    };
    window.addEventListener(PAGES_MOVED, heard);
    return () => window.removeEventListener(PAGES_MOVED, heard);
  }, []);
  useEffect(() => {
    if (!projects.editItem || projects.list.length === 0) return;
    const lists: Array<[string, typeof docs.notebooks]> = [['docs', docs.notebooks], ['notes', notes.notebooks], ['slides', slides.notebooks], ['design', designs.notebooks], ['board', boards.notebooks], ...Object.entries(filed).map(([id, kept]): [string, typeof docs.notebooks] => [id, kept.notebooks])];
    for (const [id, books] of lists) {
      const moves = pagesMoved.current[id] ?? [];
      const pages = books.flatMap((nb) => nb.pages.map((pg) => ({ path: pg.path, title: pg.title })));
      if (pages.length === 0 && moves.length === 0) continue;
      for (const p of projects.list) for (const f of spaceFollowed(p.items ?? [], id, pages, moves)) void projects.editItem(p.id, f.id, f.ref, f.label);
      pagesMoved.current[id] = [];
    }
  }, [projects.list, docs.notebooks, notes.notebooks, slides.notebooks, designs.notebooks, boards.notebooks, ...Object.values(filed).map((kept) => kept.notebooks), movedCount]); // eslint-disable-line react-hooks/exhaustive-deps
  const spaceNow = workProjects.find((p) => p.id === space) ?? null;
  const spaceInfo = projects.list.find((p) => p.id === space) ?? null;
  // Try it both ways (docs/design/both-ways.md): the other way of the space, and which one every app shows.
  const ways = useWays(space);
  // An app's list in a space: narrowed to what the space holds, and a page's menu adds it or takes it out.
  const listSpace = (kind: 'docs' | 'notes' | 'slides' | 'sheets') => {
    if (!spaceInfo) return null;
    const mine = (spaceInfo.items ?? []).filter((i) => i.app === kind).map((i) => ({ id: i.id, path: (() => { try { const r = JSON.parse(i.ref) as { path?: unknown; workbook?: unknown }; return String((kind === 'sheets' ? r.workbook : r.path) ?? ''); } catch { return ''; } })() }));
    return {
      name: spaceInfo.name,
      holds: (path: string) => mine.some((i) => i.path === path),
      // A workbook is held whole (a tab's reference names the sheet too; things are compared without it).
      add: (path: string, title: string) => void projects.addItem(spaceInfo.id, kind, JSON.stringify(kind === 'sheets' ? { app: kind, workbook: path } : { app: kind, path, title }), title || 'Untitled'),
      // Taken out: its tab, when it has one in this space, leaves the space with it (or the space would take it back).
      remove: (path: string) => {
        const i = mine.find((k) => k.path === path);
        if (!i) return;
        const item = (spaceInfo.items ?? []).find((k) => k.id === i.id);
        const tab = item && work.tabs.find((t) => t.group === spaceInfo.id && workKeptAs({ id: spaceInfo.id, name: spaceInfo.name, threads: [], items: [item] }, t));
        if (tab) setWork((w) => workGrouped(w, tab.id, ''));
        void projects.removeItem(spaceInfo.id, i.id);
      },
    };
  };
  // What is opened in a space is the space's (docs/design/spaces.md): the thing in a tab of the space is held by it,
  // so it is still listed there once its tab is closed. Taking it out is the tab's menu, or its list's.
  const spaceTabNow = work.tabs.find((t) => t.id === work.active);
  const spaceHolds = spaceNow && spaceTabNow ? workKeptAs(spaceNow, spaceTabNow) !== null : true;
  useEffect(() => {
    if (!spaceNow || !spaceTabNow || spaceHolds || spaceTabNow.passing || spaceTabNow.group !== spaceNow.id || !workKeepable(spaceTabNow)) return;
    void projects.addItem(spaceNow.id, spaceTabNow.app, spaceTabNow.ref, spaceTabNow.label || appName(spaceTabNow.app as AppId));
  }, [spaceNow?.id, spaceTabNow?.id, spaceTabNow?.ref, spaceTabNow?.group, spaceTabNow?.passing, spaceHolds]); // eslint-disable-line react-hooks/exhaustive-deps
  // An event made from a message or a note while a space shows is the space's too, whichever calendar it went in.
  useEffect(() => {
    const event = (e: Event) => (e as CustomEvent<CalendarEvent>).detail;
    const made = (e: Event) => { if (space && deskOn()) void projects.addItem(space, 'calendar', JSON.stringify(eventTarget(event(e))), event(e).title); };
    const gone = (e: Event) => { for (const p of projects.list) for (const i of p.items ?? []) if (i.app === 'calendar' && i.ref === JSON.stringify(eventTarget(event(e)))) void projects.removeItem(p.id, i.id); };
    window.addEventListener(EVENT_MADE, made);
    window.addEventListener(EVENT_GONE, gone);
    return () => { window.removeEventListener(EVENT_MADE, made); window.removeEventListener(EVENT_GONE, gone); };
  }, [space, projects]);
  // A chat with Mobius not begun yet, on Home or beside the space's work: its first message makes it the space's
  // thread. Not beside a tab from outside the space (the one the list offers to add): that work is not the space's.
  const shownWork = work.tabs.find((t) => t.id === work.active);
  const spaceWork = app === 'agent' || !shownWork || workInSpace([shownWork], workProjects, space, null).length > 0;
  const spaceChat = spaceInfo !== null && spaceWork && !settingsOpen && conversation.state.items.length === 0 && botOfConversation(conversation.state.conversation, botIds) === MAIN_BOT_ID;
  const spaceKept = useMemo(() => (spaceNow ? workKeptClosed(spaceNow, work.tabs) : []), [spaceNow, work.tabs]);
  const workListed = useMemo(() => new Set(workInSpace(work.tabs, workProjects, space, work.active).map((t) => t.id)), [work, workProjects, space]);
  const workMarks = workMarksOf(work, { busyIn, files: turnMarks.files, waiting: (id) => !!waiting[id as AppId] });
  return {
    pageIcons, workProjects, space, movedSeen, seeMoved, chooseSpace, spaceSheet, setSpaceSheet, makeSpace,
    setWorkGroup, spaceNow, spaceInfo, ways, listSpace, spaceChat, spaceKept, workListed, workMarks,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithSpaces = WithHandedWork & ReturnType<typeof useSpaces>;
