import { tagsIn } from '../common/pages/note-tags';
import { linksIn } from '../common/pages/note-links';
import { PREVIEW_TASKS } from './preview-tasks';
import { PREVIEW_FILES } from './preview-files';
import { PREVIEW_DATABASES } from './preview-databases';
import { PREVIEW_PROJECTS } from './preview-projects';
import { PREVIEW_CALENDAR } from './preview-calendar';
import { PREVIEW_WATCHES } from './preview-watches';
import { PREVIEW_FORESIGHT } from './preview-foresight';
import { PREVIEW_DOCS } from './preview-docs';
import { PREVIEW_PAPERS } from './preview-papers';
import { PREVIEW_READING } from './preview-reading';
import { PREVIEW_NIGHT_BEFORE, PREVIEW_SONGS } from './preview-songs';
import { PREVIEW_KNOWLEDGE } from './preview-knowledge';
import { PREVIEW_BROWSER } from './preview-browser';
import { PREVIEW_MESSAGES } from './preview-messages';
import { PREVIEW_CODE } from './preview-code';
import { PREVIEW_DESIGNS } from './preview-designs';
import { PREVIEW_RESEARCH } from './preview-research';
import { PREVIEW_VIEWS } from './preview-views';
import { PREVIEW_TERMINAL } from './preview-terminal';
import { PREVIEW_SLIDES } from './preview-slides';
import { PREVIEW_PHOTOS } from './preview-photos';
import { PREVIEW_PAINT } from './preview-paint';
import { PREVIEW_VIDEO } from './preview-video';
import { PREVIEW_BUDGET_BEFORE, PREVIEW_SHEETS } from './preview-sheets';
import { inMobius } from './transport';
import { PREVIEW_ACTIVITY } from './preview-activity';
import { PREVIEW_STORES } from './preview-store';
import { DEFAULT_APPEARANCE, DEFAULT_PREFERENCES, type AdBlocking, type BrowserSettings, type DeviceMaker, type MailAway, type MailRule, type MobiusBridge, type SpaceStatus, type UsageRow } from '@mobius/shared';

/**
 * A stand-in bridge for looking at the interface alone (`npm run dev` in a plain browser, no Rust core).
 * Every call answers with something harmless: lists are empty unless sample data is given below, listeners never fire,
 * and nothing is saved. It exists so the interface can be compared with the design without building the shell.
 * It is installed only by the dev server; a built app never includes a working copy of it.
 */

