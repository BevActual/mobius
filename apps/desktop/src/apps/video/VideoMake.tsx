import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { isNotesFailure, type PhotoInfo, type ShotTake } from '@mobius/shared';
import { isShot } from '../3d/scene-finish';
import { shotStart, clipTimeAt, isCard, isPicture, type Cut, type Shot } from '../../common/media/cut-format';
import { FromLibrary } from '../photo/PhotoMake';
import { SetUpHere } from '../../common/media/OnThisComputer';
import { HERE, MADE_ALBUM, money, readPicture, shrunk } from '../../common/media/photo-make';
import { draftOf, joined, MAX_AT_ONCE, nearestSeconds, pictureAt, SHAPE_WORDS, shotShape, shotsCost, type ShotFrom, type ShotsState } from './video-shots';
import type { VideoState } from './useVideo';
import { Button, Popover, PopoverTitle, Select, Switch } from '../../ui';
import './video-make.css';

const FROMS: readonly { value: ShotFrom; label: string }[] = [{ value: 'words', label: 'Words' }, { value: 'picture', label: 'A picture' }, { value: 'join', label: 'Join two shots' }];
const bare = (s: Shot) => s.clip.replace(/\.[^.]+$/, '');
const shots = (n: number) => (n === 1 ? '1 shot' : `${n} shots`);

