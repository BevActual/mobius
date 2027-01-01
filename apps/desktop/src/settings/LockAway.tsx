import { useEffect, useState } from 'react';
import type { PreferencesSettings } from '@mobius/shared';
import { Button, Select } from '../ui';
import { Row } from './primitives';

const AFTER = [{ value: '0', label: 'Never' }, { value: '5', label: 'After 5 minutes' }, { value: '15', label: 'After 15 minutes' }, { value: '30', label: 'After 30 minutes' }, { value: '60', label: 'After an hour' }];

/** Settings › Privacy: Mobius covered once nobody has been at the computer for a while (src/window/LockGate.tsx). */
export function LockAway({ path, highlight, preferences, onPreferences }: { path: string; highlight: boolean; preferences: PreferencesSettings; onPreferences: (change: Partial<PreferencesSettings>) => Promise<void> }) {
  const [can, setCan] = useState<boolean | null>(null);
  useEffect(() => { void window.mobius.lock?.state().then((s) => setCan(s.can), () => setCan(false)); }, []);
  return (
    <Row path={path} title="Lock Mobius when I am away" highlight={highlight}
      description={can === false ? 'Needs Windows Hello. Set up a PIN, your face or a finger in Windows Settings, under Accounts, Sign-in options.' : 'Opens again with Windows Hello. What it is working on goes on.'}>
      <span className="field-inline">
        {can && <Button onClick={() => void window.mobius.lock?.now()}>Lock now</Button>}
        <Select label="Lock Mobius when I am away" hideLabel disabled={!can} value={String(can ? preferences.lockAfter ?? 0 : 0)} choices={AFTER} onChange={(v) => void onPreferences({ lockAfter: Number(v) })} />
      </span>
    </Row>
  );
}
