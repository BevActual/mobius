import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { onCommand } from '../../common/basics/commands';
import { NotesSidebar, newItemIn, type SidebarWords } from '../../common/library/NotesSidebar';
import { EmptyState } from '../../common/basics/EmptyState';
import { EXAMPLE_LABEL, exampleStart, opensAsExample } from '../../common/library/examples';
import { RowCover, WorkWall, hasWork, useWall } from '../../common/library/WorkWall';
import { useUndo } from '../../common/basics/useUndo';
import type { NotesState } from '../../common/library/useNotes';
import { AppMenu, Button, Dialog, Menu, PanelLayout, PanelTab, PointMenu, Segmented, Select, Slider, Switch, ToolbarControls, ToolbarUndoFrom, useContextualTab, useListAside, useOneBar, useShowPanelTab, useToolbarTabs, type MenuEntry, type PanelSpec } from '../../ui';
import { SCENE_ICONS, ThreeDBar, type SceneHand, type ScenePart } from './ThreeDBar';
import { SceneObjects } from './SceneObjects';
import { SceneRendered } from './SceneRendered';
import { warmTracer } from './scene-trace-gl';
import { useDraw } from '../../common/basics/useDraw';
import { PictureMaker, renderShape } from './scene-render';
import { SCENE_MATERIALS, isMaterial, sizeOf, sizeWords, sized, stageOf } from './scene-materials';
import {
  DEFAULT_MATERIAL, IN_METRES, KIND_NAMES, LETTER_STYLES, MAX_LETTERS, MAX_MODIFIERS, MAX_SUBDIVIDE, MODIFIER_NAMES, SCENE_IDEAS, SOLID_NAMES, freshGroup, freshId, freshName, groupChosen, groupsOf, hitObject, withGroups, lookOf, matrixOf, newModifier, newObject, parseScene, restingHeight, scenePrompt, worldBox, pickObject, writeScene,
  lightSize, type Letters, type LetterStyle, type LightKind, type Line, type Modifier, type ModifierType, type ObjectKind, type SceneDoc, type SceneObject, type SkyKind, type SolidOp, type Vec3,
} from './scene-format';
import { applyModifiers, shapeOf } from './scene-modifiers';
import { letterProblem } from './scene-letters';
import { lineUp, type Lined, type Near } from './scene-lineup';
import { onSolids, partOf, partOut, solidProblem, solidsReady, solidsVersion } from './scene-solids';
import { MAX_SEGMENTS, bevel } from './scene-bevel';
import { base64Of, filmSeconds, momentOf, recordScene } from './scene-film';
import { cutWithClip } from '../video/motion/motion-render';
import { VideoDialog } from '../../common/media/VideoDialog';
import { DEFAULT_ANIMATION, FPS_CHOICES, MAX_FRAME, keyFrames, movedFrom, nextKey, playOn, posed, posedScene, setKey, withoutFall, type Animation } from './scene-anim';
import { FOV, VIEWS, eyeOf, framing, rayAt, viewProj, type Camera, type ViewName } from '../cad/cad-view';
import { PICTURE, SceneRenderer, cameraFrame, geometryCache, throughCamera, type EditOverlay, type Look } from './scene-view';
import {
  EDIT_MODES, chosenEdges, chosenFaces, deleteTriangles, extrude, hitTriangles, inset, invertAffine, loopCut, mergeCorners, middleOf, moveCorners, pickAfter, seenFrom, toEditable, toSegment,
  topologyOf, trianglesOfFaces, trianglesToDelete, wayToWorld, worldCorners, type EditMode, type MeshData, type Topology,
} from './scene-edit';
import { turnAbout } from './scene-turn';
import { BRUSHES, FINE, MAX_SCULPT_CORNERS, NEEDS_DETAIL, SCULPT_DETAIL, caughtBy, dab, densify, detailed, grabBoth, meets, type Brush, type Clay } from './scene-sculpt';
import { GLTF_PICTURE, fromGltf, toGlb, type PictureBytes } from './scene-gltf';
import { MakeModel, ModelTrial } from './SceneModel';
import { finishOf, intoScene, useModels } from './scene-model';
import { BonesLayer, CharacterInspector, MoveClips, movePrompt } from './SceneCharacter';
import { characterAt, cornersOf, freshCharacter, guessFor, joinedTo, jointsIn, poseOf, putOn, wayIn, withMove, withPose, type Character, type MoveName, type Pose as BodyPose } from './scene-character';
import { newFigure } from './scene-figure';
import { asPng, newPerson, ourPicture, partId, peopleVersion, withPerson, type Person } from './scene-people';
import { PersonInspector } from './ScenePerson';
import { KnifeLayer } from './SceneKnife';
import { LineDraw, LineGroup, LineLayer } from './SceneLine';
import { dissolve, edgeLoop, fill, grown, knife, linked, parted, quarter, softly } from './scene-cut';
import { MODIFIER_TYPES, ReshapeLines, modifierEntries } from './SceneReshape';
import { SurfaceBalls, SurfaceLines } from './SceneSurface';
import { withSurface } from './scene-surface';
import { FallInspector, FallPaths } from './SceneFalls';
import { HairGroup } from './SceneHair';
import { GROWN, GROUNDS, grownScene, groundFor, newGrown, patterns, placePrompt, type Dab, type GroundLook, type Grown, type Place } from './scene-places';
import { hourOf, setHour, setWeather } from './scene-weather';
import { LightAndWeather, PlaceInspector, PlantBrush, type Light } from './ScenePlaces';
import { PlaceRules, ThingLayer, brushWords, type Brushing } from './SceneWorld';
import { groundAt, madeWorld, movedGround, newWorld, partsOfWorld, standsAt, thingAt, worldProblem, type World } from './scene-worlds';
import { hangers, keptHanging, startsHanging } from './scene-cloth';
import { fallen, fallers, fallsReady, fallsVersion, keptAsKeys, loose, onFalls, withFalls } from './scene-falls';
import { FinishCompare, FinishShot } from './SceneFinish';
import { SENT, useFinish } from './scene-finish';
import './three-d-app.css';

/** A picture's file name, from its place among the scene's files (spaces come as %20 there). */
const nameOfRef = (ref: string) => { const last = ref.split('/').pop() ?? ref; try { return decodeURIComponent(last); } catch { return last; } };

export const SCENE_WORDS: SidebarWords = {
  app: '3D', group: 'folder', groups: 'Folders', item: 'scene', items: 'scenes', defaultGroup: 'Scenes',
  about: 'Scenes are kept as JSON files in your workspace: the objects, their materials, lights and cameras, in meters, so Mobius can read and change them too.',
};

export function ThreeDSidebar(props: { scene: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { scene, ...rest } = props;
  return <NotesSidebar notes={scene} words={SCENE_WORDS} picture={(p) => <RowCover kind="scene" app="scene" path={p.path} modified={p.modified} />} {...rest} />;
}

const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;
const KIND_ICON: Record<ObjectKind, ReactNode> = {
  cube: <><path d="M10 3 16 6v7l-6 3-6-3V6z" /><path d="M4 6l6 3 6-3M10 9v7" /></>,
  sphere: <><circle cx="10" cy="10" r="6.5" /><ellipse cx="10" cy="10" rx="6.5" ry="2.2" /></>,
  cylinder: <><ellipse cx="10" cy="5.5" rx="5.5" ry="2" /><path d="M4.5 5.5v9c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2v-9" /></>,
  cone: <><path d="M10 3 4.5 14.5M10 3l5.5 11.5" /><ellipse cx="10" cy="14.5" rx="5.5" ry="2" /></>,
  torus: <><ellipse cx="10" cy="10" rx="7" ry="4" /><ellipse cx="10" cy="10" rx="2.8" ry="1.3" /></>,
  plane: <path d="M2.5 13 8 7h9.5L12 13z" />,
  person: <><circle cx="10" cy="4.5" r="2" /><path d="M10 7v5M5.5 8.500 10 8l4.500.5M10 12l-3 5M10 12l3 5" /></>,
  text: <path d="M4.500 16 10 4l5.500 12M6.500 12h7" />,
  line: <><path d="M4 14.500c1-9 5 2 6-4s5-6 6-6" /><circle cx="4" cy="15" r="1.300" /><circle cx="16" cy="4.500" r="1.300" /></>,
  mesh: <><path d="M4 14 8 4l8 5-4 8z" /><path d="M8 4l4 13M4 14l12-5" /></>,
  light: <><circle cx="10" cy="8" r="4" /><path d="M8 14.5h4M8.5 17h3" /></>,
  camera: <><rect x="2.5" y="6" width="10" height="8" rx="1.5" /><path d="m12.5 9 5-2.5v7l-5-2.5" /></>,
};
/** How thick a line is drawn, in metres, until it is changed. */
const LINE_THICK = 0.08;
const PERSON_ICON = <Icon>{KIND_ICON.person}</Icon>;
const ADD_SOLIDS: Exclude<ObjectKind, 'mesh' | 'light' | 'camera'>[] = ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'text', 'line'];
const ADD_LIGHTS: { type: LightKind; label: string }[] = [{ type: 'point', label: 'Point light' }, { type: 'sun', label: 'Sun' }, { type: 'spot', label: 'Spot light' }, { type: 'area', label: 'Soft box' }];
const VIEW_BUTTONS: { id: ViewName | 'camera'; label: string; key: string }[] = [
  { id: 'front', label: 'Front', key: '1' }, { id: 'right', label: 'Right', key: '3' }, { id: 'top', label: 'Top', key: '7' }, { id: 'camera', label: 'Camera', key: '0' },
];
const AXES = ['X', 'Y', 'Z'] as const;
const UNIT: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

type Gesture = { kind: 'orbit' | 'pan'; x0: number; y0: number; cam: Camera; moved: boolean; pick?: { id: string | null; add: boolean; /** The tree or stone of a place that was pressed. */ thing?: string | null }; corners?: number[] };
/** G, R or S as Blender has them: the chosen objects follow the pointer until a click or Enter keeps it, Escape puts them back. */
interface Modal {
  kind: 'move' | 'turn' | 'scale' | 'inset' | 'bevel'; axis: 0 | 1 | 2 | null; x0: number; y0: number; x: number; y: number; snap: boolean; typed: string; start: SceneObject[]; pivot: Vec3; cam: Camera;
  /** A way to move along until X, Y or Z is pressed (an extrude's, along the faces' normal). */
  along?: Vec3;
  /** In Edit mode: the corners of the one object in `start` that change, rather than the objects themselves. */
  corners?: number[];
  /** The corners chosen before an extrude, given back if it is put back. */
  before?: number[];
  /** An inset's: for each of `corners`, which way it goes in the world for each metre of the ring's width. */
  ways?: Vec3[];
  /** A bevel's: how wide it may go (metres), how many faces across, and the bevel worked out again with another count. */
  limit?: number;
  segments?: number;
  remake?: (segments: number) => Pick<Modal, 'start' | 'corners' | 'ways' | 'limit' | 'segments'> | null;
  /** Dragged with a tool of the bar, and let go to keep: things move along the floor, turn about the upright and size with the drag. */
  drag?: boolean;
  /** What is near what moves, to line up with; `free` while Alt is held. */
  near?: Near;
  free?: boolean;
  /** A soft area: how much each corner round the chosen ones follows them, how far out, and that worked out again. */
  soft?: { at: Map<number, number>; reach: number; of: (reach: number) => Map<number, number> };
}
type ModalChange = { kind: 'move'; d: Vec3; lines?: Lined[] } | { kind: 'turn'; axis: Vec3; deg: number } | { kind: 'scale'; by: Vec3; k: number } | { kind: 'inset'; t: number } | { kind: 'bevel'; t: number; segments: number };

const round = (v: number, step = 1e-4) => Math.round(v / step) * step;
const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale3 = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];

/** Where a point of the world lands on the canvas, in CSS pixels from its top left. */
function toScreen(p: Vec3, cam: Camera, w: number, h: number, fov: number): [number, number] {
  const m = viewProj(cam, w / Math.max(1, h), fov);
  const x = m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!, y = m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!, ww = m[3]! * p[0] + m[7]! * p[1] + m[11]! * p[2] + m[15]!;
  const k = Math.abs(ww) < 1e-9 ? 1e-9 : ww;
  return [((x / k + 1) / 2) * w, ((1 - y / k) / 2) * h];
}

/** How far a drag goes along the floor, level with the pivot; null where the view is too level to tell. */
function onFloor(m: Modal, w: number, h: number, fov: number): Vec3 | null {
  const at = (x: number, y: number): Vec3 | null => {
    const ray = rayAt(m.cam, w / Math.max(1, h), (x / w) * 2 - 1, 1 - (y / h) * 2, fov);
    const t = (m.pivot[2] - ray.o[2]) / (ray.d[2] || 1e-9);
    return Math.abs(ray.d[2]) < 0.08 || t <= 0 ? null : add3(ray.o, scale3(ray.d, t));
  };
  const from = at(m.x0, m.y0), to = at(m.x, m.y);
  return from && to ? sub3(to, from) : null;
}

/** What G, R or S comes to so far: how far, how many degrees about which way, or how many times. */
export function modalChange(m: Modal, w: number, h: number, fov: number): ModalChange {
  const typed = m.typed !== '' && m.typed !== '-' && Number.isFinite(Number(m.typed)) ? Number(m.typed) : null;
  const pivotAt = toScreen(m.pivot, m.cam, w, h, fov);
  if (m.kind === 'move') {
    const dir = m.axis !== null ? UNIT[m.axis]! : m.along ?? null;
    let d: Vec3;
    if (typed !== null) d = scale3(dir ?? UNIT[0]!, typed);
    else if (dir) {
      // Along one way: as far as the pointer goes along that way's line on the screen.
      const a = toScreen(add3(m.pivot, dir), m.cam, w, h, fov);
      const sx = a[0] - pivotAt[0], sy = a[1] - pivotAt[1];
      const len2 = sx * sx + sy * sy;
      const t = len2 < 1e-6 ? 0 : ((m.x - m.x0) * sx + (m.y - m.y0) * sy) / len2;
      d = scale3(dir, m.snap ? Math.round(t * 10) / 10 : t);
    } else if (m.drag && !m.corners && onFloor(m, w, h, fov)) {
      d = onFloor(m, w, h, fov)!;
      if (m.snap) d = d.map((v) => Math.round(v * 10) / 10) as Vec3;
    } else {
      // The pointer's move, in the plane facing the eye through the pivot.
      const eye = eyeOf(m.cam);
      const depth = Math.hypot(...sub3(m.pivot, eye));
      const per = (2 * depth * Math.tan(fov / 2)) / Math.max(1, h);
      const { yaw, pitch } = m.cam;
      const right: Vec3 = [-Math.sin(yaw), Math.cos(yaw), 0];
      const up: Vec3 = [-Math.sin(pitch) * Math.cos(yaw), -Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch)];
      d = add3(scale3(right, (m.x - m.x0) * per), scale3(up, -(m.y - m.y0) * per));
      if (m.snap) d = d.map((v) => Math.round(v * 10) / 10) as Vec3;
    }
    let lines: Lined[] = [];
    if (m.near && typed === null && !m.snap && !m.free) {
      // Eight pixels on the screen, in metres where it is.
      const within = (8 * 2 * Math.hypot(...sub3(m.pivot, eyeOf(m.cam))) * Math.tan(fov / 2)) / Math.max(1, h);
      ({ d, lines } = lineUp(m.near, d, m.axis !== null ? [m.axis] : m.drag ? [0, 1] : [0, 1, 2], within));
    }
    return { kind: 'move', d: d.map((v) => round(v)) as Vec3, ...(lines.length ? { lines } : {}) };
  }
  if (m.kind === 'inset') {
    // The ring widens as the pointer goes in towards the middle, as Blender's.
    const eye = eyeOf(m.cam);
    const per = (2 * Math.hypot(...sub3(m.pivot, eye)) * Math.tan(fov / 2)) / Math.max(1, h);
    const r0 = Math.hypot(m.x0 - pivotAt[0], m.y0 - pivotAt[1]), r1 = Math.hypot(m.x - pivotAt[0], m.y - pivotAt[1]);
    let t = typed ?? Math.max(0, (r0 - r1) * per);
    if (typed === null && m.snap) t = Math.round(t * 10) / 10;
    return { kind: 'inset', t: round(Math.max(0, t)) };
  }
  if (m.kind === 'bevel') {
    // The bevel widens as the pointer goes out from the edges, as Blender's, up to as wide as it can go.
    const eye = eyeOf(m.cam);
    const per = (2 * Math.hypot(...sub3(m.pivot, eye)) * Math.tan(fov / 2)) / Math.max(1, h);
    const r0 = Math.hypot(m.x0 - pivotAt[0], m.y0 - pivotAt[1]), r1 = Math.hypot(m.x - pivotAt[0], m.y - pivotAt[1]);
    let t = typed ?? Math.max(0, (r1 - r0) * per);
    if (typed === null && m.snap) t = Math.round(t * 100) / 100;
    return { kind: 'bevel', t: round(Math.max(0, Math.min(t, (m.limit ?? Infinity) * 0.999))), segments: m.segments ?? 1 };
  }
  if (m.kind === 'turn') {
    const a0 = Math.atan2(m.y0 - pivotAt[1], m.x0 - pivotAt[0]), a1 = Math.atan2(m.y - pivotAt[1], m.x - pivotAt[0]);
    let deg = typed ?? (m.drag ? (m.x - m.x0) * 0.5 : (-(a1 - a0) * 180) / Math.PI);
    if (typed === null && m.snap) deg = Math.round(deg / 5) * 5;
    const eye = eyeOf(m.cam);
    const look = sub3(m.cam.target, eye);
    const l = Math.hypot(...look) || 1;
    // About the chosen axis, or about the line of sight (turning as the pointer goes round).
    return { kind: 'turn', axis: m.axis !== null ? UNIT[m.axis]! : m.drag ? UNIT[2]! : scale3(look, -1 / l), deg };
  }
  const r0 = Math.hypot(m.x0 - pivotAt[0], m.y0 - pivotAt[1]) || 1, r1 = Math.hypot(m.x - pivotAt[0], m.y - pivotAt[1]);
  let k = typed ?? (m.drag ? Math.exp((m.x - m.x0 - (m.y - m.y0)) * 0.005) : r1 / r0);
  if (typed === null && m.snap) k = Math.round(k * 10) / 10;
  return { kind: 'scale', by: m.axis === null ? [k, k, k] : (UNIT[m.axis]!.map((u) => (u ? k : 1)) as Vec3), k };
}

/** A point of the world as the change leaves it, about `pivot`. */
function changePoint(c: ModalChange, pivot: Vec3): (p: Vec3) => Vec3 {
  if (c.kind === 'inset' || c.kind === 'bevel') return (p) => p;
  if (c.kind === 'move') return (p) => add3(p, c.d);
  if (c.kind === 'scale') return (p) => add3(pivot, sub3(p, pivot).map((v, i) => v * c.by[i]!) as Vec3);
  const rad = (c.deg * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad), k = c.axis;
  return (p) => {
    const off = sub3(p, pivot);
    const dot = k[0] * off[0] + k[1] * off[1] + k[2] * off[2];
    const cross: Vec3 = [k[1] * off[2] - k[2] * off[1], k[2] * off[0] - k[0] * off[2], k[0] * off[1] - k[1] * off[0]];
    return add3(pivot, add3(add3(scale3(off, cos), scale3(cross, sin)), scale3(k, dot * (1 - cos))));
  };
}

/** The objects as the modal change leaves them, from where they started. */
export function applyModal(m: Modal, w: number, h: number, fov: number): SceneObject[] {
  const c = modalChange(m, w, h, fov);
  const at = changePoint(c, m.pivot);
  if (m.corners && (c.kind === 'inset' || c.kind === 'bevel') && m.ways) {
    const way = new Map(m.corners.map((corner, k) => [corner, m.ways![k]!]));
    return m.start.map((o) => moveCorners(o, new Set(m.corners), (p, corner) => add3(p, scale3(way.get(corner) ?? [0, 0, 0], c.t))));
  }
  if (m.soft) { const { at: how } = m.soft; return m.start.map((o) => moveCorners(o, new Set(how.keys()), (p, corner) => { const k = how.get(corner)!, q = at(p); return k === 1 ? q : add3(p, scale3(sub3(q, p), k)); })); }
  if (m.corners) { const set = new Set(m.corners); return m.start.map((o) => moveCorners(o, set, at)); }
  return m.start.map((o) => ({
    ...o,
    at: at(o.at).map((v) => round(v)) as Vec3,
    ...(c.kind === 'turn' ? { turn: turnAbout(o.turn, c.axis, c.deg).map((v) => round(v, 0.001)) as Vec3 } : {}),
    ...(c.kind === 'scale' ? { scale: o.scale.map((v, i) => round(v * c.by[i]!)) as Vec3 } : {}),
  }));
}

