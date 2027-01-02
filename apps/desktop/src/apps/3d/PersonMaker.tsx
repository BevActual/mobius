/** The person maker: a person fills the window, and any spot of them is pulled into shape by hand. */
import './material-maker.css';
import './person-maker.css';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { IconButton, Menu, Select, Switch, WindowButtons, barIcon } from '../../ui';
import { FOV, VIEWS, rayAt, viewProj, type Camera } from '../cad/cad-view';
import { onScreen } from '../cad/cad-dims';
import { hitTriangles } from './scene-edit';
import type { SceneDoc, SceneObject, Vec3 } from './scene-format';
import { withHair } from './scene-hair';
import { shapeOf } from './scene-modifiers';
import { MOST_FACES } from './scene-face';
import { MOODS, PARTS, STARTERS, WORN, bodyFor, dressed, facesAt, ourPicture, partsOf, peopleReady, peopleVersion, pulledPerson, pullsAt, startFrom, wornOf, type EyeColour, type Mood, type Person } from './scene-people';
import type { Pull } from './scene-pull';
import { SkinOf, type Placing } from './PersonSkin';
import { findAt, placeOn, rolledOut, type Mark } from './scene-skin';
import { AllHair } from './PersonHair';
import { ExpressionOf } from './PersonLook';
import { EXPRESS } from './scene-express';
import { BodyOf, HairOf, PartSliders, touchedIn } from './ScenePerson';
import { SceneRendered } from './SceneRendered';
import { SceneRenderer, geometryCache } from './scene-view';
import { usePictures } from './pictures';

const TABS = {
  face: ['Face', 'M10 3c-3.500 0-5.500 2.600-5.500 6.500S6.800 17 10 17s5.500-3.600 5.500-7.500S13.500 3 10 3ZM7.800 8.500v.6M12.200 8.500v.6M7.900 12.600c1.300 1 2.900 1 4.200 0'],
  skin: ['Skin and eyes', 'M10 3c3 3.800 4.500 6 4.500 8.700a4.500 4.500 0 0 1-9 0C5.500 9 7 6.800 10 3Z'],
  hair: ['Hair', 'M4.500 16.500C3 8 6 3.500 10 3.500s7.500 4.500 5.500 13M7.500 15.500c-.8-5 0-7.500 2.500-9 1.700 1.700 3 4 2.500 9'],
  look: ['Expression', 'M10 3.200a6.800 6.800 0 1 0 0 13.600 6.800 6.800 0 0 0 0-13.600ZM7 11.800c1.500 2.200 4.500 2.200 6 0M7.800 8v.5M12.200 8v.5'],
  body: ['Body', 'M10 2.800a1.900 1.900 0 1 0 0 3.800 1.900 1.900 0 0 0 0-3.800ZM10 6.800v5.400M5 8.800h10M10 12.200 7.600 17M10 12.200l2.400 4.800'],
  wears: ['Clothes', 'M7 3.500 3 6l1.500 3L6 8.300v8.200h8V8.300l1.500.7L17 6l-4-2.500c-.8 1.600-5.200 1.600-6 0Z'],
} as const;
type Tab = keyof typeof TABS;
const NEAR: readonly Tab[] = ['face', 'skin', 'hair', 'look'];
const FACE_PARTS: readonly string[] = ['face', 'brows', 'lashes', 'eyes', 'mouth'];
const part = (v: number) => `${Math.round(v * 100)}%`;
const reduce = <T,>(list: Iterable<T>, far: (v: T) => number): T | undefined => { let best: T | undefined, most = -Infinity; for (const v of list) { const f = far(v); if (f > most) { most = f; best = v; } } return best; };

