/**
 * Paint (docs/design/paint.md): painting and drawing with brushes, in layers, kept as OpenRaster files. The Pictures
 * panel lists them; the page is the picture, with the tools in the window's toolbar and the Layers panel at the right.
 */
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { ContextMenu } from './ContextMenu';
import { EmptyState } from './EmptyState';
import { AppMenu, AppSidebar, Button, Dialog, PanelLayout, Select, SidebarSearch, SidebarSection, Slider, TextField, ToolbarControls, ToolbarItem, type PanelSpec } from './ui';
import { BLENDS, BRUSH_SIZES, MAX_LAYERS, MAX_SIDE, SIZES, brushById, clampZoom, clipRect, dabsAlong, fitZoom, hexOf, hexToRgb, readBrush, stabilise, withRecent, zoomStep, zoomWords, type BrushSettings, type Dab } from './paint-doc';
import { loadBrush, stampDabs, widthAt, type LoadedBrush } from './paint-brush';
import { BrushPicker, ColorPicker } from './PaintPickers';
import { blankCanvas, composite, type PaintLayer, type PaintState } from './usePaint';
import { onCommand } from './commands';
import './paint.css';

type Tool = 'brush' | 'eraser' | 'picker' | 'hand';
const TOOLS: readonly { id: Tool; name: string; key: string; icon: string }[] = [
  { id: 'brush', name: 'Brush', key: 'B', icon: 'M15.8 3.6a1.4 1.4 0 0 1 0 2l-6.3 6.3-2-2 6.3-6.3a1.4 1.4 0 0 1 2 0zM7.5 9.9c-1.6-.4-3 .7-3 2.4 0 1.5-.7 2.4-1.5 2.9 2.2.9 5.5.5 6.3-1.6.4-1 .1-2.1-.6-2.7' },
  { id: 'eraser', name: 'Eraser', key: 'E', icon: 'M8 16.5h8M3.8 12.2l7.4-7.4a1.5 1.5 0 0 1 2.1 0l2.9 2.9a1.5 1.5 0 0 1 0 2.1l-6.7 6.7H6.8zM8 8l5 5' },
  { id: 'picker', name: 'Eyedropper', key: 'I', icon: 'M12.5 3.5l4 4M14.5 5.5l-8.8 8.8-2.2.5.5-2.2 8.8-8.8M11 7l2 2' },
  { id: 'hand', name: 'Hand', key: 'H', icon: 'M7 10V4.8a1.1 1.1 0 0 1 2.2 0V9M9.2 8.5V3.8a1.1 1.1 0 0 1 2.2 0v4.7M11.4 8.6V4.8a1.1 1.1 0 0 1 2.2 0v5M13.6 9.4V7.2a1.1 1.1 0 0 1 2.2 0V12c0 2.8-2 4.5-4.6 4.5H10c-1.6 0-2.6-.6-3.5-1.8L4 11.2a1.1 1.1 0 0 1 1.8-1.3L7 11.5' },
];
const BRUSH_KEY = 'mobius.paint.brush';
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;
const PLUS = 'M10 4v12M4 10h12';
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);

/** The brush in hand: its preset and settings (changed from the preset's as the person likes), colour and recent colours. */
type BrushState = BrushSettings & { preset: string; color: string; eraserSize: number; recent: string[] };
function readBrushState(saved: unknown): BrushState {
  const o = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const preset = brushById(typeof o.preset === 'string' ? o.preset : 'round');
  return {
    ...readBrush(o, preset), preset: preset.id,
    color: typeof o.color === 'string' && hexToRgb(o.color) ? o.color : '#1f2430',
    eraserSize: Math.min(BRUSH_SIZES.max, Math.max(BRUSH_SIZES.min, Number(o.eraserSize) || 40)),
    recent: Array.isArray(o.recent) ? o.recent.filter((c): c is string => typeof c === 'string' && !!hexToRgb(c)).slice(0, 10) : [],
  };
}
function useBrush(): [BrushState, (b: Partial<BrushState>) => void] {
  const [b, setB] = useState<BrushState>(() => { try { return readBrushState(JSON.parse(window.localStorage.getItem(BRUSH_KEY) ?? '{}')); } catch { return readBrushState({}); } });
  return [b, (change) => setB((was) => { const next = { ...was, ...change }; try { window.localStorage.setItem(BRUSH_KEY, JSON.stringify(next)); } catch { /* Not kept. */ } return next; })];
}

