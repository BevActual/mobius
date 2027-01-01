import type { HubTarget } from './search-hub';
import { titleAt } from './titles';
import { dayLabel } from '../time/dates';
import type { DbWork } from '@mobius/shared';
import { databaseOfFile } from '../../apps/database/db-view';
import { saysOf } from '../../apps/database/db-works';
import { hearsHere } from '../basics/hearing-here';
import { nameIn, thingOf } from '../../things';

/** Whether files.move names files by a pattern ("*receipt*"), so one move can be many files. */
const byPattern = (from: unknown): boolean => typeof from === 'string' && /[*?]/.test(from);

/**
 * What an action the agent asks to take means, in plain words, for the approval card: "add “Water the plants” to
 * Inbox in Tasks", not `tasks.add {…}`. The tool's name and arguments are still shown below it for anyone who wants
 * them. Null when Mobius has no words for that tool (an MCP server's, say).
 */
/**
 * What a tool would use, shown readably on its approval card: the text it would write, the statement it would run,
 * the command, the query. Null when the arguments say it better as they are.
 */
export function previewArguments(name: string, args: unknown): { label: string; text: string; mono: boolean } | null {
  const a = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  const s = (key: string): string => (typeof a[key] === 'string' ? (a[key] as string) : '');
  const cut = (text: string, lines = 14) => { const all = text.replace(/\s+$/, '').split('\n'); return all.length > lines ? `${all.slice(0, lines).join('\n')}\n… ${all.length - lines} more lines` : all.join('\n'); };
  switch (name) {
    case 'browser.act': { const steps = siteSteps(args); return steps.length ? { label: 'First', text: cut(steps.join('\n'), 8), mono: false } : null; }
    case 'browser.commit': { const ask = siteAsk(name, args)!; const lines = [...ask.details.map((d) => `${d.label}: ${d.value}`), ...(ask.agrees ? [`You agree: ${ask.agrees}`] : [])]; return lines.length ? { label: 'What goes', text: cut(lines.join('\n')), mono: false } : null; }
    case 'files.write': return s('content') ? { label: 'What it will write', text: cut(s('content')), mono: /\.(json|csv|ics|ts|js|rs|py)$/i.test(s('path')) } : null;
    case 'files.edit': {
      if (!s('old') && !s('new')) return null;
      const lines = [...cut(s('old'), 6).split('\n').map((l) => `− ${l}`), ...cut(s('new'), 8).split('\n').map((l) => `+ ${l}`)];
      return { label: 'The change', text: lines.join('\n'), mono: true };
    }
    case 'files.move': {
      const moves = Array.isArray(a.moves) ? (a.moves as unknown[]).filter((m): m is { from: string; to: string } => typeof m === 'object' && m !== null && typeof (m as { from?: unknown }).from === 'string' && typeof (m as { to?: unknown }).to === 'string') : [];
      if (moves.length === 0) return a.plan === 'kind' ? { label: 'The moves', text: `Each loose file in ${s('folder') || 'your workspace'} into a folder for its kind, keeping its name`, mono: false } : null;
      const shown = moves.slice(0, 12).map((m) => `${byPattern(m.from) ? `Every file named ${m.from}` : m.from} → ${m.to}`);
      return { label: 'The moves', text: moves.length > 12 ? `${shown.join('\n')}\n… ${moves.length - 12} more` : shown.join('\n'), mono: true };
    }
    case 'tasks.add': {
      const words = Array.isArray(a.tasks) ? (a.tasks as { text?: unknown }[]).map((t) => (typeof t === 'string' ? t : t?.text)).filter((t): t is string => typeof t === 'string') : [];
      return words.length > 1 ? { label: 'The tasks', text: cut(words.join('\n')), mono: false } : null;
    }
    case 'files.rename': return s('name') ? { label: 'The new names', text: `${s('match') || 'Every file'} → ${s('name')}`, mono: true } : null;
    case 'db.column': {
      if (s('kind') === 'link') return a.add_missing === true ? { label: 'What it does', text: `Names that ${s('to')} does not have are added to it as new rows.`, mono: false } : null;
      const { kind, formula, link, column, how, where } = a as unknown as DbWork;
      return kind === 'work' || kind === 'look' || kind === 'add' ? { label: 'How it works out', text: saysOf({ name: s('name'), kind, formula, link, column, how, table: s('from'), where }), mono: false } : null;
    }
    case 'db.query': case 'db.execute': case 'db.analyze': case 'db.chart': case 'sheets.analyze': case 'sheets.chart': return s('sql') ? { label: 'The statement', text: s('sql'), mono: true } : null;
    case 'code.run': case 'code.start': return s('command') ? { label: 'The command', text: s('command'), mono: true } : null;
    case 'web.search': return s('query') ? { label: 'Searching for', text: s('query'), mono: false } : null;
    case 'web.read': case 'browser.open': return s('url') ? { label: 'The address', text: s('url'), mono: true } : null;
    case 'mail.draft': return s('body') ? { label: 'The draft', text: cut(s('body')), mono: false } : null;
    case 'memory.remember': return null;
    default: return null;
  }
}

