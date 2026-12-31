/** What the open design keeps: what is chosen, the tool, the view, and what is being dragged or typed. */
import { useState, useRef, useMemo, useEffect } from 'react';
import { useListAside, useNoSide, useOneBar } from '../../../ui';
import type { DesignPart } from '../DesignBar';
import { useAllSettings } from './ChosenCard';
import { type DesignDoc, parseDesign, type DesignNode, type DesignFrame } from '../design-format';
import { type ImageFormat, IMAGE_FORMATS } from '../design-export';
import { frameSvg } from '../design-svg';
import type { PathPoint } from '../design-path';
import type { CommentDraft } from '../design-comments';
import { type Tool, type Drag, EXPORT_FORMAT_KEY, textMeasure, CULL_FROM } from './parts';
import type { OpenDesignGiven, Later } from './later';

export function useDesignState(w: OpenDesignGiven, later: Later) {
  const {
    listPanels, designs,
  } = w;
  const aside = useListAside(listPanels);
  const newLook = useOneBar();
  /** The Desk is on: the tools stand at the foot, the settings beside what is chosen, and the lists open from the name. */
  const foot = useNoSide();
  const [allSettings, setAllSettings] = useAllSettings();
  const [part, setPart] = useState<DesignPart>('draw');
  /** The design an edit here just made, with its text: read back without parsing it again (a big design takes long). */
  const made = useRef<{ text: string; doc: DesignDoc } | null>(null);
  const parsed = useMemo(() => (designs.page ? (made.current?.text === designs.text ? { doc: made.current.doc } : parseDesign(designs.text)) : null), [designs.page, designs.text]);
  const doc = parsed && 'doc' in parsed ? parsed.doc : null;
  const [selected, setSelected] = useState<string[]>([]);
  const [tool, setTool] = useState<Tool>('move');
  const [commentOpen, setCommentOpen] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState<CommentDraft | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  useEffect(() => { if (tool !== 'comment') setCommentDraft(null); }, [tool]);
  const [zoom, setZoom] = useState(0.5);
  const [pan, setPan] = useState({ x: 40, y: 40 });
  // Layout grids show (Ctrl+Shift+4); rulers (Shift+R) are off until asked for. Alt over a layer shows its distances.
  const [showGrids, setShowGrids] = useState(true);
  const [rulers, setRulers] = useState(false);
  const [measureTo, setMeasureTo] = useState<{ frame: string; box: { x: number; y: number; w: number; h: number } } | null>(null);
  useEffect(() => {
    const up = (e: KeyboardEvent) => { if (e.key === 'Alt') setMeasureTo(null); };
    window.addEventListener('keyup', up);
    return () => window.removeEventListener('keyup', up);
  }, []);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  /** The path being drawn with the pen: its frame and its points so far, where they are on the canvas. */
  const [pen, setPen] = useState<{ frame: string; points: PathPoint[]; hover?: { x: number; y: number } } | null>(null);
  /** The frame Present started from, while it is open. */
  const [presenting, setPresenting] = useState<string | null>(null);
  /** Version history, over the canvas, while it is open. */
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  useEffect(() => setVersionsOpen(false), [designs.page?.path]);
  /** The path whose points are shown to be moved (double-click a path, or Enter). */
  const [pointsOf, setPointsOf] = useState<string | null>(null);
  const lastPress = useRef<{ id: string; t: number; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [space, setSpace] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  /** The last export: which frame, and where it went or why it did not. */
  const [exported, setExported] = useState<{ frame: string; text: string; bad?: boolean } | null>(null);
  const [exportScale, setExportScale] = useState(2);
  const [exportFormat, setExportFormatNow] = useState<ImageFormat>(() => IMAGE_FORMATS.find((f) => f.id === localStorage.getItem(EXPORT_FORMAT_KEY))?.id ?? 'png');
  const setExportFormat = (f: ImageFormat) => { localStorage.setItem(EXPORT_FORMAT_KEY, f); setExportFormatNow(f); };
  /** A layer being dragged in the layer list, and where it would land. */
  const [moving, setMoving] = useState<{ id: string; target?: string; place?: 'above' | 'below' } | null>(null);
  const copied = useRef<{ frame: string; nodes: DesignNode[] } | null>(null);
  const view = useRef<HTMLDivElement>(null);
  /** On a page of many frames, the layer list shows a frame's layers only when it is opened (or something in it is picked). */
  const [frameOpen, setFrameOpen] = useState<Record<string, boolean>>({});
  /** Pictures of frames, for a big page seen from far out: one picture each in place of its layers, made again only when the frame changes. */
  const thumbs = useRef(new Map<string, { key: string; src: string }>());
  const thumbOf = (f: DesignFrame): string => {
    const { pictures } = later;
    const key = `${JSON.stringify(f)}|${JSON.stringify(doc?.styles)}|${JSON.stringify(doc?.textStyles ?? [])}|${Object.keys(pictures).length}`;
    const had = thumbs.current.get(f.id);
    if (had?.key === key) return had.src;
    const measure = textMeasure() ?? ((t: string, font: string) => t.length * (Number(/(\d+)px/.exec(font)?.[1]) || 16) * 0.55);
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(frameSvg(doc!, f, pictures, measure))}`;
    thumbs.current.set(f.id, { key, src });
    return src;
  };
  const listOpen = (f: DesignFrame): boolean => frameOpen[f.id] ?? (later.shownFrames.length <= CULL_FROM || f.children.some((c) => selected.includes(c.id)));
  /** The canvas's size on screen, so frames far outside it are drawn without their layers (a big design stays quick). */
  const [viewSize, setViewSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = view.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(() => setViewSize({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, [designs.page?.path]);
  return {
    aside, newLook, foot, allSettings, setAllSettings, part, setPart, made, parsed, doc, selected, setSelected, tool, setTool, commentOpen,
    setCommentOpen, commentDraft, setCommentDraft, showResolved, setShowResolved, zoom, setZoom, pan, setPan,
    showGrids, setShowGrids, rulers, setRulers, measureTo, setMeasureTo, drag, setDrag, editing, setEditing, pen,
    setPen, presenting, setPresenting, versionsOpen, setVersionsOpen, findOpen, setFindOpen, pointsOf, setPointsOf,
    lastPress, renaming, setRenaming, space, setSpace, menu, setMenu, exported, setExported, exportScale,
    setExportScale, exportFormat, setExportFormat, moving, setMoving, copied, view, setFrameOpen, thumbOf, listOpen,
    viewSize,
  };
}

export type WithDesignState = OpenDesignGiven & ReturnType<typeof useDesignState>;
