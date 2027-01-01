import { BAR_ICONS as I, barIcon, FootTools, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry } from '../../ui';

/**
 * CAD's tools in the one-row bar (docs/design/guide.md, The top bar): making the shape, checking it and drawing it as
 * words to switch between, each with its own tools. Where the view looks from stands at the foot of the view.
 */
export type CadPart = 'shape' | 'check' | 'drawing';
const PARTS: readonly { id: CadPart; label: string; title: string }[] = [
  { id: 'shape', label: 'Shape', title: 'Shape: add shapes, cut holes and finish the edges' }, { id: 'check', label: 'Check', title: 'Check: measure it, go back through how it was built, and see whether it will print and hold' },
  { id: 'drawing', label: 'Drawing', title: 'Drawing: what a workshop needs to make it, from its sizes to its toolpaths' },
];
const ICONS = {
  hole: barIcon('M3.500 5.500h13v9h-13z', <circle cx="10" cy="10" r="2.500" />),
  face: barIcon('M3 7l7-4 7 4v7l-7 4-7-4zM7 9.500l3 1.700 3-1.700M10 11.200v3'),
  measure: barIcon('M3 14 14 3l3 3L6 17zM6 11l1.500 1.500M8.500 8.500 10 10M11 6l1.500 1.500'),
  print: barIcon('M4 4.500h12M4 15.500h12M10 4.500V8M7.500 8h5l-1 2.500h-3zM6 15.500v-2.500h8v2.500'),
  back: barIcon('M12 5 7 10l5 5M4.500 5v10'),
  on: barIcon('M8 5l5 5-5 5M15.500 5v10'),
  stress: barIcon('M3.500 3.500v13M3.500 7h10.500c1.500 0 2.500 1 2.500 2.500M3.500 10.500h9M14.500 11.500v5M12.500 14.500l2 2 2-2'),
  parts: barIcon('M7.500 5.500h9M7.500 10h9M7.500 14.500h9M3.500 5.500h1M3.500 10h1M3.500 14.500h1'),
  mill: barIcon('M8 2.500h4v6.500l-2 2.500-2-2.500zM8 6l4-1.500M3.500 11.500v5h13v-5M6.500 14h7'),
  choose: barIcon('M5.500 3.500l9.500 6-4.300 1.200-2.200 4z'),
  look: barIcon('M3 10s2.500-5 7-5 7 5 7 5-2.500 5-7 5-7-5-7-5z', <circle cx="10" cy="10" r="2" />),
  add: barIcon('M10 4.500v11M4.500 10h11'),
  sheet: barIcon('M3.500 4.500h13v11h-13zM6 7h3.500v3.500H6zM12 7h2v3.500h-2zM11 13h3'),
};
/** The tools as they stand at the foot of the view, where there is no side bar: a word under each that few know by its picture. */
const SHORT: Partial<Record<string, string>> = { 'Check for printing': 'Printing', 'Parts list': 'Parts', 'Stress check': 'Stress', 'Back one step': 'Back', 'Forward one step': 'Forward', 'Make a drawing': 'Drawing', 'Save a picture': 'Picture' };
export type CadAct = 'box' | 'cylinder' | 'prism' | 'face' | 'hole' | 'fillet' | 'chamfer' | 'shell' | 'measure' | 'print' | 'stress' | 'back' | 'on' | 'sheet' | 'mill' | 'parts' | 'picture';
export interface CadDo { run: () => void; off?: boolean; on?: boolean }

