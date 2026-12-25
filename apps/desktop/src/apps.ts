export type AppId = 'browser' | 'agent' | 'code' | 'design' | 'photo' | 'canvas' | 'studio' | 'video' | 'recorder' | 'skills' | 'docs' | 'sheets' | 'slides' | 'mail' | 'notes' | 'board' | 'publish' | 'motion' | 'cad' | 'scene' | 'rooms' | 'circuits' | 'play' | 'notebook' | 'money' | 'forms' | 'cards' | 'type' | 'pdf' | 'contacts' | 'media' | 'passwords' | 'research' | 'reader' | 'database' | 'terminal' | 'tasks' | 'calendar' | 'files' | 'wiki' | 'views' | 'messages';

/** The seven groups apps are listed in, in this order, and Mobius itself: what everyone uses first, then by the kind of work. Which apps suit a line of work, from any group, is in fields.ts. */
export type AppGroup = 'Assistant' | 'Communication' | 'Essentials' | 'Business' | 'Engineering and architecture' | 'Software and data' | 'Design and art' | 'Film and music';
export const APP_GROUPS: readonly AppGroup[] = ['Assistant', 'Communication', 'Essentials', 'Business', 'Engineering and architecture', 'Software and data', 'Design and art', 'Film and music'];

export interface AppInfo { id: AppId; name: string; available: boolean; group: AppGroup; /** One of Mobius's own apps: opened from Mobius's apps in the switcher, not the app list. */ own?: boolean; /** Other words it is found by. */ also?: string; /** Folded into another app as one of its modes (Reader is the Browser's reader mode): not listed as an app of its own, and there whenever that app is. */ modeOf?: AppId }

