// The main window, part 13: Ask from anywhere, assigning work, pinned favorites, setup and Learn.
import { plainText } from '../apps/code/terminal/terminal-ansi';
import { useState, useEffect, useRef, useCallback, useLayoutEffect } from 'react';
import { sendCommand } from '../common/basics/commands';
import { type SettingByMobius, conversationIdFor, MAIN_BOT_ID, botOfConversation, type ContextItem, withSteps, type Favourite, MAX_FAVOURITES } from '@mobius/shared';
import type { AppId } from '../apps';
import { hereOf, DEBUG_TEST, sheetItem, noteContext, suggestionsFor } from '../mobius/surface';
import { saveTyped } from '../common/basics/saveBeforeQuit';
import type { TileTarget } from '../apps/database/views/views-data';
import type { TerminalEntry } from '../apps/code/terminal/useTerminal';
import { terminalFixPrompt } from '../apps/code/code-mobius';
import { OPEN_BOOKMARKS_MANAGER } from '../apps/browser/BookmarksBar';
import { setChatMode } from '../mobius/chat-mode';
import { useMorningBrief, BRIEF_TOOLS, BRIEF_TITLE } from '../apps/home/brief';
import { useForesight } from '../apps/home/useForesight';
import { usePhone } from '../mobius/usePhone';
import { type Assignment, setAssignAgents, ASSIGN_EVENT } from '../common/people/assign';
import { START_BRANCH_EVENT } from '../apps/code/code-branch';
import { type Picked, pickedNow, plainAnswer, inlineAnswer } from '../mobius/AskHere';
import { freeChat, useItemChats, itemChatFor } from '../mobius/itemChats';
import { pressIs } from '../ui/PanelLayout';
import { stopReading } from '../mobius/useSpeech';
import { OPEN_SPEAKING_SETTINGS } from '../ui';
import { appOfTurn } from '../mobius/activity';
import { usePauseOnTyping } from '../mobius/pauseOnTyping';
import type { SearchHit } from '../settings/manifest';
import { setupOpens } from './setup/setup-steps';
import { WORK_WINDOW } from './parts';
import type { WithSidePanels } from './useSidePanels';
import { NOT_DISCARDED } from '../review/discard-file';

