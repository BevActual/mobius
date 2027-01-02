import { isNotesFailure, type ContextItem } from '@mobius/shared';
import { linesOf, plainly, type Parcel } from '../../../common/between/handing';
import { isoDay } from '../../../common/time/calendar-view';

/** The page web clippings are kept on. */
export const CLIPPINGS = 'Clippings';

/** The name of the page a selection is from. */
const pageName = (item: ContextItem): string => item.title.replace(/^Selected on /, '');

/**
 * A selection for another app ("Use in…"): in a document or a note the words are quoted as they stand, with a link back
 * under them; on a slide, a whiteboard or in an email they are its lines.
 */
export function clipParcel(item: ContextItem): Parcel {
  const said = item.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean), title = pageName(item);
  const source = /^https?:\/\//.test(item.source) ? `[${plainly(title)}](${item.source.replace(/[()<>\s]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)})` : plainly(title);
  return { from: { title, fresh: `Notes on ${title}` }, words: `${said.map((line) => `> ${plainly(line)}`).join('\n>\n')}\n\nFrom ${source}`, lines: linesOf(item.text) };
}

/** A selection added to the end of a page: quoted, then a link back to where it came from. */
export function withClipping(page: string, item: ContextItem, when: Date = new Date()): string {
  const quote = item.text.trim().split(/\r?\n/).map((line) => `> ${line}`.trimEnd()).join('\n');
  const title = pageName(item).replace(/[[\]]/g, '');
  const day = isoDay(when);
  const source = /^https?:\/\//.test(item.source) ? `[${title}](${item.source})` : title;
  return `${page.trimEnd()}\n\n${quote}\n\n— ${source}, ${day}\n`;
}

/** Keep a selection on the chosen page (`target`, a page path), or on the Clippings page, making that page (and a notebook, if there is none) the first time. */
export async function clipToNotes(item: ContextItem, target = '', /** The day it is from; today without one. */ when: Date = new Date()): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const api = window.mobius.notes;
  if (!api) return { ok: false, error: 'Notes is not available.' };
  const listed = await api.list();
  if (isNotesFailure(listed)) return { ok: false, error: listed.message };
  const notebooks = listed;
  const pages = notebooks.flatMap((nb) => nb.pages);
  // A chosen page that has since been removed falls back to Clippings.
  let path = (target && pages.find((page) => page.path === target)?.path) || pages.find((page) => page.path.endsWith(`/${CLIPPINGS}.md`))?.path;
  if (!path) {
    let notebook = notebooks[0]?.name;
    if (!notebook) {
      const made = await api.createNotebook(CLIPPINGS);
      if (isNotesFailure(made)) return { ok: false, error: made.message };
      notebook = made.name;
    }
    const page = await api.createPage(notebook, CLIPPINGS);
    if (isNotesFailure(page)) return { ok: false, error: page.message };
    path = page.path;
  }
  const current = await api.read(path);
  if (isNotesFailure(current)) return { ok: false, error: current.message };
  const saved = await api.save(path, withClipping(current.content, item, when), current.modified);
  return isNotesFailure(saved) ? { ok: false, error: saved.message } : { ok: true, path };
}
