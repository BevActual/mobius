/** What the editor keeps while a scene is open: what is chosen, the view, the frame, and the tool in hand. */
import { useState, useSyncExternalStore, useMemo, useRef, useEffect, useCallback } from 'react';
import { useListAside, useShowPanelTab, useInspector } from '../../../ui';
import type { ScenePart, SceneHand } from '../ThreeDBar';
import { parseScene, type Vec3, type SceneObject } from '../scene-format';
import { shapeOf } from '../scene-modifiers';
import { onSolids, solidsVersion } from '../scene-solids';
import { DEFAULT_ANIMATION, posedScene } from '../scene-anim';
import { type Camera, framing, VIEWS } from '../../cad/cad-view';
import { type Look, SceneRenderer, geometryCache } from '../scene-view';
import type { EditMode } from '../scene-edit';
import type { Brush, Clay } from '../scene-sculpt';
import { useModels } from '../scene-model';
import type { Pose as BodyPose, Character } from '../scene-character';
import type { CharacterTab } from '../SceneCharacter';
import type { PersonTab } from '../ScenePerson';
import { useObjectsAt } from '../SceneCard';
import { peopleVersion } from '../scene-people';
import type { Brushing } from '../SceneWorld';
import type { World } from '../scene-worlds';
import { onFalls, fallsVersion, withFalls } from '../scene-falls';
import { useFinish } from '../scene-finish';
import type { Gesture } from './parts';
import type { Modal } from './modal';
import type { OpenSceneGiven } from './later';

export function useSceneState(had: OpenSceneGiven) {
  const {
    listPanels, scene,
  } = had;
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
  const showPanel = useShowPanelTab(), inspector = useInspector();
  /** Make a model and Finish are beside the settings at the side; over the view each comes when it is asked for, and goes when it is put away. */
  const [also, setAlso] = useState<'model' | 'finish' | null>(null);
  const showTab = useCallback((id: 'model' | 'finish' | 'inspector') => { setAlso(id === 'inspector' ? null : id); showPanel(id); }, [showPanel]);
  const alsoOpen = also !== null && inspector.open && inspector.active === also, wasOpen = useRef(false);
  useEffect(() => { if (wasOpen.current && !inspector.open) setAlso(null); wasOpen.current = alsoOpen; }, [alsoOpen, inspector.open]);
  /** Chosen objects, the active one last (as Blender's). */
  const [chosen, setChosen] = useState<string[]>([]);
  const [cam, setCam] = useState<Camera>(() => framing([-3, -3, 0], [3, 3, 2], VIEWS['3d'], 1.5, 1));
  const [look, setLook] = useState<Look>('lit');
  /** Someone's face is being made: it is seen in a light of its own, without the line round it, whatever the scene's lights are. */
  const [facing, setFacing] = useState(false);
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
  /** Which side of a character the Inspector is open at. */
  const [side, setSide] = useState<CharacterTab>('moves');
  /** Which part of a whole person its card shows, and where the list of objects is. */
  const [personTab, setPersonTab] = useState<PersonTab>('body'), [objectsAt, setObjectsAt] = useObjectsAt();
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
  return {
    also, aside, part, setPart, hand, setHand, path, saved, falling, pushing, setPushing, playFall, anim, frameNo,
    setFrameNo, playing, setPlaying, filming, setFilming, toVideo, setToVideo, finish, models, trial, trialAt,
    setTrialAt, showTab, chosen, setChosen, cam, setCam, look, setLook, rendered, setRendered, taking, setTaking,
    through, setThrough, gesture, setGesture, modal, setModal, adding, setAdding, asking, setAsking, note, setNote,
    glFailed, setGlFailed, editing, setEditing, editMode, setEditMode, soft, setSoft, softReach, cutting, setCutting,
    facing, setFacing, linePoint, setLinePoint, drawing, setDrawing, picked, setPicked, sculpting, setSculpting, brush, setBrush,
    brushSize, setBrushSize, strength, setStrength, bothSides, setBothSides, addsDetail, setAddsDetail, stroke,
    setStroke, trying, setTrying, bones, setBones, clip, setClip, side, setSide, personTab, setPersonTab, objectsAt, setObjectsAt, planting, setPlanting, rule, setRule, brushing,
    setBrushing, thing, setThing, pathing, setPathing, worldNow, plantSize, setPlantSize, worldBrush, setWorldBrush,
    built, live, solids, drawn, doc, asBuilt, ring, canvas, picker, wrap, view, pointer, geometry,
  };
}

export type WithSceneState = OpenSceneGiven & ReturnType<typeof useSceneState>;
