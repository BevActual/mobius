/** The bar's settings for the tool in hand. */
import { type MenuEntry, Segmented, Select, Slider, Checkbox, Menu } from '../../../ui';
import { zoomWords, BRUSH_SIZES } from '../paint-doc';
import { BrushPicker, ColorPicker } from '../PaintPickers';
import { FONTS, TEXT_SIZES } from '../paint-text';
import { LIQUIFY_MODES, type LiquifyMode } from '../paint-liquify';
import { SHAPE_KINDS } from '../paint-shape';
import { type Tool, OverItem, SHAPES, ALIGNS } from './parts';
import type { WithPaintKeys } from './usePaintKeys';

export function toolSettings(w: WithPaintKeys) {
  const {
    setTool, setPart, holdRef, fit, fill, zoomTo, turnView, angle, view, part, brush, setBrush, tool, setTyping, shape,
    setShape, typing, textStyle, setTextStyle, tolerance, setTolerance, bucketGap, setBucketGap, referenceNote,
    bucketAll, setBucketAll, contiguous, setContiguous, guideRows, guideWords, symmetry, repeats, persp, mark, setMark, liquifyMode,
    setLiquifyMode, size,
  } = w;
  // Picking up a tool goes to the group it is in.
  const hold = (id: Tool) => { setTool(id); setPart((p) => (id === 'select' || id === 'wand' || id === 'move' ? 'select' : id === 'hand' ? p : 'draw')); };
  holdRef.current = hold;
  const zoomRows: MenuEntry[] = [{ label: 'Zoom to fit', keys: 'Ctrl+0', run: fit }, { label: 'Fill the window', run: fill }, { label: 'Actual size', keys: 'Ctrl+1', run: () => zoomTo(1) }, { label: 'Turn canvas left', keys: '4', separated: true, run: () => turnView(-15) }, { label: 'Turn canvas right', keys: '6', run: () => turnView(15) }, { label: 'Straighten canvas', keys: '5', disabled: angle === 0, run: () => turnView(null) }];
  const zoomTools = <>
    <button type="button" className="strip-btn paint-zoom" aria-label="Zoom to fit" title="Zoom to fit (Ctrl+0). Ctrl+1 is actual size." onClick={fit}>{zoomWords(view.zoom)}</button>
    {angle !== 0 && <button type="button" className="strip-btn paint-zoom" aria-label={`Canvas turned ${angle}°: straighten`} title="Straighten the canvas (5). 4 and 6 turn it." onClick={() => turnView(null)}>{`${angle}°`}</button>}
  </>;
  // How the tool in hand works: in the old tool row, and over the picture in the new look.
  const Item = OverItem;
  const setColor = (color: string) => { setBrush({ color }); setTyping((t) => (t ? { ...t, spec: { ...t.spec, color } } : t)); };
  /** What a tool needs beyond the brush, its color and its size. */
  const own = <>
    {tool === 'select' && (
      <Item priority="normal">
        <Segmented label="Selection shape" choices={SHAPES} value={shape} onChange={setShape} />
      </Item>
    )}
    {tool === 'shape' && (
      <Item priority="normal">
        <Segmented label="Shape" choices={SHAPE_KINDS} value={mark.kind} onChange={(kind) => setMark({ kind })} />
        {(mark.kind === 'box' || mark.kind === 'oval') && <Checkbox label="Filled" checked={mark.filled} onChange={(filled) => setMark({ filled })} />}
      </Item>
    )}
    {(tool === 'text' || typing) && (
      <Item priority="normal">
        <Select label="Font" hideLabel value={typing?.spec.font ?? textStyle.font} choices={FONTS.map((f) => ({ value: f.id, label: f.name }))} onChange={(v: string) => setTextStyle({ font: v })} />
        <Slider className="paint-slider" label="Size" min={TEXT_SIZES.min} max={TEXT_SIZES.max} scale="log" value={typing?.spec.size ?? textStyle.size} format={(v) => `${Math.round(v)} px`} onChange={(v) => setTextStyle({ size: Math.round(v) })} />
        <Checkbox label="Bold" checked={typing?.spec.bold ?? textStyle.bold} onChange={(v) => setTextStyle({ bold: v })} />
        <Segmented label="Text alignment" choices={ALIGNS} value={typing?.spec.align ?? textStyle.align} onChange={(v) => setTextStyle({ align: v })} />
      </Item>
    )}
    {tool === 'bucket' && (
      <Item priority="normal">
        <Slider className="paint-slider" label="Tolerance" min={0} max={255} value={tolerance} onChange={(v) => setTolerance(Math.round(v))} reset={32} />
        <Slider className="paint-slider" label="Gap" min={0} max={4} value={bucketGap} format={(v) => `${Math.round(v)} px`} onChange={(v) => setBucketGap(Math.round(v))} reset={1} />
        {referenceNote ?? <Checkbox label="All layers" checked={bucketAll} onChange={setBucketAll} />}
      </Item>
    )}
    {tool === 'wand' && (
      <Item priority="normal">
        <Slider className="paint-slider" label="Tolerance" min={0} max={255} value={tolerance} onChange={(v) => setTolerance(Math.round(v))} reset={32} />
        <Checkbox label="Contiguous" checked={contiguous} onChange={setContiguous} />
        {referenceNote}
      </Item>
    )}
    {tool === 'liquify' && <Item priority="normal">
      <Select label="Liquify" hideLabel value={liquifyMode} choices={LIQUIFY_MODES.map((m) => ({ value: m.id, label: m.name }))} onChange={(v: string) => setLiquifyMode(v as LiquifyMode)} />
    </Item>}
  </>;
  const settings = <>
    <Item priority="keep">
      {!(part === 'select') && <BrushPicker brush={brush} color={brush.color} onChange={(b) => { setBrush(b); if (tool !== 'brush') setTool('brush'); }} />}
      <ColorPicker color={brush.color} recent={brush.recent} onChange={setColor} />
    </Item>
    {own}
    {(tool === 'brush' || tool === 'eraser') && <Item priority="normal" menu={guideRows}>
      <Menu label="Guides" entries={guideRows} trigger={<button type="button" className="paint-brush-trigger" aria-label={`Guides: ${guideWords}`} title="Symmetry, perspective and repeating" data-on={repeats || symmetry !== 'off' || persp.kind !== 'off' || undefined}>{guideWords}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.5 8 10l3.5-3.5" /></svg></button>} />
    </Item>}
    {(tool === 'brush' || tool === 'eraser' || tool === 'smudge' || tool === 'liquify' || tool === 'clone' || tool === 'heal' || tool === 'shape') && <Item priority="normal">
      <Slider className="paint-slider" label="Size" min={BRUSH_SIZES.min} max={BRUSH_SIZES.max} scale="log" value={size} format={(v) => `${Math.round(v)} px`}
        onChange={(v) => (tool === 'eraser' ? setBrush({ eraserSize: Math.round(v) }) : setBrush({ size: Math.round(v) }))} />
    </Item>}
    {(tool === 'brush' || tool === 'eraser' || tool === 'smudge' || tool === 'liquify' || tool === 'clone' || tool === 'heal' || tool === 'gradient' || tool === 'shape') && <Item priority="normal">
      <Slider className="paint-slider" label={tool === 'liquify' ? 'Strength' : 'Opacity'} min={1} max={100} value={brush.opacity} format={(v) => `${Math.round(v)}%`} onChange={(v) => setBrush({ opacity: Math.round(v) })} />
    </Item>}
  </>;
  return {
    hold, zoomRows, zoomTools, settings, setColor,
    // Null when there is nothing to set, so nothing stands at the foot for it.
    ownSettings: typing || ['select', 'text', 'bucket', 'wand', 'liquify', 'shape'].includes(tool) ? own : null,
  };
}

export type WithToolSettings = WithPaintKeys & ReturnType<typeof toolSettings>;
