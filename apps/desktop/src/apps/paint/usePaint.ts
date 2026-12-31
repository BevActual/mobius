import { pictureFile, type Parcel } from '../../common/between/handing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type NotesFailure, type PaintContent, type PaintDoc, type PaintInfo, type PaintLayerData, type PaintSoundData } from '@mobius/shared';
import { MAX_LAYERS, MAX_PLACES, blendFromFile, blendToFile, freshLayerName, roomIn } from './paint-doc';
import type { Selection } from './paint-select';
import { drawText, readTextSpec, type TextSpec } from './paint-text';
import { adjustPixels, plainAdjust, readAdjust, type AdjustSpec } from './paint-adjust';
import { readStyle, styled, type LayerStyle } from './paint-style';
import { ANIMATION, animatedPng, readAnimation, type Animation } from './paint-animation';
import { createPlayhead } from './paint-playhead';
import { MAX_FRAMES, animateLayer, covers, drawingAt, drawingsOf, freshRowName, fromFlipbook, isMaster, layersAt, lengthOf, newRow, roomFor, rowOf, runsOf, type Cel } from './paint-timeline';
import { MAX_SOUNDS, MAX_SOUND_BYTES, SOUND_FILES, freshSoundId, lastOf, saidOf, soundName, withSaid, type Heard, type PaintSound } from './paint-sound';
import { MAX_MARKS, readMarks, writeMarks, type Mark, type XY } from './paint-marks';
import { betweenCels, along, countFor, marksAt, middleOf, midFrom, midThrough, motionBetween, type Ease, type Motion } from './paint-between';
import { paintMarks } from './paint-replay';
import { POSES, isPose, laidIn, nearestDrawn, placeFaces, placeMouths, rowNameOf, timeWords, type Pose } from './paint-mouths';
import { alphaBounds } from './paint-select';
import { createSoundPlayer } from './paint-sound-player';
import { tellPaint } from '../../common/media/paint-link';
import { Went, nameAfter, onMoved } from '../../common/library/moved';
import { psdOf, writePsdFile, type Pixels } from './paint-psd';
import { changeGroup, moveGroup as moveGroupIn, moveInStack, placeGroup, placeLayer, putInNewGroup, shownAs, toggleReference, ungroup as ungroupIn, type PaintGroup } from './paint-groups';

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
  /** In an animation, when this drawing shows (paint-timeline.ts). A layer without it shows on every frame. */
  cel?: Cel;
  /** Which mouth it is, for mouths that follow a voice (paint-mouths.ts). On frames it is the same canvas each time, so drawing on one changes them all. */
  pose?: Pose;
}

/** The groups read from one file (`groupsRead`): the same object for each layer of a group, so they stay one. */
function groupFromFile(g: NonNullable<PaintLayerData['group']>, groupsRead: Map<string, PaintGroup>): PaintGroup {
  const had = groupsRead.get(g.id);
  if (had) return had;
  const made: PaintGroup = { id: `${g.id}-${(ids += 1)}`, name: String(g.name || 'Group').slice(0, 120), visible: g.visible !== false, opacity: Math.max(0, Math.min(1, Number.isFinite(g.opacity) ? g.opacity : 1)), ...(g.closed ? { closed: true } : {}) };
  groupsRead.set(g.id, made);
  return made;
}

/** A layer as the file holds it, made into one Paint draws. */
async function layerFrom(l: PaintLayerData, width: number, height: number, kept: WeakMap<HTMLCanvasElement, string>, groups = new Map<string, PaintGroup>(), same?: HTMLCanvasElement): Promise<PaintLayer> {
  let canvas = same ?? blankCanvas(width, height);
  const img = same ? null : await loadImage(`data:image/png;base64,${l.data}`).catch(() => null);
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
  const marks = readMarks(l.marks);
  if (marks) marksOn.set(canvas, marks);
  const adjust = l.adjust ? readAdjust(l.adjust) : null;
  const style = l.style ? readStyle(l.style) : null;
  const group = l.group ? groupFromFile(l.group, groups) : undefined;
  const pose = isPose(l.pose) ? l.pose : undefined;
  return { id: newId(), name: l.name, canvas, ...(pose ? { pose } : {}), ...(group ? { group } : {}), ...(l.reference ? { reference: true } : {}), ...(l.cel ? { cel: { at: l.cel.at, hold: l.cel.hold } } : {}), ...(style ? { style } : {}), ...(text ? { text } : {}), ...(adjust ? { adjust } : {}), ...(l.clip ? { clip: true } : {}), ...(l.proposed ? { proposed: l.proposed } : {}), opacity: l.opacity, visible: l.visible || (!!pose && !l.cel), locked: !!l.locked, blend: blendFromFile(l.blend), ...(mask ? { mask, maskOff: !!l.maskOff } : {}) };
}

/** What each canvas's pixels are made of (paint-marks.ts), for the ones that are nothing but lines drawn and areas filled. */
const marksOn = new WeakMap<HTMLCanvasElement, readonly Mark[]>();
/** A canvas with nothing on it, to draw on. */
const freshCanvas = (w: number, h: number) => { const c = blankCanvas(w, h); marksOn.set(c, []); return c; };

/** Drawings Mobius put on frames, being tried: they stand in the timeline, dashed, until kept, and are not in the file. */
interface Tried { /** What was marked, and the frame. */ from: string; frame: number; ids: string[]; before: PaintLayer[]; after: PaintLayer[] }
/** Mouths put where a voice says them. */
export interface Mouthing extends Tried { kind: 'mouths' }
/** In-between drawings. */
export interface Between extends Tried {
  kind: 'between';
  row: string; motion: Motion; count: number; ease: Ease; mid: XY | null;
  /** The drawing they go to; `from` is where they start. `ids` are their own layers in order. */
  to: string;
}
const TRIED = { between: 'In-between drawings', mouths: 'Place the mouths' } as const;

/** A sound's bytes (base64), how it was heard, and it ready to play; no buffer when this window can't play its kind. */
export interface KeptSound { data: string; heard: Heard; buffer: AudioBuffer | null }
const NO_SOUNDS: PaintSound[] = [];
/** A sound file's samples, for playing at once from any frame. */
export async function samplesOf(data: string): Promise<AudioBuffer | null> {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new OfflineAudioContext(2, 1, 48_000).decodeAudioData(bytes.buffer).catch(() => null);
}

/** A picture's layers as Paint draws them, and its animation's settings. `kept` holds the pixels as the file has them. */
export async function readLayers(got: PaintContent, kept = new WeakMap<HTMLCanvasElement, string>()): Promise<{ layers: PaintLayer[]; animation: Animation | null }> {
  const groups = new Map<string, PaintGroup>();
  const layers: PaintLayer[] = [];
  for (const l of got.layers) layers.push(await layerFrom(l, got.width, got.height, kept, groups, l.same === undefined ? undefined : layers[l.same]?.canvas));
  // A flipbook from before the timeline, each layer a frame, comes in as a row of drawings (kept so once it is changed).
  const anim = readAnimation(got.animation);
  return { layers: anim?.flipbook ? fromFlipbook(layers, anim.flipbook.background) : layers, animation: anim?.settings ?? null };
}

