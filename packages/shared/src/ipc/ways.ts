/** Try it both ways (docs/design/both-ways.md): a second copy of what a space holds, to change before anything real does. */
import type { NotesFailure } from './notes';

/** The way a page or a sheet was read from, when it is not the real one. */
export interface WayHere { id: string; name: string }
/** One line that says how the two differ: its value the way things really are, and this way. */
export interface WayFact { name: string; planned: string; this: string }
/** `open` is being tried. `kept` holds what was there before it, under the other's name, to put back. `aside` was left. */
export interface Way { id: string; space: string; name: string; other: string; state: 'open' | 'kept' | 'aside'; madeMs: number; things: string[]; facts?: WayFact[] }
/** A thing the way changed: a page or a workbook by its workspace path, and what differs first in it. */
export interface WayRow { path: string; title: string; /** Made this way only. */ fresh: boolean; count: number; /** The row a cell is in. */ about: string; planned: string; this: string; /** A calendar: the day its first changed event is on. */ day?: string }
/** A thing keeping the way writes. `also`: edited in the real one too, and both edits stay. `clash`: both changed the same lines. */
export interface WayChange { path: string; title: string; fresh: boolean; also: boolean; clash: boolean; /** A calendar: what happens to its events ("3 events move to March"), their names, and those with guests. */ said?: string; names?: string[]; guests?: WayGuests[] }
/** An event with guests that keeping a way changes. `online`: its calendar's server writes to them by itself, so it changes only when the person says so. */
export interface WayGuests { id: string; title: string; to: string[]; online: boolean }
export interface WayPlan { ok: true; changes: WayChange[]; stays: { path: string; title: string }[]; /** Emails that go in Drafts. */ drafts?: { to: string; subject: string }[] }
/** `started` is a way Mobius has just made, for the window to show. */
export interface WaysChanged { space: string; showing: string | null; started: string | null }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface WaysBridge {
  ways?: {
    /** A space's ways, newest first, and the one every window shows. */
    of(space: string): Promise<{ ways: Way[]; showing: string | null }>;
    compare(id: string): Promise<{ ok: true; rows: WayRow[] } | NotesFailure>;
    /** Shows a way in every window, or with null the real one. Save what is typed first. */
    show(id: string | null): Promise<{ ok: true; showing: string | null } | NotesFailure>;
    /** A page (`docs/Work/Plan.md`) as it really is. */
    real(path: string): Promise<{ ok: true; text: string | null } | NotesFailure>;
    /** What keeping a way would change. */
    plan(id: string): Promise<WayPlan | NotesFailure>;
    /** Makes a way the real one. `mine` are the things whose clashes keep the person's own edit; `tell` the online
     * events with guests that are to change. `notDrafted` is whom an email could not be put in Drafts for. */
    keep(id: string, mine: readonly string[], tell?: readonly string[]): Promise<{ ok: true; written: string[]; notDrafted?: string[] } | NotesFailure>;
    leave(id: string): Promise<{ ok: true } | NotesFailure>;
    again(id: string): Promise<{ ok: true } | NotesFailure>;
    remove(id: string): Promise<{ ok: true } | NotesFailure>;
    onChanged(listener: (change: WaysChanged) => void): () => void;
  };
}
