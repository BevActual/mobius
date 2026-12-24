import { useEffect, useState } from 'react';
import type { DeviceModel, DeviceVoiceStatus } from '@mobius/shared';
import { deviceText, megabytes } from './voice-status';

export const DEVICE_VOICE_NAMES = { nano: "Mobius's voice", supertonic: 'Supertonic', kokoro: 'Kokoro' } as const;

/** A model on this computer and how its setting up is going, kept up to date. Null until it is known. */
export function useDeviceModel(model: DeviceModel): [DeviceVoiceStatus | null, (status: DeviceVoiceStatus) => void] {
  const [status, setStatus] = useState<DeviceVoiceStatus | null>(null);
  useEffect(() => {
    let live = true;
    setStatus(null);
    const fetch = () => void window.mobius.voice?.deviceStatus?.(model).then((r) => { if (live && r && 'state' in r) setStatus(r); }).catch(() => undefined);
    fetch();
    // Another model set up or removed can bring or take the program, which changes what this one would download. News
    // of this one's own progress doesn't say who speaks meanwhile, so that is kept.
    const stop = window.mobius.voice?.onDevice?.((next) => {
      if (next.model === model) setStatus((was) => (next.state === 'ready' ? next : { ...next, meanwhile: was?.meanwhile }));
      if (next.state === 'ready' || next.state === 'absent') fetch();
    });
    return () => { live = false; stop?.(); };
  }, [model]);
  return [status, setStatus];
}

/** A model on this computer (Whisper to listen, Kokoro to speak): set up (a one-time download), its progress, and Remove. */
export function DeviceModelSetup({ model, name }: { model: DeviceModel; name: string }) {
  const [status, setStatus] = useDeviceModel(model);
  const [problem, setProblem] = useState<string | null>(null);
  if (!status) return null;
  const answer = (r: { ok: false; error: string } | DeviceVoiceStatus | { ok: true } | undefined | null) => {
    if (r && 'state' in r) setStatus(r);
    else if (r && 'error' in r) setProblem(r.error);
  };
  const setUp = async () => { setProblem(null); answer(await window.mobius.voice?.deviceSetup?.(model).catch(() => null)); };
  const remove = async () => {
    setProblem(null);
    const r = await window.mobius.voice?.deviceRemove?.(model).catch(() => null);
    if (r?.ok) setStatus({ ...status, state: 'absent' });
    else answer(r);
  };
  const failed = status.state === 'failed';
  return (
    <div className="inline-form device-voice">
      {status.state === 'downloading' && <progress max={status.total || 1} value={status.done ?? 0} aria-label={`Downloading ${name}`} />}
      <p className={failed ? 'field-error' : 'srow-text'} role={failed ? 'alert' : 'status'} data-testid={model === 'kokoro' ? 'voice-device-speak' : model === 'speakers' ? 'voice-device-speakers' : model === 'studio' ? 'voice-device-studio' : model === 'nano' || model === 'nano-encoder' || model === 'designer' ? `voice-device-${model}` : 'voice-device'}>{deviceText(status)}</p>
      {status.state !== 'ready' && status.meanwhile && <p className="srow-note" role="note">{DEVICE_VOICE_NAMES[status.meanwhile]} is speaking until you set this up.</p>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {status.available && (status.state === 'absent' || failed) && (
        <button type="button" className="btn" onClick={() => void setUp()}>{failed ? 'Try again' : `Set up (${megabytes(status.bytes)})`}</button>
      )}
      {status.state === 'ready' && <button type="button" className="link-btn" onClick={() => void remove()}>Remove from this computer</button>}
    </div>
  );
}
