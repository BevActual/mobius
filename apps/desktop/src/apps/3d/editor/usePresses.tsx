/** What the pointer and the wheel do. */
import { type PointerEvent as ReactPointerEvent, useRef, useEffect, type MouseEvent as ReactMouseEvent } from 'react';
import type { SceneHand } from '../ThreeDBar';
import { type Vec3, pickObject, withGroups, hitObject } from '../scene-format';
import { MAX_SEGMENTS } from '../scene-bevel';
import { eyeOf, FOV } from '../../cad/cad-view';
import { hitTriangles, seenFrom, toSegment, middleOf, pickAfter } from '../scene-edit';
import { toScreen, add3, scale3 } from './modal';
import type { WithMeshCommands } from './meshCommands';
import type { Later } from './later';

export function usePresses(had: WithMeshCommands, later: Later) {
  const {
    editObj, topo, canvas, editMode, world, rayFor, viewCam, viewFov, editing, pickedSet, picked, setPicked,
    startEditModal, baseEditable, doc, geometry, chosen, setChosen, startModal, setModal, modalNow, finishNow, wrap,
    pointer, local, modal, finishModal, setGesture, sculpting, startStroke, hand, loopOf, gesture, setThrough,
    following, setCam, setThing, worldNow, softReach, through, path, placeRing, standing,
  } = had;
  /** What can be pressed on: not the camera the view stands at. */
  const pressable = doc?.objects.filter((o) => o.id !== standing) ?? [];
  /** The corner, edge or face under the pointer that can be seen, or null. */
  const elementAt = (clientX: number, clientY: number): number | null => {
    if (!editObj?.mesh || !topo) return null;
    const r = canvas.current!.getBoundingClientRect();
    const at: [number, number] = [clientX - r.left, clientY - r.top];
    const idx = editObj.mesh.indices;
    if (editMode === 'face') { const hit = hitTriangles(world, idx, rayFor(clientX, clientY)); return hit ? topo.faces[hit.tri] ?? null : null; }
    const eye = eyeOf(viewCam);
    const scr = (p: Vec3) => toScreen(p, viewCam, r.width, r.height, viewFov);
    if (editMode === 'corner') {
      const near = world.map((p, i) => { const q = scr(p); return { i, d: Math.hypot(q[0] - at[0], q[1] - at[1]) }; }).filter((c) => c.d < 12).sort((a, b) => a.d - b.d);
      return near.find((c) => seenFrom(world, idx, eye, world[c.i]!))?.i ?? null;
    }
    const near = topo.edges.map(([a, b], i) => ({ i, d: toSegment(at, scr(world[a]!), scr(world[b]!)) })).filter((c) => c.d < 8).sort((a, b) => a.d - b.d);
    return near.find((c) => { const [a, b] = topo.edges[c.i]!; return seenFrom(world, idx, eye, middleOf([world[a]!, world[b]!])); })?.i ?? null;
  };

  /** Let go anywhere, outside the view too, keeps it; a press that did not move only chooses. */
  const letGoKeeps = (pointerId: number) => {
    canvas.current?.setPointerCapture(pointerId);
    window.addEventListener('pointerup', () => { const m = modalNow.current; if (m?.drag) finishNow.current(Math.hypot(m.x - m.x0, m.y - m.y0) > 3 || m.typed !== ''); }, { once: true });
  };
  /**
   * Move, Turn or Size in the hand: the object pressed on (or, while editing, the corner, edge or face) is chosen and
   * follows the drag until it is let go. False where there is nothing under the pointer: the drag turns the view.
   */
  const grabWith = (kind: Exclude<SceneHand, 'select'>, e: ReactPointerEvent): boolean => {
    if (editing) {
      const at = elementAt(e.clientX, e.clientY);
      if (at === null || !topo) return false;
      const alone = [...pickAfter(topo, new Set<number>(), editMode, at, false)];
      const corners = alone.every((c) => pickedSet.has(c)) ? picked : alone;
      setPicked(corners);
      startEditModal(kind, baseEditable, corners);
    } else {
      const hit = pickObject(pressable, geometry, rayFor(e.clientX, e.clientY));
      if (!hit) return false;
      const ids = chosen.includes(hit.id) ? chosen : withGroups(doc!.objects, [hit.id]);
      setChosen(ids);
      startModal(kind, ids);
    }
    setModal((m) => m && { ...m, drag: true });
    letGoKeeps(e.pointerId);
    return true;
  };

  const press = (e: ReactPointerEvent) => {
    const { thingOf } = later;
    if (!doc) return;
    wrap.current?.focus({ preventScroll: true });
    e.preventDefault();
    pointer.current = local(e.clientX, e.clientY);
    if (modal) { if (!modal.drag) finishModal(e.button === 0); else if (e.button !== 0) finishModal(false); return; }
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey && e.altKey)) { setGesture({ kind: 'pan', x0: e.clientX, y0: e.clientY, cam: viewCam, moved: false }); return; }
    if (e.button !== 0) return;
    if (sculpting && !e.altKey && startStroke(e)) return;
    if (hand !== 'select' && !sculpting && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && grabWith(hand, e)) return;
    if (editing && topo) {
      // In Edit mode a click chooses a corner, edge or face; a drag still turns the view.
      if (e.altKey && editMode === 'edge') {
        const l = loopOf(elementAt(e.clientX, e.clientY));
        if (l) { setPicked(e.shiftKey ? [...new Set([...picked, ...l])] : l); return; }
      }
      const next = pickAfter(topo, pickedSet, editMode, elementAt(e.clientX, e.clientY), e.shiftKey || e.ctrlKey || e.metaKey);
      setGesture({ kind: 'orbit', x0: e.clientX, y0: e.clientY, cam: viewCam, moved: false, corners: [...next] });
      return;
    }
    const hit = pickObject(pressable, geometry, rayFor(e.clientX, e.clientY));
    // A click chooses (Shift or Ctrl adds or takes away); a drag turns the view.
    const ray = rayFor(e.clientX, e.clientY), far = hit?.place && hitObject(hit, geometry(hit), ray);
    setGesture({ kind: 'orbit', x0: e.clientX, y0: e.clientY, cam: viewCam, moved: false, pick: { thing: hit && far ? thingOf(hit, add3(ray.o, scale3(ray.d, far))) : null, id: hit?.id ?? null, add: e.shiftKey || e.ctrlKey || e.metaKey } });
  };
  const docNow = useRef(doc);
  docNow.current = doc;
  const gestureNow = useRef(gesture);
  gestureNow.current = gesture;
  useEffect(() => {
    if (!gesture) return undefined;
    const move = (e: PointerEvent) => {
      const g = gestureNow.current;
      if (!g) return;
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      const moved = g.moved || Math.hypot(dx, dy) > 3;
      if (!moved) return;
      setThrough(null);
      following.current = false;
      if (g.kind === 'orbit') {
        const pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, g.cam.pitch + dy * 0.008));
        setCam({ ...g.cam, yaw: g.cam.yaw - dx * 0.008, pitch });
      } else {
        const h = canvas.current?.clientHeight || 1;
        const per = (2 * g.cam.dist * Math.tan(FOV / 2)) / h;
        const { yaw, pitch } = g.cam;
        const s: Vec3 = [-Math.sin(yaw), Math.cos(yaw), 0];
        const u: Vec3 = [-Math.sin(pitch) * Math.cos(yaw), -Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch)];
        const t = g.cam.target;
        setCam({ ...g.cam, target: [t[0] + (u[0] * dy - s[0] * dx) * per, t[1] + (u[1] * dy - s[1] * dx) * per, t[2] + (u[2] * dy - s[2] * dx) * per] });
      }
      if (!g.moved) setGesture({ ...g, moved: true });
    };
    const up = () => {
      const g = gestureNow.current;
      setGesture(null);
      if (g?.corners && !g.moved) setPicked(g.corners);
      if (g?.pick && !g.moved) {
        const { id, add, thing: pressed } = g.pick;
        setThing(null);
        if (!id) { if (!add) setChosen([]); return; }
        // In a place that is chosen already, a click takes the one tree or stone.
        if (pressed && !add && worldNow.current) setThing(pressed);
        // A click takes the whole group; a double click, or its row at the left, one thing in it.
        const all = withGroups(docNow.current?.objects ?? [], [id]);
        setChosen((c) => (add ? (c.at(-1) === id ? c.filter((x) => !all.includes(x)) : [...c.filter((x) => !all.includes(x)), ...all]) : all));
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    // Started once per gesture; its moves are read from the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gesture?.kind]);
  /** A double click on something in a group chooses it alone. */
  const pressTwice = (e: ReactMouseEvent) => {
    if (!doc || editing || sculpting || modal) return;
    const hit = pickObject(pressable, geometry, rayFor(e.clientX, e.clientY));
    if (hit?.group && !hit.place) setChosen([hit.id]);
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const m = modalNow.current;
    if (m?.kind === 'bevel' && m.remake) {
      // While beveling, the wheel adds or takes away segments, as Blender's.
      const n = Math.max(1, Math.min(MAX_SEGMENTS, (m.segments ?? 1) + (e.deltaY < 0 ? 1 : -1)));
      const next = n === m.segments ? null : m.remake(n);
      if (next) setModal({ ...m, ...next });
      return;
    }
    if (m?.soft) { const reach = m.soft.reach * (e.deltaY < 0 ? 1.12 : 1 / 1.12); softReach.current = reach; setModal({ ...m, soft: { ...m.soft, reach, at: m.soft.of(reach) } }); return; }
    following.current = false;
    if (throughNow.current) { setCam(viewCamNow.current); setThrough(null); }
    setCam((c) => ({ ...c, dist: Math.max(0.2, Math.min(5000, c.dist * Math.exp(e.deltaY * 0.0012))) }));
  };
  const viewCamNow = useRef(viewCam);
  viewCamNow.current = viewCam;
  const throughNow = useRef(through);
  throughNow.current = through;
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  const hover = (e: ReactPointerEvent) => {
    pointer.current = local(e.clientX, e.clientY);
    if (sculpting) placeRing(e.clientX, e.clientY);
    if (modal) setModal({ ...modal, x: pointer.current.x, y: pointer.current.y, snap: e.ctrlKey, free: e.altKey });
  };
  return {
    elementAt, letGoKeeps, press, pressTwice, hover,
  };
}

export type WithPresses = WithMeshCommands & ReturnType<typeof usePresses>;
