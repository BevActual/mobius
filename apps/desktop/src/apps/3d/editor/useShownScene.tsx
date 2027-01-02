/** What is shown: through which camera, with which changes under way, and what is being edited. */
import { useMemo, useEffect, useCallback, useRef } from 'react';
import { warmTracer } from '../scene-trace-gl';
import { useDraw } from '../../../common/basics/useDraw';
import { lookOf, pickObject, hitObject, type SceneObject, type Vec3 } from '../scene-format';
import { eyeOf, FOV, type Camera } from '../../cad/cad-view';
import { throughCamera, cameraFrame, type EditOverlay, SceneRenderer } from '../scene-view';
import { toEditable, type Topology, topologyOf, worldCorners, trianglesOfFaces, chosenFaces, chosenEdges } from '../scene-edit';
import { intoScene } from '../scene-model';
import { applyModal, sub3 } from './modal';
import type { WithSceneFile } from './useSceneFile';
import type { Later } from './later';

/** What a face is seen in while it is made: a soft light over one shoulder of whoever looks, and a weaker one over the other. */
function faceLights(cam: Camera): SceneObject[] {
  const eye = eyeOf(cam), way = sub3(eye, cam.target), far = Math.hypot(...way) || 1, side = [-way[1] / far, way[0] / far];
  const lamp = (id: string, aside: number, up: number, power: number, colour: string): SceneObject => ({ id, name: '', kind: 'light', at: [eye[0] + side[0]! * aside * far, eye[1] + side[1]! * aside * far, eye[2] + up * far], turn: [0, 0, 0], scale: [1, 1, 1], light: { type: 'point', power: power * far * far, colour } });
  return [lamp('face-key', -0.8, 0.5, 46, '#fff3e6'), lamp('face-fill', 0.9, 0.1, 16, '#e6eeff')];
}
export function useShownScene(had: WithSceneFile, later: Later) {
  const {
    doc, through, geometry, cam, size, saved, finish, setThrough, trial, trialAt, editing, sculpting, filming, taking,
    stroke, modal, drawn, picked, setCutting, setEditing, setPicked, setSculpting, editMode, canvas, view, setGlFailed,
    path, facing, look, rendered, chosen, pictureOf, picturesIn, solids,
  } = had;
  const camObject = doc?.objects.find((o) => o.id === through && o.kind === 'camera') ?? null;
  // Turned from there, the view goes round what the camera looks at, near or far.
  const reach = useMemo(() => {
    if (!camObject || !doc) return 10;
    if (camObject.camera?.focus) return camObject.camera.focus;
    const ray = { o: camObject.at, d: lookOf(camObject) }, hit = pickObject(doc.objects.filter((o) => o.kind !== 'light' && o.kind !== 'camera'), geometry, ray);
    return hit ? Math.max(0.2, hitObject(hit, geometry(hit), ray) ?? 10) : 10;
  }, [camObject, doc, geometry]);
  const viewCam = camObject ? throughCamera(camObject, reach) : cam;
  /** A camera the view stands at (3D opens there with the Desk on): not drawn over the scene, nor pressed in place of it. */
  const eye = eyeOf(viewCam), way = sub3(viewCam.target, eye), long = Math.hypot(...way) || 1;
  const standing = doc?.objects.find((o) => { if (o.kind !== 'camera' || o.id === chosen.at(-1)) return false; const at = sub3(o.at, eye), on = lookOf(o); return Math.hypot(...at) < long * 0.6 && (way[0] * on[0] + way[1] * on[1] + way[2] * on[2]) / long > 0.999; })?.id ?? null;
  const camFrame = camObject ? cameraFrame(camObject.camera?.lens ?? 50, size().w, size().h) : null;
  /** The camera films are taken through. */
  const camera = saved?.objects.find((o) => o.id === (saved.camera ?? saved.objects.find((x) => x.kind === 'camera')?.id)) ?? null;
  // A finished shot is seen through the camera it was filmed by.
  const shownTake = finish.shown?.id;
  useEffect(() => { if (shownTake && camera) setThrough(camera.id); }, [shownTake]); // eslint-disable-line react-hooks/exhaustive-deps
  const viewFov = camFrame ? camFrame.fov : FOV;

  // What is drawn: the scene as saved, or as G, R or S leaves it for now.
  const trialObjects = useMemo(() => (doc && trial && trialAt ? intoScene(trial.model, trial.name, trialAt, false, doc.objects).objects : null), [trial, trialAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const trying3d = trialObjects && !editing && !sculpting && !filming && !taking ? trialObjects : null;
  const bareShown = useMemo(() => {
    // What is masked shows darker while it is sculpted, and only then.
    if (doc && sculpting) return { ...doc, objects: doc.objects.map((o) => { const mesh = o.id === stroke?.id ? stroke.mesh : o.mesh; return o.id === sculpting && mesh ? { ...o, mesh: mesh.masked?.some(Boolean) ? { ...mesh, dark: mesh.masked } : mesh } : o; }) };
    if (!doc || !modal) return doc && trying3d ? { ...doc, objects: [...doc.objects, ...trying3d] } : doc;
    const { w, h } = size();
    const moved = new Map(applyModal(modal, w, h, viewFov).map((o) => [o.id, o]));
    return { ...doc, objects: doc.objects.map((o) => moved.get(o.id) ?? o) };
  }, [doc, modal, stroke, sculpting, trying3d]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Edit mode: the edited object as a mesh, its faces and edges, and what is drawn over it. ----
  const shown = useMemo(() => {
    const hair = drawn === doc ? [] : drawn!.objects.filter((o) => o.hairOf);
    if (!hair.length || !bareShown || !doc) return bareShown;
    // Hair goes along with a shape as it is moved and turned; it is combed afresh when that is let go.
    const was = new Map(doc.objects.map((o) => [o.id, o])), now = new Map(bareShown.objects.map((o) => [o.id, o]));
    return { ...bareShown, objects: [...bareShown.objects, ...hair.map((h) => { const a = was.get(h.hairOf!), b = now.get(h.hairOf!); return a && b && a !== b && h.at.every((v, i) => v === a.at[i]) ? { ...h, at: b.at, turn: b.turn } : h; })] };
  }, [bareShown, drawn, doc]);
  const baseObj = (editing && doc?.objects.find((o) => o.id === editing && !o.hidden)) || null;
  const baseEditable = useMemo(() => (baseObj ? toEditable(baseObj) : null), [baseObj]);
  const shownObj = (editing && shown?.objects.find((o) => o.id === editing)) || null;
  const editObj = useMemo(() => (shownObj ? toEditable(shownObj) : null), [shownObj]);
  const topoFrom = modal?.corners ? modal.start[0] ?? null : baseEditable;
  const topo = useMemo<Topology | null>(() => (topoFrom?.mesh ? topologyOf(topoFrom.mesh) : null), [topoFrom]);
  const world = useMemo(() => (editObj ? worldCorners(editObj) : []), [editObj]);
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  useEffect(() => {
    if (!editing) setCutting(false);
    if (editing && doc && !baseObj) { setEditing(null); setPicked([]); }
    if (sculpting && doc && !doc.objects.some((o) => o.id === sculpting && !o.hidden && o.mesh)) setSculpting(null);
    else if (!modal && picked.some((i) => i >= world.length)) setPicked((p) => p.filter((i) => i < world.length));
  }, [editing, sculpting, doc, baseObj, world.length, picked, modal]);
  const overlay = useMemo<EditOverlay | null>(() => {
    if (!editObj?.mesh || !topo || topo.faces.length * 3 !== editObj.mesh.indices.length) return null;
    const flat = (list: readonly number[]) => { const out = new Float32Array(list.length * 3); list.forEach((c, k) => { const p = world[c]; if (p) out.set(p, k * 3); }); return out; };
    const m = editObj.mesh;
    const faceCorners: number[] = [];
    for (const t of trianglesOfFaces(topo, chosenFaces(topo, pickedSet))) faceCorners.push(m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!);
    return {
      edges: flat(topo.edges.flat()),
      chosenEdges: flat(chosenEdges(topo, pickedSet).flat()),
      points: editMode === 'corner' ? flat(world.map((_, i) => i)) : new Float32Array(),
      chosenPoints: editMode === 'corner' ? flat(picked.filter((i) => i < world.length)) : new Float32Array(),
      faces: flat(faceCorners),
    };
  }, [editObj, topo, world, pickedSet, picked, editMode]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    try { view.current = new SceneRenderer(el); } catch { setGlFailed(true); return undefined; }
    return () => { view.current?.dispose(); view.current = null; };
  }, [path]);
  // A face looked at closely has lights of its own, in every look; through a camera of the scene, only the scene's own are seen.
  const seen = useMemo(() => (facing && !camObject && shown ? { ...shown, objects: [...shown.objects, ...faceLights(viewCam)] } : shown), [facing, camObject, shown, viewCam]);
  const draw = useCallback(() => {
    const v = view.current;
    if (!v || !shown) return;
    const el = canvas.current!;
    const rgb = (c: string) => (c.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((x) => Number(x) / 255);
    const ink = rgb(getComputedStyle(el).color);
    if (ink.length === 3) v.ink = ink as Vec3;
    v.look = look === 'rendered' && !rendered ? 'lit' : look;
    v.chosen = editing || facing ? [] : chosen;
    v.overlay = overlay;
    v.looking = camObject?.id ?? standing;
    v.pictures = pictureOf;
    v.draw(seen!, geometry, viewCam, viewFov);
  }, [facing, shown, seen, chosen, look, rendered, viewCam, viewFov, geometry, camObject, standing, editing, overlay, pictureOf, picturesIn, solids]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawNow = useRef(draw);
  drawNow.current = draw;
  useDraw(draw);
  // Rendered is prepared once the scene has been open for a moment, so it is there when it is chosen.
  useEffect(() => { const t = window.setTimeout(warmTracer, 1500); return () => window.clearTimeout(t); }, []);
  useEffect(() => {
    const { following, frameNow } = later;
    const el = canvas.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(() => { if (following.current) { frameNow.current('3d', true); following.current = true; } else drawNow.current(); });
    watch.observe(el);
    return () => watch.disconnect();
  }, [path]);
  return {
    standing,
    camObject, viewCam, camFrame, camera, viewFov, trying3d, shown, seen, baseEditable, editObj, topo, world, pickedSet,
    drawNow,
  };
}

export type WithShownScene = WithSceneFile & ReturnType<typeof useShownScene>;
