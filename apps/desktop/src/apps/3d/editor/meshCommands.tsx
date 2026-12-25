/** What can be done with a shape's faces, edges and corners. */
import { matrixOf, type Vec3, freshId, freshName } from '../scene-format';
import { bevel } from '../scene-bevel';
import { eyeOf } from '../../cad/cad-view';
import { chosenFaces, extrude, trianglesOfFaces, wayToWorld, inset, worldCorners, middleOf, trianglesToDelete, deleteTriangles, chosenEdges, loopCut, mergeCorners, type MeshData, type EditMode, seenFrom } from '../scene-edit';
import { fill, quarter, dissolve, parted, knife, edgeLoop, linked, grown } from '../scene-cut';
import { scale3, toScreen, add3 } from './modal';
import type { WithSculpting3d } from './sculpting3d';
import type { Later } from './later';

export function meshCommands(had: WithSculpting3d, later: Later) {
  const {
    baseEditable, topo, pickedSet, setNote, picked, setPicked, startEditModal, pointer, setModal, viewCam, editMode,
    setEditing, change, setChosen, commitMesh, canvas, setEditMode, doc, rayFor, viewFov, world, editObj, setSoft,
  } = had;
  /** E: the chosen faces pulled out on new walls, following the pointer along their normal. */
  const extrudeNow = () => {
    if (!baseEditable?.mesh || !topo) return;
    const faces = chosenFaces(topo, pickedSet);
    if (!faces.length) { setNote('Choose faces to extrude: press 3 for faces, then click one.'); return; }
    const out = extrude(baseEditable.mesh, trianglesOfFaces(topo, faces));
    const next = { ...baseEditable, mesh: out.mesh };
    const moved = [...out.moved];
    const before = picked;
    setPicked(moved);
    startEditModal('move', next, moved, wayToWorld(next, out.normal), before);
  };
  /** I: the chosen faces inset, the ring's width following the pointer (or typed) until a click or Enter keeps it. */
  const insetNow = () => {
    if (!baseEditable?.mesh || !topo) return;
    const faces = chosenFaces(topo, pickedSet);
    if (!faces.length) { setNote('Choose faces to inset: press 3 for faces, then click one.'); return; }
    const out = inset(baseEditable.mesh, trianglesOfFaces(topo, faces));
    const next = { ...baseEditable, mesh: out.mesh };
    // The ways in the world: the object's turn and scale applied (not its place).
    const mm = matrixOf(next);
    const ways = out.ways.map((w) => [mm[0]! * w[0] + mm[4]! * w[1] + mm[8]! * w[2], mm[1]! * w[0] + mm[5]! * w[1] + mm[9]! * w[2], mm[2]! * w[0] + mm[6]! * w[1] + mm[10]! * w[2]] as Vec3);
    const world = worldCorners(next);
    const before = picked;
    // What stays chosen is the faces drawn in: their corners, inner border and middle alike.
    const kept = new Set<number>();
    for (const t of trianglesOfFaces(topo, faces)) for (let k = 0; k < 3; k++) kept.add(out.mesh.indices[t * 3 + k]!);
    setPicked([...kept]);
    const { x, y } = pointer.current;
    setModal({ kind: 'inset', axis: null, x0: x, y0: y, x, y, snap: false, typed: '', start: [structuredClone(next)], pivot: middleOf(out.inner.map((i) => world[i]!)), cam: viewCam, corners: out.inner, ways, before });
  };
  const deleteNow = () => {
    if (!baseEditable?.mesh || !topo || !picked.length) return;
    const tris = trianglesToDelete(baseEditable.mesh, topo, pickedSet, editMode);
    if (!tris.size) return;
    const mesh = deleteTriangles(baseEditable.mesh, tris);
    setPicked([]);
    if (mesh.indices.length < 3) { const id = baseEditable.id; setEditing(null); change((d) => { d.objects = d.objects.filter((o) => o.id !== id); }); setChosen([]); setNote('Nothing was left of it, so it is gone.'); return; }
    commitMesh({ ...baseEditable, mesh });
  };
  /**
   * Ctrl+R (Blender's Loop Cut): the ring of four-sided faces across an edge cut through its middle. From the keys, the
   * edge under the pointer (in Edges); else the one chosen edge. The new loop is chosen, so G moves it.
   */
  const loopCutNow = (fromKey = false) => {
    const { elementAt } = later;
    if (!baseEditable?.mesh || !topo) return;
    const r = canvas.current?.getBoundingClientRect();
    const hovered = fromKey && editMode === 'edge' && r ? elementAt(r.left + pointer.current.x, r.top + pointer.current.y) : null;
    const chosenOnes = chosenEdges(topo, pickedSet);
    const edge = hovered !== null ? topo.edges[hovered] : chosenOnes.length === 1 ? chosenOnes[0] : undefined;
    if (!edge) { setNote('Choose one edge for the loop to cross: press 2 for edges, then click one (or point at it and press Ctrl+R).'); return; }
    const out = loopCut(baseEditable.mesh, edge[0], edge[1]);
    if (!out) { setNote('There is no four-sided face beside that edge to cut through.'); return; }
    commitMesh({ ...baseEditable, mesh: out.mesh });
    setEditMode('edge');
    setPicked(out.loop);
    setNote(`Cut a loop: ${out.loop.length} new corners, chosen. G moves them.`);
  };
  /**
   * Ctrl+B (Blender's Bevel): the chosen edges cut off by a strip, its width following the pointer (or typed) and the
   * wheel adding segments to round it, until a click or Enter keeps it. The bevel's faces are chosen afterwards.
   */
  const bevelNow = () => {
    if (!baseEditable?.mesh || !topo) return;
    const edges = chosenEdges(topo, pickedSet);
    if (!edges.length) { setNote('Choose edges to bevel: press 2 for edges, then click one (Shift+click for more).'); return; }
    const base = baseEditable;
    const mm = matrixOf(base);
    const toWorld = (w: Vec3): Vec3 => [mm[0]! * w[0] + mm[4]! * w[1] + mm[8]! * w[2], mm[1]! * w[0] + mm[5]! * w[1] + mm[9]! * w[2], mm[2]! * w[0] + mm[6]! * w[1] + mm[10]! * w[2]];
    const least = Math.min(...base.scale.map(Math.abs)) || 1;
    const remake = (segments: number) => {
      const out = bevel(base.mesh!, edges, segments);
      if (!out) return null;
      const next = { ...base, mesh: out.mesh };
      setPicked(out.made);
      return { start: [structuredClone(next)], corners: out.corners, ways: out.ways.map(toWorld), limit: out.limit * least, segments };
    };
    const before = picked;
    const first = remake(1);
    if (!first) { setPicked(before); setNote('Those edges have no face on one side, so there is nothing to bevel.'); return; }
    const w = worldCorners(base);
    const ends = [...new Set(edges.flat())];
    const { x, y } = pointer.current;
    setModal({ kind: 'bevel', axis: null, x0: x, y0: y, x, y, snap: false, typed: '', pivot: middleOf(ends.map((i) => w[i]!)), cam: viewCam, before, remake, ...first });
  };
  const mergeNow = () => {
    if (!baseEditable?.mesh || picked.length < 2) { setNote('Choose two or more corners to merge.'); return; }
    commitMesh(mergeCorners(baseEditable, pickedSet));
    setPicked([]);
  };
  /** What a tool made of the mesh, kept; or a word on what it needs. */
  const editMesh = (made: { mesh: MeshData; made?: number[] } | null, needs: string, mode?: EditMode) => {
    if (!baseEditable) return;
    if (!made) { setNote(needs); return; }
    commitMesh({ ...baseEditable, mesh: made.mesh });
    setPicked(made.made ?? []);
    if (mode) setEditMode(mode);
  };
  /** F: two faces or two rims joined, a hole closed, or loose corners made a face. */
  const fillNow = () => { if (baseEditable?.mesh && topo) editMesh(fill(baseEditable.mesh, topo, pickedSet), 'Choose the rim of a hole to close it, or two faces to join them by a tunnel.'); };
  const quarterNow = () => { if (baseEditable?.mesh && topo) { const f = chosenFaces(topo, pickedSet); editMesh(f.length ? quarter(baseEditable.mesh, f) : null, 'Choose faces to cut in four: press 3 for faces, then click one.'); } };
  const dissolveNow = () => { if (baseEditable?.mesh && topo) { const mesh = dissolve(baseEditable.mesh, topo, pickedSet, editMode === 'corner'); editMesh(mesh && { mesh }, 'Choose edges or corners inside the surface to take away.'); } };
  /** P: the chosen faces become a shape of their own. */
  const partNow = () => {
    if (!baseEditable?.mesh || !topo || !doc) return;
    const f = chosenFaces(topo, pickedSet);
    if (!f.length || f.length === topo.faceCorners.length) { setNote('Choose some of the faces: they become a shape of their own.'); return; }
    const { out, rest } = parted(baseEditable.mesh, topo, f), o = baseEditable, id = freshId(doc.objects);
    change((d) => { const i = d.objects.findIndex((x) => x.id === o.id); d.objects.splice(i, 1, { ...o, mesh: rest }, { ...structuredClone(o), id, name: freshName(d.objects, o.name), mesh: out }); });
    setPicked([]);
    setNote('The chosen faces are a shape of their own now. Tab goes back to objects to move it.');
  };
  /** The knife's line, from one place on the screen to another: the faces seen (with Shift, all behind them too) cut along it. */
  const knifeNow = (a: { x: number; y: number }, b: { x: number; y: number }, through: boolean) => {
    if (!baseEditable?.mesh) return;
    const r = canvas.current!.getBoundingClientRect(), p = rayFor(r.left + a.x, r.top + a.y), q = rayFor(r.left + b.x, r.top + b.y), idx = baseEditable.mesh.indices;
    const n: Vec3 = [p.d[1] * q.d[2] - p.d[2] * q.d[1], p.d[2] * q.d[0] - p.d[0] * q.d[2], p.d[0] * q.d[1] - p.d[1] * q.d[0]], l = Math.hypot(...n) || 1, way = scale3(n, 1 / l), len = Math.hypot(b.x - a.x, b.y - a.y);
    const drawn = (at: Vec3) => { const s = toScreen(at, viewCam, r.width, r.height, viewFov), u = ((s[0] - a.x) * (b.x - a.x) + (s[1] - a.y) * (b.y - a.y)) / len; return u > -2 && u < len + 2 && (through || seenFrom(world, idx, p.o, at)); };
    editMesh(knife(baseEditable.mesh, world, { way, at: way[0] * p.o[0] + way[1] * p.o[1] + way[2] * p.o[2] }, drawn), 'The line has to cross a face from edge to edge.', 'edge');
  };
  /** Where the knife's point goes: a corner or the middle of an edge close to the pointer, that can be seen. */
  const knifeSnap = (at: { x: number; y: number }) => {
    if (!topo || !editObj?.mesh) return at;
    const r = canvas.current!.getBoundingClientRect(), eye = eyeOf(viewCam);
    for (const [spots, near] of [[world, 9], [topo.edges.map(([a, b]) => scale3(add3(world[a]!, world[b]!), 0.5)), 7]] as const) {
      const best = spots.map((p) => { const q = toScreen(p, viewCam, r.width, r.height, viewFov); return { p, x: q[0], y: q[1], d: Math.hypot(q[0] - at.x, q[1] - at.y) }; }).filter((c) => c.d < near).sort((a, b) => a.d - b.d).find((c) => seenFrom(world, editObj.mesh!.indices, eye, c.p));
      if (best) return { x: best.x, y: best.y, on: true };
    }
    return at;
  };
  /** The whole loop the chosen edge (or the one at the pointer) belongs to. */
  const loopOf = (edge: number | null) => (baseEditable?.mesh && topo && edge !== null ? edgeLoop(baseEditable.mesh, topo, edge) : null);
  const wholeLoop = () => { const e = topo ? chosenEdges(topo, pickedSet) : [], l = e.length ? [...new Set(e.flatMap((x) => loopOf(topo!.edges.findIndex((y) => y[0] === x[0] && y[1] === x[1])) ?? []))] : null; if (!l) setNote('Choose an edge of the loop first: press 2 for edges, then click one.'); else setPicked(l); };
  const linkedNow = () => { if (baseEditable?.mesh) { if (picked.length) setPicked(linked(baseEditable.mesh, picked)); else setNote('Choose something of the piece first.'); } };
  const moreOrLess = (out: boolean) => { if (topo) setPicked(grown(topo, pickedSet, out)); };
  const softNow = () => setSoft((v) => { setNote(v ? 'Only what is chosen moves.' : 'What is near follows what you move. The wheel changes how far.'); return !v; });
  const allCorners = () => setPicked((p) => (p.length === world.length ? [] : world.map((_, i) => i)));
  return {
    extrudeNow, insetNow, deleteNow, loopCutNow, bevelNow, mergeNow, fillNow, quarterNow, dissolveNow, partNow,
    knifeNow, knifeSnap, loopOf, wholeLoop, linkedNow, moreOrLess, softNow, allCorners,
  };
}

export type WithMeshCommands = WithSculpting3d & ReturnType<typeof meshCommands>;
