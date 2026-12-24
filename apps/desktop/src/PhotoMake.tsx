import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import type { ImageModelChoice } from '@mobius/shared';
import { PHOTO_ACCEPT, photoFile, photoName } from './photo-view';
import { COUNTS, MADE_ALBUM, modelKey, money, SHAPES, spent, STYLES, type Reference, type Take } from './photo-make';
import { PhotoMakeBar, PhotoOver } from './PhotoBar';
import type { PhotosState } from './usePhotos';
import { Button, PanelTab, Popover, PopoverTitle, Select, useShowPanelTab } from './ui';
import './photo-make.css';

/** The longest side of a picture given to work from: enough for a face or a thing to be known again. */
const REFERENCE_MAX = 1024;
/** Things to try, for a page with nothing made yet. */
const IDEAS = ['A lighthouse on a cliff at first light, waves below, seen from the air', 'A small robot watering plants on a sunny windowsill', 'A bowl of ramen from above on a dark wooden table, steam rising'];

const readFile = (f: File) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error ?? new Error('That picture could not be read.')); r.readAsDataURL(f); });
/** A picture made small enough to send. */
async function shrunk(dataUrl: string): Promise<string> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('That picture could not be opened.')); img.src = dataUrl; });
  const k = Math.min(1, REFERENCE_MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d')!;
  // See-through parts would turn black as a JPEG.
  g.fillStyle = 'white';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.92);
}
const pictures = (n: number) => (n === 1 ? '1 picture' : `${n} pictures`);

/** Make pictures: words at the foot, the pictures as they come, and what makes them at the right. */
export function PhotoMakePage({ photos, onServices }: { photos: PhotosState; /** Settings, AI services. */ onServices?: (() => void) | undefined }) {
  const m = photos.maker;
  const box = useRef<HTMLTextAreaElement>(null);
  const showPanel = useShowPanelTab();
  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[aria-modal="true"], .ui-menu, .ui-popover')) m.setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [m.setOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const home = photos.album && !photos.album.startsWith('.') && photos.album !== MADE_ALBUM && photos.albums.some((a) => a.name === photos.album) ? photos.album : null;
  const tooMany = m.model?.references !== undefined && m.from.length > m.model.references;
  const ready = !!m.model && !!m.words.trim() && !tooMany;
  const price = (n: number) => (m.model?.about ? ` · about ${money(m.model.about * n)}` : '');
  const cost = spent(m.takes);
  const give = async (files: readonly File[]) => {
    const good: Omit<Reference, 'id'>[] = [];
    for (const f of files.filter(photoFile)) await readFile(f).then(shrunk).then((dataUrl) => good.push({ dataUrl, name: f.name }), (e: Error) => m.setProblem(e.message));
    m.addFrom(good);
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); void give([...e.dataTransfer.files]); };
  const why = m.models === null ? '' : m.models.length === 0 ? '' : !m.model ? 'Choose what makes the pictures, at the right.' : tooMany ? `${m.model.label} works from ${pictures(m.model.references!)} at most.` : '';
  return (
    <section className="photo-page photo-making" aria-label="Make pictures" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <PhotoMakeBar onBack={() => m.setOpen(false)} />
      {m.takes.length > 0 && <PhotoOver><span className="photo-meta" role="status">{m.busy ? 'Making…' : `Kept in ${MADE_ALBUM}`}{cost ? ` · ${cost.all ? 'cost' : 'at least'} ${money(cost.usd)}` : ''}</span></PhotoOver>}
      {m.takes.length === 0 ? (
        <div className="photo-make-start">
          <h2>Make pictures from words</h2>
          <p>Say what you want to see. Each one is kept in the album {MADE_ALBUM}.</p>
          <ul>{IDEAS.map((idea) => <li key={idea}><button type="button" className="btn quiet" onClick={() => { m.setWords(idea); box.current?.focus(); }}>{idea}</button></li>)}</ul>
        </div>
      ) : (
        <div className="photo-takes">
          <ul aria-label="Pictures made">
            {m.takes.map((t) => <TakeTile key={t.id} take={t} photos={photos} home={home} price={price} ready={!!m.model} />)}
          </ul>
        </div>
      )}
      <form className="photo-make-box" aria-label="What to make" onSubmit={(e) => { e.preventDefault(); if (ready) void m.make(); }}>
        <textarea ref={box} aria-label="What the pictures show" placeholder="Say what the pictures show" rows={2} maxLength={3000} spellCheck value={m.words} onChange={(e) => m.setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (ready) void m.make(); } }} />
        {(m.problem || why) && <p className="photo-make-why" role="alert">{m.problem || why}</p>}
        <div className="photo-make-row">
          <Select hideLabel label="Shape" value={m.shape} choices={SHAPES} onChange={m.setShape} />
          <Select hideLabel label="How many" value={String(m.count)} choices={COUNTS.map((n) => ({ value: String(n), label: pictures(n) }))} onChange={(v) => m.setCount(Number(v))} />
          <Select hideLabel label="Style" value={m.style} choices={STYLES} onChange={m.setStyle} />
          <span className="spacer" />
          {m.model && <button type="button" className="btn quiet photo-make-with" title="Change what makes them" onClick={() => showPanel('made-with')}>{m.model.label}</button>}
          <Button type="submit" kind="primary" disabled={!ready} title="Make them (Enter)">{`Make${price(m.count)}`}</Button>
        </div>
      </form>
      <PanelTab id="made-with" name="Made with" shown>
        <div className="photo-page photo-dock"><MadeWith photos={photos} onFiles={(files) => void give(files)} onServices={onServices} /></div>
      </PanelTab>
    </section>
  );
}

