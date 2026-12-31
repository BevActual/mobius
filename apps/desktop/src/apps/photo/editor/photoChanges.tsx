/** Changes to the photo: turning, the lens, adjustments, retouched spots, copying, exporting. */
import { pictureFile, type Parcel } from '../../../common/between/handing';
import { type Geometry, isPlain, plainLens, type Lens, isPlainLens, FILTER_ID, blankAdjustment, autoAmounts, MAX_SPOTS, toSource, lensToPhoto, pickSource, type Spot, fromSource, photoToLens, turnedSize, coverScale, type CopyPart, copyEdits, withMarks } from '../photo-edit';
import { turnedCrop, exportMax, photoFileName } from '../photo-view';
import { render, retouched, EXPORT_MAX, placedFor, copyPicture, COPY_MAX } from '../photo-file';
import { PREVIEW_MAX, PAINT_MAX } from './parts';
import { useExportSettings, saveExport, COPIED, NOT_COPIED, emailDrawn } from './copyAndExport';
import type { WithFill } from './useFill';

export function photoChanges(w: WithFill) {
  const {
    photos, edits, geometry, img, brush, open, setBusy, albumName, onEditInPaint,
  } = w;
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
    if (!img || !open) return;
    setBusy('Exporting…');
    await new Promise((r) => setTimeout(r, 30));
    const c = render(img, exportMax(exportSettings, EXPORT_MAX), edits, false, await placedFor(edits, albumName, photos.read));
    setBusy(await saveExport(photos, open.path, c, exportSettings) ?? '');
  };
  // Copy photo (Ctrl+C) and Email: the photo as it shows, for a slide, a document or a message.
  const copyPhoto = () => {
    if (!img || !open) return;
    setBusy('Copying…');
    void copyPicture(placedFor(edits, albumName, photos.read).then((over) => render(img, COPY_MAX, edits, false, over))).then(() => setBusy(COPIED), () => setBusy(NOT_COPIED));
  };
  const photoParcel = (): Parcel | null => {
    if (!img || !open) return null;
    const title = photoFileName(open.path, 'image/jpeg').replace(/\.[^.]+$/, '');
    return { from: { title, path: `photos/${open.path}` }, picture: async () => pictureFile(render(img, COPY_MAX, edits, false, await placedFor(edits, albumName, photos.read)).toDataURL('image/jpeg', 0.92), title) };
  };
  const emailPhoto = async () => {
    if (!img || !open) return;
    setBusy('Making the email…');
    await new Promise((r) => setTimeout(r, 30));
    await emailDrawn(photos, open.path, render(img, exportMax(exportSettings, EXPORT_MAX), edits, false, await placedFor(edits, albumName, photos.read)), exportSettings);
    setBusy('');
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
  return {
    setGeometry, lens, setLens, rotate, add, remove, auto, toggleAuto, basic, setBasic, spots, addSpot, setSpots,
    shownSpots, copyNow, pasteNow, revert, exportSettings, setExportSettings, exportIt, copyPhoto, photoParcel, emailPhoto,
    editInPaint,
  };
}

export type WithPhotoChanges = WithFill & ReturnType<typeof photoChanges>;
