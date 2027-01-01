/**
 * What Mobius answers a phone (docs/design/phone.md): the things Home shows as waiting, and the same presses Home has for
 * them. The phone's question is untrusted input, so it is read here field by field, and anything else is refused.
 *
 * A phone may allow one thing once, never for good, and only what is waiting right now. A new chat asked from a phone has
 * the permissions the person chose for all chats, and none that belong to one chat on the computer.
 */
import { MAIN_BOT_ID, conversationIdFor, isNotesFailure, splitContext, splitReads, splitSteps, withSteps, type AgentWaiting, type MobiusBridge, type PhoneAnswered, type PhoneChat, type PhoneItem, type PhoneReady } from '@mobius/shared';
import { describeAction, finalNote, plainUse, previewArguments, siteAsk } from '../common/work/actions';
import { KIND_APP, changeForesight, discard, foresightState, kept, type Ready } from '../apps/home/foresight';
import { fileMarkdown } from '../common/library/note-files';
import { keepWork } from '../apps/home/foresight-keep';
import { aboutOf, doInApp, look, refuse, Refused, textOf, type AppsApi, type Moved } from './phone-apps';

type Api = AppsApi & Partial<Pick<MobiusBridge, 'docs' | 'files' | 'watches'>>;
/** Where a phone's photos are kept, in Files; and its voice notes, in Notes. */
export const PHOTOS = 'Phone photos', NOTES = 'Phone';
const MOST_TEXT = 20_000, MOST_CHATS = 20, MOST_MESSAGES = 40, REMEMBERED = 60;
const ABOUT_PHOTO = withSteps('A photo from my phone', 'I took this photo with my phone. In one or two short sentences, say what it shows and the one most useful thing you could do with it in my apps, as a question. Do nothing yet.');

const GONE = 'That isn’t waiting any more.';

const readyApp = (r: Ready) => (r.work.type === 'doc' ? 'docs' : KIND_APP[r.kind]);
const readyOf = (key: unknown): Ready => foresightState().ready.find((r) => `ready:${r.id}` === key && r.until > Date.now()) ?? refuse(GONE);
const sends = (r: Ready) => r.work.type === 'mail' && r.work.to.trim() !== '';

function saysOf(r: Ready): string {
  if (r.work.type === 'doc') return 'Keep saves it in Docs, in Meetings.';
  if (r.work.type === 'message') return `Keep puts it in your chat with ${r.work.name}, not sent.`;
  return sends(r) ? 'It goes from your own mail account.' : 'Keep puts it in Drafts, where you add who it goes to.';
}

const wants = (w: AgentWaiting): string => describeAction(w.tool, w.arguments) ?? plainUse(w.tool, w.arguments);

/** What a step would use, a line for each part, with nothing left out unsaid. */
function plainly(args: unknown): string {
  const lines = typeof args === 'object' && args !== null ? Object.entries(args).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n') : JSON.stringify(args ?? '');
  return lines.length > 4000 ? `${lines.slice(0, 4000)}\n… and more, on your computer` : lines;
}

/** What a yes about a website covers, said as its card on the computer does. */
function siteNotes(w: AgentWaiting): string[] {
  const ask = siteAsk(w.tool, w.arguments, w.forJob === true);
  if (!ask) return [];
  if (ask.final) return [`${ask.title}${ask.to ? ` It goes to ${ask.to}.` : ''}`];
  return [...(w.forJob ? [`A yes lets Mobius fill in and click on ${ask.site} until this job is done. It asks again before it sends, pays, books or deletes.`] : []), ...(ask.files.length ? [`It may hand this site ${ask.files.map((f) => f.name).join(', ')}.`] : [])];
}

function approvalOf(w: AgentWaiting): NonNullable<PhoneChat['approval']> {
  const shown = previewArguments(w.tool, w.arguments);
  const notes = [
    // As the card on the computer says it: the person may not have asked for this themselves.
    w.origin ? (w.earlier ? `Mobius read ${w.origin} in this thread.` : `Asked by text in ${w.origin}, not by you.`) : null,
    finalNote(w.tool),
    ...siteNotes(w),
  ].filter((n): n is string => n !== null);
  return { requestId: w.requestId, words: wants(w), detail: shown?.text ?? plainly(w.arguments), notes };
}

