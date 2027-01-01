import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerPhone, onceEach, photoName } from './phone-answers';
import { changeForesight, EMPTY, foresightState, type Ready } from '../apps/home/foresight';

const letter = (over: Partial<Extract<Ready['work'], { type: 'mail' }>> = {}): Ready => ({
  id: 'r1', key: 'k', kind: 'question', about: 'priya', aboutLabel: 'Priya', title: 'Reply to Priya', why: 'She asked about the dock', until: Date.now() + 1e9, ref: {}, source: '', from: 'From Priya’s email', written: 'Hi Priya', at: 1,
  work: { type: 'mail', to: 'priya@example.com', cc: '', subject: 'Dock', replyTo: 'm1', body: 'Hi Priya', ...over },
});
const ask = { requestId: 7, callId: 'c', tool: 'mail.send', arguments: { to: 'sam@example.com' }, onceOnly: true, origin: 'an email from Sam' };
const chat = { id: 'c-1', title: 'Plan the week', updated_ms: 5, messages: 2, activity: 'needs_you', waiting: 1 };

function apis() {
  return {
    mail: { saveDraft: vi.fn(async (d: object) => ({ id: 'd1', ...d })), send: vi.fn(async () => ({ ok: true }) as object) },
    agent: {
      conversations: vi.fn(async () => [chat]), waiting: vi.fn(async () => [ask]), question: vi.fn(async () => null),
      history: vi.fn(async () => [{ role: 'user', text: 'Plan it' }, { role: 'tool', call_id: 'x', name: 'y', content: 'secret', is_error: false }, { role: 'assistant', text: 'Here.', tool_calls: [] }]),
      send: vi.fn(async () => ({ ok: true, turn: 1 }) as object), resolve: vi.fn(async () => ({ ok: true })), answer: vi.fn(async () => ({ ok: true })),
      transcribe: vi.fn(async () => ({ ok: true, text: ' Ask Sam. ' })),
    },
    files: { list: vi.fn(async () => ({ error: 'not there' })), newFolder: vi.fn(async () => ({ ok: true, path: '' })), addFile: vi.fn(async (f: string, n: string) => ({ ok: true, path: `${f}/${n}` })) },
    notes: { list: vi.fn(async () => []), createNotebook: vi.fn(async () => ({ name: 'Phone' })), createPage: vi.fn(async (_: string, t: string) => ({ path: `Phone/${t}.md`, modified: 1 })), save: vi.fn(async () => ({ modified: 2 })) },
  };
}
let api: ReturnType<typeof apis>;
const none = async () => null;
const say = (value: unknown, body: () => Promise<string | null> = none) => answerPhone(value, body, api as never);

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } } });
  changeForesight(() => ({ ...EMPTY, ready: [letter()] }));
  api = apis();
});
afterEach(() => vi.unstubAllGlobals());