/** A program as Mobius names it to the person: "excel" as Excel, "msedge" as Msedge, none as "another program". */
export function programName(app: string): string {
  const plain = app.trim().replace(/\.exe$/i, '');
  return plain ? plain.charAt(0).toUpperCase() + plain.slice(1) : 'another program';
}

export function describeAction(name: string, args: unknown): string | null {
  const a = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  const s = (key: string): string => (typeof a[key] === 'string' ? (a[key] as string).trim() : '');
  const quote = (text: string, max = 80) => `“${text.length > max ? `${text.slice(0, max - 1)}…` : text}”`;
  const host = (url: string) => { try { return new URL(url).host || url; } catch { return url; } };
  const onDrive = () => (s('drive') ? `on the drive ${quote(s('drive'))}` : 'on your drive');
  const place = (path: string) => {
    const clean = path.replace(/\\/g, '/');
    if (/^skills\/.+\/SKILL\.md$/i.test(clean)) return `the skill ${quote(clean.slice('skills/'.length, -'/SKILL.md'.length))}`;
    const t = clean.includes('/') ? thingOf(clean) : null;
    // One of these is a folder of files, and what a file in it is depends on its name.
    if (t && !['sheets', 'database', 'photo', 'video', 'recorder', 'code', 'skills', 'wiki'].includes(t.app)) {
      const name = nameIn(t, clean), title = titleAt(clean);
      return `the ${t.one} ${quote((title ? [...name.split('/').slice(0, -1), title].join('/') : name).replace('/', ' › '))}`;
    }
    if (clean.startsWith('photos/') && /\.edits\.json$/i.test(clean)) return `the edits of the photo ${quote(clean.slice('photos/'.length).replace(/\.edits\.json$/i, '').replace('/', ' › '))}`;
    if (clean.startsWith('video/') && clean.endsWith('/cut.json')) return `the cut of the video ${quote(clean.slice('video/'.length, -'/cut.json'.length))}`;
    if (clean.startsWith('code/')) { const [project, ...rest] = clean.slice('code/'.length).split('/'); return rest.length ? `${quote(rest.join('/'))} in the project ${quote(project ?? '')}` : `the project ${quote(project ?? '')}`; }
    return clean ? `the file ${quote(clean)}` : 'a file';
  };
  const which = () => (s('calendar') && s('calendar') !== 'Calendar' ? `the calendar ${quote(s('calendar'))}` : 'your calendar');
  const when = (text: string) => {
    const [day, time] = text.split('T');
    const date = new Date(`${day}T00:00`);
    if (Number.isNaN(date.getTime())) return text;
    const shown = dayLabel(date, { weekday: 'short' });
    return time ? `${shown} at ${time}` : shown;
  };
  // Several in one call (`more`): counted, not named one by one.
  const extra = Array.isArray(a.more) ? a.more.length : 0;
  // tasks.add names its tasks in a list; an older call gives one task's words itself.
  const newTasks = Array.isArray(a.tasks) ? (a.tasks as unknown[]).map((t) => (typeof t === 'string' ? t : typeof t === 'object' && t !== null && typeof (t as { text?: unknown }).text === 'string' ? (t as { text: string }).text : '')) : [s('text'), ...Array<string>(extra).fill('')];
  switch (name) {
    case 'clock.now': return 'check the time';
    // Other programs on this computer (docs/design/computer-control.md), named by their app.
    case 'show.card': return `make a card${s('title') ? ` called ${quote(s('title'), 40)}` : ''}`;
    case 'show.point': return s('what') ? `point at ${quote(s('what'), 40)} on the screen` : 'point at something on the screen';
    case 'computer.windows': return 'see which windows are open on this computer';
    case 'computer.read': return `read the ${programName(s('app'))} window`;
    case 'computer.look': return `look at the ${programName(s('app'))} window`;
    case 'computer.open': return `open ${programName(s('app'))}`;
    case 'computer.focus': return `bring ${programName(s('app'))} to the front`;
    case 'computer.click': return `click ${s('control') ? quote(s('control'), 40) : 'a spot'} in ${programName(s('app'))}`;
    case 'computer.click_at': return `click a spot in ${programName(s('app'))}`;
    case 'computer.type': return s('text') ? `type ${quote(s('text'), 40)} in ${programName(s('app'))}` : `type in ${programName(s('app'))}`;
    case 'computer.keys': return `press ${s('keys') || 'keys'} in ${programName(s('app'))}`;
    case 'computer.scroll': return `scroll in ${programName(s('app'))}`;
    case 'computer.steps': return `do a few steps in ${programName(s('app'))}`;
    case 'computer.point': return `point at ${s('control') ? quote(s('control'), 40) : 'a spot'} in ${programName(s('app'))}`;
    case 'computer.commit': return `press ${s('control') ? quote(s('control'), 40) : s('keys') || 'a button'} in ${programName(s('app'))}`;
    case 'browser.open': return s('url') ? `open ${host(s('url'))} in the browser` : 'open a page in the browser';
    case 'browser.read': return 'read the page open in the browser';
    case 'browser.tabs': return 'see which tabs are open';
    case 'browser.look': return 'look at the page open in the browser';
    case 'browser.act': {
      const where = s('site') ? host(s('site')) : 'the page open in the browser';
      const steps = (Array.isArray(a.steps) ? a.steps as unknown[] : []).map((t) => (t as { do?: unknown } | null)?.do);
      const filled = steps.filter((d) => d === 'fill' || d === 'pick' || d === 'tick' || d === 'attach').length;
      return filled > 0 ? `fill in ${filled === 1 ? 'one thing' : `${filled} things`} on ${where}` : steps.some((d) => d === 'press' || d === 'key') ? `click on ${where}` : steps.length ? `scroll on ${where}` : `use ${where}`;
    }
    case 'browser.commit': return s('control') ? `press ${quote(s('control'), 40)}${s('site') ? ` on ${host(s('site'))}` : ''}` : 'press a button on the page that can’t be taken back';
    case 'files.read': return `read ${place(s('path'))}`;
    case 'files.read_document': return `read ${place(s('path'))}`;
    case 'web.compare': return `compare what ${Array.isArray(a.urls) ? a.urls.length : 'several'} pages say`;
    case 'web.table': return `compare ${Array.isArray(a.things) ? a.things.filter((t) => typeof t === 'string').join(', ') : 'things'} on ${Array.isArray(a.urls) ? a.urls.length : 'several'} web pages`;
    case 'look.check': return `look over ${place(s('path'))}`;
    case 'look.picture': return `look at ${place(s('path'))}`;
    case 'search.similar': return `find what is like ${place(s('path'))}`;
    case 'facts.check': return s('path') ? `check the dates and numbers in ${place(s('path'))}` : 'check dates and numbers';
    case 'facts.calc': return 'work numbers out exactly';
    case 'files.list': return 'see which notes and files there are';
    case 'files.search': return s('query') ? `search your notes and files for ${quote(s('query'), 40)}` : 'search your notes and files';
    case 'search.everything': return s('query') ? `search everything you wrote for ${quote(s('query'), 40)}` : 'search everything you wrote';
    case 'files.write': return `write ${place(s('path'))}`;
    case 'files.edit': return `change ${place(s('path'))}`;
    // No count: the title can be drawn while the moves still stream in, and a moved folder carries files of its own.
    case 'files.move': { const moves = Array.isArray(a.moves) ? (a.moves as { from?: unknown }[]) : []; return `move ${moves.length === 1 && !byPattern(moves[0]?.from) ? 'one file or folder' : 'files and folders'} in ${s('folder') ? quote(s('folder')) : 'your workspace'}`; }
    case 'files.rename': return `rename files in ${s('folder') ? quote(s('folder')) : 'your workspace'}`;
    case 'show.list': return `show your ${quote(s('list'))} list beside your work`;
    case 'show.day': return `show ${s('date') === 'today' || !s('date') ? 'today' : s('date')} beside your work`;
    case 'show.thread': return 'show a mail conversation beside your work';
    case 'show.note': return 'show a page of your notes beside your work';
    case 'show.doc': return 'show a document beside your work';
    case 'tasks.list': return s('list') ? `read your ${quote(s('list'))} tasks` : 'read your task lists';
    case 'tasks.plan_day': return 'work out your day from your tasks and calendar';
    case 'tasks.schedule_day': return 'give your tasks their times today, in Tasks and Calendar';
    case 'notes.search': return s('query') ? `search your notes for ${quote(s('query'), 40)}` : 'search your notes';
    case 'code.find': return `find where something is used in ${quote(s('project') || 'a project')}`;
    case 'comments.list': return 'read the comments';
    case 'comments.reply': return 'reply to a comment';
    case 'comments.resolve': return 'mark a comment as resolved';
    case 'images.generate': return 'make a picture';
    case 'music.make_song': return 'have a song made, on this computer when it can, else on your account for about $0.10';
    case 'video.plan_film': return s('project') ? `plan the film ${quote(s('project'))}` : 'plan a film';
    case 'video.make_shot': return s('project') ? `have a shot made for ${quote(s('project'))}, on your account` : 'have a shot made, on your account';
    case 'studio.bass_and_pad': return 'add a bass and a pad to the song';
    case 'terminal.read': return 'read what the terminal shows';
    case 'maps.find': return s('query') ? `look up “${s('query')}” at OpenStreetMap` : 'look a place up at OpenStreetMap';
    case 'health.foods': return 'read the food table';
    case 'health.log': return s('meal') ? `add ${s('meal').toLowerCase()} to Health` : 'add a meal to Health';
    case 'health.days': return 'read your days in Health';
    case 'tasks.add': return newTasks.length > 1 ? `add ${newTasks.length} tasks to ${s('list') || 'Inbox'} in Tasks` : newTasks[0] ? `add ${quote(newTasks[0])} to ${s('list') || 'Inbox'} in Tasks` : 'add a task';
    case 'tasks.update': return extra > 0 ? `change ${extra + 1} tasks${s('list') ? ` in ${s('list')}` : ''}` : s('task') || s('text') ? `change the task ${quote(s('task') || s('text'))}` : 'change a task';
    case 'ways.start': return s('name') ? `try it another way: ${quote(s('name'))}` : 'try it another way';
    case 'ways.compare': return 'compare the two ways';
    case 'projects.list': return s('project') ? `read the project ${quote(s('project'))}` : 'read your projects';
    case 'projects.update': return s('project') ? `change the project ${quote(s('project'))}` : 'change a project';
    case 'play.start': return s('path') ? `start the game ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}` : 'start a game';
    case 'play.check': return s('path') ? `check the game ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}` : 'check a game';
    case 'play.try': return s('path') ? `play the game ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))} to see that it can be won` : 'play a game to see that it can be won';
    case 'circuit.check': return s('path') ? `check the circuit ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}` : 'check a circuit';
    case 'circuit.run': return s('path') ? `try out the circuit ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}` : 'try out a circuit';
    case 'circuit.case': return s('path') ? `make a case for ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}` : 'make a case for a board';
    case 'circuit.board': return s('path') ? `lay out the board of ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}` : 'lay out a board';
    case 'cad.check': return s('path') ? `check the part ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}` : 'check a part';
    case 'pdf.fill': return s('path') ? `fill in the form ${quote(s('path').split('/').pop()!.replace(/\.pdf$/i, ''))}` : 'fill in a form';
    case 'papers.find': return s('query') ? `look for papers on ${quote(s('query'), 60)}` : 'look for a paper';
    case 'papers.add': return 'add a paper to your papers';
    case 'cad.export': return s('path') ? `export the part ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}${s('kind') ? ` as ${s('kind').toUpperCase()}` : ''}` : 'export a part';
    case 'scene.look': return s('path') ? `look at the scene ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}` : 'look at a scene';
    case 'scene.check': return s('path') ? `check the scene ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}` : 'check a scene';
    case 'publish.check': return s('path') ? `check the publication ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}` : 'check a publication';
    case 'motion.check': return s('path') ? `check the animation ${quote(s('path').split('/').pop()!.replace(/\.json$/, ''))}` : 'check an animation';
    case 'mail.search': return s('query') ? `search your mail for ${quote(s('query'), 40)}` : 'look through your mail';
    case 'mail.read': return 'read an email';
    case 'messages.list': return 'look through your chats';
    case 'messages.read': return 'read a chat';
    case 'mail.sort': return 'sort your unread mail';
    case 'mail.draft_replies': { const n = Array.isArray(a.replies) ? a.replies.length : 0; return n === 1 ? 'draft one reply' : `draft ${n} replies`; }
    // A reply says so; a new email says who it is to ("draft an email to Priya"), or that it is new.
    case 'mail.draft': return s('replyTo') || s('reply_to') || s('in_reply_to') ? 'draft a reply for you to send' : s('to') ? `draft an email to ${s('to')}` : 'draft a new email';
    case 'contacts.search': return s('query') ? `look up ${quote(s('query'), 40)} in your contacts` : 'look through your contacts';
    case 'contacts.save': return s('id') ? `change ${s('name') ? quote(s('name')) : 'a contact'} in your contacts` : s('name') ? `add ${quote(s('name'))} to your contacts` : 'add a contact';
    case 'sheets.list': return 'see which workbooks there are';
    case 'sheets.read': return s('workbook') ? `read the workbook ${quote(s('workbook'))}` : 'read a workbook';
    case 'sheets.analyze': return s('workbook') ? `work out numbers from the workbook ${quote(s('workbook'))}` : 'work out numbers from a workbook';
    case 'sheets.chart': return s('workbook') ? `chart data from the workbook ${quote(s('workbook'))}` : 'chart data from a workbook';
    case 'sheets.write': {
      const cells = typeof a.cells === 'object' && a.cells !== null ? Object.keys(a.cells as object) : [];
      const where = cells.length === 1 ? `cell ${cells[0]}` : cells.length > 1 ? `${cells.length} cells` : 'cells';
      return `change ${where} in ${s('workbook') ? quote(s('workbook')) : 'a workbook'}${s('sheet') ? ` › ${s('sheet')}` : ''}`;
    }
    case 'calendar.list': return 'read your calendar';
    case 'calendar.add': return extra > 0 ? `add ${extra + 1} events to ${which()}` : `add ${s('title') ? quote(s('title')) : 'an event'} to ${which()}${s('start') ? ` on ${when(s('start'))}` : ''}`;
    case 'calendar.free': { const people = Array.isArray(a.with) ? (a.with as unknown[]).filter((p): p is string => typeof p === 'string' && p.trim() !== '') : []; return people.length ? `look for a time when you and ${people.join(', ')} are free` : 'look for a free time in your calendar'; }
    case 'calendar.suggest': return extra > 0 ? `suggest ${extra + 1} events for ${which()}` : `suggest ${s('title') ? quote(s('title')) : 'an event'} for ${which()}`;
    case 'calendar.update': return s('title') ? `change the event ${quote(s('title'))} in ${which()}` : `change an event in ${which()}`;
    case 'memory.remember': return s('text') ? `remember that ${quote(s('text'))}` : 'remember something about you';
    case 'memory.forget': return s('text') ? `forget ${quote(s('text'))}` : 'forget something it remembered';
    case 'schedules.add': return s('title') ? `schedule ${quote(s('title'))} at ${s('time') || 'a time'}` : 'schedule a request';
    case 'settings.read': return 'look at your settings';
    case 'settings.change': return `change ${Object.keys((a.changes as object | undefined) ?? {}).length > 1 ? 'some settings' : 'a setting'}`;
    case 'watch.add': case 'watch.page': return s('title') ? `offer to watch for ${quote(s('title'))}` : 'offer to watch for something';
    case 'watch.list': return 'see what it is watching for';
    case 'schedules.list': return 'see what is scheduled';
    case 'sessions.search': return s('query') ? `search your past conversations for ${quote(s('query'), 40)}` : 'search your past conversations';
    case 'web.search': return s('query') ? `search the web for ${quote(s('query'), 60)}` : 'search the web';
    case 'web.read': return s('url') ? `read the page ${host(s('url'))}` : 'read a web page';
    case 'db.list': return 'see your databases and their tables';
    case 'db.query': return `read from the database ${quote(s('database') || 'one of yours')}`;
    case 'db.analyze': return `work out numbers from the database ${quote(s('database') || 'one of yours')}`;
    case 'db.chart': return `chart data from the database ${quote(s('database') || 'one of yours')}`;
    case 'db.column': {
      const [name, table, db] = [quote(s('name') || 'a column'), s('table'), quote(s('database') || 'one of your databases')];
      return s('kind') === 'link' ? `link ${name} in ${table} to ${s('to') || 'another table'}, in ${db}` : s('kind') === 'remove' ? `take away the worked-out column or link ${name} from ${table} in ${db}` : `put the worked-out column ${name} in ${table} in ${db}`;
    }
    case 'db.execute': return `change the database ${quote(s('database') || 'one of yours')}`;
    case 'code.test': return `run the tests of ${quote(s('project') || 'a project')}`;
    case 'code.run': return s('command') ? `run ${quote(s('command'), 60)} in ${quote(s('project') || 'a project')}` : 'run a command';
    case 'code.start': return s('command') ? `start ${quote(s('command'), 60)} in ${quote(s('project') || 'a project')} and keep it running` : 'start a command that keeps running';
    case 'code.search': return s('query') ? `search ${quote(s('project') || 'a project')} for ${quote(s('query'), 60)}` : 'search a project';
    case 'code.preview': return `look at ${s('page') ? quote(s('page')) : 'the page'} of ${quote(s('project') || 'a project')} in the preview`;
    case 'code.output': return 'read what a running command printed';
    case 'code.stop': return 'stop a running command';
    case 'code.commit': return s('message') ? `commit in ${quote(s('project') || 'a project')}: ${quote(s('message'), 60)}` : 'commit the changes';
    case 'code.push': return `push ${quote(s('project') || 'a project')} to its remote`;
    case 'drives.list': return s('drive') ? (s('folder') ? `look in ${quote(s('folder'))} ${onDrive()}` : `look ${onDrive()}`) : 'see your drives';
    case 'drives.read': return `read ${s('path') ? quote(s('path')) : 'a file'} ${onDrive()}`;
    case 'drives.fetch': return `copy ${s('path') ? quote(s('path')) : 'a file'} ${onDrive()} into the workspace`;
    case 'drives.write': return `${s('version') ? 'replace' : 'write'} ${s('path') ? quote(s('path')) : 'a file'} ${onDrive()}${s('from') ? ` with ${quote(s('from'))} from the workspace` : ''}`;
    case 'drives.move': return `move ${s('from') ? quote(s('from')) : 'something'} to ${s('to') ? quote(s('to')) : 'another place'} ${onDrive()}`;
    case 'drives.delete': return `delete ${s('path') ? quote(s('path')) : 'something'} ${onDrive()}`;
    case 'audio.analyze': return s('path') ? `listen to ${quote(s('path').split('/').pop()!)}` : 'listen to a recording';
    case 'audio.picture': return s('path') ? `look at ${quote(s('path').split('/').pop()!)} as a picture of its sound` : 'look at a recording as a picture';
    case 'audio.listen':
      if (hearsHere()) return s('path') ? `listen closely to ${quote(s('path').split('/').pop()!)} on this computer (the sound is not sent anywhere)` : 'listen closely to a recording on this computer';
      return s('path') ? `send part of ${quote(s('path').split('/').pop()!)} to your hearing model to listen to` : 'send a recording to your hearing model';
    case 'audio.compare':
      if (hearsHere()) return s('a') && s('b') ? `listen to ${quote(s('a').split('/').pop()!)} and ${quote(s('b').split('/').pop()!)} on this computer and compare them (the sound is not sent anywhere)` : 'compare two recordings on this computer';
      return s('a') && s('b') ? `send ${quote(s('a').split('/').pop()!)} and ${quote(s('b').split('/').pop()!)} to your hearing model to compare` : 'send two recordings to your hearing model';
    case 'video.clips': return s('project') ? `see the clips in the Video project ${quote(s('project'))}` : 'see your Video projects and clips';
    // The design by its name, not its path ("designs/Charging.design" reads "Charging").
    case 'design.edit': { const n = (s('design').split('/').pop() ?? '').replace(/\.[^.]+$/, ''); return n ? `change the design ${quote(n)}` : 'change a design'; }
    case 'photos.edit': { const n = Array.isArray(a.photos) ? a.photos.length : 0; return `change the look of ${n === 1 ? 'a photo' : n > 1 ? `${n} photos` : 'photos'}${s('album') ? ` in ${quote(s('album'))}` : ''}`; }
    case 'canvas.read': return s('picture') ? `look at the picture ${quote(s('picture'))}` : 'see your pictures';
    case 'canvas.add_layers': { const n = Array.isArray(a.layers) ? a.layers.length : 0; return `add ${n === 1 ? 'a layer' : n > 1 ? `${n} layers` : 'layers'} to ${s('picture') ? `the picture ${quote(s('picture'))}` : 'a picture'}`; }
    case 'skills.list': return 'see your skills';
    case 'skills.read': return s('name') ? `read the skill ${quote(s('name'))}` : 'read a skill';
    default: return null;
  }
}