async function waiting(api: Api, foresight: boolean): Promise<{ items: PhoneItem[]; chats: { conversation: string; title: string; at: number }[] }> {
  const chats = (await api.agent?.conversations().catch(() => [])) ?? [];
  const ready = foresight ? foresightState().ready.filter((r) => r.until > Date.now()) : [];
  const asking = await Promise.all(chats.filter((c) => c.waiting > 0).map(async (c): Promise<PhoneItem> => {
    const w = (await api.agent!.waiting(c.id).catch(() => []))[0];
    return { key: `chat:${c.id}`, app: 'agent', title: c.title.trim() || 'New thread', text: w ? `Wants to ${wants(w)}` : 'Mobius has a question' };
  }));
  // What the person asked to be told of, newest first. An email opens as itself; the rest is said whole in its row.
  const told = ((await api.watches?.list().catch(() => null))?.told ?? []).map((t): PhoneItem => ({ key: t.open?.mail ? `mail:${t.open.mail}` : `told:${t.id}`, app: t.app, title: t.title, text: t.line })).reverse();
  return {
    items: [...told, ...ready.map((r) => ({ key: `ready:${r.id}`, app: readyApp(r), title: r.title, text: r.why })), ...asking],
    chats: [...chats].sort((a, b) => b.updated_ms - a.updated_ms).slice(0, MOST_CHATS).map((c) => ({ conversation: c.id, title: c.title.trim() || 'New thread', at: c.updated_ms })),
  };
}

async function chat(api: Api, id: string): Promise<PhoneChat> {
  const agent = api.agent ?? refuse('Mobius is not available.');
  const info = (await agent.conversations()).find((c) => c.id === id) ?? refuse('That thread isn’t there any more.');
  const [history, asks, question] = await Promise.all([agent.history(id), agent.waiting(id), agent.question(id)]);
  const messages: PhoneChat['messages'] = [];
  for (const m of history) {
    if (m.role === 'tool') continue;
    const text = (m.role === 'user' ? splitSteps(splitContext(splitReads(m.text)).text).shown : m.text).trim();
    if (text) messages.push({ from: m.role === 'user' ? 'you' : 'mobius', text: text.slice(0, MOST_TEXT) });
  }
  const state = asks[0] || question ? 'needs_you' : info.activity === 'working' ? 'working' : info.activity === 'failed' ? 'failed' : 'done';
  return {
    conversation: id, title: info.title.trim() || 'New thread', state, messages: messages.slice(-MOST_MESSAGES),
    ...(asks[0] ? { approval: approvalOf(asks[0]) } : {}),
    ...(question ? { question: { callId: question.callId, text: question.question, choices: question.choices } } : {}),
  };
}

async function ask(api: Api, text: string, conversation: string | undefined, options: { images?: string[]; ask?: boolean } = {}): Promise<{ conversation: string }> {
  const agent = api.agent ?? refuse('Mobius is not available.');
  if (conversation && !(await agent.conversations()).some((c) => c.id === conversation)) refuse('That thread isn’t there any more.');
  const id = conversation ?? conversationIdFor(MAIN_BOT_ID, crypto.randomUUID());
  const sent = await agent.send(id, text, undefined, { app: 'phone', ...options });
  if (!sent.ok) refuse(sent.error);
  return { conversation: id };
}

/** "Photo 2026-12-24 12.14.05.jpg": the time it was taken, in this computer's own time. */
export function photoName(at: number, mime: string): string {
  const d = new Date(at), two = (n: number) => String(n).padStart(2, '0');
  return `Photo ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.${mime === 'image/png' ? 'png' : 'jpg'}`;
}

/** A new page in the notebook a phone's notes go in. */
async function newNote(api: Api, title: string): Promise<{ path: string; modified: number }> {
  const notes = api.notes ?? refuse('Notes is not available.');
  const books = await notes.list();
  if (isNotesFailure(books)) return refuse(books.message);
  if (!books.some((b) => b.name === NOTES)) {
    const made = await notes.createNotebook(NOTES);
    if (isNotesFailure(made)) return refuse(made.message);
  }
  const page = await notes.createPage(NOTES, title);
  return isNotesFailure(page) ? refuse(page.message) : page;
}

