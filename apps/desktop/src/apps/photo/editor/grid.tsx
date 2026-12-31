// The photos of an album as a grid, and smart albums.
import { useIn } from '../../../common/between/handing';
import { parcelOf } from '../../../common/between/work-picture';
import { createPortal } from 'react-dom';
import { ContextMenu } from '../../../common/basics/ContextMenu';
import { EmptyState } from '../../../common/basics/EmptyState';
import { EXAMPLE_LABEL, PHOTO_EXAMPLE } from '../../../common/library/examples';
import { PicturePreview } from '../../../common/library/StartChoices';
import { useState, useRef, useEffect, type DragEvent, useMemo, type KeyboardEvent as ReactKeyboardEvent, Fragment } from 'react';
import { type Label, LABELS, parseEdits, copyEdits } from '../photo-edit';
import { type SmartAlbum, type SmartRule, inSmartAlbum, SMART_FIELDS, type SmartField, smartDefault, MAX_RULES, type Showing, SHOWING, keywordsIn, shows, hasKeyword, zoomStep, exportMax, surveyPick, markKey, PHOTO_ACCEPT, SORTS, GRID_SIZES, exportWords, monthOf, takenWords } from '../photo-view';
import { type PhotosState, SMART_PREFIX, RECENTLY_DELETED, spansLibrary, albumTitle } from '../usePhotos';
import { Menu, Dialog, Button, TextField, Select, useOneBar, type MenuEntry, OverMenu, AppMenu, ToolbarControls, ToolbarItem } from '../../../ui';
import { ExportDialog } from '../PhotoExport';
import { loadImage, placedFor, render, EXPORT_MAX, copyPicture, drawPhoto, COPY_MAX } from '../photo-file';
import { EMAIL_NEEDS_ACCOUNT } from '../../../common/between/email-file';
import { PHOTO_ICONS, PhotoLibraryBar, PhotoOver } from '../PhotoBar';
import { PrintSheet } from '../PhotoPrint';
import { HdrSheet } from '../PhotoHdr';
import { PanoSheet } from '../PhotoPano';
import { DupesSheet } from '../PhotoDupes';
import { Icon, FLAG, STAR, CLOSE, THUMB_MAX, SHOW_KEY, ZOOM_KEY, drawerFor, typing, printKey, LIBRARY_TAB, PLUS, TRASH, markLabel, DRAG_TYPE } from './parts';
import { copyParts, useExportSettings, saveExport, NOT_COPIED, COPIED, emailDrawn, copyKey, ExportOptions } from './copyAndExport';
import { slideKey, Slideshow, Survey } from './slideshow';
import { PhotoTabs, OutputTools } from './controls';


/** The open photo's stars and flag, at the foot of the content: click a star (again to take it off), or the flag. */
export function Marks({ rating, flag, label, onMark }: { rating: number; flag: 'pick' | 'reject' | undefined; label: Label | undefined; onMark: (m: { rating?: number; flag?: 'pick' | 'reject' | null; label?: Label | null }) => void }) {
  return (
    <span className="photo-marks" role="group" aria-label="Stars and flag">
      <button type="button" className="photo-mark-flag" aria-pressed={flag === 'pick'} aria-label="Pick" title="Pick (P); U takes the flag off" onClick={() => onMark({ flag: flag === 'pick' ? null : 'pick' })}><Icon d={FLAG} /></button>
      <button type="button" className="photo-mark-flag" data-reject aria-pressed={flag === 'reject'} aria-label="Reject" title="Reject (X)" onClick={() => onMark({ flag: flag === 'reject' ? null : 'reject' })}><Icon d="M6 6l8 8M14 6l-8 8" /></button>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" className="photo-star" aria-pressed={rating >= n} aria-label={`${n} ${n === 1 ? 'star' : 'stars'}`} title={`${n} ${n === 1 ? 'star' : 'stars'} (${n}); 0 takes them off`} onClick={() => onMark({ rating: rating === n ? 0 : n })}><Icon d={STAR} /></button>
      ))}
      {/* Colour labels, as Lightroom's: 6 to 9, the same key again (or a click) takes it off. */}
      <Menu label="Color label" align="center" entries={LABELS.map((l) => ({ label: l.name, keys: l.key, checked: label === l.id, icon: <span className="photo-label-dot" data-label={l.id} />, run: () => onMark({ label: label === l.id ? null : l.id }) }))}
        trigger={<button type="button" className="photo-label" data-label={label} aria-label={label ? `${LABELS.find((l) => l.id === label)?.name} label` : 'Color label'} title="Color label (6 to 9)"><span /></button>} />
    </span>
  );
}

