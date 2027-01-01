import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isNotesFailure, type ChatAccount, type ChatChannel } from '@mobius/shared';
import { callTime, keysToApply, newCallKey, someoneCame, someoneLeft } from './call-keys';
import { callMedia, type CallMedia, type CallPerson } from './call-media';
import type { TeamChat } from './messages-team';
import { Avatar, Button } from '../../ui';

/**
 * Team calls in Messages (docs/design/messages.md, "Team calls"): a call belongs to a team conversation, anyone in it
 * can start or join it, and it goes on while the person reads other conversations. Sound and pictures are sealed end
 * to end with a key per person (call-keys.ts); the keys travel in the room's own encrypted chat.
 */

export interface CallState {
  account: string;
  room: string;
  /** The conversation's name, for the bar shown in other conversations. */
  name: string;
  status: 'joining' | 'in' | 'ended';
  people: CallPerson[];
  mic: boolean;
  camera: boolean;
  /** When this computer joined, in ms. */
  since: number;
  message?: string;
}

/** How often everyone's keys are read again while in a call (also at once when someone comes). */
const KEY_LOOK_MS = 4000;

type Listener = () => void;
let state: CallState | null = null;
const listeners = new Set<Listener>();
const set = (next: CallState | null) => { state = next; for (const run of listeners) run(); };
const patch = (part: Partial<CallState>) => { if (state) set({ ...state, ...part }); };

/** The session behind the call this computer is in: its media, keys and the timer that reads keys again. */
let session: { media: CallMedia; stop: () => void; leave: () => Promise<void> } | null = null;

/** Joins (or starts) the call in a team conversation. One call at a time: joining another leaves this one first. */
export async function joinCall(account: string, room: string, name: string): Promise<void> {
  const api = window.mobius?.messages;
  if (!api?.callJoin || !api.callKey || !api.callKeys || !api.callLeave) return;
  if (session) await leaveCall();
  set({ account, room, name, status: 'joining', people: [], mic: true, camera: false, since: Date.now() });
  const fail = (message: string) => { patch({ status: 'ended', message }); };
  const pass = await api.callJoin(account, room).catch(() => null);
  if (!pass || isNotesFailure(pass)) { fail(pass?.message ?? 'The call could not be joined.'); return; }
  let media: CallMedia;
  try { media = await callMedia(); } catch (e) { void api.callLeave(account, room).catch(() => null); fail(e instanceof Error ? e.message : 'The call could not be joined.'); return; }
  let me: string;
  try { me = await media.connect(pass.url, pass.token); } catch {
    void api.callLeave(account, room).catch(() => null);
    fail('The team’s call server could not be reached.');
    return;
  }

  const applied = new Map<string, string>();
  let here = new Set<string>();
  let live = true;
  const sendKey = async () => {
    const key = newCallKey();
    await media.setKey(me, key);
    await api.callKey!(account, room, pass.call, key).catch(() => null);
  };
  const readKeys = async () => {
    const got = await api.callKeys!(account, room, pass.call).catch(() => null);
    if (!live || !got || isNotesFailure(got)) return;
    for (const k of keysToApply(got.keys, applied, me)) { await media.setKey(k.identity, k.key); applied.set(k.identity, k.key); }
  };
  const seen = () => {
    if (!live) return;
    const people = media.people();
    const now = new Set(people.map((p) => p.identity));
    // Someone left: a new key, so what is said from here on is closed to them. Someone came: read their key now.
    if (someoneLeft(here, now)) { for (const id of here) if (!now.has(id)) applied.delete(id); void sendKey(); }
    if (someoneCame(here, now)) void readKeys();
    here = now;
    const mine = people.find((p) => p.me);
    patch({ status: 'in', people, ...(mine ? { mic: mine.mic, camera: mine.camera } : {}) });
  };
  const stopChange = media.onChange(seen);
  const timer = window.setInterval(() => { void readKeys(); }, KEY_LOOK_MS);
  const stop = () => { live = false; stopChange(); window.clearInterval(timer); };
  media.onEnd((why) => { stop(); session = null; void api.callLeave!(account, room).catch(() => null); patch({ status: 'ended', message: why, people: [] }); });
  session = {
    media,
    stop,
    leave: async () => { stop(); await media.disconnect().catch(() => undefined); await api.callLeave!(account, room).catch(() => null); },
  };
  await sendKey();
  await readKeys();
  here = new Set([me]);
  seen();
}

/** Leaves the call this computer is in; the others make new keys. */
export async function leaveCall(): Promise<void> {
  const s = session;
  session = null;
  set(null);
  if (s) await s.leave();
}

export async function setCallMic(on: boolean) { if (session) { patch({ mic: on }); await session.media.setMic(on).catch(() => patch({ mic: !on })); } }
export async function setCallCamera(on: boolean) {
  if (!session) return;
  patch({ camera: on });
  await session.media.setCamera(on).catch(() => patch({ camera: !on, message: 'The camera could not be turned on.' }));
}

/** Closes the note a call left when it ended. */
export function dismissCall() { if (state?.status === 'ended') set(null); }

export function useCall(): CallState | null {
  return useSyncExternalStore((run) => { listeners.add(run); return () => { listeners.delete(run); }; }, () => state);
}