/** In a photographer's studio: one large soft light from the side, a weaker one from behind, and a little from everywhere. */
function studio(p: Person, near: boolean): SceneDoc {
  const h = p.height, k = near ? 1 : 2, light = (id: string, at: Vec3, power: number, size: number, colour: string): SceneObject => { const to: Vec3 = [0, 0, near ? h * 0.93 : h * 0.55], d = [to[0] - at[0], to[1] - at[1], to[2] - at[2]], flat = Math.hypot(d[0]!, d[1]!); return { id, name: id, kind: 'light', at, turn: [(Math.atan2(flat, -d[2]!) * 180) / Math.PI, 0, (Math.atan2(-d[0]!, d[1]!) * 180) / Math.PI], scale: [1, 1, 1], light: { type: 'area', power, size, colour } }; };
  return { version: 1, world: { colour: '#55585e', strength: 0.55 }, objects: [...partsOf(p, 'Person', { at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1] }),
    light('key', [-0.9 * k, -1.2 * k, h * 0.93 + 0.45 * k], 34 * k * k, 0.8 * k, '#fff3e6'), light('fill', [1.3 * k, -1 * k, h * 0.93], 7 * k * k, 1.2 * k, '#dfe8ff'), light('back', [0.7 * k, 1.1 * k, h * 0.93 + 0.5 * k], 26 * k * k, 0.5 * k, '#ffffff'),
    ...(near ? [] : [{ id: 'floor', name: 'floor', kind: 'plane' as const, at: [0, 0, 0] as Vec3, turn: [0, 0, 0] as Vec3, scale: [30, 30, 1] as Vec3, material: { colour: '#4b4d52', metal: 0, rough: 0.9 } }])] };
}
const eyesAt = (p: Person) => { const P = bodyFor(p)?.parts.get(p.real ? 'eyes' : 'lashes')?.mesh.positions; if (!P?.length) return p.height * 0.93; let z = 0; for (let i = 2; i < P.length; i += 3) z += P[i]!; return z / (P.length / 3); };
const camFor = (p: Person, tab: Tab): Camera => (NEAR.includes(tab) ? { ...VIEWS.front, dist: tab === 'hair' ? 1 : 0.72, target: [0, -0.02, eyesAt(p) - 0.035] } : { ...VIEWS.front, dist: p.height * 2, target: [0, 0, p.height * 0.5] });

/** A spot of the skin under the pointer: which triangle, how much of each of its corners, and where on its picture. */
interface Spot { part: string; tri: number; of: Vec3; at: Vec3; uv: [number, number] }
interface Held { part: string; corner: number; at: Vec3; pulls: Pull[]; region: string | null }
/** Which part of `PARTS` a spot belongs to: the one whose sliders do the most just there. */
const regionOf = (pulls: readonly Pull[]): string | null => { const best = reduce(pulls, (x) => Math.hypot(...x.plus) ** 2 / x.whole), k = best?.key.replace(/:[lr]$/, ''); return k && best!.on === 'express' ? Object.keys(EXPRESS).find((id) => k in EXPRESS[id]!.has) ?? null : k ? Object.keys(PARTS).find((id) => k in PARTS[id]!.has) ?? null : null; };

