import { Boundary, AppBoundary } from './window/AppBoundary';
import { MenuBar } from './window/MenuBar';
import { MeantRings, PointRing } from './live/PointRing';
import { SceneLooks } from './apps/3d/SceneLooks';
import { describeCombo, isNotesFailure, MAIN_BOT_ID, FIXED_KEYS } from '@mobius/shared';
import { noteForSource, citeWhenOpen, pageForSource, listForSource } from './apps/notes/note-sources';
import { ClaimSources } from './mobius/RichText';
import { MadeWorldContext, type MadeWorld } from './common/made/made-data';
import { madeItem } from './common/made/made-format';
import { appName, homeApp, COMPACT_APPS, type AppId, recentItems } from './apps';
import { WhichVersion, WordsKeptToast } from './window/WordsKept';
import { MadeTasksToast } from './window/MadeTasksToast';
import { MailGoneToast } from './window/MailGoneToast';
import { deskOn } from './window/desk/desk-on';
import { APP_PARTS, useKeepOnDesk } from './window/desk/KeepOnDesk';
import { isoDay, planDay } from './common/time/tasks-view';
import { taskId } from './common/between/goes-with';
import { hereOf } from './mobius/surface';
import { ChatPanel } from './mobius/ChatPanel';
import { HomeBar } from './apps/home/HomeBar';
import { activitySub } from './apps/home/ActivityApp';
import { agentWhen } from './apps/home/AgentPage';
import { GoButton, Launcher } from './launcher/Launcher';
import { NoCopyNotice, UpdateNotice } from './settings/UpdateNotice';
import { CommentButton, CommentLayer } from './common/pages/Comments';
import { SettingsPage } from './settings/SettingsPage';
import { TasksGlance } from './apps/tasks/Tasks';
import { CalendarGlance } from './apps/calendar/Calendar';
import { SheetsGlance } from './apps/sheets/Sheets';
import { CodeGlance } from './apps/code/Code';
import { MakingOf, MusicSub } from './lazy-apps';
import { saveToReader, readerSub } from './apps/browser/reader/Reader';
import { parseArticle } from './apps/browser/reader/reader-format';
import { databaseSub } from './apps/database/Database';
import { BrowserChrome } from './apps/browser/Browser';
import { hostOf } from './apps/browser/browser-view';
import { AbilitiesSub } from './apps/store/Extensions';
import { FilesCrumbs, filesSub } from './apps/files/Files';
import { MailActions } from './apps/mail/MailPlan';
import { SideThreads } from './common/work/Projects';
import { rangeLabel as calendarRange } from './common/time/calendar-view';
import { AskHere } from './mobius/AskHere';
import { NO_UNDO_APPS } from './new-look';
import { AskBox } from './mobius/AskBox';
import { changedWords, putBack } from './window/settings-by-mobius';
import { agoLabel } from './common/time/home-view';
import { APP_ICONS } from './common/basics/Rail';
import { PREVIEW_APPS as workPreviewApps, projectOf as workProjectOf, pageOf as workPageOf, moved as workMoved, pinned as workPinned } from './window/work-tabs';
import { Confirm } from './ui/Dialog';
import type { MenuEntry } from './ui/Menu';
import { quitWords } from './window/quit-ask';
import { PanelsListed, ShellPanelsContext } from './ui/PanelLayout';
import { meetingKey } from './common/time/meeting-start';
import { Peek } from './window/Peek';
import { reminderSaid } from './apps/tasks/task-reminders';
import { ChangeOnce } from './window/ChangeOnce';
import { DiscardWhy } from './review/DiscardWhy';
import { PickFromMobiusHost } from './common/between/PickFromMobius';
import { UseInHost } from './common/between/UseIn';
import { type ShellPanel, AppFrame, OneBarTools, OneBarEnd, OneTool, BAR_ICONS, PanelLayout, UndoToast, InspectorDock, TooltipLayer } from './ui';
import { SideHeadMenu } from './window/SideHeadMenu';
import { AppHub } from './window/AppHub';
import { SERVICE_NAMES } from './apps/messages/messages-view';
import { smartName } from './common/time/tasks-view';
import { WorkingPill } from './mobius/WorkingPill';
import { askInline } from './launcher/launcher-ask';
import { NewSpace, SpaceSettings } from './window/spaces/space-settings';
import { liveTitle, statusText } from './common/library/notes-state';
import { Pane, SplitDivider } from './window/SplitView';
import { LearnPanel } from './window/learn/LearnPanel';
import { LESSONS } from './window/learn/learn';
import { Setup } from './window/setup/Setup';
import { saveShare } from './window/split';
import { TRY_ANOTHER_ASK, TryAnotherContext, TurnRunningContext } from './review/ReviewBar';
import { ShortcutSheet } from './window/ShortcutSheet';
import { shortcutSheet } from './window/shortcut-sheet';

import { useWatchHere } from './window/desk/away';
import { moreEntries, WORK_WINDOW, ALONE, KIND_NAME, CORE_LABEL, ViewTools, withAppMenu, entryItems, MobiusButton, NO_PANELS } from './window/parts';
import { waysChoice } from './window/spaces/useWays';
import { useAppData } from './window/useAppData';
import { usePanes } from './window/usePanes';
import { useOpenApp } from './window/useOpenApp';
import { useMobiusState } from './window/useMobiusState';
import { useWorkTabs } from './window/useWorkTabs';
import { useLayout } from './window/useLayout';
import { useHandedWork } from './window/useHandedWork';
import { useSpaces } from './window/useSpaces';
import { useMobiusPanel } from './window/useMobiusPanel';
import { useOpening } from './window/useOpening';
import { useShortcuts } from './window/useShortcuts';
import { useSidePanels } from './window/useSidePanels';
import { useAsking } from './window/useAsking';
import { useMenus } from './window/useMenus';
import { useRequests } from './window/useRequests';
import { paneContentOf } from './window/paneContentOf';
import { useLater } from './window/later';
import { DeskLayer } from './window/desk/DeskLayer';
import { DeskBack, deskPlaces } from './window/desk/DeskBack';
import { useDeskOn } from './window/desk/desk-on';
import { useDeskThread } from './window/desk/useDeskThread';

