import { createContext, useContext, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent, type ReactNode, type WheelEvent } from 'react';
import { Switch } from './Switch';
import { fromPosition, logNudge, toPosition, useGlideMany } from './Slider';
import { ARROW, HandleDot, clamp, hertzLabel, useGraphDrag, type Handle } from './Instrument';
import { afterPaint } from './frame';
import { PointMenu, type MenuEntry } from './Menu';

/**
 * Devices: what an instrument or effect sits in, and the effects' own graphs (Music first).
 *
 * - `DeviceChain` and `DeviceFrame`: a row of titled blocks. Each has an on/off switch, a collapse, and a grip that
 *   drags it along the chain (or moves it with the arrow keys).
 * - `EqGraph`: three or four bands over one curve, a numbered dot per band: across is frequency, up is gain, and the
 *   wheel or Alt+drag sets Q.
 */

/* ---------------------------------------------------------------------------------------------------- Device chain */

const Chain = createContext<{ move: (from: number, to: number) => void; count: number; row: () => HTMLElement | null; vertical: boolean; dragOut?: (index: number, e: DragEvent<HTMLElement>) => void; meter?: (index: number) => ReactNode } | null>(null);

/**
 * A device chain: devices in the order sound passes through them, left to right, or top to bottom with
 * `orientation="vertical"` (a narrow side panel). `onMove(from, to)` reorders; the chain draws nothing of its own beyond
 * the row, and scrolls along its length when the devices don't fit. With `onDragOut`, each device's title can be dragged
 * out of the chain (to another track, say): it is called on the drag's start to put the device's data on it.
 */