describe('what Mobius answers a phone', () => {
  it('lists what is ready and what waits for an answer', async () => {
    expect(await say({ kind: 'waiting' })).toMatchObject({ ok: { items: [{ key: 'ready:r1', app: 'mail', title: 'Reply to Priya' }, { key: 'chat:c-1', app: 'agent' }], chats: [{ conversation: 'c-1' }] } });
  });

  it('says what the person asked to be told of first, an email as one to open', async () => {
    const told = [{ id: 't1', watch: 'w', title: 'The chair is $189', line: 'It was $249', app: 'browser', at: 1, open: { url: 'https://a.example' } }, { id: 't2', watch: 'x', title: 'The quote is in', line: 'Jonas sent it', app: 'mail', at: 2, open: { mail: 'm9' } }];
    Object.assign(api, { watches: { list: async () => ({ watches: [], told }) } });
    const got = await say({ kind: 'waiting' }) as { ok: { items: { key: string; text: string }[] } };
    expect(got.ok.items.slice(0, 2)).toMatchObject([{ key: 'mail:m9', app: 'mail' }, { key: 'told:t1', text: 'It was $249' }]);
  });

  it('leaves out what Foresight had ready once it is off, as Home does', async () => {
    expect(await answerPhone({ kind: 'waiting' }, none, api as never, { foresight: false })).toMatchObject({ ok: { items: [{ key: 'chat:c-1' }] } });
  });

  it('sends a ready email in the person’s own words, once, and takes it off Home', async () => {
    expect(await say({ kind: 'do', act: 'send', key: 'ready:r1', body: 'Yes, 8:30.' })).toEqual({ ok: { said: 'Sent' } });
    expect(api.mail.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ to: 'priya@example.com', body: 'Yes, 8:30.', replyTo: 'm1' }));
    expect(api.mail.send).toHaveBeenCalledTimes(1);
    expect(foresightState().ready).toEqual([]);
    expect(await say({ kind: 'do', act: 'send', key: 'ready:r1' })).toEqual({ error: 'That isn’t waiting any more.' });
  });

  it('says so when it could not be sent, and it is in Drafts', async () => {
    api.mail.send.mockResolvedValueOnce({ ok: false, message: 'No connection.' });
    expect(await say({ kind: 'do', act: 'send', key: 'ready:r1' })).toEqual({ error: 'It wasn’t sent: No connection. It’s in Drafts.' });
  });

  it('never sends one with nobody to send it to; keeping it never sends', async () => {
    changeForesight((s) => ({ ...s, ready: [letter({ to: '' })] }));
    expect(await say({ kind: 'do', act: 'send', key: 'ready:r1' })).toHaveProperty('error');
    expect(await say({ kind: 'do', act: 'keep', key: 'ready:r1' })).toEqual({ ok: { said: 'Kept in Drafts' } });
    expect(api.mail.send).not.toHaveBeenCalled();
  });

  it('allows only what is waiting now, and only once', async () => {
    expect(await say({ kind: 'do', act: 'allow', conversation: 'c-1', requestId: 8 })).toEqual({ error: 'That isn’t waiting any more.' });
    expect(api.agent.resolve).not.toHaveBeenCalled();
    expect(await say({ kind: 'do', act: 'allow', conversation: 'c-1', requestId: 7, duration: 'always' })).toEqual({ ok: { said: 'Allowed once' } });
    expect(api.agent.resolve).toHaveBeenCalledWith(7, true, 'once');
  });

  it('shows a chat without what tools read, and says who asked for a step and that it can’t be undone', async () => {
    const said = (await say({ kind: 'chat', conversation: 'c-1' })) as { ok: { messages: unknown[]; approval: { notes: string[] } } };
    expect(said.ok).toMatchObject({ state: 'needs_you', messages: [{ from: 'you', text: 'Plan it' }, { from: 'mobius', text: 'Here.' }] });
    expect(said.ok.approval.notes).toEqual(['Asked by text in an email from Sam, not by you.', 'Sending can’t be undone.']);
    expect(JSON.stringify(said)).not.toContain('secret');
  });

  it('asks in a chat with no permissions of its own, whatever the phone adds', async () => {
    expect(await say({ kind: 'ask', text: 'Where is it?', runEverything: true, mode: 'x' })).toMatchObject({ ok: { conversation: expect.stringMatching(/^c-/) } });
    expect(api.agent.send).toHaveBeenCalledWith(expect.any(String), 'Where is it?', undefined, { app: 'phone' });
    expect(await say({ kind: 'ask', text: 'More', conversation: 'c-other' })).toHaveProperty('error');
  });

  it('keeps a photo in Files, and only reads when it asks about it', async () => {
    const at = new Date(2026, 11, 24, 12, 14, 5).getTime();
    expect(photoName(at, 'image/jpeg')).toBe('Photo 2026-12-24 12.14.05.jpg');
    vi.useFakeTimers({ now: at + 1000 });
    api.agent.send.mockResolvedValueOnce({ ok: false, error: 'No model.' });
    expect(await say({ kind: 'capture', what: 'photo', mime: 'image/jpeg', at }, async () => 'AQID')).toEqual({ ok: { path: 'Phone photos/Photo 2026-12-24 12.14.05.jpg', problem: 'No model.' } });
    vi.useRealTimers();
    expect(api.agent.send).toHaveBeenCalledWith(expect.any(String), expect.any(String), undefined, { app: 'phone', images: ['data:image/jpeg;base64,AQID'], ask: true });
    expect(await say({ kind: 'capture', what: 'photo', mime: 'text/html', at }, async () => 'AQID')).toHaveProperty('error');
  });

  it('hears a voice note, and keeps it as a note when asked', async () => {
    expect(await say({ kind: 'capture', what: 'voice', mime: 'audio/mp4;codecs=mp4a.40.2' }, async () => 'AQID')).toEqual({ ok: { text: 'Ask Sam.' } });
    expect(await say({ kind: 'do', act: 'note', text: 'Ask Sam: does ../it fit?' })).toEqual({ ok: { said: 'Kept in Notes, in Phone' } });
    expect(api.notes.createPage).toHaveBeenCalledWith('Phone', 'Ask Sam does .. it fit');
  });

  it('keeps a photo taken in Notes as a note of its own, and asks no model about it', async () => {
    const attach = vi.fn(async (_: string, name: string) => ({ ref: `files/${name}`, name }));
    Object.assign(api.notes, { attach });
    expect(await say({ kind: 'capture', what: 'photo', mime: 'image/jpeg', into: 'notes' }, async () => 'AQID')).toMatchObject({ ok: { said: 'Kept in Notes, in Phone' } });
    expect(api.notes.save).toHaveBeenCalledWith(expect.stringMatching(/^Phone\//), expect.stringMatching(/^!\[.*\]\(.*\.jpg.*\)\n$/), 1);
    expect(api.agent.send).not.toHaveBeenCalled();
  });

  it('writes a note of one short line once, not as a title and again under it', async () => {
    await say({ kind: 'do', act: 'note', text: 'Harness, not loom' });
    expect(api.notes.save).toHaveBeenCalledWith('Phone/Harness, not loom.md', '# Harness, not loom\n', 1);
  });

  it('refuses anything else', async () => {
    for (const v of [null, 'x', {}, { kind: 'tools' }, { kind: 'do' }, { kind: 'do', act: 'configure' }, { kind: 'ask', text: ' ' }]) expect(await say(v)).toHaveProperty('error');
  });

  it('does a repeated ask once, and tries again only what did nothing', async () => {
    const once = onceEach(), run = vi.fn(async () => ({ ok: 1 }));
    const a = { kind: 'do', once: 'abcdefgh' };
    await once('Ana', a, run); await once('Ana', a, run);
    expect(run).toHaveBeenCalledTimes(1);
    await once('Sam', a, run);
    expect(run).toHaveBeenCalledTimes(2);
    const bad = vi.fn(async () => ({ error: 'x' }));
    await once('Ana', { kind: 'ask', once: 'ijklmnop' }, bad); await once('Ana', { kind: 'ask', once: 'ijklmnop' }, bad);
    expect(bad).toHaveBeenCalledTimes(2);
    expect(await once('Ana', { kind: 'do' }, run)).toHaveProperty('error');
  });
});
