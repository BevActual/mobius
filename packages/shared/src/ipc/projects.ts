/** Projects. */
import type { NotesFailure } from './notes';

/** How much Mobius may do in one app of a project: Ask first, Propose or Act. */
export type ProjectLevel = 'ask' | 'propose' | 'act';
/** A project: its name, its rules by app, and its conversations (threads). */
/** Where a project stands, as Linear's project statuses. */
export type ProjectStatus = 'backlog' | 'planned' | 'started' | 'paused' | 'completed' | 'canceled';
export interface ProjectInfo { id: string; name: string; rules: Partial<Record<string, ProjectLevel>>; threads: string[]; sides?: ProjectSide[]; status?: ProjectStatus; /** The day it should be done by (YYYY-MM-DD). */ target?: string; /** The Tasks list holding its work, for its progress. */ list?: string; /** Its updates, oldest first. */ updates?: ProjectUpdate[]; /** The day work starts (YYYY-MM-DD). */ start?: string; priority?: ProjectPriority; /** What it is for, in Markdown. */ about?: string; milestones?: ProjectMilestone[]; links?: ProjectLink[]; /** The things it holds, by reference. */ items?: ProjectItem[] }
/** As Linear's project priority. */
export type ProjectPriority = 'urgent' | 'high' | 'medium' | 'low';
/** A step on the way: its name, its day, and whether it is reached. */
export interface ProjectMilestone { id: string; name: string; target?: string; done: boolean }
/** A thing a project holds: the app it opens in, the reference that opens it (as the launcher's Recent keeps them), and its name. */
export interface ProjectItem { id: string; app: string; ref: string; label: string }
/** A link a project keeps at hand. */
export interface ProjectLink { id: string; title: string; url: string }
/** How a project is going, as Linear's project health. */
export type ProjectHealth = 'on_track' | 'at_risk' | 'off_track';
/** A project update, with where the project stood when it was posted (its status, target day and tasks done of all). */
export interface ProjectUpdate { id: string; at: number; health: ProjectHealth; text: string; edited?: number; status?: ProjectStatus; target?: string; done?: number; total?: number }
/** An update being posted or changed. */
export interface ProjectUpdateText { health: ProjectHealth; text: string; done?: number; total?: number }
/** A change to a project's status, target or task list: an absent field stays, an empty string clears it. */
export interface ProjectDetails { status?: ProjectStatus | ''; target?: string; list?: string; start?: string; priority?: ProjectPriority | ''; about?: string }
/** A bot asked from a project thread to do something in a side thread of its own, and what it reported back. */
export interface ProjectSide { conversation: string; parent: string; bot: string; botName: string; ask: string; report?: string | null }

/** A file as it was at each point Mobius kept, oldest first and the file as it is now last (The making of). */
export interface FileGrowth { path: string; steps: { whenMs: number; content: string }[] }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface ProjectsBridge {
  projects?: {
    list(): Promise<ProjectInfo[]>;
    /** How each of these workspace files grew: its kept versions and what it was at each checkpoint. Locked notes and files that are not text are left out. */
    growth?(paths: readonly string[]): Promise<{ ok: true; files: FileGrowth[] } | NotesFailure>;
    create(name: string): Promise<ProjectInfo | NotesFailure>;
    remove(id: string): Promise<{ ok: true } | NotesFailure>;
    /** A new name: its folder in Files and its memory page in the Wiki follow it. */
    rename(id: string, name: string): Promise<ProjectInfo | NotesFailure>;
    setRule(id: string, app: string, level: ProjectLevel | 'follow'): Promise<ProjectInfo | NotesFailure>;
    /** Its status, target day or task list. */
    setDetails?(id: string, details: ProjectDetails): Promise<ProjectInfo | NotesFailure>;
    /** Post an update (its health and words, with the tasks done of all just then); edit or delete one. */
    addUpdate?(id: string, update: ProjectUpdateText): Promise<ProjectInfo | NotesFailure>;
    editUpdate?(id: string, update: string, text: ProjectUpdateText): Promise<ProjectInfo | NotesFailure>;
    removeUpdate?(id: string, update: string): Promise<ProjectInfo | NotesFailure>;
    /** Milestones: added at the end, changed (an empty target clears it), deleted. */
    addMilestone?(id: string, name: string, target?: string): Promise<ProjectInfo | NotesFailure>;
    editMilestone?(id: string, milestone: string, change: { name?: string; target?: string; done?: boolean }): Promise<ProjectInfo | NotesFailure>;
    removeMilestone?(id: string, milestone: string): Promise<ProjectInfo | NotesFailure>;
    /** Links (http or https), titled by their site when no title is given. */
    addLink?(id: string, title: string, url: string): Promise<ProjectInfo | NotesFailure>;
    removeLink?(id: string, link: string): Promise<ProjectInfo | NotesFailure>;
    /** The things a project holds, by reference (docs/design/spaces.md): one already there is not added twice. */
    addItem?(id: string, app: string, ref: string, label: string): Promise<ProjectInfo | NotesFailure>;
    removeItem?(id: string, item: string): Promise<ProjectInfo | NotesFailure>;
    /** A thing held at its new place or under its new name, kept where it is in the list. */
    editItem?(id: string, item: string, ref: string, label: string): Promise<ProjectInfo | NotesFailure>;
    addThread(id: string, conversation: string): Promise<ProjectInfo | NotesFailure>;
    /** A thread leaves the project, with the side threads asked from it; the conversation is kept. */
    removeThread?(id: string, conversation: string): Promise<ProjectInfo | NotesFailure>;
    /** Ask a bot, from one of the project's threads, to do something in a side thread of its own. */
    addSide(id: string, parent: string, conversation: string, bot: string, botName: string, ask: string): Promise<ProjectInfo | NotesFailure>;
    /** A side thread finished: what it found, for the thread it was asked from. */
    report(conversation: string, text: string): Promise<ProjectInfo | NotesFailure>;
    /** Workspace paths the project's threads made or changed, newest first. */
    made?(id: string): Promise<string[] | NotesFailure>;
    onChanged(listener: () => void): () => void;
  };
}
