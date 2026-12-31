/** What the editor keeps while a photo is open: its picture, the open tab, what is chosen, and how it is shown. */
import { useRef, useState, useEffect } from 'react';
import { MAX_SNAPSHOTS, takeSnapshot, plainGeometry, type Band, type Channel } from '../photo-edit';
import type { AspectId } from '../photo-view';
import { useHold, useNoSide, useOneBar, useShowPanelTab } from '../../../ui';
import { placedFor } from '../photo-file';
import { HOLD_ALSO, type Tab, ALL_KEY, GROUPS_KEY } from './parts';
import type { PhotoViewGiven } from './later';

export function usePhotoState(w: PhotoViewGiven) {
  const {
    photos,
  } = w;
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
  // With no side bar the panel is a card over the photo's surround, with the settings used most; the rest is one press away.
  const noSide = useNoSide();
  const [allSettings, setAll] = useState(() => { try { return window.localStorage.getItem(ALL_KEY) === '1'; } catch { return false; } });
  const setAllSettings = (on: boolean) => { setAll(on); try { window.localStorage.setItem(ALL_KEY, on ? '1' : '0'); } catch { /* Not kept. */ } };
  const few = noSide && !allSettings;
  const [exportOpen, setExportOpen] = useState(false);
  const [choosingCopy, setChoosingCopy] = useState(false);
  const showPanel = useShowPanelTab();
  const [tab, setTab] = useState<Tab>(photos.firstTab ?? 'adjust');
  useEffect(() => { if (photos.firstTab) { photos.setFirstTab(null); showPanel('adjust'); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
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
  const snapshot = () => { if ((edits.snapshots?.length ?? 0) >= MAX_SNAPSHOTS) return; photos.change(takeSnapshot(edits, '', Date.now())); setNaming(edits.snapshots?.length ?? 0); if (noSide) { setTab('snapshots'); showPanel('adjust'); } else showPanel('snapshots'); };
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
  return {
    shown, frame, img, setImg, placed, hold, before, comparing, setComparing, split, setSplit, beforeCanvas, busy,
    setBusy, one, noSide, few, setAllSettings, exportOpen, setExportOpen, choosingCopy, setChoosingCopy, showPanel, tab, setTab, aspect, setAspect,
    zoomed, setZoomed, bins, setBins, clip, setClip, clipped, setClipped, clipCanvas, picking, setPicking, tiles,
    setTiles, closed, toggleSection, open, edits, naming, setNaming, snapshot, geometry, albumName, cropping,
    retouching, brush, setBrush, paint, setPaint, band, setBand, channel, setChannel,
  };
}

export type WithPhotoState = PhotoViewGiven & ReturnType<typeof usePhotoState>;
