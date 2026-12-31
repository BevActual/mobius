/** What is under the pointer: choosing it, moving it, and the menu on it. */
import { cornersCss } from '../design-shapes';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { type DesignNode, type DesignFrame, contrast, resolveColor, pinned, type DesignDoc, gradientCss, withGroup } from '../design-format';
import { turnedResize, resizeBox, boxFrom } from '../design-view';
import { findNode, pickFromScreen, effectCss, strokeStyle, textCss } from './parts';
import type { WithEditing } from './useEditing';

type Before = Omit<WithEditing, 'doc'> & { doc: DesignDoc };

export function canvasPresses(w: Before) {
  const {
    doc, one, pickedNodes, selected, change, changed, drag, setSelected, tool, space, lastPress, setEditing, setDrag,
    view, pan, toWorld, frameAt, setCommentOpen, setCommentDraft, pen, zoom, finishPen, setPen, editing, setMenu,
  } = w;
  const at = findNode(doc, one);
  const picked = pickedNodes(doc);
  /** I: the chosen layers take a colour picked from the screen, a text's as its colour and any other's as its fill. */
  const dropColour = () => {
    const ids = [...selected];
    void pickFromScreen().then((c) => {
      if (c) change((d) => { for (const id of ids) { const n = findNode(d, id)?.node; if (n) { if (n.type === 'text') n.color = c; else n.fill = c; } } });
    });
  };
  const setNode = (fn: (n: DesignNode) => void, typing?: string) => change((d) => { const n = findNode(d, one)?.node; if (n) fn(n); }, typing);
  const setFrame = (fn: (f: DesignFrame) => void, typing?: string) => change((d) => { const f = findNode(d, one)?.frame; if (f) fn(f); }, typing);
  const textContrast = at?.node?.type === 'text' ? contrast(resolveColor(at.node.color, doc.styles), resolveColor(at.frame.fill, doc.styles)) : null;
  const showReview = changed.size > 0;
  const isPicked = (id: string) => selected.includes(id);
  /** Where a frame or layer is drawn right now, with any move or resize under way. */
  const live = (t: { id: string; x: number; y: number; w: number; h: number }) => {
    if (drag?.kind === 'move' && drag.ids.includes(t.id)) return { x: t.x + drag.dx, y: t.y + drag.dy, w: t.w, h: t.h };
    if (drag?.kind === 'resize' && drag.id === t.id) return turnedResize(t, drag.handle, drag.dx, drag.dy, drag.keep);
    // While a frame is resized, its layers follow their constraints as they will when it is let go.
    if (drag?.kind === 'resize' && 'pin' in t && t.pin) {
      const f = doc.frames.find((x) => x.id === drag.id);
      if (f && !f.layout && f.children.some((c) => c.id === t.id)) return pinned(t as DesignNode, f, resizeBox(f, drag.handle, drag.dx, drag.dy, drag.keep));
    }
    return { x: t.x, y: t.y, w: t.w, h: t.h };
  };
  const docNow = doc;
  const nodeStyle = (n: DesignNode, doc: DesignDoc = docNow): CSSProperties => {
    const p = live(n);
    return {
      left: p.x, top: p.y, width: p.w, height: p.h, opacity: n.opacity,
      ...(n.type === 'path' ? {} : n.fills?.length ? {
        // Extra fills over its own: CSS lists backgrounds top first.
        backgroundColor: n.gradient || n.fill === 'transparent' ? undefined : resolveColor(n.fill, doc.styles),
        backgroundImage: [...[...n.fills].reverse().map((p) => ('gradient' in p ? gradientCss(p.gradient, doc.styles) : `linear-gradient(${resolveColor(p.color, doc.styles)}, ${resolveColor(p.color, doc.styles)})`)), ...(n.gradient ? [gradientCss(n.gradient, doc.styles)] : [])].join(', '),
      } : { background: n.gradient ? gradientCss(n.gradient, doc.styles) : n.fill === 'transparent' ? undefined : resolveColor(n.fill, doc.styles) }),
      ...effectCss(n, doc),
      borderRadius: n.type === 'ellipse' ? '50%' : n.type === 'path' ? 0 : cornersCss(n),
      ...(n.type !== 'text' && n.type !== 'line' && n.type !== 'path' ? strokeStyle(n, doc) : {}),
      ...(n.type === 'text' ? textCss(n, doc) : {}),
      // Auto width never wraps: its box is as wide as its longest line.
      ...(n.type === 'text' && n.autoSize === 'width' ? { whiteSpace: 'pre' as const } : {}),
    };
  };
  const pick = (id: string, shift: boolean) => setSelected((was) => (shift ? (was.includes(id) ? was.filter((x) => x !== id) : [...was.filter((x) => findNode(doc, x)?.node != null === (findNode(doc, id)?.node != null)), id]) : [id]));
  const startMove = (e: ReactPointerEvent, id: string, frame: string | null) => {
    if (e.button !== 0 || tool !== 'move' || space) return;
    e.stopPropagation();
    // A second press on a text layer soon after the first starts typing on it. This is counted here rather than left
    // to a double-click event, which a slow page can lose between the two presses.
    const last = lastPress.current;
    lastPress.current = { id, t: e.timeStamp, x: e.clientX, y: e.clientY };
    if (last && last.id === id && e.timeStamp - last.t < 450 && Math.abs(e.clientX - last.x) + Math.abs(e.clientY - last.y) < 6 && findNode(doc, id)?.node?.type === 'text') {
      lastPress.current = null;
      setSelected([id]);
      // Opened once the press is over, so the focus the press moves does not close the field straight away.
      window.addEventListener('pointerup', () => setEditing(id), { once: true });
      return;
    }
    // A layer in a group picks its whole group; Ctrl picks the one layer inside it (Figma's deep select).
    const unit = frame !== null && !(e.ctrlKey || e.metaKey) ? withGroup(doc, id) : [id];
    const deep = frame !== null && (e.ctrlKey || e.metaKey) && !e.shiftKey;
    if (deep) { setSelected([id]); setDrag({ kind: 'move', ids: [id], startX: e.clientX, startY: e.clientY, dx: 0, dy: 0, guides: [], frame, moved: false }); return; }
    const ids = selected.includes(id) && !e.shiftKey ? selected : e.shiftKey ? (selected.includes(id) ? selected.filter((x) => !unit.includes(x)) : [...selected, ...unit]) : unit;
    if (!selected.includes(id) || e.shiftKey) { if (unit.length > 1) setSelected(e.shiftKey ? [...new Set(ids)] : unit); else pick(id, e.shiftKey); }
    if (e.shiftKey && selected.includes(id)) return;
    setDrag({ kind: 'move', ids: ids.filter((x) => (findNode(doc, x)?.node != null) === (frame !== null)), startX: e.clientX, startY: e.clientY, dx: 0, dy: 0, guides: [], frame, moved: false });
  };
  const onCanvasDown = (e: ReactPointerEvent) => {
    view.current?.focus();
    if (e.button === 1 || (e.button === 0 && space)) { e.preventDefault(); setDrag({ kind: 'pan', startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y }); return; }
    if (e.button !== 0) return;
    const p = toWorld(e.clientX, e.clientY);
    const f = frameAt(doc, p.x, p.y);
    if (tool === 'comment') {
      e.preventDefault();
      setCommentOpen(null);
      setCommentDraft(f ? { frame: f.id, x: Math.round(p.x - f.x), y: Math.round(p.y - f.y) } : { x: Math.round(p.x), y: Math.round(p.y) });
      return;
    }
    if (tool === 'pen') {
      const first = pen?.points[0];
      if (pen && first && pen.points.length > 2 && Math.hypot(p.x - first[0], p.y - first[1]) * zoom < 8) { finishPen(true); return; }
      const frame = pen?.frame ?? f?.id;
      if (!frame) return;
      setPen({ frame, points: [...(pen?.points ?? []), [Math.round(p.x), Math.round(p.y)]] });
      setDrag({ kind: 'pen', x0: p.x, y0: p.y });
      return;
    }
    if (tool !== 'move') {
      if (tool !== 'frame' && !f) return;
      setDrag({ kind: 'draw', tool, frame: f?.id ?? null, x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      return;
    }
    // On a frame's empty part a drag picks its layers with a box; on the canvas it picks frames. A click picks the frame, or nothing.
    setDrag({ kind: 'pick', frame: f?.id ?? null, x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: e.shiftKey ? selected : [], moved: false });
  };
  const handleBox = (t: { id: string; x: number; y: number; w: number; h: number }, inFrame: boolean) => {
    const q = live(t);
    const turn = inFrame && 'rotate' in t && typeof t.rotate === 'number' && t.rotate ? { transform: `rotate(${t.rotate}deg)` } : {};
    return inFrame ? { left: q.x, top: q.y, width: q.w, height: q.h, ...turn } : { left: 0, top: 0, width: q.w, height: q.h };
  };
  const pickBox = drag?.kind === 'pick' && drag.moved ? boxFrom(drag.x0, drag.y0, drag.x1, drag.y1) : drag?.kind === 'draw' ? boxFrom(drag.x0, drag.y0, drag.x1, drag.y1) : null;
  const editingNode = editing ? findNode(doc, editing) : null;
  /** A right-click picks what is under the pointer (unless it is already picked) and opens its menu there. */
  const openMenu = (e: React.MouseEvent, id: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    if (id === null) setSelected([]);
    else if (!selected.includes(id)) setSelected([id]);
    setMenu({ x: e.clientX, y: e.clientY });
  };
  return {
    at, picked, dropColour, setNode, setFrame, textContrast, showReview, isPicked, live, nodeStyle, pick, startMove,
    onCanvasDown, handleBox, pickBox, editingNode, openMenu,
  };
}

export type WithCanvasPresses = Before & ReturnType<typeof canvasPresses>;
