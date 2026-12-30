import { scopeOf, turnId, type KeepScope } from './ReviewStrip';

/**
 * Which turn the changes in front of the person are from, for each app of a conversation. Keep keeps that one. Asked
 * for when Keep is pressed, "the last turn" can already be the next one: the answer waits for that turn's first
 * checkpoint when something else is asked straight after, and what it then changed was kept without being seen.
 */
const shown = new Map<string, string>();
export const TURN_SHOWN_EVENT = 'mobius:turn-shown';

/** A turn's changes were read to be shown. */
export function turnRead(conversation: string, checkpoint: string | null, files: readonly string[]): void {
  const id = turnId(conversation, checkpoint);
  if (!id) return;
  let fresh = false;
  for (const scope of new Set<KeepScope>(files.map(scopeOf))) {
    const key = `${conversation}|${scope}`;
    if (shown.get(key) !== id) { shown.set(key, id); fresh = true; }
  }
  if (fresh) window.dispatchEvent(new CustomEvent(TURN_SHOWN_EVENT));
}

/** The turn whose changes to this app's files are shown. One never read here is asked for. */
export async function turnShown(conversation: string, scope: KeepScope): Promise<string | null> {
  const id = shown.get(`${conversation}|${scope}`);
  if (id) return id;
  const last = await window.mobius.changes?.lastTurn(conversation).catch(() => null);
  return last && 'checkpoint' in last ? turnId(conversation, last.checkpoint) : null;
}
