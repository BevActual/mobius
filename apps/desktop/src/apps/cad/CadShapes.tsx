/**
 * What the part is made of, at the left: its shapes in the order they are built, with a marker after the last one built,
 * then its named sizes. The marker is the feature history of Fusion and Onshape: drag it up (or use its arrows) to see
 * the part as it was at an earlier shape and change that one; new shapes go in at the marker. Only the view rolls back:
 * the file, export and Mobius always have the whole part.
 */
import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { Shape } from './cad-format';
import { freshName, goodName, isPlainNumber, namesIn, resolveParams, type Param } from './cad-params';
import { Menu, PointMenu, SidebarSearch, type MenuEntry } from '../../ui';

const PLUS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>;

export function CadShapes({ shapes, at, selected, search, add, does, tells, menuFor, onSelect, onRoll, onHide, onMove, tree, made, children }: {
  shapes: readonly Shape[];
  /** How many are built: the marker sits after that many (all of them when it equals the count). */
  at: number;
  selected: string | null;
  search: boolean;
  add: readonly MenuEntry[];
  /** What a shape does, aloud ("cuts"), and in a word or a size at the row's end ("Cut", "2 mm"). */
  does: (s: Shape) => string;
  tells: (s: Shape) => string;
  menuFor: (s: Shape) => readonly MenuEntry[];
  onSelect: (id: string) => void;
  onRoll: (at: number) => void;
  onHide: (id: string) => void;
  onMove: (id: string, to: number) => void;
  /** An assembly's components, in place of the one list, given what is searched for. */
  tree?: (asked: string) => ReactNode;
  /** In the panel How it's made: each step's icon and size in plain words, and the chosen one's settings under it. Shapes are added at the foot of the view. */
  made?: { icon: (s: Shape) => ReactNode; says: (s: Shape) => string; under: ReactNode };
  children?: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; s: Shape } | null>(null);
  /** Where a dragged row would go: before the row of this number. */
  const [drop, setDrop] = useState<number | null>(null);
  const dragged = useRef(false);
  const list = useRef<HTMLOListElement>(null);
  // The marker is drawn where it now sits among the rows, so a marker that had the focus gets it back after a move.
  const keepFocus = useRef(false);
  useLayoutEffect(() => {
    if (!keepFocus.current) return;
    keepFocus.current = false;
    list.current?.querySelector<HTMLElement>('.cad-roll')?.focus();
  }, [at]);
  const n = shapes.length;
  const asked = query.trim().toLowerCase();
  const found = shapes.map((s, i) => ({ s, i })).filter(({ s }) => !asked || s.name.toLowerCase().includes(asked));
  const roll = (to: number) => onRoll(Math.max(0, Math.min(n, to)));
  /** Which gap between the rows a pointer at `y` is nearest: after every row whose middle is above it. */
  const gapAt = (y: number) => [...(list.current?.querySelectorAll<HTMLElement>('.cad-shape-row') ?? [])]
    .filter((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2 < y; }).length;
  const follow = (move: (e: PointerEvent) => void, end?: (e: PointerEvent) => void) => {
    const up = (e: PointerEvent) => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); end?.(e); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const dragMarker = (e: ReactPointerEvent<HTMLLIElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    follow((ev) => { keepFocus.current = true; roll(gapAt(ev.clientY)); });
  };
  const dragRow = (e: ReactPointerEvent, id: string) => {
    dragged.current = false;
    if (e.button !== 0 || asked) return;
    const from = e.clientY;
    follow((ev) => { if (!dragged.current && Math.abs(ev.clientY - from) < 5) return; dragged.current = true; setDrop(gapAt(ev.clientY)); },
      (ev) => { setDrop(null); if (dragged.current && ev.type === 'pointerup') onMove(id, gapAt(ev.clientY)); });
  };
  const keys = (e: KeyboardEvent) => {
    const to = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? at - 1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? at + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n : null;
    if (to === null) return;
    e.preventDefault();
    e.stopPropagation();
    keepFocus.current = true;
    roll(to);
  };
  const marker = (
    <li className="cad-roll" data-back={at < n || undefined} role="slider" tabIndex={0} aria-label="Built up to" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={n} aria-valuenow={at}
      aria-valuetext={at === n ? `All ${n} shapes` : `${at} of ${n} shapes`} title="Drag up to see and change the part as it was at that shape"
      onPointerDown={dragMarker} onKeyDown={keys}>
      <span aria-hidden="true" />
    </li>
  );
  return (
    <nav className="cad-shapes" data-made={made ? true : undefined} aria-label="In this part">
      {!made && <div className="side-new"><Menu label="Add a shape" entries={add} trigger={<button type="button" className="side-new-row">{PLUS}<span>Add a shape</span></button>} /></div>}
      {search && <SidebarSearch label="Find a shape" placeholder="Find a shape" value={query} onChange={setQuery} />}
      {tree ? tree(asked) : n > 0 && (
        <section>
          {(!made || at < n) && <div className="cad-shapes-head"><h3>{made ? `Built up to ${at} of ${n}` : 'In order'}</h3>{at < n && <button type="button" className="cad-build-all" title="Build every shape again" onClick={() => roll(n)}>Build all</button>}</div>}
          <ol ref={list} aria-label="Shapes">
            {found.map(({ s, i }) => (
              <Fragment key={s.id}>
                {!asked && i === at && marker}
                <li className="cad-shape-row" data-selected={s.id === selected || undefined} data-hidden={s.hidden || undefined} data-after={i >= at || undefined} data-drop={drop === i ? 'before' : drop === n && i === n - 1 ? 'after' : undefined}
                  onContextMenu={(e) => { e.preventDefault(); onSelect(s.id); setMenu({ x: e.clientX, y: e.clientY, s }); }}>
                  <button type="button" className="cad-shape-name" aria-pressed={s.id === selected} aria-label={`${s.name}, ${does(s)}${i >= at ? ', not built now' : ''}`} title="Drag to change the order · double-click to build up to here"
                    onPointerDown={(e) => dragRow(e, s.id)} onClick={() => { if (!dragged.current) onSelect(s.id); }} onDoubleClick={() => roll(i + 1)}>
                    {made ? <><i className="cad-step-icon" aria-hidden="true">{made.icon(s)}</i><span className="cad-step-words"><span>{s.name}</span><span className="cad-step-says">{made.says(s)}</span></span></>
                      : <><span>{s.name}</span><span className="cad-tells" aria-hidden="true">{tells(s)}</span></>}
                  </button>
                  <button type="button" className="cad-eye" aria-label={`${s.hidden ? 'Show' : 'Hide'} ${s.name}`} aria-pressed={!!s.hidden} title={s.hidden ? 'Show it' : 'Hide it (left out of the part)'} onClick={() => onHide(s.id)}>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" />{s.hidden ? <path d="M4 4l12 12" /> : <circle cx="10" cy="10" r="2" />}</svg>
                  </button>
                </li>
                {made && s.id === selected && <li className="cad-step-own">{made.under}</li>}
              </Fragment>
            ))}
            {!asked && at === n && marker}
          </ol>
          {!found.length && <p className="cad-shapes-empty muted">Nothing here has that name.</p>}
        </section>
      )}
      {children}
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.s.name} entries={menuFor(menu.s)} onClose={() => setMenu(null)} />}
    </nav>
  );
}

