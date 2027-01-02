import type { ReactNode } from 'react';
import { BAR_ICONS as I, barIcon, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry } from '../../ui';

/**
 * Paint's tools in the one-row bar (docs/design/guide.md, The top bar): four ways to work on the picture as words to
 * switch between, each with its own tools. How the tool in hand works (its brush, color, size) and the zoom stand over the
 * picture (`paint-over`); what is done to the whole picture is under its name; Export is at the end.
 */
export type PaintPart = 'draw' | 'select' | 'adjust' | 'image';
const PARTS: readonly { id: PaintPart; label: string; title: string }[] = [
  { id: 'draw', label: 'Draw', title: 'Draw: brushes, retouching, fills and text' }, { id: 'select', label: 'Select', title: 'Select a part, move it, fill it or cut it out' },
  { id: 'adjust', label: 'Adjust', title: 'Adjust: filters and changes to light and color' }, { id: 'image', label: 'Image', title: 'Image: turn, flip, size and animate' },
];
const ICONS = {
  all: barIcon('M3.500 6V3.500H6M9 3.500h2M14 3.500h2.500V6M16.500 9v2M16.500 14v2.500H14M11 16.500H9M6 16.500H3.500V14M3.500 11V9M8 10l1.500 1.500L12.500 8.500'),
  fill: barIcon('M5.500 4H4v1.500M9 4h2M14.500 4H16v1.500M4 9v2M16 9v.500M4 14.500V16h1.500M9 16h.500M13.500 11.500l.9 2.100 2.100.9-2.100.9-.9 2.100-.9-2.100-2.100-.9 2.100-.9z'),
  crop: barIcon('M6 3.500V14h10.500M3.500 6H14v10.500'),
  light: barIcon('M10 3v1.500M10 15.500V17M3 10h1.500M15.500 10H17M5 5l1.100 1.100M13.900 13.900 15 15M5 15l1.100-1.100M13.900 6.100 15 5', <circle cx="10" cy="10" r="3" />),
  guides: barIcon('M3.500 4 16.500 10 3.500 16M3.500 10h13M8 6.100v7.800'),
  layers: barIcon('m10 3.500 7 3.500-7 3.500L3 7zM3 10.200l7 3.500 7-3.500M3 13.400l7 3.500 7-3.500'),
  filters: barIcon('', <><circle cx="10" cy="7.500" r="3.700" /><circle cx="7.300" cy="12" r="3.700" /><circle cx="12.700" cy="12" r="3.700" /></>),
  adjust: barIcon('M10 3.500v13M10 6.500h4.800M10 10h6.500M10 13.500h4.800', <circle cx="10" cy="10" r="6.500" />),
  clip: barIcon('M6 4v8.500h8M11.500 10l2.500 2.500-2.500 2.500', <rect x="9" y="4" width="7.500" height="3.500" rx="1" />),
  transform: barIcon('', <><rect x="5" y="5" width="10" height="10" /><rect x="3.500" y="3.500" width="3" height="3" fill="var(--page)" /><rect x="13.500" y="3.500" width="3" height="3" fill="var(--page)" /><rect x="3.500" y="13.500" width="3" height="3" fill="var(--page)" /><rect x="13.500" y="13.500" width="3" height="3" fill="var(--page)" /></>),
  across: barIcon('M10 3.500v13M7.500 6.500 3.500 14h4zM12.500 6.500l4 7.500h-4z'),
  down: barIcon('M3.500 10h13M6.500 7.500 14 3.500v4zM6.500 12.500l7.500 4v-4z'),
  right: barIcon('M16 4v3.500h-3.500M15.700 7.300A6.500 6.500 0 1 0 16.500 11'),
  left: barIcon('M4 4v3.500h3.500M4.300 7.300A6.500 6.500 0 1 1 3.500 11'),
  size: barIcon('M12 3.500h4.500V8M8 16.500H3.500V12M16.500 3.500l-5 5M3.500 16.500l5-5'),
  half: barIcon('M10 3.500v13M3.500 10h13M6 6.700h1.500M12.500 13.300H14', <rect x="3.500" y="3.500" width="13" height="13" rx="1.500" strokeDasharray="2.500 2" />),
  frames: barIcon('M7 5v10M13 5v10M3.500 8.500H7M3.500 11.500H7M13 8.500h3.500M13 11.500h3.500', <rect x="3.500" y="5" width="13" height="10" rx="1.500" />),
  grid: barIcon('M8 3.500v13M12.500 3.500v13M3.500 8h13M3.500 12.500h13', <rect x="3.500" y="3.500" width="13" height="13" rx="1.500" />),
};
const row = (t: BarTool): MenuEntry[] => (t.menu ? [...t.menu] : [{ label: t.name ?? t.label, icon: t.icon, run: t.run!, ...(t.disabled ? { disabled: true } : {}), ...(t.pressed === undefined ? {} : { checked: t.pressed }) }]);

