/** Files, drives and sync. */
import type { SpaceStatus } from './accounts';
import type { CodeProcess, CodeTestRun } from './code';
import type { NotesFailure } from './notes';

/** A real terminal of the Terminal app: a shell on a pty that the person types into. `code` is set once it ended. */
export interface TerminalSession { id: number; shell: string; cwd: string; started: number; cols: number; rows: number; running: boolean; code: number | null }
/** What a terminal printed (text with its escape sequences, for the window to draw); `end` is how many bytes it printed in all. */
export interface TerminalOutput { id: number; data: string; end: number }
/** A folder on the person's own server (WebDAV: Nextcloud, ownCloud, Synology, Fastmail and others). */
/** What Files' Space preview shows. */
export type FilePeek = { kind: 'text'; text: string; cut: boolean; markdown: boolean } | { kind: 'image'; src: string } | { kind: 'pdf'; src: string } | { kind: 'none'; reason: string };
export interface DriveAccount { id: string; kind: 'webdav' | 's3' | 'dropbox' | 'onedrive' | 'local'; name: string; /** For Dropbox, `dropbox:` and the folder in it; for OneDrive and SharePoint, `onedrive:`, the drive's id and the folder; for a folder on this computer (`local`, "This computer" in Files), its full path. */ url: string; /** For S3, the access key id; for Dropbox, OneDrive and SharePoint, the account that signed in. */ username: string; /** S3's region. */ region?: string }
/** A drive to add. For S3: `server` is the service's address, `username` the access key id and `password` its secret; `folder` is a folder in the bucket, and `region` may be left out where the address names it. */
export interface NewDrive { kind?: 'webdav' | 's3'; name: string; server: string; username: string; password: string; bucket?: string; folder?: string; region?: string }
/** One thing in a drive folder. `path` is from the drive's top, without leading or trailing slashes. */
export interface DriveEntry { name: string; path: string; folder: boolean; size: number; modified: string | null; etag: string | null; contentType: string | null; /** The service's own id, where it has one. */ id?: string; /** A document that lives only in the service (a Google Doc): it opens at this address. */ link?: string }
/** `conflict` is true when the file changed on the server since it was read: nothing was written. */
export interface DriveFailure { ok: false; message: string; conflict: boolean }
/** How a browser sign-in for a drive ended: the drive it added (or signed in again), or why not. */
export type DriveSignIn = { kind: 'dropbox' | 'onedrive'; ok: true; drive: DriveAccount } | { kind: 'dropbox' | 'onedrive'; ok: false; message: string };
/** A Dropbox, OneDrive or SharePoint drive to add after the browser sign-in: `folder` in it (made if missing; empty for all of it). For OneDrive, `link` is a SharePoint (or OneDrive) folder's or library's link; without it, the person's own OneDrive. `again` renews that drive's sign-in. */
export interface NewCloudDrive { name?: string; folder?: string; link?: string; again?: string }
/** `removed` is set when the drive itself was removed; `by` is 'another app' when a program outside Mobius changed a place's folder. */
export interface DrivesChanged { drive: string; path: string; by: 'person' | 'assistant' | 'another app'; removed?: boolean }
export interface GoogleDriveStatus { setUp: boolean; signedIn: boolean; account: string | null; pending: GoogleDrivePending | null; hint: string | null }
export interface GoogleDrivePending { url: string; kind: 'signIn' | 'pick' }
/** A file picked on Google Drive and copied into the workspace at `path`. `exported`: a Google Docs, Sheets or Slides copy, not saved back. */
export interface GoogleDriveLink { id: string; name: string; mimeType: string; path: string; version: string; exported: boolean; link: string | null }
/** `null` after a sign-in or sign-out; `opened` and `failed` after a pick; `saved` after a save back. */
export type GoogleDriveChanged = null | { opened: GoogleDriveLink[]; failed: { id?: string; message: string }[] } | { saved: GoogleDriveLink };
/** Where a synced folder stands. `held`: files the agent changed that wait for Keep. `ask`: deletes waiting for a yes. Times are ms since 1970. */
export interface SyncStatus {
  state: 'idle' | 'syncing' | 'offline' | 'paused' | 'signIn';
  done: number;
  total: number;
  lastSync: number | null;
  retryAt: number | null;
  held: string[];
  conflicts: { path: string; copy: string }[];
  ask: { onDrive: string[]; here: string[] } | null;
  tooBig: string[];
  error: string | null;
}
/** A workspace folder (`notes`) synced with a folder on a drive (`Cloud/Notes`). Paths in the status are within the folder. */
export interface SyncPair { id: string; folder: string; drive: string; remote: string; paused: boolean; created: number; status: SyncStatus }
export interface SyncChanged { pair: string; status: SyncStatus }

