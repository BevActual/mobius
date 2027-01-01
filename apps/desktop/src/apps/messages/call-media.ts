import { keyBytes } from './call-keys';

/**
 * The sound and pictures of a team call. The window talks to the team's own LiveKit server (the host hands out a pass
 * with callJoin); every frame is sealed on this computer with per-person keys before it leaves, so the server carries
 * only what it can't read. LiveKit is loaded only when a call starts. Tests swap in their own media through
 * `window.__mobiusCallMedia`.
 */

/** One person in the call, as the call sees them: `identity` is their team account. */
export interface CallPerson { identity: string; me: boolean; mic: boolean; camera: boolean; speaking: boolean }

export interface CallMedia {
  /** Joins with a pass; resolves with this computer's own identity in the call. Sound is on, the camera off. */
  connect(url: string, token: string): Promise<string>;
  /** Gives the call one person's key (base64): this computer's own seals what it sends, everyone else's opens theirs. */
  setKey(identity: string, key: string): Promise<void>;
  setMic(on: boolean): Promise<void>;
  setCamera(on: boolean): Promise<void>;
  people(): CallPerson[];
  /** Called when anyone comes, goes, speaks or turns their sound or camera on or off; returns a stop. */
  onChange(run: () => void): () => void;
  /** Called once if the call drops by itself (the server went away, or this computer was removed). */
  onEnd(run: (why: string) => void): void;
  /** Shows one person's camera in a video element; returns a stop. */
  attachVideo(identity: string, el: HTMLVideoElement): () => void;
  disconnect(): Promise<void>;
}

type TestMedia = { __mobiusCallMedia?: () => CallMedia };

/** The call media for this window: the test's when one is set, else LiveKit. */
export async function callMedia(): Promise<CallMedia> {
  const test = (window as unknown as TestMedia).__mobiusCallMedia;
  if (test) return test();
  return liveKitMedia();
}

async function liveKitMedia(): Promise<CallMedia> {
  const lk = await import('livekit-client');
  if (!lk.isE2EESupported()) throw new Error('This window can’t seal a call end to end, so it won’t join one.');

  /** One key per person, at key index 0; LiveKit's own shared-key provider can't hold more than one. */
  class PersonKeys extends lk.BaseKeyProvider {
    constructor() { super({ sharedKey: false, ratchetWindowSize: 0, failureTolerance: -1 }); }
    async set(identity: string, key: string) {
      const bytes = keyBytes(key);
      const material = await lk.createKeyMaterialFromBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      this.onSetEncryptionKey(material, identity, 0);
    }
  }
  const keys = new PersonKeys();
  const worker = new Worker(new URL('livekit-client/e2ee-worker', import.meta.url), { type: 'module' });
  const room = new lk.Room({ adaptiveStream: true, dynacast: true, encryption: { keyProvider: keys, worker } });
  const sound = document.createElement('div');
  sound.hidden = true;
  sound.className = 'messages-call-sound';
  document.body.appendChild(sound);

  const listeners = new Set<() => void>();
  const changed = () => { for (const run of listeners) run(); };
  let ended: ((why: string) => void) | null = null;
  let leaving = false;
  const E = lk.RoomEvent;
  for (const e of [E.ParticipantConnected, E.ParticipantDisconnected, E.ActiveSpeakersChanged, E.TrackMuted, E.TrackUnmuted, E.LocalTrackPublished, E.LocalTrackUnpublished, E.TrackSubscribed, E.TrackUnsubscribed]) room.on(e, changed);
  room.on(E.TrackSubscribed, (track) => { if (track.kind === lk.Track.Kind.Audio) sound.appendChild(track.attach()); });
  room.on(E.TrackUnsubscribed, (track) => { for (const el of track.detach()) el.remove(); });
  room.on(E.Disconnected, () => { sound.remove(); worker.terminate(); if (!leaving) ended?.('The call ended.'); });

  const person = (p: InstanceType<typeof lk.Participant>, me: boolean): CallPerson => ({
    identity: p.identity, me, mic: p.isMicrophoneEnabled, camera: p.isCameraEnabled, speaking: p.isSpeaking,
  });
  const find = (identity: string) => (room.localParticipant.identity === identity ? room.localParticipant : room.remoteParticipants.get(identity));

  return {
    async connect(url, token) {
      await room.setE2EEEnabled(true);
      await room.connect(url, token);
      await room.localParticipant.setMicrophoneEnabled(true).catch(() => undefined);
      return room.localParticipant.identity;
    },
    setKey: (identity, key) => keys.set(identity, key),
    async setMic(on) { await room.localParticipant.setMicrophoneEnabled(on); changed(); },
    async setCamera(on) { await room.localParticipant.setCameraEnabled(on); changed(); },
    people: () => [person(room.localParticipant, true), ...[...room.remoteParticipants.values()].map((p) => person(p, false))],
    onChange(run) { listeners.add(run); return () => { listeners.delete(run); }; },
    onEnd(run) { ended = run; },
    attachVideo(identity, el) {
      const track = find(identity)?.getTrackPublication(lk.Track.Source.Camera)?.track;
      if (!track) return () => undefined;
      track.attach(el);
      return () => { track.detach(el); };
    },
    async disconnect() { leaving = true; await room.disconnect(); },
  };
}
