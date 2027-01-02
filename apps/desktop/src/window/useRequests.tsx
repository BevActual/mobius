// The main window, part 15: what the apps ask Mobius for, meetings to record, and reminders.
import { openToldNotice } from '../common/watch/open-told';
import { useToldToast } from '../common/watch/watches';
import { useMemo, useState, useRef, useEffect } from 'react';
import { conversationIdFor, isNotesFailure, MAIN_BOT_ID, withSteps, type ContextItem, MAX_CONTEXT_ITEM_CHARS, type MailContent, type CalendarEvent } from '@mobius/shared';
import { meetingNote, MEETINGS_NOTEBOOK } from '../apps/notes/note-insert';
import { appName } from '../apps';
import { hereOf, withSelection, suggestionsFor, isStarter, noteContext } from '../mobius/surface';
import { useFreshCallback } from '../common/basics/useFreshCallback';
import type { WritingTool } from '../apps/docs/Docs';
import type { SlidesTool } from '../apps/slides/Slides';
import { hiddenCalendars as calendarHidden } from '../common/time/calendar-view';
import type { AskOffer } from '../mobius/AskBox';
import { eventTarget } from '../common/work/projects-view';
import type { HubTarget } from '../common/work/search-hub';
import { calendarDay, meetingStarting, meetingKey, OFFER_SHOWN_MS } from '../common/time/meeting-start';
import { alertDue, alertSaid } from '../apps/calendar/calendar-alerts';
import { BIRTHDAYS, birthdayEvents, birthdayAlert } from '../apps/calendar/birthday-events';
import { type TaskReminder, reminderDue, reminderSaid } from '../apps/tasks/task-reminders';
import { findTools, oneBarNow } from '../ui';
import type { SelectionAction } from '../apps/notes/NoteEditor';
import { liveTitle } from '../common/library/notes-state';
import { useIn } from '../common/between/handing';
import type { AddedTo } from '../common/between/UseIn';
import type { ClipPage, WebSelectionAction } from '../common/between/SelectionMenu';
import { taskSaid } from '../common/time/days-said';
import { makeTasks, offerUndo } from '../common/time/make-tasks';
import { clipParcel, clipToNotes } from '../apps/browser/reader/clip';
import { tasksSaid } from '../common/time/said-tasks';
import { useNoteTicks } from './useNoteTicks';
import { WORK_WINDOW } from './parts';

import type { WithMenus } from './useMenus';

/** How long the bar says where words went: long enough to read on and come back to it. */
const ADDED_SHOWN_MS = 12_000;