/** The pictures, newest first, each with a small picture of itself. */
export function PaintSidebar({ paint }: { paint: PaintState }) {
  const [query, setQuery] = useState('');
  const [making, setMaking] = useState(false);
  const [menu, setMenu] = useState<{ name: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const shown = query.trim() ? paint.list.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase())) : paint.list;
  const thumbs = useThumbs(paint);
  return (
    <AppSidebar label="Pictures" className="paint-side">
      {paint.list.length > 0 && <SidebarSearch label="Search pictures" placeholder="Search pictures" value={query} onChange={setQuery} />}
      <SidebarSection title="Pictures" action={<button type="button" className="strip-btn" aria-label="New picture" title="New picture (Ctrl+N)" onClick={() => setMaking(true)}><Icon d={PLUS} /></button>}>
        {paint.list.length === 0 && <li className="side-empty">No pictures yet.</li>}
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
      </SidebarSection>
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

/** A name typed in place: Enter keeps it, Escape or leaving puts the old one back. */
function NameField({ label, value, onDone }: { label: string; value: string; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(value);
  const done = useRef(false);
  const finish = (name: string | null) => { if (done.current) return; done.current = true; onDone(name); };
  const keep = () => finish(text.trim() && text.trim() !== value ? text.trim() : null);
  return (
    <input className="paint-rename" aria-label={label} value={text} maxLength={120} autoFocus onFocus={(e) => e.currentTarget.select()} onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()} onBlur={keep}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); keep(); } else if (e.key === 'Escape') { e.preventDefault(); finish(null); } }} />
  );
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

/** The open picture, with the Pictures and Layers panels. */
export function PaintEditor({ paint, listPanels }: { paint: PaintState; listPanels: readonly PanelSpec[] }) {
  const layersPanel: PanelSpec = useMemo(() => ({ id: 'layers', name: 'Layers', dock: 'right', shown: true, size: 280, render: () => <LayersPanel paint={paint} /> }), [paint]);
  return <PanelLayout app="paint" panels={[...listPanels, layersPanel]}><PaintPage paint={paint} /></PanelLayout>;
}

function PaintPage({ paint }: { paint: PaintState }) {
  const [making, setMaking] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n' && !typing(e.target)) { e.preventDefault(); setMaking(true); } };
    window.addEventListener('keydown', onKey);
    const stop = onCommand('new-picture', () => setMaking(true));
    return () => { window.removeEventListener('keydown', onKey); stop(); };
  }, []);
  // Edit › Undo and Redo in the title row's menus.
  useEffect(() => {
    const stopUndo = onCommand('undo', () => paint.undo());
    const stopRedo = onCommand('redo', () => paint.redo());
    return () => { stopUndo(); stopRedo(); };
  }, [paint]);
  return (
    <section className="paint-page" aria-label="Paint">
      <AppMenu label="Paint" entries={[
        { label: 'New picture…', keys: 'Ctrl+N', run: () => setMaking(true) },
        { label: 'Export as PNG to Photo', disabled: !paint.open, separated: true, run: () => void paint.exportPicture('png') },
        { label: 'Export as JPEG to Photo', disabled: !paint.open, run: () => void paint.exportPicture('jpg') },
      ]} />
      {paint.open ? <PaintCanvas paint={paint} /> : (
        <EmptyState app="paint" title={paint.list.length ? 'No picture open' : 'No pictures yet'} line={paint.list.length ? 'Open one from Pictures, or start a new one.' : 'Start a picture to paint on, in layers.'}
          action={{ label: 'New picture', run: () => setMaking(true) }} />
      )}
      {paint.message && <p className="paint-message" role="status">{paint.message}</p>}
      {making && <NewPicture paint={paint} onClose={() => setMaking(false)} />}
    </section>
  );
}

