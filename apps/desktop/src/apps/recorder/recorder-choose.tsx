/** Choosing what is recorded, or taken a screenshot of: the same choice in the dialog and on the page to record from. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RecordingSource } from '@mobius/shared';
import { Busy, Button, Dialog, Switch } from '../../ui';
import { KIND_ICONS, PAGE, PART, WINDOW } from './recorder-icons';
import type { RecorderChoice, RecorderState } from './recorder-state';

type Sources = Awaited<ReturnType<NonNullable<typeof window.mobius.recording>['sources']>>;

/**
 * The cameras or microphones there are, looked for only while `on`: asking starts the window's own video and sound
 * services, tens of megabytes that stay. What was found is still known once it is off.
 */
export function useDevices(kind: 'videoinput' | 'audioinput', on: boolean): { id: string; name: string }[] {
  const [list, setList] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    const read = () => void navigator.mediaDevices?.enumerateDevices().then((all) => {
      // Names come only once the person has allowed the device; without one there is nothing to choose by.
      if (live) setList(all.filter((d) => d.kind === kind && d.label && d.deviceId && !['default', 'communications'].includes(d.deviceId)).map((d) => ({ id: d.deviceId, name: d.label })));
    }).catch(() => undefined);
    read();
    navigator.mediaDevices?.addEventListener?.('devicechange', read);
    return () => { live = false; navigator.mediaDevices?.removeEventListener?.('devicechange', read); };
  }, [kind, on]);
  return list;
}

