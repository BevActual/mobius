import type { MadeCard } from '@mobius/shared';
import { parseMade } from '../common/made/made-format';
import type { Item } from './conversation';

/**
 * The cards Mobius made in the turn whose answer is at `index`, for under it: only the turn's last answer has them, and
 * one it put on the Desk is there instead. They are drawn from the call itself, so they are there again after a restart.
 */
export function madeIn(items: readonly Item[], index: number): MadeCard[] {
  return turnOf(items, index).flatMap((i) => shownCard(i) ?? []);
}

/** The steps of the turn whose last answer is at `index`; none for an answer that more came after. */
function turnOf(items: readonly Item[], index: number): readonly Item[] {
  const next = items.findIndex((i, at) => at > index && (i.kind === 'user' || (i.kind === 'assistant' && i.text !== '')));
  if (next >= 0 && items[next]!.kind === 'assistant') return [];
  const from = items.slice(0, index).findLastIndex((i) => i.kind === 'user');
  return items.slice(from + 1, next < 0 ? undefined : next);
}

/** What was compared on the web in the turn whose answer is at `index`: the calls, which the engine keeps the card of. */
export const comparedIn = (items: readonly Item[], index: number): unknown[] => compared(turnOf(items, index));
/** The same for the turn going on, whose cards fill in below everything said so far. */
export const comparedNow = (items: readonly Item[]): unknown[] => compared(items.slice(items.findLastIndex((i) => i.kind === 'user') + 1));
const compared = (items: readonly Item[]): unknown[] => items.flatMap((i) => (i.kind === 'tool' && i.name === 'web.table' && (i.status === 'done' || i.status === 'running') && i.args ? [i.args] : []));

/** The card a step put under the answer, which says all the step's own line would. */
export function shownCard(item: Item): MadeCard | null {
  if (item.kind !== 'tool' || item.name !== 'show.card' || item.status !== 'done') return null;
  const args = item.args as { on?: unknown } | undefined;
  return String(args?.on ?? '').trim().toLowerCase() === 'desk' ? null : parseMade(args);
}

/** The calls that offered to watch for something in the turn whose answer is at `index`; the engine keeps each offer. */
export const offeredIn = (items: readonly Item[], index: number): unknown[] => turnOf(items, index).flatMap((i) => (offered(i) ? [(i as { args?: unknown }).args] : []));
/** A step that has its card under the answer. */
export const offered = (i: Item): boolean => i.kind === 'tool' && (i.name === 'watch.add' || i.name === 'watch.page') && i.status === 'done' && !!i.args;
