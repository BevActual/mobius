import type { CalendarWith, Message, TaskFrom, TaskItem } from '@mobius/shared';
import type { HubTarget } from '../work/search-hub';

/**
 * Things that go together: an event keeps the email it came from and the task and document made for it (`with`, in the
 * calendar's own file), and an email knows what Mobius made of it. Shown by GoesWith.tsx and TakenCare.tsx.
 */

/** A task's `with` id: its list and its words. A list's name has no slash. */
export const taskId = (list: string, text: string): string => `${list}/${text}`;
export function taskOf(id: string): { list: string; text: string } {
  const cut = id.indexOf('/');
  return cut < 0 ? { list: 'Inbox', text: id } : { list: id.slice(0, cut), text: id.slice(cut + 1) };
}

/** Kept in files anyone may have written: a part that was not encoded stays as it is. */
const decoded = (part: string): string => { try { return decodeURIComponent(part); } catch { return part; } };

/** Where something opens. */
export function targetOf(w: CalendarWith | TaskFrom): HubTarget | null {
  switch (w.kind) {
    case 'mail': return { app: 'mail', id: w.id };
    case 'task': { const t = taskOf(w.id); return { app: 'tasks', list: t.list, task: t.text }; }
    case 'doc': return { app: 'docs', path: w.id, title: w.title };
    case 'note': return { app: 'notes', path: w.id, title: w.title };
    // Kept in a file anyone may have written: only the web's own addresses open.
    case 'page': return /^https?:\/\//i.test(w.id) ? { app: 'browser', url: w.id } : null;
    // Its account, conversation and message, each encoded, with a slash between.
    case 'message': { const [account, channel, message] = w.id.split('/').map(decoded); return account && channel ? { app: 'messages', account, channel, ...(message ? { message } : {}), title: w.title } : null; }
    case 'board': { const m = /^(.*\.\w+)#([^#/]+)$/.exec(w.id); return m ? { app: 'board', path: m[1]!, title: w.title, item: m[2]! } : { app: 'board', path: w.id, title: w.title }; }
    case 'event': { const cut = w.id.indexOf('/'); return cut < 0 ? null : { app: 'calendar', date: w.id.slice(0, cut), event: w.id.slice(cut + 1) }; }
    default: return null;
  }
}

/** One thing Mobius made in a job, from the calls it took. */
export type Made =
  | { kind: 'event'; id: string; calendar: string; title: string; start: string; suggested?: boolean }
  | { kind: 'task'; list: string; text: string; due: string | null }
  | { kind: 'doc' | 'note'; path: string; title: string };

type Args = Record<string, unknown>;
const record = (v: unknown): Args => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Args) : {});
const str = (a: Args, key: string): string => (typeof a[key] === 'string' ? (a[key] as string).trim() : '');
/** A call and the ones it carries in `more` (batch.rs), each in the call's own list or calendar. */
const each = (args: Args): Args[] => [args, ...(Array.isArray(args.more) ? args.more.map(record) : [])];

/** What the last job in a chat made, each thing once, in the order it was made. Calls that failed made nothing. */
export function madeIn(history: readonly Message[]): Made[] {
  let from = 0;
  for (let i = history.length - 1; i >= 0; i--) if (history[i]!.role === 'user') { from = i; break; }
  const turn = history.slice(from);
  const answers = new Map(turn.flatMap((m) => (m.role === 'tool' && !m.is_error ? [[m.call_id, m.content] as const] : [])));
  const made = new Map<string, Made>();
  for (const call of turn.flatMap((m) => (m.role === 'assistant' ? m.tool_calls : []))) {
    const answer = answers.get(call.id);
    if (answer === undefined) continue;
    const args = record(call.arguments);
    // Claude Code names Mobius's tools with a dash or an underscore for the dot.
    const name = call.name.replace(/^mcp__\w+?__/, '').replace(/[-_]/, '.');
    if (name === 'calendar.add' || name === 'calendar.suggest') {
      let said: unknown = null;
      try { said = JSON.parse(answer.replace(/^<<untrusted-data[^\n]*>>\n|\n<<\/untrusted-data>>$/g, '')); } catch { /* An older core answers in words. */ }
      const list = Array.isArray(said) ? said.map(record) : [record(said)];
      each(args).forEach((a, i) => {
        const got = list[i] ?? {};
        if (typeof got.error === 'string') return;
        const start = str(got, 'start') || str(a, 'start');
        if (start) made.set(`event ${str(got, 'id') || str(a, 'title') + start}`, { kind: 'event', id: str(got, 'id'), calendar: str(got, 'calendar') || str(args, 'calendar') || 'Calendar', title: str(got, 'title') || str(a, 'title'), start, ...(name === 'calendar.suggest' ? { suggested: true } : {}) });
      });
    } else if (name === 'tasks.add') {
      const list = str(args, 'list') || 'Inbox';
      for (const a of Array.isArray(args.tasks) ? args.tasks.map(record) : each(args)) {
        const text = str(a, 'text');
        if (text) made.set(`task ${list}/${text}`, { kind: 'task', list, text, due: /^\d{4}-\d{2}-\d{2}$/.test(str(a, 'due')) ? str(a, 'due') : null });
      }
    } else if (name === 'files.write') {
      const m = /^(docs|notes)\/((?:.*\/)?([^/]+))\.md$/i.exec(str(args, 'path').replace(/\\/g, '/'));
      if (m && !m[2]!.startsWith('.')) made.set(`page ${m[1]}/${m[2]}`, { kind: m[1]!.toLowerCase() === 'docs' ? 'doc' : 'note', path: `${m[2]}.md`, title: m[3]! });
    }
  }
  return [...made.values()];
}

/** A task as it is now, found by its words; null once it has gone. */
export const taskNow = (tasks: readonly TaskItem[], text: string): TaskItem | null => tasks.find((t) => t.text === text) ?? null;

/** Which chat took care of which item last (assign.ts `item`), kept after its Inbox row has gone. */
const KEY = 'mobius.taken-care';
export const TAKEN_EVENT = 'mobius:taken-care';
const MAX = 200;
function jobs(): [string, string][] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((r): r is [string, string] => Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'string') : [];
  } catch { return []; }
}
export const jobFor = (item: string): string | null => jobs().find(([i]) => i === item)?.[1] ?? null;
/** Set when a job for the item starts, and cleared (null) when what it made was taken back. */
export function setJob(item: string, conversation: string | null): void {
  const next = jobs().filter(([i]) => i !== item);
  if (conversation) next.push([item, conversation]);
  try { window.localStorage.setItem(KEY, JSON.stringify(next.slice(-MAX))); } catch { /* Not remembered. */ }
  window.dispatchEvent(new CustomEvent(TAKEN_EVENT, { detail: item }));
}
