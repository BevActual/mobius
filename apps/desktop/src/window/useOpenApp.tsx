// The main window, part 3: opening an app, and showing what Mobius or another app changed while you were elsewhere.
import { useEffect, useState, useCallback } from 'react';
import { type CalendarMeeting, isNotesFailure } from '@mobius/shared';
import { type AppId, findApp, isAvailable, noteOpened } from '../apps';
import { openStoreItem } from '../apps/store/Extensions';
import { type WorkState, restored as workRestored, kept as workKept } from './work-tabs';
import { joinCall } from '../apps/messages/messages-call';
import { WORK_WINDOW, WORK_KEY, SPACE_KEY, ALONE } from './parts';
import type { WithPanes } from './usePanes';

export function useOpenApp(w: WithPanes) {
  const {
    
    here, setChanged, setMobiusChanged, setApp,
    setSettingsOpen, setExtPlace, chat, code, app,
  } = w;
  useEffect(() => {
    const visible = (id: AppId) => here.current.app === id || here.current.other === id;
    const mark = (id: AppId, by: string) => { if (visible(id)) return; setChanged((s) => new Set(s).add(id)); if (by === 'assistant') setMobiusChanged((s) => new Set(s).add(id)); };
    // What the person did themselves is not news to them.
    const said = (id: AppId) => (c: { by: string }) => { if (c.by !== 'person' && c.by !== 'undo') mark(id, c.by); };
    const m = window.mobius;
    const offs = [
      m.notes?.onChanged(said('notes')), m.tasks?.onChanged(said('tasks')), m.designs?.onChanged(said('design')),
      m.boards?.onChanged(said('board')), m.publish?.onChanged(said('publish')), m.motion?.onChanged(said('motion')),
      m.cad?.onChanged(said('cad')), m.scene?.onChanged(said('scene')), m.rooms?.onChanged(said('rooms')),
      m.circuits?.onChanged(said('circuits')), m.play?.onChanged(said('play')), m.notebooks?.onChanged(said('notebook')),
      m.money?.onChanged(said('money')), m.health?.onChanged(said('health')), m.lab?.onChanged(said('lab')), m.maps?.onChanged(said('maps')), m.forms?.onChanged(said('forms')),
      m.cards?.onChanged(said('cards')), m.pdf?.onChanged(said('pdf')), m.type?.onChanged(said('type')),
      m.views?.onChanged(said('views')), m.research?.onChanged(said('research')),
      m.databases?.onChanged(said('database')), m.reading?.onChanged(said('reader')), m.docs?.onChanged(said('docs')),
      m.slides?.onChanged(said('slides')), m.sheets?.onChanged(said('sheets')),
      m.calendar?.onChanged(said('calendar')),
      m.mail?.onChanged((c) => { if (c.by === 'assistant' || c.by === 'another app') mark('mail', c.by); }),
    ];
    return () => offs.forEach((off) => off?.());
  }, []);
  // Work tabs (docs/design/work-tabs.md): a tab for each thing open, kept for the next time Mobius opens.
  const [work, setWork] = useState<WorkState>(() => { try { return workRestored(WORK_WINDOW ? null : localStorage.getItem(WORK_KEY), (id) => !!findApp(id)); } catch { return workRestored(null, () => false); } });
  useEffect(() => { if (WORK_WINDOW) return; try { localStorage.setItem(WORK_KEY, workKept(work)); } catch { /* a full or closed store: the tabs last while Mobius is open */ } }, [work]);
  // The space (a project) the list at the left is showing; '' is Everything (docs/design/spaces.md).
  const [spaceChosen, setSpaceChosen] = useState(() => { try { return (WORK_WINDOW ? null : localStorage.getItem(SPACE_KEY)) ?? ''; } catch { return ''; } });
  // Going to an app leaves Settings (from the launcher, a shortcut or a link), so the app chosen is the one showing.
  // An app not added yet opens its page in Store, where it can be added.
  const openApp = useCallback((id: AppId) => {
    // A window that holds one document has no other apps: they open in the main window.
    if (ALONE && id !== ALONE) { void window.mobius.windows?.send?.({ app: id }).catch(() => undefined); return; }
    if (isAvailable(id)) { setApp(id); setSettingsOpen(false); }
    else if (findApp(id)?.available) { setExtPlace('apps'); openStoreItem(id); setApp('skills'); setSettingsOpen(false); }
  }, []);
  // An event's team call: Join call opens Messages in its conversation and joins.
  const joinTeamCall = useCallback((m: CalendarMeeting, name: string) => {
    openApp('messages');
    chat.choose({ account: m.account, channel: m.room });
    void joinCall(m.account, m.room, name);
  }, [chat, openApp]);
  /**
   * Design's Open as React in Code: the component file goes in the open Code project (a new one named after the design
   * when none is open), under src/design/, never over a file that is there, and opens in Code.
   */
  const openDesignInCode = async (file: string, text: string, design: string): Promise<string | null> => {
    const api = window.mobius.code;
    if (!api) return 'Code is not available.';
    const project = code.project ?? (await code.createProject(design));
    if (!project) return 'A Code project could not be made for it.';
    const stem = file.replace(/\.tsx$/, '');
    let path = `src/design/${file}`;
    for (let k = 2; k < 100; k++) {
      const there = await api.read(project, path);
      if (isNotesFailure(there)) break;
      path = `src/design/${stem}${k}.tsx`;
    }
    const done = await api.save(project, path, text, null);
    if (isNotesFailure(done)) return done.message;
    if (code.project === project) { await code.reload(); await code.openFile(path, project); } else await code.openProject(project, path);
    openApp('code');
    return null;
  };
  // However an app was opened (the sidebar, the hub, a shortcut, a pinned item), it goes to the top of Recent.
  useEffect(() => noteOpened(app), [app]);
  return {
    work, setWork, spaceChosen, setSpaceChosen, openApp, joinTeamCall, openDesignInCode,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithOpenApp = WithPanes & ReturnType<typeof useOpenApp>;