export function DeviceChain({ label, count, onMove, onDragOut, meter, orientation = 'horizontal', children, className }: {
  label: string;
  /** Sideways (default) or stacked, for a panel too narrow for devices side by side. */
  orientation?: 'horizontal' | 'vertical';
  /** How many devices are in it (for the grips' keys and names). */
  count: number;
  onMove: (from: number, to: number) => void;
  onDragOut?: (index: number, e: DragEvent<HTMLElement>) => void;
  /** A level meter after each device, by its place (Live 12, 23.2: meters between devices). */
  meter?: (index: number) => ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  return (
    <Chain.Provider value={{ move: onMove, count, row: () => row.current, vertical: orientation === 'vertical', ...(onDragOut ? { dragOut: onDragOut } : {}), ...(meter ? { meter } : {}) }}>
      <div ref={row} className={className ? `ui-chain ${className}` : 'ui-chain'} role="list" aria-label={label} data-orientation={orientation === 'vertical' ? 'vertical' : undefined}>{children}</div>
    </Chain.Provider>
  );
}

/**
 * One device: its head (grip, on/off, name, collapse, then any `actions`) over its controls. Off dims the controls but
 * keeps them editable, as a bypassed device does. Collapsed shows the head alone. As in Live (12 manual, 23.1 and
 * 23.2), a double-click on the title folds or opens it, and with `onRemove` the title can be chosen (clicked or
 * tabbed to) and Delete or Backspace takes the device out. A right-click on the title (or the Menu key on it) lists
 * what can be done to the device: fold, the edits, remove (Live's device context menu).
 */
export type DeviceEdit = 'copy' | 'cut' | 'paste' | 'duplicate' | 'group' | 'ungroup';
const EDIT_KEYS: Record<string, DeviceEdit | undefined> = { c: 'copy', x: 'cut', v: 'paste', d: 'duplicate', g: 'group' };

export function DeviceFrame({ title, help, index, on, onToggle, collapsed, onCollapse, onRemove, onCompare, onEdit, lead, actions, meter, proposed, children, className }: {
  title: string;
  /** What the device does, in a sentence: the info corner (`InfoCorner`) shows it with the title's keys. */
  help?: string;
  /** Where it is in its chain, from 0. */
  index: number;
  on: boolean;
  onToggle: (on: boolean) => void;
  collapsed?: boolean;
  onCollapse?: (collapsed: boolean) => void;
  /** Takes the device out of its chain: Delete or Backspace on its chosen title. */
  onRemove?: () => void;
  /** Switches its A/B state: P on its chosen title (Live 12, 23.2.2). */
  onCompare?: () => void;
  /** Ctrl+C, Ctrl+X, Ctrl+V and Ctrl+D on the chosen title: copy, cut, paste after it, duplicate; Ctrl+G groups it into a
   *  stack and Ctrl+Shift+G ungroups one (Live 12 manual, 25.2). */
  onEdit?: (action: DeviceEdit) => void;
  /** A level meter just after it, in the gap to the next device (its chain's `meter` when it has none). */
  meter?: ReactNode;
  /** A control right after the title, such as the quiet Select that changes an instrument, so it stays in view on a wide device. */
  lead?: ReactNode;
  /** Small controls at the head's end (a preset menu, a ⋯). */
  actions?: ReactNode;
  /** Mobius added or changed it and it waits for Keep: a dashed Mobius edge. */
  proposed?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const chain = useContext(Chain);
  const [dragging, setDragging] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const entries: MenuEntry[] = [
    ...(onCollapse ? [{ label: collapsed ? 'Show' : 'Fold', keys: 'Enter', run: () => onCollapse(!collapsed) }] : []),
    ...(onEdit ? ([['copy', 'Copy', 'Ctrl+C'], ['cut', 'Cut', 'Ctrl+X'], ['paste', 'Paste after it', 'Ctrl+V'], ['duplicate', 'Duplicate', 'Ctrl+D'], ['group', 'Group into a stack', 'Ctrl+G']] as const)
      .map(([action, label, keys], i): MenuEntry => ({ label, keys, separated: i === 0 && !!onCollapse, run: () => onEdit(action) })) : []),
    ...(onCompare ? [{ label: 'Switch A/B', keys: 'P', separated: true, run: onCompare }] : []),
    ...(onRemove ? [{ label: `Remove ${title}`, keys: 'Delete', danger: true, separated: true, run: onRemove }] : []),
  ];
  const hints = [chain?.dragOut && `Drag ${title} by its title onto another track to move it there (Ctrl copies)`, onCollapse && 'Double-click to fold', onRemove && 'Delete to remove', onEdit && 'Ctrl+C copies, Ctrl+X cuts, Ctrl+V pastes after it, Ctrl+D duplicates', entries.length > 0 && 'Right-click for more'].filter(Boolean).join('. ');
  const target = useRef(index);
  // Where the pointer would drop it: past the middle of a neighbour (across, or down in a stacked chain) moves it there.
  const slot = (x: number, y: number) => {
    const row = chain?.row();
    if (!row) return index;
    const items = Array.from(row.children) as HTMLElement[];
    const boxes = items.map((el) => el.getBoundingClientRect());
    // A tall panel stacks devices in columns, one column after the other.
    const columns = !chain?.vertical && boxes.some((b, i) => i > 0 && Math.abs(b.left - boxes[i - 1]!.left) < 1);
    let to = 0;
    boxes.forEach((box, i) => {
      const under = y > box.top + box.height / 2;
      const past = chain?.vertical ? under : columns ? x > box.right || (x >= box.left && under) : x > box.left + box.width / 2;
      if (i !== index && past) to = i < index ? i + 1 : i;
    });
    return clamp(to, 0, items.length - 1);
  };
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (!chain || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    target.current = index;
    setDragging(true);
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => { if (dragging) target.current = slot(e.clientX, e.clientY); };
  const up = () => {
    if (!dragging) return;
    setDragging(false);
    if (chain && target.current !== index) chain.move(index, target.current);
  };
  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!chain) return;
    const by = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? chain.count - 1 : index + by;
    if ((by || e.key === 'Home' || e.key === 'End') && to !== index && to >= 0 && to < chain.count) {
      e.preventDefault();
      chain.move(index, to);
      // Keep the grip in hand once the device has moved.
      afterPaint(() => chain.row()?.children[to]?.querySelector<HTMLButtonElement>('.ui-device-grip')?.focus());
    }
  };
  return (
    <section
      className={className ? `ui-device ${className}` : 'ui-device'}
      role="listitem"
      aria-label={title}
      data-off={!on || undefined}
      data-collapsed={collapsed || undefined}
      data-dragging={dragging || undefined}
      data-proposed={proposed || undefined}
    >
      <header className="ui-device-head">
        {chain && (
          <button
            type="button"
            className="ui-device-grip"
            aria-label={`Move ${title}`}
            title={`Drag, or use the arrow keys, to move ${title} along the chain`}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={() => setDragging(false)}
            onKeyDown={key}
          >
            <svg viewBox="0 0 8 14" aria-hidden="true"><circle cx="2" cy="3" r="1" /><circle cx="6" cy="3" r="1" /><circle cx="2" cy="7" r="1" /><circle cx="6" cy="7" r="1" /><circle cx="2" cy="11" r="1" /><circle cx="6" cy="11" r="1" /></svg>
          </button>
        )}
        <Switch label={`${title} on`} hideLabel checked={on} onChange={onToggle} />
        <h3
          className="ui-device-title"
          {...(chain?.dragOut ? { draggable: true, 'data-draggable': true, onDragStart: (e: DragEvent<HTMLHeadingElement>) => chain.dragOut?.(index, e) } : {})}
          {...(onRemove || onCollapse ? { tabIndex: 0 } : {})}
          title={hints || undefined}
          data-info={title}
          data-help={[help, hints].filter(Boolean).join('. ') || undefined}
          onDoubleClick={onCollapse ? () => onCollapse(!collapsed) : undefined}
          onContextMenu={entries.length ? (e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); } : undefined}
          onKeyDown={(e) => {
            if (entries.length && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) { e.preventDefault(); const b = e.currentTarget.getBoundingClientRect(); setMenu({ x: b.left, y: b.bottom }); }
            else if (onRemove && (e.key === 'Delete' || e.key === 'Backspace') && !e.repeat) { e.preventDefault(); onRemove(); }
            else if (onCollapse && e.key === 'Enter') { e.preventDefault(); onCollapse(!collapsed); }
            else if (onEdit && (e.ctrlKey || e.metaKey) && !e.altKey && e.shiftKey && e.key.toLowerCase() === 'g') { e.preventDefault(); e.stopPropagation(); onEdit('ungroup'); }
            else if (onEdit && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && EDIT_KEYS[e.key.toLowerCase()]) { e.preventDefault(); e.stopPropagation(); onEdit(EDIT_KEYS[e.key.toLowerCase()]!); }
            else if (onCompare && (e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); onCompare(); }
          }}
        >{title}</h3>
        {lead && <span className="ui-device-lead">{lead}</span>}
        {actions && <span className="ui-device-actions">{actions}</span>}
        {onCollapse && (
          <button type="button" className="ui-device-fold" aria-expanded={!collapsed} aria-label={collapsed ? `Show ${title}` : `Fold ${title}`} title={collapsed ? 'Show' : 'Fold'} onClick={() => onCollapse(!collapsed)}>
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d={collapsed ? 'M4.5 3 7.5 6l-3 3' : 'M3 4.5 6 7.5l3-3'} /></svg>
          </button>
        )}
      </header>
      {!collapsed && <div className="ui-device-body">{children}</div>}
      {meter ?? chain?.meter?.(index)}
      {menu && <PointMenu x={menu.x} y={menu.y} label={title} entries={entries} onClose={() => setMenu(null)} />}
    </section>
  );
}

