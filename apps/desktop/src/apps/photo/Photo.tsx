import { useIn } from '../../common/between/handing';
import { EmptyState } from '../../common/basics/EmptyState';
import type { DragEvent } from 'react';
import { filterOf, lookOf, MAX_SNAPSHOTS, unedited, isFound, MAX_IMAGES, BLEND_NAMES, type Blend, BLENDS, AMOUNT_GROUPS, AMOUNT_NAMES, ONE_WAY, ZONES, ZONE_NAMES, CHANNELS, CHANNEL_NAMES, straightCurve, withCurve, BANDS, BAND_NAMES, withBand, type AreaKind, FILTERS, withFilter, withLook, LENS_SLIDERS, isPlainLens, isPlain, plainGeometry, type PhotoEdits, type Geometry, turnedSize } from './photo-edit';
import { photoName, flippedCrop, exportWords, HANDLES, groupChanged, resetGroup, ASPECTS, photoFile } from './photo-view';
import type { PhotosState } from './usePhotos';
import { WhyThis, ReviewActions } from '../../review/ReviewBar';
import { type MenuEntry, ToolbarUndoFrom, AppMenu, ToolbarControls, ToolbarItem, HoldButton, BeforeAfter, PointMenu, PanelTab, Menu, Select, TextField, type PanelSpec, useInspector, useNoSide, useOneBar, useStepBack, PanelLayout } from '../../ui';
import { ExportDialog } from './PhotoExport';
import { EMAIL_NEEDS_ACCOUNT } from '../../common/between/email-file';
import { PhotoEditBar, PhotoOver } from './PhotoBar';
import { PrintSheet } from './PhotoPrint';
import { HdrSheet } from './PhotoHdr';
import { PanoSheet } from './PhotoPano';
import { PhotoMakePage } from './PhotoMake';
import { ColourWheel } from '../../common/media/ColourWheel';
import { copyParts, PASTE_HINT, CopyEditsDialog, CopyEdits, ExportOptions } from './editor/copyAndExport';
import { PhotoTabs, OutputTools, Slider, Section, AMOUNT_TINTS, CurveEditor, bandTint, AREA_NAMES, Snapshots, Filmstrip } from './editor/controls';
import { EDIT_TAB, Icon, PLUS, CLOSE, type Tab } from './editor/parts';
import { Slideshow } from './editor/slideshow';
import { Marks, addToFirstAlbum, PhotoGrid } from './editor/grid';
import { PhotoInfoButton, Keywords, People } from './editor/details';
import './photo.css';
import { usePhotoState } from './editor/usePhotoState';
import { usePhotoDrawing } from './editor/usePhotoDrawing';
import { usePhotoReview } from './editor/usePhotoReview';
import { placedPictures } from './editor/placedPictures';
import { useAreas } from './editor/useAreas';
import { useFill } from './editor/useFill';
import { photoChanges } from './editor/photoChanges';
import { usePhotoKeys } from './editor/usePhotoKeys';
import { useCropping } from './editor/useCropping';
import { useParts } from './editor/useParts';
import { useUnder } from './editor/useUnder';
import { EditModes, FewSettings, Improve } from './editor/EditCard';
import { SayWhat } from '../../ui/BesideCard';
import type { Later } from './editor/later';

/** A share as a percentage: "0%", "0.4%", "12%". */
const percent = (share: number) => (share <= 0 ? '0%' : share < 0.1 ? `${Math.max(0.1, Math.round(share * 1000) / 10)}%` : `${Math.round(share * 100)}%`);

/** How many edits the photo has: its adjustments, and its spots, its crop and its lens corrections as one each. */
const editCount = (e: PhotoEdits) => e.adjustments.length + (e.images?.length ?? 0) + (e.retouch?.length ? 1 : 0) + (isPlain(e.geometry) ? 0 : 1) + (isPlainLens(e.lens) ? 0 : 1);

/** The picture's size in pixels as it will export: turned and cropped. */
function shownSize(img: HTMLImageElement, g: Geometry): string {
  const [w, h] = turnedSize(img.naturalWidth, img.naturalHeight, g.turns);
  return `${Math.round(w * g.crop.w)} × ${Math.round(h * g.crop.h)}`;
}

