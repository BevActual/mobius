import { BAR_ICONS as I, barIcon, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry } from '../../ui';

/**
 * 3D's tools in the one-row bar (docs/design/guide.md, The top bar): what is held in the hand, then building, how it
 * looks, moving it and taking pictures as words to switch between, each with its own tools. Where the view looks from
 * stands at the view's corner.
 */
export type ScenePart = 'build' | 'look' | 'animate' | 'render';
/** What a drag on an object does: chooses it (and turns the view), or moves, turns or sizes it. */
export type SceneHand = 'select' | 'move' | 'turn' | 'scale';
export const PARTS: readonly { id: ScenePart; label: string; title: string }[] = [
  { id: 'build', label: 'Build', title: 'Build: the shapes, their corners and faces' }, { id: 'look', label: 'Look', title: 'Look: light and materials' },
  { id: 'animate', label: 'Animate', title: 'Animate: keys on a timeline' }, { id: 'render', label: 'Render', title: 'Render: pictures and films through the camera' },
];
export const SCENE_ICONS = {
  select: barIcon('M5.500 3.500v12l3.200-2.900 2 4.200 1.900-.9-2-4.100 4.400-.3z'),
  move: barIcon('M10 3.500v13M3.500 10h13M8 5.500l2-2 2 2M8 14.500l2 2 2-2M5.500 8l-2 2 2 2M14.500 8l2 2-2 2'),
  turn: barIcon('M15.500 10a5.500 5.500 0 1 1-1.700-4M14 3v3.200h-3.200'),
  scale: barIcon('M5 9V5h4M15 11v4h-4M5 5l10 10'),
  edit: barIcon('M10 5 15.500 14.500h-11z', <><circle cx="10" cy="4.500" r="1.500" /><circle cx="4.500" cy="15" r="1.500" /><circle cx="15.500" cy="15" r="1.500" /></>),
  sculpt: barIcon('M4 16c1-4 4-8 8.500-10.500l2 2C12 12 8 15 4 16zM13.500 4.500l1-1 2 2-1 1'),
  modifier: barIcon('M10 3.500v13', <><path d="M7.500 6 3.500 14.500h4z" /><path d="M12.500 6l4 8.500h-4z" strokeDasharray="1.800 1.600" /></>),
  solids: barIcon('', <><rect x="3.500" y="3.500" width="9" height="9" rx="1" /><circle cx="12.500" cy="12.500" r="4" /></>),
  group: barIcon('', <><rect x="3" y="3" width="14" height="14" rx="1.500" strokeDasharray="2 1.700" /><rect x="6" y="6" width="4.500" height="4.500" rx=".6" /><circle cx="12.200" cy="12.200" r="2.200" /></>),
  choose: barIcon('M4.500 6.500 10 4l5.500 2.500V13L10 16l-5.500-3zM10 9.500V16M4.500 6.500 10 9.500l5.500-3'),
  extrude: barIcon('M4 13l6 3 6-3M4 13l6-3 6 3M10 8V3.500M7.500 6 10 3.500 12.500 6'),
  inset: barIcon('', <><rect x="3.500" y="3.500" width="13" height="13" rx="1" /><rect x="7" y="7" width="6" height="6" rx=".6" /></>),
  soft: barIcon('M3 14.500c4 0 4-9 7-9s3 9 7 9', <circle cx="10" cy="5.500" r="1.700" />),
  knife: barIcon('M4 16 14.500 3.500c1.500 2 1.500 5-1 7.500l-4 1.500z'),
  fill: barIcon('M4 7.500 10 4l6 3.500v6L10 17l-6-3.500zM7 10.500l3 2 3.500-4'),
  dissolve: barIcon('M10 4v2M10 9v2M10 14v2', <rect x="3.500" y="4" width="13" height="12" rx="1" />),
  loop: barIcon('M10 3.500v13', <rect x="3.500" y="5" width="13" height="10" rx="1" />),
  bevel: barIcon('M4 16V8.500a4.500 4.500 0 0 1 4.500-4.500H16'),
  merge: barIcon('M3.500 5 8 9M3.500 15 8 11M16.500 5 12 9M16.500 15 12 11', <circle cx="10" cy="10" r="2" />),
  finer: barIcon('M3.500 7.800h13M3.500 12.200h13M7.800 3.500v13M12.200 3.500v13', <rect x="3.500" y="3.500" width="13" height="13" rx="1" />),
  brush: barIcon('M16.500 3.500 9 11M9 11c-1.500-.5-3 .3-3.300 2-.2 1.200-.8 2-2.200 2.300 2 1.700 6 1.200 6.500-1.800z'),
  lit: barIcon('M10 2.500v1.500M10 16v1.500M2.500 10H4M16 10h1.500M4.700 4.700l1 1M14.300 14.300l1 1M4.700 15.300l1-1M14.300 5.700l1-1', <circle cx="10" cy="10" r="3" />),
  rendered: barIcon('M7.500 7.800a3.600 3.600 0 0 1 2.700-1.200', <><circle cx="10" cy="9.300" r="5.300" /><path d="M4 16.800h12" /></>),
  light: barIcon('M8 14.500h4M8.500 17h3M7.500 12.200a4.500 4.500 0 1 1 5 0v.8h-5z'),
  smooth: barIcon('M10 3.500a6.500 6.500 0 0 1 0 13c3-2.500 3-10.500 0-13z', <circle cx="10" cy="10" r="6.500" />),
  model: barIcon('M11.500 3.500H4.300a.8.8 0 0 0-.8.8v11.400c0 .4.4.8.8.8h3M3.500 12l3-3 2 2M12.800 9.300l3.700 2v4l-3.700 2-3.700-2v-4zM9.100 11.300l3.700 2 3.700-2M12.800 13.300v4'),
  tree: barIcon('M10 2.800 14 8h-2.200l3.200 4.500H5L8.200 8H6zM10 12.500v4.700'),
  bones: barIcon('M10 7v5M5.500 9 10 7.500 14.500 9M10 12l-3 4.500M10 12l3 4.500', <circle cx="10" cy="4.800" r="1.900" />),
  fall: barIcon('M10 3.500v9M6.500 9 10 12.500 13.500 9M4 16.500h12'),
  key: barIcon('M10 4l6 6-6 6-6-6z'),
  unkey: barIcon('M10 4l6 6-6 6-6-6zM7.500 10h5'),
  camera: barIcon('m12.500 9 5-2.500v7l-5-2.500', <rect x="2.500" y="6" width="10" height="8" rx="1.500" />),
  film: barIcon('M7 4.500v11M13 4.500v11M3.500 8H7M3.500 12H7M13 8h3.500M13 12h3.500', <rect x="3.500" y="4.500" width="13" height="11" rx="1.500" />),
  finish: barIcon('M3.500 15.500 9 7l3.200 5 1.700-2.500 2.600 6zM14.500 2.500l.7 1.800 1.800.7-1.800.7-.7 1.800-.7-1.800-1.800-.7 1.800-.7z'),
  line: barIcon('M4 14.500c1-9 5 2 6-4s5-6 6-6', <><circle cx="4" cy="15" r="1.300" /><circle cx="16" cy="4.500" r="1.300" /></>),
  layers: barIcon('M3.500 7.300 10 4l6.500 3.300L10 10.600zM3.500 10.300 10 13.600l6.500-3.300M3.500 13.200 10 16.500l6.500-3.300'),
  toVideo: barIcon('M4 5.500h7.500v9H4zM11.500 9l4.500-2.500v7L11.500 11'),
};

