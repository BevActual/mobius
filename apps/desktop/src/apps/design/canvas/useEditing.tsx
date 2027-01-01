/** Everything done to what is chosen: copy, paste, order, line up, group, combine and mask, and the keys for it. */
import { useCallback, useRef, useEffect } from 'react';
import { detach, type DesignNode, freshId, type DesignDoc, type DesignFrame, nextFramePlace, moveLayer, groupLayers, groupChain, membersOf, ungroup, stackLayers } from '../design-format';
import { type AlignHow, alignBoxes, unturn, distributeBoxes } from '../design-view';
import { fitPath, type PathPoint, type BoolOp, outlined, BOOL_NAME, movePathPoint } from '../design-path';
import { onFindKey } from '../../../ui/find-box';
import { type Look, lookOf, pasteLook, matchingLayers } from '../design-look';
import { findNode, type Drag, placedPoints, canPick, TOOL_KEYS } from './parts';
import { eyeDropper } from './inspector';
import type { WithPlacing } from './usePlacing';
import type { Later } from './later';

export function useEditing(w: WithPlacing, later: Later) {
  const {
    change, selected, setSelected, one, doc, setNotice, shownFrames, copied, moving, setMoving, pen, setPen, setTool,
    setFindOpen, history, pickFile, setRulers, setShowGrids, pointsOf, setPointsOf, zoomTo, zoom, fit, zoomToSelection,
    setSpace, tool, setEditing, setRenaming,
  } = w;
  const remove = useCallback(() => change((d) => {
    // Copies of a component being deleted stay as they look, as plain layers.
    for (const f of d.frames) if (f.component && selected.includes(f.id)) for (const g of d.frames) for (const c of [...g.children]) if (c.type === 'instance' && c.of === f.id && !selected.includes(c.id)) detach(d, c.id);
    d.frames = d.frames.filter((f) => !selected.includes(f.id));
    for (const f of d.frames) f.children = f.children.filter((c) => !selected.includes(c.id));
    setSelected([]);
  }), [change, selected]);
  const nudge = useCallback((dx: number, dy: number) => change((d) => { for (const id of selected) { const at = findNode(d, id); const t = at?.node ?? at?.frame; if (t) { t.x += dx; t.y += dy; } } }), [change, selected]);
  /** Layers copied into the frame they came from (or the one picked), each a little down and right. */
  const pasteNodes = useCallback((from: { frame: string; nodes: DesignNode[] }, offset: number) => change((d) => {
    const target = findNode(d, one)?.frame ?? d.frames.find((f) => f.id === from.frame) ?? d.frames[0];
    if (!target) return;
    const ids: string[] = [];
    for (const n of from.nodes) {
      const id = freshId(d, 'n');
      target.children.push({ ...structuredClone(n), id, name: n.name, x: n.x + offset, y: n.y + offset });
      ids.push(id);
    }
    setSelected(ids);
  }), [change, one]);
  const pickedNodes = (d: DesignDoc) => selected.map((id) => findNode(d, id)).filter((a): a is { frame: DesignFrame; node: DesignNode } => a?.node != null);
  const duplicate = useCallback(() => {
    if (!doc) return;
    const nodes = pickedNodes(doc);
    if (nodes.length > 0) { pasteNodes({ frame: nodes[0]!.frame.id, nodes: nodes.map((a) => a.node) }, 16); return; }
    change((d) => {
      const ids: string[] = [];
      for (const id of selected) {
        const f = d.frames.find((x) => x.id === id);
        if (!f) continue;
        const copy = structuredClone(f);
        copy.id = freshId(d, 'f');
        copy.name = `${f.name} copy`;
        Object.assign(copy, nextFramePlace(d));
        copy.children = copy.children.map((c) => ({ ...c, id: `${copy.id}-${c.id}` }));
        d.frames.push(copy);
        ids.push(copy.id);
      }
      setSelected(ids);
    });
  }, [doc, selected, change, pasteNodes]); // eslint-disable-line react-hooks/exhaustive-deps
  const arrange = (by: 1 | -1 | 'front' | 'back') => change((d) => {
    for (const a of pickedNodes(d)) {
      const list = a.frame.children;
      const i = list.indexOf(a.node);
      list.splice(i, 1);
      const to = by === 'front' ? list.length : by === 'back' ? 0 : Math.max(0, Math.min(list.length, i + by));
      list.splice(to, 0, a.node);
    }
  });
  /** Copy properties: the look of the one layer picked, kept for Paste properties. */
  const look = useRef<Look | null>(null);
  const copyLook = () => {
    const n = doc && one ? findNode(doc, one)?.node : null;
    if (!n || n.type === 'instance') { setNotice('Pick one layer to copy its look from.'); return; }
    look.current = lookOf(n);
    setNotice(`Copied the look of ${n.name}. Ctrl+Alt+V puts it on other layers.`);
  };
  const pasteLookPicked = () => {
    const l = look.current;
    if (!l || selected.length === 0) return;
    change((d) => { for (const a of pickedNodes(d)) pasteLook(a.node, l); });
  };
  /** Select matching layers: every layer on this page that looks like the one picked. */
  const selectMatching = () => {
    const n = doc && one ? findNode(doc, one)?.node : null;
    if (!n) return;
    setSelected(matchingLayers(n, shownFrames.flatMap((f) => f.children)));
  };
  const copyPicked = () => {
    const nodes = doc ? pickedNodes(doc) : [];
    if (nodes.length) copied.current = { frame: nodes[0]!.frame.id, nodes: structuredClone(nodes.map((a) => a.node)) };
    return nodes.length > 0;
  };
  /** Hide or lock the picked layers; if every one already is, show or unlock them all. */
  const toggle = (flag: 'hidden' | 'locked', ids = selected) => change((d) => {
    const nodes = ids.map((id) => findNode(d, id)?.node).filter((n): n is DesignNode => n != null);
    const on = !nodes.every((n) => n[flag]);
    for (const n of nodes) { if (on) n[flag] = true; else delete n[flag]; }
  });
  const dropLayer = () => {
    const m = moving;
    setMoving(null);
    if (!m?.target || !m.place || m.target === m.id) return;
    change((d) => { moveLayer(d, m.id, m.target!, m.place!); });
  };
  const line = (how: AlignHow) => change((d) => {
    const nodes = pickedNodes(d);
    if (nodes.length === 1) { const [a] = nodes; Object.assign(a!.node, alignBoxes([a!.node], how, { x: 0, y: 0, w: a!.frame.w, h: a!.frame.h })[0]); return; }
    const places = alignBoxes(nodes.map((a) => a.node), how);
    nodes.forEach((a, i) => Object.assign(a.node, places[i]));
  });
  /** Ctrl+G: the picked layers of one frame become a group. */
  const groupPicked = () => {
    if (!doc || pickedNodes(doc).length === 0) return;
    let made: string | null = null;
    change((d) => { made = groupLayers(d, pickedNodes(d).map((a) => a.node.id)); });
    if (made) setSelected(pickedNodes(doc).map((a) => a.node.id));
  };
  /** The group the picked layers make up, when they are exactly one group's layers. */
  const pickedGroup = (d: DesignDoc): string | null => {
    const nodes = pickedNodes(d);
    const f = nodes[0]?.frame;
    if (!f || nodes.some((a) => a.frame !== f)) return null;
    const ids = new Set(nodes.map((a) => a.node.id));
    // The outermost group made of exactly these layers.
    return groupChain(f, nodes[0]!.node.group).reverse().find((g) => { const m = membersOf(f, g); return m.length === ids.size && m.every((c) => ids.has(c.id)); }) ?? null;
  };
  /** Ctrl+Shift+G: the picked group's layers stay picked, no longer grouped. */
  const ungroupPicked = () => {
    const g = doc && pickedGroup(doc);
    if (g) change((d) => { ungroup(d, g); });
  };
  /**
   * Shift+A: auto layout on (a column, as Figma starts a stack) or off, on the picked frame or the picked group; on
   * picked layers that are not one group, they become one with auto layout, in a box that hugs them.
   */
  const toggleLayout = () => {
    if (doc && pickedNodes(doc).length > 0) {
      const g = pickedGroup(doc);
      const f = pickedNodes(doc)[0]!.frame;
      const had = g ? f.groups?.find((x) => x.id === g) : undefined;
      if (had?.layout) { change((d) => { const x = d.frames.find((y) => y.id === f.id)?.groups?.find((y) => y.id === g); if (x) delete x.layout; }); return; }
      if (had?.op) return;
      // The box drawn behind them is picked with them.
      let ids: string[] = [];
      change((d) => {
        const made = stackLayers(d, pickedNodes(d).map((a) => a.node.id));
        const x = made ? d.frames.find((y) => y.groups?.some((z) => z.id === made)) : undefined;
        if (x && made) ids = membersOf(x, made).map((c) => c.id);
      });
      if (ids.length) setSelected(ids);
      return;
    }
    const f = doc && one ? doc.frames.find((x) => x.id === one) : null;
    if (!f) return;
    change((d) => { const x = d.frames.find((y) => y.id === f.id)!; if (x.layout) delete x.layout; else x.layout = { dir: 'column', gap: 16, pad: 24, align: 'start' }; });
  };
  /** The pen's path becomes a layer: closed (filled) when it ended on its first point, open (a stroke) otherwise. */
  const finishPen = (closed: boolean) => {
    const p = pen;
    setPen(null);
    setTool('move');
    if (!p || p.points.length < 2) return;
    change((d) => {
      const f = d.frames.find((x) => x.id === p.frame);
      if (!f) return;
      const fit = fitPath(p.points.map((q) => q.map((v, i) => v - (i % 2 === 0 ? f.x : f.y)) as PathPoint));
      const id = freshId(d, 'n');
      f.children.push({ id, type: 'path', name: 'Path', ...fit, ...(closed ? { closed: true } : {}), fill: closed ? '#d9d9de' : 'transparent', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: '#1d1d1f', strokeWidth: closed ? 0 : 2 });
      setSelected([id]);
    });
  };
  /** Ctrl+Alt+U, S, I or X: the picked shapes become one boolean group (or the picked boolean group changes how). */
  const boolPicked = (op: BoolOp) => {
    if (!doc) return;
    const nodes = pickedNodes(doc);
    if (nodes.length < 2 || !nodes.every((a) => outlined(a.node.type) && a.frame.id === nodes[0]!.frame.id)) return;
    const was = pickedGroup(doc);
    const ids = nodes.map((a) => a.node.id);
    change((d) => {
      const g = was ?? groupLayers(d, ids);
      const f = d.frames.find((x) => x.groups?.some((y) => y.id === g));
      const group = f?.groups?.find((y) => y.id === g);
      if (!group) return;
      if (!was || /^(Group|Union|Subtract|Intersect|Exclude)( \d+)?$/.test(group.name)) group.name = BOOL_NAME[op];
      group.op = op;
    });
    setSelected(ids);
  };
  /**
   * Ctrl+Alt+M: the picked layers become a mask group, the back-most of them (a shape) clipping the rest, as Figma's
   * Use as mask; on a mask group, the mask comes off and the group stays.
   */
  const maskPicked = () => {
    if (!doc) return;
    const nodes = pickedNodes(doc);
    const f = nodes[0]?.frame;
    if (!f || nodes.some((a) => a.frame !== f)) return;
    const was = pickedGroup(doc);
    const g = was ? f.groups?.find((x) => x.id === was) : undefined;
    if (g?.mask) { change((d) => { const x = d.frames.find((y) => y.id === f.id)?.groups?.find((y) => y.id === was); if (x) delete x.mask; }); return; }
    if (nodes.length < 2) return;
    const back = f.children.find((c) => nodes.some((a) => a.node.id === c.id));
    if (!back || !outlined(back.type)) { setNotice('The back-most picked layer becomes the mask, so it needs to be a rectangle, ellipse or path.'); return; }
    const ids = nodes.map((a) => a.node.id);
    change((d) => {
      const gid = was && !g?.op ? was : groupLayers(d, ids);
      const x = d.frames.find((y) => y.groups?.some((z) => z.id === gid))?.groups?.find((z) => z.id === gid);
      if (!x) return;
      delete x.op;
      x.mask = true;
      if (/^Group( \d+)?$/.test(x.name)) x.name = 'Mask';
    });
    setSelected(ids);
  };
  /** A point (or one of its handles) of a path, moved: the path's box is fitted around its points again. */
  const movePoint = (d: Extract<Drag, { kind: 'point' }>) => change((doc2) => {
    const n = findNode(doc2, d.id)?.node;
    if (!n || n.type !== 'path' || !n.points) return;
    // A point moved by hand makes it a plain path: its sides can no longer be redrawn from a count.
    delete n.shape;
    const [dx, dy] = unturn(n.rotate, d.dx, d.dy);
    const next = fitPath(movePathPoint(placedPoints(n), d.i, d.part, dx, dy));
    // A turned path keeps its turn about its old middle: the new box is placed so nothing else moves on the canvas.
    if (n.rotate) {
      const a = (n.rotate * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
      const cx = next.x + next.w / 2 - (n.x + n.w / 2), cy = next.y + next.h / 2 - (n.y + n.h / 2);
      next.x = Math.round((next.x + cx * cos - cy * sin - cx) * 100) / 100;
      next.y = Math.round((next.y + cx * sin + cy * cos - cy) * 100) / 100;
    }
    Object.assign(n, next);
  });
  const spread = (axis: 'x' | 'y') => change((d) => {
    const nodes = pickedNodes(d);
    const places = distributeBoxes(nodes.map((a) => a.node), axis);
    nodes.forEach((a, i) => Object.assign(a.node, places[i]));
  });

  // Ctrl+F finds words in the design's layers, wherever the keyboard is in the app.
  const canFind = !!doc;
  useEffect(() => (canFind ? onFindKey(() => document.querySelector('.design-page'), () => setFindOpen(true)) : undefined), [canFind]);
  useEffect(() => {
    const { createComponent, present, dropColour } = later;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (!t?.closest('.design-page, .design-inspector') && t !== document.body) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && (key === 'z' || key === 'y')) { e.preventDefault(); if (key === 'y' || e.shiftKey) history.redo(); else history.undo(); return; }
      if (mod && e.altKey && key === 'a') { e.preventDefault(); selectMatching(); return; }
      if (mod && e.altKey && key === 'c') { e.preventDefault(); copyLook(); return; }
      if (mod && e.altKey && key === 'v') { e.preventDefault(); pasteLookPicked(); return; }
      if (mod && key === 'a' && doc) { e.preventDefault(); const f = findNode(doc, selected[0] ?? null)?.frame ?? shownFrames[0]; setSelected(f ? f.children.filter(canPick).map((c) => c.id) : []); return; }
      if (mod && e.altKey && key === 'k') { e.preventDefault(); createComponent(); return; }
      if (mod && e.altKey && e.key === 'Enter') { e.preventDefault(); present(); return; }
      if (mod && e.shiftKey && key === 'k') { e.preventDefault(); pickFile.current?.click(); return; }
      if (mod && e.shiftKey && (key === 'h' || key === 'l')) { e.preventDefault(); toggle(key === 'h' ? 'hidden' : 'locked'); return; }
      if (mod && key === 'd') { e.preventDefault(); duplicate(); return; }
      if (mod && key === 'g') { e.preventDefault(); if (e.shiftKey) ungroupPicked(); else groupPicked(); return; }
      if (!mod && e.shiftKey && key === 'a') { e.preventDefault(); toggleLayout(); return; }
      if (!mod && e.shiftKey && !e.altKey && key === 'r') { e.preventDefault(); setRulers((r) => !r); return; }
      if (mod && e.shiftKey && e.code === 'Digit4') { e.preventDefault(); setShowGrids((g) => !g); return; }
      if (mod && e.altKey && key === 'm') { e.preventDefault(); maskPicked(); return; }
      if (mod && e.altKey && (key === 'u' || key === 's' || key === 'i' || key === 'x')) { e.preventDefault(); boolPicked(({ u: 'union', s: 'subtract', i: 'intersect', x: 'exclude' } as const)[key]); return; }
      if (pen && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); finishPen(false); return; }
      if (pen && (e.key === 'Backspace' || e.key === 'Delete')) { e.preventDefault(); setPen(pen.points.length > 1 ? { ...pen, points: pen.points.slice(0, -1) } : null); return; }
      if (pointsOf && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); setPointsOf(null); return; }
      if (mod && key === 'c') { if (copyPicked()) e.preventDefault(); return; }
      if (mod && key === 'x') { if (copyPicked()) { e.preventDefault(); remove(); } return; }
      if (mod && key === 'v' && copied.current) { e.preventDefault(); pasteNodes(copied.current, 16); return; }
      if (mod && (e.key === ']' || e.key === '[')) { e.preventDefault(); arrange(e.key === ']' ? (e.altKey ? 'front' : 1) : (e.altKey ? 'back' : -1)); return; }
      if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoomTo(zoom * 1.25); return; }
      if (mod && e.key === '-') { e.preventDefault(); zoomTo(zoom * 0.8); return; }
      if (e.shiftKey && e.code === 'Digit1') { e.preventDefault(); fit(); return; }
      if (e.shiftKey && e.code === 'Digit2') { e.preventDefault(); zoomToSelection(); return; }
      if (e.shiftKey && e.code === 'Digit0') { e.preventDefault(); zoomTo(1); return; }
      if (e.key === ' ' && !e.repeat) { setSpace(true); e.preventDefault(); return; }
      if (!mod && !e.altKey && !e.shiftKey && key === 'i' && selected.length > 0 && eyeDropper()) { e.preventDefault(); dropColour(); return; }
      if (!mod && !e.altKey && TOOL_KEYS[key] && !e.shiftKey) { e.preventDefault(); if (pen) finishPen(false); setTool(TOOL_KEYS[key]!); return; }
      if (e.key === 'Escape') { if (tool !== 'move') setTool('move'); else setSelected([]); return; }
      if (selected.length === 0) return;
      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'Enter' && one && doc && findNode(doc, one)?.node?.type === 'text') { e.preventDefault(); setEditing(one); }
      if (e.key === 'Enter' && one && doc && findNode(doc, one)?.node?.type === 'path') { e.preventDefault(); setPointsOf(one); }
      if (e.key === 'F2' && one) { e.preventDefault(); setRenaming(one); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(-step, 0); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); nudge(step, 0); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(0, -step); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(0, step); }
    };
    const onUp = (e: KeyboardEvent) => { if (e.key === ' ') setSpace(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onUp); };
  });
  return {
    remove, pasteNodes, pickedNodes, duplicate, arrange, look, copyLook, pasteLookPicked, selectMatching, copyPicked,
    toggle, dropLayer, line, groupPicked, pickedGroup, ungroupPicked, toggleLayout, finishPen, boolPicked, maskPicked,
    movePoint, spread,
  };
}

export type WithEditing = WithPlacing & ReturnType<typeof useEditing>;
