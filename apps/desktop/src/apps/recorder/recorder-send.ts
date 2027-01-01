/** A recording's way into other apps: a page, a deck or an email made with the film or picture already in it. */
import { isNotesFailure, type MailDraft } from '@mobius/shared';
import { fileMarkdown } from '../../common/library/note-files';
import { blankSlide, writeDeck, type Box } from '../slides/slides-format';

/** `ratio` is how wide it is for its height. */
export interface SentFile { name: string; data: string; picture: boolean; ratio: number }
export type Sent = { path: string; title: string } | { problem: string };

/** The biggest a box can be on a 16:9 slide for something this wide for its height, in the middle. */
export function boxFor(kind: 'video' | 'picture', src: string, ratio: number): Box {
  const slide = 16 / 9, room = 88;
  const w = ratio >= slide ? room : (room * ratio) / slide, h = ratio >= slide ? (room * slide) / ratio : room;
  const tidy = (n: number) => Math.round(n * 10) / 10;
  return { kind, x: tidy((100 - w) / 2), y: tidy((100 - h) / 2), w: tidy(w), h: tidy(h), src };
}

const APPS = { notes: 'Notes', docs: 'Docs', slides: 'Slides' } as const;
/** A new page in `folder` (made when there is none) of Notes, Docs or Slides, with the file in it. */
async function newPage(app: keyof typeof APPS, folder: string | undefined, first: string, title: string, file: SentFile, words: (ref: string, name: string) => string): Promise<Sent> {
  const api = window.mobius[app];
  if (!api?.attach) return { problem: `${APPS[app]} is not available.` };
  let into = folder;
  if (!into) {
    const made = await api.createNotebook(first);
    if (isNotesFailure(made)) return { problem: made.message };
    into = made.name;
  }
  const page = await api.createPage(into, title);
  if (isNotesFailure(page)) return { problem: page.message };
  const got = await api.attach(page.path, file.name, file.data);
  if (!('ref' in got)) {
    // Nothing is left behind that says less than was asked for.
    await api.trash?.(page.path);
    return { problem: got.message };
  }
  const saved = await api.save(page.path, words(got.ref, got.name), null);
  if (isNotesFailure(saved)) return { problem: saved.message };
  return { path: page.path, title: page.path.split('/').pop()!.replace(/\.md$/i, '') };
}

export const toNote = (folder: string | undefined, title: string, file: SentFile, said: string): Promise<Sent> =>
  newPage('notes', folder, 'Notes', title, file, (ref, name) => `# ${title}\n\n${fileMarkdown(ref, name, true)}\n${said ? `\n${said}\n` : ''}`);

/** A document with a picture in it. Docs shows the page's own name as its title, so the page starts with the picture. It has no player for a film. */
export const toDoc = (folder: string | undefined, title: string, file: SentFile): Promise<Sent> =>
  newPage('docs', folder, 'Documents', title, file, (ref, name) => `${fileMarkdown(ref, name, true)}\n`);

export const toDeck = (folder: string | undefined, title: string, file: SentFile): Promise<Sent> =>
  newPage('slides', folder, 'Presentations', title, file, (ref) => writeDeck([{ ...blankSlide(), boxes: [boxFor(file.picture ? 'picture' : 'video', ref, file.ratio)] }]));

/** A draft with the file attached. Nothing is sent. */
export async function toDraft(account: string | undefined, title: string, file: SentFile): Promise<{ draft: MailDraft } | { problem: string }> {
  const api = window.mobius.mail;
  if (!api?.attach) return { problem: 'Mail is not available.' };
  if (!account) return { problem: 'Connect an email account in Mail first.' };
  const draft = await api.saveDraft({ account, to: '', cc: '', subject: title, body: '', replyTo: null, by: 'you' });
  if (isNotesFailure(draft)) return { problem: draft.message };
  const kept = await api.attach(draft.id, file.name, file.data);
  if (isNotesFailure(kept)) { await api.deleteDraft(draft.id); return { problem: kept.message }; }
  return { draft: kept };
}