/** The person, pulled at. Beside them, a drag goes round. */
function Stage({ p, tab, apart, whole, placing, chosen, onRegion, onChange, onPlace, onChoose, onCovered }: { p: Person; tab: Tab; apart: boolean; onRegion: (id: string) => void; onChange: (p: Person, drag: string) => void;
  /** All of the person, though it is the skin that is changed. */ whole: boolean; /** What a click or a stroke puts on the skin. */ placing: Placing | null; /** The mark being changed. */ chosen: number | null; onPlace: (m: Mark) => void; onChoose: (i: number | null, at?: Pick<Mark, 'on' | 'at'>) => void; /** A thing worn is in the way. */ onCovered: (what: string) => void }) {
  const near = NEAR.includes(tab) && !whole, [ready, setReady] = useState(peopleVersion());
  useEffect(() => { let on = true; void peopleReady([p]).then(() => on && setReady(peopleVersion())); return () => { on = false; }; }, [p]);
  const bare = useMemo(() => studio(p, near), [p, near, ready]), geometry = useMemo(() => geometryCache(shapeOf), []), first = useMemo(() => camFor(p, near ? tab : 'body'), [tab, near, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const [turned, setTurned] = useState<{ of: Camera; cam: Camera } | null>(null), cam = turned?.of === first ? turned.cam : first;
  const [there, setThere] = useState(false), [failed, setFailed] = useState(false), [size, setSize] = useState(0), [spot, setSpot] = useState<Held | null>(null), [holding, setHolding] = useState(false);
  // Hair is combed again once the hand lets go; until then it stays as it was.
  const settled = useRef(bare); if (!holding) settled.current = bare;
  const hair = useMemo(() => withHair(settled.current, 0, null).objects.filter((o) => o.hairOf), [settled.current]), doc = useMemo(() => ({ ...bare, objects: [...bare.objects, ...hair] }), [bare, hair]); // eslint-disable-line react-hooks/exhaustive-deps
  const { pictures, come } = usePictures(doc), canvas = useRef<HTMLCanvasElement>(null), view = useRef<SceneRenderer | null>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try { view.current = new SceneRenderer(canvas.current!); view.current.look = 'lit'; view.current.clean = true; } catch { return undefined; }
    const watch = new ResizeObserver(() => setSize((v) => v + 1)); watch.observe(canvas.current!);
    const of = canvas.current!;
    // A large view's memory is given back at once, not when the browser comes round to it.
    return () => { watch.disconnect(); view.current?.dispose(); view.current = null; window.setTimeout(() => { if (!of.isConnected) of.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext(); }); };
  }, []);
  useEffect(() => { const v = view.current; if (!v) return; v.pictures = pictures; v.draw(doc, geometry, cam); }, [doc, cam, come, size, geometry, pictures]);
  const rect = () => box.current!.getBoundingClientRect();
  /** What is under the pointer: the corner of the person nearest to it. */
  const under = (x: number, y: number): Held | null => {
    const r = rect(), ray = rayAt(cam, r.width / r.height, ((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), body = bodyFor(p); if (!body) return null;
    let best: { t: number; part: string; tri: number } | null = null;
    for (const [name, s] of body.parts) {
      if (near && !FACE_PARTS.includes(name) && name !== 'body') continue;
      const P = s.mesh.positions, at = new Array<Vec3>(P.length / 3); for (let i = 0; i < at.length; i++) at[i] = [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!];
      const hit = hitTriangles(at, s.mesh.indices, ray); if (hit && (!best || hit.t < best.t)) best = { ...hit, part: name };
    }
    if (!best) return null;
    const s = body.parts.get(best.part)!.mesh, hit = [0, 1, 2].map((k) => ray.o[k]! + ray.d[k]! * best!.t), of = [0, 1, 2].map((k) => s.indices[best!.tri * 3 + k]!), corner = reduce(of, (c) => -Math.hypot(...[0, 1, 2].map((k) => s.positions[c * 3 + k]! - hit[k]!)))!, pulls = tab === 'look' && p.real ? facesAt(p, best.part, corner, apart) : pullsAt(p, best.part, corner, apart);
    return { part: best.part, corner, at: [0, 1, 2].map((k) => s.positions[corner * 3 + k]!) as Vec3, pulls, region: regionOf(pulls) };
  };
  /** The same for what is on the skin: the nearest thing there, be it skin or not. */
  const spotAt = (x: number, y: number): Spot | null => {
    const r = rect(), ray = rayAt(cam, r.width / r.height, ((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), body = bodyFor(p); if (!body) return null;
    let best: { t: number; part: string; tri: number } | null = null;
    for (const [name, s] of body.parts) { const P = s.mesh.positions, at = Array.from({ length: P.length / 3 }, (_, i): Vec3 => [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!]), hit = hitTriangles(at, s.mesh.indices, ray); if (hit && (!best || hit.t < best.t)) best = { ...hit, part: name }; }
    if (!best) return null;
    const s = body.parts.get(best.part)!.mesh, hit = [0, 1, 2].map((k) => ray.o[k]! + ray.d[k]! * best!.t) as Vec3, c = [0, 1, 2].map((k) => s.indices[best!.tri * 3 + k]!), [a, b, d] = c.map((i) => [0, 1, 2].map((k) => s.positions[i * 3 + k]! - hit[k]!)) as [Vec3, Vec3, Vec3], area = (v: Vec3, w: Vec3) => Math.hypot(v[1] * w[2] - v[2] * w[1], v[2] * w[0] - v[0] * w[2], v[0] * w[1] - v[1] * w[0]), parts = [area(b, d), area(d, a), area(a, b)], sum = parts[0]! + parts[1]! + parts[2]! || 1, of = parts.map((v) => v / sum) as Vec3;
    return { part: best.part, tri: best.tri, of, at: hit, uv: [0, 1].map((k) => Math.round(c.reduce((t, i, n) => t + s.uvs![i * 2 + k]! * of[n]!, 0) * 1e5) / 1e5) as [number, number] };
  };
  const [stroke, setStroke] = useState<[number, number][] | null>(null), [moved, setMoved] = useState<[number, number] | null>(null);
  /** Where a mark is in the window; null when it can't be seen from here. */
  const markAt = (m: Mark): [number, number] | null => {
    const s = bodyFor(p)?.parts.get(m.on)?.mesh, r = box.current && rect(), on = s && findAt(s as Parameters<typeof findAt>[0], m.at); if (!s || !r || !on) return null;
    const at = [0, 1, 2].map((k) => [0, 1, 2].reduce((t, c) => t + s.positions[s.indices[on.tri * 3 + c]! * 3 + k]! * on.part[c]!, 0)) as Vec3, to = onScreen(viewProj(cam, r.width / r.height), r.width, r.height, at), seen = to && spotAt(to[0] + r.left, to[1] + r.top);
    return to && seen && Math.hypot(seen.at[0] - at[0], seen.at[1] - at[1], seen.at[2] - at[2]) < 0.012 ? [to[0], to[1]] : null;
  };
  const marks = tab === 'skin' ? p.real?.marks ?? [] : [], mark = chosen === null ? undefined : marks[chosen], ring = mark && !moved ? markAt(mark) : moved;
  const onSkin = (e: ReactPointerEvent<HTMLDivElement>): boolean => {
    const spot = spotAt(e.clientX, e.clientY), r = rect(), el = e.currentTarget; if (!spot) return false;
    const on = spot.part === 'face' || spot.part === 'body' ? spot.part : null, follow = (move: (m: PointerEvent) => void, done: (m: PointerEvent) => void) => { el.setPointerCapture(e.pointerId); const end = (m: PointerEvent) => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); done(m); }; el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); };
    if (placing) {
      if (!on) { onCovered(WORN[spot.part]?.name ?? 'This'); return true; }
      const base: Mark = { ...placing.mark, on, at: spot.uv };
      if (!placing.draw) { onPlace(base); return true; }
      const s = bodyFor(p)!.parts.get(on)!.mesh as Parameters<typeof rolledOut>[0], flat = rolledOut(s, { tri: spot.tri, part: spot.of }, 0.22), lines: number[] = [0, 0], seen: [number, number][] = [[e.clientX - r.left, e.clientY - r.top]]; setStroke([...seen]);
      follow((m) => { const q = spotAt(m.clientX, m.clientY), to = q && q.part === on ? placeOn(s, flat, q.tri, q.of) : null; if (!to) return; const [lx, ly] = lines.slice(-2) as [number, number]; if (Math.hypot(to[0] - lx, to[1] - ly) < 0.0006) return; lines.push(...to.map((v) => Math.round(v * 1e5) / 1e5)); seen.push([m.clientX - r.left, m.clientY - r.top]); setStroke([...seen]); },
        () => { setStroke(null); if (lines.length < 4) { if (placing.mark.kind === 'scar') onPlace(base); return; } const wide = Math.max(...[0, 1].map((k) => { const v = lines.filter((_, i) => i % 2 === k); return Math.max(...v) - Math.min(...v); })); onPlace({ ...base, size: Math.max(0.01, Math.round(wide * 1000) / 1000), lines: [lines] }); });
      return true;
    }
    const near_ = marks.flatMap((m, i) => { const at = markAt(m); return at ? [{ i, d: Math.hypot(at[0] - (e.clientX - r.left), at[1] - (e.clientY - r.top)) }] : []; }).sort((a, b) => a.d - b.d)[0];
    if (!near_ || near_.d > 26) { if (chosen !== null) onChoose(null); return false; }
    onChoose(near_.i); let last: Spot | null = null;
    follow((m) => { const q = spotAt(m.clientX, m.clientY); if (q && (q.part === 'face' || q.part === 'body') && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 3) { last = q; setMoved([m.clientX - r.left, m.clientY - r.top]); } }, () => { setMoved(null); if (last) onChoose(near_.i, { on: last.part as Mark['on'], at: last.uv }); });
    return true;
  };
  const wait = useRef(0);
  const look = (e: ReactPointerEvent) => { if (holding || e.buttons || tab === 'skin') return; const { clientX, clientY } = e; cancelAnimationFrame(wait.current); wait.current = requestAnimationFrame(() => setSpot(under(clientX, clientY))); };
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button > 2) return;
    if (tab === 'skin' && p.real && e.button === 0 && !e.altKey && onSkin(e)) return;
    const held = e.button === 0 && !e.altKey && tab !== 'skin' ? under(e.clientX, e.clientY) : null, x = e.clientX, y = e.clientY, el = e.currentTarget, from = cam, start = p, r = rect();
    el.setPointerCapture(e.pointerId); cancelAnimationFrame(wait.current);
    let move: (m: PointerEvent) => void;
    if (held?.pulls.length) {
      setSpot(held); setHolding(true); if (held.region) onRegion(held.region);
      // A point of the screen, as far away as what is held, in metres.
      const ahead: Vec3 = [-Math.cos(cam.pitch) * Math.cos(cam.yaw), -Math.cos(cam.pitch) * Math.sin(cam.yaw), -Math.sin(cam.pitch)], side: Vec3 = [-Math.sin(cam.yaw), Math.cos(cam.yaw), 0], up: Vec3 = [side[1] * ahead[2] - side[2] * ahead[1], side[2] * ahead[0] - side[0] * ahead[2], side[0] * ahead[1] - side[1] * ahead[0]];
      const deep = [0, 1, 2].reduce((t, k) => t + (held.at[k]! - (cam.target[k]! - ahead[k]! * cam.dist)) * ahead[k]!, 0), each = (2 * deep * Math.tan(FOV / 2)) / r.height, name = `pull ${performance.now()}`; let asked = 0;
      move = (m) => { cancelAnimationFrame(asked); asked = requestAnimationFrame(() => { const a = (m.clientX - x) * each, b = -(m.clientY - y) * each; if (Math.hypot(m.clientX - x, m.clientY - y) < 2) return; onChange(pulledPerson(start, held.pulls, [side[0] * a + up[0] * b, side[1] * a + up[1] * b, side[2] * a + up[2] * b]), name); }); };
    } else move = (m) => setTurned({ of: first, cam: e.button === 1 || e.shiftKey ? { ...from, target: [from.target[0], from.target[1], from.target[2] + ((m.clientY - y) * 2 * from.dist * Math.tan(FOV / 2)) / r.height] } : { ...from, yaw: from.yaw - (m.clientX - x) * 0.007, pitch: Math.min(1.4, Math.max(-0.6, from.pitch + (m.clientY - y) * 0.006)) } });
    const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); setHolding(false); setSpot(null); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  };
  const P = spot && bodyFor(p)?.parts.get(spot.part)?.mesh.positions, r = spot && box.current ? rect() : null, dot = P && r ? onScreen(viewProj(cam, r.width / r.height), r.width, r.height, [P[spot.corner * 3]!, P[spot.corner * 3 + 1]!, P[spot.corner * 3 + 2]!]) : null;
  return (
    <div ref={box} className="maker-stage person-stage" data-on={!!spot?.pulls.length || undefined} role="img" aria-label="The person, as they will look" onPointerDown={down} onPointerMove={look} onPointerLeave={() => !holding && setSpot(null)} onContextMenu={(e) => e.preventDefault()}
      data-placing={!!placing || undefined}
      onWheel={(e) => { // Nearer to what the pointer is on.
        const dist = Math.min(6, Math.max(0.16, cam.dist * Math.exp(e.deltaY * 0.001))), to = dist < cam.dist ? spotAt(e.clientX, e.clientY)?.at : undefined, k = 1 - dist / cam.dist; setTurned({ of: first, cam: { ...cam, dist, target: to ? (cam.target.map((v, i) => v + (to[i]! - v) * k) as Vec3) : cam.target } }); }}>
      {!failed && <SceneRendered doc={doc} cam={cam} fov={FOV} camera={null} pictures={pictures} picturesIn={come} busy={holding} paused={false} onPicture={setThere} onFail={() => setFailed(true)} />}
      <canvas ref={canvas} style={there && !failed ? { visibility: 'hidden' } : undefined} />
      {ring && <div className="person-ring" data-held={!!moved || undefined} style={{ left: ring[0], top: ring[1] }} />}
      {stroke && <svg className="person-stroke" aria-hidden="true"><polyline points={stroke.map((q) => q.join()).join(' ')} /></svg>}
      {dot && spot && spot.pulls.length > 0 && <div className="person-spot" data-held={holding || undefined} style={{ left: dot[0], top: dot[1] }}>{spot.region && !holding && <span>{(tab === 'look' && p.real ? EXPRESS : PARTS)[spot.region]?.name}</span>}</div>}
    </div>
  );
}

