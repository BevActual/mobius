import type { MadeCard } from '@mobius/shared';
import { parseMade } from '../common/made/made-format';
import type { Item } from './conversation';

/**
 * The cards Mobius made in the turn whose answer is at `index`, for under it: only the turn's last answer has them, and
 * one it put on the Desk is there instead. They are drawn from the call itself, so they are there again after a restart.
 */
export function madeIn(items: readonly Item[], index: number): MadeCard[] {
  const next = items.findIndex((i, at) => at > index && (i.kind === 'user' || (i.kind === 'assistant' && i.text !== '')));
  if (next >= 0 && items[next]!.kind === 'assistant') return [];
  const from = items.slice(0, index).findLastIndex((i) => i.kind === 'user');
  return items.slice(from + 1, next < 0 ? undefined : next).flatMap((i) => shownCard(i) ?? []);
}

/** The card a step put under the answer, which says all the step's own line would. */
export function shownCard(item: Item): MadeCard | null {
  if (item.kind !== 'tool' || item.name !== 'show.card' || item.status !== 'done') return null;
  const args = item.args as { on?: unknown } | undefined;
  return String(args?.on ?? '').trim().toLowerCase() === 'desk' ? null : parseMade(args);
}