/** What the status line says while G, R or S is going on. */
function modalWords(m: Modal, c: ModalChange): string {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const axis = m.axis !== null ? ` along ${AXES[m.axis]}` : m.along && c.kind === 'move' ? ' along the normal' : '';
  if (c.kind === 'move') return `${m.corners ? 'Move corners' : 'Move'}${axis}: ${c.d.map(r).join(', ')} m${c.lines ? ` · in line with ${[...new Set(c.lines.map((l) => l.name))].join(' and ')}` : ''}`;
  if (c.kind === 'inset') return `Inset: ${m.typed || r(c.t)} m`;
  if (c.kind === 'bevel') return `Bevel: ${r(c.t)} m · ${c.segments} segment${c.segments === 1 ? '' : 's'} (wheel for more)`;
  if (c.kind === 'turn') return `Turn${m.axis === null ? '' : ` about ${AXES[m.axis]}`}: ${m.typed || r(c.deg)}°`;
  return `Scale${axis}: ${r(c.k)}×`;
}

/** How deep a finished picture goes: deeper than the view, which is there at once. */
const PICTURE_SAMPLES = 512;
/** Another depth, on this device: `mobius.scene.samples`, for a quick proof or an even cleaner picture. */
const samples = () => { try { return Math.min(8192, Math.max(1, Number(localStorage.getItem('mobius.scene.samples')) || PICTURE_SAMPLES)); } catch { return PICTURE_SAMPLES; } };
const NO_LISTS: readonly PanelSpec[] = [];

type SceneProps = { scene: NotesState; listPanels?: readonly PanelSpec[]; onAsk?: (prompt: string) => void; /** Settings, AI services. */ onServices?: () => void };

export function ThreeDView(props: SceneProps) {
  const { scene } = props;
  const wall = useWall(scene.page?.path);
  const example = [exampleStart('scene', scene, SCENE_WORDS.defaultGroup ?? 'Scenes')];
  if (scene.page && !wall.open) return <OpenScene {...props} onAll={wall.show} />;
  return (
    <PanelLayout app="scene" panels={props.listPanels ?? NO_LISTS}>
      <section className="scene-view scene-empty-view empty" data-wall={hasWork(scene) || undefined} aria-label="3D">
        {hasWork(scene)
          ? <WorkWall notes={scene} app="scene" item="scene" items="scenes" onNew={() => newItemIn(scene, null, SCENE_WORDS.defaultGroup)} onOpen={(f) => { wall.hide(); void scene.open(f.path, f.title); }} cover="scene" starts={example} />
          : <EmptyState waiting={!scene.loaded} app="scene" title="No scenes yet" line="Make 3D scenes: objects with materials, lights and a camera, in meters." action={{ label: 'New scene', run: () => newItemIn(scene, null, SCENE_WORDS.defaultGroup), keys: 'Ctrl+N' }} starts={example} startsLabel={EXAMPLE_LABEL} />}
      </section>
    </PanelLayout>
  );
}