/** One thing to do, and why it can't be done now when it can't. */
export interface PaintDo { run: () => void; off?: boolean }
export function PaintBar({ over, layers, guides, part, onPart, tool, add, name, has, act, clipped, lifting, filters, grid, animated, onExport, view }: {
  /** With the Desk on: draws the tools over the picture, given what can be done to a selection. The bar then has Adjust, Image and Guides. */
  over?: ((selection: readonly BarTool[]) => ReactNode) | null;
  /** The layers' card, shown and put away from the bar's end (the Desk on). */
  layers: { shown: boolean; toggle: () => void };
  /** Symmetry and perspective: what is on, in words, and the rows to change it. */
  guides: { words: string; on: boolean; rows: readonly MenuEntry[] };
  part: PaintPart;
  onPart: (part: PaintPart) => void;
  /** One of the tools held in the hand, as an icon that stays pressed while it is held. */
  tool: (id: string) => BarTool;
  add: readonly MenuEntry[];
  name: readonly MenuEntry[];
  /** Something is selected. */
  has: boolean;
  act: Record<'all' | 'none' | 'again' | 'invert' | 'fill' | 'clear' | 'describe' | 'copy' | 'crop' | 'adjust' | 'clip' | 'transform' | 'flipH' | 'flipV' | 'right' | 'left' | 'canvas' | 'image' | 'half' | 'grid' | 'animate', PaintDo>;
  clipped: boolean;
  lifting: boolean;
  filters: readonly MenuEntry[];
  grid: boolean;
  animated: boolean;
  onExport: () => void;
  view: readonly MenuEntry[];
}) {
  const does = (id: keyof typeof act, label: string, title: string, icon: ReactNode, pressed?: boolean): BarTool =>
    ({ label, title, icon, run: act[id].run, ...(act[id].off ? { disabled: true } : {}), ...(pressed === undefined ? {} : { pressed }) });
  const selection: MenuEntry[] = [
    { label: 'Select all', keys: 'Ctrl+A', run: act.all.run }, { label: 'Deselect', keys: 'Ctrl+D', disabled: act.none.off ?? false, run: act.none.run },
    { label: 'Reselect', keys: 'Ctrl+Shift+D', disabled: act.again.off ?? false, run: act.again.run }, { label: 'Invert selection', keys: 'Ctrl+Shift+I', run: act.invert.run },
  ];
  // The two that mend a picture stand behind one icon, which shows the one in hand.
  const mends = [tool('heal'), tool('clone')], mending = mends.find((t) => t.pressed);
  const retouch: BarTool = { label: 'Retouch', title: 'Retouch: the healing brush (J) and the clone stamp (S)', icon: (mending ?? mends[0]!).icon, pressed: !!mending,
    menu: mends.map((t, i) => ({ label: t.label, icon: t.icon, keys: i === 0 ? 'J' : 'S', checked: t.pressed ?? false, run: t.run! })) };
  const groups: Record<PaintPart, BarTool[][]> = {
    draw: [[...['brush', 'eraser', 'smudge', 'liquify'].map(tool), retouch], ['gradient', 'bucket', 'text', 'shape'].map(tool), [tool('picker')]],
    select: [['select', 'wand', 'move'].map(tool),
      [{ label: 'Selection', name: 'Selection: all, none, invert', title: 'Select all, none, or everything else', icon: ICONS.all, menu: selection }],
      [does('fill', 'Fill with color', 'Fill with the brush color (Alt+Backspace)', tool('bucket').icon), does('describe', 'Generative fill…', 'Fill the selection with what you describe, or remove what is there', ICONS.fill),
        does('copy', has ? 'Layer via copy' : 'Duplicate layer', has ? 'Copy the selection to a new layer (Ctrl+J)' : 'Duplicate the layer (Ctrl+J)', I.copy),
        does('crop', 'Crop to selection', 'Crop the picture to the selection', ICONS.crop), does('clear', 'Clear selection', 'Clear what is selected (Delete)', I.trash)]],
    adjust: [[{ label: 'Filters', title: `Filters for the layer${has ? ', inside the selection' : ''}`, icon: ICONS.filters, menu: filters },
      does('adjust', 'New adjustment layer', 'A new adjustment layer: levels, color and more, changeable later', ICONS.adjust)],
    [does('clip', clipped ? 'Release clipping mask' : 'Clip to layer below', clipped ? 'Release clipping mask (Ctrl+Alt+G)' : 'Clip to the layer below (Ctrl+Alt+G)', ICONS.clip, clipped)]],
    image: [[does('transform', lifting ? 'Apply transform' : 'Free transform', lifting ? 'Apply transform (Enter)' : 'Free transform (Ctrl+T)', ICONS.transform, lifting),
      does('left', 'Rotate 90° counterclockwise', 'Rotate 90° counterclockwise', ICONS.left), does('right', 'Rotate 90° clockwise', 'Rotate 90° clockwise', ICONS.right),
      does('flipH', 'Flip horizontal', 'Flip left to right', ICONS.across), does('flipV', 'Flip vertical', 'Flip top to bottom', ICONS.down)],
    [does('canvas', 'Canvas size…', 'Change the canvas around the picture', ICONS.size), does('half', 'Shift by half', 'Bring the edges to the middle, to mend a seam in a picture that repeats', ICONS.half)],
    [does('animate', 'Animation', 'Draw frame by frame, on a timeline', ICONS.frames, animated), does('grid', 'Pixel grid', 'Show the pixel grid when zoomed in', ICONS.grid, grid)]],
  };
  const exports = <OneTool align="end" tool={{ label: 'Export', title: 'Export the picture: PNG, JPEG or WebP, to Photo or a file', icon: I.share, run: onExport }} />;
  const rowsOf = (p: PaintPart): MenuEntry[] => groups[p].flatMap((g, i) => g.flatMap(row).map((e, n) => (i > 0 && n === 0 ? { ...e, separated: true } : e)));
  const all = (p: PaintPart) => groups[p].flat().flatMap(row);
  const tools = [{ label: 'Draw', entries: [...all('draw'), ...row(tool('hand'))] }, { label: 'Selection', entries: all('select') },
    { label: 'Adjust', entries: all('adjust') }, { label: 'Image', entries: all('image') }, { label: 'Zoom', entries: view }];
  if (over) return <>
    <OneBarTools app="canvas" add={add} name={[...name, ...view.map((e, i) => (i === 0 ? { ...e, separated: true } : e))]} tools={[...tools, { label: 'Guides', entries: guides.rows }]}
      groups={[[{ label: 'Adjust', title: 'Adjust: filters and changes to light and color', icon: ICONS.light, menu: rowsOf('adjust') }, { label: 'Image', title: 'Image: turn, flip, size and animate', icon: I.picture, menu: rowsOf('image') },
        { label: 'Guides', name: `Guides: ${guides.words}`, title: guides.on ? `Guides: ${guides.words}` : 'Guides: symmetry, perspective and repeating', icon: ICONS.guides, menu: guides.rows, ...(guides.on ? { pressed: true } : {}) }]]} />
    <OneBarEnd><OneTool align="end" tool={{ label: 'Layers', title: layers.shown ? 'Put the layers away' : 'Show the layers', icon: ICONS.layers, pressed: layers.shown, run: layers.toggle }} /></OneBarEnd>
    <OneBarEnd last>{exports}</OneBarEnd>
    {over(groups.select.slice(1).flat())}
  </>;
  return <>
    <OneBarTools app="canvas" add={add} name={name} modes={{ label: 'Edit', now: part, items: PARTS, choose: (id) => onPart(id as PaintPart) }} groups={groups[part]}
      tools={tools} />
    <OneBarEnd last>{exports}</OneBarEnd>
  </>;
}