export interface SceneDo { run: () => void; off?: boolean; on?: boolean }
const row = (t: BarTool): MenuEntry[] => (t.menu ? [...t.menu] : [{ label: t.name ?? t.label, icon: t.icon, run: t.run!, ...(t.disabled ? { disabled: true } : {}), ...(t.pressed === undefined ? {} : { checked: t.pressed }) }]);

export type SceneAct = 'edit' | 'sculpt' | 'group' | 'finer' | 'extrude' | 'inset' | 'loop' | 'bevel' | 'merge' | 'soft' | 'lit' | 'rendered' | 'smooth' | 'picture' | 'bones' | 'fall' | 'key' | 'unkey' | 'through' | 'photo' | 'film' | 'video' | 'finish';
export interface SceneBar {
  part: ScenePart;
  onPart: (part: ScenePart) => void;
  /** Null while sculpting: the brush is in the hand. */
  hand: SceneHand | null;
  onHand: (hand: SceneHand) => void;
  /** Editing corners, sculpting, or neither. */
  mode: 'edit' | 'sculpt' | null;
  act: Record<SceneAct, SceneDo>;
  modifiers: readonly MenuEntry[];
  /** The chosen shapes joined, or cut out of each other. */
  solids: readonly MenuEntry[];
  /** What can grow over the ground. */
  grow: readonly MenuEntry[];
  /** Corners, edges or faces, and the brushes: each a menu with the one in use ticked. */
  choose: readonly MenuEntry[];
  /** The rest of what cuts and joins corners, edges and faces. */
  cuts: readonly MenuEntry[];
  brushes: readonly MenuEntry[];
  lights: readonly MenuEntry[];
  add: readonly MenuEntry[];
  name: readonly MenuEntry[];
  share: readonly MenuEntry[];
  look: 'solid' | 'lit' | 'rendered';
  onLook: (look: 'solid' | 'lit' | 'rendered') => void;
  /** Drawing a line by hand, over the view. */
  line: { on: boolean; run: () => void };
  /** The list of what is in the scene, shown and put away. */
  objects: { shown: boolean; toggle: () => void };
  /** What has no place in the bar, for Ctrl+K. */
  more: readonly MenuEntry[];
}

