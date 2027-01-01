import { call, on } from './calls';
import { type AppearanceSettings, type BackupState, DEFAULT_APPEARANCE, DEFAULT_PREFERENCES, type PreferencesSettings, type SettingByMobius, type SettingsBridge } from '@mobius/shared';

const NO_BACKUP: BackupState = { to: '', there: false, running: false, made: null, files: null, bytes: null, missed: null, error: null, late: false };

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
    lock: {
      state: () => call('lock', 'state', [], () => ({ locked: false, can: false })),
      now: () => call('lock', 'now', [], () => ({ ok: false })),
      open: () => call('lock', 'open', [], () => ({ open: false, busy: true })),
      onChange: (listener) => on<boolean>('mobius:lock-changed', listener),
    },
    taken: { look: () => call('taken', 'look', [], () => null) },
    backup: {
      state: () => call('backup', 'state', [], () => NO_BACKUP),
      choose: () => call('backup', 'choose', [], () => NO_BACKUP),
      now: () => call('backup', 'now', [], () => NO_BACKUP),
      list: () => call('backup', 'list', [], () => []),
      look: () => call('backup', 'look', [], () => null),
      goBack: (root, id) => call('backup', 'goBack', [root, id], () => ({ ok: false as const, message: 'Going back is not available.' })),
      restart: () => call('backup', 'restart', [], () => undefined),
      open: (root) => call('backup', 'open', root ? [root] : [], () => ({ ok: false as const, message: 'Opening it is not available.' })),
      went: () => call('backup', 'went', [], () => null),
      onChange: (listener) => on('mobius:backup-changed', () => listener()),
    },
    preferences: {
      get: () => call('preferences', 'get', [], () => DEFAULT_PREFERENCES),
      set: (change) => call('preferences', 'set', [change], () => DEFAULT_PREFERENCES),
      onChange: (listener) => on<PreferencesSettings>('mobius:preferences-changed', listener, () => call('preferences', 'get', [], () => DEFAULT_PREFERENCES)),
      saveBackup: (text, name) => call('preferences', 'saveBackup', [text, name], () => ({ ok: false as const, message: 'Saving is not available.' })),
    },
  };
}
