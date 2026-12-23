import { createPortal } from 'react-dom';
import { RowMark } from './RowMark';
import { ContextMenu } from './ContextMenu';
import { FromMobius } from './FromMobius';
import { EmptyState } from './EmptyState';
import { usePhotoLift } from './PhotoLift';
import { SideNew } from './SideNew';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { KEPT_EVENT, keepTurn, keptTurns, turnId } from './ReviewStrip';
import { readBefore } from './readBefore';
import { LABELS, type Label, LENS_SLIDERS, correctLens, isPlainLens, lensToPhoto, photoToLens, plainLens, type Lens, MAX_SNAPSHOTS, changeSnapshot, sameLook, takeSnapshot, withSnapshot, AMOUNT_GROUPS, AMOUNT_NAMES, ONE_WAY, FILTERS, FILTER_ID, MAX_SPOTS, applyEdits, averageAround, clipping, neutralBalance, autoAmounts, blankAdjustment, coverScale, describePixels, editsPathFor, filterOf, lookOf, withLook, fromSource, heal, channelHistogram, isPlain, parseEdits, pickSource, plainGeometry, toSource, turnedSize, unedited, withFilter, MAX_KEYWORDS, MAX_NAME, cleanName, mergeFaces, namesIn, type Face, typedKeywords, withMarks, COPY_PARTS, copyEdits, copiedWords, type CopiedEdits, type CopyPart, type Adjustment, type AreaKind, type Stroke, BLENDS, BLEND_NAMES, MAX_IMAGES, newPlaced, placeableFile, placedSize, type Blend, type Placed, BANDS, BAND_NAMES, withBand, type Band, CHANNELS, CHANNEL_NAMES, MAX_CURVE_POINTS, curveAt, straightCurve, withCurve, ZONES, ZONE_NAMES, type Zone, type ZoneTint, type Channel, type CurvePoints, MAX_POINTS, MAX_STROKES, brushMask, gridMask, isFound, toGrid, skyMask, base64ToBytes, type MaskGrid, FILL_MAX, fillFileName, fillLayer, fillMasks, keepMasked, type Geometry, type PhotoEdits, type Spot } from './photo-edit';
import { SMART_FIELDS, MAX_RULES, inSmartAlbum, smartDefault, type SmartAlbum, type SmartField, type SmartRule, photoName, photoFile, PHOTO_ACCEPT, EXPORT_FORMATS, exportMax, exportWords, readExportSettings, type ExportSettings, watermarkAt, SHOWING, SORTS, monthOf, settingsLine, takenDay, takenWords, hasKeyword, keywordsIn, markKey, surveyPick, shows, type Showing, ASPECTS, GRID_SIZES, HANDLES, aspectRatio, dragCrop, fitAspect, flippedCrop, groupChanged, resetGroup, stepTo, turnedCrop, zoomStep, type AspectId, type Handle } from './photo-view';
import { ALL_PHOTOS, RECENTLY_DELETED, SMART_PREFIX, albumTitle, spansLibrary, type PhotosState } from './usePhotos';
import type { CameraInfo } from '@mobius/shared';
import { ReviewActions, WhyThis } from './ReviewBar';
import { useTurnFileChanged } from './liveMarks';
import { onCommand } from './commands';
import { AppMenu, AppSidebar, BeforeAfter, Button, Checkbox, Dialog, HoldButton, Menu, PanelLayout, Popover, PopoverTitle, TextField, PanelTab, PointMenu, Select, SidebarSearch, SidebarSection, Slider as UiSlider, ToolbarControls, ToolbarItem, useHold, useOneBar, useShowPanelTab, useToolbarTabs, OverMenu, type MenuEntry, type PanelSpec } from './ui';

import { ExportDialog, ExportFields } from './PhotoExport';
import { PhotoEditBar, PhotoLibraryBar, PhotoOver } from './PhotoBar';
import { PrintSheet, type DrawPhoto } from './PhotoPrint';
import { HdrSheet } from './PhotoHdr';
import { PanoSheet } from './PhotoPano';
import { DupesSheet } from './PhotoDupes';
import { discardFiles } from './discard-file';
import './photo.css';

/** Holding the backslash key also shows the original, as in Lightroom; M is Photos' key. */
const HOLD_ALSO = ['\\'] as const;
const PREVIEW_MAX = 1600;
const EXPORT_MAX = 6000;
/** Paint's largest side. */
const PAINT_MAX = 8192;
const THUMB_MAX = 480;
const ZOOM_KEY = 'mobius.photos.zoom';
const SHOW_KEY = 'mobius.photos.showing';
const FLAG = 'M5.5 17V3.5h8l-1.5 3 1.5 3h-8';
/** A photo's stars and flag in words, for its tile's name. */
const markLabel = (p: { rating?: number; flag?: 'pick' | 'reject'; label?: Label }) => [p.flag === 'pick' ? 'Pick' : p.flag === 'reject' ? 'Rejected' : '', p.rating ? `${p.rating} ${p.rating === 1 ? 'star' : 'stars'}` : '', p.label ? `${LABELS.find((l) => l.id === p.label)?.name} label` : ''].filter(Boolean).join(', ');

/** The open photo's stars and flag, at the foot of the content: click a star (again to take it off), or the flag. */
function Marks({ rating, flag, label, onMark }: { rating: number; flag: 'pick' | 'reject' | undefined; label: Label | undefined; onMark: (m: { rating?: number; flag?: 'pick' | 'reject' | null; label?: Label | null }) => void }) {
  return (
    <span className="photo-marks" role="group" aria-label="Stars and flag">
      <button type="button" className="photo-mark-flag" aria-pressed={flag === 'pick'} aria-label="Pick" title="Pick (P); U takes the flag off" onClick={() => onMark({ flag: flag === 'pick' ? null : 'pick' })}><Icon d={FLAG} /></button>
      <button type="button" className="photo-mark-flag" data-reject aria-pressed={flag === 'reject'} aria-label="Reject" title="Reject (X)" onClick={() => onMark({ flag: flag === 'reject' ? null : 'reject' })}><Icon d="M6 6l8 8M14 6l-8 8" /></button>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" className="photo-star" aria-pressed={rating >= n} aria-label={`${n} ${n === 1 ? 'star' : 'stars'}`} title={`${n} ${n === 1 ? 'star' : 'stars'} (${n}); 0 takes them off`} onClick={() => onMark({ rating: rating === n ? 0 : n })}>★</button>
      ))}
      {/* Colour labels, as Lightroom's: 6 to 9, the same key again (or a click) takes it off. */}
      {LABELS.map((l, i) => (
        <button key={l.id} type="button" className="photo-label" data-first={i === 0 || undefined} data-label={l.id} aria-pressed={label === l.id} aria-label={`${l.name} label`} title={`${l.name} label${l.key ? ` (${l.key})` : ''}`} onClick={() => onMark({ label: label === l.id ? null : l.id })}><span /></button>
      ))}
    </span>
  );
}
const TAG = 'M3.5 4.5v5l7 7 6-6-7-7h-5zM7 7.5h.01';
/** Base64 of bytes, in chunks so a big picture doesn't overflow the call stack. */
function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
const INFO = 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 9v4.5M10 6.5h.01';

/** What the open photo's camera wrote in it (Lightroom's Metadata panel, Photos' Info): when, with what, and how. */
function PhotoInfoButton({ info, size }: { info: CameraInfo; size: string }) {
  const settings = settingsLine(info);
  const none = !info.taken && !info.camera && !info.lens && !settings;
  return (
    <Popover label="Info" align="center" side="top" className="photo-info-pop"
      trigger={<button type="button" className="photo-keywords-open" aria-label="Info" title={info.taken ? takenWords(info.taken) : 'Info'}><Icon d={INFO} /><span>{info.taken ? takenDay(info.taken) : 'Info'}</span></button>}>
      <PopoverTitle>Info</PopoverTitle>
      <dl className="photo-info-list">
        {info.taken && <><dt>Taken</dt><dd>{takenWords(info.taken)}</dd></>}
        {info.camera && <><dt>Camera</dt><dd>{info.camera}</dd></>}
        {info.lens && <><dt>Lens</dt><dd>{info.lens}</dd></>}
        {settings && <><dt>Settings</dt><dd>{settings}</dd></>}
        {size && <><dt>Size</dt><dd>{size}</dd></>}
      </dl>
      {none && <p className="photo-keyword-none">The camera wrote nothing about this photo.</p>}
    </Popover>
  );
}

const PERSON = 'M10 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 16.5c.6-3 3-4.5 6-4.5s5.4 1.5 6 4.5';