/** The picture itself: drawn at the view's zoom, painted on with the pointer (a pen's pressure sets the width). */
function PaintCanvas({ paint }: { paint: PaintState }) {
  const open = paint.open!;
  const [brush, setBrush] = useBrush();
  const [tool, setTool] = useState<Tool>('brush');
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const host = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  // The whole picture drawn together, kept between frames; and the stroke being drawn, before it joins its layer.
  const flat = useRef<HTMLCanvasElement | null>(null);
  const stroke = useRef<{ layer: PaintLayer; canvas: HTMLCanvasElement; last: Dab; carry: number; bounds: { x0: number; y0: number; x1: number; y1: number }; erase: boolean; brush: LoadedBrush; alpha: number; pen: boolean; size: number; raw: Dab } | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const pan = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const [space, setSpace] = useState(false);
  const [alt, setAlt] = useState(false);
  const shownTool: Tool = space ? 'hand' : alt && (tool === 'brush' || tool === 'eraser') ? 'picker' : tool;
  const layer = paint.layers.find((l) => l.id === paint.current) ?? null;
  const size = tool === 'eraser' ? brush.eraserSize : brush.size;

  // The view's size, and the picture fitted to it when it opens.
  useEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const fit = useCallback(() => {
    if (!box.w || !box.h) return;
    const z = fitZoom(open.width, open.height, box.w, box.h);
    setView({ zoom: z, x: (box.w - open.width * z) / 2, y: (box.h - open.height * z) / 2 });
  }, [box.w, box.h, open.width, open.height]);
  const fitted = useRef<string | null>(null);
  useEffect(() => { if (box.w && fitted.current !== open.name) { fitted.current = open.name; fit(); } }, [box.w, open.name, fit]);
  /** Zooms to `z`, keeping the picture's point under (`sx`, `sy`) of the view where it is. */
  const zoomTo = useCallback((z: number, sx = box.w / 2, sy = box.h / 2) => {
    setView((v) => { const nz = clampZoom(z); const px = (sx - v.x) / v.zoom, py = (sy - v.y) / v.zoom; return { zoom: nz, x: sx - px * nz, y: sy - py * nz }; });
  }, [box.w, box.h]);

  // Drawing: the picture flattened (again only when its pixels change), then put on screen at the view.
  const draw = useCallback(() => {
    const c = screen.current;
    if (!c || !box.w) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(box.w * dpr) || c.height !== Math.round(box.h * dpr)) { c.width = Math.round(box.w * dpr); c.height = Math.round(box.h * dpr); }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, box.w, box.h);
    const v = viewRef.current;
    const s = stroke.current;
    flat.current = composite(paint.layers, open.width, open.height, flat.current?.width === open.width && flat.current.height === open.height ? flat.current : undefined, s ? {
      id: s.layer.id,
      draw: (fg, l) => {
        // The layer with the stroke on it so far, joined as the layer joins.
        const tmp = blankCanvas(open.width, open.height);
        const tg = tmp.getContext('2d')!;
        tg.drawImage(l.canvas, 0, 0);
        tg.globalAlpha = s.alpha;
        tg.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
        tg.drawImage(s.canvas, 0, 0);
        fg.globalAlpha = l.opacity; fg.globalCompositeOperation = l.blend;
        fg.drawImage(tmp, 0, 0);
      },
    } : undefined);
    const w = open.width * v.zoom, h = open.height * v.zoom;
    // See-through parts show a checkerboard, as every paint app does.
    g.save();
    g.beginPath(); g.rect(v.x, v.y, w, h); g.clip();
    const cell = 8;
    g.fillStyle = '#ffffff'; g.fillRect(v.x, v.y, w, h);
    g.fillStyle = '#e6e6e6';
    for (let y = Math.max(0, Math.floor(-v.y / cell)) * cell; y < Math.min(h, box.h - v.y); y += cell) {
      for (let x = Math.max(0, Math.floor(-v.x / cell)) * cell + ((y / cell) % 2) * cell; x < Math.min(w, box.w - v.x); x += cell * 2) g.fillRect(v.x + x, v.y + y, cell, cell);
    }
    g.imageSmoothingEnabled = v.zoom < 2;
    g.imageSmoothingQuality = 'high';
    g.drawImage(flat.current, v.x, v.y, w, h);
    g.restore();
    // The brush's outline where the pointer is.
    const p = pointer.current;
    if (p && (shownTool === 'brush' || shownTool === 'eraser')) {
      const r = Math.max(1.5, (size * v.zoom) / 2);
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.arc(p.x, p.y, r + 0.5, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(p.x, p.y, Math.max(0.5, r - 0.5), 0, Math.PI * 2); g.stroke();
    }
  }, [box.w, box.h, open.width, open.height, paint.layers, shownTool, size]);
  const frame = useRef(0);
  const redraw = useCallback(() => { if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; draw(); }); }, [draw]);
  useEffect(() => { draw(); }, [draw, view, paint.version]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const toPicture = (e: { clientX: number; clientY: number }) => {
    const r = screen.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { sx: e.clientX - r.left, sy: e.clientY - r.top, x: (e.clientX - r.left - v.x) / v.zoom, y: (e.clientY - r.top - v.y) / v.zoom };
  };
  const pick = (x: number, y: number) => {
    if (!flat.current || x < 0 || y < 0 || x >= open.width || y >= open.height) return;
    const d = flat.current.getContext('2d')!.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
    if (d[3]! > 0) setBrush({ color: hexOf(d[0]!, d[1]!, d[2]!) });
  };
  const stamp = (s: NonNullable<typeof stroke.current>, dabs: readonly Dab[]) => {
    const b = stampDabs(s.canvas.getContext('2d')!, s.brush, dabs);
    s.bounds.x0 = Math.min(s.bounds.x0, b.x0); s.bounds.y0 = Math.min(s.bounds.y0, b.y0);
    s.bounds.x1 = Math.max(s.bounds.x1, b.x1); s.bounds.y1 = Math.max(s.bounds.y1, b.y1);
  };
  /** The stroke on to `to`: through the stabiliser (unless `exact`), then dabs spaced along the way. */
  const lineTo = (s: NonNullable<typeof stroke.current>, to: Dab, exact = false) => {
    const at = exact ? to : { ...to, ...stabilise(s.last, to, s.brush.settings.stabiliser) };
    const along = dabsAlong(s.last, at, s.carry, s.brush.settings.spacing);
    stamp(s, along.dabs);
    s.carry = along.carry;
    s.last = at;
  };
  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button === 1 || (e.button === 0 && shownTool === 'hand')) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      pan.current = { x: e.clientX, y: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y };
      return;
    }
    if (e.button !== 0) return;
    const p = toPicture(e);
    if (shownTool === 'picker') { pick(p.x, p.y); return; }
    if (!layer) return;
    if (!layer.visible || layer.locked) { paint.setMessage(layer.locked ? `${layer.name} is locked.` : `${layer.name} is hidden: show it to paint on it.`); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    const pen = e.pointerType === 'pen';
    const erase = shownTool === 'eraser';
    // The eraser is a firm round brush of its own size; the brush is the preset as changed.
    const settings: BrushSettings = erase ? { ...brushById('round'), hardness: 80, opacity: 100, flow: 100, pressureOpacity: false, stabiliser: brush.stabiliser } : brush;
    const loaded = loadBrush(settings, brush.color, erase);
    const pressure = pen ? e.pressure : 1;
    const first: Dab = { x: p.x, y: p.y, width: widthAt(settings, size, pressure, pen), pressure };
    const s = { layer, canvas: blankCanvas(open.width, open.height), last: first, carry: 0, bounds: { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, erase, brush: loaded, alpha: settings.opacity / 100, pen, size, raw: first };
    stroke.current = s;
    const along = dabsAlong(first, first, 0, settings.spacing);
    stamp(s, along.dabs);
    s.carry = along.carry;
    redraw();
  };
  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = toPicture(e);
    pointer.current = { x: p.sx, y: p.sy };
    if (pan.current) {
      const start = pan.current;
      setView((v) => ({ ...v, x: start.vx + e.clientX - start.x, y: start.vy + e.clientY - start.y }));
      return;
    }
    const s = stroke.current;
    if (s) {
      // Every point the pen gave since the last frame, not only the last, so fast curves stay round.
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const ev of events.length ? events : [e.nativeEvent]) {
        const q = toPicture(ev);
        const pressure = s.pen ? ev.pressure : 1;
        s.raw = { x: q.x, y: q.y, width: widthAt(s.brush.settings, s.size, pressure, s.pen), pressure };
        lineTo(s, s.raw);
      }
    }
    redraw();
  };
  const onUp = () => {
    pan.current = null;
    const s = stroke.current;
    if (!s) return;
    // The stabilised line catches up with the pen where it was lifted.
    if (s.brush.settings.stabiliser > 0) lineTo(s, s.raw, true);
    stroke.current = null;
    if (!s.erase) setBrush({ recent: withRecent(brush.recent, brush.color) });
    const r = clipRect(s.bounds, open.width, open.height);
    if (!r) { redraw(); return; }
    const g = s.layer.canvas.getContext('2d')!;
    const before = g.getImageData(r.x, r.y, r.w, r.h);
    g.save();
    g.globalAlpha = s.alpha;
    g.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
    g.drawImage(s.canvas, 0, 0);
    g.restore();
    const after = g.getImageData(r.x, r.y, r.w, r.h);
    paint.recordPixels(s.layer, r.x, r.y, before, after, s.erase ? 'Erase' : 'Paint');
  };
  const onWheel = useCallback((e: WheelEvent) => {
    e.preventDefault();
    const r = screen.current!.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomTo(viewRef.current.zoom * Math.exp(-e.deltaY * 0.0025), e.clientX - r.left, e.clientY - r.top);
    else setView((v) => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) }));
  }, [zoomTo]);
  useEffect(() => {
    const c = screen.current;
    c?.addEventListener('wheel', onWheel, { passive: false });
    return () => c?.removeEventListener('wheel', onWheel);
  }, [onWheel]);

  // Keys: tools, size, zoom, undo.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (typing(e.target) || document.querySelector('.ui-dialog')) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === ' ' && !mod) { e.preventDefault(); setSpace(true); return; }
      if (e.key === 'Alt') { setAlt(true); return; }
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) paint.redo(); else paint.undo(); return; }
      if (mod && k === 'y') { e.preventDefault(); paint.redo(); return; }
      if (mod && e.shiftKey && k === 'n') { e.preventDefault(); paint.addLayer(); return; }
      if (mod && (k === '0')) { e.preventDefault(); fit(); return; }
      if (mod && (k === '1')) { e.preventDefault(); zoomTo(1); return; }
      if (mod && (k === '=' || k === '+')) { e.preventDefault(); zoomTo(zoomStep(viewRef.current.zoom, 1)); return; }
      if (mod && k === '-') { e.preventDefault(); zoomTo(zoomStep(viewRef.current.zoom, -1)); return; }
      if (mod || e.altKey) return;
      const t = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (t) { e.preventDefault(); setTool(t.id); return; }
      if (k === '[' || k === ']') {
        e.preventDefault();
        const step = (v: number) => Math.round(Math.min(BRUSH_SIZES.max, Math.max(BRUSH_SIZES.min, k === ']' ? v * 1.2 + 1 : v / 1.2 - 1)));
        if (tool === 'eraser') setBrush({ eraserSize: step(brush.eraserSize) }); else setBrush({ size: step(brush.size) });
        redraw();
      }
    };
    const up = (e: KeyboardEvent) => { if (e.key === ' ') setSpace(false); if (e.key === 'Alt') setAlt(false); };
    const blur = () => { setSpace(false); setAlt(false); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, [paint, fit, zoomTo, tool, brush, setBrush, redraw]);

  return (
    <>
      <ToolbarControls label="Paint">
        <ToolbarItem priority="keep">
          <div className="paint-tools" role="radiogroup" aria-label="Tool">
            {TOOLS.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={tool === t.id} className="strip-btn paint-tool" aria-label={t.name} title={`${t.name} (${t.key})`} onClick={() => setTool(t.id)}><Icon d={t.icon} /></button>
            ))}
          </div>
        </ToolbarItem>
        <ToolbarItem priority="keep">
          <BrushPicker brush={brush} color={brush.color} onChange={(b) => { setBrush(b); if (tool !== 'brush') setTool('brush'); }} />
          <ColorPicker color={brush.color} recent={brush.recent} onChange={(color) => setBrush({ color })} />
        </ToolbarItem>
        <ToolbarItem priority="normal">
          <Slider className="paint-slider" label="Size" min={BRUSH_SIZES.min} max={BRUSH_SIZES.max} scale="log" value={size} format={(v) => `${Math.round(v)} px`}
            onChange={(v) => (tool === 'eraser' ? setBrush({ eraserSize: Math.round(v) }) : setBrush({ size: Math.round(v) }))} />
        </ToolbarItem>
        <ToolbarItem priority="normal">
          <Slider className="paint-slider" label="Opacity" min={1} max={100} value={brush.opacity} format={(v) => `${Math.round(v)}%`} onChange={(v) => setBrush({ opacity: Math.round(v) })} />
        </ToolbarItem>
        <span className="paint-tb-spacer" aria-hidden="true" />
        <ToolbarItem priority="low" menu={[{ label: 'Zoom to fit', keys: 'Ctrl+0', run: fit }, { label: 'Actual size', keys: 'Ctrl+1', run: () => zoomTo(1) }]}>
          <button type="button" className="strip-btn paint-zoom" aria-label="Zoom to fit" title="Zoom to fit (Ctrl+0). Ctrl+1 is actual size." onClick={fit}>{zoomWords(view.zoom)}</button>
        </ToolbarItem>
        <ToolbarItem priority="low" menu={[{ label: paint.undoLabel ? `Undo ${paint.undoLabel}` : 'Undo', keys: 'Ctrl+Z', disabled: !paint.canUndo, run: paint.undo }, { label: 'Redo', keys: 'Ctrl+Shift+Z', disabled: !paint.canRedo, run: paint.redo }]}>
          <button type="button" className="strip-btn" aria-label="Undo" title={`Undo${paint.undoLabel ? ` ${paint.undoLabel}` : ''} (Ctrl+Z)`} disabled={!paint.canUndo} onClick={paint.undo}><Icon d="M7 5L3.5 8.5 7 12M4 8.5h7.5a4 4 0 0 1 0 8H9" /></button>
          <button type="button" className="strip-btn" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!paint.canRedo} onClick={paint.redo}><Icon d="M13 5l3.5 3.5L13 12M16 8.5H8.5a4 4 0 0 0 0 8H11" /></button>
        </ToolbarItem>
      </ToolbarControls>
      <div ref={host} className="paint-stage" data-tool={shownTool} data-panning={pan.current ? true : undefined}>
        <canvas ref={screen} className="paint-screen" role="img" aria-label={`${open.name}, ${open.width} × ${open.height}`}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          onPointerLeave={() => { if (!stroke.current) { pointer.current = null; redraw(); } }} onContextMenu={(e) => e.preventDefault()} />
      </div>
      <p className="paint-foot" aria-live="polite">
        <span>{open.width} × {open.height}</span>
        <span>{layer ? layer.name : ''}{layer?.locked ? ' · locked' : ''}</span>
        <span>{paint.saved ? 'Saved' : 'Saving…'}</span>
      </p>
    </>
  );
}