/** The part's named sizes: a name, the number or sum it is, and what a sum comes to. Sizes made from them follow them. */
export function CadSizes({ params, onChange, onRename }: { params: Param[]; onChange: (p: Param[]) => void; onRename: (from: string, to: string) => void }) {
  const { values, problems } = resolveParams(params);
  return (
    <section className="cad-sizes" aria-label="Sizes">
      <div className="cad-shapes-head"><h3>Sizes</h3><button type="button" className="cad-sizes-add" aria-label="Add a size" title="A named size that others can be made from, as wall = 2" onClick={() => onChange([...params, { name: freshName(params), expr: '10' }])}>{PLUS}</button></div>
      {params.map((p, i) => (
        <div key={i} className="cad-size" data-bad={problems[p.name] ? true : undefined}>
          <SizeName name={p.name} taken={params.filter((_, j) => j !== i).map((q) => q.name)} onRename={(to) => onRename(p.name, to)} />
          <input type="text" className="cad-size-is" aria-label={`${p.name} is`} value={p.expr} maxLength={200} spellCheck={false}
            onChange={(e) => onChange(params.map((q, j) => (j === i ? { ...q, expr: e.target.value } : q)))} />
          {(problems[p.name] || !isPlainNumber(p.expr)) && <span className="cad-size-value" aria-label={`${p.name} comes to`} title={problems[p.name] ? `This does not work: ${problems[p.name]}` : undefined}>{problems[p.name] ? '!' : `= ${Math.round((values[p.name] ?? 0) * 1000) / 1000}`}</span>}
          <button type="button" className="cad-size-remove" aria-label={`Remove ${p.name}`} title={namesIn(params.map((q) => q.expr).join(' ')).includes(p.name) ? 'Other sizes use it' : 'Remove it (sizes made from it keep their numbers)'} onClick={() => onChange(params.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      {!params.length && <p className="cad-shapes-empty muted">Name a size once (wall = 2) and type it into any size, as wall or wall * 2.</p>}
    </section>
  );
}
function SizeName({ name, taken, onRename }: { name: string; taken: string[]; onRename: (to: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const ok = (t: string) => goodName(t) && !taken.includes(t);
  return (
    <input type="text" className="cad-size-name" aria-label="Size name" value={text ?? name} maxLength={32} spellCheck={false} aria-invalid={text !== null && !ok(text) ? true : undefined}
      title={text !== null && !ok(text) ? 'A name is a word (letters, digits, _), not used already' : undefined}
      onFocus={() => setText(name)} onBlur={() => setText(null)}
      onChange={(e) => { const t = e.target.value; setText(t); if (ok(t) && t !== name) onRename(t); }} />
  );
}
