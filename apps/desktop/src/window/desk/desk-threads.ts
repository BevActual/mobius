import type { ConversationInfo } from '@mobius/shared';
import { changeTarget, toolTarget } from '../../common/work/actions';
import { targetLabel, type HubTarget } from '../../common/work/search-hub';
import type { Item } from '../../mobius/conversation';
import type { WorkProject } from '../work-tabs';
import { thingOf, type DeskThing } from './desk-view';

/** Threads on the Desk (docs/design/desk.md): how they are listed, and what one is about. */

type Listed = Pick<ConversationInfo, 'id' | 'title' | 'messages' | 'updated_ms'>;

/**
 * Every thread by the space it is in: this space's first, then the Desk's, then the others. The one about what is open
 * (each document keeps its own) stands before them all, unless it is the one showing. Those put away come last.
 */
export function threadGroups<T extends Listed>(list: readonly T[], projects: readonly WorkProject[], space: string, query = '', about?: { id: string; label: string } | null, archived: readonly string[] = []): { label: string; chats: T[] }[] {
  const q = query.trim().toLowerCase();
  const all = list.filter((c) => c.messages > 0 && (!q || c.title.toLowerCase().includes(q))).sort((a, b) => b.updated_ms - a.updated_ms);
  const found = all.filter((c) => !archived.includes(c.id));
  const own = about ? found.filter((c) => c.id === about.id) : [];
  const spaceOf = (id: string) => projects.find((p) => p.threads?.includes(id))?.id ?? '';
  const order = [space, ...(space ? [''] : []), ...projects.map((p) => p.id).filter((id) => id !== space)];
  return [
    { label: about ? `About ${about.label}` : '', chats: own },
    ...order.map((id) => ({ label: projects.find((p) => p.id === id)?.name ?? 'Desk', chats: found.filter((c) => spaceOf(c.id) === id && !own.includes(c)) })),
    { label: 'Archived', chats: all.filter((c) => archived.includes(c.id)) },
  ].filter((g) => g.chats.length > 0);
}

/** One thing a thread is about, and whether Mobius changed it there. */
export interface ThreadThing { thing: DeskThing; changed: boolean }

const MOST = 6;

/** What a thread has looked at or changed that can be shown on a card, what it changed first. */
export function thingsIn(items: readonly Item[], files: readonly string[]): ThreadThing[] {
  const out = new Map<string, ThreadThing>();
  const add = (target: HubTarget | null, changed: boolean) => {
    if (!target) return;
    const thing = thingOf({ app: target.app, ref: JSON.stringify(target), label: targetLabel(target) });
    // A list of tasks has no file to draw: its card shows the app's icon.
    if ((thing.path || (target.app === 'tasks' && target.list)) && !out.has(thing.key)) out.set(thing.key, { thing, changed });
  };
  for (const file of files) add(changeTarget(file), true);
  for (const item of [...items].reverse()) if (item.kind === 'tool' && item.status === 'done') add(toolTarget(item.name, item.args), false);
  return [...out.values()].slice(0, MOST);
}

/** What a thread is called until it has a name: the first line of what was asked. */
export function firstWords(items: readonly Item[]): string {
  const said = items.find((i) => i.kind === 'user');
  return said?.kind === 'user' ? (said.text.trim().split('\n')[0] ?? '').slice(0, 80) : '';
}
