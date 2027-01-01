// The main window, part 11: the keyboard shortcuts, the address, and what New makes in each app.
import { keyboardClaimed, shellStandsDown } from '../ui/keyboardClaim';
import { useCallback, useEffect, useRef, type FormEvent } from 'react';
import { sendCommand } from '../common/basics/commands';
import { EMAIL_NEEDS_ACCOUNT, emailFile } from '../common/between/email-file';
import { type KeyPress, actionForPress } from '@mobius/shared';
import { isAvailable, type AppId } from '../apps';
import { pinnedApps } from '../launcher/Launcher';
import { pressOf, takeEarlyKeys } from '../common/basics/early-keys';
import { DEFAULT_FOLDER } from '../apps/docs/Docs';
import { fillTemplate } from '../common/pages/docs-view';
import { deckForPowerPoint } from '../apps/slides/Slides';
import { newView } from '../apps/database/views/Views';
import { ownTab } from '../apps/browser/Browser';
import { requestNewSkill } from '../apps/store/Extensions';
import type { Guest } from '../common/people/guest-pages';
import { CARDS_WORDS, FORMS_WORDS, PDF_WORDS, PUBLISH_WORDS } from '../common/people/guest-words';
import { readFallbacks, searchUrl } from '../launcher/launcher-fallbacks';
import { readQuicklinks } from '../launcher/launcher-commands';
import { type MenuEntry } from '../ui';
import { deckTitle, findTodayNote, JOURNAL, todayNoteTitle } from '../common/library/notes-state';
import { dailyTemplate, templateBody } from '../apps/notes/note-templates';
import { NOTICES, sideIcon } from './parts';
import { useDeskStep } from './desk/useDeskStep';
import { useSpaceApp } from './desk/useSpaceApp';
import type { ShelfApp } from './desk/desk-shelf';
import { DECK_STARTS, DOC_STARTS, SHEET_STARTS } from '../common/library/starts';
import type { WithOpening } from './useOpening';

/** Something to start from anywhere: a thread, a note, a task, a page. */
interface StartAction { id: string; label: string; app: AppId; run: () => void; /** Its own key, when not the usual New key (Browser's New tab: mod+t). */ keys?: string }

