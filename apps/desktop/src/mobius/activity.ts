import type { AppId } from '../apps';
import type { ConversationState, Item } from './conversation';
import { programName } from '../common/work/actions';
import { withoutMarks } from '../common/pages/markdown';
import { listeningSlow } from '../common/basics/hearing-here';

/** What the agent is doing right now, in a few words, for the composer while it works and for the app rail. */
export interface Activity {
  label: string;
  /** The app the work is happening in, so its rail button can show it. */
  app: AppId | null;
  /** Plan progress, when the agent made a plan. */
  step?: { done: number; total: number };
  /** The person has to do something (allow a tool or answer a question). */
  needsYou: boolean;
  /** A word for the bar in place of Working or Needs you: "Filling in", "Your turn". */
  word?: string;
  /** The person paused Mobius (took over): it waits, at this step of its plan, until they resume. */
  paused?: { step: number; of?: number };
}

const pathOf = (args: unknown): string => {
  const p = typeof args === 'object' && args !== null ? (args as { path?: unknown }).path : undefined;
  return typeof p === 'string' ? p.replace(/\\/g, '/') : '';
};

/** The app a tool works in. Files under `notes/` and `tasks/` belong to those apps. */
export function appOfTool(name: string, args?: unknown): AppId | null {
  if (name.startsWith('browser.')) return 'browser';
  if (name.startsWith('tasks.')) return 'tasks';
  if (name.startsWith('calendar.')) return 'calendar';
  if (name.startsWith('sheets.')) return 'sheets';
  if (name.startsWith('mail.')) return 'mail';
  if (name.startsWith('pdf.')) return 'pdf';
  if (name.startsWith('files.')) {
    const path = pathOf(args);
    if (path.startsWith('notes/')) return 'notes';
    if (path.startsWith('docs/')) return 'docs';
    if (path.startsWith('slides/')) return 'slides';
    if (path.startsWith('sheets/')) return 'sheets';
    if (path.startsWith('tasks/')) return 'tasks';
    if (path.startsWith('calendar/')) return 'calendar';
  }
  return null;
}

