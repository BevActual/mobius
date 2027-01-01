// The main window, part 16: what a pane draws for each app.
import type { ReactNode } from 'react';
import { MAX_CONTEXT_ITEM_CHARS, botOfConversation, MAIN_BOT_ID, splitSteps } from '@mobius/shared';
import { type AppId, recentItems, askAbout } from '../apps';
import { HomeStart } from '../apps/home/HomeStart';
import { pinnedApps } from '../launcher/Launcher';
import { noteContext, sheetItem } from '../mobius/surface';
import { ChatPanel } from '../mobius/ChatPanel';
import { ActivityPage } from '../apps/home/ActivityApp';
import { AgentPage } from '../apps/home/AgentPage';
import { TasksPage, TasksGlance } from '../apps/tasks/Tasks';
import { CalendarPage, CalendarGlance } from '../apps/calendar/Calendar';
import { DocEditor } from '../apps/docs/Docs';
import { SheetGrid, SheetsGlance } from '../apps/sheets/Sheets';
import { MailPage } from '../apps/mail/Mail';
import { MessagesPage } from '../apps/messages/Messages';
import { SlidesEditor } from '../apps/slides/Slides';
import { CodeEditor, CodeGlance } from '../apps/code/Code';
import { VideoEditor, MusicEditor, PhotoEditor, PaintEditor, DesignEditor, CadView, ThreeDView, CircuitsView, RoomsView, NotebookView, PasswordsView, MediaView, RecorderView, CardsView, PdfView, TypeView, FormsView, HealthView, MapsView, MoneyView, MotionView, PublishView, WhiteboardEditor } from '../lazy-apps';
import { ViewPage, PinnedView } from '../apps/database/views/Views';
import { ResearchPage } from '../apps/docs/research/Research';
import { researchSteps } from '../apps/docs/research/research-format';
import { ReaderPage } from '../apps/browser/reader/Reader';
import { DatabasePage } from '../apps/database/Database';
import { TerminalPage, TerminalPanel } from '../apps/code/terminal/Terminal';
import { ReviewPage } from '../review/Review';
import { BrowserPage } from '../apps/browser/Browser';
import { SkillEditor } from '../apps/store/Skills';
import { ExtensionsPage, SkillsToolbar, SkillList } from '../apps/store/Extensions';
import { FilesPage } from '../apps/files/Files';
import { MailActions } from '../apps/mail/MailPlan';
import { SpaceOverview, memoryPage, SpaceTools, SideThreads } from '../common/work/Projects';
import { FromMobius } from '../apps/notes/knowledge/KnowledgeDrafts';
import { SharedQueue, WantedPages, KindPages, RecentChanges, PageGraph, WikiPage } from '../apps/notes/knowledge/Wiki';
import { expandSlash } from '../apps/store/skill-format';
import { changeTarget } from '../common/work/actions';
import { Home } from '../apps/home/Home';
import { readRuns } from '../mobius/background';
import { progressText } from '../apps/tasks/task-progress';
import { codeTaskOf } from '../apps/code/code-task';
import { ABILITY_ITEM, markSaved, jobSteps, abilityAsk } from '../apps/store/ability-offer';
import { inboxItems } from '../apps/home/inbox';
import { restOfToday, homeAppRows } from '../apps/home/home-apps';
import { ContactsView } from '../apps/contacts/ContactsApp';
import { smartView } from '../common/time/tasks-view';
import { TasksGoal, TasksGoalOffer } from '../apps/tasks/tasks-goal';
import { spaceOnHome, comingUp } from '../common/work/projects-view';
import { SpaceWays } from './spaces/SpaceWays';
import { SpaceCards } from './spaces/SpaceCards';
import { NoteEditor } from '../apps/notes/NoteEditor';
import { toDeck, toDoc, toDraft, toNote } from '../apps/recorder/recorder-send';
import { notebookText, WORK_WINDOW, ALONE } from './parts';
import { deskOn } from './desk/desk-on';
import type { WithRequests } from './useRequests';
import { folderForNew } from '../common/pages/docs-view';

