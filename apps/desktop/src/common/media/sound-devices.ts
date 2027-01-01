import { useEffect, useState, useSyncExternalStore } from 'react';

/** The microphone Mobius hears with and the speaker it talks through (Settings, Voice), kept on this computer as they are its own. */
export type SoundKind = 'microphone' | 'speaker';
export interface SoundDevice { id: string; name: string }
type Chosen = Partial<Record<SoundKind, SoundDevice>>;

const KEY = 'mobius.sound-devices';
const isDevice = (v: unknown): v is SoundDevice => typeof v === 'object' && v !== null && typeof (v as SoundDevice).id === 'string' && (v as SoundDevice).id !== '' && typeof (v as SoundDevice).name === 'string';
export function readChosen(raw: string | null): Chosen {
  try {
    const v = JSON.parse(raw ?? 'null') as Record<string, unknown> | null;
    return { ...(isDevice(v?.microphone) ? { microphone: v.microphone } : {}), ...(isDevice(v?.speaker) ? { speaker: v.speaker } : {}) };
  } catch { return {}; }
}
const stored = (): string | null => { try { return window.localStorage.getItem(KEY); } catch { return null; } };
let chosen: Chosen | null = null;
const now = (): Chosen => (chosen ??= typeof window === 'undefined' ? {} : readChosen(stored()));
const listeners = new Set<() => void>();

/** Null is the one Windows has chosen. */
export function chooseSound(kind: SoundKind, device: SoundDevice | null): void {
  const { [kind]: _gone, ...rest } = now();
  chosen = device ? { ...rest, [kind]: device } : rest;
  try { window.localStorage.setItem(KEY, JSON.stringify(chosen)); } catch { /* for this session only */ }
  for (const l of listeners) l();
}
export const useChosenSound = (kind: SoundKind): SoundDevice | null =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => now()[kind] ?? null, () => null);

/** What to ask for to hear the chosen microphone. Unplugged, the one Windows has chosen is heard instead. */
export function heardFrom(how: MediaTrackConstraints = {}): MediaTrackConstraints | true {
  const mic = now().microphone;
  const ask = { ...(mic ? { deviceId: { ideal: mic.id } } : {}), ...how };
  return Object.keys(ask).length > 0 ? ask : true;
}

/** Plays through the chosen speaker; through the one Windows has chosen when it is unplugged. */
export async function playAloud(player: HTMLAudioElement): Promise<void> {
  const speaker = now().speaker;
  if (speaker) await player.setSinkId?.(speaker.id).catch(() => undefined);
  await player.play();
}

/**
 * The cameras, microphones or speakers there are, looked for only while `on`: asking starts the window's own video and
 * sound services, tens of megabytes that stay. What was found is still known once it is off.
 */
export function useDevices(kind: MediaDeviceKind, on: boolean): SoundDevice[] {
  const [list, setList] = useState<SoundDevice[]>([]);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    const read = () => void navigator.mediaDevices?.enumerateDevices().then((all) => {
      // Names come only once the person has allowed the device; without one there is nothing to choose by.
      if (live) setList(all.filter((d) => d.kind === kind && d.label && d.deviceId && !['default', 'communications'].includes(d.deviceId)).map((d) => ({ id: d.deviceId, name: d.label })));
    }).catch(() => undefined);
    read();
    navigator.mediaDevices?.addEventListener?.('devicechange', read);
    return () => { live = false; navigator.mediaDevices?.removeEventListener?.('devicechange', read); };
  }, [kind, on]);
  return list;
}