/** Making or changing a smart album: its name, whether all rules or any must match, and the rules, with a live count. */
export function SmartAlbumDialog({ photos, album, onClose }: { photos: PhotosState; album: SmartAlbum | null; onClose: () => void }) {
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

/** A name typed in place (a photo or an album): Enter keeps it, Escape or leaving puts the old one back. */
export function RenameField({ label, value, onDone }: { label: string; value: string; onDone: (name: string | null) => void }) {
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

/** Small pictures of an album's photos with their edits, made one at a time and kept while the app is open. */
export const THUMBS = new Map<string, string>();
export function useThumbs(read: PhotosState['read'], paths: readonly { path: string; modified: number }[], kind = '') {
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
export const forgetThumb = (path: string) => { for (const k of THUMBS.keys()) if (k.startsWith(`${path}@`)) THUMBS.delete(k); };

/** Photos chosen or dropped before there is any album: the first one is made for them. */
export async function addToFirstAlbum(photos: PhotosState, files: readonly File[], edits?: string): Promise<void> {
  const made = await photos.createAlbum('Photos');
  if (!made) return;
  photos.showAlbum(made);
  await photos.addFiles(made, files, edits);
}

/** The album's photos as a grid of square pictures, as Photos shows a library. */
export function PhotoGrid({ photos, canEmail, onDrop, changed }: { photos: PhotosState; canEmail: boolean; onDrop: (e: DragEvent) => void; /** Photos Mobius edited, waiting for Keep: dashed. */ changed?: ReadonlySet<string> }) {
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
    const said = await saveExport(photos, p.path, render(img, exportMax(exportSettings, EXPORT_MAX), edits, false, placed), exportSettings, quiet);
    if (said && !quiet) photos.setMessage(said);
    return said;
  };
  const failed = (e: unknown) => photos.setMessage(e instanceof Error ? e.message : NOT_COPIED);
  const copyPhoto = (path: string) => { photos.setMessage('Copying…'); void copyPicture(drawPhoto(path, COPY_MAX, photos.read)).then(() => photos.setMessage(COPIED), () => photos.setMessage(NOT_COPIED)); };
  const emailPhoto = (path: string) => void drawPhoto(path, exportMax(exportSettings, EXPORT_MAX), photos.read).then((c) => emailDrawn(photos, path, c, exportSettings)).catch(failed);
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
    if (here && !bin && copyKey(e)) { e.preventDefault(); copyPhoto(here.path); return; }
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
        <EmptyState app="photo" title="No photos yet" line="Choose pictures, or drop them on the window. They are copied into an album; the ones you chose are never changed." action={{ label: 'Add photos', run: () => picker.current?.click() }} also={{ label: 'New empty album', run: () => void photos.createAlbum('Album').then((made) => { if (made) photos.showAlbum(made); }) }}
          startsLabel={EXAMPLE_LABEL} starts={[{ id: 'make', name: 'Make pictures from words', preview: <span className="photo-start-make" aria-hidden="true">{PHOTO_ICONS.make}</span>, run: () => photos.maker.setOpen(true) }, { id: 'clouds', name: PHOTO_EXAMPLE.name, preview: <PicturePreview src={PHOTO_EXAMPLE.picture} />, run: () => void PHOTO_EXAMPLE.open().then((e) => addToFirstAlbum(photos, [e.file], e.edits)) }]} />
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
      {one && <PhotoLibraryBar onAdd={album ? () => picker.current?.click() : null} onMake={bin ? null : () => photos.maker.setOpen(true)} show={showEntries} sort={sortEntries}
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
      {exportOpen && <ExportDialog count={toExport} settings={exportSettings} onChange={setExportSettings} out={{ folder: photos.exportFolder, choose: photos.chooseExportFolder }} onExport={() => void exportShown()} onClose={() => setExportOpen(false)} />}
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
            <ExportOptions settings={exportSettings} onChange={setExportSettings} out={{ folder: photos.exportFolder, choose: photos.chooseExportFolder }} />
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
          { action: 'copy', label: 'Copy photo', keys: 'Ctrl+C', run: () => copyPhoto(menu.path) },
          { label: 'Use in…', run: () => useIn([parcelOf(`photos/${menu.path}`)]) },
          { label: 'Export', action: 'share', run: () => void exportFrom(menu) },
          canEmail ? { label: 'Email…', run: () => emailPhoto(menu.path) } : EMAIL_NEEDS_ACCOUNT,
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