/**
 * What a tool would do, always in words, for an approval card: the plain sentence when there is one, otherwise the
 * tool named without its code name ("use “echo” from the fake server"). The code name stays in a tooltip.
 */
export function plainUse(name: string, args: unknown): string {
  const said = describeAction(name, args);
  if (said) return said;
  const parts = name.split('.');
  if (parts[0] === 'mcp' && parts.length >= 3) return `use “${parts.slice(2).join(' ')}” from the ${parts[1]} server`;
  return parts.length > 1 ? `use the ${parts[0]} tool “${parts.slice(1).join(' ').replace(/_/g, ' ')}”` : `use “${name.replace(/_/g, ' ')}”`;
}

/** What a finished tool did, in the past tense: "Added “Order brake kit” to P2 build in Tasks". */
const PAST: Record<string, string> = { add: 'Added', try: 'Tried', read: 'Read', write: 'Wrote', change: 'Changed', open: 'Opened', search: 'Searched', draft: 'Drafted', check: 'Checked', see: 'Looked at', suggest: 'Suggested', remember: 'Remembered', forget: 'Forgot', schedule: 'Scheduled', run: 'Ran', start: 'Started', stop: 'Stopped', commit: 'Committed', push: 'Pushed', type: 'Typed', click: 'Clicked', look: 'Looked', use: 'Used', press: 'Pressed', scroll: 'Scrolled', bring: 'Brought', point: 'Pointed', work: 'Worked', give: 'Gave', reply: 'Replied', mark: 'Marked', make: 'Made', find: 'Found', move: 'Moved', rename: 'Renamed', fill: 'Filled', export: 'Exported', show: 'Showed', compare: 'Compared', chart: 'Charted', sort: 'Sorted' };
export function pastAction(name: string, args: unknown): string | null {
  const words = describeAction(name, args);
  if (!words) return null;
  const [first, ...rest] = words.split(' ');
  const past = PAST[first ?? ''];
  if (!past) return words.charAt(0).toUpperCase() + words.slice(1);
  // "see which tabs are open" reads as "Looked at which tabs are open".
  return [past, ...rest].join(' ');
}

