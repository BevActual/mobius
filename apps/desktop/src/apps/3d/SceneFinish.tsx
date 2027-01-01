import { useEffect, useRef, useState } from 'react';
import { isNotesFailure, type PhotoInfo, type ShotTake } from '@mobius/shared';
import { FromLibrary } from '../photo/PhotoMake';
import { MADE_ALBUM, money, readPicture, shrunk } from '../../common/media/photo-make';
import { cannotFollow, followerKey, secondsWords, takeSource, type FinishState } from './scene-finish';
import { Button, Popover, PopoverTitle, Select } from '../../ui';
import './scene-finish.css';

/** Finish this shot: the film as 3D draws it, or one that looks real and keeps the scene's camera, shapes and timing. */
export function FinishShot({ path, finish: f, seconds, camera, look, busy, onMake, onSave, onSend, onSendTake, onServices }: {
  path: string; finish: FinishState; seconds: number;
  /** The camera's name; null when the scene has none. */
  camera: string | null;
  look: 'lit' | 'rendered';
  busy: boolean;
  onMake: () => void; onSave: () => void; onSend: () => void; onSendTake: () => void;
  onServices?: (() => void) | undefined;
}) {
  const { form, setForm, model } = f;
  const [adding, setAdding] = useState(false);
  const [photos, setPhotos] = useState<PhotoInfo[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!adding) return;
    void window.mobius.photos?.albums().then((got) => { if (!isNotesFailure(got)) setPhotos([...got].sort((a, b) => Number(b.name === MADE_ALBUM) - Number(a.name === MADE_ALBUM)).flatMap((a) => a.photos)); }).catch(() => undefined);
  }, [adding]);
  const add = (p: { dataUrl: string; name: string }) => { setAdding(false); setForm({ pictures: [...form.pictures, { ...p, id: Date.now() }] }); };
  const why = !camera ? 'Add a camera first: the film is taken through it.' : model ? cannotFollow(model, seconds) : null;
  const ready = !!model && !why && !busy && !!(form.words.trim() || (model.pictures > 0 && form.pictures.length));
  return (
    <section className="scene-finish" aria-label="Finish this shot">
      <div className="scene-finish-how" role="radiogroup" aria-label="How to finish it">
        <button type="button" role="radio" aria-checked={!form.real} onClick={() => setForm({ real: false })}>As it is</button>
        <button type="button" role="radio" aria-checked={form.real} onClick={() => setForm({ real: true })}>Make it real</button>
      </div>
      {!form.real ? <>
        <p className="muted">{camera ? `The animation through ${camera}, ${look === 'rendered' ? 'in the Rendered look, with soft shadows and reflections' : 'lit by the scene’s own lights. Choose Rendered in Look for soft shadows and reflections'}. Free, on this computer.` : why}</p>
        <div className="scene-finish-pair"><Button disabled={!camera || busy} onClick={onSave}>Save a film</Button><Button kind="primary" disabled={!camera || busy || !window.mobius.video} onClick={onSend}>Send to Video…</Button></div>
      </> : f.models?.length === 0 ? <>
        <p className="muted">Nothing connected here can follow a film yet. Google Gemini and xAI can. OpenRouter’s models only take a film that is already on a public web address.</p>
        {onServices && <Button onClick={onServices}>Connect a service…</Button>}
      </> : (
        <form aria-label="How it looks" onSubmit={(e) => { e.preventDefault(); if (ready) onMake(); }}>
          <textarea aria-label="How the finished shot looks" rows={3} maxLength={3000} spellCheck value={form.words} placeholder="The light, the weather, what things are made of" onChange={(e) => setForm({ words: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (ready) onMake(); } }} />
          <p className="muted">Follows your camera, your shapes and their timing. The surfaces, the light and the weather are made up.</p>
          {!!model?.pictures && <>
            <h3>Make it look like</h3>
            <ul className="scene-finish-like">
              {form.pictures.map((p) => <li key={p.id}><img src={p.dataUrl} alt={p.name} draggable={false} /><button type="button" aria-label={`Take ${p.name} away`} onClick={() => setForm({ pictures: form.pictures.filter((x) => x.id !== p.id) })}>×</button></li>)}
              {form.pictures.length < model.pictures && <li>
                <Popover label="A picture to look like" open={adding} onOpenChange={setAdding} trigger={<button type="button" className="scene-finish-add" aria-label="Add a picture to look like">+</button>}>
                  <PopoverTitle>Make it look like</PopoverTitle>
                  {photos.length > 0 && <FromLibrary key={photos.length} list={photos} read={(p) => window.mobius.photos?.read(p, true)} onPick={add} />}
                  <Button kind="quiet" onClick={() => { setAdding(false); picker.current?.click(); }}>Choose a file…</Button>
                </Popover>
              </li>}
            </ul>
            <input ref={picker} type="file" accept="image/*" hidden aria-label="Picture to look like" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void readPicture(file).then(shrunk).then((dataUrl) => add({ dataUrl, name: file.name })).catch((x: Error) => f.setProblem(x.message)); }} />
          </>}
          <div className="scene-finish-row"><span>Length</span><span className="muted">{`${secondsWords(seconds)}, as in the scene`}</span></div>
          {model && <>
            <div className="scene-finish-row"><span>Made with</span><Select hideLabel label="Made with" value={followerKey(model)} choices={(f.models ?? []).map((m) => ({ value: followerKey(m), label: m.label, group: m.gatewayName }))} onChange={f.choose} /></div>
            <p className="muted">{`Through your ${model.gatewayName}, about ${money(model.second)} a second. The film of the scene is sent there.`}</p>
          </>}
          {(f.problem || why) && <p className="scene-finish-why" role="alert">{f.problem || why}</p>}
          <Button type="submit" kind="primary" disabled={!ready}>{busy ? 'Filming the scene…' : `Make it${model ? ` · about ${money(model.second * seconds)}` : ''}`}</Button>
        </form>
      )}
      {f.takes.length > 0 && <Takes path={path} f={f} onSendTake={onSendTake} />}
    </section>
  );
}