export function useShortcuts(w: WithOpening) {
  const {
    setSettingsOpen, setSettingsSection, setFindOpen, address, homeTab, narrow, split, closePane, focused, openSplit,
    miniOpen, setChatOpen, openLauncher, active, openSettings, openFind, setLauncherOpen, setFocusToken, setTalkToken,
    preferences, appearance, openApp, workKeys, bindings, app, setEventToken, conversation, addressDraft, inReader, settings,
    setNotice, setAddressDraft, sheets, setToast, slides, notes, tasks, setTaskFocus, docs, mail, designs, views, boards,
    publish, motion, cad, scenes, homes, circuits, games, nbooks, faces, decks, formsList, books, health, lab, maps, setTerminalFocus, setAskingResearch,
    songs, setExtPlace, skills, cardsDue, pdfs,
  } = w;
 // eslint-disable-line react-hooks/exhaustive-deps
  // However Settings closes, the next opening starts at its first page again.
  const closeSettings = useCallback(() => { setSettingsOpen(false); setSettingsSection(undefined); }, []);
  // The Browser's address: its tools come back first when the View tab is showing, where they are hidden.
  const toAddress = useCallback((select: boolean) => {
    // Find stands in the address's place while it is open.
    setFindOpen(false);
    // The tools show a frame or two after they are asked for, so it is tried until the box can take the cursor.
    const go = (tries: number) => {
      address.current?.focus();
      if (document.activeElement === address.current) { if (select) address.current?.select(); return; }
      if (tries > 0) requestAnimationFrame(() => go(tries - 1));
    };
    go(12);
  }, []);
  const newTab = useCallback(() => {
    // The person's own new tab: Air Traffic Control leaves it in the space they are in.
    void window.mobius.browser.open().then((id) => { ownTab(id); toAddress(false); });
  }, [toAddress]);
  // One kind of new tab (Andrew, 15 December 2026: "a new browser tab [should] just be like a new tab with the rest of
  // our apps"): with the work tabs on, Ctrl+T and New tab open the Desk, in the Browser too. An
  // address typed in its field opens the page in that tab (sendAsked). With the tabs off, Ctrl+T is the Browser's.
  const anyNewTab = useCallback(() => homeTab.current(), []);
  const { stepDesk, stepForward } = useDeskStep(w);
  const { openInSpace, makeIn } = useSpaceApp(w);
  // The same as the toolbar's split and the floating Mobius buttons, for their shortcuts.
  const toggleSplit = useCallback(() => {
    if (narrow) return;
    if (split) closePane(focused === 0 ? 1 : 0); else openSplit();
  }, [narrow, split, focused, closePane, openSplit]);
  // The floating Mobius never sits over the open panel: opening it puts the panel away, and opening the panel closes it.
  const toggleMini = useCallback(() => { if (miniOpen) void window.mobius.float.close(); else { setChatOpen(false); void window.mobius.float.open(); } }, [miniOpen]);

  useEffect(
    () =>
      window.mobius.window.onShortcut((shortcut) => {
        if (shortcut === 'launcher') openLauncher();
        else if (shortcut === 'desk') stepDesk();
        else if (shortcut === 'address') toAddress(true);
        else if (shortcut === 'new-tab') anyNewTab();
        else if (shortcut === 'close-tab' && active) window.mobius.browser.close(active.id);
        else if (shortcut === 'settings') openSettings();
        else if (shortcut === 'find') openFind();
        else if (shortcut === 'split-view') toggleSplit();
        else if (shortcut === 'little-mobius') toggleMini();
        else if (shortcut === 'quick-entry') { setSettingsOpen(false); setLauncherOpen(false); setChatOpen(true); setFocusToken((n) => n + 1); }
        else if (shortcut === 'talk') { setChatOpen(true); setTalkToken((n) => n + 1); }
        else if (shortcut === 'live-card') void window.mobius.liveBar?.card?.();
      }),
    [openLauncher, openSettings, openFind, anyNewTab, active, toggleSplit, toggleMini, stepDesk],
  );

  // The same shortcuts when the shell itself has the keyboard (pages are handled by the main process). Until the saved
  // shortcuts are known, presses are kept rather than answered (the defaults would answer keys the person may have given to
  // something else), then answered with the saved ones: a shortcut pressed as the window opens still works.
  const newIn = useRef<(id: AppId) => StartAction | undefined>(() => undefined);
  const keysReady = preferences.loaded;
  useEffect(() => {
    if (keysReady) document.documentElement.dataset.keysReady = 'true';
  }, [keysReady]);
  useEffect(() => {
    if (!keysReady) return;
    const answer = (press: KeyPress, claim: () => void) => {
      const plainMod = (press.ctrl || press.meta) && !press.alt && !press.shift;
      // Ctrl+1 to Ctrl+9 open the pinned apps, in the launcher's order.
      const digit = plainMod && /^Digit[1-9]$/.test(press.code) ? Number(press.code.slice(5)) : 0;
      const pinnedApp = digit ? pinnedApps(appearance.value.sidebarApps)[digit - 1] : undefined;
      if (pinnedApp) { claim(); closeSettings(); if (!openInSpace(pinnedApp)) openApp(pinnedApp); return; }
      // Ctrl+Tab goes along the work tabs, with Shift back, when they are shown.
      if (press.ctrl && !press.alt && !press.meta && press.code === 'Tab' && workKeys.current.step(press.shift ? -1 : 1)) { claim(); return; }
      // Ctrl+Shift+T opens the work tab closed last again (in the Browser it is the page closed last, as before).
      if (press.ctrl && press.shift && !press.alt && !press.meta && press.code === 'KeyT' && workKeys.current.reopen()) { claim(); return; }
      const action = actionForPress(bindings, press);
      if (action === 'launcher') { claim(); openLauncher(); }
      else if (action === 'desk') { claim(); stepDesk(); }
      else if (action === 'address') { claim(); toAddress(true); }
      else if (action === 'newTab') { claim(); anyNewTab(); }
      else if (action === 'closeTab' && app === 'browser' && active) { claim(); window.mobius.browser.close(active.id); }
      // Outside the Browser the close key closes the work tab showing, when the tabs are shown.
      else if (action === 'closeTab' && app !== 'browser' && workKeys.current.close()) claim();
      else if (action === 'closeTab' && active) { claim(); window.mobius.browser.close(active.id); }
      else if (action === 'settings') { claim(); openSettings(); }
      else if (action === 'find' && app === 'browser') { claim(); openFind(); }
      else if (action === 'splitView') { claim(); toggleSplit(); }
      else if (action === 'littleMobius') { claim(); toggleMini(); }
      // New (Cmd-N, Ctrl-N elsewhere) is fixed too: it presses the open left panel's New, or the one-row bar's, whatever that makes there.
      else if (action === null && (press.ctrl || press.meta) && !press.alt && !press.shift && press.code === 'KeyN') {
        // The app's own panel, in the pane being worked in when two apps are side by side.
        const within: ParentNode = document.activeElement?.closest('.pane') ?? document;
        const NEW = '.app-side .side-new > .side-new-row, .app-side .app-side-new';
        const create = app === 'calendar' ? null : within.querySelector<HTMLButtonElement>(NEW) ?? document.querySelector<HTMLButtonElement>(NEW) ?? document.querySelector<HTMLButtonElement>('.one-group[data-new] > .one-tool');
        if (create && !create.disabled) { claim(); create.click(); }
        // Calendar's Add takes an event in words (Q); this key opens the event itself, as it always has.
        else if (app === 'calendar') { claim(); setEventToken((n) => n + 1); }
        // With the app's list put away there is no New to press: the app's new thing is made as the launcher makes it.
        else if (!create && newIn.current(app)) { claim(); newIn.current(app)!.run(); }
      }
      // Stop is fixed (Cmd-period, Ctrl-period elsewhere) unless that press was given to something else.
      else if (action === null && (press.ctrl || press.meta) && !press.alt && !press.shift && press.code === 'Period' && conversation.state.busy) { claim(); void conversation.stop(); }
    };
    const onKey = (event: KeyboardEvent) => { if (!event.defaultPrevented && !shellStandsDown(event)) answer(pressOf(event), () => event.preventDefault()); };
    // Lists and menus take Home for their first row, with Alt held too, so the key to the Desk is heard before them. A menu
    // is closed on the way: it holds the keys a moment after it closes, and one that has only just opened does not have
    // them yet. Settings has the keys to itself while a shortcut is being chosen there.
    const toDesk = (event: KeyboardEvent) => {
      if (event.defaultPrevented || keyboardClaimed() || actionForPress(bindings, pressOf(event)) !== 'desk') return;
      const menu = event.target instanceof Element ? event.target.closest('[role="menu"]') ?? document.querySelector('[role="menu"]:not([data-closed], [inert], [aria-hidden])') : null;
      event.preventDefault(); event.stopImmediatePropagation();
      if (menu) (menu.contains(event.target as Node) ? event.target! : menu).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      stepDesk();
    };
    window.addEventListener('keydown', toDesk, true);
    window.addEventListener('keydown', onKey);
    for (const press of takeEarlyKeys(performance.now())) answer(press, () => undefined);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keydown', toDesk, true); };
  }, [keysReady, bindings, openLauncher, openSettings, openFind, app, anyNewTab, active, toggleSplit, toggleMini, conversation, appearance.value.sidebarApps, closeSettings, openApp]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!active) return;
    const typed = addressDraft ?? active.url;
    // Going somewhere from reader mode leaves it, for the page.
    if (inReader) openApp('browser');
    // An address the person typed is theirs: Air Traffic Control never moves the tab for it.
    ownTab(active.id);
    let outcome = await window.mobius.browser.navigate(active.id, typed);
    // Words that aren't an address: a web search with the person's engine, as other browsers do, unless they chose to
    // ask Mobius (Settings › Launcher › Fallbacks); with no model set up yet, the notice then says how.
    const words = readFallbacks(readQuicklinks());
    if (outcome === 'ask' && words.addressWords !== 'ask') {
      outcome = await window.mobius.browser.navigate(active.id, searchUrl(words, typed));
    }
    if (outcome === 'ask' && settings?.configured && !conversation.state.busy) {
      // A question is for the agent, not the web.
      setChatOpen(true);
      setNotice('');
      setAddressDraft(null);
      address.current?.blur();
      void conversation.send(typed.trim());
      return;
    }
    if (outcome === 'ask') setChatOpen(true);
    setNotice(NOTICES[outcome] ?? '');
    if (outcome === 'navigated') { setAddressDraft(null); address.current?.blur(); }
  };

  // Apps lead: the open workbook saved as an Excel file to Exports, from the App menu and Sheets' Share.
  const canEmail = mail.accounts.length > 0 && !!window.mobius.mail?.attachMade;
  const saveWorkbook = window.mobius.sheets?.exportXlsx && sheets.data ? (email: boolean) => { const workbook = sheets.data?.workbook; if (!workbook) return; void (async () => {
    const saved = await window.mobius.sheets?.exportXlsx?.(workbook).catch(() => null);
    if (email && saved && !('ok' in saved)) { emailFile({ file: `Exports/${saved.name}`, title: workbook }); return; }
    setToast(saved && !('ok' in saved) ? `Saved to Exports/${saved.name}` : `${workbook} could not be exported${saved && 'message' in saved ? `: ${saved.message}` : ''}.`);
  })(); } : null;
  const exportWorkbook = saveWorkbook && (() => saveWorkbook(false));
  const sheetShares: MenuEntry[] = sheets.data ? [
    ...(canEmail && saveWorkbook ? [{ label: 'Email as Excel', run: () => saveWorkbook(true) }] : []),
    ...(canEmail && window.mobius.pdf?.fromWindow ? [{ label: 'Email as PDF', run: () => sendCommand('email-pdf') }] : []),
    ...(mail.accounts.length === 0 ? [EMAIL_NEEDS_ACCOUNT] : []),
    ...(exportWorkbook ? [{ label: 'Export as Excel', separated: true, run: exportWorkbook }] : []),
    { label: 'Save as PDF', run: () => sendCommand('save-pdf') }, { label: 'Print', keys: 'Ctrl+P', separated: true, run: () => sendCommand('print') },
  ] : [];
  const saveDeck = window.mobius.slides?.exportPptx && slides.page ? (email: boolean) => { const page = slides.page; if (!page) return; void (async () => {
    await slides.flush?.();
    const deck = await deckForPowerPoint(slides.text, page.title, page.path);
    const saved = await window.mobius.slides?.exportPptx?.(page.path, deck).catch(() => null);
    if (email && saved && !('ok' in saved)) { emailFile({ file: `Exports/${saved.name}`, title: deckTitle(slides.text, page.path, page.title) }); return; }
    setToast(saved && !('ok' in saved) ? `Saved to Exports/${saved.name}` : `${page.title} could not be exported${saved && 'message' in saved ? `: ${saved.message}` : ''}.`);
  })(); } : null;
  const exportDeck = saveDeck && (() => saveDeck(false));
  const deckShares: MenuEntry[] = slides.page ? [
    ...(canEmail && saveDeck ? [{ label: 'Email as PowerPoint', run: () => saveDeck(true) }] : []),
    ...(canEmail && window.mobius.pdf?.fromWindow ? [{ label: 'Email as PDF', run: () => sendCommand('email-pdf') }] : []),
    ...(mail.accounts.length === 0 ? [EMAIL_NEEDS_ACCOUNT] : []),
    ...(exportDeck ? [{ label: 'Export as PowerPoint', separated: true, run: exportDeck }] : []),
    { label: 'Save as PDF', run: () => sendCommand('save-pdf') }, { label: 'Print', keys: 'Ctrl+P', separated: true, run: () => sendCommand('print') },
  ] : [];
  const allActions: StartAction[] = [
    { id: 'conversation', label: 'New thread', app: 'agent', run: () => { closeSettings(); conversation.newConversation(); openApp('agent'); setFocusToken((n) => n + 1); } },
    { id: 'note', label: 'New note', app: 'notes', run: () => { closeSettings(); makeIn('notes', notes, 'Notes'); } },
    // Notes: today's dated page in the Journal notebook, opened if it was made already, otherwise made.
    { id: 'today-note', label: 'Today’s note', app: 'notes', run: () => { closeSettings(); openApp('notes'); void (async () => {
      const made = findTodayNote(notes.notebooks);
      if (made) { await notes.open(made.path, made.title); return; }
      const book = notes.notebooks.some((nb) => nb.name === JOURNAL) ? JOURNAL : await notes.createNotebook(JOURNAL);
      // From the saved Daily template when there is one, under the day's own heading, so it is found again today.
      const daily = dailyTemplate(notes.notebooks);
      const kept = daily?.path ? await window.mobius.notes?.read(daily.path).catch(() => null) : null;
      const body = kept && 'content' in kept ? fillTemplate(templateBody(kept.content), new Date()) : '';
      if (book) await notes.createPage(book, todayNoteTitle(), `# ${todayNoteTitle()}\n\n${body}`);
    })(); } },
    { id: 'task', label: 'New task', app: 'tasks', run: () => { closeSettings(); tasks.setView({ kind: 'list', name: 'Inbox' }); openApp('tasks'); setTaskFocus((n) => n + 1); } },
    { id: 'tab', label: 'New tab', app: 'browser', keys: 'mod+t', run: () => { closeSettings(); homeTab.current(); } },
    { id: 'doc', label: 'New document', app: 'docs', run: () => { closeSettings(); makeIn('docs', docs, DEFAULT_FOLDER); } },
    { id: 'message', label: 'New message', app: 'mail', run: () => { closeSettings(); openApp('mail'); mail.compose(); } },
    { id: 'deck', label: 'New deck', app: 'slides', run: () => { closeSettings(); makeIn('slides', slides, 'Presentations', 'Untitled deck'); } },
    { id: 'design', label: 'New design', app: 'design', run: () => { closeSettings(); makeIn('design', designs, 'Designs', 'Untitled design'); } },
    { id: 'picture', label: 'New picture', app: 'canvas', run: () => { closeSettings(); openApp('canvas'); window.setTimeout(() => sendCommand('new-picture'), 0); } },
    { id: 'view', label: 'New dashboard', app: 'views', run: () => { closeSettings(); openApp('views'); newView(views); } },
    { id: 'board', label: 'New board', app: 'board', run: () => { closeSettings(); makeIn('board', boards, 'Boards', 'Untitled board'); } },
    { id: 'publication', label: 'New publication', app: 'publish', run: () => { closeSettings(); makeIn('publish', publish, 'Publications', 'Untitled publication'); } },
    { id: 'animation', label: 'New animation', app: 'motion', run: () => { closeSettings(); makeIn('motion', motion, 'Animations', 'Untitled animation'); } },
    { id: 'part', label: 'New part', app: 'cad', run: () => { closeSettings(); makeIn('cad', cad, 'Parts', 'Untitled part'); } },
    { id: 'scene', label: 'New scene', app: 'scene', run: () => { closeSettings(); makeIn('scene', scenes, 'Scenes', 'Untitled scene'); } },
    { id: 'home', label: 'New home', app: 'rooms', run: () => { closeSettings(); makeIn('rooms', homes, 'Homes', 'Untitled home'); } },
    { id: 'game', label: 'New game', app: 'play', run: () => { closeSettings(); makeIn('play', games, 'Games', 'Untitled game'); } },
    { id: 'circuit', label: 'New circuit', app: 'circuits', run: () => { closeSettings(); makeIn('circuits', circuits, 'Circuits', 'Untitled circuit'); } },
    { id: 'notebook', label: 'New notebook', app: 'notebook', run: () => { closeSettings(); makeIn('notebook', nbooks, 'Notebooks', 'Untitled notebook'); } },
    { id: 'face-type', label: 'New typeface', app: 'type', run: () => { closeSettings(); makeIn('type', faces, 'Fonts', 'Untitled typeface'); } },
    { id: 'deck-cards', label: 'New deck of cards', app: 'cards', run: () => { closeSettings(); makeIn('cards', decks, 'Cards', 'Untitled deck'); } },
    { id: 'form', label: 'New form', app: 'forms', run: () => { closeSettings(); makeIn('forms', formsList, 'Forms', 'Untitled form'); } },
    { id: 'lab-page', label: 'New page in Lab', app: 'lab', run: () => { closeSettings(); makeIn('lab', lab, 'Lab', 'The capital of France'); } },
    { id: 'map', label: 'New map', app: 'maps', run: () => { closeSettings(); makeIn('maps', maps, 'Maps', 'Untitled map'); } },
    { id: 'health-record', label: 'New health record', app: 'health', run: () => { closeSettings(); makeIn('health', health, 'Health', 'My health'); } },
    { id: 'money-book', label: 'New money book', app: 'money', run: () => { closeSettings(); makeIn('money', books, 'Money', 'Household'); } },
    { id: 'command', label: 'New command', app: 'terminal', run: () => { closeSettings(); openApp('terminal'); setTerminalFocus((n) => n + 1); } },
    { id: 'database', label: 'New database', app: 'database', run: () => { closeSettings(); openApp('database'); window.setTimeout(() => sendCommand('new-database'), 0); } },
    { id: 'article', label: 'Save a link', app: 'reader', run: () => { closeSettings(); openApp('reader'); window.setTimeout(() => sendCommand('save-link'), 0); } },
    { id: 'research', label: 'New research', app: 'research', run: () => { closeSettings(); openApp('research'); setAskingResearch(true); } },
    { id: 'song', label: 'New song', app: 'studio', run: () => { closeSettings(); makeIn('studio', songs, 'Songs', 'Untitled song'); } },
    { id: 'workbook', label: 'New workbook', app: 'sheets', run: () => { closeSettings(); openApp('sheets'); void sheets.createWorkbook('Workbook'); } },
    { id: 'skill', label: 'New skill', app: 'skills', run: () => { closeSettings(); openApp('skills'); setExtPlace('skills'); skills.close(); requestNewSkill(); } },
    { id: 'event', label: 'New event', app: 'calendar', run: () => { closeSettings(); openApp('calendar'); setEventToken((n) => n + 1); } },
  ];
  // An app still in the Store: its page there opens, and nothing is made that it isn't here to show.
  const createActions = allActions.map((a) => (isAvailable(a.app) ? a : { ...a, run: () => { closeSettings(); openApp(a.app); } }));
  /** Starts a new one from the Desk's shelf (desk/DeskShelf.tsx): empty, or from the start with this id. */
  const startFrom = (id: ShelfApp, from?: string): void => {
    closeSettings();
    if (!isAvailable(id)) { openApp(id); return; }
    if (id === 'sheets') { const s = SHEET_STARTS.find((x) => x.id === from); openApp('sheets'); void (s ? sheets.startWorkbook(s) : sheets.createWorkbook('Workbook')); return; }
    const now = new Date(), into = [id === 'docs' ? docs : slides, id === 'docs' ? DEFAULT_FOLDER : 'Presentations'] as const;
    // One of the person's own templates, by its path.
    if (from?.includes('/')) {
      void Promise.resolve(window.mobius[id]?.read(from)).catch(() => null).then((got) => {
        if (!got || 'ok' in got) setToast('The template could not be read.');
        else makeIn(id, ...into, fillTemplate(from.split('/').at(-1)!.replace(/\.[^.]+$/, ''), now), fillTemplate(got.content, now));
      });
      return;
    }
    const s = (id === 'docs' ? DOC_STARTS : DECK_STARTS).find((x) => x.id === from);
    makeIn(id, ...into, s ? fillTemplate(s.title, now) : id === 'docs' ? undefined : 'Untitled deck', s && fillTemplate(s.content, now));
  };
  /** The one thing worth starting in the app you are in: the panel's New button changes with it. */
  // The open app's New, or none: an app with nothing to make from here (Projects, Photo, Files, Review...) shows no Create,
  // rather than one that starts a conversation.
  const createFor = (id: AppId): StartAction | undefined => createActions.find((a) => a.app === id);
  newIn.current = createFor;
  // These apps' own sidebar lists start with their New row, so the head's New is left out.
  const createInList: readonly AppId[] = ['notes', 'docs', 'slides', 'design', 'board', 'publish', 'motion', 'cad', 'scene', 'rooms', 'circuits', 'play', 'notebook', 'money', 'health', 'lab', 'maps', 'forms', 'cards', 'type', 'pdf', 'views', 'research', 'reader', 'studio', 'tasks', 'mail', 'sheets', 'browser', 'skills', 'canvas', 'calendar' /* Calendar: New event is in its tool row */];
  // Study cards in Notes' list, PDFs and page layouts in Docs' (guest-pages.ts): each keeps its own screen and tools.
  const guest = (id: AppId, state: typeof decks, words: Guest['words'], more: Partial<Guest> = {}): Guest => ({ app: id, state, words, icon: sideIcon(id), showing: app === id, enter: () => openApp(id), ...more });
  const inNotesList = [guest('cards', decks, CARDS_WORDS, { count: (path) => cardsDue?.of.get(path) })];
  const formsGuest = guest('forms', formsList, FORMS_WORDS);
  const inDocsList = [guest('pdf', pdfs, PDF_WORDS), guest('publish', publish, PUBLISH_WORDS)];
  return {
    closeSettings, toAddress, newTab, toggleSplit, toggleMini, keysReady, submit, exportWorkbook, sheetShares,
    exportDeck, deckShares, createActions, createFor, createInList, guest, inNotesList, formsGuest, inDocsList, stepDesk,
    stepForward, openInSpace, startFrom,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithShortcuts = WithOpening & ReturnType<typeof useShortcuts>;
