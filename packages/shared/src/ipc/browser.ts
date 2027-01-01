/** The Browser: tabs, history, bookmarks, downloads, extensions and what sites ask for. */
import { resolveAddress } from '../address';
import type { ConnectorDraft, ConnectorSignIn, ConnectorStatus } from './accounts';
import type { AgentFailure, AgentResult } from './agent';
import { isObject } from './checks';

export interface BrowserTabState {
  id: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  active: boolean;
  /** The page's icon as a data address, when it has one. */
  icon: string | null;
  /** Pinned tabs stay at the front of the list. Only the Tauri shell has pinning. */
  pinned?: boolean;
  /** Who is using the tab while a task runs: Mobius reading it, Mobius driving it, or you after taking over. None: yours, as usual. */
  driver?: 'reading' | 'mobius' | 'yours' | null;
  /** How much the page is scaled (1 is its own size). Only the Tauri shell sets it. */
  zoom?: number;
  /** The page is playing sound. No engine reports it yet, so it is always false. */
  audible?: boolean;
  /** The person silenced the page. */
  muted?: boolean;
  /** The screen the page is told it has (Code's Preview); null or absent, its own. */
  emulation?: BrowserEmulation | null;
  /** A private tab (see `openPrivate`). */
  private?: boolean;
  /** Its page was let go after a long time out of sight; it loads again when the tab is shown. */
  resting?: boolean;
}

/** Another screen for a page: its width in CSS pixels (200 to 3840) and what `prefers-color-scheme` answers. Only
 * Chromium (Windows) applies it to the page; elsewhere the tab keeps it and the page is unchanged. */
export interface BrowserEmulation {
  width?: number | null;
  colorScheme?: 'light' | 'dark' | null;
}

export interface SavedServer {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  hasKey: boolean;
}

export interface BrowserState {
  tabs: BrowserTabState[];
  activeId: string | null;
  /** Split view: the tab showing beside the first, or null. Only the Tauri shell sets it. */
  beside?: string | null;
  /** Split view: which tab is in which place. The active tab is one of the two (the page clicked last); the places stay put. */
  split?: { first: string; second: string } | null;
  /** Peek: the page open over the others for a look, which is not one of the tabs. Only the Tauri shell sets it. */
  peek?: { url: string; title: string; loading: boolean } | null;
}

export interface FindRequest { tabId: string; text: string; forward: boolean; again: boolean }
/** How a search in the page is going: which match is shown, out of how many. */
export interface FindResult { tabId: string; active: number; matches: number }

export type NavigateOutcome = 'navigated' | 'ask' | 'blocked' | 'empty';

/** A Chrome extension installed in the browser. */
export interface BrowserExtension {
  id: string;
  name: string;
  version: string;
  /** Its toolbar picture as a data: URL. */
  icon?: string;
  /** The page its toolbar button opens (chrome-extension://…); none when the button does something else. */
  popup?: string;
}

export interface HistoryEntry {
  url: string;
  title: string;
  /** Milliseconds since 1970. */
  visited: number;
}

/** What a page may ask to use. */
export type SitePermissionKind = 'camera' | 'microphone' | 'screen' | 'location' | 'notifications';

/** The Browser's own settings. */
export interface BrowserSettings {
  blockThirdPartyCookies: boolean;
  /** Adverts and trackers in pages are not loaded. */
  blockAds: boolean;
  /** Sites where they are loaded all the same, by registered name (`news.example`). */
  adsAllowedOn: string[];
  httpsOnly: boolean;
  clearOnExit: boolean;
  /** Null for the computer's Downloads folder. */
  downloadFolder: string | null;
  askWhereToSave: boolean;
  /** 1 is 100%; one of BROWSER_ZOOMS. */
  defaultZoom: number;
  spellcheck: boolean;
  /** BCP 47 tags (`en-US`); empty for the system's language. */
  spellcheckLanguages: string[];
  /** Pages out of sight for two hours give their memory back until their tab is shown again. */
  restTabs: boolean;
}