/** A face cut from the photo as it came, a little wider than its box, for People. */
function FaceCrop({ img, face }: { img: HTMLImageElement | null; face: Face }) {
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
function FaceName({ face, n, list, onName }: { face: Face; n: number; list: string; onName: (name: string) => void }) {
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
function People({ img, faces, known, onFind, onChange }: { img: HTMLImageElement | null; faces: readonly Face[] | undefined; /** Names on other photos, to suggest. */ known: readonly string[]; onFind: () => Promise<void>; onChange: (next: Face[]) => void }) {
  const [busy, setBusy] = useState(false);
  const find = () => { if (busy) return; setBusy(true); void onFind().finally(() => setBusy(false)); };
  const names = namesIn(faces ?? []);
  const list = 'photo-people-known';
  return (
    <Popover label="People" align="center" side="top" className="photo-people" onOpenChange={(o) => { if (o && faces === undefined) find(); }}
      trigger={
        <button type="button" className="photo-keywords-open" aria-label={names.length ? `People: ${names.join(', ')}` : 'People'} title={names.length ? names.join(', ') : 'Who is in this photo'}>
          <Icon d={PERSON} /><span>{names.length === 0 ? 'People' : names.length === 1 ? names[0] : `${names.length} people`}</span>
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
function Keywords({ keywords, known, onChange }: { keywords: readonly string[]; /** Keywords on other photos, to suggest. */ known: readonly string[]; onChange: (next: string[]) => void }) {
  const [typed, setTyped] = useState('');
  const have = new Set(keywords.map((k) => k.toLowerCase()));
  const suggested = known.filter((k) => !have.has(k.toLowerCase())).slice(0, 12);
  const full = keywords.length >= MAX_KEYWORDS;
  const add = (words: string[]) => onChange([...keywords, ...words]);
  return (
    <Popover label="Keywords" align="center" side="top" className="photo-keywords"
      trigger={(
        <button type="button" className="photo-keywords-open" aria-label={keywords.length ? `Keywords: ${keywords.join(', ')}` : 'Keywords'} title={keywords.length ? keywords.join(', ') : 'Add keywords'}>
          <Icon d={TAG} /><span>{keywords.length === 0 ? 'Keywords' : keywords.length === 1 ? keywords[0] : `${keywords.length} keywords`}</span>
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
/** The parts of a photo's edits Copy takes (Adjustments alone at first), kept on this computer. */
const COPY_KEY = 'mobius.photos.copyParts';
function copyParts(): CopyPart[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(COPY_KEY) ?? 'null');
    if (Array.isArray(v)) return COPY_PARTS.map((c) => c.part).filter((p) => v.includes(p));
  } catch { /* the first time */ }
  return ['adjustments'];
}
const keepCopyParts = (parts: CopyPart[]) => { try { window.localStorage.setItem(COPY_KEY, JSON.stringify(parts)); } catch { /* not kept */ } };
const PASTE_HINT = (c: CopiedEdits | null) => (c ? `Paste ${copiedWords(c)} (Ctrl+Shift+V)` : 'Copy a photo’s edits first (Ctrl+Shift+C)');

/** The parts Copy edits takes, remembered for Ctrl+Shift+C. */
function useCopyParts(): [CopyPart[], (part: CopyPart, on: boolean) => void] {
  const [parts, setParts] = useState<CopyPart[]>(copyParts);
  const set = (part: CopyPart, on: boolean) => setParts((cur) => { const next = COPY_PARTS.map((c) => c.part).filter((p) => (p === part ? on : cur.includes(p))); keepCopyParts(next); return next; });
  return [parts, set];
}
const COPY_NOTE = 'Pictures placed over the photo, its stars, flag and keywords stay with it.';
/** Choose what to copy, from the photo's name in the one-row bar. */
function CopyEditsDialog({ onCopy, onClose }: { onCopy: (parts: CopyPart[]) => void; onClose: () => void }) {
  const [parts, set] = useCopyParts();
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Copy edits" description={COPY_NOTE}
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={parts.length === 0} onClick={() => { onCopy(parts); onClose(); }}>Copy</Button></>}>
      <div className="photo-copy-parts" role="group" aria-label="What to copy">
        {COPY_PARTS.map((c) => <Checkbox key={c.part} label={c.name} checked={parts.includes(c.part)} onChange={(on) => set(c.part, on)} />)}
      </div>
    </Dialog>
  );
}
/** Copy edits, from the photo's toolbar: which parts to take, then Copy (Ctrl+Shift+C takes the same parts). */
function CopyEdits({ onCopy }: { onCopy: (parts: CopyPart[]) => void }) {
  const [open, setOpen] = useState(false);
  const [parts, set] = useCopyParts();
  return (
    <Popover label="Copy edits" open={open} onOpenChange={setOpen} align="end" className="photo-copy"
      trigger={<button type="button" className="strip-btn photo-tb" aria-label="Copy edits" title="Copy edits to paste on other photos (Ctrl+Shift+C)"><Icon d="M7 7V4.5h8.5V13H13M4.5 7H13v8.5H4.5z" /></button>}>
      <PopoverTitle>Copy edits</PopoverTitle>
      <div className="photo-copy-parts" role="group" aria-label="What to copy">
        {COPY_PARTS.map((c) => <Checkbox key={c.part} label={c.name} checked={parts.includes(c.part)} onChange={(on) => set(c.part, on)} />)}
      </div>
      <p className="photo-copy-note">{COPY_NOTE}</p>
      <Button kind="primary" disabled={parts.length === 0} onClick={() => { onCopy(parts); setOpen(false); }}>Copy</Button>
    </Popover>
  );
}
/** How photos are exported, kept on this computer. */
const EXPORT_KEY = 'mobius.photos.export';
function useExportSettings(): [ExportSettings, (s: ExportSettings) => void] {
  const [s, setS] = useState<ExportSettings>(() => { try { return readExportSettings(JSON.parse(window.localStorage.getItem(EXPORT_KEY) ?? '{}')); } catch { return readExportSettings({}); } });
  return [s, (next) => { setS(next); try { window.localStorage.setItem(EXPORT_KEY, JSON.stringify(next)); } catch { /* not kept */ } }];
}
/** Stamps the export's text watermark on a drawn photo (Lightroom Classic's Watermarking): white, with a soft shadow so
 * it reads on light and dark alike. */
function stamp(c: HTMLCanvasElement, s: ExportSettings): void {
  const text = s.watermark.trim();
  const g = c.getContext('2d');
  if (!text || !g) return;
  const at = watermarkAt(c.width, c.height, s);
  g.save();
  g.globalAlpha = s.markOpacity / 100;
  g.font = `600 ${at.font}px Inter, system-ui, sans-serif`;
  g.textAlign = at.align;
  g.textBaseline = at.baseline;
  g.shadowColor = 'rgba(0, 0, 0, 0.45)';
  g.shadowBlur = Math.max(2, at.font / 8);
  g.fillStyle = '#ffffff';
  g.fillText(text, at.x, at.y, c.width - at.font * 1.6);
  g.restore();
}
/** A drawn photo as the export settings say, watermarked if it has one: its file's data (base64) and extension. */
function encode(c: HTMLCanvasElement, s: ExportSettings): { data: string; ext: ExportSettings['format'] } {
  stamp(c, s);
  const type = EXPORT_FORMATS.find((f) => f.value === s.format)!.type;
  return { data: c.toDataURL(type, s.quality / 100).replace(/^data:[^,]*,/, ''), ext: s.format };
}

/** Export settings, from beside the Export button: format, size and quality (Lightroom Classic's Export dialog). */
function ExportOptions({ settings, onChange, onExport, count }: { settings: ExportSettings; onChange: (s: ExportSettings) => void; onExport?: () => void; /** Photos an Export here saves. */ count?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover label="Export settings" open={open} onOpenChange={setOpen} align="end" className="photo-export-options"
      trigger={<button type="button" className="strip-btn photo-tb photo-export-more" aria-label="Export settings" title={`Export settings: ${exportWords(settings)}`}><Icon d="M6 8.5l4 4 4-4" /></button>}>
      <PopoverTitle>Export settings</PopoverTitle>
      <ExportFields settings={settings} onChange={onChange} />
      {onExport && <Button kind="primary" onClick={() => { setOpen(false); onExport(); }}>{count && count > 1 ? `Export ${count} photos` : 'Export'}</Button>}
    </Popover>
  );
}
const GROUPS_KEY = 'mobius.photos.closed';

const Icon = ({ d, fill }: { d: string; fill?: boolean }) => (
  <svg viewBox="0 0 20 20" aria-hidden="true" data-fill={fill || undefined}><path d={d} /></svg>
);
const PLUS = 'M10 4v12M4 10h12';
const CLOSE = 'M6 6l8 8M14 6l-8 8';
const TRASH = 'M4.5 6h11M8 6V4.5h4V6M6 6l.8 10h6.4L14 6M8.5 9v4.5M11.5 9v4.5';
/** What a photo dragged from the grid carries: its path, so an album in the sidebar can take it. */
const DRAG_TYPE = 'application/x-mobius-photo';

/** Making or changing a smart album: its name, whether all rules or any must match, and the rules, with a live count. */
function SmartAlbumDialog({ photos, album, onClose }: { photos: PhotosState; album: SmartAlbum | null; onClose: () => void }) {
  const [name, setName] = useState(album?.name ?? '');
  const [match, setMatch] = useState<'all' | 'any'>(album?.match ?? 'all');
  const [rules, setRules] = useState<SmartRule[]>(album?.rules ?? [{ field: 'rating', value: '4' }]);
  const draft: SmartAlbum = { name: name.replace(/\s+/g, ' ').trim(), match, rules };
  const now = Date.now();
  const count = photos.albums.reduce((n, a) => n + a.photos.filter((p) => inSmartAlbum(p, draft, now)).length, 0);
  const taken = draft.name && photos.smart.some((s) => s.name.toLowerCase() === draft.name.toLowerCase() && s.name !== album?.name);
  const setRule = (i: number, r: SmartRule) => setRules((cur) => cur.map((x, j) => (j === i ? r : x)));
  const save = async () => {
    if (!draft.name || taken) return;
    const list = album ? photos.smart.map((s) => (s.name === album.name ? draft : s)) : [...photos.smart, draft];
    if (await photos.saveSmart(list)) { onClose(); photos.showAlbum(SMART_PREFIX + draft.name); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={album ? 'Edit smart album' : 'New smart album'} wide className="photo-smart"
      description="Photos from every album that match these rules. It keeps itself up to date."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!draft.name || !!taken} onClick={() => void save()}>{album ? 'Save' : 'Create'}</Button></>}>
      <TextField label="Name" placeholder="Best of the year" value={name} maxLength={80} autoFocus error={taken ? 'There is a smart album with that name.' : undefined} onChange={setName}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save(); } }} />
      <Select label="Match" value={match} choices={[{ value: 'all', label: 'All of these rules' }, { value: 'any', label: 'Any of these rules' }]} onChange={setMatch} />
      <ul className="photo-smart-rules" aria-label="Rules">
        {rules.map((r, i) => {
          const field = SMART_FIELDS.find((f) => f.field === r.field)!;
          return (
            <li key={i} className="photo-smart-rule">
              <Select label={`Rule ${i + 1}`} hideLabel value={r.field} choices={SMART_FIELDS.map((f) => ({ value: f.field, label: f.name }))} onChange={(v: SmartField) => setRule(i, { field: v, value: smartDefault(v) })} />
              {field.values
                ? <Select label={`Rule ${i + 1} value`} hideLabel value={field.values.some((v) => v.value === r.value) ? r.value : field.values[0]!.value} choices={field.values.map((v) => ({ value: v.value, label: v.label }))} onChange={(v: string) => setRule(i, { ...r, value: v })} />
                : <TextField label={`Rule ${i + 1} value`} hideLabel placeholder={field.placeholder} value={r.value} maxLength={80} onChange={(v) => setRule(i, { ...r, value: v })} />}
              <button type="button" className="strip-btn" aria-label={`Remove rule ${i + 1}`} title="Remove rule" onClick={() => setRules((cur) => cur.filter((_, j) => j !== i))}><Icon d={CLOSE} /></button>
            </li>
          );
        })}
      </ul>
      <div className="photo-smart-foot">
        <Button disabled={rules.length >= MAX_RULES} onClick={() => setRules((cur) => [...cur, { field: 'keyword', value: '' }])}>Add rule</Button>
        <span className="photo-smart-count" aria-live="polite">{count === 1 ? '1 photo matches' : `${count} photos match`}</span>
      </div>
    </Dialog>
  );
}

/** How long each picture of a slideshow stays, in seconds. */
const SLIDE_TIMES = [3, 5, 10] as const;
const SLIDE_KEY = 'mobius.photos.slides';
/** The largest a slideshow draws a picture: the screen's longer side in device pixels, up to 3200. */
const slideMax = () => Math.min(3200, Math.round(Math.max(window.screen.width, window.screen.height) * (window.devicePixelRatio || 1)));
/** Whether to start a slideshow: Ctrl+Enter, as Lightroom's impromptu slideshow, when nothing is being typed. */
const slideKey = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key === 'Enter' && !typing(e.target);
/** Whether to open Print: Ctrl+P, when nothing is being typed. */
const printKey = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p' && !typing(e.target);
/** Draws photos for Print: with their edits, from the small copy for the preview. */
const drawerFor = (read: PhotosState['read']): DrawPhoto => async (path, max, small) => {
  const file = await read(path, small)?.catch(() => null);
  if (!file || !('dataUrl' in file)) return null;
  const img = await loadImage(file.dataUrl).catch(() => null);
  if (!img) return null;
  const edits = parseEdits(file.edits);
  const placed = edits.images ? await placedFor(edits, path.split('/')[0] ?? '', read) : undefined;
  const c = render(img, max, edits, false, placed);
  return { url: c.toDataURL('image/jpeg', 0.92), w: c.width, h: c.height };
};

/**
 * A slideshow of photos with their edits (Lightroom's impromptu slideshow, Photos' Play): each picture fills the screen
 * on black, the next fades in after a few seconds. Space pauses, the arrows step, Escape ends it. The controls show when
 * the mouse moves and hide again by themselves.
 */
function Slideshow({ photos, list, start, onClose }: { photos: PhotosState; list: readonly { path: string; name: string }[]; start: number; onClose: () => void }) {
  const [at, setAt] = useState(Math.max(0, Math.min(list.length - 1, start)));
  const [playing, setPlaying] = useState(true);
  const [seconds, setSecondsState] = useState<number>(() => { try { const v = Number(window.localStorage.getItem(SLIDE_KEY)); return SLIDE_TIMES.includes(v as never) ? v : 5; } catch { return 5; } });
  const setSeconds = (v: number) => { setSecondsState(v); try { window.localStorage.setItem(SLIDE_KEY, String(v)); } catch { /* Not kept. */ } };
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map());
  const [shown, setShown] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  // The latest way out, so the screen and keys are set up once, not again on every draw of the page behind.
  const close = useRef(onClose);
  close.current = onClose;
  const here = list[at];
  // The picture shown and the next one, drawn with their edits; drawn once each while the slideshow is open.
  const drawn = useRef(new Map<string, Promise<string | null>>());
  const draw = useCallback((path: string) => {
    let got = drawn.current.get(path);
    if (!got) {
      got = (async () => {
        const file = await photos.read(path)?.catch(() => null);
        if (!file || !('dataUrl' in file)) return null;
        const img = await loadImage(file.dataUrl).catch(() => null);
        if (!img) return null;
        const edits = parseEdits(file.edits);
        const placed = edits.images ? await placedFor(edits, path.split('/')[0] ?? '', photos.read) : undefined;
        return render(img, slideMax(), edits, false, placed).toDataURL('image/jpeg', 0.92);
      })();
      drawn.current.set(path, got);
    }
    return got;
  }, [photos]);
  useEffect(() => {
    let live = true;
    for (const p of [list[at], list[(at + 1) % list.length]]) {
      if (p) void draw(p.path).then((url) => { if (live && url) setPictures((m) => (m.get(p.path) === url ? m : new Map(m).set(p.path, url))); });
    }
    return () => { live = false; };
  }, [at, list, draw]);
  // Playing: the next picture after the time chosen, once this one is drawn; the last goes back to the first.
  const ready = !!here && pictures.has(here.path);
  useEffect(() => {
    if (!playing || !ready || list.length < 2) return undefined;
    const t = window.setTimeout(() => setAt((i) => (i + 1) % list.length), seconds * 1000);
    return () => window.clearTimeout(t);
  }, [playing, ready, at, seconds, list.length]);
  // The controls show on a mouse move or key, and hide after two seconds still.
  const wake = useCallback(() => setShown(true), []);
  useEffect(() => {
    if (!shown) return undefined;
    const t = window.setTimeout(() => setShown(false), 2000);
    return () => window.clearTimeout(t);
  }, [shown, at, playing]);
  const step = useCallback((by: number) => setAt((i) => (i + by + list.length) % list.length), [list.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      if (k === 'Escape') close.current();
      else if (k === ' ') setPlaying((p) => !p);
      else if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown') step(1);
      else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') step(-1);
      else if (k === 'Home') setAt(0);
      else if (k === 'End') setAt(list.length - 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
      setShown(true);
    };
    // First, before the app's own keys, so Escape ends the slideshow and does not also leave the photo.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [step, list.length]);
  // It fills the screen where the window can, and ends when the screen is left.
  useEffect(() => {
    const el = root.current;
    el?.focus();
    let full = false;
    void el?.requestFullscreen?.().then(() => { full = true; }).catch(() => {});
    const left = () => { if (full && !document.fullscreenElement) close.current(); };
    document.addEventListener('fullscreenchange', left);
    return () => { document.removeEventListener('fullscreenchange', left); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); };
  }, []);
  return createPortal(
    <div ref={root} className="photo-slides" role="dialog" aria-modal="true" aria-label="Slideshow" tabIndex={-1} data-controls={shown || !playing || undefined} onMouseMove={wake}>
      {list.map((p) => {
        const url = pictures.get(p.path);
        return url ? <img key={p.path} className="photo-slide" src={url} alt={p.name} data-shown={p.path === here?.path || undefined} aria-hidden={p.path !== here?.path || undefined} /> : null;
      })}
      {!ready && <span className="photo-slides-wait">Getting the picture ready…</span>}
      <div className="photo-slides-bar" role="toolbar" aria-label="Slideshow controls">
        <span className="photo-slides-name">{here?.name}</span>
        <button type="button" className="photo-slides-btn" aria-label="Previous photo" title="Previous photo (←)" onClick={() => step(-1)}><Icon d="M12.5 4.5L7 10l5.5 5.5" /></button>
        <button type="button" className="photo-slides-btn" aria-label={playing ? 'Pause' : 'Play'} title={`${playing ? 'Pause' : 'Play'} (Space)`} onClick={() => setPlaying((v) => !v)}>
          <Icon d={playing ? 'M7 5v10M13 5v10' : 'M7 4.5v11l8.5-5.5z'} fill={!playing} />
        </button>
        <button type="button" className="photo-slides-btn" aria-label="Next photo" title="Next photo (→)" onClick={() => step(1)}><Icon d="M7.5 4.5L13 10l-5.5 5.5" /></button>
        <span className="photo-slides-count">{list.length ? `${at + 1} of ${list.length}` : ''}</span>
        <div className="photo-slides-times" role="radiogroup" aria-label="Seconds each">
          {SLIDE_TIMES.map((t) => <button key={t} type="button" role="radio" aria-checked={seconds === t} className="photo-slides-time" onClick={() => setSeconds(t)}>{t}s</button>)}
        </div>
        <button type="button" className="photo-slides-btn" aria-label="End slideshow" title="End slideshow (Esc)" onClick={() => close.current()}><Icon d={CLOSE} /></button>
      </div>
    </div>,
    document.body,
  );
}

/** One photo in Survey: its name and marks, as the grid knows them now. */
type SurveyPhoto = { path: string; name: string; rating?: number; flag?: 'pick' | 'reject'; label?: Label };
/**
 * Survey, as Lightroom's (N): two to four photos side by side, each as large as the screen allows, with their edits, to
 * pick the best. The arrows move between them; stars, flags and labels mark the one chosen, as in the grid; Enter opens
 * it; Leave out takes one away (two at least stay); Escape goes back to the grid.
 */
function Survey({ photos, items, onLeaveOut, onOpen, onClose }: { photos: PhotosState; items: readonly SurveyPhoto[]; onLeaveOut: (path: string) => void; onOpen: (path: string) => void; onClose: () => void }) {
  const [active, setActive] = useState(0);
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map());
  const root = useRef<HTMLDivElement>(null);
  const at = Math.min(active, items.length - 1);
  const here = items[at];
  const latest = useRef({ items, here, onOpen, onClose });
  latest.current = { items, here, onOpen, onClose };
  const paths = items.map((p) => p.path).join('\n');
  useEffect(() => {
    let live = true;
    // Each picture once, with its edits, about as wide as its part of the screen.
    const max = Math.min(2400, Math.round(Math.max(window.innerWidth / Math.min(2, items.length), window.innerHeight) * (window.devicePixelRatio || 1)));
    for (const p of items) {
      if (pictures.has(p.path)) continue;
      void (async () => {
        const file = await photos.read(p.path)?.catch(() => null);
        if (!file || !('dataUrl' in file)) return;
        const img = await loadImage(file.dataUrl).catch(() => null);
        if (!img) return;
        const edits = parseEdits(file.edits);
        const placed = edits.images ? await placedFor(edits, p.path.split('/')[0] ?? '', photos.read) : undefined;
        const url = render(img, max, edits, false, placed).toDataURL('image/jpeg', 0.9);
        if (live) setPictures((m) => new Map(m).set(p.path, url));
      })();
    }
    return () => { live = false; };
  }, [paths]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    root.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const { items: now, here: p } = latest.current;
      const k = e.key;
      if (k === 'Escape') latest.current.onClose();
      else if (k === 'ArrowRight' || k === 'ArrowDown') setActive((i) => Math.min(now.length - 1, i + 1));
      else if (k === 'ArrowLeft' || k === 'ArrowUp') setActive((i) => Math.max(0, i - 1));
      else if (k === 'Enter' && p && !(e.target instanceof HTMLButtonElement)) latest.current.onOpen(p.path);
      else {
        const marks = p && !e.ctrlKey && !e.metaKey && !e.altKey ? markKey(k) : null;
        if (!p || !marks) return;
        void photos.mark(p.path, marks.label && marks.label === p.label ? { label: null } : marks);
      }
      e.preventDefault();
      e.stopPropagation();
    };
    // First, before the grid's keys, so the marks go to the photo chosen here.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [photos]);
  return createPortal(
    <div ref={root} className="photo-survey" role="dialog" aria-modal="true" aria-label="Survey" tabIndex={-1} data-count={items.length}>
      <div className="photo-survey-head">
        <span className="photo-survey-title">Survey <span>{items.length} photos · arrows choose, 1 to 5 and P, X, U mark, Enter opens</span></span>
        <button type="button" className="photo-slides-btn" aria-label="End survey" title="Back to the grid (Esc)" onClick={() => latest.current.onClose()}><Icon d={CLOSE} /></button>
      </div>
      <ul className="photo-survey-grid" role="list">
        {items.map((p, i) => {
          const url = pictures.get(p.path);
          return (
            <li key={p.path} className="photo-survey-cell" aria-label={p.name} aria-current={i === at ? 'true' : undefined} data-rejected={p.flag === 'reject' || undefined} onPointerDown={() => setActive(i)} onDoubleClick={() => latest.current.onOpen(p.path)}>
              <div className="photo-survey-pic">{url ? <img src={url} alt={p.name} draggable={false} /> : <span className="photo-slides-wait">Getting the picture ready…</span>}</div>
              <div className="photo-survey-foot">
                <span className="photo-survey-name" title={p.name}>{p.name}</span>
                <Marks rating={p.rating ?? 0} flag={p.flag} label={p.label} onMark={(m) => void photos.mark(p.path, m)} />
                <button type="button" className="photo-slides-btn" aria-label={`Leave out ${p.name}`} title={items.length > 2 ? 'Leave out of the survey' : 'Two photos at least stay'} disabled={items.length <= 2} onClick={() => { onLeaveOut(p.path); setActive((a) => (a > i ? a - 1 : a)); }}><Icon d="M5.5 10h9" /></button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>,
    document.body,
  );
}

/** A name typed in place (a photo or an album): Enter keeps it, Escape or leaving puts the old one back. */
function RenameField({ label, value, onDone }: { label: string; value: string; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(value);
  const done = useRef(false);
  const finish = (name: string | null) => { if (done.current) return; done.current = true; onDone(name); };
  return (
    <input
      className="photo-rename" aria-label={label} value={text} maxLength={120} autoFocus
      onFocus={(e) => { const dot = e.currentTarget.value.lastIndexOf('.'); e.currentTarget.setSelectionRange(0, dot > 0 ? dot : e.currentTarget.value.length); }}
      onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(text.trim() && text.trim() !== value ? text.trim() : null); } else if (e.key === 'Escape') { e.preventDefault(); finish(null); } }}
      onBlur={() => finish(text.trim() && text.trim() !== value ? text.trim() : null)}
    />
  );
}
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);

/** Albums down the side, as Photos lists them; the album's photos show as a grid. */
/** What a slider's two ends do to the photo, along its track. */
const AMOUNT_TINTS: Partial<Record<keyof typeof AMOUNT_NAMES, string>> = {
  exposure: 'linear-gradient(to right, #2b2b2e, #a9a9ad, #f1f1ee)',
  warmth: 'linear-gradient(to right, #4b8fe0, #cfd2d4, #f0a43c)',
  tint: 'linear-gradient(to right, #4fb04f, #cfd2d4, #cf5bc0)',
  saturation: 'linear-gradient(to right, #a5a5a5, #c9958b, #e8503f)',
};
/** A color of the mixer along its sliders: its hue from neighbor to neighbor, from grey to full, and from dark to light. */
const BAND_HUES: Record<Band, number> = { red: 0, orange: 30, yellow: 55, green: 120, aqua: 180, blue: 225, purple: 270, magenta: 310 };
const bandTint = (b: Band, k: 'h' | 's' | 'l'): string => {
  const h = BAND_HUES[b];
  return k === 'h' ? `linear-gradient(to right, hsl(${h - 35} 70% 52%), hsl(${h} 70% 52%), hsl(${h + 35} 70% 52%))`
    : k === 's' ? `linear-gradient(to right, hsl(${h} 0% 60%), hsl(${h} 80% 52%))` : `linear-gradient(to right, hsl(${h} 55% 18%), hsl(${h} 65% 50%), hsl(${h} 75% 86%))`;
};

/** An album's first photo beside its name, as it looks now; a plain square until it is read, or with none in it. */
function AlbumCover({ src }: { src: string | undefined }) {
  return src ? <img className="photo-album-cover" src={src} alt="" draggable={false} /> : <span className="photo-album-cover" aria-hidden="true"><Icon d="M3.5 5h13v10h-13zM3.5 13l4-4 3.5 3.5 2-2 3.5 3.5" /></span>;
}

export function PhotoSidebar({ photos, pin, changed }: { photos: PhotosState; pin?: ReactNode; changed?: ReadonlySet<string> }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [menu, setMenu] = useState<{ album: string; x: number; y: number } | null>(null);
  // Smart albums: the one being made or changed (null: a new one), and its row's menu.
  const [editing, setEditing] = useState<SmartAlbum | null | undefined>(undefined);
  const [smartMenu, setSmartMenu] = useState<{ name: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const dropOn = (album: string) => ({
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(album); } },
    onDragLeave: () => setOver((o) => (o === album ? null : o)),
    onDrop: (e: DragEvent) => { const path = e.dataTransfer.getData(DRAG_TYPE); setOver(null); if (path) { e.preventDefault(); void photos.movePhoto(path, album); } },
  });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const made = await photos.createAlbum(name.trim() || 'Album');
    if (made) { setNaming(false); setName(''); photos.showAlbum(made); }
  };
  // Ctrl+N starts a new album here, as New does in every app's list.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n' && !typing(e.target)) { e.preventDefault(); setNaming(true); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // The search narrows the albums by name, as the sidebar's search does in every app.
  const [query, setQuery] = useState('');
  const coverIn = (name: string) => photos.photosIn(name)[0];
  const covers = [ALL_PHOTOS, ...photos.smart.map((s) => SMART_PREFIX + s.name), ...photos.albums.map((a) => a.name)].flatMap((n) => coverIn(n) ?? []);
  const thumb = useThumbs(photos.read, covers);
  const cover = (name: string) => { const p = coverIn(name); return <AlbumCover src={p && thumb(p)} />; };
  const shownAlbums = query.trim() ? photos.albums.filter((a) => a.name.toLowerCase().includes(query.trim().toLowerCase())) : photos.albums;
  return (
    <AppSidebar label="Albums" className="photo-side">
      <SideNew item="album" onNew={() => setNaming(true)} />
      <SidebarSearch label="Search albums" placeholder="Search albums" value={query} onChange={setQuery} />
      {(photos.albums.length > 0 || photos.deleted.length > 0) && (
        <SidebarSection title="Library">
          {photos.albums.length > 0 && (
            <li>
              <button type="button" className="list-row photo-album-row" aria-current={photos.album === ALL_PHOTOS ? 'page' : undefined} onClick={() => photos.showAlbum(ALL_PHOTOS)}>
                {cover(ALL_PHOTOS)}<span className="list-name">All Photos</span>
                <span className="photo-album-count">{photos.albums.reduce((n, a) => n + a.photos.length, 0)}</span>
              </button>
            </li>
          )}
          <li>
            <button type="button" className="list-row photo-album-row" aria-current={photos.album === RECENTLY_DELETED ? 'page' : undefined} onClick={() => { void photos.refreshDeleted(); photos.showAlbum(RECENTLY_DELETED); }}>
              <span className="photo-album-cover" aria-hidden="true"><Icon d="M4.5 6h11M8 6V4h4v2M6 6l.8 10h6.4L14 6M8.7 9v4.5M11.3 9v4.5" /></span><span className="list-name">Recently Deleted</span>
              {photos.deleted.length > 0 && <span className="photo-album-count">{photos.deleted.length}</span>}
            </button>
          </li>
        </SidebarSection>
      )}
      {photos.albums.length > 0 && (
        <SidebarSection title="Smart albums" action={<button type="button" className="strip-btn" aria-label="New smart album" title="New smart album: photos from every album that match rules" onClick={() => setEditing(null)}><Icon d={PLUS} /></button>}>
          {photos.smart.length === 0 && <li className="side-empty">Photos that match rules, from every album.</li>}
          {photos.smart.map((s) => (
            <li key={s.name}>
              <button
                type="button" className="list-row photo-album-row" aria-current={photos.album === SMART_PREFIX + s.name ? 'page' : undefined} onClick={() => photos.showAlbum(SMART_PREFIX + s.name)}
                onContextMenu={(e) => { e.preventDefault(); setSmartMenu({ name: s.name, x: e.clientX, y: e.clientY }); }}
                onDoubleClick={() => setEditing(s)}
              >
                {cover(SMART_PREFIX + s.name)}<span className="list-name">{s.name}</span>
                <span className="photo-album-count">{photos.photosIn(SMART_PREFIX + s.name).length}</span>
              </button>
            </li>
          ))}
        </SidebarSection>
      )}
      {/* "Albums" heads the list only beside the Library and Smart albums; alone, the panel's own title says it. */}
      {(() => {
        const rows = (
          <>
        {naming && (
          <li>
            <form className="notes-name" onSubmit={(e) => void submit(e)}>
              <input autoFocus aria-label="Album name" placeholder="Album name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(false); }} />
              <button type="submit" className="btn primary">Create</button>
            </form>
          </li>
        )}
        {query.trim() && shownAlbums.length === 0 && <li className="side-empty">No albums match.</li>}
        {shownAlbums.map((a) => (
          <li key={a.name} {...dropOn(a.name)} data-drop={over === a.name || undefined}>
            {renaming === a.name ? (
              <div className="list-row photo-album-row" data-renaming>
                <RenameField label="Album name" value={a.name} onDone={(n) => { setRenaming(null); if (n) void photos.renameAlbum(a.name, n); }} />
              </div>
            ) : <button
              type="button" className="list-row photo-album-row" aria-current={a.name === photos.album ? 'page' : undefined} onClick={() => photos.showAlbum(a.name)}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ album: a.name, x: e.clientX, y: e.clientY }); }}
              onKeyDown={(e) => { if (e.key === 'F2') { e.preventDefault(); setRenaming(a.name); } }}
            >
              {cover(a.name)}<span className="list-name">{a.name}</span>
              {a.photos.some((p) => changed?.has(p.path))
                ? <RowMark changed changedTitle="Edited by Mobius in its last turn" />
                : <span className="photo-album-count">{a.photos.length}</span>}
            </button>}
          </li>
        ))}
          </>
        );
        return photos.albums.length > 0 || photos.deleted.length > 0
          ? <SidebarSection title="Albums" {...(pin ? { action: pin } : {})}>{rows}</SidebarSection>
          : <ul role="list" className="ui-side-list" aria-label="Albums">{rows}</ul>;
      })()}
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={menu.album} onClose={() => setMenu(null)} items={[
          { action: 'rename', label: 'Rename album', keys: 'F2', run: () => setRenaming(menu.album) },
          { action: 'delete', label: 'Delete album', danger: true, separated: true, run: () => void photos.deleteAlbum(menu.album) },
        ]} />,
        document.body,
      )}
      {smartMenu && createPortal(
        <ContextMenu x={smartMenu.x} y={smartMenu.y} label={smartMenu.name} onClose={() => setSmartMenu(null)} items={[
          { label: 'Edit smart album', run: () => setEditing(photos.smart.find((s) => s.name === smartMenu.name) ?? null) },
          {
            action: 'delete', label: 'Delete smart album', danger: true, separated: true,
            run: () => { const name = smartMenu.name; void photos.saveSmart(photos.smart.filter((s) => s.name !== name)).then((ok) => { if (ok && photos.album === SMART_PREFIX + name) photos.showAlbum(ALL_PHOTOS); }); },
          },
        ]} />,
        document.body,
      )}
      {editing !== undefined && <SmartAlbumDialog photos={photos} album={editing} onClose={() => setEditing(undefined)} />}
      <FromMobius items={photos.albums.flatMap((a) => a.photos.filter((p) => changed?.has(p.path)).map((p) => ({ key: p.path, name: p.name, where: a.name, current: photos.open?.path === p.path, onOpen: () => void photos.openPhoto(p.path) })))} />
    </AppSidebar>
  );
}