/* --------------------------------------------------------------------------------------------------------------- EQ */

export type EqType = 'lowshelf' | 'peak' | 'highshelf';
export interface EqBand { type: EqType; freq: number; gain: number; q: number; on?: boolean }

const EQ_MIN = 20, EQ_MAX = 20000, EQ_DB = 18, Q_MIN = 0.3, Q_MAX = 12, RATE = 48000;
export const EQ_TYPE_NAMES: Record<EqType, string> = { lowshelf: 'Low shelf', peak: 'Bell', highshelf: 'High shelf' };

/** A band's level in dB at `hz`: the RBJ cookbook biquad at 48 kHz, as Web Audio's BiquadFilter draws it. */
export function bandLevel(band: EqBand, hz: number): number {
  if (band.on === false) return 0;
  const A = Math.pow(10, band.gain / 40);
  const w0 = (2 * Math.PI * band.freq) / RATE;
  const cos = Math.cos(w0), alpha = Math.sin(w0) / (2 * band.q), root = 2 * Math.sqrt(A) * alpha;
  let b: [number, number, number], a: [number, number, number];
  if (band.type === 'peak') {
    b = [1 + alpha * A, -2 * cos, 1 - alpha * A];
    a = [1 + alpha / A, -2 * cos, 1 - alpha / A];
  } else if (band.type === 'lowshelf') {
    b = [A * (A + 1 - (A - 1) * cos + root), 2 * A * (A - 1 - (A + 1) * cos), A * (A + 1 - (A - 1) * cos - root)];
    a = [A + 1 + (A - 1) * cos + root, -2 * (A - 1 + (A + 1) * cos), A + 1 + (A - 1) * cos - root];
  } else {
    b = [A * (A + 1 + (A - 1) * cos + root), -2 * A * (A - 1 + (A + 1) * cos), A * (A + 1 + (A - 1) * cos - root)];
    a = [A + 1 - (A - 1) * cos + root, 2 * (A - 1 - (A + 1) * cos), A + 1 - (A - 1) * cos - root];
  }
  const w = (2 * Math.PI * hz) / RATE;
  const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const re = (k: number[]) => k[0]! + k[1]! * c1 + k[2]! * c2, im = (k: number[]) => -(k[1]! * s1 + k[2]! * s2);
  const mag = Math.hypot(re(b), im(b)) / Math.hypot(re(a), im(a));
  return 20 * Math.log10(mag);
}
/** The whole EQ's level in dB at `hz`: the bands add in dB. */
export const eqLevel = (bands: readonly EqBand[], hz: number) => bands.reduce((sum, band) => sum + bandLevel(band, hz), 0);

