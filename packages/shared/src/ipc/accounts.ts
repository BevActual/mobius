/** Accounts and connectors, and the server people share spaces through. */
import type { AgentJob, SharedFileVersion, SharedFolder, SharedFolderActivity, SharedFolderMember, SharedPresence } from './agent';
import type { TabsElsewhere } from './browser';
import type { NotesFailure } from './notes';

/** The API the preload script exposes. Nothing else is reachable from the renderer. */
/** One page of the Notes app: a Markdown file in a notebook folder. `path` is `notebook/page.md`. */
/** Where the local Mobius space's server is. `offline`: GitHub couldn't be reached, so try again later. */
export type SpaceStatus =
  | { state: 'idle' | 'starting' }
  | { state: 'downloading'; done: number; total: number }
  | { state: 'running'; url: string }
  | { state: 'failed'; message: string; offline: boolean };

/** A refused Passwords call; `locked` when no vault is open (it may have locked by itself). */
/** A vault on Passwords' list: where it is, and the key file it opens with too, if any (its file name; whether it is there now). */
export interface PasswordVaultRow { name: string; path: string; there: boolean; keyFile?: string | null; keyFileThere?: boolean | null; synced?: boolean }
export interface PasswordsFailure { ok: false; message: string; locked?: boolean }

/** Sync with a Mobius server (docs/design/mobius-server.md): Docs and Notes kept the same on every computer. */
export interface ServerSyncStatus {
  on: boolean;
  address?: string;
  paused?: boolean;
  state?: 'upToDate' | 'syncing' | 'offline' | 'error' | 'paused';
  message?: string | null;
  /** When the last round finished (ms). */
  lastSync?: number | null;
  /** Seconds until it tries again, while the server can't be reached. */
  retryIn?: number | null;
  /** The workspace folders it keeps in step. */
  folders: string[];
  /** Set when one switch keeps this person's computers in step, with no server set up by hand. */
  home?: ServerSyncHome | null;
}

/** A computer kept in step through this one. */
export interface HomeComputer {
  id: string;
  name: string;
  /** It is connected now; else when it was last (ms). */
  here: boolean;
  seen: number;
}

export interface ServerSyncHome {
  /** This is the computer the others are kept in step through. */
  first: boolean;
  /** What this computer, and the first one, are called. */
  me: string;
  name: string;
  /** The others (on the first computer only). */
  computers: HomeComputer[];
  /** Files changed here that wait for the first computer to be back. */
  waiting: number;
  /** The first computer took this one off its list, or turned the switch off. */
  over: 'removed' | 'ended' | null;
}

export interface ServerSyncFailure { ok: false; message: string }
export interface ServerTeamPerson {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'member';
  /** Set once one of their computers has signed in since sharing began: folders can be shared with them by name. */
  public?: string;
}

/** A group in a team: its people by account id. */
export interface ServerTeamGroup {
  id: string;
  name: string;
  members: string[];
}

/** The team a computer is signed in to; `link` is the team's address, for signing in on another computer. */
export interface ServerTeam {
  name: string;
  link: string;
  you: ServerTeamPerson;
}

/** A vault entry as the window is given it: never its password or one-time secret. */
/** One earlier version of a password entry, as the vault keeps it. */
export interface PasswordVersion { index: number; modified: string | null; title: string; username: string; url: string; hasPassword: boolean; /** Its password differs from the version after it. */ passwordChanged: boolean }
export interface PasswordListed {
  id: string;
  group: string | null;
  title: string;
  username: string;
  url: string;
  notes: string;
  tags: string[];
  hasPassword: boolean;
  hasOtp: boolean;
  modified: string | null;
  expires: string | null;
}

/** One entry in Passwords' security check: weak, how many other entries share its password, and how often it is in
 * known breaches (null until breaches are checked). */
export interface PasswordCheck { id: string; weak: boolean; reused: number; breached: number | null }

