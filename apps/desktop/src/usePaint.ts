import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type NotesFailure, type PaintDoc, type PaintInfo, type PaintLayerData } from '@mobius/shared';
import { MAX_LAYERS, blendFromFile, blendToFile, freshLayerName } from './paint-doc';
import type { Selection } from './paint-select';
import { drawText, readTextSpec, type TextSpec } from './paint-text';
import { adjustPixels, plainAdjust, readAdjust, type AdjustSpec } from './paint-adjust';
import { readStyle, styled, type LayerStyle } from './paint-style';
import { animatedPng, frameShows, framesOf, readAnimation, type Animation } from './paint-animation';
import { psdOf, writePsdFile, type Pixels } from './paint-psd';
import { changeGroup, moveGroup as moveGroupIn, moveInStack, putInNewGroup, shownAs, toggleReference, ungroup as ungroupIn, type PaintGroup } from './paint-groups';

/** A canvas `w` × `h` with `spec`'s words drawn on it. */
export function textCanvas(spec: TextSpec, w: number, h: number): HTMLCanvasElement {
  const c = blankCanvas(w, h);
  drawText(c.getContext('2d')!, spec);
  return c;
}

/** One layer: its pixels (a canvas the picture's size) and how it joins those below. */
export interface PaintLayer {
  id: string; name: string; canvas: HTMLCanvasElement; opacity: number; visible: boolean; locked: boolean; blend: GlobalCompositeOperation;
  /** Its mask, the picture's size: the alpha is how much of the layer shows. `maskOff` sets it aside without losing it. */
  mask?: HTMLCanvasElement | null; maskOff?: boolean;
  /** A text layer's words and style: its pixels are drawn from them, so it is changed by editing them. */
  text?: TextSpec | null;
  /** An adjustment layer's settings: it changes the picture below it and has no pixels of its own. */
  adjust?: AdjustSpec | null;
  /** Clipped to the layer below it: it shows only where that layer has pixels. */
  clip?: boolean;
  /** Added by Mobius and not kept yet (shown dashed): the same token for the layers of one change. */
  proposed?: string;
  /** A drop shadow and outline drawn round what the layer has. */
  style?: LayerStyle | null;
  /** The group it is in (paint-groups.ts): the same object in every layer of it. */
  group?: PaintGroup;
  /** The reference layer: the paint bucket and magic wand read its lines. */
  reference?: boolean;
}

/** The groups read from one file: the same object for each layer of a group, so they stay one. */
let groupsRead = new Map<string, PaintGroup>();
function groupFromFile(g: NonNullable<PaintLayerData['group']>): PaintGroup {
  const had = groupsRead.get(g.id);
  if (had) return had;
  const made: PaintGroup = { id: `${g.id}-${(ids += 1)}`, name: String(g.name || 'Group').slice(0, 120), visible: g.visible !== false, opacity: Math.max(0, Math.min(1, Number.isFinite(g.opacity) ? g.opacity : 1)), ...(g.closed ? { closed: true } : {}) };
  groupsRead.set(g.id, made);
  return made;
}

/** A layer as the file holds it, made into one Paint draws. */
async function layerFrom(l: PaintLayerData, width: number, height: number, kept: WeakMap<HTMLCanvasElement, string>): Promise<PaintLayer> {
  let canvas = blankCanvas(width, height);
  const img = await loadImage(`data:image/png;base64,${l.data}`).catch(() => null);
  if (img) canvas.getContext('2d')!.drawImage(img, l.x, l.y);
  if (l.x === 0 && l.y === 0 && img && img.naturalWidth === width && img.naturalHeight === height) kept.set(canvas, l.data);
  let mask: HTMLCanvasElement | null = null;
  if (l.mask) {
    const mimg = await loadImage(`data:image/png;base64,${l.mask}`).catch(() => null);
    if (mimg) { mask = blankCanvas(width, height); mask.getContext('2d')!.drawImage(mimg, 0, 0); }
  }
  const text = l.text ? readTextSpec(l.text) : null;
  // Mobius's text comes with its words alone: its pixels are drawn here.
  if (text && l.proposed) canvas = textCanvas(text, width, height);
  const adjust = l.adjust ? readAdjust(l.adjust) : null;
  const style = l.style ? readStyle(l.style) : null;
  const group = l.group ? groupFromFile(l.group) : undefined;
  return { id: newId(), name: l.name, canvas, ...(group ? { group } : {}), ...(l.reference ? { reference: true } : {}), ...(style ? { style } : {}), ...(text ? { text } : {}), ...(adjust ? { adjust } : {}), ...(l.clip ? { clip: true } : {}), ...(l.proposed ? { proposed: l.proposed } : {}), opacity: l.opacity, visible: l.visible, locked: !!l.locked, blend: blendFromFile(l.blend), ...(mask ? { mask, maskOff: !!l.maskOff } : {}) };
}
export interface OpenPicture { name: string; width: number; height: number; /** When the file was read or last written: a file changed since is not written over. */ base: number | null; /** The photo it was opened from (Edit in Paint), and the picture last saved back beside it. */ source?: string; savedTo?: string; /** Set when the picture is an animation: each layer a frame (paint-animation.ts). */ animation?: Animation }
interface Step { label: string; undo: () => void; redo: () => void }

const SAVE_DELAY_MS = 1200;
const MAX_STEPS = 60;
const THUMB = 256;
const LAST_KEY = 'mobius.paint.last';
let ids = 0;
const newId = () => `l${(ids += 1)}`;

export function blankCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
const pngOf = (c: HTMLCanvasElement) => c.toDataURL('image/png').replace(/^data:[^,]*,/, '');
const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error('That layer could not be read.')); img.src = src; });

