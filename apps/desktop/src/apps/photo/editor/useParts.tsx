/** The parts of the photo to work on, for the card beside it: the whole photo, a subject and a sky found in it, and the parts made by hand. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { type Adjustment, type Amount, type AreaKind, type MaskGrid, blankAdjustment, FILTER_ID, gridMask } from '../photo-edit';
import { useInspector } from '../../../ui';
import { gridShare, partBox, partPicture } from '../photo-parts';
import { render } from '../photo-file';
import { drawMask } from './parts';
import type { WithCropping } from './useCropping';

type Found = 'subject' | 'sky';
export interface Part { id: string; name: string; chosen: boolean; choose: () => void; picture: string | undefined; proposed: boolean; grid?: MaskGrid | null }
const NAMES: Record<Found, string> = { subject: 'Subject', sky: 'Sky' };
const KINDS: readonly Found[] = ['subject', 'sky'];
const MADE: Record<Exclude<AreaKind, 'all' | Found>, string> = { brush: 'Painted part', ellipse: 'Ellipse', below: 'Lower part', above: 'Upper part' };

export function useParts(w: WithCropping) {
  const { photos, open, img, edits, geometry, sel, pick, basic, auto, setBasic, set, few, tab, before, cropping, lookFor, changed, shown } = w;
  const showing = useInspector().open;
  // A part found and picked, with nothing changed in it yet: its adjustment is made by the first change, so looking leaves the photo as it is.
  const [waiting, setWaiting] = useState<Found | null>(null);
  const [found, setFound] = useState<{ key: string; grids: Partial<Record<Found, MaskGrid>> }>({ key: '', grids: {} });
  const [note, setNote] = useState('');

  // Looked for once a photo has been open a moment with the card beside it, on this computer, and again when what shows of it changes.
  const key = open && img ? JSON.stringify([open.path, img.src.length, geometry, edits.lens ?? null, edits.retouch?.length ?? 0]) : '';
  useEffect(() => { setWaiting(null); setNote(''); }, [key]);
  useEffect(() => { if (photos.selected) setWaiting(null); }, [photos.selected]);
  const look = useRef(lookFor);
  look.current = lookFor;
  useEffect(() => {
    if (!few || !showing || tab !== 'adjust' || !key || found.key === key) return undefined;
    let live = true;
    const id = window.setTimeout(() => {
      void (async () => {
        const grids: Partial<Record<Found, MaskGrid>> = {};
        for (const kind of KINDS) {
          const grid = await look.current(kind, true).catch(() => null);
          if (!live) return;
          if (grid && gridShare(grid) >= 0.03 && gridShare(grid) <= 0.95) grids[kind] = grid;
        }
        setFound({ key, grids });
      })();
    }, 500);
    return () => { live = false; window.clearTimeout(id); };
  }, [few, showing, tab, key, found.key]);
  const grids = found.key === key ? found.grids : {};

  // The layer each part is changed through. The whole photo's is the one picked, else the basic one, else what Improve set.
  const layers = edits.adjustments.filter((a) => a.area.kind !== 'all');
  const layerOf = (kind: Found) => layers.find((a) => a.area.kind === kind && !a.area.invert);
  const whole = sel && sel.area.kind === 'all' && sel.id !== FILTER_ID ? sel : basic ?? auto ?? null;
  const own = sel && sel.area.kind !== 'all' ? sel : null;
  const target: Adjustment | null = waiting ? null : own ?? whole;

  const small = useMemo(() => (few && img ? render(img, 320, { ...edits, adjustments: [], images: [] }) : null), [few, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const pictures = useRef(new Map<string, string>());
  const pictureOf = (id: string, area: Adjustment['area'] | null) => {
    if (!small) return undefined;
    const at = `${key}:${id}:${area ? JSON.stringify(partBox(area)) : ''}`;
    const got = pictures.current.get(at);
    if (got) return got;
    if (pictures.current.size > 60) pictures.current.clear();
    const made = partPicture(small, area ? partBox(area) : null);
    pictures.current.set(at, made);
    return made;
  };

  const areaOf = (kind: Found): Adjustment['area'] => ({ ...blankAdjustment('x').area, kind, grid: grids[kind] ?? null });
  const addPart = (area: Adjustment['area'], name: string, amounts: Partial<Record<Amount, number>> = {}, tag = '') => {
    const used = new Set(edits.adjustments.map((a) => a.id));
    let n = 1;
    while (used.has(`a${n}`)) n++;
    const a: Adjustment = { ...blankAdjustment(`a${n}`, name), ...amounts, area };
    photos.change({ ...edits, adjustments: [...edits.adjustments, a] }, tag && `${tag}:${a.id}`);
    photos.setSelected(a.id);
    setWaiting(null);
  };
  /** One of the settings used most, for the part chosen. */
  const setMain = (k: Amount, v: number) => {
    if (waiting) { addPart(areaOf(waiting), NAMES[waiting], { [k]: v }, `slider:${k}`); return; }
    if (target && target.id === sel?.id) { set(`slider:${k}`, (a) => { a[k] = v; }); return; }
    if (target && target.id !== 'basic') {
      const next = structuredClone(edits);
      next.adjustments.find((a) => a.id === target.id)![k] = v;
      photos.change(next, `slider:${k}:${target.id}`);
      return;
    }
    setBasic(k, v);
  };
  const chooseFound = (kind: Found) => {
    const layer = layerOf(kind);
    setNote('');
    if (layer) { setWaiting(null); photos.setSelected(layer.id); } else { photos.setSelected(null); setWaiting(kind); }
  };
  const shownKinds = KINDS.filter((k) => grids[k] || layerOf(k));
  const parts: Part[] = [
    { id: 'all', name: 'All', chosen: !waiting && !own && !pick, choose: () => { setWaiting(null); setNote(''); photos.setSelected(null); }, picture: pictureOf('all', null), proposed: whole ? changed.has(whole.id) : false },
    ...shownKinds.map((kind): Part => {
      const layer = layerOf(kind), area = layer?.area ?? areaOf(kind);
      return { id: kind, name: NAMES[kind], chosen: waiting === kind || (!!layer && own?.id === layer.id), choose: () => chooseFound(kind), picture: pictureOf(kind, area), proposed: !!layer && changed.has(layer.id), grid: area.grid };
    }),
    ...layers.filter((a) => !KINDS.some((k) => layerOf(k)?.id === a.id)).map((a): Part => ({ id: a.id, name: a.name, chosen: !waiting && own?.id === a.id, choose: () => { setWaiting(null); setNote(''); photos.setSelected(a.id); }, picture: pictureOf(a.id, a.area), proposed: changed.has(a.id), grid: a.area.grid })),
  ];
  /** From "+ Part": looked for when it is not in the row, or made where the person will say. */
  const makePart = (kind: Exclude<AreaKind, 'all'>) => {
    if (kind !== 'subject' && kind !== 'sky') { addPart({ ...blankAdjustment('x').area, kind }, MADE[kind]); return; }
    if (shownKinds.includes(kind)) { chooseFound(kind); return; }
    setNote(`Finding the ${kind}…`);
    void lookFor(kind).then((grid) => {
      if (!grid || gridShare(grid) === 0) { setNote(`No ${kind} found in this photo.`); return; }
      setFound((f) => ({ key, grids: { ...(f.key === key ? f.grids : {}), [kind]: grid } }));
      chooseFound(kind);
    }, () => setNote(`No ${kind} found in this photo.`));
  };

  // Pointed at, a found part shows where it is, tinted over the photo; while its light is being set the photo is left clear.
  const [hint, setHint] = useState<MaskGrid | null>(null);
  const hinting = few && hint !== null && !before && !cropping;
  const hintCanvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = hintCanvas.current, pic = shown.current;
    if (c && pic && hinting && hint) drawMask(c, pic, (cw, ch) => gridMask(hint, cw, ch));
  }, [hint, hinting]); // eslint-disable-line react-hooks/exhaustive-deps
  return { parts, partNote: note, makePart, setMain, target, waiting, ownPart: own, hinting, hintCanvas, setHint };
}

export type WithParts = WithCropping & ReturnType<typeof useParts>;
