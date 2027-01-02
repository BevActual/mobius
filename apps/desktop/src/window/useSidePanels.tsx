// The main window, part 12: each app's own list at the side, and the pieces of other apps beside the work.
import { MoneySide } from '../apps/money/MoneySide';
import { type ReactNode, useRef, useMemo, useState, useEffect } from 'react';
import { botOfConversation, MAIN_BOT_ID } from '@mobius/shared';
import { type AppId, homeApp } from '../apps';
import { ConversationSidebar } from '../apps/home/ConversationSidebar';
import { ActivitySidebar } from '../apps/home/ActivityApp';
import { CommentsGroup } from '../common/pages/Comments';
import { spaceForList } from '../apps/tasks/tasks-goal';
import { TasksSidebar, TasksListPiece } from '../apps/tasks/Tasks';
import { CalendarSidebar, CalendarDayPiece } from '../apps/calendar/Calendar';
import { NotePiece } from '../apps/notes/NotePiece';
import { usePieces, type OpenPiece, showPiece, putAway, PIECE_APP, pieceName, piecePanelId, pieceFitsBeside, type MobiusWork, workToShow, pieceKey, putAwayMobius, workOpenIn } from '../common/between/pieces';
import { DocsSidebar } from '../apps/docs/Docs';
import { SheetsSidebar } from '../apps/sheets/Sheets';
import { MailSidebar, MailThreadPiece } from '../apps/mail/Mail';
import { MessagesSidebar } from '../apps/messages/Messages';
import { SlidesSidebar } from '../apps/slides/Slides';
import { CodeSidebar } from '../apps/code/Code';
import { VideoSidebar, MusicSidebar, PhotoSidebar, PaintSidebar, WhiteboardSidebar, CadSidebar, ThreeDSidebar, RoomsSidebar, CircuitsSidebar, PlaySidebar, MediaSidebar, RecorderSidebar, PasswordsSidebar, HealthSidebar, LabSidebar, MapsSidebar, MoneySidebar, DesignSidebar } from '../lazy-apps';
import { newView } from '../apps/database/views/Views';
import { ResearchSidebar } from '../apps/docs/research/Research';
import { feeds as readerFeeds, FeedsSection } from '../apps/browser/reader/ReaderFeeds';
import { ARCHIVE } from '../apps/browser/reader/reader-format';
import { DatabaseSidebar } from '../apps/database/Database';
import { TerminalSidebar } from '../apps/code/terminal/Terminal';
import { ReviewSidebar } from '../review/Review';
import { BrowserSidebar } from '../apps/browser/Browser';
import { ExtensionsSidebar } from '../apps/store/Extensions';
import { FilesSidebar, FilePiece } from '../apps/files/Files';
import { NotesList } from '../apps/notes/NotesList';
import { EDGE_W } from './dock-fit';
import { MOTION_WORDS, NOTEBOOK_WORDS, TYPE_WORDS } from '../common/people/guest-words';
import { ContactsSidebar } from '../apps/contacts/ContactsApp';
import { SidebarHead } from './SidebarHead';
import { PieceResults } from '../mobius/PieceResult';
import { type PanelSpec, PanelLayout } from '../ui';
import { sideIcon, NO_PANELS, LIST_HANDED, ALONE } from './parts';
import type { WithShortcuts } from './useShortcuts';
import type { Later } from './later';