/** The layers, top first: the one painted on is marked; each can be hidden, renamed, moved and blended. */
function LayersPanel({ paint }: { paint: PaintState }) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const layer = paint.layers.find((l) => l.id === paint.current) ?? null;
  if (!paint.open) return <p className="paint-layers-empty">Open a picture to see its layers.</p>;
  const at = layer ? paint.layers.indexOf(layer) : -1;
  return (
    <div className="paint-layers">
      <div className="paint-layer-tools" role="toolbar" aria-label="Layer tools">
        <button type="button" className="strip-btn" aria-label="New layer" title="New layer (Ctrl+Shift+N)" disabled={paint.layers.length >= MAX_LAYERS} onClick={paint.addLayer}><Icon d={PLUS} /></button>
        <button type="button" className="strip-btn" aria-label="Duplicate layer" title="Duplicate layer" disabled={!layer || paint.layers.length >= MAX_LAYERS} onClick={() => layer && paint.duplicateLayer(layer.id)}><Icon d="M7 7V4.5h8.5V13H13M4.5 7H13v8.5H4.5z" /></button>
        <button type="button" className="strip-btn" aria-label="Move layer up" title="Move layer up" disabled={at <= 0} onClick={() => layer && paint.moveLayer(layer.id, -1)}><Icon d="M10 15V5M6 9l4-4 4 4" /></button>
        <button type="button" className="strip-btn" aria-label="Move layer down" title="Move layer down" disabled={at < 0 || at >= paint.layers.length - 1} onClick={() => layer && paint.moveLayer(layer.id, 1)}><Icon d="M10 5v10M6 11l4 4 4-4" /></button>
        <button type="button" className="strip-btn" aria-label="Delete layer" title="Delete layer" disabled={!layer || paint.layers.length <= 1} onClick={() => layer && paint.deleteLayer(layer.id)}><Icon d="M4.5 6h11M8 6V4.5h4V6M6 6l.8 10h6.4L14 6" /></button>
      </div>
      <ul className="paint-layer-list" role="listbox" aria-label="Layers">
        {paint.layers.map((l) => (
          <li key={l.id} role="option" aria-selected={l.id === paint.current} className="paint-layer" data-hidden={!l.visible || undefined}
            onClick={() => paint.setCurrent(l.id)} onDoubleClick={() => setRenaming(l.id)}
            onContextMenu={(e) => { e.preventDefault(); paint.setCurrent(l.id); setMenu({ id: l.id, x: e.clientX, y: e.clientY }); }}>
            <button type="button" className="paint-eye" aria-label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`} aria-pressed={!l.visible} title={l.visible ? 'Hide' : 'Show'}
              onClick={(e) => { e.stopPropagation(); paint.setLayer(l.id, { visible: !l.visible }); }}>
              <Icon d={l.visible ? 'M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5zM10 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z' : 'M3.5 3.5l13 13M8 5.3c.6-.2 1.3-.3 2-.3 4.7 0 7.5 5 7.5 5s-.8 1.4-2.3 2.8M12.3 14.5c-.7.3-1.5.5-2.3.5-4.7 0-7.5-5-7.5-5s1-1.8 2.9-3.2'} />
            </button>
            <LayerThumb layer={l} version={paint.version} width={paint.open!.width} height={paint.open!.height} />
            {renaming === l.id ? <NameField label="Layer name" value={l.name} onDone={(n) => { setRenaming(null); if (n) paint.setLayer(l.id, { name: n.slice(0, 120) }); }} /> : <span className="paint-layer-name">{l.name}</span>}
            {l.locked && <span className="paint-layer-lock" title="Locked">Locked</span>}
            {l.blend !== 'source-over' && <span className="paint-layer-blend">{BLENDS.find((b) => b.value === l.blend)?.label}</span>}
          </li>
        ))}
      </ul>
      {layer && (
        <div className="paint-layer-props">
          <Slider label="Opacity" min={0} max={100} value={Math.round(layer.opacity * 100)} format={(v) => `${Math.round(v)}%`} onChange={(v) => paint.setLayer(layer.id, { opacity: v / 100 })} />
          <Select label="Blend" value={layer.blend} choices={BLENDS.map((b) => ({ value: b.value, label: b.label }))} onChange={(v: GlobalCompositeOperation) => paint.setLayer(layer.id, { blend: v })} />
        </div>
      )}
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label="Layer" onClose={() => setMenu(null)} items={[
          { action: 'rename', label: 'Rename', keys: 'F2', run: () => setRenaming(menu.id) },
          { action: 'duplicate', label: 'Duplicate', run: () => paint.duplicateLayer(menu.id) },
          { label: paint.layers.find((l) => l.id === menu.id)?.locked ? 'Unlock' : 'Lock', run: () => { const l = paint.layers.find((x) => x.id === menu.id); if (l) paint.setLayer(l.id, { locked: !l.locked }); } },
          { action: 'delete', label: 'Delete', danger: true, separated: true, disabled: paint.layers.length <= 1, run: () => paint.deleteLayer(menu.id) },
        ]} />,
        document.body,
      )}
    </div>
  );
}

/** A layer, small, on a checkerboard. */
function LayerThumb({ layer, version, width, height }: { layer: PaintLayer; version: number; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const s = Math.min(40 / width, 40 / height);
    c.width = Math.max(1, Math.round(width * s)); c.height = Math.max(1, Math.round(height * s));
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(layer.canvas, 0, 0, c.width, c.height);
  }, [layer, version, width, height]);
  return <canvas ref={ref} className="paint-layer-thumb" aria-hidden="true" />;
}
