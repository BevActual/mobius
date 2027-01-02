/** What the bar and the panels say. */
import { useInEntry } from '../../../common/between/handing';
import { sceneFilm, scenePicture, sceneShape } from '../scene-give';
import type { PanelSpec, MenuEntry } from '../../../ui';
import type { ScenePart } from '../ThreeDBar';
import { SceneObjects } from '../SceneObjects';
import { ballOf, startOf } from '../MaterialMaker';
import { stageOf } from '../scene-materials';
import type { Vec3 } from '../scene-format';
import { eyeOf } from '../../cad/cad-view';
import { chosenEdges, chosenFaces, EDIT_MODES } from '../scene-edit';
import { BRUSHES } from '../scene-sculpt';
import { sub3, add3, scale3, modalChange, modalWords } from './modal';
import { Icon, KIND_ICON } from './parts';
import type { WithWhatIsChosen } from './whatIsChosen';

export function scenePanels(had: WithWhatIsChosen) {
  const {
    size, rayFor, viewCam, modal, viewFov, sculpting, sculptObj, brush, brushSize, strength, editing, topo, editMode,
    picked, pickedSet, world, look, person, place, ruled, group, addEntries, doc, setEditing, setPicked, setChosen, edit, chosen, active, frame, sel,
    savePicture, taking, saveRendered, filming, makeFilm, setToVideo, openFinish, exportGlb, editMore, setPart,
    toggleEdit, toggleSculpt, path, scene, saved, frameNo, setObjectsAt,
  } = had;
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

  const stage = stageOf(look === 'solid' ? null : { colour: doc.world.colour, strength: doc.world.strength });
  const choose = (id: string, more: boolean) => { if (editing && editing !== id) { setEditing(null); setPicked([]); } setChosen((c) => (more ? (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]) : [id])); };
  const hide = (id: string) => edit([id], (x) => { if (x.hidden) delete x.hidden; else x.hidden = true; });
  const objectsIn = (card: boolean) => <SceneObjects card={card} doc={doc} chosen={chosen} active={active?.id ?? null} search icon={(o) => (o.material?.made ? <i className="scene-dot" data-ball aria-hidden="true" style={ballOf(startOf(o.material.made))} /> : o.material ?? (!card && o.light) ? <i className="scene-dot" aria-hidden="true" style={{ background: (o.material ?? o.light)!.colour }} /> : <Icon>{KIND_ICON[o.kind]}</Icon>)} add={addEntries} onChoose={choose} onHide={hide}
    onGroup={(name, more) => { if (editing) { setEditing(null); setPicked([]); } const all = doc.objects.filter((o) => o.group === name).map((o) => o.id); setChosen((c) => (more ? [...c.filter((x) => !all.includes(x)), ...all] : all)); }}
    onFrame={(id) => { setChosen([id]); window.setTimeout(() => frame(), 0); }} />;
  const objectsPanel: PanelSpec = { id: 'objects', name: 'Objects', dock: 'left', group: 'side', shown: true, onHide: () => setObjectsAt('card'), hideLabel: 'Back to a small card', render: () => objectsIn(false) };
  /** Whose settings stand beside the view. */
  const beside = person?.name ?? ruled?.name ?? place?.name ?? group ?? (sel.length > 1 ? `${sel.length} chosen` : active?.name ?? null);
  const material = sel.some((o) => o.material);
  const allSmooth = material && sel.every((o) => !o.material || o.smooth);
  const exports: MenuEntry[] = [
    useInEntry(() => {
      if (!doc || !saved || !path) return null;
      const title = scene.page?.title ?? 'Scene';
      return { from: { title, path: `scene/${path}` }, picture: () => scenePicture(path, doc, title), film: (how) => sceneFilm(path, saved, title, how), shape: () => sceneShape(path, saved, title, frameNo) };
    }, { detail: 'A picture on a page, a film in Video, or its shapes in another scene' }),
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
  return {
    w, h, onFacing, status, lines, sculptWords, editWords, stage, objectsIn, objectsPanel, beside, material, allSmooth, exports,
    own, toPart,
  };
}

export type WithScenePanels = WithWhatIsChosen & ReturnType<typeof scenePanels>;
