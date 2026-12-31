/**
 * An assembly in CAD: a part made of components, each with its own color and finish. Its components at the left, what is
 * known of the chosen one at the right, and at the foot of the view what shows how a machine works: cutting it away,
 * taking it apart and running it.
 */
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { lookOfComponent } from './cad-assembly';
import { DENSITY } from './cad-parts';
import { FINISH_LOOKS, type Component, type Finish, type Part, type PartMesh, type Section, type Shape, type Vec3 } from './cad-format';
import { Button, Popover, PointMenu, Select, Slider, Switch, type MenuEntry } from '../../ui';

const eye = (off: boolean) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" />{off ? <path d="M4 4l12 12" /> : <circle cx="10" cy="10" r="2" />}</svg>;

/** The components, one row each with its color; the chosen one's shapes stand under it, in the order they are built. */
export function CadComponents({ part, asked, chosen, selected, does, tells, menuFor, shapeMenuFor, onChoose, onSelect, onHide, onHideShape, under }: {
  part: Part;
  asked: string;
  chosen: string | null;
  selected: string | null;
  does: (s: Shape) => string;
  tells: (s: Shape) => string;
  menuFor: (c: Component) => readonly MenuEntry[];
  shapeMenuFor: (s: Shape) => readonly MenuEntry[];
  onChoose: (id: string | null) => void;
  onSelect: (id: string) => void;
  onHide: (id: string) => void;
  onHideShape: (id: string) => void;
  /** The chosen one's settings, under its row (How it's made). */
  under?: ReactNode;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number; name: string; entries: readonly MenuEntry[] } | null>(null);
  const components = part.components ?? [];
  // Chosen in the view, it is brought into sight here.
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => { if (chosen) list.current?.querySelector('[data-selected]')?.scrollIntoView({ block: 'nearest' }); }, [chosen, selected]);
  const known = new Set(components.map((c) => c.id));
  const rows = (list: readonly Shape[]) => list.map((s) => (
    <Fragment key={s.id}>
    <li className="cad-shape-row cad-in" data-selected={s.id === selected || undefined} data-hidden={s.hidden || undefined}
      onContextMenu={(e) => { e.preventDefault(); onSelect(s.id); setMenu({ x: e.clientX, y: e.clientY, name: s.name, entries: shapeMenuFor(s) }); }}>
      <button type="button" className="cad-shape-name" aria-pressed={s.id === selected} aria-label={`${s.name}, ${does(s)}`} onClick={() => onSelect(s.id)}><span>{s.name}</span><span className="cad-tells" aria-hidden="true">{tells(s)}</span></button>
      <button type="button" className="cad-eye" aria-label={`${s.hidden ? 'Show' : 'Hide'} ${s.name}`} aria-pressed={!!s.hidden} title={s.hidden ? 'Show it' : 'Hide it (left out of the part)'} onClick={() => onHideShape(s.id)}>{eye(!!s.hidden)}</button>
    </li>
    {under && s.id === selected && <li className="cad-step-own">{under}</li>}
    </Fragment>
  ));
  const shown = components.filter((c) => !asked || c.name.toLowerCase().includes(asked) || part.shapes.some((s) => s.in === c.id && s.name.toLowerCase().includes(asked)));
  // Shapes that are in no component of the file's are built first, beside them all.
  const loose = part.shapes.filter((s) => !s.in || !known.has(s.in));
  return (
    <section>
      <div className="cad-shapes-head"><h3>Components</h3><span className="cad-tells">{components.length}</span></div>
      <ol ref={list} aria-label="Components">
        {rows(loose)}
        {shown.map((c) => {
          const from = c.like ?? c.id, open = c.id === chosen, own = open ? part.shapes.filter((s) => s.in === from) : [];
          return (
            <li key={c.id} className="cad-component" data-hidden={c.hidden || undefined}>
              <div className="cad-shape-row" data-selected={(open && !own.some((s) => s.id === selected)) || undefined} data-hidden={c.hidden || undefined}
                onContextMenu={(e) => { e.preventDefault(); onChoose(c.id); setMenu({ x: e.clientX, y: e.clientY, name: c.name, entries: menuFor(c) }); }}>
                <button type="button" className="cad-shape-name" aria-expanded={open} aria-label={c.name} onClick={() => onChoose(open && !selected ? null : c.id)}>
                  <i className="cad-dot" aria-hidden="true" data-metal={lookOfComponent(part, c.id).metal > 0.5 || undefined} style={{ background: lookOfComponent(part, c.id).colour }} />
                  <span>{c.name}</span>
                </button>
                <button type="button" className="cad-eye" aria-label={`${c.hidden ? 'Show' : 'Hide'} ${c.name}`} aria-pressed={!!c.hidden} title={c.hidden ? 'Show it' : 'Hide it (left out of the part)'} onClick={() => onHide(c.id)}>{eye(!!c.hidden)}</button>
              </div>
              {under && open && !selected && <div className="cad-step-own">{under}</div>}
              {own.length > 0 && <ol aria-label={`In ${c.name}`}>{rows(own)}</ol>}
            </li>
          );
        })}
      </ol>
      {!shown.length && !!asked && <p className="cad-shapes-empty muted">Nothing here has that name.</p>}
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.name} entries={menu.entries} onClose={() => setMenu(null)} />}
    </section>
  );
}

