import { useEffect, useRef, useState } from 'react';
import { isNotesFailure, type ModelTake, type PhotoInfo } from '@mobius/shared';
import { SetUpHere } from '../../common/media/OnThisComputer';
import { FromLibrary } from '../photo/PhotoMake';
import { HERE, MADE_ALBUM, modelKey, money, readPicture, shrunk } from '../../common/media/photo-make';
import { drawScene } from './scene-look';
import { DETAILS, SIDES, aloneScene, nextSide, type MadeModel, type ModelsState } from './scene-model';
import { megabytes } from '../../settings/voice-status';
import { Button, Menu, Popover, PopoverTitle, Segmented, Select, Switch } from '../../ui';
import './scene-model.css';

/** Make a model: from a picture or from words, a shape with its colors that stands in the scene until it is kept. */
export function MakeModel({ path, models: m, onKeep, onServices }: { path: string; models: ModelsState; onKeep: () => void; onServices?: (() => void) | undefined }) {
  const { form, setForm, step } = m;
  const [adding, setAdding] = useState(false);
  const [photos, setPhotos] = useState<PhotoInfo[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!adding) return;
    void window.mobius.photos?.albums().then((got) => { if (!isNotesFailure(got)) setPhotos([...got].sort((a, b) => Number(b.name === MADE_ALBUM) - Number(a.name === MADE_ALBUM)).flatMap((a) => a.photos)); }).catch(() => undefined);
  }, [adding]);
  const add = (p: { dataUrl: string; name: string }) => { setAdding(false); m.setProblem(''); setForm({ pictures: [...form.pictures, { ...p, id: Date.now(), side: nextSide(form.pictures) }] }); };
  const give = (file: File | undefined) => { if (file) void readPicture(file).then(shrunk).then((dataUrl) => add({ dataUrl, name: file.name }), (e: Error) => m.setProblem(e.message)); };
  const { status } = m.device, here = status?.state === 'ready', words = form.from === 'words';
  const twice = !words && new Set(form.pictures.map((p) => p.side)).size < form.pictures.length;
  const why = twice ? 'Two pictures show the same side. Say which side each one is.' : m.draws && m.drawsWith === null ? null : '';
  const ready = here && !step && why === '' && (words ? !!form.words.trim() : form.pictures.length > 0) && (!m.draws || !!m.drawsWith);
  const making = m.takes.some((t) => t.state === 'making');
  const go = () => { if (ready) void m.make(); };
  const adder = (look: 'big' | 'small') => (
    <Popover label="Add a picture" open={adding} onOpenChange={setAdding} trigger={<button type="button" className="scene-model-add" data-look={look} aria-label={look === 'big' ? 'Choose a picture' : 'Add another side'} title={look === 'big' ? undefined : 'Another side of the same thing'}>{look === 'big' ? <><strong>Choose a picture</strong><span>A photo, a drawing, or several sides of one thing</span></> : '+'}</button>}>
      <PopoverTitle>{look === 'big' ? 'Make a model of' : 'Another side'}</PopoverTitle>
      {photos.length > 0 && <FromLibrary key={photos.length} list={photos} read={(p) => window.mobius.photos?.read(p, true)} onPick={add} />}
      <Button kind="quiet" onClick={() => { setAdding(false); picker.current?.click(); }}>Choose a file…</Button>
    </Popover>
  );
  return (
    <section className="scene-model" aria-label="Make a model" onDragOver={(e) => { if (!words) e.preventDefault(); }} onDrop={(e) => { if (words) return; e.preventDefault(); if (form.pictures.length < SIDES.length) give([...e.dataTransfer.files].find((f) => f.type.startsWith('image/'))); }}>
      <Segmented label="What it is made from" wide value={form.from} choices={[{ value: 'picture', label: 'From a picture' }, { value: 'words', label: 'From words' }]} onChange={(from) => setForm({ from })} />
      {words ? <textarea aria-label="What to make" rows={3} maxLength={2000} spellCheck value={form.words} placeholder="A brass desk lamp with a green glass shade" onChange={(e) => setForm({ words: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go(); } }} /> : <>
        {form.pictures.length === 0 ? adder('big') : (
          <ul className="scene-model-from" aria-label="Pictures of it">
            {form.pictures.map((p) => (
              <li key={p.id}>
                <img src={p.dataUrl} alt="" draggable={false} />
                <div><strong title={p.name}>{p.name}</strong>
                  {form.pictures.length > 1 ? <Select hideLabel label={`Side ${p.name} shows`} value={p.side} choices={SIDES} onChange={(side) => setForm({ pictures: form.pictures.map((x) => (x.id === p.id ? { ...x, side } : x)) })} />
                    : <span className="muted">A photo, a drawing, or several sides of one thing</span>}</div>
                <button type="button" aria-label={`Take ${p.name} away`} title="Take away" onClick={() => setForm({ pictures: form.pictures.filter((x) => x.id !== p.id) })}>×</button>
              </li>
            ))}
            {form.pictures.length < SIDES.length && <li data-add>{adder('small')}<span className="muted">Another side</span></li>}
          </ul>
        )}
        {form.pictures.length === 1 && <label className="scene-model-change"><span>Anything to change?</span>
          <textarea rows={2} maxLength={1000} spellCheck value={form.change} placeholder="Rounder boots, a knitted scarf" onChange={(e) => setForm({ change: e.target.value })} /></label>}
      </>}
      <input ref={picker} type="file" accept="image/*" hidden aria-label="Picture to make a model of" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; give(file); }} />
      <div className="scene-model-row" data-tall><span>Detail</span><Segmented label="Detail" wide value={form.detail} choices={DETAILS} onChange={(detail) => setForm({ detail })} /></div>
      <Switch label="Ready to move, with bones" checked={form.bones} onChange={(bones) => setForm({ bones })} detail={form.bones ? 'For a person or anything that stands on two legs' : undefined} />
      <Switch label="Few, clean faces, for games" checked={form.few} onChange={(few) => setForm({ few })} />
      {m.draws && (m.drawsWith ? <p className="muted">{`${words ? 'First a picture of it' : 'The picture is changed first'}, with ${m.drawsWith.label}${m.drawsWith.about ? `, about ${money(m.drawsWith.about)}` : ''}${m.drawsWith.gateway === HERE ? '' : `. ${words ? 'Your words are' : 'The picture is'} sent to ${m.drawsWith.gatewayName}`}.`}</p>
        : m.drawsWith === null && m.painters.length ? <div className="scene-model-row"><span>{words ? 'First a picture of it, with' : 'Changed first, with'}</span><Select hideLabel label="What makes the picture" value="" choices={[{ value: '', label: 'Choose…' }, ...m.painters.map((c) => ({ value: modelKey(c), label: c.label, group: c.gatewayName }))]} onChange={(key) => { if (key) void m.drawWith(key); }} /></div>
        : m.drawsWith === null ? <div className="scene-model-none">
          <p>{`${words ? 'Words' : 'A change'} first become${words ? '' : 's'} a picture, and nothing here makes pictures yet.`}</p>
          {onServices && <Button onClick={onServices}>Connect a service…</Button>}
          <SetUpHere which="pictures" onReady={() => void m.drawHere()} />
        </div> : null)}
      {here ? <div className="scene-model-with"><div className="scene-model-row"><span>Made with</span><Menu label="What makes it" align="end" entries={[{ label: `Remove from this computer (${megabytes(status.bytes)})`, danger: true, run: () => void m.device.remove() }]} trigger={<button type="button" className="scene-model-by">This computer <span aria-hidden="true">▾</span></button>} /></div><p>Free. A few minutes on a graphics card</p></div>
        : status && !status.available ? <p className="muted">What makes models runs on your own graphics card, for free. It is not ready for this computer yet.</p>
        : <SetUpHere which="models" onReady={() => undefined} />}
      {(m.problem || why) && <p className="scene-model-why" role="alert">{m.problem || why}</p>}
      <Button kind={m.trial ? 'secondary' : 'primary'} disabled={!ready} onClick={go}>{step === 'drawing' ? 'Drawing the picture…' : step === 'starting' ? 'Starting…' : m.takes.length ? 'Make 1 more' : 'Make it'}</Button>
      {m.takes.length > 0 && (
        <section className="scene-model-takes" aria-label="Takes">
          <h3>Takes</h3>
          <ul>
            {m.takes.map((t, i) => (
              <li key={t.id} data-state={t.state}>
                {t.state === 'made' ? <button type="button" aria-pressed={m.shown === t.id} aria-label={`Show take ${m.takes.length - i}`} title={t.words} onClick={() => m.show(m.shown === t.id ? null : t.id)}><TakePicture path={path} take={t} made={m.made.get(t.id)} /></button>
                  : t.state === 'making' ? <Making since={t.at} />
                  : <span className="scene-model-failed" role="alert">{t.message}<Button kind="quiet" onClick={() => void m.forget(t.id)}>Remove</Button></span>}
              </li>
            ))}
          </ul>
          {making && <p className="muted">Carry on with the scene: it will be here. Mobius has to stay open.</p>}
          {m.trial ? <>
            <div className="scene-model-pair"><Button onClick={() => void m.forget(m.trial!.take.id)}>Discard</Button><Button kind="primary" onClick={onKeep}>Keep in the scene</Button></div>
            <p className="muted">Kept, it is an ordinary object: edit its faces, sculpt it, change its materials, or give it a move.</p>
          </> : !making && m.takes.some((t) => t.state === 'made') && <p className="muted">Choose one to see it in the scene.</p>}
        </section>
      )}
    </section>
  );
}