export function App() {
  // The window's parts, in the order they have to run: each is given everything the ones before it made (see window/).
  const later = useLater();
  const w1 = useAppData();
  const w2 = { ...w1, ...usePanes(w1) };
  const w3 = { ...w2, ...useOpenApp(w2) };
  const w4 = { ...w3, ...useMobiusState(w3) };
  const w5 = { ...w4, ...useWorkTabs(w4, later) };
  const w6 = { ...w5, ...useLayout(w5) };
  const w7 = { ...w6, ...useHandedWork(w6, later) };
  const w8 = { ...w7, ...useSpaces(w7) };
  const w9 = { ...w8, ...useMobiusPanel(w8, later) };
  const w10 = { ...w9, ...useOpening(w9, later) };
  const w11 = { ...w10, ...useShortcuts(w10) };
  const w12 = { ...w11, ...useSidePanels(w11, later) };
  const w13 = { ...w12, ...useAsking(w12) };
  const w14 = { ...w13, ...useMenus(w13) };
  const w15 = { ...w14, ...useRequests(w14) };
  const w = { ...w15, ...paneContentOf(w15) };
  later.current = w;
  const {
    setLiveOn, rightOpen, openRight, setFocusToken, rightFloating, peeked, surface, taking, openTarget, conversation,
    settings, coreStatus, sendAsked, driveTasks, pieceCards, app, tasks, calendar, code, debugTest, inMail, mail,
    triageMail, projects, bots, openApp, handBack, saveSettings, setSetup, focusToken, talkToken, incoming,
    openSettingsAt, openSettings, closeSettings, preferences, reloadSettings, settingsOpen, openHub, appearance,
    hideRight, toggleMini, openListening, spaceChat, spaceInfo, askHint, onOneBar, openFind, browser, active, saved,
    selectionMenu, setSelectionMenu, cover, webSelection, clipTarget, clipPages, clipToPage, address, addressDraft, setAddressDraft,
    notice, setNotice, submit, setAddressSuggesting, findOpen, finding, setFindOpen, inReader, reading, setToast,
    hasRight, chatOpen, setChatOpen, shows, notes, docs, slides, wiki, setWikiPlace, lastWaiting, keysReady, inDocs,
    place, liveOn, activity, askOffers, askFromBox, homeMenu, menus, setSpaceSheet, nativeMenus, fileMenu, setMenuOpen,
    workingElsewhere, work, workProjects, workListed, workMarks, pageIcons, chooseWork, closeWork, homeTab, setWork,
    stepDesk, closeWorkBut, chooseSpace, setWorkGroup, space, spaceKept, goToWork, openThing, spaceNow, closedWork, reopenWork,
    workInWindow, workToMain, tucked, noSide, setListAsked, bindings, inAgents, waitingTotal, launcherOpen, openLauncher, launcherWhole,
    inFiles, files, inNotes, inCode, settingsTitle, shownAgent, agentSchedulesList, inActivity, activityFeed, inAgent,
    inWiki, wikiPlace, filed, inCards, cardsDue, decks, inMessages, chatSpaceSetup, chat, inSheets, sheets, inCalendar,
    inTasks, inSkills, extPlace, skills, inMusic, songs, inDatabase, databases, inBrowser, barOffer, setTaking,
    setNotNow, menuContext, sheetOwn, commenting, openComments, openSuggestions, setCommenting, agentView,
    setAgentView, setSideMode, setAgentRun, bringing, toggleMobius, layout, inSlides, inWhiteboard, boards, inChanges,
    threadIn, split, mobiusHere, splitDrag, share, settingsPanels, settingHit, settingsSection, setSettingsSection,
    setSettingHit, settingsSlot, setSettingsTitle, focused, panes, setFocused, choosePane, swapPanes, closePane,
    shownPieces, withOwnList, paneContent, setSplitDrag, setShare, toast, composeTo, setMeetWith, settingsChanged,
    setSettingsChanged, askHere, closeAskHere, setAskHere, reminding, alerting, setReminding, starting, setAlerting,
    setStarting, recordMeeting, rightDock, resizer, learnOpen, closeLearn, openSettingHit, rightFromEdge, setPeeked,
    sheetOpen, setSheetOpen, hubOpen, closeHub, setExtPlace, ownApps, hubStatus, createActions, commentDoc,
    commentThreads, commentFocus, closeLauncher, launcherAgain, newTab, launch, waiting, launcherHome,
    launcherWidgetRows, launcherTasks, onStartTask, taskInCode, launcherAbout, showPage, clipboardHistory,
    systemSearch, findTool, launcherScope, launcherRecentIn, launcherMakeIn, allCommands, setup, finishSetup, quitAsk,
    workingTitles, setQuitAsk, spaceSheet, makeSpace, ways,
  } = w;
  const spaceHeld = spaceNow?.items?.map((i) => i.ref);
  // Set aside time, from a task's menu: a new event with the task in it, on the day it is planned for if that is to come.
  tasks.setAside.current = (list, task) => {
    const day = planDay(task);
    openApp('calendar');
    setMeetWith((m) => ({ who: '', title: task.text, ...(day && day >= isoDay(new Date()) ? { day } : {}), with: [{ kind: 'task', id: taskId(list, task.text), title: task.text }], n: m.n + 1 }));
  };
  // The agent's panel: beside the page, or in the sidebar.
  const chatPanel = (pinned: React.ReactNode) => (
          <ChatPanel
              onLive={setLiveOn}
              floatLive
              liveBar={rightOpen ? null : { onShow: () => { openRight(); setFocusToken((n) => n + 1); } }}
              takeFocus={!(rightFloating && peeked)}
              surface={surface}
              take={taking}
              beside={openThing}
              onOpenItem={openTarget}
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
            pin={pinned}
            place={settingsOpen ? 'Settings' : appName(app)}
            onPlace={openHub}
            menuItems={rightOpen ? [{ label: rightFloating ? 'Dock Mobius' : 'Float Mobius', onSelect: () => void appearance.set({ rightSidebar: rightFloating ? 'attached' : 'floating' }) }] : undefined}
            onHide={hideRight}
            {...(deskHere ? { threads: deskThread.look, onExpand: () => { openApp('agent'); setFocusToken((n) => n + 1); } } : {})}
            {...(window.mobius.float ? { onPopOut: toggleMini } : {})}
            onOpenVoice={(at) => (at === 'listening' ? openListening() : openSettingsAt('voice'))}
            // In a space, a chat not begun yet says where it will be kept, after what it suggests asking about.
            {...(spaceChat && spaceInfo ? { hint: askHint ? `${askHint}, in ${spaceInfo.name}` : `Message Mobius in ${spaceInfo.name}` } : askHint ? { hint: askHint } : {})}
            spaceRules={spaceChat && spaceInfo ? { name: spaceInfo.name, rules: spaceInfo.rules } : null}
          />
  );
  // The browser's own controls: back, forward, reload and the address, in the toolbar's middle (five zones).
  const browserChrome = (
    <BrowserChrome
      {...(onOneBar ? { one: { app, onFind: openFind, tabs: browser.tabs, split: browser.split ?? null } } : {})}
      active={active}
      saved={saved}
      selectionMenu={selectionMenu}
      setSelectionMenu={setSelectionMenu}
      selectionReady={cover !== null}
      onSelection={(action) => void webSelection(action)}
      clipTo={clipTarget?.title ?? 'Clippings'}
      clipPages={clipPages}
      onClipTo={clipToPage}
      address={address}
      draft={addressDraft}
      setDraft={setAddressDraft}
      notice={notice}
      setNotice={setNotice}
      onSubmit={submit}
      onSuggesting={setAddressSuggesting}
      findOpen={findOpen}
      finding={finding}
      onCloseFind={() => setFindOpen(false)}
      reading={inReader}
      shownUrl={inReader && reading.page ? parseArticle(reading.text).url : null}
      onRead={() => { if (inReader) { openApp('browser'); return; } if (!active) return; void saveToReader(reading, active.url).then((done) => { if (!done.ok) { setToast(done.message); return; } openApp('reader'); void reading.open(done.path, active.title); }); }}
    />
  );
  // Mobius, the one panel the shell owns: in the View menu (or the Panels button on macOS).
  const shellPanels: ShellPanel[] = hasRight ? [{ name: 'Mobius', shown: chatOpen, toggle: () => setChatOpen((open) => !open) }] : [];
  // Try another, from any review bar: Mobius is told its change was put back and asked to do it differently.
  const tryAnother = settings?.configured && !conversation.state.busy
    ? () => { if (!shows('agent')) setChatOpen(true); void conversation.send(TRY_ANOTHER_ASK, []); }
    : null;

  // Change it once: the page on screen, and a draft of Mail's shown as it is kept now.
  const pageHere = settingsOpen ? null : inDocs && docs.page ? `docs/${docs.page.path}` : inNotes && notes.page ? `notes/${notes.page.path}` : inSlides && slides.page ? `slides/${slides.page.path}` : null;
  const showDraft = async (id: string) => {
    closeSettings();
    openApp('mail');
    const list = await window.mobius.mail?.drafts();
    const draft = list && !isNotesFailure(list) ? list.find((d) => d.id === id) : undefined;
    if (!draft) return;
    mail.setView({ kind: 'drafts' });
    mail.setOpen(null);
    mail.setEditing(draft);
  };

  // A fact Mobius took from something the person wrote ("Notes · <title>", "Docs · <title>", "Knowledge · <title>",
  // "Slides · <title>", "Tasks · <list>") opens it from its card. A note's lines are tinted for a moment when it shows.
  const claimSource = (source: string, words: string) => {
    const note = noteForSource(source, notes.notebooks);
    if (note) return { label: 'Open note', open: () => { citeWhenOpen(note.page.path, words); openTarget({ app: 'notes', path: note.page.path, title: note.page.title }); } };
    const doc = pageForSource(source, 'Docs', docs.notebooks);
    if (doc) return { label: 'Open document', open: () => openTarget({ app: 'docs', path: doc.page.path, title: doc.page.title }) };
    const deck = pageForSource(source, 'Slides', slides.notebooks);
    if (deck) return { label: 'Open deck', open: () => openTarget({ app: 'slides', path: deck.page.path, title: deck.page.title }) };
    const page = pageForSource(source, 'Knowledge', wiki.notebooks);
    if (page) return { label: 'Open page', open: () => { closeSettings(); setWikiPlace({ kind: 'page' }); openApp('wiki'); void wiki.open(page.page.path, page.page.title); } };
    const list = listForSource(source, tasks.lists.map((l) => l.name));
    if (list) return { label: 'Open list', open: () => openTarget({ app: 'tasks', list }) };
    return null;
  };

  // Home with no chat begun, which is what the open work's + makes.
  const freshHome = inAgent && !settingsOpen && !inActivity && !inChanges && !inAgents && conversation.state.items.length === 0;
  // The Desk in Home's place (docs/design/desk.md): off until it is turned on.
  const deskHere = useDeskOn() && !ALONE && !WORK_WINDOW;
  const deskThread = useDeskThread(w, deskHere, keysReady && bindings.newTab ? describeCombo(bindings.newTab, window.mobius.platform) : undefined);
  // It covers Home with a thread begun too, which is then a page of it; only a split keeps the thread in its pane.
  const desk = deskHere && (freshHome || deskThread.shape !== 'none');
  const deskBack = { waiting: waitingTotal, ...(keysReady ? { keys: describeCombo(bindings.desk, window.mobius.platform), findKeys: describeCombo(bindings.launcher, window.mobius.platform) } : {}) };
  // What is for all of Mobius (Settings, Store, the window), on the right button at the top left.
  const allMenu: MenuEntry[] = onOneBar ? [...moreEntries(fileMenu.items), ...menus.filter((m) => m.id === 'view' || m.id === 'window').flatMap((m) => moreEntries(m.items).map((e, i) => ({ ...e, ...(i === 0 ? { separated: true } : {}) })))] : [];

  // Under the open document's name: out into a window of its own, or from there back to the main window.
  const windowRow: MenuEntry | undefined = settingsOpen || !work.active || !window.mobius.windows?.front || !((inDocs && docs.page) || (inNotes && notes.page)) ? undefined
    : ALONE ? { label: 'Move to main window', icon: BAR_ICONS.ownWindow, run: () => workToMain(work.active!) }
      : WORK_WINDOW ? undefined : { label: 'Open in new window', icon: BAR_ICONS.ownWindow, run: () => workInWindow(work.active!) };

  // What the cards Mobius makes read and press, wherever one shows.
  const kept = useKeepOnDesk(space, spaceInfo?.name, app === 'agent' && !settingsOpen ? undefined : stepDesk);
  useWatchHere();
  const madeWorld: MadeWorld = { parts: APP_PARTS, keep: deskOn() && !WORK_WINDOW ? kept.keep : undefined, tasks: tasks.all, events: calendar.events, tick: (list, task, done) => tasks.change(list, task, { done }), open: openTarget, say: (words, card) => { if (!shows('agent')) setChatOpen(true); sendAsked(words, [madeItem(card)]); } };

  return (
    <MadeWorldContext.Provider value={madeWorld}>
    <TryAnotherContext.Provider value={tryAnother}>
    <ClaimSources.Provider value={claimSource}>
    <AppFrame
      openRight={openRight}
      mobiusAsked={`${focusToken}:${incoming?.token ?? 0}:${lastWaiting.current}`}
      data={{ 'data-keys-ready': keysReady || undefined, 'data-platform': window.mobius.platform, 'data-app': app === 'reader' ? app : homeApp(app), 'data-density': COMPACT_APPS.has(app) && !settingsOpen ? 'compact' : undefined, 'data-settings': settingsOpen || undefined, 'data-chat': rightOpen ? 'open' : 'closed', 'data-desk': desk || undefined }}
      toolbar={{
        app: settingsOpen ? 'settings' : app,
        appControls: !settingsOpen,
        // Settings has no tools of its own: the title row only, with the Mobius button in it.
        plain: settingsOpen,
        // The one-row bar: the app's own tools, Ask, and the shell's tools for Ctrl+K.
        ...(onOneBar ? {
          one: {
            ask: hasRight ? <AskBox name={inDocs && docs.page ? liveTitle(docs.text, docs.page.title || appName('docs')) : inMail && mail.open ? mail.open.subject || 'this message' : place || appName(app)} chat={conversation.state.conversation} items={conversation.state.items} busy={conversation.state.busy && !liveOn} activity={activity} offers={askOffers} onAsk={askFromBox} onStop={conversation.stop} onResume={() => handBack()}
              panelOpen={rightOpen} onPanel={(on) => { if (on) { openRight(); setFocusToken((n) => n + 1); } else hideRight(); }}
              ready={settings?.configured === true && coreStatus === 'ready'}
              without={settings !== null && settings.configured !== true && (!settings.baseUrl || settings.setupFailed === true)}
              setUp={settings?.configured === true ? 'Mobius is starting…' : <p>{appName(app)} works without an AI. Choose one, and you can ask for changes here in your own words.</p>} /> : undefined,
            // The app's own menu is under what is open's name; Ctrl+K finds these too (useOneBarCommands).
            name: homeMenu && !settingsOpen ? moreEntries(homeMenu.items) : [],
            window: windowRow,
            more: [...['view', 'window'].flatMap((id) => { const m = menus.find((x) => x.id === id); return m ? [{ label: m.label, entries: moreEntries(m.items) }] : []; }), ...(projects.available ? [{ label: 'Spaces', entries: [{ label: 'New space…', run: () => setSpaceSheet('new') }] }] : [])],
            panels: shellPanels,
          },
        } : {}),
        altKeys: window.mobius.platform !== 'darwin',
        // File, in the title row (macOS: in the system menu bar with the rest).
        ...(nativeMenus ? {} : { file: <MenuBar menus={[fileMenu]} compact={false} onOpenChange={setMenuOpen} /> }),
        // Mobius at work somewhere other than what is open: a line at the title row's end that goes there.
        working: workingElsewhere && activity ? (
          <button type="button" className="mobius-working" data-needs-you={activity.needsYou || undefined} onClick={() => openApp(workingElsewhere)} title={`Go to ${appName(workingElsewhere)}, where Mobius is working`}>
            <span className="mobius-ring" aria-hidden="true" />
            <span>Mobius · {activity.needsYou ? `needs you in ${appName(workingElsewhere)}` : `${activity.label.charAt(0).toLowerCase()}${activity.label.slice(1)} in ${appName(workingElsewhere)}`}</span>
          </button>
        ) : undefined,
        // Settings, Activity, Changes and Agents keep their own list at the left, and with the Desk on nothing else there.
        noSide: settingsOpen || (inAgent && !split) ? noSide('docs') : (split ? panes.every((p) => p !== null && noSide(p)) : noSide(app)),
        // A window that holds one document lists no open work.
        work: ALONE ? undefined : {
          tabs: work.tabs.map((t) => ({ id: t.id, label: t.label || appName(t.app as AppId), app: appName(homeApp(t.app as AppId)), ...(t.pinned ? { pinned: true } : {}), ...(t.passing && workPreviewApps.has(t.app) ? { preview: true } : {}), ...(workProjectOf(t, workProjects) ? { group: workProjectOf(t, workProjects)! } : {}), ...(workListed.has(t.id) ? {} : { apart: true }), ...(t.away ? { away: true } : {}), ...(workPageOf(t) !== null ? { stays: true } : {}), ...(workMarks.get(t.id) ? { mark: workMarks.get(t.id)!.mark, mobius: workMarks.get(t.id)!.own } : {}), tile: <svg className="work-tab-icon" viewBox="0 0 20 20" aria-hidden="true" data-app={homeApp(t.app as AppId)}>{APP_ICONS[homeApp(t.app as AppId)]}</svg>, icon: pageIcons.get(workPageOf(t) ?? '') ? <img className="work-tab-icon work-tab-favicon" src={pageIcons.get(workPageOf(t) ?? '')!} alt="" /> : <svg className="work-tab-icon" viewBox="0 0 20 20" aria-hidden="true" data-app={t.app}>{APP_ICONS[t.app as AppId]}</svg> })),
          active: work.active ?? '',
          choose: chooseWork,
          close: closeWork,
          // + is a new tab at Home: what was open lately, what waits, Mobius to ask, and an address to go to.
          // On a Home where nothing is begun there is nowhere newer to go: the launcher shows what can be opened instead.
          add: () => { if (freshHome) openLauncher(true); else homeTab.current(); },
          move: (id, to) => setWork((w) => workMoved(w, id, to)),
          closeBut: closeWorkBut,
          pin: (id, on) => {
            setWork((w) => workPinned(w, id, on));
            // A page's pin is the Browser's too, so its own list and the open work never disagree.
            const tab = work.tabs.find((t) => t.id === id);
            const page = tab ? workPageOf(tab) : null;
            if (page !== null) window.mobius.browser.pin?.(page, on);
          },
          ...(projects.available ? { newSpace: () => setSpaceSheet('new'), spaceSettings: () => setSpaceSheet('settings'), setSpace: chooseSpace } : {}),
          manageProfiles: () => openSettingsAt('profiles'),
          ...(ways.open.length > 0 ? { ways: waysChoice(ways)! } : {}),
          ...(workProjects.length > 0 ? { groups: workProjects, setGroup: setWorkGroup, space, setSpace: chooseSpace, kept: spaceKept.map((i) => ({ id: i.id, label: i.label, app: appName(i.app as AppId), icon: <svg className="work-tab-icon" viewBox="0 0 20 20" aria-hidden="true" data-app={i.app}>{APP_ICONS[i.app as AppId]}</svg> })), openKept: (id: string) => { const i = spaceKept.find((k) => k.id === id); if (i) goToWork(i); }, removeKept: (id: string) => { if (spaceNow) void projects.removeItem(spaceNow.id, id); } } : {}),
          ...(closedWork.length > 0 ? { reopen: () => { reopenWork(); } } : {}),
          ...(window.mobius.windows ? { openInWindow: workInWindow } : {}),
          ...(WORK_WINDOW && window.mobius.windows?.back ? { toMain: workToMain } : {}),
          // With the open work at the left the Browser's own tab strip is hidden, so its "usual browser" item is here too.
          ...(window.mobius.browser.openElsewhere ? {
            elsewhere: (id: string) => { const t = work.tabs.find((x) => x.id === id); const page = t ? workPageOf(t) : null; return !!page && /^https?:/i.test(browser.tabs.find((b) => b.id === page)?.url ?? ''); },
            openElsewhere: (id: string) => { const t = work.tabs.find((x) => x.id === id); const page = t ? workPageOf(t) : null; if (page) void window.mobius.browser.openElsewhere?.(page).then((r) => { if (!r.ok) setNotice(r.message ?? 'Your usual browser did not open.'); }); },
          } : {}),
          ...((app === 'docs' || app === 'notes' || app === 'sheets') && !settingsOpen && tucked(app) ? { list: { label: app === 'docs' ? 'All documents' : app === 'notes' ? 'All notes' : 'All workbooks', show: () => setListAsked((n) => n + 1) } } : {}),
          ...(keysReady && bindings.closeTab ? { closeKeys: describeCombo(bindings.closeTab, window.mobius.platform) } : {}),
        },
        ...(deskHere && onOneBar ? { corner: { places: deskPlaces(w, deskBack.keys, deskBack.findKeys), draw: (page: React.ReactNode) => <DeskBack w={w} menu={allMenu} {...deskBack} page={page} /> } } : {}),
        lead: <>
          {/* The Go button (docs/design/panel-layouts.md): where you are, and the way to anywhere else (the launcher). */}
          {deskHere ? <DeskBack w={w} menu={allMenu} {...deskBack} />
          : <GoButton app={settingsOpen ? 'settings' : homeApp(app)} {...(!settingsOpen && app === 'agent' ? { name: inAgents ? 'Agents' : 'Home' } : {})} waiting={waitingTotal} {...(keysReady && bindings.launcher ? { keys: describeCombo(bindings.launcher, window.mobius.platform) } : {})} open={launcherOpen} onOpen={() => openLauncher(true)} {...(onOneBar ? { menu: allMenu } : {})} />}
        </>,
        // The open document's name, or the app's when nothing is open, so the title bar is never blank: the Go button shows
        // only the app's icon (Andrew, 21 November 2026), so the title names Home, Messages and Research too.
        // Files inside a nested folder: the path as a breadcrumb, each part opening its folder.
        title: inFiles && !settingsOpen && !onOneBar ? <FilesCrumbs files={files} /> : settingsOpen ? place : deskHere && inCalendar ? calendarRange(calendar.mode === 'year' ? 'year' : 'month', calendar.anchor) : onOneBar && inDocs && docs.page ? liveTitle(docs.text, docs.page.title || appName('docs')) : onOneBar && inNotes && notes.page ? liveTitle(notes.text, notes.page.title || appName('notes')) : onOneBar && inCode && code.open ? code.open.path.split('/').pop()! : place || (app === 'agent' ? (inAgents ? 'Agents' : 'Home') : appName(app)),
        // Settings (marked, panel look): "Settings", then the section in grey.
        sub: settingsOpen ? (settingsTitle !== 'Settings' ? settingsTitle : undefined) : inAgents ? (shownAgent ? agentWhen(shownAgent, agentSchedulesList) : undefined)
          : inActivity ? activitySub(activityFeed, conversation.list) // Activity: what happened today, what waits
          // Home: when the open conversation was last active; the model lives in the composer.
          : inAgent ? (!settings?.configured ? 'No model connected' : ((c) => (c ? agoLabel(c.updated_ms, new Date()) : undefined))(conversation.list.find((c) => c.id === conversation.id)))
          // Code: the open file is the title, so its project and branch stand under it.
          : onOneBar && inCode && code.project ? [code.open ? code.project : '', code.git.repo ? code.git.branch || 'no branch' : ''].filter(Boolean).join(' · ') || undefined
          : inNotes && notes.page ? <>{notes.page.path.split('/')[0]} · <span className="note-status" role="status" data-status={notes.status}>{notes.message || statusText(notes.status)}</span></>
          // Docs (marked, Docs' own line): the document's folder and whether it is saved, as Notes has it.
          : onOneBar && inDocs && docs.page ? <span className="note-status" role="status" data-status={docs.status}>{statusText(docs.status)}</span>
          : inDocs && docs.page ? <>{liveTitle(docs.text, docs.page.title || appName(app))} · <span className="note-status" role="status" data-status={docs.status}>{statusText(docs.status)}</span></>
          // A page that could not be opened (moved or deleted elsewhere) says so, with nothing else open in its place.
          : (inNotes || inDocs) && !(inNotes ? notes : docs).page && (inNotes ? notes : docs).message ? <span className="note-status" role="status" data-status="error">{(inNotes ? notes : docs).message}</span>
          : inWiki && wikiPlace.kind === 'page' && wiki.page ? `${wiki.page.path.split('/')[0]} · Knowledge`
          : filed[app]?.page && homeApp(app) !== app ? `${filed[app]!.page!.path.split('/')[0]} · ${inCards && cardsDue?.of.get(decks.page?.path ?? '') ? `${cardsDue.of.get(decks.page!.path)} to study` : KIND_NAME[app] ?? appName(app)}` // Folded into another app: its folder and what it is
          : inReader && reading.page ? readerSub(reading.text) // Reader: the site the article came from
          : inMail ? (mail.accounts.length === 0 ? 'No account yet' : mail.counts.all === 0 ? 'Nothing unread' : `${mail.counts.all} unread`)
          : inMessages && !chatSpaceSetup && chat.account && chat.channel ? `${chat.account.name} · ${chat.teams.has(chat.account.id) ? 'Team' : SERVICE_NAMES[chat.account.service]}` // Messages: the account it is in (a team's own chat: Team)
          : inSheets && sheets.data ? sheets.data.sheet
          // Calendar: the days it shows. On the Desk the month is its name, and the days say the rest.
          : inCalendar ? (deskHere ? undefined : calendarRange(calendar.mode, calendar.anchor))
          // Tasks: what is left to do, or in Completed, how many are done.
          : inTasks ? (tasks.view.kind === 'list' ? tasks.view.name : smartName(tasks.view.id)) // Tasks: the open list
          : inFiles ? filesSub(files) // Files: how many items
          : inSkills ? <AbilitiesSub place={extPlace} skills={skills} /> // Abilities (marked)
          : inMusic && songs.page ? <MusicSub songs={songs} /> // Music (marked, Music's own): the song's key and whether it is saved
          : inDatabase ? databaseSub(databases) // Database: the table's database and columns
          : inBrowser && active && /^https?:/.test(active.url) ? hostOf(active.url) // Browser (marked): the page's site, grey after its title
          : undefined,
        middle: <>
        </>,
        suggestion: barOffer ? {
          label: barOffer.label,
          take: () => { setTaking((t) => ({ label: barOffer.label, n: (t?.n ?? 0) + 1 })); openRight(); },
          dismiss: () => setNotNow(`${barOffer.here}:${barOffer.label}`),
        } : null,
        // Words and icons never share a capsule: the update notice stands on its own, before the icons.
        status: <><span className="core-status" role="status" data-state={coreStatus}>{CORE_LABEL[coreStatus]}</span><div className="strip-texts"><UpdateNotice /><NoCopyNotice /></div></>,
        // The View tab: the panels, Zoom, Window and the previews (the shell adds the Bar group).
        view: (panels) => <ViewTools panels={panels} shell={shellPanels} c={menuContext} onOpenChange={setMenuOpen} />,
        // The Home tab's end: the app's own menu, with its own commands (AppMenu), until the app has tabs of its own.
        home: (own) => {
          const home = withAppMenu(homeMenu ? [homeMenu] : [], own);
          // A ⋯ after the tools (not the app's name, which reads as a title): the app's own commands.
          return home.length ? <MenuBar menus={home} compact label="App menu" button={home.length === 1 ? { name: home[0]!.label, title: `${home[0]!.label} commands` } : undefined} onOpenChange={setMenuOpen} /> : null;
        },
        edit: (command) => menuContext.do.edit(command),
        // The Browser's Back and Forward stand there; Home has nothing to take back.
        history: !inBrowser && !(onOneBar && (settingsOpen || NO_UNDO_APPS.has(app))),
        trail: (appMenu) => { sheetOwn.current = appMenu; return <>
          <CommentButton on={commenting} count={openComments.length} suggestions={openSuggestions} onToggle={() => setCommenting((on) => !on)} />
          {/* Agents app (marked): Run now, the one filled button, before the More menu. */}
          {shownAgent && agentView?.kind !== 'new' && !(agentView?.kind === 'show' && agentView.editing) && (shownAgent.id === MAIN_BOT_ID
            ? <button type="button" className="btn primary agent-run" onClick={() => { conversation.startFresh(MAIN_BOT_ID); setAgentView(null); setSideMode('sessions'); }}>New session</button>
            : <button type="button" className="btn primary agent-run" onClick={() => { setAgentRun({ bot: shownAgent.id, text: shownAgent.instructions.trim() || shownAgent.name }); conversation.startFresh(shownAgent.id); setAgentView(null); setSideMode('sessions'); }}>Run now</button>)}
          {/* The ⋯: only the tools that did not fit. */}
          {appMenu && <MenuBar menus={[{ id: 'more', label: 'More', items: entryItems(appMenu.entries, 'more') }]} compact label="More" onOpenChange={setMenuOpen} />}
          {/* Mobius at work with its panel closed: what it is doing, with Stop; a press shows it. */}
          {hasRight && !rightOpen && !liveOn && activity && <WorkingPill activity={bringing ? { ...activity, label: bringing } : activity} onOpen={() => { openRight(); setFocusToken((n) => n + 1); }} onStop={conversation.stop} onPause={conversation.takeOver} onResume={() => handBack()} />}
          {hasRight && <MobiusButton open={rightOpen} toggle={toggleMobius} />}
        </>; },
      }}
    >
      <div className="body" style={layout}>
        {/* An app's own controls go in the toolbar's middle from wherever the app is drawn (ui/AppFrame). */}
        {onOneBar && (settingsOpen || !inAgent) && <OneBarTools app={settingsOpen ? 'settings' : app} bare />}
        {/* Comments pinned on cells, slides and boards start from the bar's end, as a document's do. */}
        {onOneBar && !settingsOpen && ((inSheets && sheets.data) || (inSlides && slides.page) || (inWhiteboard && boards.page)) && <OneBarEnd><OneTool tool={{ label: 'Comments', title: 'Comments: click where one goes (C)', icon: BAR_ICONS.comment, pressed: commenting, count: openComments.length, run: () => setCommenting((on) => !on) }} /></OneBarEnd>}
        {onOneBar && inAgent && !settingsOpen && <HomeBar onNew={() => homeTab.current()} {...(spaceInfo && !inAgents && !inActivity && !inChanges ? { space: { name: spaceInfo.name, onThread: () => threadIn(spaceInfo.id) } } : {})} {...(inActivity && activityFeed.place !== 'needs' ? { who: activityFeed.who, onWho: activityFeed.setWho } : {})} />}
        {(inBrowser || inReader) && !settingsOpen && <Boundary name="The Browser's tools" resetKey={`${app}:${active?.id ?? ''}`}>{browserChrome}</Boundary>}
        <main className="stage" tabIndex={-1} data-split={split || undefined} data-mobius-here={mobiusHere} data-edge-right={(hasRight && rightFloating && !chatOpen) || undefined} style={split ? ({ '--split': `${(splitDrag ?? share) * 100}%` } as React.CSSProperties) : undefined}>
          {/* Settings' sections are its own left panel, as an app's list is. */}
          {settingsOpen && (
            <div className="settings-frame">
            <AppBoundary name="Settings" onHome={() => { closeSettings(); openApp('agent'); }}>
            <PanelLayout app="settings" panels={settingsPanels}>
            <SettingsPage
              {...(settingHit ? { initial: settingHit.section, initialSubpage: settingHit.subpage, initialRow: settingHit.row, ...(settingHit.detail ? { initialDetail: settingHit.detail } : {}), initialKey: settingHit.n } : settingsSection === 'layout' ? { initial: 'appearance' as const, initialSubpage: 'layout' } : settingsSection === 'voice' ? { initial: 'voice' as const, initialSubpage: 'speaking' } : settingsSection === 'profiles' ? { initial: 'advanced' as const, initialSubpage: 'profiles' } : settingsSection ? { initial: settingsSection } : {})}
              onClose={() => { setSettingsSection(undefined); setSettingHit(null); closeSettings(); }}
              onOpenApp={(id) => { setSettingsSection(undefined); closeSettings(); openApp(id); }}
              asking={conversation.state.items}
              onAnswer={(id, approve) => void conversation.answer(id, approve, 'once')}
              sidebar={settingsSlot}
              onTitle={setSettingsTitle}
              settings={settings}
              onSaveSettings={saveSettings}
              appearance={appearance.value}
              onAppearance={appearance.set}
              preferences={preferences.value}
              onPreferences={preferences.set}
              conversations={conversation.list}
              activeConversation={conversation.id}
              onOpenConversation={(id) => { conversation.select(id); setChatOpen(true); closeSettings(); }}
              onDeleteConversation={conversation.remove}
              onRefreshConversations={conversation.refresh}
              coreStatus={coreStatus}
              ownsNav
            />
            </PanelLayout>
            </AppBoundary>
            </div>
          )}
          {(split ? ([0, 1] as const) : ([focused] as const)).map((index, at) => {
            const id = split ? (panes[index] ?? app) : app;
            const pane = (
              <Pane key={`pane-${at}`} index={index} app={id} split={split} focused={focused === index}
                onFocus={() => { if (split && focused !== index) setFocused(index); }}
                onChoose={(next) => choosePane(index, next)} onSwap={swapPanes} onClose={() => closePane(index)}>
                {/* The apps show the current conversation's changes as they land; their Keep waits for its turn to end. */}
                <PanelsListed on={!split || focused === index}>
                  {/* Pieces sit at the window's right: in split view, in the right pane only, so each shows once. */}
                  <ShellPanelsContext.Provider value={!split || index === 1 ? shownPieces : NO_PANELS}>
                    <TurnRunningContext.Provider value={conversation.state.busy}><AppBoundary name={id === 'agent' ? 'Home' : appName(id)} app={id} resetKey={`${id}:${work.active ?? ''}`} {...(id === 'agent' ? {} : { onHome: () => openApp('agent') })}>{withOwnList(id, desk && id === 'agent' ? null : paneContent(id))}</AppBoundary></TurnRunningContext.Provider>
                  </ShellPanelsContext.Provider>
                </PanelsListed>
              </Pane>
            );
            return at === 1
              ? [<SplitDivider key="divider" share={splitDrag ?? share} onDrag={setSplitDrag} onCommit={(next) => { setShare(next); saveShare(next); }} />, pane]
              : [pane];
          })}
          {desk && <Boundary name="The Desk"><DeskLayer w={w} thread={deskThread} panel={paneContent('agent')} back={{ ...deskBack, menu: allMenu }} /></Boundary>}
          {toast && <div className="toast" role="status">{toast}</div>}
          {kept.said}
          <MailGoneToast onDraft={(id) => { closeSettings(); openApp('mail'); void showDraft(id); }} />
          <MadeTasksToast {...(app === 'tasks' ? {} : { onOpen: (list: string) => { closeSettings(); openApp('tasks'); tasks.setView({ kind: 'list', name: list }); } })} />
          <WordsKeptToast onOpen={(file) => { closeSettings(); w.openChangedFile(file); }} />
          <WhichVersion stores={[w.designs, w.boards, w.publish, w.motion, w.cad, w.scenes, w.homes, w.circuits, w.nbooks, w.books, w.formsList, w.decks, w.faces, w.songs]} />
          <Peek onNote={setNotice} onEmail={composeTo} onMeet={(who) => { closeSettings(); openApp('calendar'); setMeetWith((m) => ({ who, n: m.n + 1 })); }} />
          {settingsChanged && <UndoToast text={changedWords(settingsChanged)} onUndo={() => { const was = settingsChanged; setSettingsChanged(null); void putBack(was); }} onDismiss={() => setSettingsChanged(null)} />}
          {askHere && <AskHere picked={askHere.picked} here={hereOf(surface)} app={app} chat={askHere.chat} onClose={() => closeAskHere()}
            {...(!askHere.picked.cells && askHere.range && askHere.back instanceof HTMLElement && askHere.back.isContentEditable ? { onReplace: (text: string) => closeAskHere(text) } : {})}
            onContinue={(id) => { setAskHere(null); conversation.select(id); openRight(); setFocusToken((n) => n + 1); }} />}
          {/* An alert, unless the meeting's own nudge is already saying it is starting. */}
          {reminding && !alerting && <UndoToast text={`${reminderSaid(reminding).title}, due now`} undoLabel="Open" onUndo={() => { const r = reminding; setReminding(null); closeSettings(); openApp('tasks'); tasks.setView({ kind: 'list', name: r.list }); tasks.pick({ list: r.list, text: r.task.text }); }} onDismiss={() => setReminding(null)} />}
          {alerting && !(starting && meetingKey(starting) === meetingKey(alerting.event)) && <UndoToast text={alerting.said} undoLabel="Open" onUndo={() => { const day = new Date(`${alerting.event.start.slice(0, 10)}T12:00:00`); setAlerting(null); closeSettings(); openApp('calendar'); if (!Number.isNaN(day.getTime())) calendar.setAnchor(day); }} onDismiss={() => setAlerting(null)} />}
          <PickFromMobiusHost space={spaceHeld} />
          <UseInHost space={spaceHeld} onOpen={(target) => { closeSettings(); openTarget(target); }} />
          <DiscardWhy />
          <ChangeOnce here={pageHere} onOpen={(target) => { closeSettings(); openTarget(target); }} onOpenDraft={showDraft}
            onDraftChanged={async (id, write) => { const open = mail.editing?.id === id; if (open) mail.setEditing(null); await write(); if (open) await showDraft(id); }} />
          {starting && <UndoToast text={`${starting.title.trim() || 'A meeting'} is starting`} undoLabel="Record" onUndo={() => { const event = starting; setStarting(null); void recordMeeting(event); }} onDismiss={() => setStarting(null)} />}
        </main>
        {/* The inspector: the open app's own panels (PanelTab), between the content and Mobius. */}
        <InspectorDock />
        {/* Kept out of sight while Mobius Live is on with the panel closed: it is the one listening and speaking. */}
        {(rightOpen || liveOn) && (
          <div ref={rightDock} className="dock right" data-floating={rightFloating || undefined} hidden={!rightOpen || undefined}>
            {/* The Mobius panel is just Mobius: never a tab, never sharing its dock. */}
            <AppBoundary name="Mobius" resetKey={conversation.id}>{chatPanel(null)}</AppBoundary>
            {resizer('right', 'Resize Mobius')}
          </div>
        )}
        {learnOpen && (
          <div className="dock right" data-learn>
            <Boundary name="Guide" onFailed={closeLearn}><LearnPanel lessons={LESSONS} app={app} onClose={closeLearn} onOpenApp={(id) => { closeSettings(); openApp(id); }} onOpenSetting={openSettingHit} onSetUp={() => { closeLearn(); setSetup('open'); }} /></Boundary>
            {resizer('right', 'Resize Guide')}
          </div>
        )}
        {hasRight && rightFloating && !chatOpen && <div className="hotzone right" data-testid="hotzone-right" onPointerEnter={() => { rightFromEdge.current = true; setPeeked(true); setChatOpen(true); }} />}
      </div>
      <SideHeadMenu />
      <ShortcutSheet
        open={sheetOpen}
        app={settingsOpen ? 'Settings' : appName(app)}
        groups={sheetOpen ? shortcutSheet(withAppMenu(menus, sheetOwn.current), (keys) => describeCombo(keys, window.mobius.platform), FIXED_KEYS) : []}
        onClose={() => setSheetOpen(false)}
        onChange={() => { setSheetOpen(false); openSettingsAt('keyboard'); }}
      />
      <Boundary name="All apps" resetKey={hubOpen} onFailed={closeHub}>
      <AppHub
        open={hubOpen}
        onClose={closeHub}
        current={app}
        onOpenApp={(id) => { closeSettings(); openApp(id); }}
        onConnect={() => { closeSettings(); setExtPlace('connectors'); openApp('skills'); }}
        own={ownApps}
        status={hubStatus}
        actions={createActions}
      />
      </Boundary>
      <Boundary name="Comments" resetKey={`${app}:${commentDoc}:${commenting}`}>
      <CommentLayer
        app={app}
        doc={commentDoc}
        on={commenting}
        onOff={() => setCommenting(false)}
        threads={commentThreads.threads}
        save={commentThreads.save}
        focus={commentFocus}
        conversation={conversation.id}
        onSend={async (text, context) => {
          if (!settings?.configured) return false;
          setChatOpen(true);
          return conversation.send(text, context);
        }}
      />
      </Boundary>
      <PointRing conversation={conversation.state.conversation} />
      <SceneLooks />
      <MeantRings />
      <Boundary name="The launcher" resetKey={launcherOpen} onFailed={() => { closeLauncher(); setToast('The launcher ran into a problem. Try it again.'); }}>
      {/* On the Desk its field is the launcher. */}
      {!(desk && deskThread.shape === 'none') && <Launcher open={launcherOpen} fieldAlone={!launcherWhole} again={launcherAgain} onClose={closeLauncher} tabs={browser.tabs} onNewTab={newTab} onActivateTab={launch.activateTab} onOpenApp={launch.openApp}
        pinned={appearance.value.sidebarApps}
        onPinned={(sidebarApps) => void appearance.set({ sidebarApps: sidebarApps })}
        waiting={waiting}
        home={launcherHome}
        widgets={launcherWidgetRows}
        tasks={launcherTasks}
        onStartTask={onStartTask}
        taskWhere={launcherOpen && taskInCode() ? `In a worktree of ${code.project}` : undefined}
        about={launcherAbout}
        onOpenUrl={showPage}
        clipboard={clipboardHistory}
        system={systemSearch}
        recent={launcherOpen ? recentItems() : []}
        onOpenRecent={launch.openRecent}
        find={launch.find}
        tools={findTool}
        scopeTo={launcherScope}
        recentIn={launcherRecentIn}
        makeIn={launcherMakeIn}
        places={launch.places}
        onOpenSetting={openSettingHit}
        onOpenMobius={launch.openMobius}
        onAsk={launch.ask}
        askInline={settings?.configured && !deskHere ? askInline : undefined}
        onContinue={(id) => { conversation.select(id); launch.openMobius(); }}
        onAskAbout={launch.askAbout}
        commands={allCommands} />}
      </Boundary>
      <TooltipLayer />
      {setup !== 'closed' && settings && (
        <Setup settings={settings} onSave={saveSettings} away={setup === 'away'} again={preferences.value.setupDone === true}
          connected={new Set([...mail.accounts.map((a) => a.id), ...calendar.accounts.map((a) => a.id)]).size}
          onAccounts={() => { setSetup('away'); openSettingsAt('connections'); }}
          onReturn={() => { closeSettings(); setSetup('open'); }}
          onDone={finishSetup} />
      )}
      <Confirm open={quitAsk > 0}
        title="Quit while Mobius is working?"
        description={quitWords(workingTitles, quitAsk)}
        action="Stop and quit"
        cancelLabel="Keep working"
        onCancel={() => setQuitAsk(0)}
        onConfirm={() => { setQuitAsk(0); void window.mobius.tray?.quit?.().catch(() => undefined); }} />
      <NewSpace open={spaceSheet === 'new'} onClose={() => setSpaceSheet(null)} onCreate={makeSpace} />
      {spaceSheet === 'making' && spaceInfo && <MakingOf project={spaceInfo} onClose={() => setSpaceSheet(null)} onOpenVideo={(project) => openTarget({ app: 'video', project })} />}
      {spaceSheet === 'settings' && <SpaceSettings space={spaceInfo} projects={projects} onClose={() => setSpaceSheet(null)} onOpenLink={(url) => { setSpaceSheet(null); openTarget({ app: 'browser', url }); }} />}
    </AppFrame>
    </ClaimSources.Provider>
    </TryAnotherContext.Provider>
    </MadeWorldContext.Provider>
  );
}