const LABELS: Record<string, string> = {
  'browser.tabs': 'Looking at your tabs',
  'browser.open': 'Opening a page',
  'browser.read': 'Reading the page',
  'browser.look': 'Looking at the page',
  'browser.act': 'Filling in the page',
  'browser.commit': 'Sending it on the page',
  'files.list': 'Looking through files',
  'files.read': 'Reading a file',
  'files.search': 'Searching files',
  'search.everything': 'Searching everything you wrote',
  'files.write': 'Writing a file',
  'files.edit': 'Changing a file',
  'files.move': 'Moving files',
  'files.rename': 'Renaming files',
  'tasks.list': 'Reading your tasks',
  'show.list': 'Showing a list beside you',
  'show.day': 'Showing a day beside you',
  'show.thread': 'Showing a thread beside you',
  'show.note': 'Showing a note beside you',
  'show.doc': 'Showing a document beside you',
  'show.point': 'Pointing something out',
  'show.card': 'Making a card for you',
  'maps.find': 'Looking a place up',
  'health.foods': 'Looking foods up',
  'health.log': 'Writing down a meal',
  'health.days': 'Reading your days in Health',
  'tasks.add': 'Adding a task',
  'tasks.update': 'Updating a task',
  'projects.list': 'Reading your projects',
  'ways.start': 'Trying it another way',
  'ways.compare': 'Comparing the two ways',
  'projects.update': 'Updating a project',
  'cad.check': 'Checking a part',
  'cad.export': 'Exporting a part',
  'play.start': 'Starting a game',
  'play.check': 'Checking a game',
  'play.try': 'Playing a game to see that it can be won',
  'circuit.check': 'Checking a circuit',
  'circuit.run': 'Trying a circuit out',
  'circuit.board': 'Laying out a board',
  'circuit.case': 'Making a case',
  'scene.look': 'Looking at a scene',
  'scene.check': 'Checking a scene',
  'publish.check': 'Checking a publication',
  'motion.check': 'Checking an animation',
  'pdf.fill': 'Filling in a form',
  'papers.find': 'Looking for a paper',
  'papers.add': 'Adding a paper',
  'audio.analyze': 'Listening to a recording',
  'audio.picture': 'Looking at a recording',
  'audio.listen': 'Having a recording listened to',
  'audio.compare': 'Having two recordings compared',
  'calendar.list': 'Reading your calendar',
  'calendar.add': 'Adding an event',
  'calendar.update': 'Changing an event',
  'calendar.suggest': 'Suggesting an event',
  'calendar.free': 'Looking for a free time',
  'design.edit': 'Changing a design',
  'look.check': 'Looking over what it made',
  'web.compare': 'Comparing sources',
  'web.table': 'Comparing on the web',
  'files.read_document': 'Reading a document',
  'facts.check': 'Checking dates and numbers',
  'facts.calc': 'Working the numbers out',
  'look.picture': 'Looking at a picture',
  'search.similar': 'Finding similar things',
  'photos.edit': 'Changing the look of photos',
  'canvas.read': 'Looking at a picture',
  'canvas.add_layers': 'Adding layers to a picture',
  'sheets.list': 'Looking at your workbooks',
  'sheets.read': 'Reading a sheet',
  'sheets.write': 'Changing a sheet',
  'sheets.analyze': 'Working out numbers',
  'sheets.chart': 'Drawing a chart',
  'db.analyze': 'Working out numbers',
  'db.chart': 'Drawing a chart',
  'mail.search': 'Looking through your mail',
  'mail.read': 'Reading an email',
  'messages.list': 'Looking through your chats',
  'messages.read': 'Reading a chat',
  'mail.sort': 'Sorting your unread mail',
  'mail.draft_replies': 'Drafting replies',
  'mail.draft': 'Drafting an email',
  'mail.send': 'Sending an email',
  'todo.write': 'Making a plan',
  'notes.search': 'Looking through notes',
  'tasks.plan_day': 'Working out your day',
  'tasks.schedule_day': 'Giving your tasks their times',
  'contacts.search': 'Looking through your contacts',
  'contacts.save': 'Changing a contact',
  'comments.list': 'Reading the comments',
  'comments.reply': 'Replying to a comment',
  'comments.resolve': 'Resolving a comment',
  'memory.remember': 'Remembering that',
  'memory.forget': 'Forgetting that',
  'watch.add': 'Seeing if it can watch for that',
  'watch.page': 'Looking at the page',
  'watch.list': 'Looking at what it watches for',
  'schedules.list': 'Looking at what is scheduled',
  'schedules.add': 'Scheduling a request',
  'settings.read': 'Looking at your settings',
  'settings.change': 'Changing a setting',
  'skills.list': 'Looking at your Abilities',
  'skills.read': 'Reading how to do this',
  'web.search': 'Searching the web',
  'web.read': 'Reading a web page',
  'db.list': 'Looking at your databases',
  'db.query': 'Reading a database',
  'db.column': 'Making a column',
  'db.execute': 'Changing a database',
  'images.generate': 'Making a picture',
  'video.make_shot': 'Asking for a shot',
  'video.plan_film': 'Planning the film',
  'music.make_song': 'Making a song',
  'video.clips': 'Looking at the clips',
  'drives.list': 'Looking through a drive',
  'drives.read': 'Reading a file on a drive',
  'drives.fetch': 'Getting a file from a drive',
  'drives.write': 'Writing a file on a drive',
  'drives.move': 'Moving a file on a drive',
  'drives.delete': 'Deleting a file on a drive',
  'studio.bass_and_pad': 'Adding a bass and a pad',
  'code.test': 'Running the tests',
  'code.run': 'Running a command',
  'code.preview': 'Looking at the preview',
  'code.search': 'Searching the project',
  'code.find': 'Searching the project',
  'code.commit': 'Committing the changes',
  'code.push': 'Pushing the project',
  'code.start': 'Starting a command',
  'code.output': 'Reading what a command printed',
  'code.stop': 'Stopping a command',
  'terminal.read': 'Reading the terminal',
};

const COMPUTER_LABELS: Record<string, string> = {
  'computer.read': 'Looking at', 'computer.look': 'Looking at', 'computer.open': 'Opening', 'computer.focus': 'Switching to',
  'computer.click': 'Clicking in', 'computer.click_at': 'Clicking in', 'computer.type': 'Typing in', 'computer.keys': 'Pressing keys in', 'computer.scroll': 'Scrolling in', 'computer.steps': 'Working in', 'computer.point': 'Pointing in', 'computer.commit': 'Pressing a button in',
};

export function toolLabel(name: string, args?: unknown): string {
  if (name === 'computer.windows') return 'Looking at your windows';
  if (name === 'computer.front') return 'Looking at the program you are in';
  if (COMPUTER_LABELS[name]) {
    const app = typeof args === 'object' && args !== null && typeof (args as { app?: unknown }).app === 'string' ? (args as { app: string }).app : '';
    return `${COMPUTER_LABELS[name]} ${programName(app)}`;
  }
  const app = appOfTool(name, args);
  if (app === 'notes' && name.startsWith('files.')) return name === 'files.read' ? 'Reading a note' : name === 'files.list' || name === 'files.search' ? 'Looking through notes' : 'Writing in Notes';
  if ((name === 'audio.listen' || name === 'audio.compare') && listeningSlow()) return 'Listening on the processor, which takes minutes: the graphics card has too little memory free';
  if (name === 'mail.draft' && isReply(args)) return 'Drafting a reply';
  if (LABELS[name]) return LABELS[name]!;
  // Another agent's step (Antigravity's) comes already in words: "Edit notes.md".
  if (/\s/.test(name.trim())) return name.trim();
  const server = /^mcp[._]+([^._]+)/.exec(name)?.[1];
  return server ? `Using ${server}` : 'Working';
}