/** Ads and trackers on the page a tab shows. */
export interface AdBlocking {
  on: boolean;
  /** The page's site (`news.example`); null for a page that is not on the web. */
  site: string | null;
  /** The person allowed them on this site. */
  offHere: boolean;
  /** How many the page tried to load. */
  blocked: number;
  /** The lists of what to block are here. Until then everything loads. */
  ready: boolean;
  /** Why a list could not be fetched; a list kept from before goes on working. */
  problem: string | null;
}

/** The page zooms offered as the default, as Chrome offers them. */
export const BROWSER_ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;

/** A page waiting for the person to allow or refuse what it asked for. */
export interface SitePermissionAsk {
  id: number;
  tabId: string;
  /** The site, as scheme://host[:port]. */
  origin: string;
  kinds: SitePermissionKind[];
}

/** A page waiting for the person to answer a box of its own, shown in the Browser's strip instead of Chromium's. */
/** A web page's right-click menu: Chromium's items for what was clicked, at the page's point (CSS pixels). */
export interface PageMenu {
  id: number;
  tabId: string;
  x: number;
  y: number;
  /** Words of the page are selected, so the menu has what can be done with them too. */
  selected?: boolean;
  items: Array<{ command: number; label: string; enabled: boolean; checked: boolean; separated: boolean }>;
}

export interface PageAsk {
  id: number;
  tabId: string;
  kind: 'alert' | 'confirm' | 'prompt' | 'leave' | 'signIn';
  /** Who asks, as a person reads it: the page's host (and port), or a proxy's. */
  site: string;
  /** The page's own words, or a sign-in's realm. */
  message: string;
  /** A prompt's starting text. */
  default?: string;
  /** Leave: the page is being reloaded, not left. */
  reload?: boolean;
  /** Sign in: a proxy asks, not the site. */
  proxy?: boolean;
  /** Sign in over plain http: the password travels unencrypted. */
  insecure?: boolean;
}

/** A site's kept choices: allowed (true) or not, per kind. */
export interface SitePermissionKept {
  origin: string;
  kinds: Partial<Record<SitePermissionKind, boolean>>;
}

/** Another browser on this computer, and its profiles that have bookmarks or history. */
/** The tabs open on another of the person's computers, as their Mobius server last carried them. */
export interface TabsElsewhere { device: string; name: string; at: number; tabs: { url: string; title: string }[] }

export interface ImportSource {
  id: string;
  name: string;
  /** `extensions`: ones added from the Chrome Web Store, to add again from the same page. */
  profiles: { folder: string; name: string; bookmarks: boolean; history: boolean; search?: boolean; tabs?: boolean; extensions?: { id: string; name: string; enabled: boolean }[] }[];
}

/** A search engine from the other browser, with `{query}` where the words go; `keyword` is what is typed before them there. */
export interface ImportedSearchEngine { name: string; keyword: string; url: string; default: boolean }
/** A tab the other browser had open, window by window (`window` counts from 0). */
export interface ImportedTab { url: string; title: string; pinned: boolean; window: number }

/** How many new pages came over; `found` is how many the other browser had. A part that failed is in `problems`. */
export type ImportResult =
  | { ok: true; bookmarks?: number; history?: number; found?: { bookmarks?: number; history?: number }; search?: ImportedSearchEngine[]; tabs?: ImportedTab[]; problems?: string[] }
  | { ok: false; message: string };

export interface BookmarkEntry {
  url: string;
  title: string;
  /** Milliseconds since 1970. */
  added: number;
  /** Its folder as a path ("Bookmarks bar/Work"); none for Other bookmarks. */
  folder?: string;
  /** Its place in its folder, lowest first. */
  order?: number;
}

export interface HistoryView {
  enabled: boolean;
  entries: HistoryEntry[];
}

export interface DownloadEntry {
  id: string;
  name: string;
  state: 'downloading' | 'done' | 'failed' | 'cancelled';
  received: number;
  /** 0 when the page did not say how big the file is. */
  total: number;
  /** A file that can run a program: it is saved but never opened from here. */
  risky: boolean;
}