/** Who is in a team conversation's call now (Matrix ids), looked at every 15 s while it is open. */
export function useCallPeople(account: ChatAccount | null | undefined, channel: ChatChannel | null | undefined, team: boolean): string[] {
  const [people, setPeople] = useState<string[]>([]);
  const id = team && account && channel ? `${account.id}\n${channel.id}` : '';
  useEffect(() => {
    setPeople([]);
    const ask = window.mobius?.messages?.callPeople;
    if (!id || !ask) return;
    const [acc, room] = id.split('\n') as [string, string];
    let live = true;
    const look = () => { void ask(acc, room).then((got) => { if (live && !isNotesFailure(got)) setPeople(got.people); }).catch(() => undefined); };
    look();
    const timer = window.setInterval(look, 15_000);
    return () => { live = false; window.clearInterval(timer); };
  }, [id]);
  return people;
}

/** A person's name in the call: by their team account, from the team's people. */
export function callName(p: CallPerson, team: TeamChat | undefined): string {
  if (p.me) return 'You';
  return team?.people.find((x) => x.account === p.identity)?.name ?? p.identity;
}

function Ticker({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);
  return <span className="messages-call-time">{callTime(now - since)}</span>;
}

function Tile({ person, name }: { person: CallPerson; name: string }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!person.camera || !video.current || !session) return;
    return session.media.attachVideo(person.identity, video.current);
  }, [person.camera, person.identity]);
  return (
    <li className="messages-call-tile" data-speaking={person.speaking || undefined} aria-label={`${name}${person.mic ? '' : ', muted'}${person.speaking ? ', speaking' : ''}`}>
      {person.camera ? <video ref={video} autoPlay playsInline muted={person.me} /> : <Avatar name={person.me ? 'You' : name} size="large" />}
      <span className="messages-call-name">
        {!person.mic && <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4.5a2 2 0 0 1 4 0v5a2 2 0 0 1-4 0v-5ZM5.5 9.5a4.5 4.5 0 0 0 9 0M10 14v2.5M4 4l12 12" /></svg>}
        {name}
      </span>
    </li>
  );
}

/** The call in the open conversation: everyone in it, and Mute, Camera and Leave. */
export function CallBar({ call, team }: { call: CallState; team: TeamChat | undefined }) {
  if (call.status === 'ended') {
    return (
      <div className="messages-call messages-call-ended" role="status">
        <span>{call.message ?? 'The call ended.'}</span>
        <button type="button" className="review-btn" onClick={dismissCall}>OK</button>
      </div>
    );
  }
  return (
    <section className="messages-call" aria-label={`Call in ${call.name}`}>
      {call.status === 'joining'
        ? <p className="messages-call-joining" role="status">Joining the call…</p>
        : <ul className="messages-call-tiles" aria-label="In the call">{call.people.map((p) => <Tile key={p.identity} person={p} name={callName(p, team)} />)}</ul>}
      <div className="messages-call-controls">
        <span className="messages-call-sealed" title="Sound and pictures are sealed on this computer; the call server can’t hear or see them.">
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="9" width="10" height="7.5" rx="1.5" /><path d="M7 9V7a3 3 0 0 1 6 0v2" /></svg>
          Encrypted
        </span>
        {call.status === 'in' && <Ticker since={call.since} />}
        <span className="messages-call-spacer" />
        <button type="button" className="strip-btn" aria-label={call.mic ? 'Mute' : 'Unmute'} aria-pressed={!call.mic} title={call.mic ? 'Mute' : 'Unmute'} disabled={call.status !== 'in'} onClick={() => void setCallMic(!call.mic)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4.5a2 2 0 0 1 4 0v5a2 2 0 0 1-4 0v-5ZM5.5 9.5a4.5 4.5 0 0 0 9 0M10 14v2.5" />{!call.mic && <path d="M4 4l12 12" />}</svg>
        </button>
        <button type="button" className="strip-btn" aria-label={call.camera ? 'Turn camera off' : 'Turn camera on'} aria-pressed={call.camera} title={call.camera ? 'Turn camera off' : 'Turn camera on'} disabled={call.status !== 'in'} onClick={() => void setCallCamera(!call.camera)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="6" width="10" height="8" rx="1.5" /><path d="M13 9l4-2.5v7L13 11" />{!call.camera && <path d="M3 4l14 12" />}</svg>
        </button>
        <Button danger onClick={() => void leaveCall()}>Leave</Button>
      </div>
    </section>
  );
}

/** A slim line in other conversations while this computer is in a call: where it is, go back, or leave. */
export function CallElsewhere({ call, onOpen }: { call: CallState; onOpen: () => void }) {
  return (
    <div className="messages-call-away" role="status">
      <span className="messages-call-dot" aria-hidden="true" />
      <span>In a call in {call.name}</span>
      {call.status === 'in' && <Ticker since={call.since} />}
      <span className="messages-call-spacer" />
      <button type="button" className="review-btn" onClick={onOpen}>Go to call</button>
      <button type="button" className="review-btn" onClick={() => void leaveCall()}>Leave</button>
    </div>
  );
}
