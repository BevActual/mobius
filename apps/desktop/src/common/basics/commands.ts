/**
 * Commands the menus send to a part of the app that keeps its own state (the notebook naming field, a note's changes
 * view). The part listens while it is on screen; nothing happens when it is not.
 */
export type AppCommand = 'new-notebook' | 'new-folder' | 'new-list' | 'show-changes' | 'new-calendar' | 'quick-event' | 'calendar-view-settings' | 'calendar-print' | 'calendar-import' | 'new-project' | 'clone-repo' | 'remote-folder' | 'new-file' | 'new-sticky' | 'save-link' | 'new-database' | 'new-table' | 'undo' | 'redo' | 'clip-page' | 'show-markdown' | 'show-history' | 'show-attachments' | 'lock-note' | 'remove-lock' | 'lock-now' | 'open-note' | 'new-picture' | 'print' | 'save-pdf' | 'email-pdf';
const EVENT = 'mobius:command';

/** The ones an app's list answers. With no side bar the list is only there while it is open, so it is opened for them. */
const LISTS: ReadonlySet<AppCommand> = new Set(['new-notebook', 'new-folder', 'new-list', 'new-calendar', 'calendar-import', 'new-project', 'clone-repo', 'remote-folder', 'new-file', 'show-attachments']);
/** Sent when a list's command found no list (PanelLayout opens it). */
export const LIST_WANTED = 'mobius:list-wanted';
let waiting: { command: AppCommand; until: number } | null = null;

export const sendCommand = (command: AppCommand): void => {
  const unheard = window.dispatchEvent(new CustomEvent<AppCommand>(EVENT, { detail: command, cancelable: true }));
  if (!unheard || !LISTS.has(command)) return;
  waiting = { command, until: Date.now() + 2000 };
  window.dispatchEvent(new Event(LIST_WANTED));
};

/** Calls `handler` for `command` while subscribed; returns the unsubscribe. */
export function onCommand(command: AppCommand, handler: () => void): () => void {
  const listener = (event: Event) => { if ((event as CustomEvent<AppCommand>).detail === command) { event.preventDefault(); handler(); } };
  window.addEventListener(EVENT, listener);
  if (waiting?.command === command) {
    const inTime = Date.now() < waiting.until;
    waiting = null;
    if (inTime) handler();
  }
  return () => window.removeEventListener(EVENT, listener);
}
