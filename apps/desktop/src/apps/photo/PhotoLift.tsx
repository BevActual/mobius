import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { base64ToBytes, bytesToBase64 } from './photo-edit';
import { cutOut, followEdges, stretch, subjectBox, type Box } from './photo-lift';
import { PointMenu, type MenuEntry } from '../../ui';

/** The size the subject is worked out at, and the largest it is copied or saved at, on the long side. */
const WORK_MAX = 1024;
export const LIFT_MAX = 4096;
/** How long the photo is held before its subject lifts, and how far the pointer may stray meanwhile. */
const HOLD_MS = 450;
/** The looking starts before that, once it is more than a click, so the subject is up nearly as the hold is made. */
const LOOK_MS = 150;
const STRAY = 6;

type Find = (rgb: string, width: number, height: number) => Promise<string | null>;
interface Lifted { mask: Float32Array; w: number; h: number; box: Box; /** The subject alone, `box` of the photo. */ url: string }

function sized(pic: HTMLCanvasElement, max: number): HTMLCanvasElement {
  const k = Math.min(1, max / Math.max(pic.width, pic.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(pic.width * k));
  c.height = Math.max(1, Math.round(pic.height * k));
  c.getContext('2d')!.drawImage(pic, 0, 0, c.width, c.height);
  return c;
}

/** The subject of `pic` alone on nothing, cut to its box: `pic` may be larger than what the subject was found in. */
export function cutFrom(pic: HTMLCanvasElement, { mask, w, h, box }: Omit<Lifted, 'url'>): HTMLCanvasElement {
  const kx = pic.width / w, ky = pic.height / h;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(box.w * kx));
  c.height = Math.max(1, Math.round(box.h * ky));
  const ctx = c.getContext('2d')!;
  ctx.drawImage(pic, box.x * kx, box.y * ky, box.w * kx, box.h * ky, 0, 0, c.width, c.height);
  const part = new Float32Array(box.w * box.h);
  for (let y = 0; y < box.h; y++) part.set(mask.subarray((box.y + y) * w + box.x, (box.y + y) * w + box.x + box.w), y * box.w);
  const pixels = ctx.getImageData(0, 0, c.width, c.height);
  cutOut(pixels.data, stretch(part, box.w, box.h, c.width, c.height), c.width, c.height);
  ctx.putImageData(pixels, 0, 0);
  return c;
}

/** The subject of a picture, or null when nothing in it stands out. `failed` when it could not be looked for. */
async function liftFrom(pic: HTMLCanvasElement, find: Find): Promise<Lifted | null | 'failed'> {
  const work = sized(pic, WORK_MAX), small = sized(pic, 320);
  const { width: sw, height: sh } = small;
  const seen = small.getContext('2d')!.getImageData(0, 0, sw, sh).data;
  const rgb = new Uint8Array(sw * sh * 3);
  for (let i = 0, j = 0; i < seen.length; i += 4, j += 3) { rgb[j] = seen[i]!; rgb[j + 1] = seen[i + 1]!; rgb[j + 2] = seen[i + 2]!; }
  const got = await find(bytesToBase64(rgb), sw, sh);
  const bytes = got ? base64ToBytes(got) : null;
  if (!bytes || bytes.length !== sw * sh) return 'failed';
  const { width: w, height: h } = work;
  const pixels = work.getContext('2d')!.getImageData(0, 0, w, h).data;
  const mask = followEdges(pixels, stretch(Float32Array.from(bytes, (v) => v / 255), sw, sh, w, h), w, h);
  const box = subjectBox(mask, w, h);
  return box ? { mask, w, h, box, url: cutFrom(work, { mask, w, h, box }).toDataURL('image/png') } : null;
}

const blobOf = (c: HTMLCanvasElement) => new Promise<Blob>((done, failed) => c.toBlob((b) => (b ? done(b) : failed(new Error('The picture could not be made.'))), 'image/png'));

/**
 * Lifting the subject out of the open photo: hold on the photo (or choose Lift the subject) and it comes up off its
 * background, to copy, save or go on with in Paint. `draw` is the photo as it shows, at most that large.
 */
