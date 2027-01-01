/** What Music keeps for itself with the Desk on: the foot's places, the full set of tools, and what stays open at the side. */

/** What the bottom area shows: with the Desk off only a track's notes or its devices. */
export type Detail = 'sound' | 'notes' | 'device' | 'mixer';
/** The foot's places, in the order they stand. */
export const footTabs: readonly { value: Detail; label: string }[] = [
  { value: 'sound', label: 'Sound' }, { value: 'notes', label: 'Notes' }, { value: 'device', label: 'Effects' }, { value: 'mixer', label: 'Mixer' },
];

/** How wide the tracks' names are: names alone, or with their volume, mute and solo. */
export const DESK_HEAD_W = 160;
export const DESK_HEAD_FULL_W = 228;

export const FULL_KEY = 'mobius.music.all-tools';
export const FOOT_KEY = 'mobius.music.foot';
export const ASIDE_KEY = 'mobius.music.aside';

export const kept = (key: string): string | null => { try { return window.localStorage.getItem(key); } catch { return null; } };
export const keptOn = (key: string, value: string): void => { try { window.localStorage.setItem(key, value); } catch { /* not kept */ } };
