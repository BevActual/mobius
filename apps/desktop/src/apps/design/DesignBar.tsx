import type { ReactNode } from 'react';
import { BAR_ICONS as I, barIcon, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry, type ToolList } from '../../ui';

/**
 * Design's tools in the one-row bar (docs/design/guide.md, The top bar): drawing, prototyping and handing off as words to
 * switch between, each with its own tools. The zoom stands at the canvas' corner; what is done to the whole design is
 * under its name; exporting is at the end.
 */
export type DesignPart = 'draw' | 'prototype' | 'handoff' | 'site';
const PARTS: readonly { id: DesignPart; label: string; title: string }[] = [
  { id: 'draw', label: 'Draw', title: 'Draw: frames, shapes, text and pictures' }, { id: 'prototype', label: 'Prototype', title: 'Prototype: where each layer goes on a click' },
  { id: 'handoff', label: 'Hand off', title: 'Hand off: code, and earlier versions' },
  { id: 'site', label: 'Website', title: 'Website: the page as a website, on a computer and a phone, to save as web pages' },
];
const ICONS = {
  shapes: barIcon('M4 16l4-7 4 7z', <><circle cx="13.500" cy="12.500" r="3" /><rect x="8.500" y="3.500" width="5" height="4" rx=".8" /></>),
  group: barIcon('M3.500 6V3.500H6M14 3.500h2.500V6M16.500 14v2.500H14M6 16.500H3.500V14', <><rect x="6" y="6" width="5" height="5" rx=".8" /><rect x="9" y="9" width="5" height="5" rx=".8" /></>),
  ungroup: barIcon('', <><rect x="3.500" y="3.500" width="7" height="7" rx="1" /><rect x="11.500" y="11.500" width="5" height="5" rx="1" strokeDasharray="1.800 1.600" /></>),
  component: barIcon('M10 3.500l2.500 2.500L10 8.500 7.500 6zM10 11.500l2.500 2.500L10 16.500 7.500 14zM6 7.500 8.500 10 6 12.500 3.500 10zM14 7.500l2.500 2.500-2.500 2.500-2.500-2.500z'),
  mask: barIcon('M10 7.200a2.800 2.800 0 1 0 0 5.600 2.800 2.800 0 0 0 0-5.600z', <rect x="3.500" y="4.500" width="13" height="11" rx="1.200" />),
  play: barIcon('M8.500 7.500v5l4-2.500z', <rect x="3.500" y="4.500" width="13" height="11" rx="1.500" />),
  code: barIcon('M7.500 6.500 4 10l3.500 3.500M12.500 6.500 16 10l-3.500 3.500'),
  computer: barIcon('M7.500 16.500h5M10 13.500v3', <rect x="3" y="4" width="14" height="9.500" rx="1.500" />),
  tablet: barIcon('M9.200 14.500h1.600', <rect x="5" y="3" width="10" height="14" rx="1.500" />),
  phone: barIcon('M9.300 14.700h1.400', <rect x="6.500" y="3" width="7" height="14" rx="1.500" />),
  open: barIcon('M8 5H5v10h10v-3M11 4h5v5M16 4l-7 7'),
  react: I.copy,
  versions: barIcon('M10 6.500V10l2.500 1.500', <circle cx="10" cy="10" r="6.500" />),
};
export interface DesignDo { run: () => void; off?: boolean; on?: boolean }
const row = (t: BarTool): MenuEntry[] => (t.menu ? [...t.menu] : [{ label: t.name ?? t.label, icon: t.icon, run: t.run!, ...(t.disabled ? { disabled: true } : {}), ...(t.pressed === undefined ? {} : { checked: t.pressed }) }]);

