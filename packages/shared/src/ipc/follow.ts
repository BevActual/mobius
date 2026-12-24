/** Change it once: a date, price or name changed on a page, and the other places that still have the old one. */
import type { MailDraft } from './mail';
import type { NotesFailure } from './notes';

/** Where a place is and what it says before and after. Made by the host and handed back to it as it came. */
export type FollowTarget =
  | { in: 'page'; folder: 'docs' | 'notes' | 'slides'; path: string; line: number; expect: string; changed: string }
  | { in: 'cell'; workbook: string; sheet: string; row: number; col: number; expect: string; changed: string }
  | { in: 'task'; list: string; line: number; expect: FollowTask; changed: FollowTask }
  | { in: 'event'; calendar: string; id: string; expect: FollowTimes; changed: FollowTimes }
  | { in: 'draft'; id: string; line: number; expect: string; changed: string };
export interface FollowTask { text: string; due: string | null; when: string | null }
export interface FollowTimes { start: string; end: string }
/** One place. `text` is its line as a person reads it, with `old` in it for a place that is text. */
export interface FollowPlace { app: 'docs' | 'notes' | 'slides' | 'sheets' | 'tasks' | 'calendar' | 'mail'; title: string; text: string; old: string; new: string; target: FollowTarget; /** Why it is left alone: it has guests, whom moving it could email. Otherwise it is about something else. */ why?: 'guests' }
/** A message you sent that says the old one, without the people told the new one since. */
export interface FollowTold { id: string; subject: string; to: string[]; day: string | null; old: string }
export interface FollowChange { kind: 'date' | 'price' | 'name'; old: string; new: string; /** What a short line calls the old one: "Thursday" for "Thursday, January 14". */ short: string; line: number; places: FollowPlace[]; left: FollowPlace[]; told: FollowTold[] }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface FollowBridge {
  /** Only the window asks: Mobius has no tool for this, and nothing is written until the person keeps a place. */
  follow?: {
    /** `path` names the page with its app's folder ("docs/Kestrel/Build brief.md"). */
    find(path: string, before: string, after: string): Promise<{ ok: true; changes: FollowChange[] } | NotesFailure>;
    /** Writes one place, with the person's own words when they edited them. `undo` puts it back. */
    keep(target: FollowTarget, edited?: { old: string; words: string }): Promise<{ ok: true; undo: FollowTarget } | NotesFailure>;
    undo(target: FollowTarget): Promise<{ ok: true } | NotesFailure>;
    /** A note to the people who still have the old one, left as a draft. */
    note(draft: { to: string; subject: string; body: string; replyTo?: string }): Promise<MailDraft | NotesFailure>;
  };
}
