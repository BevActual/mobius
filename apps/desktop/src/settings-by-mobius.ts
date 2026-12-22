import type { SettingByMobius } from '@mobius/shared';

const WORDS: Record<string, string> = { true: 'on', false: 'off', '': 'none', auto: 'automatic', mid: 'mid grey', cool: 'cool dark', 'hide-finished': 'hidden once finished' };

/** A setting's value as a person says it: "on", "120%", "dark". */
export function valueWords(setting: string, value: unknown): string {
  if (typeof value === 'number') return setting === 'speakSpeed' ? `${value}×` : `${Math.round(value * 100)}%`;
  const text = String(value ?? '');
  return WORDS[text] ?? text;
}

/** What Mobius changed, in one line: "Theme is now dark", or how many. */
export function changedWords(changes: readonly SettingByMobius[]): string {
  const [first] = changes;
  if (!first) return '';
  // A voice is kept in three settings; to the person it is one thing.
  const has = (setting: string) => changes.some((c) => c.setting === setting);
  if ((has('speakVoice') || has('speakTune')) && changes.every((c) => ['speakVoice', 'speakTune', 'speakSpeed'].includes(c.setting))) return has('speakVoice') ? 'Mobius has another voice' : "Mobius's voice is changed";
  return changes.length === 1 ? `${first.name} is now ${valueWords(first.setting, first.after)}` : `Mobius changed ${changes.length} settings: ${changes.map((c) => c.name.toLowerCase()).join(', ')}`;
}

/** Puts them back as they were, each in the file it is kept in. */
export async function putBack(changes: readonly SettingByMobius[]): Promise<void> {
  const was = (file: SettingByMobius['in']) => Object.fromEntries(changes.filter((c) => c.in === file).map((c) => [c.setting, c.before]));
  const looks = was('appearance');
  const prefs = was('preferences');
  if (Object.keys(looks).length > 0) await window.mobius.appearance.set(looks);
  if (Object.keys(prefs).length > 0) await window.mobius.preferences.set(prefs);
}