/** Every tool there is: what is held in the hand, and the tools of each way of working. */
export function sceneTools({ hand, onHand, mode, act, modifiers, solids, grow, choose, cuts, brushes, lights }: SceneBar): { hands: BarTool[]; groups: Record<ScenePart, BarTool[][]> } {
  const does = (id: SceneAct, label: string, title: string, icon: BarTool['icon']): BarTool => { const d = act[id]; return { label, title, icon, run: d.run, ...(d.off ? { disabled: true } : {}), ...(d.on === undefined ? {} : { pressed: d.on }) }; };
  const held = (id: SceneHand, label: string, title: string): BarTool => ({ label, title, icon: SCENE_ICONS[id], pressed: hand === id, disabled: hand === null, run: () => onHand(id) });
  const hands = [
    held('select', 'Select', 'Select: click to choose, drag to turn the view'), held('move', 'Move', 'Move: drag an object along the floor (G moves it freely)'),
    held('turn', 'Turn', 'Turn: drag an object round (R)'), held('scale', 'Size', 'Size: drag an object larger or smaller (S)'),
  ];
  const edit = does('edit', 'Edit', act.edit.on ? 'Back to objects (Tab)' : 'Edit the chosen shape’s corners, edges and faces (Tab)', SCENE_ICONS.edit);
  const sculpt = does('sculpt', 'Sculpt', act.sculpt.on ? 'Stop sculpting (Tab)' : 'Sculpt the chosen shape with brushes, as clay', SCENE_ICONS.sculpt);
  const modifier: BarTool = { label: 'Add modifier', title: 'Add a modifier: copies, rounding, bending, bumps and more', icon: SCENE_ICONS.modifier, menu: modifiers, disabled: modifiers.every((m) => m.disabled) };
  const mesh = [
    { label: 'Choose', title: 'Choose corners (1), edges (2) or faces (3)', icon: SCENE_ICONS.choose, menu: choose },
    does('extrude', 'Extrude', 'Extrude: pull the chosen faces out (E)', SCENE_ICONS.extrude), does('inset', 'Inset', 'Inset: draw the chosen faces in, with a ring round them (I)', SCENE_ICONS.inset),
    { label: 'Cut and join', title: 'Cut and join: a loop, a bevel, the knife, holes filled', icon: SCENE_ICONS.loop, menu: [
      { label: 'Loop cut', detail: 'Round the shape, across the chosen edge', keys: 'Ctrl+R', icon: SCENE_ICONS.loop, run: act.loop.run }, { label: 'Bevel', detail: 'The chosen edges cut off, rounder with the wheel', keys: 'Ctrl+B', icon: SCENE_ICONS.bevel, run: act.bevel.run },
      { label: 'Merge', detail: 'The chosen corners made one, at their middle', keys: 'M', icon: SCENE_ICONS.merge, run: act.merge.run }, ...cuts.map((e, i) => (i ? e : { ...e, separated: true })),
    ] },
    does('soft', 'Soft area', 'Soft area: what is near follows what you move, the wheel changes how far (O)', SCENE_ICONS.soft),
  ];
  const clay = [{ label: 'Brush', title: 'The brush', icon: SCENE_ICONS.brush, menu: brushes }, does('finer', 'More detail', 'More detail: the shape cut four times finer', SCENE_ICONS.finer)];
  const groups: Record<ScenePart, BarTool[][]> = {
    build: mode === 'edit' ? [[edit], mesh] : mode === 'sculpt' ? [[sculpt], clay] : [[edit, sculpt], [modifier, { label: 'Join and cut', title: 'Join and cut: the chosen shapes made one, or cut out of each other', icon: SCENE_ICONS.solids, menu: solids, disabled: solids.every((m) => m.disabled) }, { label: 'Grow', title: 'Grow: trees, grass, stones or what is chosen, over the ground', icon: SCENE_ICONS.tree, menu: grow }],
      [does('group', act.group.on ? 'Ungroup' : 'Group', act.group.on ? 'Ungroup: each shape on its own again (Ctrl+Shift+G)' : 'Group: the chosen things move as one (Ctrl+G)', SCENE_ICONS.group)]],
    look: [[does('lit', 'Lit', 'Lit: the scene’s own lights and materials (Z)', SCENE_ICONS.lit), does('rendered', 'Rendered', 'Rendered: soft shadows, reflections and glass, as a photograph (Shift+Z)', SCENE_ICONS.rendered)], [{ label: 'Add a light', title: 'Add a light: point, sun, spot or soft box', icon: SCENE_ICONS.light, menu: lights },
      does('picture', 'Picture on it', 'A picture over the chosen shape’s surface', I.picture), does('smooth', 'Shade smooth', 'Shade smooth: the chosen shape without its edges showing', SCENE_ICONS.smooth)]],
    animate: [[does('finish', 'Finish this shot', 'Finish this shot: as it is, or made real by a video model that follows your camera', SCENE_ICONS.finish)], [act.bones.on === undefined ? does('bones', 'Make a character', 'Make a character: bones for what is chosen, or a ready-made one', SCENE_ICONS.bones) : does('bones', 'Bones', 'Bones: shown over the character, to drag a hand or a foot', SCENE_ICONS.bones), does('fall', 'Falls', act.fall.on ? 'Stays: the chosen things stay where they are again' : 'Falls: the chosen things fall, roll and bounce when it plays', SCENE_ICONS.fall), does('key', 'Key', 'Key: hold the chosen objects here at this frame (I)', SCENE_ICONS.key), does('unkey', 'Delete key', 'Delete the key at this frame (Alt+I)', SCENE_ICONS.unkey)]], // playing it is on the timeline
    render: [[does('through', 'Through the camera', 'Look through the scene’s camera (0)', SCENE_ICONS.camera)],
      [does('photo', 'Picture', 'Picture: taken through the camera, lit (F12)', I.picture), does('finish', 'Finish this shot', 'Finish this shot: as it is, or made real by a video model that follows your camera', SCENE_ICONS.finish), does('film', 'Film', 'Film: the animation through the camera, lit (Ctrl+F12)', SCENE_ICONS.film), does('video', 'Send to Video', 'Send a film to a Video project', SCENE_ICONS.toVideo)]],
  };
  return { hands, groups };
}

