import { keyOfFile } from '../things';
import { keepFiles, scopeOf, turnId, type KeepScope } from './ReviewStrip';

/**
 * Which turn the changes in front of the person are from, for each app of a conversation. Keep keeps that one. Asked
 * for when Keep is pressed, "the last turn" can already be the next one: the answer waits for that turn's first
 * checkpoint when something else is asked straight after, and what it then changed was kept without being seen.
 */
const shown = new Map<string, string>();
/** The files of the turns read, the newest of them. */
const MOST = 50;
const read = new Map<string, readonly string[]>();
export const TURN_SHOWN_EVENT = 'mobius:turn-shown';

/** A turn's changes were read to be shown. */
export function turnRead(conversation: string, checkpoint: string | null, files: readonly string[]): void {
  const id = turnId(conversation, checkpoint);
  if (!id) return;
  read.delete(id);
  read.set(id, files.map((f) => f.replace(/\\/g, '/')));
  if (read.size > MOST) read.delete(read.keys().next().value!);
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

/** What goes with the thing `file` is: the rest of its folder or the files beside it, its pictures, its comments. */
function goesWith(file: string): (f: string) => boolean {
  const key = keyOfFile(file), stem = file.replace(/\.[^./]+$/, '').toLowerCase(), aSheet = scopeOf(file) === 'sheets';
  return (f) => {
    const low = f.toLowerCase();
    // A workbook is one thing, and each of its sheets is seen by itself.
    return (!aSheet && keyOfFile(f) === key) || low.startsWith(`${stem} files/`) || (low.includes('/.comments/') && low.replace('/.comments/', '/').replace(/\.json$/, '') === stem);
  };
}
/**
 * Keep pressed on one page: that page's change is kept, and what goes with it (and `its`). Another page the same turn
 * changed still waits, to be seen when it is opened.
 */
export async function keepShown(conversation: string, file: string, its?: (f: string) => boolean): Promise<void> {
  const id = await turnShown(conversation, scopeOf(file));
  if (!id) return;
  let files = read.get(id);
  if (!files) {
    const last = await window.mobius.changes?.lastTurn(conversation).catch(() => null);
    files = last && 'files' in last && turnId(conversation, last.checkpoint) === id ? last.files.map((f) => f.replace(/\\/g, '/')) : [];
  }
  const beside = goesWith(file);
  keepFiles(id, [file, ...files.filter((f) => f !== file && (beside(f) || its?.(f)))]);
}
