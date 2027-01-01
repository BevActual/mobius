import { useEffect, useRef, useState } from 'react';
import type { DeviceVoiceStatus, PreferencesSettings } from '@mobius/shared';
import type { AppId } from '../apps';
import { APP_ICONS } from '../common/basics/Rail';
import { liveNeeds, meetLive } from './live-start';
import { deviceText, megabytes } from '../settings/voice-status';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { LivingTrefoil } from '../ui/DotMatrix';

const TRY: { app: AppId; say: string }[] = [{ app: 'calendar', say: 'What’s on today?' }, { app: 'mail', say: 'Tell Priya I’ll be ten minutes late.' }, { app: 'docs', say: 'Sum up this page.' }];

/**
 * The first time Mobius Live starts: what it is, three things to say, and one button. Everything the bar no longer
 * repeats is said here, once. If nothing can listen yet, the button sets that up here instead, on this computer.
 */
export function LiveStart({ open, onClose, onStart, preferences, onPreferences, baseUrl, onOpenVoice }: {
  open: boolean;
  onClose: () => void;
  onStart: () => void;
  preferences: PreferencesSettings;
  onPreferences: (change: Partial<PreferencesSettings>) => Promise<unknown>;
  baseUrl: string;
  onOpenVoice?: (at?: 'listening') => void;
}) {
  const model = preferences.listenModel;
  const [device, setDevice] = useState<DeviceVoiceStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void window.mobius.voice?.deviceStatus?.(model).then((r) => { if (live && r && 'state' in r) setDevice(r); }).catch(() => undefined);
    const stop = window.mobius.voice?.onDevice?.((next) => { if (next.model === model) setDevice(next); });
    return () => { live = false; stop?.(); };
  }, [open, model]);
  const need = liveNeeds(preferences, baseUrl, device);
  const here = !!window.mobius.voice?.deviceSetup && device?.available !== false;
  const loading = device?.state === 'downloading';
  const setUp = async () => {
    setProblem(null);
    // Already on this computer: only the choice is missing.
    if (device?.state !== 'ready') {
      const result = await window.mobius.voice!.deviceSetup!(model).catch(() => null);
      if (!result || !('state' in result)) { setProblem(result?.error ?? 'Setting up listening did not work. Try again.'); return; }
      setDevice(result);
      if (result.state === 'failed') { setProblem(result.message ?? 'Setting up listening did not work. Try again.'); return; }
    }
    await onPreferences({ listenWith: 'device' });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      className="live-start"
      title="Talk to Mobius"
      description="Say what you want, even while it works."
      initialFocus={main}
      actions={need === 'nothing'
        ? <><Button onClick={onClose}>Not now</Button><Button ref={main} kind="primary" onClick={() => { meetLive(); onStart(); }}>Start talking</Button></>
        : <><Button onClick={onClose}>Not now</Button>{here
          ? <Button ref={main} kind="primary" disabled={loading} onClick={() => void setUp()}>{loading ? deviceText(device!) : 'Set up listening'}</Button>
          : onOpenVoice && <Button ref={main} kind="primary" onClick={() => { onClose(); onOpenVoice('listening'); }}>Set up listening</Button>}</>}
    >
      <span className="live-start-mark" aria-hidden="true"><LivingTrefoil className="live-start-trefoil" mode="listening" voice={0.4} /></span>
      <ul className="live-start-try" aria-label="Things to say">{TRY.map((t) => <li key={t.say}><svg viewBox="0 0 20 20" className="live-app" data-app={t.app} aria-hidden="true">{APP_ICONS[t.app]}</svg>“{t.say}”</li>)}</ul>
      {need === 'nothing' ? (
        <p className="live-start-note">
          Uses your microphone until you end it. Esc twice stops Mobius.
          {preferences.speakWith === 'off' && <> Mobius answers in writing until it has a voice.{onOpenVoice && <> <button type="button" className="link-btn" onClick={() => { onClose(); onOpenVoice(); }}>Choose a voice</button></>}</>}
        </p>
      ) : (
        <p className="live-start-note">
          Mobius can’t hear you yet. {here ? `Listening on this computer is free and private${device && device.state !== 'ready' && device.bytes ? `, a one-time ${megabytes(device.bytes)} download` : ''}.` : 'Choose what listens in Settings.'}
        </p>
      )}
      {problem && <p className="live-start-problem" role="alert">{problem}</p>}
    </Dialog>
  );
}
