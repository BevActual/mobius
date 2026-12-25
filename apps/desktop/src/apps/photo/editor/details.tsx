// What Photo knows of a photo: its details, the people in it and its keywords.
import { useRef, useEffect, useState } from 'react';
import { type Made, type Face, cleanName, MAX_NAME, namesIn, MAX_KEYWORDS, typedKeywords } from '../photo-edit';
import { settingsLine, takenWords } from '../photo-view';
import type { CameraInfo } from '@mobius/shared';
import { Popover, PopoverTitle, Button, TextField } from '../../../ui';
import { money } from '../../../common/media/photo-make';
import { Icon } from './parts';

export const TAG = 'M3.5 4.5v5l7 7 6-6-7-7h-5zM7 7.5h.01';
export const INFO = 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 9v4.5M10 6.5h.01';

/** What the open photo's camera wrote in it (Lightroom's Metadata panel, Photos' Info): when, with what, and how. */
export function PhotoInfoButton({ info, size, made }: { info: CameraInfo; size: string; /** What it was made from, for a picture Mobius made. */ made?: Made | undefined }) {
  const settings = settingsLine(info);
  const none = !info.taken && !info.camera && !info.lens && !settings;
  return (
    <Popover label="Info" align="center" side="top" className="photo-info-pop"
      trigger={<button type="button" className="photo-keywords-open" aria-label="Info" title={info.taken ? takenWords(info.taken) : 'Info'}><Icon d={INFO} /></button>}>
      <PopoverTitle>Info</PopoverTitle>
      <dl className="photo-info-list">
        {info.taken && <><dt>Taken</dt><dd>{takenWords(info.taken)}</dd></>}
        {info.camera && <><dt>Camera</dt><dd>{info.camera}</dd></>}
        {info.lens && <><dt>Lens</dt><dd>{info.lens}</dd></>}
        {settings && <><dt>Settings</dt><dd>{settings}</dd></>}
        {size && <><dt>Size</dt><dd>{size}</dd></>}
        {made && <><dt>Made from</dt><dd className="photo-info-words">{made.words}</dd><dt>Made with</dt><dd>{made.model}{made.cost === undefined ? '' : `, ${money(made.cost)}`}</dd></>}
      </dl>
      {none && !made && <p className="photo-keyword-none">The camera wrote nothing about this photo.</p>}
    </Popover>
  );
}

export const PERSON = 'M10 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 16.5c.6-3 3-4.5 6-4.5s5.4 1.5 6 4.5';

/** A face cut from the photo as it came, a little wider than its box, for People. */
export function FaceCrop({ img, face }: { img: HTMLImageElement | null; face: Face }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !img) return;
    const W = img.naturalWidth, H = img.naturalHeight;
    const side = Math.max(face.w * W, face.h * H) * 1.3;
    const cx = (face.x + face.w / 2) * W, cy = (face.y + face.h / 2) * H;
    c.width = c.height = 96;
    const ctx = c.getContext('2d');
    ctx?.drawImage(img, cx - side / 2, cy - side / 2, side, side, 0, 0, 96, 96);
  }, [img, face.x, face.y, face.w, face.h]);
  return <canvas ref={ref} className="photo-face-crop" aria-hidden="true" />;
}

/** One face's name: kept when it is left or Enter is pressed, with names from other photos offered as it is typed. */
export function FaceName({ face, n, list, onName }: { face: Face; n: number; list: string; onName: (name: string) => void }) {
  const [typed, setTyped] = useState(face.name);
  useEffect(() => setTyped(face.name), [face.name]);
  const keep = () => { if (cleanName(typed) !== face.name) onName(typed); };
  return <input className="photo-face-name" aria-label={`Face ${n} name`} placeholder="Who is this?" list={list} value={typed} maxLength={MAX_NAME} onChange={(e) => setTyped(e.target.value)} onBlur={keep} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); keep(); } }} />;
}

/**
 * The open photo's people (as Photos' People and Lightroom's People view): the faces found in it on this computer,
 * each cut from the photo with a box for who it is. Opening it the first time looks for faces; Find again looks once
 * more and keeps the names of faces it finds in the same place.
 */