/** Where a tool's result can be opened, when it made or changed one thing a person can look at. */
export function toolTarget(name: string, args: unknown): HubTarget | null {
  const a = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  const s = (key: string): string => (typeof a[key] === 'string' ? (a[key] as string).trim() : '');
  if (name === 'tasks.add' || name === 'tasks.update' || name === 'tasks.list') return s('list') || name === 'tasks.add' ? { app: 'tasks', list: s('list') || 'Inbox' } : null;
  if (name === 'sheets.write' || name === 'sheets.read' || name === 'sheets.analyze' || name === 'sheets.chart') return s('workbook') ? { app: 'sheets', workbook: s('workbook'), sheet: s('sheet') || 'Sheet 1' } : null;
  if (name.startsWith('db.')) { const database = s('database').replace(/\.sqlite$/i, ''); return database ? { app: 'database', name: database } : null; }
  // An event Mobius added or moved opens the calendar at its day.
  if (name === 'calendar.add' || name === 'calendar.update' || name === 'calendar.suggest') { const day = /^\d{4}-\d{2}-\d{2}/.exec(s('start'))?.[0]; return day ? { app: 'calendar', date: day } : { app: 'calendar' }; }
  if (name === 'files.write' || name === 'files.edit' || name === 'files.read') {
    const path = s('path').replace(/\\/g, '/');
    const title = titleAt(path) ?? (path.split('/').pop() ?? path).replace(/\.md$/i, '');
    for (const app of ['notes', 'docs', 'slides'] as const) if (path.startsWith(`${app}/`) && path.endsWith('.md')) return { app, path: path.slice(app.length + 1), title };
  }
  return null;
}