export function paneContentOf(w: WithRequests) {
  const {
    cover, onStartPage, launcherOpen, hubOpen, settingsOpen, menuOverPage, active, openApp, reading, browser, notes,
    ways, app, onNoteSelection, pinnedNotes, startWithMobius, meetingToken, liveMarks, conversation, projects, spaceInfo, tasks, listFor,
    taskFocus, docs, onWritingTool, onDocComments, slides, deckShares, onSlidesTool, extPlace, openSettingsAt, skills,
    video, openListening, songs, photos, paint, designs, openDesignInCode, askAboutDesign, files, openChangedFile,
    terminal, terminalFocus, askAboutTerminal, fixTerminal, databases, wikiPlace, wikiIncoming, wiki, askWiki,
    setWikiPlace, research, askingResearch, setAskingResearch, onResearch, views, viewApps, viewMarks, openViewTarget,
    cad, settings, coreStatus, shows, openRight, setFocusToken, scenes, homes, circuits, openTarget, nbooks, pw, media, recorder,
    decks, contacts, setMeetWith, mail, pdfs, setChatOpen, faces, formsList, books, health, maps, motion, publish, boards, code,
    surface, codeTaskRows, onStartTask, codeTaskWhy, onDraftReply, calendar, chat, clipTarget, sheets, sheetShares, askHereNow,
    eventToken, meetWith, showEvent, myAddresses, joinTeamCall, recordMeeting, inAgents, agentView, botIds, bots,
    setAgentView, setSideMode, inChanges, review, inActivity, activityFeed, spaceChat, cardsDue, mobiusChanged, activity,
    taskProgress, launch, movedSeen, chooseSpace, seeMoved, goToWork, ahead, threadIn, setSpaceSheet, homeView,
    learnedMemory, openRemembered, handoffs, savingAbility, setToast, codeReview, sendAsked, driveTasks, pieceCards,
    debugTest, inMail, triageMail, handBack, saveSettings, setSetup, focusToken, talkToken, incoming, setIncoming, openSettings,
    closeSettings, preferences, reloadSettings, openHub, appearance, inBrowser, inSheets, inPhoto, inVideo, inCode,
  } = w;
  const needsAi = settings !== null && !settings.configured && (!settings.baseUrl || settings.setupFailed === true);
  /** What one pane draws for an app. Each app is on screen at most once, so its state is never split in two. */
  const paneContent = (id: AppId): ReactNode => {
    switch (id) {
      case 'browser':
        return (
          <>
            {cover?.url && <img className="page-cover" src={cover.url} alt="" data-testid="page-cover" />}
            <BrowserPage onStartPage={onStartPage} hidden={launcherOpen || hubOpen || settingsOpen || menuOverPage || cover?.drawn === true || onStartPage} onOpen={(url) => { if (active) void window.mobius.browser.navigate(active.id, url); }} onRead={(path, title) => { openApp('reader'); void reading.open(path, title); }} split={browser.split ?? null} tabs={browser.tabs} peek={browser.peek ?? null} />
          </>
        );
      case 'notes':
        return <NoteEditor notes={notes} pinned={pinnedNotes} onOpen={openTarget} onWiki={(path, title) => { setWikiPlace({ kind: 'page' }); openApp('wiki'); void wiki.open(path, title); }} canEmail={mail.accounts.length > 0 && !!window.mobius.mail?.attachMade} onEvent={(e) => openTarget({ app: 'calendar', date: e.start.slice(0, 10), event: e.id })} autoFocus={app === 'notes'} onSelection={onNoteSelection} onAsk={startWithMobius} recordToken={meetingToken} review={notes.page && liveMarks.notes.has(notes.page.path) ? { conversation: conversation.state.conversation } : null} working={conversation.state.busy} />;
      case 'tasks':
        // `milestones`: for a list's timeline (docs/design/tasks.md).
        return <TasksPage goal={(list, done, total) => { const p = projects.list.find((x) => x.list === list); return p ? <TasksGoal project={p} projects={projects} done={done} total={total} /> : spaceInfo && !spaceInfo.list ? <TasksGoalOffer space={spaceInfo.name} onUse={() => void projects.setDetails(spaceInfo.id, { list })} /> : null; }} milestones={(list) => projects.list.find((x) => x.list === list)?.milestones ?? []} tasks={tasks} onOpen={openTarget} listPanels={listFor('tasks')} focusToken={taskFocus} onAsk={startWithMobius} review={tasks.view.kind === 'list' && liveMarks.lists.has(tasks.view.name) ? { conversation: conversation.state.conversation } : null} working={conversation.state.busy} />;
      case 'docs':
        return <DocEditor docs={docs} canEmail={mail.accounts.length > 0 && !!window.mobius.mail?.attachMade} inFrame autoFocus={app === 'docs'} review={docs.page && liveMarks.docs.has(docs.page.path) ? { conversation: conversation.state.conversation } : null} onTool={onWritingTool} onAsk={startWithMobius} onComments={onDocComments} busy={conversation.state.busy} />;
      case 'slides':
        return <SlidesEditor slides={slides} share={deckShares} listPanels={listFor('slides')} review={slides.page && liveMarks.slides.has(slides.page.path) ? { conversation: conversation.state.conversation } : null} onTool={onSlidesTool} busy={conversation.state.busy} />;
      case 'skills':
        if (extPlace !== 'skills') return <ExtensionsPage place={extPlace} onOpenApp={openApp} onAdjust={openSettingsAt} />;
        return <>
          <SkillsToolbar skills={skills} onRun={(name) => { openApp('agent'); void conversation.send(expandSlash(`/${name}`, skills.names), []); }} />
          {skills.open ? <SkillEditor skills={skills} review={liveMarks.skills.has(skills.open.name) ? { conversation: conversation.state.conversation } : null} /> : <SkillList skills={skills} />}
        </>;
      case 'video':
        return <VideoEditor onAsk={(prompt) => {
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (settings?.configured !== true || coreStatus !== 'ready' || conversation.state.busy) { startWithMobius(prompt); return; }
          void conversation.send(prompt, surface.cut ? [sheetItem(surface.cut)] : []);
        }} video={video} onOpenScene={(path) => { const title = path.split('/').pop()!.replace(/\.json$/, ''); openTarget({ app: 'scene', path, title }, title); }} onServices={() => openSettingsAt('providers')} listPanels={listFor('video')} onOpenVoice={openListening} onOpenPaint={(name) => { openApp('canvas'); void paint.openPicture(name); }} review={video.project && liveMarks.video.has(video.project) ? { conversation: conversation.state.conversation } : null} />;
      case 'studio':
        return <MusicEditor onServices={() => openSettingsAt('providers')} songs={songs} listPanels={listFor('studio')} review={songs.page && liveMarks.songs.has(songs.page.path) ? { conversation: conversation.state.conversation } : null} working={conversation.state.busy} />;
      case 'photo':
        return <PhotoEditor photos={photos} canEmail={mail.accounts.length > 0 && !!window.mobius.mail?.attachMade} onServices={() => openSettingsAt('providers')} listPanels={listFor('photo')} onAsk={(words) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !surface.photo) { startWithMobius(`In this photo, ${words}`); return; }
          void conversation.send(words, [sheetItem(surface.photo)]);
        }} onEditInPaint={async (pixels, source, name) => { if (await paint.createFrom(name, pixels, source)) openApp('canvas'); }} review={photos.open && liveMarks.photos.has(photos.open.path) ? { conversation: conversation.state.conversation } : null} working={conversation.state.busy} changed={liveMarks.photos} />;
      case 'canvas':
        return <PaintEditor paint={paint} onOpenVoice={openListening} toVideo={{ at: (project) => (video.project === project ? video.playhead.current : 0), sent: (project, show) => { if (show) { openApp('video'); void video.open(project); } else { void video.refresh(); if (video.project === project) void video.reload(); } } }} listPanels={listFor('canvas')} />;
      case 'design':
        return <DesignEditor designs={designs} listPanels={listFor('design')} onOpenFile={openChangedFile} onOpenInCode={openDesignInCode} onAskMobius={askAboutDesign} review={designs.page && liveMarks.designs.has(designs.page.path) ? { conversation: conversation.state.conversation } : null} />;
      case 'files':
        return <FilesPage files={files} onOpenFile={openChangedFile} onAsk={startWithMobius} />;
      case 'terminal':
        // Terminal alone (Ctrl+K, New command): the terminal folded into Code, opened by itself.
        return <TerminalPage term={terminal} focusToken={terminalFocus} onAsk={askAboutTerminal} onFix={fixTerminal} />;
      case 'database':
        return <DatabasePage onAsk={(prompt) => {
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (settings?.configured !== true || coreStatus !== 'ready' || conversation.state.busy) { startWithMobius(prompt); return; }
          void conversation.send(prompt);
        }} db={databases} onEmail={(to) => { openApp('mail'); mail.compose(); mail.setEditing((e) => (e ? { ...e, to } : e)); }} listPanels={listFor('database')} review={databases.open && liveMarks.databases.has(databases.open) ? { conversation: conversation.state.conversation } : null} />;
      case 'wiki':
        if (wikiPlace.kind === 'shared') return <SharedQueue incoming={wikiIncoming} />;
        if (wikiPlace.kind === 'drafts') return <FromMobius wiki={wiki} busy={conversation.state.busy} onAsk={(prompt) => askWiki(prompt, false)} onOpen={(path, title) => { setWikiPlace({ kind: 'page' }); void wiki.open(path, title); }} />;
        if (wikiPlace.kind === 'wanted') return <WantedPages wiki={wiki} busy={conversation.state.busy} onAsk={(prompt) => askWiki(prompt, false)} onOpen={() => setWikiPlace({ kind: 'page' })} />;
        if (wikiPlace.kind === 'of') return <KindPages wiki={wiki} of={wikiPlace.of} onOpen={(path, title) => { setWikiPlace({ kind: 'page' }); void wiki.open(path, title); }} />;
        if (wikiPlace.kind === 'recent') return <RecentChanges wiki={wiki} onOpen={(path, title) => { setWikiPlace({ kind: 'page' }); void wiki.open(path, title); }} />;
        if (wikiPlace.kind === 'graph') return <PageGraph wiki={wiki} onOpen={(path, title) => { setWikiPlace({ kind: 'page' }); void wiki.open(path, title); }} />;
        // With no page open: the pages, newest first, rather than an empty editor.
        if (!wiki.page) return <RecentChanges wiki={wiki} onOpen={(path, title) => { setWikiPlace({ kind: 'page' }); void wiki.open(path, title); }} />;
        return <WikiPage wiki={wiki} autoFocus={app === 'wiki'} busy={conversation.state.busy} onAsk={(prompt) => askWiki(prompt, true)} />;
      case 'reader':
        return <ReaderPage reading={reading} onAsk={startWithMobius} tab={active ? { url: active.url, title: active.title } : null} review={reading.page && liveMarks.reading.has(reading.page.path) ? { conversation: conversation.state.conversation } : null} />;
      case 'research':
        return <ResearchPage research={research} listPanels={listFor('research')} steps={research.page ? researchSteps(conversation.state.items, `research/${research.page.path}`) : []} busy={conversation.state.busy} asking={askingResearch} onAskDone={() => setAskingResearch(false)} onAsk={onResearch} review={research.page && liveMarks.research.has(research.page.path) ? { conversation: conversation.state.conversation } : null} />;
      case 'views':
        return (
          <ViewPage
            views={views}
            apps={viewApps}
            databases={databases.list}
            review={views.page && viewMarks.has(views.page.path) ? { conversation: conversation.state.conversation } : null}
            onOpen={openViewTarget}
          />
        );
      case 'cad':
        return <CadView cad={cad} listPanels={listFor('cad')} onSheet={(start) => { openApp('sheets'); void sheets.startWorkbook(start); }} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          // Mobius comes in front of the Inspector, which shares its dock.
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !cad.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: cad.page.path, title: cad.page.title, text: cad.text, folder: 'cad' })]);
        }} />;
      case 'scene':
        return <ThreeDView scene={scenes} onServices={() => openSettingsAt('providers')} listPanels={listFor('scene')} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          // Mobius comes in front of the Inspector, which shares its dock.
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !scenes.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: scenes.page.path, title: scenes.page.title, text: scenes.text, folder: 'scene' })]);
        }} />;
      case 'circuits':
        return <CircuitsView circuits={circuits} listPanels={listFor('circuits')} onPart={(path, title) => { openApp('cad'); void cad.open(path, title); }} onSheet={(start) => { openApp('sheets'); void sheets.startWorkbook(start); }} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !circuits.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: circuits.page.path, title: circuits.page.title, text: circuits.text, folder: 'circuits' })]);
        }} />;
      case 'rooms':
        return <RoomsView rooms={homes} onSheet={(start) => { openApp('sheets'); void sheets.startWorkbook(start); }} onOpenScene={(path, title) => openTarget({ app: 'scene', path, title })} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !homes.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: homes.page.path, title: homes.page.title, text: homes.text, folder: 'rooms' })]);
        }} />;
      case 'notebook':
        return <NotebookView notebooks={nbooks} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !nbooks.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: nbooks.page.path, title: nbooks.page.title, text: notebookText(nbooks.text), folder: 'notebooks' })]);
        }} />;
      case 'passwords':
        return <PasswordsView pw={pw} />;
      case 'recorder':
        return <RecorderView recorder={recorder} to={{
          video: (project) => openTarget({ app: 'video', project }),
          note: async (name, file, said) => {
            const made = await toNote(folderForNew(notes.page?.path, notes.notebooks), name, file, said);
            if ('problem' in made) return made.problem;
            openTarget({ app: 'notes', path: made.path, title: made.title });
            return null;
          },
          doc: async (name, file) => {
            const made = await toDoc(docs.page?.path.split('/')[0] ?? docs.notebooks[0]?.name, name, file);
            if ('problem' in made) return made.problem;
            openTarget({ app: 'docs', path: made.path, title: made.title });
            return null;
          },
          photo: (file) => void (async () => {
            const album = photos.albums.find((a) => a.name === 'Screenshots')?.name ?? await photos.createAlbum('Screenshots');
            if (!album) return;
            openApp('photo');
            await photos.addFiles(album, [file]);
          })(),
          slide: async (name, file) => {
            const made = await toDeck(slides.page?.path.split('/')[0] ?? slides.notebooks[0]?.name, name, file);
            if ('problem' in made) return made.problem;
            openTarget({ app: 'slides', path: made.path, title: made.title });
            return null;
          },
          mail: async (name, file) => {
            const made = await toDraft(mail.accounts[0]?.id, name, file);
            if ('problem' in made) return made.problem;
            openApp('mail');
            mail.setEditing(made.draft);
            return null;
          },
          paint: (name, picture) => { openApp('canvas'); void paint.createFrom(name, picture, undefined, 'Screenshot'); },
          settings: () => openSettingsAt('voice'),
        }} />;
      case 'media':
        return <MediaView media={media} onAsk={(prompt, catalogue) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready) { startWithMobius(prompt); return; }
          const library = { kind: 'file' as const, title: 'Media library', source: 'media/library.json', text: JSON.stringify(media.library).slice(0, MAX_CONTEXT_ITEM_CHARS) };
          void conversation.send(prompt, [library, { kind: 'file', title: 'Media files', source: 'media/files', text: catalogue }]);
        }} />;
      case 'cards':
        return <CardsView decks={decks} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !decks.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: decks.page.path, title: decks.page.title, text: decks.text, folder: 'cards' })]);
        }} />;
      case 'contacts':
        return <ContactsView c={contacts} onMeet={(who) => { openApp('calendar'); setMeetWith((m) => ({ who, n: m.n + 1 })); }} onEmail={(to) => { openApp('mail'); mail.compose(); mail.setEditing((e) => (e ? { ...e, to } : e)); }} onOpenMail={(id, subject) => openTarget({ app: 'mail', id }, subject)} onOpenEvent={(e) => openTarget({ app: 'calendar', date: e.start.slice(0, 10), event: e.id }, e.title)} />;
      case 'pdf':
        return <PdfView pdfs={pdfs} onAsk={(prompt, text) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          // The chat opens beside the PDF, as for any app's ask (the right dock alone may hold no chat).
          if (!shows('agent')) { setChatOpen(true); setFocusToken((n) => n + 1); }
          if (!ready || !pdfs.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [{ kind: 'file', title: pdfs.page.title, source: `pdf/${pdfs.page.path}`, text: text.slice(0, MAX_CONTEXT_ITEM_CHARS) }]);
        }} />;
      case 'type':
        return <TypeView faces={faces} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !faces.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: faces.page.path, title: faces.page.title, text: faces.text, folder: 'type' })]);
        }} />;
      case 'forms':
        return <FormsView forms={formsList} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !formsList.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: formsList.page.path, title: formsList.page.title, text: formsList.text, folder: 'forms' })]);
        }} />;
      case 'maps':
        return <MapsView maps={maps} onOpen={openTarget} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !maps.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: maps.page.path, title: maps.page.title, text: maps.text, folder: 'maps' })]);
        }} />;
      case 'health':
        return <HealthView health={health} onAsk={(prompt, images) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !health.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: health.page.path, title: health.page.title, text: health.text, folder: 'health' })], images ? { images } : undefined);
        }} />;
      case 'money':
        return <MoneyView books={books} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          // Not now: the words wait in the message box to be sent, and what they are about waits beside them.
          if (!ready || !books.page) {
            const { shown, steps } = splitSteps(prompt);
            setIncoming({ token: Date.now(), text: shown, ...(steps ? { item: { kind: 'note', title: 'What this is about', source: 'Finance', text: steps } } : {}) });
            return;
          }
          void conversation.send(prompt, [noteContext({ path: books.page.path, title: books.page.title, text: books.text, folder: 'money' })]);
        }} />;
      case 'motion':
        return <MotionView motion={motion} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          // Mobius comes in front of the Inspector, which shares its dock.
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !motion.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: motion.page.path, title: motion.page.title, text: motion.text, folder: 'motion' })]);
        }} />;
      case 'publish':
        return <PublishView publish={publish} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          // Mobius comes in front of the Inspector, which shares its dock.
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !publish.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: publish.page.path, title: publish.page.title, text: publish.text, folder: 'publish' })]);
        }} />;
      case 'board':
        return <WhiteboardEditor boards={boards} canEmail={mail.accounts.length > 0 && !!window.mobius.mail?.attachMade} review={boards.page && liveMarks.boards.has(boards.page.path) ? { conversation: conversation.state.conversation } : null} onAsk={(prompt, send) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!send || !ready || !boards.page) { startWithMobius(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: boards.page.path, title: boards.page.title, text: boards.text, folder: 'boards' })]);
        }} />;
      case 'code':
        return <CodeEditor code={code} busy={conversation.state.busy} onAsk={(prompt) => { if (!shows('agent')) setChatOpen(true); void conversation.send(prompt, surface.code ? [sheetItem(surface.code)] : []); }} onDraft={startWithMobius} listPanels={listFor('code')} background={{ rows: codeTaskRows, start: onStartTask, open: (p) => void code.openProject(p), ...(codeTaskWhy ? { why: codeTaskWhy } : {}) }} terminal={(t) => <TerminalPanel term={terminal} onAsk={askAboutTerminal} onFix={fixTerminal} {...t} />} review={code.open && code.project && liveMarks.code.has(`${code.project}/${code.open.path}`) ? { conversation: conversation.state.conversation, settled: !conversation.state.busy } : null} />;
      case 'mail':
        return <MailPage onOpen={openTarget} mail={mail} onDraftReply={onDraftReply} today={restOfToday(calendar.events.filter((e) => !calendar.hidden.has(e.calendar)), new Date())} onEvent={(e) => openTarget({ app: 'calendar', date: e.start.slice(0, 10), event: e.id })} />;
      case 'messages':
        return <MessagesPage messages={chat} listPanels={listFor('messages')} onAddAccount={() => openSettingsAt('messages')} onOpen={openTarget} clipTo={clipTarget?.path ?? ''} />;
      case 'sheets':
        return <SheetGrid onSay={(prompt) => {
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (settings?.configured !== true || coreStatus !== 'ready' || conversation.state.busy) { startWithMobius(prompt); return; }
          void conversation.send(prompt, surface.sheet ? [sheetItem(surface.sheet)] : []);
        }} sheets={sheets} share={sheetShares} onAsk={() => { askHereNow.current(); }} review={sheets.data && liveMarks.sheets.has(sheets.data.workbook) ? { conversation: conversation.state.conversation } : null} working={conversation.state.busy} />;
      case 'calendar':
        return <CalendarPage onOpen={openTarget} calendar={calendar} newToken={eventToken} meetWith={meetWith} onEmail={(to) => { openApp('mail'); mail.compose(); mail.setEditing((e) => (e ? { ...e, to } : e)); }} show={showEvent} me={myAddresses} onJoinCall={joinTeamCall} onMeeting={(event) => void recordMeeting(event)} review={liveMarks.calendars.size > 0 ? { conversation: conversation.state.conversation, calendars: [...liveMarks.calendars] } : null} working={conversation.state.busy} />; // Calendar app: what Mobius's last turn changed
      case 'agent':
        // Agents app (marked): while the sidebar is on Agents, the main area is the chosen agent's page.
        if (inAgents) {
          return (
            <AgentPage
              view={agentView ?? { kind: 'show', id: botOfConversation(conversation.id, botIds) }}
              bots={bots.bots}
              loading={!bots.loaded}
              conversations={conversation.list}
              onShow={setAgentView}
              onCreate={bots.create}
              onUpdate={bots.update}
              onNewSession={(id) => { conversation.newConversation(id); setAgentView(null); setSideMode('sessions'); }}
              onOpenSession={(id) => { conversation.select(id); setSideMode('sessions'); }}
              onOpenSafety={() => openSettingsAt('safety')}
              onOpenSchedules={() => openSettingsAt('schedules')}
            />
          );
        }
        if (inChanges) return <ReviewPage review={review} onOpenFile={openChangedFile} onOpenConversation={(id) => { conversation.select(id); setSideMode('sessions'); }} />;
        if (inActivity) return <ActivityPage feed={activityFeed} conversations={conversation.list} active={conversation.id} onOpenConversation={(id) => { conversation.select(id); setSideMode('sessions'); }} onOpenApp={openApp} onOpenSchedules={() => openSettingsAt('schedules')} />;
        return (
          <ChatPanel
            surface={surface}
            beside={null}
            onOpenItem={openTarget}
            variant="full"
            {...(chatAgent ? { hint: `Message ${chatAgent}` } : spaceChat && spaceInfo ? { hint: ways.open.length > 0 ? (ways.open.length > 1 ? 'Ask about the three, or change one' : 'Ask about the two, or try a third') : `Message Mobius in ${spaceInfo.name}` } : {})}
            spaceRules={spaceChat && spaceInfo ? { name: spaceInfo.name, rules: spaceInfo.rules } : null}
            home={(starters) => (deskOn() && !ALONE && !WORK_WINDOW ? null : (
              <Home
                starters={starters}
                // Tasks due are under Today, each with Done and Later, so In your apps does not say them again.
                rows={homeAppRows({ tabs: browser.tabs, mail: mail.messages, unread: mail.counts.all, dueToday: [], events: calendar.events, notes: notes.notebooks, docs: docs.notebooks, ...(cardsDue ? { cards: cardsDue } : {}) }, new Date())}
                today={restOfToday(calendar.events.filter((e) => !calendar.hidden.has(e.calendar)), new Date())}
                onOpenTarget={openTarget}
                changed={mobiusChanged}
                activity={activity}
                progress={Object.fromEntries(Object.entries(taskProgress).filter(([id]) => id !== conversation.state.conversation).map(([id, p]) => [id, progressText(p)]))}
                conversations={conversation.list}
                onOpenApp={openApp}
                onOpenConversation={conversation.select}
                onOpenSchedules={() => openSettingsAt('schedules')}
                opened={recentItems(12)}
                onOpenRecent={launch.openRecent}
                suggested={{ count: mail.counts.suggested, onOpen: () => { openApp('mail'); mail.setView({ kind: 'drafts', only: 'mobius' }); } }}
                {...(!movedSeen && projects.list.length > 0 ? { moved: { spaces: projects.list.length, onShow: () => chooseSpace(projects.list[0]!.id), onDismiss: seeMoved } } : {})}
                {...(spaceInfo ? { space: {
                  ways: { open: ways.open.length > 0, view: <SpaceWays key={spaceInfo.id} ways={ways} onOpen={(path, day) => { const target = changeTarget(path); if (day) calendar.showChosen(); if (target) openTarget(day && target.app === 'calendar' ? { ...target, date: day } : target); }} /> },
                  info: spaceOnHome(spaceInfo, conversation.list, new Date()),
                  cards: <SpaceCards key={spaceInfo.id} project={spaceInfo} conversations={conversation.list}
                    onOpenThing={(id) => { const i = spaceInfo.items?.find((k) => k.id === id); if (i) goToWork(i); }}
                    onOpenMade={(path) => { const target = changeTarget(path); if (target) openTarget(target); }} />,
                  coming: comingUp(spaceInfo, tasks.all[spaceInfo.list ?? ''] ?? [], ahead.filter((e) => !calendar.hidden.has(e.calendar)), new Date()),
                  more: <SpaceOverview projects={projects} project={spaceInfo} conversations={conversation.list} incoming={wikiIncoming}
                    onForget={(id) => void conversation.remove(id)}
                    onOpenThread={(id) => { conversation.select(id); openApp('agent'); }}
                    onNewThread={threadIn}
                    onOpenMemory={(p) => { setWikiPlace({ kind: 'page' }); openApp('wiki'); void wiki.open(memoryPage(p), p.name); }}
                    onOpenLink={(url) => openTarget({ app: 'browser', url })} />,
                  tools: <SpaceTools key={spaceInfo.id} project={spaceInfo} onMakingOf={() => setSpaceSheet('making')}
                    {...(window.mobius.ways && ways.open.length < 2 ? { onTryAnother: () => startWithMobius('What if ') } : {})} onSettings={() => setSpaceSheet('settings')}
                    onOpenFiles={() => { files.setPlace({ kind: 'folder', path: `projects/${spaceInfo.name}` }); openApp('files'); }}
                    onOpenMemory={() => { setWikiPlace({ kind: 'page' }); openApp('wiki'); void wiki.open(memoryPage(spaceInfo), spaceInfo.name); }}
                    onOpenList={(list) => openTarget({ app: 'tasks', list })} />,
                  onLeave: () => chooseSpace(''),
                } } : {})}
                foresight={{
                  preferences: preferences.value,
                  onPreferences: (change) => void preferences.set(change),
                  onOpenTarget: openTarget,
                  onOpenDrafts: () => { openApp('mail'); mail.setView({ kind: 'drafts' }); },
                  onMoved: (to) => { if (to === 'mail') void mail.refresh(); else if (to === 'doc') { void docs.refresh(); void calendar.refresh(); } },
                  onChooseModel: () => openSettingsAt('foresight'),
                  offer: preferences.loaded && !WORK_WINDOW && settings?.configured === true && mail.accounts.length > 0,
                }}
                pinned={homeView && <PinnedView path={homeView} apps={viewApps} onOpen={openViewTarget} onOpenView={(path, title) => { openApp('views'); void views.open(path, title); }} />}
                inbox={{
                  items: inboxItems({ dueToday: smartView('today', tasks.all, new Date()), projects: projects.list, suggested: wikiIncoming.waiting, learned: learnedMemory, mail: mail.messages, events: ahead.filter((e) => !calendar.hidden.has(e.calendar)), me: myAddresses }, new Date()),
                  onOpen: (item) => {
                    if (item.target) openTarget(item.target);
                    // An update due: its Tasks list, where Details posts one; a space without a list shows its Home.
                    else if (item.project) { const p = projects.list.find((x) => x.id === item.project); if (p?.list) openTarget({ app: 'tasks', list: p.list }); else if (p) chooseSpace(p.id); }
                    else if (item.kind === 'suggested') { setWikiPlace({ kind: 'shared' }); openApp('wiki'); }
                    else if (item.kind === 'learned') openRemembered();
                  },
                  onDone: async (item) => (item.task ? tasks.complete(item.task.list, item.task.task) : true),
                }}
                background={{
                  items: handoffs.done,
                  by: (run) => { const on = botOfConversation(run.conversation, botIds); return on === MAIN_BOT_ID ? undefined : bots.bots.find((b) => b.id === on)?.name; },
                  onOpen: (run) => {
                    // An Ability's run opened in its chat: the new Ability waits there for Keep, and its row is gone, so the
                    // job it came from counts as saved; otherwise that job's row would offer Save again meanwhile.
                    if (run.item?.startsWith(ABILITY_ITEM) && !run.failed && !run.stopped) markSaved(run.item.slice(ABILITY_ITEM.length));
                    // A code task's row stays: its review (Commit, Open a PR, Fix CI) goes on from there.
                    if (!codeTaskOf(run.item)) handoffs.drop(run.conversation);
                    conversation.select(run.conversation); openRight(); setFocusToken((n) => n + 1);
                  },
                  // Keeping an Ability's run is what saves its job: from then on, that job offers it no more.
                  onKeep: (run) => { if (run.item?.startsWith(ABILITY_ITEM)) markSaved(run.item.slice(ABILITY_ITEM.length)); handoffs.keep(run); },
                  // Save as Ability: Mobius writes it from the job's own steps, in a chat of its own; the new Ability
                  // lands in the Inbox to Keep, like any change.
                  onSaveAbility: (run) => void (async () => {
                    // Held before anything is awaited, so a second press starts nothing; once its run is listed, that
                    // run hides the offer until it fails, is stopped, or is kept.
                    const listed = readRuns().some((x) => x.item === `${ABILITY_ITEM}${run.conversation}` && !x.stopped && conversation.list.find((c) => c.id === x.conversation)?.activity !== 'failed');
                    if (savingAbility.current.has(run.conversation) || listed) return;
                    savingAbility.current.add(run.conversation);
                    try {
                      const job = jobSteps(await window.mobius.agent.history(run.conversation).catch(() => []));
                      const result = await conversation.assign(abilityAsk(run.ask, job), [], 'skills', { tools: ['skills', 'files'] });
                      if ('error' in result) { setToast(`Mobius could not save it: ${result.error}`); return; }
                      handoffs.start(result.id, `Ability from ${run.ask}`, undefined, `${ABILITY_ITEM}${run.conversation}`);
                      setToast('Mobius is writing it as an Ability. It will be on Home to keep.');
                    } finally { savingAbility.current.delete(run.conversation); }
                  })(),
                  onDone: (run) => handoffs.drop(run.conversation),
                  review: codeReview,
                }}
                // First run: their apps, and the choice of an AI, until one answers. Mail and calendar are worth connecting
                // either way: they make Home the person's own day.
                {...(needsAi ? { start: <HomeStart apps={pinnedApps(appearance.value.sidebarApps)} onOpenApp={openApp} onAllApps={openHub}
                  ai={{ settings, failed: settings.setupFailed === true && settings.baseUrl !== '', onSave: saveSettings, onSetup: () => setSetup('open') }} /> } : {})}
                {...((settings?.configured || needsAi) && (mail.accounts.length === 0 || calendar.accounts.length === 0) ? { connect: { mail: mail.accounts.length === 0, calendar: calendar.accounts.length === 0, onMail: () => openSettingsAt('mail'), onCalendar: () => openSettingsAt('calendar') } } : {})}
              />
            ))}
            state={conversation.state}
            settings={settings}
            coreReady={coreStatus === 'ready'}
            onSend={sendAsked}
            onDrive={driveTasks}
            onStop={conversation.stop}
            onTakeOver={conversation.takeOver}
            onSteer={conversation.steer}
            appCard={<>{pieceCards}{app === 'sheets' && <SheetsGlance />}{app === 'tasks' && <TasksGlance tasks={tasks} />}{app === 'calendar' && <CalendarGlance calendar={calendar} />}{app === 'code' && <CodeGlance tests={code.tests} onDebug={debugTest} />}{inMail ? <MailActions open={mail.open} unread={mail.messages.filter((m) => !m.seen).length} onTriage={triageMail} onChanged={() => void mail.refresh()} /> : <SideThreads projects={projects} conversation={conversation.state.conversation} bots={bots.bots} onOpen={(id) => { conversation.select(id); openApp('agent'); }} />}</>}
            onOpenMail={(id) => { openApp('mail'); void mail.read(id); }}
            onHandBack={handBack}
            onAnswer={conversation.answer}
            onReply={conversation.reply}
            onSaveSettings={saveSettings}
            onSetup={() => setSetup('open')}
            focusToken={focusToken}
            talkToken={talkToken}
            incoming={incoming}
            onShowTab={(tab) => { openApp('browser'); window.mobius.browser.activate(tab); }}
            conversations={conversation.list}
            activeConversation={conversation.id}
            onNewConversation={() => conversation.newConversation()}
            onSelectConversation={conversation.select}
            onOpenSettings={(section) => (section ? openSettingsAt(section) : openSettings())}
            onOpenAbilities={() => { closeSettings(); openApp('skills'); }}
            onRetry={conversation.retry}
            onEdit={conversation.edit}
            onDetails={conversation.toolDetails}
            effort={preferences.value.reasoningEffort}
            onEffort={(reasoningEffort) => void preferences.set({ reasoningEffort })}
            onModelChanged={() => void reloadSettings()}
          />
        );
      default:
        return null;
    }
  };

  // What the agent's message box suggests asking about where the person is ("Ask about your mail"). With nothing
  // particular to point at, it keeps its own "Message Mobius".
  const asked = settingsOpen ? 'Ask about settings' : askAbout(app, !!surface.note || (inBrowser && surface.hasPage) || (inSheets && !!sheets.data) || (inPhoto && !!photos.open) || (inVideo && !!video.project) || (inCode && !!code.open));
  // In one of the person's own agents' chats, the box names that agent instead ("Message Handy").
  const chatBot = botOfConversation(conversation.id, botIds);
  const chatAgent = chatBot === MAIN_BOT_ID ? undefined : bots.bots.find((b) => b.id === chatBot)?.name;
  const askHint = chatAgent ? `Message ${chatAgent}` : asked === 'Ask Mobius' ? undefined : asked;
  return {
    paneContent, askHint,
  };
}

