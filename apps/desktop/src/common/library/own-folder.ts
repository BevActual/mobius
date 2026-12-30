import type { NotesState } from './useNotes';

/**
 * The folder new pages go in when none is chosen. The window says which while a space shows (window/desk/useSpaceApp.ts):
 * the space's own, so that work for one is not kept in the folder of another.
 */
type Find = (kind: NotesState['kind'], folders: readonly string[]) => string | null;
let find: Find | null = null;
export const setOwnFolder = (f: Find | null): void => { find = f; };
export const hasOwnFolder = (): boolean => find !== null;

/** That folder, made when it isn't there yet; null when there is no say in it. */
export async function ownFolder(notes: Pick<NotesState, 'kind' | 'notebooks' | 'createNotebook'>): Promise<string | null> {
  const folders = notes.notebooks.map((nb) => nb.name), name = find?.(notes.kind, folders) ?? null;
  return name === null || folders.includes(name) ? name : notes.createNotebook(name);
}