export function DesignBar({ part, onPart, draw, shapes, act, grouped, versions, site, add, name, share, view, arrange, desk }: {
  part: DesignPart;
  onPart: (part: DesignPart) => void;
  /** The tools held in the hand, in the order they stand; the shapes come after the frame, behind one icon. */
  draw: readonly BarTool[];
  shapes: readonly MenuEntry[];
  act: Record<'group' | 'mask' | 'component' | 'present' | 'react' | 'code', DesignDo>;
  /** One whole group is picked: Group takes it apart. */
  grouped: boolean;
  /** Null where the shell keeps no versions. */
  versions: DesignDo | null;
  /** The width the website is shown at, and trying it in the Browser. */
  site: { width: number; onWidth: (width: number) => void; open: DesignDo };
  add: readonly MenuEntry[];
  name: readonly MenuEntry[];
  share: readonly MenuEntry[];
  view: readonly MenuEntry[];
  arrange: readonly MenuEntry[];
  /** With the Desk on: the drawing tools stand at the foot of the canvas (`FootTools`), and Try it is the one filled button. */
  desk?: { comments?: BarTool | undefined } | undefined;
}) {
  const does = (d: DesignDo, label: string, title: string, icon: ReactNode): BarTool => ({ label, title, icon, run: d.run, ...(d.off ? { disabled: true } : {}), ...(d.on === undefined ? {} : { pressed: d.on }) });
  const shape: BarTool = { label: 'Shape', title: 'Shape: a rectangle, ellipse, polygon, star or line', icon: ICONS.shapes, menu: shapes, pressed: shapes.some((s) => s.checked) };
  const hands = draw.flatMap((t) => (t.label === 'Frame' ? [t, shape] : [t]));
  const of = (...labels: string[]) => draw.filter((t) => labels.includes(t.label));
  const device = (label: string, width: number, icon: ReactNode): BarTool => ({ label, title: `${label}: ${width} wide`, icon, pressed: site.width === width, run: () => site.onWidth(width) });
  const groups: Record<DesignPart, BarTool[][]> = {
    draw: [hands, [does(act.group, grouped ? 'Ungroup' : 'Group', grouped ? 'Ungroup (Ctrl+Shift+G)' : 'Group the picked layers (Ctrl+G)', grouped ? ICONS.ungroup : ICONS.group),
      does(act.component, 'Make component', 'The picked layers become a component (Ctrl+Alt+K)', ICONS.component), does(act.mask, 'Use as mask', 'The back layer clips the others (Ctrl+Alt+M)', ICONS.mask)]],
    prototype: [of('Move', 'Comment'), [does(act.present, 'Present', 'Present (Ctrl+Alt+Enter): play the design, its links clickable', ICONS.play)]],
    handoff: [of('Move', 'Comment'), [does(act.react, 'Copy as React', 'Copy the picked frame as a React component', ICONS.react), does(act.code, 'Open in Code', 'Open the picked frame as React in Code', ICONS.code)],
      versions ? [does(versions, 'Version history', 'Version history: name this version, look back at earlier ones and restore one', ICONS.versions)] : []],
    site: [[device('Computer', 1280, ICONS.computer), device('Tablet', 834, ICONS.tablet), device('Phone', 390, ICONS.phone)], [does(site.open, 'Try it in Browser', 'Save the website and open it in the Browser', ICONS.open)]],
  };
  const all = (p: DesignPart) => groups[p].flat().flatMap(row);
  const drawn = new Set(all('draw').map((e) => e.label));
  const every: ToolList[] = [{ label: 'Draw', entries: [...all('draw'), ...arrange] }, { label: 'Prototype', entries: all('prototype').filter((e) => !drawn.has(e.label)) }, { label: 'Hand off', entries: [...all('handoff').filter((e) => !drawn.has(e.label)), ...share] }, { label: 'Website', entries: all('site') },
    { label: 'View', entries: [...view] }];
  const exports = <OneBarEnd last><OneTool align="end" tool={{ label: 'Export', title: 'Export: the picked frame as a picture, or the page as a PDF', icon: I.share, menu: share }} /></OneBarEnd>;
  if (desk) {
    const onSite = part === 'site', go = onSite ? site.open : act.present;
    return <>
      <OneBarTools app="design" name={name} groups={onSite ? groups.site.slice(0, 1) : []} tools={[{ label: 'Add', entries: add }, ...every]} />
      <OneBarEnd>
        {desk.comments && <OneTool align="end" tool={desk.comments} />}
        <button type="button" className="one-pill design-try" data-main disabled={go.off} title={onSite ? 'Save the website and open it in the Browser' : 'Try it: play the design, its links clickable (Ctrl+Alt+Enter)'} onClick={go.run}>Try it</button>
      </OneBarEnd>
      {exports}
    </>;
  }
  return <>
    <OneBarTools app="design" add={add} name={name} modes={{ label: 'Work on', now: part, items: PARTS, choose: (id) => onPart(id as DesignPart) }} groups={groups[part]} tools={every} />
    {exports}
  </>;
}