/** Draws a picture turned, flipped, straightened and cropped (unless `uncropped`), then adjusted, no bigger than `max`. */
function render(img: HTMLImageElement, max: number, edits: PhotoEdits | null, uncropped = false, placed?: Placed_): HTMLCanvasElement {
  const g: Geometry = edits?.geometry ?? plainGeometry();
  const crop = uncropped ? { x: 0, y: 0, w: 1, h: 1 } : g.crop;
  const [fw, fh] = turnedSize(img.naturalWidth, img.naturalHeight, g.turns);
  const scale = Math.min(1, max / Math.max(fw * crop.w, fh * crop.h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(fw * crop.w * scale));
  c.height = Math.max(1, Math.round(fh * crop.h * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  const W = fw * scale, H = fh * scale;
  ctx.translate(-crop.x * W, -crop.y * H);
  ctx.translate(W / 2, H / 2);
  ctx.rotate((g.straighten * Math.PI) / 180);
  const s = coverScale(W, H, g.straighten);
  ctx.scale(g.flip ? -s : s, s);
  ctx.rotate((-g.turns * Math.PI) / 2);
  const iw = img.naturalWidth * scale, ih = img.naturalHeight * scale;
  ctx.drawImage(lensed(retouched(img, iw, ih, edits?.retouch), iw, ih, edits?.lens), -iw / 2, -ih / 2, iw, ih);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (edits && edits.adjustments.length > 0) {
    const data = ctx.getImageData(0, 0, c.width, c.height);
    applyEdits(data.data, c.width, c.height, edits);
    ctx.putImageData(data, 0, 0);
  }
  // Pictures placed over it, on the cropped picture only (while cropping, the whole one shows without them).
  if (edits?.images?.length && placed && !uncropped) {
    for (const p of edits.images) {
      const pic = placed.get(p.file);
      if (p.hidden || !pic || p.opacity <= 0) continue;
      const [w, h] = placedSize(p, c.width, c.height, pic.naturalWidth, pic.naturalHeight);
      ctx.save();
      ctx.globalAlpha = p.opacity;
      ctx.globalCompositeOperation = p.blend === 'normal' ? 'source-over' : p.blend;
      ctx.translate(p.x * c.width, p.y * c.height);
      ctx.rotate((p.turn * Math.PI) / 180);
      ctx.drawImage(pic, -w / 2, -h / 2, w, h);
      ctx.restore();
    }
  }
  return c;
}

/** Where an adjustment applies (painted strokes, or a found subject or sky) shown tinted over the picture as it is
 * shown (`pic`), in the canvas's own colour. */
function drawMask(c: HTMLCanvasElement, pic: HTMLCanvasElement, maskOf: (w: number, h: number) => Float32Array) {
  const k = Math.min(1, 600 / Math.max(1, pic.width, pic.height));
  const w = Math.max(1, Math.round(pic.width * k)), h = Math.max(1, Math.round(pic.height * k));
  c.width = w; c.height = h;
  const mask = maskOf(w, h);
  const ctx = c.getContext('2d')!;
  const out = ctx.createImageData(w, h);
  const tone = getComputedStyle(c).color.match(/\d+(\.\d+)?/g)?.map(Number) ?? [220, 60, 60];
  for (let i = 0; i < mask.length; i++) {
    out.data[i * 4] = tone[0]!; out.data[i * 4 + 1] = tone[1]!; out.data[i * 4 + 2] = tone[2]!;
    out.data[i * 4 + 3] = Math.round(mask[i]! * 115);
  }
  ctx.putImageData(out, 0, 0);
}

/** A share as a percentage: "0%", "0.4%", "12%". */
const percent = (share: number) => (share <= 0 ? '0%' : share < 0.1 ? `${Math.max(0.1, Math.round(share * 1000) / 10)}%` : `${Math.round(share * 100)}%`);

/** Pixels as a PNG, base64. */
function pngOf(pixels: Uint8ClampedArray, w: number, h: number): string {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  const out = ctx.createImageData(w, h);
  out.data.set(pixels);
  ctx.putImageData(out, 0, 0);
  return c.toDataURL('image/png').replace(/^data:[^,]*,/, '');
}

/** Pictures placed over photos, by album and file, read once while the app is open. */
type Placed_ = ReadonlyMap<string, HTMLImageElement>;
const PLACED = new Map<string, Promise<HTMLImageElement | null>>();
/** The pictures `edits` places over a photo in `album`, by file name; any that can't be read are left out. */
async function placedFor(edits: PhotoEdits | null, album: string, read: PhotosState['read']): Promise<Map<string, HTMLImageElement>> {
  const out = new Map<string, HTMLImageElement>();
  for (const file of new Set((edits?.images ?? []).map((p) => p.file))) {
    const key = `${album}/${file}`;
    let got = PLACED.get(key);
    if (!got) {
      got = Promise.resolve().then(() => read(key)).then((r) => (r && 'dataUrl' in r ? loadImage(r.dataUrl) : null)).catch(() => null);
      PLACED.set(key, got);
    }
    const pic = await got;
    if (pic) out.set(file, pic); else PLACED.delete(key);
  }
  return out;
}

/** The photo as it came at `width` × `height`, its spots filled (Retouch); the photo itself when it has none. */
function retouched(img: HTMLImageElement, width: number, height: number, spots: readonly Spot[] | undefined): CanvasImageSource {
  if (!spots?.length) return img;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  heal(data.data, c.width, c.height, spots);
  ctx.putImageData(data, 0, 0);
  return c;
}

/** The picture (`width` × `height`) with its lens corrections made, or as it was when it has none. */
function lensed(pic: CanvasImageSource, width: number, height: number, lens: Lens | undefined): CanvasImageSource {
  if (isPlainLens(lens)) return pic;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(pic, 0, 0, c.width, c.height);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  data.data.set(correctLens(data.data, c.width, c.height, lens!));
  ctx.putImageData(data, 0, 0);
  return c;
}

/** How many edits the photo has: its adjustments, and its spots, its crop and its lens corrections as one each. */
const editCount = (e: PhotoEdits) => e.adjustments.length + (e.images?.length ?? 0) + (e.retouch?.length ? 1 : 0) + (isPlain(e.geometry) ? 0 : 1) + (isPlainLens(e.lens) ? 0 : 1);

/** The picture's size in pixels as it will export: turned and cropped. */
function shownSize(img: HTMLImageElement, g: Geometry): string {
  const [w, h] = turnedSize(img.naturalWidth, img.naturalHeight, g.turns);
  return `${Math.round(w * g.crop.w)} × ${Math.round(h * g.crop.h)}`;
}

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const i = new Image();
  i.onload = () => resolve(i);
  i.onerror = () => reject(new Error('This picture could not be opened.'));
  i.src = src;
});

/** Small pictures of an album's photos with their edits, made one at a time and kept while the app is open. */
const THUMBS = new Map<string, string>();
function useThumbs(read: PhotosState['read'], paths: readonly { path: string; modified: number }[], kind = '') {
  const [, setStamp] = useState(0);
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const p of paths) {
        const key = `${kind}${p.path}@${p.modified}`;
        if (THUMBS.has(key)) continue;
        const got = await read(p.path, true)?.catch(() => null);
        if (!live) return;
        if (!got || !('dataUrl' in got)) continue;
        const img = await loadImage(got.dataUrl).catch(() => null);
        if (!img || !live) continue;
        const edits = parseEdits(got.edits);
        const placed = edits.images ? await placedFor(edits, p.path.split('/')[0] ?? '', read) : undefined;
        if (!live) return;
        THUMBS.set(key, render(img, THUMB_MAX, edits, false, placed).toDataURL('image/jpeg', 0.85));
        setStamp((n) => n + 1);
      }
    })();
    return () => { live = false; };
  }, [kind, paths.map((p) => `${p.path}@${p.modified}`).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  return (p: { path: string; modified: number }) => THUMBS.get(`${kind}${p.path}@${p.modified}`);
}
const forgetThumb = (path: string) => { for (const k of THUMBS.keys()) if (k.startsWith(`${path}@`)) THUMBS.delete(k); };

/** Photos chosen or dropped before there is any album: the first one is made for them. */
async function addToFirstAlbum(photos: PhotosState, files: readonly File[]): Promise<void> {
  const made = await photos.createAlbum('Photos');
  if (!made) return;
  photos.showAlbum(made);
  await photos.addFiles(made, files);
}

/** The album's photos as a grid of square pictures, as Photos shows a library. */
function PhotoGrid({ photos, onDrop, changed }: { photos: PhotosState; onDrop: (e: DragEvent) => void; /** Photos Mobius edited, waiting for Keep: dashed. */ changed?: ReadonlySet<string> }) {
  const bin = photos.album === RECENTLY_DELETED;
  // All Photos: every album's photos, newest first, under the month each was taken in.
  const everything = spansLibrary(photos.album);
  const album = photos.albums.find((a) => a.name === photos.album) ?? null;
  const all = bin ? photos.deleted : photos.photosIn(photos.album);
  const where = everything ? albumTitle(photos.album) : album?.name ?? '';
  const byMonth = everything || (!bin && photos.sort === 'taken');
  // What the grid shows: every photo, or only picks, rejects or photos with so many stars (Lightroom's Library Filter).
  const [showing, setShowingState] = useState<Showing>(() => { try { const v = window.localStorage.getItem(SHOW_KEY); return SHOWING.find((s) => String(s.id) === v)?.id ?? 'all'; } catch { return 'all'; } });
  const setShowing = (v: Showing) => { setShowingState(v); try { window.localStorage.setItem(SHOW_KEY, String(v)); } catch { /* Not kept. */ } };
  // And only photos with one keyword, when one is chosen (Lightroom's Library Filter, Metadata by keyword).
  const albumKeywords = useMemo(() => (bin ? [] : keywordsIn(all)), [all, bin]);
  const [keywordState, setKeyword] = useState<string | null>(null);
  const keyword = keywordState && albumKeywords.some((k) => k.keyword.toLowerCase() === keywordState.toLowerCase()) ? keywordState : null;
  // And only photos with one person in them, when one is chosen (Lightroom's People).
  const albumPeople = useMemo(() => (bin ? [] : keywordsIn(all.map((p) => ({ keywords: p.people })))), [all, bin]);
  const [personState, setPerson] = useState<string | null>(null);
  const person = personState && albumPeople.some((k) => k.keyword.toLowerCase() === personState.toLowerCase()) ? personState : null;
  const list = bin ? all : all.filter((p) => shows(showing, p) && (!keyword || hasKeyword(p, keyword)) && (!person || hasKeyword({ keywords: p.people }, person)));
  const thumb = useThumbs(bin ? (path) => photos.readDeleted(path) : photos.read, list, bin ? 'bin:' : '');
  const [renaming, setRenaming] = useState<string | null>(null);
  const one = useOneBar();
  const [exportOpen, setExportOpen] = useState(false);
  const [emptying, setEmptying] = useState(false);
  useEffect(() => { if (!emptying) return undefined; const t = window.setTimeout(() => setEmptying(false), 4000); return () => window.clearTimeout(t); }, [emptying]);
  const grid = useRef<HTMLUListElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [zoom, setZoomState] = useState(() => { try { return zoomStep(Number(window.localStorage.getItem(ZOOM_KEY) ?? 2), 0); } catch { return 2; } });
  const setZoom = (z: number) => { setZoomState(z); try { window.localStorage.setItem(ZOOM_KEY, String(z)); } catch { /* Not kept. */ } };
  const [menu, setMenu] = useState<{ path: string; name: string; modified: number; copy?: number; x: number; y: number } | null>(null);
  /** Copies a photo's edits from its file, the parts last chosen (Copy edits in the photo's toolbar chooses them). */
  const copyFrom = async (path: string) => {
    const got = await photos.read(path)?.catch(() => null);
    if (got && 'edits' in got) photos.setCopied(copyEdits(parseEdits(got.edits), copyParts()));
  };
  const [exportSettings, setExportSettings] = useExportSettings();
  /** Saves one photo with its edits beside it, as the export settings say; `quiet` for one of a run. */
  const exportFrom = async (p: { path: string; name: string }, quiet = false) => {
    const got = await photos.read(p.path)?.catch(() => null);
    if (!got || !('dataUrl' in got)) return null;
    const img = await loadImage(got.dataUrl).catch(() => null);
    if (!img) { photos.setMessage('This picture could not be opened.'); return null; }
    const edits = parseEdits(got.edits);
    const placed = await placedFor(edits, p.path.split('/')[0] ?? '', photos.read);
    const { data, ext } = encode(render(img, exportMax(exportSettings, EXPORT_MAX), edits, false, placed), exportSettings);
    const where = await photos.exportPicture(data, p.path, ext, quiet);
    if (where && !quiet) photos.setMessage(`Saved as ${where.split('/').pop()}`);
    return where;
  };
  // A slideshow of the photos shown, from the one with the focus (or the first); or the photos shown printed.
  const [slides, setSlides] = useState<number | null>(null);
  const [printing, setPrinting] = useState(false);
  const draw = drawerFor(photos.read);
  // Merge to HDR, from the photo with the focus (or the first).
  const [hdr, setHdr] = useState<number | null>(null);
  const [pano, setPano] = useState<number | null>(null);
  const [dupes, setDupes] = useState(false);
  // Survey: the photos Ctrl+clicked for it, and the ones being compared (null: not open).
  const [forSurvey, setForSurvey] = useState<string[]>([]);
  const [surveying, setSurveying] = useState<string[] | null>(null);
  useEffect(() => { setForSurvey([]); setSurveying(null); }, [photos.album]);
  const survey = () => { const pick = surveyPick(list.map((p) => p.path), forSurvey, focusedAt()); if (pick.length >= 2) setSurveying(pick); };
  // The tile last given the focus, as a menu takes it away from the grid.
  const lastTile = useRef(-1);
  const focusedAt = () => (document.activeElement instanceof HTMLElement && grid.current?.contains(document.activeElement) ? [...grid.current.querySelectorAll('.photo-tile')].indexOf(document.activeElement) : lastTile.current);
  const playFrom = () => {
    if (bin || list.length === 0) return;
    const focused = document.activeElement instanceof HTMLElement && grid.current?.contains(document.activeElement) ? [...grid.current.querySelectorAll('.photo-tile')].indexOf(document.activeElement) : -1;
    setSlides(Math.max(0, focused));
  };
  useEffect(() => {
    // First, before the grid's own keys, so Enter on a picture does not also open it.
    const onKey = (e: KeyboardEvent) => {
      if (bin || list.length === 0 || slides !== null || printing || surveying) return;
      if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !typing(e.target) && list.length >= 2) { e.preventDefault(); e.stopPropagation(); survey(); }
      else if (one && e.key === 'Escape' && forSurvey.length && !typing(e.target) && !document.querySelector('[role="dialog"], [role="menu"]')) { e.preventDefault(); e.stopPropagation(); setForSurvey([]); }
      else if (slideKey(e)) { e.preventDefault(); e.stopPropagation(); playFrom(); }
      else if (printKey(e)) { e.preventDefault(); e.stopPropagation(); setPrinting(true); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  const [exporting, setExporting] = useState(false);
  /** Saves every photo shown, one after another, then lists the album once. */
  const exportShown = async () => {
    const run = one && forSurvey.length ? list.filter((p) => forSurvey.includes(p.path)) : [...list];
    if (exporting || run.length === 0) return;
    setExporting(true);
    let done = 0;
    for (const p of run) { photos.setMessage(`Exporting ${done + 1} of ${run.length}…`); if (await exportFrom(p, true)) done += 1; }
    await photos.refresh();
    photos.setMessage(done === run.length ? `Exported ${done === 1 ? '1 photo' : `${done} photos`}` : `Exported ${done} of ${run.length} photos`);
    setExporting(false);
  };
  // The photo just left keeps the focus, so the keyboard carries on from there.
  useEffect(() => {
    const at = photos.open ? list.findIndex((p) => p.path === photos.open!.path) : -1;
    grid.current?.querySelectorAll<HTMLButtonElement>('.photo-tile')[Math.max(0, at)]?.focus({ preventScroll: false });
  }, [photos.album]); // eslint-disable-line react-hooks/exhaustive-deps
  const onKey = (e: ReactKeyboardEvent) => {
    const tiles = [...(grid.current?.querySelectorAll<HTMLButtonElement>('.photo-tile') ?? [])];
    const at = tiles.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const cols = Math.max(1, getComputedStyle(grid.current!).gridTemplateColumns.split(' ').length);
    if (e.key === '+' || e.key === '=' || e.key === '-') { e.preventDefault(); setZoom(zoomStep(zoom, e.key === '-' ? -1 : 1)); return; }
    const here = list[at];
    if (here && bin && e.key === 'Enter') { e.preventDefault(); void photos.recoverPhoto(here.path); return; }
    if (here && !bin && (e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey)))) { e.preventDefault(); void photos.deletePhoto(here.path).then(() => tiles[Math.min(at, tiles.length - 2)]?.focus()); return; }
    if (here && !bin && e.key === 'F2') { e.preventDefault(); if (!here.copy) setRenaming(here.path); return; }
    // Make a copy, as Lightroom Classic's Create Virtual Copy (Ctrl+').
    if (here && !bin && (e.ctrlKey || e.metaKey) && e.key === "'") { e.preventDefault(); void photos.duplicatePhoto(here.path); return; }
    if (here && !bin && (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c') { e.preventDefault(); void copyFrom(here.path); return; }
    if (here && !bin && (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'v') { e.preventDefault(); if (photos.copied) void photos.paste(here.path, photos.copied); return; }
    const marks = here && !bin && !e.ctrlKey && !e.metaKey && !e.altKey ? markKey(e.key) : null;
    if (here && marks) { e.preventDefault(); void photos.mark(here.path, marks.label && marks.label === here.label ? { label: null } : marks); return; }
    const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'ArrowDown' ? at + cols : e.key === 'ArrowUp' ? at - cols : e.key === 'Home' ? 0 : e.key === 'End' ? tiles.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    tiles[Math.max(0, Math.min(tiles.length - 1, to))]?.focus();
  };
  if (!album && !bin && !everything) {
    return (
      <section className="photo-page empty" aria-label="Photo" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        <EmptyState app="photo" title="No photos yet" line="Choose pictures, or drop them on the window. They are copied into an album; the ones you chose are never changed." action={{ label: 'Add photos', run: () => picker.current?.click() }} also={{ label: 'New empty album', run: () => void photos.createAlbum('Album').then((made) => { if (made) photos.showAlbum(made); }) }} />
        <input ref={picker} type="file" accept={PHOTO_ACCEPT} multiple hidden aria-hidden="true" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void addToFirstAlbum(photos, files); }} />
      </section>
    );
  }
  const albumOut: MenuEntry[] = [{ label: 'Play slideshow', keys: 'Ctrl+Enter', disabled: list.length === 0, run: playFrom }, { label: 'Print…', keys: 'Ctrl+P', disabled: list.length === 0, run: () => setPrinting(true) }, { label: 'Merge to HDR…', separated: true, disabled: list.length < 2, run: () => setHdr(Math.max(0, focusedAt())) }, { label: 'Merge to panorama…', disabled: list.length < 2, run: () => setPano(Math.max(0, focusedAt())) }, { label: 'Find duplicates…', separated: true, disabled: list.length < 2, run: () => setDupes(true) }, { label: forSurvey.length >= 2 ? `Survey ${Math.min(4, forSurvey.length)} photos` : 'Survey', keys: 'N', disabled: list.length < 2, run: survey }];
  /** Does one thing to every photo picked, one after another, then picks none. */
  const withPicked = async (work: (path: string) => Promise<unknown>) => { const paths = [...forSurvey]; setForSurvey([]); for (const path of paths) await work(path); };
  const showEntries: MenuEntry[] = bin || all.length === 0 ? [] : [
    ...SHOWING.map((o) => ({ label: o.label, checked: showing === o.id, run: () => setShowing(o.id) })),
    ...(albumKeywords.length ? [{ label: 'Any keyword', separated: true, checked: !keyword, run: () => setKeyword(null) }, ...albumKeywords.map((k) => ({ label: `${k.keyword} (${k.count})`, checked: keyword === k.keyword, run: () => setKeyword(k.keyword) }))] : []),
    ...(albumPeople.length ? [{ label: 'Anyone', separated: true, checked: !person, run: () => setPerson(null) }, ...albumPeople.map((k) => ({ label: `${k.keyword} (${k.count})`, checked: person === k.keyword, run: () => setPerson(k.keyword) }))] : []),
  ];
  const sortEntries: MenuEntry[] = album && all.length > 1 ? SORTS.map((o) => ({ label: o.label, checked: photos.sort === o.id, run: () => photos.setSort(o.id) })) : [];
  const onlySome = [showing === 'all' ? '' : SHOWING.find((o) => o.id === showing)?.label ?? '', keyword ?? '', person ?? ''].filter(Boolean).join(', ');
  const sizeEntries: MenuEntry[] = list.length === 0 ? [] : [
    { label: 'Smaller photos', keys: '−', disabled: zoom <= 0, run: () => setZoom(zoomStep(zoom, -1)) },
    { label: 'Larger photos', keys: '+', disabled: zoom >= GRID_SIZES.length - 1, run: () => setZoom(zoomStep(zoom, 1)) },
  ];
  const toExport = forSurvey.length || list.length;
  const howMany = list.length === all.length ? (list.length === 1 ? '1 photo' : `${list.length} photos`) : `${list.length} of ${all.length}`;
  const zoomSlider = (
    <label className="photo-zoom" title="Zoom (− and +)">
      <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="6" width="8" height="8" rx="1.5" /></svg>
      <input type="range" aria-label="Photo size" min={0} max={GRID_SIZES.length - 1} step={1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
      <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="3" width="14" height="14" rx="2" /></svg>
    </label>
  );
  return (
    <section className="photo-page photo-library" aria-label="Photo" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      {one && <PhotoLibraryBar onAdd={album ? () => picker.current?.click() : null} show={showEntries} sort={sortEntries}
        picked={!bin && forSurvey.length ? {
          count: forSurvey.length, onCompare: survey, onClear: () => setForSurvey([]),
          onRate: (rating) => void withPicked(async (path) => { await photos.mark(path, { rating }); }),
          albums: photos.albums.map((a) => a.name).filter((a) => a !== album?.name), onMove: (to) => void withPicked(async (path) => { await photos.movePhoto(path, to); }),
          onTrash: () => void withPicked(async (path) => { await photos.deletePhoto(path); }),
        } : null}
        onEmpty={bin && list.length > 0 ? { count: list.length, run: () => void photos.emptyDeleted() } : null}
        exporting={!bin && list.length > 0 ? { count: toExport, busy: exporting, run: () => setExportOpen(true) } : null} exportAs={exportWords(exportSettings)} make={bin ? [] : albumOut} size={sizeEntries} />}
      {one && all.length > 0 && <PhotoOver><span className="photo-meta" role="status" title={bin ? 'Kept until you empty Recently Deleted' : undefined}>{howMany}</span><span className="photo-over-end">
        {showEntries.length > 0 && <OverMenu label="Show which photos" name={`Show: ${onlySome || 'All photos'}`} now={onlySome || 'All photos'} on={!!onlySome} entries={showEntries} />}
        {sortEntries.length > 0 && <OverMenu label="Sort by" name={`Sort by: ${SORTS.find((o) => o.id === photos.sort)?.label ?? ''}`} now={SORTS.find((o) => o.id === photos.sort)?.label ?? ''} entries={sortEntries} />}
        {list.length > 0 && zoomSlider}</span></PhotoOver>}
      {exportOpen && <ExportDialog count={toExport} settings={exportSettings} onChange={setExportSettings} onExport={() => void exportShown()} onClose={() => setExportOpen(false)} />}
      {!one && <PhotoTabs first={LIBRARY_TAB} />}
      {!one && !bin && <AppMenu label="Photo" entries={albumOut} />}
      {!one && !bin && <OutputTools entries={albumOut} exporting={album && list.length > 0 ? { label: list.length === 1 ? 'Export 1 photo' : `Export ${list.length} photos`, title: `Export the photos shown, with their edits: ${exportWords(exportSettings)}`, disabled: exporting, run: () => void exportShown() } : undefined} />}
      {hdr !== null && <HdrSheet photos={photos} list={list} at={hdr} onClose={() => setHdr(null)} />}
      {pano !== null && <PanoSheet photos={photos} list={list} at={pano} onClose={() => setPano(null)} />}
      {dupes && <DupesSheet photos={photos} list={list} onOpen={(path) => { setDupes(false); void photos.openPhoto(path); }} onClose={() => setDupes(false)} />}
      {slides !== null && <Slideshow photos={photos} list={list} start={slides} onClose={() => setSlides(null)} />}
      {surveying && <Survey photos={photos} items={surveying.map((path) => all.find((p) => p.path === path)).filter((p) => !!p)} onLeaveOut={(path) => setSurveying((s) => (s && s.length > 2 ? s.filter((x) => x !== path) : s))} onOpen={(path) => { setSurveying(null); setForSurvey([]); void photos.openPhoto(path); }} onClose={() => setSurveying(null)} />}
      {printing && <PrintSheet items={list} draw={draw} onClose={() => setPrinting(false)} />}
      {/* The album's own controls sit in the window's toolbar, after its name: how many photos, their size, and adding. */}
      {album && <input ref={picker} type="file" accept={PHOTO_ACCEPT} multiple hidden aria-hidden="true" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void photos.addFiles(album.name, files); }} />}
      {!one && <ToolbarControls label="Album">
        <ToolbarItem priority="low" menu={[]}>
          <span className="photo-meta" title={bin && list.length > 0 ? 'Kept until you empty Recently Deleted' : undefined}>{howMany}</span>
        </ToolbarItem>
        {!bin && all.length > 0 && (
          <ToolbarItem priority="low" menu={SHOWING.map((o) => ({ label: o.label, checked: showing === o.id, run: () => setShowing(o.id) }))}>
            <Select hideLabel quiet className="photo-showing" label="Show" value={String(showing)} onChange={(v: string) => setShowing(SHOWING.find((o) => String(o.id) === v)?.id ?? 'all')}
              choices={SHOWING.map((o) => ({ value: String(o.id), label: o.label }))} />
          </ToolbarItem>
        )}
        {album && all.length > 1 && (
          <ToolbarItem priority="low" menu={SORTS.map((o) => ({ label: o.label, checked: photos.sort === o.id, run: () => photos.setSort(o.id) }))}>
            <Select hideLabel quiet className="photo-showing" label="Sort" value={photos.sort} onChange={(v: string) => photos.setSort(v === 'taken' ? 'taken' : 'name')}
              choices={SORTS.map((o) => ({ value: o.id, label: o.label }))} />
          </ToolbarItem>
        )}
        {albumKeywords.length > 0 && (
          <ToolbarItem priority="low" menu={[{ label: 'Any keyword', checked: !keyword, run: () => setKeyword(null) }, ...albumKeywords.map((k) => ({ label: k.keyword, detail: String(k.count), checked: keyword === k.keyword, run: () => setKeyword(k.keyword) }))]}>
            <Select hideLabel quiet className="photo-showing" label="Keyword" value={keyword ?? '*'} onChange={(v: string) => setKeyword(v === '*' ? null : v)}
              choices={[{ value: '*', label: 'Any keyword' }, ...albumKeywords.map((k) => ({ value: k.keyword, label: `${k.keyword} (${k.count})` }))]} />
          </ToolbarItem>
        )}
        {albumPeople.length > 0 && (
          <ToolbarItem priority="low" menu={[{ label: 'Anyone', checked: !person, run: () => setPerson(null) }, ...albumPeople.map((k) => ({ label: k.keyword, detail: String(k.count), checked: person === k.keyword, run: () => setPerson(k.keyword) }))]}>
            <Select hideLabel quiet className="photo-showing" label="Person" value={person ?? '*'} onChange={(v: string) => setPerson(v === '*' ? null : v)}
              choices={[{ value: '*', label: 'Anyone' }, ...albumPeople.map((k) => ({ value: k.keyword, label: `${k.keyword} (${k.count})` }))]} />
          </ToolbarItem>
        )}
        {list.length > 0 && (
          <ToolbarItem priority="low" menu={sizeEntries}>
            {zoomSlider}
          </ToolbarItem>
        )}
        {album && list.length > 0 && (
          <ToolbarItem priority="low" menu={[{ label: list.length === 1 ? 'Export 1 photo' : `Export ${list.length} photos`, disabled: exporting, run: () => void exportShown() }]}>
            <button type="button" className="strip-btn photo-tb" disabled={exporting} aria-label={`Export the ${list.length === 1 ? 'photo' : `${list.length} photos`} shown`} title={`Export the photos shown, with their edits: ${exportWords(exportSettings)}`} onClick={() => void exportShown()}><Icon d="M10 3v9M6.5 6.5 10 3l3.5 3.5M4.5 11v4.5h11V11" /><span>Export</span></button>
            <ExportOptions settings={exportSettings} onChange={setExportSettings} />
          </ToolbarItem>
        )}
        {album && <ToolbarItem priority="keep"><button type="button" className="strip-btn photo-tb" onClick={() => picker.current?.click()}><Icon d={PLUS} /><span>Add photos</span></button></ToolbarItem>}
        {bin && list.length > 0 && (
          <ToolbarItem>
            <button type="button" className="strip-btn photo-tb" data-danger={emptying || undefined} onClick={() => { if (emptying) { setEmptying(false); void photos.emptyDeleted(); } else setEmptying(true); }}>
              <Icon d={TRASH} /><span>{emptying ? `Delete ${list.length === 1 ? '1 photo' : `${list.length} photos`} for good` : 'Empty'}</span>
            </button>
          </ToolbarItem>
        )}
      </ToolbarControls>}
      {photos.message && <p className="tasks-message" role="alert">{photos.message}</p>}
      {list.length === 0 && all.length > 0 ? (
        <EmptyState app="photo" title="No photos to show" line="None of this album's photos match what is shown. Pick All photos to see them all." action={{ label: 'Show all photos', run: () => { setShowing('all'); setKeyword(null); setPerson(null); } }} />
      ) : list.length === 0 ? (
        bin
          ? <EmptyState app="photo" title="Nothing in Recently Deleted" line="Photos you delete wait here, with their edits, until you empty it." />
          : photos.album?.startsWith(SMART_PREFIX)
            ? <EmptyState app="photo" title={`No photos in ${where}`} line="No photo matches this smart album's rules yet. Right-click it in Smart albums to change them." />
            : <EmptyState app="photo" title={`No photos in ${where}`} line="Drop pictures on the window to add them." action={{ label: 'Add photos', run: () => picker.current?.click() }} />
      ) : (
        <ul ref={grid} className="photo-grid" role="list" aria-label={bin ? 'Photos in Recently Deleted' : `Photos in ${where}`} style={{ ['--tile' as string]: `${GRID_SIZES[zoom]}px` }} onKeyDown={onKey} onFocus={(e) => { const i = [...(grid.current?.querySelectorAll('.photo-tile') ?? [])].indexOf(e.target); if (i >= 0) lastTile.current = i; }}>
          {list.map((p, i) => {
            const src = thumb(p);
            const from = bin || everything ? ` from ${p.path.split('/')[0]}` : '';
            const month = byMonth ? monthOf(p) : '';
            return (
              <Fragment key={p.path}>
              {byMonth && (i === 0 || monthOf(list[i - 1]!) !== month) && <li className="photo-grid-month" role="presentation"><h3>{month}</h3></li>}
              <li data-renaming={renaming === p.path || undefined}>
                <button
                  type="button" className="photo-tile" data-proposed={changed?.has(p.path) || undefined} data-rejected={p.flag === 'reject' || undefined} aria-label={`${p.name}${from}${!bin && (p.rating || p.flag || p.label) ? `, ${markLabel(p)}` : ''}`} aria-current={!bin && photos.open?.path === p.path ? 'true' : undefined} title={bin ? `${p.name}${from}. Right-click to put it back.` : [p.name, p.taken ? takenWords(p.taken) : '', p.keywords?.join(', ') ?? ''].filter(Boolean).join(' · ')}
                  draggable={!bin}
                  onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, p.path); e.dataTransfer.effectAllowed = 'move'; }}
                  data-survey={forSurvey.includes(p.path) || undefined}
                  onClick={(e) => { if (bin) return; if (e.ctrlKey || e.metaKey) { setForSurvey((s) => (s.includes(p.path) ? s.filter((x) => x !== p.path) : [...s, p.path])); return; } void photos.openPhoto(p.path); }}
                  onContextMenu={(e) => { e.preventDefault(); setMenu({ ...p, x: e.clientX, y: e.clientY }); }}
                >
                  {src ? <img src={src} alt="" draggable={false} /> : <span className="photo-tile-wait" />}
                  {p.edited && <span className="photo-tile-badge glass-clear" title="Edited"><Icon d="M4 10.5l3.5 3.5L16 5.5" /></span>}
                  {p.copy && <span className="photo-tile-copy glass-clear" title={`Copy ${p.copy} of ${p.name.replace(/ \(copy \d+\)$/, '')}: the same picture with edits of its own`}>Copy {p.copy}</span>}
                  {!bin && (p.rating || p.flag || p.label) && (
                    <span className="photo-tile-marks glass-clear" data-flag={p.flag} aria-label={markLabel(p)}>
                      {p.label && <span className="photo-tile-label" data-label={p.label} />}{p.flag === 'pick' && <Icon d={FLAG} />}{p.flag === 'reject' && <Icon d="M5 5l10 10M15 5L5 15" />}{p.rating ? '★'.repeat(p.rating) : ''}
                    </span>
                  )}
                </button>
                {renaming === p.path && (
                  <div className="photo-tile-rename glass">
                    <RenameField label="Photo name" value={p.name} onDone={(n) => { setRenaming(null); if (n) void photos.renamePhoto(p.path, n); }} />
                  </div>
                )}
              </li>
              </Fragment>
            );
          })}
          {album && (
            <li className="photo-grid-end">
              <span>Drop pictures on the window to add more.</span>
              <button type="button" onClick={() => picker.current?.click()}>Add photos</button>
            </li>
          )}
        </ul>
      )}
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={menu.name} onClose={() => setMenu(null)} items={bin ? [
          { action: 'undo', label: 'Recover', keys: 'Enter', run: () => void photos.recoverPhoto(menu.path) },
        ] : [
          { action: 'open', keys: 'Enter', run: () => void photos.openPhoto(menu.path) },
          { action: 'rename', label: 'Rename', keys: 'F2', disabled: !!menu.copy, run: () => setRenaming(menu.path) },
          { action: 'duplicate', label: 'Make a copy', keys: "Ctrl+'", run: () => void photos.duplicatePhoto(menu.path) },
          { label: 'Export', action: 'share', run: () => void exportFrom(menu) },
          { action: 'copy', label: 'Copy name', run: () => void navigator.clipboard?.writeText(menu.name).catch(() => {}) },
          { action: 'copy', label: 'Copy edits', keys: 'Ctrl+Shift+C', separated: true, run: () => void copyFrom(menu.path) },
          { action: 'paste', label: 'Paste edits', keys: 'Ctrl+Shift+V', disabled: !photos.copied, run: () => { if (photos.copied) void photos.paste(menu.path, photos.copied); } },
          ...(menu.copy ? [] : photos.albums).filter((a) => a.name !== album?.name).slice(0, 8).map((a, i) => ({ action: 'move' as const, label: `Move to ${a.name}`, separated: i === 0, run: () => void photos.movePhoto(menu.path, a.name) })),
          { action: 'delete', label: 'Delete', keys: 'Delete', danger: true, separated: true, run: () => void photos.deletePhoto(menu.path) },
        ]} />,
        document.body,
      )}
    </section>
  );
}

