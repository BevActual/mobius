/**
 * Paint (docs/design/paint.md): painting and drawing with brushes, in layers, kept as OpenRaster files. The Pictures
 * panel lists them; the page is the picture, with the tools in the window's toolbar and the Layers panel at the right.
 */
import { createPortal } from 'react-dom';
import { Fragment, useState, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { ContextMenu } from '../../common/basics/ContextMenu';
import { EmptyState } from '../../common/basics/EmptyState';
import { SideNew } from '../../common/library/SideNew';
import { ToolbarUndoFrom, ToolbarControls, ToolbarItem, AppMenu, type MenuEntry, Button, Slider, Segmented, useToolbarTabs, AppSidebar, SidebarSearch, Dialog, TextField, Select, type PanelSpec, useListAside, useOneBar, useNoSide, PanelLayout, useListPlace } from '../../ui';
import { roomIn, SIZES, MAX_SIDE } from './paint-doc';
import { PaintBetween, PaintPlaced } from './PaintBetween';
import { PaintMouths } from './PaintMouths';
import { useVoiceWords } from './useVoiceWords';
import { PaintBar } from './PaintBar';
import { PaintHand } from './PaintHand';
import { textBox, fontOf, LINE_HEIGHT } from './paint-text';
import { degrees } from './paint-select';
import { type PaintingStyle, PAINTING_STYLES } from './paint-by-hand';
import { FILTERS } from './paint-filter';
import { lengthOf, covers } from './paint-timeline';
import { PaintTimeline } from './PaintTimeline';
import { MAX_SOUNDS } from './paint-sound';
import { PaintToVideo, type ToVideo } from './PaintToVideo';
import type { PaintState } from './usePaint';
import { onCommand } from '../../common/basics/commands';
import { TOOLS, Icon, NameField, inField } from './canvas/parts';
import { fileEntries, SizeDialog, ExportDialog, usedOn, openFile } from './canvas/dialogs';
import { LayersPanel } from './canvas/layers';
import './paint.css';
import { usePaintState } from './canvas/usePaintState';
import { usePaintView } from './canvas/usePaintView';
import { useCanvasDrawing } from './canvas/useCanvasDrawing';
import { strokes } from './canvas/strokes';
import { movingPieces } from './canvas/movingPieces';
import { pointerTools } from './canvas/pointerTools';
import { useFillAndFilters } from './canvas/useFillAndFilters';
import { useSelectCommands } from './canvas/useSelectCommands';
import { usePaintKeys } from './canvas/usePaintKeys';
import { toolSettings } from './canvas/toolSettings';
import type { Later } from './canvas/later';

/** The pictures, newest first, each with a small picture of itself. */
const PAINT_TABS = [{ id: 'home', label: 'Draw', key: 'D' }, { id: 'select', label: 'Select', key: 'S' }, { id: 'adjust', label: 'Adjust', key: 'A' }, { id: 'image', label: 'Image', key: 'I' }] as const;

function PaintTabs() {
  useToolbarTabs(PAINT_TABS);
  return null;
}

const barText = (label: string, title: string, onClick: () => void, disabled = false, pressed?: boolean) => (
  <button type="button" className="strip-btn bar-text-btn" title={title} disabled={disabled}
    {...(pressed === undefined ? {} : { 'aria-pressed': pressed })} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{label}</button>
);

export function PaintSidebar({ paint }: { paint: PaintState }) {
  const [query, setQuery] = useState('');
  const [making, setMaking] = useState(false);
  const [menu, setMenu] = useState<{ name: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const shown = query.trim() ? paint.list.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase())) : paint.list;
  const thumbs = useThumbs(paint);
  return (
    <AppSidebar label="Pictures" className="paint-side">
      <SideNew item="picture" onNew={() => setMaking(true)} />
      <SidebarSearch label="Search pictures" placeholder="Search pictures" value={query} onChange={setQuery} />
      <nav aria-label="Pictures">
        {query.trim() && shown.length === 0 && <p className="side-empty">No pictures match.</p>}
        {/* No "Pictures" heading under a panel already called Pictures; an empty list says nothing, the page does. */}
        {shown.length > 0 && <ul role="list" className="ui-side-list">
        {shown.map((p) => (
          <li key={p.name}>
            {renaming === p.name ? (
              <div className="list-row paint-row" data-renaming>
                <NameField label="Picture name" value={p.name} onDone={(n) => { setRenaming(null); if (n) void paint.rename(p.name, n); }} />
              </div>
            ) : (
              <button type="button" className="list-row paint-row" aria-current={paint.open?.name === p.name ? 'page' : undefined} onClick={() => void paint.openPicture(p.name)}
                onContextMenu={(e) => { e.preventDefault(); setMenu({ name: p.name, x: e.clientX, y: e.clientY }); }}
                onKeyDown={(e) => { if (e.key === 'F2') { e.preventDefault(); setRenaming(p.name); } }}>
                <span className="paint-thumb" aria-hidden="true">{thumbs(p) && <img src={thumbs(p)} alt="" />}</span>
                <span className="list-name">{p.name}</span>
                {p.width && p.height ? <span className="paint-size">{p.width} × {p.height}</span> : null}
              </button>
            )}
          </li>
        ))}
        </ul>}
      </nav>
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={menu.name} onClose={() => setMenu(null)} items={[
          { action: 'open', label: 'Open', run: () => void paint.openPicture(menu.name) },
          { action: 'rename', label: 'Rename', keys: 'F2', run: () => setRenaming(menu.name) },
          { action: 'delete', label: 'Delete', danger: true, separated: true, run: () => void paint.remove(menu.name) },
        ]} />,
        document.body,
      )}
      {making && <NewPicture paint={paint} onClose={() => setMaking(false)} />}
    </AppSidebar>
  );
}