/** One line for several of the same finished call in a row: "Added 6 tasks to P2 build". */
export function groupSummary(name: string, argsList: readonly unknown[]): string {
  const n = argsList.length;
  const field = (args: unknown, key: string) => (typeof args === 'object' && args !== null && typeof (args as Record<string, unknown>)[key] === 'string' ? ((args as Record<string, unknown>)[key] as string).trim() : '');
  const same = (key: string) => { const first = field(argsList[0], key); return first && argsList.every((x) => field(x, key) === first) ? first : ''; };
  switch (name) {
    case 'tasks.add': return `Added ${n} tasks${same('list') ? ` to ${same('list')}` : ''}`;
    case 'tasks.update': return `Changed ${n} tasks${same('list') ? ` in ${same('list')}` : ''}`;
    case 'calendar.add': return `Added ${n} events to the calendar`;
    case 'files.write': return `Wrote ${n} files`;
    case 'files.edit': return `Changed ${n} files`;
    case 'files.move': return `Moved files ${n} times${same('folder') ? ` in “${same('folder')}”` : ''}`;
    case 'files.rename': return `Renamed files ${n} times${same('folder') ? ` in “${same('folder')}”` : ''}`;
    case 'files.read': return `Read ${n} files`;
    case 'sheets.write': return `Changed ${n} parts of ${same('workbook') ? `“${same('workbook')}”` : 'your sheets'}`;
    case 'mail.draft': return `Drafted ${n} emails`;
    default: { const one = pastAction(name, argsList[0]) ?? name; return `${one}, and ${n - 1} more like it`; }
  }
}