async function capture(api: Api, a: Record<string, unknown>, body: () => Promise<string | null>, moved: (to: Moved) => void): Promise<unknown> {
  const mime = textOf(a.mime, 60).split(';')[0]!;
  const data = (await body()) || refuse('Nothing came with that.');
  if (a.what === 'voice') {
    const heard = (await api.agent?.transcribe(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer, mime)) ?? refuse('Mobius can’t listen here.');
    if (!heard.ok) return refuse(heard.error);
    return { text: heard.text.trim() };
  }
  if (a.what !== 'photo' || !['image/jpeg', 'image/png'].includes(mime)) return refuse('Mobius can’t open that picture.');
  const files = api.files, at = typeof a.at === 'number' && Number.isFinite(a.at) && a.at > 0 && a.at < Date.now() + 86_400_000 ? a.at : Date.now();
  if (a.into === 'notes') {
    const page = await newNote(api, photoName(at, mime).replace(/\.\w+$/, '')), put = await api.notes?.attach?.(page.path, photoName(at, mime), data);
    if (!put) return refuse('Notes is not available.');
    if (isNotesFailure(put)) return refuse(put.message);
    const saved = await api.notes!.save(page.path, `${fileMarkdown(put.ref, put.name, true)}\n`, page.modified);
    if (isNotesFailure(saved)) return refuse(saved.message);
    moved('notes');
    return { said: `Kept in Notes, in ${NOTES}`, path: page.path };
  }
  if (!files?.addFile || !files.newFolder) return refuse('Files is not available.');
  const there = await files.list(PHOTOS);
  if ('error' in there) await files.newFolder('', PHOTOS);
  const put = await files.addFile(PHOTOS, photoName(at, mime), data);
  if (!put.ok) return refuse(put.error);
  // Kept already, so a model that can't look at pictures loses nothing. It only reads until the person says what to do.
  const asked = await ask(api, ABOUT_PHOTO, undefined, { images: [`data:${mime};base64,${data}`], ask: true }).catch((e: unknown) => ({ problem: e instanceof Refused ? e.message : 'Mobius could not be asked.' }));
  return { path: put.path, ...asked };
}