/** Every application Mobius will have. Only the ones marked available can be opened. */
export const APPS: readonly AppInfo[] = [
  { id: 'agent', name: 'Agent', available: true, group: 'Assistant' },
  { id: 'skills', name: 'Store', available: true, group: 'Assistant', own: true, also: 'Abilities Extensions Add apps Skills Connectors Plugins Catalog Updates MCP Tools' },
  { id: 'mail', name: 'Mail', available: true, group: 'Communication' },
  { id: 'calendar', name: 'Calendar', available: true, group: 'Communication' },
  { id: 'messages', name: 'Messages', available: true, group: 'Communication', also: 'Chat Slack Matrix Teams Telegram Channels' },
  { id: 'contacts', name: 'Contacts', available: true, group: 'Communication', also: 'People Address book Phone book vCard VCF CardDAV Birthdays Friends Family Groups Duplicates Merge Rolodex' },
  { id: 'tasks', name: 'Tasks', available: true, group: 'Essentials' },
  { id: 'notes', name: 'Notes', available: true, group: 'Essentials' },
  { id: 'cards', name: 'Cards', available: true, group: 'Essentials', modeOf: 'notes', also: 'Flashcards Flash cards Spaced repetition Anki Quizlet RemNote Study Learn Memorise Memorize Cloze Revision FSRS' },
  { id: 'wiki', name: 'Knowledge', available: true, group: 'Essentials', modeOf: 'notes', also: 'Wiki Pages Graph Links Encyclopedia' },
  { id: 'files', name: 'Files', available: true, group: 'Essentials', also: 'Drive Made by Mobius Artifacts' },
  { id: 'browser', name: 'Browser', available: true, group: 'Essentials' },
  { id: 'reader', name: 'Reader', available: true, group: 'Essentials', modeOf: 'browser', also: 'Read later Reading list Articles' },
  { id: 'passwords', name: 'Passwords', available: true, group: 'Essentials', also: 'Password manager Vault Logins Keychain KeePass KeePassXC 1Password Bitwarden LastPass Dashlane Two-factor 2FA TOTP One-time codes Authenticator Secrets' },
  { id: 'media', name: 'Media', available: true, group: 'Essentials', also: 'Films Movies TV Shows Music Songs Albums Podcasts Audiobooks Player Library Plex Jellyfin Kodi VLC iTunes Apple Music Spotify Pocket Casts Overcast Audible Playlists Watch Listen' },
  { id: 'docs', name: 'Docs', available: true, group: 'Business' },
  { id: 'research', name: 'Research', available: true, group: 'Business', modeOf: 'docs', also: 'Deep research Reports Sources' },
  { id: 'pdf', name: 'PDF', available: true, group: 'Business', modeOf: 'docs', also: 'PDFs Acrobat Adobe Reader Preview Sign Signature Fill form Forms Annotate Highlight Merge Combine Pages Rotate Extract Foxit' },
  { id: 'publish', name: 'Page layout', available: true, group: 'Business', modeOf: 'docs', also: 'Publish Layout InDesign Publisher Brochure Flyer Zine Magazine Newsletter Booklet Poster Print PDF' },
  { id: 'sheets', name: 'Sheets', available: true, group: 'Business' },
  { id: 'slides', name: 'Slides', available: true, group: 'Business' },
  { id: 'board', name: 'Whiteboard', available: true, group: 'Business', also: 'Board Boards Stickies Sticky notes Diagram Mind map' },
  { id: 'money', name: 'Money', available: true, group: 'Business', also: 'Budget Budgeting Finance Spending Bank Transactions Subscriptions YNAB Mint Quicken Actual Firefly Accounts' },
  { id: 'cad', name: 'CAD', available: true, group: 'Engineering and architecture', also: 'Model 3D CAD Part Parts Solid Print 3D print STL 3MF OBJ Fusion SolidWorks OpenSCAD Tinkercad Mesh' },
  { id: 'circuits', name: 'Circuits', available: true, group: 'Engineering and architecture', also: 'Electronics Schematic Circuit diagram Simulator Resistor LED Arduino KiCad Fritzing Tinkercad SPICE LTspice Falstad EveryCircuit Multisim Eagle' },
  { id: 'rooms', name: 'Rooms', available: true, group: 'Engineering and architecture', also: 'Home House Flat Apartment Floor plan Plan Interior Rooms Walls Doors Windows Architecture SketchUp Planner 5D Sweet Home 3D' },
  { id: 'code', name: 'Code', available: true, group: 'Software and data' },
  { id: 'notebook', name: 'Notebook', available: true, group: 'Software and data', modeOf: 'code', also: 'Jupyter Notebooks ipynb Python JavaScript SQL Data Analysis Charts Pandas Hex Observable Deepnote Colab' },
  { id: 'terminal', name: 'Terminal', available: true, group: 'Software and data', modeOf: 'code', also: 'Shell Command line Console' },
  { id: 'database', name: 'Database', available: true, group: 'Software and data' },
  { id: 'forms', name: 'Forms', available: true, group: 'Software and data', modeOf: 'database', also: 'Survey Surveys Questionnaire Quiz Sign-up Signup Checklist Inspection Intake Poll Google Forms Typeform Microsoft Forms Jotform' },
  { id: 'views', name: 'Dashboards', available: true, group: 'Software and data', modeOf: 'database', also: 'Dashboard Views Live view Overview Widgets Tiles' },
  { id: 'design', name: 'Design', available: true, group: 'Design and art' },
  { id: 'type', name: 'Type', available: true, group: 'Design and art', modeOf: 'design', also: 'Fonts Font editor Typeface Typography Glyphs Lettering Kerning TrueType TTF OTF UFO Glyphs app FontLab FontForge RoboFont' },
  { id: 'photo', name: 'Photo', available: true, group: 'Design and art' },
  { id: 'canvas', name: 'Paint', available: true, group: 'Design and art', also: 'Canvas Draw Drawing Painting Sketch Brushes Layers Pixels Retouch Photoshop Procreate' },
  { id: 'scene', name: '3D', available: true, group: 'Design and art', also: 'Scene Blender Render Objects Materials Lights Camera glTF GLB Mesh Sculpt Animation Maya Cinema 4D' },
  { id: 'play', name: 'Play', available: true, group: 'Design and art', also: 'Games Game engine Game maker Unreal Unity Godot Roblox GameMaker Construct Scratch Platformer Level Play' },
  { id: 'video', name: 'Video', available: true, group: 'Film and music' },
  { id: 'motion', name: 'Motion', available: true, group: 'Film and music', modeOf: 'video', also: 'Animation Animate Motion graphics After Effects Keyframes Timeline Titles Lottie Logo sting Explainer' },
  { id: 'studio', name: 'Music', available: true, group: 'Film and music', also: 'Studio songs' },
  { id: 'recorder', name: 'Recorder', available: true, group: 'Film and music', also: 'Record Screen recording Screen recorder Screenshot Screenshots Capture Snip Webcam Camera Voice memo Voice recorder Dictaphone Markup Annotate Loom Shottr Screen Studio CleanShot OBS Snipping Tool ShareX' },
];

/**
 * Pro apps start in compact density (Instrument, docs/design/instrument.md: "Pro apps (Music, Video, Code, Database,
 * Sheets) default to compact"). Daily apps follow the Density setting, which is comfortable unless changed.
 */
export const COMPACT_APPS: ReadonlySet<AppId> = new Set<AppId>(['studio', 'video', 'code', 'database', 'sheets']);

export const findApp = (id: string): AppInfo | undefined => APPS.find((app) => app.id === id);
/** The app a thing is found in: the bigger one it was folded into (a PDF is in Docs), or its own. */
export const homeApp = (id: AppId): AppId => findApp(id)?.modeOf ?? id;
/** Every word an app is found by, those of what is folded into it too: "flashcards" finds Notes. */
export const wordsOf = (app: AppInfo): string => [app, ...APPS.filter((a) => a.modeOf === app.id)].map((a) => `${a.name} ${a.also ?? ''}`).join(' ').trim();