/** One picture: a place held for it while it is made, then the picture with what can be done to it. */
function TakeTile({ take: t, photos, home, price, ready }: { take: Take; photos: PhotosState; home: string | null; price: (n: number) => string; ready: boolean }) {
  const m = photos.maker;
  /** The picture's own shape, once it is here: services do not all give the same one for Wide. */
  const [own, setOwn] = useState(0);
  const where = t.path?.split('/')[0];
  if (t.state !== 'made') {
    return (
      <li className="photo-take" data-shape={t.shape} data-state={t.state}>
        {t.state === 'making' ? <span className="photo-take-wait" role="status" aria-label="Making a picture" /> : (
          <div className="photo-take-failed" role="alert">
            <p>{t.message}</p>
            <span><Button kind="quiet" onClick={() => m.settle(t.id, null)}>Remove</Button><Button onClick={() => void m.again(t)}>Try again</Button></span>
          </div>
        )}
      </li>
    );
  }
  const path = t.path!;
  const discard = async () => { if (await photos.deletePhoto(path)) m.settle(t.id, null); };
  const keep = async () => { const to = home && (await photos.movePhoto(path, home)); if (to) m.settle(t.id, to); };
  return (
    <li className="photo-take" data-shape={t.shape} data-state="made" style={own ? ({ '--shape': own } as CSSProperties) : undefined}>
      <button type="button" className="photo-take-open" aria-label={`Open ${photoName(path)}`} title={t.words} onClick={() => void photos.openPhoto(path)}>
        {t.dataUrl ? <img src={t.dataUrl} alt={t.words} draggable={false} onLoad={(e) => setOwn(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} /> : <span>Open it to see it</span>}
      </button>
      <div className="photo-take-do glass-over" role="group" aria-label={photoName(path)}>
        <button type="button" onClick={() => void discard()} title="Move it to Recently Deleted">Discard</button>
        <button type="button" onClick={() => { photos.setFirstTab('fill'); void photos.openPhoto(path); }} title="Paint over a part and say what goes there">Change a part</button>
        <button type="button" disabled={!ready || !t.dataUrl} onClick={() => void m.more(t, m.count)} title={`Make ${pictures(m.count)} like this one`}>{`More like this${price(m.count)}`}</button>
        {home && (where === home ? <span className="photo-take-kept">In {home}</span> : <button type="button" data-kind="keep" onClick={() => void keep()}>{`Keep in ${home}`}</button>)}
      </div>
    </li>
  );
}

/** What makes the pictures, each with what one costs, and the pictures they keep to. */
function MadeWith({ photos, onFiles, onServices }: { photos: PhotosState; onFiles: (files: File[]) => void; onServices?: (() => void) | undefined }) {
  const m = photos.maker;
  const picker = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const services = [...new Set((m.models ?? []).map((c) => c.gatewayName))];
  return (
    <aside className="photo-panel" role="region" aria-label="Made with">
      {m.models?.length === 0 && (
        <div className="photo-make-none">
          <p>Nothing connected here makes pictures yet. OpenAI, OpenRouter and xAI do.</p>
          {onServices && <Button onClick={onServices}>Connect a service…</Button>}
        </div>
      )}
      {services.map((name) => (
        <div key={name} role="radiogroup" aria-label={name} className="photo-make-models">
          <h3>{name}</h3>
          {(m.models ?? []).filter((c) => c.gatewayName === name).map((c) => <ModelRow key={modelKey(c)} model={c} on={!!m.model && modelKey(m.model) === modelKey(c)} choose={() => void m.choose(c)} />)}
        </div>
      ))}
      <div className="photo-make-from" role="group" aria-label="Always the same person or thing">
        <h3>Always the same person or thing</h3>
        <ul>
          {m.from.map((r) => (
            <li key={r.id}><img src={r.dataUrl} alt={r.name} draggable={false} /><button type="button" aria-label={`Take away ${r.name}`} title="Take away" onClick={() => m.removeFrom(r.id)}>×</button></li>
          ))}
          <li>
            <Popover label="Add a picture" open={adding} onOpenChange={setAdding} trigger={<button type="button" className="photo-make-add" aria-label="Add a picture" title="Add a picture">+</button>}>
              <PopoverTitle>Add a picture</PopoverTitle>
              {adding && <FromLibrary photos={photos} onPick={(r) => { setAdding(false); m.addFrom([r]); }} />}
              <Button kind="quiet" onClick={() => { setAdding(false); picker.current?.click(); }}>Choose files…</Button>
            </Popover>
          </li>
        </ul>
        <p>Add a picture or a few, and each new one keeps to them. They are sent to the service with your words.</p>
        <input ref={picker} type="file" accept={PHOTO_ACCEPT} multiple hidden aria-hidden="true" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; onFiles(files); }} />
      </div>
    </aside>
  );
}