/** Three faces at the corners and the person somewhere between them: where the faces are, and how far to each the dot goes. */
const FACES_AT = [[50, 16], [13, 84], [87, 84]] as const, CORNERS = [[50, 42], [30, 80], [70, 80]] as const;
function MixOfFaces({ p, set }: { p: Person; set: (more: Partial<Person>, drag?: string) => void }) {
  const real = p.real!, box = useRef<HTMLDivElement>(null), starts = STARTERS.map((s) => s.person.real!.faces[0]!.face), faces = [...real.faces], three = useRef<number[]>([]);
  // The corners stay while the dot is moved, also those it has nothing of now.
  const kept = [...faces.map((f) => f.face), ...three.current.filter((f) => !faces.some((x) => x.face === f)), ...starts.filter((f) => !faces.some((x) => x.face === f))];
  if (!faces.every((f) => three.current.includes(f.face)) || three.current.length < MOST_FACES) three.current = kept.slice(0, MOST_FACES);
  const now = three.current, total = faces.reduce((t, f) => t + f.share, 0) || 1, shares = now.map((f) => (faces.find((x) => x.face === f)?.share ?? 0) / total), at = [0, 1].map((k) => shares.reduce((t, s, i) => t + s * CORNERS[i]![k]!, 0));
  const give = (to: readonly number[], drag?: string) => { const sum = to.reduce((a, b) => a + b, 0) || 1, all = now.map((face, i) => ({ face, share: Math.round((to[i]! / sum) * 1000) / 1000 })).filter((f) => f.share > 0.004); set({ real: { ...real, faces: all.length ? all : [{ face: now[0]!, share: 1 }] } }, drag); };
  const inTriangle = (x: number, y: number) => { const [a, b, c] = CORNERS, d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]), u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d; return [u, v, 1 - u - v].map((s) => Math.max(0, s)); };
  const drag = (e: ReactPointerEvent<HTMLElement>) => {
    const r = box.current!.getBoundingClientRect(), el = e.currentTarget, to = (m: { clientX: number; clientY: number }) => give(inTriangle(((m.clientX - r.left) / r.width) * 100, ((m.clientY - r.top) / r.height) * 100), 'mix');
    e.preventDefault(); el.focus(); el.setPointerCapture(e.pointerId); el.addEventListener('pointermove', to); const end = () => { el.removeEventListener('pointermove', to); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  };
  const keys = (e: KeyboardEvent) => { const d = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key]; if (!d) return; e.preventDefault(); give(inTriangle(at[0]! + d[0]!, at[1]! + d[1]!), 'mix'); };
  const swap = (i: number, face: number) => { const old = now[i]!; three.current = now.map((f, k) => (k === i ? face : f)); const has = faces.some((f) => f.face === old); set({ real: { ...real, faces: has ? faces.map((f) => (f.face === old ? { ...f, face } : f)) : faces } }); };
  const nameOf = (f: number) => STARTERS[starts.indexOf(f)]?.name ?? 'Another face';
  return (
    <div className="person-mix" ref={box} role="group" aria-label="Mix of faces">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={`M${FACES_AT.map((c) => c.join(' ')).join('L')}Z`} /></svg>
      {now.map((f, i) => <div key={i} className="person-corner" style={{ left: `${FACES_AT[i]![0]}%`, top: `${FACES_AT[i]![1]}%` }}><Menu label={`Face ${i + 1}: ${nameOf(f)}`} entries={[...STARTERS.flatMap((s, k) => (now.includes(starts[k]!) ? [] : [{ label: s.name, icon: <img className="person-tiny" src={ourPicture(`people:start-${k + 1}`) as string} alt="" />, run: () => swap(i, starts[k]!) }])), { label: 'Another face, by chance', run: () => swap(i, 100 + Math.floor(Math.random() * 1e6)) }]}
        trigger={<button type="button" aria-label={`Face ${i + 1}: ${nameOf(f)}, ${part(shares[i]!)}`}>{starts.includes(f) ? <img src={ourPicture(`people:start-${starts.indexOf(f) + 1}`) as string} alt="" draggable={false} /> : <b>{i + 1}</b>}</button>} /></div>)}
      <button type="button" className="person-dot" style={{ left: `${at[0]}%`, top: `${at[1]}%` }} aria-label={`Between the faces: ${now.map((f, i) => `${nameOf(f)} ${part(shares[i]!)}`).join(', ')}`} onPointerDown={drag} onKeyDown={keys} />
    </div>
  );
}