export function People({ img, faces, known, onFind, onChange }: { img: HTMLImageElement | null; faces: readonly Face[] | undefined; /** Names on other photos, to suggest. */ known: readonly string[]; onFind: () => Promise<void>; onChange: (next: Face[]) => void }) {
  const [busy, setBusy] = useState(false);
  const find = () => { if (busy) return; setBusy(true); void onFind().finally(() => setBusy(false)); };
  const names = namesIn(faces ?? []);
  const list = 'photo-people-known';
  return (
    <Popover label="People" align="center" side="top" className="photo-people" onOpenChange={(o) => { if (o && faces === undefined) find(); }}
      trigger={
        <button type="button" className="photo-keywords-open" aria-label={names.length ? `People: ${names.join(', ')}` : 'People'} title={names.length ? names.join(', ') : 'Who is in this photo'}>
          <Icon d={PERSON} />{names.length > 0 && <span>{names.length === 1 ? names[0] : `${names.length} people`}</span>}
        </button>
      }>
      <PopoverTitle>People</PopoverTitle>
      {busy ? <p className="photo-keyword-none" role="status">Looking for faces…</p>
        : faces === undefined ? null
        : faces.length === 0 ? <p className="photo-keyword-none" role="status">No faces found in this photo.</p>
        : (
          <ul className="photo-faces" aria-label="Faces in this photo">
            {faces.map((f, i) => (
              <li key={`${f.x},${f.y}`} className="photo-face">
                <FaceCrop img={img} face={f} />
                <FaceName face={f} n={i + 1} list={list} onName={(name) => onChange(faces.map((x, j) => (j === i ? { ...x, name: cleanName(name) } : x)))} />
                <button type="button" className="photo-face-remove" aria-label={`Face ${i + 1} is not a face`} title="Not a face" onClick={() => onChange(faces.filter((_, j) => j !== i))}><Icon d="M6.5 6.5l7 7M13.5 6.5l-7 7" /></button>
              </li>
            ))}
          </ul>
        )}
      <datalist id={list}>{known.map((k) => <option key={k} value={k} />)}</datalist>
      <div className="photo-row">
        <span className="photo-people-note">Found on this computer. Nothing is sent anywhere.</span>
        <span className="spacer" />
        <Button kind="quiet" disabled={busy || !img} onClick={find}>Find again</Button>
      </div>
    </Popover>
  );
}

/**
 * The open photo's keywords (Lightroom's Keywording panel), from the foot of the content: each one with its x, a box that
 * takes words split at commas, and the library's other keywords to add with a click.
 */
export function Keywords({ keywords, known, onChange }: { keywords: readonly string[]; /** Keywords on other photos, to suggest. */ known: readonly string[]; onChange: (next: string[]) => void }) {
  const [typed, setTyped] = useState('');
  const have = new Set(keywords.map((k) => k.toLowerCase()));
  const suggested = known.filter((k) => !have.has(k.toLowerCase())).slice(0, 12);
  const full = keywords.length >= MAX_KEYWORDS;
  const add = (words: string[]) => onChange([...keywords, ...words]);
  return (
    <Popover label="Keywords" align="center" side="top" className="photo-keywords"
      trigger={(
        <button type="button" className="photo-keywords-open" aria-label={keywords.length ? `Keywords: ${keywords.join(', ')}` : 'Keywords'} title={keywords.length ? keywords.join(', ') : 'Add keywords'}>
          <Icon d={TAG} />{keywords.length > 0 && <span>{keywords.length === 1 ? keywords[0] : `${keywords.length} keywords`}</span>}
        </button>
      )}>
      <PopoverTitle>Keywords</PopoverTitle>
      {keywords.length > 0 ? (
        <ul className="photo-keyword-list" aria-label="This photo's keywords">
          {keywords.map((k) => (
            <li key={k} className="photo-keyword">
              <span>{k}</span>
              <button type="button" aria-label={`Remove ${k}`} title={`Remove ${k}`} onClick={() => onChange(keywords.filter((x) => x !== k))}><Icon d="M6.5 6.5l7 7M13.5 6.5l-7 7" /></button>
            </li>
          ))}
        </ul>
      ) : <p className="photo-keyword-none">None yet. Keywords say what is in the photo, to find it again.</p>}
      <form className="photo-keyword-add" onSubmit={(e) => { e.preventDefault(); const words = typedKeywords(typed); if (words.length) { add(words); setTyped(''); } }}>
        <TextField label="Add keywords" placeholder={full ? `${MAX_KEYWORDS} at most` : 'beach, family'} value={typed} maxLength={200} disabled={full} onChange={setTyped} />
        <Button type="submit" kind="quiet" disabled={full || typedKeywords(typed).length === 0}>Add</Button>
      </form>
      {suggested.length > 0 && !full && (
        <>
          <PopoverTitle>From your other photos</PopoverTitle>
          <ul className="photo-keyword-list" aria-label="Keywords to add">
            {suggested.map((k) => <li key={k}><button type="button" className="photo-keyword-suggest" onClick={() => add([k])}>{k}</button></li>)}
          </ul>
        </>
      )}
    </Popover>
  );
}