function ModelRow({ model: c, on, choose }: { model: ImageModelChoice; on: boolean; choose: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} className="photo-make-model" onClick={choose}>
      <span>{c.label}</span>{c.about !== undefined && <span className="photo-make-each">about {money(c.about)}</span>}
    </button>
  );
}

/** The newest photos of the album shown (or of every album), to work from. */
function FromLibrary({ photos, onPick }: { photos: PhotosState; onPick: (r: Omit<Reference, 'id'>) => void }) {
  const list = photos.photosIn(photos.album).slice(0, 12);
  const [shown, setShown] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const p of list) {
        const got = await photos.read(p.path, true)?.catch(() => null);
        if (!live) return;
        if (got && 'dataUrl' in got) { const small = await shrunk(got.dataUrl).catch(() => null); if (live && small) setShown((all) => ({ ...all, [p.path]: small })); }
      }
    })();
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list.length) return null;
  return (
    <ul className="photo-make-library" aria-label="From your photos">
      {list.map((p) => <li key={p.path}><button type="button" aria-label={p.name} title={p.name} disabled={!shown[p.path]} onClick={() => onPick({ dataUrl: shown[p.path]!, name: p.name })}>{shown[p.path] && <img src={shown[p.path]} alt="" draggable={false} />}</button></li>)}
    </ul>
  );
}