/** A password list read to bring in: which app made it, and its rows without their passwords (the first 500). */
export interface PasswordImportRead {
  ok: true;
  source: string;
  file: string;
  count: number;
  new: number;
  rows: { title: string; username: string; url: string; folder: string; hasPassword: boolean; hasOtp: boolean; already: boolean }[];
}
/** A calendar kept elsewhere: a subscribed link, or a CalDAV account (iCloud, Fastmail, Nextcloud). */
/** How a calendar sign-in in the browser ended. */
/** A Google or Microsoft account signed in to once, for several apps (Settings › Accounts). */
export interface Identity { /** "google" or "microsoft" for one signed in to here; any provider for one kept listed. */ provider: string; email: string }
/** How a sign-in for several apps ended: the apps that kept it, and why any did not. */
export type IdentitySignIn = { ok: true; account: { provider: 'google' | 'microsoft'; email: string; on: IdentityApp[]; off: { app: IdentityApp; why: string }[] } } | { ok: false; message: string };
/** The apps one Google or Microsoft sign-in can serve. Mail keeps app passwords; Teams keeps its own sign-in. */
export type IdentityApp = 'calendar' | 'files';

/** `cli`: the service's own app keeps the sign-in. `device`: a code entered on the service's site; Mobius keeps the token in the system secret store. */
export interface AccountInfo { id: string; name: string; note: string; active: boolean; kind?: 'cli' | 'browser'; models: Array<{ id: string; label: string }> }
/** A browser sign-in waiting for the person to finish it at `url`. */
export interface PendingSignIn { url: string; /** The code to enter on that page (a GitHub sign-in). */ code?: string | null }
export interface AccountStatus { installed: boolean; signedIn: boolean; version?: string | null; account?: string | null; hint?: string | null; active?: boolean; pending?: PendingSignIn | null; /** Where the plan's usage limits are seen and changed. */ manageUsage?: string }
/** How a connector's sign-in in the browser ended; once signed in, it has been started. */
export type ConnectorSignIn = { server: string; ok: true } | { server: string; ok: false; message: string };
export interface ConnectorStatus { running: string[]; failed: { server: string; error: string; /** It is at an address and needs the person to sign in. */ signIn?: boolean; /** That sign-in is open in the browser now. */ signingIn?: boolean }[]; problem: string | null; /** In mcp.json, not started yet: starts when Mobius opens again. */ waiting?: string[]; /** Started, but no longer in mcp.json: stops when Mobius opens again. */ leaving?: string[] }
/** A connector to add: a short name, the command that runs the MCP server, its arguments and its keys. */
export interface ConnectorDraft { name: string; command: string; args: string[]; env: Record<string, string> }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface AccountsBridge {
  /**
   * Files picked on Google Drive (Mobius asks only for the files people pick). `open` shows Google's picker in the
   * browser; the files picked are copied into the workspace and come back as `mobius:google-drive-changed` with
   * `opened` and `failed`. A copy saves back over its file unless the file changed on Drive since (`conflict`).
   */
  /** Settings › Accounts: one Google or Microsoft sign-in for several apps. Only the Tauri shell has it. */
  accounts?: {
    list(): Promise<Identity[]>;
    status(): Promise<Record<'google' | 'microsoft', { setUp: boolean; pending: string | null }>>;
    /** Starts one sign-in for `apps` and answers the page to open; how it ends comes to `onSignIn`. */
    signIn(request: { provider: 'google' | 'microsoft'; apps: IdentityApp[] }): Promise<{ url: string } | NotesFailure>;
    cancel(): Promise<{ ok: true }>;
    /** Keeps an account listed though no app uses it now. */
    remember(identity: Identity): Promise<{ ok: true }>;
    /** Stops listing it; each app's own part is removed by that app. */
    forget(identity: Identity): Promise<{ ok: true }>;
    onSignIn(listener: (done: IdentitySignIn) => void): () => void;
  };
  /**
   * The Passwords app: KeePass vaults kept outside the workspace, opened in the host. Entries come without their
   * passwords; `reveal` gives one when the person asks to see it, and `copy` puts one on the clipboard from the host.
   * Only the Tauri shell has it. Results are JSON as crates/mobius-host/src/passwords.rs makes them.
   */
  /**
   * Sync with a Mobius server the person runs. The vault key stays in the system's secret store; `setUp` without a
   * recovery key makes a new vault and answers its recovery key once. Only the Tauri shell has it.
   */
  serverSync?: {
    /** The tabs open on the person's other computers, from the last sync round, most recently changed first. */
    tabsElsewhere?(): Promise<TabsElsewhere[]>;
    status(): Promise<ServerSyncStatus>;
    setUp(address: string, invite: string | null, recovery: string | null): Promise<{ ok: true; recoveryKey: string | null; status: ServerSyncStatus } | ServerSyncFailure>;
    /** Turns on the switch: this computer runs the server the person's others are kept in step through. */
    keepInStep?(): Promise<ServerSyncStatus | ServerSyncFailure>;
    /** The name of the computer on this network that shows this code; null when none does. */
    findComputer?(code: string): Promise<{ name: string | null } | ServerSyncFailure>;
    /** Joins the computer that shows this code. */
    joinComputer?(code: string): Promise<ServerSyncStatus | ServerSyncFailure>;
    /** A one-time code for one more computer; `until` is when it stops working (ms). */
    computerCode?(): Promise<{ code: string; until: number } | ServerSyncFailure>;
    cancelComputerCode?(): Promise<{ ok: true } | ServerSyncFailure>;
    removeComputer?(id: string): Promise<ServerSyncStatus | ServerSyncFailure>;
    recoveryKey(): Promise<{ recoveryKey: string } | ServerSyncFailure>;
    /** A one-time code for adding another computer; `until` is when it stops working (ms). */
    pairCode(): Promise<{ code: string; until: number } | ServerSyncFailure>;
    pause(paused: boolean): Promise<ServerSyncStatus | ServerSyncFailure>;
    syncNow(): Promise<ServerSyncStatus | ServerSyncFailure>;
    turnOff(): Promise<ServerSyncStatus | ServerSyncFailure>;
    onChanged(listener: (status: ServerSyncStatus) => void): () => void;
    /** Folders shared by or with this person. */
    shares(): Promise<{ shares: SharedFolder[] } | ServerSyncFailure>;
    /** Shares a workspace folder (inside an app's folder): its own key, kept on this person's server. */
    shareFolder(folder: string): Promise<{ ok: true; id: string; folder: string } | ServerSyncFailure>;
    /** A link that lets one person in, once, for `days` days. `from` is the name they see the folder as shared by. */
    invite(id: string, role: 'edit' | 'read', from: string, name?: string): Promise<{ link: string; member: string; days: number } | ServerSyncFailure>;
    /** What the owner calls a member ('' forgets it). Kept in the owner's own vault, never on the server. */
    nameMember?(id: string, member: string, name: string): Promise<{ ok: true } | ServerSyncFailure>;
    /** Joins a folder from a link; it goes in `place` (such as `docs`) under its own name. */
    accept(link: string, place: string): Promise<{ ok: true; id: string; folder: string } | ServerSyncFailure>;
    members(id: string): Promise<{ members: SharedFolderMember[] } | ServerSyncFailure>;
    removeMember(id: string, member: string): Promise<{ ok: true } | ServerSyncFailure>;
    /** After removing someone: the folder moves to a new key (and a new id, answered); the others follow by themselves. Owner only. */
    changeKey?(id: string): Promise<{ ok: true; id: string } | ServerSyncFailure>;
    /** Leaves a folder shared with this person, or stops sharing one of theirs. The files stay. */
    leave(id: string): Promise<{ ok: true } | ServerSyncFailure>;
    /** Tells the others in a shared folder where this person is in a file: `path` in the workspace, `from`/`to` offsets in its text. */
    present?(path: string, from: number, to: number, name: string, place?: string): Promise<{ shared: boolean } | ServerSyncFailure>;
    /** Someone else moved their cursor in a shared folder. */
    onPresence?(listener: (someone: SharedPresence) => void): () => void;
    /** A file's earlier versions in a shared folder, newest first. Kept on the folder's server, sealed. */
    versions?(path: string): Promise<{ versions: SharedFileVersion[] } | ServerSyncFailure>;
    /** What a file in a shared folder was at version `n` (Markdown, text and app JSON files keep versions). */
    version?(path: string, n: number): Promise<{ text: string } | ServerSyncFailure>;
    /** Puts the file back to version `n` (a checkpoint first); everyone in the folder gets it. Not for viewers. */
    restoreVersion?(path: string, n: number): Promise<{ ok: true } | ServerSyncFailure>;
    /** What changed lately in a shared folder (`folder` is the shared folder's own path): newest first, since `since` (ms). */
    activity?(folder: string, since: number): Promise<{ activity: SharedFolderActivity[] } | ServerSyncFailure>;
    /** The team this computer is signed in to on its Mobius server, or null. */
    team?(): Promise<{ team: ServerTeam | null } | ServerSyncFailure>;
    /** Makes a team on a Mobius server (its invite code when it has one), this person as its admin. Turns sync on when it was off. */
    makeTeam?(server: string, invite: string | null, team: string, name: string, email: string, password: string): Promise<{ team: ServerTeam } | ServerSyncFailure>;
    /** Joins a team from an admin's invitation link (`https://server/team/<id>#<code>`). */
    joinTeam?(link: string, name: string, email: string, password: string): Promise<{ team: ServerTeam } | ServerSyncFailure>;
    /** Signs this computer in with email and password; the person's files come with it. `link` is the team's address. */
    signInTeam?(link: string, email: string, password: string): Promise<{ team: ServerTeam } | ServerSyncFailure>;
    /** An invitation link for one more person (admins). */
    teamInvite?(role: 'admin' | 'member'): Promise<{ link: string; days: number } | ServerSyncFailure>;
    teamPeople?(): Promise<{ people: ServerTeamPerson[] } | ServerSyncFailure>;
    /** The job list (docs/design/mobius-job-runner.md): jobs for the person's runner, newest first. */
    jobs?(): Promise<{ jobs: AgentJob[]; runsHere: boolean } | ServerSyncFailure>;
    /** Sends a job to the runner; `app` is the app it is about (its folder name, such as docs). */
    addJob?(ask: string, app?: string | null): Promise<{ ok: true; id: string } | ServerSyncFailure>;
    keepJob?(id: string): Promise<{ ok: true } | ServerSyncFailure>;
    /** Throws away what a job changed: the runner puts the files back. */
    discardJob?(id: string): Promise<{ ok: true } | ServerSyncFailure>;
    teamRemove?(id: string): Promise<{ ok: true } | ServerSyncFailure>;
    teamRole?(id: string, role: 'admin' | 'member'): Promise<{ ok: true } | ServerSyncFailure>;
    /** Signs this computer out of its team; sync stays on with the person's files. */
    teamSignOut?(): Promise<{ ok: true } | ServerSyncFailure>;
    /** Shares a folder this person owns with someone in their team by name: it reaches each of their computers at its next sync, no link. */
    teamShare?(id: string, person: string, role: 'edit' | 'read'): Promise<{ ok: true; member: string } | ServerSyncFailure>;
    /** The team's groups, with their people's account ids. */
    teamGroups?(): Promise<{ groups: ServerTeamGroup[] } | ServerSyncFailure>;
    /** Admins: make a group, delete one, put someone in or take them out. */
    teamMakeGroup?(name: string): Promise<{ ok: true; id: string } | ServerSyncFailure>;
    teamDeleteGroup?(id: string): Promise<{ ok: true } | ServerSyncFailure>;
    teamGroupSet?(group: string, person: string, inside: boolean): Promise<{ ok: true } | ServerSyncFailure>;
    /** Shares a folder this person owns with a group (`role`), or with null stops; its people follow the group. */
    teamShareGroup?(id: string, group: string, role: 'edit' | 'read' | null): Promise<{ ok: true } | ServerSyncFailure>;
  };
  passwords?: {
    vaults(): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    /** With `withKeyFile`, the person says where a new key file goes; the vault then opens only with both. */
    create(name: string, password: string, withKeyFile?: boolean): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    addVault(): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | { ok: false; cancelled: true } | PasswordsFailure>;
    forget(index: number): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    /** The key file a vault opens with, from the person's pick (any file). */
    chooseKeyFile?(index: number): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | { ok: false; cancelled: true } | PasswordsFailure>;
    /** The vault opens with its password alone again. */
    forgetKeyFile?(index: number): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    /** Moves the vault into the workspace's synced folder, so it reaches the person's other computers. */
    syncVault?(index: number): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    unlock(index: number, password: string): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    lock(): Promise<unknown>;
    list(): Promise<{ name: string; groups: { id: string; name: string; parent: string | null }[]; entries: PasswordListed[] } | PasswordsFailure>;
    reveal(id: string): Promise<{ password: string } | PasswordsFailure>;
    otp(id: string): Promise<{ code: string; left: number; period: number } | PasswordsFailure>;
    /** An entry's earlier versions, newest first (KeePass keeps one on each change). Never a password. */
    history?(id: string): Promise<{ ok: true; versions: PasswordVersion[] } | PasswordsFailure>;
    /** An earlier version's password, by its `index`, when the person asks to see it. */
    revealOld?(id: string, index: number): Promise<{ password: string } | PasswordsFailure>;
    copy(id: string, field: 'password' | 'username' | 'otp'): Promise<{ ok: boolean; clearsIn?: number; message?: string }>;
    save(entry: Record<string, unknown>): Promise<{ ok: true; id: string } | PasswordsFailure>;
    /** Into the vault's recycle bin (binned true), or for good when it was in the bin already. */
    remove(id: string): Promise<{ ok: true; binned?: boolean } | PasswordsFailure>;
    /** The recycle bin's entries, newest first, with the group each came from. */
    bin?(): Promise<{ entries: { id: string; title: string; username: string; url: string; from: string | null }[] } | PasswordsFailure>;
    restore?(id: string): Promise<{ ok: true } | PasswordsFailure>;
    emptyBin?(): Promise<{ ok: true; removed: number } | PasswordsFailure>;
    /** The security check, worked out in the host: weak and reused passwords, and (breaches true, when the person asks)
     * how often each is in known breaches, by k-anonymity lookups. Never a password. */
    check?(breaches: boolean): Promise<{ ok: true; breaches: boolean; entries: PasswordCheck[] } | PasswordsFailure>;
    addGroup(name: string, parent: string | null): Promise<{ ok: true; id: string } | PasswordsFailure>;
    setLockMinutes(minutes: number): Promise<unknown>;
    showFile(index: number): Promise<unknown>;
    /** Asks the person for a list another password manager exported (CSV) and reads it in the host: what it holds, never a password. */
    importRead(): Promise<PasswordImportRead | { ok: false; cancelled: true } | PasswordsFailure>;
    /** Brings the list just read into the open vault, in a new group "From <app>". */
    importApply(): Promise<{ ok: true; added: number; group: string; codesLeftOut: number } | PasswordsFailure>;
    importCancel(): Promise<unknown>;
    /** Deletes the list just brought in (it holds every password in plain text). */
    removeList(): Promise<{ ok: true } | PasswordsFailure>;
    /** The open vault's entries for the page a Browser tab shows (its own site, https only): never their passwords. */
    forPage(tab: string): Promise<{ ok: true; entries: { id: string; title: string; username: string }[] }>;
    /** Fills an entry's user name and password into the tab's sign-in form, from the host. Does not submit. */
    fill(tab: string, id: string): Promise<{ ok: true; filled: string } | PasswordsFailure>;
    onOpened(listener: () => void): () => void;
    onLocked(listener: (change: { by: string }) => void): () => void;
  };
}