async function act(api: Api, a: Record<string, unknown>, moved: (to: Moved) => void): Promise<unknown> {
  const { agent, mail, notes } = api;
  switch (a.act) {
    case 'discard': {
      const r = readyOf(a.key);
      const { state, learned } = discard(foresightState(), r.id, Date.now());
      changeForesight(() => state);
      return { said: learned ? `Mobius will leave out “${learned.label}” from now on` : 'Discarded' };
    }
    case 'keep': case 'send': {
      const was = readyOf(a.key), r: Ready = a.body === undefined ? was : { ...was, work: { ...was.work, body: textOf(a.body) } };
      if (a.act === 'keep') {
        const done = await keepWork(r, api);
        if ('error' in done) return refuse(done.error);
        changeForesight((s) => kept(s, r, Date.now()));
        moved(r.work.type);
        return { said: done.said };
      }
      const { work } = r;
      if (work.type !== 'mail' || !sends(r) || !mail) return refuse('That can’t be sent from here.');
      const draft = await mail.saveDraft({ to: work.to, cc: work.cc, body: work.body, replyTo: work.replyTo, ...(work.subject ? { subject: work.subject } : {}) });
      if (isNotesFailure(draft)) return refuse(draft.message);
      // In Drafts now, whatever becomes of the sending: it is there once, and not on the Desk as well.
      changeForesight((s) => kept(s, r, Date.now()));
      const sent = await mail.send(draft.id);
      moved('mail');
      return isNotesFailure(sent) ? refuse(`It wasn’t sent: ${sent.message} It’s in Drafts.`) : { said: 'Sent' };
    }
    case 'allow': case 'deny': {
      const id = textOf(a.conversation, 200);
      if (!(await agent?.waiting(id))?.some((w) => w.requestId === a.requestId)) return refuse(GONE);
      const done = await agent!.resolve(a.requestId as number, a.act === 'allow', 'once');
      return done.ok ? { said: a.act === 'allow' ? 'Allowed once' : 'Not allowed' } : refuse(done.error);
    }
    case 'answer': {
      const id = textOf(a.conversation, 200), open = await agent?.question(id);
      if (!open || open.callId !== a.callId) return refuse(GONE);
      const done = await agent!.answer(id, open.callId, textOf(a.text));
      return done.ok ? { said: 'Answered' } : refuse(done.error);
    }
    case 'note': {
      const text = textOf(a.text);
      const title = text.trim().split('\n')[0]!.replace(/[^\p{L}\p{N} ,.'’-]+/gu, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 7).join(' ').slice(0, 60).replace(/[ .,]+$/, '') || 'Voice note';
      const page = await newNote(api, title);
      const saved = await notes!.save(page.path, text.trim() === title ? `# ${title}\n` : `# ${title}\n\n${text.trim()}\n`, page.modified);
      if (isNotesFailure(saved)) return refuse(saved.message);
      moved('notes');
      return { said: `Kept in Notes, in ${NOTES}` };
    }
    default: return (await doInApp(api, a, moved)) ?? refuse('Mobius didn’t understand that.');
  }
}

/** Answers one question from a phone. */
export async function answerPhone(value: unknown, body: () => Promise<string | null>, api: Api, { moved = () => undefined, foresight = true }: { moved?: (to: Moved) => void; /** Whether Foresight is on: turned off, Home doesn't show what it has either. */ foresight?: boolean } = {}): Promise<PhoneAnswered> {
  const a = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  try {
    switch (a.kind) {
      case 'waiting': return { ok: await waiting(api, foresight) };
      case 'open': {
        const r = readyOf(a.key), { work } = r;
        return { ok: { key: `ready:${r.id}`, app: readyApp(r), title: r.title, why: r.why, to: work.type === 'mail' ? work.to : work.type === 'message' ? work.name : '', subject: work.type === 'mail' ? work.subject : work.type === 'doc' ? work.title : '', body: work.body, from: r.from, says: saysOf(r), sends: sends(r) } satisfies PhoneReady };
      }
      case 'chat': return { ok: await chat(api, textOf(a.conversation, 200)) };
      case 'look': return { ok: await look(api, a, () => waiting(api, foresight), new Set(foresight ? foresightState().ready.flatMap((r) => (r.ref.mail ? [r.ref.mail] : [])) : [])) };
      case 'ask': return { ok: await ask(api, aboutOf(a.about) === null ? textOf(a.text) : withSteps(textOf(a.text), aboutOf(a.about)!), a.conversation === undefined ? undefined : textOf(a.conversation, 200)) };
      case 'capture': return { ok: await capture(api, a, body, moved) };
      case 'do': return { ok: await act(api, a, moved) };
      default: return refuse('Mobius didn’t understand that.');
    }
  } catch (e) {
    return { error: e instanceof Refused ? e.message : 'Something went wrong on your computer.' };
  }
}

/** Remembers what was answered to each phone's `once`, so an ask whose answer was lost is not done twice. */
export function onceEach(): (phone: string, ask: unknown, run: () => Promise<PhoneAnswered>) => Promise<PhoneAnswered> {
  const done = new Map<string, Promise<PhoneAnswered>>();
  return (phone, value, run) => {
    const a = value as { kind?: unknown; once?: unknown } | null;
    if (!a || (a.kind !== 'ask' && a.kind !== 'do' && a.kind !== 'capture')) return run();
    if (typeof a.once !== 'string' || a.once.length < 8 || a.once.length > 80) return Promise.resolve({ error: 'Mobius didn’t understand that.' });
    const key = `${phone}\n${a.once}`, was = done.get(key);
    if (was) return was;
    const now = run();
    done.set(key, now);
    // One that did nothing may be tried again.
    void now.then((r) => { if ('error' in r) done.delete(key); });
    for (const old of done.keys()) { if (done.size <= REMEMBERED) break; done.delete(old); }
    return now;
  };
}
