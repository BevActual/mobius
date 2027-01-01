// The main window, part 3: opening an app, and showing what Mobius or another app changed while you were elsewhere.
import { useRef, useEffect, useState, useCallback } from 'react';
import { type CalendarMeeting, isNotesFailure } from '@mobius/shared';
import { type AppId, findApp, isAvailable, noteOpened } from '../apps';
import { openStoreItem } from '../apps/store/Extensions';
import { type WorkState, restored as workRestored, kept as workKept } from './work-tabs';
import { joinCall } from '../apps/messages/messages-call';
import { WORK_WINDOW, WORK_KEY, SPACE_KEY, ALONE } from './parts';
import type { WithPanes } from './usePanes';

export function useOpenApp(w: WithPanes) {
  const {
    notes, docs, slides, calendar, sheets, designs, boards, publish, motion, cad, scenes, homes, circuits, nbooks, books, health, maps,
    formsList, decks, faces, views, research, reading, databases, tasks, here, setChanged, setMobiusChanged, showBeside, setApp,
    setSettingsOpen, setExtPlace, chat, code, app,
  } = w;
  const notesNow = useRef(notes);
  notesNow.current = notes;
  const docsNow = useRef(docs);
  docsNow.current = docs;
  const slidesNow = useRef(slides);
  slidesNow.current = slides;
  const calendarNow = useRef(calendar);
  calendarNow.current = calendar;
  const sheetsNow = useRef(sheets);
  sheetsNow.current = sheets;
  const designsNow = useRef(designs);
  designsNow.current = designs;
  const boardsNow = useRef(boards);
  boardsNow.current = boards;
  const publishNow = useRef(publish);
  publishNow.current = publish;
  const motionNow = useRef(motion);
  motionNow.current = motion;
  const cadNow = useRef(cad);
  cadNow.current = cad;
  const scenesNow = useRef(scenes);
  scenesNow.current = scenes;
  const homesNow = useRef(homes);
  homesNow.current = homes;
  const circuitsNow = useRef(circuits);
  circuitsNow.current = circuits;
  const nbooksNow = useRef(nbooks);
  nbooksNow.current = nbooks;
  const booksNow = useRef(books);
  booksNow.current = books;
  const healthNow = useRef(health);
  healthNow.current = health;
  const mapsNow = useRef(maps);
  mapsNow.current = maps;
  const formsNow = useRef(formsList);
  formsNow.current = formsList;
  const decksNow = useRef(decks);
  decksNow.current = decks;
  const facesNow = useRef(faces);
  facesNow.current = faces;
  const viewsNow = useRef(views);
  viewsNow.current = views;
  const researchNow = useRef(research);
  researchNow.current = research;
  const readingNow = useRef(reading);
  readingNow.current = reading;
  const databasesNow = useRef(databases);
  databasesNow.current = databases;
  const tasksNow = useRef(tasks);
  tasksNow.current = tasks;
  useEffect(() => {
    const visible = (id: AppId) => here.current.app === id || here.current.other === id;
    const mark = (id: AppId, by: string) => { if (visible(id)) return; setChanged((s) => new Set(s).add(id)); if (by === 'assistant') setMobiusChanged((s) => new Set(s).add(id)); };
    const offNotes = window.mobius.notes?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('notes')) { void notesNow.current.open(c.path); return; }
      mark('notes', c.by);
    });
    const offTasks = window.mobius.tasks?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.list && showBeside('tasks')) { tasksNow.current.setView({ kind: 'list', name: c.list }); return; }
      mark('tasks', c.by);
    });
    const offDesigns = window.mobius.designs?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('design')) { void designsNow.current.open(c.path); return; }
      mark('design', c.by);
    });
    const offBoards = window.mobius.boards?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('board')) { void boardsNow.current.open(c.path); return; }
      mark('board', c.by);
    });
    const offPublish = window.mobius.publish?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('publish')) { void publishNow.current.open(c.path); return; }
      mark('publish', c.by);
    });
    const offMotion = window.mobius.motion?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('motion')) { void motionNow.current.open(c.path); return; }
      mark('motion', c.by);
    });
    const offCad = window.mobius.cad?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('cad')) { void cadNow.current.open(c.path); return; }
      mark('cad', c.by);
    });
    const offScene = window.mobius.scene?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('scene')) { void scenesNow.current.open(c.path); return; }
      mark('scene', c.by);
    });
    const offRooms = window.mobius.rooms?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('rooms')) { void homesNow.current.open(c.path); return; }
      mark('rooms', c.by);
    });
    const offCircuits = window.mobius.circuits?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('circuits')) { void circuitsNow.current.open(c.path); return; }
      mark('circuits', c.by);
    });
    const offNotebooks = window.mobius.notebooks?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('notebook')) { void nbooksNow.current.open(c.path); return; }
      mark('notebook', c.by);
    });
    const offMoney = window.mobius.money?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      // A year's transactions (`<book> files/<year>.csv`) changed: the book they belong to.
      const book = c.path?.replace(/ files\/[^/]*$/, '.json');
      if (c.by === 'assistant' && book && showBeside('money')) { void booksNow.current.open(book); return; }
      mark('money', c.by);
    });
    const offMaps = window.mobius.maps?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('maps')) { void mapsNow.current.open(c.path); return; }
      mark('maps', c.by);
    });
    const offHealth = window.mobius.health?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      // A year's food, sets or numbers changed: the record they belong to.
      const record = c.path?.replace(/ files\/[^/]*$/, '.json');
      if (c.by === 'assistant' && record && showBeside('health')) { void healthNow.current.open(record); return; }
      mark('health', c.by);
    });
    const offForms = window.mobius.forms?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      // The answers file (`<form> files/answers.csv`) changed: the form it belongs to.
      const form = c.path?.replace(/ files\/[^/]*$/, '.json');
      if (c.by === 'assistant' && form && showBeside('forms')) { void formsNow.current.open(form); return; }
      mark('forms', c.by);
    });
    const offCards = window.mobius.cards?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      // The review history (`<deck> files/reviews.csv`) changed: the deck it belongs to.
      const deck = c.path?.replace(/ files\/[^/]*$/, '.json');
      if (c.by === 'assistant' && deck && showBeside('cards')) { void decksNow.current.open(deck); return; }
      mark('cards', c.by);
    });
    const offPdf = window.mobius.pdf?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      mark('pdf', c.by);
    });
    const offType = window.mobius.type?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      // A file exported beside a typeface (`<family> files/…`) changed: the typeface it belongs to.
      const face = c.path?.replace(/ files\/.*$/, '.json');
      if (c.by === 'assistant' && face && showBeside('type')) { void facesNow.current.open(face); return; }
      mark('type', c.by);
    });
    const offViews = window.mobius.views?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('views')) { void viewsNow.current.open(c.path); return; }
      mark('views', c.by);
    });
    const offResearch = window.mobius.research?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('research')) { void researchNow.current.open(c.path); return; }
      mark('research', c.by);
    });
    const offDatabases = window.mobius.databases?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.name && showBeside('database')) { if (databasesNow.current.open !== c.name) void databasesNow.current.choose(c.name); return; }
      mark('database', c.by);
    });
    const offReading = window.mobius.reading?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('reader')) { void readingNow.current.open(c.path); return; }
      mark('reader', c.by);
    });
    const offDocs = window.mobius.docs?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('docs')) { void docsNow.current.open(c.path); return; }
      mark('docs', c.by);
    });
    const offSlides = window.mobius.slides?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('slides')) { void slidesNow.current.open(c.path); return; }
      mark('slides', c.by);
    });
    const offSheets = window.mobius.sheets?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.workbook && showBeside('sheets')) {
        const { workbook } = c;
        if (sheetsNow.current.data?.workbook !== workbook) void sheetsNow.current.refresh().then((list) => { const first = list.find((w) => w.name === workbook)?.sheets[0]; if (first) void sheetsNow.current.open(workbook, first); });
        return;
      }
      mark('sheets', c.by);
    });
    const offMail = window.mobius.mail?.onChanged((c) => {
      if (c.by === 'assistant') { if (!showBeside('mail')) mark('mail', c.by); return; }
      if (c.by === 'another app') mark('mail', c.by);
    });
    const offCalendar = window.mobius.calendar?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      // Beside the chat a week is too narrow to read (titles cut mid-word), so Mobius's changes show on today's Day view.
      if (c.by === 'assistant' && showBeside('calendar')) { calendarNow.current.showDay(new Date()); return; }
      mark('calendar', c.by);
    });
    return () => { offNotes?.(); offTasks?.(); offDocs?.(); offSheets?.(); offSlides?.(); offMail?.(); offCalendar?.(); offDesigns?.(); offBoards?.(); offPublish?.(); offMotion?.(); offCad?.(); offScene?.(); offRooms?.(); offCircuits?.(); offNotebooks?.(); offMoney?.(); offHealth?.(); offMaps?.(); offForms?.(); offCards?.(); offType?.(); offPdf?.(); offViews?.(); offResearch?.(); offReading?.(); offDatabases?.(); };
  }, [showBeside]);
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