/** Settings > Advanced > Other apps. */
export interface FileEntry { name: string; type: 'file' | 'folder'; bytes?: number; /** When it last changed, ms since 1970 (Files only). */ modified?: number; /** A folder: how many things it holds (Files only). */ items?: number; /** A photo with edits kept beside it, which are not listed by themselves (Files only). */ edited?: boolean }
/** Something found anywhere in the workspace (Recents, Search everywhere): a FileEntry with its whole path. */
export interface FoundEntry extends FileEntry { path: string; /** A document, a note or a person's card: its title or name, which its file name may not say. */ title?: string }
export type FilesActionResult = { ok: true; path: string } | { ok: false; error: string };
/** Something in Files' Trash: `held` is where it is kept, `from` where it was (empty when not known). */
export interface TrashEntry { held: string; name: string; from: string; trashed: number; type: 'file' | 'folder'; bytes?: number }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface FilesBridge {
  /** Only the desktop app: the workspace folder as a drive, for the person to look through. */
  files?: {
    list(path: string): Promise<{ path: string; entries: FileEntry[]; truncated: boolean } | { error: string }>;
    /** The person's own actions in Files; the agent has none of these. Each answers with the item's new path. */
    newFolder?(folder: string, name: string): Promise<FilesActionResult>;
    rename?(path: string, name: string): Promise<FilesActionResult>;
    /** Into `folder` (empty: the workspace itself), keeping its name. */
    move?(path: string, folder: string): Promise<FilesActionResult>;
    /** A copy into `folder` (empty: the workspace itself); beside itself it is named "name - Copy.ext", as Explorer does. */
    copy?(path: string, folder: string): Promise<FilesActionResult>;
    /** Moves to the workspace's Trash; `path` in the answer is where it is held, for putBack. */
    trash?(path: string): Promise<FilesActionResult>;
    /** `path` empty: back to where the Trash remembers it came from. */
    putBack?(held: string, path: string): Promise<FilesActionResult>;
    /** What the Trash holds, newest first. */
    trashList?(): Promise<{ entries: TrashEntry[] } | { error: string }>;
    /** Deletes for good, only after the person confirms: one held item, or everything when `held` is empty. */
    emptyTrash?(held: string): Promise<{ ok: true; gone: number } | { ok: false; error: string }>;
    /** Shows the item in Explorer or Finder. */
    show?(path: string): Promise<void>;
    /** Space in Files: the start of a text file, or a picture as a data URL, or why there is no preview. Read only. */
    peek?(path: string): Promise<FilePeek>;
    /** Files changed most lately anywhere in the workspace, newest first (Recents). */
    recent?(most?: number): Promise<{ entries: FoundEntry[] } | { error: string }>;
    /** Files and folders anywhere in the workspace whose name holds every word of `query`, folders first. */
    find?(query: string, most?: number): Promise<{ entries: FoundEntry[]; truncated: boolean } | { error: string }>;
    /** A file from this computer (its bytes as base64) added to `folder`; a taken name gets a number. */
    addFile?(folder: string, name: string, base64: string): Promise<FilesActionResult>;
    /**
     * A file as other people and programs take it, its bytes as base64, to attach, send or paste: a document or a note as
     * Word, a workbook as Excel, a deck as PowerPoint (`deck` is the JSON deckForPowerPoint makes), anything else as it
     * is. One over `most` bytes is refused. Use `workspaceFile` (file-out.ts), which draws the deck.
     */
    /** Something in the workspace is at another path now, whichever app or tool moved or renamed it. */
    onMoved?(listener: (moves: { from: string; to: string }[]) => void): () => void;
    copyOut?(path: string, most: number, deck?: string): Promise<{ ok: true; name: string; base64: string } | { ok: false; error: string }>;
    /** Files and folders packed into one .zip in `folder`: "Name.zip" for one, "Archive.zip" for several. */
    compress?(paths: string[], folder: string): Promise<FilesActionResult>;
    /** A .zip unpacked beside itself, into a folder of its name. */
    extract?(path: string): Promise<FilesActionResult>;
  };
  /** Drives: folders on the person's own servers, opened from Files. Each call goes to the server. Only the Tauri shell has it. */
  drives?: {
    list(): Promise<DriveAccount[] | DriveFailure>;
    /** Checks the account can open the folder first. A Nextcloud or ownCloud address alone is enough. */
    add(drive: NewDrive): Promise<DriveAccount | DriveFailure>;
    remove(id: string): Promise<{ ok: true } | DriveFailure>;
    /** This computer: a folder on it becomes a place in Files, a drive of kind `local` (browse, read, write, mkdir, move
     *  and delete work on it as on any drive, and never reach outside it; delete sends to the Recycle Bin). With no
     *  path the system's folder picker asks; cancelled, it answers `cancelled`. The same folder twice is one place.
     *  Desktop, Documents and Downloads are added the first time Mobius runs with places; `remove` takes one off. */
    addPlace?(path?: string): Promise<DriveAccount | DriveFailure | { ok: false; cancelled: true }>;
    /** A new password for a drive whose sign-in stopped working: checked with the server, then kept in place of the old one. */
    signIn?(id: string, password: string): Promise<{ ok: true } | DriveFailure>;
    /** Whether this build can sign in to Dropbox (it needs Mobius's app key), and the sign-in page while one waits. */
    dropboxStatus?(): Promise<{ setUp: boolean; pending: string | null } | DriveFailure>;
    /** Starts the Dropbox sign-in: open `url` in the browser. How it ends arrives on `onSignIn`. */
    addDropbox?(drive: NewCloudDrive): Promise<{ url: string } | DriveFailure>;
    dropboxCancel?(): Promise<{ ok: true } | DriveFailure>;
    /** The same for OneDrive and SharePoint, with Microsoft's sign-in. */
    onedriveStatus?(): Promise<{ setUp: boolean; pending: string | null } | DriveFailure>;
    addOnedrive?(drive: NewCloudDrive): Promise<{ url: string } | DriveFailure>;
    onedriveCancel?(): Promise<{ ok: true } | DriveFailure>;
    onSignIn?(listener: (done: DriveSignIn) => void): () => void;
    browse(id: string, folder: string): Promise<DriveEntry[] | DriveFailure>;
    read(id: string, path: string): Promise<{ base64: string; size: number; etag: string | null; contentType: string | null } | DriveFailure>;
    /** With `etag`, replaces the file only if it is still that version; without, makes a new file and never replaces one. */
    write(id: string, path: string, content: { base64: string } | { text: string }, etag: string | null): Promise<{ ok: true; etag: string | null } | DriveFailure>;
    mkdir(id: string, path: string): Promise<{ ok: true } | DriveFailure>;
    /** Moves or renames; never replaces what is at `to`. */
    move(id: string, from: string, to: string): Promise<{ ok: true } | DriveFailure>;
    delete(id: string, path: string, etag: string | null): Promise<{ ok: true } | DriveFailure>;
    /** Files: a copy of the drive's file in the workspace's `folder`, under a free name. Answers its workspace path. */
    download?(id: string, path: string, folder: string): Promise<{ ok: true; path: string; etag?: string | null } | DriveFailure>;
    /**
     * Files: puts the workspace copy `workspacePath` back over the drive's `drivePath`, only while the drive's file is
     * still at `etag` (the one `download` answered). Changed on the server meanwhile, it answers `conflict: true` and
     * replaces nothing. Answers the drive file's new version.
     */
    saveBack?(id: string, drivePath: string, workspacePath: string, etag: string): Promise<{ ok: true; etag: string | null } | DriveFailure>;
    /** Files: a copy of the workspace file `path` in the drive's `folder`; never replaces one there. */
    upload?(id: string, path: string, folder: string): Promise<{ ok: true; path: string } | DriveFailure>;
    onChanged(listener: (change: DrivesChanged) => void): () => void;
    /** Two-way sync of workspace folders. Off until the person pairs a folder; a folder syncs with one drive folder. */
    syncPairs?(): Promise<SyncPair[] | DriveFailure>;
    /** Pairs a workspace folder with a drive folder (made when missing). The first sync starts at once. */
    syncAdd?(folder: string, drive: string, remote: string): Promise<SyncPair | DriveFailure>;
    /** Stops syncing the folder; no file changes on either side. */
    syncRemove?(pair: string): Promise<{ ok: true } | DriveFailure>;
    syncPause?(pair: string, paused: boolean): Promise<{ ok: true } | DriveFailure>;
    syncNow?(pair: string): Promise<{ ok: true } | DriveFailure>;
    /** The yes to `status.ask`. */
    syncAllowDeletes?(pair: string): Promise<{ ok: true } | DriveFailure>;
    /** The no to `status.ask`: the deleted files come back from the other side. */
    syncKeepThem?(pair: string): Promise<{ ok: true } | DriveFailure>;
    /** Settles a conflict: mine sends the copy under the name; theirs deletes the copy. */
    syncResolve?(pair: string, path: string, keep: 'mine' | 'theirs'): Promise<{ ok: true } | DriveFailure>;
    onSync?(listener: (change: SyncChanged) => void): () => void;
  };
  googleDrive?: {
    status(): Promise<GoogleDriveStatus>;
    /** The page to open in the browser to sign in. */
    signIn(): Promise<GoogleDrivePending | DriveFailure>;
    cancel(): Promise<{ ok: true }>;
    signOut(): Promise<{ ok: true }>;
    /** Shows the picker; picked files land in `folder` (default "Google Drive"). */
    open(folder?: string): Promise<GoogleDrivePending | DriveFailure>;
    links(): Promise<GoogleDriveLink[]>;
    /** Where a workspace file came from on Drive, or `null`. */
    linkOf(path: string): Promise<GoogleDriveLink | null>;
    saveBack(path: string): Promise<{ ok: true; link: GoogleDriveLink } | DriveFailure>;
    forget(path: string): Promise<{ ok: true } | DriveFailure>;
    onChanged(listener: (change: GoogleDriveChanged) => void): () => void;
  };
  /** The local Mobius space's homeserver (Messages): fetched from Mobius's releases the first time it opens, checked
   *  against a pinned SHA-256, and run on 127.0.0.1 only. Only the Tauri shell has it. */
  space?: {
    status(): Promise<SpaceStatus>;
    /** Fetch (the first time) and start it; follow it with onStatus. After a failure, call again to retry. */
    open(): Promise<SpaceStatus>;
    onStatus(listener: (status: SpaceStatus) => void): () => void;
  };
  /** The Reader app: articles kept to read later, as Markdown in `reading/<folder>/<article>.md`, and fetching one. */
  /** The Terminal app: the person's commands in a folder of the workspace (`cwd`, from the workspace with `/`). */
  terminal?: {
    places(): Promise<{ cwd: string; name: string; within?: string }[]>;
    /** Where `cd target` leads from `cwd`. */
    resolve(cwd: string, target: string): Promise<{ ok: true; cwd: string } | NotesFailure>;
    /** Tab completion: names in the folder a partly typed path points into, starting with its last part; folders end in `/`. */
    complete?(cwd: string, partial: string): Promise<{ ok: true; names: string[] } | NotesFailure>;
    run(cwd: string, command: string): Promise<(CodeTestRun & { cwd: string }) | NotesFailure>;
    start(cwd: string, command: string): Promise<{ id: number } | NotesFailure>;
    /** Starts a command typed at the prompt; what it prints comes from `output` as it runs, and `stop` stops it. */
    begin?(cwd: string, command: string): Promise<{ id: number } | NotesFailure>;
    output?(id: number): Promise<CodeProcess | NotesFailure>;
    processes(): Promise<CodeProcess[]>;
    stop(id: number): Promise<unknown>;
    // Real terminals (a pty on Linux/macOS, ConPTY on Windows), so vim, htop, ssh and password prompts work. They are
    // the person's own: the agent cannot read or type into them.
    /** The shells this computer has, best first; `shell` is what `open` takes. */
    shells?(): Promise<{ shell: string; name: string }[]>;
    /** Opens a terminal in `cwd` running `shell` ('' = the first of `shells`), `cols` x `rows` cells. */
    open?(cwd: string, shell: string, cols: number, rows: number): Promise<{ ok: true; id: number; shell: string; cwd: string } | NotesFailure>;
    /** Keys typed or pasted, as the terminal takes them (escape sequences for arrows and the like). No answer; calls keep their order. */
    write?(id: number, data: string): void;
    /** The terminal's new size in cells; the program in it is told. */
    resize?(id: number, cols: number, rows: number): Promise<{ ok: true; cols: number; rows: number } | NotesFailure>;
    /** The last part of what it printed (up to 512 KB) and its `end`: output events with a larger `end` are new. For drawing again after a reload. */
    read?(id: number): Promise<(TerminalSession & { ok: true; data: string; end: number; /** How much it had printed when keys last went in: questions before it were answered then. */ answered?: number }) | NotesFailure>;
    /** Every open terminal, oldest first (ended ones stay until closed). */
    sessions?(): Promise<TerminalSession[]>;
    /** Ends the shell and what runs in it, and forgets the terminal. */
    close?(id: number): Promise<{ ok: true } | NotesFailure>;
    /** What terminals print, as it comes. */
    onOutput?(listener: (output: TerminalOutput) => void): () => void;
    /** A terminal's shell ended, with its exit code. */
    onExit?(listener: (exit: { id: number; code: number }) => void): () => void;
  };
}
