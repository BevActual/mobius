/**
 * The page to record from, with the Desk on (docs/design/recorder.md, The page to record from): what will be recorded,
 * one row to choose it with, Record, and the recordings there are. Neither the camera nor the microphone opens here
 * before it is pressed, on this visit.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Recording } from '@mobius/shared';
import { BAR_ICONS, Busy, Button, OneBarTools, Popover, type MenuEntry, type ToolList } from '../../ui';
import { pictureOfSource } from './recorder-capture';
import { CameraLook, DevicePick, useWhat, WhatList } from './recorder-choose';
import { Cover } from './RecorderCover';
import { KIND_ICONS, PART, SPEAKER, WINDOW } from './recorder-icons';
import type { RecorderState } from './recorder-state';
import { heardFrom, useDevices } from '../../common/media/sound-devices';

/** How many of the newest are in the strip; the rest are one press further. */
const STRIP = 12;

/** The day it was made, and what it is when its picture does not say. */
export function dayOf(rec: Recording, now = new Date()): string {
  const at = new Date(rec.about.at ?? NaN), kind = rec.kind === 'voice' ? 'voice' : '';
  if (Number.isNaN(at.getTime())) return kind && 'Voice';
  const days = Math.round((new Date(now.toDateString()).getTime() - new Date(at.toDateString()).getTime()) / 86_400_000);
  const day = days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? at.toLocaleDateString('en-US', { weekday: 'long' })
    : at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
  return kind ? `${day}, ${kind}` : day;
}
/** Its two lines in the strip. A name Mobius gave says its day and time over again, so what it is and when are said once. */
export function linesOf(rec: Recording, now = new Date()): [string, string] {
  const given = /^(.+), \w+ \d+ at \d+[.:]\d+(\s?[AP]M)?( \d+)?$/i.exec(rec.name)?.[1], at = new Date(rec.about.at ?? NaN);
  if (!given || Number.isNaN(at.getTime())) return [rec.name, dayOf(rec, now)];
  return [given, `${dayOf({ ...rec, kind: 'screen' }, now)}, ${at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`];
}

/** Whether it is on screen: an app kept open out of sight, or a window put away, must not keep a camera on. */
function useOnScreen(el: React.RefObject<HTMLElement | null>, gone: () => void): void {
  const run = useRef(gone);
  useEffect(() => { run.current = gone; });
  useEffect(() => {
    const hid = () => { if (document.hidden) run.current(); };
    document.addEventListener('visibilitychange', hid);
    const watch = new IntersectionObserver((seen) => { if (!seen.at(-1)?.isIntersecting) run.current(); });
    if (el.current) watch.observe(el.current);
    return () => { document.removeEventListener('visibilitychange', hid); watch.disconnect(); };
  }, [el]);
}

/** How loud it is, in bars: from a sound being recorded, or from the microphone while `mic` names one ('' is the usual one). */
export function Level({ track, mic, bars = 7, still }: { track?: MediaStreamTrack | null; mic?: string | undefined; bars?: number; still?: boolean }) {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (still || (!track && mic === undefined)) return undefined;
    let live = true, frame = 0, audio: AudioContext | null = null, own: MediaStream | null = null;
    const box = el.current;
    void (async () => {
      const stream = track ? new MediaStream([track]) : own = await navigator.mediaDevices.getUserMedia({ audio: mic ? { deviceId: { exact: mic } } : heardFrom() });
      if (!live) { own?.getTracks().forEach((t) => t.stop()); return; }
      audio = new AudioContext();
      const ears = audio.createAnalyser();
      ears.fftSize = 512;
      audio.createMediaStreamSource(stream).connect(ears);
      void audio.resume();
      const heard = new Uint8Array(ears.frequencyBinCount);
      const draw = () => {
        ears.getByteFrequencyData(heard);
        // The voice's own part of the sound, the lower half, a stretch to a bar.
        const each = Math.max(1, Math.floor(heard.length / 2 / bars));
        [...(box?.children ?? [])].forEach((b, i) => { (b as HTMLElement).style.transform = `scaleY(${Math.max(0.14, Math.max(...heard.subarray(i * each, (i + 1) * each)) / 255).toFixed(3)})`; });
        frame = window.requestAnimationFrame(draw);
      };
      draw();
    })().catch(() => undefined);
    return () => { live = false; window.cancelAnimationFrame(frame); own?.getTracks().forEach((t) => t.stop()); void audio?.close().catch(() => undefined); for (const b of box?.children ?? []) (b as HTMLElement).style.transform = ''; };
  }, [track, mic, bars, still]);
  return <span ref={el} className="rec-level" aria-hidden="true">{Array.from({ length: bars }, (_, i) => <i key={i} />)}</span>;
}