export interface OpenPicture { /** What plays under its animation. */ sounds?: PaintSound[]; name: string; width: number; height: number; /** When the file was read or last written: a file changed since is not written over. */ base: number | null; /** The photo it was opened from (Edit in Paint), and the picture last saved back beside it. */ source?: string; savedTo?: string; /** Set when the picture is an animation: how it plays (paint-animation.ts). */ animation?: Animation }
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
const isBlank = (i: ImageData) => { for (let k = 3; k < i.data.length; k += 4) if (i.data[k]) return false; return true; };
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
/** The picture kinds Paint exports flattened. */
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
  /** Where the open picture went while a save of it was on its way. */
  const went = useRef(new Went());
  const layerList = useRef(layers);
  layerList.current = layers;
  const marked = useRef(current);
  marked.current = current;
  // The animation's playhead: the frame showing, kept outside React's state (paint-playhead.ts).
  const [playhead] = useState(() => createPlayhead());
  useEffect(() => playhead.stop, [playhead]);
  // The sounds under the animation, by id: read when the picture opens, and kept while it is open so a sound taken away
  // can come back. `inFile` are the ones the file has already, so their bytes are not sent again with every save.
  const soundsKept = useRef(new Map<string, Promise<KeptSound | null>>());
  const inFile = useRef(new Set<string>());
  const [heardSounds, setHeardSounds] = useState<ReadonlyMap<string, KeptSound>>(new Map());
  const heardNow = useRef(heardSounds);
  heardNow.current = heardSounds;
  const keepSound = useCallback((id: string, got: Promise<KeptSound | null>) => {
    const all = soundsKept.current;
    all.set(id, got);
    void got.then((k) => { if (k && soundsKept.current === all) setHeardSounds((was) => new Map(was).set(id, k)); });
  }, []);
  const player = useRef<ReturnType<typeof createSoundPlayer> | null>(null);
  useEffect(() => {
    const made = createSoundPlayer(playhead, () => {
      const pic = live.current.open;
      if (!pic?.animation) return null;
      return { fps: pic.animation.fps, length: lengthOf(layerList.current, pic.animation.length), sounds: (pic.sounds ?? NO_SOUNDS).flatMap((sound) => { const buffer = heardNow.current.get(sound.id)?.buffer; return buffer ? [{ sound, buffer }] : []; }) };
    });
    player.current = made;
    return () => { made.end(); player.current = null; };
  }, [playhead]);
  useEffect(() => { player.current?.again(); }, [open?.sounds, open?.animation?.fps, open?.animation?.length, heardSounds]);

  /** The layers that make up what shows now: in an animation, the ones on the frame showing. */
  const nowOf = useCallback((ls: readonly PaintLayer[]): readonly PaintLayer[] => (live.current.open?.animation ? layersAt(ls, playhead.frame) : ls.filter((l) => !isMaster(l))), [playhead]);
  // How many times each canvas has been painted on, so what is drawn from one (a thumbnail, onion skin) is only drawn
  // again when its own pixels change.
  const strokes = useRef(new WeakMap<HTMLCanvasElement, number>());
  const stampOf = useCallback((c: HTMLCanvasElement) => strokes.current.get(c) ?? 0, []);

  const refresh = useCallback(async () => {
    const got = await api?.list().catch(() => []);
    if (got && !isNotesFailure(got)) setList(got);
  }, [api]);
  useEffect(() => { if (active) void refresh(); }, [active, refresh]);

  // Counts every change as it is made (not at the next render), so a save that was under way when one came knows the
  // picture it wrote is not the latest.
  const edits = useRef(0);
  const touched = useCallback((changed: readonly PaintLayer[]) => {
    for (const l of changed) for (const c of [l.canvas, l.mask]) if (c) { kept.current.delete(c); strokes.current.set(c, (strokes.current.get(c) ?? 0) + 1); }
    edits.current++;
    setVersion((v) => v + 1);
    setSaved(false);
  }, []);
  const setLayers = useCallback((next: PaintLayer[]) => { edits.current++; layerList.current = next; setLayersState(next); setVersion((v) => v + 1); setSaved(false); }, []);

  /** Marks a layer, moving the playhead to it when it is a drawing that isn't on the frame showing. */
  const mark = useCallback((id: string | null, frame?: number) => {
    const cel = live.current.open?.animation ? layerList.current.find((l) => l.id === id)?.cel : undefined;
    marked.current = id;
    setCurrent(id);
    playhead.set(frame ?? (cel && !covers(cel, playhead.frame) ? cel.at : playhead.frame));
  }, [playhead]);

  const between = useRef<Between | Mouthing | null>(null);
  const [betweenNow, setBetweenNow] = useState<Between | Mouthing | null>(null);
  const endBetween = useCallback(() => { between.current = null; setBetweenNow(null); }, []);
  /** Puts the drawings being tried in the timeline, in place of any tried before. */
  const tryThese = useCallback((next: Between | Mouthing) => {
    between.current = next; setBetweenNow(next);
    layerList.current = next.after; setLayersState(next.after); setVersion((v) => v + 1);
  }, []);
  /** Records a step that can be undone; `redo` has just been done. */
  const record = useCallback((label: string, undo: () => void, redo: () => void) => {
    const steps = [...past.current];
    const B = between.current;
    if (B) {
      // Changing anything keeps the drawings being tried, as a step of its own under this one.
      endBetween();
      steps.push({ label: TRIED[B.kind], undo: () => { setLayers(B.before); mark(B.from, B.frame); }, redo: () => setLayers(B.after) });
    }
    past.current = [...steps.slice(-(MAX_STEPS - 1)), { label, undo, redo }];
    future.current = [];
    setSteps((n) => n + 1);
  }, [endBetween, setLayers, mark]);
  const undo = useCallback(() => { if (between.current) { dropBetween.current(); return; } const s = past.current.pop(); if (!s) return; s.undo(); future.current.push(s); setSteps((n) => n + 1); }, []);
  const dropBetween = useRef<() => void>(() => {});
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
    const { open: pic } = live.current, ls = between.current?.before ?? live.current.layers;
    if (!api || !pic) return false;
    const writing = edits.current;
    const sounds: PaintSoundData[] = [];
    for (const s of pic.sounds ?? NO_SOUNDS) {
      if (inFile.current.has(s.id)) { sounds.push(s); continue; }
      const k = await soundsKept.current.get(s.id);
      // One that can't be read any more is let go of rather than keeping the picture from being saved.
      if (k) sounds.push({ ...s, data: k.data });
    }
    const merged = composite(nowOf(ls), pic.width, pic.height);
    const scale = Math.min(1, THUMB / Math.max(pic.width, pic.height));
    const thumb = blankCanvas(Math.max(1, Math.round(pic.width * scale)), Math.max(1, Math.round(pic.height * scale)));
    const tg = thumb.getContext('2d')!;
    tg.imageSmoothingQuality = 'high';
    tg.drawImage(merged, 0, 0, thumb.width, thumb.height);
    // A mouth on many frames is one picture in the file, however often it shows.
    const first = new Map<HTMLCanvasElement, number>();
    const doc: PaintDoc = {
      ...(sounds.length ? { sounds } : {}), width: pic.width, height: pic.height, merged: pngOf(merged), thumbnail: pngOf(thumb), ...(pic.source ? { source: pic.source } : {}), ...(pic.savedTo ? { savedTo: pic.savedTo } : {}), ...(pic.animation ? { animation: JSON.stringify(pic.animation) } : {}),
      layers: ls.map((l, i) => {
        const same = first.get(l.canvas);
        if (same === undefined) first.set(l.canvas, i);
        const marks = same === undefined && (l.cel || l.pose) ? marksOn.get(l.canvas) : undefined;
        const png = (c: HTMLCanvasElement) => { let d = kept.current.get(c); if (!d) { d = pngOf(c); kept.current.set(c, d); } return d; };
        return { name: l.name, x: 0, y: 0, opacity: l.opacity, visible: l.visible && !isMaster(l), locked: l.locked, blend: blendToFile(l.blend), ...(same === undefined ? { data: png(l.canvas) } : { data: '', same }), ...(l.pose ? { pose: l.pose } : {}), ...(l.mask ? { mask: png(l.mask), maskOff: !!l.maskOff } : {}), ...(l.text ? { text: JSON.stringify(l.text) } : {}), ...(l.adjust ? { adjust: JSON.stringify(l.adjust) } : {}), ...(l.clip ? { clip: true } : {}), ...(l.proposed ? { proposed: l.proposed } : {}), ...(l.style ? { style: JSON.stringify(l.style) } : {}), ...(l.group ? { group: { id: l.group.id, name: l.group.name, visible: l.group.visible, opacity: l.group.opacity, ...(l.group.closed ? { closed: true } : {}) } } : {}), ...(l.reference ? { reference: true } : {}), ...(marks?.length ? { marks: writeMarks(marks) } : {}), ...(l.cel ? { cel: l.cel } : {}) };
      }),
    };
    const done = await api.save(pic.name, doc, pic.base).catch((e: Error): NotesFailure => ({ ok: false, message: e.message }));
    // Renamed while it was written: it is the same picture under its name now.
    const name = went.current.now(pic.name);
    if (isNotesFailure(done)) {
      // Changed in another app meanwhile: this one is kept beside it rather than over it.
      if ((done as { conflict?: boolean }).conflict) {
        // Mobius added layers to the file meanwhile (canvas.add_layers writes them on top of what was last saved):
        // they come in, dashed, and the picture is saved over it, rather than kept beside it as a copy.
        if (await takeMobiusLayers(name)) return writeOnce();
        const other = await api.freshName(`${name} (this copy)`);
        if (!isNotesFailure(other)) {
          inFile.current = new Set();
          setOpen({ ...pic, name: other.name, base: null });
          live.current.open = { ...pic, name: other.name, base: null };
          setMessage(`${name} was changed elsewhere, so this is kept as ${other.name}.`);
          return writeOnce();
        }
      }
      // The file has lost a sound it had (put back from an older copy, say): all of them are sent.
      if (inFile.current.size && done.message === 'a sound is not in the file yet') { inFile.current = new Set(); return writeOnce(); }
      setMessage(done.message);
      return false;
    }
    if (live.current.open?.name === name) inFile.current = new Set(sounds.map((s) => s.id));
    written.current = ls.filter((l) => !l.proposed).map((l) => l.name);
    tellPaint({ name });
    if (live.current.open?.name === name) {
      setOpen((o) => (o && o.name === name ? { ...o, base: done.modified } : o));
      // The next save checks against what this one wrote, even before the next render.
      live.current.open = { ...live.current.open, base: done.modified };
    }
    // A change made while this was being written (Keep or Discard a moment after Mobius's layers came in) is not in
    // the file yet: the picture stays unsaved, and the next save, already waiting, writes it.
    if (edits.current !== writing) return true;
    setSaved(true);
    void refresh();
    return true;
  }, [api, refresh, takeMobiusLayers, nowOf]);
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
    past.current = []; future.current = []; endBetween();
    soundsKept.current = new Map(); setHeardSounds(new Map());
    inFile.current = new Set((pic.sounds ?? NO_SOUNDS).map((s) => s.id));
    for (const s of pic.sounds ?? NO_SOUNDS) keepSound(s.id, (async () => { const got = await api?.sound?.(pic.name, s.id); return !got || isNotesFailure(got) ? null : { data: got.data, heard: got, buffer: await samplesOf(got.data) }; })().catch(() => null));
    playhead.stop(); playhead.set(1);
    written.current = ls.filter((l) => !l.proposed).map((l) => l.name);
    seen.current = new Set(ls.flatMap((l) => (l.proposed ? [l.proposed] : [])));
    setOpen(pic); setLayersState(ls); setCurrent(at); setVersion((v) => v + 1); setSaved(true); setMessage(''); setSelection(null); setEditMask(false);
    went.current.opened(pic.name);
    try { window.localStorage.setItem(LAST_KEY, pic.name); } catch { /* Not kept. */ }
  }, [playhead, api, keepSound, endBetween]);

  const tried = useRef(false);
  const openPicture = useCallback(async (name: string) => {
    if (!api) return false;
    // Paint opened by this picture opens on it, not on the one open last time.
    tried.current = true;
    if (!live.current.saved) await save();
    const got = await api.read(name).catch((e: Error): NotesFailure => ({ ok: false, message: e.message }));
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    const { layers: ls, animation: anim } = await readLayers(got, kept.current);
    if (ls.length === 0) ls.push({ id: newId(), name: 'Layer 1', canvas: freshCanvas(got.width, got.height), opacity: 1, visible: true, locked: false, blend: 'source-over' });
    // An animation opens on its first frame, with the top drawing there marked.
    const first = anim ? ls.find((l) => covers(l.cel, 1)) : undefined;
    start({ name: got.name, width: got.width, height: got.height, base: got.modified, ...(got.source ? { source: got.source } : {}), ...(got.savedTo ? { savedTo: got.savedTo } : {}), ...(anim ? { animation: anim } : {}), ...(got.sounds?.length ? { sounds: got.sounds.map(({ data: _data, bytes: _bytes, ...s }) => s) } : {}) }, ls, (first ?? ls[0]!).id);
    written.current = got.layers.filter((l) => !l.proposed).map((l) => l.name);
    return true;
  }, [api, save, start]);

  /** No picture open, also when this is before Paint was first opened, which then opens none by itself. */
  const clear = useCallback(async () => {
    tried.current = true;
    if (!live.current.saved && !(await save())) return true;
    playhead.stop(); endBetween();
    past.current = []; future.current = [];
    setOpen(null); setLayersState([]); setCurrent(null); setSelection(null); setEditMask(false); setSaved(true);
    return false;
  }, [save, playhead, endBetween]);

  // The picture open last time comes back when Paint opens.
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
      { id: newId(), name: 'Layer 1', canvas: freshCanvas(width, height), opacity: 1, visible: true, locked: false, blend: 'source-over' },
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
    const data = pngOf(composite(nowOf(live.current.layers), pic.width, pic.height));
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
    if (open?.name === name) setOpen((o) => (o?.name === name ? { ...o, name: done.name } : o));
    tellPaint({ name, to: done.name });
    try { if (open?.name === name) window.localStorage.setItem(LAST_KEY, done.name); } catch { /* Not kept. */ }
    await refresh();
  }, [api, open, saved, save, refresh]);

  // Renamed by Mobius, in Files or in another window: the open picture follows, with what is painted and not saved yet.
  useEffect(() => onMoved((moves) => {
    if (!moves.some((m) => m.from.startsWith('canvas/'))) return;
    const after = (name: string) => nameAfter('canvas', name, moves, '.ora') ?? name;
    try { const last = window.localStorage.getItem(LAST_KEY); if (last && after(last) !== last) window.localStorage.setItem(LAST_KEY, after(last)); } catch { /* Not kept. */ }
    const pic = live.current.open;
    const now = pic && after(pic.name);
    if (pic && now && now !== pic.name) {
      went.current.went(pic.name, now);
      live.current = { ...live.current, open: { ...pic, name: now } };
      setOpen((o) => (o && o.name === pic.name ? { ...o, name: now } : o));
      tellPaint({ name: pic.name, to: now });
    }
    void refresh();
  }), [refresh]);

  const remove = useCallback(async (name: string) => {
    if (!api) return;
    const done = await api.delete(name);
    if (isNotesFailure(done)) { setMessage(done.message); return; }
    if (open?.name === name) { setOpen(null); setLayersState([]); setCurrent(null); past.current = []; future.current = []; setSaved(true); }
    setMessage(`${name} moved to the deleted pictures.`);
    await refresh();
  }, [api, open, refresh]);

  /**
   * The picture flattened as PNG, JPEG or WebP, at `scale` of its size: kept in Photo's Paint album, or as a file in
   * the workspace's Exports (`to: 'file'`).
   */
  const exportPicture = useCallback(async (format: PaintExportFormat, opts: { scale?: number; to?: 'photo' | 'file' } = {}) => {
    if (!api || !open) return null;
    const scale = Math.min(4, Math.max(0.05, opts.scale ?? 1));
    const w = Math.max(1, Math.round(open.width * scale)), h = Math.max(1, Math.round(open.height * scale));
    const merged = composite(nowOf(layers), open.width, open.height);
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
  }, [api, open, layers, nowOf]);

  /** The picture flattened, for another app ("Use in…"); an animation goes as a film too, where one is taken. */
  const parcel = useCallback((): Parcel | null => {
    if (!open) return null;
    const anim = open.animation, { name } = open;
    return {
      from: { title: name, path: `canvas/${name}.ora` }, picture: () => pictureFile(composite(nowOf(live.current.layers), open.width, open.height), name),
      // A film made so has no sound: one with sounds goes to Video by "Send to Video", which puts them under it.
      ...(anim && !open.sounds?.some((s) => !s.muted) ? { film: async (how) => {
        if (!await save()) throw new Error('The picture could not be saved, so it was not used.');
        return (await import('./paint-give')).paintFilm(name, anim.fps, lengthOf(live.current.layers, anim.length) / anim.fps, how);
      } } : {}),
    };
  }, [open, nowOf, save]);

  /** The picture as a Photoshop file with its layers, groups, masks and styles, in the workspace's Exports. */
  const exportPsd = useCallback(async () => {
    if (!api || !open) return null;
    if (!api.exportPsd) { setMessage('Saving a PSD needs the Mobius app.'); return null; }
    const pixels = (c: HTMLCanvasElement): Pixels => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height); return { data: d.data, width: d.width, height: d.height }; };
    // Adjustment layers have no pixels of their own: their look is in the flattened picture Photoshop shows first.
    // An animation goes out with every drawing as a layer, once each, the ones on the frame showing turned on.
    const now = nowOf(layers), drawn = new Set(now.map((l) => l.canvas));
    const kept = layers.filter((l) => !l.adjust && (now.includes(l) || (!drawn.has(l.canvas) && !!drawn.add(l.canvas))));
    try {
      const psd = psdOf(open.width, open.height, pixels(composite(now, open.width, open.height)), kept.map((l) => ({
        name: l.name, pixels: pixels(l.canvas), opacity: l.opacity, visible: l.visible && now.includes(l), blend: l.blend, clip: !!l.clip,
        mask: l.mask ? pixels(l.mask) : null, maskOff: !!l.maskOff, style: l.style ?? null, group: l.group ?? null,
      })));
      const bytes = await writePsdFile(psd);
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const done = await api.exportPsd(open.name, btoa(text)).catch((e: Error): NotesFailure => ({ ok: false, message: e.message }));
      if (isNotesFailure(done)) { setMessage(done.message); return null; }
      const left = layers.filter((l) => l.adjust).length;
      setMessage(`Saved to ${done.path}${left ? `; ${left === 1 ? 'its adjustment layer is' : `its ${left} adjustment layers are`} in the picture, not a layer` : ''}`);
      return done.path;
    } catch (e) {
      setMessage(`That picture could not be saved as a PSD (${(e as Error).message}).`);
      return null;
    }
  }, [api, open, layers, nowOf]);

  /** Puts in the animation's settings, or turns it off with null. Kept with the picture. */
  const putAnimation = useCallback((anim: Animation | null) => {
    const { open: o } = live.current;
    if (!o) return;
    const { animation: _was, ...rest } = o;
    const next = anim ? { ...rest, animation: anim } : rest;
    edits.current++;
    live.current.open = next;
    setOpen(next);
    setSaved(false);
  }, []);
  const setAnimation = useCallback((change: Partial<Animation>) => {
    const was = live.current.open?.animation;
    if (!was) return;
    const next = { ...was, ...change };
    if (next.length === undefined) delete next.length;
    putAnimation(next);
  }, [putAnimation]);

  // Sounds: each change is one step to undo.
  const putSounds = useCallback((next: PaintSound[]) => {
    const { open: o } = live.current;
    if (!o) return;
    const { sounds: _was, ...rest } = o;
    const now = next.length ? { ...rest, sounds: next } : rest;
    edits.current++;
    live.current.open = now;
    setOpen(now);
    setSaved(false);
  }, []);
  const changeSounds = useCallback((label: string, next: PaintSound[]) => {
    const before = live.current.open?.sounds ?? NO_SOUNDS;
    putSounds(next);
    // What is said in one stays known, whichever step is undone.
    const put = (to: PaintSound[]) => putSounds(withSaid(to, live.current.open?.sounds ?? NO_SOUNDS));
    record(label, () => put(before), () => put(next));
  }, [putSounds, record]);
  const [hearing, setHearing] = useState(false);
  /** Puts a sound file under the animation, from its first frame. */
  const addSound = useCallback(async (file: File) => {
    const pic = live.current.open;
    if (!api?.hear) { setMessage('Sounds need the Mobius app.'); return; }
    if (!pic?.animation) return;
    if ((pic.sounds?.length ?? 0) >= MAX_SOUNDS) { setMessage(`An animation has at most ${MAX_SOUNDS} sounds.`); return; }
    if (file.size > MAX_SOUND_BYTES) { setMessage(`${file.name} is too big: a sound can be up to 50 MB.`); return; }
    setHearing(true);
    try {
      const data = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, '')); r.onerror = () => no(r.error ?? new Error('That sound could not be read.')); r.readAsDataURL(file); });
      const heard = await api.hear(file.name, data);
      if (isNotesFailure(heard)) throw new Error(`${file.name} could not be read as a sound.`);
      const kept: KeptSound = { data, heard, buffer: await samplesOf(data) };
      const now = live.current.open;
      if (!now?.animation || now.name !== pic.name) return;
      const had = now.sounds ?? NO_SOUNDS;
      // A name never used while the picture is open, so an undone sound's bytes are never taken for another's.
      const id = freshSoundId([...had, ...[...soundsKept.current.keys(), ...inFile.current].map((x) => ({ id: x }) as PaintSound)]);
      keepSound(id, Promise.resolve(kept));
      changeSounds('Add sound', [...had, { id, name: soundName(file.name), file: file.name, at: 1, from: 0, volume: 1 }]);
      setMessage(kept.buffer ? '' : `${file.name} is under the timeline, but this window can't play its kind of file. A WAV or MP3 will play.`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'That sound could not be read.');
    } finally { setHearing(false); }
  }, [api, keepSound, changeSounds]);
  const pickSound = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = SOUND_FILES;
    input.onchange = () => { const f = input.files?.[0]; if (f) void addSound(f); };
    input.click();
  }, [addSound]);

  /** The animation as one animated PNG (it plays wherever pictures show), kept in Photo's Paint album. */
  const exportAnimation = useCallback(async () => {
    const pic = live.current.open, ls = live.current.layers;
    if (!api || !pic?.animation) return null;
    // Frames that look the same are one picture, held.
    const length = lengthOf(ls, pic.animation.length);
    const runs = runsOf(ls, length);
    const pictures = runs.map((r) => Uint8Array.from(atob(pngOf(composite(layersAt(ls, r.at), pic.width, pic.height))), (ch) => ch.charCodeAt(0)));
    const bytes = animatedPng(pictures, pic.animation.fps, runs.map((r) => r.hold), pic.animation.loop);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const done = await api.export(`${pic.name}.png`, btoa(bin)).catch((e: Error): NotesFailure => ({ ok: false, message: e.message }));
    if (isNotesFailure(done)) { setMessage(done.message); return null; }
    setMessage(`Exported ${length === 1 ? 'one frame' : `${length} frames`} to Photo as ${done.path}`);
    return done.path;
  }, [api]);

  // Layers: each change is one step to undo.
  /**
   * Puts in a new list of layers as one step that can be undone. `at` is the layer marked from now on. In an animation
   * the step remembers its frame, so undoing it goes to where it was made; `anim` turns the animation on or off with it.
   */
  const changeLayers = useCallback((label: string, next: PaintLayer[], at?: string | null, how: { frame?: number; anim?: Animation | null } = {}) => {
    const before = layerList.current;
    const was = marked.current, wasFrame = playhead.frame, wasAnim = live.current.open?.animation ?? null;
    const now = at === undefined ? was : at;
    if (how.anim !== undefined) putAnimation(how.anim);
    setLayers(next);
    mark(now, how.frame ?? (at === undefined ? wasFrame : undefined));
    const nowFrame = playhead.frame;
    record(label,
      () => { if (how.anim !== undefined) putAnimation(wasAnim); setLayers(before); mark(was, wasFrame); },
      () => { if (how.anim !== undefined) putAnimation(how.anim); setLayers(next); mark(now, nowFrame); });
  }, [record, setLayers, mark, putAnimation, playhead]);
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
  /**
   * Where a layer made above the marked one goes, and the group it is then in: the marked layer's own. A drawing's row
   * is only for drawings, so above one of them it goes over the whole row, and shows on every frame.
   */
  const spotAbove = useCallback((ls: readonly PaintLayer[]): { at: number; group?: PaintGroup } => {
    const at = Math.max(0, ls.findIndex((l) => l.id === current));
    const l = ls[at];
    if (!l?.group) return { at };
    return l.cel || l.pose ? { at: ls.findIndex((x) => x.group?.id === l.group!.id) } : { at, group: l.group };
  }, [current]);
  const addLayer = useCallback(() => {
    if (!open || !roomIn(layers)) return;
    const { at, group } = spotAbove(layers);
    const made: PaintLayer = { id: newId(), name: freshLayerName(layers.map((l) => l.name)), canvas: freshCanvas(open.width, open.height), opacity: 1, visible: true, locked: false, blend: 'source-over', ...(group ? { group } : {}) };
    changeLayers('Add layer', [...layers.slice(0, at), made, ...layers.slice(at)], made.id);
  }, [open, layers, spotAbove, changeLayers]);
  const duplicateLayer = useCallback((id: string) => {
    const at = layers.findIndex((l) => l.id === id);
    const l = layers[at];
    if (!open || !l || !roomIn(layers)) return;
    const canvas = blankCanvas(open.width, open.height);
    canvas.getContext('2d')!.drawImage(l.canvas, 0, 0);
    const marks = marksOn.get(l.canvas);
    if (marks) marksOn.set(canvas, marks);
    // The copy is in the same group; there stays one reference layer.
    const { reference: _ref, pose, ...like } = l;
    if (pose && !l.cel) delete like.group;
    const copy: PaintLayer = { ...like, id: newId(), name: freshLayerName(layers.map((x) => x.name), `${l.name} copy`), canvas };
    if (l.cel) {
      // A drawing's copy comes straight after it, and what followed moves along.
      const made = roomFor(layers, rowOf(l), l.cel.at, l.cel.hold);
      changeLayers('Duplicate drawing', [...made.layers.slice(0, at), { ...copy, cel: made.cel }, ...made.layers.slice(at)], copy.id);
      return;
    }
    const to = pose ? layers.findIndex((x) => rowOf(x) === rowOf(l)) : at;
    changeLayers('Duplicate layer', [...layers.slice(0, to), copy, ...layers.slice(to)], copy.id);
  }, [open, layers, changeLayers]);
  /**
   * A new layer holding `canvas`'s pixels, above the marked one (Layer via copy, a cut), or in place of `replace`. A
   * `named` layer keeps `base` as it is unless another layer has that name, and one `onTop` stands over all the others.
   */
  const addLayerFrom = useCallback((canvas: HTMLCanvasElement, base: string, label: string, replace?: string, named = false, onTop = false): string | null => {
    const was = replace ? layers.findIndex((l) => l.id === replace) : -1;
    if (!open || (was < 0 && !roomIn(layers))) return null;
    const made: PaintLayer = { id: newId(), name: freshLayerName(layers.filter((l) => l.id !== replace).map((l) => l.name), base, named), canvas, opacity: 1, visible: true, locked: false, blend: 'source-over' };
    if (was >= 0) {
      const { cel, group } = layers[was]!;
      changeLayers(label, layers.map((l, i) => (i === was ? { ...made, ...(cel ? { cel } : {}), ...(cel && group ? { group } : {}) } : l)), made.id);
      return made.id;
    }
    const spot = spotAbove(layers);
    const at = onTop ? 0 : spot.at;
    // Made from a drawing, it shows when that drawing does, in a row of its own.
    const cel = layers.find((l) => l.id === current)?.cel;
    if (cel) Object.assign(made, { cel });
    const group = cel ? newRow(layers, freshRowName(layers, made.name)) : onTop ? undefined : spot.group;
    changeLayers(label, [...layers.slice(0, at), group ? { ...made, group } : made, ...layers.slice(at)], made.id);
    return made.id;
  }, [open, layers, current, spotAbove, changeLayers]);
  const deleteLayer = useCallback((id: string) => {
    if (layers.length <= 1) return;
    const at = layers.findIndex((l) => l.id === id);
    const next = layers.filter((l) => l.id !== id);
    const l = layers[at];
    if (l?.cel) {
      // A drawing leaves its frames empty. The one before it in the row is marked, the playhead staying where it is.
      const row = drawingsOf(layers, rowOf(l)), i = row.findIndex((d) => d.id === id);
      const beside = row[i - 1] ?? row[i + 1] ?? next[Math.min(at, next.length - 1)]!;
      changeLayers('Delete drawing', next, current === id ? beside.id : current, { frame: playhead.frame });
      return;
    }
    changeLayers('Delete layer', next, current === id ? next[Math.min(at, next.length - 1)]!.id : current);
  }, [layers, current, changeLayers, playhead]);
  const lastProp = useRef<{ key: string; at: number } | null>(null);
  /** Moves a layer a step up (toward the top, −1) or down (1) the stack: into or out of a group at its edge. */
  const moveLayer = useCallback((id: string, by: -1 | 1) => {
    const next = moveInStack(layers, id, by);
    if (next.every((l, i) => l === layers[i])) return;
    changeLayers('Move layer', next);
  }, [layers, changeLayers]);
  /** A layer, or a whole group, dragged in the list to above or below a row. */
  const placeInStack = useCallback((what: { layer: string } | { group: string }, target: { layer: string } | { group: string }, place: 'above' | 'below') => {
    const next = 'layer' in what ? placeLayer(layers, what.layer, target, place) : placeGroup(layers, what.group, target, place);
    if (next.every((l, i) => l.id === layers[i]!.id && l.group?.id === layers[i]!.group?.id)) return;
    changeLayers('layer' in what ? 'Move layer' : 'Move group', next);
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
  const recordPixels = useCallback((layer: PaintLayer, x: number, y: number, before: ImageData, after: ImageData, label = 'Paint', target: HTMLCanvasElement = layer.canvas, remark?: (was: readonly Mark[]) => readonly Mark[] | null) => {
    const g = target.getContext('2d')!;
    // What it is made of now; nothing says so once it has been changed in a way that isn't drawing.
    const was = marksOn.get(target);
    const all = was && remark ? remark(was) : null;
    const now = all && all.length <= MAX_MARKS ? all : after.width === target.width && after.height === target.height && isBlank(after) ? [] : null;
    const made = (m: readonly Mark[] | null | undefined) => { if (m) marksOn.set(target, m); else marksOn.delete(target); };
    made(now);
    touched([layer]);
    // Undone or redone, a drawing's stroke is seen: the playhead goes to it if it isn't there.
    const show = () => { const l = layerList.current.find((x) => x.id === layer.id); if (l?.cel && !covers(l.cel, playhead.frame)) mark(l.id); };
    record(label, () => { g.putImageData(before, x, y); made(was); touched([layer]); show(); }, () => { g.putImageData(after, x, y); made(now); touched([layer]); show(); });
  }, [record, touched, mark, playhead]);

  // Animation (paint-timeline.ts): drawings on frames, a row of them a layer group.
  /** Goes to `frame`; the marked row's drawing there, if it has one, is the one painted on. */
  const goTo = useCallback((frame: number) => {
    const to = Math.min(MAX_FRAMES, Math.max(1, Math.round(frame)));
    const l = layerList.current.find((x) => x.id === marked.current);
    const there = l?.cel || l?.pose ? drawingAt(layerList.current, rowOf(l), to) : null;
    if (there && there.id !== l!.id) { marked.current = there.id; setCurrent(there.id); }
    if (to === playhead.frame) return;
    playhead.set(to);
    player.current?.touch();
  }, [playhead]);
  const play = useCallback((on: boolean) => {
    if (!on) { playhead.stop(); return; }
    playhead.play(() => {
      const anim = live.current.open?.animation;
      return anim ? { fps: anim.fps, loop: anim.loop, length: lengthOf(layerList.current, anim.length) } : null;
    }, () => goTo(playhead.frame));
  }, [playhead, goTo]);
  /** A new drawing on the frame showing, or after the drawing there: in the marked row, or in a new one. */
  const addDrawing = useCallback((inNewRow = false): PaintLayer | null => {
    const pic = live.current.open, ls = layerList.current;
    if (!pic?.animation) return null;
    if (!roomIn(ls)) { setMessage(`A picture has at most ${MAX_LAYERS} layers, drawings included.`); return null; }
    playhead.stop();
    const l = ls.find((x) => x.id === marked.current);
    // With a still layer marked, the drawing goes in the top row there is.
    const beside = inNewRow ? undefined : l?.cel || l?.pose ? l : ls.find((x) => x.cel);
    const made: PaintLayer = { id: newId(), name: freshLayerName(ls.map((x) => x.name), 'Drawing'), canvas: freshCanvas(pic.width, pic.height), opacity: 1, visible: true, locked: false, blend: 'source-over' };
    if (!beside) {
      const { at } = spotAbove(ls);
      const first: PaintLayer = { ...made, group: newRow(ls), cel: { at: playhead.frame, hold: pic.animation.hold } };
      // Over a still layer in a group, the row goes over the whole group.
      const top = ls[at]?.group ? ls.findIndex((x) => x.group?.id === ls[at]!.group!.id) : at;
      changeLayers('New row of drawings', [...ls.slice(0, top), first, ...ls.slice(top)], first.id);
      return first;
    }
    const row = rowOf(beside);
    const { cel, layers: moved } = roomFor(ls, row, playhead.frame, pic.animation.hold);
    const before = drawingsOf(moved, row).filter((d) => d.cel.at < cel.at).pop();
    // Later drawings stand above earlier ones, and are joined to the picture as the row's others are.
    const like = before ?? beside;
    const at = before ? moved.findIndex((x) => x.id === before.id) : moved.reduce((n, x, i) => (rowOf(x) === row ? i + 1 : n), 0);
    // A drawing on its own, outside any group, gets a row to share with the new one.
    const group = beside.group ?? newRow(ls, freshRowName(ls, beside.name));
    const next: PaintLayer = { ...made, group, cel, blend: like.blend, opacity: like.opacity, ...(like.clip ? { clip: true } : {}) };
    changeLayers('New drawing', [...moved.slice(0, at), next, ...moved.slice(at)].map((x) => (x.id === beside.id && !x.group ? { ...x, group } : x)), next.id);
    return next;
  }, [playhead, spotAbove, changeLayers]);
  /** The layer to paint on: the marked one, or on a frame its row has no drawing for, a new drawing there. */
  const layerToPaint = useCallback((): PaintLayer | null => {
    const l = layerList.current.find((x) => x.id === marked.current) ?? null;
    return live.current.open?.animation && l?.cel && !covers(l.cel, playhead.frame) ? addDrawing() : l;
  }, [playhead, addDrawing]);
  // Goes up each time the animation is turned on, so the timeline shows even if it was hidden before.
  /** Draws the in-betweens being tried again, the one showing first; stops when they are asked for anew. */
  const drawing = useRef(0);
  const drawBetween = useCallback(async (B: Between) => {
    const turn = ++drawing.current;
    const order = B.ids.map((id, i) => ({ i, l: B.after.find((x) => x.id === id)! })).sort((a, b) => Number(covers(b.l.cel, playhead.frame)) - Number(covers(a.l.cel, playhead.frame)));
    for (const { i, l } of order) {
      if (turn !== drawing.current) return;
      const marks = marksAt(B.motion, B.mid, along(i + 1, B.count, B.ease));
      paintMarks(l.canvas, marks);
      marksOn.set(l.canvas, marks);
      kept.current.delete(l.canvas);
      strokes.current.set(l.canvas, (strokes.current.get(l.canvas) ?? 0) + 1);
      setVersion((v) => v + 1);
      await new Promise((r) => { window.setTimeout(r, 0); });
    }
  }, [playhead]);
  /** Puts `count` drawings between the two, in the timeline, in place of the ones tried before. */
  const tryBetween = useCallback((B: Omit<Between, 'ids' | 'after'>) => {
    const pic = live.current.open!, hold = pic.animation?.hold ?? 2;
    const a = B.before.find((l) => l.id === B.from)!, b = B.before.find((l) => l.id === B.to)!;
    const { first, cels, push } = betweenCels(a.cel!, b.cel!, B.count, hold);
    const names = B.before.map((l) => l.name);
    const made = cels.map((cel): PaintLayer => {
      const name = freshLayerName(names, 'In-between');
      names.push(name);
      const { pose: _pose, mask: _m, style: _s, reference: _r, proposed: _p, ...like } = a;
      return { ...like, id: newId(), name, canvas: blankCanvas(pic.width, pic.height), cel, locked: false };
    });
    const at = B.before.indexOf(a);
    const rest = B.before.map((l) => (l === a ? { ...l, cel: { ...l.cel!, hold: first } } : push && l.cel && rowOf(l) === B.row && l.cel.at >= b.cel!.at ? { ...l, cel: { ...l.cel, at: l.cel.at + push } } : l));
    const next: Between = { ...B, ids: made.map((l) => l.id), after: [...rest.slice(0, at), ...made.reverse(), ...rest.slice(at)] };
    tryThese(next);
    mark(next.ids[Math.floor((B.count - 1) / 2)]!);
    void drawBetween(next);
  }, [mark, drawBetween, tryThese]);
  /** Mobius draws the ones between the marked drawing and the next in its row, to keep or discard. */
  const startBetween = useCallback((id?: string) => {
    const pic = live.current.open;
    if (!pic?.animation) return;
    if (between.current) dropBetween.current();
    const ls = layerList.current, l = ls.find((x) => x.id === (id ?? marked.current));
    if (!l?.cel) { setMessage('Go to a drawing first: the in-betweens go from it to the next one in its row.'); return; }
    const row = rowOf(l), all = drawingsOf(ls, row), i = all.findIndex((x) => x.id === l.id), next = all[i + 1];
    if (!next) { setMessage(`${l.name} is the last drawing in its row. Draw where it is going first, then Mobius draws the ones between.`); return; }
    const from = marksOn.get(l.canvas), to = marksOn.get(next.canvas);
    const empty = [l, next].find((x) => marksOn.get(x.canvas)?.length === 0), other = !from ? l : next;
    if (empty) { setMessage(`${empty.name} is empty. In-betweens need a drawing at each end.`); return; }
    if (!from || !to) { setMessage(`${other.name} has more on it than lines, so there is nothing to follow. In-betweens work on drawings made with the brush, the eraser and the paint bucket.`); return; }
    const room = roomIn(ls);
    if (room < 1) { setMessage(`A picture has at most ${MAX_LAYERS} layers, drawings included.`); return; }
    const motion = motionBetween(from, to);
    if (!motion) return;
    playhead.stop();
    const middle = (x: PaintLayer | undefined) => { const m = x && marksOn.get(x.canvas); return m ? middleOf(m) : null; };
    setMessage('');
    tryBetween({ kind: 'between', row, motion, from: l.id, frame: l.cel.at, to: next.id, ease: 'even', mid: midFrom(motion, middle(all[i - 1]), middle(all[i + 2])), count: Math.min(room, countFor(l.cel, next.cel, pic.animation.hold)), before: ls });
  }, [playhead, tryBetween]);
  const setBetween = useCallback((patch: { count?: number; ease?: Ease }) => {
    const B = between.current;
    if (B?.kind !== 'between') return;
    if (patch.count && patch.count !== B.count) { tryBetween({ ...B, ...patch, count: Math.min(patch.count, roomIn(B.before)) }); return; }
    const next = { ...B, ...patch };
    between.current = next; setBetweenNow(next);
    void drawBetween(next);
  }, [tryBetween, drawBetween]);
  /** The path taken through `p` at in-between `i` (from 1). */
  const bendBetween = useCallback((i: number, p: XY) => {
    const B = between.current;
    if (B?.kind !== 'between') return;
    const next = { ...B, mid: midThrough(B.motion, along(i, B.count, B.ease), p) };
    between.current = next; setBetweenNow(next);
    void drawBetween(next);
  }, [drawBetween]);
  const keepBetween = useCallback(() => {
    const B = between.current;
    if (!B) return;
    endBetween();
    record(TRIED[B.kind], () => { setLayers(B.before); mark(B.from, B.frame); }, () => setLayers(B.after));
    setLayers(B.after);
  }, [endBetween, record, setLayers, mark]);
  const discardBetween = useCallback(() => {
    const B = between.current;
    if (!B) return;
    drawing.current++;
    endBetween();
    layerList.current = B.before; setLayersState(B.before); setVersion((v) => v + 1);
    mark(B.from, B.frame);
  }, [endBetween, mark]);
  dropBetween.current = discardBetween;

  // Mouths that follow a voice (paint-mouths.ts): each is drawn once, and put on the frames it is said on.
  /** The drawing of `pose`: as it was drawn, or on a frame when that is gone. */
  const poseLayer = useCallback((pose: Pose, ls: readonly PaintLayer[] = layerList.current) => ls.find((l) => l.pose === pose && !l.cel) ?? ls.find((l) => l.pose === pose) ?? null, []);
  const drawnAt = useRef(new WeakMap<HTMLCanvasElement, { stamp: number; drawn: boolean }>());
  /** Whether anything is on a canvas, found on a small copy of it, and again only when it has been painted on. */
  const isDrawn = useCallback((c: HTMLCanvasElement) => {
    if (marksOn.get(c)?.length === 0) return false;
    const stamp = strokes.current.get(c) ?? 0, was = drawnAt.current.get(c);
    if (was?.stamp === stamp) return was.drawn;
    const s = Math.min(1, 256 / Math.max(c.width, c.height)), small = blankCanvas(Math.max(1, Math.round(c.width * s)), Math.max(1, Math.round(c.height * s)));
    const g = small.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(c, 0, 0, small.width, small.height);
    const drawn = !!alphaBounds(g.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
    drawnAt.current.set(c, { stamp, drawn });
    return drawn;
  }, []);
  /** Marks the drawing of `pose` to draw on, making an empty one, in the row its kind has, the first time. */
  const drawPose = useCallback((pose: Pose) => {
    const pic = live.current.open;
    if (!pic?.animation) return;
    playhead.stop();
    setEditMask(false);
    const ls = between.current?.before ?? layerList.current, had = ls.find((l) => l.pose === pose && !l.cel);
    if (had) { mark(had.id); return; }
    const other = poseLayer(pose, ls), row = ls.find((l) => l.pose && l.group && rowNameOf(l.pose) === rowNameOf(pose));
    if (ls.length >= MAX_PLACES || (!other && !roomIn(ls))) { setMessage(`A picture has at most ${MAX_LAYERS} layers, drawings included.`); return; }
    const made: PaintLayer = { id: newId(), name: POSES.find((p) => p.id === pose)!.name, canvas: other?.canvas ?? freshCanvas(pic.width, pic.height), opacity: 1, visible: true, locked: false, blend: 'source-over', pose, group: row?.group ?? newRow(ls, freshRowName(ls, rowNameOf(pose))) };
    const now = layerList.current, at = Math.max(0, now.findIndex((l) => l.group && l.group.id === row?.group?.id));
    changeLayers(`Draw ${made.name}`, [...now.slice(0, at), made, ...now.slice(at)], made.id);
  }, [playhead, mark, poseLayer, changeLayers]);
  /** What is said in a sound. No step to undo: it is what was heard, and changes no drawing. */
  const setSaid = useCallback((id: string, said: PaintSound['said']) => putSounds((live.current.open?.sounds ?? NO_SOUNDS).map((s) => (s.id === id ? { ...s, said } : s))), [putSounds]);
  /** Puts the mouths drawn on the frames sound `id` says them on, dashed, to keep or discard. Drawings of the person's own in the same row stay. */
  const followVoice = useCallback((id: string, faces: boolean) => {
    if (between.current) dropBetween.current();
    const pic = live.current.open, s = pic?.sounds?.find((x) => x.id === id), heard = heardNow.current.get(id)?.heard;
    if (!pic?.animation || !s || !heard) return;
    const ls = layerList.current, where = { at: s.at, from: s.from, fps: pic.animation.fps, last: Math.min(MAX_FRAMES, lastOf(s, heard.seconds, pic.animation.fps)) };
    const drawn = new Set(POSES.flatMap(({ id: p }) => { const l = poseLayer(p, ls); return l && isDrawn(l.canvas) ? [p] : []; }));
    const spoken = saidOf(s).filter((x) => x.to > s.from).map((x) => timeWords(x, heard));
    if (!spoken.some((x) => x.parts.length)) { setMessage(`No words are known for ${s.name} yet.`); return; }
    const mouths = placeMouths(spoken, where).flatMap(({ pose, cel }) => { const p = nearestDrawn(pose as Parameters<typeof nearestDrawn>[0], drawn); return p ? [{ pose: p as Pose, cel }] : []; });
    const wanted = [...mouths, ...(faces ? placeFaces(spoken, where, heard).filter((p) => drawn.has(p.pose)) : [])];
    let next = [...ls];
    const ids: string[] = [];
    for (const name of new Set(wanted.map((p) => rowNameOf(p.pose)))) {
      const first = next.find((l) => l.pose && rowNameOf(l.pose) === name)!, row = rowOf(first);
      const group = first.group ?? newRow(next, freshRowName(next, name));
      const { kept: stay, placed } = laidIn(drawingsOf(next, row), wanted.filter((p) => rowNameOf(p.pose) === name), where.at, where.last);
      const cels = new Map(stay.map((l) => [l.id, l.cel]));
      const made = placed.map(({ pose, cel }): PaintLayer => {
        const { mask: _m, style: _s, reference: _r, proposed: _p, ...like } = poseLayer(pose, ls)!;
        return { ...like, id: newId(), pose, cel, group, visible: true, locked: false };
      });
      ids.push(...made.map((l) => l.id));
      next = next.flatMap((l) => { const at = rowOf(l) === row; if (!at) return [l]; const cel = l.cel && cels.get(l.id); return l.cel && !cel ? [] : [{ ...l, group, ...(cel ? { cel } : {}) }]; });
      const at = next.findIndex((l) => l.group?.id === group.id);
      next = at < 0 ? [...made.reverse(), ...next] : [...next.slice(0, at), ...made.reverse(), ...next.slice(at)];
    }
    if (next.length > MAX_PLACES) { setMessage('That is more mouths than one picture holds. Make the sound shorter, or put it in two pictures.'); return; }
    playhead.stop();
    setMessage('');
    const was = marked.current ?? next[0]!.id, frame = playhead.frame;
    tryThese({ kind: 'mouths', from: was, frame, ids, before: ls, after: next });
    // The mouth on the frame showing is marked, or where the voice begins.
    const at = frame >= where.at && frame <= where.last ? frame : where.at;
    mark(next.find((l) => ids.includes(l.id) && rowNameOf(l.pose!) === 'Mouth' && covers(l.cel, at))?.id ?? was, at);
  }, [playhead, mark, poseLayer, isDrawn, tryThese]);
  /** A mouth on a frame made a drawing of its own, so changing it changes no other. */
  const makeOwn = useCallback((id: string) => {
    const pic = live.current.open, l = layerList.current.find((x) => x.id === id);
    if (!pic || !l?.cel || !l.pose) return;
    if (!roomIn(layerList.current)) { setMessage(`A picture has at most ${MAX_LAYERS} layers, drawings included.`); return; }
    const { pose: _pose, ...like } = l, canvas = copyOf(l.canvas), marks = marksOn.get(l.canvas);
    if (marks) marksOn.set(canvas, marks);
    changeLayers('Make it its own drawing', layerList.current.map((x) => (x.id === id ? { ...like, name: freshLayerName(layerList.current.map((y) => y.name), `${l.name} here`, true), canvas } : x)), id);
  }, [changeLayers]);
  const [mouthsPanel, setMouthsPanel] = useState<{ reveal: number; sound: string | null }>({ reveal: 0, sound: null });
  const showMouths = useCallback((sound?: string) => setMouthsPanel((was) => ({ reveal: was.reveal + 1, sound: sound ?? was.sound })), []);
  const [revealTimeline, setRevealTimeline] = useState(0);
  /** Turns the animation on: the marked layer becomes its first drawing, or an empty one above when that is the paper. */
  const startAnimation = useCallback(() => {
    const pic = live.current.open, ls = layerList.current;
    if (!pic || pic.animation) return;
    setRevealTimeline((n) => n + 1);
    if (ls.some((l) => l.cel || l.pose)) { changeLayers('Turn on animation', ls, undefined, { anim: ANIMATION }); return; }
    const l = ls.find((x) => x.id === marked.current);
    const cel = { at: 1, hold: ANIMATION.hold };
    if (l && !l.adjust && ls.indexOf(l) < ls.length - 1) { changeLayers('Turn on animation', animateLayer(ls, l.id, cel), l.id, { anim: ANIMATION, frame: 1 }); return; }
    if (!roomIn(ls)) { setMessage(`A picture has at most ${MAX_LAYERS} layers, drawings included.`); return; }
    const made: PaintLayer = { id: newId(), name: freshLayerName(ls.map((x) => x.name), 'Drawing'), canvas: freshCanvas(pic.width, pic.height), opacity: 1, visible: true, locked: false, blend: 'source-over', group: newRow(ls), cel };
    const at = Math.max(0, l ? ls.indexOf(l) : 0);
    const top = ls[at]?.group ? ls.findIndex((x) => x.group?.id === ls[at]!.group!.id) : at;
    changeLayers('Turn on animation', [...ls.slice(0, top), made, ...ls.slice(top)], made.id, { anim: ANIMATION, frame: 1 });
  }, [changeLayers]);
  /** Turns it off. The drawings keep their places, for when it is turned on again. */
  const stopAnimation = useCallback(() => { playhead.stop(); if (live.current.open?.animation) changeLayers('Turn off animation', layerList.current, undefined, { anim: null }); }, [playhead, changeLayers]);

  // Text layers: made, changed and turned into plain pixels, each a step to undo.
  const addTextLayer = useCallback((spec: TextSpec) => {
    if (!open || !roomIn(layers)) return null;
    const words = spec.text.split('\n')[0]!.trim().slice(0, 40) || 'Text';
    const names = layers.map((l) => l.name.toLowerCase());
    const name = names.includes(words.toLowerCase()) ? freshLayerName(names, words) : words;
    const made: PaintLayer = { id: newId(), name, canvas: textCanvas(spec, open.width, open.height), opacity: 1, visible: true, locked: false, blend: 'source-over', text: spec };
    const { at, group } = spotAbove(layers);
    changeLayers('Add text', [...layers.slice(0, at), group ? { ...made, group } : made, ...layers.slice(at)], made.id);
    return made.id;
  }, [open, layers, spotAbove, changeLayers]);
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
    if (!open || !roomIn(layers)) return null;
    const mask = blankCanvas(open.width, open.height);
    const mg = mask.getContext('2d')!;
    if (from) mg.drawImage(from, 0, 0); else mg.fillRect(0, 0, open.width, open.height);
    const made: PaintLayer = { id: newId(), name: freshLayerName(layers.map((l) => l.name), 'Adjustment'), canvas: blankCanvas(open.width, open.height), opacity: 1, visible: true, locked: false, blend: 'source-over', adjust: plainAdjust(), mask, maskOff: false };
    const { at, group } = spotAbove(layers);
    changeLayers('Add adjustment layer', [...layers.slice(0, at), group ? { ...made, group } : made, ...layers.slice(at)], made.id);
    return made.id;
  }, [open, layers, spotAbove, changeLayers]);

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
    // A mouth on many frames stays one drawing.
    const drawn = new Map<HTMLCanvasElement, HTMLCanvasElement>();
    const once = (c: HTMLCanvasElement) => { const had = drawn.get(c) ?? redo(c, false); drawn.set(c, had); return had; };
    // Text stays text when `moveText` says where it goes; else it becomes pixels.
    const next = layers.map((l) => {
      const text = l.text && moveText ? moveText(l.text) : null;
      return { ...l, canvas: text ? textCanvas(text, width, height) : once(l.canvas), mask: l.mask ? redo(l.mask, true) : l.mask, text };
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
    playhead, goTo, play, addDrawing, layerToPaint, startAnimation, stopAnimation, revealTimeline, setAnimation, exportAnimation, changeLayers, stampOf, heardSounds, changeSounds, addSound, pickSound, hearing,
    available: api !== undefined, list, refresh, open, layers, current, setCurrent: mark, version, touched, message, setMessage, saved, save,
    openPicture, clear, create, createFrom, createFromLayers, saveBack, rename, remove, exportPicture, parcel, exportPsd,
    between: betweenNow, startBetween, setBetween, bendBetween, keepBetween, discardBetween,
    poseLayer, isDrawn, drawPose, setSaid, followVoice, makeOwn, mouthsPanel, showMouths,
    addLayer, addLayerFrom, duplicateLayer, deleteLayer, moveLayer, placeInStack, groupLayer, setGroup, ungroup, moveGroup, setReference, setLayer, recordPixels,
    undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0, undoLabel: past.current[past.current.length - 1]?.label, redoLabel: future.current[future.current.length - 1]?.label,
  };
}
export type PaintState = ReturnType<typeof usePaint>;
