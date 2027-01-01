import { useRef, useState } from 'react';
import type { PreferencesSettings } from '@mobius/shared';
import { applyOptions, backupName, makeBackup, readBackup, resetOptions, resetPreferences } from './backup';
import { settingPath } from './manifest';
import { Row } from './primitives';

/** Settings > Storage and backup: one file with every setting in it, and a way back to how Mobius came. */
export function BackupPane({ subpage, highlight, preferences, onPreferences }: { subpage: string; highlight: string | null | undefined; preferences: PreferencesSettings; onPreferences: (change: Partial<PreferencesSettings>) => Promise<void> }) {
  const [saved, setSaved] = useState<{ ok: boolean; text: string } | null>(null);
  const [loaded, setLoaded] = useState<{ ok: boolean; text: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [wasReset, setWasReset] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const canSave = !!window.mobius.preferences.saveBackup;
  const save = async () => {
    setSaved(null);
    const result = await window.mobius.preferences.saveBackup?.(JSON.stringify(makeBackup(preferences), null, 2), backupName());
    if (result) setSaved(result.ok ? { ok: true, text: `Saved in Files as ${result.path}` } : { ok: false, text: result.message });
  };
  const load = async (file: File | undefined) => {
    setLoaded(null);
    if (!file) return;
    if (file.size > 1_000_000) { setLoaded({ ok: false, text: 'That file is too large to be a settings backup.' }); return; }
    const read = readBackup(await file.text());
    if ('error' in read) { setLoaded({ ok: false, text: read.error }); return; }
    await onPreferences(read.preferences);
    applyOptions(read);
    const count = Object.keys(read.preferences).length + read.options.length;
    setLoaded({ ok: true, text: `Loaded ${count} setting${count === 1 ? '' : 's'}${read.skipped ? `; ${read.skipped} not used here were left out` : ''}.` });
  };
  const reset = async () => {
    await onPreferences(resetPreferences());
    resetOptions();
    setAsking(false);
    setWasReset(true);
  };
  return (
    <>
      <Row path={settingPath('storage', subpage, 'back-up')} title="Backup file" description="Save everything set in Settings as one file in Files › Exports, or load one saved before. Keys and passwords are never in it." highlight={highlight === 'back-up'}>
        <span className="field-inline">
          <button type="button" className="btn" disabled={!canSave} onClick={() => void save()}>Save a backup</button>
          <button type="button" className="btn" onClick={() => picker.current?.click()}>Load a backup…</button>
          <input ref={picker} type="file" accept=".json,application/json" hidden aria-label="Choose a settings backup" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void load(file); }} />
        </span>
        {saved && <span className={saved.ok ? 'field-ok' : 'field-error'} role={saved.ok ? 'status' : 'alert'}>{saved.text}</span>}
        {loaded && <span className={loaded.ok ? 'field-ok' : 'field-error'} role={loaded.ok ? 'status' : 'alert'}>{loaded.text}</span>}
      </Row>
      <Row path={settingPath('storage', subpage, 'reset-settings')} title="Reset to defaults" description="Put every setting back as it came. Your files, threads, accounts, keys and mail signatures stay." highlight={highlight === 'reset-settings'}>
        {!asking ? (
          <>
            <button type="button" className="btn" onClick={() => { setAsking(true); setWasReset(false); }}>Reset settings…</button>
            {wasReset && <span className="field-ok" role="status">Every setting is back as it came.</span>}
          </>
        ) : (
          <span className="clist-confirm" role="group" aria-label="Confirm resetting settings">
            <button type="button" className="btn danger" onClick={() => void reset()}>Yes, reset settings</button>
            <button type="button" className="btn" onClick={() => setAsking(false)}>Cancel</button>
          </span>
        )}
      </Row>
    </>
  );
}