/** Where a file a turn changed opens: the note, the list, the sheet, the calendar. */
export function changeTarget(path: string): HubTarget | null {
  const raw = path.replace(/\\/g, '/');
  // A page's comments open the page they are on.
  const p = raw.replace(/^(notes|docs|slides|research|reading)\/\.comments\/(.+)\.json$/i, '$1/$2.md');
  const rest = (prefix: string) => p.slice(prefix.length);
  const titled = (prefix: string, ext: RegExp) => { const r = rest(prefix); return { path: r, title: titleAt(p) ?? (r.split('/').pop() ?? r).replace(ext, '') }; };
  if (p.startsWith('notes/')) return { app: 'notes', ...titled('notes/', /\.md$/i) };
  if (p.startsWith('docs/')) return { app: 'docs', ...titled('docs/', /\.md$/i) };
  if (p.startsWith('slides/')) return { app: 'slides', ...titled('slides/', /\.md$/i) };
  if (p.startsWith('tasks/')) return { app: 'tasks', list: rest('tasks/').replace(/\.md$/i, '') };
  if (p.startsWith('sheets/')) { const [workbook, sheet] = rest('sheets/').split('/'); return workbook ? { app: 'sheets', workbook, sheet: (sheet ?? 'Sheet 1').replace(/\.csv$/i, '') } : null; }
  if (p.startsWith('calendar/')) return { app: 'calendar' };
  if (p.startsWith('designs/')) return { app: 'design', ...titled('designs/', /\.json$/i) };
  if (p.startsWith('boards/')) return { app: 'board', ...titled('boards/', /\.json$/i) };
  if (p.startsWith('publish/')) return { app: 'publish', ...titled('publish/', /\.json$/i) };
  if (p.startsWith('motion/')) return { app: 'motion', ...titled('motion/', /\.json$/i) };
  const game = /^play\/([^/]+\/[^/]+?)(?:\.json$| files\/)/i.exec(p);
  if (game) return { app: 'play', path: `${game[1]}.json`, title: game[1]!.split('/')[1]! };
  if (p.startsWith('research/')) return { app: 'research', ...titled('research/', /\.md$/i) };
  if (p.startsWith('reading/')) return { app: 'reader', ...titled('reading/', /\.md$/i) };
  if (p.startsWith('studio/')) return { app: 'studio', ...titled('studio/', /\.json$/i) };
  if (p.startsWith('databases/')) return { app: 'database', name: databaseOfFile(rest('databases/')) ?? rest('databases/').replace(/\.sqlite$/i, '') };
  if (p.startsWith('code/')) { const project = rest('code/').split('/')[0]; return project ? { app: 'code', project } : null; }
  return null;
}