/** How long one has been on its way: there is no telling how far it is. */
function Making({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 15_000); return () => window.clearInterval(t); }, []);
  const minutes = Math.floor((Date.now() - since) / 60_000);
  return <span className="scene-model-wait"><span role="status">Making…</span>{minutes > 0 && <span>{`${minutes} min`}</span>}</span>;
}

const DRAWN = new WeakMap<MadeModel, string>();
function TakePicture({ path, made }: { path: string; take: ModelTake; made: MadeModel | undefined }) {
  const [src, setSrc] = useState(() => (made && DRAWN.get(made)) ?? '');
  useEffect(() => {
    if (!made || src) return undefined;
    let live = true;
    void drawScene(path, aloneScene(made), [220, 220], ['3d'], 'lit').then((c) => { if (!c) return; const url = c.toDataURL('image/jpeg', 0.88); DRAWN.set(made, url); if (live) setSrc(url); }).catch(() => undefined);
    return () => { live = false; };
  }, [made, path, src]);
  return <span className="scene-model-still">{src && <img src={src} alt="" draggable={false} />}</span>;
}

/** Over the view while a made model stands in the scene: a dashed line around it, and what it was made from. */
export function ModelTrial({ box, from }: { box: { x: number; y: number; w: number; h: number } | null; from: string | null }) {
  return <>
    {from && <figure className="scene-model-pin"><img src={from} alt="What it was made from" draggable={false} /><figcaption>Your picture</figcaption></figure>}
    {box && <div className="scene-model-new" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}><span>New, until you keep it</span></div>}
  </>;
}