/** Make a shot: what happens in it, what it starts and ends on, how long, and with what; then the takes, to try in the film. */
export function MakeShot({ showing, video, shots: s, cut, index, t, aspect, frame, onTry, onKeep, onDiscard, onServices }: {
  /** True for as long as this is on screen. */
  showing: MutableRefObject<boolean>;
  video: VideoState; shots: ShotsState; cut: Cut;
  /** The shot chosen, or the one at the playhead: a new one goes after it. */
  index: number;
  t: number; aspect: number;
  frame: (clip: string, t: number) => string | undefined;
  onTry: (take: ShotTake) => void; onKeep: (take: ShotTake) => void; onDiscard: (take: ShotTake) => void;
  /** Settings, AI services. */
  onServices?: (() => void) | undefined;
}) {
  const { form, setForm, model } = s;
  useEffect(() => { showing.current = true; return () => { showing.current = false; }; }, [showing]);
  const [reading, setReading] = useState(false);
  // The shot being tried is not one to go after or to join.
  const kept: Cut = { ...cut, shots: cut.shots.filter((x) => !x.draft) };
  const here = cut.shots[index], at = here?.draft ? index - 1 : kept.shots.findIndex((x) => x.id === here?.id);
  const pair = joined(kept, at);
  const shape = shotShape(cut, aspect);
  const seconds = model ? nearestSeconds(model, form.seconds) : form.seconds;
  const why = !model ? ''
    : !model.shapes.includes(shape) ? `${model.label} does not make ${SHAPE_WORDS[shape]} shots, as this film is. Choose another below.`
    : form.from === 'join' && !pair ? 'Choose a shot in the timeline that has another right after it.'
    : form.from === 'join' && !model.ends ? `${model.label} cannot end on a picture. Choose another below.` : '';
  const ready = !!model && !why && !s.asking && !reading && (form.from === 'words' ? !!form.words.trim() : form.from === 'picture' ? !!form.picture : true);
  const make = async () => {
    if (!ready) return;
    try {
      let first: string | undefined, last: string | undefined;
      if (form.from === 'picture') first = form.picture!.dataUrl;
      else if (form.from === 'join') {
        setReading(true);
        first = await pictureAt(await video.playable(pair!.a.clip), pair!.a.out, isPicture(pair!.a));
        last = await pictureAt(await video.playable(pair!.b.clip), pair!.b.in, isPicture(pair!.b));
      }
      setReading(false);
      const after = kept.shots[at]?.id ?? kept.shots.at(-1)?.id ?? null;
      await s.make({ words: form.words.trim(), seconds, shape, sound: form.sound && model!.gateway !== HERE, ...(first ? { first } : {}), ...(last ? { last } : {}) }, form.count, { after, like: form.from === 'join' });
    } catch (e) { setReading(false); s.setProblem((e as Error).message); }
  };
  if (s.models?.length === 0) return (
    <section className="video-inspector" aria-label="Make a shot">
      <p className="video-note">Nothing connected here makes video yet. OpenRouter, Google Gemini and xAI do.</p>
      {onServices && <Button onClick={onServices}>Connect a service…</Button>}
      <SetUpHere which="clips" onReady={() => void s.loadModels()} />
    </section>
  );
  const trying = draftOf(cut), tried = trying && s.takes.find((x) => x.clip === trying.clip);
  return (
    <section className="video-inspector" aria-label="Make a shot">
      <form className="video-make" aria-label="The shot" onSubmit={(e) => { e.preventDefault(); void make(); }}>
        <div className="video-make-from" role="radiogroup" aria-label="Made from">
          {FROMS.map((f) => <button key={f.value} type="button" role="radio" aria-checked={form.from === f.value} onClick={() => setForm({ from: f.value })}>{f.label}</button>)}
        </div>
        {form.from === 'join' && pair && (
          <div className="video-make-join">
            <Still src={frame(pair.a.clip, Math.max(pair.a.in, Math.round((pair.a.out - 0.1) * 4) / 4))} />
            <span aria-hidden="true">→</span>
            <Still src={frame(pair.b.clip, Math.round(pair.b.in * 4) / 4)} />
            <p className="video-note">{`Starts on the last picture of ${bare(pair.a)} and ends on the first of ${bare(pair.b)}.`}</p>
          </div>
        )}
        {form.from === 'picture' && <StartPicture video={video} shots={s} here={here} t={here ? t - shotStart(cut, index) : 0} busy={setReading} />}
        <textarea className="video-make-words" aria-label="What happens in the shot" rows={3} maxLength={3000} spellCheck value={form.words}
          placeholder={form.from === 'words' ? 'What happens, and how the camera moves' : 'What happens, and how the camera moves (you can leave it empty)'} onChange={(e) => setForm({ words: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void make(); } }} />
        {model && <>
          <div className="video-make-row"><span>Length</span><Select hideLabel label="Length" value={String(seconds)} choices={model.seconds.map((n) => ({ value: String(n), label: `${n} seconds` }))} onChange={(v) => setForm({ seconds: Number(v) })} /></div>
          {model.gateway !== HERE && <Switch className="video-make-row" label="With its own sound" checked={form.sound} onChange={(sound) => setForm({ sound })} />}
          <div className="video-make-row"><span>How many</span><Select hideLabel label="How many" value={String(form.count)} choices={Array.from({ length: MAX_AT_ONCE }, (_, i) => ({ value: String(i + 1), label: shots(i + 1) }))} onChange={(v) => setForm({ count: Number(v) })} /></div>
          <div className="video-make-row"><span>Made with</span><Select hideLabel label="Made with" value={s.chosen} choices={(s.models ?? []).map((m) => ({ value: `${m.gateway}|${m.model}`, label: m.label, group: m.gatewayName }))} onChange={(v) => void s.choose(v)} /></div>
          <p className="video-note">{model.gateway === HERE ? 'Free, and nothing is sent anywhere. These shots have no sound.' : `Through your ${model.gatewayName}, about ${money(form.sound ? model.sound : model.silent)} a second.${form.from === 'words' ? '' : ' The pictures are sent there too.'}`}</p>
        </>}
        {(s.problem || why) && <p className="video-make-why" role="alert">{s.problem || why}</p>}
        <Button type="submit" kind="primary" disabled={!ready}>{s.asking || reading ? 'Asking…' : `Make ${shots(form.count)}${model && model.gateway !== HERE ? ` · about ${money(shotsCost(model, seconds, form.sound, form.count))}` : ''}`}</Button>
      </form>
      <SetUpHere which="clips" onReady={() => void s.loadModels()} />
      {s.takes.length > 0 && (
        <section className="video-group" aria-label="Takes">
          <h3>Takes</h3>
          <ul className="video-takes">
            {s.takes.map((x) => (
              <li key={x.id} data-state={x.state}>
                {x.state === 'made' ? (
                  <button type="button" aria-pressed={x.clip === trying?.clip} title={x.words || 'Try it in the film'} aria-label={`Try ${x.clip} in the film`} onClick={() => onTry(x)}><Still src={frame(x.clip!, 1)} /></button>
                ) : x.state === 'making' ? <span className="video-take-wait" role="status">Making…</span> : (
                  <span className="video-take-failed" role="alert">{x.message}<button type="button" className="video-link" onClick={() => void s.forget(x.id)}>Remove</button></span>
                )}
              </li>
            ))}
          </ul>
          {s.takes.some((x) => x.state === 'making') && <p className="video-note">It takes a minute or more. Carry on with something else, or close Mobius: it will be here.</p>}
          {tried ? <>
            <div className="video-pair">
              <Button onClick={() => onDiscard(tried)}>Discard</Button>
              <Button kind="primary" onClick={() => onKeep(tried)}>Keep in the film</Button>
            </div>
            <p className="video-note">{`${tried.cost === 0 ? 'Free' : typeof tried.cost === 'number' ? `Cost ${money(tried.cost)}` : `Cost about ${money(tried.about)}`}, with ${tried.label}. It is with your footage.`}</p>
          </> : s.takes.some((x) => x.state === 'made') && <p className="video-note">Choose one to try it in the film.</p>}
        </section>
      )}
    </section>
  );
}

