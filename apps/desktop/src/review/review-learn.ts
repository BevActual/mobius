/**
 * Learning from Discard: when the person discards a change Mobius made, a small note asks why ("too formal", "keep my
 * headings"). What they say is kept in memory as something Mobius learned, marked as learned until they keep it, and
 * shown in Settings > Memory where it can be changed or forgotten. Nothing is remembered unless they write it.
 */
import { appName } from '../apps';

/** The event a Discard sends; the note listens for it. */
export const DISCARDED = 'mobius:discarded';
const ASK_KEY = 'mobius.askWhyAfterDiscard';

/** Whether the note asks after a Discard (on unless the person turned it off). */
export function askWhy(): boolean {
  try {
    return window.localStorage.getItem(ASK_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setAskWhy(on: boolean): void {
  try {
    window.localStorage.setItem(ASK_KEY, on ? 'on' : 'off');
  } catch {
    /* a window without storage keeps asking */
  }
  window.dispatchEvent(new CustomEvent('mobius:ask-why-changed'));
}

/** The app the person is in, by the frame's data-app, as a name ("Docs"). */
export function currentApp(): string {
  const id = document.querySelector('[data-app]')?.getAttribute('data-app') ?? '';
  return id ? appName(id) : '';
}

/** A Discard happened: the note may ask why. */
export function noteDiscard(app: string = currentApp()): void {
  if (!askWhy()) return;
  window.dispatchEvent(new CustomEvent(DISCARDED, { detail: { app } }));
}

/** Most a remembered line may be (the host keeps facts to 300 characters). */
const MOST = 280;

/**
 * The line remembered for a reason given after a Discard: "In Docs: no exclamation marks". A reason that already names
 * the app, or is about every app ("always…", "never…"), is kept as written.
 */
export function lessonText(app: string, why: string): string {
  let said = why.replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '');
  if (!said) return '';
  said = said[0]!.toUpperCase() + said.slice(1);
  const general = !app || /^(always|never|don't|do not|please)\b/i.test(said) || said.toLowerCase().includes(app.toLowerCase());
  const line = general ? said : `In ${app}: ${said[0]!.toLowerCase()}${said.slice(1)}`;
  return line.length > MOST ? `${line.slice(0, MOST - 1)}…` : line;
}

/** Where the fact says it came from, as Settings shows it. */
export const lessonSource = (app: string) => (app ? `a Discard in ${app}` : 'a Discard');