/**
 * In Talk mode, what Mobius says while a step takes a while, so it doesn't go quiet: the running step's label
 * ("Looking at Excel."), or that it needs the person's OK. Null when the newest thing in the turn isn't a step, or when
 * Mobius said something itself just before it (its own words already cover the step).
 */
export function sayWhileWaiting(items: readonly Item[]): { id: string; line: string } | null {
  const last = items.at(-1);
  if (!last || last.kind !== 'tool' || last.status === 'done') return null;
  // Steps in a row with no words between them count as one stretch of quiet; words just before it cover it.
  let i = items.length - 2;
  while (i >= 0 && items[i]!.kind === 'tool') i--;
  const before = i >= 0 ? items[i]! : null;
  if (before && before.kind === 'assistant' && i === items.length - 2) return null;
  if (last.status === 'waiting') return { id: last.id, line: 'I need your OK for this one.' };
  return { id: last.id, line: `${toolLabel(last.name, last.args)}.` };
}

type Tool = Extract<Item, { kind: 'tool' }>;

/** What Mobius offers when a page is waiting for the person to sign in (the host's note to it names both). */
export const SIGNED_IN = 'I\'m in', STOP_JOB = 'Stop the job';
/** Whether a question is Mobius handing a page over for the person to sign in. */
export const asksToSignIn = (q: { choices: readonly string[] }): boolean => q.choices.some((c) => c.replace(/’/g, '\'').replace(/[.!]$/, '').toLowerCase() === 'i\'m in');

/** Null when the agent is idle. Otherwise the newest thing it is doing, and the plan's progress. */
export function activityOf(state: ConversationState): Activity | null {
  if (!state.busy) return null;
  // This turn's plan: one left from the turn before says nothing about how far this one is.
  const began = state.items.findLastIndex((i) => i.kind === 'user' && !i.steered);
  const plan = state.items.slice(began + 1).findLast((i): i is Extract<Item, { kind: 'plan' }> => i.kind === 'plan');
  const step = plan && plan.items.length > 0 ? { done: plan.items.filter((t) => t.status === 'done').length, total: plan.items.length } : undefined;
  const withStep = (a: Omit<Activity, 'step'>): Activity => (step ? { ...a, step } : a);
  if (state.control) return withStep({ label: 'Paused', app: null, needsYou: false, paused: state.control });
  const waiting = state.items.find((i): i is Tool => i.kind === 'tool' && i.status === 'waiting');
  // Auto's countdown goes ahead on its own: it is shown, not asked.
  if (waiting?.countdownUntil !== undefined) return withStep({ label: 'Going ahead in a moment (Stop to cancel)', app: appOfTool(waiting.name, waiting.args), needsYou: false });
  if (waiting) return withStep({ label: 'Waiting for you to allow it', app: appOfTool(waiting.name, waiting.args), needsYou: true });
  const asked = state.items.find((i): i is Extract<Item, { kind: 'question' }> => i.kind === 'question' && i.status === 'open');
  if (asked && asksToSignIn(asked)) return withStep({ label: 'Waiting for you to sign in', app: 'browser', needsYou: true, word: 'Your turn' });
  if (asked) return withStep({ label: 'Waiting for your answer', app: null, needsYou: true });
  const last = state.items.at(-1);
  if (last?.kind === 'assistant' && last.streaming) return withStep({ label: 'Writing', app: null, needsYou: false });
  const running = [...state.items].reverse().find((i): i is Tool => i.kind === 'tool' && i.status === 'running');
  if (running) return withStep({ label: toolLabel(running.name, running.args), app: appOfTool(running.name, running.args), needsYou: false, ...(running.name === 'browser.act' ? { word: 'Filling in' } : {}) });
  return withStep({ label: 'Thinking', app: null, needsYou: false });
}

/**
 * The app this turn last worked in (its newest tool's), so Mobius counts as at work there while it thinks or writes
 * between steps. Null when the turn has used no app's tool, or nothing is running.
 */
export function appOfTurn(state: ConversationState): AppId | null {
  if (!state.busy) return null;
  const from = state.items.findLastIndex((i) => i.kind === 'user') + 1;
  for (const item of state.items.slice(from).reverse()) {
    if (item.kind !== 'tool') continue;
    const app = appOfTool(item.name, item.args);
    if (app) return app;
  }
  return null;
}

/** Whether a mail.draft answers a message (its replyTo is the id of the one it answers) or is a new email. */
function isReply(args: unknown): boolean {
  const a = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  return ['replyTo', 'reply_to', 'in_reply_to'].some((k) => typeof a[k] === 'string' && (a[k] as string).trim() !== '');
}

/**
 * What Mobius says aloud, or writes in the Live bar, of a turn's `items`: its words, and why when it couldn't go or
 * stopped. The chat with the error in it is usually closed while you talk, so the reason has to be said.
 */
export function sayOfTurn(items: readonly Item[]): string {
  return items.flatMap((i) => (i.kind === 'assistant' && i.text.trim() ? [withoutMarks(i.text)] : i.kind === 'error' ? [i.text] : [])).join('\n\n');
}