const Still = ({ src }: { src: string | undefined }) => <span className="video-make-still">{src && <img src={src} alt="" draggable={false} />}</span>;

/** The picture a shot starts on: the one at the playhead, one from Photo, or a file. */
function StartPicture({ video, shots: s, here, t, busy }: { video: VideoState; shots: ShotsState; here: Shot | undefined; t: number; busy: (on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<PhotoInfo[]>([]);
  useEffect(() => {
    if (!open) return;
    // What Mobius made comes first: a picture made for the film is the likeliest one to start on.
    void window.mobius.photos?.albums().then((got) => { if (!isNotesFailure(got)) setPhotos([...got].sort((a, b) => Number(b.name === MADE_ALBUM) - Number(a.name === MADE_ALBUM)).flatMap((a) => a.photos)); }).catch(() => undefined);
  }, [open]);
  const use = async (get: () => Promise<{ dataUrl: string; name: string }>) => {
    setOpen(false);
    busy(true);
    try { s.setForm({ picture: await get() }); s.setProblem(''); } catch (e) { s.setProblem((e as Error).message); }
    busy(false);
  };
  const { picture } = s.form;
  return (
    <div className="video-make-start">
      {picture && <span className="video-make-still"><img src={picture.dataUrl} alt={picture.name} draggable={false} /></span>}
      <Popover label="The picture it starts on" open={open} onOpenChange={setOpen} trigger={<button type="button" className="btn">{picture ? 'Change the picture…' : 'Choose the picture it starts on…'}</button>}>
        <PopoverTitle>Starts on</PopoverTitle>
        {photos.length > 0 && <FromLibrary key={photos.length} list={photos} read={(path) => window.mobius.photos?.read(path, true)} onPick={(p) => void use(() => Promise.resolve(p))} />}
        <Button kind="quiet" disabled={!here || isCard(here)} onClick={() => void use(async () => ({ dataUrl: await pictureAt(await video.playable(here!.clip), clipTimeAt(here!, t), isPicture(here!)), name: `From ${bare(here!)}` }))}>The picture at the playhead</Button>
        <Button kind="quiet" onClick={() => { setOpen(false); picker.current?.click(); }}>Choose a file…</Button>
      </Popover>
      <input ref={picker} type="file" accept="image/*" hidden aria-label="Picture to start on" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void use(async () => ({ dataUrl: await shrunk(await readPicture(f)), name: f.name })); }} />
    </div>
  );
}

/** A shot finished in 3D: the way back to its scene, and the newest one made there since. */
export function FromScene({ take, onOpen, onUse }: { take: ShotTake; onOpen: ((path: string) => void) | undefined; onUse: (newest: ShotTake) => void }) {
  const [newest, setNewest] = useState<ShotTake | null>(null);
  const scene = take.from?.scene;
  useEffect(() => {
    if (!scene) return undefined;
    let live = true;
    const look = () => void window.mobius.scene?.takes?.(scene).then((got) => { if (live && got.ok) setNewest(got.takes.filter(isShot).find((t) => t.state === 'made' && t.at > take.at && t.from?.camera === take.from?.camera) ?? null); }).catch(() => undefined);
    look();
    const off = window.mobius.scene?.onShots?.((c) => { if (c.path === scene) look(); });
    return () => { live = false; off?.(); };
  }, [scene, take.at, take.from?.camera]);
  if (!scene) return null;
  return <>
    <p className="video-note">{`From ${scene.split('/').pop()!.replace(/\.json$/, '')} in 3D.`}</p>
    <div className="video-pair">
      {onOpen && <Button onClick={() => onOpen(scene)}>Open the scene</Button>}
      {newest && <Button onClick={() => onUse(newest)}>Use the newest</Button>}
    </div>
  </>;
}