/** What a card about a website says (docs/design/websites.md): the site it would use, or the one step there that can't be
 * taken back. */
export interface SiteAsk {
  final: boolean;
  title: string;
  /** The site as a person knows it: its host. */
  site: string;
  /** Who gets it, for a final step. */
  to: string | null;
  /** Workspace files it may hand over, by name, with their paths. */
  files: { name: string; path: string }[];
  /** What goes, line by line. */
  details: { label: string; value: string }[];
  /** What the person agrees to by it. */
  agrees: string | null;
  go: string;
  refuse: string;
}

export function siteAsk(name: string, args: unknown, forJob = true): SiteAsk | null {
  if (name !== 'browser.act' && name !== 'browser.commit') return null;
  const a = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  const s = (key: string, from: Record<string, unknown> = a): string => (typeof from[key] === 'string' ? (from[key] as string).trim() : '');
  const list = (key: string): unknown[] => (Array.isArray(a[key]) ? a[key] as unknown[] : []);
  let site = s('site');
  try { site = new URL(site).host || site; } catch { /* as it was given */ }
  if (name === 'browser.act') {
    const files = [...new Set(list('files').filter((f): f is string => typeof f === 'string'))].map((path) => ({ name: path.split(/[\\/]/).pop() || path, path }));
    return { final: false, title: `Use ${site || 'this site'}?`, site, to: null, files, details: [], agrees: null, go: forJob ? 'Allow for this job' : 'Allow once', refuse: 'Not now' };
  }
  const details = list('details').filter((d): d is Record<string, unknown> => typeof d === 'object' && d !== null).map((d) => ({ label: s('label', d), value: s('value', d) })).filter((d) => d.label || d.value);
  const ask = s('ask').replace(/[.]$/, '');
  const control = s('control');
  return { final: true, title: ask ? (ask.endsWith('?') ? ask : `${ask}?`) : `Press “${control}”?`, site, to: s('to') || null, files: [], details, agrees: s('agrees') || null, go: control && control.length <= 32 ? control : 'Yes, go ahead', refuse: 'Change something' };
}

