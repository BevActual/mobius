import type { WatchInfo, WatchTold } from '@mobius/shared';

const MIN = 60_000, DAY = 86_400_000, now = Date.now();
const watch = (id: string, app: string, kind: string, title: string, saw: string, more: Partial<WatchInfo> = {}): WatchInfo =>
  ({ id, app, title, saw, what: { kind }, each: false, untilMs: now + 60 * DAY, state: 'on', lookedMs: now - MIN / 2, already: false, ...more });

/** What the preview watches for: made up, and kept while it is open. */
const all: { watches: WatchInfo[]; told: WatchTold[] } = {
  watches: [
    watch('w1', 'browser', 'page', 'The chair costs under $200', '$249', { what: { kind: 'page', url: 'https://hallerhome.example/arne' }, lookedMs: now - 12 * MIN }),
    watch('w2', 'mail', 'noReply', 'A reply from Priya by Thursday', 'No answer yet'),
    watch('w3', 'sheets', 'cell', 'P2 budget, what is left goes under $500', '$1,240'),
    watch('w4', 'files', 'file', 'A PDF arrives in Downloads', 'The last came on Tuesday: Veltro-0417.pdf', { each: true }),
    watch('w5', 'browser', 'page', 'Tickets for the March show', '', { what: { kind: 'page', url: 'https://harbourhall.example/march' }, trouble: { said: 'Can’t see the page: it asks you to sign in', signIn: true } }),
  ],
  told: [],
};
const find = (id: string) => all.watches.find((w) => w.id === id);
export const PREVIEW_WATCHES: Record<string, (...args: never[]) => unknown> = {
  'watches.list': () => structuredClone(all),
  'watches.set': ((id: string, change: Partial<WatchInfo>) => { const w = find(id); if (w) Object.assign(w, change); return { ok: true }; }) as never,
  'watches.remove': ((id: string) => { const was = find(id); all.watches = all.watches.filter((w) => w.id !== id); return { ok: true, was }; }) as never,
  'watches.putBack': ((was: WatchInfo) => { all.watches.push(was); return { ok: true }; }) as never,
  'watches.read': () => ({ ok: true }),
  'watches.look': () => ({ ok: true }),
};