/** Always there: Home (the agent) and Mobius's own apps. Every other app is added from Abilities. */
export const CORE_APPS: readonly AppId[] = ['agent', 'skills', 'files', 'views'];
/** The apps a new install starts with, beside the core ones (the same list as the preferences' default). */
export const DEFAULT_APPS: readonly AppId[] = ['notes', 'tasks', 'calendar', 'mail', 'docs', 'browser'];
/** The apps added from Abilities; null is every app (an install from before Abilities). Set from the preferences. */
let installed: ReadonlySet<string> | null = null;
export function setInstalledApps(list: readonly string[] | null | undefined): void {
  installed = Array.isArray(list) ? new Set(list) : null;
}
/** Whether the added apps have this one. One added before it was folded in (Terminal, Cards) brings its app with it. */
export const isAdded = (id: string, list: ReadonlySet<string>): boolean => list.has(id) || APPS.some((a) => a.modeOf === id && list.has(a.id));
/** Whether an app is added (or one that is always there). */
export const isInstalled = (id: string): boolean => {
  const mode = findApp(id)?.modeOf;
  if (mode) return isInstalled(mode);
  return installed === null || (CORE_APPS as readonly string[]).includes(id) || isAdded(id, installed);
};
/** Listed as an app of its own (not a mode folded into another). */
export const isListed = (app: AppInfo): boolean => !app.modeOf;
/** The apps that can be opened now: built, and added. */
export const isAvailable = (id: string): boolean => findApp(id)?.available === true && isInstalled(id);
/** The added apps after adding or removing some, for the preferences. Removing keeps the apps' files. */
export function withApps(ids: readonly AppId[], add: boolean): AppId[] {
  const now = APPS.filter((a) => a.available && isListed(a) && !(CORE_APPS as readonly string[]).includes(a.id) && isInstalled(a.id)).map((a) => a.id);
  return add ? [...new Set([...now, ...ids])] : now.filter((a) => !ids.includes(a));
}
export const appName = (id: string): string => findApp(id)?.name ?? id;

/** The apps opened most recently, newest first: the hub shows them at the top. Kept per device. */
const RECENT_KEY = 'mobius.apps.recent';
export function recentApps(limit = 4): AppId[] {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((id): id is AppId => typeof id === 'string' && isAvailable(id)).slice(0, limit) : [];
  } catch {
    return [];
  }
}
export function noteOpened(opened: AppId): void {
  const id = homeApp(opened);
  if (!isAvailable(id)) return;
  try { window.localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentApps(8).filter((other) => other !== id)])); } catch { /* Not kept. */ }
}

/** What the ask box in the title row offers to talk about, for the app that is open. */
const ASK_ABOUT: Partial<Record<AppId, string>> = {
  browser: 'this page', notes: 'this note', tasks: 'your tasks', mail: 'your mail', calendar: 'your calendar', docs: 'this document',
  sheets: 'this sheet', slides: 'these slides', reader: 'this article', research: 'this research', code: 'this code', board: 'this board', publish: 'this publication', motion: 'this animation', cad: 'this part', scene: 'this scene', rooms: 'this home', circuits: 'this circuit', play: 'this game', notebook: 'this notebook', money: 'your money', forms: 'this form', cards: 'these cards', type: 'this typeface', contacts: 'your contacts', media: 'your library',
  database: 'this database', design: 'this design', photo: 'this picture', video: 'this video', studio: 'this song', terminal: 'this terminal',
  files: 'your files', wiki: 'what Mobius knows', views: 'this view',
};
/** `open` says whether the app has one thing open: with none, "this document" would point at nothing. */
export const askAbout = (id: AppId, open = true): string => {
  const about = ASK_ABOUT[id];
  if (!about || (!open && /^th(is|ese) /.test(about))) return 'Ask Mobius';
  return `Ask about ${about}`;
};

/**
 * A thing opened in an app (a note, a thread, a file, a song), for the launcher's Recent. The app says how to open it
 * again from `ref`. Kept per device, newest first.
 */
export interface RecentItem { app: AppId; ref: string; label: string; at: number }
const RECENT_ITEMS_KEY = 'mobius.recent.items';
export function recentItems(limit = 8): RecentItem[] {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(RECENT_ITEMS_KEY) ?? '[]');
    if (!Array.isArray(kept)) return [];
    return kept.filter((r): r is RecentItem => !!r && typeof r === 'object' && typeof (r as RecentItem).ref === 'string' && typeof (r as RecentItem).label === 'string'
      && typeof (r as RecentItem).at === 'number' && isAvailable((r as RecentItem).app)).slice(0, limit);
  } catch {
    return [];
  }
}
/** Note that `ref` was opened in `app` (call it when a note, thread, file or song opens). */
export function noteRecentItem(item: Omit<RecentItem, 'at'>, at = Date.now()): void {
  if (!item.label.trim()) return;
  try {
    const rest = recentItems(40).filter((r) => !(r.app === item.app && r.ref === item.ref));
    window.localStorage.setItem(RECENT_ITEMS_KEY, JSON.stringify([{ ...item, at }, ...rest].slice(0, 40)));
  } catch { /* Not kept. */ }
}