export function CadBar({ part, onPart, act, icons, add, name, share, more, foot }: {
  part: CadPart;
  onPart: (part: CadPart) => void;
  act: Record<CadAct, CadDo>;
  /** The shapes' own icons, as in Add. */
  icons: Partial<Record<CadAct, BarTool['icon']>>;
  add: readonly MenuEntry[];
  name: readonly MenuEntry[];
  share: readonly MenuEntry[];
  /** What has no place in the bar, for Ctrl+K. */
  more: readonly MenuEntry[];
  /** With no side bar the tools stand at the foot of the view, with one for choosing and one for where the view looks from. */
  foot?: { choose: CadDo; look: readonly MenuEntry[] } | undefined;
}) {
  const does = (id: CadAct, label: string, title: string, icon: BarTool['icon'] = icons[id]): BarTool => { const d = act[id]; return { label, title, icon, run: d.run, ...(d.off ? { disabled: true } : {}), ...(d.on === undefined ? {} : { pressed: d.on }) }; };
  const measure = does('measure', 'Measure', 'Measure: between two points on the part (M)', ICONS.measure);
  const groups: Record<CadPart, BarTool[][]> = {
    shape: [
      [does('box', 'Add a box', 'Box'), does('cylinder', 'Add a cylinder', 'Cylinder'), does('prism', 'Add a drawn shape', 'Drawn shape: an outline pulled up'), does('face', 'Draw on a face', 'Draw on a face: a flat side of the part, to cut into it or add onto it (K)', ICONS.face)],
      [does('hole', 'Add a hole', 'Hole: round, down through the part', ICONS.hole), does('fillet', 'Add round edges', 'Round edges: of the shapes before it'), does('chamfer', 'Add bevel edges', 'Bevel edges: of the shapes before it'), does('shell', 'Add hollow', 'Hollow: the shapes before it, with walls and an open side')],
      [measure],
    ],
    check: [[measure, does('print', 'Check for printing', 'Check for printing: what would go wrong', ICONS.print), does('stress', 'Stress check', 'Stress check: whether it holds what it has to carry', ICONS.stress)], [does('back', 'Back one step', 'Back one step: the part before its last shape', ICONS.back), does('on', 'Forward one step', 'Forward one step: the next shape built again', ICONS.on)]],
    drawing: [[does('sheet', 'Make a drawing', 'The drawing: the front, top and side with their sizes. Press for the 3D view', ICONS.sheet), does('parts', 'Parts list', 'Parts list: each component, how many, its material and weight', ICONS.parts), does('mill', 'Toolpaths', 'Toolpaths: mill it out of a block, with G-code for the machine', ICONS.mill), does('picture', 'Save a picture', 'Save a picture: what shows now, with the part’s files', I.picture)]],
  };
  const all = (p: CadPart): MenuEntry[] => groups[p].flat().map((t) => ({ label: t.label, icon: t.icon, run: t.run!, ...(t.disabled ? { disabled: true } : {}), ...(t.pressed === undefined ? {} : { checked: t.pressed }) }));
  const [make, finish] = groups.shape as [BarTool[], BarTool[]];
  const words = part !== 'shape';
  const atFoot: BarTool[] = [
    ...(part === 'shape' ? [{ label: 'Choose', title: 'Choose and move (Esc)', icon: ICONS.choose, run: foot?.choose.run ?? (() => undefined), pressed: !!foot?.choose.on }, ...make.slice(0, 3), finish[0]!, measure] : groups[part].flat().map((t) => ({ ...t, name: t.label, label: SHORT[t.label] ?? t.label }))),
    ...(part === 'drawing' ? [] : [{ label: 'View', name: 'Look from', title: 'Look from: the front, the right, the top', icon: ICONS.look, menu: foot?.look ?? [] }]),
    ...(part === 'shape' ? [{ label: 'More', name: 'Add a shape', title: 'More shapes, round and bevel edges, hollow, draw on a face', icon: ICONS.add, menu: add }] : []),
  ];
  return <>
    {foot && <FootTools label="Tools for the part" words={words} tools={atFoot} />}
    <OneBarTools app="cad" add={foot ? [] : add} name={name} modes={{ label: 'Work on', now: part, items: PARTS, choose: (id) => onPart(id as CadPart) }} groups={foot ? [] : groups[part]}
      tools={[...(foot ? [{ label: 'Add', entries: add }, { label: 'View', entries: foot.look }] : []), { label: 'Shape', entries: all('shape') }, { label: 'Check', entries: all('check').filter((e) => e.label !== 'Measure') }, { label: 'Drawing', entries: [...all('drawing'), ...share] }, { label: 'CAD', entries: more }]} />
    <OneBarEnd last><OneTool align="end" tool={{ label: 'Export', title: 'Export: for a printer, or for another app', icon: I.share, menu: share }} /></OneBarEnd>
  </>;
}
