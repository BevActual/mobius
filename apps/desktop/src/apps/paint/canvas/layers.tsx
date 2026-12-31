// The layers panel.
import { createPortal } from 'react-dom';
import { useState, type DragEvent, useRef, useEffect } from 'react';
import { type ContextMenuItem, contextEntries, ContextMenu } from '../../../common/basics/ContextMenu';
import { Menu, Slider, Button, Select, Checkbox } from '../../../ui';
import { roomIn, BLENDS } from '../paint-doc';
import { groupSpan } from '../paint-groups';
import { type LayerStyle, SHADOW, STROKE_SIZE } from '../paint-style';
import { ONION_TINT } from '../paint-animation';
import { isPlainAdjust, plainAdjust, ADJUST_SLIDERS } from '../paint-adjust';
import { blankCanvas, type PaintState, type PaintLayer } from '../usePaint';
import { Icon, PLUS, EYE, EYE_SHUT, FOLDER, NameField, ADJUST, readBrushState, BRUSH_KEY } from './parts';


/** A frame shown faint as onion skin: tinted red (earlier) or green (later), kept while the pixels hold. */
export const tints = new WeakMap<HTMLCanvasElement, { stamp: number; side: number; canvas: HTMLCanvasElement }>();
export function tinted(c: HTMLCanvasElement, side: -1 | 1, stamp: number): HTMLCanvasElement {
  const kept = tints.get(c);
  if (kept && kept.stamp === stamp && kept.side === side) return kept.canvas;
  const out = blankCanvas(c.width, c.height);
  const g = out.getContext('2d')!;
  g.drawImage(c, 0, 0);
  const [r, gr, b] = ONION_TINT[side];
  g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(${r},${gr},${b},0.75)`; g.fillRect(0, 0, c.width, c.height);
  tints.set(c, { stamp, side, canvas: out });
  return out;
}

/** A row of the layer list: a layer, or a group's own. */
export type StackRow = { layer: string } | { group: string };
/** The layers, top first: the one painted on is marked; each can be hidden, renamed, moved and blended. */
export function LayersPanel({ paint, card }: { paint: PaintState; /** As the small card over the picture (the Desk on): the list, with the chosen layer's settings behind one press, and a way to keep it in its column. */ card?: { onKeep: () => void } }) {
  /** The card's settings: asked for, and the adjustment layer they were put away for. */
  const [settings, setSettings] = useState(false);
  const [away, setAway] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const layer = paint.layers.find((l) => l.id === paint.current) ?? null;
  /** The row being dragged, and where it would land. */
  const [moving, setMoving] = useState<{ what: StackRow; target?: StackRow; place?: 'above' | 'below' } | null>(null);
  if (!paint.open) return <p className="paint-layers-empty">Open a picture to see its layers.</p>;
  const full = !roomIn(paint.layers);
  // A group picked in the list (its row, not a layer): its actions are for the whole group and its settings show below.
  const group = picked ? paint.layers.find((l) => l.group?.id === picked)?.group ?? null : null;
  const pickLayer = (id: string) => { setPicked(null); paint.setCurrent(id); paint.setEditMask(false); };
  /** What can be done to a layer, or to a group (`group:` and its id). */
  const entriesOf = (id: string): ContextMenuItem[] => {
    if (id.startsWith('group:')) {
      const gid = id.slice(6), g = paint.layers.find((l) => l.group?.id === gid)?.group, span = groupSpan(paint.layers, gid);
      return g && span ? [
        { action: 'rename', label: 'Rename', run: () => setRenaming(id) },
        { label: g.visible ? 'Hide group' : 'Show group', run: () => paint.setGroup(gid, { visible: !g.visible }) },
        { label: g.closed ? 'Unfold' : 'Fold', run: () => paint.setGroup(gid, { closed: !g.closed }) },
        { label: 'Move up', separated: true, disabled: span[0] <= 0, run: () => paint.moveGroup(gid, -1) },
        { label: 'Move down', disabled: span[1] >= paint.layers.length - 1, run: () => paint.moveGroup(gid, 1) },
        { label: 'Ungroup', separated: true, run: () => { paint.ungroup(gid); setPicked(null); } },
      ] : [];
    }
    const l = paint.layers.find((x) => x.id === id);
    if (!l) return [];
    const at = paint.layers.indexOf(l), last = paint.layers.length - 1;
    // At its group's edge a step takes the layer out of the group.
    const out = (by: -1 | 1) => (l.group && paint.layers[at + by]?.group?.id !== l.group.id ? `, out of ${l.group.name}` : '');
    return [
      { action: 'rename', label: 'Rename', run: () => setRenaming(id) },
      { action: 'duplicate', label: 'Duplicate', keys: paint.selection ? undefined : 'Ctrl+J', disabled: full, run: () => paint.duplicateLayer(id) },
      { label: `Move up${out(-1)}`, separated: true, disabled: at <= 0 && !l.group, run: () => paint.moveLayer(id, -1) },
      { label: `Move down${out(1)}`, disabled: at >= last && !l.group, run: () => paint.moveLayer(id, 1) },
      l.group ? { label: `Ungroup ${l.group.name}`, run: () => paint.ungroup(l.group!.id) } : { label: 'Put in a new group', keys: 'Ctrl+G', run: () => paint.groupLayer(id) },
      ...(l.mask ? [
        { label: l.maskOff ? 'Turn mask on' : 'Turn mask off', separated: true, run: () => paint.setLayer(id, { maskOff: !l.maskOff }) },
        { label: 'Apply mask', run: () => paint.deleteMask(id, true) },
        { label: 'Delete mask', run: () => paint.deleteMask(id, false) },
      ] : [
        { label: 'Add mask', separated: true, run: () => paint.addMask(id) },
        ...(paint.selection ? [{ label: 'Mask from selection', run: () => paint.addMask(id, paint.selection!.mask) }] : []),
      ]),
      { label: l.clip ? 'Release clipping mask' : 'Clip to layer below', keys: 'Ctrl+Alt+G', disabled: at >= last, run: () => paint.setLayer(id, { clip: !l.clip }) },
      ...(l.text ? [{ label: 'Turn into pixels', separated: true, run: () => paint.rasterize(id) }] : []),
      ...(l.adjust ? [{ label: 'Reset adjustment', separated: true, disabled: isPlainAdjust(l.adjust), run: () => paint.setLayer(id, { adjust: plainAdjust() }) }] : []),
      { label: l.reference ? 'Stop using as reference' : 'Use as reference layer', separated: true, run: () => paint.setReference(id) },
      { label: l.locked ? 'Unlock' : 'Lock', run: () => paint.setLayer(id, { locked: !l.locked }) },
      { action: 'delete', label: 'Delete', danger: true, separated: true, disabled: last <= 0, run: () => paint.deleteLayer(id) },
    ];
  };
  const same = (a: StackRow | undefined, b: StackRow) => !!a && ('layer' in a ? 'layer' in b && a.layer === b.layer : 'group' in b && a.group === b.group);
  /** Dragging a row to another place in the stack. */
  const drags = (row: StackRow, name: string, still: boolean) => ({
    draggable: !still,
    'data-drop': moving && same(moving.target, row) ? moving.place : undefined,
    onDragStart: (e: DragEvent) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', name); setMoving({ what: row }); },
    onDragEnd: () => setMoving(null),
    onDragOver: (e: DragEvent) => {
      if (!moving) return;
      e.preventDefault(); e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect(), place = e.clientY < r.top + r.height / 2 ? 'above' as const : 'below' as const;
      if (!same(moving.target, row) || moving.place !== place) setMoving({ what: moving.what, target: row, place });
    },
    onDrop: (e: DragEvent) => {
      if (!moving) return;
      e.preventDefault(); e.stopPropagation();
      if (moving.target && moving.place) paint.placeInStack(moving.what, moving.target, moving.place);
      setMoving(null);
    },
  });
  const newAdjust = () => { if (paint.addAdjustLayer(paint.selection?.mask)) paint.setSelection(null); };
  // An adjustment layer is nothing but its settings, so choosing one shows them.
  const adjusting = !group && layer?.adjust ? layer.id : null;
  const open = !card || (adjusting ? away !== adjusting : settings);
  const turnSettings = () => { if (adjusting) setAway(open ? adjusting : null); else setSettings(!open); };
  // What is made here in words; what is done to a layer is in one menu, the same as a right-click on its row.
  const tools = (
    <div className="paint-layer-tools" role="toolbar" aria-label="Layer tools">
      <button type="button" className="strip-btn paint-layer-new" aria-label="New layer" title="New layer (Ctrl+Shift+N)" disabled={full} onClick={paint.addLayer}><Icon d={PLUS} />Layer</button>
      {!card && <button type="button" className="strip-btn paint-layer-new" aria-label="New adjustment layer" title={paint.selection ? 'New adjustment layer, for the selection' : 'New adjustment layer'} disabled={full} onClick={newAdjust}><Icon d={PLUS} />Adjustment</button>}
      <Menu label={group ? 'Group actions' : 'Layer actions'} align="end" entries={[...(card ? [{ label: 'New adjustment layer', disabled: full, run: newAdjust }] : []), ...contextEntries(entriesOf(group ? `group:${group.id}` : layer?.id ?? '')).map((e, n) => (card && n === 0 ? { ...e, separated: true } : e))]}
        trigger={<button type="button" className="strip-btn paint-layer-more" aria-label={group ? 'Group actions' : 'Layer actions'} title={group ? `More for ${group.name}` : layer ? `More for ${layer.name}` : 'Choose a layer first'} disabled={!group && !layer}><Icon d="M5 10h.01M10 10h.01M15 10h.01" /></button>} />
      {card && <>
        <button type="button" className="strip-btn" aria-label="Layer settings" title="Opacity, blending and styles" aria-pressed={open} disabled={!group && !layer} onClick={turnSettings}><Icon d="M3.5 6.5h7M14.500 6.500h2M12.500 4.500v4M3.500 13.500h2M9.500 13.500h7M7.500 11.500v4" /></button>
        <button type="button" className="strip-btn" aria-label="Keep open at the side" title="Keep open at the side" onClick={card.onKeep}><Icon d="M5.500 4.500h9a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM12 4.500v11" /></button>
      </>}
    </div>
  );
  return (
    <div className="paint-layers" data-card={card ? true : undefined}>
      {!card && tools}
      <ul className="paint-layer-list" role="listbox" aria-label="Layers">
        {paint.layers.map((l, i) => {
          const g = l.group;
          const head = g && paint.layers[i - 1]?.group?.id !== g.id ? (
            <li key={`group-${g.id}`} role="option" aria-selected={picked === g.id} aria-label={`Group ${g.name}`} className="paint-group" data-hidden={!g.visible || undefined} {...drags({ group: g.id }, g.name, renaming === `group:${g.id}`)}
              onClick={() => setPicked(g.id)} onDoubleClick={() => setRenaming(`group:${g.id}`)}
              onContextMenu={(e) => { e.preventDefault(); setPicked(g.id); setMenu({ id: `group:${g.id}`, x: e.clientX, y: e.clientY }); }}>
              <button type="button" className="paint-group-fold" aria-label={g.closed ? `Unfold ${g.name}` : `Fold ${g.name}`} aria-expanded={!g.closed} onClick={(e) => { e.stopPropagation(); paint.setGroup(g.id, { closed: !g.closed }); }}>
                <Icon d={g.closed ? 'M8 5.5l4.5 4.5L8 14.5' : 'M5.5 8l4.5 4.5L14.5 8'} />
              </button>
              <button type="button" className="paint-eye" aria-label={g.visible ? `Hide group ${g.name}` : `Show group ${g.name}`} aria-pressed={!g.visible} title={g.visible ? 'Hide the group' : 'Show the group'}
                onClick={(e) => { e.stopPropagation(); paint.setGroup(g.id, { visible: !g.visible }); }}>
                <Icon d={g.visible ? EYE : EYE_SHUT} />
              </button>
              <span className="paint-group-icon" aria-hidden="true"><Icon d={FOLDER} /></span>
              {renaming === `group:${g.id}` ? <NameField label="Group name" value={g.name} onDone={(n) => { setRenaming(null); if (n) paint.setGroup(g.id, { name: n.slice(0, 120) }); }} /> : <span className="paint-layer-name">{g.name}</span>}
              {g.opacity < 1 && <span className="paint-layer-blend">{Math.round(g.opacity * 100)}%</span>}
            </li>
          ) : null;
          if (g?.closed) return head;
          return [head, (
          <li key={l.id} role="option" aria-selected={!picked && l.id === paint.current} className="paint-layer" data-hidden={!l.visible || undefined} data-in-group={g ? true : undefined} data-group-hidden={g && !g.visible ? true : undefined} data-clip={l.clip || undefined} data-proposed={l.proposed ? true : undefined} title={l.proposed ? 'Added by Mobius: keep or discard it below the picture' : undefined}
            {...drags({ layer: l.id }, l.name, renaming === l.id)}
            onClick={() => pickLayer(l.id)} onDoubleClick={() => setRenaming(l.id)}
            onContextMenu={(e) => { e.preventDefault(); pickLayer(l.id); setMenu({ id: l.id, x: e.clientX, y: e.clientY }); }}>
            <button type="button" className="paint-eye" aria-label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`} aria-pressed={!l.visible} title={l.visible ? 'Hide' : 'Show'}
              onClick={(e) => { e.stopPropagation(); paint.setLayer(l.id, { visible: !l.visible }); }}>
              <Icon d={l.visible ? EYE : EYE_SHUT} />
            </button>
            {l.clip && <span className="paint-layer-clip" title="Clipped to the layer below"><Icon d="M5 5h6.5a2 2 0 0 1 2 2v8.5M10.5 12.5l3 3 3-3" /></span>}
            {l.adjust
              ? <span className="paint-layer-adjust" title="An adjustment layer: it changes the layers below"><Icon d={ADJUST} /></span>
              : <LayerThumb layer={l} version={paint.version} width={paint.open!.width} height={paint.open!.height} target={!!l.mask && l.id === paint.current && !paint.editMask} />}
            {l.mask && (
              <button type="button" className="paint-mask-thumb" aria-label={`Paint on ${l.name}'s mask`} aria-pressed={l.id === paint.current && (paint.editMask || !!l.adjust)} data-off={l.maskOff || undefined}
                title={l.maskOff ? 'Mask (turned off)' : 'Mask: the brush hides, the eraser shows'} onClick={(e) => { e.stopPropagation(); paint.setCurrent(l.id); paint.setEditMask(true); }}>
                <LayerThumb layer={{ ...l, canvas: l.mask }} version={paint.version} width={paint.open!.width} height={paint.open!.height} mask />
              </button>
            )}
            {renaming === l.id ? <NameField label="Layer name" value={l.name} onDone={(n) => { setRenaming(null); if (n) paint.setLayer(l.id, { name: n.slice(0, 120) }); }} /> : <span className="paint-layer-name">{l.name}</span>}
            {l.text && <span className="paint-layer-lock" title="A text layer: edit it with the Text tool">Text</span>}
            {l.reference && <span className="paint-layer-lock" title="The reference layer: the paint bucket and magic wand read its lines">Reference</span>}
            {l.locked && <span className="paint-layer-lock" title="Locked">Locked</span>}
            {l.blend !== 'source-over' && <span className="paint-layer-blend">{BLENDS.find((b) => b.value === l.blend)?.label}</span>}
          </li>
          )];
        })}
      </ul>
      {open && group && (
        <div className="paint-layer-props" role="group" aria-label="Group">
          <Slider label="Group opacity" min={0} max={100} value={Math.round(group.opacity * 100)} format={(v) => `${Math.round(v)}%`} onChange={(v) => paint.setGroup(group.id, { opacity: v / 100 })} />
          <Button kind="quiet" onClick={() => { paint.ungroup(group.id); setPicked(null); }}>Ungroup</Button>
        </div>
      )}
      {open && layer && !group && (
        <div className="paint-layer-props">
          {layer.adjust && (
            <div className="paint-adjust" role="group" aria-label="Adjustment">
              {ADJUST_SLIDERS.map(({ key, label }) => (
                <Slider key={key} label={label} min={-100} max={100} value={layer.adjust![key]} format={(v) => `${v > 0 ? '+' : ''}${Math.round(v)}`} reset={0}
                  onChange={(v) => paint.setLayer(layer.id, { adjust: { ...layer.adjust!, [key]: Math.round(v) } })} />
              ))}
            </div>
          )}
          <Slider label="Opacity" min={0} max={100} value={Math.round(layer.opacity * 100)} format={(v) => `${Math.round(v)}%`} onChange={(v) => paint.setLayer(layer.id, { opacity: v / 100 })} />
          {!layer.adjust && <Select label="Blend" value={layer.blend} choices={BLENDS.map((b) => ({ value: b.value, label: b.label }))} onChange={(v: GlobalCompositeOperation) => paint.setLayer(layer.id, { blend: v })} />}
          {!layer.adjust && (() => {
            // Layer styles: a drop shadow and an outline, each turned on with its defaults and tuned below.
            const st = layer.style ?? {};
            // The brush's colour as last kept (the toolbar's own state lives with the picture).
            const brush = { color: (() => { try { return readBrushState(JSON.parse(window.localStorage.getItem(BRUSH_KEY) ?? '{}')).color; } catch { return '#1f2430'; } })() };
            const put = (next: LayerStyle) => paint.setLayer(layer.id, { style: next.shadow || next.stroke ? next : null });
            return (
              <div className="paint-style" role="group" aria-label="Layer style">
                <Checkbox label="Drop shadow" checked={!!st.shadow} onChange={(on) => put({ ...st, shadow: on ? { ...SHADOW } : null })} />
                {st.shadow && (
                  <>
                    <Slider label="Distance" min={0} max={100} value={st.shadow.distance} format={(v) => `${Math.round(v)} px`} reset={SHADOW.distance} onChange={(v) => put({ ...st, shadow: { ...st.shadow!, distance: Math.round(v) } })} />
                    <Slider label="Softness" min={0} max={100} value={st.shadow.blur} format={(v) => `${Math.round(v)} px`} reset={SHADOW.blur} onChange={(v) => put({ ...st, shadow: { ...st.shadow!, blur: Math.round(v) } })} />
                    <Slider label="Darkness" min={0} max={100} value={st.shadow.opacity} format={(v) => `${Math.round(v)}%`} reset={SHADOW.opacity} onChange={(v) => put({ ...st, shadow: { ...st.shadow!, opacity: Math.round(v) } })} />
                  </>
                )}
                <Checkbox label="Outline" checked={!!st.stroke} onChange={(on) => put({ ...st, stroke: on ? { size: STROKE_SIZE, color: brush.color } : null })} />
                {st.stroke && (
                  <>
                    <Slider label="Width" min={1} max={50} value={st.stroke.size} format={(v) => `${Math.round(v)} px`} reset={STROKE_SIZE} onChange={(v) => put({ ...st, stroke: { ...st.stroke!, size: Math.round(v) } })} />
                    <div className="paint-style-colour">
                      <span className="paint-style-swatch" style={{ background: st.stroke.color }} aria-hidden="true" />
                      <span>{st.stroke.color}</span>
                      <Button kind="quiet" disabled={st.stroke.color === brush.color} onClick={() => put({ ...st, stroke: { ...st.stroke!, color: brush.color } })}>Use brush color</Button>
                    </div>
                  </>
                )}
              </div>
            );
          })()}
        </div>
      )}
      {card && tools}
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={menu.id.startsWith('group:') ? 'Group' : 'Layer'} onClose={() => setMenu(null)} items={entriesOf(menu.id)} />,
        document.body,
      )}
    </div>
  );
}

/** A layer, small, on a checkerboard. */
export function LayerThumb({ layer, version, width, height, mask, target }: { layer: PaintLayer; version: number; width: number; height: number; mask?: boolean; target?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const s = Math.min(40 / width, 40 / height);
    c.width = Math.max(1, Math.round(width * s)); c.height = Math.max(1, Math.round(height * s));
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    if (mask) {
      // A mask shows as black (hidden) and white (shown).
      g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
      const w = blankCanvas(c.width, c.height);
      const wg = w.getContext('2d')!;
      wg.drawImage(layer.canvas, 0, 0, c.width, c.height);
      wg.globalCompositeOperation = 'source-in'; wg.fillStyle = '#fff'; wg.fillRect(0, 0, c.width, c.height);
      g.drawImage(w, 0, 0);
      return;
    }
    g.drawImage(layer.canvas, 0, 0, c.width, c.height);
  }, [layer, version, width, height, mask]);
  return <canvas ref={ref} className="paint-layer-thumb" data-target={target || undefined} aria-hidden="true" />;
}
