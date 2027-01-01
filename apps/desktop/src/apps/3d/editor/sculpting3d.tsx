/** Sculpting with a brush. */
import type { PointerEvent as ReactPointerEvent } from 'react';
import { matrixOf, type Vec3 } from '../scene-format';
import { eyeOf } from '../../cad/cad-view';
import { toEditable, invertAffine } from '../scene-edit';
import { SCULPT_DETAIL, densify, MAX_SCULPT_CORNERS, type Clay, meets, type Brush, NEEDS_DETAIL, detailed, FINE, dab, caughtBy, grabBoth } from '../scene-sculpt';
import { add3, scale3, sub3 } from './modal';
import type { WithStartingMoves } from './startingMoves';

export function sculpting3d(had: WithStartingMoves) {
  const {
    sculpting, doc, setSculpting, setStroke, ring, chosen, asBuilt, setNote, modalNow, finishModal, setEditing,
    setPicked, setChosen, change, brushSize, viewFov, canvas, rayFor, brush, addsDetail, bothSides, strength, viewCam,
    pointer, local,
  } = had;
  // ---- Sculpt Mode: brushes on a fine mesh, as Blender's. ----
  const sculptObj = (sculpting && doc?.objects.find((o) => o.id === sculpting && o.mesh)) || null;
  /** In or out of Sculpt mode on the chosen shape; a shape not yet fine enough is cut finer first (in the same undo). */
  const toggleSculpt = () => {
    if (sculpting) { setSculpting(null); setStroke(null); if (ring.current) ring.current.hidden = true; return; }
    const o = doc?.objects.find((x) => x.id === chosen.at(-1));
    const e = o && !o.hidden ? toEditable(asBuilt(o)) : null;
    if (!o || !e?.mesh) { setNote('Choose a shape first: then Sculpt shapes it with brushes.'); return; }
    if (modalNow.current) finishModal(false);
    setEditing(null);
    setPicked([]);
    setChosen([o.id]);
    if (asBuilt(o).kind !== 'mesh' || e.mesh.positions.length / 3 < SCULPT_DETAIL) {
      const fine = densify(e.mesh);
      change((d) => { d.objects = d.objects.map((x) => (x.id === o.id ? { ...e, mesh: fine } : x)); });
    }
    setSculpting(o.id);
  };
  /** More detail: every triangle cut in four, as far as a sculpt may go. */
  const finerNow = () => {
    if (!sculptObj?.mesh) return;
    const n = sculptObj.mesh.positions.length / 3;
    if (n * 4 > MAX_SCULPT_CORNERS) { setNote('It has as much detail as a sculpt here can take.'); return; }
    const fine = densify(sculptObj.mesh, n + 1);
    const id = sculptObj.id;
    change((d) => { d.objects = d.objects.map((x) => (x.id === id ? { ...x, mesh: fine } : x)); });
  };
  /** The brush's radius in the world, at `depth` from the eye: its size on screen, there. */
  const brushReach = (depth: number) => (brushSize * 2 * depth * Math.tan(viewFov / 2)) / (canvas.current?.clientHeight || 1);
  /** A stroke: dabs along the way the pointer goes on the surface, kept in one undo when the button is let go. */
  const startStroke = (e: ReactPointerEvent): boolean => {
    const o = sculptObj;
    if (!o?.mesh) return false;
    const clay: Clay = { ...o.mesh, positions: [...o.mesh.positions], indices: [...o.mesh.indices], ...(o.mesh.faces ? { faces: [...o.mesh.faces] } : {}), ...(o.mesh.uvs ? { uvs: [...o.mesh.uvs] } : {}), ...(o.mesh.masked ? { masked: [...o.mesh.masked] } : {}) };
    const mm = matrixOf(o);
    const inv = invertAffine(mm);
    const toLocal = (p: Vec3): Vec3 => [inv[0]! * p[0] + inv[4]! * p[1] + inv[8]! * p[2] + inv[12]!, inv[1]! * p[0] + inv[5]! * p[1] + inv[9]! * p[2] + inv[13]!, inv[2]! * p[0] + inv[6]! * p[1] + inv[10]! * p[2] + inv[14]!];
    const wayLocal = (v: Vec3): Vec3 => [inv[0]! * v[0] + inv[4]! * v[1] + inv[8]! * v[2], inv[1]! * v[0] + inv[5]! * v[1] + inv[9]! * v[2], inv[2]! * v[0] + inv[6]! * v[1] + inv[10]! * v[2]];
    const scale = (Math.abs(o.scale[0]) + Math.abs(o.scale[1]) + Math.abs(o.scale[2])) / 3 || 1;
    const { positions } = clay;
    /** The mesh as it stands, for the view: its lists are written on, so they are copied. */
    const now = (): Clay => ({ ...clay, positions: [...positions], indices: [...clay.indices], ...(clay.masked ? { masked: [...clay.masked] } : {}), ...(clay.uvs ? { uvs: [...clay.uvs] } : {}) });
    const hitAt = (clientX: number, clientY: number) => {
      const ray = rayFor(clientX, clientY);
      const t = meets(clay, toLocal(ray.o), wayLocal(ray.d));
      if (t === null) return null;
      const p = add3(ray.o, scale3(ray.d, t));
      return { world: p, local: toLocal(p), radius: brushReach(t) / scale };
    };
    const first = hitAt(e.clientX, e.clientY);
    if (!first) return false;
    const smoothing = e.shiftKey && brush !== 'grab';
    const kind: Brush = smoothing ? 'smooth' : brush;
    let last = first.local, touched = false;
    const touch = (at: Vec3, radius: number, invert: boolean, by?: Vec3) => {
      if (kind === 'grab') return;
      if (addsDetail && NEEDS_DETAIL.has(kind)) detailed(clay, at, radius, radius * FINE, bothSides);
      dab(clay, { brush: kind, at, radius, strength, invert, both: bothSides, ...(by ? { by } : {}) });
      touched = kind !== 'pull' || !!by;
    };
    // Grab: what the brush caught at the start follows the pointer, across the plane facing the view where it began.
    const start = kind === 'grab' ? [...positions] : null;
    const caught = kind === 'grab' ? caughtBy(clay, first.local, first.radius, bothSides) : [];
    const eye = eyeOf(viewCam);
    const facing = (() => { const f = sub3(first.world, eye); const l = Math.hypot(...f) || 1; return [f[0] / l, f[1] / l, f[2] / l] as Vec3; })();
    touch(first.local, first.radius, e.ctrlKey || e.metaKey);
    setStroke({ id: o.id, mesh: now() });
    let frame = 0;
    const show = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; setStroke({ id: o.id, mesh: now() }); }); };
    const move = (ev: PointerEvent) => {
      pointer.current = local(ev.clientX, ev.clientY);
      placeRing(ev.clientX, ev.clientY);
      if (start || kind === 'pull') {
        const ray = rayFor(ev.clientX, ev.clientY);
        const along = ((first.world[0] - ray.o[0]) * facing[0] + (first.world[1] - ray.o[1]) * facing[1] + (first.world[2] - ray.o[2]) * facing[2]) / ((ray.d[0] * facing[0] + ray.d[1] * facing[1] + ray.d[2] * facing[2]) || 1);
        const to: Vec3 = [ray.o[0] + ray.d[0] * along, ray.o[1] + ray.d[1] * along, ray.o[2] + ray.d[2] * along];
        if (start) grabBoth(start, positions, caught, wayLocal(sub3(to, first.world)), Math.min(1, strength * 2));
        else {
          // Pull out: a little at a time, so what it has pulled is caught again and corners are added behind it.
          const end = toLocal(to), whole = sub3(end, last), far = Math.hypot(...whole), steps = Math.min(40, Math.ceil(far / (first.radius * 0.15)));
          if (!steps) return;
          const by = scale3(whole, 1 / steps);
          for (let k = 0; k < steps; k++) { touch(last, first.radius, false, by); last = add3(last, by); }
        }
        touched = true;
        show();
        return;
      }
      const hit = hitAt(ev.clientX, ev.clientY);
      if (!hit) return;
      // A dab every fifth of the radius along the way, so a quick stroke is as even as a slow one.
      const gap = Math.hypot(hit.local[0] - last[0], hit.local[1] - last[1], hit.local[2] - last[2]);
      const spacing = Math.max(1e-6, hit.radius * 0.2);
      if (gap < spacing) return;
      const steps = Math.min(32, Math.floor(gap / spacing));
      const by = scale3(sub3(hit.local, last), 1 / steps);
      for (let k = 1; k <= steps; k++) touch(add3(last, scale3(by, k)), hit.radius, ev.ctrlKey || ev.metaKey, by);
      last = hit.local;
      show();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (frame) cancelAnimationFrame(frame);
      setStroke(null);
      if (!touched) return;
      const id = o.id;
      const kept = { ...clay, positions: positions.map((v) => Math.round(v * 1e5) / 1e5) };
      change((d) => { d.objects = d.objects.map((x) => (x.id === id && x.mesh ? { ...x, mesh: kept } : x)); });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return true;
  };
  /** The brush's circle, under the pointer while sculpting. */
  const placeRing = (clientX: number, clientY: number) => {
    const el = ring.current;
    if (!el) return;
    const r = canvas.current!.getBoundingClientRect();
    el.hidden = false;
    el.style.transform = `translate(${clientX - r.left - brushSize}px, ${clientY - r.top - brushSize}px)`;
  };
  return {
    sculptObj, toggleSculpt, finerNow, startStroke, placeRing,
  };
}

export type WithSculpting3d = WithStartingMoves & ReturnType<typeof sculpting3d>;
