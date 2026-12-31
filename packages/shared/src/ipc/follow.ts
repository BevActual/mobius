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
    /** Second look: what does not add up in what is about to go out. Only reads. */
    look(going: LookGoing): Promise<{ ok: true; found: LookFound[] } | NotesFailure>;
    /** A document put on a draft as a Word file, without its comments. */
    attach(draft: string, path: string): Promise<MailDraft | NotesFailure>;
    /** A copied number's place, with the words that name it, as a document keeps it. */
    source(asked: NumberAsked): Promise<{ ok: true; from: NumberFrom } | NotesFailure>;
    /** Numbers of a document held against where they came from, in their order. Only reads. */
    sources(numbers: { from: NumberFrom; text: string }[]): Promise<{ ok: true; held: NumberHeld[] } | NotesFailure>;
    /** What a document's folder that others can repeat would hold. Runs none of its notebooks. */
    repeatPlan?(path: string): Promise<RepeatPlan | NotesFailure>;
    /** Runs its notebooks from the start in an empty folder, and holds its numbers and figures against what comes out. */
    repeatTry?(path: string): Promise<RepeatTried | NotesFailure>;
    repeatStop?(): Promise<unknown>;
    /** Writes the folder into Exports. `look` as Docs' Word copies take it; `tried`: what came of trying it, for the folder's own page. */
    repeatSave?(path: string, look: unknown, tried: string | null): Promise<{ ok: true; saved: string } | NotesFailure>;
  };
}

/** A cell of a sheet (`sheets/<workbook>/<sheet>.csv`), or a number in a line that a notebook's cell printed, `start` characters in. */
export type NumberAsked = { path: string; at: string } | { path: string; cell: string; line: string; start: number };
/** Where a document's number came from, as the document keeps it (crates/mobius-workspace/src/follow/linked.rs). */
export interface NumberFrom { path: string; at?: string; row?: string; col?: string; cell?: string; near?: string; was?: string }
/** `to` when its source says something else now, written as the document writes it; `gone` when it can't be found. */
export interface NumberHeld { to?: string; gone?: true; source?: LookSource }

export interface RepeatPlan {
  ok: true;
  /** Whether the paper can also be made as a PDF here. */
  pdf: boolean;
  notebooks: string[]; sheets: string[];
  /** Files put in because a notebook reads them. */
  files: string[];
  needs: { python?: string | null; packages?: [name: string, version: string | null][]; node: boolean };
  /** What others won't have, each in words. */
  notes: string[];
  papers: number; numbers: number; figures: number;
}
/** `numbers` and `figures` came out the same; `redrawn` figures did not. A run that could not finish has `error`, `stopped`, or the `missing` program. */
export interface RepeatTried {
  ok: true;
  numbers?: number; differ?: { was: string; now: string | null; reads: string }[]; figures?: number; redrawn?: number;
  error?: { notebook: string; cell: number; name: string; says: string }; stopped?: boolean; missing?: string | null; message?: string;
}

/** Second look: where a different answer was found. */
export type LookSource =
  | { in: 'sent' | 'received'; name: string; email: string; subject: string; day: string | null }
  | { in: 'page'; app: 'docs' | 'notes' | 'slides'; path: string; title: string; day: string | null }
  | { in: 'cell'; app: 'sheets'; workbook: string; sheet: string; row: number; title: string; day: string | null }
  | { in: 'notebook'; path: string; title: string; day: string | null }
  | { in: 'event'; app: 'calendar'; title: string; id: string; on: string };
/** `words` as written, in the line `text`; `to` is what the other place says, written the same way. */
export type LookFound = { words: string; line: number; text: string } & (
  | { kind: 'weekday'; to: string; day: string; right: string }
  | { kind: 'count' | 'day' | 'price'; to: string; /** As the other place writes it. */ said: string; /** What is counted: "packs". */ what: string | null; from: LookSource; /** Another place that says the same. */ too: LookSource | null }
  | { kind: 'quiet'; from: LookSource }
  /** A p value its own test does not give. `to` is the one it gives; `half`: right if only one side was expected; `crosses`: it is on the other side of .05; `swap`: it can be written over where it stands; `math`: it is in an equation. */
  | { kind: 'chance'; to: string; test: string; half: boolean; crosses: boolean; swap: boolean; math: boolean }
  /** A number that keeps up with a sheet or a notebook, which says something else now. */
  | { kind: 'moved'; to: string; from: LookSource }
  /** A paper cited that is not in the library. */
  | { kind: 'missing' }
  /** Papers cited that nobody looked up yet. */
  | { kind: 'papers'; ids: string[] }
  | { kind: 'attach'; file: { path: string; title: string } | null });
/** What is about to go out: a message (`bare` when nothing is attached), or a document by its `path`. */
export interface LookGoing { text: string; subject: string; to?: string[]; path?: string; bare?: boolean; /** The names of the people it goes to, in small letters, and the email it answers: a meeting with them, or made from it, is no clash. */ people?: string[]; replyTo?: string }
