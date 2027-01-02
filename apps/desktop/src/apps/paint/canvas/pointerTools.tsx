/** What pressing, moving and letting go does with each tool. */
import type { PointerEvent as ReactPointerEvent } from 'react';
import { type BrushSettings, brushById, type Dab, dabsAlong, withRecent } from '../paint-doc';
import { loadBrush, widthAt, beginMedia, runMedia } from '../paint-brush';
import { LINE_HEIGHT } from '../paint-text';
import { modeOf, dragHandle, turnTo } from '../paint-select';
import { healStroke } from '../paint-heal';
import { dragShape, HOLD_SLOP, quickShape, HOLD_MS } from '../paint-quickshape';
import { evened, isFull, SHAPE_KINDS, shapeReach } from '../paint-shape';
import { pointsIn, guidesOf, PICK_AFTER, nearestGuide, onGuide } from '../paint-perspective';
import { blankCanvas } from '../usePaint';
import { HANDLE_REACH, LIQUIFY_REPEAT, SMUDGE_SPACING } from './parts';
import type { WithMovingPieces } from './movingPieces';
import type { Later } from './later';

export function pointerTools(w: WithMovingPieces, later: Later) {
  const {
    playing, shownTool, paint, pan, viewRef, toPicture, lift, grabAt, grab, betweenDot, bending, persp, open, vpDrag,
    pick, draft, shape, wandAt, bucketAt, typingRef, commitTyping, textAt, setTyping, textStyle, brush, layer, selRef,
    usable, textDrag, redraw, beginLift, onMask, grad, cloneFrom, cloneOffset, size, liquifyMode, stroke, stamp,
    symmetry, repeats, mark, quick, strokeSeed, pointer, unturn, setView, setPerspState, place, hintFor, grabHint, setGrabHint,
    fillGradient, lineTo, drawShape, holding, stopHolding, setPersp, commitLift, finishDraft, setBrush, commitOver,
    boxArea, whole, painted, cloned, linesOf,
  } = w;
  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const { filt, repaint } = later;
    if (filt || repaint) return;
    // Playing: a press stops it, on the frame it is on.
    if (playing && e.button === 0 && shownTool !== 'hand') { paint.play(false); return; }
    if (e.button === 1 || (e.button === 0 && shownTool === 'hand')) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      pan.current = { x: e.clientX, y: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y };
      return;
    }
    if (e.button !== 0) return;
    const p = toPicture(e);
    const L = lift.current;
    if (L) {
      const h = grabAt(p.sx, p.sy)!;
      e.currentTarget.setPointerCapture(e.pointerId);
      grab.current = { ...h, from: { x: p.x, y: p.y }, start: L.t, transient: false };
      return;
    }
    if (paint.between) {
      // A press on one of the in-between drawings' dots bends their path.
      const i = betweenDot(p.sx, p.sy);
      if (i) { e.currentTarget.setPointerCapture(e.pointerId); bending.current = i; return; }
    }
    if ((shownTool === 'brush' || shownTool === 'eraser') && persp.kind !== 'off') {
      // A press on a vanishing point drags it instead of painting.
      const v = viewRef.current;
      const pts = pointsIn(persp, open.width, open.height);
      const index = pts.findIndex((q) => Math.hypot(v.x + q.x * v.zoom - p.sx, v.y + q.y * v.zoom - p.sy) <= HANDLE_REACH);
      if (index >= 0) {
        e.currentTarget.setPointerCapture(e.pointerId);
        vpDrag.current = { index, points: [...persp.points] };
        return;
      }
    }
    if (shownTool === 'picker') { pick(p.x, p.y); return; }
    const mode = modeOf(e.shiftKey, e.altKey);
    if (shownTool === 'select') {
      e.currentTarget.setPointerCapture(e.pointerId);
      draft.current = { shape, points: [[p.x, p.y]], mode };
      return;
    }
    if (shownTool === 'wand') { wandAt(p.x, p.y, mode); return; }
    if (shownTool === 'bucket') { bucketAt(p.x, p.y); return; }
    if (shownTool === 'text') {
      if (typingRef.current) { commitTyping(); return; }
      const hit = textAt(p.x, p.y);
      if (hit?.text) {
        if (hit.locked) { paint.setMessage(`${hit.name} is locked.`); return; }
        paint.setCurrent(hit.id); paint.setEditMask(false);
        setTyping({ id: hit.id, spec: hit.text });
      } else {
        setTyping({ id: null, spec: { ...textStyle, text: '', color: brush.color, x: Math.round(p.x), y: Math.round(p.y - (textStyle.size * LINE_HEIGHT) / 2) } });
      }
      return;
    }
    if (shownTool === 'move' && layer?.text && !selRef.current) {
      // A text layer moves as words: where its box is changes, and it stays text.
      if (!layer.visible || layer.locked) { usable(layer); return; }
      e.currentTarget.setPointerCapture(e.pointerId);
      textDrag.current = { id: layer.id, start: layer.text, spec: layer.text, from: { x: p.x, y: p.y } };
      redraw();
      return;
    }
    if (shownTool === 'move') {
      const M = beginLift('Move');
      if (!M) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      grab.current = { kind: 'move', hx: 0, hy: 0, from: { x: p.x, y: p.y }, start: M.t, transient: true };
      return;
    }
    // On a frame the row has no drawing for, painting starts one.
    const on = shownTool === 'brush' || shownTool === 'gradient' || shownTool === 'shape' ? paint.layerToPaint() : layer;
    if (!usable(on)) return;
    const masking = onMask && on === layer;
    if (shownTool === 'gradient' || shownTool === 'shape') {
      e.currentTarget.setPointerCapture(e.pointerId);
      grad.current = { layer: on, canvas: blankCanvas(open.width, open.height), a: { x: p.x, y: p.y }, b: { x: p.x, y: p.y }, alpha: brush.opacity / 100, erase: masking, onMask: masking, ...(shownTool === 'shape' ? { shape: mark.kind } : {}) };
      redraw();
      return;
    }
    let clone: { from: HTMLCanvasElement; dx: number; dy: number } | undefined;
    if (shownTool === 'clone') {
      if (e.altKey) { cloneFrom.current = { x: p.x, y: p.y }; cloneOffset.current = null; redraw(); return; }
      if (!cloneFrom.current) { paint.setMessage('Alt-click where to copy from first.'); return; }
      // The offset is set by the first stroke after Alt-click and kept, so strokes line up with each other.
      if (!cloneOffset.current) cloneOffset.current = { dx: p.x - cloneFrom.current.x, dy: p.y - cloneFrom.current.y };
      const from = blankCanvas(open.width, open.height);
      from.getContext('2d')!.drawImage(on.canvas, 0, 0);
      clone = { from, ...cloneOffset.current };
    }
    const heal = shownTool === 'heal';
    if (heal && (masking || on.adjust)) { paint.setMessage('The healing brush works on a layer\'s own pixels: pick a picture layer.'); return; }
    const liquifying = shownTool === 'liquify';
    const smudging = shownTool === 'smudge' || liquifying;
    if (smudging && (masking || on.adjust)) { paint.setMessage(`${liquifying ? 'Liquify' : 'Smudge'} works on a layer's own pixels: pick a picture layer.`); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    const pen = e.pointerType === 'pen';
    const eraser = shownTool === 'eraser';
    // On a mask the brush hides (takes the mask away) and the eraser shows again (puts it back).
    const erase = masking ? !eraser : eraser;
    // The eraser is a firm round brush of its own size; the brush is the preset as changed.
    // With the Pixel brush the eraser takes whole pixels too.
    const settings: BrushSettings = eraser ? (brush.pixel ? brushById('pixel') : { ...brushById('round'), hardness: 80, opacity: 100, flow: 100, pressureOpacity: false, stabiliser: brush.stabiliser }) : brush;
    // The healing brush shows where it has been in grey; the healing is done when it is lifted.
    const loaded = loadBrush(settings, masking ? '#000000' : heal ? '#7c8594' : brush.color, erase);
    const pressure = pen ? e.pressure : 1;
    const first: Dab = { x: p.x, y: p.y, width: widthAt(settings, size, pressure, pen), pressure };
    const s = { layer: on, canvas: blankCanvas(open.width, open.height), last: first, carry: 0, bounds: { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, erase, brush: loaded, alpha: settings.opacity / 100, pen, size, raw: first, onMask: clone || heal ? false : masking, ...(clone ? { clone, erase: false } : {}), ...(heal ? { heal, erase: false, alpha: 0.55 } : {}) };
    if (smudging) {
      const data = on.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height);
      const sel = selRef.current;
      const inside = sel ? sel.mask.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height).data : null;
      // Dabs close together, so the colour is pulled smoothly; the brush's opacity is how strongly it pulls.
      // Liquify's strength is the brush's opacity too; Alt turns a twirl the other way.
      const L = liquifying ? { mode: liquifyMode, from: null as { x: number; y: number } | null, reverse: e.altKey, timer: 0 } : undefined;
      Object.assign(s, { erase: false, alpha: 1, smudge: { data, before: data.data.slice(), carried: null, R: Math.ceil(widthAt(settings, size, 1, false) / 2), hardness: settings.hardness, strength: Math.min(L ? 1 : 0.95, settings.opacity / 100), inside, ...(L ? { liquify: L } : {}) } });
      if (L) {
        if (L.mode !== 'push') L.timer = window.setInterval(() => { const now = stroke.current; if (now?.smudge?.liquify === L) { stamp(now, [now.last]); redraw(); } }, LIQUIFY_REPEAT);
      }
    }
    if ((shownTool === 'brush' || shownTool === 'eraser') && symmetry !== 'off') Object.assign(s, { sym: symmetry });
    if ((shownTool === 'brush' || shownTool === 'eraser') && repeats) Object.assign(s, { repeats });
    if ((shownTool === 'brush' || shownTool === 'eraser') && quick && !(persp.kind !== 'off' && persp.snap)) Object.assign(s, { path: [{ x: p.x, y: p.y }] });
    if ((shownTool === 'brush' || shownTool === 'eraser') && persp.kind !== 'off' && persp.snap) Object.assign(s, { persp: { from: { x: p.x, y: p.y }, guides: guidesOf(persp, open.width, open.height), guide: null } });
    if (!smudging && !clone && !heal) {
      // Real paint picks up the layer's own colors as it goes; on a mask there are none.
      const under = settings.media?.medium === 'oil' && settings.media.mix > 0 && !masking ? on.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height).data : null;
      const media = beginMedia(settings, masking ? '#000000' : brush.color, open.width, open.height, under, ++strokeSeed.current, repeats);
      if (media) Object.assign(s, { media });
    }
    // The line as it goes, for a drawing's own record of what it is made of; inside a selection or over the edges it is cut, so not then.
    if (!smudging && !clone && !heal && !masking && !selRef.current && !repeats) Object.assign(s, { trail: [[first.x, first.y, first.width, pressure]] });
    stroke.current = s;
    const along0 = dabsAlong(first, first, 0, smudging ? Math.min(settings.spacing, SMUDGE_SPACING) : settings.spacing);
    stamp(s, along0.dabs);
    s.carry = along0.carry;
    redraw();
  };
  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = toPicture(e);
    pointer.current = { x: p.sx, y: p.sy };
    if (pan.current) {
      const start = pan.current;
      const [dx, dy] = unturn(e.clientX - start.x, e.clientY - start.y);
      setView((v) => ({ ...v, x: start.vx + dx, y: start.vy + dy }));
      return;
    }
    if (bending.current) { paint.bendBetween(bending.current, [p.x, p.y]); return; }
    const VP = vpDrag.current;
    if (VP) {
      VP.points[VP.index] = { x: p.x / open.width, y: p.y / open.height };
      setPerspState((was) => ({ ...was, points: [...VP.points] }));
      return;
    }
    const TD = textDrag.current;
    if (TD) { TD.spec = { ...TD.start, x: Math.round(TD.start.x + p.x - TD.from.x), y: Math.round(TD.start.y + p.y - TD.from.y) }; redraw(); return; }
    const held = grab.current, L = lift.current;
    if (held && L) {
      if (held.kind === 'move') place({ ...held.start, x: held.start.x + p.x - held.from.x, y: held.start.y + p.y - held.from.y });
      else if (held.kind === 'scale') place(dragHandle(L.t, L.src.w, L.src.h, held.hx, held.hy, p.x, p.y, e.shiftKey));
      else place({ ...L.t, angle: turnTo(held.start, held.start.angle, held.from, p, e.shiftKey) });
      return;
    }
    if (L) { const hint = hintFor(grabAt(p.sx, p.sy)); if (hint !== grabHint) setGrabHint(hint); }
    const d = draft.current;
    if (d) {
      if (d.shape === 'lasso') { const q = d.points[d.points.length - 1]!; if (Math.hypot(q[0] - p.x, q[1] - p.y) * viewRef.current.zoom >= 2) d.points.push([p.x, p.y]); }
      else d.points = [d.points[0]!, [p.x, p.y]];
      redraw();
      return;
    }
    const G = grad.current;
    if (G) { G.b = G.shape && e.shiftKey ? evened(G.shape, G.a, p) : { x: p.x, y: p.y }; fillGradient(G); redraw(); return; }
    const s = stroke.current;
    if (s) {
      // Every point the pen gave since the last frame, not only the last, so fast curves stay round.
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const ev of events.length ? events : [e.nativeEvent]) {
        let q: { x: number; y: number } = toPicture(ev);
        const P = s.persp;
        if (P) {
          // The stroke keeps to the guide nearest the way it first went, picked once it has moved a little.
          if (!P.guide && Math.hypot(q.x - P.from.x, q.y - P.from.y) * viewRef.current.zoom >= PICK_AFTER) P.guide = nearestGuide(P.guides, P.from, q);
          if (!P.guide) continue;
          q = onGuide(P.guide, P.from, q);
        }
        if (s.shape) { s.shape = dragShape(s.shape, q, e.shiftKey); continue; }
        const pressure = s.pen ? ev.pressure : 1;
        s.raw = { x: q.x, y: q.y, width: widthAt(s.brush.settings, s.size, pressure, s.pen), pressure };
        s.path?.push({ x: q.x, y: q.y });
        lineTo(s, s.raw);
      }
      if (s.shape) drawShape(s);
      else if (s.path) {
        // The wait starts again each time the pen moves more than a little.
        const H = holding.current;
        if (!H || Math.hypot(p.sx - H.sx, p.sy - H.sy) > HOLD_SLOP) {
          stopHolding();
          holding.current = { sx: p.sx, sy: p.sy, timer: window.setTimeout(() => {
            holding.current = null;
            const now = stroke.current;
            if (!now?.path || now.shape) return;
            const shape = quickShape(now.path, 12 / viewRef.current.zoom);
            if (shape) { now.shape = shape; drawShape(now); }
          }, HOLD_MS) };
        }
      }
    }
    redraw();
  };
  const onUp = () => {
    pan.current = null;
    if (bending.current) { bending.current = 0; return; }
    if (vpDrag.current) { vpDrag.current = null; setPersp(persp); redraw(); return; }
    const TD = textDrag.current;
    if (TD) {
      textDrag.current = null;
      if (TD.spec.x !== TD.start.x || TD.spec.y !== TD.start.y) paint.setTextLayer(TD.id, TD.spec, 'Move text');
      redraw();
      return;
    }
    const held = grab.current;
    if (held) { grab.current = null; if (held.transient) commitLift(); return; }
    if (draft.current) { finishDraft(); return; }
    const G = grad.current;
    if (G) {
      grad.current = null;
      if (Math.hypot(G.b.x - G.a.x, G.b.y - G.a.y) < 1) { redraw(); return; }
      setBrush({ recent: withRecent(brush.recent, brush.color) });
      const label = G.shape ? SHAPE_KINDS.find((k) => k.value === G.shape)!.label : 'Gradient';
      // On a photo, a screenshot or the paper a shape gets a layer of its own, to move or take away; the next ones join it.
      if (G.shape && !G.onMask && !G.layer.cel && isFull(G.layer.canvas)) {
        const over = blankCanvas(open.width, open.height), og = over.getContext('2d')!;
        og.globalAlpha = G.alpha; og.drawImage(G.canvas, 0, 0);
        if (!paint.addLayerFrom(over, 'Shapes', label, undefined, true)) redraw();
        return;
      }
      const reach = shapeReach(size);
      const area = selRef.current ? boxArea(selRef.current.bounds) : G.shape && !repeats ? { x0: Math.min(G.a.x, G.b.x) - reach, y0: Math.min(G.a.y, G.b.y) - reach, x1: Math.max(G.a.x, G.b.x) + reach, y1: Math.max(G.a.y, G.b.y) + reach } : whole();
      commitOver(G.layer, G.canvas, G.alpha, G.erase, area, label, G.onMask);
      return;
    }
    const s = stroke.current;
    if (!s) return;
    stopHolding();
    if (s.smudge?.liquify) window.clearInterval(s.smudge.liquify.timer);
    // The stabilised line catches up with the pen where it was lifted (a QuickShape is already where it should be).
    if (s.brush.settings.stabiliser > 0 && !s.shape) lineTo(s, s.raw, true);
    if (s.media) { const b = runMedia(s.canvas.getContext('2d')!, s.media, s.brush.settings, null); if (b) painted(s, b); }
    stroke.current = null;
    if (s.clone) { commitOver(s.layer, cloned(s.canvas, s.clone), s.alpha, false, s.bounds, 'Clone'); return; }
    if (s.smudge) {
      if (!(s.bounds.x1 > s.bounds.x0)) { redraw(); return; }
      const { x0, y0 } = s.bounds, w = s.bounds.x1 - x0, h = s.bounds.y1 - y0, W0 = open.width;
      const before = new ImageData(w, h), after = new ImageData(w, h);
      for (let y = 0; y < h; y++) {
        const from = ((y0 + y) * W0 + x0) * 4;
        before.data.set(s.smudge.before.subarray(from, from + w * 4), y * w * 4);
        after.data.set(s.smudge.data.data.subarray(from, from + w * 4), y * w * 4);
      }
      paint.recordPixels(s.layer, x0, y0, before, after, s.smudge.liquify ? 'Liquify' : 'Smudge');
      return;
    }
    if (s.heal) {
      const W0 = open.width, H0 = open.height;
      const done = healStroke(s.layer.canvas.getContext('2d')!.getImageData(0, 0, W0, H0).data, W0, H0, s.canvas.getContext('2d')!.getImageData(0, 0, W0, H0).data, s.bounds);
      if (!done) { paint.setMessage('There was nothing nearby to heal from.'); redraw(); return; }
      const g = s.layer.canvas.getContext('2d')!;
      const before = g.getImageData(done.x, done.y, done.w, done.h);
      const after = new ImageData(done.pixels, done.w, done.h);
      g.putImageData(after, done.x, done.y);
      paint.recordPixels(s.layer, done.x, done.y, before, after, 'Heal');
      return;
    }
    if (!s.erase && !s.onMask) setBrush({ recent: withRecent(brush.recent, brush.color) });
    commitOver(s.layer, s.canvas, s.alpha, s.erase, s.bounds, s.onMask ? (s.erase ? 'Hide' : 'Show') : s.erase ? 'Erase' : 'Paint', s.onMask, (was) => (s.trail ? [...was, ...linesOf(s)] : null));
  };
  return {
    onDown, onMove, onUp,
  };
}

export type WithPointerTools = WithMovingPieces & ReturnType<typeof pointerTools>;
