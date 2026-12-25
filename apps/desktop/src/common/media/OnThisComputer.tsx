import { useEffect, useRef, useState } from 'react';
import type { DeviceMaker, DeviceSoundStatus } from '@mobius/shared';
import { megabytes } from '../../settings/voice-status';
import { Button } from '../../ui';
import './on-this-computer.css';

/**
 * Where the program and models that make pictures, short shots or 3D models on this computer have got to. It hears of the
 * download as it goes, and `onReady` is called once it has finished while this was on screen.
 */
export function useDeviceMaker(which: DeviceMaker, onReady?: () => void) {
  const api = window.mobius.providers;
  const [status, setStatus] = useState<DeviceSoundStatus | null>(null);
  const [problem, setProblem] = useState('');
  const ready = useRef(onReady);
  ready.current = onReady;
  const downloading = status?.state === 'downloading';
  const was = useRef(status?.state);
  useEffect(() => {
    if (was.current === 'downloading' && status?.state === 'ready') ready.current?.();
    was.current = status?.state;
  }, [status?.state]);
  useEffect(() => {
    let live = true;
    const fetch = () => void api?.deviceStatus?.(which).then((r) => { if (live && r && 'state' in r) setStatus(r); }, () => undefined);
    fetch();
    const stop = api?.onDevice?.(which, (next) => { if (live) setStatus(next); });
    // The download says how far it is when asked, so it is asked each second while on its way.
    const tick = downloading ? window.setInterval(fetch, 1000) : undefined;
    return () => { live = false; stop?.(); window.clearInterval(tick); };
  }, [api, which, downloading]);
  const setUp = async () => {
    setProblem('');
    const r = await api?.deviceSetup?.(which).catch(() => null);
    if (r && 'state' in r) setStatus(r); else setProblem(r?.message ?? 'It could not be set up here.');
  };
  const stop = () => void api?.deviceCancel?.(which).catch(() => undefined);
  const remove = async () => {
    setProblem('');
    const r = await api?.deviceRemove?.(which).catch(() => null);
    if (r?.ok) setStatus((s) => s && { ...s, state: 'absent' }); else setProblem(r?.message ?? 'It could not be removed.');
    return !!r?.ok;
  };
  return { status, problem, setUp, stop, remove };
}

const WORDS: Record<DeviceMaker, { title: string; what: string; name: string; /** A part under a license of its own, to be read before it is set up. */ part?: { name: string; by: string; url: string } }> = {
  pictures: { title: 'Make them on this computer', what: 'Free, and nothing you write or add leaves it.', name: 'what makes pictures' },
  clips: { title: 'Make them on this computer', what: 'Free, and nothing you write or add leaves it. Shots of 3 or 5 seconds, without sound.', name: 'what makes shots' },
  models: { title: 'Make models on this computer', what: 'Free, and your pictures never leave it.', name: 'what makes models', part: { name: 'DINOv3', by: 'Meta', url: 'https://github.com/facebookresearch/dinov3/blob/main/LICENSE.md' } },
};

/** Setting up making pictures or shots on this computer, beside the services that make them. Nothing once it is ready, or where there is no build for this computer. */
export function SetUpHere({ which, onReady }: { which: DeviceMaker; onReady: () => void }) {
  const { status, problem, setUp, stop } = useDeviceMaker(which, onReady);
  if (!status || status.state === 'ready' || !status.available) return null;
  const { title, what, name, part } = WORDS[which];
  const { state } = status, done = status.done ?? 0, total = status.total || status.bytes;
  return (
    <section className="here-setup" aria-label={title}>
      <h3>{title}</h3>
      {state === 'downloading' ? <>
        <progress max={total || 1} value={done} aria-label={`Downloading ${name}`} />
        <p role="status">{`${megabytes(done)} of ${megabytes(total)}. Carry on with something else.`}</p>
        <Button kind="quiet" onClick={stop}>Stop</Button>
      </> : <>
        <p>{`${what} It needs ${status.needs}, and one download of ${megabytes(status.bytes)}.`}</p>
        {part && <p>{`One part, ${part.name}, is ${part.by}’s: free to use, under `}<a href={part.url} onClick={(e) => { e.preventDefault(); void window.mobius.browser.open(part.url); }}>its own license</a>. Setting it up accepts that license.</p>}
        {(problem || state === 'failed') && <p className="field-error" role="alert">{problem || status.message || 'Setting up failed.'}</p>}
        <Button onClick={() => void setUp()}>{state === 'failed' ? 'Try again' : 'Set up'}</Button>
      </>}
    </section>
  );
}

/** The same in Settings, as part of the row, with taking it off again. */
export function HereInSettings({ which, onReady, onRemoved }: { which: DeviceMaker; onReady: () => void; onRemoved: () => void }) {
  const { status, problem, setUp, stop, remove } = useDeviceMaker(which, onReady);
  if (!status || (!status.available && status.state !== 'ready')) return null;
  const { state } = status, failed = state === 'failed', total = status.total || status.bytes;
  return (
    <div className="inline-form device-voice" data-testid={`${which}-device`}>
      {state === 'downloading' && <progress max={total || 1} value={status.done ?? 0} aria-label={`Downloading ${WORDS[which].name}`} />}
      <p className={failed ? 'field-error' : 'srow-text'} role={failed ? 'alert' : 'status'}>
        {state === 'downloading' ? `${megabytes(status.done ?? 0)} of ${megabytes(total)}`
          : failed ? (status.message ?? 'Setting up failed.')
          : state === 'ready' ? 'Set up on this computer' : `On this computer, free: it needs ${status.needs}.`}
      </p>
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {(state === 'absent' || failed) && <Button onClick={() => void setUp()}>{failed ? 'Try again' : `Set up (${megabytes(status.bytes)})`}</Button>}
      {state === 'downloading' && <Button kind="quiet" onClick={stop}>Stop</Button>}
      {state === 'ready' && <button type="button" className="link-btn" onClick={() => void remove().then((ok) => { if (ok) onRemoved(); })}>Remove from this computer</button>}
    </div>
  );
}
