import { useEffect, useRef } from 'react';
import type { AppId } from '../../apps';
import { ownFolder, setOwnFolder } from '../../common/library/own-folder';
import { setOwnWork } from '../../common/library/own-work';
import type { NotesState } from '../../common/library/useNotes';
import { targetOfRef } from '../../common/work/search-hub';
import { thingOf as kindOf } from '../../things';
import { WORK_WINDOW } from '../parts';
import type { WithOpening } from '../useOpening';
import { byUse, isBlank, readUsed, thingOf, type DeskThing } from './desk-view';
import { closedAfter, closedThings, hasShelf, keepClosed, lastIn, showShelf } from './desk-shelf';
import { folderForNew } from '../../common/pages/docs-view';
import { grouped, pageOf, projectOf } from '../work-tabs';
import { ownTab } from '../../apps/browser/Browser';

/**
 * An app opened in a space, while the Desk is on (docs/design/desk.md): it shows what the space last had in it, never
 * another space's thing, and what is made there is kept in the space's own folder.
 */
export function useSpaceApp(w: WithOpening) {
  const { space, spaceInfo, workProjects, work, docs, notes, slides, designs, boards, filed, sheets, songs, research, reading, views, photos, paint, video, databases, code, recorder, app, browser, setWork, openApp, openTarget, chooseWork, homeTab, split } = w;
  const desk = !WORK_WINDOW, on = desk && space !== '' && spaceInfo !== null;
  const stores: Partial<Record<string, { clear: () => Promise<boolean> }>> = { docs, notes, slides, design: designs, board: boards, ...filed, sheets, studio: songs, research, reader: reading, views, photo: photos, canvas: paint, video, database: databases, code, recorder: { clear: async () => { recorder.openRecording(null); return false; } } };

  // What is closed on purpose in an app with a shelf stays closed until it is opened again.
  const openNow = work.tabs.filter((t) => t.ref && hasShelf(t.app as AppId)).map((t) => `${t.app} ${thingOf(t).key}`), openWas = useRef<readonly string[]>([]), openKeys = openNow.join('\n');
  useEffect(() => {
    const was = closedThings(), after = closedAfter(was, openWas.current, openNow);
    openWas.current = openNow;
    if (after !== was) keepClosed(after);
  }, [openKeys]); // eslint-disable-line react-hooks/exhaustive-deps

  /** What the space last had in this app, open or kept. */
  const last = (id: AppId): DeskThing | null => {
    const closed = hasShelf(id) ? closedThings() : [];
    const open = work.tabs.filter((t) => t.app === id && t.ref && !t.away && projectOf(t, workProjects) === space).map((t) => ({ ...thingOf(t), tab: t.id }));
    const kept = (spaceInfo?.items ?? []).filter((i) => i.app === id).map(thingOf).filter((t) => !open.some((o) => o.key === t.key) && !closed.includes(`${id} ${t.key}`));
    return byUse<DeskThing>([...open, ...kept], readUsed())[0] ?? null;
  };
  /** Opens the app on the space's own; false where that is for the app itself to say. */
  const openInSpace = (id: AppId): boolean => {
    // An app whose work is started on the Desk, with nothing to open: what it can start from shows there, also after its
    // last thing was closed. A split keeps its two sides.
    if (desk && !split && app !== id && hasShelf(id) && (on ? !last(id) : !work.tabs.some((t) => t.app === id && t.ref) && (!lastIn(id) || closedThings().some((k) => k.startsWith(`${id} `))))) { showShelf(id); if (app !== 'agent') homeTab.current(); return true; }
    // Notes opens on all its notes, a space's own in a space; a note's card, tab, link or search goes straight to it.
    if (desk && !split && id === 'notes' && app !== id) { void notes.clear().finally(() => openApp(id)); return true; }
    if (!on) return false;
    if (id === 'tasks' && spaceInfo.list) { openTarget({ app: 'tasks', list: spaceInfo.list }); return true; }
    // The Browser: the page the space had last, else a new one. Not the page another space or the Desk left showing.
    if (id === 'browser') {
      const shown = work.tabs.find((t) => t.id === work.active);
      if (app === id && shown && projectOf(shown, workProjects) === space) return false;
      const page = last(id), empty = work.tabs.find((t) => t.app === id && pageOf(t) !== null && !t.group && !t.pinned && isBlank(t));
      if (page?.tab !== undefined) chooseWork(page.tab);
      else if (empty) { setWork((s) => grouped(s, empty.id, space)); chooseWork(empty.id); }
      // Nothing opened in it yet: its own empty page is a new one.
      else if (browser.tabs.every((t) => !t.url || t.url === 'about:blank')) openApp(id);
      else void window.mobius.browser.open().then((made) => { ownTab(made); openApp(id); }, () => openApp(id));
      return true;
    }
    const store = stores[id];
    if (!store || app === id) return false;
    const thing = last(id);
    if (thing?.tab !== undefined) { chooseWork(thing.tab); return true; }
    const target = thing && targetOfRef(thing.ref);
    if (target) { openTarget(target, thing.label); return true; }
    // Nothing of the space's yet: the app opens with nothing in it, not with what another space left there.
    void store.clear().finally(() => openApp(id));
    return true;
  };
  // Whatever makes something new in the space, a button in the app too, puts it in the folder the space's others are in.
  const folder = useRef<Parameters<typeof setOwnFolder>[0]>(null);
  folder.current = !on ? null : (kind, folders) => {
    const id = kindOf(kind)?.app;
    const mine = (spaceInfo.items ?? []).filter((i) => i.app === id).map((i) => { const t = targetOfRef(i.ref); return t && 'path' in t && typeof t.path === 'string' ? t.path.split('/')[0]! : ''; });
    return mine.filter((name) => folders.includes(name)).at(-1) ?? spaceInfo.name;
  };
  useEffect(() => { setOwnFolder(on ? (kind, folders) => folder.current?.(kind, folders) ?? null : null); return () => setOwnFolder(null); }, [on]);
  // With nothing open, an app shows the space's own work, and opens nothing else by itself.
  const items = on ? spaceInfo.items : undefined, name = on ? spaceInfo.name : '';
  useEffect(() => {
    setOwnWork(on ? { name, holds: (kind, path) => {
      const id = kind === 'songs' ? 'studio' : kindOf(kind)?.app;
      return (items ?? []).some((i) => { const t = i.app === id ? targetOfRef(i.ref) : null; return !!t && ('path' in t ? t.path : 'workbook' in t ? t.workbook : null) === path; });
    } } : null);
    return () => setOwnWork(null);
  }, [on, name, items]);
  /** Makes a new page of a kind, opening its app. */
  const makeIn = (id: AppId, store: NotesState, first: string, title?: string, content?: string): void => {
    void (async () => {
      // Not over another space's page, which would take the window there.
      if (on && app !== id) await store.clear();
      openApp(id);
      const into = (on ? await ownFolder(store) : null) ?? folderForNew(store.page?.path, store.notebooks) ?? (await store.createNotebook(first));
      if (into) await store.createPage(into, title, content);
    })();
  };
  return { openInSpace, makeIn };
}
