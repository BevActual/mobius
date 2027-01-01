import type { DeviceVoiceStatus, PreferencesSettings } from '@mobius/shared';
import { chatCannotListen } from '../settings/voice-status';

/** What Mobius Live still needs before it can hear you, looked at the first time it starts. */
export type LiveNeed =
  /** Nothing: press and talk. */
  | 'nothing'
  /** Something to listen with. Listening on this computer is free, so that is what is offered. */
  | 'listening';

/** Whether one way of listening can hear you now. A server or a service is taken at its word: trying it is the test. */
function hears(way: PreferencesSettings['listenWith'], baseUrl: string, device: DeviceVoiceStatus | null): boolean {
  if (way === 'off') return false;
  if (way === 'chat') return chatCannotListen(baseUrl) === null;
  if (way === 'device') return device?.state === 'ready';
  return true;
}

export function liveNeeds(preferences: Pick<PreferencesSettings, 'listenWith' | 'listenFallback'>, baseUrl: string, device: DeviceVoiceStatus | null): LiveNeed {
  return hears(preferences.listenWith, baseUrl, device) || hears(preferences.listenFallback, baseUrl, device) ? 'nothing' : 'listening';
}

const MET = 'mobius.live.met';
/** Whether Live has been started before on this computer: its introduction shows once. */
export function liveMet(): boolean {
  try { return localStorage.getItem(MET) === 'yes'; } catch { return true; }
}
export function meetLive(): void {
  try { localStorage.setItem(MET, 'yes'); } catch { /* It shows again next time. */ }
}
