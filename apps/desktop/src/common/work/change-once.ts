/**
 * Change it once: when the person changes a date, a price or a name on a page, Mobius offers the other places that
 * still have the old one. This part watches what they save and asks the host where the old one is; ChangeOnce.tsx shows
 * it. The host does the finding and the writing (crates/mobius-workspace/src/follow.rs).
 */
import type { FollowChange, FollowPlace, FollowTold } from '@mobius/shared';
import { dayLabel, longDateLabel } from '../time/dates';
import type { HubTarget } from './search-hub';

/** A change on the page `path` ("docs/Kestrel/Build brief.md") that other places can follow. */
export interface Offer { path: string; change: FollowChange }

const KEY = 'mobius.changeOnce';
/** Whether it is offered at all (on unless the person turned it off, in Settings > Schedules). */
export function changeOnceOn(): boolean {
  try { return window.localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
export function setChangeOnceOn(on: boolean): void {
  try { window.localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* a window without storage keeps offering */ }
}

/** How long after the last save it looks, so it never comes up between two words. */
export const SETTLE_MS = 900;
const PAGES = /^(docs|notes|slides)\//;
/** A page just started or emptied has nothing that moved. */
export const worthAsking = (before: string, after: string): boolean => before !== after && before.trim() !== '' && after.trim() !== '';

type Listener = (offer: Offer) => void;

/** Keeps what each page said when it was read, so what the person changed since can be told from what was there. */
export class ChangeOnce {
  private before = new Map<string, string>();
  private latest = new Map<string, string>();
  /** Already offered: not offered again until the page is read afresh. */
  private offered = new Map<string, Set<string>>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<Listener>();
  private asked = 0;
  private looking = false;

  /** The page was read from its file. */
  read(path: string, text: string): void {
    if (!PAGES.test(path)) return;
    // Read again with nothing changed by anyone else: what the person did since it was opened still counts.
    if (this.latest.get(path) === text) return;
    this.before.set(path, text);
    this.latest.set(path, text);
    this.offered.delete(path);
  }

  /** The page got another name or place while it was open: what it said goes with it. */
  moved(was: string, now: string): void {
    for (const kept of [this.before, this.latest, this.offered] as Map<string, unknown>[]) {
      if (kept.has(was)) { kept.set(now, kept.get(was)); kept.delete(was); }
    }
  }

  /** The person's own text was saved. */
  saved(path: string, text: string): void {
    if (!PAGES.test(path) || !changeOnceOn()) return;
    if (!this.before.has(path)) { this.read(path, text); return; }
    this.latest.set(path, text);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.look(path, text), SETTLE_MS);
  }

  /** What the page says now is where the next change is counted from: the places have been dealt with. */
  settled(path: string): void {
    const now = this.latest.get(path);
    if (now !== undefined) this.before.set(path, now);
  }

  onOffer(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private async look(path: string, text: string): Promise<void> {
    const before = this.before.get(path) ?? '';
    if (!worthAsking(before, text)) return;
    // One search at a time, however large the workspace: the newest text waits for the one under way.
    if (this.looking) { clearTimeout(this.timer); this.timer = setTimeout(() => void this.look(path, text), SETTLE_MS); return; }
    const mine = ++this.asked;
    this.looking = true;
    const found = await window.mobius.follow?.find(path, before, text).catch(() => null);
    this.looking = false;
    // Typed on since: the next save looks again.
    if (!found || !found.ok || mine !== this.asked || this.latest.get(path) !== text) return;
    const seen = this.offered.get(path) ?? new Set<string>();
    const change = found.changes.find((c) => c.places.length > 0 && !seen.has(keyOf(c)));
    if (!change) return;
    seen.add(keyOf(change));
    this.offered.set(path, seen);
    for (const listener of this.listeners) listener({ path, change });
  }
}
const keyOf = (c: FollowChange) => `${c.old}\u0000${c.new}`;

export const changeOnce = new ChangeOnce();

/** "Thursday is in 5 other places". */
export const offerWords = (c: FollowChange): string => `${c.short} is in ${c.places.length === 1 ? '1 other place' : `${c.places.length} other places`}`;

/** A place's words as people say them: a task's or an event's day is kept as 2027-01-14. */
export const said = (words: string, weekday = true): string => (/^\d{4}-\d\d-\d\d$/.test(words) ? dayLabel(new Date(`${words}T12:00:00`), weekday ? { weekday: 'short' } : {}) : words);

/** Where a place opens. A draft is opened by Mail itself. */
export function targetOfPlace(place: FollowPlace): HubTarget | null {
  const t = place.target;
  switch (t.in) {
    case 'page': return { app: t.folder, path: t.path, title: place.title.replace(/, slide \d+$/, '') };
    case 'cell': return { app: 'sheets', workbook: t.workbook, sheet: t.sheet };
    case 'task': return { app: 'tasks', list: t.list, task: t.expect.text };
    case 'event': return { app: 'calendar', date: t.expect.start.slice(0, 10), event: t.id };
    case 'draft': return null;
  }
}

/** Whether the words in a place can be typed over (Edit): the ones kept as text. */
export const editable = (place: FollowPlace): boolean => typeof place.target.expect === 'string';

/**
 * The words to look for on screen, in order, and the line they are in, so the right one of several is marked. A task's
 * or an event's day is written the app's own way, and a list by day may not write it at all: its name is next.
 */
export function whereShown(place: FollowPlace): { words: string[]; line: string } {
  const t = place.target;
  const day = said(place.old, false);
  if (t.in === 'task') return { words: t.expect.text.includes(place.old) ? [place.old] : [day, t.expect.text], line: `${t.expect.text} Due ${day}` };
  if (t.in === 'event') {
    const start = new Date(`${place.old}T12:00:00`);
    return { words: [longDateLabel(start, { year: start.getFullYear() !== new Date().getFullYear() }), place.title], line: place.title };
  }
  return { words: [place.old], line: t.in === 'cell' ? t.expect : place.text };
}

/** For a place in a deck, the words of its slide, so the deck opens on it. */
export const slideWords = (place: FollowPlace): string | null =>
  place.target.in === 'page' && place.target.folder === 'slides' ? place.target.expect.replace(/^\s*(?:(?:[-*+]|\d+[.)]|#+)\s+)?/, '').trim() : null;

const first = (email: string) => { const name = (email.split('@')[0] ?? email).split(/[._+-]/)[0] ?? email; return name ? name[0]!.toUpperCase() + name.slice(1) : email; };
/** "sam@…", "priya@…" as "Sam and Priya"; past three, how many more. */
export function namesOf(emails: readonly string[]): string {
  const names = emails.slice(0, emails.length > 3 ? 2 : 3).map(first);
  if (emails.length > 3) return `${names.join(', ')} and ${emails.length - 2} others`;
  return names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`;
}

/** The note to the people who still have the old one. Plain words, ready to change: nothing is sent. */
export function noteTo(told: FollowTold, change: FollowChange): { to: string; subject: string; body: string; replyTo: string } {
  const about = told.subject.replace(/^(re|fwd?):\s*/i, '');
  return {
    to: told.to.join(', '),
    subject: `Re: ${about}`,
    body: `Hi ${namesOf(told.to)},\n\nIn “${about}” I said ${told.old}. It is now ${change.new}.\n\nThanks`,
    replyTo: told.id,
  };
}