function Takes({ path, f, onSendTake }: { path: string; f: FinishState; onSendTake: () => void }) {
  return (
    <section className="scene-finish-takes" aria-label="Takes">
      <h3>Takes</h3>
      <ul>
        {f.takes.map((t) => (
          <li key={t.id} data-state={t.state}>
            {t.state === 'made' ? <button type="button" aria-pressed={f.shown?.id === t.id} aria-label={`Show ${t.clip} beside the scene`} title={t.words} onClick={() => f.show(f.shown?.id === t.id ? null : t.id)}><TakeStill path={path} take={t} /></button>
              : t.state === 'making' ? <span className="scene-finish-wait" role="status">Making…</span>
              : <span className="scene-finish-failed" role="alert">{t.message}<Button kind="quiet" onClick={() => void f.forget(t.id)}>Remove</Button></span>}
          </li>
        ))}
      </ul>
      {f.takes.some((t) => t.state === 'making') && <p className="muted">It takes a minute or more. Carry on, or close Mobius: it will be here.</p>}
      {f.shown ? <>
        <div className="scene-finish-pair"><Button onClick={() => void f.forget(f.shown!.id)}>Discard</Button><Button kind="primary" disabled={!window.mobius.video} onClick={onSendTake}>Send to Video…</Button></div>
        <p className="muted">Move the camera or a shape and make it again: the film is always of the scene as it is now.</p>
      </> : f.takes.some((t) => t.state === 'made') && <p className="muted">Choose one to see it beside the scene.</p>}
    </section>
  );
}

/** A take's own picture, a second in. */
function TakeStill({ path, take }: { path: string; take: ShotTake }) {
  const src = useTake(path, take.clip);
  return <span className="scene-finish-still">{src && <video src={`${src}#t=1`} muted preload="metadata" aria-hidden="true" tabIndex={-1} />}</span>;
}
function useTake(path: string, clip: string | undefined): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!clip) return undefined;
    let live = true;
    let made: string | null = null;
    void takeSource(path, clip).then((s) => { made = s; if (live) setSrc(s); else if (s.startsWith('blob:')) URL.revokeObjectURL(s); });
    return () => { live = false; setSrc(null); if (made?.startsWith('blob:')) URL.revokeObjectURL(made); };
  }, [path, clip]);
  return src;
}

/** The scene and the finished shot in one picture, at the same moment, with a line between them to drag. */
export function FinishCompare({ path, take, frame, at, playing }: { path: string; take: ShotTake; frame: { x: number; y: number; w: number; h: number }; /** Seconds into the film. */ at: number; playing: boolean }) {
  const [split, setSplit] = useState(50);
  const video = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const src = useTake(path, take.clip);
  useEffect(() => {
    const el = video.current;
    if (!el || !src) return;
    if (playing) {
      if (el.paused) void el.play().catch(() => undefined);
      // It plays by itself and is put right only when it drifts, or when the scene starts again.
      if (Math.abs(el.currentTime - at) > 0.2) el.currentTime = at;
    } else {
      el.pause();
      el.currentTime = at;
    }
  }, [at, playing, src]);
  const drag = (clientX: number) => { const r = box.current?.getBoundingClientRect(); if (r?.width) setSplit(Math.round(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)))); };
  return (
    <div ref={box} className="scene-compare" style={{ left: frame.x, top: frame.y, width: frame.w, height: frame.h }}>
      <video ref={video} src={src ?? undefined} muted playsInline preload="auto" aria-label={`Finished: ${take.words || take.clip}`} style={{ clipPath: `inset(0 0 0 ${split}%)` }} />
      {split > 12 && <span className="scene-compare-word" data-side="scene">Your scene</span>}
      {split < 88 && <span className="scene-compare-word" data-side="made">Finished</span>}
      <div className="scene-compare-line" role="slider" tabIndex={0} aria-label="Your scene and the finished shot" aria-valuemin={0} aria-valuemax={100} aria-valuenow={split} aria-orientation="horizontal" style={{ left: `${split}%` }}
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e.clientX); }}
        onKeyDown={(e) => { const by = { ArrowLeft: -5, ArrowRight: 5, Home: -100, End: 100 }[e.key]; if (by) { e.preventDefault(); e.stopPropagation(); setSplit((s) => Math.min(100, Math.max(0, s + by))); } }}>
        <span aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M7.500 6 4 10l3.500 4M12.500 6l3.500 4-3.500 4" /></svg></span>
      </div>
    </div>
  );
}