/** Photo's sliders are the shared one; a range that does not cross zero is unchanged at its middle (Line, Across, Down). */
function Slider({ label, value, min = -100, max = 100, step = 1, origin, tint, onChange }: { label: string; value: number; tint?: string | undefined; min?: number; max?: number; step?: number; origin?: number; onChange: (v: number) => void }) {
  const zero = origin ?? (min < 0 ? 0 : Math.round((min + max) / 2));
  return <UiSlider className="photo-slider" label={label} value={value} min={min} max={max} step={step} origin={zero} tint={tint} onChange={onChange} />;
}

/**
 * The tone curve (Lightroom's Point Curve): drag a point to bend it, click the curve to add one, double-click a point
 * (or drag it out of the box) to take it away. A focused point moves with the arrow keys, and Delete takes it away.
 */
/**
 * One range's colour wheel, as Lightroom's Color Grading wheels: the puck's angle is the hue and its distance from the
 * middle the strength. Drag it, or use the arrow keys (left and right turn the hue, up and down change the strength);
 * a double-click takes the colour away.
 */
function GradeWheel({ zone, tint, onChange }: { zone: Zone; tint: ZoneTint | undefined; onChange: (next: ZoneTint | undefined, tag: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const h = tint?.h ?? 0, s = tint?.s ?? 0;
  const put = (next: ZoneTint, tag: string) => onChange(next.s > 0 ? { h: Math.round(((next.h % 360) + 360) % 360), s: Math.round(Math.min(100, Math.max(0, next.s))) } : undefined, tag);
  const at = (e: { clientX: number; clientY: number }): ZoneTint => {
    const b = box.current!.getBoundingClientRect();
    const dx = e.clientX - (b.left + b.width / 2), dy = e.clientY - (b.top + b.height / 2);
    // Hue 0 (red) at the top, going clockwise, as a colour wheel is usually read.
    return { h: (Math.atan2(dx, -dy) * 180) / Math.PI, s: (Math.hypot(dx, dy) / (b.width / 2)) * 100 };
  };
  const drag = useRef<string | null>(null);
  const angle = (h * Math.PI) / 180;
  const name = ZONE_NAMES[zone];
  return (
    <div className="photo-wheel" data-zone={zone}>
      <div ref={box} className="photo-wheel-disc"
        onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = `grade:${zone}:${e.timeStamp}`; put(at(e), drag.current); }}
        onPointerMove={(e) => { if (drag.current) put(at(e), drag.current); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
        onDoubleClick={() => onChange(undefined, `grade:${zone}:clear`)}>
        <span role="slider" tabIndex={0} className="photo-wheel-puck" aria-label={`${name} color`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={s}
          aria-valuetext={s > 0 ? `hue ${h}°, strength ${s}` : 'none'}
          style={{ left: `${50 + Math.sin(angle) * s / 2}%`, top: `${50 - Math.cos(angle) * s / 2}%`, background: s > 0 ? `hsl(${h} 80% 55%)` : undefined }}
          onKeyDown={(e) => {
            const by = e.shiftKey ? 15 : 3;
            const d = e.key === 'ArrowLeft' ? [-by, 0] : e.key === 'ArrowRight' ? [by, 0] : e.key === 'ArrowUp' ? [0, by] : e.key === 'ArrowDown' ? [0, -by] : null;
            if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onChange(undefined, `grade:${zone}:clear`); return; }
            if (!d) return;
            e.preventDefault(); e.stopPropagation();
            put({ h: h + d[0]!, s: s + d[1]! }, `grade:${zone}:keys`);
          }} />
      </div>
      <span className="photo-wheel-name">{name}</span>
    </div>
  );
}

function CurveEditor({ points, channel, onChange }: { points: CurvePoints; channel: Channel; onChange: (next: CurvePoints, tag: string) => void }) {
  const box = useRef<SVGSVGElement>(null);
  // The points as this drag has made them, so each move builds on the last even before the edits come back.
  const drag = useRef<{ at: number; tag: string; points: CurvePoints } | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const r2 = (n: number) => Math.round(n * 1000) / 1000;
  const where = (e: { clientX: number; clientY: number }) => {
    const b = box.current!.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, 1 - (e.clientY - b.top) / b.height] as const;
  };
  /** Point `i` moved to (x, y), kept between its neighbours. */
  const moved = (i: number, x: number, y: number, from: CurvePoints = points): CurvePoints => {
    const lo = i === 0 ? 0 : from[i - 1]![0] + 0.01, hi = i === from.length - 1 ? 1 : from[i + 1]![0] - 0.01;
    return from.map((p, j) => (j === i ? [r2(Math.min(hi, Math.max(lo, x))), r2(Math.min(1, Math.max(0, y)))] : p));
  };
  const removable = (i: number) => i > 0 && i < points.length - 1;
  const remove = (i: number) => { if (removable(i)) { onChange(points.filter((_, j) => j !== i), `curve:${channel}:remove`); setFocus(null); } };
  const down = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const [x, y] = where(e);
    const b = box.current!.getBoundingClientRect();
    const near = points.findIndex(([px, py]) => Math.hypot((px - x) * b.width, (py - y) * b.height) < 9);
    let at = near;
    let now = points;
    if (at < 0) {
      if (points.length >= MAX_CURVE_POINTS) return;
      at = points.findIndex(([px]) => px > x);
      if (at <= 0) return;
      now = [...points.slice(0, at), [r2(x), r2(curveAt(points, x))], ...points.slice(at)];
      onChange(now, `curve:${channel}:add:${e.timeStamp}`);
    }
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { at, tag: `curve:${channel}:${e.timeStamp}`, points: now };
    setFocus(at);
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || !d.points[d.at]) return;
    const [x, y] = where(e);
    // Dragged well out of the box, a middle point goes, as in Lightroom.
    if (d.at > 0 && d.at < d.points.length - 1 && (y < -0.12 || y > 1.12 || x < -0.12 || x > 1.12)) {
      drag.current = null;
      onChange(d.points.filter((_, j) => j !== d.at), `curve:${channel}:remove`);
      setFocus(null);
      return;
    }
    d.points = moved(d.at, x, y, d.points);
    onChange(d.points, d.tag);
  };
  const up = () => { drag.current = null; };
  const key = (i: number) => (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const [x, y] = points[i]!;
    const to = e.key === 'ArrowUp' ? [x, y + step] : e.key === 'ArrowDown' ? [x, y - step] : e.key === 'ArrowLeft' ? [x - step, y] : e.key === 'ArrowRight' ? [x + step, y] : null;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); remove(i); return; }
    if (!to) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(moved(i, to[0]!, to[1]!), `curve:${channel}:keys:${i}`);
  };
  const path = Array.from({ length: 65 }, (_, i) => { const x = i / 64; return `${i ? 'L' : 'M'}${(x * 100).toFixed(2)} ${((1 - curveAt(points, x)) * 100).toFixed(2)}`; }).join(' ');
  return (
    <svg ref={box} className="photo-curve" data-channel={channel} viewBox="0 0 100 100" role="group" aria-label={`${CHANNEL_NAMES[channel]} curve`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onDoubleClick={(e) => { const [x, y] = where(e); const b = box.current!.getBoundingClientRect(); remove(points.findIndex(([px, py]) => Math.hypot((px - x) * b.width, (py - y) * b.height) < 9)); }}>
      <path className="photo-curve-grid" d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100" />
      <path className="photo-curve-base" d="M0 100L100 0" />
      <path className="photo-curve-line" d={path} />
      {points.map(([x, y], i) => (
        <circle key={i} className="photo-curve-point" cx={x * 100} cy={(1 - y) * 100} r={focus === i ? 3.4 : 2.6} tabIndex={0}
          role="img" aria-label={`Point ${i + 1}: in ${Math.round(x * 100)}%, out ${Math.round(y * 100)}%`}
          onFocus={() => setFocus(i)} onBlur={() => setFocus((f) => (f === i ? null : f))} onKeyDown={key(i)} />
      ))}
    </svg>
  );
}

