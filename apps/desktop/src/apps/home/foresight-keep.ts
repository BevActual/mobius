/**
 * What Keep does with something ready (docs/design/foresight.md): a draft in Mail, a page in Docs, words waiting in a
 * chat's message box. Nothing is sent. Each can be taken back.
 */
import { isNotesFailure, type MobiusBridge } from '@mobius/shared';
import { conversationKey, hasDraft, messagesPrefs, setDraft } from '../messages/messages-prefs';
import { asPage, type Ready } from './foresight';
import type { HubTarget } from '../../common/work/search-hub';

/** The folder in Docs that briefs go in. */
export const BRIEFS = 'Meetings';
export interface KeptWork { /** "Kept in Drafts". */ said: string; /** Where it is now; `drafts` for Mail's Drafts. */ open: HubTarget | 'drafts'; undo: () => Promise<void> }
type Api = Partial<Pick<MobiusBridge, 'mail' | 'docs' | 'calendar'>>;

export async function keepWork(r: Ready, api: Api): Promise<KeptWork | { error: string }> {
  const { work } = r;
  if (work.type === 'message') {
    const key = conversationKey(work.account, work.channel);
    if (hasDraft(messagesPrefs(), key)) return { error: `You already have something written to ${work.name}.` };
    setDraft(key, work.body);
    return { said: `Kept in your chat with ${work.name}, not sent`, open: { app: 'open', id: 'messages' }, undo: async () => { if (messagesPrefs().drafts[key] === work.body) setDraft(key, ''); } };
  }
  if (work.type === 'mail') {
    const { mail } = api;
    if (!mail) return { error: 'Mail is not available.' };
    const draft = await mail.saveDraft({ to: work.to, cc: work.cc, body: work.body, replyTo: work.replyTo, ...(work.subject ? { subject: work.subject } : {}) });
    if (isNotesFailure(draft)) return { error: draft.message };
    return { said: 'Kept in Drafts', open: 'drafts', undo: async () => { await mail.deleteDraft(draft.id); } };
  }
  const { docs, calendar } = api;
  if (!docs) return { error: 'Docs is not available.' };
  const folders = await docs.list();
  if (isNotesFailure(folders)) return { error: folders.message };
  if (!folders.some((f) => f.name === BRIEFS)) {
    const made = await docs.createNotebook(BRIEFS);
    if (isNotesFailure(made)) return { error: made.message };
  }
  const page = await docs.createPage(BRIEFS, work.title);
  if (isNotesFailure(page)) return { error: page.message };
  const saved = await docs.save(page.path, `# ${work.title}\n\n${asPage(work.body)}\n`, page.modified);
  if (isNotesFailure(saved)) return { error: saved.message };
  // On the event too, so it is there when the meeting starts. The page is kept whether or not that worked.
  const ref = r.ref.event;
  const event = ref && calendar ? await calendar.events(ref.start.slice(0, 10), ref.start.slice(0, 10)).then((l) => (isNotesFailure(l) ? undefined : l.find((e) => e.id === ref.id && e.start === ref.start)), () => undefined) : undefined;
  const linked = event && !event.readOnly && !event.repeats;
  if (linked) await calendar!.update(event.calendar, event.id, { with: [...(event.with ?? []), { kind: 'doc', id: page.path, title: work.title }] }).catch(() => undefined);
  return {
    said: 'Kept in Docs', open: { app: 'docs', path: page.path, title: work.title },
    undo: async () => {
      await docs.trash?.(page.path);
      if (linked) await calendar!.update(event.calendar, event.id, { with: event.with ?? [] }).catch(() => undefined);
    },
  };
}