/** `pixels` (the layer's, or a stand-in for them) with the layer's mask applied, when it has one turned on. */
export function masked(l: PaintLayer, pixels: HTMLCanvasElement): HTMLCanvasElement {
  if (!l.mask || l.maskOff) return pixels;
  const out = blankCanvas(pixels.width, pixels.height);
  const g = out.getContext('2d')!;
  g.drawImage(pixels, 0, 0);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(l.mask, 0, 0);
  return out;
}

const copyOf = (c: HTMLCanvasElement) => { const o = blankCanvas(c.width, c.height); o.getContext('2d')!.drawImage(c, 0, 0); return o; };

/** What an adjustment layer last made of the picture below it, so it isn't worked out again each frame. */
const adjusted = new WeakMap<PaintLayer, { stamp: number; below: readonly PaintLayer[]; canvas: HTMLCanvasElement }>();

/** `below` (the picture so far) through adjustment layer `l`'s settings; kept while `stamp` and the layers below hold. */
function adjustedOf(l: PaintLayer, below: HTMLCanvasElement, under: readonly PaintLayer[], stamp: number | undefined, swapped: boolean): HTMLCanvasElement {
  const kept = adjusted.get(l);
  if (stamp !== undefined && !swapped && kept && kept.stamp === stamp && kept.canvas.width === below.width && kept.canvas.height === below.height
    && kept.below.length === under.length && kept.below.every((x, i) => x === under[i])) return kept.canvas;
  const c = copyOf(below);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const img = g.getImageData(0, 0, c.width, c.height);
  adjustPixels(img.data, l.adjust!);
  g.putImageData(img, 0, 0);
  if (stamp !== undefined && !swapped) adjusted.set(l, { stamp, below: under, canvas: c });
  return c;
}

/** A styled layer as last drawn, so its shadow and outline aren't worked out again each frame. */
const styledCache = new WeakMap<PaintLayer, { stamp: number; canvas: HTMLCanvasElement }>();
function styledOf(l: PaintLayer, pixels: HTMLCanvasElement, stamp: number | undefined): HTMLCanvasElement {
  const kept = styledCache.get(l);
  if (stamp !== undefined && kept && kept.stamp === stamp) return kept.canvas;
  const c = styled(pixels, l.style!, blankCanvas);
  if (stamp !== undefined) styledCache.set(l, { stamp, canvas: c });
  return c;
}

/**
 * The layers drawn together (top first in `layers`), as the picture shows; `swap` draws one layer differently.
 * `stamp` is the pixels' version (usePaint's `version`): with it, adjustment layers keep their work between frames.
 */
export function composite(layers: readonly PaintLayer[], w: number, h: number, into?: HTMLCanvasElement, swap?: { id: string; draw: (g: CanvasRenderingContext2D, layer: PaintLayer) => void; asLayer?: (layer: PaintLayer) => PaintLayer | null }, stamp?: number): HTMLCanvasElement {
  const out = into ?? blankCanvas(w, h);
  const g = out.getContext('2d')!;
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, w, h);
  // The layer a clipped layer shows through: its visibility, and what of it is there (null: all of it), worked out
  // only when a clipped layer needs it.
  let base: { layer: PaintLayer; alpha?: HTMLCanvasElement | null } | null = null;
  const alphaOf = (b: { layer: PaintLayer; alpha?: HTMLCanvasElement | null }) =>
    b.alpha !== undefined ? b.alpha : (b.alpha = b.layer.adjust ? (b.layer.mask && !b.layer.maskOff ? b.layer.mask : null) : masked(b.layer, b.layer.canvas));
  let swapBelow = false;
  for (let i = layers.length - 1; i >= 0; i--) {
    const at = layers[i]!;
    // `swap` may give the layer as it is for now (a mask being painted), drawn as any layer is.
    const stand = swap?.id === at.id ? swap.asLayer?.(at) ?? null : null;
    const l = shownAs(stand ?? at);
    const clipped = !!l.clip && base !== null;
    if (!clipped) base = { layer: l };
    if (!l.visible || (clipped && !base!.layer.visible)) continue;
    const clipAlpha = clipped ? alphaOf(base!) : null;
    const before = clipAlpha ? copyOf(out) : null;
    if (swap?.id === l.id && !stand) swap.draw(g, l);
    else if (l.adjust) {
      // Everything below, adjusted, laid over itself through the layer's opacity and mask (its alpha unchanged).
      g.globalAlpha = l.opacity;
      g.globalCompositeOperation = 'source-atop';
      g.drawImage(masked(l, adjustedOf(at, out, layers.slice(i + 1), stamp, swapBelow)), 0, 0);
    } else {
      g.globalAlpha = l.opacity;
      g.globalCompositeOperation = l.blend;
      g.drawImage(l.style ? styledOf(at, masked(l, l.canvas), stamp) : masked(l, l.canvas), 0, 0);
    }
    if (before && clipAlpha) {
      // Clipped: the change stays where the base layer is; outside it, the picture as it was.
      const inside = copyOf(out);
      const ig = inside.getContext('2d')!;
      ig.globalCompositeOperation = 'destination-in'; ig.drawImage(clipAlpha, 0, 0);
      const bg = before.getContext('2d')!;
      bg.globalCompositeOperation = 'destination-out'; bg.drawImage(clipAlpha, 0, 0);
      g.globalAlpha = 1; g.globalCompositeOperation = 'copy'; g.drawImage(before, 0, 0);
      g.globalCompositeOperation = 'lighter'; g.drawImage(inside, 0, 0);
    }
    // Whatever is above a layer being changed now can't use what it worked out before.
    if (swap?.id === at.id) swapBelow = true;
  }
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  return out;
}

/** The Paint app's pictures and the one open: its layers, the layer being painted on, undo and keeping it. */
/** The picture kinds Canvas exports flattened. */
export type PaintExportFormat = 'png' | 'jpg' | 'webp';