const TABS: readonly { id: Tab; name: string }[] = [{ id: 'adjust', name: 'Adjust' }, { id: 'filters', name: 'Filters' }, { id: 'crop', name: 'Crop' }, { id: 'retouch', name: 'Retouch' }, { id: 'fill', name: 'Fill' }];

const TAB_LABELS: Record<Tab, string> = { adjust: 'Adjustments', filters: 'Filters', crop: 'Crop', retouch: 'Retouch', fill: 'Fill', snapshots: 'Snapshots' };

/** The open photo: the album's grid, or one photo with Adjust, Filters and Crop beside it, and Mobius's change to keep. */
/** `working`: Mobius's turn is still running, so its change shows as it lands and Keep and Discard wait for the end. */
export function PhotoEditor({ photos, review, working = false, changed, listPanels = [], canEmail = false, onAsk, onEditInPaint, onServices }: { /** Asks Mobius about the open photo. */ onAsk?: (words: string) => void; /** Whether Mail has an account to write a message from. */ canEmail?: boolean; /** Settings, AI services: where a service that makes pictures is connected. */ onServices?: () => void; photos: PhotosState; review?: { conversation: string } | null; working?: boolean; /** Edit in Paint: the photo as it shows (edits and all), full size, for a new Paint picture. */ onEditInPaint?: (pixels: HTMLCanvasElement, source: string | undefined, name: string) => Promise<unknown> | void; /** Photos Mobius edited, waiting for Keep. */ changed?: ReadonlySet<string>; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[] }) {
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const files = [...e.dataTransfer.files].filter(photoFile);
    const album = photos.album ?? photos.albums[0]?.name;
    if (files.length) void (album ? photos.addFiles(album, files) : addToFirstAlbum(photos, files));
  };
  const one = useOneBar();
  const noSide = useNoSide();
  if (!photos.available) return <PanelLayout app="photo" panels={listPanels}><section className="photo-page empty" aria-label="Photo"><EmptyState app="photo" title="Photo is not available here" /></section></PanelLayout>;
  if (photos.maker.open) return <PanelLayout app="photo" panels={listPanels}><PhotoMakePage photos={photos} onServices={onServices} /></PanelLayout>;
  if (photos.browsing || !photos.open) return <PanelLayout app="photo" panels={listPanels}><PhotoGrid photos={photos} canEmail={canEmail} onDrop={onDrop} changed={changed} /></PanelLayout>;
  // Filmstrip (bottom dock, shown): the album's photos in a row under the open one, to step through them.
  const filmstrip: PanelSpec = { id: 'filmstrip', name: 'Filmstrip', dock: 'bottom', shown: true, ...(noSide ? { size: 84, min: { height: 84 } } : { size: 112 }), render: () => <Filmstrip photos={photos} changed={changed} /> };
  // One photo open is Photo's studio layout (docs/design/layout-families.md): the album list steps aside so the
  // picture has the room, and comes back with the album. Shown again here, it stays shown for editing.
  // In the new look the left panel is there anyway, with what is open, so the albums stay in it.
  const aside = one ? listPanels : listPanels.map((p) => ({ ...p, shown: false }));
  return <PanelLayout app="photo" mode="edit" panels={[...aside, filmstrip]}><PhotoView photos={photos} canEmail={canEmail} {...(onAsk ? { onAsk } : {})} {...(onEditInPaint ? { onEditInPaint } : {})} review={review} working={working} onDrop={onDrop} /></PanelLayout>;
}

export { drawerFor } from './editor/parts';
export { PhotoSidebar } from './editor/sidebar';

