import { describe, expect, it, vi } from 'vitest';
import type { SettingByMobius } from '@mobius/shared';
import { changedWords, putBack, valueWords } from './settings-by-mobius';

const theme: SettingByMobius = { in: 'appearance', setting: 'theme', name: 'Theme', before: 'light', after: 'dark' };
const sounds: SettingByMobius = { in: 'preferences', setting: 'muteSounds', name: 'Mute notification sounds', before: false, after: true };

describe('settings Mobius changed when asked', () => {
  it('says what changed as a person would', () => {
    expect(changedWords([theme])).toBe('Theme is now dark');
    expect(changedWords([sounds])).toBe('Mute notification sounds is now on');
    expect(changedWords([theme, sounds])).toBe('Mobius changed 2 settings: theme, mute notification sounds');
    expect(valueWords('zoom', 1.2)).toBe('120%');
    expect(valueWords('speakSpeed', 0.8)).toBe('0.8×');
    expect(valueWords('quietFrom', '')).toBe('none');
  });
  it('says one thing for a voice, however many settings it takes', () => {
    const pref = (setting: string): SettingByMobius => ({ in: 'preferences', setting, name: setting, before: 1, after: 2 });
    expect(changedWords([pref('speakSpeed'), pref('speakVoice'), pref('speakTune')])).toBe('Mobius has another voice');
    expect(changedWords([pref('speakTune')])).toBe("Mobius's voice is changed");
    expect(changedWords([pref('speakSpeed')])).toBe('speakSpeed is now 2×');
  });
  it('puts each back in the file it is kept in', async () => {
    const appearance = { set: vi.fn(async () => ({})) };
    const preferences = { set: vi.fn(async () => ({})) };
    vi.stubGlobal('window', { mobius: { appearance, preferences } });
    await putBack([theme, sounds]);
    expect(appearance.set).toHaveBeenCalledWith({ theme: 'light' });
    expect(preferences.set).toHaveBeenCalledWith({ muteSounds: false });
    vi.unstubAllGlobals();
  });
});