/** What a step taken on a page did, for its details: fills and choices in words. */
function siteSteps(args: unknown): string[] {
  const steps = (args as { steps?: unknown } | null)?.steps;
  return (Array.isArray(steps) ? steps : []).filter((t): t is Record<string, unknown> => typeof t === 'object' && t !== null).flatMap((t) => {
    const say = (key: string) => (typeof t[key] === 'string' ? t[key] as string : '');
    switch (t.do) {
      case 'fill': return [`Type “${say('text')}”`];
      case 'pick': return [`Choose “${say('option')}”`];
      case 'attach': return [`Attach ${Array.isArray(t.files) ? t.files.join(', ') : 'files'}`];
      default: return [];
    }
  });
}

/** The verb for what can't be taken back once allowed: Send, Pay, Delete or Run (the same verbs Activity counts as
 * final). Null for everything else. */
export function finalVerb(tool: string): 'Send' | 'Pay' | 'Delete' | 'Run' | null {
  const words = tool.toLowerCase().split(/[.\-_]/);
  const has = (...w: string[]) => words.some((x) => w.includes(x));
  if (has('send')) return 'Send';
  if (has('pay', 'payments')) return 'Pay';
  if (has('delete')) return 'Delete';
  if (has('run', 'push', 'terminal', 'shell')) return 'Run';
  return null;
}

const FINAL_NOTE = { Send: 'Sending', Pay: 'Paying', Delete: 'Deleting', Run: 'Running it' } as const;

/** What the approval card says can't be undone, or null. */
export function finalNote(tool: string): string | null {
  if (tool === 'browser.commit') return 'It can’t be taken back.';
  const verb = finalVerb(tool);
  return verb ? `${FINAL_NOTE[verb]} can\u2019t be undone.` : null;
}