const gainY = (db: number) => clamp((db + EQ_DB) / (2 * EQ_DB), 0, 1);
const signed = (db: number) => `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db).toFixed(1)} dB`;

/**
 * An equaliser's curve across 20 Hz to 20 kHz (log) and ±18 dB, with a numbered dot per band. Drag a dot: across is
 * frequency, up is gain. The wheel over a dot, or Alt+drag, sets its Q (how wide a bell is, how steep a shelf). On a
 * focused dot: Left and Right move frequency a twelfth of an octave, Up and Down move gain half a dB (Shift: half an
 * octave, 3 dB), Alt+Up and Alt+Down set Q. Two quick presses on a dot, or Home, put it back to `reset`. The chosen
 * band's own shape shows under the whole curve, and every band's values read underneath.
 */
export function EqGraph({ label = 'EQ', bands, onChange: change, onCommit, reset, proposed, disabled, className }: {
  label?: string;
  bands: readonly EqBand[];
  onChange: (index: number, band: EqBand) => void;
  /** Called once a drag is let go. */
  onCommit?: (index: number, band: EqBand) => void;
  reset?: readonly EqBand[];
  /** Per band, the settings Mobius moved that nobody has kept yet: they read in Mobius's colour, the band's dot and the curve dashed. */
  proposed?: readonly (Partial<Record<'freq' | 'gain' | 'q', boolean>> | undefined)[];
  disabled?: boolean;
  className?: string;
}) {
  const [chosen, setChosen] = useState(0);
  // Every band's frequency (in octaves), gain and Q glide together when they change from outside.
  const own = useRef<readonly number[] | null>(null);
  const flat = (list: readonly EqBand[]) => list.flatMap((b) => [Math.log(b.freq), b.gain, b.q]);
  const onChange = (i: number, band: EqBand) => { own.current = flat(bands.map((b, j) => (j === i ? band : b))); change(i, band); };
  const g = useGlideMany(flat(bands), own);
  const drawnBands = bands.map((b, i) => ({ ...b, freq: Math.exp(g[i * 3]!), gain: g[i * 3 + 1]!, q: g[i * 3 + 2]! }));
  const bandProposed = (i: number) => { const x = proposed?.[i]; return !!x && !!(x.freq || x.gain || x.q); };
  const anyProposed = bands.some((_, i) => bandProposed(i));
  const alt = useRef<{ y: number; q: number } | null>(null);
  const tidy = (b: EqBand): EqBand => ({
    ...b,
    freq: Math.round(clamp(b.freq, EQ_MIN, EQ_MAX)),
    gain: Math.round(clamp(b.gain, -EQ_DB, EQ_DB) * 10) / 10,
    q: Math.round(clamp(b.q, Q_MIN, Q_MAX) * 100) / 100,
  });
  const set = (i: number, patch: Partial<EqBand>) => onChange(i, tidy({ ...bands[i]!, ...patch }));
  const back = (i: number) => { const r = reset?.[i]; if (r) { onChange(i, r); onCommit?.(i, r); } };
  const index = (key: string) => Number(key.slice(1));
  const { held, grab, surfaceProps } = useGraphDrag<`b${number}`>((key, x, y, e) => {
    const i = index(key);
    setChosen(i);
    if (e.altKey) {
      alt.current ??= { y, q: bands[i]!.q };
      set(i, { q: alt.current.q * Math.pow(2, (y - alt.current.y) * 6) });
      return;
    }
    alt.current = null;
    // A shelf's dot sits halfway up its step (where it crosses its corner), so its gain is twice the dot's height.
    const db = y * 2 * EQ_DB - EQ_DB;
    set(i, { freq: fromPosition(x, EQ_MIN, EQ_MAX, 'log'), gain: bands[i]!.type === 'peak' ? db : db * 2 });
  }, () => { alt.current = null; if (held) onCommit?.(index(held), bands[index(held)]!); }, (key) => back(index(key)));
  const key = (k: `b${number}`, e: KeyboardEvent<HTMLSpanElement>) => {
    const i = index(k), b = bands[i]!, by = ARROW[e.key];
    setChosen(i);
    if (by && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); set(i, { q: b.q * Math.pow(2, by / (e.shiftKey ? 2 : 6)) }); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); set(i, { freq: logNudge(b.freq, by!, e.shiftKey ? 1 / 2 : 1 / 12, 1) }); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); set(i, { gain: b.gain + by! * (e.shiftKey ? 3 : 0.5) }); }
    else if (e.key === 'Home') { e.preventDefault(); back(i); }
  };
  const wheel = (k: `b${number}`, e: WheelEvent<HTMLSpanElement>) => {
    const i = index(k);
    setChosen(i);
    set(i, { q: bands[i]!.q * Math.pow(2, (e.deltaY < 0 ? 1 : -1) / 6) });
  };
  const curve = (level: (hz: number) => number) => {
    const pts: string[] = [];
    for (let s = 0; s <= 120; s++) {
      const x = s / 120;
      pts.push(`${(x * 100).toFixed(2)} ${(100 - gainY(level(fromPosition(x, EQ_MIN, EQ_MAX, 'log'))) * 100).toFixed(2)}`);
    }
    return `M ${pts.join(' L ')}`;
  };
  const whole = curve((hz) => eqLevel(drawnBands, hz));
  const one = drawnBands[chosen] ? curve((hz) => bandLevel(drawnBands[chosen]!, hz)) : '';
  const handles: Handle<`b${number}`>[] = bands.map((b, i) => {
    const d = drawnBands[i]!;
    return {
      key: `b${i}`, x: toPosition(d.freq, EQ_MIN, EQ_MAX, 'log'), y: gainY(b.type === 'peak' || b.on === false ? d.gain : d.gain / 2),
      label: `Band ${i + 1}, ${EQ_TYPE_NAMES[b.type]}`, text: `${hertzLabel(b.freq)}, ${signed(b.gain)}, Q ${b.q.toFixed(2)}${b.on === false ? ', off' : ''}`,
      now: b.freq, min: EQ_MIN, max: EQ_MAX, mark: String(i + 1), proposed: bandProposed(i),
    };
  });
  const zero = 100 - gainY(0) * 100;
  const changed = (i: number) => { const r = reset?.[i], b = bands[i]!; return !!r && (r.freq !== b.freq || r.gain !== b.gain || r.q !== b.q); };
  return (
    <div className={className ? `ui-graph ui-eq ${className}` : 'ui-graph ui-eq'} role="group" aria-label={label} data-proposed={anyProposed || undefined} data-disabled={disabled || undefined}>
      <div className="ui-graph-surface" data-held={held || undefined}>
        <div className="ui-graph-plot" {...surfaceProps}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {[100, 1000, 10000].map((f) => { const x = toPosition(f, EQ_MIN, EQ_MAX, 'log') * 100; return <line key={f} className="ui-graph-guide" x1={x} y1={0} x2={x} y2={100} />; })}
            {[-12, -6, 6, 12].map((db) => { const y = 100 - gainY(db) * 100; return <line key={db} className="ui-graph-guide" data-faint x1={0} y1={y} x2={100} y2={y} />; })}
            <line className="ui-graph-guide" x1={0} y1={zero} x2={100} y2={zero} />
            {one && <path className="ui-graph-line" data-ghost d={one} />}
            <path className="ui-graph-area" d={`${whole} L 100 ${zero} L 0 ${zero} Z`} />
            <path className="ui-graph-line" d={whole} />
          </svg>
          {[12, 0, -12].map((db) => <span key={db} className="ui-graph-axis" data-axis="y" aria-hidden="true" style={{ top: `${100 - gainY(db) * 100}%` }}>{db > 0 ? `+${db}` : db < 0 ? `−${-db}` : '0'}</span>)}
          {[[100, '100'], [1000, '1k'], [10000, '10k']].map(([f, t]) => <span key={t} className="ui-graph-axis" data-axis="x" aria-hidden="true" style={{ left: `${toPosition(f as number, EQ_MIN, EQ_MAX, 'log') * 100}%` }}>{t}</span>)}
          {handles.map((h, i) => (
            <HandleDot key={h.key} h={h} held={held} grab={grab} onKey={key} onWheel={wheel} selected={i === chosen} disabled={disabled} />
          ))}
        </div>
      </div>
      <dl className="ui-graph-readout ui-eq-readout">
        {drawnBands.map((b, i) => (
          <div key={i} data-changed={changed(i) || undefined} data-chosen={i === chosen || undefined} data-off={b.on === false || undefined}>
            <dt>{i + 1} · {EQ_TYPE_NAMES[b.type]}</dt>
            <dd data-proposed={proposed?.[i]?.freq || undefined}>{hertzLabel(Math.round(b.freq))}</dd>
            <dd data-proposed={proposed?.[i]?.gain || undefined}>{signed(b.gain)}</dd>
            <dd data-proposed={proposed?.[i]?.q || undefined}>Q {b.q.toFixed(2)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