function PhotoView({ photos, canEmail, review, working, onDrop, onAsk, onEditInPaint }: { photos: PhotosState; onAsk?: (words: string) => void; canEmail: boolean; review?: { conversation: string } | null; working: boolean; onDrop: (e: DragEvent) => void; onEditInPaint?: (pixels: HTMLCanvasElement, source: string | undefined, name: string) => Promise<unknown> | void }) {
  const later = {} as Later;
  const before1 = { photos, canEmail, review, working, onDrop, onAsk, onEditInPaint };
  const w1 = { ...before1, ...usePhotoState(before1) };
  const w2 = { ...w1, ...usePhotoDrawing(w1) };
  const w3 = { ...w2, ...usePhotoReview(w2) };
  const w4 = { ...w3, ...placedPictures(w3) };
  const w5 = { ...w4, ...useAreas(w4) };
  const w6 = { ...w5, ...useFill(w5) };
  const w7 = { ...w6, ...photoChanges(w6) };
  const w8 = { ...w7, ...usePhotoKeys(w7) };
  const w9 = { ...w8, ...useCropping(w8) };
  const w = { ...w9, ...useParts(w9) };
  Object.assign(later, w);
  const {
    open, sel, changed, images, edits, geometry, shown, img, copyPhoto, photoParcel, cropping, lift, snapshot, editInPaint,
    emailPhoto, at, setSlides, setPrinting, slideList, setHdr, setPano, one, tab, setTab, showPanel, auto, toggleAuto,
    comparing, rotate, setGeometry, setComparing, copyNow, setChoosingCopy, pasteNow, revert, setExportOpen,
    exportSettings, exportOpen, setExportSettings, exportIt, choosingCopy, hdr, pano, slides, printing, draw, backTo,
    back, order, copyNumber, hold, zoomed, retouching, filling, go, libraryKeywords, libraryPeople, findPeople, busy,
    frame, painting, setPhotoMenu, setZoomed, before, photoMenu, pick, pickBox, placeDown, placeMove, placeUp,
    nudgePicture, split, beforeCanvas, setSplit, clip, clipCanvas, picking, pickNeutral, found, paint, foundCanvas,
    brushDown, brushMove, brushUp, brushRing, maskCanvas, fillBusy, fillDown, fillMove, fillUp, fillStrokes, fillMade,
    fillCanvas, addSpot, shownSpots, cropDown, cropMove, cropUp, nudgeCrop, keep, discard, bins, clipped, setClip,
    others, addPicture, add, remove, removePicture, placed, baseThumb, setPicked, set, closed, toggleSection,
    setPicking, channel, setChannel, band, setBand, findArea, setPaint, finding, basic, setBasic, tiles, brush,
    setBrush, spots, setSpots, discardFill, anotherFill, keepFill, fillPrompt, setFillPrompt, runFill, painted,
    setFillStrokes, aspect, chooseAspect, lens, setLens, setAspect, naming, setNaming, noSide, few, setAllSettings, hinting, hintCanvas,
  } = w;
  const beside = useInspector();
  // With no side bar the button at the top left goes back to the album first, by its name.
  useStepBack('photo', noSide && open ? { label: backTo ?? 'Photos', run: back } : null);
  const dark = useUnder(shown, noSide && zoomed && !cropping, edits);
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
  /** Opens Make pictures with this photo, as it shows, to work from. */
  const makeLikeThis = () => {
    const now = shown.current;
    if (!now) return;
    photos.maker.addFrom([{ dataUrl: now.toDataURL('image/jpeg', 0.92), name: photoName(open.path) }]);
    photos.maker.setOpen(true);
  };
  const photoOut: MenuEntry[] = [{ label: 'Copy photo', keys: 'Ctrl+C', disabled: !img, run: copyPhoto }, { label: 'Use in…', disabled: !img, run: () => { const p = photoParcel(); if (p) useIn([p]); } }, { label: 'Make a copy', keys: "Ctrl+'", run: () => void photos.duplicatePhoto(open.path) }, { label: 'Lift the subject', disabled: !img || cropping, run: lift.start }, { label: 'Make pictures like this…', disabled: !img || cropping, run: makeLikeThis }, { label: 'Take a snapshot', disabled: (edits.snapshots?.length ?? 0) >= MAX_SNAPSHOTS, run: snapshot }, ...(onEditInPaint ? [{ label: 'Edit in Paint', keys: 'Ctrl+E', separated: true, run: () => void editInPaint() }] : []), canEmail ? { label: 'Email…', disabled: !img, run: () => void emailPhoto() } : EMAIL_NEEDS_ACCOUNT, { label: 'Play slideshow', keys: 'Ctrl+Enter', separated: true, disabled: at < 0, run: () => setSlides(Math.max(0, at)) }, { label: 'Print…', keys: 'Ctrl+P', run: () => setPrinting(true) }, { label: 'Merge to HDR…', disabled: slideList.length < 2 || at < 0, run: () => setHdr(true) }, { label: 'Merge to panorama…', disabled: slideList.length < 2 || at < 0, run: () => setPano(true) }];
  /** Where the chosen adjustment applies. */
  const where = sel && (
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
  );
  /** The settings of a picture placed over the photo. */
  const picked = pick && (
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
  );
  const many = `${at >= 0 ? `${at + 1} of ${order.length}` : ''}${copyNumber ? ` · Copy ${copyNumber}` : ''}`;
  const count = photos.saved ? (unedited(edits) ? 'No edits' : `${editCount(edits) === 1 ? '1 edit' : `${editCount(edits)} edits`} · Original kept`) : 'Saving…';
  const settingsRow = <p className="photo-card-foot"><button type="button" onClick={() => setAllSettings(few)}>{few ? 'All settings' : 'Fewer settings'}</button><span role="status">{count}</span></p>;
  const goTo = (t: Tab) => { setTab(t); showPanel('adjust'); };
  const more: MenuEntry[] = [{ label: 'Fill', detail: 'Take something out or put something in', checked: tab === 'fill', run: () => setTab('fill') }, { label: 'Snapshots', detail: 'Looks kept by name', checked: tab === 'snapshots', run: () => setTab('snapshots') },
    { label: 'Show clipping', keys: 'J', separated: true, checked: clip, run: () => setClip((on) => !on) }, { label: 'All settings', checked: !few, run: () => { setTab('adjust'); setAllSettings(few); } }];
  return (
    <section className="photo-page photo-view" data-under={dark ? 'dark' : undefined} data-to-edge={dark || undefined} aria-label="Photo" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      {/* The photo's controls, in the window's toolbar after its name: where it sits, how it is edited, and what to do. */}
      <ToolbarUndoFrom canUndo={photos.canUndo} canRedo={photos.canRedo} />
      {one && <PhotoEditBar tab={tab} onTab={goTo} {...(noSide ? { desk: { note: many, picked: edits.flag === 'pick', onPick: () => void photos.mark(open.path, { flag: edits.flag === 'pick' ? null : 'pick' }), away: !beside.open } } : {})} auto={{ on: auto !== undefined, toggle: toggleAuto }} comparing={comparing}
        turn={{ left: rotate, flipped: geometry.flip, flip: () => setGeometry({ ...geometry, flip: !geometry.flip, crop: flippedCrop(geometry.crop) }) }} onCompare={() => setComparing((c) => !c)}
        onCopy={() => copyNow(copyParts())} onChooseCopy={() => setChoosingCopy(true)} onPaste={photos.copied ? pasteNow : null} pasteTitle={PASTE_HINT(photos.copied)}
        onRevert={unedited(edits) ? null : revert} onExport={img ? () => setExportOpen(true) : null} exportAs={exportWords(exportSettings)} make={photoOut} />}
      {exportOpen && <ExportDialog count={1} settings={exportSettings} onChange={setExportSettings} out={{ folder: photos.exportFolder, choose: photos.chooseExportFolder }} onExport={() => void exportIt()} onClose={() => setExportOpen(false)} />}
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
          <ExportOptions settings={exportSettings} onChange={setExportSettings} out={{ folder: photos.exportFolder, choose: photos.chooseExportFolder }} onExport={() => void exportIt()} />
        </ToolbarItem>
      </ToolbarControls>}
      {photos.message && <p className="tasks-message" role="alert">{photos.message}</p>}
      {one && !noSide && <PhotoOver>
        <button type="button" className="photo-over-back" aria-label={`Back to ${backTo ?? 'the album'}`} title={`Back to ${backTo ?? 'the album'} (Esc)`} onClick={back}><Icon d="M12.5 4.5L7 10l5.5 5.5" /><span>{backTo}</span></button>
        <span className="photo-meta">{at >= 0 ? `${at + 1} of ${order.length}` : ''}{copyNumber ? ` · Copy ${copyNumber}` : ''}</span>
        <HoldButton hold={hold} />
      </PhotoOver>}
      <div className="photo-body">
        <div className="photo-stage" data-zoomed={zoomed || undefined} data-cropping={cropping || undefined}>
          {!cropping && !retouching && !filling && at > 0 && <button type="button" className="photo-step prev glass-clear" aria-label="Previous photo" title="Previous photo (←)" onClick={() => go(-1)}><Icon d="M12.5 4.5L7 10l5.5 5.5" /></button>}
          {!cropping && !retouching && !filling && at >= 0 && at < order.length - 1 && <button type="button" className="photo-step next glass-clear" aria-label="Next photo" title="Next photo (→)" onClick={() => go(1)}><Icon d="M7.5 4.5L13 10l-5.5 5.5" /></button>}
          {/* The photo's facts along the foot of the content, as the mock has them: its name and size as it will export. */}
          <p className="photo-info" role={noSide ? undefined : 'status'} data-floats={noSide || undefined}>
            <span>{one ? '' : `${photoName(open.path)}${img ? ` · ${shownSize(img, geometry)}` : ''}`}</span>
            <span className="photo-about glass-over">
              <Marks rating={edits.rating ?? 0} flag={edits.flag} label={edits.label} onMark={(m) => void photos.mark(open.path, m)} />
              <PhotoInfoButton made={edits.made} info={photos.info} size={img ? shownSize(img, geometry) : ''} />
              <Keywords keywords={edits.keywords ?? []} known={libraryKeywords} onChange={(keywords) => void photos.mark(open.path, { keywords })} />
              <People img={img} faces={edits.people} known={libraryPeople} onFind={findPeople} onChange={(people) => void photos.mark(open.path, { people })} />
              {noSide && <HoldButton hold={hold} />}
              {!one && <button type="button" className="photo-keywords-open" aria-pressed={comparing} aria-label="Compare before and after" title="Compare before and after (Y)" onClick={() => setComparing((c) => !c)}><Icon d="M10 3.5v13M4.5 5.5h11v9h-11z" /><span>Compare</span></button>}
            </span>
            <span>{noSide ? '' : busy || count}</span>
          </p>
          {noSide && <p className="photo-busy" role="status">{busy && <span className="glass-over">{busy}</span>}</p>}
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
            {hinting && <canvas ref={hintCanvas} className="photo-brush-mask photo-found-mask" aria-hidden="true" />}
            {found && paint.show && !few && <canvas ref={foundCanvas} className="photo-brush-mask photo-found-mask" aria-hidden="true" />}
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
        <PanelTab id="adjust" name={one ? 'Edit' : 'Adjust'} beside="Edit">
        <div className="photo-page photo-dock" data-card={noSide || undefined} data-few={(few && tab === 'adjust') || undefined}>
        <aside className="photo-panel" id="photo-tabpanel" role={one ? 'region' : 'tabpanel'} aria-label={TAB_LABELS[tab]}>
          {noSide && <EditModes tab={tab} setTab={setTab} more={more} />}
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
              {noSide && <Improve on={auto !== undefined} disabled={!img} run={toggleAuto} />}
              {few ? <FewSettings w={w} placed={picked} own={sel && (area?.kind === 'brush' || area?.kind === 'ellipse' || area?.kind === 'below' || area?.kind === 'above') ? where : null} /> : <>
              {noSide && settingsRow}
              <div className="photo-panel-head">
                <span className="photo-panel-title">Layers</span>
                {!noSide && <button type="button" className="photo-chip" aria-pressed={auto !== undefined} title="Let Photo set the light and color" onClick={toggleAuto}>Auto
                </button>}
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
              {pick ? picked : sel ? (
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
                    <div className="colour-wheels" role="group" aria-label="Color wheels">
                      {ZONES.map((z) => (
                        <ColourWheel key={z} zone={z} name={ZONE_NAMES[z]} tint={sel.grade?.[z]} onChange={(next, tag) => set(tag, (a) => {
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
                  {where}
                    <button type="button" className="photo-delete" onClick={() => remove(sel.id)}>Delete adjustment</button>
                </div>
              ) : (
                <div className="photo-adjust photo-basic" role="group" aria-label="Basic adjustments">
                  {(['exposure', 'contrast', 'warmth'] as const).map((k) => <Slider key={k} label={AMOUNT_NAMES[k]} value={basic?.[k] ?? 0} tint={AMOUNT_TINTS[k]} onChange={(v) => setBasic(k, v)} />)}
                </div>
              )}
              </>}
              {few && settingsRow}
              {noSide && onAsk && <SayWhat onAsk={onAsk} busy={working} />}
            </>
          )}
          {noSide && tab !== 'adjust' && <p className="photo-card-foot"><span role="status">{count}</span></p>}
          {tab === 'snapshots' && <Snapshots photos={photos} naming={naming} setNaming={setNaming} />}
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
        {!noSide && <PanelTab id="snapshots" name="Snapshots">
          <div className="photo-page photo-dock"><Snapshots photos={photos} naming={naming} setNaming={setNaming} /></div>
        </PanelTab>}
      </div>
    </section>
  );
}