const EYES: { value: EyeColour; label: string }[] = [{ value: 'brown', label: 'Brown' }, { value: 'blue', label: 'Blue' }, { value: 'green', label: 'Green' }, { value: 'grey', label: 'Gray' }];
const NONE = 'none';

export function PersonMaker({ start, name, back = 'Scene', onDone, onClose }: { start: Person; name: string; /** Where leaving goes. */ back?: string; onDone: (p: Person) => void; onClose: () => void }) {
  const [p, setP] = useState(start), [tab, setTab] = useState<Tab>('face'), [region, setRegion] = useState<string | null>(null), [apart, setApart] = useState(false), [whole, setWhole] = useState(false), [placing, setPlacing] = useState<Placing | null>(null), [chosen, setChosen] = useState<number | null>(null), [note, setNote] = useState<string | null>(null);
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 3500); return () => window.clearTimeout(t); }, [note]);
  const tabNow = useRef(tab); tabNow.current = tab;
  const past = useRef<Person[]>([]), ahead = useRef<Person[]>([]), last = useRef({ of: '', at: 0 }), box = useRef<HTMLDivElement>(null);
  const give = (next: Person, drag = '') => { const t = performance.now(), same = !!drag && drag === last.current.of && (drag.startsWith('pull') || t - last.current.at < 700); if (!same) { past.current.push(p); ahead.current = []; } last.current = { of: drag, at: t }; setP(next); };
  const set = (more: Partial<Person>, drag?: string) => give({ ...p, ...more }, drag);
  const step = (from: Person[], to: Person[]) => { const was = from.pop(); if (!was) return; to.push(p); last.current.of = ''; setP(was); };
  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => { if (document.activeElement === document.body) box.current?.focus({ preventScroll: true }); });
  const marks = p.real?.marks ?? [], setMarks = (next: Mark[], drag?: string) => { const { marks: _marks, ...rest } = p.real!; set({ real: next.length ? { ...rest, marks: next } : rest }, drag); };
  const on = tab === 'body' ? 'build' : 'face', here = region && PARTS[region]?.on === on ? region : tab === 'face' ? 'nose' : null;
  const pick = useCallback((id: string) => { setRegion(id); if (tabNow.current !== 'look' || !(id in EXPRESS)) setTab(PARTS[id]!.on === 'build' ? 'body' : 'face'); }, []);
  const colourOf = (what: string, v: string) => set({ wear: p.wear.map((w) => (w.what === what ? { ...w, colour: v } : w)) }, `colour ${what}`);
  const wears = (label: string, kinds: readonly ('top' | 'bottom' | 'outfit' | 'shoes' | 'hat')[], none?: string) => {
    const now = p.wear.find((w) => kinds.includes(WORN[w.what]!.kind as 'top')), rest = p.wear.filter((w) => w !== now);
    return <div className="scene-worn"><Select label={label} value={now?.what ?? NONE} choices={[...(none ? [{ value: NONE, label: none }] : []), ...kinds.flatMap((k) => wornOf(k).map((value) => ({ value, label: WORN[value]!.name })))]} onChange={(v) => set({ wear: dressed(v === NONE ? rest : [...rest, { what: v }]) })} />
      {now && <input type="color" aria-label={`Color of the ${WORN[now.what]!.name.toLowerCase()}`} value={now.colour ?? WORN[now.what]!.colour ?? '#ffffff'} onChange={(e) => colourOf(now.what, e.target.value)} />}</div>;
  };
  const outfit = p.wear.some((w) => WORN[w.what]!.kind === 'outfit');
  const chips = (of: 'build' | 'face') => <div className="person-chips" role="radiogroup" aria-label={of === 'build' ? 'Part of the body' : 'Part of the face'}>{Object.entries(PARTS).filter(([, g]) => g.on === of).map(([id, g]) => <button key={id} type="button" role="radio" aria-checked={here === id} data-touched={touchedIn(p, id).length > 0 || undefined} onClick={() => setRegion(id)}>{g.name}</button>)}</div>;
  return createPortal(
    <div ref={box} className="maker person" role="dialog" aria-modal="true" aria-label="Person maker" tabIndex={-1} onKeyDown={(e) => {
      e.stopPropagation(); const typing = e.target instanceof HTMLInputElement && e.target.type === 'text';
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); if (placing) setPlacing(null); else onClose(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && tab === 'skin' && chosen !== null && !typing) { e.preventDefault(); setMarks(marks.filter((_, k) => k !== chosen)); setChosen(null); }
      if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) step(ahead.current, past.current); else step(past.current, ahead.current); }
      if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'y') { e.preventDefault(); step(ahead.current, past.current); }
    }}>
      <Stage p={p} tab={tab} apart={apart} onRegion={pick} onChange={give} whole={tab === 'skin' && whole} placing={tab === 'skin' ? placing : null} chosen={chosen} onCovered={(what) => setNote(`${what} is in the way. Change it under Clothes to reach the skin.`)}
        onPlace={(m) => { setMarks([...marks, m]); setChosen(marks.length); if (!placing?.draw) setPlacing(null); }} onChoose={(i, at) => { setChosen(i); if (i !== null && at) setMarks(marks.map((m, k) => (k === i ? { ...m, ...at } : m))); }} />
      <div className="person-rail" role="radiogroup" aria-label="What to change">{(Object.keys(TABS) as Tab[]).map((k) => <button key={k} type="button" role="radio" aria-checked={tab === k} aria-label={TABS[k][0]} title={TABS[k][0]} onClick={() => { setTab(k); setPlacing(null); setChosen(null); }}>{barIcon(TABS[k][1])}</button>)}</div>
      <section className="maker-card maker-turns" aria-label={TABS[tab][0]}>
        {tab === 'face' ? <>
          <div className="scene-faces">{STARTERS.map((s, i) => <button key={s.name} type="button" aria-label={s.name} title={s.name} onClick={() => give(startFrom(p, s.person))}><img src={ourPicture(`people:start-${i + 1}`) as string} alt="" draggable={false} /></button>)}</div>
          {chips('face')}
          {here && <PartSliders short p={p} id={here} apart={apart} onApart={setApart} set={set} />}
          {p.real && <><h3>Mix the whole face</h3><MixOfFaces p={p} set={set} /></>}
        </> : tab === 'body' ? <><BodyOf p={p} set={set} />{chips('build')}{here && <PartSliders short p={p} id={here} apart={apart} onApart={setApart} set={set} />}</>
          : tab === 'skin' ? <>
            <SkinOf p={p} set={set} placing={placing} onPlacing={(v) => { setPlacing(v); setChosen(null); }} chosen={chosen} onChosen={setChosen} onMarks={setMarks} onWhole={setWhole} eyes={<Select label="Eyes" value={p.eyes} choices={EYES} onChange={(v) => set({ eyes: v as EyeColour })} />} />
          </> : tab === 'hair' ? <AllHair p={p} set={set} head={<HairOf p={p} set={set} onPerson={give} swatch={null} />} />
            : tab === 'look' && p.real ? <ExpressionOf p={p} set={give} region={region} onRegion={setRegion} apart={apart} /> : tab === 'look' ? <div className="person-moods" role="radiogroup" aria-label="Expression">{([[NONE, 'At ease'], ...(Object.keys(MOODS) as Mood[]).map((k) => [k, MOODS[k].name])] as [string, string][]).map(([k, n]) => <button key={k} type="button" role="radio" aria-checked={(p.mood ?? NONE) === k} onClick={() => { const { mood: _mood, ...rest } = p; give(k === NONE ? rest : { ...rest, mood: k as Mood }); }}>{n}</button>)}</div>
              : <>{wears(outfit ? 'Outfit' : 'Top', ['top', 'outfit'])}{!outfit && wears('Bottom', ['bottom'])}{wears('Shoes', ['shoes'], 'Barefoot')}{wears('Hat', ['hat'], 'None')}</>}
      </section>
      {note ? <p className="maker-note person-hint" role="status">{note}</p> : placing ? <p className="maker-note person-hint">{placing.draw ? 'Draw on the skin. Drag beside the person to turn.' : 'Click where it goes.'}</p> : tab !== 'skin' && !past.current.length && <p className="maker-note person-hint">{tab === 'look' && p.real ? 'Pull at the face to change what it does.' : 'Pull at the person to shape them. Drag beside them to turn.'}</p>}
      <div className="maker-foot" role="toolbar" aria-label="Done">
        {tab === 'skin' ? <Switch className="person-both" label="Whole body" checked={whole} onChange={setWhole} /> : <Switch className="person-both" label="Pull both sides" checked={!apart} onChange={(v) => setApart(!v)} />}
        <button type="button" className="maker-use" onClick={() => onDone(p)}>Done</button>
      </div>
      <div className="maker-bar" data-tauri-drag-region>
        <button type="button" className="maker-back" onClick={onClose}>{barIcon('M12 5l-5 5 5 5')}{back}</button><strong>{name}</strong>
        <IconButton label="Undo" disabled={!past.current.length} onClick={() => step(past.current, ahead.current)} icon={barIcon('M7 5 3.500 8.500 7 12M3.500 8.500H12a4 4 0 0 1 0 8H9')} /><IconButton label="Redo" disabled={!ahead.current.length} onClick={() => step(ahead.current, past.current)} icon={barIcon('M13 5l3.500 3.500L13 12M16.500 8.500H8a4 4 0 0 0 0 8h3')} />
        <span data-tauri-drag-region /><WindowButtons />
      </div>
    </div>, document.body);
}