export function usePhotoLift({ photo, stamp, off, draw, find, say, onSave, onCanvas }: {
  /** The open photo; another one puts the subject back down. */
  photo: string | null;
  /** What the photo and its edits are now: the same again needs no second look. */
  stamp: () => string;
  /** Something else has the photo in hand: a crop, a brush. */
  off: boolean;
  draw: (max: number) => Promise<HTMLCanvasElement | null>;
  find: Find;
  say: (words: string) => void;
  onSave: (png: string) => Promise<void>;
  onCanvas?: ((pixels: HTMLCanvasElement) => Promise<void>) | undefined;
}) {
  const [up, setUp] = useState<Lifted | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const frame = useRef<HTMLElement | null>(null);
  const turn = useRef(0);
  const down = useCallback(() => { turn.current += 1; setUp(null); setMenu(null); }, []);
  useEffect(() => down, [photo, off, down]);

  const last = useRef<{ stamp: string; got: Lifted | null } | null>(null);
  /** Lifts it, once `held` says the hold was made; the menu opens at `at` once `released`, or over the subject when
   *  there is no pointer. */
  const lift = useCallback(async (released: Promise<{ x: number; y: number } | null>, held: Promise<unknown> = Promise.resolve()) => {
    const mine = ++turn.current;
    const now = stamp();
    void held.then(() => { if (mine === turn.current && last.current?.stamp !== now) say('Looking for the subject…'); });
    let got: Lifted | null;
    if (last.current?.stamp === now) got = last.current.got;
    else {
      const pic = await draw(WORK_MAX);
      const found = pic ? await liftFrom(pic, find) : 'failed';
      if (found === 'failed') { if (mine === turn.current) say(''); return; }
      got = found;
      last.current = { stamp: now, got };
    }
    await held;
    if (mine !== turn.current) return;
    say(got ? '' : 'Nothing in this photo stands out from the rest.');
    if (!got) return;
    setUp(got);
    const at = await released;
    if (mine !== turn.current) return;
    const r = frame.current?.getBoundingClientRect();
    setMenu(at ?? (r ? { x: r.left + ((got.box.x + got.box.w / 2) / got.w) * r.width, y: r.top + ((got.box.y + got.box.h / 2) / got.h) * r.height } : { x: 0, y: 0 }));
  }, [stamp, draw, find, say]);

  const hold = useRef<{ timers: number[]; made: boolean; x: number; y: number; release: (at: { x: number; y: number }) => void } | null>(null);
  const letGo = useCallback((e: ReactPointerEvent) => {
    const h = hold.current;
    if (!h) return;
    hold.current = null;
    h.timers.forEach((t) => window.clearTimeout(t));
    // Let go before the hold was made: a click, which lifts nothing.
    if (h.made) h.release({ x: e.clientX, y: e.clientY }); else turn.current += 1;
  }, []);
  useEffect(() => () => hold.current?.timers.forEach((t) => window.clearTimeout(t)), []);
  const press = {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (off || e.button !== 0 || !(e.target as Element).classList.contains('photo-canvas')) return;
      let release: (at: { x: number; y: number }) => void = () => undefined;
      const released = new Promise<{ x: number; y: number }>((done) => { release = done; });
      const h = { x: e.clientX, y: e.clientY, release, made: false, timers: [] as number[] };
      const held = new Promise<void>((done) => { h.timers.push(window.setTimeout(() => { h.made = true; done(); }, HOLD_MS)); });
      h.timers.push(window.setTimeout(() => void lift(released, held), LOOK_MS));
      hold.current = h;
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const h = hold.current;
      if (h && !h.made && Math.hypot(e.clientX - h.x, e.clientY - h.y) > STRAY) letGo(e);
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
  };

  const full = async (got: Lifted) => { const pic = await draw(LIFT_MAX); if (!pic) throw new Error('The photo is not open any more.'); return cutFrom(pic, got); };
  const act = (busy: string, run: (got: Lifted) => Promise<string>) => () => {
    const got = up;
    if (!got) return;
    say(busy);
    void run(got).then(say, (e: unknown) => say(e instanceof Error ? e.message : 'That did not work.'));
  };
  const entries: MenuEntry[] = [
    // The picture is promised to the clipboard, which takes it only while the click is fresh.
    { label: 'Copy subject', run: act('Copying…', async (got) => { await navigator.clipboard.write([new ClipboardItem({ 'image/png': full(got).then(blobOf) })]); return 'Subject copied, ready to paste.'; }) },
    { label: 'Save as a picture', run: act('Saving…', async (got) => { await onSave((await full(got)).toDataURL('image/png').replace(/^data:[^,]*,/, '')); return ''; }) },
    ...(onCanvas ? [{ label: 'Open in Paint', run: act('Opening in Paint…', async (got) => { await onCanvas(await full(got)); return ''; }) }] : []),
  ];
  return {
    frame, press, up: up !== null,
    start: () => void lift(Promise.resolve(null)),
    view: up && (
      <>
        <div className="photo-lift" aria-hidden="true">
          <img src={up.url} alt="" draggable={false} style={{ left: `${(up.box.x / up.w) * 100}%`, top: `${(up.box.y / up.h) * 100}%`, width: `${(up.box.w / up.w) * 100}%`, height: `${(up.box.h / up.h) * 100}%` }} />
        </div>
        {menu && <PointMenu x={menu.x} y={menu.y} label="The subject" entries={entries} onClose={down} />}
      </>
    ),
  };
}