const FINISH_NAMES = Object.entries(FINISH_LOOKS).map(([value, f]) => ({ value, label: f.name }));
export const weigh = (g: number): string => (g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${g >= 100 ? Math.round(g) : Math.round(g * 10) / 10} g`);
const weightOf = (part: Part, c: Component, volume: number): number => (volume / 1000) * DENSITY[c.finish ?? part.components?.find((x) => x.id === c.like)?.finish ?? 'plastic'];
/** What the whole assembly weighs, each component in what it is made of. */
export const assemblyWeight = (part: Part, mesh: PartMesh | null): string | null => (mesh?.components && part.components?.length ? weigh(mesh.components.reduce((n, b) => { const c = part.components!.find((x) => x.id === b.id); return c?.fit ? n : n + (c ? weightOf(part, c, b.volume) : (b.volume / 1000) * DENSITY.plastic); }, 0)) : null);

/** The chosen component: what it is called, what it looks to be made of, and how it moves. */
export function ComponentInspector({ part, component: c, mesh, edit, onDuplicate, onDelete }: { part: Part; component: Component; mesh: PartMesh | null; edit: (fn: (c: Component) => void) => void; onDuplicate: () => void; onDelete: () => void }) {
  const built = mesh?.components?.find((b) => b.id === c.id), look = lookOfComponent(part, c.id), source = part.components?.find((x) => x.id === c.like);
  const inside = part.shapes.filter((s) => s.in === (c.like ?? c.id)).length;
  const setRuns = (turns: number, orbits: number) => edit((x) => { if (!turns && !orbits) delete x.runs; else x.runs = { ...x.runs, turns, ...(orbits ? { orbits } : { orbits: undefined }) }; if (x.runs && !x.runs.orbits) delete x.runs.orbits; });
  return (
    <div className="cad-inspector" aria-label="About the component">
      <div className="cad-title">
        <input type="text" className="cad-name" aria-label="Component name" value={c.name} maxLength={80} onChange={(e) => edit((x) => { x.name = e.target.value.slice(0, 80) || 'Component'; })} />
        <p className="muted">{source ? `The same as ${source.name}, put somewhere else` : `${inside} ${inside === 1 ? 'shape' : 'shapes'}`}</p>
      </div>
      <div className="cad-lines" role="group" aria-label="Look">
        <strong>Look</strong>
        <Select label="Finish" value={c.finish ?? source?.finish ?? 'plastic'} choices={FINISH_NAMES} onChange={(v) => edit((x) => { x.finish = v as Finish; delete x.colour; })} />
        <label className="cad-field cad-colour"><span>Color</span><input type="color" aria-label="Color" value={look.colour} onChange={(e) => edit((x) => { x.colour = e.target.value; })} /></label>
      </div>
      {built && <dl className="cad-facts">
        <div><dt>Size</dt><dd>{[0, 1, 2].map((i) => Math.round((built.max[i]! - built.min[i]!) * 100) / 100).join(' × ')} mm</dd></div>
        <div><dt>Volume</dt><dd>{(built.volume / 1000).toFixed(2)} cm³</dd></div>
        <div><dt>Weight</dt><dd>about {weigh(weightOf(part, c, built.volume))}</dd></div>
      </dl>}
      <div className="cad-group" role="group" aria-label="In the machine">
        <strong>In the machine</strong>
        <Switch label="Stays whole when it is cut away" checked={!!c.whole} onChange={(on) => edit((x) => { if (on) x.whole = true; else delete x.whole; })} />
        <Slider label="Turns" value={c.runs?.turns ?? 0} min={-3} max={3} step={0.01} onChange={(v) => setRuns(v, c.runs?.orbits ?? 0)} />
        <Slider label="Orbits" value={c.runs?.orbits ?? 0} min={-3} max={3} step={0.01} onChange={(v) => setRuns(c.runs?.turns ?? 0, v)} />
      </div>
      <Switch label="Only to see the fit (not printed)" checked={!!c.fit} onChange={(on) => edit((x) => { if (on) x.fit = true; else delete x.fit; })} />
      <Switch label="Hidden (left out of the part)" checked={!!c.hidden} onChange={(h) => edit((x) => { if (h) x.hidden = true; else delete x.hidden; })} />
      <div className="cad-row">
        <Button kind="quiet" onClick={onDuplicate}>Duplicate</Button>
        <Button kind="quiet" onClick={onDelete}>Delete</Button>
      </div>
    </div>
  );
}

const SIDES = [
  { axis: 'x', label: 'From the right', i: 0 }, { axis: 'y', label: 'From the front', i: 1 }, { axis: 'z', label: 'From the top', i: 2 },
] as const;
/** Cutting the part away to see inside it, taking it apart, and running it. Only the first is kept in the file. */
export function MachineStrip({ section, box, onSection, apart, onApart, onTake, running, onRun }: {
  section: Section | undefined;
  /** The whole part's size, for how deep a cut can go. */
  box: { min: Vec3; max: Vec3 };
  onSection: (s: Section | undefined) => void;
  /** How far apart it is, 0 to 1; nothing in a part of one piece. */
  apart?: number;
  onApart: (at: number) => void;
  /** All the way apart, or together again, in one movement. */
  onTake: () => void;
  /** Whether it is running; nothing when no component turns. */
  running?: boolean;
  onRun: () => void;
}) {
  const set = (axis: 'x' | 'y' | 'z', at: number | undefined) => { const next = { ...section }; if (at === undefined) delete next[axis]; else next[axis] = at; onSection(Object.keys(next).length ? next : undefined); };
  return (
    <div className="cad-views cad-machine glass-over" role="group" aria-label="See how it works">
      <Popover label="Cut away" side="top" align="center" className="cad-cut" trigger={<button type="button" aria-pressed={!!section} title="Cut away: take a corner off to see inside">Cut away</button>}>
        {SIDES.map(({ axis, label, i }) => {
          const at = section?.[axis], middle = Math.round((box.min[i]! + box.max[i]!) * 5) / 10;
          return (
            <div key={axis} className="cad-cut-side">
              <Switch label={label} checked={at !== undefined} onChange={(on) => set(axis, on ? middle : undefined)} />
              {at !== undefined && <Slider label={`${label}, at`} hideLabel value={at} min={Math.floor(box.min[i]!)} max={Math.ceil(box.max[i]!)} origin={Math.ceil(box.max[i]!)} reset={middle} step={0.5} format={(v) => `${v} mm`} onChange={(v) => set(axis, v)} />}
            </div>
          );
        })}
      </Popover>
      {apart !== undefined && <>
        <button type="button" aria-pressed={apart > 0} title="Take apart: every component moves clear of the next" onClick={onTake}>Take apart</button>
        {apart > 0 && <Slider className="cad-apart" label="How far apart" hideLabel hideValue value={Math.round(apart * 100)} min={0} max={100} format={(v) => `${v}%`} onChange={(v) => onApart(v / 100)} />}
      </>}
      {running !== undefined && <button type="button" className="cad-run" aria-pressed={running} title={running ? 'Stop it' : 'Run: turn every shaft and gear as the machine would'} onClick={onRun}>
        <svg viewBox="0 0 12 12" aria-hidden="true">{running ? <path d="M3 2h2v8H3zM7 2h2v8H7z" /> : <path d="M3 1.500v9l7-4.500z" />}</svg>{running ? 'Stop' : 'Run'}
      </button>}
    </div>
  );
}
