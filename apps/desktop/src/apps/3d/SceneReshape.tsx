/** The Inspector's lines for the modifiers that bend a shape out of the one it has (scene-reshape.ts). */
import type { Modifier, ModifierType, Way } from './scene-format';
import { Button, Segmented, Slider, type MenuEntry } from '../../ui';

const long = (v: number) => (Math.abs(v) < 0.01 ? `${Math.round(v * 10000) / 10} mm` : Math.abs(v) < 1 ? `${Math.round(v * 1000) / 10} cm` : `${Math.round(v * 100) / 100} m`);
const percent = (v: number) => `${Math.round(v * 100)}%`, degrees = (v: number) => `${Math.round(v)}°`;

type Plain = Exclude<ModifierType, 'combine'>;
/** The modifiers Add modifier offers, with what each does: more of it, its surface, and its whole shape. */
export const MODIFIER_TYPES: { type: Plain; detail: string; first?: true }[] = [
  { type: 'mirror', detail: 'A copy across its own x, joined at the middle' },
  { type: 'array', detail: 'Copies in a row' },
  { type: 'subdivide', detail: 'Smooths it, each level four times the faces' },
  { type: 'solidify', detail: 'Gives a thin surface thickness' },
  { type: 'bevel', detail: 'Rounds every sharp edge' },
  { type: 'bend', detail: 'Bends it like a rod', first: true },
  { type: 'twist', detail: 'Turns it round its own length' },
  { type: 'taper', detail: 'Narrower or wider at one end' },
  { type: 'ball', detail: 'Swells it towards a ball' },
  { type: 'bumps', detail: 'Hills and hollows: rocks, ground, dents', first: true },
  { type: 'smooth', detail: 'Evens out what is rough' },
  { type: 'even', detail: 'A new skin of even pieces, parts that overlap made one' },
  { type: 'fewer', detail: 'The same shape in fewer faces' },
  { type: 'wire', detail: 'Only its edges, as rods' },
];
export const modifierEntries = (names: Record<ModifierType, string>, disabled: boolean, add: (type: Plain) => void): MenuEntry[] =>
  MODIFIER_TYPES.map((t) => ({ label: names[t.type], detail: t.detail, separated: t.first, disabled, run: () => add(t.type) }));

export function ReshapeLines({ m, reach, set }: { m: Modifier; /** How long the shape is, in metres. */ reach: number; set: (fn: (m: Modifier) => void, drag?: string) => void }) {
  const along = 'along' in m && <Segmented<Way> label="Along its" wide value={m.along} onChange={(to) => set((x) => { if ('along' in x) x.along = to; })} choices={[{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }]} />;
  switch (m.type) {
    case 'bend': return <>
      {along}
      <Slider label="Bend" value={m.angle} min={-360} max={360} step={5} origin={0} reset={45} format={degrees} onChange={(v) => set((x) => { if (x.type === 'bend') x.angle = v; }, 'bend')} />
      <Slider label="Toward" value={m.toward} min={0} max={360} step={5} reset={0} format={degrees} onChange={(v) => set((x) => { if (x.type === 'bend') x.toward = v; }, 'toward')} />
    </>;
    case 'twist': return <>{along}<Slider label="Twist" value={m.angle} min={-720} max={720} step={5} origin={0} reset={90} format={degrees} onChange={(v) => set((x) => { if (x.type === 'twist') x.angle = v; }, 'twist')} /></>;
    case 'taper': return <>
      {along}
      <Slider label="Far end" value={m.end} min={0} max={3} step={0.05} origin={1} reset={0.5} format={percent} onChange={(v) => set((x) => { if (x.type === 'taper') x.end = v; }, 'end')} />
      <Slider label="Middle" value={m.bulge} min={-0.9} max={2} step={0.05} origin={0} reset={0} format={percent} onChange={(v) => set((x) => { if (x.type === 'taper') x.bulge = v; }, 'bulge')} />
    </>;
    case 'ball': return <Slider label="How far" value={m.amount} min={-1} max={1} step={0.05} origin={0} reset={0.5} format={percent} onChange={(v) => set((x) => { if (x.type === 'ball') x.amount = v; }, 'ball')} />;
    case 'bumps': return <>
      <Slider label="Height" value={m.height} min={0} max={reach / 2} step={reach / 500} format={long} onChange={(v) => set((x) => { if (x.type === 'bumps') x.height = v; }, 'height')} />
      <Slider label="Size" value={m.size} min={reach / 40} max={reach * 2} step={reach / 500} scale="log" format={long} onChange={(v) => set((x) => { if (x.type === 'bumps') x.size = v; }, 'size')} />
      <Button kind="quiet" title="Other hills and hollows, as high and as large" onClick={() => set((x) => { if (x.type === 'bumps') x.seed = (x.seed + 1) % 10000; })}>Others like these</Button>
    </>;
    case 'smooth': return <>
      <Slider label="Strength" value={m.amount} min={0} max={1} step={0.05} reset={0.5} format={percent} onChange={(v) => set((x) => { if (x.type === 'smooth') x.amount = v; }, 'smooth')} />
      <Slider label="Times over" value={m.times} min={0} max={60} step={1} reset={5} onChange={(v) => set((x) => { if (x.type === 'smooth') x.times = Math.round(v); }, 'times')} />
    </>;
    case 'even': return <Slider label="Size of a piece" value={m.size} min={reach / 150} max={reach / 6} step={reach / 1000} scale="log" format={long} onChange={(v) => set((x) => { if (x.type === 'even') x.size = v; }, 'piece')} />;
    case 'fewer': return <Slider label="Keep" value={m.keep} min={0.005} max={1} step={0.005} scale="log" reset={0.5} format={(v) => (v < 0.1 ? `${Math.round(v * 1000) / 10}%` : percent(v))} onChange={(v) => set((x) => { if (x.type === 'fewer') x.keep = v; }, 'keep')} />;
    case 'wire': return <Slider label="Thickness" value={m.thick} min={reach / 500} max={reach / 5} step={reach / 1000} scale="log" format={long} onChange={(v) => set((x) => { if (x.type === 'wire') x.thick = v; }, 'thick')} />;
    default: return null;
  }
}