/** The models that make pictures and shots in the preview. */
const PICTURES = { chosen: 'openrouter|google/gemini-3.1-flash-image', video: 'openrouter|google/veo-3.1-fast' };
const day = (offset: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const now = Date.now();
const hour = 3_600_000;

const person = (name: string, email: string) => ({ name, email });
/** Mail's drafts in the preview: Mobius's suggested reply to Priya. */
let FOLLOW_UPS: import('@mobius/shared').MailFollowUp[] = [
  { messageId: '<p2-loan@northway.example>', sentId: 's1', account: 'a1', to: ['Veltro Cells <sales@veltro.example>'], subject: 'Loan pack for the sled test?', sentMs: Date.now() - 3 * 86_400_000, remindMs: Date.now() - 3_600_000, replyId: null, repliedMs: null, status: 'due' },
  { messageId: '<motor-spec@northway.example>', sentId: 's2', account: 'a1', to: ['Axion Motors <hello@axion.example>'], subject: 'Torque spec sheet', sentMs: Date.now() - 4 * 86_400_000, remindMs: Date.now() - 7_200_000, replyId: null, repliedMs: null, status: 'due' },
];
const MAIL_DRAFTS = [{ id: 'd1', account: 'a1', to: 'priya@northway.example', cc: '', subject: 'Re: P2 build dates', body: 'Hi Priya,\n\nThe build week is the 23rd. I will send the plan to the team today.\n\nThanks', replyTo: 'm1' as string | null, by: 'mobius' as 'mobius' | 'you', why: 'you asked me to confirm the build week', updatedMs: Date.now() }];
const MAIL_RULES: MailRule[] = [];
// The preview's mail server keeps an away reply (as a ManageSieve server would) for as long as the preview is open.
let MAIL_AWAY: MailAway = { on: false, subject: '', body: '', start: null, end: null, days: 1 };
/** The weekday `n` days from now, as an email says it. */
const soon = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-US', { weekday: 'long' });
const MAIL = [
  { id: 'm1', account: 'a1', box: 'inbox', uid: 1, from: person('Priya Nair', 'priya@northway.example'), to: [person('You', 'you@northway.example')], cc: [person('Sam Okafor', 'sam@northway.example')], subject: 'P2 build dates', dateMs: now - 2 * hour, seen: false, flagged: false, preview: 'Can you confirm the build week and send the plan to the team?', category: 'primary' },
  { id: 'm2', account: 'a1', box: 'inbox', uid: 2, from: person('Veltro Cells', 'sales@veltro.example'), to: [person('You', 'you@northway.example')], cc: [], subject: 'Quote: 8 × 60 kWh packs', dateMs: now - 26 * hour, seen: true, flagged: true, preview: 'Six weeks from order to your dock. The hold lasts until Friday.', category: 'primary' },
  { id: 'm0', account: 'a1', box: 'inbox', uid: 0, from: person('Priya Nair', 'priya@northway.example'), to: [person('You', 'you@northway.example')], cc: [], subject: 'P1 test results', dateMs: now - 9 * 24 * hour, seen: true, flagged: false, preview: 'All six packs passed the drop test.', category: 'primary', archived: true },
  { id: 's1', account: 'a1', box: 'sent', uid: 11, from: person('You', 'you@northway.example'), to: [person('Veltro Cells', 'sales@veltro.example')], cc: [], subject: 'Loan pack for the sled test?', dateMs: now - 72 * hour, seen: true, flagged: false, preview: 'Could you lend us a pack for the sled test while ours ship?', category: 'primary' },
  { id: 's2', account: 'a1', box: 'sent', uid: 12, from: person('You', 'you@northway.example'), to: [person('Axion Motors', 'hello@axion.example')], cc: [], subject: 'Torque spec sheet', dateMs: now - 96 * hour, seen: true, flagged: false, preview: 'Can you send the torque spec sheet for the 150 kW motor?', category: 'primary' },
  { id: 'm3', account: 'a1', box: 'inbox', uid: 3, from: person('Sam Okafor', 'sam@northway.example'), to: [person('You', 'you@northway.example')], cc: [], subject: 'Motor call', dateMs: now - 30 * hour, seen: true, flagged: false, preview: `Axion can do ${soon(2)} at 10:00 for the motor call.`, category: 'primary' },
];
const MAIL_TEXT: Record<string, string> = {
  m1: 'Hi,\n\nCan you confirm the build week and send the plan to the team? I would like to tell Northfield by Thursday.\n\nPriya',
  m2: 'Hello,\n\nEight 60 kWh packs: six weeks from order to your dock. The hold lasts until Friday.\n\nVeltro Cells',
  m3: `Axion can do ${soon(2)} at 10:00 for the motor call. Could you send me the load figures before the end of ${soon(1)}? It would help to go in with a one-page brief.\n\nSam`,
  s1: 'Hello,\n\nCould you lend us a pack for the sled test while ours ship?\n\nThanks',
  s2: 'Hi,\n\nCan you send the torque spec sheet for the 150 kW motor?\n\nThanks',
};

const NOTE_FILES: Record<string, string> = {};
const NOTE_COMMENTS: Record<string, unknown[]> = { 'P2 build/Supplier notes.md': [{ id: 'c1', quote: 'six weeks from order to the dock', text: 'Can Veltro do five if we pay the deposit this week?', by: 'you', whenMs: Date.now() - 2 * 3_600_000, resolved: false }] };
const NOTE_TEXT: Record<string, string> = {
  'P2 build/Build plan.md': '# Build plan\n\nThe build week is the 23rd. Packs arrive six weeks from order (see [Supplier notes](Supplier%20notes.md)). #kestrel/p2\n\n## Before we go\n\n- [x] Confirm the build week with Priya\n- [ ] Send the plan to the team\n- [ ] Book the sled for Friday\n\n| Item | Cost |\n| --- | --- |\n| Packs | 48000 |\n| Sled | 6500 |\n',
  'P2 build/Supplier notes.md': '# Supplier notes\n\n## Veltro Cells\n\n- 8 × 60 kWh packs, six weeks from order to the dock\n- The price hold lasts until **Friday** #supplier #kestrel/p2\n',
  'Home/Groceries.md': '# Groceries\n\n- [ ] Oats\n- [ ] Coffee #home\n',
};
const notePage = (path: string, modified: number) => ({ path, title: path.slice(path.indexOf('/') + 1, -3), modified, preview: previewOf(NOTE_TEXT[path] ?? ''), tags: tagsIn(NOTE_TEXT[path] ?? ''), links: linksIn(NOTE_TEXT[path] ?? '', path) });
// Notebooks and pages made in the preview are kept for as long as it is open, so making a page can be tried.
const NOTEBOOKS = ['P2 build', 'Home'];
const NOTE_TIMES: Record<string, number> = { 'P2 build/Supplier notes.md': now - hour, 'P2 build/Build plan.md': now - 3 * hour, 'Home/Groceries.md': now - 30 * hour };
/** What was put in the preview's Trash, with the pages' text so Put back can bring it back. */
const NOTE_TRASH: { id: string; kind: 'page' | 'notebook'; title: string; from: string; deletedMs: number; pages?: number; texts: Record<string, string> }[] = [];
function movePreviewNote(from: string, to: string) {
  NOTE_TEXT[to] = NOTE_TEXT[from] ?? '';
  NOTE_TIMES[to] = NOTE_TIMES[from] ?? now;
  delete NOTE_TEXT[from];
}
const NOTES = () => NOTEBOOKS.map((name) => ({
  name,
  pages: Object.keys(NOTE_TEXT).filter((p) => p.startsWith(`${name}/`)).map((p) => notePage(p, NOTE_TIMES[p] ?? now)).sort((a, b) => b.modified - a.modified),
}));
/** The first line under the title, as the Rust list gives it (roughly: enough for the preview). */
const previewOf = (text: string) => (text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('# ') && !l.startsWith('|'))[0] ?? '').replace(/^#+\s*|^[-*] (\[[ x]\] )?/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').slice(0, 120);
/** One turn of Mobius's, still waiting to be kept, so the dashed proposals and Why this can be looked at. */
const TURN = { start: 'abc1234', end: null, when: now - 5 * 60_000, ask: 'Add the Veltro quote to my supplier notes', files: ['notes/P2 build/Supplier notes.md', 'tasks/P2 build.md', 'docs/P2 build/Build brief.md', 'sheets/P2 budget/Sheet 1.csv'] };
/** Music (marked): the turn that added Night Drive's pad, so Music's "Why this" quotes its own ask. */
const SONG_TURN = { start: 'abc1233', end: 'abc1234', when: now - 40 * 60_000, ask: 'Add a pad under the second half of Night Drive', files: ['studio/Songs/Night Drive.json'] };

let previewLook = { ...DEFAULT_APPEARANCE };
let previewPrefs = { ...DEFAULT_PREFERENCES };
// Abilities › Connectors: one that runs and one that could not start. Added ones start at once; Start again on linear
// still fails, so both states can be looked at.
const previewRunning = new Set<string>(['github']);
const previewConnectors = () => ({ running: [...previewRunning], failed: [{ server: 'linear', error: 'The command was not found' }], problem: null, waiting: [], leaving: [] });

/** Answers for the calls that must return more than an empty list. Keyed by the call's path. */
/** How far setting up pictures and shots on this computer is, 0 to 1: a quarter more each time it is asked after. */
const HERE_MADE = { pictures: 0, clips: 0, models: 0 };
function hereStatus(which: DeviceMaker) {
  const at = HERE_MADE[which], bytes = { pictures: 7_170_000_000, clips: 10_510_000_000, models: 6_550_000_000 }[which];
  if (at > 0 && at < 1) HERE_MADE[which] = Math.min(1, at + 0.25);
  return { state: at === 0 ? 'absent' : at === 1 ? 'ready' : 'downloading', available: true, bytes, needs: { pictures: 'a graphics card with 8 GB or more', clips: 'a graphics card with 12 GB or more, and 16 GB of memory', models: 'a graphics card with 12 GB or more' }[which], backend: 'vulkan', done: Math.round(bytes * at), total: bytes };
}
const ANSWERS: Record<string, (...args: never[]) => unknown> = {
  'core.getStatus': () => 'ready',
  'helpers.state': () => null,
  'extensions.connectors': () => previewConnectors(),
  'extensions.addConnector': (draft: { name: string }) => {
    if (['linear', ...previewRunning].includes(draft.name)) return { ok: false, error: `There is already a connector called ${draft.name}.` };
    previewRunning.add(draft.name);
    return { ok: true, started: true, status: previewConnectors() };
  },
  'extensions.startConnector': (name: string) => (previewRunning.has(name) ? { ok: true, status: previewConnectors() } : { ok: false, error: 'The command was not found', status: previewConnectors() }),
  'extensions.removeConnector': (name: string) => { previewRunning.delete(name); return { ok: true, status: previewConnectors(), removed: { command: 'npx', args: ['-y', name] } }; },
  // The look is kept for the session, so choices in the preview stick and a change never answers with a failure.
  'appearance.get': () => ({ ...previewLook }),
  'appearance.set': ((change: Partial<typeof DEFAULT_APPEARANCE>) => { previewLook = { ...previewLook, ...change }; return { ...previewLook }; }) as never,
  'preferences.get': () => ({ ...previewPrefs }),
  'preferences.set': ((change: Partial<typeof DEFAULT_PREFERENCES>) => { previewPrefs = { ...previewPrefs, ...change }; return { ...previewPrefs }; }) as never,
  // The launcher's clipboard history: nothing copied in the preview.
  'clipboard.history': () => [],
  // `?firstrun` in the address shows what a new person sees: nothing set up yet.
  'agent.getSettings': () => (FIRST_RUN ? { baseUrl: '', model: '', system: '', configured: false, hasKey: false, maxSteps: 24, keyStorage: 'none', fallbackBaseUrl: '', fallbackModel: '' } : { baseUrl: 'https://portal.example/v1', model: 'Balanced', system: '', configured: true, hasKey: true, maxSteps: 24, keyStorage: 'session', fallbackBaseUrl: '', fallbackModel: '' }),
  'agent.question': () => null,
  // Settings › Approvals and Browser list these: none are kept in the preview.
  'agent.grants': () => [],
  // The launcher's own-computer search: the preview has no installed apps, system commands or files on disk.
  'system.apps': () => [],
  'system.commands': () => [],
  'system.files': () => [],
  ...PREVIEW_BROWSER,
  // Messages: a Slack workspace and a Matrix account, kept in memory for as long as the preview is open.
  ...PREVIEW_MESSAGES,
  ...PREVIEW_CODE,
  ...PREVIEW_DESIGNS,
  ...PREVIEW_RESEARCH,
  ...PREVIEW_VIEWS,
  ...PREVIEW_TERMINAL,
  ...PREVIEW_SLIDES,
  ...PREVIEW_PHOTOS,
  ...PREVIEW_PAINT,
  ...PREVIEW_VIDEO,
  ...PREVIEW_ACTIVITY,
  ...PREVIEW_STORES,
  'bots.get': () => ({ bots: [
    { id: 'main', name: 'Mobius', instructions: '', model: '', createdMs: 0 },
    { id: 'rcpt01', name: 'File receipts', instructions: 'When a receipt arrives in Mail, add a row to the Expenses sheet.', model: '', createdMs: now - 6 * 86_400_000 },
    { id: 'wkly01', name: 'Weekly P2 summary', instructions: 'Every Friday, summarize the week on the Kestrel P2 build from Notes, Tasks and Mail.', model: 'Thorough', createdMs: now - 3 * 86_400_000 },
  ] }),
  // Agents app (marked): the weekly agent runs on Fridays, so its page and the toolbar show when.
  ...PREVIEW_WATCHES,
  'schedules.list': () => [{ id: 'sch-wkly', title: 'Weekly P2 summary', prompt: 'Summarize the week on the Kestrel P2 build.', time: '16:00', days: [5], enabled: true, bot: 'wkly01', lastRunMs: now - 7 * 86_400_000 }],
  'profiles.list': () => ({ current: 'personal', list: [{ id: 'personal', name: 'Personal' }] }),
  'window.quickEntryActive': () => false,
  'window.launcherKeyActive': () => false,
  'float.isOpen': () => false,
  // `?here=1`: opened over a program with words selected and a box to type in.
  'float.shows': () => { const said = new URLSearchParams(window.location.search); return { shows: said.get('shows') === 'chat' ? 'chat' : 'field', keys: true, here: said.has('here') ? { app: 'Microsoft Edge', title: 'Your battery packs', selected: 'Can you take delivery on Monday at 8:40, and who will meet the truck?', writes: true } : null }; },
  'float.find': () => ({ items: [], commands: [] }),
  // `?live=rest` is Live at rest, `?live=muted` the same with its microphone off.
  'liveBar.last': () => { const live = new URLSearchParams(window.location.search).get('live'); return live ? { state: live === 'muted' ? 'Muted' : 'Listening', step: '', mode: live === 'muted' ? 'stopped' : 'listening', muted: live === 'muted', voice: 0, line: null, countdown: null, canTakeOver: false, canHandBack: false, canStop: false, rest: true } : null; },
  // Tasks are kept in memory for as long as the preview is open.
  ...PREVIEW_TASKS,
  ...PREVIEW_FILES,
  // Documents are kept in memory for as long as the preview is open.
  ...PREVIEW_DOCS,
  ...PREVIEW_PAPERS,
  // Reader's articles are kept in memory for as long as the preview is open.
  ...PREVIEW_READING,
  ...PREVIEW_SONGS,
  // Knowledge: How I work, the changes waiting and a few pages, kept for as long as the preview is open.
  ...PREVIEW_KNOWLEDGE,
  // Projects, their threads and memory are kept in memory for as long as the preview is open.
  ...PREVIEW_PROJECTS,
  'notes.list': () => NOTES(),
  'notes.search': ((query: string) => Object.entries(NOTE_TEXT).filter(([, t]) => t.toLowerCase().includes(query.toLowerCase())).map(([path, t]) => ({ path, title: path.slice(path.indexOf('/') + 1, -3), notebook: path.split('/')[0], line: t.split('\n').find((l) => l.toLowerCase().includes(query.toLowerCase())) ?? '' }))) as never,
  // Typing in a note is kept for as long as the preview is open, so the Markdown it is saved as can be looked at.
  'notes.save': ((path: string, content: string) => { NOTE_TEXT[path] = content; NOTE_TIMES[path] = Date.now(); (window as unknown as { savedNote?: string }).savedNote = content; return { path, modified: Date.now() }; }) as never,
  // Two earlier versions of every page: one from before Mobius's turn, one kept while typing.
  'notes.versions': ((path: string) => [
    { whenMs: now - 40 * 60_000, content: (NOTE_TEXT[path] ?? '').replace(/\n- The price hold[^\n]*/, ''), source: 'kept' },
    { whenMs: now - 26 * hour, content: (NOTE_TEXT[path] ?? '').split('\n').slice(0, 3).join('\n'), source: 'checkpoint' },
  ]) as never,
  // Files added to a page are kept for as long as the preview is open.
  'notes.attach': ((path: string, name: string, base64: string) => {
    const ref = `${path.slice(path.indexOf('/') + 1, -3)} files/${name}`.replace(/ /g, '%20');
    NOTE_FILES[ref] = base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
    return { path, ref, name, image: /\.(png|jpe?g|gif|webp)$/i.test(name) };
  }) as never,
  'notes.asset': ((_path: string, ref: string) => (NOTE_FILES[ref] ? { dataUrl: NOTE_FILES[ref], size: 1 } : { ok: false, message: 'that file is not there' })) as never,
  // Comments are kept for as long as the preview is open; Supplier notes starts with one.
  'notes.comments': ((path: string) => NOTE_COMMENTS[path] ?? []) as never,
  'notes.setComments': ((path: string, comments: unknown[]) => { NOTE_COMMENTS[path] = comments; return { path, comments }; }) as never,
  'notes.export': ((path: string, kind: string) => { const name = `${path.slice(path.indexOf('/') + 1, -3)}.${kind}`; (window as unknown as { exported?: string }).exported = name; return { path, saved: `Exports/${name}`, name }; }) as never,
  ...PREVIEW_SHEETS,
  ...PREVIEW_DATABASES,
  'notes.read': ((path: string) => ({ path, content: NOTE_TEXT[path] ?? '', modified: now })) as never,
  'notes.createNotebook': ((name: string) => { const n = name.trim() || 'Notes'; if (!NOTEBOOKS.includes(n)) NOTEBOOKS.push(n); return { name: n }; }) as never,
  // Renames, moves and the Trash, kept for as long as the preview is open (links are not rewritten here).
  'notes.renameNotebook': ((from: string, to: string) => {
    if (NOTEBOOKS.includes(to)) return { ok: false, message: `There is already a notebook called ${to}.` };
    NOTEBOOKS.splice(NOTEBOOKS.indexOf(from), 1, to);
    for (const p of Object.keys(NOTE_TEXT).filter((k) => k.startsWith(`${from}/`))) movePreviewNote(p, `${to}/${p.slice(from.length + 1)}`);
    return { name: to, relinked: [] };
  }) as never,
  'notes.move': ((path: string, notebook: string) => { const to = `${notebook}/${path.slice(path.indexOf('/') + 1)}`; movePreviewNote(path, to); return { path: to, relinked: [] }; }) as never,
  'notes.trash': ((path: string) => {
    const id = String(Date.now());
    NOTE_TRASH.unshift({ id, kind: 'page', title: path.slice(path.indexOf('/') + 1, -3), from: path.split('/')[0] ?? '', deletedMs: Date.now(), texts: { [path]: NOTE_TEXT[path] ?? '' } });
    delete NOTE_TEXT[path];
    return { id, path };
  }) as never,
  'notes.trashNotebook': ((name: string) => {
    const id = String(Date.now());
    const texts = Object.fromEntries(Object.entries(NOTE_TEXT).filter(([k]) => k.startsWith(`${name}/`)));
    NOTE_TRASH.unshift({ id, kind: 'notebook', title: name, from: name, deletedMs: Date.now(), pages: Object.keys(texts).length, texts });
    for (const k of Object.keys(texts)) delete NOTE_TEXT[k];
    NOTEBOOKS.splice(NOTEBOOKS.indexOf(name), 1);
    return { id, name };
  }) as never,
  'notes.deleted': (() => NOTE_TRASH.map(({ texts: _texts, ...item }) => item)) as never,
  'notes.restore': ((id: string) => {
    const at = NOTE_TRASH.findIndex((t) => t.id === id);
    if (at < 0) return { ok: false, message: 'That is no longer in the Trash.' };
    const [item] = NOTE_TRASH.splice(at, 1);
    if (!NOTEBOOKS.includes(item!.from)) NOTEBOOKS.push(item!.from);
    Object.assign(NOTE_TEXT, item!.texts);
    return item!.kind === 'page' ? { kind: 'page', path: Object.keys(item!.texts)[0] } : { kind: 'notebook', name: item!.from };
  }) as never,
  'notes.forget': ((id: string | null) => { NOTE_TRASH.splice(0, NOTE_TRASH.length, ...(id ? NOTE_TRASH.filter((t) => t.id !== id) : [])); return { ok: true }; }) as never,
  'notes.createPage': ((notebook: string, title: string) => {
    let path = `${notebook}/${title}.md`;
    for (let i = 2; path in NOTE_TEXT; i++) path = `${notebook}/${title} ${i}.md`;
    NOTE_TEXT[path] = `# ${title}\n\n`;
    NOTE_TIMES[path] = Date.now();
    return { path, content: NOTE_TEXT[path], modified: NOTE_TIMES[path] };
  }) as never,
  'changes.lastTurn': () => ({ checkpoint: TURN.start, files: [...TURN.files, ...SONG_TURN.files] }),
  'changes.turns': () => ({ ok: true, turns: [TURN, SONG_TURN] }),
  // Before the turn: the supplier notes had only their title, and the P2 build list had no deposit task.
  'changes.before': ((_conversation: string, path: string) => ({ ok: true, text: path.startsWith('studio/') ? PREVIEW_NIGHT_BEFORE /* Music (marked): the song before Mobius's pad */ : path.startsWith('tasks/') ? '# P2 build\n\n- [x] Confirm the build week with everyone\n- [ ] Hold 8 packs at Veltro\n- [ ] Book the sled for Friday\n- [x] Draft the build budget\n' : path.startsWith('sheets/') ? PREVIEW_BUDGET_BEFORE : path.startsWith('docs/') ? '# Build brief\n\nThe P2 build runs the week of the 23rd.\n' : '# Supplier notes\n' })) as never,
  'calendar.calendars': () => ['Kestrel P2', 'Work', 'Home'],
  // Events are kept in memory for as long as the preview is open.
  ...PREVIEW_CALENDAR,
  // Time Mobius suggests, waiting to be kept.
  'calendar.suggestions': () => [{ id: 's1', calendar: 'Kestrel P2', title: 'Prep the build plan', start: `${day(1)}T14:00`, end: `${day(1)}T15:00`, allDay: false, location: '', notes: '', why: 'your first free hour before the build week call' }],
  // The model picker: a plan, a key, and a model on this computer.
  // This computer: a graphics card, the engine, and one model downloaded.
  'models.hardware': () => ({ gpu_name: 'NVIDIA GeForce RTX 4070', vram_total: 12_884_901_888, vram_free: 10_737_418_240, ram_total: 34_359_738_368, ram_free: 17_179_869_184 }),
  'models.status': () => ({ binary: null, runtime: null }),
  'models.local': () => [],
  // Gateways: one service with a key, one on this computer, and the rest to add.
  // Voice: dictation hears a fixed sentence, and replies are read as a moment of silence.
  'agent.transcribe': () => ({ ok: true, text: 'Hello from the preview.' }),
  // Settings, Usage: a week of sample use, so the page has something to show.
  'usage.query': ((range: { from: string; to: string }) => PREVIEW_USAGE().filter((r) => r.day >= range.from && r.day <= range.to)) as never,
  'voice.speak': () => ({ ok: true, audio: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=' }),
  'updates.get': () => ({ state: 'off', status: 'Updates are off in the preview.', current: '0.1.0' }),
  'providers.list': () => [
    { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', note: 'GPT models.', keyUrl: 'https://platform.openai.com/api-keys', needsKey: true, voiceOnly: false, hasKey: true, active: false, storage: 'keychain' },
    { id: 'anthropic', name: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', note: 'Claude models.', keyUrl: 'https://console.anthropic.com/settings/keys', needsKey: true, voiceOnly: false, hasKey: false, active: false, storage: 'none' },
    { id: 'elevenlabs', name: 'ElevenLabs', baseUrl: 'https://api.elevenlabs.io/v1', note: 'Voice only: listening and speaking, in Settings, Voice.', keyUrl: 'https://elevenlabs.io/app/settings/api-keys', needsKey: true, voiceOnly: true, hasKey: false, active: false, storage: 'none' },
    { id: 'ollama', name: 'Ollama', baseUrl: 'http://127.0.0.1:11434/v1', note: 'Models you run with Ollama on this computer. No key needed.', keyUrl: null, needsKey: false, voiceOnly: false, hasKey: false, active: false, storage: 'none' },
  ],
  'providers.videoModels': () => ({ chosen: PICTURES.video, choices: [
    ...(HERE_MADE.clips === 1 ? [{ gateway: 'device', gatewayName: 'On this computer', model: 'fastwan-2.2-5b', label: 'FastWan 2.2', seconds: [3, 5], shapes: ['16:9', '9:16', '1:1'], silent: 0, sound: 0, ends: false }] : []),
    { gateway: 'openrouter', gatewayName: 'OpenRouter', model: 'google/veo-3.1-lite', label: 'Veo 3.1 Lite', seconds: [4, 6, 8], shapes: ['16:9', '9:16'], silent: 0.03, sound: 0.05, ends: true },
    { gateway: 'openrouter', gatewayName: 'OpenRouter', model: 'google/veo-3.1-fast', label: 'Veo 3.1 Fast', seconds: [4, 6, 8], shapes: ['16:9', '9:16'], silent: 0.08, sound: 0.1, ends: true },
    { gateway: 'openrouter', gatewayName: 'OpenRouter', model: 'alibaba/wan-3.0', label: 'Wan 3.0', seconds: [4, 6, 8, 10, 15], shapes: ['16:9', '9:16', '1:1'], silent: 0.1, sound: 0.1, ends: true },
  ], followers: [
    { gateway: 'gemini', gatewayName: 'Google Gemini', model: 'gemini-omni-1.2-flash', label: 'Gemini Omni 1.2 Flash', longest: 15, second: 0.07, pictures: 6 },
    { gateway: 'xai', gatewayName: 'xAI', model: 'grok-imagine-video', label: 'Grok Imagine', longest: 8.7, second: 0.08, pictures: 0 },
  ] }),
  'providers.useVideo': (id, model) => { PICTURES.video = `${String(id)}|${String(model)}`; return { ok: true }; },
  'providers.deviceStatus': (which) => hereStatus(which as DeviceMaker),
  'providers.deviceSetup': (which) => { HERE_MADE[which as DeviceMaker] = 0.05; return hereStatus(which as DeviceMaker); },
  'providers.deviceCancel': (which) => { HERE_MADE[which as DeviceMaker] = 0; return { ok: true }; },
  'providers.deviceRemove': (which) => { HERE_MADE[which as DeviceMaker] = 0; return { ok: true }; },
  'providers.imageModels': () => ({ chosen: PICTURES.chosen, choices: [
    ...(HERE_MADE.pictures === 1 ? [{ gateway: 'device', gatewayName: 'On this computer', model: 'flux-2-klein-4b', label: 'FLUX.2 klein', about: 0, references: 4 }] : []),
    { gateway: 'openai', gatewayName: 'OpenAI', model: 'gpt-image-2.6-flare', label: 'GPT Image 2.6 Flare', about: 0.03, references: 16 },
    { gateway: 'openrouter', gatewayName: 'OpenRouter', model: 'google/gemini-3.1-flash-image', label: 'Gemini 3.1 Flash Image', about: 0.067, references: 14 },
    { gateway: 'openrouter', gatewayName: 'OpenRouter', model: 'black-forest-labs/flux.2-pro', label: 'FLUX.2 Pro', about: 0.03, references: 8 },
    { gateway: 'openrouter', gatewayName: 'OpenRouter', model: 'recraft/recraft-v4.1', label: 'Recraft 4.1', about: 0.035, references: 1 },
  ] }),
  'providers.useImages': (id, model) => { PICTURES.chosen = id === 'none' ? '' : `${String(id)}|${String(model)}`; return { ok: true }; },
  'providers.accounts': () => [{ id: 'claude', name: 'Claude Code', note: 'Your Claude plan, through Claude Code on this computer.', active: true, kind: 'cli', models: [{ id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }] }],
  'providers.accountStatus': () => ({ installed: true, signedIn: true, account: 'you@example.com' }),
  'providers.catalog': () => ({ current: 'claude-sonnet-5-5', groups: [{ kind: 'subscription', id: 'claude', name: 'Claude plan', active: true, models: [{ id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }, { id: 'claude-opus-5-5', label: 'Opus 5.5' }, { id: 'claude-haiku-5-5', label: 'Haiku 5.5' }], error: null }, { kind: 'local', id: 'local', name: 'On this computer', active: false, models: [{ id: 'qwen3-8b', label: 'Qwen3 8B' }], error: null }] }),
  ...PREVIEW_FORESIGHT,
  'phone.phones': (async () => [{ id: 'a1', name: 'iPhone', added: Date.UTC(2026, 11, 20, 12) }]) as never,
  'phone.invite': (async () => ({ computer: '5ab1'.repeat(16), relay: 'https://usw1-1.relay.n0.iroh.link/', code: 'K7PQX2MDRT4W', minutes: 10 })) as never,
  'foresight.mail': ((id: string) => { const m = MAIL.find((x) => x.id === id); return m ? { ...m, text: MAIL_TEXT[id] ?? m.preview, attachments: [] } : { ok: false, message: 'that message is not there' }; }) as never,
  'mail.accounts': () => [{ id: 'a1', name: 'Northway', email: 'you@northway.example', lastSyncMs: now, problem: null }],
  // Flags and Archive are kept for as long as the preview is open.
  // With words to look for (the launcher), only the messages whose subject, sender or first lines have them.
  'mail.list': ((box: string, _category?: string, query?: string) => MAIL.filter((m) => (box === 'sent' ? m.box === 'sent' : m.box !== 'sent' && (box !== 'inbox' || !(m as { archived?: boolean }).archived)))
    .filter((m) => {
      const q = query?.trim().toLowerCase() ?? '';
      // Someone's mail (their page in Contacts) asks by address.
      const by = /^(from|to):(.+)$/.exec(q);
      if (by) return (by[1] === 'from' ? [m.from] : m.to).some((p) => p.email.toLowerCase() === by[2]);
      return !q || `${m.subject} ${m.from.name} ${m.from.email} ${m.preview ?? ''}`.toLowerCase().includes(q);
    })) as never,
  'mail.flag': ((id: string, which: 'seen' | 'flagged', on: boolean) => { const m = MAIL.find((x) => x.id === id); if (m) m[which] = on; return { ok: true }; }) as never,
  'mail.archive': ((id: string, on: boolean) => { const m = MAIL.find((x) => x.id === id); if (m) (m as { archived?: boolean }).archived = on; return { ok: true }; }) as never,
  // Rules are kept for as long as the preview is open, and filed nothing until run.
  'mail.rules': () => MAIL_RULES.map((r) => ({ ...r })),
  'mail.saveRule': ((rule: Partial<MailRule>) => {
    const kept: MailRule = { id: rule.id ?? `rule-${MAIL_RULES.length + 1}`, name: rule.name?.trim() || (rule.when?.from ? `Mail from ${rule.when.from}` : 'Rule'), on: rule.on ?? true, when: rule.when ?? {}, then: rule.then ?? {} };
    const at = MAIL_RULES.findIndex((r) => r.id === kept.id);
    if (at >= 0) MAIL_RULES[at] = kept; else MAIL_RULES.push(kept);
    return kept;
  }) as never,
  'mail.deleteRule': ((id: string) => { const at = MAIL_RULES.findIndex((r) => r.id === id); if (at >= 0) MAIL_RULES.splice(at, 1); return { ok: true }; }) as never,
  'mail.applyRule': (() => ({ ok: true, count: 0 })) as never,
  'mail.away': (() => ({ available: true, why: null, dates: true, away: { ...MAIL_AWAY } })) as never,
  'mail.setAway': ((_: string, away: MailAway) => { MAIL_AWAY = { ...away, subject: away.subject.trim(), days: Math.min(30, Math.max(1, away.days)) }; return { available: true, why: null, dates: true, away: { ...MAIL_AWAY } }; }) as never,
  // A reply Mobius suggested to Priya, waiting to be kept.
  'mail.drafts': () => MAIL_DRAFTS.map((d) => ({ ...d })),
  // Mail: drafts are kept in memory, so Keep and Close show the reply as yours under the message.
  // Remind if no reply: one sent message waiting on an answer whose day has come.
  'mail.followUps': (() => FOLLOW_UPS) as never,
  'mail.followUp': ((id: string, remindMs: number | null) => {
    FOLLOW_UPS = remindMs === null ? FOLLOW_UPS.filter((f) => f.messageId !== id && f.sentId !== id) : [...FOLLOW_UPS.filter((f) => f.messageId !== id && f.sentId !== id), { messageId: id, sentId: id, account: 'a1', to: ['Veltro Cells <sales@veltro.example>'], subject: 'Loan pack?', sentMs: Date.now(), remindMs, replyId: null, repliedMs: null, status: 'waiting' as const }];
    return { ok: true };
  }) as never,
  'mail.saveDraft': ((draft: Partial<(typeof MAIL_DRAFTS)[number]>) => {
    const at = MAIL_DRAFTS.findIndex((d) => d.id === draft.id);
    const saved = { ...(at >= 0 ? MAIL_DRAFTS[at]! : MAIL_DRAFTS[0]!), ...draft, id: draft.id || `d${Date.now()}`, updatedMs: Date.now() };
    if (at >= 0) MAIL_DRAFTS[at] = saved; else MAIL_DRAFTS.unshift(saved);
    return { ...saved };
  }) as never,
  'mail.deleteDraft': ((id: string) => { const at = MAIL_DRAFTS.findIndex((d) => d.id === id); if (at >= 0) MAIL_DRAFTS.splice(at, 1); return { ok: true }; }) as never,
  'mail.counts': () => ({ primary: 1, transactions: 0, updates: 0, all: 1, drafts: 0, suggested: 1 }),
  'mail.read': ((id: string) => { const m = MAIL.find((x) => x.id === id) ?? MAIL[0]!; return { id: m.id, from: m.from, to: m.to, cc: m.cc, subject: m.subject, dateMs: m.dateMs, text: MAIL_TEXT[m.id] ?? '', html: null, attachments: [], category: 'primary' }; }) as never,
};

/** The Mobius space in the preview: opening it shows the first download's progress, then stops there. */
const spaceListeners = new Set<(s: SpaceStatus) => void>();
let spaceNow: SpaceStatus = { state: 'idle' };
Object.assign(ANSWERS, {
  'space.status': () => spaceNow,
  'space.open': () => { spaceNow = { state: 'downloading', done: 12_400_000, total: 44_100_000 }; spaceListeners.forEach((l) => l(spaceNow)); return spaceNow; },
  'space.onStatus': ((listener: (s: SpaceStatus) => void) => { spaceListeners.add(listener); return () => spaceListeners.delete(listener); }) as never,
});

/** The Browser's settings in the preview, with ads and trackers blocked so that the shield beside the address shows. */
const BROWSER_SETTINGS: BrowserSettings = { blockThirdPartyCookies: false, blockAds: true, adsAllowedOn: [], httpsOnly: false, clearOnExit: false, downloadFolder: null, askWhereToSave: false, defaultZoom: 1, spellcheck: true, spellcheckLanguages: [], restTabs: true };
let adsHere = false;
const adBlocking = (): AdBlocking => ({ on: BROWSER_SETTINGS.blockAds, site: 'wikipedia.org', offHere: adsHere, blocked: adsHere ? 0 : 14, ready: true, problem: null });
Object.assign(ANSWERS, {
  'browserSettings.get': () => ({ ...BROWSER_SETTINGS }),
  'browserSettings.set': ((patch: Partial<BrowserSettings>) => ({ ...Object.assign(BROWSER_SETTINGS, patch) })) as never,
  'browserSettings.blocking': adBlocking,
  'browserSettings.blockHere': ((_tab: string, block: boolean) => { adsHere = !block; return adBlocking(); }) as never,
});

// Nothing is open over a page in the preview.
ANSWERS['sitePermissions.pageMenu'] = () => null;

const refused = { ok: false, error: 'This is the preview: nothing is saved.' };

const FIRST_RUN = typeof location !== 'undefined' && new URLSearchParams(location.search).has('firstrun');

function answer(path: string, args: unknown[]): unknown {
  const name = path.slice(path.lastIndexOf('.') + 1);
  const given = ANSWERS[path];
  // A listener answers at once with its way of stopping; only the ones in ANSWERS ever fire.
  if (/^on[A-Z]/.test(name)) return given ? (given as (...a: unknown[]) => unknown)(...args) : () => undefined;
  if (given) return Promise.resolve((given as (...a: unknown[]) => unknown)(...args));
  if (/^(list|lists|items|get|history|waiting|conversations|archived|drafts|projects|albums|places|processes|sources|suggestions|accounts|turns|search|recent|names|takeLinks|pageAsks)$/.test(name)) return Promise.resolve([]);
  return Promise.resolve(refused);
}

const nodes = new Map<string, unknown>();
/** One object per path, so a part of the bridge is the same object every time it is read. */
function node(path: string): unknown {
  const known = nodes.get(path);
  if (known) return known;
  const made = make(path);
  nodes.set(path, made);
  return made;
}
function make(path: string): unknown {
  return new Proxy(function preview() { /* callable */ }, {
    get(_target, key) {
      if (typeof key !== 'string' || key === 'then') return undefined;
      return node(path ? `${path}.${key}` : key);
    },
    apply(_target, _self, args: unknown[]) { return answer(path, args); },
  });
}

function PREVIEW_USAGE(): UsageRow[] {
  const rows: UsageRow[] = [];
  for (let back = 0; back < 7; back += 1) {
    const d = day(-back);
    rows.push({ day: d, gateway: 'openrouter', model: 'anthropic/claude-sonnet-5.5', app: back % 2 ? 'mail' : 'notes', kind: 'chat', requests: 12 + back, inputTokens: 84_000 + back * 9_000, outputTokens: 6_200 + back * 700, cachedTokens: 40_000, costUsd: Number((0.31 + back * 0.04).toFixed(4)) });
    rows.push({ day: d, gateway: 'openrouter', model: 'openai/gpt-5.4-mini', app: 'agent', kind: 'quick', requests: 3, inputTokens: 2_400, outputTokens: 90, costUsd: 0.0007 });
    if (back % 3 === 0) rows.push({ day: d, gateway: 'ollama', model: 'qwen3:8b', app: 'docs', kind: 'chat', requests: 5, inputTokens: 21_000, outputTokens: 3_100, costUsd: 0 });
    if (back === 1) rows.push({ day: d, gateway: 'claude-code', model: 'sonnet', app: 'code', kind: 'chat', requests: 9, inputTokens: 120_000, outputTokens: 8_800, costUsd: null });
  }
  return rows;
}

export function installPreviewBridge(): boolean {
  const w = window as unknown as { mobius?: MobiusBridge };
  if (w.mobius || inMobius()) return false;
  const root = node('') as Record<string, unknown>;
  w.mobius = new Proxy(root, { get: (target, key) => (key === 'platform' ? 'win32' : target[key as string]) }) as unknown as MobiusBridge;
  return true;
}