const THUMBS = new Map<string, string>();

function useThumbs(paint: PaintState) {
  const [, setStamp] = useState(0);
  const key = paint.list.map((p) => `${p.name}@${p.modified}`).join('|');
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const p of paint.list) {
        const k = `${p.name}@${p.modified}`;
        if (THUMBS.has(k)) continue;
        const got = await window.mobius?.paint?.thumbnail(p.name).catch(() => null);
        if (!live) return;
        if (got && !isNotesFailure(got)) { THUMBS.set(k, `data:image/png;base64,${got.data}`); setStamp((n) => n + 1); }
      }
    })();
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (p: { name: string; modified: number }) => THUMBS.get(`${p.name}@${p.modified}`);
}

/** New picture: a name and a size (a preset, or typed). */
function NewPicture({ paint, onClose }: { paint: PaintState; onClose: () => void }) {
  const [name, setName] = useState('Untitled picture');
  const [preset, setPreset] = useState(SIZES[0]!.id);
  const [w, setW] = useState(String(SIZES[0]!.width));
  const [h, setH] = useState(String(SIZES[0]!.height));
  const width = Math.round(Number(w)), height = Math.round(Number(h));
  const ok = width >= 1 && height >= 1 && width <= MAX_SIDE && height <= MAX_SIDE;
  const make = async () => { if (!ok) return; onClose(); await paint.create(name, width, height); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="New picture" className="paint-new"
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={() => void make()}>Create</Button></>}>
      <TextField label="Name" value={name} maxLength={80} autoFocus onFocus={(e) => e.currentTarget.select()} onChange={setName} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void make(); } }} />
      <Select label="Size" value={preset} choices={[...SIZES.map((s) => ({ value: s.id, label: s.label })), { value: 'own', label: 'Your own size' }]}
        onChange={(v: string) => { setPreset(v); const s = SIZES.find((x) => x.id === v); if (s) { setW(String(s.width)); setH(String(s.height)); } }} />
      <div className="paint-new-size">
        <TextField label="Width" unit="px" inputMode="numeric" value={w} onChange={(v) => { setW(v.replace(/\D/g, '')); setPreset('own'); }} error={width > MAX_SIDE ? 'At most 8192.' : undefined} />
        <TextField label="Height" unit="px" inputMode="numeric" value={h} onChange={(v) => { setH(v.replace(/\D/g, '')); setPreset('own'); }} error={height > MAX_SIDE ? 'At most 8192.' : undefined} />
      </div>
    </Dialog>
  );
}

/** Where the layers are with the Desk on: a small card over the picture, a column kept at its side, or put away. */
type LayersAt = 'card' | 'side' | 'away';
const LAYERS_KEY = 'mobius.paint.layers';
/** Under this width a picture opens without the card, which would cover much of it. */
const NARROW = 900;
function useLayersAt(): [LayersAt, (at: LayersAt) => void] {
  const [at, setAt] = useState<LayersAt>(() => {
    let kept: string | null = null;
    try { kept = window.localStorage.getItem(LAYERS_KEY); } catch { /* Nothing kept. */ }
    return window.innerWidth < NARROW ? 'away' : kept === 'side' || kept === 'away' ? kept : 'card';
  });
  return [at, (next) => { setAt(next); try { window.localStorage.setItem(LAYERS_KEY, next); } catch { /* Not kept. */ } }];
}

