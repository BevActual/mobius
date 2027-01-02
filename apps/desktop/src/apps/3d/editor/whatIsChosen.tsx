/** What is chosen, and the menus for it. */
import type { MenuEntry } from '../../../ui';
import { SCENE_ICONS } from '../ThreeDBar';
import { groupChosen, type Vec3, hitObject, lookOf, MAX_MODIFIERS, KIND_NAMES, MODIFIER_NAMES, type SceneDoc } from '../scene-format';
import { poseOf, wayIn, characterAt, type Pose as BodyPose, withPose } from '../scene-character';
import { MODIFIER_TYPES } from '../SceneReshape';
import { hourOf, setHour, setWeather } from '../scene-weather';
import type { Light } from '../ScenePlaces';
import { madeWorld, standsAt } from '../scene-worlds';
import { add3, scale3 } from './modal';
import { round, ADD_SOLIDS, Icon, KIND_ICON, ADD_LIGHTS, PERSON_ICON } from './parts';
import { lookOf as lookOn } from '../scene-people';
import type { Talk } from '../scene-speech';
import type { WithSavingScene } from './savingScene';

type Before = Omit<WithSavingScene, 'doc' | 'shown'> & { doc: SceneDoc; shown: SceneDoc };

export function whatIsChosen(had: Before) {
  const {
    doc, chosen, shaped, part, built, personNamed, trying, frameNo, anim, setPlaying, changePerson, saved, worldNow,
    thing, rayFor, geometry, change, showLight, editing, sculpting, combineNow, addObject, toggleEdit, toggleSculpt,
    setHand, setDrawing, keysToView, addPerson, addFigure, addWorld, openModel, setCutting, quarterNow, fillNow,
    dissolveNow, partNow, onAsk, setAsking, savePicture, filming, makeFilm, setToVideo, picker, exportGlb, sculptObj,
    finerNow, extrudeNow, insetNow, loopCutNow, bevelNow, mergeNow, deleteNow, setSubdivide, addModifier, groupNow,
    ungroupNow, duplicate, edit, setChosen, remove,
  } = had;
  const sel = doc.objects.filter((o) => chosen.includes(o.id));
  const active = doc.objects.find((o) => o.id === chosen.at(-1)) ?? null;
  // A camera chosen last, with something else: it can be focused on that.
  const aim = active?.kind === 'camera' ? sel.find((o) => shaped(o)) : undefined;
  const group = groupChosen(doc.objects, chosen), grouped = sel.some((o) => o.group) && sel.every((o) => o.group);
  const person = part === 'animate' && !built ? personNamed(active?.group) : null;
  const personNow = person && doc ? { pose: trying?.name === person.name && trying.pose ? trying.pose : poseOf(person, frameNo, anim.fps), way: wayIn(doc, person, frameNo, anim), joints: characterAt(doc, person, frameNo, anim, trying?.name === person.name ? trying.pose : undefined).joints } : null;
  /** The lifelike person whose face can talk, and its talk changed: the scene is made long enough for it. */
  const faceOwner = person ? doc.objects.find((o) => o.group === person.name && o.person?.who.real)?.person!.who ?? null : null, faceStill = (faceOwner && lookOn(faceOwner)) ?? {};
  const changeTalk = (fn: (c: Talk) => void, drag?: string) => { if (!person) return; setPlaying(false); change((d) => { const c = d.characters?.find((x) => x.name === person.name); if (!c) return; fn(c); const end = Math.max(0, ...(c.says ?? []).map((s) => s.end), ...(c.looks ?? []).map((k) => k.frame)); if (end > anim.end) d.animation = { ...anim, end }; }, drag && `${drag} ${person.name}`); };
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
  return {
    sel, active, group, grouped, person, personNow, faceOwner, faceStill, changeTalk, keepPose, place, ruled, worldMade, spotNow, onLand, light,
    fallingNow, focusTarget, canEdit, canModify, solidEntries, addEntries, editMore, menu,
  };
}

export type WithWhatIsChosen = Before & ReturnType<typeof whatIsChosen>;