/** The three ways the view draws, each a ball drawn that way. */
const LOOKS = [
  { id: 'solid', label: 'Shapes only', title: 'Shapes only: no lights and no materials' }, { id: 'lit', label: 'With its light', title: 'With its light: the scene’s own lights and materials (Z)' },
  { id: 'rendered', label: 'As a photograph', title: 'As a photograph: soft shadows, reflections and glass (Shift+Z)' },
] as const;

/** The tools stand over the view (SceneTools.tsx); the bar keeps Add, how the view looks, the timeline, the name and Share, and Ctrl+K finds every tool. */
export function ThreeDBar(bar: SceneBar) {
  const { add, name, share, more, look, onLook, part, onPart, objects } = bar, { hands, groups } = sceneTools(bar);
  const all = (p: ScenePart) => groups[p].flat().flatMap(row), moving = part === 'animate';
  const drawn = new Set([...all('build'), ...all('look'), ...all('render')].map((e) => e.label));
  return <>
    <OneBarTools app="scene" add={add} name={name}
      groups={[LOOKS.map((l): BarTool => ({ label: l.label, title: l.title, icon: <i className="scene-ball" data-look={l.id} aria-hidden="true" />, pressed: look === l.id, run: () => onLook(l.id) })),
        [{ label: 'Timeline', title: moving ? 'Put the timeline away' : 'Move things and people over time', icon: SCENE_ICONS.bones, pressed: moving, run: () => onPart(moving ? 'build' : 'animate') }]]}
      tools={[{ label: 'Build', entries: [...hands.flatMap(row), ...all('build')] }, { label: 'Look', entries: all('look') }, { label: 'Animate', entries: all('animate') }, { label: 'Render', entries: [...all('render'), ...share.filter((e) => !drawn.has(e.label))] }, { label: 'Scene', entries: more }]} />
    <OneBarEnd><OneTool align="end" tool={{ label: 'Objects', title: objects.shown ? 'Put the objects away' : 'Everything in the scene, by name', icon: SCENE_ICONS.layers, pressed: objects.shown, run: objects.toggle }} /></OneBarEnd>
    <OneBarEnd last><OneTool align="end" tool={{ label: 'Export', title: 'Export: a picture, a film or a glTF file', icon: I.share, menu: share }} /></OneBarEnd>
  </>;
}
