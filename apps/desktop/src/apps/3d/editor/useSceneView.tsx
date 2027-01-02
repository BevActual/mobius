/** Looking around: framing, turning to a side, and what is under the pointer. */
import { useRef, useEffect } from 'react';
import { opensAsExample } from '../../../common/library/examples';
import { type SceneObject, type Vec3, worldBox, type SceneDoc, lookOf, pickObject, hitObject } from '../scene-format';
import { cameraFrame, throughCamera } from '../scene-view';
import type { Near } from '../scene-lineup';
import { type ViewName, VIEWS, framing, rayAt, FOV } from '../../cad/cad-view';
import { patterns } from '../scene-places';
import type { WithShownScene } from './useShownScene';
import type { Later } from './later';

export function useSceneView(had: WithShownScene, later: Later) {
  const {
    geometry, doc, size, chosen, editing, picked, world, viewCam, setThrough, setCam, setFacing, setNote, canvas, path, setLook,
    viewFov,
  } = had;
  const boxOf = (objects: readonly SceneObject[]): { min: Vec3; max: Vec3 } | null => {
    if (!objects.length) return null;
    const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const o of objects) {
      const b = worldBox(o, o.kind === 'light' || o.kind === 'camera' ? null : geometry(o));
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, b.min[k]!); max[k] = Math.max(max[k]!, b.max[k]!); }
    }
    return { min, max };
  };
  /** The view turned to `name` (or kept), framing the chosen objects, or all of them. */
  const frame = (name: ViewName | null = null, all = false) => {
    if (!doc) return;
    const { w, h } = size();
    const pick = all || !chosen.length ? doc.objects.filter((o) => !o.hidden && o.kind !== 'camera' && o.kind !== 'light') : doc.objects.filter((o) => chosen.includes(o.id));
    const corners = !all && editing && picked.length ? picked.map((i) => world[i]).filter((p): p is Vec3 => !!p) : [];
    const box = corners.length
      ? { min: [0, 1, 2].map((k) => Math.min(...corners.map((p) => p[k]!))) as Vec3, max: [0, 1, 2].map((k) => Math.max(...corners.map((p) => p[k]!))) as Vec3 }
      : boxOf(pick) ?? { min: [-3, -3, 0] as Vec3, max: [3, 3, 2] as Vec3 };
    const from = name ? VIEWS[name] : { yaw: viewCam.yaw, pitch: viewCam.pitch };
    setThrough(null);
    following.current = false;
    // One thing alone, as in a new scene, gets room round it to work in.
    const alone = all && pick.length === 1 ? 0.45 * Math.hypot(...box.max.map((v, k) => v - box.min[k]!)) : 0;
    setCam(framing(box.min.map((v, k) => (k < 2 ? v - alone : v)) as Vec3, box.max.map((v, k) => (k < 2 ? v + alone : v)) as Vec3, from, w / h, all || !pick.length ? 0.5 : 0.05));
  };
  /** A person's face seen from in front of it; all of the person again with `whole`. */
  const faceOf = (name: string, whole: boolean) => {
    const things = doc?.objects.filter((o) => o.person && o.group === name) ?? [], box = boxOf(whole ? things : things.filter((o) => o.person!.part === 'lashes' || o.person!.part === 'mouth' || o.person!.part === 'brows'));
    if (!box) return;
    const { w, h } = size(), room = whole ? 0 : 0.055;
    setThrough(null);
    following.current = false;
    setFacing(!whole);
    setCam(framing(box.min.map((v) => v - room) as Vec3, box.max.map((v) => v + room) as Vec3, { yaw: VIEWS.front.yaw + (things[0]!.turn[2] * Math.PI) / 180, pitch: VIEWS.front.pitch }, w / h, 0.05));
  };
  const turnTo = (name: ViewName) => {
    const from = VIEWS[name];
    following.current = false;
    setThrough(null);
    setCam((c) => ({ ...c, yaw: from.yaw, pitch: from.pitch }));
  };
  const lookThrough = () => {
    if (!doc) return;
    const id = doc.camera ?? doc.objects.find((o) => o.kind === 'camera')?.id;
    if (!id) { setNote('Add a camera first: Add › Camera.'); return; }
    setThrough((t) => (t === id ? null : id));
  };
  // The first view of a scene frames it all, and keeps framing it as the view changes size until the person moves it.
  const framed = useRef<string | null>(null);
  const following = useRef(false);
  useEffect(() => {
    const el = canvas.current;
    if (!doc || !path || framed.current === path || !el || el.clientWidth < 2 || el.clientHeight < 2) return;
    framed.current = path;
    frame('3d', true);
    following.current = true;
    // With the Desk on a scene opens as the picture its camera takes, filling the window; a drag turns it from there.
    const own = doc.objects.find((o) => o.kind === 'camera' && (!doc.camera || o.id === doc.camera));
    if (own) {
      const ray = { o: own.at, d: lookOf(own) }, hit = pickObject(doc.objects.filter((o) => o.kind !== 'light' && o.kind !== 'camera' && !o.hidden), geometry, ray), far = hit && hitObject(hit, geometry(hit), ray);
      if (far) { following.current = false; const { fov } = cameraFrame(own.camera?.lens ?? 50, el.clientWidth, el.clientHeight), from = throughCamera(own, Math.max(0.2, far)); setCam({ ...from, dist: (from.dist * Math.tan(fov / 2)) / Math.tan(FOV / 2) }); }
    }
    // The example opens as the picture it was made for; a drag turns it from there.
    if (doc.camera && opensAsExample('camera')) { following.current = false; setThrough(doc.camera); setLook('rendered'); }
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const frameNow = useRef(frame);
  frameNow.current = frame;

  const rayFor = (clientX: number, clientY: number) => {
    const r = canvas.current!.getBoundingClientRect();
    return rayAt(viewCam, r.width / Math.max(1, r.height), ((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2, viewFov);
  };
  const local = (clientX: number, clientY: number) => { const r = canvas.current!.getBoundingClientRect(); return { x: clientX - r.left, y: clientY - r.top }; };

  /** What the moved objects can line up with: the other shapes there are, a group as one. */
  const nearTo = (base: SceneDoc, start: SceneObject[]): Near | undefined => {
    const { shaped } = later;
    const own = boxOf(start.filter(shaped)), grows = patterns(base), sets = new Map<string, SceneObject[]>();
    if (!own) return undefined;
    for (const o of base.objects) if (shaped(o) && !o.hidden && !start.some((s) => s.id === o.id) && !(o.group && grows.has(o.group))) { const key = o.group ? `group ${o.group}` : o.id; sets.set(key, [...(sets.get(key) ?? []), o]); }
    return { own, others: [...sets.values()].map((l) => ({ ...boxOf(l)!, name: l[0]!.group ?? l[0]!.name })) };
  };
  return {
    boxOf, frame, faceOf, turnTo, lookThrough, following, frameNow, rayFor, local, nearTo,
  };
}

export type WithSceneView = WithShownScene & ReturnType<typeof useSceneView>;
