/** Zooming, fitting, and where a point on the screen is in the design. */
import { useCallback, useRef, useLayoutEffect } from 'react';
import { type DesignDoc, pageOf } from '../design-format';
import { zoomClear, zoomOnto, around } from '../design-view';
import { findNode } from './parts';
import type { WithDesignFile } from './useDesignFile';

export function useZoom(w: WithDesignFile) {
  const {
    view, setZoom, setPan, shownFrames, doc, selected, zoom, page, designs, setPageId, setSelected, setTool, pan, one,
    drag, measureTo, setMeasureTo, foot,
  } = w;
  /** Shows a box of the canvas in the middle of the view. */
  const showBox = useCallback((box: { x: number; y: number; w: number; h: number }, most: number) => {
    if (!view.current) return;
    const { width, height } = view.current.getBoundingClientRect();
    const next = foot ? zoomClear(box, width, height, most) : zoomOnto(box, width, height, 50, most);
    setZoom(next.zoom);
    setPan(next.pan);
  }, [foot]);
  const fit = useCallback(() => {
    if (shownFrames.length === 0) return;
    showBox(around(shownFrames)!, 2);
  }, [shownFrames, showBox]);
  /** Shift+2: the picked frames and layers fill the view (a layer's place is inside its frame). */
  const zoomToSelection = useCallback(() => {
    if (!doc) return;
    const boxes = selected.map((id) => findNode(doc, id)).filter((a) => a !== null).map((a) => (a.node ? { x: a.frame.x + a.node.x, y: a.frame.y + a.node.y, w: a.node.w, h: a.node.h } : a.frame));
    const box = around(boxes);
    if (box) showBox(box, 4); else fit();
  }, [doc, selected, showBox, fit]);
  const zoomTo = useCallback((z: number) => {
    const el = view.current;
    const next = Math.max(0.05, Math.min(8, Math.round(z * 100) / 100));
    if (!el) { setZoom(next); return; }
    const { width, height } = el.getBoundingClientRect();
    setPan((p) => ({ x: width / 2 - ((width / 2 - p.x) * next) / zoom, y: height / 2 - ((height / 2 - p.y) * next) / zoom }));
    setZoom(next);
  }, [zoom]);
  const fitted = useRef<string | null>(null);
  // A new frame from the toolbar can land off screen: the view fits again once it is there.
  const fitNext = useRef(false);
  const shownPage = useRef(page);
  useLayoutEffect(() => {
    if (doc && designs.page && fitted.current !== designs.page.path) { fitted.current = designs.page.path; shownPage.current = page; setPageId(null); setSelected([]); setTool('move'); fit(); }
    else if (doc && shownPage.current !== page) { shownPage.current = page; setSelected([]); fit(); }
    else if (doc && fitNext.current) { fitNext.current = false; fit(); }
  }, [doc, designs.page, fit, page]);

  /** A point on the screen as a place on the canvas. */
  const toWorld = (clientX: number, clientY: number) => {
    const r = view.current?.getBoundingClientRect();
    return { x: (clientX - (r?.left ?? 0) - pan.x) / zoom, y: (clientY - (r?.top ?? 0) - pan.y) / zoom };
  };
  /** Alt held over the canvas with one layer picked: the distances from it to the layer (or frame edge) under the pointer. */
  const measureAt = (e: { altKey: boolean; clientX: number; clientY: number }) => {
    const a = doc && one ? findNode(doc, one) : null;
    if (!e.altKey || drag || !a?.node) { if (measureTo) setMeasureTo(null); return; }
    const p = toWorld(e.clientX, e.clientY), f = a.frame, x = p.x - f.x, y = p.y - f.y;
    if (x < 0 || y < 0 || x > f.w || y > f.h) { if (measureTo) setMeasureTo(null); return; }
    const under = [...f.children].reverse().find((c) => c.id !== one && !c.hidden && x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
    const box = under ? { x: under.x, y: under.y, w: under.w, h: under.h } : { x: 0, y: 0, w: f.w, h: f.h };
    if (measureTo?.frame !== f.id || measureTo.box.x !== box.x || measureTo.box.y !== box.y || measureTo.box.w !== box.w || measureTo.box.h !== box.h) setMeasureTo({ frame: f.id, box });
  };
  const frameAt = (d: DesignDoc, x: number, y: number) => [...d.frames].reverse().find((f) => pageOf(d, f) === page && x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h) ?? null;
  return {
    showBox, fit, zoomToSelection, zoomTo, fitNext, shownPage, toWorld, measureAt, frameAt,
  };
}

export type WithZoom = WithDesignFile & ReturnType<typeof useZoom>;