export function parseTabId(value: unknown): string | null {
  return typeof value === 'string' && /^tab-[a-z0-9]{1,32}$/.test(value) ? value : null;
}

export function parseNavigateRequest(value: unknown): { tabId: string; url: string } | null {
  if (!value || typeof value !== 'object') return null;
  const { tabId, input } = value as Record<string, unknown>;
  const id = parseTabId(tabId);
  if (!id || typeof input !== 'string') return null;
  const result = resolveAddress(input);
  return result.kind === 'url' ? { tabId: id, url: result.url } : null;
}

export function parseFindRequest(value: unknown): FindRequest | null {
  if (!isObject(value)) return null;
  const tabId = parseTabId(value.tabId);
  if (!tabId || typeof value.text !== 'string' || value.text.length === 0 || value.text.length > 200) return null;
  if ((value.forward !== undefined && typeof value.forward !== 'boolean') || (value.again !== undefined && typeof value.again !== 'boolean')) return null;
  return { tabId, text: value.text, forward: value.forward ?? true, again: value.again ?? false };
}

export function parseDownloadId(value: unknown): string | null {
  return typeof value === 'string' && /^dl-[0-9]{1,9}$/.test(value) ? value : null;
}

export function parseHistoryQuery(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, 200) : '';
}

export function parseHistoryUrl(value: unknown): string | null {
  return typeof value === 'string' && value.length <= 2048 ? value : null;
}

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface BrowserBridge {
  /** Requests to make at a time of day, on chosen days. Each run is a new conversation. */
  /** Sign in once per task: the sites a conversation's task is signed in to. Only the Tauri shell has it. */
  signins?: {
    list(conversation: string): Promise<{ ok: true; sites: string[] } | AgentFailure>;
    /** The person signed in to `site` for this task. */
    signedIn(conversation: string, site: string): Promise<{ ok: true; sites: string[] } | AgentFailure>;
    /** Sign out now. */
    signOut(conversation: string, site: string): Promise<{ ok: true; sites: string[] } | AgentFailure>;
    /** A page Mobius drives asks for a sign-in this task has not made. */
    onNeeded(listener: (needed: { conversation: string; site: string; tab: string }) => void): () => void;
    onChanged(listener: (change: { conversation: string }) => void): () => void;
  };
  /**
   * What web pages may use (camera, microphone, screen, location, notifications), per site. A page that asks waits for
   * the person's answer on the Browser's strip unless they chose for its site before. Only the Tauri shell has it.
   */
  sitePermissions?: {
    /** Requests waiting for an answer, oldest first. */
    waiting(): Promise<SitePermissionAsk[]>;
    /** Answers request `id`: allowed or not, and kept for the site on every visit or only this time. */
    answer(id: number, allow: boolean, keep: boolean): Promise<boolean>;
    /** Sites with a kept choice. */
    list(): Promise<SitePermissionKept[]>;
    /** Forgets what was kept for a site: its pages ask again. */
    forget(origin: string): Promise<boolean>;
    onWaiting(listener: (waiting: SitePermissionAsk[]) => void): () => void;
    onKept(listener: (kept: SitePermissionKept[]) => void): () => void;
    /** What pages ask in a box of their own (alert, confirm, prompt, leave this page, sign in), oldest first. */
    pageAsks?(): Promise<PageAsk[]>;
    /**
     * Answers page ask `id`: `ok` is OK, Leave or Sign in. `quiet` stops the page's further alerts, confirms and prompts
     * from asking until its tab leaves the site.
     */
    answerPage?(id: number, ok: boolean, reply?: { text?: string; user?: string; password?: string; quiet?: boolean }): Promise<boolean>;
    onPageAsks?(listener: (waiting: PageAsk[]) => void): () => void;
    /** A web page's right-click menu, shown as Mobius's own (Chromium only): the one open now, or null. */
    pageMenu?(): Promise<PageMenu | null>;
    /** Runs the item picked (by its command), or closes the menu unpicked with null. */
    answerMenu?(id: number, command: number | null): Promise<boolean>;
    onPageMenu?(listener: (menu: PageMenu | null) => void): () => void;
  };
  /** The Browser's own settings (Settings › Browser): privacy, downloads, page zoom and spelling. Only the Tauri shell has it. */
  browserSettings?: {
    get(): Promise<BrowserSettings>;
    /** Changes the fields given; the whole change is refused if one is wrong. Resolves with the settings after it. */
    set(patch: Partial<BrowserSettings>): Promise<BrowserSettings>;
    /** The system's folder picker, for where downloads go. Null when cancelled. */
    chooseFolder(): Promise<string | null>;
    /** Clear browsing data now: cookies and site data, cached files, the pages visited. */
    clear(what: { cookies?: boolean; cache?: boolean; history?: boolean }): Promise<boolean>;
    /** Ads and trackers on the page a tab shows. */
    blocking?(tabId: string): Promise<AdBlocking>;
    /** Blocks them on that page's site, or lets them load there (said in a private tab, it is not written down). The page has to be loaded again. */
    blockHere?(tabId: string, block: boolean): Promise<AdBlocking>;
    onChange(listener: (settings: BrowserSettings) => void): () => void;
  };
  bookmarks: {
    /** Saved pages, newest first. An empty query lists them all. */
    get(query: string): Promise<BookmarkEntry[]>;
    /** Save the open page, or remove it if it is saved. Resolves with whether it is saved afterwards. */
    toggle(): Promise<boolean>;
    remove(url: string): void;
    /** Folders holding a bookmark (paths, "Bookmarks bar/Work"), and the bar always. */
    folders?(): Promise<string[]>;
    /** Puts a saved page in a folder ('' for none), before another page there or at the end. */
    place?(url: string, folder: string, before?: string | null): Promise<boolean>;
    rename?(url: string, title: string): Promise<boolean>;
    /** Renames or moves a folder with what is inside it. Resolves with how many pages moved. */
    renameFolder?(from: string, to: string): Promise<number>;
    /** Removes a folder, its folders and their pages. Resolves with how many pages went. */
    removeFolder?(folder: string): Promise<number>;
    onChanged(listener: () => void): () => void;
    /** Settings > Browser: the other browsers on this computer (Chrome, Edge, Brave) with profiles to bring over. */
    importSources?(): Promise<ImportSource[]>;
    /** Adds the profile's bookmarks and/or history. Pages already in Mobius stay as they are. */
    importFrom?(browser: string, profile: string, what: { bookmarks: boolean; history: boolean; search?: boolean; tabs?: boolean }): Promise<ImportResult>;
  };
  /** Only the desktop app: what extends Mobius. */
  extensions?: {
    /** The MCP servers from mcp.json: which run, which did not start and why. */
    connectors(): Promise<ConnectorStatus>;
    /** Abilities › Add a Connector: written to mcp.json and started at once; `started` says whether it started. */
    addConnector?(draft: ConnectorDraft): Promise<AgentResult<{ status: ConnectorStatus; started?: boolean }>>;
    /** Start a connector from mcp.json now, or start a running one again. A failure still answers with the status. */
    startConnector?(name: string): Promise<AgentResult<{ status: ConnectorStatus }> & { status?: ConnectorStatus }>;
    /** Take a connector out of mcp.json; a running one stops at once. */
    removeConnector?(name: string): Promise<AgentResult<{ status: ConnectorStatus; /** Its entry as it was, for Undo. */ removed?: { command?: string; url?: string; args?: string[]; env?: Record<string, string> } }>>;
    /** Sign in to a connector at an address that asked for it: open `url` in the browser. How it ends arrives on `onSignIn`. */
    connectorSignIn?(name: string): Promise<AgentResult<{ url: string; status: ConnectorStatus }>>;
    connectorSignInCancel?(name: string): Promise<AgentResult>;
    onSignIn?(listener: (done: ConnectorSignIn) => void): () => void;
  };
  history: {
    /** Newest first; an empty query lists everything recent. */
    get(query: string): Promise<HistoryView>;
    remove(url: string): void;
    clear(): void;
    setEnabled(enabled: boolean): void;
    onChanged(listener: () => void): () => void;
  };
  downloads: {
    get(): Promise<DownloadEntry[]>;
    cancel(id: string): void;
    open(id: string): void;
    show(id: string): void;
    clear(): void;
    onState(listener: (entries: DownloadEntry[]) => void): () => void;
  };
  browser: {
    open(input?: string): Promise<string | null>;
    activate(tabId: string): void;
    close(tabId: string): void;
    navigate(tabId: string, input: string): Promise<NavigateOutcome>;
    back(tabId: string): void;
    forward(tabId: string): void;
    reload(tabId: string): void;
    find(request: { tabId: string; text: string; forward?: boolean; again?: boolean }): void;
    stopFind(tabId: string): void;
    onFound(listener: (result: FindResult) => void): () => void;
    /** A picture of the page that is showing, so something can be drawn over it while the page is hidden. Null when it cannot be taken. */
    snapshot(): Promise<string | null>;
    getState(): Promise<BrowserState>;
    onState(listener: (state: BrowserState) => void): () => void;
    /** Only the Tauri shell provides these four; the interface offers them when they are there. */
    reopenClosed?(): Promise<string | null>;
    /** Opens a private tab (Ctrl+Shift+N): nothing it visits is remembered, and its cookies and storage stay apart from
     * the other tabs, in memory only, until the last private tab closes. Its tab id, or null where the engine has none. */
    openPrivate?(url?: string): Promise<string | null>;
    duplicate?(tabId: string): Promise<string | null>;
    /** Opens the tab's page in the browser the computer uses for links (web addresses only). */
    openElsewhere?(tabId: string): Promise<{ ok: boolean; message?: string }>;
    /** Open a workspace web page (a path under pages/) in a new tab, at the address the shell serves it on. Its tab id, or null. */
    openPage?(path: string): Promise<string | null>;
    pin?(tabId: string, pinned: boolean): void;
    moveTab?(tabId: string, index: number): void;
    /** Split view: show this tab beside the active one; null ends the split. Activating a tab outside the split ends it too. */
    showBeside?(tabId: string | null): void;
    /** Scale a tab's page (1 is its own size); the shell keeps it within 0.25 to 5. Remembering it per site is the window's. */
    setZoom?(tabId: string, factor: number): void;
    /** Silence a tab's page, or let it be heard again. */
    mute?(tabId: string, muted: boolean): void;
    /** Tell a tab's page it is shown on another screen (a width, light or dark); `{}` gives it back its own. It stays as
     * the page navigates and reloads. */
    emulate?(tabId: string, emulation: BrowserEmulation): void;
    /** Peek: open a web address over the pages for a look (again: the same peek goes there), or close it with null. Escape in the peek closes it too. */
    peek?(url: string | null): void;
    /** Keep the peek as a tab next to the active one, and make it active. Its id, or null with no peek. */
    keepPeek?(): Promise<string | null>;
    /** Open the computer's print dialog for a tab's page. False when it cannot be printed here. */
    print?(tabId: string): Promise<boolean>;
    /** Keep a tab's page as a PDF in Exports in the workspace (named after its title): its path there. */
    savePdf?(tabId: string): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
    /** Keep a picture of what a tab's page shows as a PNG in Exports: its path there. */
    capture?(tabId: string): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
    /** The Chrome extensions installed in the browser (Chromium only; none on the system web view), for the toolbar. */
    extensions?(): Promise<BrowserExtension[]>;
    /** Open an extension's popup for a tab's page, below its button (`at`, in window points). False when it cannot. */
    openExtension?(tabId: string, extensionId: string, at: { x: number; y: number; width: number; height: number }): Promise<boolean>;
    /** Opens Chromium's own page for an installed extension (its permissions, site access, and Remove) in a window of
     * its own. False when it is not installed or the engine has no such page. */
    manageExtension?(extensionId: string): Promise<boolean>;
    /** Extensions were added, removed, turned on or off (in Chromium's own windows): ask `extensions` again. */
    onExtensionsChanged?(listener: () => void): () => void;
  };
}
