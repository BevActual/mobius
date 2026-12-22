import { call, on } from './calls';
import { type AppearanceSettings, DEFAULT_APPEARANCE, DEFAULT_PREFERENCES, type PreferencesSettings, type SettingByMobius, type SettingsBridge } from '@mobius/shared';

export function settingsCalls(): SettingsBridge {
  return {
    appearance: {
      get: () => call('appearance', 'get', [], () => DEFAULT_APPEARANCE),
      set: (change) => call('appearance', 'set', [change], () => DEFAULT_APPEARANCE),
      onChange: (listener) => on<AppearanceSettings>('mobius:appearance-changed', listener, () => call('appearance', 'get', [], () => DEFAULT_APPEARANCE)),
    },
    settingsByMobius: {
      onChanged: (listener) => on<SettingByMobius[]>('mobius:settings-changed-by-mobius', listener),
    },
    preferences: {
      get: () => call('preferences', 'get', [], () => DEFAULT_PREFERENCES),
      set: (change) => call('preferences', 'set', [change], () => DEFAULT_PREFERENCES),
      onChange: (listener) => on<PreferencesSettings>('mobius:preferences-changed', listener, () => call('preferences', 'get', [], () => DEFAULT_PREFERENCES)),
      saveBackup: (text, name) => call('preferences', 'saveBackup', [text, name], () => ({ ok: false as const, message: 'Saving is not available.' })),
    },
  };
}