/** Which camera or microphone, where there is more than one. */
export function DevicePick({ label, usual = 'The usual one', list, value, set }: { label: string; usual?: string; list: { id: string; name: string }[]; value: string; set: (id: string) => void }) {
  if (list.length < 2) return null;
  return <select className="rec-device" aria-label={label} value={list.some((d) => d.id === value) ? value : ''} onChange={(e) => set(e.target.value)}><option value="">{usual}</option>{list.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>;
}

/** What is chosen, what there is to choose from, and `go`, which records it or takes the picture. */
export function useWhat(r: RecorderState, shot: boolean) {
  const { choice, setChoice } = r;
  const [sources, setSources] = useState<Sources | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const now: RecorderChoice['what'] = shot && (choice.what === 'camera' || choice.what === 'voice') ? 'screen' : !shot && choice.what === 'page' ? 'window' : choice.what;
  const seen = now !== 'camera' && now !== 'voice', ofWindow = now === 'window' || now === 'page';
  const live = useRef(true);
  const look = useCallback(() => {
    void (window.mobius.recording?.sources() ?? Promise.resolve({ ok: false as const, message: 'Recording a screen is not available here.' }))
      .then((s) => { if (live.current) setSources(s); }).catch((e: unknown) => { if (live.current) setSources({ ok: false, message: String(e) }); });
  }, []);
  useEffect(() => { live.current = true; look(); return () => { live.current = false; }; }, [look]);
  const list = sources?.ok ? (ofWindow ? sources.windows : sources.screens) : [];
  const source: RecordingSource | undefined = seen ? list.find((s) => s.id === picked) ?? list.find((s) => s.main) ?? (ofWindow ? undefined : list[0]) : undefined;
  const go = (same = false) => {
    if (choice.what !== now) setChoice({ what: now });
    if (!seen) { void r.record(); return; }
    if (!source) return;
    if (now === 'page') { void r.takeLong(source); return; }
    if (now === 'part' && !shot && same && choice.part) { void r.record(source, choice.part); return; }
    if (shot || now === 'part') void r.snap(source, shot ? 'screenshot' : 'record', same); else void r.record(source);
  };
  return { shot, now, seen, sources, list, source, look, go, pick: setPicked, choose: (what: RecorderChoice['what']) => { setPicked(null); setChoice({ what }); } };
}
export type What = ReturnType<typeof useWhat>;

/** The kinds, and the screens or windows of the one chosen. */
export function WhatList({ what, onPick, onOpen }: { what: What; /** One was pressed. */ onPick?: (source: RecordingSource) => void; /** One was pressed twice. */ onOpen?: () => void }) {
  const { shot, now, seen, sources, list, source } = what;
  const kinds = [
    { value: 'screen', label: 'Screen', icon: KIND_ICONS.screen }, { value: 'window', label: 'Window', icon: WINDOW }, { value: 'part', label: 'Part', icon: PART },
    ...(shot ? [{ value: 'page', label: 'Long page', icon: PAGE }] : [{ value: 'camera', label: 'Camera', icon: KIND_ICONS.camera }, { value: 'voice', label: 'Voice', icon: KIND_ICONS.voice }]),
  ] as const;
  return (
    <>
      <div className="rec-kinds" role="radiogroup" aria-label="What to record">
        {kinds.map((k) => <button key={k.value} type="button" role="radio" aria-checked={now === k.value} onClick={() => what.choose(k.value as typeof now)}>{k.icon}<span>{k.label}</span></button>)}
      </div>
      {seen && !sources && <div className="rec-sources-wait"><Busy label="Looking at your screens" /></div>}
      {seen && sources && !sources.ok && <p className="rec-none">{sources.message}</p>}
      {seen && sources?.ok && (list.length
        ? <ul className="rec-sources" data-one={list.length === 1 || undefined}>{list.map((s) => (
            <li key={s.id}><button type="button" aria-pressed={source?.id === s.id} onClick={() => { what.pick(s.id); onPick?.(s); }} onDoubleClick={() => { what.pick(s.id); if (source?.id === s.id) onOpen?.(); }}>
              <span className="rec-source-pic">{s.picture && <img src={s.picture} alt="" />}</span><b>{s.name}</b><small>{s.app ?? `${s.width} × ${s.height}`}</small>
            </button></li>))}</ul>
        : <p className="rec-none">No other windows are open.</p>)}
      {now === 'page' && <p className="rec-none">Scroll the window down yourself, then press Done. What comes into view becomes one picture.</p>}
    </>
  );
}

export function ChooseDialog({ r, what: kind }: { r: RecorderState; what: 'record' | 'screenshot' }) {
  const { choice, setChoice } = r;
  const shot = kind === 'screenshot';
  const what = useWhat(r, shot), { now, seen, source, go } = what;
  const cameras = useDevices('videoinput', !shot), mics = useDevices('audioinput', !shot);
  const camera = now === 'camera' || (choice.camera && seen);
  return (
    <Dialog open onOpenChange={(on) => { if (!on) r.setChoosing(null); }} title={shot ? 'Take a screenshot' : 'Record'} wide className="rec-choose"
      actions={<>
        <Button onClick={() => r.setChoosing(null)}>Cancel</Button>
        {now === 'part' && choice.part && <Button disabled={!source} onClick={() => go(true)}>The same part again</Button>}
        <Button kind="primary" className={shot ? undefined : 'rec-go'} disabled={seen && !source} onClick={() => go()}>{now === 'part' ? 'Choose the part' : now === 'page' ? 'Start' : shot ? 'Take it' : 'Record'}</Button>
      </>}>
      <WhatList what={what} onOpen={() => go()} />
      {now === 'camera' && <CameraLook id={choice.cameraId} />}
      {now === 'voice' && <p className="rec-none">Only your microphone. Good for an idea, a memo or a voiceover.</p>}
      <div className="rec-with">
        {!shot && (seen || (now === 'camera' && cameras.length > 1)) && <div>
          {seen && <Switch label="Camera" detail="Your face in a round corner" checked={choice.camera} onChange={(on) => setChoice({ camera: on })} />}
          {camera && <DevicePick label="Which camera" list={cameras} value={choice.cameraId} set={(id) => setChoice({ cameraId: id })} />}
        </div>}
        {!shot && (now !== 'voice' || mics.length > 1) && <div>
          {now !== 'voice' && <Switch label="Microphone" detail="Your voice" checked={choice.mic} onChange={(on) => setChoice({ mic: on })} />}
          {(now === 'voice' || choice.mic) && <DevicePick label="Which microphone" list={mics} value={choice.micId} set={(id) => setChoice({ micId: id })} />}
        </div>}
        {!shot && seen && <div><Switch label="Computer sound" detail="What plays from any program" checked={choice.sound} onChange={(on) => setChoice({ sound: on })} /></div>}
        {now !== 'page' && <div><Switch label="Wait 3 seconds first" detail={shot ? 'Time to open a menu' : 'Time to get ready'} checked={choice.wait === 3} onChange={(on) => setChoice({ wait: on ? 3 : 0 })} /></div>}
      </div>
    </Dialog>
  );
}

/** What the camera sees, before and while it records. */
export function CameraLook({ id, stream, round }: { id?: string; stream?: MediaStream; round?: boolean }) {
  const el = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (stream) { if (el.current) el.current.srcObject = stream; return undefined; }
    let own: MediaStream | null = null, live = true;
    void navigator.mediaDevices?.getUserMedia({ video: { ...(id ? { deviceId: { exact: id } } : {}), width: { ideal: 1280 }, height: { ideal: 720 } } })
      .then((s) => { if (!live) { s.getTracks().forEach((t) => t.stop()); return; } own = s; setProblem(''); if (el.current) el.current.srcObject = s; })
      .catch(() => { if (live) setProblem('No camera can be used right now.'); });
    return () => { live = false; own?.getTracks().forEach((t) => t.stop()); };
  }, [id, stream]);
  return <div className="rec-camera" data-round={round || undefined}><video ref={el} muted autoPlay playsInline aria-label="What the camera sees" />{problem && <p className="rec-none">{problem}</p>}</div>;
}
