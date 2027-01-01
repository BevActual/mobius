/**
 * Settings backups (Settings > Advanced > Back up settings): everything set in Settings, as one JSON file to keep or to
 * bring to another computer, and Reset settings to put it all back as it came.
 *
 * What a backup holds: the preferences (Mobius's own settings) and each app's options (app-settings.ts). Never keys,
 * passwords or sign-ins: those stay in the computer's keychain. Loading a backup keeps only what it recognises, checked
 * one value at a time, so a file from another version or edited by hand changes what is valid in it and nothing else.
 */
import { DEFAULT_PREFERENCES, PREFERENCES_CHECKS, type PreferencesSettings } from '@mobius/shared';
import { APP_SETTINGS, type AppOption } from './app-settings';

export const BACKUP_FORMAT = 'mobius-settings';
export const BACKUP_VERSION = 1;

type OptionValue = boolean | string | number;

export interface SettingsBackup {
  format: typeof BACKUP_FORMAT;
  version: number;
  saved: string;
  preferences: Partial<PreferencesSettings>;
  apps: Record<string, Record<string, OptionValue>>;
}

/** What a backup is made of here: each app's options that hold a value of their own. */
function eachOption(): [string, AppOption][] {
  return Object.entries(APP_SETTINGS).flatMap(([app, settings]) => (settings?.options ?? []).map((o): [string, AppOption] => [app, o]));
}

/** The settings as they are now, as a backup. */
export function makeBackup(preferences: PreferencesSettings, now = new Date()): SettingsBackup {
  const apps: SettingsBackup['apps'] = {};
  for (const [app, option] of eachOption()) (apps[app] ??= {})[option.id] = option.get();
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, saved: now.toISOString(), preferences: { ...preferences }, apps };
}

/** The file's name in Exports: "Mobius settings 2026-12-18". */
export function backupName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Mobius settings ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export interface ReadBackup {
  preferences: Partial<PreferencesSettings>;
  /** Each app option to set, already checked against its kind. */
  options: { option: AppOption; value: OptionValue }[];
  /** How many values were left out because they are not settings here or not valid. */
  skipped: number;
}

/** A backup's text, checked: what can be applied, or why it cannot be read at all. */
export function readBackup(text: string): ReadBackup | { error: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { error: 'That file is not a Mobius settings backup.' }; }
  if (!raw || typeof raw !== 'object' || (raw as { format?: unknown }).format !== BACKUP_FORMAT) return { error: 'That file is not a Mobius settings backup.' };
  const file = raw as { version?: unknown; preferences?: unknown; apps?: unknown };
  if (typeof file.version !== 'number' || file.version > BACKUP_VERSION) return { error: 'That backup is from a newer Mobius. Update Mobius, then load it.' };
  let skipped = 0;
  const preferences: Partial<PreferencesSettings> = {};
  if (file.preferences && typeof file.preferences === 'object') {
    // Keeping the computer awake was on or off before stayAwake: on carries over as always, as it does when Mobius opens.
    const { keepAwake, ...saved } = file.preferences as Record<string, unknown>;
    if (keepAwake === true && !('stayAwake' in saved)) saved.stayAwake = 'always';
    for (const [key, value] of Object.entries(saved)) {
      const check = (PREFERENCES_CHECKS as Record<string, (v: unknown) => boolean>)[key];
      if (check && check(value)) (preferences as Record<string, unknown>)[key] = value;
      else skipped += 1;
    }
  }
  const options: ReadBackup['options'] = [];
  const byApp = new Map<string, Map<string, AppOption>>();
  for (const [app, option] of eachOption()) {
    if (!byApp.has(app)) byApp.set(app, new Map());
    byApp.get(app)!.set(option.id, option);
  }
  if (file.apps && typeof file.apps === 'object') {
    for (const [app, values] of Object.entries(file.apps as Record<string, unknown>)) {
      if (!values || typeof values !== 'object') { skipped += 1; continue; }
      for (const [id, value] of Object.entries(values as Record<string, unknown>)) {
        const option = byApp.get(app)?.get(id);
        if (option && fits(option, value)) options.push({ option, value });
        else skipped += 1;
      }
    }
  }
  return { preferences, options, skipped };
}

function fits(option: AppOption, value: unknown): value is OptionValue {
  switch (option.kind) {
    case 'switch': return typeof value === 'boolean';
    case 'choice': return typeof value === 'string' && option.choices.some((c) => c.id === value);
    case 'number': return typeof value === 'number' && Number.isFinite(value) && value >= option.min && value <= option.max;
    case 'text': return typeof value === 'string' && value.length <= option.maxLength;
  }
}

/** Puts a read backup's app options in place (the preferences go through the caller, which saves them). */
export function applyOptions(read: ReadBackup): void {
  for (const { option, value } of read.options) {
    if (option.kind === 'switch') option.set(value as boolean);
    else if (option.kind === 'number') option.set(value as number);
    else option.set(value as string);
  }
}

/**
 * The preferences Reset settings puts back. What is the person's own content rather than a setting stays: which apps
 * are installed, mail signatures, senders whose pictures show, mail's split inboxes, what they told Mobius about how to
 * work, where everything is backed up, and the
 * websites with a rule of their own: putting the looks back must not open a site the person closed.
 */
export const KEPT_ON_RESET = ['installedApps', 'mailSignatures', 'mailImagesFrom', 'mailSplits', 'websiteRules', 'ownInstructions', 'appInstructions', 'monthLimit', 'monthTellAt', 'backupWhen', 'backupTo'] as const satisfies readonly (keyof PreferencesSettings)[];

export function resetPreferences(): Partial<PreferencesSettings> {
  const reset: Partial<PreferencesSettings> = { ...DEFAULT_PREFERENCES };
  for (const key of KEPT_ON_RESET) delete reset[key];
  return reset;
}

/** Puts every app's options back as they came. */
export function resetOptions(): void {
  for (const [, option] of eachOption()) option.reset?.();
}
