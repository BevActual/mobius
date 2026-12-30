import { useEffect, useRef } from 'react';
import type { AppId } from '../../apps';
import { ownFolder, setOwnFolder } from '../../common/library/own-folder';
import type { NotesState } from '../../common/library/useNotes';
import { targetOfRef } from '../../common/work/search-hub';
import { thingOf as kindOf } from '../../things';
import { WORK_WINDOW } from '../parts';
import type { WithOpening } from '../useOpening';
import { byUse, readUsed, thingOf, type DeskThing } from './desk-view';
import { useDeskOn } from './desk-on';
import { projectOf } from '../work-tabs';

/**
 * An app opened in a space, while the Desk is on (docs/design/desk.md): it shows what the space last had in it, never
 * another space's thing, and what is made there is kept in the space's own folder.
 */
export function useSpaceApp(w: WithOpening) {
  const { space, spaceInfo, workProjects, work, docs, notes, slides, designs, boards, filed, sheets, app, openApp, openTarget, chooseWork } = w;
  const on = useDeskOn() && !WORK_WINDOW && space !== '' && spaceInfo !== null;
  const stores: Partial<Record<string, { clear: () => Promise<boolean> }>> = { docs, notes, slides, design: designs, board: boards, ...filed, sheets };

  /** What the space last had in this app, open or kept. */
  const last = (id: AppId): DeskThing | null => {
    const open = work.tabs.filter((t) => t.app === id && t.ref && !t.away && projectOf(t, workProjects) === space).map((t) => ({ ...thingOf(t), tab: t.id }));
    const kept = (spaceInfo?.items ?? []).filter((i) => i.app === id).map(thingOf).filter((t) => !open.some((o) => o.key === t.key));
    return byUse<DeskThing>([...open, ...kept], readUsed())[0] ?? null;
  };
  /** Opens the app on the space's own; false where that is for the app itself to say. */
  const openInSpace = (id: AppId): boolean => {
    if (!on) return false;
    if (id === 'tasks' && spaceInfo.list) { openTarget({ app: 'tasks', list: spaceInfo.list }); return true; }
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
  /** Makes a new page of a kind, opening its app. */
  const makeIn = (id: AppId, store: NotesState, first: string, title?: string): void => {
    void (async () => {
      // Not over another space's page, which would take the window there.
      if (on && app !== id) await store.clear();
      openApp(id);
      const into = (on ? await ownFolder(store) : null) ?? store.page?.path.split('/')[0] ?? store.notebooks[0]?.name ?? (await store.createNotebook(first));
      if (into) await store.createPage(into, title);
    })();
  };
  return { openInSpace, makeIn };
}