export function useAsking(w: WithSidePanels) {
  const {
    toast, setToast, surface, app, other, settingsOpen, conversation, turnMarks, marksReading, handoffs, botIds, bots,
    preferences, openApp, activity, shows, setChatOpen, active, favourites, appearance, closeSettings, notes, tasks,
    showPage, inBrowser, inNotes, inTasks, inWhiteboard, inPublish, inMotion, inCad, inThreeD, inRooms, inCircuits, inPlay, inNotebook,
    inMoney, inHealth, inLab, inMaps, inForms, inCards, inType, inDesign, inSlides, inSheets, inMusic, inVideo, inPaint, inPhoto, inFiles, settings, learnFrom, chatOpen,
    setLearnOpen, settingsSection, setSettingsSection, setSettingsOpen, calendar, mail, docs, openTarget, databases,
    terminal,
  } = w;
  // Settings Mobius changed because the person asked: said once, with Undo, wherever they are.
  const [settingsChanged, setSettingsChanged] = useState<readonly SettingByMobius[] | null>(null);
  useEffect(() => window.mobius.settingsByMobius?.onChanged((changes) => { if (changes.length > 0) setSettingsChanged(changes); }), []);
  useEffect(() => { if (!settingsChanged) return undefined; const t = window.setTimeout(() => setSettingsChanged(null), 12_000); return () => window.clearTimeout(t); }, [settingsChanged]);
  // A few words go quickly; a sentence stays long enough to be read.
  useEffect(() => { if (!toast) return undefined; const t = window.setTimeout(() => setToast(null), Math.max(2600, toast.length * 70)); return () => window.clearTimeout(t); }, [toast]);
  useEffect(() => {
    const say = (e: Event) => setToast((e as CustomEvent<string>).detail);
    window.addEventListener(NOT_DISCARDED, say);
    return () => window.removeEventListener(NOT_DISCARDED, say);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Chats live on items: opening a note, document, sheet or list shows its own chat; elsewhere, the general one. Not
  // while the Agent page is on screen (alone or in split view), where the person picks the chat. Not
  // while the open chat's changes wait for Keep: going to look at them must not take them away.
  useItemChats(hereOf(surface), app !== 'agent' && other !== 'agent' && !settingsOpen, { id: conversation.state.conversation, empty: conversation.state.items.length === 0, count: conversation.state.items.length, busy: conversation.state.busy, waiting: turnMarks.files.length > 0, sending: conversation.isSending }, marksReading, conversation.select, chatOpen && conversation.state.items.length > 0);
  // A chat begun from Home with nothing open beside it is about no item, though it may have been made for the last one:
  // it was empty here, and its first message has just gone. One begun in a page and only looked at from Home keeps it.
  const said = conversation.state;
  const atHome = app === 'agent' && !other;
  const emptyAtHome = useRef<string | null>(null);
  useEffect(() => {
    if (atHome && said.busy && !said.adopted && said.items.length > 0 && emptyAtHome.current === said.conversation) freeChat(said.conversation);
    emptyAtHome.current = atHome && said.items.length === 0 ? said.conversation : null;
  }, [atHome, said.busy, said.adopted, said.items.length, said.conversation]);
  // Ask from anywhere: Ctrl+Shift+J with something chosen in the open app asks about it there, in a card by it.
  const [askHere, setAskHere] = useState<{ picked: Picked; back: Element | null; range: Range | null; chat: string } | null>(null);
  // The card asks in the item's own chat (so opening the item later shows it), unless that chat is busy right now.
  const askChatFor = useRef<() => string>(() => conversationIdFor(MAIN_BOT_ID, crypto.randomUUID()));
  askChatFor.current = () => {
    const here = hereOf(surface);
    const fresh = () => conversationIdFor(MAIN_BOT_ID, crypto.randomUUID());
    if (!here) return fresh();
    const id = itemChatFor(here);
    return id === conversation.state.conversation && conversation.state.busy ? fresh() : id;
  };
  // Opens the card on what is chosen now (the key, or an app's own Ask Mobius button); false when nothing is chosen.
  const askHereNow = useRef<() => boolean>(() => false);
  askHereNow.current = () => {
    const picked = pickedNow();
    if (!picked) return false;
    const selection = document.getSelection();
    setAskHere({ picked, back: document.activeElement, range: selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null, chat: askChatFor.current() });
    return true;
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !pressIs('mod+shift+j', event, window.mobius.platform === 'darwin')) return;
      // Open already: the key takes the keyboard back to its question.
      const open = document.querySelector<HTMLElement>('.ask-here input');
      if (open) { event.preventDefault(); open.focus(); return; }
      if (askHereNow.current()) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Words chosen inside one paragraph take the answer as one line; across paragraphs, its paragraphs stay.
  const fitAnswer = (markdown: string, range: Range): string => {
    const block = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest('p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, pre') ?? null;
    const at = block(range.startContainer);
    if (!at || at !== block(range.endContainer)) return plainAnswer(markdown);
    const after = range.endContainer.nodeType === Node.TEXT_NODE ? (range.endContainer.textContent ?? '').slice(range.endOffset) : '';
    return inlineAnswer(markdown, after);
  };
  // `replace`: the answer takes the place of the chosen words, typed in as the person's own (one Undo takes it back).
  const askHereWas = useRef<{ range: Range | null; back: Element | null; replace?: string | undefined } | null>(null);
  const askHereOpen = useRef(askHere);
  askHereOpen.current = askHere;
  const closeAskHere = useCallback((replace?: string) => {
    const was = askHereOpen.current;
    if (was) askHereWas.current = { range: was.range, back: was.back, replace };
    setAskHere(null);
  }, []);
  // The keyboard goes back to where it was, with the words still chosen, as the card goes: its key pressed again at once
  // asks about the same words.
  useLayoutEffect(() => {
    const was = askHereWas.current;
    if (askHere || !was) return;
    askHereWas.current = null;
    const { range, back, replace } = was;
    const backThere = () => {
      if (back instanceof HTMLElement && back.isConnected) back.focus();
      if (range) { const s = document.getSelection(); s?.removeAllRanges(); s?.addRange(range); }
    };
    backThere();
    if (replace && range) window.setTimeout(() => { backThere(); document.execCommand('insertText', false, fitAnswer(replace, range)); }, 0);
  }, [askHere]); // eslint-disable-line react-hooks/exhaustive-deps
  // Assign to Mobius, from an item's own menu in any app: the work runs in a chat of its own, in the background, and
  // lands in Home's Inbox; the open chat and the panel stay as they are.
  /** Jobs whose Save as Ability was pressed and whose Ability run is not listed yet. */
  const savingAbility = useRef(new Set<string>());
  const assignNow = useRef<(a: Assignment) => void>(() => undefined);
  assignNow.current = (a: Assignment) => {
    // Assigned again while Mobius is still on it: said, not started twice (two runs, two Inbox rows).
    const who = a.bot?.name ?? 'Mobius';
    const key = a.item ?? a.title;
    const already = handoffs.runs.find((r) => (r.item ?? r.ask) === key && conversation.list.some((c) => c.id === r.conversation && (c.activity === 'working' || c.activity === 'needs_you')));
    if (already) {
      const on = botOfConversation(already.conversation, botIds);
      const busy = on === MAIN_BOT_ID ? 'Mobius' : (bots.bots.find((b) => b.id === on)?.name ?? 'An agent');
      setToast(`${busy} is already working on ${a.title}${/[.!?…]$/.test(a.title) ? '' : '.'}`);
      return;
    }
    void conversation.assign(a.ask, a.context ?? [], a.app, a.bot ? { bot: a.bot.id } : {}).then((result) => {
      if ('error' in result) { setToast(`${who} could not take it: ${result.error}`); return; }
      handoffs.start(result.id, a.title, undefined, key);
      if (!a.quiet) setToast(`Assigned to ${who}. It will be on the Desk when done.`);
    });
  };
  // An agent that started on its own (mail came from someone it looks out for): its run lands in the Inbox like any
  // other handed off.
  // Item menus offer the person's own agents beside Mobius (assign.ts).
  useEffect(() => setAssignAgents(bots.bots), [bots.bots]);
  useEffect(() => window.mobius.bots.onStarted?.((run) => handoffs.start(run.conversation, run.title)) ?? (() => undefined), [handoffs.start]);
  // The morning brief: once each morning, asked in its own chat in Ask mode, so it only reads; it lands in the Inbox.
  useMorningBrief(preferences.value.morningBrief, preferences.loaded && !WORK_WINDOW, async (text) => {
    const result = await conversation.assign(text, [], 'home', { ask: true, tools: BRIEF_TOOLS });
    if ('error' in result) return false;
    handoffs.start(result.id, BRIEF_TITLE, 'brief');
    return true;
  });
  // Foresight: a few things found and got ready before the person asks, shown on the Desk (docs/design/foresight.md).
  useForesight(preferences.value, preferences.loaded && !WORK_WINDOW);
  // A phone the person connected asks what waits, or to do one of these things (docs/design/phone.md).
  usePhone(!WORK_WINDOW && preferences.loaded, {
    conversations: conversation.list, foresight: preferences.value.foresight === 'on',
    onMoved: (to) => { if (to === 'mail') void mail.refresh(); else if (to === 'doc') { void docs.refresh(); void calendar.refresh(); } else if (to === 'calendar') void calendar.refresh(); else if (to === 'tasks') void tasks.refresh(); else if (to === 'notes') void notes.refresh(); },
  });
  useEffect(() => {
    const onAssign = (event: Event) => { const a = (event as CustomEvent<Assignment>).detail; if (a && typeof a.ask === 'string' && a.ask.trim()) assignNow.current(a); };
    window.addEventListener(ASSIGN_EVENT, onAssign);
    return () => window.removeEventListener(ASSIGN_EVENT, onAssign);
  }, []);
  // A task starts its branch (Tasks' Start a branch in Code): Code opens, and its Changes offers the name.
  useEffect(() => {
    const onBranch = () => openApp('code');
    window.addEventListener(START_BRANCH_EVENT, onBranch);
    return () => window.removeEventListener(START_BRANCH_EVENT, onBranch);
  }, [openApp]);
  // Starting to type in the app Mobius is working in pauses it; the pill (or the panel) resumes it.
  const stageNode = useCallback(() => document.querySelector<HTMLElement>('.stage'), []);
  usePauseOnTyping(stageNode, activity, appOfTurn(conversation.state), app, conversation.takeOver, setToast);
  // What the person typed while they had control is written before Mobius goes on, so it counts as theirs.
  const handBack = useCallback(async (note?: string) => { await saveTyped(); return conversation.handBack(note); }, [conversation.handBack]); // eslint-disable-line react-hooks/exhaustive-deps
  const [incoming, setIncoming] = useState<{ token: number; item?: ContextItem; text?: string; /** To be tried another way, so nothing real changes (Try it both ways). */ way?: boolean } | null>(null);
  /** A start from an app's New row: its words go in the message box, for the person to finish and send. */
  const startWithMobius = (prompt: string, more: { way?: boolean } = {}) => { if (!shows('agent')) setChatOpen(true); setIncoming({ token: Date.now(), text: prompt, ...more }); };
  // Mail (marked): a Triage action sends its turn in Mail's Triage mode, whatever the composer's mode.
  // Triage from Mail's panel action: the composer switches to Triage too, so the next turns stay in it until changed.
  // Code's Glance: Find the cause sends the failing test, with the open file and its output, to Mobius.
  const debugTest = () => { if (!shows('agent')) setChatOpen(true); void conversation.send(withSteps('Find the cause of the failing test', DEBUG_TEST), surface.code ? [sheetItem(surface.code)] : []); };
  // Design: a question about the open design with pictures for Mobius to look at (a screenshot to rebuild as layers).
  const askAboutDesign = (label: string, prompt: string, images: string[]) => { if (!shows('agent')) setChatOpen(true); void conversation.send(withSteps(label, prompt), surface.note ? [noteContext(surface.note)] : [], images.length ? { images } : undefined); };
  const triageMail = (prompt: string) => { if (!shows('agent')) setChatOpen(true); setChatMode('triage'); void conversation.send(prompt, [], { mode: 'triage' }); };
  /** Mobius's starts for the open app: the suggestions that need nothing attached. */
  const startsFor = (id: AppId) => suggestionsFor({ ...surface, settings: false, app: id }).filter((s) => !s.attach).slice(0, 2);
  const pagePinned = active !== undefined && favourites.some((f) => f.kind === 'page' && f.id === active.url);
  const togglePin = (fav: Favourite) => {
    const has = favourites.some((f) => f.kind === fav.kind && f.id === fav.id);
    if (!has && favourites.length >= MAX_FAVOURITES) { setToast(`You can pin ${MAX_FAVOURITES} items. Unpin one first.`); return; }
    void appearance.set({ favourites: has ? favourites.filter((f) => !(f.kind === fav.kind && f.id === fav.id)) : [...favourites, { ...fav, title: fav.title.slice(0, 120) || fav.id.slice(0, 120) }] });
  };
  const openFavourite = (fav: Favourite) => {
    closeSettings();
    if (fav.kind === 'note') { openApp('notes'); void notes.open(fav.id, fav.title); }
    else if (fav.kind === 'list') { openApp('tasks'); tasks.setView({ kind: 'list', name: fav.id }); }
    else {
      // A page already open in a tab is shown there; otherwise it opens in a new one.
      showPage(fav.id);
    }
  };
  const currentFavourite = inBrowser && active ? `page:${active.url}` : inNotes && notes.page ? `note:${notes.page.path}` : inTasks && tasks.view.kind === 'list' ? `list:${tasks.view.name}` : null;

  // Everything the menus can do is already here; they gather it in one place.
  const edit = (command: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll') => {
    if (command === 'paste') {
      void navigator.clipboard?.readText().then((text) => document.execCommand('insertText', false, text)).catch(() => document.execCommand('paste'));
      return;
    }
    // Apps that keep a history of their own: what the menu's Undo means there, outside a text field.
    // A field whose words are in that history says so (data-own-undo), as a slide's do.
    // Tasks: Undo puts back the task just deleted or ticked off.
    const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement || (document.activeElement as HTMLElement | null)?.isContentEditable;
    if ((command === 'undo' || command === 'redo') && (inWhiteboard || inPublish || inMotion || inCad || inThreeD || inRooms || inCircuits || inPlay || inNotebook || inMoney || inHealth || inLab || inMaps || inForms || inCards || inType || inDesign || inSlides || inSheets || inMusic || inVideo || inPaint || inPhoto || ((inTasks || inFiles) && command === 'undo')) && (!typing || document.activeElement?.closest('[data-own-undo]'))) { sendCommand(command); return; }
    document.execCommand(command);
  };
  // Setup (docs/getting-started/first-run.md): by itself for someone new, or from the Mobius menu and the launcher. `away` while an
  // account is being connected in Settings.
  const [setup, setSetup] = useState<'closed' | 'open' | 'away'>('closed');
  const setupAsked = useRef(false);
  const newPerson = setupOpens({ loaded: preferences.loaded, setupDone: preferences.value.setupDone === true }, settings);
  useEffect(() => { if (newPerson && !setupAsked.current) { setupAsked.current = true; setSetup('open'); } }, [newPerson]);
  const finishSetup = () => {
    setSetup('closed');
    closeSettings();
    if (preferences.value.setupDone) return;
    void preferences.set({ setupDone: true });
    // A new person starts at Home, not on the Browser's empty page. Setup run again leaves them where they were.
    openApp('agent');
  };
  // Learn (shell/learn-view): opening it unpins Mobius from beside; closing puts focus back where it was.
  const openLearn = () => {
    learnFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (chatOpen) setChatOpen(false);
    setLearnOpen(true);
  };
  const closeLearn = () => { setLearnOpen(false); if (learnFrom.current?.isConnected) learnFrom.current.focus(); };
  // A setting found in the launcher: Settings opens at it, its row marked, on an app's own page when it is on one.
  const [settingHit, setSettingHit] = useState<(SearchHit & { n: number }) | null>(null);
  useEffect(() => { if (settingsSection !== undefined || !settingsOpen) setSettingHit(null); }, [settingsSection, settingsOpen]);
  // Kept the same across renders: the launcher's list is worked out again whenever this changes, and an app switch renders
  // the shell many times while the launcher is still closing.
  const openSettingHit = useCallback((hit: SearchHit) => { setSettingsSection(undefined); setSettingHit((was) => ({ ...hit, n: (was?.n ?? 0) + 1 })); setSettingsOpen(true); }, []);
  const openSettingsAt = (section: 'usage' | 'connections' | 'keyboard' | 'about' | 'schedules' | 'foresight' | 'profiles' | 'voice' | 'safety' | 'mail' | 'calendar' | 'messages' | 'browser' | 'providers' | 'local' | 'context-size') => {
    if (section === 'context-size') return openSettingHit({ section: 'local', subpage: 'local', row: 'context-size', label: 'Context size', description: '', where: 'Models › Models on this computer' });
    setSettingHit(null); setSettingsSection(section); setSettingsOpen(true);
  };
  // What Mobius remembers about the person: the facts to keep, change or forget.
  const openRemembered = () => openSettingHit({ section: 'memory', subpage: 'memory', row: 'remembered', label: 'What Mobius remembers', description: '', where: 'What Mobius remembers' });
  // Where who listens is chosen: a page of its own under Voice.
  const openListening = () => openSettingHit({ section: 'voice', subpage: 'listening', row: 'listen-with', label: 'Listen with', description: '', where: 'Voice › Listening' });
  // Ctrl+Shift+O, or the bookmarks bar's Edit: the bookmarks manager, in Settings › Browser › Bookmarks.
  useEffect(() => {
    const open = () => openSettingHit({ section: 'browser', subpage: 'bookmarks', row: 'saved-pages', label: 'Bookmarks', description: '', where: 'Browser › Bookmarks' });
    window.addEventListener(OPEN_BOOKMARKS_MANAGER, open);
    return () => window.removeEventListener(OPEN_BOOKMARKS_MANAGER, open);
  }, [openSettingHit]);
  // An app's Listen button, when speaking isn't set up: Settings, Voice, at Speaking.
  useEffect(() => {
    const open = () => { setSettingsSection('voice'); setSettingsOpen(true); };
    window.addEventListener(OPEN_SPEAKING_SETTINGS, open);
    return () => window.removeEventListener(OPEN_SPEAKING_SETTINGS, open);
  }, [setSettingsOpen]);
  // Views (Database's dashboards): what their tiles read, and where a tile leads. Home shows the pinned one.
  const viewApps = { tasks: tasks.all, events: calendar.events, calendars: calendar.calendars, mail: { messages: mail.messages, unread: mail.counts.all, accounts: mail.accounts.length }, notes: notes.notebooks, conversations: conversation.list };
  const openViewTarget = (t: TileTarget) => {
    if (t.kind === 'app') openApp(t.app);
    else if (t.kind === 'thing') openTarget(t.target);
    else if (t.kind === 'note') openTarget({ app: 'notes', path: t.path, title: t.title });
    else if (t.kind === 'conversation') openTarget({ app: 'agent', conversation: t.id });
    else if (t.kind === 'table') { openApp('database'); void databases.choose(t.database, t.table); }
    else openSettingsAt('schedules');
  };
  // A terminal block, beside the message box for a question about it.
  // Fix with Mobius on a command that failed in the Terminal: what it printed goes as the message's attachment.
  const fixTerminal = (e: TerminalEntry) => {
    if (!e.result || conversation.state.busy) return;
    const { prompt, item } = terminalFixPrompt(e.command, e.cwd, e.result.code, plainText(e.result.output));
    if (!shows('agent')) setChatOpen(true);
    void conversation.send(prompt, [item]);
  };
  const askAboutTerminal = (title: string, text: string) => { if (!shows('agent')) setChatOpen(true); setIncoming({ token: Date.now(), item: { kind: 'file', title, source: `terminal/${terminal.cwd || '~'}`, text } }); };
  // Going to another app, tab or Settings stops a page being read aloud (Mobius's replies read on).
  useEffect(() => { stopReading(); }, [app, active?.id, settingsOpen]);
  return {
    settingsChanged, setSettingsChanged, askHere, setAskHere, askHereNow, closeAskHere, savingAbility, handBack,
    incoming, setIncoming, startWithMobius, debugTest, askAboutDesign, triageMail, startsFor, pagePinned, togglePin,
    openFavourite, currentFavourite, edit, setup, setSetup, finishSetup, openLearn, closeLearn, settingHit,
    setSettingHit, openSettingHit, openSettingsAt, openRemembered, openListening, viewApps, openViewTarget,
    fixTerminal, askAboutTerminal,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithAsking = WithSidePanels & ReturnType<typeof useAsking>;
