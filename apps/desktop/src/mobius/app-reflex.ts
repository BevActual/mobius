import { APPS, isAvailable, type AppId } from '../apps';

/**
 * Reflexes in Mobius's own apps (docs/design/instant.md, layer 4). A plain command, typed or said, that names exactly
 * one of the launcher's commands ("New note", "Today", "Print") or an app ("open Calendar") runs that command at once,
 * as Ctrl+K would, instead of waiting a second or more for the model. Anything else (a request, a question, a name that
 * fits several, a command that deletes, sends or signs out) goes to the model as before.
 *
 * The app keeps the launcher's commands here as it draws (window/useMenus.tsx); the composer asks before sending.
 */
export interface ReflexCommand { id: string; label: string; run: () => void }

let commands: readonly ReflexCommand[] = [];
let openApp: ((app: AppId) => void) | null = null;

/** The launcher's commands now, and how to open an app. Called as the app draws. */
export function setAppReflexes(next: { commands: readonly ReflexCommand[]; openApp: (app: AppId) => void }): void {
  commands = next.commands;
  openApp = next.openApp;
}

/** Words that make a command one to ask about, never to run at once. */
const RISKY = /\b(delete|remove|erase|empty|send|sign out|log out|quit|exit|discard|clear|reset|uninstall|publish|share|forget|archive|move to trash|revert|overwrite|replace all|restart|shut down|format|pay|buy)\b/i;
/** Ways of asking for an app by name. */
const OPEN = /^(?:open|go to|show(?: me)?|switch to|take me to|bring up)\s+(?:the\s+|my\s+)?(.+?)(?:\s+app)?$/;
const LEADS = /^(?:(?:hey |ok |hi )?mobius,?\s+|please\s+|can you\s+|could you\s+|now\s+)+/;

/** A name as compared: lower case, words only. */
export const plain = (s: string): string => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');

/** The command a plain message means, or null when it is for the model. */
export function appReflex(said: string): { label: string; run: () => void } | null {
  const text = plain(said).replace(LEADS, '').replace(/\s+please$/, '').trim();
  if (!text || text.split(' ').length > 6) return null;
  const opened = OPEN.exec(text)?.[1];
  if (opened && openApp) {
    const open = openApp;
    // By its own name only: the words an app is also found by are too loose ("open the form" is not PDF's forms).
    const apps = APPS.filter((a) => isAvailable(a.id) && !a.modeOf && plain(a.name) === opened);
    if (apps.length === 1) return { label: `Opened ${apps[0]!.name}`, run: () => open(apps[0]!.id) };
  }
  // "Open the form" is about something on the screen, not a command called Form: after open, only an app counts.
  if (opened) return null;
  const fits = commands.filter((c) => plain(c.label) === text);
  // Two commands with that name is a choice: the model asks or picks.
  const first = fits[0];
  if (!first || fits.length > 1) return null;
  if (RISKY.test(first.label)) return null;
  return { label: first.label, run: first.run };
}
