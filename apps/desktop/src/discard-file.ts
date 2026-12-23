import { undoAt } from './ReviewStrip';

/** Fired with the reason when a Discard could not be done; the window says it at its foot (window/useAsking.tsx). */
export const NOT_DISCARDED = 'mobius:not-discarded';

/**
 * Puts these files back as they were before the conversation's last turn, and says why when that is refused (someone
 * changed one since). False means the change is still there, so whatever shows it must go on showing it.
 */
export async function discardFiles(conversation: string, paths: readonly string[]): Promise<boolean> {
  const result = await undoAt(conversation, paths);
  if (!result.ok) window.dispatchEvent(new CustomEvent<string>(NOT_DISCARDED, { detail: result.partly ? result.error : `Not discarded. ${result.error}` }));
  return result.ok;
}