/** One part of the Adjust panel, as Photos shows them: a heading that folds it away, and a reset once it is changed. */
function Section({ name, open, changed, onToggle, onReset, children }: { name: string; open: boolean; changed: boolean; onToggle: () => void; onReset: () => void; children: ReactNode }) {
  const id = `photo-section-${name.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <div className="photo-group" data-open={open || undefined}>
      <div className="photo-group-head">
        <button type="button" className="photo-group-toggle" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <svg className="photo-group-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 5l5 5-5 5" /></svg>
          <span>{name}</span>
          {!open && changed && <span className="photo-group-dot" aria-label="changed" />}
        </button>
        {changed && <button type="button" className="photo-group-reset" aria-label={`Reset ${name}`} title={`Reset ${name}`} onClick={onReset}>Reset</button>}
      </div>
      {open && <div id={id} className="photo-group-body" role="group" aria-label={name}>{children}</div>}
    </div>
  );
}

const AREA_NAMES: Record<AreaKind, string> = { all: 'All of the photo', subject: 'The subject', sky: 'The sky', below: 'Below a line', above: 'Above a line', ellipse: 'Inside an ellipse', brush: 'Where you paint' };
type Tab = 'adjust' | 'filters' | 'crop' | 'retouch' | 'fill';
/** Photo's tabs in the top bar (View is the shell's): Library over an album, Edit over a photo, and Export (making
 * things from photos: a slideshow, a print, an HDR or a panorama) beside either. */
const LIBRARY_TAB = { id: 'library', label: 'Library', key: 'L' } as const;
const EDIT_TAB = { id: 'edit', label: 'Edit', key: 'E' } as const;
const OUTPUT_TAB = { id: 'export', label: 'Export', key: 'X' } as const;
function PhotoTabs({ first }: { first: typeof LIBRARY_TAB | typeof EDIT_TAB }) {
  useToolbarTabs(useMemo(() => [first, OUTPUT_TAB], [first]));
  return null;
}
/** The Export tab's tools: the same commands as the Photo menu, as buttons. */
function OutputTools({ entries, exporting }: { entries: readonly MenuEntry[]; exporting?: { label: string; title: string; disabled: boolean; run: () => void } | undefined }) {
  return (
    <>
    {exporting && (
      <ToolbarControls label="Save a copy" tab={OUTPUT_TAB.id}>
        <button type="button" className="strip-btn bar-text-btn" disabled={exporting.disabled} title={exporting.title} onClick={exporting.run}>{exporting.label}</button>
      </ToolbarControls>
    )}
    <ToolbarControls label="Make" tab={OUTPUT_TAB.id}>
      {entries.map((e) => (
        <ToolbarItem key={e.label}>
          <button type="button" className="strip-btn bar-text-btn" disabled={e.disabled} title={e.keys ? `${e.label} (${e.keys})` : e.label} onClick={() => e.run?.()}>{e.label}</button>
        </ToolbarItem>
      ))}
    </ToolbarControls>
    </>
  );
}

const TABS: readonly { id: Tab; name: string }[] = [{ id: 'adjust', name: 'Adjust' }, { id: 'filters', name: 'Filters' }, { id: 'crop', name: 'Crop' }, { id: 'retouch', name: 'Retouch' }, { id: 'fill', name: 'Fill' }];
const TAB_LABELS: Record<Tab, string> = { adjust: 'Adjustments', filters: 'Filters', crop: 'Crop', retouch: 'Retouch', fill: 'Fill' };

/** The open photo: the album's grid, or one photo with Adjust, Filters and Crop beside it, and Mobius's change to keep. */
/** `working`: Mobius's turn is still running, so its change shows as it lands and Keep and Discard wait for the end. */
export function PhotoEditor({ photos, review, working = false, changed, listPanels = [], onEditInPaint }: { photos: PhotosState; review?: { conversation: string } | null; working?: boolean; /** Edit in Paint: the photo as it shows (edits and all), full size, for a new Paint picture. */ onEditInPaint?: (pixels: HTMLCanvasElement, source: string | undefined, name: string) => Promise<unknown> | void; /** Photos Mobius edited, waiting for Keep. */ changed?: ReadonlySet<string>; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[] }) {
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const files = [...e.dataTransfer.files].filter(photoFile);
    const album = photos.album ?? photos.albums[0]?.name;
    if (files.length) void (album ? photos.addFiles(album, files) : addToFirstAlbum(photos, files));
  };
  const one = useOneBar();
  if (!photos.available) return <PanelLayout app="photo" panels={listPanels}><section className="photo-page empty" aria-label="Photo"><EmptyState app="photo" title="Photo is not available here" /></section></PanelLayout>;
  if (photos.browsing || !photos.open) return <PanelLayout app="photo" panels={listPanels}><PhotoGrid photos={photos} onDrop={onDrop} changed={changed} /></PanelLayout>;
  // Filmstrip (bottom dock, shown): the album's photos in a row under the open one, to step through them.
  const filmstrip: PanelSpec = { id: 'filmstrip', name: 'Filmstrip', dock: 'bottom', shown: true, size: 112, render: () => <Filmstrip photos={photos} changed={changed} /> };
  // One photo open is Photo's studio layout (docs/design/layout-families.md): the album list steps aside so the
  // picture has the room, and comes back with the album. Shown again here, it stays shown for editing.
  // In the new look the left panel is there anyway, with what is open, so the albums stay in it.
  const aside = one ? listPanels : listPanels.map((p) => ({ ...p, shown: false }));
  return <PanelLayout app="photo" mode="edit" panels={[...aside, filmstrip]}><PhotoView photos={photos} {...(onEditInPaint ? { onEditInPaint } : {})} review={review} working={working} onDrop={onDrop} /></PanelLayout>;
}

/** The open photo's album as a row of small pictures; the open one is marked, and a click opens another. */
function Filmstrip({ photos, changed }: { photos: PhotosState; changed?: ReadonlySet<string> | undefined }) {
  const everything = spansLibrary(photos.album);
  const album = everything ? { name: albumTitle(photos.album) } : photos.albums.find((a) => a.photos.some((p) => p.path === photos.open?.path)) ?? photos.albums.find((a) => a.name === photos.album) ?? null;
  const list = photos.photosIn(everything ? photos.album : album?.name ?? null);
  const thumb = useThumbs(photos.read, list);
  const strip = useRef<HTMLUListElement>(null);
  // The open photo scrolls into view when it changes.
  useEffect(() => { strip.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [photos.open?.path]);
  if (!album) return null;
  return (
    <ul ref={strip} className="photo-filmstrip" role="list" aria-label={`${album.name}, one after another`}>
      {list.map((p) => {
        const src = thumb(p);
        return (
          <li key={p.path}>
            <button type="button" className="photo-film" aria-label={p.name} title={p.name} aria-current={photos.open?.path === p.path ? 'true' : undefined} data-proposed={changed?.has(p.path) || undefined} onClick={() => void photos.openPhoto(p.path)}>
              {src ? <img src={src} alt="" draggable={false} /> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function PhotoView({ photos, review, working, onDrop, onEditInPaint }: { photos: PhotosState; review?: { conversation: string } | null; working: boolean; onDrop: (e: DragEvent) => void; onEditInPaint?: (pixels: HTMLCanvasElement, source: string | undefined, name: string) => Promise<unknown> | void }) {
  const shown = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [placed, setPlaced] = useState<ReadonlyMap<string, HTMLImageElement>>(new Map());
  // Show original: held from the toolbar or with M; it lets go on blur and when the window hides, so it never sticks.
  const hold = useHold('m', true, HOLD_ALSO);
  const before = hold.held;
  // Compare (Y, as Lightroom's Before/After): the photo before its adjustments on the left of a line, after on the right.
  const [comparing, setComparing] = useState(false);
  const [split, setSplit] = useState(0.5);
  const beforeCanvas = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState('');
  // The toolbar's Adjust, Filters and Crop bring the right panel's Adjust tab forward, opening the panel if it is shut.
  const one = useOneBar();
  const [exportOpen, setExportOpen] = useState(false);
  const [choosingCopy, setChoosingCopy] = useState(false);
  const showPanel = useShowPanelTab();
  const [tab, setTab] = useState<Tab>('adjust');
  const [aspect, setAspect] = useState<AspectId>('free');
  const [zoomed, setZoomed] = useState(false);
  const [bins, setBins] = useState<number[][]>([]);
  // Clipping warnings (J, as in Lightroom) and the white-balance eyedropper.
  const [clip, setClip] = useState(false);
  const [clipped, setClipped] = useState({ high: 0, low: 0 });
  const clipCanvas = useRef<HTMLCanvasElement>(null);
  const [picking, setPicking] = useState(false);
  const [tiles, setTiles] = useState<Record<string, string>>({});
  // The Adjust sections folded away, kept for every photo.
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => { try { return new Set(JSON.parse(window.localStorage.getItem(GROUPS_KEY) ?? '[]') as string[]); } catch { return new Set(); } });
  const toggleSection = (name: string) => setClosed((cur) => {
    const next = new Set(cur);
    if (next.has(name)) next.delete(name); else next.add(name);
    try { window.localStorage.setItem(GROUPS_KEY, JSON.stringify([...next])); } catch { /* Not kept. */ }
    return next;
  });
  const { open, edits } = photos;
  // The snapshot whose name is being typed in Snapshots (a new one at once, as Lightroom asks for its name).
  const [naming, setNaming] = useState<number | null>(null);
  useEffect(() => setNaming(null), [open?.path]);
  const snapshot = () => { if ((edits.snapshots?.length ?? 0) >= MAX_SNAPSHOTS) return; photos.change(takeSnapshot(edits, '', Date.now())); setNaming(edits.snapshots?.length ?? 0); showPanel('snapshots'); };
  const geometry = edits.geometry ?? plainGeometry();
  const albumName = open?.path.split('/')[0] ?? '';
  // The pictures placed over this photo, read from its album as they are added.
  const placedFiles = [...new Set((edits.images ?? []).map((p) => p.file))].sort().join('|');
  useEffect(() => {
    let live = true;
    if (!placedFiles) { setPlaced(new Map()); return; }
    void placedFor(edits, albumName, photos.read).then((m) => { if (live) setPlaced(m); });
    return () => { live = false; };
  }, [placedFiles, albumName]); // eslint-disable-line react-hooks/exhaustive-deps
  const cropping = tab === 'crop';
  const retouching = tab === 'retouch';
  // The Retouch brush's size: its radius as a thousandth of the photo's longer side.
  const [brush, setBrush] = useState(20);
  // The adjustment brush: its radius (thousandths of the picture's longer side), softness and strength (percent),
  // whether it erases, and whether the painted part is shown tinted over the photo.
  const [paint, setPaint] = useState({ size: 40, soft: 50, amount: 100, erase: false, show: true });
  // The colour mixer's band being changed, kept as the person moves between layers.
  const [band, setBand] = useState<Band>('blue');
  // The tone curve's channel being changed.
  const [channel, setChannel] = useState<Channel>('rgb');

  // The picture, read once per photo.
  useEffect(() => {
    if (!open) { setImg(null); return; }
    let live = true;
    setZoomed(false);
    loadImage(open.dataUrl).then((i) => {
      if (!live) return;
      setImg(i);
      const small = render(i, 400, null);
      const ctx = small.getContext('2d')!;
      photos.setDescribed(describePixels(ctx.getImageData(0, 0, small.width, small.height).data, i.naturalWidth, i.naturalHeight).replace(/^\d+ × \d+/, `${i.naturalWidth} × ${i.naturalHeight}`));
    }, (e: Error) => photos.setMessage(e.message));
    return () => { live = false; };
  }, [open?.dataUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  // Redrawn as the edits change, at most once a frame; while cropping, the whole picture shows with the box over it.
  useEffect(() => {
    if (!img || !shown.current) return;
    const id = requestAnimationFrame(() => {
      const c = render(img, PREVIEW_MAX, before ? null : edits, cropping, placed);
      const target = shown.current;
      if (!target) return;
      target.width = c.width;
      target.height = c.height;
      target.getContext('2d')!.drawImage(c, 0, 0);
      // The before side: the same crop, turn and spots, with no adjustments or placed pictures.
      const was = beforeCanvas.current;
      if (was && comparing && !before && !cropping) {
        const b = render(img, PREVIEW_MAX, { ...edits, adjustments: [], images: [] }, false);
        was.width = b.width; was.height = b.height;
        was.getContext('2d')!.drawImage(b, 0, 0);
      }
      // Clipping warnings: what is blown to white or crushed to black, shown over the picture.
      const over = clipCanvas.current;
      if (over && clip && !cropping) {
        const found = clipping(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
        over.width = c.width; over.height = c.height;
        const octx = over.getContext('2d')!;
        const out = octx.createImageData(c.width, c.height);
        out.data.set(found.overlay);
        octx.putImageData(out, 0, 0);
        setClipped({ high: found.high, low: found.low });
      }
      if (!cropping) {
        const small = document.createElement('canvas');
        const k = Math.min(1, 200 / Math.max(c.width, c.height));
        small.width = Math.max(1, Math.round(c.width * k)); small.height = Math.max(1, Math.round(c.height * k));
        const sctx = small.getContext('2d', { willReadFrequently: true })!;
        sctx.drawImage(c, 0, 0, small.width, small.height);
        setBins(channelHistogram(sctx.getImageData(0, 0, small.width, small.height).data));
      }
    });
    return () => cancelAnimationFrame(id);
  }, [img, edits, before, cropping, placed, clip, comparing]); // eslint-disable-line react-hooks/exhaustive-deps

  // The filters, each shown on a small copy of the photo as it is now.
  useEffect(() => {
    if (tab !== 'filters' || !img) return;
    const id = window.setTimeout(() => {
      const out: Record<string, string> = { original: render(img, 150, withFilter(edits, null)).toDataURL('image/jpeg', 0.8) };
      for (const f of FILTERS) out[f.id] = render(img, 150, withFilter(edits, f.id)).toDataURL('image/jpeg', 0.8);
      for (const l of photos.looks) out[`look:${l.file}`] = render(img, 150, withLook(edits, l)).toDataURL('image/jpeg', 0.8);
      setTiles(out);
    }, 60);
    return () => window.clearTimeout(id);
  }, [tab, img, photos.looks, edits.geometry, edits.adjustments.filter((a) => a.id !== FILTER_ID).map((a) => JSON.stringify(a)).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  // What the agent's last turn changed in these edits.
  const file = open ? `photos/${editsPathFor(open.path)}` : null;
  const [kept, setKept] = useState(false);
  const [was, setWas] = useState<PhotoEdits | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const check = async () => {
      // While the turn runs, the last turn may still be one already kept: this one is not kept yet.
      if (!review || working) { setKept(false); return; }
      const last = await window.mobius.changes?.lastTurn(review.conversation).catch(() => null);
      const id = last && 'checkpoint' in last ? turnId(review.conversation, last.checkpoint) : null;
      if (live) setKept(id !== null && keptTurns('photo').includes(id));
    };
    void check();
    window.addEventListener(KEPT_EVENT, check);
    return () => { live = false; window.removeEventListener(KEPT_EVENT, check); };
  }, [review?.conversation, file, open?.base, working]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each call of a running turn that changes these edits reads what they were before the turn again.
  const [asked, setAsked] = useState(0);
  useTurnFileChanged(review?.conversation ?? null, file, () => setAsked((n) => n + 1));
  useEffect(() => {
    if (!review || kept || !file) { setWas(undefined); return; }
    return readBefore(review.conversation, file, (text) => setWas(parseEdits(text)));
  }, [review?.conversation, kept, file, open?.base, asked]); // eslint-disable-line react-hooks/exhaustive-deps
  // Keywords on the library's photos, to suggest for this one.
  const libraryPeople = useMemo(() => keywordsIn(photos.albums.flatMap((a) => a.photos).map((p) => ({ keywords: p.people }))).sort((a, b) => b.count - a.count).map((k) => k.keyword), [photos.albums]);
  /** Looks for faces in the open photo as it came (at most 640 on its long side), keeping names where faces were named. */
  const findPeople = async () => {
    if (!img || !open) return;
    const s = Math.min(1, 640 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]!; rgb[j + 1] = rgba[i + 1]!; rgb[j + 2] = rgba[i + 2]!; }
    const found = await photos.findFaces(toBase64(rgb), w, h);
    if (found) await photos.mark(open.path, { people: mergeFaces(edits.people ?? [], found) });
  };
  const libraryKeywords = useMemo(() => keywordsIn(photos.albums.flatMap((a) => a.photos)).sort((a, b) => b.count - a.count).map((k) => k.keyword), [photos.albums]);
  // The base layer's thumbnail: the photo as it came, which no edit changes.
  const baseThumb = useMemo(() => (img ? render(img, 48, null).toDataURL('image/jpeg', 0.8) : null), [img]);
  const changed = useMemo(() => {
    if (!was) return new Set<string>();
    const old = new Map(was.adjustments.map((a) => [a.id, JSON.stringify(a)]));
    const out = new Set(edits.adjustments.filter((a) => old.get(a.id) !== JSON.stringify(a)).map((a) => a.id));
    if (was.adjustments.some((a) => !edits.adjustments.some((b) => b.id === a.id))) out.add('(removed)');
    if (JSON.stringify(was.geometry ?? null) !== JSON.stringify(edits.geometry ?? null)) out.add('(crop)');
    if (JSON.stringify(was.retouch ?? null) !== JSON.stringify(edits.retouch ?? null)) out.add('(retouch)');
    const oldImages = new Map((was.images ?? []).map((p) => [p.id, JSON.stringify(p)]));
    for (const p of edits.images ?? []) if (oldImages.get(p.id) !== JSON.stringify(p)) out.add(p.id);
    if ((was.images ?? []).some((p) => !edits.images?.some((q) => q.id === p.id))) out.add('(removed)');
    return out;
  }, [was, edits]);
  const keep = async () => {
    if (!review) return;
    const last = await window.mobius.changes?.lastTurn(review.conversation).catch(() => null);
    const id = last && 'checkpoint' in last ? turnId(review.conversation, last.checkpoint) : null;
    if (id) keepTurn(id, 'photo');
    setKept(true);
  };
  const discard = async () => {
    if (!review || !file) return;
    await discardFiles(review.conversation, [file]);
    await photos.reload();
  };

  const sel = edits.adjustments.find((a) => a.id === photos.selected) ?? null;
  // Pictures placed over the photo: the one picked, changed the way adjustments are.
  const images = edits.images ?? [];
  const pick = images.find((p) => p.id === photos.selected) ?? null;
  const setPicked = (tag: string, fn: (p: Placed) => void) => {
    if (!pick) return;
    const next = structuredClone(edits);
    const p = next.images?.find((x) => x.id === pick.id);
    if (p) fn(p);
    photos.change(next, `${tag}:${pick.id}`);
  };
  const addPicture = (file: string) => {
    if (!placeableFile(file) || images.length >= MAX_IMAGES) return;
    const used = new Set([...edits.adjustments.map((a) => a.id), ...images.map((p) => p.id)]);
    let n = images.length + 1;
    while (used.has(`i${n}`)) n++;
    const p = newPlaced(`i${n}`, file);
    photos.change({ ...edits, images: [...images, p] });
    photos.setSelected(p.id);
  };
  const removePicture = (id: string) => {
    const { images: _all, ...rest } = edits;
    const left = images.filter((p) => p.id !== id);
    photos.change(left.length > 0 ? { ...rest, images: left } : rest);
    if (photos.selected === id) photos.setSelected(left[left.length - 1]?.id ?? null);
  };
  // The other pictures in the album, which can be placed over this one.
  const others = (photos.albums.find((a) => a.name === albumName)?.photos ?? []).filter((p) => p.path !== open?.path && !p.copy && placeableFile(p.name));
  // Where the picked picture sits on the photo as shown, as shares of its width and height.
  const pictureAspect = img ? (() => { const [fw, fh] = turnedSize(img.naturalWidth, img.naturalHeight, geometry.turns); return (fw * geometry.crop.w) / (fh * geometry.crop.h); })() : 1;
  const pickBox = pick ? (() => {
    const pic = placed.get(pick.file);
    const [w, h] = placedSize(pick, 1, 1 / pictureAspect, pic?.naturalWidth ?? 1, pic?.naturalHeight ?? 1);
    return { w, h: h * pictureAspect };
  })() : null;
  const moving = useRef<{ how: 'move' | 'size'; x: number; y: number; start: Placed; w: number; h: number } | null>(null);
  const placeDown = (how: 'move' | 'size') => (e: ReactPointerEvent) => {
    if (e.button !== 0 || !pick) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const box = frame.current?.getBoundingClientRect();
    moving.current = { how, x: e.clientX, y: e.clientY, start: { ...pick }, w: box?.width ?? 1, h: box?.height ?? 1 };
  };
  const placeMove = (e: ReactPointerEvent) => {
    const m = moving.current;
    if (!m) return;
    const dx = (e.clientX - m.x) / m.w, dy = (e.clientY - m.y) / m.h;
    const r4 = (n: number) => Math.round(n * 10000) / 10000;
    if (m.how === 'move') setPicked(`place:${m.x}:${m.y}`, (p) => { p.x = r4(Math.min(2, Math.max(-1, m.start.x + dx))); p.y = r4(Math.min(2, Math.max(-1, m.start.y + dy))); });
    else setPicked(`size:${m.x}:${m.y}`, (p) => { p.w = r4(Math.min(4, Math.max(0.01, m.start.w + dx * 2))); });
  };
  const placeUp = () => { moving.current = null; };
  const nudgePicture = (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : e.key === 'ArrowDown' ? [0, step] : null;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); if (pick) removePicture(pick.id); return; }
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    setPicked('place:keys', (p) => { p.x = Math.round((p.x + d[0]!) * 1000) / 1000; p.y = Math.round((p.y + d[1]!) * 1000) / 1000; });
  };
  const set = (tag: string, fn: (a: Adjustment) => void) => {
    if (!sel) return;
    const next = structuredClone(edits);
    const a = next.adjustments.find((x) => x.id === sel.id);
    if (a) fn(a);
    photos.change(next, `${tag}:${sel.id}`);
  };
  // Painting a brush area: the stroke being drawn is kept here, so each move adds to it even before the edits it
  // made last have come back.
  const painting = sel?.area.kind === 'brush' && tab === 'adjust' && !before;
  const stroke = useRef<{ at: number; id: string; s: Stroke; x: number; y: number } | null>(null);
  const brushRing = useRef<HTMLSpanElement>(null);
  const maskCanvas = useRef<HTMLCanvasElement>(null);
  const strokesKey = painting && paint.show ? JSON.stringify(sel!.area.strokes) : '';
  useEffect(() => {
    const c = maskCanvas.current;
    const pic = shown.current;
    if (!c || !pic || !strokesKey || !sel) return;
    const id = requestAnimationFrame(() => drawMask(c, pic, (w, h) => brushMask(sel.area.strokes, w, h)));
    return () => cancelAnimationFrame(id);
  }, [strokesKey, img, geometry.crop.w, geometry.crop.h, geometry.turns]); // eslint-disable-line react-hooks/exhaustive-deps
  // A found subject or sky: shown tinted over the picture while it is chosen, as the brush's strokes are.
  const found = sel && isFound(sel.area.kind) && tab === 'adjust' && !before && !cropping ? sel.area : null;
  const foundCanvas = useRef<HTMLCanvasElement>(null);
  const foundKey = found?.grid && paint.show ? `${found.kind}:${found.grid.w}x${found.grid.h}:${found.invert}:${found.grid.data.reduce((n, v, i) => (n + v * (i + 1)) % 1000003, 0)}` : '';
  useEffect(() => {
    const c = foundCanvas.current;
    const pic = shown.current;
    if (!c || !pic || !foundKey || !found?.grid) return;
    const grid = found.grid, invert = found.invert;
    const id = requestAnimationFrame(() => drawMask(c, pic, (w, h) => { const m = gridMask(grid, w, h); return invert ? m.map((v) => 1 - v) : m; }));
    return () => cancelAnimationFrame(id);
  }, [foundKey, img, geometry.crop.w, geometry.crop.h, geometry.turns]); // eslint-disable-line react-hooks/exhaustive-deps
  const [finding, setFinding] = useState<'subject' | 'sky' | null>(null);
  /** Finds the subject or the sky in the picture as cropped and retouched, before any adjustment, and makes it where the
   * chosen adjustment applies. */
  const findArea = async (kind: 'subject' | 'sky') => {
    if (!img || !sel) return;
    const id = sel.id;
    setFinding(kind);
    try {
      const pic = render(img, 320, { ...edits, adjustments: [] });
      const { width: w, height: h } = pic;
      const rgba = pic.getContext('2d')!.getImageData(0, 0, w, h).data;
      let mask: Uint8Array | null;
      if (kind === 'sky') mask = skyMask(rgba, w, h);
      else {
        const rgb = new Uint8Array(w * h * 3);
        for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]!; rgb[j + 1] = rgba[i + 1]!; rgb[j + 2] = rgba[i + 2]!; }
        const got = await photos.findSubject(toBase64(rgb), w, h);
        mask = got ? base64ToBytes(got) : null;
        if (mask && mask.length !== w * h) mask = null;
      }
      if (!mask) return;
      const grid: MaskGrid = toGrid(mask, w, h);
      const next = structuredClone(edits);
      const a = next.adjustments.find((x) => x.id === id);
      if (!a) return;
      a.area.kind = kind;
      a.area.grid = grid;
      photos.change(next, `area:${id}`);
    } finally { setFinding(null); }
  };
  /** The eyedropper's click: the colour there, as it comes to the chosen adjustment, made grey by its Warmth and Tint. */
  const pickNeutral = (e: ReactMouseEvent) => {
    setPicking(false);
    if (!img || !sel) return;
    const box = e.currentTarget.getBoundingClientRect();
    const u = (e.clientX - box.left) / box.width, v = (e.clientY - box.top) / box.height;
    const at = edits.adjustments.findIndex((a) => a.id === sel.id);
    const pic = render(img, 800, { ...edits, adjustments: edits.adjustments.slice(0, Math.max(0, at)) });
    const data = pic.getContext('2d')!.getImageData(0, 0, pic.width, pic.height).data;
    const [r, g, b] = averageAround(data, pic.width, pic.height, u * (pic.width - 1), v * (pic.height - 1), 2);
    const { warmth, tint } = neutralBalance(r, g, b, sel);
    set('balance', (a) => { a.warmth = warmth; a.tint = tint; });
  };
  const brushAt = (e: ReactPointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const u = (e.clientX - box.left) / box.width, v = (e.clientY - box.top) / box.height;
    const ring = brushRing.current;
    if (ring) {
      const d = (paint.size / 1000) * Math.max(box.width, box.height) * 2;
      Object.assign(ring.style, { left: `${e.clientX - box.left - d / 2}px`, top: `${e.clientY - box.top - d / 2}px`, width: `${d}px`, height: `${d}px`, display: 'block' });
    }
    return { u: Math.min(1.5, Math.max(-0.5, u)), v: Math.min(1.5, Math.max(-0.5, v)), long: Math.max(box.width, box.height), box };
  };
  const round4 = (n: number) => Math.round(n * 10000) / 10000;
  const putStroke = () => {
    const d = stroke.current;
    if (!d) return;
    set(`brush:${d.at}`, (a) => { a.area.strokes[d.at] = { ...d.s, points: [...d.s.points] }; });
  };
  const brushDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 || !sel || sel.area.strokes.length >= MAX_STROKES) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { u, v, box } = brushAt(e);
    const erase = paint.erase !== e.altKey;
    const s: Stroke = { r: paint.size / 1000, soft: paint.soft / 100, amount: paint.amount / 100, ...(erase ? { erase: true as const } : {}), points: [round4(u), round4(v)] };
    stroke.current = { at: sel.area.strokes.length, id: sel.id, s, x: u * box.width, y: v * box.height };
    putStroke();
  };
  const brushMove = (e: ReactPointerEvent) => {
    const { u, v, long, box } = brushAt(e);
    const d = stroke.current;
    if (!d || d.id !== sel?.id || d.s.points.length >= MAX_POINTS * 2) return;
    // A point each time the brush has moved a quarter of its radius, so a stroke stays small on disk.
    const x = u * box.width, y = v * box.height;
    if (Math.hypot(x - d.x, y - d.y) < Math.max(1, (d.s.r * long) / 4)) return;
    d.x = x; d.y = y;
    d.s.points.push(round4(u), round4(v));
    putStroke();
  };
  const brushUp = () => { stroke.current = null; };
  // Generative fill: paint over a part, say what goes there, and the image model chosen in Settings fills it. Its
  // picture is kept beside the photo and placed over it as a layer, dashed until it is kept.
  const filling = tab === 'fill' && !before;
  const [fillStrokes, setFillStrokes] = useState<Stroke[]>([]);
  const [fillPrompt, setFillPrompt] = useState('');
  const [fillBusy, setFillBusy] = useState(false);
  const [fillMade, setFillMade] = useState<{ id: string; file: string; photo: string } | null>(null);
  const fillStroke = useRef<{ s: Stroke; x: number; y: number } | null>(null);
  const fillCanvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { setFillStrokes([]); setFillMade(null); }, [open?.path]);
  const fillKey = filling ? JSON.stringify(fillStrokes) : '';
  useEffect(() => {
    const c = fillCanvas.current, pic = shown.current;
    if (!c || !pic || !fillKey) return;
    const id = requestAnimationFrame(() => drawMask(c, pic, (w, h) => brushMask(fillStrokes, w, h)));
    return () => cancelAnimationFrame(id);
  }, [fillKey, img, geometry.crop.w, geometry.crop.h, geometry.turns]); // eslint-disable-line react-hooks/exhaustive-deps
  const fillDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 || fillBusy || fillMade || fillStrokes.length >= MAX_STROKES) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { u, v, box } = brushAt(e);
    const erase = paint.erase !== e.altKey;
    const s: Stroke = { r: paint.size / 1000, soft: 0.3, amount: 1, ...(erase ? { erase: true as const } : {}), points: [round4(u), round4(v)] };
    fillStroke.current = { s, x: u * box.width, y: v * box.height };
    setFillStrokes((all) => [...all, { ...s, points: [...s.points] }]);
  };
  const fillMove = (e: ReactPointerEvent) => {
    const { u, v, long, box } = brushAt(e);
    const d = fillStroke.current;
    if (!d || d.s.points.length >= MAX_POINTS * 2) return;
    const x = u * box.width, y = v * box.height;
    if (Math.hypot(x - d.x, y - d.y) < Math.max(1, (d.s.r * long) / 4)) return;
    d.x = x; d.y = y;
    d.s.points.push(round4(u), round4(v));
    setFillStrokes((all) => [...all.slice(0, -1), { ...d.s, points: [...d.s.points] }]);
  };
  const fillUp = () => { fillStroke.current = null; };
  const painted = fillStrokes.some((s) => !s.erase);
  /** Takes a fill off the photo and puts its picture in Recently Deleted. */
  const dropFill = async (made: { id: string; file: string; photo: string }, from: PhotoEdits) => {
    const { images: _all, ...rest } = from;
    const left = (from.images ?? []).filter((p) => p.id !== made.id);
    photos.change(left.length > 0 ? { ...rest, images: left } : rest);
    if (photos.selected === made.id) photos.setSelected(null);
    const where = `${made.photo.split('/')[0]}/${made.file}`;
    PLACED.delete(where);
    await photos.deleteLayer(where);
    return left.length > 0 ? { ...rest, images: left } : rest;
  };
  const runFill = async (start: PhotoEdits) => {
    if (!img || !open || !painted || fillBusy) return;
    setFillBusy(true);
    setBusy('Filling…');
    try {
      const pic = render(img, FILL_MAX, start, false, await placedFor(start, albumName, photos.read));
      const w = pic.width, h = pic.height;
      const mask = brushMask(fillStrokes, w, h);
      const { clear, marked } = fillMasks(mask);
      const data = await photos.fill(pngOf(pic.getContext('2d')!.getImageData(0, 0, w, h).data, w, h), pngOf(clear, w, h), pngOf(marked, w, h), fillPrompt.trim());
      if (!data) return;
      const made = await loadImage(`data:image/png;base64,${data}`);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(made, 0, 0, w, h);
      const px = ctx.getImageData(0, 0, w, h);
      keepMasked(px.data, mask);
      const file = await photos.addLayer(fillFileName(open.path), pngOf(px.data, w, h));
      if (!file) return;
      const used = new Set([...start.adjustments.map((a) => a.id), ...(start.images ?? []).map((p) => p.id)]);
      let n = (start.images?.length ?? 0) + 1;
      while (used.has(`i${n}`)) n++;
      const layer = fillLayer(`i${n}`, file, fillPrompt);
      photos.change({ ...start, images: [...(start.images ?? []), layer] });
      photos.setSelected(layer.id);
      setFillMade({ id: layer.id, file, photo: open.path });
    } catch (e) {
      photos.setMessage(e instanceof Error ? e.message : 'The fill could not be made.');
    } finally {
      setFillBusy(false);
      setBusy('');
    }
  };
  const keepFill = () => { setFillMade(null); setFillStrokes([]); setFillPrompt(''); };
  const discardFill = async () => { if (fillMade) { const made = fillMade; setFillMade(null); await dropFill(made, edits); } };
  const anotherFill = async () => { if (!fillMade) return; const made = fillMade; setFillMade(null); await runFill(await dropFill(made, edits)); };
  const setGeometry = (next: Geometry, tag = '') => photos.change({ ...edits, geometry: isPlain(next) ? undefined : next }, tag);
  // Lens corrections and transform, kept beside the geometry (none when they change nothing).
  const lens = edits.lens ?? plainLens();
  const setLens = (key: keyof Lens, v: number) => { const next = { ...lens, [key]: v }; photos.change({ ...edits, lens: isPlainLens(next) ? undefined : next }, `slider:lens-${key}`); };
  const rotate = () => setGeometry({ ...geometry, turns: ((geometry.turns + 1) % 4) as Geometry['turns'], crop: turnedCrop(geometry.crop) });
  const add = () => {
    const used = new Set(edits.adjustments.map((a) => a.id));
    let n = edits.adjustments.filter((a) => a.id !== FILTER_ID && a.id !== 'auto').length + 1;
    while (used.has(`a${n}`)) n++;
    const a = blankAdjustment(`a${n}`, `Adjustment ${n}`);
    photos.change({ ...edits, adjustments: [...edits.adjustments, a] });
    photos.setSelected(a.id);
  };
  const remove = (id: string) => {
    const rest = edits.adjustments.filter((a) => a.id !== id);
    photos.change({ ...edits, adjustments: rest });
    if (photos.selected === id) photos.setSelected(rest[rest.length - 1]?.id ?? null);
  };
  const auto = edits.adjustments.find((a) => a.id === 'auto');
  const toggleAuto = () => {
    if (auto) { remove('auto'); return; }
    if (!img) return;
    const small = render(img, 300, { version: 1, adjustments: [], geometry: edits.geometry });
    const amounts = autoAmounts(small.getContext('2d')!.getImageData(0, 0, small.width, small.height).data);
    const a = { ...blankAdjustment('auto', 'Auto'), ...amounts };
    const at = edits.adjustments[0]?.id === FILTER_ID ? 1 : 0;
    photos.change({ ...edits, adjustments: [...edits.adjustments.slice(0, at), a, ...edits.adjustments.slice(at)] });
    photos.setSelected('auto');
  };
  // The basic sliders, shown when no layer is picked: they work on the photo straight away, through one "Basic" layer
  // made on the first move (and left unpicked, so the sliders stay put while they are dragged).
  const basic = edits.adjustments.find((a) => a.id === 'basic');
  const setBasic = (k: 'exposure' | 'contrast' | 'warmth', v: number) => {
    const next = structuredClone(edits);
    let a = next.adjustments.find((x) => x.id === 'basic');
    if (!a) { a = blankAdjustment('basic', 'Basic'); next.adjustments.push(a); }
    a[k] = v;
    photos.change(next, `slider:${k}:basic`);
  };
  // Retouch: a click on the photo fills the spot under it from a patch nearby that Photo picks.
  const spots = edits.retouch ?? [];
  const addSpot = (u: number, v: number) => {
    if (!img || spots.length >= MAX_SPOTS) return;
    // Clicked on the picture as corrected for its lens; kept on the photo as it came, where it is cleaned.
    const [cx, cy] = toSource(geometry, img.naturalWidth, img.naturalHeight, u, v);
    const [x, y] = lensToPhoto(edits.lens, img.naturalWidth, img.naturalHeight, cx, cy);
    if (x < 0 || y < 0 || x > 1 || y > 1) return;
    // The patch is found on a copy no bigger than the preview, with the spots so far already filled.
    const k = Math.min(1, PREVIEW_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const src = retouched(img, w, h, spots);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(src, 0, 0, w, h);
    const r = brush / 1000;
    const [sx, sy] = pickSource(ctx.getImageData(0, 0, w, h).data, w, h, x * (w - 1), y * (h - 1), Math.max(1, r * Math.max(w, h)));
    const round = (n: number) => Math.round(n * 10000) / 10000;
    photos.change({ ...edits, retouch: [...spots, { x: round(x), y: round(y), r, sx: round(sx / Math.max(1, w - 1)), sy: round(sy / Math.max(1, h - 1)) }] });
  };
  const setSpots = (next: Spot[]) => { const { retouch: _gone, ...rest } = edits; photos.change(next.length > 0 ? { ...rest, retouch: next } : rest); };
  // Where each spot and its patch are on the picture as it is shown, as shares of its width and height.
  const shownSpots = img ? spots.map((p) => {
    const shown = (x: number, y: number) => fromSource(geometry, img.naturalWidth, img.naturalHeight, ...photoToLens(edits.lens, img.naturalWidth, img.naturalHeight, x, y));
    const [u, v] = shown(p.x, p.y);
    const [su, sv] = shown(p.sx, p.sy);
    const [fw, fh] = turnedSize(img.naturalWidth, img.naturalHeight, geometry.turns);
    const long = Math.max(img.naturalWidth, img.naturalHeight) * p.r * coverScale(fw, fh, geometry.straighten);
    return { u, v, su, sv, rw: long / (fw * geometry.crop.w), rh: long / (fh * geometry.crop.h) };
  }) : [];
  const copyNow = (parts: CopyPart[]) => { if (parts.length) photos.setCopied(copyEdits(edits, parts)); };
  const pasteNow = () => { if (open && photos.copied) void photos.paste(open.path, photos.copied); };
  // Revert takes off every edit; the photo's stars and flag stay, as they never changed the picture.
  const revert = () => { photos.change(withMarks({ version: 1, adjustments: [], ...(edits.snapshots ? { snapshots: edits.snapshots } : {}) }, { rating: edits.rating, flag: edits.flag, label: edits.label ?? null, keywords: edits.keywords, people: edits.people ?? null })); photos.setSelected(null); };
  const [exportSettings, setExportSettings] = useExportSettings();
  const exportIt = async () => {
    if (!img) return;
    setBusy('Exporting…');
    await new Promise((r) => setTimeout(r, 30));
    const c = render(img, exportMax(exportSettings, EXPORT_MAX), edits, false, await placedFor(edits, albumName, photos.read));
    const { data, ext } = encode(c, exportSettings);
    const where = await photos.exportPicture(data, undefined, ext);
    setBusy(where ? `Saved as ${where.split('/').pop()}` : '');
  };

  // Edit in Paint, as Lightroom's Edit in Photoshop: the photo as it shows, full size, as a new picture in Paint.
  const editInPaint = async () => {
    if (!img || !open || !onEditInPaint) return;
    setBusy('Opening in Paint…');
    await new Promise((r) => setTimeout(r, 30));
    const c = render(img, PAINT_MAX, edits, false, await placedFor(edits, albumName, photos.read));
    await onEditInPaint(c, open.path, (open.path.split('/').pop() ?? 'Photo').replace(/~\d+$/, '').replace(/\.[^.]+$/, ''));
    setBusy('');
  };

  const drawNow = useRef<(max: number) => Promise<HTMLCanvasElement | null>>(async () => null);
  drawNow.current = async (max) => (img ? render(img, max, edits, false, await placedFor(edits, albumName, photos.read)) : null);
  const stampNow = useRef<() => string>(() => '');
  stampNow.current = () => JSON.stringify([open?.path, img?.src.length, edits]);
  const lift = usePhotoLift({
    photo: open?.path ?? null, stamp: useCallback(() => stampNow.current(), []), off: !img || before || cropping || retouching || filling || painting || picking || comparing,
    draw: useCallback((max: number) => drawNow.current(max), []), find: photos.findSubject, say: setBusy,
    onSave: async (png) => { const where = await photos.exportPicture(png, undefined, 'png'); if (where) setBusy(`Saved as ${where.split('/').pop()}`); },
    onCanvas: onEditInPaint && open ? async (pixels) => { await onEditInPaint(pixels, undefined, `${photoName(open.path)} subject`); } : undefined,
  });
  const [photoMenu, setPhotoMenu] = useState<{ x: number; y: number } | null>(null);

  // Stepping through the album, and back to its grid with the thumbnail brought up to date.
  const order = photos.photosIn(photos.album).map((p) => p.path);
  const backTo = albumTitle(photos.album);
  const at = open ? order.indexOf(open.path) : -1;
  // Editing a copy of a photo says so, as Lightroom marks a virtual copy.
  const copyNumber = open ? Number(/~(\d+)$/.exec(open.path)?.[1] ?? 0) : 0;
  const go = useCallback((step: number) => {
    const to = stepTo(order, open?.path ?? null, step);
    if (to && to !== open?.path) void photos.openPhoto(to);
  }, [order.join('|'), open?.path]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = useCallback(() => {
    if (open) forgetThumb(open.path);
    photos.setBrowsing(true);
  }, [open?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keys, as in Photos: arrows step through the album, M holds the original, Escape goes back; undo is per photo.
  const keys = useRef<(e: KeyboardEvent, down: boolean) => void>(() => {});
  keys.current = (e, down) => {
    if (typing(e.target) || e.altKey) return;
    if (!down) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) photos.redo(); else photos.undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); photos.redo(); return; }
    // Copy and paste edits, as Lightroom Classic's Copy Settings and Paste Settings.
    if (mod && e.shiftKey && e.key.toLowerCase() === 'c') { e.preventDefault(); copyNow(copyParts()); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'v') { e.preventDefault(); pasteNow(); return; }
    if (mod && e.key === "'") { e.preventDefault(); if (open) void photos.duplicatePhoto(open.path); return; }
    if (mod) return;
    if (e.key === 'm' || e.key === 'M') return;
    if (e.key === 'Escape' && picking) { e.preventDefault(); setPicking(false); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (cropping || retouching || tab === 'fill') setTab('adjust'); else back(); return; }
    if (cropping) {
      if ((e.key === 'r' || e.key === 'R') && !e.repeat) { e.preventDefault(); rotate(); }
      else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); setTab('adjust'); }
      return;
    }
    // While painting, [ and ] make the brush smaller and bigger, as in Lightroom and Photoshop.
    if ((painting || filling) && (e.key === '[' || e.key === ']')) { e.preventDefault(); setPaint((p) => ({ ...p, size: Math.min(200, Math.max(2, Math.round(p.size * (e.key === ']' ? 1.25 : 0.8)))) })); return; }
    const marks = markKey(e.key);
    // A label's key again takes it off, as in Lightroom.
    if (marks && open) { e.preventDefault(); void photos.mark(open.path, marks.label && marks.label === edits.label ? { label: null } : marks); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    else if (e.key === 'z' || e.key === 'Z') setZoomed((z) => !z);
    else if ((e.key === 'j' || e.key === 'J') && !e.repeat) setClip((on) => !on);
    else if ((e.key === 'y' || e.key === 'Y') && !e.repeat) setComparing((on) => !on);
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keys.current(e, true);
    const up = (e: KeyboardEvent) => keys.current(e, false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    const stopUndo = onCommand('undo', () => photos.undo());
    const stopRedo = onCommand('redo', () => photos.redo());
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); stopUndo(); stopRedo(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The crop box: dragged by its middle, sides and corners, kept to the aspect chosen.
  const drag = useRef<{ handle: Handle; x: number; y: number; start: Geometry['crop'] } | null>(null);
  const frameAspect = img ? (() => { const [w, h] = turnedSize(img.naturalWidth, img.naturalHeight, geometry.turns); return w / h; })() : 1;
  const ratio = aspectRatio(aspect, frameAspect);
  const chooseAspect = (id: AspectId) => {
    setAspect(id);
    const r = aspectRatio(id, frameAspect);
    if (r !== null) setGeometry({ ...geometry, crop: fitAspect(geometry.crop, r, frameAspect) });
  };
  const cropDown = (handle: Handle) => (e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { handle, x: e.clientX, y: e.clientY, start: geometry.crop };
  };
  const cropMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    const box = frame.current?.getBoundingClientRect();
    if (!d || !box) return;
    const crop = dragCrop(d.start, d.handle, (e.clientX - d.x) / box.width, (e.clientY - d.y) / box.height, ratio === null ? null : ratio / frameAspect);
    setGeometry({ ...geometry, crop }, `crop:${d.x}:${d.y}`);
  };
  const cropUp = () => { drag.current = null; };
  const nudgeCrop = (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : e.key === 'ArrowDown' ? [0, step] : null;
    if (!d) return;
    e.preventDefault();
    setGeometry({ ...geometry, crop: dragCrop(geometry.crop, 'move', d[0]!, d[1]!, null) }, 'crop:keys');
  };

  // A slideshow of the album, from this photo.
  const [slides, setSlides] = useState<number | null>(null);
  const slideList = photos.photosIn(photos.album);
  // This photo printed, or merged with the shots of its bracket.
  const [printing, setPrinting] = useState(false);
  const [hdr, setHdr] = useState(false);
  const [pano, setPano] = useState(false);
  const draw = drawerFor(photos.read);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (slides !== null || printing) return;
      if (slideKey(e) && at >= 0) { e.preventDefault(); e.stopPropagation(); setSlides(at); }
      else if (printKey(e) && open) { e.preventDefault(); e.stopPropagation(); setPrinting(true); }
      // Ctrl+E: Edit in Paint, Lightroom's key for Edit in Photoshop.
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e' && !typing(e.target) && onEditInPaint) { e.preventDefault(); e.stopPropagation(); void editInPaint(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  if (!open) return null;
  const area = sel?.area;
  const showReview = changed.size > 0;
  const named = [...changed].filter((c) => !c.startsWith('(') && !images.some((p) => p.id === c)).map((id) => edits.adjustments.find((a) => a.id === id)?.name ?? id);
  if (changed.has('(crop)')) named.push('the crop');
  if (changed.has('(retouch)')) named.push('the retouched spots');
  for (const p of images) if (changed.has(p.id)) named.push(p.name);
  const filter = filterOf(edits);
  const look = lookOf(edits, photos.looks);
  const c = geometry.crop;
  const photoOut: MenuEntry[] = [{ label: 'Make a copy', keys: "Ctrl+'", run: () => void photos.duplicatePhoto(open.path) }, { label: 'Lift the subject', disabled: !img || cropping, run: lift.start }, { label: 'Take a snapshot', disabled: (edits.snapshots?.length ?? 0) >= MAX_SNAPSHOTS, run: snapshot }, ...(onEditInPaint ? [{ label: 'Edit in Paint', keys: 'Ctrl+E', separated: true, run: () => void editInPaint() }] : []), { label: 'Play slideshow', keys: 'Ctrl+Enter', separated: true, disabled: at < 0, run: () => setSlides(Math.max(0, at)) }, { label: 'Print…', keys: 'Ctrl+P', run: () => setPrinting(true) }, { label: 'Merge to HDR…', disabled: slideList.length < 2 || at < 0, run: () => setHdr(true) }, { label: 'Merge to panorama…', disabled: slideList.length < 2 || at < 0, run: () => setPano(true) }];
  return (
    <section className="photo-page photo-view" aria-label="Photo" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      {/* The photo's controls, in the window's toolbar after its name: where it sits, how it is edited, and what to do. */}
      {one && <PhotoEditBar tab={tab} onTab={(t) => { setTab(t); showPanel('adjust'); }} auto={{ on: auto !== undefined, toggle: toggleAuto }} comparing={comparing}
        turn={{ left: rotate, flipped: geometry.flip, flip: () => setGeometry({ ...geometry, flip: !geometry.flip, crop: flippedCrop(geometry.crop) }) }} onCompare={() => setComparing((c) => !c)}
        onCopy={() => copyNow(copyParts())} onChooseCopy={() => setChoosingCopy(true)} onPaste={photos.copied ? pasteNow : null} pasteTitle={PASTE_HINT(photos.copied)}
        onRevert={unedited(edits) ? null : revert} onExport={img ? () => setExportOpen(true) : null} exportAs={exportWords(exportSettings)} make={photoOut} />}
      {exportOpen && <ExportDialog count={1} settings={exportSettings} onChange={setExportSettings} onExport={() => void exportIt()} onClose={() => setExportOpen(false)} />}
      {choosingCopy && <CopyEditsDialog onCopy={copyNow} onClose={() => setChoosingCopy(false)} />}
      {!one && <PhotoTabs first={EDIT_TAB} />}
      {!one && <AppMenu label="Photo" entries={photoOut} />}
      {!one && <OutputTools entries={photoOut} exporting={{ label: 'Export a copy', title: `Export a copy with the edits: ${exportWords(exportSettings)}`, disabled: !img, run: () => void exportIt() }} />}
      {hdr && at >= 0 && <HdrSheet photos={photos} list={slideList} at={at} onClose={() => setHdr(false)} />}
      {pano && at >= 0 && <PanoSheet photos={photos} list={slideList} at={at} onClose={() => setPano(false)} />}
      {slides !== null && <Slideshow photos={photos} list={slideList} start={slides} onClose={() => setSlides(null)} />}
      {printing && open && <PrintSheet items={[{ path: open.path, name: photoName(open.path) }]} draw={draw} onClose={() => setPrinting(false)} />}
      {!one && <ToolbarControls label="Photo">
        {/* Each control on its own, so a short toolbar moves the least used into the ⋯ menu: the edit switch always stays. */}
        <ToolbarItem priority="low" menu={[{ label: `Back to ${backTo ?? 'the album'}`, keys: 'Esc', run: back }]}>
          <button type="button" className="strip-btn photo-tb photo-back" aria-label={`Back to ${backTo ?? 'the album'}`} title={`Back to ${backTo ?? 'the album'} (Esc)`} onClick={back}>
            <Icon d="M12.5 4.5L7 10l5.5 5.5" /><span>{backTo}</span>
          </button>
          <span className="photo-meta">{at >= 0 ? `${at + 1} of ${order.length}` : ''}{copyNumber ? ` · Copy ${copyNumber}` : ''}</span>
        </ToolbarItem>
        <ToolbarItem priority="keep">
          <div className="photo-tabs" role="tablist" aria-label="Edit">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" id={`photo-tab-${t.id}`} aria-controls="photo-tabpanel" aria-selected={tab === t.id} className="photo-tab" onClick={() => { setTab(t.id); showPanel('adjust'); }}>{t.name}</button>
            ))}
          </div>
        </ToolbarItem>
        <span className="photo-tb-spacer" aria-hidden="true" />
        {/* Holding M still shows the original when this button has moved into the ⋯ menu, where a row cannot be held. */}
        <ToolbarItem priority="low" menu={[]}><HoldButton hold={hold} text="Original" /></ToolbarItem>
        <ToolbarItem priority="low" menu={[
          { label: 'Copy edits', keys: 'Ctrl+Shift+C', run: () => copyNow(copyParts()) },
          { label: 'Paste edits', keys: 'Ctrl+Shift+V', disabled: !photos.copied, run: () => pasteNow() },
        ]}>
          <CopyEdits onCopy={copyNow} />
          <button type="button" className="strip-btn photo-tb" disabled={!photos.copied} aria-label="Paste edits" title={PASTE_HINT(photos.copied)} onClick={pasteNow}><Icon d="M7.5 4.5h5v2h-5zM12.5 5.5h2v10h-9v-10h2" /></button>
        </ToolbarItem>
        <ToolbarItem>
          <button type="button" className="strip-btn photo-tb photo-revert" disabled={unedited(edits)} aria-label="Revert" title="Revert all edits" onClick={revert}><Icon d="M7.5 5 4 8.5 7.5 12M4 8.5h7.5a4.5 4.5 0 0 1 0 9H9" /><span>Revert</span></button>
        </ToolbarItem>
        <ToolbarItem>
          <button type="button" className="photo-export" disabled={!img} aria-label="Export" title={`Export a copy with the edits: ${exportWords(exportSettings)}`} onClick={() => void exportIt()}><Icon d="M10 3v9M6.5 6.5 10 3l3.5 3.5M4.5 11v4.5h11V11" /><span>Export</span></button>
          <ExportOptions settings={exportSettings} onChange={setExportSettings} onExport={() => void exportIt()} />
        </ToolbarItem>
      </ToolbarControls>}
      {photos.message && <p className="tasks-message" role="alert">{photos.message}</p>}
      {one && <PhotoOver>
        <button type="button" className="photo-over-back" aria-label={`Back to ${backTo ?? 'the album'}`} title={`Back to ${backTo ?? 'the album'} (Esc)`} onClick={back}><Icon d="M12.5 4.5L7 10l5.5 5.5" /><span>{backTo}</span></button>
        <span className="photo-meta">{at >= 0 ? `${at + 1} of ${order.length}` : ''}{copyNumber ? ` · Copy ${copyNumber}` : ''}</span>
        <HoldButton hold={hold} />
      </PhotoOver>}
      <div className="photo-body">
        <div className="photo-stage" data-zoomed={zoomed || undefined} data-cropping={cropping || undefined}>
          {!cropping && !retouching && !filling && at > 0 && <button type="button" className="photo-step prev glass-clear" aria-label="Previous photo" title="Previous photo (←)" onClick={() => go(-1)}><Icon d="M12.5 4.5L7 10l5.5 5.5" /></button>}
          {!cropping && !retouching && !filling && at >= 0 && at < order.length - 1 && <button type="button" className="photo-step next glass-clear" aria-label="Next photo" title="Next photo (→)" onClick={() => go(1)}><Icon d="M7.5 4.5L13 10l-5.5 5.5" /></button>}
          {/* The photo's facts along the foot of the content, as the mock has them: its name and size as it will export. */}
          <p className="photo-info" role="status">
            <span>{one ? (img ? shownSize(img, geometry) : '') : `${photoName(open.path)}${img ? ` · ${shownSize(img, geometry)}` : ''}`}</span>
            <PhotoInfoButton info={photos.info} size={img ? shownSize(img, geometry) : ''} />
            <Marks rating={edits.rating ?? 0} flag={edits.flag} label={edits.label} onMark={(m) => void photos.mark(open.path, m)} />
            <Keywords keywords={edits.keywords ?? []} known={libraryKeywords} onChange={(keywords) => void photos.mark(open.path, { keywords })} />
            <People img={img} faces={edits.people} known={libraryPeople} onFind={findPeople} onChange={(people) => void photos.mark(open.path, { people })} />
            {!one && <button type="button" className="photo-keywords-open" aria-pressed={comparing} aria-label="Compare before and after" title="Compare before and after (Y)" onClick={() => setComparing((c) => !c)}><Icon d="M10 3.5v13M4.5 5.5h11v9h-11z" /><span>Compare</span></button>}
            <span>{busy || (photos.saved ? (unedited(edits) ? 'No edits' : `${editCount(edits) === 1 ? '1 edit' : `${editCount(edits)} edits`} · Original kept`) : 'Saving…')}</span>
          </p>
          <div className="photo-frame" ref={(el) => { frame.current = el; lift.frame.current = el; }} {...lift.press}
            onContextMenu={(e) => { if (cropping || retouching || filling || painting) return; e.preventDefault(); setPhotoMenu({ x: e.clientX, y: e.clientY }); }}
            onDoubleClick={() => { if (!cropping && !retouching && !filling) setZoomed((z) => !z); }}>
            <BeforeAfter showing={before}><canvas ref={shown} className="photo-canvas" role="img" aria-label={before ? 'The photo before edits' : 'The photo with edits'} /></BeforeAfter>
            {lift.view}
            {photoMenu && <PointMenu x={photoMenu.x} y={photoMenu.y} label={photoName(open.path)} entries={photoOut} onClose={() => setPhotoMenu(null)} />}
            {sel && area && area.kind !== 'all' && area.kind !== 'brush' && !isFound(area.kind) && !before && !cropping && (
              <div
                className="photo-area"
                data-kind={area.kind}
                aria-hidden="true"
                style={area.kind === 'ellipse'
                  ? { left: `${(area.cx - area.rx) * 100}%`, top: `${(area.cy - area.ry) * 100}%`, width: `${area.rx * 200}%`, height: `${area.ry * 200}%` }
                  : area.kind === 'below' ? { left: 0, right: 0, top: `${area.at * 100}%`, bottom: 0 } : { left: 0, right: 0, top: 0, height: `${area.at * 100}%` }}
              />
            )}
            {pick && pickBox && tab === 'adjust' && !before && (
              <div className="photo-placed" role="group" aria-label={`Move ${pick.name}`} tabIndex={0} title="Drag to move it, its corner to size it; arrow keys nudge it"
                style={{ left: `${(pick.x - pickBox.w / 2) * 100}%`, top: `${(pick.y - pickBox.h / 2) * 100}%`, width: `${pickBox.w * 100}%`, height: `${pickBox.h * 100}%`, transform: pick.turn ? `rotate(${pick.turn}deg)` : undefined }}
                onPointerDown={placeDown('move')} onPointerMove={placeMove} onPointerUp={placeUp} onPointerCancel={placeUp} onKeyDown={nudgePicture}>
                <span className="photo-crop-handle" data-h="se" aria-hidden="true" onPointerDown={placeDown('size')} onPointerMove={placeMove} onPointerUp={placeUp} onPointerCancel={placeUp} />
              </div>
            )}
            {comparing && !before && !cropping && (
              <div className="photo-compare" style={{ ['--split' as string]: `${split * 100}%` }}>
                <canvas ref={beforeCanvas} className="photo-compare-before" role="img" aria-label="The photo before adjustments" />
                <span className="photo-compare-tag" data-side="before" aria-hidden="true">Before</span>
                <span className="photo-compare-tag" data-side="after" aria-hidden="true">After</span>
                <span className="photo-compare-line" role="slider" tabIndex={0} aria-label="Compare line" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split * 100)}
                  onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }}
                  onPointerMove={(e) => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    const b = e.currentTarget.parentElement!.getBoundingClientRect();
                    setSplit(Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)));
                  }}
                  onDoubleClick={(e) => { e.stopPropagation(); setSplit(0.5); }}
                  onKeyDown={(e) => {
                    const by = e.shiftKey ? 0.1 : 0.02;
                    const d = e.key === 'ArrowLeft' ? -by : e.key === 'ArrowRight' ? by : null;
                    if (d === null) return;
                    e.preventDefault(); e.stopPropagation();
                    setSplit((v) => Math.min(1, Math.max(0, Math.round((v + d) * 100) / 100)));
                  }} />
              </div>
            )}
            {clip && !cropping && <canvas ref={clipCanvas} className="photo-clip" aria-hidden="true" />}
            {picking && sel && tab === 'adjust' && !before && !cropping && (
              <button type="button" className="photo-pick" aria-label="Click something that should be gray or white" title="Click something that should be gray or white; Esc to stop" onClick={pickNeutral} />
            )}
            {found && paint.show && <canvas ref={foundCanvas} className="photo-brush-mask photo-found-mask" aria-hidden="true" />}
            {painting && (
              <div className="photo-brush" role="group" aria-label="Paint where the adjustment applies" title="Paint where it applies; hold Alt to erase"
                onPointerDown={brushDown} onPointerMove={brushMove} onPointerUp={brushUp} onPointerCancel={brushUp}
                onPointerLeave={() => { if (brushRing.current) brushRing.current.style.display = 'none'; }}>
                {paint.show && <canvas ref={maskCanvas} className="photo-brush-mask" aria-hidden="true" />}
                <span ref={brushRing} className="photo-brush-ring" data-erase={paint.erase || undefined} aria-hidden="true" />
              </div>
            )}
            {filling && (
              <div className="photo-brush" role="group" aria-label="Paint the part to fill" title="Paint over the part to fill; hold Alt to erase"
                data-busy={fillBusy || undefined}
                onPointerDown={fillDown} onPointerMove={fillMove} onPointerUp={fillUp} onPointerCancel={fillUp}
                onPointerLeave={() => { if (brushRing.current) brushRing.current.style.display = 'none'; }}>
                {fillStrokes.length > 0 && !fillMade && <canvas ref={fillCanvas} className="photo-brush-mask" aria-hidden="true" />}
                <span ref={brushRing} className="photo-brush-ring" data-erase={paint.erase || undefined} aria-hidden="true" />
              </div>
            )}
            {retouching && !before && (
              <div className="photo-retouch" role="group" aria-label="Spots to clean up" title="Click a spot to clean it up"
                onPointerDown={(e) => { if (e.button !== 0) return; const box = e.currentTarget.getBoundingClientRect(); addSpot((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height); }}>
                {shownSpots.map((p, i) => (
                  <span key={i} className="photo-spot" aria-hidden="true">
                    <span className="photo-spot-from" style={{ left: `${(p.su - p.rw) * 100}%`, top: `${(p.sv - p.rh) * 100}%`, width: `${p.rw * 200}%`, height: `${p.rh * 200}%` }} />
                    <span className="photo-spot-at" style={{ left: `${(p.u - p.rw) * 100}%`, top: `${(p.v - p.rh) * 100}%`, width: `${p.rw * 200}%`, height: `${p.rh * 200}%` }} />
                  </span>
                ))}
              </div>
            )}
            {cropping && !before && (
              <div
                className="photo-crop" role="group" aria-label="Crop box" tabIndex={0} title="Drag the box or its corners; arrow keys nudge it, R rotates"
                style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }}
                onPointerDown={cropDown('move')} onPointerMove={cropMove} onPointerUp={cropUp} onPointerCancel={cropUp} onKeyDown={nudgeCrop}
              >
                <span className="photo-crop-grid" aria-hidden="true" />
                {HANDLES.map((h) => <span key={h} className="photo-crop-handle" data-h={h} aria-hidden="true" onPointerDown={cropDown(h)} onPointerMove={cropMove} onPointerUp={cropUp} onPointerCancel={cropUp} />)}
              </div>
            )}
          </div>
        </div>
        {/* Adjust, Filters and Crop live in the right panel as its Adjust tab, before Mobius. The wrapper carries
            .photo-page so the panel's styles follow it out of the page. */}
        <PanelTab id="adjust" name={one ? 'Edit' : 'Adjust'}>
        <div className="photo-page photo-dock">
        <aside className="photo-panel" id="photo-tabpanel" role={one ? 'region' : 'tabpanel'} aria-label={TAB_LABELS[tab]}>
          {/* What Mobius changed, once, at the top of the panel: dashed Mobius until it is kept or discarded. */}
          {showReview && (
            <div className="photo-proposal" role="group" aria-label="Mobius's change">
              <p className="photo-proposal-title">Mobius changed {named.join(', ') || 'the edits'}</p>
              <p className="photo-proposal-line">Nothing else in the photo was touched.{review && <WhyThis conversation={review.conversation} />}</p>
              {!working && <div className="photo-proposal-actions"><ReviewActions onKeep={keep} onDiscard={discard} /></div>}
            </div>
          )}
          {tab === 'adjust' && (
            <>
              <div className="photo-histogram-wrap">
                <div className="photo-histogram" role="img" aria-label="Histogram of the photo's red, green and blue">
                  {bins.length > 0 && <svg viewBox="0 0 63 40" preserveAspectRatio="none" aria-hidden="true">{bins.map((b, c) => <path key={c} data-channel={['red', 'green', 'blue'][c]} d={`M0 40${b.map((v, i) => `L${i} ${(40 - v * 38).toFixed(2)}`).join('')}L63 40z`} />)}</svg>}
                </div>
                <button type="button" className="photo-clip-toggle" aria-pressed={clip} aria-label="Show clipping"
                  title={clip ? `Blown highlights ${percent(clipped.high)}, crushed shadows ${percent(clipped.low)} (J)` : 'Show where highlights blow out and shadows go black (J)'}
                  onClick={() => setClip((on) => !on)}>
                  <Icon d="M10 3.5l7 13H3zM10 8.5v4M10 14.5h.01" />
                </button>
              </div>
              {clip && <p className="photo-clip-note" role="status">Blown {percent(clipped.high)} · Black {percent(clipped.low)}</p>}
              <div className="photo-panel-head">
                <span className="photo-panel-title">Layers</span>
                <button type="button" className="photo-chip" aria-pressed={auto !== undefined} title="Let Photo set the light and color" onClick={toggleAuto}>Auto
                </button>
                <Menu label="Place a picture" entries={others.length > 0 && images.length < MAX_IMAGES
                  ? others.slice(0, 40).map((p) => ({ label: p.name, run: () => addPicture(p.name) }))
                  : [{ label: images.length >= MAX_IMAGES ? `At most ${MAX_IMAGES} pictures` : 'No other pictures in this album', disabled: true, run: () => {} }]}
                  trigger={<button type="button" className="strip-btn" aria-label="Place a picture" title="Place another picture from this album over the photo"><Icon d="M4 5.5h12v9H4zM4 12.5l3.5-3.5 3 3 2-2 3.5 3.5M12.5 8.2h.01" /></button>} />
                <button type="button" className="strip-btn" aria-label="Add adjustment" title="Add adjustment" onClick={add}><Icon d={PLUS} /></button>
              </div>
              <ul
                className="photo-layers" role="listbox" aria-label="Adjustment layers" tabIndex={0}
                onKeyDown={(e) => {
                  const list = [...images, ...edits.adjustments].reverse();
                  const i = list.findIndex((a) => a.id === photos.selected);
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); const to = list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (to) photos.setSelected(to.id); }
                  else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); remove(sel.id); }
                  else if ((e.key === 'Delete' || e.key === 'Backspace') && pick) { e.preventDefault(); removePicture(pick.id); }
                }}
              >
                {[...images].reverse().map((p) => (
                  <li key={p.id} role="option" aria-selected={photos.selected === p.id} className="photo-layer" data-proposed={changed.has(p.id) || fillMade?.id === p.id || undefined} data-hidden={p.hidden || undefined} onClick={() => photos.setSelected(p.id)}>
                    <button type="button" tabIndex={-1} className="photo-eye" aria-label={p.hidden ? `Show ${p.name}` : `Hide ${p.name}`} title={p.hidden ? `Show ${p.name}` : `Hide ${p.name}`} onClick={(e) => { e.stopPropagation(); photos.change({ ...edits, images: images.map((x) => (x.id === p.id ? { ...x, hidden: !x.hidden } : x)) }); }}>
                      {p.hidden ? <Icon d="M3 10c1.8-3.3 4.2-5 7-5s5.2 1.7 7 5c-1.8 3.3-4.2 5-7 5s-5.2-1.7-7-5zM4 4l12 12" /> : <Icon d="M3 10c1.8-3.3 4.2-5 7-5s5.2 1.7 7 5c-1.8 3.3-4.2 5-7 5s-5.2-1.7-7-5zM10 12.3a2.3 2.3 0 100-4.6 2.3 2.3 0 000 4.6z" />}
                    </button>
                    {placed.get(p.file) ? <img className="photo-layer-thumb" src={placed.get(p.file)!.src} alt="" draggable={false} /> : <span className="photo-layer-thumb" aria-hidden="true" />}
                    <span className="photo-layer-name">{p.name}</span>
                    <span className="photo-layer-area">{p.blend === 'normal' ? 'picture' : BLEND_NAMES[p.blend].toLowerCase()}</span>
                  </li>
                ))}
                {[...edits.adjustments].reverse().map((a) => (
                  <li key={a.id} role="option" aria-selected={photos.selected === a.id} className="photo-layer" data-proposed={changed.has(a.id) || undefined} data-hidden={a.hidden || undefined} onClick={() => photos.setSelected(a.id)}>
                    <button type="button" tabIndex={-1} className="photo-eye" aria-label={a.hidden ? `Show ${a.name}` : `Hide ${a.name}`} title={a.hidden ? `Show ${a.name}` : `Hide ${a.name}`} onClick={(e) => { e.stopPropagation(); photos.change({ ...edits, adjustments: edits.adjustments.map((x) => (x.id === a.id ? { ...x, hidden: !x.hidden } : x)) }); }}>
                      {a.hidden ? <Icon d="M3 10c1.8-3.3 4.2-5 7-5s5.2 1.7 7 5c-1.8 3.3-4.2 5-7 5s-5.2-1.7-7-5zM4 4l12 12" /> : <Icon d="M3 10c1.8-3.3 4.2-5 7-5s5.2 1.7 7 5c-1.8 3.3-4.2 5-7 5s-5.2-1.7-7-5zM10 12.3a2.3 2.3 0 100-4.6 2.3 2.3 0 000 4.6z" />}
                    </button>
                    <span className="photo-layer-name">{a.name}</span>
                    <span className="photo-layer-area">{a.area.kind === 'all' ? '' : a.area.kind === 'ellipse' ? 'ellipse' : a.area.kind}</span>
                  </li>
                ))}
                <li className="photo-layer" data-base aria-disabled="true" title="The photo itself, which edits never change">
                  {baseThumb ? <img className="photo-layer-thumb" src={baseThumb} alt="" draggable={false} /> : <span className="photo-layer-thumb" aria-hidden="true" />}
                  <span className="photo-layer-name">Photo</span>
                  <span className="photo-layer-lock" aria-label="Locked"><Icon d="M6.5 9V7a3.5 3.5 0 0 1 7 0v2M5.5 9h9v6.5h-9z" /></span>
                </li>
              </ul>
              {pick ? (
                <div className="photo-adjust" role="group" aria-label={`Picture ${pick.name}`}>
                  <label className="photo-field"><span>Name</span><input aria-label="Picture name" value={pick.name} maxLength={80} onChange={(e) => setPicked('name', (p) => { p.name = e.target.value; })} /></label>
                  <p className="photo-hint">{pick.file}{placed.get(pick.file) ? '' : ' · not found in this album'}</p>
                  <Slider label="Opacity" min={0} max={100} value={Math.round(pick.opacity * 100)} onChange={(v) => setPicked('slider:opacity', (p) => { p.opacity = v / 100; })} />
                  <Select className="photo-select" label="Blend" value={pick.blend} onChange={(b: Blend) => setPicked('blend', (p) => { p.blend = b; })}
                    choices={BLENDS.map((b) => ({ value: b, label: BLEND_NAMES[b] }))} />
                  <Slider label="Size" min={1} max={200} value={Math.round(pick.w * 100)} onChange={(v) => setPicked('slider:w', (p) => { p.w = v / 100; })} />
                  <Slider label="Turn" min={-180} max={180} value={Math.round(pick.turn)} onChange={(v) => setPicked('slider:turn', (p) => { p.turn = v; })} />
                  <button type="button" className="photo-delete" onClick={() => removePicture(pick.id)}>Delete picture</button>
                </div>
              ) : sel ? (
                <div className="photo-adjust" role="group" aria-label={`Adjustment ${sel.name}`}>
                  <label className="photo-field"><span>Name</span><input aria-label="Adjustment name" value={sel.name} maxLength={80} onChange={(e) => set('name', (a) => { a.name = e.target.value; })} /></label>
                  <button type="button" className="photo-chip photo-save-look" title="Keep this look in Filters, to use on other photos" onClick={() => { void photos.saveLook(sel).then((name) => { if (name) photos.setMessage(`Saved “${name}” in Filters`); }); }}>Save as filter</button>
                  {AMOUNT_GROUPS.map((g) => (
                    <Section key={g.name} name={g.name} open={!closed.has(g.name)} changed={groupChanged(sel, g.amounts)} onToggle={() => toggleSection(g.name)} onReset={() => set(`reset:${g.name}`, (a) => Object.assign(a, resetGroup(a, g.amounts)))}>
                      {g.amounts.map((k) => <Slider key={k} label={AMOUNT_NAMES[k]} value={sel[k]} min={ONE_WAY.has(k) ? 0 : -100} origin={0} tint={AMOUNT_TINTS[k]} onChange={(v) => set(`slider:${k}`, (a) => { a[k] = v; })} />)}
                      {g.name === 'Color' && (
                        <button type="button" className="photo-chip photo-eyedropper" aria-pressed={picking} title="Set Warmth and Tint by clicking something that should be gray or white" onClick={() => setPicking((p) => !p)}>
                          <Icon d="M13.5 3.5l3 3M12 5l3 3-7 7H5v-3zM10.5 6.5l3 3" />Pick a neutral
                        </button>
                      )}
                    </Section>
                  ))}
                  <Section name="Color grading" open={!closed.has('Color grading')} changed={groupChanged(sel, 'grade')} onToggle={() => toggleSection('Color grading')} onReset={() => set('reset:grade', (a) => { delete a.grade; })}>
                    <div className="photo-wheels" role="group" aria-label="Color wheels">
                      {ZONES.map((z) => (
                        <GradeWheel key={z} zone={z} tint={sel.grade?.[z]} onChange={(next, tag) => set(tag, (a) => {
                          const g = { ...a.grade };
                          if (next) g[z] = next; else delete g[z];
                          if (ZONES.some((k) => g[k])) a.grade = g; else delete a.grade;
                        })} />
                      ))}
                    </div>
                    {sel.grade && <>
                    <Slider label="Balance" value={sel.grade.balance ?? 0} origin={0} onChange={(v) => set('slider:grade-balance', (a) => { if (a.grade) { if (v) a.grade.balance = v; else delete a.grade.balance; } })} />
                    <Slider label="Blending" min={0} value={sel.grade.blend ?? 50} onChange={(v) => set('slider:grade-blend', (a) => { if (a.grade) { if (v !== 50) a.grade.blend = v; else delete a.grade.blend; } })} />
                    </>}
                  </Section>
                  <Section name="Curve" open={!closed.has('Curve')} changed={groupChanged(sel, 'curve')} onToggle={() => toggleSection('Curve')} onReset={() => set('reset:curve', (a) => { delete a.curve; })}>
                    <div className="photo-row" role="radiogroup" aria-label="Channel">
                      {CHANNELS.map((c) => (
                        <button key={c} type="button" role="radio" aria-checked={channel === c} className="photo-chip photo-channel" data-channel={c} data-moved={sel.curve?.[c] ? true : undefined}
                          title={sel.curve?.[c] ? `${CHANNEL_NAMES[c]} (changed)` : CHANNEL_NAMES[c]} onClick={() => setChannel(c)}>{CHANNEL_NAMES[c]}</button>
                      ))}
                    </div>
                    <CurveEditor points={sel.curve?.[channel] ?? straightCurve()} channel={channel}
                      onChange={(next, tag) => set(tag, (a) => { const out = withCurve(a, channel, next); if (out.curve) a.curve = out.curve; else delete a.curve; })} />
                    <p className="photo-hint">Drag a point, click the curve to add one, double-click a point to take it away.</p>
                  </Section>
                  <Section name="Color mixer" open={!closed.has('Color mixer')} changed={groupChanged(sel, 'mix')} onToggle={() => toggleSection('Color mixer')} onReset={() => set('reset:mix', (a) => { delete a.mix; })}>
                    <div className="photo-bands" role="radiogroup" aria-label="Color">
                      {BANDS.map((b) => (
                        <button key={b} type="button" role="radio" aria-checked={band === b} className="photo-band" data-band={b} data-moved={sel.mix?.[b] ? true : undefined}
                          aria-label={BAND_NAMES[b]} title={sel.mix?.[b] ? `${BAND_NAMES[b]} (changed)` : BAND_NAMES[b]} onClick={() => setBand(b)} />
                      ))}
                    </div>
                    {(['h', 's', 'l'] as const).map((k) => (
                      <Slider key={k} label={k === 'h' ? 'Hue' : k === 's' ? 'Saturation' : 'Luminance'} value={sel.mix?.[band]?.[k] ?? 0} tint={bandTint(band, k)}
                        onChange={(v) => set(`slider:mix:${band}:${k}`, (a) => { const next = withBand(a, band, { h: 0, s: 0, l: 0, ...a.mix?.[band], [k]: v }); if (next.mix) a.mix = next.mix; else delete a.mix; })} />
                    ))}
                  </Section>
                  <Section name="Where" open={!closed.has('Where')} changed={groupChanged(sel, 'where')} onToggle={() => toggleSection('Where')} onReset={() => set('reset:Where', (a) => Object.assign(a, resetGroup(a, 'where')))}>
                    <Select className="photo-select" label="Applies to" value={sel.area.kind} onChange={(kind) => { if (isFound(kind)) void findArea(kind); else set('area', (a) => { a.area.kind = kind; }); }}
                      choices={(Object.keys(AREA_NAMES) as AreaKind[]).map((k) => ({ value: k, label: AREA_NAMES[k] }))} />
                    {(sel.area.kind === 'below' || sel.area.kind === 'above') && <Slider label="Line" min={0} max={100} value={Math.round(sel.area.at * 100)} onChange={(v) => set('slider:at', (a) => { a.area.at = v / 100; })} />}
                    {sel.area.kind === 'ellipse' && (
                      <>
                        <Slider label="Across" min={0} max={100} value={Math.round(sel.area.cx * 100)} onChange={(v) => set('slider:cx', (a) => { a.area.cx = v / 100; })} />
                        <Slider label="Down" min={0} max={100} value={Math.round(sel.area.cy * 100)} onChange={(v) => set('slider:cy', (a) => { a.area.cy = v / 100; })} />
                        <Slider label="Width" min={1} max={100} value={Math.round(sel.area.rx * 100)} onChange={(v) => set('slider:rx', (a) => { a.area.rx = v / 100; })} />
                        <Slider label="Height" min={1} max={100} value={Math.round(sel.area.ry * 100)} onChange={(v) => set('slider:ry', (a) => { a.area.ry = v / 100; })} />
                      </>
                    )}
                    {sel.area.kind === 'brush' && (
                      <>
                        <div className="photo-row" role="group" aria-label="Brush">
                          <button type="button" className="photo-chip" aria-pressed={!paint.erase} title="Paint where it applies" onClick={() => setPaint({ ...paint, erase: false })}>Paint</button>
                          <button type="button" className="photo-chip" aria-pressed={paint.erase} title="Erase what was painted (or hold Alt)" onClick={() => setPaint({ ...paint, erase: true })}>Erase</button>
                          <span className="spacer" />
                          <label className="photo-check"><input type="checkbox" checked={paint.show} onChange={(e) => setPaint({ ...paint, show: e.target.checked })} />Show</label>
                        </div>
                        <Slider label="Size" min={2} max={200} value={paint.size} onChange={(v) => setPaint({ ...paint, size: v })} />
                        <Slider label="Softness" min={0} max={100} value={paint.soft} onChange={(v) => setPaint({ ...paint, soft: v })} />
                        <Slider label="Strength" min={1} max={100} value={paint.amount} onChange={(v) => setPaint({ ...paint, amount: v })} />
                        <span className="photo-meta" role="status">{sel.area.strokes.length === 0 ? 'Paint on the photo; hold Alt to erase' : sel.area.strokes.length === 1 ? '1 stroke' : `${sel.area.strokes.length} strokes`}</span>
                        <div className="photo-row">
                          <button type="button" className="photo-chip" disabled={sel.area.strokes.length === 0} onClick={() => set('brush:undo', (a) => { a.area.strokes.pop(); })}>Remove last</button>
                          <button type="button" className="photo-chip" disabled={sel.area.strokes.length === 0} onClick={() => set('brush:clear', (a) => { a.area.strokes = []; })}>Clear</button>
                        </div>
                      </>
                    )}
                    {isFound(sel.area.kind) && (
                      <>
                        <span className="photo-meta" role="status">{finding ? `Finding the ${finding}…` : !sel.area.grid ? `Choose Find to look for the ${sel.area.kind}` : sel.area.grid.data.every((v) => v < 128) ? `No ${sel.area.kind} found` : `The ${sel.area.kind}, found in the photo`}</span>
                        <div className="photo-row">
                          <button type="button" className="photo-chip" disabled={finding !== null} title={`Look for the ${sel.area.kind} again, after cropping or retouching`} onClick={() => void findArea(sel.area.kind as 'subject' | 'sky')}>{sel.area.grid ? 'Find again' : 'Find'}</button>
                          <span className="spacer" />
                          <label className="photo-check"><input type="checkbox" checked={paint.show} onChange={(e) => setPaint({ ...paint, show: e.target.checked })} />Show</label>
                        </div>
                      </>
                    )}
                    {sel.area.kind !== 'all' && <label className="photo-check" title="Apply everywhere but here"><input type="checkbox" checked={sel.area.invert} onChange={(e) => set('area:invert', (a) => { a.area.invert = e.target.checked; })} />Invert</label>}
                    {sel.area.kind !== 'all' && sel.area.kind !== 'brush' && !isFound(sel.area.kind) && <Slider label="Softness" min={0} max={100} value={Math.round(sel.area.soft * 100)} onChange={(v) => set('slider:soft', (a) => { a.area.soft = v / 100; })} />}
                  </Section>
                    <button type="button" className="photo-delete" onClick={() => remove(sel.id)}>Delete adjustment</button>
                </div>
              ) : (
                <div className="photo-adjust photo-basic" role="group" aria-label="Basic adjustments">
                  {(['exposure', 'contrast', 'warmth'] as const).map((k) => <Slider key={k} label={AMOUNT_NAMES[k]} value={basic?.[k] ?? 0} tint={AMOUNT_TINTS[k]} onChange={(v) => setBasic(k, v)} />)}
                </div>
              )}
            </>
          )}
          {tab === 'filters' && (<>
            <div className="photo-filters" role="radiogroup" aria-label="Filters" title="A filter is a layer under your adjustments, so it can be changed in Adjust">
              {[{ id: 'original' as const, name: 'Original' }, ...FILTERS].map((f) => {
                const on = f.id === 'original' ? filter === null : filter === f.id;
                return (
                  <button key={f.id} type="button" role="radio" aria-checked={on} className="photo-filter" onClick={() => photos.change(withFilter(edits, f.id === 'original' ? null : f.id))}>
                    {tiles[f.id] ? <img src={tiles[f.id]} alt="" draggable={false} /> : <span className="photo-tile-wait" />}
                    <span>{f.name}</span>
                  </button>
                );
              })}
            </div>
            <h3 className="photo-filters-head" id="photo-yours">Yours</h3>
            {photos.looks.length === 0 && <p className="photo-hint">Use Save as filter on an adjustment to keep its look here, for other photos.</p>}
            <div className="photo-filters" role="radiogroup" aria-labelledby="photo-yours">
              {photos.looks.map((l) => (
                <div key={l.file} className="photo-filter-own">
                  <button type="button" role="radio" aria-checked={look === l.file} className="photo-filter" onClick={() => photos.change(withLook(edits, l))}>
                    {tiles[`look:${l.file}`] ? <img src={tiles[`look:${l.file}`]} alt="" draggable={false} /> : <span className="photo-tile-wait" />}
                    <span>{l.name}</span>
                  </button>
                  <button type="button" className="photo-filter-remove" aria-label={`Remove ${l.name} from Filters`} title="Remove from Filters" onClick={() => void photos.removeLook(l.file)}><Icon d={CLOSE} /></button>
                </div>
              ))}
            </div>
          </>)}
          {tab === 'retouch' && (
            <div className="photo-cropper photo-retoucher">
              <p className="photo-hint">Click a spot on the photo to clean it up. Photo fills it from a patch nearby that looks like what is around it.</p>
              <Slider label="Size" min={2} max={100} value={brush} onChange={setBrush} />
              <span className="photo-meta" role="status">{spots.length === 0 ? 'No spots yet' : spots.length === 1 ? '1 spot' : `${spots.length} spots`}</span>
              <div className="photo-row">
                <button type="button" className="photo-chip" disabled={spots.length === 0} onClick={() => setSpots(spots.slice(0, -1))}>Remove last</button>
                <button type="button" className="photo-chip" disabled={spots.length === 0} onClick={() => setSpots([])}>Clear all</button>
                <span className="spacer" />
                <button type="button" className="photo-export" title="Done (Esc)" onClick={() => setTab('adjust')}>Done</button>
              </div>
            </div>
          )}
          {tab === 'fill' && (
            <div className="photo-cropper photo-filler">
              {fillMade ? (
                <div className="photo-proposal" role="group" aria-label="The fill">
                  <p className="photo-proposal-title">{images.find((p) => p.id === fillMade.id)?.name ?? 'Fill'}</p>
                  <p className="photo-proposal-line">Placed over the photo as a layer. The photo itself is not changed.</p>
                  <div className="photo-proposal-actions">
                    <button type="button" className="review-btn" disabled={fillBusy} title="Take the fill off and put its picture in Recently Deleted" onClick={() => void discardFill()}>Discard</button>
                    <button type="button" className="review-btn" data-kind="again" disabled={fillBusy} title="Fill the same part again" onClick={() => void anotherFill()}>Try another</button>
                    <button type="button" className="review-btn" data-kind="keep" disabled={fillBusy} title="Keep the fill as a layer" onClick={keepFill}>Keep</button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="photo-hint">Paint over the part to change, then say what goes there. Leave it empty to take away what is there. Uses your image model; each fill may cost money on your account.</p>
                  <TextField label="What goes there" value={fillPrompt} placeholder="A small red boat" maxLength={1000} disabled={fillBusy}
                    onChange={setFillPrompt} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void runFill(edits); } }} />
                  <div className="photo-row" role="group" aria-label="Brush">
                    <button type="button" className="photo-chip" aria-pressed={!paint.erase} title="Paint the part to fill" onClick={() => setPaint({ ...paint, erase: false })}>Paint</button>
                    <button type="button" className="photo-chip" aria-pressed={paint.erase} title="Erase what was painted (or hold Alt)" onClick={() => setPaint({ ...paint, erase: true })}>Erase</button>
                  </div>
                  <Slider label="Size" min={2} max={200} value={paint.size} onChange={(v) => setPaint({ ...paint, size: v })} />
                  <span className="photo-meta" role="status">{fillBusy ? 'Filling… this can take up to a minute' : painted ? (fillStrokes.length === 1 ? '1 stroke' : `${fillStrokes.length} strokes`) : 'Paint on the photo; hold Alt to erase'}</span>
                  <div className="photo-row">
                    <button type="button" className="photo-chip" disabled={fillStrokes.length === 0 || fillBusy} onClick={() => setFillStrokes(fillStrokes.slice(0, -1))}>Remove last</button>
                    <button type="button" className="photo-chip" disabled={fillStrokes.length === 0 || fillBusy} onClick={() => setFillStrokes([])}>Clear</button>
                    <span className="spacer" />
                    <button type="button" className="photo-export" disabled={!painted || fillBusy} title={painted ? 'Fill the painted part (Enter)' : 'Paint the part to fill first'} onClick={() => void runFill(edits)}>{fillBusy ? 'Filling…' : 'Fill'}</button>
                  </div>
                </>
              )}
            </div>
          )}
          {tab === 'crop' && (
            <div className="photo-cropper">
              <fieldset className="photo-group">
                <legend>Aspect</legend>
                <div className="photo-aspects" role="radiogroup" aria-label="Aspect">
                  {ASPECTS.map((a) => <button key={a.id} type="button" role="radio" aria-checked={aspect === a.id} className="photo-chip" onClick={() => chooseAspect(a.id)}>{a.name}</button>)}
                </div>
              </fieldset>
              <fieldset className="photo-group">
                <legend>Rotate</legend>
                <div className="photo-row">
                  <button type="button" className="photo-chip" title="Rotate left (R)" onClick={rotate}>
                    <Icon d="M6 7.5H3.5V5M3.8 7.4A7 7 0 1110 17" />Rotate left
                  </button>
                  <button type="button" className="photo-chip" aria-pressed={geometry.flip} onClick={() => setGeometry({ ...geometry, flip: !geometry.flip, crop: flippedCrop(geometry.crop) })}>
                    <Icon d="M10 3v14M7.5 6L3 14h4.5zM12.5 6L17 14h-4.5z" />Flip
                  </button>
                </div>
                <Slider label="Straighten" min={-45} max={45} step={0.5} value={geometry.straighten} onChange={(v) => setGeometry({ ...geometry, straighten: v }, 'slider:straighten')} />
              </fieldset>
              {/* Lightroom's Lens Corrections (Manual) and Transform: on the whole photo, before it is turned and cropped. */}
              <fieldset className="photo-group">
                <legend>Lens corrections</legend>
                {LENS_SLIDERS.filter((l) => l.key === 'distortion' || l.key === 'vignette' || (l.key === 'midpoint' && lens.vignette !== 0)).map((l) => <Slider key={l.key} label={l.name} min={l.min} max={l.max} value={lens[l.key]} onChange={(v) => setLens(l.key, v)} />)}
              </fieldset>
              <fieldset className="photo-group">
                <legend>Transform</legend>
                {LENS_SLIDERS.filter((l) => l.key === 'vertical' || l.key === 'horizontal').map((l) => <Slider key={l.key} label={l.name} min={l.min} max={l.max} value={lens[l.key]} onChange={(v) => setLens(l.key, v)} />)}
                <div className="photo-row">
                  <button type="button" className="photo-chip" disabled={isPlainLens(edits.lens)} title="Take away the lens corrections and transform" onClick={() => photos.change({ ...edits, lens: undefined })}>Reset lens</button>
                </div>
              </fieldset>
              <div className="photo-row">
                <button type="button" className="photo-chip" disabled={isPlain(edits.geometry)} onClick={() => { setAspect('free'); setGeometry(plainGeometry()); }}>Reset</button>
                <span className="spacer" />
                <button type="button" className="photo-export" title="Done (Enter)" onClick={() => setTab('adjust')}>Done</button>
              </div>
            </div>
          )}
        </aside>
        </div>
        </PanelTab>
        <PanelTab id="snapshots" name="Snapshots">
          <div className="photo-page photo-dock"><Snapshots photos={photos} naming={naming} setNaming={setNaming} /></div>
        </PanelTab>
      </div>
    </section>
  );
}

/** When a snapshot was taken, in the person's own way of writing dates: "Dec 3, 6:53 PM". */
const snapshotWhen = (at: number) => (at > 0 ? new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

/**
 * Snapshots, a tab of the inspector beside Adjust (Lightroom Classic's Snapshots panel): the photo's look kept under a
 * name, kept in its edits. A click puts that look back as one change Undo takes back; the one the photo shows now is
 * marked. `naming` is the snapshot whose name is being typed (a new one, at once).
 */
function Snapshots({ photos, naming, setNaming }: { photos: PhotosState; naming: number | null; setNaming: (i: number | null) => void }) {
  const { edits } = photos;
  const list = edits.snapshots ?? [];
  const current = useMemo(() => list.findIndex((s) => sameLook(edits, s.look)), [edits]); // eslint-disable-line react-hooks/exhaustive-deps
  const take = () => { photos.change(takeSnapshot(edits, '', Date.now())); setNaming(list.length); };
  return (
    <aside className="photo-panel photo-snapshots" aria-label="Snapshots">
      <div className="photo-row">
        <button type="button" className="photo-chip" disabled={list.length >= MAX_SNAPSHOTS} title={list.length >= MAX_SNAPSHOTS ? `A photo keeps ${MAX_SNAPSHOTS} snapshots` : 'Keep this look under a name, to come back to'} onClick={take}>Take a snapshot</button>
      </div>
      {list.length === 0 ? (
        <p className="photo-hint">A snapshot keeps the photo's look as it is now. Try something else, then click the snapshot to come back to it.</p>
      ) : (
        <ul className="photo-snapshot-list" role="list" aria-label="Snapshots of this photo">
          {list.map((s, i) => (
            <li key={`${i}:${s.at}`} data-current={i === current || undefined}>
              {naming === i ? (
                <RenameField label="Snapshot name" value={s.name} onDone={(n) => { setNaming(null); if (n) photos.change(changeSnapshot(photos.edits, i, n)); }} />
              ) : (
                <button type="button" className="photo-snapshot" aria-current={i === current ? 'true' : undefined} title={i === current ? 'The photo looks like this now. Double-click to rename.' : 'Click to put this look back (Undo takes it away). Double-click to rename.'}
                  onClick={() => { if (i !== current) photos.change(withSnapshot(edits, s), `snapshot:${Date.now()}`); }}
                  onDoubleClick={() => setNaming(i)}
                  onKeyDown={(e) => { if (e.key === 'F2') { e.preventDefault(); setNaming(i); } else if (e.key === 'Delete') { e.preventDefault(); photos.change(changeSnapshot(edits, i, null)); } }}
                >
                  <span className="photo-snapshot-name">{s.name}</span>
                  <span className="photo-snapshot-when">{i === current ? 'Showing' : snapshotWhen(s.at)}</span>
                </button>
              )}
              {naming !== i && <button type="button" className="photo-eye" aria-label={`Remove ${s.name}`} title={`Remove ${s.name} (the photo keeps its look)`} onClick={() => photos.change(changeSnapshot(edits, i, null))}><Icon d="M6 6l8 8M14 6l-8 8" /></button>}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
