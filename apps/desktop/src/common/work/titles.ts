/**
 * Pages' titles as their apps list them ("docs/Documents/Untitled.md" is "Release notes" once it has a heading), so a
 * change, a step of Mobius's or a question names a page by what it says now, not by the file it was made as.
 */
const known = new Map<string, string>();

export function rememberTitles(root: string, notebooks: readonly { pages: readonly { path: string; title: string }[] }[]): void {
  for (const key of [...known.keys()]) if (key.startsWith(`${root}/`)) known.delete(key);
  for (const nb of notebooks) for (const page of nb.pages) if (page.title) known.set(`${root}/${page.path}`, page.title);
}

/** The title of the page at this path of the workspace, when its app has listed it. */
export const titleAt = (path: string): string | undefined => known.get(path);