export function useRequests(w: WithMenus) {
  const {
    notes, appearance, setSelectionMenu, setNotice, tasks, settings, coreStatus, conversation, shows, setChatOpen,
    setIncoming, projects, openApp, app, surface, docs, slides, startWithMobius, wiki,
    research, setToast, openTarget, closeSettings, spaceNow,
  } = w;
  // Words of a web page put in a document without leaving the page: the bar says where for a while, with a way there.
  const [addedTo, setAddedTo] = useState<AddedTo | null>(null);
  useEffect(() => { if (!addedTo) return undefined; const t = window.setTimeout(() => setAddedTo(null), ADDED_SHOWN_MS); return () => window.clearTimeout(t); }, [addedTo]);
  const addedWords = (to: AddedTo) => {
    setAddedTo(to);
    // One made here is the open space's, as one that opens is.
    if (to.fresh && spaceNow) void projects.addItem(spaceNow.id, to.target.app, JSON.stringify(to.target), to.name);
  };
  const addedSaid = addedTo && { name: addedTo.name, onOpen: () => { setAddedTo(null); closeSettings(); openTarget(addedTo.target); } };
  /** On-canvas actions for the web: what to do with the text selected on the page. */
  // Where Save to Notes puts web text: the chosen page while it exists, otherwise Clippings.
  const clipPages = useMemo<ClipPage[]>(() => notes.notebooks.flatMap((nb) => nb.pages.map((pg) => ({ path: pg.path, title: pg.title, notebook: nb.name }))), [notes.notebooks]);
  const clipTarget = clipPages.find((pg) => pg.path === appearance.value.clippingsPage);
  const clipText = async (target: string) => {
    setSelectionMenu(false);
    const result = await window.mobius.context.selection().catch(() => ({ ok: false as const, error: 'The selection could not be read.' }));
    if (!result.ok) { setNotice(result.error); return; }
    const saved = await clipToNotes(result.item, target);
    const name = clipPages.find((pg) => pg.path === (saved.ok ? saved.path : ''))?.title ?? 'Clippings';
    setNotice(saved.ok ? `Saved to ${name} in Notes` : saved.error);
  };
  const clipToPage = (path: string) => {
    void appearance.set({ clippingsPage: path });
    void clipText(path);
  };
  const webSelection = async (action: WebSelectionAction) => {
    if (action === 'clip') { await clipText(clipTarget?.path ?? ''); return; }
    setSelectionMenu(false);
    const result = await window.mobius.context.selection().catch(() => ({ ok: false as const, error: 'The selection could not be read.' }));
    if (!result.ok) { setNotice(result.error); return; }
    const { item } = result;
    if (action === 'use') { useIn([clipParcel(item)], { stay: true }); return; }
    if (action === 'task') {
      const list = tasks.lists[0]?.name;
      if (!list) { setNotice('Make a task list first, in Tasks.'); return; }
      const page = /^https?:\/\//i.test(item.source ?? '') ? item.source : null;
      offerUndo(await makeTasks(taskSaid(item.text, new Date()), { list, ...(page ? { from: { kind: 'page' as const, id: page, title: item.title } } : {}) }));
      return;
    }
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    if (action === 'ask') { setIncoming({ token: Date.now(), item }); return; }
    const prompt = action === 'summarise' ? 'Summarize the attached text from this page in a few lines.' : 'Explain the attached text from this page in plain words.';
    if (!ready) { setIncoming({ token: Date.now(), item, text: prompt }); return; }
    void conversation.send(prompt, [item]);
  };
  /** Docs' writing tools: a request to the agent about the selection (or the whole document), changes made in place. */
  /** A new thread kept in a space, and open. */
  const threadIn = (space: string) => { const id = conversationIdFor(MAIN_BOT_ID, crypto.randomUUID()); void projects.addThread(space, id).then((ok) => { if (ok) { conversation.select(id); openApp('agent'); } }); };
  // The open app's own tools, by name (the one-row bar shows only a few of them).
  const findTool = useFreshCallback((query: string) => (query.trim().length >= 2 ? findTools(oneBarNow().tools, query).slice(0, 5).map(({ group, entry }) => ({ id: `tool-${group}-${entry.label}`, app, label: entry.label.replace(/…$/, ''), detail: entry.keys ? `${group} · ${entry.keys}` : group, run: entry.run })) : []), [app]);
  /** A question from the Ask box, with the open document and the words chosen in it; the answer and its steps show in the box. */
  const askFromBox = (question: string, words: string | null) => {
    const here = hereOf(surface);
    void conversation.send(question, here ? [words ? withSelection(here.item, words) : here.item] : []);
  };
  const askOffers = (words: string | null): AskOffer[] => {
    // Every other app offers what Mobius's panel offers for what is open, asked and answered in the box.
    if (app !== 'docs') return suggestionsFor(surface).filter((s) => !isStarter(s) && !s.box).slice(0, 4).map((s) => ({ label: s.label, run: () => {
      const here = hereOf(surface);
      void conversation.send(withSteps(s.label, s.prompt), s.attach && here ? [here.item] : []);
    } }));
    const tool = (label: string, id: WritingTool): AskOffer => ({ label, run: (w) => onWritingTool(id, w) });
    return words
      ? [tool('Make it shorter', 'shorter'), tool('Make it friendlier', 'friendlier'), tool('Check the spelling', 'proofread'), { label: 'Turn it into tasks', run: (w) => askFromBox(withSteps('Turn it into tasks', 'Turn the selected words into tasks: one task for each thing to do, in my task list. Do not change the document.'), w) }]
      : [tool('Check the spelling', 'proofread'), tool('Make it shorter', 'shorter'), tool('Sum it up', 'summarise'), { label: 'What is missing?', run: () => askFromBox(withSteps('What is missing?', 'What is missing from this document, or unclear in it? A few short points. Do not change it.'), null) }];
  };
  const onWritingTool = (tool: WritingTool, selection: string | null) => {
    const page = docs.page;
    if (!page) return;
    const title = liveTitle(docs.text, page.title || appName('docs')).slice(0, 120) || 'Document';
    const where = `docs/${page.path}`;
    const item: ContextItem = { kind: 'file', title: selection && tool !== 'comment' ? `${title} (selection)` : title, source: where, text: (tool === 'comment' ? docs.text : selection ?? docs.text).slice(0, MAX_CONTEXT_ITEM_CHARS) };
    const what = selection ? `the attached passage from my document "${title}"` : `my document "${title}"`;
    const inPlace = `Make the changes in the document itself (${where}) with files.edit, change nothing else, and keep it Markdown.`;
    const prompt = {
      proofread: `Proofread ${what}: fix spelling, grammar and punctuation only. ${inPlace}`,
      friendlier: `Rewrite ${what} so it reads friendlier and warmer, keeping its meaning and my voice. ${inPlace}`,
      shorter: `Make ${what} about half as long, with the same meaning, by cutting what it can do without: keep my own words and phrases where they stay, and do not reword what you keep. ${inPlace}`,
      summarise: `Summarize ${what} in a few short lines. Do not change the document.`,
      comment: `Answer this comment on "${title}" with comments.reply (page ${where}; its id is in brackets, or find it with comments.list):\n${selection ?? ''}\nIf it asks for a change, make it with files.edit and say in the reply what you changed.`,
    }[tool];
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    // On the one-row bar the steps show in the Ask box and the change in the page: the panel opens only when it has to.
    if (!shows('agent') && !ready) setChatOpen(true);
    if (!ready) { setIncoming({ token: Date.now(), item, text: prompt }); return; }
    // In the Ask box the short name of what was asked is its title; the steps go with it.
    const label = { proofread: 'Check the spelling', friendlier: 'Make it friendlier', shorter: 'Make it shorter', summarise: 'Sum it up', comment: 'Answer a comment' }[tool];
    void conversation.send(withSteps(label, prompt), [item]);
  };
  /** Slides' Ask Mobius menu: a request about the deck; the slides it changes come back dashed to keep or discard. */
  const onSlidesTool = (tool: SlidesTool, slide: number) => {
    const page = slides.page;
    if (!page) return;
    const where = `slides/${page.path}`;
    const item: ContextItem = { kind: 'file', title: page.title || 'Deck', source: where, text: slides.text.slice(0, MAX_CONTEXT_ITEM_CHARS) };
    const inPlace = `Make the changes in the deck itself (${where}) with files.edit, keeping its format: slides split by a line ---, ### kicker, ## title, - bullets, Notes: then presenter notes.`;
    if (tool === 'from-doc') {
      if (!shows('agent')) setChatOpen(true);
      startWithMobius(`Add slides to the deck "${page.title}" (${where}) made from my document `);
      return;
    }
    const prompt = {
      notes: `Write short presenter notes for each slide of the deck "${page.title}" that has none, in my voice. Change only the notes. ${inPlace}`,
      tighten: `Make the titles and bullets of the deck "${page.title}" shorter and clearer, keeping what they say. ${inPlace}`,
      rehearse: `Rehearse the deck "${page.title}" with me: I will say what I would say on slide ${slide + 1}; tell me what to keep, cut or add, one slide at a time. Do not change the deck.`,
      'from-doc': '',
    }[tool];
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    if (!ready) { setIncoming({ token: Date.now(), item, text: prompt }); return; }
    void conversation.send(prompt, [item]);
  };
  /** Mail's "Draft a reply with Mobius": the agent reads the message and suggests a reply, which waits for the person. */
  const onDraftReply = (m: MailContent) => {
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    const prompt = `Read the email "${m.subject}" (mail.read with id ${m.id}) and suggest a short reply with mail.draft (replyTo: ${m.id}), in my voice. Look at my calendar first if it is about a time. Do not send anything.`;
    if (!ready) { startWithMobius(prompt); return; }
    void conversation.send(prompt, []);
  };
  /** Research: a question or a follow-up for the agent, with the open report attached for a follow-up. */
  // Knowledge's requests to Mobius: Check against sources (the open page attached) and Suggest pages (nothing attached).
  const askWiki = (prompt: string, attach: boolean) => {
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    if (!ready || (attach && !wiki.page)) { startWithMobius(prompt); return; }
    void conversation.send(prompt, attach && wiki.page ? [noteContext({ path: wiki.page.path, title: liveTitle(wiki.text, wiki.page.title), text: wiki.text, folder: 'wiki' })] : []);
  };
  const onResearch = (prompt: string, attach: boolean) => {
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    if (!ready) { startWithMobius(prompt); return; }
    const page = research.page;
    void conversation.send(prompt, attach && page ? [noteContext({ path: page.path, title: liveTitle(research.text, page.title), text: research.text, folder: 'research' })] : []);
  };
  /** On-canvas actions: what to do with text selected in a note. */
  // Calendar's Record meeting: the event's page in the Meetings notebook (made the first time), opened, and listening.
  const [meetingToken, setMeetingToken] = useState(0);
  const recordMeeting = async (event: CalendarEvent) => {
    const page = meetingNote(event);
    openApp('notes');
    const book = notes.notebooks.find((n) => n.name === MEETINGS_NOTEBOOK)?.name ?? (await notes.createNotebook(MEETINGS_NOTEBOOK));
    if (!book) return;
    const there = notes.notebooks.find((n) => n.name === book)?.pages.find((p) => p.title === page.title);
    const opened = there ? (await notes.open(there.path, there.title), there.path) : await notes.createPage(book, page.title, page.content);
    if (opened) setMeetingToken(Date.now());
  };
  // The nudge when a meeting on the calendar starts: "{Meeting} is starting" in the pill at the foot of the app, with
  // Record, gone by itself after a minute. It never takes focus. Each time of a meeting is offered once.
  const [starting, setStarting] = useState<CalendarEvent | null>(null);
  const offered = useRef(new Set<string>());
  // An event's alert, when it comes: "{Event} in 10 minutes" in the same pill, with Open (docs/design/calendar.md).
  const [alerting, setAlerting] = useState<{ event: CalendarEvent; said: string } | null>(null);
  const alerted = useRef(new Set<string>());
  useEffect(() => {
    const api = window.mobius.calendar;
    // Said once: by the main window.
    if (!api || WORK_WINDOW) return;
    let gone = false;
    const look = async () => {
      const now = new Date();
      // Today and tomorrow: an alert a day before, or an all-day event's the day before, is for tomorrow's events.
      const got = await api.events(calendarDay(now), calendarDay(new Date(now.getTime() + 86_400_000))).catch(() => null);
      if (gone || !Array.isArray(got)) return;
      // Birthdays from Contacts (birthday-events.ts) remind too, unless Birthdays is hidden or its reminder is off.
      const people = calendarHidden().has(BIRTHDAYS) ? null : await window.mobius.contacts?.list().catch(() => null);
      if (Array.isArray(people)) got.push(...birthdayEvents(people, calendarDay(now), calendarDay(new Date(now.getTime() + 86_400_000)), birthdayAlert()));
      const next = meetingStarting(got.filter((e) => e.start.slice(0, 10) === calendarDay(now)), now, offered.current);
      if (next) { offered.current.add(meetingKey(next)); setStarting(next); }
      const due = alertDue(got, now, alerted.current);
      if (due) {
        alerted.current.add(meetingKey(due));
        const said = alertSaid(due, now);
        setAlerting({ event: due, said });
        // In the background, the system says it too (the pill is for when the window is in front).
        void window.mobius.notices?.remind(said, due.location?.trim() || 'Calendar', 'calendar', eventTarget(due)).catch(() => undefined);
      }
    };
    void look();
    const timer = window.setInterval(() => void look(), 30_000);
    return () => { gone = true; window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (!starting) return;
    const timer = window.setTimeout(() => setStarting(null), OFFER_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [starting]);
  // A task's reminder at its time (task-reminders.ts): the same pill, with Open, and the system's notice in the background.
  const [reminding, setReminding] = useState<TaskReminder | null>(null);
  const reminded = useRef(new Set<string>());
  const allTasks = useRef(tasks.all);
  allTasks.current = tasks.all;
  // A way of the space being tried has days of its own (docs/design/both-ways.md): it is the real ones that remind.
  const wayShown = useRef(false);
  useEffect(() => window.mobius.ways?.onChanged((change) => { wayShown.current = change.showing !== null; }), []);
  // Looked at every 30 seconds, and again whenever the tasks change (one set for now reminds at once).
  useEffect(() => {
    if (WORK_WINDOW) return undefined;
    let gone = false;
    const real = async () => {
      const read = window.mobius.tasks?.real;
      const lists = await Promise.all(Object.keys(allTasks.current).map(async (list) => [list, await read?.(list).catch(() => null)] as const));
      return Object.fromEntries(lists.flatMap(([list, got]) => (got && !isNotesFailure(got) ? [[list, got.tasks] as const] : [])));
    };
    const look = async () => {
      const lists = wayShown.current ? await real() : allTasks.current;
      if (gone) return;
      const due = reminderDue(lists, new Date(), reminded.current);
      if (!due) return;
      reminded.current.add(due.key);
      setReminding(due);
      const said = reminderSaid(due);
      void window.mobius.notices?.remind(said.title, said.body, 'tasks', { app: 'tasks', list: due.list, task: due.task.text } satisfies HubTarget).catch(() => undefined);
    };
    void look();
    const timer = window.setInterval(() => void look(), 30_000);
    return () => { gone = true; window.clearInterval(timer); };
  }, [tasks.all]);
  useEffect(() => {
    if (!reminding) return;
    const timer = window.setTimeout(() => setReminding(null), OFFER_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [reminding]);
  useEffect(() => {
    if (!alerting) return;
    const timer = window.setTimeout(() => setAlerting(null), OFFER_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [alerting]);
  // What Mobius was asked to watch for happened while the window is in front: said here, and kept under Needs you.
  useToldToast(setToast, !WORK_WINDOW);
  const toldWays = useRef(w);
  toldWays.current = w;
  useEffect(() => (WORK_WINDOW ? undefined : window.mobius.notices?.onOpen((open) => {
    if ('told' in open) void openToldNotice(String(open.told), toldWays.current, () => toldWays.current.openTarget({ app: 'open', id: 'agent' }));
  })), []);
  useNoteTicks(notes, tasks, !WORK_WINDOW);
  const onNoteSelection = (action: SelectionAction, text: string) => {
    const page = notes.page;
    if (!page) return;
    const title = liveTitle(notes.text, page.title || appName('notes')).slice(0, 120) || 'Note';
    const item: ContextItem = { kind: 'note', title, source: page.path, text: text.slice(0, MAX_CONTEXT_ITEM_CHARS) };
    if (action === 'task') {
      const said = tasksSaid(text, new Date());
      if (said.length === 0) { setToast('Nothing left to do in those lines.'); return; }
      // Each keeps which note it came from: it opens it, and the two are ticked together (useNoteTicks.ts).
      void makeTasks(said, { from: { kind: 'note', id: page.path, title } }).then(offerUndo);
      return;
    }
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    if (action === 'ask') { setIncoming({ token: Date.now(), item }); return; }
    const prompt = action === 'rewrite'
      ? `Rewrite the attached passage from my note "${title}" so it reads more clearly, keeping its meaning. Make the change in the note itself (${page.path}) and change nothing else.`
      : `Summarize the attached passage from my note "${title}" in a few lines.`;
    if (!ready) { setIncoming({ token: Date.now(), item, text: prompt }); return; }
    void conversation.send(prompt, [item]);
  };
  return {
    clipPages, clipTarget, clipToPage, webSelection, addedSaid, addedWords, threadIn, findTool, askFromBox, askOffers,
    onWritingTool, onSlidesTool, onDraftReply, askWiki, onResearch, meetingToken, recordMeeting, starting, setStarting,
    alerting, setAlerting, reminding, setReminding, onNoteSelection,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithRequests = WithMenus & ReturnType<typeof useRequests>;