export function RecorderHome({ r, bar, onMenu }: { r: RecorderState; bar: { tools: ToolList[] }; onMenu: (x: number, y: number, rec: Recording) => void }) {
  const { choice, setChoice, setMessage } = r;
  const page = useRef<HTMLDivElement>(null);
  const what = useWhat(r, false), { now, seen, source, sources, look: lookAgain } = what;
  const [open, setOpen] = useState(false);
  /** Pressed on this visit: only then are they opened to be seen and heard here. */
  const [camera, setCamera] = useState(false);
  const [mic, setMic] = useState(false);
  useOnScreen(page, () => { setCamera(false); setMic(false); setOpen(false); });
  const cameras = useDevices('videoinput', open || camera), mics = useDevices('audioinput', open || mic);

  // The list's small picture shows until the person presses for a close look; the screen is let through once a press.
  const [close, setClose] = useState<{ id: string; src: string } | null>(null);
  const looking = useRef<Promise<void>>(Promise.resolve());
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const lookAt = useCallback((id: string) => {
    looking.current = looking.current.then(async () => {
      const picture = await pictureOfSource(id);
      const c = document.createElement('canvas'), by = Math.min(1, 1920 / picture.width);
      c.width = Math.round(picture.width * by); c.height = Math.round(picture.height * by);
      c.getContext('2d')!.drawImage(picture, 0, 0, c.width, c.height);
      picture.close();
      if (live.current) setClose({ id, src: c.toDataURL('image/jpeg', 0.85) });
    }).catch(() => undefined);
  }, []);
  useEffect(() => { window.addEventListener('focus', lookAgain); return () => window.removeEventListener('focus', lookAgain); }, [lookAgain]);

  const ready = !seen || source !== undefined;
  // A look still being taken has the screen's one leave, so it is over first.
  const go = (same = false) => { void looking.current.then(() => what.go(same)); };
  const voiceOn = now === 'voice' || choice.mic, cameraOn = now === 'camera' || choice.camera;
  const name = now === 'camera' ? 'Only the camera' : now === 'voice' ? 'Only your voice' : now === 'part' ? 'Part of the screen' : source?.name ?? (now === 'window' ? 'Choose a window' : 'The screen');
  const icon = now === 'window' ? WINDOW : now === 'part' ? PART : now === 'screen' ? KIND_ICONS.screen : KIND_ICONS[now === 'camera' ? 'camera' : 'voice'];

  const devices = (list: typeof cameras, value: string, usual: string, set: (id: string) => void): MenuEntry[] => (list.length < 2 ? []
    : [{ id: '', name: usual }, ...list].map((d, i) => ({ label: d.name, separated: i === 0, checked: (list.some((x) => x.id === value) ? value : '') === d.id, run: () => set(d.id) })));
  const settings: MenuEntry[] = [
    { label: 'Wait 3 seconds first', detail: 'Time to get ready', checked: choice.wait === 3, run: () => setChoice({ wait: choice.wait === 3 ? 0 : 3 }) },
    ...(choice.part ? [{ label: 'Record the same part again', detail: 'The part of the screen you chose last', disabled: now !== 'part' || !source, run: () => go(true) }] : []),
    ...devices(cameras, choice.cameraId, 'The usual camera', (id) => setChoice({ cameraId: id })),
    ...devices(mics, choice.micId, 'The usual microphone', (id) => setChoice({ micId: id })),
    { label: 'Recordings by day', icon: BAR_ICONS.folder, separated: true, run: () => r.setPlace('all') },
  ];

  const press = (which: 'camera' | 'mic') => {
    const on = which === 'camera' ? choice.camera : choice.mic;
    setChoice(which === 'camera' ? { camera: !on } : { mic: !on });
    (which === 'camera' ? setCamera : setMic)(!on);
  };
  const picture = source ? (close?.id === source.id ? close.src : source.picture) : null;
  const face = camera ? <CameraLook id={choice.cameraId} round={seen} />
    : <button type="button" className={seen ? 'rec-face' : 'rec-face-wide'} aria-label="See your camera" title="See your camera" onClick={() => setCamera(true)}>{KIND_ICONS.camera}{!seen && <span>See your camera</span>}</button>;

  return (
    <div className="rec-home" ref={page}>
      <OneBarTools app="recorder" tools={bar.tools} name={settings} omit={['Record…', 'Screenshot…']} />
      <div className="rec-room">
        <div className="rec-seen" data-kind={now} style={source ? { '--ratio': source.width / Math.max(1, source.height) } as React.CSSProperties : undefined}>
          {seen && (source
            ? <button type="button" className="rec-look-at" title="Look again" aria-label={`${source.name}, as it is now. Look again`} onClick={() => lookAt(source.id)}>{picture ? <img src={picture} alt="" /> : <span className="rec-none">{source.name}</span>}</button>
            : <div className="rec-nothing">{!sources ? <Busy label="Looking at your screens" /> : !sources.ok ? <p className="rec-none">{sources.message}</p> : <Button onClick={() => setOpen(true)}>Choose a window</Button>}</div>)}
          {now === 'voice' && <div className="rec-stage-voice">{mic ? <Level mic={choice.micId} bars={40} /> : <button type="button" className="rec-face-wide" onClick={() => setMic(true)}>{KIND_ICONS.voice}<span>Hear your microphone</span></button>}</div>}
          {(now === 'camera' || (seen && choice.camera)) && face}
        </div>
      </div>
      <div className="rec-row" role="toolbar" aria-label="What is recorded">
        <Popover label="What to record" side="top" align="center" className="rec-what" open={open} onOpenChange={(on) => { setOpen(on); if (on) lookAgain(); }}
          trigger={<button type="button" className="rec-chip" data-on title="Choose what to record" aria-label={`What to record: ${name}`}>{icon}<span>{name}</span></button>}>
          <WhatList what={what} onPick={(s) => { setOpen(false); lookAt(s.id); }} onOpen={() => setOpen(false)} />
          {(cameras.length > 1 || mics.length > 1) && <div className="rec-with">
            {now !== 'voice' && <DevicePick label="Which camera" usual="The usual camera" list={cameras} value={choice.cameraId} set={(id) => setChoice({ cameraId: id })} />}
            <DevicePick label="Which microphone" usual="The usual microphone" list={mics} value={choice.micId} set={(id) => setChoice({ micId: id })} />
          </div>}
          {!seen && <p className="rec-none">{now === 'camera' ? 'You, with your voice if you want it.' : 'Only your microphone. Good for an idea, a memo or a voiceover.'}</p>}
        </Popover>
        {seen && <button type="button" className="rec-chip" aria-pressed={cameraOn} title="Your face in a round corner" aria-label="Camera" onClick={() => press('camera')}>{KIND_ICONS.camera}<span>Camera</span></button>}
        {now !== 'voice' && <button type="button" className="rec-chip" aria-pressed={voiceOn} title="Your voice" aria-label="Voice" onClick={() => press('mic')}>{KIND_ICONS.voice}<span>Voice</span>{voiceOn && mic && <Level mic={choice.micId} />}</button>}
        {seen && <button type="button" className="rec-chip" aria-pressed={choice.sound} title="What plays from any program" aria-label="Computer sound" onClick={() => setChoice({ sound: !choice.sound })}>{SPEAKER}<span>Computer sound</span></button>}
        <button type="button" className="rec-press" disabled={!ready || r.state !== 'idle'} title={now === 'part' ? 'Choose the part, then record it' : 'Record'} onClick={() => { setMessage(''); go(); }}><i aria-hidden="true" />Record</button>
      </div>
      <Strip r={r} onMenu={onMenu} />
    </div>
  );
}

/** The newest recordings, at the foot. */
function Strip({ r, onMenu }: { r: RecorderState; onMenu: (x: number, y: number, rec: Recording) => void }) {
  if (!r.ready) return <div className="rec-newest" />;
  if (!r.all.length) return <p className="rec-newest rec-none">What you record is kept here, on this computer.</p>;
  return (
    <ul className="rec-newest" aria-label="Your recordings">
      {r.all.slice(0, STRIP).map((rec) => { const [name, when] = linesOf(rec); return (
        <li key={rec.name}><button type="button" title={rec.name} onClick={() => r.openRecording(rec.name)} onContextMenu={(e) => { e.preventDefault(); onMenu(e.clientX, e.clientY, rec); }}>
          <Cover rec={rec} plain /><b>{name}</b><span className="rec-sub">{when}</span>
        </button></li>
      ); })}
      {r.all.length > STRIP && <li><button type="button" className="rec-all" onClick={() => r.setPlace('all')}>All {r.all.length} recordings</button></li>}
    </ul>
  );
}