/** The open picture, with the Pictures and Layers panels, and the timeline under it when it is an animation. With none open there are no layers, so no Layers panel. */
export function PaintEditor({ paint, toVideo, listPanels, onOpenVoice }: { /** Opens Settings where who listens is chosen. */ onOpenVoice?: () => void; paint: PaintState; toVideo?: ToVideo; listPanels: readonly PanelSpec[] }) {
  const animated = !!paint.open?.animation;
  const timeline: PanelSpec = useMemo(() => ({ id: 'timeline', name: 'Timeline', dock: 'bottom', shown: true, size: 236, min: { height: 150 }, reveal: paint.revealTimeline, render: () => <PaintTimeline paint={paint} /> }), [paint]);
  const desk = useNoSide();
  const [layersAt, setLayersAt] = useLayersAt();
  const putAt = useRef(setLayersAt);
  putAt.current = setLayersAt;
  const layersPanel: PanelSpec = useMemo(() => ({ ...(desk ? { id: 'layers-side', onHide: () => putAt.current('card'), hideLabel: 'Back to a small card' } : { id: 'layers' }), name: 'Layers', dock: 'right', shown: true, size: 280, render: () => <LayersPanel paint={paint} />, ...(animated ? { group: 'paint-side' } : {}) }), [paint, animated, desk]);
  const voice = useVoiceWords(paint);
  const { reveal } = paint.mouthsPanel;
  const mouths: PanelSpec = useMemo(() => ({ id: 'mouths', name: 'Mouths', dock: 'right', size: 280, group: 'paint-side', reveal, render: () => <PaintMouths paint={paint} voice={voice} onOpenVoice={onOpenVoice} /> }), [paint, voice, onOpenVoice, reveal]);
  // A picture open is Paint's studio layout: the list of pictures steps aside, and Pictures in the tool row shows it.
  const aside = useListAside(listPanels);
  // In the new look the list stays: the left panel is there anyway, with the open work.
  const one = useOneBar();
  return <PanelLayout app="canvas" {...(paint.open ? { mode: 'edit' } : {})} panels={[...(paint.open && !one ? aside.panels : listPanels), ...(paint.open && (!desk || layersAt === 'side') ? [layersPanel] : []), ...(animated ? [mouths, timeline] : [])]}><PaintPage paint={paint} toVideo={toVideo} onPictures={aside.show} layersAt={layersAt} onLayers={setLayersAt} /></PanelLayout>;
}

function PaintPage({ paint, toVideo, onPictures, layersAt, onLayers }: { paint: PaintState; toVideo?: ToVideo; layersAt: LayersAt; onLayers: (at: LayersAt) => void; /** Shows the list of pictures, put aside while one is open. */ onPictures: () => void }) {
  const listAt = useListPlace(), desk = useNoSide() && !!paint.open;
  /** The picture is behind the bar, so the glass on it turns dark (new-look.css). */
  const [covered, setCovered] = useState(false);
  const [making, setMaking] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const onOpen = () => picker.current?.click();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || inField(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'n') { e.preventDefault(); setMaking(true); }
      if (k === 'o') { e.preventDefault(); picker.current?.click(); }
    };
    window.addEventListener('keydown', onKey);
    const stop = onCommand('new-picture', () => setMaking(true));
    return () => { window.removeEventListener('keydown', onKey); stop(); };
  }, []);
  // Edit › Undo and Redo in the title row's menus.
  useEffect(() => {
    // Undo is the canvas's own (it lets go of a transform first).
    const stopRedo = onCommand('redo', () => paint.redo());
    return () => { stopRedo(); };
  }, [paint]);
  return (
    <section className="paint-page" aria-label="Paint" data-desk={desk || undefined} {...(desk && covered ? { 'data-under': 'dark', 'data-to-edge': true } : {})}>
      {!paint.open && <AppMenu label="Paint" entries={fileEntries(paint, () => setMaking(true), onOpen)} />}
      <input ref={picker} type="file" hidden aria-label="Open PSD or image" accept=".psd,image/png,image/jpeg,image/webp"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void openFile(paint, f); }} />
      {paint.open ? <PaintCanvas paint={paint} toVideo={toVideo} onNew={() => setMaking(true)} onOpen={onOpen} onPictures={onPictures} onCovers={setCovered} layers={{ shown: layersAt !== 'away', toggle: () => onLayers(layersAt === 'away' ? 'card' : 'away') }} /> : (
        <EmptyState app="canvas" title={paint.list.length ? 'No picture open' : 'No pictures yet'} line={paint.list.length ? `Choose one ${listAt}, or start a new one.` : 'Start a picture to paint on, in layers.'}
          action={{ label: 'New picture', run: () => setMaking(true) }} />
      )}
      {desk && layersAt === 'card' && <aside className="paint-layer-card" aria-label="Layers"><LayersPanel paint={paint} card={{ onKeep: () => onLayers('side') }} /></aside>}
      {paint.message && <p className="paint-message" role="status">{paint.message}</p>}
      {making && <NewPicture paint={paint} onClose={() => setMaking(false)} />}
    </section>
  );
}