function OpenScene({ scene, listPanels = NO_LISTS, onAsk, onAll, onServices }: SceneProps & { /** Every scene there is, on the wall. */ onAll: () => void }) {
  const one = useOneBar();
  const aside = useListAside(listPanels);
  const [part, setPart] = useState<ScenePart>('build');
  /** What a drag on an object does: choose it, or move, turn or size it. */
  const [hand, setHand] = useState<SceneHand>('select');
  const path = scene.page?.path ?? null;
  /** The scene as its file has it, and (`doc`) with every animated object where it is at the frame shown. */
  const people = useSyncExternalStore(onSolids, peopleVersion);
  const saved = useMemo(() => (scene.page ? parseScene(scene.text) : null), [scene.page, scene.text, people]);
  /** Moves on when how things fall has been worked out. */
  const falls = useSyncExternalStore(onFalls, fallsVersion);
  const falling = useMemo(() => saved && withFalls(saved), [saved, falls]); // eslint-disable-line react-hooks/exhaustive-deps
  /** A push being drawn in the view, for this object. */
  const [pushing, setPushing] = useState<string | null>(null);
  /** Play from the start as soon as how things fall is known. */
  const playFall = useRef(false);
  const anim = saved?.animation ?? DEFAULT_ANIMATION;
  const [frameNo, setFrameNo] = useState(anim.start);
  const [playing, setPlaying] = useState(false);
  /** A film being recorded (Ctrl+F12): how far it has got, how to stop it, and the Video project it goes to, if any. */
  const [filming, setFilming] = useState<{ done: number; stop: AbortController; project: string | null } | null>(null);
  const [toVideo, setToVideo] = useState<'film' | 'take' | null>(null);
  const finish = useFinish(path);
  /** Models made from pictures. The one being looked at stands in the scene, at `trialAt`, until it is kept. */
  const models = useModels(path), trial = models.trial;
  const [trialAt, setTrialAt] = useState<Vec3 | null>(null);
  const showTab = useShowPanelTab();
  /** Chosen objects, the active one last (as Blender's). */
  const [chosen, setChosen] = useState<string[]>([]);
  const [cam, setCam] = useState<Camera>(() => framing([-3, -3, 0], [3, 3, 2], VIEWS['3d'], 1.5, 1));
  const [look, setLook] = useState<Look>('solid');
  /** Whether the Rendered look has a picture of what is asked for; until then the Lit look stands in for it. */
  const [rendered, setRendered] = useState(false);
  /** A picture in the Rendered look being made (F12): how far it is, and how to stop it. */
  const [taking, setTaking] = useState<{ done: number; stop: AbortController } | null>(null);
  /** Looking through the scene's camera (0), until the view is turned. */
  const [through, setThrough] = useState<string | null>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const [adding, setAdding] = useState<{ x: number; y: number } | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [glFailed, setGlFailed] = useState(false);
  /** Edit mode (Tab): the object whose corners, edges and faces are being changed, and which of its corners are chosen. */
  const [editing, setEditing] = useState<string | null>(null);
  const [editMode, setEditMode] = useState<EditMode>('corner');
  /** Edit mode: whether what is near follows what is moved, and how far out (none yet: a fifth of the shape). */
  const [soft, setSoft] = useState(false), softReach = useRef<number | null>(null);
  const [cutting, setCutting] = useState(false);
  /** The point chosen of the line chosen, and whether one is being drawn. */
  const [linePoint, setLinePoint] = useState<number | null>(null), [drawing, setDrawing] = useState(false);
  useEffect(() => setLinePoint(null), [chosen]);
  const [picked, setPicked] = useState<number[]>([]);
  /** Sculpt mode: the object being sculpted, the brush, its size on screen and how hard it pushes; `stroke` is a stroke's mesh as it goes. */
  const [sculpting, setSculpting] = useState<string | null>(null);
  const [brush, setBrush] = useState<Brush>('draw');
  const [brushSize, setBrushSize] = useState(50);
  const [strength, setStrength] = useState(0.5);
  /** Both sides at once (across its own x), and corners added where a brush works. */
  const [bothSides, setBothSides] = useState(true), [addsDetail, setAddsDetail] = useState(true);
  const [stroke, setStroke] = useState<{ id: string; mesh: Clay } | null>(null);
  /** A character in a pose, on a path or with its moves being dragged, until it is let go. */
  const [trying, setTrying] = useState<{ name: string; pose?: BodyPose; path?: [number, number][]; moves?: Character['moves'] } | null>(null);
  /** The bones shown over a chosen character while animating, and the move chosen on the timeline. */
  const [bones, setBones] = useState(true);
  const [clip, setClip] = useState<number | null>(null);
  /** The brush for where something grows (Paint more) or does not (Rub out), and how wide it is: metres across the ground, from its middle. */
  const [planting, setPlanting] = useState<1 | -1 | null>(null);
  /** In a place made by rule: the rule that is open, the brush, the one tree that is chosen, and the path being drawn (null: one more). */
  const [rule, setRule] = useState<string | null>('land');
  const [brushing, setBrushing] = useState<Brushing | null>(null);
  const [thing, setThing] = useState<string | null>(null);
  const [pathing, setPathing] = useState<{ at: number | null } | null>(null);
  const worldNow = useRef<World | null>(null);
  const [plantSize, setPlantSize] = useState(1.5);
  const [worldBrush, setWorldBrush] = useState(5);
  const plantingWhat = chosen.join();
  useEffect(() => { setPlanting(null); setBrushing(null); setPathing(null); }, [plantingWhat, part, path]);
  // By what is chosen, not in which order: a click on another tree of the same place chooses the same things, another last.
  const chosenThings = [...chosen].sort().join();
  useEffect(() => { setThing(null); const o = saved?.objects.find((x) => x.id === chosen[0]); if (chosen.length === 1 && o?.place) setRule(o.place.part); }, [chosenThings, path]); // eslint-disable-line react-hooks/exhaustive-deps
  // While its corners are changed a character stands as it was built: that is what the file keeps.
  const built = !!editing || !!sculpting;
  const live = useMemo(() => (falling && trying && (trying.path || trying.moves) ? { ...falling, characters: falling.characters?.map((c) => (c.name === trying.name ? { ...c, ...(trying.path ? { path: trying.path } : {}), ...(trying.moves ? { moves: trying.moves } : {}) } : c)) } : falling), [falling, trying]);
  const solids = useSyncExternalStore(onSolids, solidsVersion), worldsIn = live?.worlds?.length ? solids : 0;
  const drawn = useMemo(() => (live ? posedScene(live, frameNo, built, trying?.pose ? { name: trying.name, pose: trying.pose } : null) : null), [live, frameNo, built, trying, worldsIn]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The scene to work in: hair is drawn beside its shapes, and is no thing of its own. */
  const doc = useMemo(() => (drawn?.objects.some((o) => o.hairOf) ? { ...drawn, objects: drawn.objects.filter((o) => !o.hairOf) } : drawn), [drawn]);
  /** Something as the file keeps it: a character's shapes where they were built, not where its bones have them now, and what falls where it starts. */
  const asBuilt = useCallback((o: SceneObject): SceneObject => (saved && (o.falls || o.hangs || o.place || (o.group && (saved.characters?.some((c) => c.name === o.group) || saved.places?.some((p) => p.name === o.group)))) ? saved.objects.find((x) => x.id === o.id) ?? o : o), [saved]);
  const ring = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const view = useRef<SceneRenderer | null>(null);
  const pointer = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const geometry = useMemo(() => geometryCache(shapeOf), []);
  /** Moves on when a join or a cut has been worked out: the view is drawn again with it. */
  /** Pictures on materials, loaded from the scene's files as they are first needed; the view is drawn again as each comes. */
  const pictures = useRef(new Map<string, HTMLImageElement | 'loading' | 'failed'>());
  const [picturesIn, setPicturesIn] = useState(0);
  const pictureOf = useCallback((ref: string): HTMLImageElement | null => {
    const had = pictures.current.get(ref);
    if (had instanceof HTMLImageElement) return had;
    const ours = ref.startsWith('data:') ? ref : ourPicture(ref);
    if (!had && path && (ours || window.mobius.scene?.asset)) {
      pictures.current.set(ref, 'loading');
      // A model not kept yet has its picture with it.
      void (ours ? Promise.resolve({ dataUrl: ours }) : window.mobius.scene!.asset!(path, ref)).then((got) => {
        if (isNotesFailure(got)) { pictures.current.set(ref, 'failed'); return; }
        const img = new Image();
        img.onload = () => { pictures.current.set(ref, img); setPicturesIn((n) => n + 1); };
        img.onerror = () => { pictures.current.set(ref, 'failed'); };
        img.src = got.dataUrl;
      }).catch(() => { pictures.current.set(ref, 'failed'); });
    }
    return null;
  }, [path]);
  const texPicker = useRef<HTMLInputElement>(null);
  useEffect(() => { pictures.current.clear(); setChosen([]); setModal(null); setThrough(null); setEditing(null); setPicked([]); setSculpting(null); setStroke(null); setTrying(null); setClip(null); setPushing(null); setPlaying(false); setFrameNo(saved?.animation?.start ?? DEFAULT_ANIMATION.start); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 4000); return () => window.clearTimeout(t); }, [note]);

  const lastDrag = useRef({ of: '', at: 0 });
  const history = useUndo('scene', path, scene.text, scene.edit);
  /**
   * A change to the scene. It starts from the scene at the frame shown; an animated object moved, turned or scaled
   * there gets a key at this frame (as Blender's auto keying), and the rest keep their place in the file as it was.
   */
  const change = useCallback((fn: (d: SceneDoc) => void, drag?: string, /** Part of the change before it, to be taken back with it. */ joined = false) => {
    if (!doc || !saved) return;
    const { run: _run, ...plain } = doc, base: SceneDoc = { ...plain, objects: doc.objects.map(asBuilt), ...(saved.characters ? { characters: saved.characters } : {}) };
    const next = structuredClone(base);
    fn(next);
    const before = new Map(base.objects.map((o) => [o.id, o]));
    const raw = new Map(saved.objects.map((o) => [o.id, o]));
    for (const o of next.objects) {
      const was = before.get(o.id), file = raw.get(o.id);
      if (!was?.keys?.length || !o.keys?.length || !file || was.falls || asBuilt(was) !== was) continue;
      if (movedFrom(o, was)) o.keys = setKey(o.keys, frameNo, o);
      else { o.at = file.at; o.turn = file.turn; o.scale = file.scale; }
    }
    // A place goes with its land.
    if (next.worlds) { next.worlds = next.worlds.filter((w) => next.objects.some((o) => o.place?.of === w.name && o.place.part === 'land')); if (!next.worlds.length) delete next.worlds; }
    // A character goes with the last of its things.
    if (next.characters) { next.characters = next.characters.filter((c) => next.objects.some((o) => o.group === c.name)); if (!next.characters.length) delete next.characters; }
    const text = writeScene(next);
    // A slider's drag is one step: its changes a moment apart are taken back together.
    const now = performance.now(), was = lastDrag.current;
    history.record(scene.text, text, joined || (!!drag && drag === was.of && (drag.startsWith('paint ') || now - was.at < 700)));
    lastDrag.current = { of: drag ?? '', at: now };
    scene.edit(text);
  }, [doc, saved, frameNo, scene, history, asBuilt]);
  const historyNow = useRef(history);
  historyNow.current = history;
  useEffect(() => {
    const offUndo = onCommand('undo', () => { historyNow.current.undo(); });
    const offRedo = onCommand('redo', () => { historyNow.current.redo(); });
    return () => { offUndo(); offRedo(); };
  }, []);

  const size = () => { const el = canvas.current; return { w: el?.clientWidth || 1, h: el?.clientHeight || 1 }; };
  const camObject = doc?.objects.find((o) => o.id === through && o.kind === 'camera') ?? null;
  // Turned from there, the view goes round what the camera looks at, near or far.
  const reach = useMemo(() => {
    if (!camObject || !doc) return 10;
    if (camObject.camera?.focus) return camObject.camera.focus;
    const ray = { o: camObject.at, d: lookOf(camObject) }, hit = pickObject(doc.objects.filter((o) => o.kind !== 'light' && o.kind !== 'camera'), geometry, ray);
    return hit ? Math.max(0.2, hitObject(hit, geometry(hit), ray) ?? 10) : 10;
  }, [camObject, doc, geometry]);
  const viewCam = camObject ? throughCamera(camObject, reach) : cam;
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
  const draw = useCallback(() => {
    const v = view.current;
    if (!v || !shown) return;
    const el = canvas.current!;
    const rgb = (c: string) => (c.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((x) => Number(x) / 255);
    const ink = rgb(getComputedStyle(el).color);
    if (ink.length === 3) v.ink = ink as Vec3;
    v.look = look === 'rendered' && !rendered ? 'lit' : look;
    v.chosen = editing ? [] : chosen;
    v.overlay = overlay;
    v.looking = camObject?.id ?? null;
    v.pictures = pictureOf;
    v.draw(shown, geometry, viewCam, viewFov);
  }, [shown, chosen, look, rendered, viewCam, viewFov, geometry, camObject, editing, overlay, pictureOf, picturesIn, solids]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawNow = useRef(draw);
  drawNow.current = draw;
  useDraw(draw);
  // Rendered is prepared once the scene has been open for a moment, so it is there when it is chosen.
  useEffect(() => { const t = window.setTimeout(warmTracer, 1500); return () => window.clearTimeout(t); }, []);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(() => { if (following.current) { frameNow.current('3d', true); following.current = true; } else drawNow.current(); });
    watch.observe(el);
    return () => watch.disconnect();
  }, [path]);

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
    setCam(framing(box.min.map((v, k) => (k < 2 ? v - alone : v)) as Vec3, box.max.map((v, k) => (k < 2 ? v + alone : v)) as Vec3, from, w / h, 0.5));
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
    const own = boxOf(start.filter(shaped)), grows = patterns(base), sets = new Map<string, SceneObject[]>();
    if (!own) return undefined;
    for (const o of base.objects) if (shaped(o) && !o.hidden && !start.some((s) => s.id === o.id) && !(o.group && grows.has(o.group))) { const key = o.group ? `group ${o.group}` : o.id; sets.set(key, [...(sets.get(key) ?? []), o]); }
    return { own, others: [...sets.values()].map((l) => ({ ...boxOf(l)!, name: l[0]!.group ?? l[0]!.name })) };
  };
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
      const hit = pickObject(doc!.objects, geometry, rayFor(e.clientX, e.clientY));
      if (!hit) return false;
      const ids = chosen.includes(hit.id) ? chosen : withGroups(doc!.objects, [hit.id]);
      setChosen(ids);
      startModal(kind, ids);
    }
    setModal((m) => m && { ...m, drag: true });
    // Let go anywhere, outside the view too, keeps it; a press that did not move only chooses.
    canvas.current?.setPointerCapture(e.pointerId);
    window.addEventListener('pointerup', () => { const m = modalNow.current; if (m?.drag) finishNow.current(Math.hypot(m.x - m.x0, m.y - m.y0) > 3 || m.typed !== ''); }, { once: true });
    return true;
  };

  const press = (e: ReactPointerEvent) => {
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
    const hit = pickObject(doc.objects, geometry, rayFor(e.clientX, e.clientY));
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
    const hit = pickObject(doc.objects, geometry, rayFor(e.clientX, e.clientY));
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
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The chosen shapes falling when it plays, or not. */
  const setFalls = (ids: readonly string[], on: boolean) => {
    const people = new Set((saved?.characters ?? []).map((c) => c.name)), ones = (saved?.objects ?? []).filter((o) => ids.includes(o.id) && shaped(o) && !(o.group && people.has(o.group)));
    if (!ones.length) { setNote(ids.length ? 'A character moves by its bones: things bounce off it, but it does not fall.' : 'Choose a shape first.'); return; }
    const which = new Set(ones.map((o) => o.id));
    playFall.current = on;
    // It falls from where it is at the start.
    changeNow.current((d) => { d.objects = d.objects.map((o) => { if (!which.has(o.id)) return o; if (!on) return withoutFall(o); const from = posed(saved!.objects.find((x) => x.id === o.id)!, anim.start); return { ...withoutFall(o), at: from.at, turn: from.turn, scale: from.scale, falls: o.falls ?? { made: 'wood' } }; }); });
    setPushing(null);
    if (!on) { setPlaying(false); setFrameNo(anim.start); }
  };
  /** The chosen shapes hanging like cloth, or like rope, when it plays. Upright they start held at the top; level, by nothing, so that they lie down over what is under them. */
  const setHangs = (ids: readonly string[]) => {
    const people = new Set((saved?.characters ?? []).map((c) => c.name)), which = new Set((saved?.objects ?? []).filter((o) => ids.includes(o.id) && shaped(o) && !o.person && !(o.group && people.has(o.group))).map((o) => o.id));
    if (!which.size) { setNote(ids.length ? 'A character moves by its bones, so it cannot hang. A shape beside it can, held where it touches it.' : 'Choose a shape first.'); return; }
    playFall.current = true;
    changeNow.current((d) => { d.objects = d.objects.map((o) => (which.has(o.id) && !o.hangs ? { ...withoutFall(o), hangs: startsHanging(saved!.objects.find((x) => x.id === o.id)!) } : o)); });
    setPushing(null);
  };
  /** The chosen cloths and ropes kept as they hang now: shapes that no longer move. */
  const keepHanging = async () => {
    if (!saved) return;
    const problem = await fallsReady(saved), run = withFalls(saved).run, ones = new Set(hangers(saved).filter((o) => chosen.includes(o.id)).map((o) => o.id));
    if (problem || !run?.cloths) { setNote(problem ?? 'How it hangs is still being worked out.'); return; }
    const kept = new Map(keptHanging(saved, run, frameNo, ones).objects.map((o) => [o.id, o]));
    setPlaying(false);
    changeNow.current((d) => { d.objects = d.objects.map((o) => (ones.has(o.id) ? { ...kept.get(o.id)! } : o)); });
    setNote('It keeps this shape now, and no longer moves.');
  };
  const keptHangingNow = (d: SceneDoc) => keptHanging(d, d.run, frameNo);
  const playAgain = () => { setPushing(null); setFrameNo(anim.start); setPlaying(true); };
  /** Every fall made into keys, which the things then follow. */
  const keepFalls = async () => {
    if (!saved) return;
    const problem = await fallsReady(saved), run = withFalls(saved).run;
    if (problem || !run) { setNote(problem ?? 'How it falls is still being worked out.'); return; }
    const kept = new Map(keptAsKeys({ ...saved, run }).objects.map((o) => [o.id, o])), many = fallers(saved).length;
    setPlaying(false);
    changeNow.current((d) => { d.objects = d.objects.map((o) => (o.falls ? { ...kept.get(o.id)!, at: o.at, turn: o.turn } : o)); });
    keysToView();
    setNote(many > 1 ? `${many} things follow keys now, as they fell.` : 'It follows its keys now, as it fell.');
  };

  const addModifier = (type: Exclude<ModifierType, 'combine'>) => {
    const ids = chosen.filter((id) => doc?.objects.some((o) => o.id === id && shaped(o) && (o.modifiers?.length ?? 0) < MAX_MODIFIERS));
    if (!ids.length) return;
    edit(ids, (o) => withModifier(o, type));
  };
  /** Apply: the modifiers down to number `i` made part of the object's mesh. */
  const applyModifier = async (id: string, i: number) => {
    const seen = doc?.objects.find((x) => x.id === id), o = seen && asBuilt(seen);
    if (!o) return;
    await solidsReady({ ...doc!, objects: [o] });
    const problem = solidProblem(o);
    if (problem) { setNote(problem); return; }
    const made = applyModifiers(o, i);
    if (!made) { setNote('That would make too big a mesh to keep'); return; }
    changeNow.current((d) => { d.objects = d.objects.map((x) => (x.id === id ? made : x)); });
    keysToView();
  };
  // ---- Characters: a group with bones in it. ----
  const personNamed = (name: string | null | undefined) => (name ? live?.characters?.find((c) => c.name === name) ?? null : null);
  const changePerson = (name: string, fn: (c: Character) => void, drag?: string) => change((d) => { const c = d.characters?.find((x) => x.name === name); if (c) fn(c); }, drag && `${drag} ${name}`);
  /** A ready-made character standing in the middle of the view, chosen. */
  /** In the middle of the view, or as near beside it as there is room to stand for something this much to each side of its middle. */
  const roomFor = (across: number, deep: number): Vec3 => {
    const x = round(viewCam.target[0], 0.01), y = round(viewCam.target[1], 0.01), boxes = (doc?.objects ?? []).filter((o) => shaped(o) && !o.hidden).map((o) => boxOf([o])!).filter((b) => b.max[2] > 0.1 && b.min[2] < 1.6);
    const free = (at: number) => boxes.every((b) => at + across < b.min[0] || at - across > b.max[0] || y + deep < b.min[1] || y - deep > b.max[1]);
    return [Array.from({ length: 40 }, (_, i) => round(x + Math.ceil(i / 2) * (i % 2 ? 0.4 : -0.4), 0.01)).find(free) ?? x, y, 0];
  };
  const addFigure = () => {
    if (!saved) return;
    const made = newFigure(saved.objects, roomFor(0.6, 0.3));
    change((d) => { d.objects.push(...made.objects); d.characters = [...(d.characters ?? []), made.character]; });
    setChosen(made.objects.map((o) => o.id));
    setBones(true);
    keysToView();
  };
  const addPerson = () => {
    if (!saved) return;
    const made = newPerson(saved.objects, roomFor(0.6, 0.3));
    change((d) => { d.objects.push(...made.objects); d.characters = [...(d.characters ?? []), { name: made.name, joints: jointsIn(made.objects)!, moves: [], poses: [] }]; });
    setChosen(made.objects.map((o) => o.id));
    if (look === 'solid') setLook('lit');
    keysToView();
  };
  /** Another build, another face, other clothes: its parts are made again, and it stays chosen. */
  const remakePerson = (name: string, p: Person, drag?: string) => {
    if (!saved) return;
    const next = withPerson(saved.objects, name, p);
    change((d) => { d.objects = withPerson(d.objects, name, p); }, drag && `person ${drag} ${name}`);
    setChosen(next.filter((o) => o.group === name).map((o) => o.id));
  };
  // ---- Make a model: from a picture, on this computer. ----
  // A made model stands where there is room, in the look that shows its colors, with the view on it.
  const trialId = trial?.take.id ?? null;
  useEffect(() => {
    if (!trial) { setTrialAt(null); return; }
    const [w, d, h] = trial.model.size, at = roomFor(w / 2 + 0.1, d / 2 + 0.1), s = size();
    setTrialAt(at);
    setPlaying(false);
    setThrough(null);
    following.current = false;
    showLight();
    setCam(framing([at[0] - w * 0.9, at[1] - d * 0.9, 0], [at[0] + w * 0.9, at[1] + d * 0.9, h * 1.15], { yaw: viewCam.yaw, pitch: viewCam.pitch }, s.w / s.h, 0.5));
  }, [trialId, path]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The made model kept: an object like any other, its picture with the scene's files. */
  const keepModel = async () => {
    if (!trial || !trialAt || !path) return;
    const of = trial, refs = new Map<string, string>();
    for (const url of new Set(of.model.objects.flatMap((o) => (o.material?.texture ? [o.material.texture] : [])))) {
      const m = /^data:([^;,]*);base64,(.*)$/.exec(url), got = m && (await window.mobius.scene?.attach?.(path, `${of.name.replace(/[\\/:*?"<>|]+/g, ' ').trim()}.${m[1] === 'image/jpeg' ? 'jpg' : 'png'}`, m[2]!).catch(() => null));
      if (!got || isNotesFailure(got)) { models.setProblem(got?.message ?? 'Its picture could not be kept with the scene.'); return; }
      refs.set(url, got.ref);
    }
    let ids: string[] = [];
    change((d) => {
      const { objects, character } = intoScene(of.model, of.name, trialAt, of.take.bones, d.objects, refs);
      ids = objects.map((o) => o.id);
      d.objects.push(...objects);
      if (character) d.characters = [...(d.characters ?? []), character];
    });
    setChosen(ids);
    if (of.take.bones) { setBones(true); setPart('animate'); }
    setNote(of.take.bones ? `${of.name} is in the scene, with bones. Choose a move, or drag a hand.` : `${of.name} is in the scene.`);
    await models.forget(of.take.id);
    showTab('inspector');
    keysToView();
  };
  const openModel = () => { setPlaying(false); showTab('model'); };
  // ---- Places: what grows over the ground. ----
  /** The sun, the sky and mist only show in the Lit and Rendered looks. */
  const showLight = () => { if (look === 'solid') setLook('lit'); };
  const changePlace = (name: string, fn: (p: Place, d: SceneDoc) => void, drag?: string) => change((d) => { const p = d.places?.find((x) => x.name === name); if (p) fn(p, d); }, drag && `${drag} ${name}`);
  const growOn = (made: { objects: SceneObject[]; places: Place[] }, ids: string[], also?: (d: SceneDoc) => void) => { change((d) => { d.objects.push(...made.objects); d.places = [...(d.places ?? []), ...made.places]; also?.(d); }); setChosen(ids); showLight(); keysToView(); };
  /** Pines, grass, flowers or stones over the ground: what is chosen, or the widest thing there is. */
  const grow = (what: Grown) => {
    if (!saved || !doc) return;
    const ground = groundFor(doc, chosen);
    if (!ground) { setNote('There is no ground to grow on yet. Add a plane, or a forest on a hill.'); return; }
    // A path kept clear before is kept clear again.
    const off = saved.places?.findLast((p) => p.on === ground.id && p.off)?.off, made = newGrown(saved, what, asBuilt(ground), off ? saved.objects.find((o) => o.id === off.id) ?? null : null);
    growOn({ objects: made.objects, places: [made.place] }, made.objects.map((o) => o.id));
  };
  /** What is chosen, over the ground in many copies: things on their own are each a kind, a group is one whole. */
  const growChosen = () => {
    if (!saved || !doc) return;
    const grows = patterns(saved), people = new Set((saved.characters ?? []).map((c) => c.name)), ones = saved.objects.filter((o) => chosen.includes(o.id) && shaped(o) && !(o.group && (grows.has(o.group) || people.has(o.group))));
    const ground = groundFor({ ...doc, objects: doc.objects.filter((o) => !ones.some((x) => x.id === o.id)) });
    if (!ones.length || !ground) { setNote(ones.length ? 'There is no ground to grow on yet. Add a plane under it.' : 'Choose a shape or a group first.'); return; }
    const group = groupChosen(saved.objects, ones.map((o) => o.id)), name = group ?? freshGroup(saved.objects, ones[0]!.name), box = boxOf(ones)!, wide = Math.max(0.05, box.max[0] - box.min[0], box.max[1] - box.min[1]) / (group ? 1 : ones.length);
    change((d) => {
      for (const o of d.objects) if (ones.some((x) => x.id === o.id)) { o.group = name; delete o.falls; delete o.hangs; delete o.keys; }
      d.places = [...(d.places ?? []), { name, on: ground.id, many: 40, apart: round(wide * 1.1, 0.01), vary: 0.2, lean: 0, ...(group || ones.length < 2 ? {} : { kinds: ones.map((o) => [o.id]) }) }];
    });
    setChosen(ones.map((o) => o.id));
    keysToView();
  };
  // ---- Places made by rule: land, water, paths and what grows, from a few numbers. ----
  const changeWorld = (name: string, fn: (w: World) => void, drag?: string) => change((d) => { const w = d.worlds?.find((x) => x.name === name); if (w) fn(w); }, drag && `${drag} ${name}`);
  const addWorld = () => {
    if (!saved || !doc) return;
    // Beside another place; round what is there when there is none.
    const box = saved.worlds?.length ? boxOf(doc.objects.filter((o) => shaped(o) && !o.hidden)) : null, w = newWorld(saved, box ? [round(box.max[0] + 70, 0.1), 0, 0] : [0, 0, 0]), parts = partsOfWorld(w);
    change((d) => { d.worlds = [...(d.worlds ?? []), w]; d.objects.push(...parts); setHour(d, 18); });
    setChosen(parts.map((o) => o.id));
    setRule(null);
    showLight();
    keysToView();
    frameWhenMade.current = w.name;
  };
  /** The tree or stone of a place that stands where one of its things was pressed. */
  const thingOf = (o: SceneObject, p: Vec3): string | null => {
    const w = saved?.worlds?.find((x) => x.name === o.place?.of), m = w && madeWorld(w, saved!.objects);
    return w && m && !['land', 'side', 'water'].includes(o.place!.part) ? thingAt(w, m, p[0], p[1], 5, o.place!.part)?.id ?? null : null;
  };
  const takeThing = () => { const id = thing; setThing(null); if (id && worldNow.current) changeWorld(worldNow.current.name, (w) => { delete w.hand.moved[id]; if (!w.hand.gone.includes(id)) w.hand.gone.push(id); }); };
  /** Something of the scene stood on a place's ground, where it is seen from above; its whole group with it. */
  const standOn = (w: World, id: string) => {
    const o = saved?.objects.find((x) => x.id === id), m = madeWorld(w, saved?.objects ?? []);
    if (!o || !m || !doc) return;
    const all = doc.objects.filter((x) => x.id === id || (o.group && x.group === o.group)), box = boxOf(all);
    if (!box) return;
    const half = ((m.across - 1) * m.step) / 2, mid = [0, 1].map((k) => (box.min[k]! + box.max[k]!) / 2) as [number, number];
    // Beside the place, it is brought to its middle.
    const by = [0, 1].map((k) => (Math.abs(mid[k]! - w.at[k]!) > half ? w.at[k]! - mid[k]! : 0)) as [number, number], z = groundAt(w, m, o.at[0] + by[0], o.at[1] + by[1]) ?? w.at[2];
    change((d) => {
      for (const x of d.objects) if (all.some((y) => y.id === x.id)) x.at = [x.at[0] + by[0], x.at[1] + by[1], x.at[2] + z - box.min[2]];
      d.worlds?.find((x) => x.name === w.name)?.hand.yours.push({ id, r: round(Math.max(0.3, Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1]) / 2), 0.01), z });
    });
  };
  // What stands on a place goes up and down with its ground when a rule changes, in the same step to take back.
  useEffect(() => {
    if (!saved?.worlds?.length || modal) return;
    const moved = movedGround(saved);
    if (moved.length) change((d) => { for (const m of moved) { const o = d.objects.find((x) => x.id === m.id), y = d.worlds?.find((w) => w.name === m.world)?.hand.yours.find((x) => x.id === m.id); if (!o || !y) continue; for (const x of d.objects) if (x.id === o.id || (o.group && x.group === o.group)) x.at = [x.at[0], x.at[1], x.at[2] + m.by]; y.z = m.z; } }, lastDrag.current.of || undefined, true);
  }, [saved, solids, modal]); // eslint-disable-line react-hooks/exhaustive-deps
  /** A place just added, to be seen whole once it is there. */
  const frameWhenMade = useRef<string | null>(null);
  useEffect(() => {
    const w = frameWhenMade.current && saved?.worlds?.find((x) => x.name === frameWhenMade.current);
    if (w && madeWorld(w, saved!.objects, false)) { frameWhenMade.current = null; frameNow.current('3d'); }
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Bones for what is chosen: worked out from where its shapes are, standing upright and facing the front. */
  const makePerson = () => {
    if (!doc) return;
    const ids = withGroups(doc.objects, chosen), ones = doc.objects.filter((o) => ids.includes(o.id) && shaped(o)), points = cornersOf(ones);
    if (!points.length) { addPerson(); setPart('animate'); return; }
    const already = ones.every((o) => o.group && o.group === ones[0]!.group) ? ones[0]!.group! : null, name = already ?? freshCharacter(doc.objects, ones.length === 1 ? ones[0]!.name : 'Character');
    change((d) => {
      for (const o of d.objects) if (ids.includes(o.id)) { o.group = name; delete o.keys; }
      d.characters = [...(d.characters ?? []), { name, joints: joinedTo(guessFor(ones), (p) => p), moves: [], poses: [] }];
    });
    setChosen(doc.objects.filter((o) => ids.includes(o.id)).map((o) => o.id));
    setBones(true);
    setPart('animate');
    setNote(`${name} has bones now. Choose a move, or drag a hand.`);
  };
  /** A ready move for a character: in place of the one chosen on the timeline, or after what it does already; the scene runs on to its end. */
  const giveMove = (c: Character, move: MoveName) => {
    const at = clip !== null && c.moves[clip] ? clip : null;
    if (at !== null) { changePerson(c.name, (x) => { x.moves[at]!.move = move; }); return; }
    const next = withMove(c, move, anim), first = !c.moves.length;
    change((d) => { d.characters = d.characters?.map((x) => (x.name === c.name ? next.character : x)); if (next.end > anim.end || (first && !saved?.animation)) d.animation = { ...anim, end: next.end }; });
    setFrameNo(next.character.moves.at(-1)!.start);
    setPlaying(true);
  };

  // ---- Groups, and shapes joined or cut out of each other. ----
  const groupNow = () => {
    if (!doc || chosen.length < 2) { setNote('Choose two or more things to group: Shift+click adds one.'); return; }
    // Things chosen with a character are put on it, where it stands now, and go with its bones.
    const wearer = saved?.characters?.find((c) => doc.objects.some((o) => chosen.includes(o.id) && o.group === c.name));
    if (wearer) {
      const { bones: now, joints } = characterAt(doc, wearer, frameNo, anim);
      change((d) => { d.objects = d.objects.map((o) => (chosen.includes(o.id) && o.group !== wearer.name ? { ...(built ? o : putOn(o, now, joints)), group: wearer.name } : o)); });
      setNote(`Put on ${wearer.name}: it goes with its bones.`);
      return;
    }
    const name = freshGroup(doc.objects);
    edit(chosen, (o) => { o.group = name; });
    setNote('Grouped. Double-click one thing to change it alone.');
  };
  const ungroupNow = () => { if (doc?.objects.some((o) => chosen.includes(o.id) && o.group)) { edit(chosen, (o) => { delete o.group; }); keysToView(); } };
  /** The chosen shapes that can be joined or cut, the one it is done to last. */
  const solidOnes = () => chosen.map((id) => doc?.objects.find((o) => o.id === id)).filter((o): o is SceneObject => !!o && shaped(o) && !o.hidden).map(asBuilt);
  /** The other chosen shapes joined to the one chosen last, or cut out of it: they go into it, and can be taken out again. */
  const combineNow = async (op: SolidOp) => {
    const ones = solidOnes(), body = ones.at(-1), others = ones.slice(0, -1);
    if (!doc || !body || !others.length) { setNote('Choose two or more shapes first: Shift+click adds one.'); return; }
    if ((body.modifiers?.length ?? 0) >= MAX_MODIFIERS) { setNote('It has as many modifiers as it can hold: apply one first.'); return; }
    const next: SceneObject = { ...body, modifiers: [...(body.modifiers ?? []), { type: 'combine', op, with: others.map((o) => partOf(body, o)), from: body.scale.map((v) => Math.abs(v)) as Vec3 }] };
    // Tried first: shapes that cannot be put together are left as they were.
    await solidsReady({ ...doc, objects: [next] });
    const problem = solidProblem(next);
    if (problem) { setNote(problem); return; }
    const gone = new Set(others.map((o) => o.id));
    changeNow.current((d) => { d.objects = d.objects.filter((o) => !gone.has(o.id)).map((o) => (o.id === body.id ? { ...o, modifiers: next.modifiers } : o)); });
    setChosen([body.id]);
    wrap.current?.focus({ preventScroll: true });
    setNote(op === 'join' ? 'Joined. Each part can be taken out again at the right.' : op === 'cut' ? 'Cut out. The hole can be taken out again at the right.' : 'Kept where they overlap. The parts can be taken out again at the right.');
  };
  const changeNow = useRef(change);
  changeNow.current = change;
  /** A part of a join or a cut back in the scene as a shape of its own, where it was, and chosen. */
  const takeOut = (id: string, mod: number, part: number) => {
    const seen = doc?.objects.find((o) => o.id === id), body = seen && asBuilt(seen), m = body?.modifiers?.[mod];
    if (!doc || !body || m?.type !== 'combine' || !m.with[part]) return;
    const out: SceneObject = { ...partOut(body, m.with[part]!, m.from), id: freshId(doc.objects), name: freshName(doc.objects, m.with[part]!.name) };
    change((d) => {
      const b = d.objects.find((o) => o.id === id), into = b?.modifiers?.[mod];
      if (!b || into?.type !== 'combine') return;
      into.with.splice(part, 1);
      if (!into.with.length) b.modifiers!.splice(mod, 1);
      if (!b.modifiers!.length) delete b.modifiers;
      d.objects.push(out);
    });
    setChosen([out.id]);
    keysToView();
  };
  const remove = (ids: readonly string[]) => {
    if (!ids.length) return;
    change((d) => { d.objects = d.objects.filter((o) => !ids.includes(o.id)); if (d.camera && ids.includes(d.camera)) delete d.camera; });
    setChosen([]);
    if (through && ids.includes(through)) setThrough(null);
    // Its row is gone: the keys stay with the view.
    wrap.current?.focus({ preventScroll: true });
  };
  /** Copies of the chosen objects, chosen in their place and following the pointer at once (Shift+D). */
  const duplicate = (ids: readonly string[], grab = true) => {
    if (!doc || !saved || !ids.length) return;
    const next = structuredClone(saved);
    const made: string[] = [];
    // Copies of a whole group are a group of their own; a copy of one thing in it stays in the group.
    const copied = new Map(groupsOf(saved.objects).filter((g) => saved.objects.every((o) => o.group !== g || ids.includes(o.id))).map((g) => [g, '']));
    for (const g of copied.keys()) copied.set(g, freshGroup([...saved.objects, ...[...copied.values()].filter(Boolean).map((group) => ({ group }) as SceneObject)], g));
    for (const id of ids) {
      const o = next.objects.find((x) => x.id === id);
      // A place is copied whole, by its rules; one of its trees is not a thing of its own.
      if (!o || (o.place && !copied.get(o.place.of))) continue;
      const copy = { ...structuredClone(o), id: freshId(next.objects), name: freshName(next.objects, o.name) };
      if (copy.group) copy.group = copied.get(copy.group) || copy.group;
      if (copy.person && copy.group) copy.id = partId(copy.group, copy.person.part);
      if (copy.place && copy.group) { copy.place = { ...copy.place, of: copy.group }; copy.id = `${copy.group}/${o.id.slice(o.id.indexOf('/') + 1)}`; }
      next.objects.push(copy);
      made.push(copy.id);
    }
    if (!made.length) return;
    // What stands on a place stays with the first one.
    const places = (saved.worlds ?? []).flatMap((w) => (copied.get(w.name) ? [{ ...structuredClone(w), name: copied.get(w.name)!, hand: { ...structuredClone(w.hand), yours: [] } }] : []));
    if (places.length) next.worlds = [...(next.worlds ?? []), ...places];
    // A copied character has the same bones and moves.
    const twins = (saved.characters ?? []).flatMap((c) => (copied.get(c.name) ? [{ ...structuredClone(c), name: copied.get(c.name)! }] : []));
    if (twins.length) next.characters = [...(next.characters ?? []), ...twins];
    const text = writeScene(next);
    history.record(scene.text, text);
    scene.edit(text);
    setChosen(made);
    if (grab) startModal('move', made, posedScene(next, frameNo));
  };

  // Blender's keys, inside the view, the outliner and the Inspector.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest?.('.scene-view, .scene-inspector, .scene-objects')) return;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable;
      if (e.key === 'Escape' && typing) { wrap.current?.focus(); return; }
      const k = e.key.toLowerCase();
      // A slider that was just moved has the keys, and takes no words: its change is taken back from there.
      if ((typing && !((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y') && (t as HTMLInputElement).type === 'range')) || !doc) return;
      if (filmingNow.current) { if (e.key === 'Escape') { e.preventDefault(); filmingNow.current.stop.abort(); } return; }
      if (taking && e.key === 'Escape') { e.preventDefault(); taking.stop.abort(); return; }
      if (e.key === 'F12' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void makeFilm(); return; }
      const m = modalNow.current;
      if (m) {
        e.preventDefault();
        if (e.key === 'Escape') { finishModal(false); return; }
        if (e.key === 'Enter') { finishModal(true); return; }
        if (k === 'x' || k === 'y' || k === 'z') { const axis = ({ x: 0, y: 1, z: 2 } as const)[k]; setModal({ ...m, axis: m.axis === axis ? null : axis }); return; }
        if (/^[0-9.]$/.test(e.key) || (e.key === '-' && m.typed === '')) { setModal({ ...m, typed: m.typed + e.key }); return; }
        if (e.key === 'Backspace') { setModal({ ...m, typed: m.typed.slice(0, -1) }); return; }
        if (k === 'g' || k === 'r' || k === 's') { const kind = ({ g: 'move', r: 'turn', s: 'scale' } as const)[k]; if (kind !== m.kind) { finishModal(false); window.setTimeout(() => startModal(kind), 0); } }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 'z' || k === 'y')) {
        e.preventDefault();
        if (k === 'y' || e.shiftKey) historyNow.current.redo(); else historyNow.current.undo();
        return;
      }
      if (e.key === 'F12') { e.preventDefault(); void savePicture(); return; }
      // The timeline's keys, as Blender's: Space plays, the arrows step and jump between keys.
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === ' ' && t.tagName !== 'BUTTON') { e.preventDefault(); setPart('animate'); setPlaying((p) => !p); return; }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const right = e.key === 'ArrowRight'; goTo(e.shiftKey ? (right ? anim.end : anim.start) : frameNo + (right ? 1 : -1)); return; }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); jumpKey(e.key === 'ArrowDown'); return; }
      }
      if (sculpting) {
        // Sculpt mode's keys: a letter picks a brush, [ and ] size it, Tab goes back to objects.
        if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); toggleSculpt(); return; }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const b = BRUSHES.find((x) => x.key.toLowerCase() === k);
        if (b && !e.shiftKey) { e.preventDefault(); setBrush(b.id); return; }
        if (e.key === '[' || e.key === ']') { e.preventDefault(); setBrushSize((r) => Math.round(Math.min(400, Math.max(5, e.key === ']' ? r * 1.25 : r / 1.25)))); return; }
        if (e.key === 'Escape') { e.preventDefault(); toggleSculpt(); return; }
        if (k === 'h' || k === 'x' || e.key === 'Delete' || e.key === 'Backspace' || (e.shiftKey && (k === 'a' || k === 'd'))) { e.preventDefault(); return; }
      }
      if (!editing && !sculpting && e.altKey && !e.ctrlKey && !e.metaKey && k === 'i') { e.preventDefault(); unkey(chosen); return; }
      if (!editing && !sculpting && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && k === 'i') { e.preventDefault(); keyHere(chosen); return; }
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && t.closest('.scene-stage')) { e.preventDefault(); toggleEdit(); return; }
      if (editing) {
        // Edit mode's own keys; the view's keys (Z, F, Home, 0, the number pad) fall through.
        if (!e.ctrlKey && !e.metaKey && !e.altKey && /^Digit[123]$/.test(e.code)) { e.preventDefault(); setEditMode(EDIT_MODES[Number(e.code.slice(5)) - 1]!.id); return; }
        if (e.altKey && k === 'a') { e.preventDefault(); setPicked([]); return; }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === 'r') { e.preventDefault(); loopCutNow(true); return; }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === 'b') { e.preventDefault(); bevelNow(); return; }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === 'x') { e.preventDefault(); dissolveNow(); return; }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const own: Record<string, () => void> = { k: () => setCutting(true), o: softNow, l: linkedNow, p: partNow, f: fillNow, ']': () => moreOrLess(true), '[': () => moreOrLess(false) };
        if (own[k] && !e.shiftKey) { e.preventDefault(); own[k](); return; }
        if (e.key === 'Escape') { setPicked([]); return; }
        if (k === 'a') { e.preventDefault(); allCorners(); return; }
        if (k === 'g' || k === 'r' || k === 's') { e.preventDefault(); startEditModal(({ g: 'move', r: 'turn', s: 'scale' } as const)[k]); return; }
        if (k === 'e') { e.preventDefault(); extrudeNow(); return; }
        if (k === 'i') { e.preventDefault(); insetNow(); return; }
        if (k === 'm') { e.preventDefault(); mergeNow(); return; }
        if (k === 'x' || e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteNow(); return; }
        if (k === 'h' || (e.shiftKey && (k === 'a' || k === 'd'))) { e.preventDefault(); return; }
      }
      if (e.shiftKey && k === 'a' && !e.ctrlKey && !e.altKey) { e.preventDefault(); const r = canvas.current!.getBoundingClientRect(); setAdding({ x: r.left + pointer.current.x, y: r.top + pointer.current.y }); return; }
      if (e.shiftKey && k === 'd' && !e.ctrlKey && !e.altKey) { e.preventDefault(); duplicate(chosen); return; }
      if (e.altKey && k === 'h') { e.preventDefault(); change((d) => { for (const o of d.objects) delete o.hidden; }); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'g') { e.preventDefault(); if (!sculpting) { if (e.shiftKey) ungroupNow(); else groupNow(); } return; }
      if (e.altKey && k === 'a') { e.preventDefault(); setChosen([]); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') { setChosen([]); return; }
      if (k === 'a') { e.preventDefault(); setChosen((c) => (c.length === doc.objects.length ? [] : doc.objects.filter((o) => !o.hidden).map((o) => o.id))); return; }
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) setLook((l) => (l === 'rendered' ? 'solid' : 'rendered')); else setLook((l) => (l === 'solid' ? 'lit' : 'solid')); return; }
      if (k === 'f' || e.key === '.') { e.preventDefault(); frame(); return; }
      if (e.key === 'Home') { e.preventDefault(); frame(null, true); return; }
      if (e.key === '0') { e.preventDefault(); lookThrough(); return; }
      const byKey = VIEW_BUTTONS.find((v) => v.key === e.key && v.id !== 'camera');
      if (byKey) { e.preventDefault(); turnTo(byKey.id as ViewName); return; }
      if (!chosen.length || sculpting) return;
      if (k === 'g' || k === 'r' || k === 's') { e.preventDefault(); startModal(({ g: 'move', r: 'turn', s: 'scale' } as const)[k]); return; }
      if (thing && e.key === 'Escape') { e.preventDefault(); setThing(null); return; }
      if (k === 'x' || e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (thing) takeThing(); else remove(chosen); return; }
      if (k === 'h') { e.preventDefault(); edit(chosen, (o) => { o.hidden = true; }); setChosen([]); return; }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /** A picture through the scene's camera, in the Lit look (or as the view has it, Rendered), saved as a PNG with the scene's files (F12). */
  const savePicture = async () => {
    const api = window.mobius.scene;
    const v = view.current;
    if (look === 'rendered') { await saveRendered(1); return; }
    if (!api?.keep || !path || !v || !doc || !scene.page) return;
    const camId = doc.camera ?? doc.objects.find((o) => o.kind === 'camera')?.id;
    const c = doc.objects.find((o) => o.id === camId);
    await solidsReady(doc);
    v.look = 'lit'; v.clean = true;
    v.draw(drawn!, geometry, c ? throughCamera(c) : viewCam, c ? cameraFrame(c.camera?.lens ?? 50, ...PICTURE).fov : FOV, PICTURE);
    const url = canvas.current!.toDataURL('image/png');
    v.clean = false;
    drawNow.current();
    const got = await api.keep(path, `${scene.page.title}.png`, url.slice(url.indexOf(',') + 1));
    setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this scene’s files${c ? '' : ' (from this view: the scene has no camera)'}.`);
  };
  /** The same picture in the Rendered look, `scale` times as large each way: it takes a while, and Escape stops it. */
  const saveRendered = async (scale: 1 | 2, layers = false) => {
    const api = window.mobius.scene;
    if (!api?.keep || !path || !doc || !scene.page || taking || filming) return;
    const c = doc.objects.find((o) => o.id === (doc.camera ?? doc.objects.find((x) => x.kind === 'camera')?.id)) ?? null;
    const stop = new AbortController(), title = scene.page.title;
    setTaking({ done: 0, stop });
    let maker: PictureMaker | null = null;
    try {
      await solidsReady(doc);
      // The pictures on its materials first: one still on its way would be left out.
      for (const ref of new Set(doc.objects.flatMap((o) => (o.material?.texture && !o.hidden ? [o.material.texture] : [])))) for (let i = 0; i < 100 && !pictureOf(ref) && pictures.current.get(ref) === 'loading'; i++) await new Promise((r) => window.setTimeout(r, 50));
      maker = new PictureMaker([PICTURE[0] * scale, PICTURE[1] * scale], samples(), geometryCache(renderShape), pictureOf);
      const said = (u: number) => setTaking((t) => (t && Math.floor(u * 100) !== Math.floor(t.done * 100) ? { ...t, done: u } : t));
      const moment = c?.camera?.shutter && saved ? momentOf(await fallen(saved), frameNo, c.id) : null;
      if (layers) {
        const got = await maker.layers(chosen.some((id) => doc.objects.some((o) => o.id === id && shaped(o) && !o.hidden)) ? new Set(chosen) : null, doc, c, { cam: viewCam, fov: FOV }, stop.signal, said, null, moment);
        for (const [name, sheet] of [['cut out', got.alone], ['depth', got.depth]] as const) {
          const url = sheet.toDataURL('image/png'), kept = await api.keep(path, `${title} ${name}.png`, url.slice(url.indexOf(',') + 1));
          if (isNotesFailure(kept)) throw new Error(kept.message);
        }
        setNote(`Saved ${title} cut out.png and ${title} depth.png with this scene’s files.`);
        return;
      }
      const made = await maker.take(drawn!, c, { cam: viewCam, fov: FOV }, stop.signal, said, null, moment);
      const url = made.toDataURL('image/png');
      const got = await api.keep(path, `${title}.png`, url.slice(url.indexOf(',') + 1));
      setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this scene’s files${c ? '' : ' (from this view: the scene has no camera)'}.`);
    } catch (e) {
      setNote(e instanceof DOMException && e.name === 'AbortError' ? 'Stopped the picture.' : e instanceof Error ? e.message : 'The picture could not be made.');
    } finally {
      maker?.dispose();
      setTaking(null);
    }
  };
  /** A picture from this computer kept with the scene's files and put on the chosen objects' material. */
  const putPicture = async (file: File) => {
    const api = window.mobius.scene;
    if (!api?.attach || !path) return;
    if (file.size > 32 * 1024 * 1024) { setNote('That picture is too big: 32 MB at most.'); return; }
    const data = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
    const got = await api.attach(path, file.name || 'Picture.png', data.slice(data.indexOf(',') + 1));
    if (isNotesFailure(got)) { setNote(got.message); return; }
    const ids = chosen;
    change((d) => { for (const o of d.objects) if (ids.includes(o.id) && o.material) { if (!o.material.texture && o.material.colour === DEFAULT_MATERIAL.colour) o.material.colour = '#ffffff'; o.material.texture = got.ref; delete o.material.surface; } });
  };
  /**
   * A film of the animation through the scene's camera (Ctrl+F12): recorded as it plays, then kept with the scene's
   * files, or added to the end of a Video project's cut.
   */
  const makeFilm = async (project: string | null = null) => {
    const api = window.mobius.scene;
    if (!api?.keep || !path || !saved || !scene.page || filming || taking) return;
    const camId = saved.camera ?? saved.objects.find((o) => o.kind === 'camera')?.id;
    const cam = saved.objects.find((o) => o.id === camId);
    if (!cam) { setNote('Add a camera first: the film is taken through it.'); return; }
    const stop = new AbortController();
    setPlaying(false);
    setFilming({ done: 0, stop, project });
    try {
      await solidsReady(saved);
      const film = await recordScene(await fallen(saved), anim, cam, geometry, (done) => setFilming((f) => (f ? { ...f, done } : f)), stop.signal, pictureOf, look === 'rendered' ? 'rendered' : 'lit');
      const data = await base64Of(film.blob);
      const name = `${scene.page.title}.${film.ext}`;
      if (project) {
        const video = window.mobius.video;
        if (!video) throw new Error('Video is not here.');
        const added = await video.addClip(project, name, data);
        if (isNotesFailure(added)) throw new Error(added.message || 'Video could not keep the film.');
        const cut = await video.readCut(project);
        if (isNotesFailure(cut)) throw new Error(cut.message || 'The cut could not be read.');
        const kept = await video.saveCut(project, cutWithClip(cut.text, added.clip, filmSeconds(anim)), cut.modified);
        if (isNotesFailure(kept)) throw new Error(kept.message || 'The cut could not be saved.');
        setNote(`Added to the end of ${project}'s cut in Video, as ${added.clip}.`);
      } else {
        const got = await api.keep(path, name, data);
        setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this scene’s files.`);
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote(e instanceof Error ? e.message : 'The film could not be made.');
      else setNote('Stopped the film.');
    } finally {
      setFilming(null);
    }
  };
  /** Finish this shot, Make it real: a plain film of the scene goes to the model chosen, and what comes back stays with the scene. */
  const makeReal = async () => {
    const model = finish.model, asked = finish.form;
    const cam = saved?.objects.find((o) => o.id === camera?.id);
    if (!path || !saved || !model || !cam || filming || taking) return;
    const stop = new AbortController();
    setPlaying(false);
    setFilming({ done: 0, stop, project: null });
    finish.setProblem('');
    try {
      await solidsReady(saved);
      const film = await recordScene(await fallen(saved), anim, cam, geometry, (done) => setFilming((f) => (f ? { ...f, done } : f)), stop.signal, pictureOf, 'lit', SENT);
      if (film.ext !== 'mp4') throw new Error('The film has to be an MP4, and this computer could not make one.');
      await finish.send(path, model, { dataUrl: `data:video/mp4;base64,${await base64Of(film.blob)}`, seconds: filmSeconds(anim), camera: cam.id }, asked);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) finish.setProblem(e instanceof Error ? e.message : 'The film could not be made.');
    } finally {
      setFilming(null);
    }
  };
  /** A finished shot added to the end of a Video project's cut. */
  const sendTake = async (project: string) => {
    const take = finish.shown, video = window.mobius.video;
    if (!take || !path || !video) return;
    const added = await window.mobius.scene?.takeTo?.(path, take.id, project);
    if (!added || !added.ok || !added.take.clip) { setNote(added && !added.ok ? added.message : 'Video could not keep the shot.'); return; }
    const cut = await video.readCut(project);
    const kept = isNotesFailure(cut) ? cut : await video.saveCut(project, cutWithClip(cut.text, added.take.clip, take.seconds), cut.modified);
    setNote(isNotesFailure(kept) ? kept.message || 'The cut could not be saved.' : `Added to the end of ${project}'s cut in Video, as ${added.take.clip}.`);
  };
  const openFinish = () => { setPlaying(false); showTab('finish'); };
  /** The scene as one glTF file (.glb), saved with its files, for Blender, a game engine or the web. */
  const exportGlb = async () => {
    const api = window.mobius.scene;
    if (!api?.keep || !path || !doc || !scene.page) return;
    if (!doc.objects.some((o) => !o.hidden)) { setNote('Add an object first: there is nothing to export yet.'); return; }
    await solidsReady(doc);
    // The pictures materials show, read from the scene's files to go inside the file.
    const kept = new Map<string, PictureBytes>();
    for (const ref of new Set(doc.objects.flatMap((o) => (o.material?.texture && !o.hidden ? [o.material.texture] : [])))) {
      const ours = ourPicture(ref), got = await (ours ? asPng(ours) : api.asset?.(path, ref))?.catch(() => null);
      if (!got || isNotesFailure(got)) continue;
      const m = /^data:([^;,]*)[^,]*;base64,(.*)$/.exec(got.dataUrl);
      if (m) kept.set(ref, { mime: m[1]!, bytes: Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0)) });
    }
    // Characters go out as they were built, with their bones, their weights and every frame of what they do.
    const goes = grownScene(posedScene(keptHangingNow(keptAsKeys(await fallen(saved!))), frameNo, true));
    // Wood, brick and the rest become pictures, so they look the same there.
    const { bakeSurfaces } = await import('./scene-bake');
    const bytes = toGlb(goes, geometry, scene.page.title, (ref) => kept.get(ref) ?? null, await bakeSurfaces(goes, geometry));
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const got = await api.keep(path, `${scene.page.title}.glb`, btoa(bin));
    setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this scene’s files.`);
  };
  /** A glTF file from this computer: its meshes, lights and cameras added to the scene, and chosen. */
  const bringIn = async (file: File) => {
    if (!doc) return;
    if (file.size > 64 * 1024 * 1024) { setNote('That file is too big: 64 MB at most.'); return; }
    try {
      const { objects, skipped, pictures: inside, animation, characters, finishes } = fromGltf(new Uint8Array(await file.arrayBuffer()), doc.objects);
      // How rough and how much of a metal each is, where the file has that as a picture.
      for (const f of finishes) { const o = objects.find((x) => x.id === f.id), read = o?.mesh?.uvs && (await finishOf(f.picture).catch(() => null)); if (o?.material && o.mesh?.uvs && read) Object.assign(o.material, read(o.mesh.uvs)); }
      if (!objects.length) { setNote(skipped.length ? `Nothing could come in: ${skipped.join(', ')}.` : 'That file has nothing in it to bring in.'); return; }
      // Its pictures kept with the scene's files, and the materials pointed at them.
      const refs: (string | null)[] = [];
      for (const pic of inside) {
        let bin = '';
        for (let i = 0; i < pic.bytes.length; i += 0x8000) bin += String.fromCharCode(...pic.bytes.subarray(i, i + 0x8000));
        const got = path && window.mobius.scene?.attach ? await window.mobius.scene.attach(path, pic.name, btoa(bin)).catch(() => null) : null;
        refs.push(got && !isNotesFailure(got) ? got.ref : null);
      }
      for (const o of objects) {
        const t = o.material?.texture;
        if (!t?.startsWith(GLTF_PICTURE)) continue;
        const ref = refs[Number(t.slice(GLTF_PICTURE.length))];
        if (ref) o.material!.texture = ref; else delete o.material!.texture;
      }
      change((d) => {
        d.objects.push(...objects);
        if (characters.length) d.characters = [...(d.characters ?? []), ...characters];
        if (!d.camera) { const cam = objects.find((o) => o.kind === 'camera'); if (cam) d.camera = cam.id; }
        // Its animation plays in full: the scene's run made long enough (keys are at 24 frames a second).
        if (animation) { const had = d.animation ?? DEFAULT_ANIMATION; if (animation.end > had.end) d.animation = { ...had, end: animation.end }; }
      });
      setChosen(objects.filter((o) => o.kind === 'mesh').map((o) => o.id));
      window.setTimeout(() => frameNow.current(null, true), 0);
      setNote(`Brought in ${objects.length} object${objects.length === 1 ? '' : 's'} from ${file.name}${inside.length ? ` with ${inside.length} picture${inside.length === 1 ? '' : 's'}` : ''}${animation ? `, moving over ${animation.end} frames` : ''}${skipped.length ? `; left out ${skipped.join(', ')}` : ''}.`);
    } catch (e) {
      setNote(e instanceof Error && e.message.startsWith('This glTF') ? e.message : `${file.name} could not be read as glTF.`);
    }
  };

  if (!scene.page) return null;
  if (!doc || !shown) return null;
  const sel = doc.objects.filter((o) => chosen.includes(o.id));
  const active = doc.objects.find((o) => o.id === chosen.at(-1)) ?? null;
  // A camera chosen last, with something else: it can be focused on that.
  const aim = active?.kind === 'camera' ? sel.find((o) => shaped(o)) : undefined;
  const group = groupChosen(doc.objects, chosen), grouped = sel.some((o) => o.group) && sel.every((o) => o.group);
  const person = part === 'animate' && !built ? personNamed(active?.group) : null;
  const personNow = person && doc ? { pose: trying?.name === person.name && trying.pose ? trying.pose : poseOf(person, frameNo, anim.fps), way: wayIn(doc, person, frameNo, anim), joints: characterAt(doc, person, frameNo, anim, trying?.name === person.name ? trying.pose : undefined).joints } : null;
  const keepPose = (pose: BodyPose, drag?: string) => { if (person) { setPlaying(false); changePerson(person.name, (c) => { c.poses = withPose(c, frameNo, pose).poses; }, drag); } };
  const place = !person && !built && active?.group && sel.every((o) => o.group === active.group) ? saved?.places?.find((p) => p.name === active.group) ?? null : null;
  const ruled = !person && !built && active?.place && sel.every((o) => o.group === active.group) ? saved?.worlds?.find((w) => w.name === active.place!.of) ?? null : null;
  worldNow.current = ruled;
  const worldMade = ruled && madeWorld(ruled, saved!.objects);
  const spotNow = thing && worldMade ? standsAt(worldMade, thing) : null;
  /** Where the pointer is on the place's ground, looking through what stands on it. */
  const onLand = (x: number, y: number): Vec3 | null => { const g = doc.objects.find((o) => o.place?.of === ruled?.name && o.place?.part === 'land'), ray = rayFor(x, y), t = g && hitObject(g, geometry(g), ray); return t ? add3(ray.o, scale3(ray.d, t)) : null; };
  const light: Light = {
    world: doc.world, hour: hourOf(doc), onHour: (h) => { change((d) => setHour(d, h), 'hour'); showLight(); }, onWeather: (w) => { change((d) => setWeather(d, w)); showLight(); },
    onHow: (what, v) => { change((d) => { if (what === 'falls') { if (d.world.falls) d.world.falls.much = v; } else if (v > 0) d.world[what] = v; else delete d.world[what]; }, what); showLight(); },
  };
  const fallingNow = sel.some((o) => o.falls);
  const focusTarget = active && aim ? { name: aim.name, far: round(Math.max(0.01, lookOf(active).reduce((n, v, k) => n + v * (aim.at[k]! - active.at[k]!), 0)), 0.01) } : null;
  const canEdit = !!active && active.kind !== 'light' && active.kind !== 'camera';
  const canModify = sel.some((o) => shaped(o) && (o.modifiers?.length ?? 0) < MAX_MODIFIERS);
  const forSolids = sel.filter((o) => shaped(o) && !o.hidden).length > 1 && !editing && !sculpting;
  const bodyName = canEdit ? active.name : 'the one chosen last', otherNames = sel.filter((o) => shaped(o) && o.id !== active?.id).map((o) => o.name);
  const others = otherNames.length > 2 ? `${otherNames.length} shapes` : otherNames.join(' and ');
  const solidEntries: MenuEntry[] = [
    { label: 'Join shapes', detail: forSolids ? `${others} and ${bodyName} made one, as ${bodyName} looks` : 'Choose two or more shapes first', disabled: !forSolids, run: () => void combineNow('join') },
    { label: 'Cut out', detail: forSolids ? `${others} cut out of ${bodyName}, the one chosen last` : 'Choose the shape to cut with, then the one to cut', disabled: !forSolids, run: () => void combineNow('cut') },
    { label: 'Keep the overlap', detail: 'Only where they share the same place', disabled: !forSolids, run: () => void combineNow('overlap') },
  ];
  const addEntries: MenuEntry[] = [
    ...ADD_SOLIDS.map((kind) => ({ label: KIND_NAMES[kind], icon: <Icon>{KIND_ICON[kind]}</Icon>, run: () => addObject(kind) })),
    ...ADD_LIGHTS.map((l, i) => ({ label: l.label, icon: <Icon>{KIND_ICON.light}</Icon>, separated: i === 0, run: () => addObject('light', l.type) })),
    { label: 'Draw a line', detail: 'By hand or point by point, over what is there: a pipe, a cable, a path', icon: <Icon>{KIND_ICON.line}</Icon>, separated: true, run: () => { if (editing) toggleEdit(); if (sculpting) toggleSculpt(); setHand('select'); setDrawing(true); keysToView(); } },
    { label: 'Camera', icon: <Icon>{KIND_ICON.camera}</Icon>, run: () => addObject('camera') },
    { label: 'Person', detail: 'Any age and build, dressed and ready to move', icon: PERSON_ICON, separated: true, run: addPerson },
    { label: 'Explorer', detail: 'A little figure in a wool hat, ready to move', icon: PERSON_ICON, run: addFigure },
    { label: 'Place', detail: 'Hills, water, paths and woods, made by rules you can change', icon: SCENE_ICONS.tree, run: addWorld },
    { label: 'Model from a picture…', detail: 'A photo, a drawing or words made into a shape', icon: SCENE_ICONS.model, run: openModel },
  ];
  const editMore: MenuEntry[] = [
    { label: 'Knife', detail: 'Cut along a line you draw (Shift: right through)', keys: 'K', icon: SCENE_ICONS.knife, run: () => setCutting(true) },
    { label: 'Cut in four', detail: 'The chosen faces, from their middle', icon: SCENE_ICONS.finer, run: quarterNow },
    { label: 'Fill or join', detail: 'Close a hole, or join two faces by a tunnel', keys: 'F', icon: SCENE_ICONS.fill, run: fillNow },
    { label: 'Dissolve', detail: 'The chosen edges or corners away, the surface stays', keys: 'Ctrl+X', icon: SCENE_ICONS.dissolve, run: dissolveNow },
    { label: 'Make its own shape', detail: 'The chosen faces, taken out', keys: 'P', icon: SCENE_ICONS.group, run: partNow },
  ];
  const menu: MenuEntry[] = [
    ...(onAsk ? [{ label: 'Scene with Mobius…', run: () => setAsking(true) }] : []),
    { label: 'Save a picture through the camera', keys: 'F12', run: () => void savePicture() },
    { label: 'Save a film of the animation', keys: 'Ctrl+F12', disabled: !!filming, run: () => void makeFilm() },
    { label: 'Send a film to Video…', disabled: !!filming || !window.mobius.video, run: () => setToVideo('film') },
    { label: 'Bring in glTF…', run: () => picker.current?.click() },
    { label: 'Export glTF (.glb)', run: () => void exportGlb() },
    { label: editing ? 'Back to objects' : 'Edit corners, edges and faces', keys: 'Tab', disabled: !editing && !canEdit, run: toggleEdit },
    { label: sculpting ? 'Stop sculpting' : 'Sculpt with brushes', disabled: !sculpting && !canEdit, run: toggleSculpt },
    ...(sculpting ? [{ label: 'More detail', disabled: !sculptObj, run: finerNow }] : []),
    ...(editing ? [
      { label: 'Extrude faces', keys: 'E', run: extrudeNow },
      { label: 'Inset faces', keys: 'I', run: insetNow },
      { label: 'Loop cut', keys: 'Ctrl+R', run: () => loopCutNow() },
      { label: 'Bevel edges', keys: 'Ctrl+B', run: bevelNow },
      { label: 'Merge at center', keys: 'M', run: mergeNow },
      ...editMore,
      { label: 'Delete chosen', keys: 'X', danger: true, run: deleteNow },
    ] : []),
    ...MODIFIER_TYPES.map((t, i) => ({ label: `Add ${MODIFIER_NAMES[t.type].toLowerCase()}`, separated: i === 0 || t.first, disabled: !canModify, run: () => (t.type === 'subdivide' ? setSubdivide(1) : addModifier(t.type)) })),
    ...solidEntries.map((e, i) => ({ ...e, separated: i === 0 })),
    { label: 'Group', keys: 'Ctrl+G', separated: true, disabled: sel.length < 2 || !!group || !!editing, run: groupNow },
    { label: 'Ungroup', keys: 'Ctrl+Shift+G', disabled: !sel.some((o) => o.group) || !!editing, run: ungroupNow },
    { label: 'Duplicate', keys: 'Shift+D', separated: true, disabled: !sel.length || !!editing, run: () => duplicate(chosen, false) },
    { label: 'Hide', keys: 'H', disabled: !sel.length, run: () => { edit(chosen, (o) => { o.hidden = true; }); setChosen([]); } },
    { label: 'Show everything', keys: 'Alt+H', run: () => change((d) => { for (const o of d.objects) delete o.hidden; }) },
    { label: 'Delete', keys: 'X', disabled: !sel.length, danger: true, run: () => remove(chosen) },
  ];
  const { w, h } = size();
  /** Where the pointer is on the plane through `p` that faces the eye. */
  const onFacing = (x: number, y: number, p: Vec3): Vec3 => { const ray = rayFor(x, y), eye = eyeOf(viewCam), n = sub3(viewCam.target, eye), k = n[0] * ray.d[0] + n[1] * ray.d[1] + n[2] * ray.d[2], t = (n[0] * (p[0] - ray.o[0]) + n[1] * (p[1] - ray.o[1]) + n[2] * (p[2] - ray.o[2])) / (k || 1); return add3(ray.o, scale3(ray.d, t)); };
  const going = modal ? modalChange(modal, w, h, viewFov) : null, status = modal && going ? modalWords(modal, going) : null, lines = going?.kind === 'move' ? going.lines ?? [] : [];
  const sculptWords = sculpting && sculptObj?.mesh ? `Sculpt mode · ${BRUSHES.find((b) => b.id === brush)!.label} · ${brushSize} px · strength ${strength} · ${(sculptObj.mesh.positions.length / 3).toLocaleString('en')} corners` : null;
  const editWords = editing && topo ? (() => {
    const n = editMode === 'corner' ? picked.length : editMode === 'edge' ? chosenEdges(topo, pickedSet).length : chosenFaces(topo, pickedSet).length;
    const label = EDIT_MODES.find((m) => m.id === editMode)!.label.toLowerCase();
    return `Edit mode · ${n} of ${editMode === 'corner' ? world.length : editMode === 'edge' ? topo.edges.length : topo.faceCorners.length} ${label} chosen`;
  })() : null;

  const stage = one ? stageOf(look === 'solid' ? null : { colour: doc.world.colour, strength: doc.world.strength }) : null;
  const choose = (id: string, more: boolean) => { if (editing && editing !== id) { setEditing(null); setPicked([]); } setChosen((c) => (more ? (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]) : [id])); };
  const hide = (id: string) => edit([id], (x) => { if (x.hidden) delete x.hidden; else x.hidden = true; });
  const objects = <SceneObjects doc={doc} chosen={chosen} active={active?.id ?? null} search={one} icon={(o) => <Icon>{KIND_ICON[o.kind]}</Icon>} onChoose={choose} onHide={hide}
    onGroup={(name, more) => { if (editing) { setEditing(null); setPicked([]); } const all = doc.objects.filter((o) => o.group === name).map((o) => o.id); setChosen((c) => (more ? [...c.filter((x) => !all.includes(x)), ...all] : all)); }}
    onFrame={(id) => { setChosen([id]); window.setTimeout(() => frame(), 0); }} />;
  const objectsPanel: PanelSpec = { id: 'objects', name: 'Objects', dock: 'left', group: 'side', shown: true, render: () => objects };
  const material = sel.some((o) => o.material);
  const allSmooth = material && sel.every((o) => !o.material || o.smooth);
  const exports: MenuEntry[] = [
    { label: 'Picture', detail: `Through the camera, ${look === 'rendered' ? 'rendered' : 'lit'}`, keys: 'F12', run: () => void savePicture() },
    { label: 'Rendered picture', detail: 'Soft shadows, reflections and glass, 1920 × 1080', disabled: !!taking, run: () => void saveRendered(1) },
    { label: 'Rendered picture, large', detail: '3840 × 2160', disabled: !!taking, run: () => void saveRendered(2) },
    { label: 'Rendered layers', detail: 'What is chosen (or everything) cut out on a see-through ground, and how far off it is', disabled: !!taking, run: () => void saveRendered(1, true) },
    { label: 'Save a film', detail: `Kept with the scene’s files${look === 'rendered' ? ', in the Rendered look' : ''}`, keys: 'Ctrl+F12', disabled: !!filming, run: () => void makeFilm() },
    { label: 'Send to Video…', detail: 'Added to the end of a Video project’s cut', disabled: !!filming || !window.mobius.video, run: () => setToVideo('film') },
    { label: 'Finish this shot…', detail: 'Made real by a video model that follows your camera', run: openFinish },
    { label: 'Export glTF (.glb)', detail: 'For Blender, a game engine or the web', separated: true, run: () => void exportGlb() },
  ];
  const own = new Set(['Save a picture through the camera', 'Save a film of the animation', 'Send a film to Video…', 'Bring in glTF…', 'Export glTF (.glb)', 'Edit corners, edges and faces', 'Back to objects', 'Sculpt with brushes', 'Stop sculpting', 'More detail', 'Extrude faces', 'Inset faces', 'Loop cut', 'Bevel edges', 'Merge at center', ...editMore.map((e) => e.label)]);
  const toPart = (next: ScenePart) => {
    setPart(next);
    // Corners and brushes belong to Build: going elsewhere is going back to objects.
    if (next !== 'build') { if (editing) toggleEdit(); if (sculpting) toggleSculpt(); }
  };
  return (
    <PanelLayout app="scene" {...(one ? { mode: 'edit' } : {})} panels={one ? [...aside.panels, objectsPanel] : listPanels}>
    <section className="scene-view" aria-label={`3D: ${scene.page.title}`} data-stage={stage ? (stage.light ? 'light' : 'dark') : undefined} data-under={stage && !stage.light ? 'dark' : undefined}>
      <ToolbarUndoFrom undo={() => history.undo()} redo={() => history.redo()} canUndo={history.canUndo} canRedo={history.canRedo} />
      {one ? <ThreeDBar part={part} onPart={toPart} hand={sculpting ? null : hand} onHand={setHand} mode={editing ? 'edit' : sculpting ? 'sculpt' : null}
        act={{
          edit: { run: toggleEdit, off: !editing && !canEdit, on: !!editing }, sculpt: { run: toggleSculpt, off: !sculpting && !canEdit, on: !!sculpting }, finer: { run: finerNow, off: !sculptObj },
          extrude: { run: extrudeNow }, inset: { run: insetNow }, loop: { run: () => loopCutNow() }, bevel: { run: bevelNow }, merge: { run: mergeNow }, soft: { run: softNow, on: soft },
          lit: { run: () => setLook(look === 'lit' ? 'solid' : 'lit'), on: look === 'lit' }, rendered: { run: () => setLook(look === 'rendered' ? 'solid' : 'rendered'), on: look === 'rendered' }, picture: { run: () => texPicker.current?.click(), off: !material },
          smooth: { run: () => edit(chosen, (x) => { if (allSmooth) delete x.smooth; else if (x.material) x.smooth = true; }), off: !material, on: allSmooth },
          group: { run: grouped ? ungroupNow : groupNow, off: !grouped && sel.length < 2, on: grouped },
          bones: person ? { run: () => setBones((b) => !b), on: bones } : { run: makePerson },
          fall: { run: () => setFalls(chosen, !fallingNow), off: !sel.some(shaped) || !!person, on: fallingNow },
          key: { run: () => keyHere(chosen), off: !sel.length }, unkey: { run: () => unkey(chosen), off: !sel.some((o) => o.keys?.some((k) => k.frame === frameNo)) },
          through: { run: lookThrough, on: !!through }, photo: { run: () => void savePicture() }, film: { run: () => void makeFilm(), off: !!filming }, video: { run: () => setToVideo('film'), off: !!filming || !window.mobius.video }, finish: { run: openFinish },
        }}
        modifiers={modifierEntries(MODIFIER_NAMES, !canModify, addModifier)}
        solids={solidEntries}
        grow={[...(Object.keys(GROWN) as Grown[]).map((k) => ({ label: GROWN[k].label, detail: GROWN[k].about, disabled: built, run: () => grow(k) })),
          { label: 'What is chosen', detail: 'Many copies of it over the ground', separated: true, disabled: built || !sel.some(shaped) || !!place, run: growChosen }, { label: 'Place', detail: 'A whole one to start from: hills, a path and a forest', separated: true, run: addWorld }]}
        choose={[...EDIT_MODES.map((m) => ({ label: m.label, keys: m.key, checked: m.id === editMode, run: () => setEditMode(m.id) })), { label: 'Whole loop', keys: 'Alt+click', separated: true, run: wholeLoop }, { label: 'One more all round', keys: ']', run: () => moreOrLess(true) }, { label: 'One less all round', keys: '[', run: () => moreOrLess(false) }, { label: 'All that hangs together', keys: 'L', run: linkedNow }, { label: 'Everything', keys: 'A', run: allCorners }]}
        cuts={editMore}
        brushes={BRUSHES.map((b) => ({ label: b.label, detail: b.about, keys: b.key, checked: b.id === brush, run: () => setBrush(b.id) }))}
        lights={ADD_LIGHTS.map((l) => ({ label: l.label, icon: <Icon>{KIND_ICON.light}</Icon>, run: () => addObject('light', l.type) }))}
        add={[...addEntries, { label: 'Bring in glTF…', separated: true, run: () => picker.current?.click() }]} share={exports}
        name={[{ label: 'All scenes', run: onAll }, ...(onAsk ? [{ label: 'Scene with Mobius…', run: () => setAsking(true) }] : [])]}
        more={menu.filter((e) => !own.has(e.label) && e.label !== 'Scene with Mobius…').map((e, i) => (i ? e : { ...e, separated: false }))} /> : <>
      <SceneTabs editing={!!editing} sculpting={!!sculpting} />
      <ToolbarControls label="Add">
        <Menu label="Add" entries={addEntries} trigger={<button type="button" className="strip-btn bar-text-btn" title="Add an object (Shift+A)">Add ▾</button>} />
        {(['cube', 'sphere', 'cylinder'] as const).map((kind) => (
          <button key={kind} type="button" className="strip-btn doc-bar-btn" aria-label={`Add a ${kind}`} title={`Add a ${kind}`} onClick={() => addObject(kind)}><Icon>{KIND_ICON[kind]}</Icon></button>
        ))}
        <button type="button" className="strip-btn doc-bar-btn" aria-label="Add a light" title="Add a point light" onClick={() => addObject('light')}><Icon>{KIND_ICON.light}</Icon></button>
      </ToolbarControls>
      <ToolbarControls label="Edit">
        <button type="button" className="strip-btn bar-text-btn" aria-pressed={!!editing} disabled={!editing && !canEdit} title={editing ? 'Back to objects (Tab)' : 'Edit the chosen shape’s corners, edges and faces (Tab)'} onClick={toggleEdit}>Edit</button>
        <button type="button" className="strip-btn bar-text-btn" aria-pressed={!!sculpting} disabled={!sculpting && !canEdit} title={sculpting ? 'Stop sculpting (Tab)' : 'Shape the chosen shape with brushes, as clay'} onClick={toggleSculpt}>Sculpt</button>
        <Menu label="Add modifier" entries={modifierEntries(MODIFIER_NAMES, !canModify, addModifier)}
          trigger={<button type="button" className="strip-btn bar-text-btn" disabled={!canModify} title="Add a modifier to the chosen shapes: copies, rounding, bending, bumps and more">Modifier ▾</button>} />
      </ToolbarControls>
      {onAsk && <ToolbarControls label="Mobius">
        <button type="button" className="strip-btn bar-text-btn" title="Say what to make or change; Mobius changes the scene" onClick={() => setAsking(true)}>With Mobius…</button>
      </ToolbarControls>}
      {/* Mesh (contextual, while editing): what Edit mode does to corners, edges and faces. */}
      <ToolbarControls label="Choose" tab="mesh">
        <button type="button" className="strip-btn bar-text-btn" aria-pressed title="Back to objects (Tab)" onClick={toggleEdit}>Edit</button>
        <Segmented<EditMode> label="Choose" value={editMode} onChange={setEditMode} choices={EDIT_MODES.map((m) => ({ value: m.id, label: m.label, title: `${m.label} (${m.key})` }))} />
      </ToolbarControls>
      <ToolbarControls label="Mesh" tab="mesh">
        <button type="button" className="strip-btn bar-text-btn" title="Pull the chosen faces out (E)" onClick={extrudeNow}>Extrude</button>
        <button type="button" className="strip-btn bar-text-btn" title="Draw the chosen faces in, with a ring round them (I)" onClick={insetNow}>Inset</button>
        <button type="button" className="strip-btn bar-text-btn" title="Cut a loop round the ring of faces across the chosen edge (Ctrl+R)" onClick={() => loopCutNow()}>Loop cut</button>
        <button type="button" className="strip-btn bar-text-btn" title="Cut the chosen edges off with a strip, rounder with the wheel (Ctrl+B)" onClick={bevelNow}>Bevel</button>
        <button type="button" className="strip-btn bar-text-btn" title="Make the chosen corners one, at their middle (M)" onClick={mergeNow}>Merge</button>
        <button type="button" className="strip-btn bar-text-btn" aria-pressed={soft} title="What is near follows what you move; the wheel changes how far (O)" onClick={softNow}>Soft area</button>
        <Menu label="More on corners, edges and faces" entries={editMore} trigger={<button type="button" className="strip-btn bar-text-btn" title="Knife, cut in four, fill or join, dissolve">Cut ▾</button>} />
      </ToolbarControls>
      {/* Sculpt (contextual, while sculpting): the brush. */}
      <ToolbarControls label="Sculpt" tab="sculpt">
        <button type="button" className="strip-btn bar-text-btn" aria-pressed title="Stop sculpting (Tab)" onClick={toggleSculpt}>Sculpt</button>
        <Menu label="Brush" entries={BRUSHES.map((b) => ({ label: b.label, detail: b.about, keys: b.key, run: () => setBrush(b.id) }))}
          trigger={<button type="button" className="strip-btn bar-text-btn" title="The brush">{BRUSHES.find((b) => b.id === brush)!.label} ▾</button>} />
      </ToolbarControls>
      {/* Look: how the view shows the scene and where it looks from. */}
      <ToolbarControls label="Look" tab="look" every>
        <Segmented<Look> label="Look" value={look} onChange={setLook} choices={[{ value: 'solid', label: 'Solid' }, { value: 'lit', label: 'Lit' }, { value: 'rendered', label: 'Rendered' }]} />
      </ToolbarControls>
      <ToolbarControls label="Views" tab="look">
        {VIEW_BUTTONS.map((v) => (
          <button key={v.id} type="button" className="strip-btn bar-text-btn" aria-pressed={v.id === 'camera' ? !!through : undefined} title={v.id === 'camera' ? 'Look through the scene’s camera (0)' : `${v.label} view (${v.key})`} onClick={() => (v.id === 'camera' ? lookThrough() : turnTo(v.id))}>{v.label}</button>
        ))}
        <button type="button" className="strip-btn bar-text-btn" title="Frame what is chosen (F), or everything (Home)" onClick={() => frame()}>Frame</button>
      </ToolbarControls>
      {/* Render: pictures and films through the camera, and glTF in and out. */}
      <ToolbarControls label="Picture" tab="render">
        <button type="button" className="strip-btn bar-text-btn" title="Save a picture through the camera, lit (F12)" onClick={() => void savePicture()}>Picture</button>
        <Menu label="Film" entries={[
          { label: 'Save a film', detail: 'Kept with the scene’s files', keys: 'Ctrl+F12', disabled: !!filming, run: () => void makeFilm() },
          { label: 'Send to Video…', detail: 'Added to the end of a Video project’s cut', disabled: !!filming || !window.mobius.video, run: () => setToVideo('film') },
        ]} trigger={<button type="button" className="strip-btn bar-text-btn" title="Record the animation through the camera, lit" disabled={!!filming}>Film ▾</button>} />
      </ToolbarControls>
      <ToolbarControls label="glTF" tab="render">
        <Menu label="glTF" entries={[{ label: 'Bring in glTF…', run: () => picker.current?.click() }, { label: 'Export glTF (.glb)', run: () => void exportGlb() }]} trigger={<button type="button" className="strip-btn bar-text-btn" title="Bring in or export glTF, the 3D format Blender and game engines read">glTF ▾</button>} />
      </ToolbarControls>
      <AppMenu label="3D" entries={menu} /></>}
      <div className="scene-body" data-one={one || undefined}>
        {!one && <div className="scene-outliner">{objects}</div>}
        <div className="scene-stage" ref={wrap} tabIndex={-1} style={stage ? { background: stage.colour } : undefined} data-hand={sculpting || hand === 'select' ? undefined : hand} data-look={look} data-rendered={look === 'rendered' && rendered ? true : undefined} data-gesture={modal ? modal.kind : gesture?.moved ? gesture.kind : undefined}>
          {look === 'rendered' && <SceneRendered key={path} doc={shown} cam={viewCam} fov={viewFov} camera={camObject?.camera ?? null} pictures={pictureOf} picturesIn={picturesIn + solids}
            busy={!!modal || !!stroke || playing} paused={!!taking || !!filming} onPicture={setRendered} onFail={(why) => { setLook('lit'); setNote(why); }} />}
          <canvas ref={canvas} className="scene-canvas" role="application" aria-label="3D view" onPointerDown={press} onPointerMove={hover} onDoubleClick={pressTwice} onContextMenu={(e) => e.preventDefault()} />
          {person && personNow && bones && !modal && !filming && !taking && look !== 'rendered' && <BonesLayer character={person} joints={personNow.joints} way={personNow.way} pose={personNow.pose} quiet={playing} toScreen={(p) => toScreen(p, viewCam, w, h, viewFov)}
            facing={onFacing}
            onFloor={(x, y, p) => { const ray = rayFor(x, y), t = (p[2] - ray.o[2]) / (ray.d[2] || 1e-9); return t > 0 && t < 1e4 ? add3(ray.o, scale3(ray.d, t)) : null; }}
            onTry={(pose) => { setPlaying(false); setTrying(pose ? { name: person.name, pose } : null); }} onKeep={(pose) => keepPose(pose)} onPath={(path, done) => { if (done) { setTrying(null); changePerson(person.name, (c) => { c.path = path; }); } else setTrying({ name: person.name, path }); }} />}
          {part === 'animate' && !built && !modal && !filming && !taking && !!(doc.run || pushing) && <FallPaths objects={saved!.objects} run={doc.run} chosen={chosen} toScreen={(p) => toScreen(p, viewCam, w, h, viewFov)}
            drawing={saved!.objects.find((o) => o.id === pushing) ?? null} onPush={(push) => { const id = pushing; setPushing(null); playFall.current = true; if (id) edit(chosen.includes(id) ? chosen : [id], (o) => { if (o.falls) { if (push.some((v) => v)) o.falls.push = push; else delete o.falls.push; } }); }}
            facing={onFacing} />}
          {place && planting && !modal && !filming && !taking && <PlantBrush key={place.name + planting} name={place.name} way={planting} size={plantSize} onSize={setPlantSize} toScreen={(p) => toScreen(p, viewCam, w, h, viewFov)}
            ground={(x, y) => { const g = saved?.objects.find((o) => o.id === place.on), ray = rayFor(x, y), t = g && hitObject(g, geometry(g), ray); return t ? add3(ray.o, scale3(ray.d, t)) : null; }}
            onDabs={(dabs: Dab[], drag) => changePlace(place.name, (p) => { p.paint = [...(p.paint ?? []), ...dabs].slice(-2000); }, drag)} onLeave={() => { setPlanting(null); keysToView(); }} />}
          {ruled && brushing && !modal && !filming && !taking && <PlantBrush key={brushWords(brushing)} name={ruled.name} says={brushWords(brushing)} way={brushing.way === 'clear' || brushing.way === 'lower' ? -1 : 1} size={worldBrush} onSize={setWorldBrush} toScreen={(p) => toScreen(p, viewCam, w, h, viewFov)} ground={onLand}
            onDabs={(dabs: Dab[], drag) => changeWorld(ruled.name, (x) => {
              for (const [a, b, r] of dabs) { const at: [number, number] = [a - x.at[0], b - x.at[1]]; if (brushing.way === 'raise' || brushing.way === 'lower') x.hand.raised.push([...at, r, (brushing.way === 'raise' ? 1 : -1) * r * 0.08]); else x.hand.dabs.push({ at, r, more: brushing.way === 'grow', ...(brushing.way === 'grow' ? { what: brushing.what } : {}) }); }
            }, drag)} onLeave={() => { setBrushing(null); keysToView(); }} />}
          {ruled && pathing && !modal && <LineDraw on={onLand} toScreen={(p) => toScreen(p, viewCam, w, h, viewFov)} onLeave={() => { setPathing(null); keysToView(); }}
            onDone={(points) => { const at = pathing.at, goes = points.map((p): [number, number] => [round(p[0] - ruled.at[0], 0.01), round(p[1] - ruled.at[1], 0.01)]); setPathing(null); keysToView(); changeWorld(ruled.name, (x) => { const had = at === null ? null : x.paths[at]; if (had) had.goes = goes; else x.paths.push({ goes, wide: 1.8 }); }); }} />}
          {ruled && thing && spotNow && !brushing && !pathing && !modal && !filming && !taking && <ThingLayer key={thing} id={thing} at={add3(spotNow, ruled.at)} ground={onLand} toScreen={(p) => toScreen(p, viewCam, w, h, viewFov)}
            onMove={(p) => changeWorld(ruled.name, (x) => { x.hand.moved[thing] = [p[0] - x.at[0], p[1] - x.at[1]]; })} onGone={takeThing} onLeave={() => setThing(null)} />}
          {!!lines.length && <svg className="scene-lines" aria-hidden="true">{lines.map((l) => {
            const a = toScreen(l.from, viewCam, w, h, viewFov), b = toScreen(l.to, viewCam, w, h, viewFov);
            return <line key={l.axis} data-axis={l.axis} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />;
          })}</svg>}
          {modal?.soft && modal.kind !== 'inset' && <svg className="scene-lines" aria-hidden="true">{(() => { const c = toScreen(modal.pivot, viewCam, w, h, viewFov); return <circle className="scene-soft" cx={c[0]} cy={c[1]} r={(modal.soft.reach * h) / (2 * Math.hypot(...sub3(modal.pivot, eyeOf(viewCam))) * Math.tan(viewFov / 2))} />; })()}</svg>}
          {active?.line && sel.length === 1 && part === 'build' && !built && !modal && !filming && !taking && !drawing && look !== 'rendered'  && <LineLayer o={active as SceneObject & { line: Line }} chosen={linePoint} onChoose={setLinePoint} ray={rayFor} facing={onFacing} toScreen={(p) => toScreen(p, viewCam, w, h, viewFov)}
            onPoints={(points, drag) => edit([active.id], (o) => { if (o.line) o.line.points = points; }, drag)} />}
          {drawing && !built && <LineDraw on={lineOn} toScreen={(p) => toScreen(p, viewCam, w, h, viewFov)} onDone={addLine} onLeave={() => { setDrawing(false); keysToView(); }} />}
          {cutting && editing && !modal && <KnifeLayer snap={knifeSnap} onCut={knifeNow} onLeave={() => { setCutting(false); keysToView(); }} />}
          {glFailed && <p className="scene-problem" role="alert">This computer could not draw in 3D here (WebGL is off), but the scene can still be changed.</p>}
          {camFrame && <div className="scene-through" aria-hidden="true" style={{ left: camFrame.frame.x, top: camFrame.frame.y, width: camFrame.frame.w, height: camFrame.frame.h }} />}
          {trying3d && !modal && <ModelTrial box={(() => { const b = boxOf(trying3d)!, at = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => toScreen([i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]], viewCam, w, h, viewFov)); const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]), x = Math.min(...xs) - 12, y = Math.min(...ys) - 12; return at.every((p) => p.every(Number.isFinite)) ? { x, y, w: Math.max(...xs) + 12 - x, h: Math.max(...ys) + 12 - y } : null; })()}
            from={models.form.from === 'picture' ? models.form.pictures[0]?.dataUrl ?? null : null} />}
          {camFrame && finish.shown && path && camObject?.id === camera?.id && <FinishCompare path={path} take={finish.shown} frame={camFrame.frame} at={(frameNo - anim.start) / anim.fps} playing={playing} />}
          <div className="scene-status" aria-live="polite">
            {filming ? <span className="scene-modal" aria-label="Filming">Filming{filming.project ? ` for ${filming.project}` : ''}: {Math.round(filming.done * 100)}% · Esc stops</span>
              : taking ? <span className="scene-modal" aria-label="Taking the picture">Rendering the picture: {Math.floor(taking.done * 100)}% · Esc stops</span>
              : status ? <span className="scene-modal" aria-label="Changing">{status}{modal?.typed ? '' : modal?.drag ? ' · X, Y or Z for one axis · Ctrl snaps' : modal?.soft ? ' · the wheel changes how far it reaches · click or Enter keeps, Esc puts back' : ' · X, Y or Z for one axis · Ctrl snaps · click or Enter keeps, Esc puts back'}</span>
              : drawing ? <span className="scene-modal">Draw a line · press and draw, or click from place to place · Enter ends, Esc leaves it</span>
              : cutting && editing ? <span className="scene-modal">Knife · draw a line across it, or click from point to point · Shift cuts right through · Enter ends</span>
              : editWords ? <span>{editWords}{soft ? ' · soft area' : ''}</span>
              : sculptWords ? <span>{sculptWords}</span>
              : camObject ? <span>Through {camObject.name}</span> : null}
          </div>
          {one && <div className="scene-corner glass-over" role="group" aria-label="The view">
            <button type="button" className="one-tool" aria-label="Frame" title="Frame what is chosen (F), or everything (Home)" onClick={() => frame()}><Icon><path d="M3.5 7V3.5H7M13 3.500h3.500V7M16.500 13v3.500H13M7 16.500H3.500V13" /></Icon></button>
            <Menu label="View from" align="end" entries={VIEW_BUTTONS.filter((v) => v.id !== 'camera').map((v) => ({ label: v.label, keys: v.key, run: () => turnTo(v.id as ViewName) }))}
              trigger={<button type="button" className="one-tool" aria-label="View from" title="View from the front (1), the right (3) or the top (7)"><Icon>{KIND_ICON.cube}</Icon></button>} />
            <button type="button" className="one-tool" aria-label="Camera" aria-pressed={!!through} title="Look through the scene’s camera (0)" onClick={lookThrough}><Icon>{KIND_ICON.camera}</Icon></button>
          </div>}
          {sculpting && <div ref={ring} className="scene-brush" hidden aria-hidden="true" style={{ width: brushSize * 2, height: brushSize * 2 }} />}
          {note && <div className="scene-note ui-undo" role="status"><span className="ui-undo-text">{note}</span></div>}
        </div>
        {(!one || part === 'animate') && <Timeline anim={anim} frame={frameNo} playing={playing} keys={keyFrames(keyed().filter((o) => asBuilt(o) === o))} canKey={one ? null : sel.length > 0}
          clips={person && <MoveClips character={person} anim={anim} frame={frameNo} clip={clip} onClip={setClip} onDelete={() => { if (clip !== null) { changePerson(person.name, (c) => { c.moves.splice(clip, 1); }); setClip(null); } }}
            onChange={(moves, done) => { if (done) { setTrying(null); change((d) => { const c = d.characters?.find((x) => x.name === person.name); if (c) c.moves = moves; const end = Math.max(...moves.map((m) => m.end)); if (end > anim.end) d.animation = { ...anim, end }; }); } else setTrying({ name: person.name, moves }); }} />}
          onFrame={goTo} onPlay={() => setPlaying((p) => !p)} onJump={jumpKey} onAnim={setAnim} onKey={() => keyHere(chosen)} />}
      </div>
      <input ref={texPicker} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Picture for the material" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void putPicture(f); }} />
      <input ref={picker} type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" hidden aria-label="glTF file to bring in" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void bringIn(f); }} />
      <VideoDialog open={toVideo !== null} onOpenChange={(open) => { if (!open) setToVideo(null); }} what="scene’s animation" {...(toVideo === 'take' ? { action: 'Add', description: 'The finished shot is added to the end of the project’s cut, to move where you like.' } : {})} seconds={filmSeconds(anim)}
        onSend={(project) => { setToVideo(null); void (toVideo === 'take' ? sendTake(project) : makeFilm(project)); }} />
      {adding && <PointMenu x={adding.x} y={adding.y} label="Add" entries={addEntries} onClose={() => setAdding(null)} />}
      <PanelTab id="inspector" name="Inspector" shown>
        {editing && editObj && topo ? <EditInspector o={editObj} topo={topo} world={world} picked={picked} mode={editMode}
          onMiddle={(to) => { if (!baseEditable || !picked.length) return; const from = middleOf(picked.map((i) => world[i]!)); commitMesh(moveCorners(baseEditable, pickedSet, (p) => add3(p, sub3(to, from)))); }}
          onExtrude={extrudeNow} onInset={insetNow} onLoopCut={() => loopCutNow()} onBevel={bevelNow} onMerge={mergeNow} onDelete={deleteNow} onLeave={toggleEdit} bare={one} />
          : sculptObj ? <SculptInspector o={sculptObj} brush={brush} size={brushSize} strength={strength} onBrush={setBrush} onSize={setBrushSize} onStrength={setStrength} both={bothSides} onBoth={setBothSides} adding={addsDetail} onAdding={setAddsDetail}
              onMask={(way) => edit([sculptObj.id], (x) => { if (!x.mesh) return; if (way === 'none') delete x.mesh.masked; else { const n = x.mesh.positions.length / 3, was = x.mesh.masked; x.mesh = { ...x.mesh, masked: Array.from({ length: n }, (_, i) => 1 - (was?.[i] ?? 0)) }; } })}
              onSmooth={(on) => edit([sculptObj.id], (x) => { if (on) x.smooth = true; else delete x.smooth; })} onFiner={finerNow} onLeave={toggleSculpt} />
          : person && personNow ? <CharacterInspector key={person.name} character={person} frame={frameNo} anim={anim} clip={clip} onClip={setClip} change={(fn, drag) => changePerson(person.name, fn, drag)} onMove={(m) => giveMove(person, m)} pose={personNow.pose} onPose={keepPose} onUnpose={() => unkey(chosen)}
              {...(onAsk ? { onAsk: (words: string) => onAsk(movePrompt(words, person)) } : {})} onTake={() => { change((d) => { d.characters = d.characters?.filter((c) => c.name !== person.name); }); setNote(`${person.name} is a group of shapes again.`); }} />
          : ruled ? <PlaceRules key={ruled.name} world={ruled} doc={saved!} title={<GroupName group={{ name: ruled.name, names: groupsOf(doc.objects), rename: (name) => { change((d) => { for (const o of d.objects) if (o.place && o.place.of === ruled.name) { o.place.of = name; o.id = `${name}/${o.place.part}`; o.group = name; } for (const w of d.worlds ?? []) if (w.name === ruled.name) w.name = name; }, `group ${ruled.name}`); setChosen((ids) => ids.map((id) => (id.startsWith(`${ruled.name}/`) ? `${name}/${id.slice(ruled.name.length + 1)}` : id))); } }} />}
              open={rule} onOpen={(r) => { setRule(r); setBrushing(null); }} change={(fn, drag) => changeWorld(ruled.name, fn, drag)} light={light} brushing={brushing} onBrushing={(b) => { setBrushing(b); setPathing(null); setThing(null); if (b) keysToView(); }} brush={worldBrush} onBrush={setWorldBrush}
              onDrawPath={(at) => { setBrushing(null); setPathing({ at }); keysToView(); }} onStand={(id) => standOn(ruled, id)} lost={worldMade?.lost ?? []} many={new Map([...(worldMade?.grown ?? [])].map(([k, g]) => [k, g.ids.length]))} houses={worldMade?.houses.length ?? 0} problem={worldProblem(ruled, saved!.objects)}
              {...(onAsk ? { onAsk: (words: string) => onAsk(placePrompt(words, saved!, ruled)) } : {})} />
          : place ? <PlaceInspector key={place.name} place={place} doc={saved!} title={<GroupName group={{ name: place.name, names: groupsOf(doc.objects), rename: (name) => change((d) => { for (const o of d.objects) if (o.group === place.name) o.group = name; for (const p of d.places ?? []) if (p.name === place.name) p.name = name; }, `group ${place.name}`) }} />}
              change={(fn, drag) => changePlace(place.name, fn, drag)} planting={planting} onPlant={(way) => { setPlanting(way); if (way) keysToView(); }} brush={plantSize} onBrush={setPlantSize} light={light}
              onGround={(to: GroundLook) => { change((d) => { for (const o of d.objects) if (o.id === place.on) o.material = { ...GROUNDS[to] }; }); }}
              {...(onAsk ? { onAsk: (words: string) => onAsk(placePrompt(words, saved!)) } : {})} onStop={() => { change((d) => { d.places = d.places?.filter((p) => p.name !== place.name); }); setNote(`${place.name} is a group of shapes again.`); }} />
          : active?.person && active.group && sel.length > 1 && sel.every((o) => o.group === active.group) ? <PersonInspector key={active.group} name={active.group} person={active.person.who} things={sel} title={<GroupName key={active.group} group={{ name: active.group, names: groupsOf(doc.objects), rename: (name) => change((d) => { const was = active.group!; for (const o of d.objects) if (o.group === was) { o.group = name; if (o.person) o.id = partId(name, o.person.part); } for (const c of d.characters ?? []) if (c.name === was) c.name = name; }, 'group') }} />}
              onPerson={(p, drag) => remakePerson(active.group!, p, drag)} onColour={(what, colour) => edit(sel.filter((o) => o.person?.part === what).map((o) => o.id), (o) => { if (o.material) o.material.colour = colour; }, `person ${what}`)} />
          : active ? <ObjectInspector key={active.id} o={asBuilt(active)} linePoint={linePoint} count={sel.length} isCamera={doc.camera === active.id} edit={(fn, drag) => edit(chosen, fn, drag)} editOne={(fn, drag) => edit([active.id], fn, drag)} animate={!one || part === 'animate'}
              size={shaped(active) ? sizeWords(boxOf([active])!) : null} sidesOf={(x) => { const b = boxOf([{ ...x, at: [0, 0, 0], turn: [0, 0, 0] }]); return b ? (b.max.map((v, i) => v - b.min[i]!) as Vec3) : x.scale; }} onUseCamera={() => change((d) => { d.camera = active.id; })} onDelete={() => remove(chosen)} onApply={(i) => void applyModifier(active.id, i)} onTakeOut={(i, part) => takeOut(active.id, i, part)} problem={solidProblem(active)}
              group={group ? { name: group, names: groupsOf(doc.objects), rename: (name) => change((d) => { for (const o of d.objects) if (o.group === group) o.group = name; for (const c of [...(d.characters ?? []), ...(d.places ?? [])]) if (c.name === group) c.name = name; }, 'group'), ungroup: ungroupNow } : null}
              falls={shaped(active) && (!one || part === 'animate') ? <FallInspector o={asBuilt(active)} name={sel.length > 1 ? `these ${sel.length}` : `“${active.name}”`} set={(on) => setFalls(chosen, on)} hang={() => setHangs(chosen)} changeHang={(fn, drag) => edit(chosen, (o) => { if (o.hangs) fn(o.hangs); }, drag && `hang ${drag}`)} onKeepShape={() => void keepHanging()} change={(fn, drag) => edit(chosen, (o) => { if (o.falls) fn(o.falls); }, drag && `fall ${drag}`)}
                drawing={!!pushing} onDraw={() => { setPlaying(false); setFrameNo(anim.start); setPushing((p) => (p ? null : active.id)); }} onPlay={playAgain} onKeep={() => void keepFalls()} sideways={[round(-Math.sin(viewCam.yaw), 0.001), round(Math.cos(viewCam.yaw), 0.001), 0]} /> : null}
              frame={frameNo} onKey={() => keyHere(chosen)} onUnkey={() => unkey(chosen)} onPicture={() => texPicker.current?.click()} focus={focusTarget} />
          : <WorldInspector doc={doc} light={light} onWorld={(world) => change((d) => { d.world = world; })} />}
      </PanelTab>
      <PanelTab id="model" name="Make a model">
        {path && <MakeModel path={path} models={models} onKeep={() => void keepModel()} onServices={onServices} />}
      </PanelTab>
      <PanelTab id="finish" name="Finish">
        {path && <FinishShot path={path} finish={finish} seconds={filmSeconds(anim)} camera={camera?.name ?? null} look={look === 'rendered' ? 'rendered' : 'lit'} busy={!!filming || !!taking} onServices={onServices}
          onMake={() => void makeReal()} onSave={() => void makeFilm()} onSend={() => setToVideo('film')} onSendTake={() => setToVideo('take')} />}
      </PanelTab>
      {onAsk && <AskDialog open={asking} onOpenChange={setAsking} chosen={sel.map((o) => o.name).join(', ') || null} onAsk={(words) => { setAsking(false); onAsk(scenePrompt(words, doc, sel)); }} />}
    </section>
    </PanelLayout>
  );
}

function NumberField({ label, short, value, onChange, step = 0.1, min, max }: { label: string; short?: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number }) {
  return (
    <label className="scene-field">
      <span aria-hidden={short ? true : undefined}>{short ?? label}</span>
      <input type="number" aria-label={label} value={Math.round(value * 1000) / 1000} step={step} min={min} max={max}
        onChange={(e) => { const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v))); }} />
    </label>
  );
}
function Triple({ legend, unit, value, onChange, step, min }: { legend: string; unit: string; value: Vec3; onChange: (v: Vec3) => void; step?: number; min?: number }) {
  return (
    <fieldset className="scene-triple">
      <legend>{legend} <span className="muted">{unit}</span></legend>
      {[0, 1, 2].map((i) => <NumberField key={i} label={`${legend} ${AXES[i]}`} short={AXES[i]} value={value[i]!} step={step} min={min} max={100000} onChange={(v) => { const n = [...value] as Vec3; n[i] = v; onChange(n); }} />)}
    </fieldset>
  );
}

/** A group's name: kept when it is left, or on Enter, since every keystroke would be a new group. */
function GroupName({ group }: { group: { name: string; names: string[]; rename: (name: string) => void } }) {
  const [name, setName] = useState(group.name);
  const taken = name.trim() !== group.name && group.names.includes(name.trim());
  const keep = () => { const n = name.trim().slice(0, 80); if (n && n !== group.name && !taken) group.rename(n); else setName(group.name); };
  return <input type="text" className="scene-name" aria-label="Name of the group" value={name} maxLength={80} aria-invalid={taken || undefined} title={taken ? 'Another group has this name' : undefined}
    onChange={(e) => setName(e.target.value)} onBlur={keep} onKeyDown={(e) => { if (e.key === 'Enter') keep(); }} />;
}

/** Exact numbers shown or put away: kept for the next object chosen, on this device. */
const NUMBERS = 'mobius.scene.numbers';
const numbersOpen = () => { try { return localStorage.getItem(NUMBERS) === '1'; } catch { return false; } };

/** What is chosen, short: its name and size, what it is made of, how it stands; exact numbers under one heading. */
function ObjectInspector({ o, linePoint, count, size, sidesOf, isCamera, animate, edit, editOne, onUseCamera, onDelete, onApply, frame, onKey, onUnkey, onPicture, focus, onTakeOut, problem, group, falls }: {
  /** What it does when the scene plays, while animating. */ falls: ReactNode; /** How large one is along its own x, y and z. */ sidesOf: (o: SceneObject) => Vec3;
  /** Every part of one group is chosen: its name, and how to let its parts go. */ group: { name: string; names: string[]; rename: (name: string) => void; ungroup: () => void } | null;
  /** A part of a join or a cut back as a shape of its own. */ onTakeOut: (mod: number, part: number) => void; /** Why its joins and cuts cannot be done. */ problem: string | null;
  /** The point chosen of a line. */ linePoint: number | null;
  o: SceneObject; count: number; size: string | null; isCamera: boolean; animate: boolean; edit: (fn: (o: SceneObject) => void, drag?: string) => void; editOne: (fn: (o: SceneObject) => void, drag?: string) => void; onUseCamera: () => void; onDelete: () => void; onApply: (i: number) => void;
  frame: number; onKey: () => void; onUnkey: () => void; onPicture: () => void; /** The object chosen beside a camera, and how far in front of it it is. */ focus: { name: string; far: number } | null;
}) {
  const focusOn = focus?.far ?? null, focusName = focus?.name;
  const keyNow = o.keys?.find((k) => k.frame === frame);
  const mat = o.material ?? DEFAULT_MATERIAL;
  const [numbers, setNumbers] = useState(numbersOpen);
  const showNumbers = (on: boolean) => { setNumbers(on); try { localStorage.setItem(NUMBERS, on ? '1' : '0'); } catch { /* not remembered */ } };
  const finish = (label: string, value: number, max: number, set: (m: SceneObject['material'] & object, v: number) => void) => (
    <Slider label={label} value={value} min={0} max={max} step={0.05} hideValue onChange={(v) => edit((x) => { if (x.material) set(x.material, v); }, label)} />
  );
  return (
    <div className="scene-inspector" aria-label={`About ${o.name}`}>
      <div className="scene-title">
        {group ? <GroupName key={group.name} group={group} /> : <input type="text" className="scene-name" aria-label="Name" value={o.name} maxLength={80} onChange={(e) => editOne((x) => { x.name = e.target.value.slice(0, 80) || KIND_NAMES[x.kind]; }, 'name')} />}
        <p className="muted">{group ? `Group of ${count}. Material changes go to all of them; double-click one to change it alone.` : count > 1 ? `${count} chosen. Material changes go to all of them.` : size ?? KIND_NAMES[o.kind]}</p>
      </div>
      {!group && o.line && <LineGroup line={o.line} chosen={linePoint} onLine={(fn, drag) => editOne((x) => { if (x.line) fn(x.line); }, drag)} />}
      {falls}
      {o.material && (
        <div className="scene-group" role="group" aria-label="Material">
          <strong>Material</strong>
          <div className="scene-swatches">
            {SCENE_MATERIALS.map((m) => (
              <button key={m.name} type="button" className="scene-swatch" aria-label={m.name} title={m.name} aria-pressed={isMaterial(mat, m)} data-metal={m.metal > 0.5 || undefined} data-glass={m.glass ? true : undefined} style={{ '--ball': m.colour } as CSSProperties}
                onClick={() => edit((x) => { if (x.material) { x.material.colour = m.colour; x.material.metal = m.metal; x.material.rough = m.rough; if (m.glass) x.material.glass = m.glass; else delete x.material.glass; if (m.coat) x.material.coat = m.coat; else delete x.material.coat; delete x.material.surface; delete x.material.soft; } })} />
            ))}
          </div>
          <SurfaceBalls now={mat.surface?.kind} onPick={(kind) => edit((x) => {
            if (!x.material) return;
            x.material = withSurface(x.material, kind, sidesOf(x));
          })} />
          <label className="scene-line"><span>Color</span><input type="color" aria-label="Color" value={mat.colour} onChange={(e) => edit((x) => { if (x.material) x.material.colour = e.target.value; }, 'colour')} /></label>
          {mat.surface && <SurfaceLines surface={mat.surface} onSurface={(to, drag) => edit((x) => { if (x.material?.surface) x.material.surface = { ...x.material.surface, ...to }; }, drag)} />}
          <div className="scene-line"><span>Picture</span>
            {mat.texture ? <span className="scene-picture">
              <span className="scene-picture-name" title={nameOfRef(mat.texture)}>{nameOfRef(mat.texture)}</span>
              <Button kind="quiet" onClick={onPicture}>Change…</Button>
              <Button kind="quiet" onClick={() => edit((x) => { if (x.material) delete x.material.texture; })}>Remove picture</Button>
            </span> : <Button kind="quiet" onClick={onPicture} title="A picture over its surface, tinted by its color">Add a picture…</Button>}
          </div>
          {mat.texture && !mat.surface && finish('Relief', mat.relief ?? 0, 1, (m, v) => { if (v > 0) m.relief = v; else delete m.relief; })}
        </div>
      )}
      {o.material && (
        <div className="scene-group" role="group" aria-label="Finish">
          <strong>Finish</strong>
          {finish('Rough', mat.rough, 1, (m, v) => { m.rough = v; })}
          {finish('Metal', mat.metal, 1, (m, v) => { m.metal = v; })}
          {finish('Glass', mat.glass ?? 0, 1, (m, v) => { if (v > 0) m.glass = v; else delete m.glass; })}
          {finish('Soft', mat.soft ?? 0, 1, (m, v) => { if (v > 0) m.soft = v; else delete m.soft; })}
          {finish('Coat', mat.coat ?? 0, 1, (m, v) => { if (v > 0) m.coat = v; else delete m.coat; })}
          {finish('Glow', mat.emit ?? 0, 10, (m, v) => { if (v > 0) m.emit = v; else delete m.emit; })}
          <Switch label="Shade smooth" checked={!!o.smooth} onChange={(on) => edit((x) => { if (on) x.smooth = true; else delete x.smooth; })} />
        </div>
      )}
      {!group && o.material && !o.person && !animate && <HairGroup hair={o.hair} size={Math.max(...sidesOf(o))} edit={(fn, drag) => edit((x) => { const hair = fn(x.hair); if (hair) x.hair = hair; else delete x.hair; }, drag)} />}
      {!group && o.letters && <LettersGroup key={o.id} o={o} letters={o.letters} editOne={editOne} />}
      {o.light && (
        <div className="scene-group" role="group" aria-label="Light">
          <strong>Light</strong>
          <Segmented<LightKind> label="Kind of light" wide value={o.light.type} onChange={(type) => editOne((x) => { if (x.light) { x.light.type = type; x.light.power = type === 'sun' ? 3 : type === 'area' ? 300 : 1000; delete x.light.size; } })}
            choices={[{ value: 'point', label: 'Point' }, { value: 'sun', label: 'Sun' }, { value: 'spot', label: 'Spot' }, { value: 'area', label: 'Soft box' }]} />
          <div className="scene-row">
            <NumberField label={o.light.type === 'sun' ? 'Strength' : 'Power (W)'} value={o.light.power} min={0} max={1e6} step={o.light.type === 'sun' ? 0.5 : 100} onChange={(v) => editOne((x) => { if (x.light) x.light.power = v; })} />
            <label className="scene-field scene-colour"><span>Color</span><input type="color" aria-label="Light color" value={o.light.colour} onChange={(e) => editOne((x) => { if (x.light) x.light.colour = e.target.value; }, 'light')} /></label>
          </div>
          {o.light.type === 'sun'
            ? <Slider label="Softness" value={lightSize(o.light)} min={0} max={20} step={0.1} origin={0.5} reset={0.5} format={(v) => `${v}°`} onChange={(v) => editOne((x) => { if (x.light) x.light.size = v; }, 'softness')} />
            : <Slider label={o.light.type === 'area' ? 'Width' : 'Softness'} value={lightSize(o.light)} min={0.01} max={10} step={0.01} scale="log" format={(v) => `${Math.round(v * 100) / 100} m`} onChange={(v) => editOne((x) => { if (x.light) x.light.size = v; }, 'softness')} />}
        </div>
      )}
      {o.camera && (
        <div className="scene-group" role="group" aria-label="Camera">
          <strong>Camera</strong>
          <NumberField label="Lens (mm)" value={o.camera.lens} min={1} max={500} step={5} onChange={(v) => editOne((x) => { if (x.camera) x.camera.lens = v; })} />
          <Slider label="Blur" value={o.camera.fstop ? round(16 / o.camera.fstop, 0.01) : 0} min={0} max={16} step={0.1} reset={0} format={(v) => (v ? `f/${Math.round((16 / v) * 10) / 10}` : 'Off')}
            onChange={(v) => editOne((x) => { if (x.camera) { if (v > 0) x.camera.fstop = Math.round((16 / v) * 100) / 100; else delete x.camera.fstop; } }, 'blur')} />
          <Slider label="Movement blur" value={o.camera.shutter ?? 0} min={0} max={1} step={0.05} reset={0} format={(v) => (v ? `${Math.round(v * 360)}°` : 'Off')}
            onChange={(v) => editOne((x) => { if (x.camera) { if (v > 0) x.camera.shutter = v; else delete x.camera.shutter; } }, 'shutter')} />
          {!!o.camera.fstop && <div className="scene-line"><span>Focus</span><span className="scene-picture">{o.camera.focus ? `${Math.round(o.camera.focus * 100) / 100} m` : 'What is in the middle'}
            {focusOn !== null && <Button kind="quiet" title="Keep it sharp as far away as the object chosen before the camera" onClick={() => editOne((x) => { if (x.camera) x.camera.focus = focusOn; })}>Use {focusName}</Button>}
            {!!o.camera.focus && <Button kind="quiet" onClick={() => editOne((x) => { if (x.camera) delete x.camera.focus; })}>Middle</Button>}</span></div>}
          <Slider label="Exposure" value={o.camera.exposure ?? 0} min={-5} max={5} step={0.1} reset={0} onChange={(v) => editOne((x) => { if (x.camera) { if (v) x.camera.exposure = v; else delete x.camera.exposure; } }, 'exposure')} />
          <p className="muted scene-empty-line">Blur and exposure show in the Rendered look, through this camera.</p>
          {!isCamera && <Button onClick={onUseCamera}>Take pictures through this camera</Button>}
        </div>
      )}
      {group && <div className="scene-row"><Button keys="Ctrl+Shift+G" onClick={group.ungroup}>Ungroup</Button></div>}
      {!group && <div className="scene-group" role="group" aria-label="Place">
        <strong>Place</strong>
        {o.kind !== 'light' && o.kind !== 'camera' && <>
          <Slider label="Turn" value={round(((o.turn[2] + 180) % 360 + 360) % 360 - 180, 0.1)} min={-180} max={180} format={(v) => `${v}°`} onChange={(v) => editOne((x) => { x.turn[2] = v; }, 'turn')} />
          <Slider label="Size" value={round(sizeOf(o), 0.01)} min={0.05} max={20} step={0.01} origin={1} reset={1} scale="log" format={(v) => `${Math.round(v * 100) / 100}×`} onChange={(v) => editOne((x) => { x.scale = sized(x, v); }, 'size')} />
        </>}
        <details className="scene-numbers" open={numbers} onToggle={(e) => showNumbers(e.currentTarget.open)}>
          <summary>Exact numbers</summary>
          <Triple legend="Place" unit="m" value={o.at} onChange={(v) => editOne((x) => { x.at = v; })} />
          <Triple legend="Turn" unit="degrees" step={5} value={o.turn} onChange={(v) => editOne((x) => { x.turn = v; })} />
          {o.kind !== 'light' && o.kind !== 'camera' && <Triple legend="Scale" unit="×" value={o.scale} min={0.001} onChange={(v) => editOne((x) => { x.scale = v; })} />}
        </details>
      </div>}
      {!group && o.material && !!o.modifiers?.length && <Modifiers o={o} editOne={editOne} onApply={onApply} onTakeOut={onTakeOut} problem={problem} />}
      {animate && !o.falls && <div className="scene-group" role="group" aria-label="Animation" data-first>
        <strong>Animation <span className="muted">{o.keys?.length ? `${o.keys.length} key${o.keys.length === 1 ? '' : 's'}, frames ${o.keys[0]!.frame} to ${o.keys.at(-1)!.frame}` : 'no keys'}</span></strong>
        {keyNow ? <>
          <Segmented<'smooth' | 'linear'> label="From this key" wide value={keyNow.ease ?? 'smooth'} onChange={(v) => editOne((x) => { const k = x.keys?.find((y) => y.frame === frame); if (k) { if (v === 'linear') k.ease = 'linear'; else delete k.ease; } })}
            choices={[{ value: 'smooth', label: 'Ease in and out' }, { value: 'linear', label: 'Straight' }]} />
          <Button kind="quiet" keys="Alt+I" onClick={onUnkey}>Delete key at frame {frame}</Button>
        </> : <>
          {o.keys?.length ? <p className="muted scene-empty-line">Moving it here keys frame {frame} by itself.</p> : null}
          <Button keys="I" onClick={onKey}>Key at frame {frame}</Button>
        </>}
      </div>}
      <div className="scene-row">
        <Button kind="quiet" onClick={onDelete}>Delete</Button>
      </div>
    </div>
  );
}

/** The words of a letters object, their font, and how tall, deep and round they are. */
function LettersGroup({ o, letters, editOne }: { o: SceneObject; letters: Letters; editOne: (fn: (o: SceneObject) => void, drag?: string) => void }) {
  const change = (fn: (l: Letters) => void, drag?: string) => editOne((x) => { if (x.letters) fn(x.letters); }, drag);
  const [text, setText] = useState(letters.text);
  const seen = useRef(letters.text);
  // Undo, or Mobius changing the file, shows here too.
  useEffect(() => { if (letters.text !== seen.current) { seen.current = letters.text; setText(letters.text); } }, [letters.text]);
  const problem = letterProblem(letters);
  const cm = (v: number) => (v < 1 ? `${Math.round(v * 1000) / 10} cm` : `${Math.round(v * 100) / 100} m`);
  return (
    <div className="scene-group" role="group" aria-label="Letters">
      <strong>Letters</strong>
      <textarea className="scene-letters" aria-label={`What ${o.name} says`} rows={Math.min(4, text.split('\n').length)} maxLength={MAX_LETTERS} value={text}
        onChange={(e) => { const said = e.target.value; setText(said); if (said.trim()) { seen.current = said; change((l) => { l.text = said; }, 'words'); } }} />
      <Select label="Font" value={letters.style} choices={LETTER_STYLES} onChange={(v) => change((l) => { l.style = v as LetterStyle; })} />
      <Slider label="Height" value={letters.height} min={0.02} max={20} step={0.01} scale="log" reset={1} format={cm} onChange={(v) => change((l) => { l.height = v; }, 'letter height')} />
      <Slider label="Depth" value={letters.depth} min={0.002} max={5} step={0.001} scale="log" reset={0.25} format={cm} onChange={(v) => change((l) => { l.depth = v; }, 'letter depth')} />
      <Slider label="Rounded edges" value={letters.round ?? 0} min={0} max={0.1} step={0.001} reset={0.02} format={(v) => (v ? cm(v) : 'Off')} onChange={(v) => change((l) => { if (v) l.round = v; else delete l.round; }, 'letter edges')} />
      {problem && <p className="scene-problem-line" role="alert">{problem}</p>}
    </div>
  );
}

/** Blender's timeline: play, step and jump between keys, the frame shown, the scene's first and last frames. */
function Timeline({ anim, frame, playing, keys, canKey, clips, onFrame, onPlay, onJump, onAnim, onKey }: {
  anim: Animation; frame: number; playing: boolean; keys: number[]; /** Null where the bar has Key. */ canKey: boolean | null; /** A character's moves, under the frames. */ clips?: ReactNode;
  onFrame: (f: number) => void; onPlay: () => void; onJump: (back: boolean) => void; onAnim: (a: Animation) => void; onKey: () => void;
}) {
  const span = Math.max(1, anim.end - anim.start);
  const where = (f: number) => `${((Math.min(anim.end, Math.max(anim.start, f)) - anim.start) / span) * 100}%`;
  const seconds = Math.max(0, (frame - anim.start) / anim.fps);
  return (
    <div className="scene-timeline" role="group" aria-label="Timeline">
      <div className="scene-tl-buttons">
        <button type="button" className="scene-eye" aria-label="Go to the start" title="Go to the start (Shift+Left)" onClick={() => onFrame(anim.start)}><Icon><path d="M5 5v10M15 5l-7 5 7 5z" /></Icon></button>
        <button type="button" className="scene-eye" aria-label="Previous key" title="Previous key (Down)" onClick={() => onJump(true)}><Icon><path d="M12.5 5l-5 5 5 5" /></Icon></button>
        <button type="button" className="scene-eye scene-play" aria-label={playing ? 'Pause' : 'Play'} aria-pressed={playing} title={`${playing ? 'Pause' : 'Play'} (Space)`} onClick={onPlay}>
          <Icon>{playing ? <path d="M7 5v10M13 5v10" /> : <path d="M7 5l8 5-8 5z" />}</Icon>
        </button>
        <button type="button" className="scene-eye" aria-label="Next key" title="Next key (Up)" onClick={() => onJump(false)}><Icon><path d="M7.5 5l5 5-5 5" /></Icon></button>
        <button type="button" className="scene-eye" aria-label="Go to the end" title="Go to the end (Shift+Right)" onClick={() => onFrame(anim.end)}><Icon><path d="M15 5v10M5 5l7 5-7 5z" /></Icon></button>
      </div>
      <NumberField label="Frame" value={frame} step={1} min={0} max={MAX_FRAME} onChange={(v) => onFrame(v)} />
      <div className="scene-tl-track" data-clips={clips ? true : undefined}>
        <input type="range" aria-label="Scrub through the frames" min={anim.start} max={anim.end} step={1} value={Math.min(anim.end, Math.max(anim.start, frame))} onChange={(e) => onFrame(Number(e.target.value))} />
        {keys.filter((f) => f >= anim.start && f <= anim.end).map((f) => <span key={f} className="scene-tl-key" data-now={f === frame || undefined} style={{ left: where(f) }} title={`Key at frame ${f}`} />)}
        {clips}{clips && <span className="scene-tl-now" aria-hidden="true" style={{ left: where(frame) }} />}
      </div>
      <span className="scene-tl-time muted" aria-label="Time">{seconds.toFixed(1)} s</span>
      <NumberField label="Start" value={anim.start} step={1} min={0} max={anim.end} onChange={(v) => onAnim({ ...anim, start: Math.round(v) })} />
      <NumberField label="End" value={anim.end} step={1} min={anim.start} max={MAX_FRAME} onChange={(v) => onAnim({ ...anim, end: Math.round(v) })} />
      <label className="scene-field"><span>Speed</span>
        <select aria-label="Frames a second" value={anim.fps} onChange={(e) => onAnim({ ...anim, fps: Number(e.target.value) })}>
          {[...new Set([...FPS_CHOICES, anim.fps])].sort((a, b) => a - b).map((f) => <option key={f} value={f}>{f} fps</option>)}
        </select>
      </label>
      {canKey !== null && <Button kind="quiet" keys="I" disabled={!canKey} title="Key the chosen objects at this frame" onClick={onKey}>Key</Button>}
    </div>
  );
}

/** The object's modifiers, top first, as Blender's modifier tab: each can be switched off, moved up, applied or taken away. */
/** How long a shape is, its modifiers left out, in metres. */
const sidesOf = (o: SceneObject): Vec3 => { const g = shapeOf({ ...o, modifiers: undefined }), s: Vec3 = [0, 0, 0]; if (g) for (let k = 0; k < 3; k++) { let lo = Infinity, hi = -Infinity; for (let i = k; i < g.positions.length; i += 3) { lo = Math.min(lo, g.positions[i]!); hi = Math.max(hi, g.positions[i]!); } s[k] = hi > lo ? (hi - lo) * Math.abs(o.scale[k]!) : 0; } return s; };
const reachOf = (o: SceneObject) => Math.max(...sidesOf(o)) || 1;
/** One more modifier on it. What is bent is shaded smooth, but for its sharp edges. */
function withModifier(o: SceneObject, type: Exclude<ModifierType, 'combine'>) {
  o.modifiers = [...(o.modifiers ?? []), newModifier(type, sidesOf(o))];
  if (IN_METRES.has(type)) o.smooth = true;
}
function Modifiers({ o, editOne, onApply, onTakeOut, problem }: { onTakeOut: (mod: number, part: number) => void; problem: string | null; o: SceneObject; editOne: (fn: (o: SceneObject) => void, drag?: string) => void; onApply: (i: number) => void }) {
  const mods = o.modifiers ?? [];
  const change = (i: number, fn: (m: Modifier) => void, drag?: string) => editOne((x) => { const m = x.modifiers?.[i]; if (m) fn(m); }, drag && `${drag} ${i}`);
  const reach = reachOf(o);
  const drop = (i: number) => editOne((x) => { x.modifiers = (x.modifiers ?? []).filter((_, k) => k !== i); if (!x.modifiers.length) delete x.modifiers; });
  const up = (i: number) => editOne((x) => { const l = x.modifiers ?? []; if (i > 0) [l[i - 1], l[i]] = [l[i]!, l[i - 1]!]; });
  const add = (type: Exclude<ModifierType, 'combine'>) => editOne((x) => withModifier(x, type));
  return (
    <div className="scene-group" role="group" aria-label="Modifiers">
      <div className="scene-group-head">
        <strong>Modifiers</strong>
        {mods.length < MAX_MODIFIERS && <Menu label="Add modifier" entries={modifierEntries(MODIFIER_NAMES, false, add)}
          trigger={<Button kind="quiet" title="Add a modifier">Add ▾</Button>} />}
      </div>
      {mods.map((m, i) => (
        <div key={i} className="scene-mod" role="group" aria-label={`${MODIFIER_NAMES[m.type]} modifier`} data-off={m.on === false || undefined}>
          <div className="scene-mod-head">
            <strong>{MODIFIER_NAMES[m.type]}</strong>
            <span className="scene-mod-actions">
              <button type="button" className="scene-eye" aria-label={`${m.on === false ? 'Use' : 'Stop using'} ${MODIFIER_NAMES[m.type]}`} aria-pressed={m.on === false} title={m.on === false ? 'Use it' : 'Leave it out for now'}
                onClick={() => change(i, (x) => { if (x.on === false) delete x.on; else x.on = false; })}>
                <Icon>{m.on === false ? <path d="M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5zM4 4l12 12" /> : <><path d="M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" /><circle cx="10" cy="10" r="2" /></>}</Icon>
              </button>
              {i > 0 && <button type="button" className="scene-eye" aria-label={`Move ${MODIFIER_NAMES[m.type]} up`} title="Move up: modifiers work top first" onClick={() => up(i)}><Icon><path d="M10 15V5M5 10l5-5 5 5" /></Icon></button>}
              <button type="button" className="scene-eye" aria-label={`Remove ${MODIFIER_NAMES[m.type]}`} title="Take it away" onClick={() => drop(i)}><Icon><path d="M5 5l10 10M15 5L5 15" /></Icon></button>
            </span>
          </div>
          {m.type === 'mirror' && <>
            <div className="scene-axes" role="group" aria-label="Mirror across">
              {AXES.map((a, k) => <button key={a} type="button" className="scene-axis" aria-pressed={m.axes[k]} aria-label={`Mirror across ${a}`} onClick={() => change(i, (x) => { if (x.type === 'mirror') x.axes[k] = !x.axes[k]; })}>{a}</button>)}
            </div>
            <Switch label="Join at the middle" checked={m.merge} onChange={(on) => change(i, (x) => { if (x.type === 'mirror') x.merge = on; })} />
          </>}
          {m.type === 'array' && <>
            <NumberField label="Count" value={m.count} min={1} max={100} step={1} onChange={(v) => change(i, (x) => { if (x.type === 'array') x.count = Math.round(v); })} />
            <Segmented<'row' | 'ring'> label="How they stand" wide value={m.ring ? 'ring' : 'row'} choices={[{ value: 'row', label: 'In a row' }, { value: 'ring', label: 'In a ring' }]}
              onChange={(v) => change(i, (x) => { if (x.type === 'array') { if (v === 'row') delete x.ring; else { x.ring = 3; if (x.count < 3) x.count = 6; } } })} />
            {m.ring ? <NumberField label="Radius (m)" value={m.ring} min={0.01} max={1000} step={0.1} onChange={(v) => change(i, (x) => { if (x.type === 'array') x.ring = v; })} />
              : <Triple legend="Offset" unit="× its size" value={m.offset} onChange={(v) => change(i, (x) => { if (x.type === 'array') x.offset = v; })} />}
          </>}
          {m.type === 'subdivide' && <NumberField label="Levels" value={m.levels} min={0} max={MAX_SUBDIVIDE} step={1} onChange={(v) => change(i, (x) => { if (x.type === 'subdivide') x.levels = Math.round(v); })} />}
          {m.type === 'solidify' && <NumberField label="Thickness (m)" value={m.thickness} min={-10} max={10} step={0.01} onChange={(v) => change(i, (x) => { if (x.type === 'solidify') x.thickness = v; })} />}
          {m.type === 'bevel' && <>
            <NumberField label="Width (m)" value={m.width} min={0} max={10} step={0.01} onChange={(v) => change(i, (x) => { if (x.type === 'bevel') x.width = v; })} />
            <NumberField label="Segments" value={m.segments} min={1} max={MAX_SEGMENTS} step={1} onChange={(v) => change(i, (x) => { if (x.type === 'bevel') x.segments = Math.round(v); })} />
            <NumberField label="Edges sharper than (°)" value={m.angle} min={0} max={180} step={5} onChange={(v) => change(i, (x) => { if (x.type === 'bevel') x.angle = v; })} />
          </>}
          <ReshapeLines m={m} reach={reach} set={(fn, drag) => change(i, fn, drag)} />
          {m.type === 'combine' && <>
            <Segmented<SolidOp> label="What it does" wide value={m.op} onChange={(op) => change(i, (x) => { if (x.type === 'combine') x.op = op; })}
              choices={[{ value: 'join', label: 'Join' }, { value: 'cut', label: 'Cut out' }, { value: 'overlap', label: 'Overlap' }]} />
            <ul className="scene-parts" aria-label={SOLID_NAMES[m.op]}>{m.with.map((p, k) => (
              <li key={k}><span>{p.name}</span><Button kind="quiet" title="Back in the scene as a shape of its own, to move or change it" onClick={() => onTakeOut(i, k)}>Take out</Button></li>
            ))}</ul>
            {problem && <p className="scene-problem-line" role="alert">{problem}</p>}
          </>}
          <Button kind="quiet" title={i === 0 ? 'Make it part of the mesh' : 'Make this and the ones above it part of the mesh'} onClick={() => onApply(i)}>Apply</Button>
        </div>
      ))}
    </div>
  );
}

/** 3D's tabs: Home (add, edit, modify), Look (shading and views), Render (pictures, films, glTF); Mesh while editing, Sculpt while sculpting. */
const SCENE_TABS = [{ id: 'home', label: 'Home', key: 'H' }, { id: 'look', label: 'Look', key: 'L' }, { id: 'render', label: 'Render', key: 'R' }] as const;
const meshIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6l7-3 7 3v8l-7 3-7-3zM3 6l7 3 7-3M10 9v8" /></svg>;
const sculptIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16c2-6 6-10 10-11M13 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0" /></svg>;
function SceneTabs({ editing, sculpting }: { editing: boolean; sculpting: boolean }) {
  useToolbarTabs(SCENE_TABS);
  useContextualTab({ id: 'mesh', label: 'Mesh', icon: meshIcon, key: 'M', when: editing });
  useContextualTab({ id: 'sculpt', label: 'Sculpt', icon: sculptIcon, key: 'S', when: sculpting });
  return null;
}

function EditInspector({ o, topo, world, picked, mode, onMiddle, onExtrude, onInset, onLoopCut, onBevel, onMerge, onDelete, onLeave, bare }: {
  o: SceneObject; topo: Topology; world: Vec3[]; picked: number[]; mode: EditMode; onMiddle: (to: Vec3) => void; onExtrude: () => void; onInset: () => void; onLoopCut: () => void; onBevel: () => void; onMerge: () => void; onDelete: () => void; onLeave: () => void; /** The bar has the tools. */ bare: boolean;
}) {
  const set = new Set(picked);
  const faces = chosenFaces(topo, set).length, edges = chosenEdges(topo, set).length;
  const mid = picked.length ? middleOf(picked.map((i) => world[i]).filter((p): p is Vec3 => !!p)) : null;
  return (
    <div className="scene-inspector" aria-label={`Editing ${o.name}`}>
      <strong>Editing {o.name}</strong>
      <dl className="scene-facts">
        <div><dt>Corners</dt><dd>{world.length}</dd></div>
        <div><dt>Edges</dt><dd>{topo.edges.length}</dd></div>
        <div><dt>Faces</dt><dd>{topo.faceCorners.length}</dd></div>
      </dl>
      <p className="muted">{picked.length ? `Chosen: ${picked.length} corner${picked.length === 1 ? '' : 's'}, ${edges} edge${edges === 1 ? '' : 's'}, ${faces} face${faces === 1 ? '' : 's'}.` : `Click a ${mode === 'corner' ? 'corner' : mode === 'edge' ? 'edge' : 'face'} to choose it; Shift+click for more; A for all.`}</p>
      {mid && <Triple legend="Middle of chosen" unit="m" value={mid.map((v) => Math.round(v * 1e4) / 1e4) as Vec3} onChange={onMiddle} />}
      <div className="scene-row">
        {!bare && <><Button disabled={!faces} onClick={onExtrude}>Extrude</Button>
        <Button disabled={!faces} onClick={onInset}>Inset</Button>
        <Button disabled={edges !== 1} onClick={onLoopCut}>Loop cut</Button>
        <Button disabled={!edges} onClick={onBevel}>Bevel</Button>
        <Button disabled={picked.length < 2} onClick={onMerge}>Merge</Button></>}
        <Button kind="quiet" disabled={!picked.length} onClick={onDelete}>Delete</Button>
      </div>
      <Button kind="quiet" onClick={onLeave}>Back to objects (Tab)</Button>
    </div>
  );
}

function SculptInspector({ o, brush, size, strength, both, onBoth, adding, onAdding, onMask, onBrush, onSize, onStrength, onSmooth, onFiner, onLeave }: {
  o: SceneObject; brush: Brush; size: number; strength: number; onBrush: (b: Brush) => void; onSize: (px: number) => void; onStrength: (s: number) => void; onSmooth: (on: boolean) => void; onFiner: () => void; onLeave: () => void;
  both: boolean; onBoth: (on: boolean) => void; adding: boolean; onAdding: (on: boolean) => void; onMask: (way: 'other' | 'none') => void;
}) {
  const corners = (o.mesh?.positions.length ?? 0) / 3;
  const about = BRUSHES.find((b) => b.id === brush)!;
  return (
    <div className="scene-inspector" aria-label={`Sculpting ${o.name}`}>
      <strong>Sculpting {o.name}</strong>
      <div className="scene-brushes" role="group" aria-label="Brushes">
        {BRUSHES.map((b) => <Button key={b.id} kind="secondary" aria-pressed={b.id === brush} title={`${b.about} (${b.key})`} onClick={() => onBrush(b.id)}>{b.label}</Button>)}
      </div>
      <p className="muted">{about.about}. Shift smooths with any brush.</p>
      <div className="scene-row">
        <NumberField label="Brush radius in pixels" short="Radius px" value={size} min={5} max={400} step={5} onChange={(v) => onSize(Math.round(v))} />
        <NumberField label="Brush strength" short="Strength" value={strength} min={0.05} max={1} step={0.05} onChange={onStrength} />
      </div>
      <Switch label="Both sides at once" checked={both} onChange={onBoth} />
      <Switch label="Add detail where you work" checked={adding} onChange={onAdding} />
      <Switch label="Shade smooth" checked={!!o.smooth} onChange={onSmooth} />
      {(brush === 'mask' || o.mesh?.masked) && <div className="scene-row">
        <Button title="What is masked may move, and the rest may not" onClick={() => onMask('other')}>Swap mask</Button>
        <Button disabled={!o.mesh?.masked} onClick={() => onMask('none')}>Clear mask</Button>
      </div>}
      <dl className="scene-facts">
        <div><dt>Corners</dt><dd>{corners.toLocaleString('en')}</dd></div>
        <div><dt>Triangles</dt><dd>{((o.mesh?.indices.length ?? 0) / 3).toLocaleString('en')}</dd></div>
      </dl>
      <Button disabled={corners * 4 > MAX_SCULPT_CORNERS} onClick={onFiner}>More detail</Button>
      <Button kind="quiet" onClick={onLeave}>Back to objects (Tab)</Button>
    </div>
  );
}

function WorldInspector({ doc, light, onWorld }: { doc: SceneDoc; light: Light; onWorld: (w: SceneDoc['world']) => void }) {
  return (
    <div className="scene-inspector" aria-label="This scene">
      <strong className="scene-name">This scene</strong>
      <div className="scene-group" role="group" aria-label="World">
        <strong>Light all round</strong>
        <div className="scene-row">
          <label className="scene-field scene-colour"><span>Color</span><input type="color" aria-label="World color" value={doc.world.colour} onChange={(e) => onWorld({ ...doc.world, colour: e.target.value })} /></label>
          <NumberField label="Strength" value={doc.world.strength} min={0} max={2} step={0.1} onChange={(v) => onWorld({ ...doc.world, strength: v })} />
        </div>
        <Segmented<SkyKind> label="What is all round" wide value={doc.world.sky ?? 'plain'} onChange={(sky) => { const { sky: _, ...w } = doc.world; onWorld(sky === 'plain' ? w : { ...w, sky }); }}
          choices={[{ value: 'plain', label: 'Plain' }, { value: 'studio', label: 'Studio' }, { value: 'day', label: 'Sky' }]} />
        <p className="muted scene-empty-line">{{ plain: 'The same color from every side.', studio: 'Soft boxes all round, shown in what shines, before the color. In the Rendered look.', day: 'A blue day, or a red evening when the scene’s sun is low. In the Rendered look.' }[doc.world.sky ?? 'plain']}</p>
      </div>
      <LightAndWeather {...light} />
    </div>
  );
}

/** Scene with Mobius: say what to make or change, and the scene comes back to keep or discard. */
function AskDialog({ open, onOpenChange, chosen, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; chosen: string | null; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Scene with Mobius" description={chosen ? `Say what to make or change. Mobius starts from ${chosen}.` : 'Say what to make or change. Mobius changes the scene, and you keep or discard it.'}
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="scene-words">
        <span>What should it be?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="A desk lamp over a stack of books, warm light" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="scene-ideas" role="group" aria-label="Ideas">
        {SCENE_IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}
      </div>
    </Dialog>
  );
}
