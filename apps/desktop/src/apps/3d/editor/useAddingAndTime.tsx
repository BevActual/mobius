/** Adding objects and lines, the timeline and its keys. */
import { useEffect } from 'react';
import { type ObjectKind, type LightKind, type SceneObject, newObject, restingHeight, type Vec3, pickObject, hitObject, type Modifier, MAX_MODIFIERS } from '../scene-format';
import { MAX_FRAME, nextKey, setKey, type Animation, playOn } from '../scene-anim';
import { eyeOf } from '../../cad/cad-view';
import { withPose, poseOf } from '../scene-character';
import { loose, fallsReady } from '../scene-falls';
import { round, LINE_THICK } from './parts';
import { scale3, add3, sub3 } from './modal';
import type { WithPresses } from './usePresses';

export function useAddingAndTime(had: WithPresses) {
  const {
    wrap, doc, change, viewCam, setChosen, setDrawing, rayFor, geometry, editing, chosen, setNote, setPlaying,
    setFrameNo, asBuilt, saved, frameNo, anim, setPart, playing, playFall,
  } = had;
  /** The keys back to the view after a menu closes, so G, R, S and the rest work on what was just made. */
  const keysToView = () => { window.setTimeout(() => { if (!document.activeElement || document.activeElement === document.body || document.activeElement.closest('.scene-view')) wrap.current?.focus({ preventScroll: true }); }, 0); };
  const addObject = (kind: Exclude<ObjectKind, 'mesh'>, light: LightKind = 'point') => {
    if (!doc) return;
    let made: SceneObject | null = null;
    change((d) => {
      const t = viewCam.target;
      const o = newObject(d.objects, kind, [round(t[0], 0.01), round(t[1], 0.01), restingHeight(kind)], light);
      if (kind === 'camera') { o.at = [round(eyeOf(viewCam)[0], 0.01), round(eyeOf(viewCam)[1], 0.01), round(eyeOf(viewCam)[2], 0.01)]; o.turn = [round(90 - (viewCam.pitch * 180) / Math.PI, 0.1), 0, round((viewCam.yaw * 180) / Math.PI + 90, 0.1)]; if (!d.camera) d.camera = o.id; }
      d.objects.push(o);
      made = o;
    });
    if (made) setChosen([(made as SceneObject).id]);
    keysToView();
  };
  /** A line drawn over the view, made a pipe that lies there: its middle between its points, on the floor. */
  const addLine = (at: Vec3[], closed: boolean) => {
    setDrawing(false);
    if (!doc) return;
    let id = '';
    change((d) => {
      const o = newObject(d.objects, 'line'), mid = scale3(at.reduce((n, p) => add3(n, p), [0, 0, 0] as Vec3), 1 / at.length);
      o.at = [round(mid[0], 0.01), round(mid[1], 0.01), 0];
      o.line = { points: at.map((p) => ({ at: sub3(p, o.at).map((v) => round(v)) as Vec3 })), form: 'pipe', thick: LINE_THICK, ...(closed ? { closed: true as const } : {}) };
      id = o.id; d.objects.push(o);
    });
    setChosen([id]);
    keysToView();
  };
  /** Where a drawn line lies: on the shape under the pointer, half its thickness out of it, or on the floor. */
  const lineOn = (x: number, y: number): Vec3 | null => {
    if (!doc) return null;
    const ray = rayFor(x, y), over = pickObject(doc.objects, geometry, ray), t = over && hitObject(over, geometry(over), ray), floor = (LINE_THICK / 2 - ray.o[2]) / (ray.d[2] || 1e-9);
    if (t && !(floor > 0 && floor < t)) return add3(ray.o, scale3(ray.d, t - LINE_THICK / 2));
    return floor > 0 && floor < 1e3 ? add3(ray.o, scale3(ray.d, floor)) : null;
  };
  const edit = (ids: readonly string[], fn: (o: SceneObject) => void, drag?: string) => change((d) => { for (const o of d.objects) if (ids.includes(o.id)) fn(o); }, drag && `${drag} ${ids.join()}`);
  const shaped = (o: SceneObject) => o.kind !== 'light' && o.kind !== 'camera';
  /**
   * The chosen shapes' subdivision set to `levels` (one added at the bottom when they have none). Blender's Ctrl+1 to
   * Ctrl+5 are not used: Ctrl and a number opens a pinned app everywhere in Mobius.
   */
  const setSubdivide = (levels: number) => {
    const ids = (editing ? [editing] : chosen).filter((id) => doc?.objects.some((o) => o.id === id && shaped(o)));
    if (!ids.length) return;
    edit(ids, (o) => {
      const mods = o.modifiers ?? [];
      const sub = mods.find((m): m is Extract<Modifier, { type: 'subdivide' }> => m.type === 'subdivide');
      if (sub) { sub.levels = levels; delete sub.on; } else if (mods.length < MAX_MODIFIERS) o.modifiers = [...mods, { type: 'subdivide', levels }];
    });
    setNote(`Subdivision ${levels}`);
  };
  // ---- Animation: keys at frames, and the frame shown. ----
  const goTo = (f: number) => { setPlaying(false); setFrameNo(Math.round(Math.min(MAX_FRAME, Math.max(0, f)))); };
  /** The objects whose keys the timeline shows: the chosen ones, or every one when none is chosen. */
  const keyed = () => (chosen.length ? (doc?.objects ?? []).filter((o) => chosen.includes(o.id)) : doc?.objects ?? []);
  const jumpKey = (back: boolean) => {
    const holds = keyed().filter((o) => asBuilt(o) === o), doing = (saved?.characters ?? []).filter((c) => keyed().some((o) => o.group === c.name));
    const stops = [nextKey(holds, frameNo, back), ...doing.flatMap((c) => [...c.poses.map((p) => p.frame), ...c.moves.flatMap((m) => [m.start, m.end])])].filter((x): x is number => x !== null && (back ? x < frameNo : x > frameNo));
    const f = stops.length ? (back ? Math.max(...stops) : Math.min(...stops)) : null;
    if (f !== null) goTo(f); else setNote(back ? 'No key before this frame.' : 'No key after this frame.');
  };
  /** I: a key at this frame for the chosen objects, holding where they are. */
  const keyHere = (ids: readonly string[]) => {
    if (!ids.length) { setNote('Choose something to key first.'); return; }
    if (saved?.objects.some((o) => ids.includes(o.id) && o.falls) && ids.every((id) => saved.objects.find((o) => o.id === id)?.falls)) { setNote('It falls, so it needs no keys. Keep as keys makes them of its fall.'); return; }
    // A character is held in its pose; anything else where it is.
    const people = (saved?.characters ?? []).filter((c) => doc?.objects.some((o) => ids.includes(o.id) && o.group === c.name)), names = new Set(people.map((c) => c.name));
    change((d) => {
      for (const o of d.objects) if (ids.includes(o.id) && !o.falls && !(o.group && names.has(o.group))) o.keys = setKey(o.keys ?? [], frameNo, o);
      d.characters = d.characters?.map((c) => (names.has(c.name) ? withPose(c, frameNo, poseOf(c, frameNo, anim.fps)) : c));
    });
    setPart('animate');
    setNote(`Key at frame ${frameNo}`);
  };
  /** Alt+I: the chosen objects' keys at this frame taken away. */
  const unkey = (ids: readonly string[]) => {
    const names = new Set((saved?.characters ?? []).filter((c) => c.poses.some((p) => p.frame === frameNo) && doc?.objects.some((o) => ids.includes(o.id) && o.group === c.name)).map((c) => c.name));
    if (names.size) { change((d) => { for (const c of d.characters ?? []) if (names.has(c.name)) c.poses = c.poses.filter((p) => p.frame !== frameNo); }); return; }
    if (!doc?.objects.some((o) => ids.includes(o.id) && o.keys?.some((k) => k.frame === frameNo))) { setNote(`No key at frame ${frameNo}.`); return; }
    change((d) => { for (const o of d.objects) if (ids.includes(o.id) && o.keys) { o.keys = o.keys.filter((k) => k.frame !== frameNo); if (!o.keys.length) delete o.keys; } });
  };
  const setAnim = (a: Animation) => change((d) => { d.animation = a; });
  useEffect(() => {
    if (!playing) return undefined;
    let last = performance.now(), carry = 0, id = 0;
    const step = (now: number) => {
      carry += ((now - last) * anim.fps) / 1000;
      last = now;
      const n = Math.floor(carry);
      if (n > 0) { carry -= n; setFrameNo((f) => playOn(anim, f, n)); }
      id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [playing, anim.fps, anim.start, anim.end]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Things that fall. ----
  useEffect(() => {
    if (!saved || !loose(saved).length) return undefined;
    let gone = false;
    // A moment's rest first, so that a slider's drag is worked out once.
    const t = window.setTimeout(() => void fallsReady(saved).then((problem) => {
      if (gone) return;
      if (problem) { playFall.current = false; setNote(problem); } else if (playFall.current) { playFall.current = false; setFrameNo(anim.start); setPlaying(true); }
    }), 80);
    return () => { gone = true; window.clearTimeout(t); };
  }, [saved]);
  return {
    keysToView, addObject, addLine, lineOn, edit, shaped, setSubdivide, goTo, keyed, jumpKey, keyHere, unkey, setAnim,
  };
}

export type WithAddingAndTime = WithPresses & ReturnType<typeof useAddingAndTime>;