/** How far in the picture is, over it for a moment when that changes, and for as long as the canvas is turned. */
function ZoomNow({ zoom, turned, children }: { zoom: number; turned: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  const first = useRef(zoom);
  useEffect(() => {
    if (first.current === zoom) return undefined;
    first.current = zoom;
    setShown(true);
    const t = window.setTimeout(() => setShown(false), 1500);
    return () => window.clearTimeout(t);
  }, [zoom]);
  return <span className="paint-zoom-now glass-over" data-shown={shown || turned || undefined}>{children}</span>;
}

/** The picture itself: drawn at the view's zoom, painted on with the pointer (a pen's pressure sets the width). */
function PaintCanvas({ paint, toVideo, onNew, onOpen, onPictures, layers, onCovers }: { /** Told whether the picture is behind the whole bar. */ onCovers: (covers: boolean) => void; layers: { shown: boolean; toggle: () => void }; paint: PaintState; toVideo?: ToVideo; onNew: () => void; onOpen: () => void; onPictures: () => void }) {
  const later = {} as Later;
  const before1 = { paint, toVideo, onNew, onOpen, onPictures };
  const w1 = { ...before1, ...usePaintState(before1) };
  const w2 = { ...w1, ...usePaintView(w1) };
  const w3 = { ...w2, ...useCanvasDrawing(w2, later) };
  const w4 = { ...w3, ...strokes(w3) };
  const w5 = { ...w4, ...movingPieces(w4) };
  const w6 = { ...w5, ...pointerTools(w5, later) };
  const w7 = { ...w6, ...useFillAndFilters(w6) };
  const w8 = { ...w7, ...useSelectCommands(w7) };
  const w9 = { ...w8, ...usePaintKeys(w8) };
  const w = { ...w9, ...toolSettings(w9) };
  Object.assign(later, w);
  const {
    one, desk, part, setPart, tool, setTool, hold, anim, setSizing, videoRow, sel, layer, lifting, grid, setExporting,
    zoomRows, filt, startFilter, paintingRow, selectCmd, lastSel, setFillMade, setFillAsk, fillBusy, setGrid,
    toggleAnimation, settings, zoomTools, host, shownTool, grabHint, pan, angle, screen, open, onDown, onMove, onUp,
    typingRef, stroke, pointer, redraw, typing, view, setTyping, commitTyping, fillAsk, fillMade, fillCmd, runFill,
    filterCmd, setFilt, repaint, endRepaint, setRepaint, startRepaint, lift, cancelLift, commitLift, sizing, sending,
    setSending, exporting, onMask, playing, frameNow,
    brush, setBrush, size, setColor, ownSettings, guideWords, guideRows, symmetry, persp, covers: behindBar,
  } = w;
  useLayoutEffect(() => { onCovers(behindBar); }, [behindBar, onCovers]);
  /** The foot of the view has something of its own: a transform, a filter, what Mobius made. */
  const footTaken = !!lifting || !!filt || !!repaint || fillAsk !== null || !!fillMade || !!paint.between || paint.proposed.length > 0;
  /** One of the tools held in the hand, as an icon that stays pressed while it is held. */
  const toolOf = (id: string) => { const t = TOOLS.find((x) => x.id === id)!; return { label: t.name, title: `${t.name} (${t.key})`, icon: <Icon d={t.icon} />, pressed: tool === id, run: () => hold(t.id) }; };
  const noDrawing = !!layer && !!anim && !playing && !!layer.cel && !covers(layer.cel, frameNow);
  // What matters while painting is marked: with the Desk on, only that shows over the picture.
  const foot = (
    <p className="paint-foot" aria-live="polite">
      <span>{open.width} × {open.height}</span>
      {open.source && <span title={open.savedTo ? `Saved back as ${open.savedTo}` : 'Save back to Photo (Ctrl+S) to keep it beside the photo'}>From {open.source.split('/').pop()}</span>}
      {sel && <span data-note>Selection {sel.bounds.w} × {sel.bounds.h}</span>}
      {onMask && <span data-note>Painting on {layer!.name}'s mask</span>}
      <span data-note={noDrawing || layer?.locked || undefined}>{!layer ? '' : noDrawing ? 'No drawing on this frame' : layer.name}{layer?.locked ? ' · locked' : ''}</span>
      {anim && layer?.pose && <span data-note>{usedOn(paint.layers, layer.canvas)}</span>}
      <span>{paint.saved ? 'Saved' : 'Saving…'}</span>
    </p>
  );
  return (
    <>
      <ToolbarUndoFrom undo={paint.undo} redo={paint.redo} canUndo={paint.canUndo} canRedo={paint.canRedo} {...(paint.undoLabel ? { undoLabel: paint.undoLabel } : {})} />
      {one ? <>
        <PaintBar part={part} onPart={(p) => { setPart(p); if (p === 'draw' && (tool === 'select' || tool === 'wand')) setTool('brush'); if (p === 'select' && tool !== 'move' && tool !== 'wand') setTool('select'); }}
          tool={toolOf} layers={layers} guides={{ words: guideWords, on: symmetry !== 'off' || persp.kind !== 'off', rows: guideRows }}
          over={desk ? (selection) => <PaintHand tool={tool} tools={toolOf} hold={hold} brush={brush} setBrush={setBrush} onColor={setColor} size={size} settings={ownSettings} selection={selection} has={!!sel} busy={footTaken} /> : null}
          add={[{ label: 'New layer', keys: 'Ctrl+Shift+N', disabled: !roomIn(paint.layers), run: paint.addLayer }, ...(anim ? [{ label: 'New drawing', keys: 'N', disabled: !roomIn(paint.layers), run: () => { paint.addDrawing(); } }, { label: 'In-between drawings', keys: 'Shift+N', disabled: !roomIn(paint.layers), run: () => paint.startBetween() }, { label: 'Sound…', disabled: (paint.open?.sounds?.length ?? 0) >= MAX_SOUNDS || paint.hearing, run: paint.pickSound }, { label: 'Mouths…', run: () => paint.showMouths() }] : []), { label: 'Text', keys: 'T', run: () => hold('text') },
            { label: 'New picture…', keys: 'Ctrl+N', separated: true, run: onNew }, { label: 'Open PSD or image…', keys: 'Ctrl+O', run: onOpen }]}
          name={[...fileEntries(paint, onNew, onOpen).slice(2), { label: 'Image size…', separated: true, run: () => setSizing('image') }, { label: 'Canvas size…', run: () => setSizing('canvas') },
            ...(anim ? [{ label: 'Export animation to Photo', separated: true, run: () => void paint.exportAnimation() }, ...videoRow] : [])]}
          has={!!sel} clipped={!!layer?.clip} lifting={!!lifting} grid={grid} animated={!!anim} onExport={() => setExporting(true)} view={zoomRows}
          filters={[...FILTERS.map((f) => ({ label: `${f.name}…`, disabled: !!filt || !layer || !!layer.adjust, run: () => startFilter(f.kind) })), { ...paintingRow, separated: true }]}
          act={{ all: { run: selectCmd.all }, none: { run: selectCmd.none, off: !sel }, again: { run: selectCmd.again, off: !!sel || !lastSel.current }, invert: { run: selectCmd.invert },
            fill: { run: selectCmd.fill }, clear: { run: selectCmd.clear, off: !sel }, describe: { run: () => { setFillMade(null); setFillAsk((a) => a ?? ''); }, off: !sel || fillBusy }, copy: { run: selectCmd.copyToLayer }, crop: { run: selectCmd.crop, off: !sel },
            adjust: { run: selectCmd.adjust, off: !roomIn(paint.layers) }, clip: { run: selectCmd.clip, off: !layer || paint.layers.indexOf(layer) >= paint.layers.length - 1 },
            transform: { run: selectCmd.transform }, flipH: { run: selectCmd.flipH }, flipV: { run: selectCmd.flipV }, right: { run: () => selectCmd.turn(1) }, left: { run: () => selectCmd.turn(-1) },
            canvas: { run: () => setSizing('canvas') }, image: { run: () => setSizing('image') }, grid: { run: () => setGrid(!grid) }, animate: { run: toggleAnimation } }} />
        {!desk && <div className="paint-over" role="toolbar" aria-label="Tool settings">
          {(part === 'draw' || part === 'select') && settings}
          <span className="paint-over-end">{zoomTools}</span>
        </div>}
      </> : <>
      <ToolbarControls label="Pictures">
        {barText('Pictures', 'Show your pictures, to open another one', onPictures)}
      </ToolbarControls>
      <ToolbarControls label="Paint">
        <ToolbarItem priority="keep">
          <div className="paint-tools" role="radiogroup" aria-label="Tool">
            {TOOLS.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={tool === t.id} className="strip-btn paint-tool" aria-label={t.name} title={`${t.name} (${t.key})`} onClick={() => setTool(t.id)}><Icon d={t.icon} /></button>
            ))}
          </div>
        </ToolbarItem>
        {settings}
        <span className="paint-tb-spacer" aria-hidden="true" />
        <ToolbarItem priority="low" menu={zoomRows}>
          {zoomTools}
        </ToolbarItem>
      </ToolbarControls>
      <PaintTabs />
      {/* Select: what is picked, and what to do with it. */}
      <ToolbarControls label="Selection" tab="select">
        {barText('Select all', 'Select all (Ctrl+A)', selectCmd.all)}
        {barText('Deselect', 'Deselect (Ctrl+D)', selectCmd.none, !sel)}
        {barText('Reselect', 'Reselect (Ctrl+Shift+D)', selectCmd.again, !!sel || !lastSel.current)}
        {barText('Invert', 'Invert selection (Ctrl+Shift+I)', selectCmd.invert)}
      </ToolbarControls>
      <ToolbarControls label="With the selection" tab="select">
        {barText('Fill with color', 'Fill with the brush color (Alt+Backspace)', selectCmd.fill)}
        {barText('Clear', 'Clear what is selected (Delete)', selectCmd.clear, !sel)}
        {barText('Generative fill…', 'Fill the selection with what you describe, or remove what is there', () => { setFillMade(null); setFillAsk((a) => a ?? ''); }, !sel || fillBusy)}
        {barText(sel ? 'Layer via copy' : 'Duplicate layer', sel ? 'Copy the selection to a new layer (Ctrl+J)' : 'Duplicate the layer (Ctrl+J)', selectCmd.copyToLayer)}
        {barText('Crop to selection', 'Crop the picture to the selection', selectCmd.crop, !sel)}
      </ToolbarControls>
      {/* Adjust: filters on the layer, and adjustment layers. */}
      <ToolbarControls label="Filters" tab="adjust">
        {FILTERS.map((f) => <Fragment key={f.kind}>{barText(`${f.name}…`, `${f.name} the layer${sel ? ', inside the selection' : ''}`, () => startFilter(f.kind), !!filt || !layer || !!layer.adjust)}</Fragment>)}
      </ToolbarControls>
      <ToolbarControls label="Layers" tab="adjust">
        {barText('Adjustment layer', 'A new adjustment layer: levels, color and more, changeable later', selectCmd.adjust, !roomIn(paint.layers))}
        {barText(layer?.clip ? 'Release clip' : 'Clip to below', layer?.clip ? 'Release clipping mask (Ctrl+Alt+G)' : 'Clip to the layer below (Ctrl+Alt+G)', selectCmd.clip, !layer || paint.layers.indexOf(layer) >= paint.layers.length - 1)}
      </ToolbarControls>
      {/* Image: turn, flip and size the picture; grid and frames. */}
      <ToolbarControls label="Transform" tab="image">
        {barText(lifting ? 'Apply transform' : 'Free transform', lifting ? 'Apply transform (Enter)' : 'Free transform (Ctrl+T)', selectCmd.transform)}
        {barText('Flip across', 'Flip horizontal', selectCmd.flipH)}
        {barText('Flip down', 'Flip vertical', selectCmd.flipV)}
        {barText('Rotate right', 'Rotate 90° clockwise', () => selectCmd.turn(1))}
        {barText('Rotate left', 'Rotate 90° anticlockwise', () => selectCmd.turn(-1))}
      </ToolbarControls>
      <ToolbarControls label="Size" tab="image">
        {barText('Canvas size…', 'Change the canvas around the picture', () => setSizing('canvas'))}
        {barText('Image size…', 'Scale the whole picture', () => setSizing('image'))}
      </ToolbarControls>
      <ToolbarControls label="Show" tab="image">
        {barText('Pixel grid', 'Show the pixel grid when zoomed in', () => setGrid(!grid), false, grid)}
        {barText('Animation', 'Draw frame by frame, on a timeline', toggleAnimation, false, !!anim)}
      </ToolbarControls>
      <AppMenu label="Paint" entries={[
        ...fileEntries(paint, onNew, onOpen, () => setExporting(true)),
        { label: 'Select all', keys: 'Ctrl+A', separated: true, run: selectCmd.all },
        { label: 'Deselect', keys: 'Ctrl+D', disabled: !sel, run: selectCmd.none },
        { label: 'Reselect', keys: 'Ctrl+Shift+D', disabled: !!sel || !lastSel.current, run: selectCmd.again },
        { label: 'Invert selection', keys: 'Ctrl+Shift+I', run: selectCmd.invert },
        { label: 'Fill with color', keys: 'Alt+Backspace', separated: true, run: selectCmd.fill },
        { label: 'Clear selection', keys: 'Delete', disabled: !sel, run: selectCmd.clear },
        { label: 'Generative fill…', disabled: !sel || fillBusy, run: () => { setFillMade(null); setFillAsk((a) => a ?? ''); } },
        { label: sel ? 'Layer via copy' : 'Duplicate layer', keys: 'Ctrl+J', run: selectCmd.copyToLayer },
        { label: 'New adjustment layer', disabled: !roomIn(paint.layers), run: selectCmd.adjust },
        { label: layer?.clip ? 'Release clipping mask' : 'Clip to layer below', keys: 'Ctrl+Alt+G', disabled: !layer || paint.layers.indexOf(layer) >= paint.layers.length - 1, run: selectCmd.clip },
        ...FILTERS.map((f, i): MenuEntry => ({ label: `${f.name}…`, separated: i === 0, disabled: !!filt || !layer || !!layer.adjust, run: () => startFilter(f.kind) })),
        paintingRow,
        { label: 'Crop to selection', separated: true, disabled: !sel, run: selectCmd.crop },
        { label: 'Canvas size…', run: () => setSizing('canvas') },
        { label: 'Image size…', run: () => setSizing('image') },
        { label: 'Pixel grid', checked: grid, separated: true, run: () => setGrid(!grid) },
        { label: 'Animation', checked: !!anim, run: toggleAnimation },
        ...(anim ? [{ label: 'Export animation to Photo', run: () => void paint.exportAnimation() }, ...videoRow] : []),
        { label: lifting ? 'Apply transform' : 'Free transform', keys: lifting ? 'Enter' : 'Ctrl+T', separated: true, run: selectCmd.transform },
        { label: 'Flip horizontal', run: selectCmd.flipH },
        { label: 'Flip vertical', run: selectCmd.flipV },
        { label: 'Rotate 90° clockwise', run: () => selectCmd.turn(1) },
        { label: 'Rotate 90° anticlockwise', run: () => selectCmd.turn(-1) },
      ]} />
      </>}
      <div ref={host} className="paint-stage" data-tool={lifting ? 'transform' : shownTool} data-grab={lifting ? grabHint || undefined : undefined} data-panning={pan.current ? true : undefined}>
        <div className="paint-turn" style={angle ? { transform: `rotate(${angle}deg)` } : undefined}>
        <canvas ref={screen} className="paint-screen" role="img" aria-label={`${open.name}, ${open.width} × ${open.height}`}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          // The click that starts text mustn't then take focus from the box it opened.
          onMouseDown={(e) => { if (shownTool === 'text' || typingRef.current) e.preventDefault(); }}
          onPointerLeave={() => { if (!stroke.current) { pointer.current = null; redraw(); } }} onContextMenu={(e) => e.preventDefault()} />
        {typing && (() => {
          const b = textBox(typing.spec);
          const v = view;
          return (
            <textarea
              className="paint-typing" aria-label="Text" autoFocus spellCheck={false} value={typing.spec.text} wrap="off"
              style={{ left: v.x + b.x * v.zoom, top: v.y + b.y * v.zoom, width: b.w * v.zoom + typing.spec.size * v.zoom * 0.6, height: b.h * v.zoom, font: fontOf(typing.spec, v.zoom), lineHeight: LINE_HEIGHT, color: typing.spec.color, textAlign: typing.spec.align }}
              onChange={(e) => { const text = e.target.value.slice(0, 5000); setTyping((t) => (t ? { ...t, spec: { ...t.spec, text } } : t)); }}
              onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); commitTyping(); } }}
            />
          );
        })()}
        </div>
        {!lifting && (fillAsk !== null || fillMade) && (
          <div className="paint-transform-bar paint-fill-bar" role="toolbar" aria-label="Generative fill">
            {fillMade ? (
              <>
                <span className="paint-transform-read">{paint.layers.find((l) => l.id === fillMade)?.name ?? 'Fill'}</span>
                <Button kind="quiet" disabled={fillBusy} onClick={fillCmd.discard}>Discard</Button>
                <Button kind="quiet" disabled={fillBusy} onClick={fillCmd.another}>Try another</Button>
                <Button kind="primary" disabled={fillBusy} onClick={fillCmd.keep}>Keep</Button>
              </>
            ) : (
              <form className="paint-fill-form" onSubmit={(e) => { e.preventDefault(); if (sel) void runFill(fillAsk ?? ''); }}>
                <input className="paint-fill-ask" aria-label="What goes there" placeholder={sel ? 'What goes there? Leave empty to remove' : 'Select the part to fill first'} value={fillAsk ?? ''} maxLength={1000} autoFocus disabled={fillBusy}
                  onChange={(e) => setFillAsk(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setFillAsk(null); } }} />
                <Button kind="quiet" disabled={fillBusy} onClick={() => setFillAsk(null)}>Cancel</Button>
                <Button kind="primary" type="submit" disabled={fillBusy || !sel}>{fillBusy ? 'Filling…' : 'Fill'}</Button>
              </form>
            )}
          </div>
        )}
        {filt && (() => {
          const spec = FILTERS.find((f) => f.kind === filt.kind)!;
          return (
            <div className="paint-transform-bar paint-filter-bar" role="toolbar" aria-label={spec.name}
              onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); filterCmd.cancel(); } else if (e.key === 'Enter') { e.preventDefault(); filterCmd.apply(); } }}>
              <Slider label={spec.amount.label} min={spec.amount.min} max={spec.amount.max} value={filt.amount} format={(v) => `${Math.round(v)}${spec.amount.unit === '%' ? '%' : ` ${spec.amount.unit}`}`} reset={spec.amount.start}
                onChange={(v) => setFilt((f) => (f ? { ...f, amount: Math.round(v) } : f))} />
              <Button kind="quiet" onClick={filterCmd.cancel}>Cancel</Button>
              <Button kind="primary" onClick={filterCmd.apply}>Apply</Button>
            </div>
          );
        })()}
        {repaint && (
          <div className="paint-transform-bar paint-filter-bar" role="toolbar" aria-label="Turn into a painting"
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRepaint(false); } }}>
            {repaint.progress === null ? <>
              <Segmented<PaintingStyle> label="Paint with" value={repaint.style} onChange={(style) => setRepaint({ ...repaint, style })} choices={PAINTING_STYLES} />
              <Slider label="Detail" min={0} max={1} step={0.05} value={repaint.detail} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setRepaint({ ...repaint, detail: v })} reset={0.6} />
              <Button kind="quiet" onClick={() => endRepaint(false)}>Cancel</Button>
              <Button kind="primary" onClick={startRepaint}>Paint</Button>
            </> : <>
              <progress className="paint-progress" aria-label="Painting" max={1} value={repaint.progress} />
              <span className="paint-transform-read">{Math.round(repaint.progress * 100)}%</span>
              <Button kind="quiet" onClick={() => endRepaint(false)}>Cancel</Button>
              <Button onClick={() => endRepaint(true)}>Stop here</Button>
            </>}
          </div>
        )}
        {lifting && lift.current && (
          <div className="paint-transform-bar" role="toolbar" aria-label="Transform">
            <span className="paint-transform-read">
              {Math.round(lift.current.src.w * Math.abs(lifting.sx))} × {Math.round(lift.current.src.h * Math.abs(lifting.sy))} px · {degrees(lifting.angle)}°
            </span>
            <Button kind="quiet" onClick={cancelLift}>Cancel</Button>
            <Button kind="primary" onClick={commitLift}>Apply</Button>
          </div>
        )}
        {!lifting && paint.between?.kind === 'between' && <PaintBetween paint={paint} between={paint.between} />}
        {!lifting && paint.between?.kind === 'mouths' && <PaintPlaced paint={paint} placed={paint.between} />}
        {!lifting && !paint.between && paint.proposed.length > 0 && (
          <div className="paint-transform-bar paint-review-bar" role="group" aria-label="Mobius's change">
            <span className="paint-transform-read">{paint.proposed.length === 1 ? `Mobius added ${paint.proposed[0]!.name}, dashed.` : `Mobius added ${paint.proposed.length} layers, dashed.`}</span>
            <Button kind="quiet" onClick={paint.discardProposed}>Discard</Button>
            <Button kind="primary" onClick={paint.keepProposed}>Keep</Button>
          </div>
        )}
      </div>
      {sizing && <SizeDialog paint={paint} kind={sizing} onClose={() => setSizing(null)} />}
      {sending && anim && <PaintToVideo name={open.name} sound={(open.sounds ?? []).some((s) => !s.muted)} fps={anim.fps} seconds={lengthOf(paint.layers, anim.length) / anim.fps} onSave={paint.save} to={toVideo!} onSay={paint.setMessage} onClose={() => setSending(false)} />}
      {exporting && <ExportDialog paint={paint} onClose={() => setExporting(false)} />}
      {desk ? <div className="paint-notes"><ZoomNow zoom={view.zoom} turned={angle !== 0}>{zoomTools}</ZoomNow>{foot}</div> : foot}
    </>
  );
}