export function usePaint(active = true) {
  const api = window.mobius?.paint;
  const [list, setList] = useState<PaintInfo[]>([]);
  const [open, setOpen] = useState<OpenPicture | null>(null);
  const [layers, setLayersState] = useState<PaintLayer[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  /** Goes up whenever pixels change, so the view draws again. */
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(true);
  /** What is selected (kept with the picture while it is open, so the Layers panel can make a mask of it). */
  const [selection, setSelection] = useState<Selection | null>(null);
  /** Whether painting goes on the marked layer's mask rather than its pixels. */
  const [editMask, setEditMask] = useState(false);
  const past = useRef<Step[]>([]);
  const future = useRef<Step[]>([]);
  const [, setSteps] = useState(0);
  // Each layer's PNG as last kept, by its pixels, until they change: only changed layers are encoded again.
  const kept = useRef(new WeakMap<HTMLCanvasElement, string>());
  const live = useRef({ open, layers, saved });
  live.current = { open, layers, saved };

  const refresh = useCallback(async () => {
    const got = await api?.list().catch(() => []);
    if (got && !isNotesFailure(got)) setList(got);
  }, [api]);
  useEffect(() => { if (active) void refresh(); }, [active, refresh]);

  // Counts every change as it is made (not at the next render), so a save that was under way when one came knows the
  // picture it wrote is not the latest.
  const edits = useRef(0);
  const touched = useCallback((changed?: readonly PaintLayer[]) => {
    for (const l of changed ?? []) { kept.current.delete(l.canvas); if (l.mask) kept.current.delete(l.mask); }
    edits.current++;
    setVersion((v) => v + 1);
    setSaved(false);
  }, []);
  const setLayers = useCallback((next: PaintLayer[]) => { edits.current++; setLayersState(next); setVersion((v) => v + 1); setSaved(false); }, []);

  /** Records a step that can be undone; `redo` has just been done. */
  const record = useCallback((label: string, undo: () => void, redo: () => void) => {
    past.current = [...past.current.slice(-(MAX_STEPS - 1)), { label, undo, redo }];
    future.current = [];
    setSteps((n) => n + 1);
  }, []);
  const undo = useCallback(() => { const s = past.current.pop(); if (!s) return; s.undo(); future.current.push(s); setSteps((n) => n + 1); }, []);
  const redo = useCallback(() => { const s = future.current.pop(); if (!s) return; s.redo(); past.current.push(s); setSteps((n) => n + 1); }, []);

  // Keeping the picture: a little after the last change, and before another is opened.
  // Mobius's layers (canvas.add_layers) by the mark each change gives them: each comes in once, so ones kept or
  // discarded since are not brought back while the file still has them.
  const seen = useRef(new Set<string>());
  const changeRef = useRef<(label: string, next: PaintLayer[], at?: string | null) => void>(() => {});
  /** The layers under Mobius's, as last read or written: what canvas.add_layers puts its layers on top of. */
  const written = useRef<string[]>([]);
  const takeMobiusLayers = useCallback(async (name: string, token?: string): Promise<boolean> => {
    const pic = live.current.open;
    if (!api || !pic || pic.name !== name) return false;
    const got = await api.read(name).catch(() => null);
    if (!got || isNotesFailure(got) || got.width !== pic.width || got.height !== pic.height) return false;
    const under = got.layers.filter((l) => !l.proposed).map((l) => l.name);
    if (under.length !== written.current.length || under.some((n, i) => n !== written.current[i])) return false;
    const fresh = got.layers.filter((l) => l.proposed && !seen.current.has(l.proposed) && (!token || l.proposed === token));
    const read: { token: string; layer: PaintLayer }[] = [];
    for (const l of fresh) read.push({ token: l.proposed!, layer: await layerFrom(l, got.width, got.height, kept.current) });
    const now = live.current;
    if (now.open?.name !== name) return false;
    // The word that the file changed and a save that found it changed both come here: whichever read it first has
    // brought these in already.
    const made = read.filter((r) => !seen.current.has(r.token)).map((r) => r.layer);
    for (const r of read) seen.current.add(r.token);
    setOpen((o) => (o && o.name === name ? { ...o, base: got.modified } : o));
    live.current.open = { ...now.open, base: got.modified };
    if (made.length) {
      const next = [...made, ...now.layers].slice(0, MAX_LAYERS);
      live.current.layers = next;
      changeRef.current('Mobius added layers', next, made[0]!.id);
    }
    return true;
  }, [api]);
  const writeOnce = useCallback(async (): Promise<boolean> => {
    const { open: pic, layers: ls } = live.current;
    if (!api || !pic) return false;
    const writing = edits.current;
    const merged = composite(ls, pic.width, pic.height);
    const scale = Math.min(1, THUMB / Math.max(pic.width, pic.height));
    const thumb = blankCanvas(Math.max(1, Math.round(pic.width * scale)), Math.max(1, Math.round(pic.height * scale)));
    const tg = thumb.getContext('2d')!;
    tg.imageSmoothingQuality = 'high';
    tg.drawImage(merged, 0, 0, thumb.width, thumb.height);
    const doc: PaintDoc = {
      width: pic.width, height: pic.height, merged: pngOf(merged), thumbnail: pngOf(thumb), ...(pic.source ? { source: pic.source } : {}), ...(pic.savedTo ? { savedTo: pic.savedTo } : {}), ...(pic.animation ? { animation: JSON.stringify(pic.animation) } : {}),
      layers: ls.map((l) => {
        const png = (c: HTMLCanvasElement) => { let d = kept.current.get(c); if (!d) { d = pngOf(c); kept.current.set(c, d); } return d; };
        return { name: l.name, x: 0, y: 0, opacity: l.opacity, visible: l.visible, locked: l.locked, blend: blendToFile(l.blend), data: png(l.canvas), ...(l.mask ? { mask: png(l.mask), maskOff: !!l.maskOff } : {}), ...(l.text ? { text: JSON.stringify(l.text) } : {}), ...(l.adjust ? { adjust: JSON.stringify(l.adjust) } : {}), ...(l.clip ? { clip: true } : {}), ...(l.proposed ? { proposed: l.proposed } : {}), ...(l.style ? { style: JSON.stringify(l.style) } : {}), ...(l.group ? { group: { id: l.group.id, name: l.group.name, visible: l.group.visible, opacity: l.group.opacity, ...(l.group.closed ? { closed: true } : {}) } } : {}), ...(l.reference ? { reference: true } : {}) };
      }),
    };
    const done = await api.save(pic.name, doc, pic.base).catch((e: Error): NotesFailure => ({ ok: false, message: e.message }));
    if (isNotesFailure(done)) {
      // Changed in another app meanwhile: this one is kept beside it rather than over it.
      if ((done as { conflict?: boolean }).conflict) {
        // Mobius added layers to the file meanwhile (canvas.add_layers writes them on top of what was last saved):
        // they come in, dashed, and the picture is saved over it, rather than kept beside it as a copy.
        if (await takeMobiusLayers(pic.name)) return writeOnce();
        const other = await api.freshName(`${pic.name} (this copy)`);
        if (!isNotesFailure(other)) {
          setOpen({ ...pic, name: other.name, base: null });
          live.current.open = { ...pic, name: other.name, base: null };
          setMessage(`${pic.name} was changed elsewhere, so this is kept as ${other.name}.`);
          return writeOnce();
        }
      }
      setMessage(done.message);
      return false;
    }
    written.current = ls.filter((l) => !l.proposed).map((l) => l.name);
    if (live.current.open?.name === pic.name) {
      setOpen((o) => (o && o.name === pic.name ? { ...o, base: done.modified } : o));
      // The next save checks against what this one wrote, even before the next render.
      live.current.open = { ...live.current.open, base: done.modified };
    }
    // A change made while this was being written (Keep or Discard a moment after Mobius's layers came in) is not in
    // the file yet: the picture stays unsaved, and the next save, already waiting, writes it.
    if (edits.current !== writing) return true;
    setSaved(true);
    void refresh();
    return true;
  }, [api, refresh, takeMobiusLayers]);
  // One save at a time: a second one started while the first is being written would carry the file's old time and be
  // taken for a change made elsewhere.
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const save = useCallback((): Promise<boolean> => {
    const run = saving.current.then(() => writeOnce());
    saving.current = run.catch(() => false);
    return run;
  }, [writeOnce]);
  useEffect(() => {
    if (saved || !open) return undefined;
    const t = window.setTimeout(() => void save(), SAVE_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [saved, open, version, save]);

  const start = useCallback((pic: OpenPicture, ls: PaintLayer[], at: string | null) => {
    past.current = []; future.current = [];
    written.current = ls.filter((l) => !l.proposed).map((l) => l.name);
    seen.current = new Set(ls.flatMap((l) => (l.proposed ? [l.proposed] : [])));
    setOpen(pic); setLayersState(ls); setCurrent(at); setVersion((v) => v + 1); setSaved(true); setMessage(''); setSelection(null); setEditMask(false);
    try { window.localStorage.setItem(LAST_KEY, pic.name); } catch { /* Not kept. */ }
  }, []);

  const openPicture = useCallback(async (name: string) => {
    if (!api) return false;
    if (!live.current.saved) await save();
    const got = await api.read(name).catch((e: Error): NotesFailure => ({ ok: false, message: e.message }));
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    const ls: PaintLayer[] = [];
    groupsRead = new Map();
    for (const l of got.layers) ls.push(await layerFrom(l, got.width, got.height, kept.current));
    if (ls.length === 0) ls.push({ id: newId(), name: 'Layer 1', canvas: blankCanvas(got.width, got.height), opacity: 1, visible: true, locked: false, blend: 'source-over' });
    start({ name: got.name, width: got.width, height: got.height, base: got.modified, ...(got.source ? { source: got.source } : {}), ...(got.savedTo ? { savedTo: got.savedTo } : {}), ...(readAnimation(got.animation) ? { animation: readAnimation(got.animation)! } : {}) }, ls, ls[0]!.id);
    return true;
  }, [api, save, start]);

  // The picture open last time comes back when Paint opens.
  const tried = useRef(false);
  useEffect(() => {
    if (!active || tried.current || open || list.length === 0) return;
    tried.current = true;
    let last: string | null = null;
    try { last = window.localStorage.getItem(LAST_KEY); } catch { /* Not kept. */ }
    const name = list.some((p) => p.name === last) ? last! : list[0]!.name;
    void openPicture(name);
  }, [active, list, open, openPicture]);

  /** Makes a new picture of `width` × `height` on white paper, with an empty layer to paint on, and opens it. */
  const create = useCallback(async (name: string, width: number, height: number) => {
    if (!api) { setMessage('Paint needs the Mobius app.'); return null; }
    if (!live.current.saved) await save();
    const fresh = await api.freshName(name);
    if (isNotesFailure(fresh)) { setMessage(fresh.message); return null; }
    const paper = blankCanvas(width, height);
    const pg = paper.getContext('2d')!;
    pg.fillStyle = '#ffffff'; pg.fillRect(0, 0, width, height);
    const ls: PaintLayer[] = [
      { id: newId(), name: 'Layer 1', canvas: blankCanvas(width, height), opacity: 1, visible: true, locked: false, blend: 'source-over' },
      { id: newId(), name: 'Paper', canvas: paper, opacity: 1, visible: true, locked: false, blend: 'source-over' },
    ];
    start({ name: fresh.name, width, height, base: null }, ls, ls[0]!.id);
    live.current = { open: { name: fresh.name, width, height, base: null }, layers: ls, saved: false };
    await save();
    return fresh.name;
  }, [api, save, start]);

  /** A new picture of `width` × `height` made of `layers` (top first), as an opened PSD gives them. */
  const createFromLayers = useCallback(async (name: string, width: number, height: number, layers: Omit<PaintLayer, 'id'>[], source?: string) => {
    if (!api) { setMessage('Paint needs the Mobius app.'); return null; }
    if (!live.current.saved) await save();
    const fresh = await api.freshName(name);
    if (isNotesFailure(fresh)) { setMessage(fresh.message); return null; }
    const ls: PaintLayer[] = layers.map((l) => ({ ...l, id: newId() }));
    const pic: OpenPicture = { name: fresh.name, width, height, base: null, ...(source ? { source } : {}) };
    // The top layer that shows is marked, not a hidden sketch above it.
    start(pic, ls, (ls.find((l) => l.visible) ?? ls[0]!).id);
    live.current = { open: pic, layers: ls, saved: false };
    await save();
    await refresh();
    return fresh.name;
  }, [api, save, start, refresh]);

  /** A new picture holding `pixels` (a photo as Photo shows it, for Edit in Paint), remembering the photo it came from. */
  const createFrom = useCallback(async (name: string, pixels: HTMLCanvasElement, source?: string, layerName = 'Photo') => {
    const canvas = blankCanvas(pixels.width, pixels.height);
    canvas.getContext('2d')!.drawImage(pixels, 0, 0);
    return createFromLayers(name, pixels.width, pixels.height, [{ name: layerName, canvas, opacity: 1, visible: true, locked: false, blend: 'source-over' }], source);
  }, [createFromLayers]);

  /** The picture flattened and kept beside the photo it came from, over the one saved there before. */
  const backing = useRef<Promise<unknown>>(Promise.resolve());
  const saveBack = useCallback(async (): Promise<string | null> => {
    // One at a time, so a second press writes over the first's file rather than beside it.
    const turn = backing.current.then(() => saveBackRef.current());
    backing.current = turn.catch(() => null);
    return turn;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const saveBackNow = async () => {
    const pic = live.current.open;
    if (!api || !pic?.source) return null;
    const data = pngOf(composite(live.current.layers, pic.width, pic.height));
    const done = await api.saveBack(pic.source, pic.savedTo ?? null, data).catch((e: Error): NotesFailure => ({ ok: false, message: e.message }));
    if (isNotesFailure(done)) { setMessage(done.message); return null; }
    const next = { ...pic, savedTo: done.path };
    setOpen(next);
    live.current = { ...live.current, open: next, saved: false };
    await save();
    setMessage(`Saved to Photo as ${done.path}`);
    return done.path;
  };
  const saveBackRef = useRef(saveBackNow);
  saveBackRef.current = saveBackNow;

  const rename = useCallback(async (name: string, to: string) => {
    if (!api) return;
    if (open?.name === name && !saved) await save();
    const done = await api.rename(name, to);
    if (isNotesFailure(done)) { setMessage(done.message); return; }
    if (open?.name === name) setOpen((o) => (o ? { ...o, name: done.name } : o));
    try { if (open?.name === name) window.localStorage.setItem(LAST_KEY, done.name); } catch { /* Not kept. */ }
    await refresh();
  }, [api, open, saved, save, refresh]);

  const remove = useCallback(async (name: string) => {
    if (!api) return;
    const done = await api.delete(name);
    if (isNotesFailure(done)) { setMessage(done.message); return; }
    if (open?.name === name) { setOpen(null); setLayersState([]); setCurrent(null); past.current = []; future.current = []; setSaved(true); }
    setMessage(`${name} moved to the deleted pictures.`);
    await refresh();
  }, [api, open, refresh]);

  /**
   * The picture flattened as PNG, JPEG or WebP, at `scale` of its size: kept in Photo's Canvas album, or as a file in
   * the workspace's Exports (`to: 'file'`).
   */
  const exportPicture = useCallback(async (format: PaintExportFormat, opts: { scale?: number; to?: 'photo' | 'file' } = {}) => {
    if (!api || !open) return null;
    const scale = Math.min(4, Math.max(0.05, opts.scale ?? 1));
    const w = Math.max(1, Math.round(open.width * scale)), h = Math.max(1, Math.round(open.height * scale));
    const merged = composite(layers, open.width, open.height);
    let out = merged;
    if (format === 'jpg' || scale !== 1) {
      out = blankCanvas(w, h);
      const g = out.getContext('2d')!;
      // JPEG has no see-through parts: they go white, as paper.
      if (format === 'jpg') { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); }
      g.imageSmoothingQuality = 'high';
      g.drawImage(merged, 0, 0, w, h);
    }
    const data = out.toDataURL(format === 'jpg' ? 'image/jpeg' : `image/${format}`, 0.92).replace(/^data:[^,]*,/, '');
    const name = scale === 1 ? open.name : `${open.name} ${w}x${h}`;
    if (opts.to === 'file') {
      if (!api.exportImage) { setMessage('Exporting a file needs the Mobius app.'); return null; }
      const done = await api.exportImage(name, format, data).catch((e: Error): NotesFailure => ({ ok: false, message: e.message }));
      if (isNotesFailure(done)) { setMessage(done.message); return null; }
      setMessage(`Saved to ${done.path}`);
      return done.path;
    }
    const done = await api.export(`${name}.${format}`, data).catch((e: Error): NotesFailure => ({ ok: false, message: e.message }));
    if (isNotesFailure(done)) { setMessage(done.message); return null; }
    setMessage(`Exported to Photo as ${done.path}`);
    return done.path;
  }, [api, open, layers]);

  /** The picture as a Photoshop file with its layers, groups, masks and styles, in the workspace's Exports. */
  const exportPsd = useCallback(async () => {
    if (!api || !open) return null;
    if (!api.exportPsd) { setMessage('Saving a PSD needs the Mobius app.'); return null; }
    const pixels = (c: HTMLCanvasElement): Pixels => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height); return { data: d.data, width: d.width, height: d.height }; };
    // Adjustment layers have no pixels of their own: their look is in the flattened picture Photoshop shows first.
    const kept = layers.filter((l) => !l.adjust);
    try {
      const psd = psdOf(open.width, open.height, pixels(composite(layers, open.width, open.height)), kept.map((l) => ({
        name: l.name, pixels: pixels(l.canvas), opacity: l.opacity, visible: l.visible, blend: l.blend, clip: !!l.clip,
        mask: l.mask ? pixels(l.mask) : null, maskOff: !!l.maskOff, style: l.style ?? null, group: l.group ?? null,
      })));
      const bytes = await writePsdFile(psd);
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const done = await api.exportPsd(open.name, btoa(text)).catch((e: Error): NotesFailure => ({ ok: false, message: e.message }));
      if (isNotesFailure(done)) { setMessage(done.message); return null; }
      const left = layers.length - kept.length;
      setMessage(`Saved to ${done.path}${left ? `; ${left === 1 ? 'its adjustment layer is' : `its ${left} adjustment layers are`} in the picture, not a layer` : ''}`);
      return done.path;
    } catch (e) {
      setMessage(`That picture could not be saved as a PSD (${(e as Error).message}).`);
      return null;
    }
  }, [api, open, layers]);

  /** Turns animation frames on (or changes their settings), or off with null. Kept with the picture. */
  const setAnimation = useCallback((anim: Animation | null) => {
    setOpen((o) => {
      if (!o) return o;
      const { animation: _was, ...rest } = o;
      return anim ? { ...rest, animation: anim } : rest;
    });
    setSaved(false);
  }, []);

  /** Each frame with the background under it, as Play shows them, in order. */
  const frameCanvases = useCallback((): HTMLCanvasElement[] => {
    const pic = live.current.open, ls = live.current.layers;
    if (!pic?.animation) return [];
    return framesOf(ls, pic.animation).map((f) => {
      const shows = frameShows(ls, pic.animation!, f.id, 0);
      return composite(ls.map((l, i) => (shows[i]!.kind === 'as-is' ? l : { ...l, visible: false })), pic.width, pic.height);
    });
  }, []);

  /** The frames as one animated PNG (it plays wherever pictures show), kept in Photo's Paint album. */
  const exportAnimation = useCallback(async () => {
    const pic = live.current.open;
    if (!api || !pic?.animation) return null;
    const frames = frameCanvases();
    if (frames.length === 0) { setMessage('There are no frames to export: every layer is hidden.'); return null; }
    const bytes = animatedPng(frames.map((c) => Uint8Array.from(atob(pngOf(c)), (ch) => ch.charCodeAt(0))), pic.animation.fps);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const done = await api.export(`${pic.name}.png`, btoa(bin)).catch((e: Error): NotesFailure => ({ ok: false, message: e.message }));
    if (isNotesFailure(done)) { setMessage(done.message); return null; }
    setMessage(`Exported ${frames.length} frames to Photo as ${done.path}`);
    return done.path;
  }, [api, frameCanvases]);

  // Layers: each change is one step to undo.
  const layerList = useRef(layers);
  layerList.current = layers;
  /** Puts in a new list of layers as one step that can be undone. */
  const changeLayers = useCallback((label: string, next: PaintLayer[], at?: string | null) => {
    const before = layerList.current;
    const was = current;
    const now = at === undefined ? current : at;
    setLayers(next); setCurrent(now);
    record(label, () => { setLayers(before); setCurrent(was); }, () => { setLayers(next); setCurrent(now); });
  }, [current, record, setLayers]);
  // Mobius's layers (canvas.add_layers): an open picture takes in the new ones on top, as one step, and they stay
  // dashed until kept or discarded. The file is read for them alone, so nothing painted meanwhile is lost.
  changeRef.current = changeLayers;
  useEffect(() => api?.onChanged?.(({ name, token }) => {
    const pic = live.current.open;
    if (!pic || pic.name !== name) { void refresh(); return; }
    void takeMobiusLayers(name, token ?? undefined);
  }), [api, refresh, takeMobiusLayers]);
  const proposed = layers.filter((l) => l.proposed);
  const keepProposed = useCallback(() => {
    if (!layers.some((l) => l.proposed)) return;
    changeLayers('Keep Mobius\'s layers', layers.map((l) => (l.proposed ? { ...l, proposed: undefined } : l)));
  }, [layers, changeLayers]);
  const discardProposed = useCallback(() => {
    const next = layers.filter((l) => !l.proposed);
    if (next.length === layers.length || next.length === 0) return;
    changeLayers('Discard Mobius\'s layers', next, next.some((l) => l.id === current) ? current : next[0]!.id);
  }, [layers, current, changeLayers]);
  const addLayer = useCallback(() => {
    if (!open || layers.length >= MAX_LAYERS) return;
    const at = Math.max(0, layers.findIndex((l) => l.id === current));
    // Made above the marked layer, in its group when it has one.
    const group = layers[at]?.group;
    const made: PaintLayer = { id: newId(), name: freshLayerName(layers.map((l) => l.name)), canvas: blankCanvas(open.width, open.height), opacity: 1, visible: true, locked: false, blend: 'source-over', ...(group ? { group } : {}) };
    changeLayers('Add layer', [...layers.slice(0, at), made, ...layers.slice(at)], made.id);
  }, [open, layers, current, changeLayers]);
  const duplicateLayer = useCallback((id: string) => {
    const at = layers.findIndex((l) => l.id === id);
    const l = layers[at];
    if (!open || !l || layers.length >= MAX_LAYERS) return;
    const canvas = blankCanvas(open.width, open.height);
    canvas.getContext('2d')!.drawImage(l.canvas, 0, 0);
    // The copy is in the same group; there stays one reference layer.
    const { reference: _ref, ...like } = l;
    const copy: PaintLayer = { ...like, id: newId(), name: freshLayerName(layers.map((x) => x.name), `${l.name} copy`), canvas };
    changeLayers('Duplicate layer', [...layers.slice(0, at), copy, ...layers.slice(at)], copy.id);
  }, [open, layers, changeLayers]);
  /**
   * A new layer holding `canvas`'s pixels, above the marked one (Layer via copy, a cut), or in place of `replace`. A
   * `named` layer keeps `base` as it is unless another layer has that name, and one `onTop` stands over all the others.
   */
  const addLayerFrom = useCallback((canvas: HTMLCanvasElement, base: string, label: string, replace?: string, named = false, onTop = false): string | null => {
    const was = replace ? layers.findIndex((l) => l.id === replace) : -1;
    if (!open || (was < 0 && layers.length >= MAX_LAYERS)) return null;
    const made: PaintLayer = { id: newId(), name: freshLayerName(layers.filter((l) => l.id !== replace).map((l) => l.name), base, named), canvas, opacity: 1, visible: true, locked: false, blend: 'source-over' };
    if (was >= 0) {
      changeLayers(label, layers.map((l, i) => (i === was ? made : l)), made.id);
      return made.id;
    }
    const at = onTop ? 0 : Math.max(0, layers.findIndex((l) => l.id === current));
    const group = onTop ? undefined : layers[at]?.group;
    changeLayers(label, [...layers.slice(0, at), group ? { ...made, group } : made, ...layers.slice(at)], made.id);
    return made.id;
  }, [open, layers, current, changeLayers]);
  const deleteLayer = useCallback((id: string) => {
    if (layers.length <= 1) return;
    const at = layers.findIndex((l) => l.id === id);
    const next = layers.filter((l) => l.id !== id);
    changeLayers('Delete layer', next, current === id ? next[Math.min(at, next.length - 1)]!.id : current);
  }, [layers, current, changeLayers]);
  const lastProp = useRef<{ key: string; at: number } | null>(null);
  /** Moves a layer a step up (toward the top, −1) or down (1) the stack: into or out of a group at its edge. */
  const moveLayer = useCallback((id: string, by: -1 | 1) => {
    const next = moveInStack(layers, id, by);
    if (next.every((l, i) => l === layers[i])) return;
    changeLayers('Move layer', next);
  }, [layers, changeLayers]);
  // Layer groups (paint-groups.ts) and the reference layer, each change a step to undo.
  const groupLayer = useCallback((id: string) => {
    const l = layers.find((x) => x.id === id);
    if (!l || l.group) return;
    const names = [...new Set(layers.map((x) => x.group?.name).filter((n): n is string => !!n))];
    changeLayers('Group layer', putInNewGroup(layers, id, freshLayerName(names, 'Group')));
  }, [layers, changeLayers]);
  const setGroup = useCallback((id: string, change: Partial<Omit<PaintGroup, 'id'>>) => {
    const next = changeGroup(layers, id, change);
    // A slider dragged is one step, as for a layer's own.
    const key = `group:${id}:${Object.keys(change).join(',')}`;
    const now = Date.now();
    const joined = lastProp.current?.key === key && now - lastProp.current.at < 800 && past.current.length > 0;
    lastProp.current = { key, at: now };
    if (joined) {
      const step = past.current[past.current.length - 1]!;
      setLayers(next);
      step.redo = () => setLayers(next);
      return;
    }
    changeLayers(change.closed !== undefined && Object.keys(change).length === 1 ? (change.closed ? 'Fold group' : 'Unfold group') : 'Change group', next);
  }, [layers, changeLayers, setLayers]);
  const ungroup = useCallback((id: string) => changeLayers('Ungroup', ungroupIn(layers, id)), [layers, changeLayers]);
  const moveGroup = useCallback((id: string, by: -1 | 1) => {
    const next = moveGroupIn(layers, id, by);
    if (next.every((l, i) => l === layers[i])) return;
    changeLayers('Move group', next);
  }, [layers, changeLayers]);
  const setReference = useCallback((id: string) => changeLayers('Reference layer', toggleReference(layers, id)), [layers, changeLayers]);
  /** Changes a layer's name, opacity, visibility, lock or blend; a run of the same change (a slider dragged) is one step. */
  const setLayer = useCallback((id: string, change: Partial<Pick<PaintLayer, 'name' | 'opacity' | 'visible' | 'locked' | 'blend' | 'maskOff' | 'adjust' | 'clip' | 'style'>>) => {
    const next = layers.map((l) => (l.id === id ? { ...l, ...change } : l));
    const key = `${id}:${Object.keys(change).join(',')}`;
    const now = Date.now();
    const joined = lastProp.current?.key === key && now - lastProp.current.at < 800 && past.current.length > 0;
    lastProp.current = { key, at: now };
    if (joined) {
      // The same slider still moving: the step already recorded now ends here.
      const step = past.current[past.current.length - 1]!;
      setLayers(next);
      step.redo = () => setLayers(next);
      return;
    }
    changeLayers('Change layer', next);
  }, [layers, changeLayers, setLayers]);

  /** A stroke (or any change to a layer's pixels) as one step: `before` and `after` are the changed part's pixels. */
  const recordPixels = useCallback((layer: PaintLayer, x: number, y: number, before: ImageData, after: ImageData, label = 'Paint', target: HTMLCanvasElement = layer.canvas) => {
    const g = target.getContext('2d')!;
    touched([layer]);
    record(label, () => { g.putImageData(before, x, y); touched([layer]); }, () => { g.putImageData(after, x, y); touched([layer]); });
  }, [record, touched]);

  // Text layers: made, changed and turned into plain pixels, each a step to undo.
  const addTextLayer = useCallback((spec: TextSpec) => {
    if (!open || layers.length >= MAX_LAYERS) return null;
    const words = spec.text.split('\n')[0]!.trim().slice(0, 40) || 'Text';
    const names = layers.map((l) => l.name.toLowerCase());
    const name = names.includes(words.toLowerCase()) ? freshLayerName(names, words) : words;
    const made: PaintLayer = { id: newId(), name, canvas: textCanvas(spec, open.width, open.height), opacity: 1, visible: true, locked: false, blend: 'source-over', text: spec };
    const at = Math.max(0, layers.findIndex((l) => l.id === current));
    changeLayers('Add text', [...layers.slice(0, at), made, ...layers.slice(at)], made.id);
    return made.id;
  }, [open, layers, current, changeLayers]);
  const setTextLayer = useCallback((id: string, spec: TextSpec, label = 'Edit text') => {
    if (!open) return;
    changeLayers(label, layers.map((l) => (l.id === id ? { ...l, text: spec, canvas: textCanvas(spec, open.width, open.height) } : l)));
  }, [open, layers, changeLayers]);
  const rasterize = useCallback((id: string) => {
    changeLayers('Turn text into pixels', layers.map((l) => (l.id === id ? { ...l, text: null } : l)));
  }, [layers, changeLayers]);

  /**
   * A new adjustment layer above the marked one, its settings plain. It comes with a mask (from `from`, the selection,
   * when there is one), so where it applies is painted as on any mask.
   */
  const addAdjustLayer = useCallback((from?: HTMLCanvasElement | null) => {
    if (!open || layers.length >= MAX_LAYERS) return null;
    const mask = blankCanvas(open.width, open.height);
    const mg = mask.getContext('2d')!;
    if (from) mg.drawImage(from, 0, 0); else mg.fillRect(0, 0, open.width, open.height);
    const made: PaintLayer = { id: newId(), name: freshLayerName(layers.map((l) => l.name), 'Adjustment'), canvas: blankCanvas(open.width, open.height), opacity: 1, visible: true, locked: false, blend: 'source-over', adjust: plainAdjust(), mask, maskOff: false };
    const at = Math.max(0, layers.findIndex((l) => l.id === current));
    changeLayers('Add adjustment layer', [...layers.slice(0, at), made, ...layers.slice(at)], made.id);
    return made.id;
  }, [open, layers, current, changeLayers]);

  // Masks: each a step to undo, as the layer is put in again with or without it.
  const addMask = useCallback((id: string, from?: HTMLCanvasElement | null) => {
    const l = layers.find((x) => x.id === id);
    if (!open || !l || l.mask) return;
    const mask = blankCanvas(open.width, open.height);
    const g = mask.getContext('2d')!;
    if (from) g.drawImage(from, 0, 0); else g.fillRect(0, 0, open.width, open.height);
    changeLayers(from ? 'Mask from selection' : 'Add mask', layers.map((x) => (x.id === id ? { ...x, mask, maskOff: false } : x)));
    setEditMask(true);
  }, [open, layers, changeLayers]);
  const deleteMask = useCallback((id: string, apply: boolean) => {
    const l = layers.find((x) => x.id === id);
    if (!open || !l?.mask) return;
    let canvas = l.canvas;
    if (apply && !l.maskOff) canvas = masked(l, l.canvas);
    changeLayers(apply ? 'Apply mask' : 'Delete mask', layers.map((x) => (x.id === id ? { ...x, canvas, mask: null, maskOff: false } : x)));
    setEditMask(false);
  }, [open, layers, changeLayers]);

  /**
   * The picture made `width` × `height` (crop, canvas size, image size): each layer's pixels and mask drawn anew by
   * `draw`, as one step that can be undone.
   */
  const resizePicture = useCallback((label: string, width: number, height: number, draw: (g: CanvasRenderingContext2D, from: HTMLCanvasElement, isMask: boolean) => void, moveText?: (t: TextSpec) => TextSpec) => {
    if (!open) return;
    const redo = (c: HTMLCanvasElement, isMask: boolean) => { const out = blankCanvas(width, height); const g = out.getContext('2d')!; g.imageSmoothingQuality = 'high'; draw(g, c, isMask); return out; };
    const before = layers, was = open;
    // Text stays text when `moveText` says where it goes; else it becomes pixels.
    const next = layers.map((l) => {
      const text = l.text && moveText ? moveText(l.text) : null;
      return { ...l, canvas: text ? textCanvas(text, width, height) : redo(l.canvas, false), mask: l.mask ? redo(l.mask, true) : l.mask, text };
    });
    const now = { ...open, width, height };
    const put = (pic: OpenPicture, ls: PaintLayer[]) => { setOpen((o) => (o ? { ...o, width: pic.width, height: pic.height } : o)); live.current.open = live.current.open ? { ...live.current.open, width: pic.width, height: pic.height } : null; setLayers(ls); setSelection(null); };
    put(now, next);
    record(label, () => put(was, before), () => put(now, next));
  }, [open, layers, record, setLayers]);

  return {
    proposed, keepProposed, discardProposed,
    addTextLayer, setTextLayer, rasterize, addAdjustLayer,
    selection, setSelection, editMask, setEditMask, addMask, deleteMask, resizePicture,
    available: api !== undefined, list, refresh, open, layers, current, setCurrent, version, touched, message, setMessage, saved, save,
    openPicture, create, createFrom, createFromLayers, setAnimation, frameCanvases, exportAnimation, saveBack, rename, remove, exportPicture, exportPsd,
    addLayer, addLayerFrom, duplicateLayer, deleteLayer, moveLayer, groupLayer, setGroup, ungroup, moveGroup, setReference, setLayer, recordPixels,
    undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0, undoLabel: past.current[past.current.length - 1]?.label, redoLabel: future.current[future.current.length - 1]?.label,
  };
}
export type PaintState = ReturnType<typeof usePaint>;
