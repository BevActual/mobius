/** Starting and ending a move, a turn or a scale, and editing a shape. */
import { useRef } from 'react';
import type { SceneDoc, Vec3, SceneObject } from '../scene-format';
import { posedScene } from '../scene-anim';
import { worldCorners, middleOf, type MeshData } from '../scene-edit';
import { joinedTo } from '../scene-character';
import { softly } from '../scene-cut';
import { patterns } from '../scene-places';
import { type Modal, scale3, add3, applyModal, changePoint, modalChange } from './modal';
import type { WithSceneView } from './useSceneView';

export function startingMoves(had: WithSceneView) {
  const {
    chosen, doc, editing, setNote, falling, frameNo, anim, setPlaying, setFrameNo, pointer, setModal, viewCam, nearTo,
    filming, modal, setPicked, size, asBuilt, viewFov, change, baseEditable, picked, soft, softReach, setEditing,
    setChosen, setSculpting,
  } = had;
  const startModal = (kind: Modal['kind'], ids = chosen, base: SceneDoc | null = doc) => {
    if (editing) { startEditModal(kind); return; }
    if (!base) return;
    const grows = patterns(base);
    if (ids.length && base.objects.every((o) => !ids.includes(o.id) || (o.group && grows.has(o.group)))) { setNote('It stands where it grows. Paint more, rub out, or change how many there are.'); return; }
    // What falls is put where it starts from: the view goes back to the start for it.
    if (falling && frameNo !== anim.start && base.objects.some((o) => (o.falls || o.hangs) && ids.includes(o.id))) { setPlaying(false); setFrameNo(anim.start); base = posedScene(base === doc ? falling : base, anim.start, true); }
    const start = base.objects.filter((o) => ids.includes(o.id));
    if (!start.length) return;
    const pivot = scale3(start.reduce<Vec3>((s, o) => add3(s, o.at), [0, 0, 0]), 1 / start.length);
    const { x, y } = pointer.current;
    setModal({ kind, axis: null, x0: x, y0: y, x, y, snap: false, typed: '', start: structuredClone(start), pivot, cam: viewCam, ...(kind === 'move' ? { near: nearTo(base, start) } : {}) });
  };
  const filmingNow = useRef(filming);
  filmingNow.current = filming;
  const modalNow = useRef(modal);
  modalNow.current = modal;
  const finishModal = (keep: boolean) => {
    const m = modalNow.current;
    setModal(null);
    if (!keep && m?.before) setPicked(m.before);
    if (!keep || !m) return;
    const { w, h } = size();
    // A character is moved as it was built, and its bones and its path with it.
    const moved = new Map(applyModal({ ...m, start: m.corners ? m.start : m.start.map(asBuilt) }, w, h, viewFov).map((o) => [o.id, o])), to = changePoint(modalChange(m, w, h, viewFov), m.pivot);
    change((d) => {
      d.objects = d.objects.map((o) => moved.get(o.id) ?? o);
      if (!m.corners) d.characters = d.characters?.map((c) => (d.objects.every((o) => o.group !== c.name || moved.has(o.id)) ? { ...c, joints: joinedTo(c.joints, to), ...(c.path ? { path: c.path.map((p) => to([p[0], p[1], 0]).slice(0, 2) as [number, number]) } : {}) } : c));
    });
  };

  const finishNow = useRef(finishModal);
  finishNow.current = finishModal;

  /** G, R or S on the chosen corners of the mesh being edited (`base`, the mesh as it is before). */
  const startEditModal = (kind: Modal['kind'], base: SceneObject | null = baseEditable, corners: readonly number[] = picked, along?: Vec3, before?: number[]) => {
    if (!base?.mesh) return;
    const w = worldCorners(base);
    corners = corners.filter((i) => i < w.length);
    if (!corners.length) { setNote('Choose some corners, edges or faces first.'); return; }
    const { x, y } = pointer.current;
    setModal({ kind, axis: null, x0: x, y0: y, x, y, snap: false, typed: '', start: [structuredClone(base)], pivot: middleOf(corners.map((i) => w[i]!)), cam: viewCam, corners: [...corners], along, before, ...(soft && !before ? { soft: softened(w, base.mesh, corners) } : {}) });
  };
  const softened = (w: Vec3[], mesh: MeshData, corners: readonly number[]): NonNullable<Modal['soft']> => {
    const span = [0, 1, 2].map((k) => { let lo = Infinity, hi = -Infinity; for (const p of w) { lo = Math.min(lo, p[k]!); hi = Math.max(hi, p[k]!); } return hi - lo; });
    const reach = softReach.current ?? (Math.max(...span) * 0.3 || 1), of = (r: number) => softly(w, mesh, corners, r);
    return { reach, of, at: of(reach) };
  };
  /** The edited object written back as the mesh it now is. */
  const commitMesh = (o: SceneObject) => change((d) => { d.objects = d.objects.map((x) => (x.id === o.id ? o : x)); });
  const toggleEdit = () => {
    if (editing) { if (modalNow.current) finishModal(false); setEditing(null); setPicked([]); return; }
    const o = doc?.objects.find((x) => x.id === chosen.at(-1));
    if (!o || o.kind === 'light' || o.kind === 'camera' || o.hidden) { setNote('Choose a shape first: Tab then edits its corners, edges and faces.'); return; }
    setChosen([o.id]);
    setSculpting(null);
    setEditing(o.id);
    setPicked([]);
  };
  return {
    startModal, filmingNow, modalNow, finishModal, finishNow, startEditModal, commitMesh, toggleEdit,
  };
}

export type WithStartingMoves = WithSceneView & ReturnType<typeof startingMoves>;
