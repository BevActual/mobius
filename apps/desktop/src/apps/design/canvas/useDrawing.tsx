/** Dragging and drawing on the canvas. */
import { useEffect } from 'react';
import { type DesignDoc, type DesignFrame, type DesignNode, orderByPlace, freshId, lineFrom, type NodeType, nextFramePlace, pageOf } from '../design-format';
import { type Guide, around, gridBoxes, snapBox, turnedResize, boxFrom, boxesTouching } from '../design-view';
import { startSize } from '../design-text';
import { findNode, fitWords, canPick, type Drag, lineNode, polyNode, KIND } from './parts';
import type { WithZoom } from './useZoom';
import type { Later } from './later';

/** New text, big enough to read in its frame, in a box that follows its words: as wide as they are, or down from a width drawn for it. */
const textNode = (id: string, frame: DesignFrame, box: { x: number; y: number; w?: number }, doc: DesignDoc): DesignNode => {
  const n: DesignNode = { id, type: 'text', name: KIND.text, x: box.x, y: box.y, w: box.w ?? 1, h: 1, fill: 'transparent', radius: 0, opacity: 1, text: 'Text', size: startSize(frame), weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0, autoSize: box.w ? 'height' : 'width' };
  fitWords(n, doc);
  return n;
};

export function useDrawing(w: WithZoom, later: Later) {
  const {
    drag, doc, setPan, zoom, showGrids, shownFrames, setDrag, toWorld, setPen, change, frameAt, setSelected,
    setEditing, setTool, page, fitNext, one,
  } = w;
  // Pointer moves are followed live and written once, when the pointer is let go.
  useEffect(() => {
    const { movePoint } = later;
    if (!drag || !doc) return;
    const move = (e: PointerEvent) => {
      if (drag.kind === 'pan') { setPan({ x: drag.panX + e.clientX - drag.startX, y: drag.panY + e.clientY - drag.startY }); return; }
      if (drag.kind === 'move') {
        let dx = Math.round((e.clientX - drag.startX) / zoom), dy = Math.round((e.clientY - drag.startY) / zoom);
        let guides: Guide[] = [];
        const moving = drag.ids.map((id) => findNode(doc, id)).filter((a): a is { frame: DesignFrame; node: DesignNode | null } => a !== null);
        const box = around(moving.map((a) => a.node ?? a.frame));
        if (box && !e.altKey) {
          const fr = moving[0]!.frame;
          // Inside a frame: its edges, its other layers, its guides, and its grid's columns and rows when they show.
          const others = drag.frame
            ? [{ x: 0, y: 0, w: fr.w, h: fr.h }, ...fr.children.filter((c) => !drag.ids.includes(c.id)), ...(fr.guides ?? []).map((g) => (g.axis === 'x' ? { x: g.at, y: 0, w: 0, h: fr.h } : { x: 0, y: g.at, w: fr.w, h: 0 })), ...(showGrids ? (fr.grids ?? []).flatMap((g) => gridBoxes(g, fr.w, fr.h)) : [])]
            : shownFrames.filter((f) => !drag.ids.includes(f.id));
          const snap = snapBox({ ...box, x: box.x + dx, y: box.y + dy }, others, 6 / zoom);
          dx += Math.round(snap.dx); dy += Math.round(snap.dy); guides = snap.guides;
        }
        setDrag({ ...drag, dx, dy, guides, moved: drag.moved || Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY) > 2 });
        return;
      }
      if (drag.kind === 'resize') { setDrag({ ...drag, dx: Math.round((e.clientX - drag.startX) / zoom), dy: Math.round((e.clientY - drag.startY) / zoom), keep: e.shiftKey }); return; }
      if (drag.kind === 'point') { setDrag({ ...drag, dx: Math.round((e.clientX - drag.startX) / zoom), dy: Math.round((e.clientY - drag.startY) / zoom) }); return; }
      const p = toWorld(e.clientX, e.clientY);
      if (drag.kind === 'guide') { setDrag({ ...drag, x: Math.round(p.x), y: Math.round(p.y) }); return; }
      if (drag.kind === 'pen') {
        // Dragging out from a new point makes it smooth: its handles follow the pointer, the other one opposite.
        setPen((was) => {
          if (!was?.points.length) return was;
          const pts = was.points.slice();
          const [x, y] = pts[pts.length - 1]!;
          pts[pts.length - 1] = Math.hypot(p.x - x, p.y - y) * zoom < 3 ? [x, y] : [x, y, 2 * x - p.x, 2 * y - p.y, p.x, p.y];
          return { ...was, points: pts, hover: undefined };
        });
        return;
      }
      if (drag.kind === 'draw') setDrag({ ...drag, x1: p.x, y1: p.y, snap: e.shiftKey });
      else setDrag({ ...drag, x1: p.x, y1: p.y, moved: true });
    };
    const up = () => {
      setDrag(null);
      if (drag.kind === 'guide') {
        // A guide lands on the frame under the pointer; one dragged off every frame is gone.
        change((d) => {
          if (drag.frame && drag.index !== null) { const was = d.frames.find((f) => f.id === drag.frame); if (was?.guides) { was.guides.splice(drag.index, 1); if (was.guides.length === 0) delete was.guides; } }
          const f = frameAt(d, drag.x, drag.y);
          if (f) (f.guides ??= []).push({ axis: drag.axis, at: drag.axis === 'x' ? drag.x - f.x : drag.y - f.y });
        });
        return;
      }
      if (drag.kind === 'move' && drag.moved && (drag.dx || drag.dy)) {
        change((d) => {
          for (const id of drag.ids) { const a = findNode(d, id); const t = a?.node ?? a?.frame; if (t) { t.x += drag.dx; t.y += drag.dy; } }
          // In an auto layout (a frame's or a group's) a drag changes the order: the layer lands between the two it was dropped between.
          for (const f of d.frames) if (f.children.some((c) => drag.ids.includes(c.id))) orderByPlace(f, drag.ids);
        });
      } else if (drag.kind === 'resize' && (drag.dx || drag.dy)) {
        change((d) => { const a = findNode(d, drag.id); const t = a?.node ?? a?.frame; if (t) Object.assign(t, turnedResize(t, drag.handle, drag.dx, drag.dy, drag.keep)); });
      } else if (drag.kind === 'draw') {
        draw(drag);
      } else if (drag.kind === 'point' && (drag.dx || drag.dy)) {
        movePoint(drag);
      } else if (drag.kind === 'pick') {
        const box = boxFrom(drag.x0, drag.y0, drag.x1, drag.y1);
        if (!drag.moved) { setSelected(drag.frame ? [drag.frame] : drag.add); return; }
        const f = drag.frame ? doc.frames.find((x) => x.id === drag.frame) : null;
        const hits = f ? boxesTouching(f.children.filter(canPick), { ...box, x: box.x - f.x, y: box.y - f.y }).map((n) => n.id) : boxesTouching(shownFrames, box).map((x) => x.id);
        setSelected([...new Set([...drag.add, ...hits])]);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [drag, zoom, change, doc]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A layer (or frame) drawn with a tool; a click without a drag makes one of the usual size there. */
  const draw = (d: Extract<Drag, { kind: 'draw' }>) => {
    let box = boxFrom(d.x0, d.y0, d.x1, d.y1);
    const tiny = box.w < 4 && box.h < 4;
    change((doc2) => {
      if (d.tool === 'frame') {
        const id = freshId(doc2, 'f');
        // A click puts one of the usual size there, or beside the others where that place is taken.
        if (tiny) { box = { x: d.x0, y: d.y0, w: 393, h: 852, ...(d.frame ? nextFramePlace({ ...doc2, frames: doc2.frames.filter((x) => pageOf(doc2, x) === page) }) : {}) }; fitNext.current = true; }
        doc2.frames.push({ id, name: `Frame ${doc2.frames.length + 1}`, x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h), fill: '#ffffff', radius: 0, stroke: 'transparent', strokeWidth: 0, children: [] });
        setSelected([id]);
        return;
      }
      const f = doc2.frames.find((x) => x.id === d.frame);
      if (!f) return;
      const id = freshId(doc2, 'n');
      if (d.tool === 'line') {
        // A click without a drag lays a flat line of the usual length there.
        const l = tiny ? { x: Math.round(d.x0), y: Math.round(d.y0), w: 120, h: 0 } : lineFrom(d.x0, d.y0, d.x1, d.y1, d.snap);
        f.children.push(lineNode(id, { ...l, x: l.x - f.x, y: l.y - f.y }));
        setSelected([id]);
        return;
      }
      if (d.tool === 'polygon' || d.tool === 'star') {
        const side = tiny ? 100 : d.snap ? Math.max(box.w, box.h) : 0;
        f.children.push(polyNode(id, d.tool, { x: Math.round(box.x - f.x), y: Math.round(box.y - f.y), w: Math.round(side || box.w), h: Math.round(side || box.h) }));
        setSelected([id]);
        return;
      }
      if (d.tool === 'text') {
        f.children.push(textNode(id, f, { x: Math.round(box.x - f.x), y: Math.round(box.y - f.y), ...(tiny ? {} : { w: Math.max(1, Math.round(box.w)) }) }, doc2));
        setSelected([id]);
        setEditing(id);
        return;
      }
      const w = tiny ? 100 : box.w, h = tiny ? 100 : box.h;
      const node: DesignNode = { id, type: d.tool, name: KIND[d.tool], x: Math.round(box.x - f.x), y: Math.round(box.y - f.y), w: Math.round(w), h: Math.round(h), fill: '#d9d9de', radius: 0, opacity: 1, text: '', size: 20, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0 };
      f.children.push(node);
      setSelected([id]);
    });
    setTool('move');
  };

  /** From the toolbar: put one in the middle of the frame picked (or the first), as before. */
  const add = (type: NodeType | 'frame' | 'polygon' | 'star') => { setTool('move'); change((d) => {
    if (type === 'frame') {
      const id = freshId(d, 'f');
      d.frames.push({ id, name: `Frame ${d.frames.length + 1}`, ...nextFramePlace({ ...d, frames: d.frames.filter((x) => pageOf(d, x) === page) }), w: 393, h: 852, fill: '#ffffff', radius: 0, stroke: 'transparent', strokeWidth: 0, children: [] });
      setSelected([id]);
      fitNext.current = true;
      return;
    }
    const at = findNode(d, one) ?? (d.frames[0] ? { frame: d.frames[0], node: null } : null);
    if (!at) return;
    const id = freshId(d, 'n');
    // Beside one already standing in the middle, never exactly over it.
    const clear = (n: DesignNode) => { while (at.frame.children.some((c) => c.x === n.x && c.y === n.y)) { n.x += 16; n.y += 16; } at.frame.children.push(n); setSelected([id]); };
    if (type === 'polygon' || type === 'star') { clear(polyNode(id, type, { x: Math.round((at.frame.w - 120) / 2), y: Math.round((at.frame.h - 120) / 2), w: 120, h: 120 })); return; }
    if (type === 'line') { clear(lineNode(id, { x: Math.round((at.frame.w - 120) / 2), y: Math.round(at.frame.h / 2), w: 120, h: 0 })); return; }
    if (type === 'text') {
      const n = textNode(id, at.frame, { x: 0, y: 0 }, d);
      clear({ ...n, x: Math.round((at.frame.w - n.w) / 2), y: Math.round((at.frame.h - n.h) / 2) });
      return;
    }
    const w = 120, h = 120;
    clear({ id, type, name: KIND[type], x: Math.round((at.frame.w - w) / 2), y: Math.round((at.frame.h - h) / 2), w, h, fill: '#d9d9de', radius: 0, opacity: 1, text: '', size: 20, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0 });
  }); };
  return {
    add,
  };
}

export type WithDrawing = WithZoom & ReturnType<typeof useDrawing>;