export function useSidePanels(w: WithShortcuts, later: Later) {
  const {
    reading, browser, newTab, surface, openRight, setFocusToken, downloads, pinnedPages, active, inReader, openApp,
    setNotice, inActivity, activityFeed, conversation, inChanges, review, bots, archive, sideMode,
    setSideMode, agentView, setAgentView, botIds, wiki, inWiki, wikiPlace, setWikiPlace, wikiIncoming, inNotesList,
    listSpace, spaceInfo, projects, syncedIn, notes, notesSort, liveMarks, waits, pinnedNotes, files, mail, chat, inDocsList, docs, calendar,
    createFor, tasks, pinnedLists, extPlace, setExtPlace, skills, video, songs, photos, paint, terminal, databases,
    formsGuest, inViews, inForms, views, viewMarks, research, boards, motion, cad, scenes, homes, circuits, games, media, recorder, pw, faces,
    contacts, books, health, lab, maps, code, guest, nbooks, inNotebook, inMotion, shows, setChatOpen, sheets, designs, slides, inAgents,
    createInList, favourites, appearance, openComments, commentDoc, setCommentFocus, ownListRef, setShowEvent, app,
    split, panes, windowWidth, rightOpen, rightFloating, rightWidth, setSettingsSlot, settingsOpen, ownListPanels,
  } = w;
  // An app's own list (OWN_LIST): the same list as before, under the panel's header, with New and the pinned items.
  // Read later (Reader folded into the Browser): the articles in every list, newest first.
  // Finished ones (the Archive) are found by searching the panel.
  const readLater = reading.notebooks.flatMap((nb) => nb.pages.map((pg) => ({ path: pg.path, title: pg.title, modified: pg.modified, done: nb.name === ARCHIVE })))
    .sort((x, y) => Number(x.done) - Number(y.done) || y.modified - x.modified).map(({ path, title, done }) => ({ path, title, done }));
  const ownListBody = (id: AppId): ReactNode => {
    const browserSidebar = <BrowserSidebar tabs={browser.tabs} pin={null} onNewTab={newTab} onAsk={surface.hasPage ? () => { openRight(); setFocusToken((n) => n + 1); } : undefined} downloads={downloads} pinnedPages={pinnedPages} onPinPage={(t) => later.current.togglePin({ kind: 'page', id: t.url, title: t.title || t.url })} onOpenBookmark={(url) => { if (active) void window.mobius.browser.navigate(active.id, url); else void window.mobius.browser.open(url); }} readLater={readLater} reading={inReader ? (reading.page?.path ?? null) : null} onRead={(a) => { readerFeeds.show(null); openApp('reader'); void reading.open(a.path, a.title); }} onShowTab={inReader ? () => openApp('browser') : undefined} split={browser.split ?? null} onSay={setNotice} feeds={<FeedsSection inReader={inReader} onShow={() => openApp('reader')} />} />;
    const list = (() => {
      switch (id) {
        case 'agent':
          return inActivity ? <ActivitySidebar feed={activityFeed} conversations={conversation.list} pin={null} /> : inChanges ? <ReviewSidebar review={review} pin={null} /> : (
            <ConversationSidebar
              conversations={conversation.list}
              active={conversation.id}
              canStartNew={conversation.state.items.length > 0 || conversation.state.busy}
              onNew={() => conversation.newConversation()}
              bots={bots.bots}
              archived={archive.archived}
              {...(archive.archive ? { onArchive: archive.archive } : {})}
              mode={sideMode}
              onMode={setSideMode}
              agentView={agentView}
              onShowAgent={setAgentView}
              onNewWithBot={(bot) => conversation.newConversation(bot)}
              onMoveBot={bots.move}
              onRemoveBot={async (bot) => {
                const wasHere = botOfConversation(conversation.id, botIds) === bot;
                const result = await bots.remove(bot);
                if (result.ok && wasHere) conversation.startFresh(MAIN_BOT_ID);
                if (result.ok && agentView?.kind === 'show' && agentView.id === bot) setAgentView(null);
                void conversation.refresh();
                return result;
              }}
              onSelect={conversation.select}
              onOpenSchedules={() => later.current.openSettingsAt('schedules')}
              onDelete={conversation.remove}
            />
          );
        case 'notes':
        case 'cards':
        case 'wiki':
          return <NotesList wiki={wiki} showing={inWiki} place={wikiPlace} onPlace={(place) => { setWikiPlace(place); openApp('wiki'); }} onEnter={() => { setWikiPlace({ kind: 'page' }); openApp('wiki'); }} incoming={wikiIncoming} pageIcon={sideIcon('wiki')} guests={inNotesList} icon={sideIcon('notes')} onHost={() => openApp('notes')} folder="notes" space={listSpace('notes')} synced={syncedIn('notes')} notes={notes} sort={notesSort} tags pin={null} changed={waits.marks.notes} pinned={pinnedNotes} onPin={(path, title) => later.current.togglePin({ kind: 'note', id: path, title })} starts={later.current.startsFor('notes')} onStart={later.current.startWithMobius} />;
        case 'files':
          return <FilesSidebar files={files} pin={null} />;
        case 'mail':
          return <MailSidebar mail={mail} pin={null} starts={later.current.startsFor('mail')} onStart={later.current.startWithMobius} />;
        case 'messages':
          return <MessagesSidebar messages={chat} pin={null} />;
        case 'docs':
        case 'pdf':
        case 'publish':
          return <DocsSidebar guests={inDocsList} icon={sideIcon('docs')} onHost={() => openApp('docs')} space={listSpace('docs')} synced={syncedIn('docs')} docs={docs} pin={null} changed={waits.marks.docs} starts={later.current.startsFor('docs')} onStart={later.current.startWithMobius} />;
        case 'calendar':
          return <CalendarSidebar calendar={calendar} pin={null} changed={waits.marks.calendars} review={waits.calendars} onNew={createFor('calendar')!.run} starts={later.current.startsFor('calendar')} onStart={later.current.startWithMobius} />;
        case 'tasks':
          // `onMade`: the first list made in a space is that space's (docs/design/tasks.md).
          return <TasksSidebar tasks={tasks} pin={null} onMade={spaceForList(spaceInfo, tasks) ? (list) => void projects.setDetails(spaceInfo!.id, { list }) : undefined} changed={waits.marks.lists} pinned={pinnedLists} onPin={(name) => later.current.togglePin({ kind: 'list', id: name, title: name })} starts={later.current.startsFor('tasks')} onStart={later.current.startWithMobius} />;
        case 'skills':
          return <ExtensionsSidebar place={extPlace} onPlace={setExtPlace} skills={skills} pin={null} changed={waits.marks.skills} />
        case 'video':
        case 'motion':
          return <VideoSidebar video={video} animations={guest('motion', motion, MOTION_WORDS)} onVideo={inMotion ? () => openApp('video') : undefined} pin={null} changed={waits.marks.video} />
        case 'studio':
          return <MusicSidebar songs={songs} pin={null} changed={waits.marks.songs} starts={later.current.startsFor('studio')} onStart={later.current.startWithMobius} />
        case 'photo':
          return <PhotoSidebar photos={photos} pin={null} changed={waits.marks.photos} />
        case 'canvas':
          return <PaintSidebar paint={paint} />
        case 'terminal':
          return <TerminalSidebar term={terminal} pin={null} />
        case 'database':
        case 'views':
        case 'forms':
          // Views are Database's pages (fold-in): dashboards listed under the databases.
          return <DatabaseSidebar db={databases} pin={null} changed={waits.marks.databases} forms={formsGuest} onDatabase={inViews || inForms ? () => openApp('database') : undefined}
            views={{ pages: views.notebooks.flatMap((nb) => nb.pages), current: inViews ? (views.page?.path ?? null) : null, changed: viewMarks, onOpen: (path, title) => { openApp('views'); void views.open(path, title); }, onNew: () => { openApp('views'); newView(views); } }} />
        case 'reader':
          // Reader is the Browser's reader mode (fold-in, 2026-11-22): the same tabs panel, with the article current in Read later.
          return browserSidebar;
        case 'research':
          return <ResearchSidebar research={research} pin={null} changed={waits.marks.research} starts={later.current.startsFor('research')} onStart={later.current.startWithMobius} />
        case 'board':
          return <WhiteboardSidebar boards={boards} pin={null} changed={waits.marks.boards} starts={later.current.startsFor('board')} onStart={later.current.startWithMobius} />
        case 'cad':
          return <CadSidebar cad={cad} pin={null} starts={later.current.startsFor('cad')} onStart={later.current.startWithMobius} />
        case 'scene':
          return <ThreeDSidebar scene={scenes} pin={null} starts={later.current.startsFor('scene')} onStart={later.current.startWithMobius} />
        case 'play':
          return <PlaySidebar games={games} pin={null} starts={later.current.startsFor('play')} onStart={later.current.startWithMobius} />;
        case 'circuits':
          return <CircuitsSidebar circuits={circuits} pin={null} starts={later.current.startsFor('circuits')} onStart={later.current.startWithMobius} />;
        case 'rooms':
          return <RoomsSidebar rooms={homes} pin={null} starts={later.current.startsFor('rooms')} onStart={later.current.startWithMobius} />;
        case 'media':
          return <MediaSidebar media={media} />;
        case 'recorder':
          return <RecorderSidebar recorder={recorder} />;
        case 'passwords':
          return <PasswordsSidebar pw={pw} />;
        case 'contacts':
          return <ContactsSidebar c={contacts} />;
        case 'lab':
          return <LabSidebar lab={lab} pin={null} starts={later.current.startsFor('lab')} onStart={later.current.startWithMobius} />;
        case 'maps':
          return <MapsSidebar maps={maps} pin={null} starts={later.current.startsFor('maps')} onStart={later.current.startWithMobius} />;
        case 'health':
          return <HealthSidebar health={health} pin={null} starts={later.current.startsFor('health')} onStart={later.current.startWithMobius} />;
        case 'money':
          {
            const shelf = <MoneySidebar books={books} pin={null} starts={later.current.startsFor('money')} onStart={later.current.startWithMobius} />;
            return books.page ? <MoneySide>{books.notebooks.reduce((n, nb) => n + nb.pages.length, 0) > 1 && shelf}</MoneySide> : shelf;
          }
        case 'code':
        case 'notebook':
          return <CodeSidebar code={code} space={spaceInfo ? { name: spaceInfo.name, projects: (spaceInfo.items ?? []).filter((i) => i.app === 'code').map((i) => { try { return String((JSON.parse(i.ref) as { project?: unknown }).project ?? ''); } catch { return ''; } }) } : undefined} notebooks={guest('notebook', nbooks, NOTEBOOK_WORDS)} onCode={inNotebook ? () => openApp('code') : undefined} pin={null} changed={waits.marks.code} starts={later.current.startsFor('code')} onStart={later.current.startWithMobius} onReview={(prompt, item) => { if (!shows('agent')) setChatOpen(true); void conversation.send(prompt, [item], { ask: true }); }} />
        case 'sheets':
          return <SheetsSidebar space={listSpace('sheets')} sheets={sheets} pin={null} changed={waits.marks.sheets} starts={later.current.startsFor('sheets')} onStart={later.current.startWithMobius} />
        case 'design':
        case 'type':
          return <DesignSidebar designs={designs} guests={[guest('type', faces, TYPE_WORDS)]} icon={sideIcon('design')} onHost={() => openApp('design')} pin={null} changed={waits.marks.designs} starts={later.current.startsFor('design')} onStart={later.current.startWithMobius} />
        case 'slides':
          return <SlidesSidebar space={listSpace('slides')} slides={slides} pin={null} changed={waits.marks.slides} starts={later.current.startsFor('slides')} onStart={later.current.startWithMobius} />
        case 'browser':
          return browserSidebar;
        default:
          return null;
      }
    })();
    return (
      <SidebarHead
        create={(id === 'agent' && (inActivity || inAgents)) || createInList.includes(id) ? undefined : createFor(id)}
        favourites={favourites}
        onOpenFavourite={later.current.openFavourite}
        onUnpin={later.current.togglePin}
        onReorderFavourites={(next) => void appearance.set({ favourites: next })}
        currentFavourite={later.current.currentFavourite}
      >
        {list}
        <CommentsGroup threads={openComments} onOpen={(t) => { if (t.doc === commentDoc) setCommentFocus(t.id); }} />
      </SidebarHead>
    );
  };
  ownListRef.current = ownListBody;
  // Pieces (docs/design/pieces.md): the shell's panels, in every app's right dock until put away. Each body is drawn
  // from the latest render through the ref, as the lists are.
  const openPieces = usePieces();
  /** Calendar at a day, with an event open (as the Inbox's Answer does). */
  const openCalendarAt = (date: string, event?: string) => {
    openApp('calendar');
    const day = new Date(`${date}T12:00:00`);
    if (Number.isNaN(day.getTime())) return;
    calendar.showDay(day);
    if (event) setShowEvent((was) => ({ id: event, date, n: (was?.n ?? 0) + 1 }));
  };
  const pieceBody = (p: OpenPiece): ReactNode => (p.kind === 'tasks.list' ? <TasksListPiece tasks={tasks} list={p.item} />
    : p.kind === 'calendar.day' ? <CalendarDayPiece calendar={calendar} day={p.item} onDay={(day) => showPiece('calendar.day', day, p.by)} onOpen={(date, event) => openCalendarAt(date, event)} />
    : p.kind === 'mail.thread' ? <MailThreadPiece mail={mail} id={p.item} onGone={() => putAway(p.kind, p.item)} />
    : p.kind === 'notes.page' ? <NotePiece path={p.item} onGone={() => putAway(p.kind, p.item)} />
    : p.kind === 'docs.page' ? <NotePiece store="docs" path={p.item} onGone={() => putAway(p.kind, p.item)} />
    : p.kind === 'files.file' ? <FilePiece path={p.item} /> : null);
  const pieceBodyRef = useRef(pieceBody);
  pieceBodyRef.current = pieceBody;
  const openPieceInApp = (p: OpenPiece) => {
    openApp(PIECE_APP[p.kind].app);
    if (p.kind === 'tasks.list') tasks.setView({ kind: 'list', name: p.item });
    if (p.kind === 'mail.thread') void mail.read(p.item);
    if (p.kind === 'notes.page') void notes.open(p.item, p.title);
    if (p.kind === 'docs.page') void docs.open(p.item, p.title);
    if (p.kind === 'files.file') files.reveal(p.item);
    if (p.kind === 'calendar.day') calendar.showDay(p.item === 'today' ? new Date() : new Date(`${p.item}T12:00:00`));
  };
  const openPieceRef = useRef(openPieceInApp);
  openPieceRef.current = openPieceInApp;
  const piecePanels = useMemo<readonly PanelSpec[]>(() => openPieces.map((p) => {
    const from = PIECE_APP[p.kind].name;
    const name = pieceName(p);
    return {
      id: piecePanelId(p),
      name,
      label: `${name}, from ${from}`,
      dock: 'right',
      shown: true,
      min: { width: 260 },
      mobius: p.by === 'mobius',
      hideLabel: `Put away ${name}`,
      onHide: () => putAway(p.kind, p.item),
      actions: <button type="button" title={`Open ${name} in ${from}`} onClick={() => openPieceRef.current(p)}>Open in {from}</button>,
      // Using a piece Mobius brought makes it the person's: it stays when Mobius's work is done.
      render: () => (
        <div className="piece-body" onPointerDownCapture={(e) => { if (p.by === 'mobius' && !(e.target instanceof Element && e.target.closest('.review-btn'))) showPiece(p.kind, p.item, 'you', p.title); }}>
          {pieceBodyRef.current(p)}
        </div>
      ),
    } satisfies PanelSpec;
  }), [openPieces]);
  // A conversation open in Mail on screen is not shown again in its piece beside it.
  const mailOnScreen = app === 'mail' || (split && panes.includes('mail'));
  // Nor is the list open in Tasks on screen.
  const tasksOnScreen = app === 'tasks' || (split && panes.includes('tasks'));
  // Nor the page open in Notes on screen.
  const notesOnScreen = app === 'notes' || (split && panes.includes('notes'));
  const docsOnScreen = app === 'docs' || (split && panes.includes('docs'));
  // How wide the page is beside the Mobius dock decides where a piece Mobius brings goes (pieces.ts, PIECE_ROOM).
  // On the Desk a thread is a page of its own, with no panels beside it (docs/design/desk.md).
  const piecesAsCards = (app === 'agent' && !split) || !pieceFitsBeside(windowWidth - EDGE_W - (rightOpen && !rightFloating ? rightWidth : 0));
  const shownPieces = useMemo(() => {
    const same = new Set<string>();
    if (mailOnScreen && mail.open) same.add(piecePanelId({ kind: 'mail.thread', item: mail.open.id }));
    if (tasksOnScreen && tasks.view.kind === 'list') same.add(piecePanelId({ kind: 'tasks.list', item: tasks.view.name }));
    if (notesOnScreen && notes.page) same.add(piecePanelId({ kind: 'notes.page', item: notes.page.path }));
    if (docsOnScreen && docs.page) same.add(piecePanelId({ kind: 'docs.page', item: docs.page.path }));
    // A narrow window has no room for a piece beside the page and Mobius: the ones Mobius brought go under its reply.
    if (piecesAsCards) for (const p of piecePanels) if (p.mobius) same.add(p.id);
    return same.size === 0 ? piecePanels : piecePanels.filter((p) => !same.has(p.id));
  }, [piecePanels, mailOnScreen, mail.open, tasksOnScreen, tasks.view, notesOnScreen, notes.page, docsOnScreen, docs.page, piecesAsCards]);
  const pieceCards = piecesAsCards ? (
    <PieceResults pieces={openPieces.filter((p) => p.by === 'mobius')} body={(p) => pieceBodyRef.current(p)}
      onOpen={(p) => openPieceRef.current(p)} onBeside={(p) => showPiece(p.kind, p.item, 'you', p.title)} onPutAway={(p) => putAway(p.kind, p.item)} />
  ) : null;
  // Mobius brings up the piece it works in (docs/design/pieces.md, round 3): the first list, day or conversation a turn
  // changes comes beside the work, once a turn, unless its app is on screen. The pill says so first. A piece Mobius
  // brought goes when its work is kept or discarded, unless the person used it; Esc puts Mobius's pieces away.
  const mobiusWork = useMemo<MobiusWork>(() => ({
    lists: liveMarks.lists,
    days: new Map(calendar.suggestions.map((s) => [s.id, s.start.slice(0, 10)])),
    drafts: new Map(mail.drafts.filter((d) => d.by === 'mobius' && d.replyTo).map((d) => [d.id, { replyTo: d.replyTo!, title: d.subject }])),
  }), [liveMarks.lists, calendar.suggestions, mail.drafts]);
  const workNow = useRef(mobiusWork);
  workNow.current = mobiusWork;
  const turnWork = useRef<{ before: MobiusWork; brought: boolean } | null>(null);
  const broughtPieces = useRef(new Set<string>());
  const [bringing, setBringing] = useState<string | null>(null);
  const turnBusy = conversation.state.busy;
  useEffect(() => { if (turnBusy) turnWork.current = { before: workNow.current, brought: false }; }, [turnBusy, conversation.state.conversation]);
  const piecesAsCardsRef = useRef(piecesAsCards);
  piecesAsCardsRef.current = piecesAsCards;
  const onScreenRef = useRef<(a: AppId) => boolean>(() => false);
  onScreenRef.current = (a) => app === a || (split && panes.includes(a));
  useEffect(() => {
    const turn = turnWork.current;
    if (!turn || turn.brought) return;
    const next = workToShow(turn.before, mobiusWork);
    if (!next) return;
    turn.brought = true;
    const from = PIECE_APP[next.kind];
    if (onScreenRef.current(from.app)) return;
    if (!openPieces.some((p) => pieceKey(p) === pieceKey(next) && p.by === 'you')) broughtPieces.current.add(pieceKey(next));
    showPiece(next.kind, next.item, 'mobius', next.title);
    // Under the reply it needs no notice: it comes where the person is already looking.
    if (!piecesAsCardsRef.current) setBringing(`Showing ${pieceName(next)}, from ${from.name}`);
  }, [mobiusWork]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!bringing) return undefined;
    const t = setTimeout(() => setBringing(null), 4000);
    return () => clearTimeout(t);
  }, [bringing]);
  useEffect(() => {
    if (turnBusy || broughtPieces.current.size === 0) return undefined;
    // A moment's grace: the turn's marks settle as it ends.
    const t = setTimeout(() => {
      putAwayMobius((p) => broughtPieces.current.has(pieceKey(p)) && !workOpenIn(p, workNow.current));
      for (const key of [...broughtPieces.current]) if (!openPiecesRef.current.some((p) => pieceKey(p) === key && p.by === 'mobius')) broughtPieces.current.delete(key);
    }, 800);
    return () => clearTimeout(t);
  }, [turnBusy, mobiusWork]);
  // Mobius's show tools: the person asked to see it, so it is theirs and stays (no dashed edge, not put away). Only for
  // the conversation open here; background work never brings pieces.
  const openConversation = useRef(conversation.state.conversation);
  openConversation.current = conversation.state.conversation;
  useEffect(() => window.mobius.pieces?.onShow((s) => {
    if (s.conversation !== openConversation.current) return;
    showPiece(s.kind, s.item, 'you', s.title);
  }), []);
  // A piece whose thing is gone (a list deleted, a message removed) puts itself away rather than say so.
  useEffect(() => {
    // Not while a turn runs, nor for a list Mobius is making: the lists catch up a moment later.
    if (!tasks.available || !tasks.loaded || turnBusy) return;
    for (const p of openPieces) {
      if (p.kind === 'tasks.list' && !liveMarks.lists.has(p.item) && !tasks.lists.some((l) => l.name === p.item)) putAway(p.kind, p.item);
    }
  }, [openPieces, tasks.available, tasks.loaded, tasks.lists, turnBusy, liveMarks.lists]);
  const openPiecesRef = useRef(openPieces);
  openPiecesRef.current = openPieces;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const at = e.target instanceof Element ? e.target : null;
      if (at?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]')) return;
      putAwayMobius();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const settingsPanels = useMemo<readonly PanelSpec[]>(() => [
    // Settings' Sections panel: always there, as in System Settings. Hidden, it left only the page that was open and no
    // way to another.
    { id: 'list', name: 'Sections', dock: 'left', shown: true, fixed: true, render: () => <div ref={setSettingsSlot} className="settings-side" /> },
  ], []);
  const listFor = (id: AppId): readonly PanelSpec[] => (settingsOpen || ALONE ? NO_PANELS : ownListPanels[id] ?? NO_PANELS);
  const withOwnList = (id: AppId, content: ReactNode): ReactNode => {
    const panels = ownListPanels[id];
    return panels && !LIST_HANDED.includes(id) ? <PanelLayout app={homeApp(id)} panels={settingsOpen || ALONE ? NO_PANELS : panels} away={settingsOpen}>{content}</PanelLayout> : content;
  };
  return {
    openPieces, shownPieces, pieceCards, bringing, settingsPanels, listFor, withOwnList,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithSidePanels = WithShortcuts & ReturnType<typeof useSidePanels>;
