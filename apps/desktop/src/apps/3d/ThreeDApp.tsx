import { withSteps } from '@mobius/shared';
import { useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { type SidebarWords, NotesSidebar, newItemIn } from '../../common/library/NotesSidebar';
import { EmptyState } from '../../common/basics/EmptyState';
import { exampleStart, EXAMPLE_LABEL } from '../../common/library/examples';
import { RowCover, useWall, hasWork, WorkWall } from '../../common/library/WorkWall';
import type { NotesState } from '../../common/library/useNotes';
import { PanelLayout, ToolbarUndoFrom, ToolbarControls, Menu, Segmented, AppMenu, PointMenu, PanelTab, type MenuEntry, type PanelSpec } from '../../ui';
import { MoveArrows, SceneCapsule, SceneFoot, toolsPanel } from './SceneTools';
import { type SceneBar, ThreeDBar } from './ThreeDBar';
import { SceneRendered } from './SceneRendered';
import { sizeWords } from './scene-materials';
import { MODIFIER_NAMES, hitObject, type SceneObject, type Line, groupsOf, type Vec3, scenePrompt } from './scene-format';
import { solidProblem } from './scene-solids';
import { filmSeconds } from './scene-film';
import { VideoDialog } from '../../common/media/VideoDialog';
import { keyFrames } from './scene-anim';
import { eyeOf, type ViewName } from '../cad/cad-view';
import type { Look } from './scene-view';
import { EDIT_MODES, type EditMode, middleOf, moveCorners } from './scene-edit';
import { BRUSHES } from './scene-sculpt';
import { ModelTrial, MakeModel } from './SceneModel';
import { BonesLayer, MoveClips, CharacterInspector, movePrompt } from './SceneCharacter';
import { partId } from './scene-people';
import { PersonInspector } from './ScenePerson';
import { KnifeLayer } from './SceneKnife';
import { LineDraw, LineLayer } from './SceneLine';
import { modifierEntries } from './SceneReshape';
import { FallPaths, FallInspector } from './SceneFalls';
import { GROWN, type Grown, type Dab, placePrompt, type GroundLook, GROUNDS } from './scene-places';
import { PlantBrush, PlaceInspector } from './ScenePlaces';
import { brushWords, ThingLayer, PlaceRules } from './SceneWorld';
import { worldProblem } from './scene-worlds';
import { FinishCompare, FinishShot } from './SceneFinish';
import { ADD_LIGHTS, Icon, KIND_ICON, VIEW_BUTTONS, round } from './editor/parts';
import { SceneTabs, Timeline, AskDialog } from './editor/pieces';
import { toScreen, add3, scale3, sub3 } from './editor/modal';
import { EditInspector, SculptInspector, GroupName, ObjectInspector, WorldInspector } from './editor/inspector';
import './three-d-app.css';
import { useSceneState } from './editor/useSceneState';
import { useSceneFile } from './editor/useSceneFile';
import { useShownScene } from './editor/useShownScene';
import { useSceneView } from './editor/useSceneView';
import { startingMoves } from './editor/startingMoves';
import { sculpting3d } from './editor/sculpting3d';
import { meshCommands } from './editor/meshCommands';
import { usePresses } from './editor/usePresses';
import { useAddingAndTime } from './editor/useAddingAndTime';
import { fallsAndModifiers } from './editor/fallsAndModifiers';
import { usePeopleAndModels } from './editor/usePeopleAndModels';
import { useWorlds } from './editor/useWorlds';
import { useGroupsAndCopies } from './editor/useGroupsAndCopies';
import { useSceneKeys } from './editor/useSceneKeys';
import { savingScene } from './editor/savingScene';
import { whatIsChosen } from './editor/whatIsChosen';
import { scenePanels } from './editor/scenePanels';
import type { Later } from './editor/later';

export const SCENE_WORDS: SidebarWords = {
  app: '3D', group: 'folder', groups: 'Folders', item: 'scene', items: 'scenes', defaultGroup: 'Scenes',
  about: 'Scenes are kept as JSON files in your workspace: the objects, their materials, lights and cameras, in meters, so Mobius can read and change them too.',
};

export function ThreeDSidebar(props: { scene: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { scene, ...rest } = props;
  return <NotesSidebar notes={scene} words={SCENE_WORDS} picture={(p) => <RowCover kind="scene" app="scene" path={p.path} modified={p.modified} />} {...rest} />;
}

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

export { modalChange, applyModal } from './editor/modal';

function OpenScene({ scene, listPanels = NO_LISTS, onAsk, onAll, onServices }: SceneProps & { /** Every scene there is, on the wall. */ onAll: () => void }) {
  const [, sizedAgain] = useState(0);
  const later = {} as Later;
  const before1 = { scene, listPanels, onAsk, onAll, onServices };
  const w1 = { ...before1, ...useSceneState(before1) };
  const w2 = { ...w1, ...useSceneFile(w1) };
  const w3 = { ...w2, ...useShownScene(w2, later) };
  const w4 = { ...w3, ...useSceneView(w3, later) };
  const w5 = { ...w4, ...startingMoves(w4) };
  const w6 = { ...w5, ...sculpting3d(w5) };
  const w7 = { ...w6, ...meshCommands(w6, later) };
  const w8 = { ...w7, ...usePresses(w7, later) };
  const w9 = { ...w8, ...useAddingAndTime(w8) };
  const w10 = { ...w9, ...fallsAndModifiers(w9, later) };
  const w11 = { ...w10, ...usePeopleAndModels(w10, later) };
  const w12 = { ...w11, ...useWorlds(w11) };
  const w13 = { ...w12, ...useGroupsAndCopies(w12) };
  const w14 = { ...w13, ...useSceneKeys(w13, later) };
  const w15 = { ...w14, ...savingScene(w14) };
  const {
    doc, shown,
  } = w15;
  if (!scene.page) return null;
  if (!doc || !shown) return null;
  const before16 = { ...w15, doc, shown };
  const w16 = { ...before16, ...whatIsChosen(before16) };
  const had = { ...w16, ...scenePanels(w16) };
  Object.assign(later, had);
  const {
    one, desk, also, showTab, beside, pointer, local, startModal, setModal, letGoKeeps, aside, objectsPanel, stage, history, part, toPart, sculpting, hand, setHand, editing, toggleEdit, canEdit,
    toggleSculpt, finerNow, sculptObj, extrudeNow, insetNow, loopCutNow, bevelNow, mergeNow, softNow, soft, setLook,
    look, texPicker, material, edit, chosen, allSmooth, grouped, ungroupNow, groupNow, sel, person, setBones, bones,
    makePerson, setFalls, fallingNow, shaped, keyHere, unkey, frameNo, lookThrough, through, savePicture, makeFilm,
    filming, setToVideo, openFinish, canModify, addModifier, solidEntries, built, grow, place, growChosen, addWorld,
    editMode, setEditMode, wholeLoop, moreOrLess, linkedNow, allCorners, editMore, brush, setBrush, addObject,
    addEntries, picker, exports, setAsking, menu, own, turnTo, frame, exportGlb, objects, wrap, rendered, modal,
    gesture, path, viewCam, viewFov, camObject, pictureOf, picturesIn, solids, stroke, playing, taking, setRendered,
    setNote, canvas, press, hover, pressTwice, personNow, w, h, onFacing, rayFor, setPlaying, setTrying, keepPose,
    changePerson, pushing, saved, setPushing, playFall, planting, plantSize, setPlantSize, geometry, changePlace,
    setPlanting, keysToView, ruled, brushing, worldBrush, setWorldBrush, onLand, changeWorld, setBrushing, pathing,
    setPathing, thing, spotNow, takeThing, setThing, lines, active, drawing, linePoint, setLinePoint, lineOn, addLine,
    setDrawing, cutting, knifeSnap, knifeNow, setCutting, glFailed, camFrame, trying3d, boxOf, models, finish, camera,
    anim, status, editWords, sculptWords, ring, brushSize, note, keyed, asBuilt, clip, setClip, change, goTo, jumpKey,
    setAnim, putPicture, bringIn, toVideo, sendTake, adding, setAdding, editObj, topo, world, picked, baseEditable,
    commitMesh, pickedSet, deleteNow, strength, setBrushSize, setStrength, bothSides, setBothSides, addsDetail,
    setAddsDetail, giveMove, setChosen, rule, setRule, light, standOn, worldMade, remakePerson, remove, applyModifier,
    takeOut, group, setHangs, keepHanging, setFrameNo, playAgain, keepFalls, focusTarget, keepModel, makeReal, asking,
  } = had;
  const bar: SceneBar = {
    part,
    onPart: toPart,
    hand: sculpting ? null : hand,
    onHand: setHand,
    mode: editing ? 'edit' : sculpting ? 'sculpt' : null,
    act: {
        edit: { run: toggleEdit, off: !editing && !canEdit, on: !!editing }, sculpt: { run: toggleSculpt, off: !sculpting && !canEdit, on: !!sculpting }, finer: { run: finerNow, off: !sculptObj },
        extrude: { run: extrudeNow }, inset: { run: insetNow }, loop: { run: () => loopCutNow() }, bevel: { run: bevelNow }, merge: { run: mergeNow }, soft: { run: softNow, on: soft },
        lit: { run: () => setLook(look === 'lit' ? 'solid' : 'lit'), on: look === 'lit' }, rendered: { run: () => setLook(look === 'rendered' ? 'solid' : 'rendered'), on: look === 'rendered' }, picture: { run: () => texPicker.current?.click(), off: !material },
        smooth: { run: () => edit(chosen, (x) => { if (allSmooth) delete x.smooth; else if (x.material) x.smooth = true; }), off: !material, on: allSmooth },
        group: { run: grouped ? ungroupNow : groupNow, off: !grouped && sel.length < 2, on: grouped },
        bones: person ? { run: () => setBones((b) => !b), on: bones } : { run: makePerson },
        fall: { run: () => setFalls(chosen, !fallingNow), off: !sel.some(shaped) || !!person, on: fallingNow },
        key: { run: () => keyHere(chosen), off: !sel.length }, unkey: { run: () => unkey(chosen), off: !sel.some((o) => o.keys?.some((k) => k.frame === frameNo)) },
        through: { run: lookThrough, on: !!through }, photo: { run: () => void savePicture() }, film: { run: () => void makeFilm(), off: !!filming }, video: { run: () => setToVideo('film'), off: !!filming || !window.mobius.video }, finish: { run: openFinish },
      },
    modifiers: modifierEntries(MODIFIER_NAMES, !canModify, addModifier),
    solids: solidEntries,
    grow: [...(Object.keys(GROWN) as Grown[]).map((k) => ({ label: GROWN[k].label, detail: GROWN[k].about, disabled: built, run: () => grow(k) })),
        { label: 'What is chosen', detail: 'Many copies of it over the ground', separated: true, disabled: built || !sel.some(shaped) || !!place, run: growChosen }, { label: 'Place', detail: 'A whole one to start from: hills, a path and a forest', separated: true, run: addWorld }],
    choose: [...EDIT_MODES.map((m) => ({ label: m.label, keys: m.key, checked: m.id === editMode, run: () => setEditMode(m.id) })), { label: 'Whole loop', keys: 'Alt+click', separated: true, run: wholeLoop }, { label: 'One more all round', keys: ']', run: () => moreOrLess(true) }, { label: 'One less all round', keys: '[', run: () => moreOrLess(false) }, { label: 'All that hangs together', keys: 'L', run: linkedNow }, { label: 'Everything', keys: 'A', run: allCorners }],
    cuts: editMore,
    brushes: BRUSHES.map((b) => ({ label: b.label, detail: b.about, keys: b.key, checked: b.id === brush, run: () => setBrush(b.id) })),
    lights: ADD_LIGHTS.map((l) => ({ label: l.label, icon: <Icon>{KIND_ICON.light}</Icon>, run: () => addObject('light', l.type) })),
    add: [...addEntries, { label: 'Bring in glTF…', separated: true, run: () => picker.current?.click() }],
    share: exports,
    name: [{ label: 'Scenes as pictures', run: onAll }, ...(onAsk ? [{ label: 'Scene with Mobius…', run: () => setAsking(true) }] : [])],
    more: menu.filter((e) => !own.has(e.label) && e.label !== 'Scene with Mobius…').map((e, i) => (i ? e : { ...e, separated: false })),
  };
  // Over the view (SceneTools.tsx): the light with nothing chosen, and a drag along one axis by its arrow.
  const lightNow: MenuEntry = { label: 'Light and sky', detail: 'The time of day, the weather and what is all round', run: () => { setChosen([]); showTab('inspector'); } };
  const views: MenuEntry[] = [{ label: sel.length ? 'Frame what is chosen' : 'Frame everything', keys: 'F', run: () => frame() }, ...VIEW_BUTTONS.filter((v) => v.id !== 'camera').map((v, i) => ({ label: v.label, keys: v.key, separated: i === 0, run: () => turnTo(v.id as ViewName) }))];
  const grabAxis = (axis: 0 | 1 | 2, e: ReactPointerEvent) => { pointer.current = local(e.clientX, e.clientY); startModal('move'); setModal((m) => m && { ...m, drag: true, axis }); letGoKeeps(e.pointerId); };
  const held = desk && hand === 'move' && !editing && !sculpting && look !== 'rendered' && !filming && !taking && !playing ? shown.objects.filter((o) => chosen.includes(o.id) && !o.place) : [];
  return (
    <PanelLayout app="scene" {...(one ? { mode: 'edit' } : {})} panels={one ? [...aside.panels, objectsPanel, ...(desk ? [toolsPanel(bar, lightNow)] : [])] : listPanels}>
    <section className="scene-view" aria-label={`3D: ${scene.page.title}`} data-stage={stage ? (stage.light ? 'light' : 'dark') : undefined} data-under={stage && !stage.light ? 'dark' : undefined} data-to-edge={desk || undefined}>
      <ToolbarUndoFrom undo={() => history.undo()} redo={() => history.redo()} canUndo={history.canUndo} canRedo={history.canRedo} />
      {one ? <ThreeDBar {...bar} {...(desk ? { desk, more: [...bar.more, lightNow] } : {})} /> : <>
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
      <div className="scene-body" data-one={one || undefined} data-desk={desk || undefined}>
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
          {held.length > 0 && <MoveArrows at={scale3(held.reduce<Vec3>((sum, o) => add3(sum, o.at), [0, 0, 0]), 1 / held.length)} reach={Math.hypot(...sub3(held[0]!.at, eyeOf(viewCam))) * viewFov * 0.16} toScreen={(p) => toScreen(p, viewCam, w, h, viewFov)} onGrab={grabAxis} onSized={() => sizedAgain((n) => n + 1)} />}
          {desk && <SceneCapsule {...bar} />}
          {desk && <SceneFoot views={views} camera={{ on: !!through, run: lookThrough }} busy={!!taking || !!filming} onPicture={() => void savePicture()} />}
          {one && !desk && <div className="scene-corner glass-over" role="group" aria-label="The view">
            <button type="button" className="one-tool" aria-label="Frame" title="Frame what is chosen (F), or everything (Home)" onClick={() => frame()}><Icon><path d="M3.5 7V3.5H7M13 3.500h3.500V7M16.500 13v3.500H13M7 16.500H3.500V13" /></Icon></button>
            <Menu label="View from" align="end" entries={VIEW_BUTTONS.filter((v) => v.id !== 'camera').map((v) => ({ label: v.label, keys: v.key, run: () => turnTo(v.id as ViewName) }))}
              trigger={<button type="button" className="one-tool" aria-label="View from" title="View from the front (1), the right (3) or the top (7)"><Icon>{KIND_ICON.cube}</Icon></button>} />
            <button type="button" className="one-tool" aria-label="Camera" aria-pressed={!!through} title="Look through the scene’s camera (0)" onClick={lookThrough}><Icon>{KIND_ICON.camera}</Icon></button>
          </div>}
          {sculpting && <div ref={ring} className="scene-brush" hidden aria-hidden="true" style={{ width: brushSize * 2, height: brushSize * 2 }} />}
          {note && <div className="scene-note ui-undo" role="status"><span className="ui-undo-text">{note}</span></div>}
        </div>
        {(!one || part === 'animate') && <Timeline anim={anim} frame={frameNo} playing={playing} keys={keyFrames(keyed().filter((o) => asBuilt(o) === o))} canKey={one && !desk ? null : sel.length > 0}{...(desk ? { onLeave: () => toPart('build') } : {})}
          clips={person && <MoveClips character={person} anim={anim} frame={frameNo} clip={clip} onClip={setClip} onDelete={() => { if (clip !== null) { changePerson(person.name, (c) => { c.moves.splice(clip, 1); }); setClip(null); } }}
            onChange={(moves, done) => { if (done) { setTrying(null); change((d) => { const c = d.characters?.find((x) => x.name === person.name); if (c) c.moves = moves; const end = Math.max(...moves.map((m) => m.end)); if (end > anim.end) d.animation = { ...anim, end }; }); } else setTrying({ name: person.name, moves }); }} />}
          onFrame={goTo} onPlay={() => setPlaying((p) => !p)} onJump={jumpKey} onAnim={setAnim} onKey={() => keyHere(chosen)} />}
      </div>
      <input ref={texPicker} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Picture for the material" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void putPicture(f); }} />
      <input ref={picker} type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" hidden aria-label="glTF file to bring in" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void bringIn(f); }} />
      <VideoDialog open={toVideo !== null} onOpenChange={(open) => { if (!open) setToVideo(null); }} what="scene’s animation" {...(toVideo === 'take' ? { action: 'Add', description: 'The finished shot is added to the end of the project’s cut, to move where you like.' } : {})} seconds={filmSeconds(anim)}
        onSend={(project) => { setToVideo(null); void (toVideo === 'take' ? sendTake(project) : makeFilm(project)); }} />
      {adding && <PointMenu x={adding.x} y={adding.y} label="Add" entries={addEntries} onClose={() => setAdding(null)} />}
      <PanelTab id="inspector" name="Inspector" shown beside={beside} onSay={onAsk && active && !editing ? (words) => onAsk(withSteps(words, scenePrompt(words, doc, sel))) : undefined}>
        {editing && editObj && topo ? <EditInspector o={editObj} topo={topo} world={world} picked={picked} mode={editMode}
          onMiddle={(to) => { if (!baseEditable || !picked.length) return; const from = middleOf(picked.map((i) => world[i]!)); commitMesh(moveCorners(baseEditable, pickedSet, (p) => add3(p, sub3(to, from)))); }}
          onExtrude={extrudeNow} onInset={insetNow} onLoopCut={() => loopCutNow()} onBevel={bevelNow} onMerge={mergeNow} onDelete={deleteNow} onLeave={toggleEdit} bare={one} />
          : sculptObj ? <SculptInspector o={sculptObj} brush={brush} size={brushSize} strength={strength} onBrush={setBrush} onSize={setBrushSize} onStrength={setStrength} both={bothSides} onBoth={setBothSides} adding={addsDetail} onAdding={setAddsDetail}
              onMask={(way) => edit([sculptObj.id], (x) => { if (!x.mesh) return; if (way === 'none') delete x.mesh.masked; else { const n = x.mesh.positions.length / 3, was = x.mesh.masked; x.mesh = { ...x.mesh, masked: Array.from({ length: n }, (_, i) => 1 - (was?.[i] ?? 0)) }; } })}
              onSmooth={(on) => edit([sculptObj.id], (x) => { if (on) x.smooth = true; else delete x.smooth; })} onFiner={finerNow} onLeave={toggleSculpt} />
          : person && personNow ? <CharacterInspector key={person.name} character={person} frame={frameNo} anim={anim} clip={clip} onClip={setClip} change={(fn, drag) => changePerson(person.name, fn, drag)} onMove={(m) => giveMove(person, m)} pose={personNow.pose} onPose={keepPose} onUnpose={() => unkey(chosen)}
              {...(onAsk ? { onAsk: (words: string) => onAsk(withSteps(words, movePrompt(words, person))) } : {})} onTake={() => { change((d) => { d.characters = d.characters?.filter((c) => c.name !== person.name); }); setNote(`${person.name} is a group of shapes again.`); }} />
          : ruled ? <PlaceRules key={ruled.name} world={ruled} doc={saved!} title={<GroupName group={{ name: ruled.name, names: groupsOf(doc.objects), rename: (name) => { change((d) => { for (const o of d.objects) if (o.place && o.place.of === ruled.name) { o.place.of = name; o.id = `${name}/${o.place.part}`; o.group = name; } for (const w of d.worlds ?? []) if (w.name === ruled.name) w.name = name; }, `group ${ruled.name}`); setChosen((ids) => ids.map((id) => (id.startsWith(`${ruled.name}/`) ? `${name}/${id.slice(ruled.name.length + 1)}` : id))); } }} />}
              open={rule} onOpen={(r) => { setRule(r); setBrushing(null); }} change={(fn, drag) => changeWorld(ruled.name, fn, drag)} light={light} brushing={brushing} onBrushing={(b) => { setBrushing(b); setPathing(null); setThing(null); if (b) keysToView(); }} brush={worldBrush} onBrush={setWorldBrush}
              onDrawPath={(at) => { setBrushing(null); setPathing({ at }); keysToView(); }} onStand={(id) => standOn(ruled, id)} lost={worldMade?.lost ?? []} many={new Map([...(worldMade?.grown ?? [])].map(([k, g]) => [k, g.ids.length]))} houses={worldMade?.houses.length ?? 0} problem={worldProblem(ruled, saved!.objects)}
              {...(onAsk ? { onAsk: (words: string) => onAsk(withSteps(words, placePrompt(words, saved!, ruled))) } : {})} />
          : place ? <PlaceInspector key={place.name} place={place} doc={saved!} title={<GroupName group={{ name: place.name, names: groupsOf(doc.objects), rename: (name) => change((d) => { for (const o of d.objects) if (o.group === place.name) o.group = name; for (const p of d.places ?? []) if (p.name === place.name) p.name = name; }, `group ${place.name}`) }} />}
              change={(fn, drag) => changePlace(place.name, fn, drag)} planting={planting} onPlant={(way) => { setPlanting(way); if (way) keysToView(); }} brush={plantSize} onBrush={setPlantSize} light={light}
              onGround={(to: GroundLook) => { change((d) => { for (const o of d.objects) if (o.id === place.on) o.material = { ...GROUNDS[to] }; }); }}
              {...(onAsk ? { onAsk: (words: string) => onAsk(withSteps(words, placePrompt(words, saved!))) } : {})} onStop={() => { change((d) => { d.places = d.places?.filter((p) => p.name !== place.name); }); setNote(`${place.name} is a group of shapes again.`); }} />
          : active?.person && active.group && sel.length > 1 && sel.every((o) => o.group === active.group) ? <PersonInspector key={active.group} name={active.group} person={active.person.who} things={sel} title={<GroupName key={active.group} group={{ name: active.group, names: groupsOf(doc.objects), rename: (name) => change((d) => { const was = active.group!; for (const o of d.objects) if (o.group === was) { o.group = name; if (o.person) o.id = partId(name, o.person.part); } for (const c of d.characters ?? []) if (c.name === was) c.name = name; }, 'group') }} />}
              onPerson={(p, drag) => remakePerson(active.group!, p, drag)} onColour={(what, colour) => edit(sel.filter((o) => o.person?.part === what).map((o) => o.id), (o) => { if (o.material) o.material.colour = colour; }, `person ${what}`)} />
          : active ? <ObjectInspector key={active.id} light={desk ? light : null} o={asBuilt(active)} linePoint={linePoint} count={sel.length} isCamera={doc.camera === active.id} edit={(fn, drag) => edit(chosen, fn, drag)} editOne={(fn, drag) => edit([active.id], fn, drag)} animate={!one || part === 'animate'}
              size={shaped(active) ? sizeWords(boxOf([active])!) : null} sidesOf={(x) => { const b = boxOf([{ ...x, at: [0, 0, 0], turn: [0, 0, 0] }]); return b ? (b.max.map((v, i) => v - b.min[i]!) as Vec3) : x.scale; }} onUseCamera={() => change((d) => { d.camera = active.id; })} onDelete={() => remove(chosen)} onApply={(i) => void applyModifier(active.id, i)} onTakeOut={(i, part) => takeOut(active.id, i, part)} problem={solidProblem(active)}
              group={group ? { name: group, names: groupsOf(doc.objects), rename: (name) => change((d) => { for (const o of d.objects) if (o.group === group) o.group = name; for (const c of [...(d.characters ?? []), ...(d.places ?? [])]) if (c.name === group) c.name = name; }, 'group'), ungroup: ungroupNow } : null}
              falls={shaped(active) && (!one || part === 'animate') ? <FallInspector o={asBuilt(active)} name={sel.length > 1 ? `these ${sel.length}` : `“${active.name}”`} set={(on) => setFalls(chosen, on)} hang={() => setHangs(chosen)} changeHang={(fn, drag) => edit(chosen, (o) => { if (o.hangs) fn(o.hangs); }, drag && `hang ${drag}`)} onKeepShape={() => void keepHanging()} change={(fn, drag) => edit(chosen, (o) => { if (o.falls) fn(o.falls); }, drag && `fall ${drag}`)}
                drawing={!!pushing} onDraw={() => { setPlaying(false); setFrameNo(anim.start); setPushing((p) => (p ? null : active.id)); }} onPlay={playAgain} onKeep={() => void keepFalls()} sideways={[round(-Math.sin(viewCam.yaw), 0.001), round(Math.cos(viewCam.yaw), 0.001), 0]} /> : null}
              frame={frameNo} onKey={() => keyHere(chosen)} onUnkey={() => unkey(chosen)} onPicture={() => texPicker.current?.click()} focus={focusTarget} />
          : <WorldInspector doc={doc} light={light} onWorld={(world) => change((d) => { d.world = world; })} />}
      </PanelTab>
      {(!desk || also === 'model') && <PanelTab id="model" name="Make a model" beside={beside}>
        {path && <MakeModel path={path} models={models} onKeep={() => void keepModel()} onServices={onServices} />}
      </PanelTab>}
      {(!desk || also === 'finish') && <PanelTab id="finish" name="Finish" beside={beside}>
        {path && <FinishShot path={path} finish={finish} seconds={filmSeconds(anim)} camera={camera?.name ?? null} look={look === 'rendered' ? 'rendered' : 'lit'} busy={!!filming || !!taking} onServices={onServices}
          onMake={() => void makeReal()} onSave={() => void makeFilm()} onSend={() => setToVideo('film')} onSendTake={() => setToVideo('take')} />}
      </PanelTab>}
      {onAsk && <AskDialog open={asking} onOpenChange={setAsking} chosen={sel.map((o) => o.name).join(', ') || null} onAsk={(words) => { setAsking(false); onAsk(withSteps(words, scenePrompt(words, doc, sel))); }} />}
    </section>
    </PanelLayout>
  );
}
