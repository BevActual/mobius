import { useState } from 'react';
import type { PreferencesSettings } from '@mobius/shared';
import { appName, type AppId } from '../apps';
import { Button, Select } from '../ui';
import { AppIcon, appsWithPages } from './AppsPage';
import { settingPath } from './manifest';
import { Row } from './primitives';

/** The most apps with instructions of their own (preferences, appInstructions). */
const MOST_APPS = 12;

/** What the person wrote, kept when the field is left. */
function Words({ label, value, max, placeholder, autoFocus, onKeep }: { label: string; value: string; max: number; placeholder: string; autoFocus?: boolean; onKeep: (words: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <textarea className="own-words" aria-label={label} value={text} maxLength={max} rows={3} placeholder={placeholder} autoFocus={autoFocus} spellCheck
      onChange={(e) => setText(e.target.value)} onBlur={() => { if (text.trim() !== value) onKeep(text.trim()); }} />
  );
}

/**
 * Settings › Instructions and memory: how the person wants Mobius to work, in their own words, for everything and for
 * the work of one app. The program adds them to what Mobius is told in every thread (bridge/conversations.rs).
 */
export function Instructions({ apps, highlight, preferences, onPreferences }: { apps: boolean; highlight: string | null; preferences: PreferencesSettings; onPreferences: (change: Partial<PreferencesSettings>) => Promise<void> }) {
  const [adding, setAdding] = useState<string | null>(null);
  const kept = preferences.appInstructions ?? {};
  if (!apps) return (
    <Row path={settingPath('memory', 'yours', 'own-instructions')} title="Your instructions" description="Mobius follows these in every thread and every app." highlight={highlight === 'own-instructions'}>
      <Words label="Your instructions" value={preferences.ownInstructions ?? ''} max={2000} placeholder="For example: Write short. Use plain words and no jargon." onKeep={(ownInstructions) => void onPreferences({ ownInstructions })} />
    </Row>
  );
  const set = (app: string, words: string) => {
    const { [app]: _was, ...rest } = kept;
    setAdding(null);
    void onPreferences({ appInstructions: words ? { ...rest, [app]: words } : rest });
  };
  const shown = [...Object.keys(kept), ...(adding && !(adding in kept) ? [adding] : [])];
  const left = appsWithPages().filter((a) => !shown.includes(a.id) && a.id !== 'skills');
  return (
    <>
      {shown.map((app) => (
        <section key={app} className="srow app-words" aria-label={`Instructions for ${appName(app as AppId)}`}>
          <div className="app-words-head"><AppIcon id={app} /><h3 className="srow-title">{appName(app as AppId)}</h3><Button kind="quiet" onClick={() => set(app, '')}>Remove</Button></div>
          <Words label={`Instructions for ${appName(app as AppId)}`} value={kept[app] ?? ''} max={1000} autoFocus={app === adding} placeholder={`How Mobius should work in ${appName(app as AppId)}`} onKeep={(words) => set(app, words)} />
        </section>
      ))}
      <Row path={settingPath('memory', 'apps', 'app-instructions')} title={shown.length ? 'Another app' : 'Only in one app'} description="A space keeps its own on its page, and a code project in its AGENTS.md." highlight={highlight === 'app-instructions'}>
        {shown.length < MOST_APPS && <Select label="Add instructions for an app" hideLabel value="" onChange={setAdding} choices={[{ value: '', label: 'Choose an app', disabled: true }, ...left.map((a) => ({ value: a.id as string, label: a.name }))]} />}
      </Row>
    </>
  );
}
