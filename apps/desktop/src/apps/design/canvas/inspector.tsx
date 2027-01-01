// The inspector's sections: size, fill, border, text, effects, layout and the rest.
import { type Corners, MIN_SIDES, MAX_SIDES } from '../design-shapes';
import { useState, useEffect, type ReactNode } from 'react';
import { Checkbox } from '../../../ui';
import { GradientEditor } from '../DesignGradient';
import { fading } from '../design-gradient';
import { type DesignDoc, type DesignFrame, type DesignNode, resolveColor, type LineEnds, propsOf, variantProps, variantsOf, withOverride, type PropKind, freshPropName, typeOf, FONTS, fontStack, type Gradient, type Paint, type Blend, type Shadow, type NodeType, shadowsOf, BLENDS, type LayoutGrid, type Stretch, type Limits, type Layout, addressOf } from '../design-format';
import type { AlignHow } from '../design-view';
import { type ImageFormat, IMAGE_FORMATS } from '../design-export';
import { layerCss } from '../design-react';
import { Icon, pickFromScreen, ICON, RenameField } from './parts';


/** A layer's CSS, as a developer would write it, to read or copy (Figma's Dev Mode inspect). */
export function InspectSection({ doc, frame, node, onNotice }: { doc: DesignDoc; frame: DesignFrame; node: DesignNode; onNotice: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const css = open ? layerCss(doc, frame, node.id) : null;
  return (
    <Section title="Code" add={open ? undefined : { label: 'Show CSS', run: () => setOpen(true) }}>
      {!open ? null : css === null ? <p className="design-hint">This layer is drawn as part of its group.</p> : (
        <>
          <pre className="design-code" aria-label="CSS">{css}</pre>
          <div className="design-row">
            <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(css).then(() => onNotice(`Copied the CSS of ${node.name}`), () => onNotice('The CSS could not be copied.'))}>Copy CSS</button>
            <button type="button" className="btn" onClick={() => setOpen(false)}>Hide</button>
          </div>
        </>
      )}
    </Section>
  );
}

export function Field({ label, value, onChange, min, step = 1, wide, short }: { label: string; value: number; onChange: (n: number) => void; min?: number; step?: number; wide?: boolean; /** Shown in place of the label where room is short; the label stays its name. */ short?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const done = () => { const n = Number(text); if (Number.isFinite(n) && text.trim() !== '') onChange(min !== undefined ? Math.max(min, n) : n); else setText(String(value)); };
  return (
    <label className="design-field" data-wide={wide || undefined} title={short ? label : undefined}>
      <span>{short ?? label}</span>
      <input aria-label={label} inputMode="decimal" value={text} step={step} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') { done(); (e.target as HTMLInputElement).blur(); } }} />
    </label>
  );
}

export const CORNER_NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left'] as const;
export const CORNER_SHORT = ['TL', 'TR', 'BR', 'BL'] as const;
/** A rectangle's corners: one radius, or each on its own once "Each corner" is on (as Figma's independent corners). */
export function CornerFields({ node, onCorners }: { node: DesignNode; onCorners: (c: Corners | null) => void }) {
  const c = node.corners;
  return (
    <div className="design-corners">
      <button type="button" className="design-corners-toggle" aria-pressed={!!c} title={c ? 'One radius for every corner' : 'Round each corner on its own'} onClick={() => onCorners(c ? null : [node.radius, node.radius, node.radius, node.radius])}>
        <Icon d="M4 9V6a2 2 0 0 1 2-2h3M11 4h3a2 2 0 0 1 2 2v3M16 11v3a2 2 0 0 1-2 2h-3M9 16H6a2 2 0 0 1-2-2v-3" />Each corner
      </button>
      {c && (
        <div className="design-grid" role="group" aria-label="Corners">
          {CORNER_NAMES.map((name, i) => <Field key={name} label={name} short={CORNER_SHORT[i]} value={c[i]!} min={0} onChange={(v) => { const next = [...c] as Corners; next[i] = v; onCorners(next); }} />)}
        </div>
      )}
    </div>
  );
}

/** A polygon's sides, or a star's points and how far in its inner points sit. */
export function ShapeFields({ shape, onShape }: { shape: { sides: number; inner?: number }; onShape: (s: { sides: number; inner?: number }) => void }) {
  const star = shape.inner !== undefined;
  return (
    <Section title={star ? 'Star' : 'Polygon'}>
      <div className="design-grid">
        <Field label={star ? 'Points' : 'Sides'} value={shape.sides} min={MIN_SIDES} onChange={(v) => onShape({ ...shape, sides: Math.min(MAX_SIDES, Math.round(v)) })} />
        {star && <Field label="Inner %" value={Math.round(shape.inner! * 100)} min={5} onChange={(v) => onShape({ ...shape, inner: Math.min(100, v) / 100 })} />}
      </div>
    </Section>
  );
}

/** The screen's eyedropper, where the system has one (Chromium and WebView2 do; WebKit does not). */
export type EyeDropperLike = { open: () => Promise<{ sRGBHex: string }> };
export const eyeDropper = (): (new () => EyeDropperLike) | null => (window as unknown as { EyeDropper?: new () => EyeDropperLike }).EyeDropper ?? null;

export function ColorField({ label, value, doc, onChange, bare }: { label: string; value: string; doc: DesignDoc; onChange: (c: string) => void; bare?: boolean }) {
  const shown = resolveColor(value, doc.styles);
  const plain = /^#[0-9a-f]{6}/i.test(shown) ? shown.slice(0, 7) : '#000000';
  return (
    <div className="design-color">
      {!bare && <span className="design-color-label">{label}</span>}
      <input type="color" aria-label={`${label} color`} value={plain} onChange={(e) => onChange(e.target.value)} />
      {eyeDropper() && (
        <button type="button" className="design-eyedrop" aria-label={`Pick ${label.toLowerCase()} from the screen`} title="Pick a color from anywhere on the screen (I)"
          onClick={() => { void pickFromScreen().then((c) => { if (c) onChange(c); }); }}><Icon d={ICON.eyedrop} /></button>
      )}
      <select aria-label={`${label} style`} value={value.startsWith('style:') ? value : ''} onChange={(e) => onChange(e.target.value || plain)}>
        <option value="">{value === 'transparent' ? 'None' : value.startsWith('style:') ? plain : value}</option>
        {doc.styles.map((s) => <option key={s.name} value={`style:${s.name}`}>{s.name}</option>)}
      </select>
    </div>
  );
}

/** Border: none until it is added; then its colour and width, and a way to take it off again. */
export function BorderSection({ item, doc, onChange, line }: { item: { stroke: string; strokeWidth: number }; doc: DesignDoc; onChange: (stroke: string, width: number) => void; /** A line's stroke: always there, with its ends and dashes. */ line?: { ends: LineEnds; dash: boolean; onEnds: (ends: LineEnds) => void; onDash: (dash: boolean) => void } }) {
  const on = line !== undefined || (item.strokeWidth > 0 && item.stroke !== 'transparent');
  return (
    <section className="design-section" aria-label={line ? 'Stroke' : 'Border'}>
      <div className="design-section-head">
        <div className="design-section-title">{line ? 'Stroke' : 'Border'}</div>
        {!line && <button type="button" className="design-section-add" aria-label={on ? 'Remove border' : 'Add border'} title={on ? 'Remove border' : 'Add border'} onClick={() => (on ? onChange('transparent', 0) : onChange('#1d1d1f', 1))}><Icon d={on ? 'M5 10h10' : 'M5 10h10M10 5v10'} /></button>}
      </div>
      {on && (
        <div className="design-border">
          <ColorField label={line ? 'Stroke' : 'Border'} bare value={item.stroke} doc={doc} onChange={(c) => onChange(c, item.strokeWidth)} />
          <Field label="Width" value={item.strokeWidth} min={line ? 1 : 0} onChange={(v) => onChange(v > 0 || line ? item.stroke : 'transparent', line ? Math.max(1, v) : v)} />
        </div>
      )}
      {line && (
        <div className="design-line-options">
          <div className="design-segment" role="radiogroup" aria-label="Ends">
            {([['none', 'No arrows', 'M3 10h14'], ['end', 'Arrow at the end', 'M3 10h13M12 6l4 4-4 4'], ['both', 'Arrows at both ends', 'M4 10h12M8 6l-4 4 4 4M12 6l4 4-4 4']] as const).map(([value, label, d]) => (
              <button key={value} type="button" role="radio" aria-checked={line.ends === value} aria-label={label} title={label} onClick={() => line.onEnds(value)}><Icon d={d} /></button>
            ))}
          </div>
          <div className="design-segment" role="radiogroup" aria-label="Style">
            <button type="button" role="radio" aria-checked={!line.dash} aria-label="Solid" title="Solid" onClick={() => line.onDash(false)}><Icon d="M3 10h14" /></button>
            <button type="button" role="radio" aria-checked={line.dash} aria-label="Dashed" title="Dashed" onClick={() => line.onDash(true)}><Icon d="M3 10h3M8.5 10h3M14 10h3" /></button>
          </div>
        </div>
      )}
    </section>
  );
}

/** A copy's own text and colours, layer by layer, and the way back to its component. */
export function CopySection({ copy, main, doc, onVariant, onProp, onOverride, onReset, onGo, onDetach }: { copy: DesignNode; main: DesignFrame | null; doc: DesignDoc; onVariant: (prop: string, value: string) => void; onProp: (name: string, value: string | boolean | null) => void; onOverride: (id: string, o: { text?: string; fill?: string; color?: string } | null) => void; onReset: () => void; onGo: () => void; onDetach: () => void }) {
  if (!main) return <Section title="Component"><p className="design-hint" data-bad>Its component is gone.</p></Section>;
  const changedHere = Object.keys(copy.overrides ?? {}).length > 0 || Object.keys(copy.props ?? {}).length > 0;
  const props = propsOf(main);
  const bound = new Set(props.filter((p) => p.kind === 'text').flatMap((p) => p.layers));
  const swaps = doc.frames.filter((f) => f.component && f.id !== main.id);
  return (
    <Section title="Content">
      {main.variant && variantProps(variantsOf(doc, main)).map((p) => (
        <label key={p.name} className="design-text"><span>{p.name}</span>
          <select aria-label={p.name} value={main.variant!.props[p.name] ?? ''} onChange={(e) => onVariant(p.name, e.target.value)}>
            {!(p.name in main.variant!.props) && <option value="">—</option>}
            {p.values.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
      ))}
      {props.map((p) => {
        const v = copy.props?.[p.name];
        if (p.kind === 'text') return <label key={p.name} className="design-text"><span>{p.name}</span><textarea aria-label={p.name} rows={1} maxLength={2000} value={typeof v === 'string' ? v : String(p.value)} onChange={(e) => onProp(p.name, e.target.value === p.value ? null : e.target.value)} /></label>;
        if (p.kind === 'show') return <Checkbox key={p.name} label={p.name} checked={typeof v === 'boolean' ? v : p.value === true} onChange={(on) => onProp(p.name, on === p.value ? null : on)} />;
        return (
          <label key={p.name} className="design-text"><span>{p.name}</span>
            <select aria-label={p.name} value={typeof v === 'string' ? v : String(p.value)} onChange={(e) => onProp(p.name, e.target.value === p.value ? null : e.target.value)}>
              {swaps.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
        );
      })}
      {main.children.filter((c) => c.type === 'text' && !bound.has(c.id)).map((c) => (
        <label key={c.id} className="design-text"><span>{c.name}</span><textarea aria-label={`${c.name} text`} rows={1} maxLength={2000} value={withOverride(c, copy).text} onChange={(e) => onOverride(c.id, e.target.value === c.text ? null : { text: e.target.value })} /></label>
      ))}
      {main.children.filter((c) => c.type === 'rect' || c.type === 'ellipse').map((c) => (
        <ColorField key={c.id} label={c.name} value={withOverride(c, copy).fill} doc={doc} onChange={(col) => onOverride(c.id, { fill: col })} />
      ))}
      <div className="design-row">
        <button type="button" className="btn" title="Select the component this is a copy of" onClick={onGo}>Go to main</button>
        <button type="button" className="btn" onClick={onDetach}>Detach</button>
      </div>
      {changedHere && <button type="button" className="btn" onClick={onReset}>Reset to component</button>}
    </Section>
  );
}

export const PROP_KIND: Record<PropKind, { add: string; hint: string }> = {
  text: { add: 'Text property', hint: 'Each copy can set this text' },
  show: { add: 'Show/hide property', hint: 'Each copy can show or hide this layer' },
  swap: { add: 'Swap property', hint: 'Each copy can swap this for another component' },
};

/** A component layer's properties: what each copy may set on it (its text, whether it shows, which component it is). */
export function PropSection({ node, main, onBind, onRename }: { node: DesignNode; main: DesignFrame; onBind: (kind: PropKind, name: string | null) => void; onRename: (from: string, to: string) => void }) {
  const kinds = (['text', 'show', 'swap'] as const).filter((k) => k === 'show' || (k === 'text' ? node.type === 'text' : node.type === 'instance'));
  return (
    <Section title="Property">
      {kinds.map((k) => {
        const name = node.bind?.[k];
        if (!name) return <button key={k} type="button" className="btn" title={PROP_KIND[k].hint} onClick={() => onBind(k, freshPropName(main, k === 'text' ? node.name : k === 'show' ? `Show ${node.name}` : node.name))}>{PROP_KIND[k].add}</button>;
        return (
          <div key={k} className="design-row">
            <label className="design-text"><span>{PROP_KIND[k].add}</span>
              <input aria-label={`${PROP_KIND[k].add} name`} defaultValue={name} key={name} onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== name) onRename(name, e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
            </label>
            <button type="button" className="btn" aria-label={`Remove ${PROP_KIND[k].add.toLowerCase()}`} title="Remove" onClick={() => onBind(k, null)}>×</button>
          </div>
        );
      })}
    </Section>
  );
}

/** A component's place in its variant set: the set's name and this version's value for each property. */
export function VariantFields({ frame, doc, onChange, onAdd }: { frame: DesignFrame; doc: DesignDoc; onChange: (fn: (f: DesignFrame, d: DesignDoc) => void) => void; onAdd: () => void }) {
  const v = frame.variant;
  if (!v) return <button type="button" className="btn" title="Make another version of this component, such as a hover or a dark one" onClick={onAdd}>Add variant</button>;
  const props = variantProps(variantsOf(doc, frame));
  return (
    <div className="design-variant">
      <label className="design-text"><span>Variant set</span>
        <input aria-label="Variant set" defaultValue={v.set} key={v.set} onBlur={(e) => { const set = e.target.value.trim(); if (set && set !== v.set) onChange((_f, d) => { for (const x of d.frames) if (x.variant?.set === v.set) x.variant.set = set; }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </label>
      {props.map((p) => (
        <label key={p.name} className="design-text"><span>{p.name}</span>
          <input aria-label={`${p.name} value`} defaultValue={v.props[p.name] ?? ''} key={`${frame.id}-${p.name}-${v.props[p.name] ?? ''}`} onBlur={(e) => { const value = e.target.value.trim(); if (value !== (v.props[p.name] ?? '')) onChange((f) => { if (!f.variant) return; if (value) f.variant.props[p.name] = value; else delete f.variant.props[p.name]; }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </label>
      ))}
      <div className="design-row">
        <button type="button" className="btn" onClick={onAdd}>Add variant</button>
        <button type="button" className="btn" onClick={() => onChange((f, d) => { const set = variantsOf(d, f); let k = props.length + 1; while (props.some((p) => p.name === `Property ${k}`)) k++; for (const x of set) if (x.variant) x.variant.props[`Property ${k}`] = 'Default'; })}>Add property</button>
      </div>
    </div>
  );
}

export const WEIGHTS = [[100, 'Thin'], [300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Heavy'], [900, 'Black']] as const;

/** A text layer's type: its text style (or none), font, size, weight, line height, letter spacing, decoration and case. */
export function TypeFields({ node, doc, onType, onNode, onStyle, onNewStyle }: { node: DesignNode; doc: DesignDoc; onType: (part: Partial<{ font: string; size: number; weight: number; lineHeight: number; letter: number }>) => void; onNode: (fn: (n: DesignNode) => void) => void; onStyle: (name: string | null) => void; onNewStyle: () => void }) {
  const t = typeOf(node, doc);
  const styled = node.textStyle && doc.textStyles?.some((x) => x.name === node.textStyle) ? node.textStyle : '';
  return (
    <>
      <div className="design-row">
        <label className="design-field" data-wide><span>Style</span>
          <select aria-label="Text style" value={styled} onChange={(e) => onStyle(e.target.value || null)}>
            <option value="">None</option>
            {(doc.textStyles ?? []).map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
          </select>
        </label>
        {!styled && <button type="button" className="strip-btn" aria-label="New text style" title="Make a text style from this layer's type" onClick={onNewStyle}><Icon d="M10 4v12M4 10h12" /></button>}
      </div>
      <label className="design-field" data-wide><span>Font</span>
        <select aria-label="Font" value={t.font} onChange={(e) => onType({ font: e.target.value })}>
          {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: fontStack(f) }}>{f}</option>)}
          {!(FONTS as readonly string[]).includes(t.font) && <option value={t.font}>{t.font}</option>}
        </select>
      </label>
      <div className="design-grid">
        <Field label="Size" value={t.size} min={4} onChange={(v) => onType({ size: v })} />
        <label className="design-field"><span>Weight</span>
          <select aria-label="Weight" value={t.weight} onChange={(e) => onType({ weight: Number(e.target.value) })}>
            {WEIGHTS.map(([w, name]) => <option key={w} value={w}>{name}</option>)}
            {!WEIGHTS.some(([w]) => w === t.weight) && <option value={t.weight}>{t.weight}</option>}
          </select>
        </label>
        <Field label="Line height" value={Math.round(t.lineHeight * 100)} min={50} onChange={(v) => onType({ lineHeight: Math.min(400, v) / 100 })} />
        <Field label="Letter" value={t.letter} step={0.1} onChange={(v) => onType({ letter: Math.max(-50, Math.min(200, v)) })} />
      </div>
      <div className="design-row">
        <div className="design-segment" role="radiogroup" aria-label="Decoration">
          {([[undefined, 'None', 'M5 15h10'], ['underline', 'Underline', 'M6 4v6a4 4 0 0 0 8 0V4M5 17h10'], ['strike', 'Strikethrough', 'M6 6.5a4 2.5 0 0 1 8 0M14 13.5a4 2.5 0 0 1-8 0M4 10h12']] as const).map(([d, label, icon]) => (
            <button key={label} type="button" role="radio" aria-checked={node.decoration === d} aria-label={label} title={label} onClick={() => onNode((n) => { if (d) n.decoration = d; else delete n.decoration; })}><Icon d={icon} /></button>
          ))}
        </div>
        <div className="design-segment" role="radiogroup" aria-label="Case">
          {([[undefined, 'As typed', 'Aa'], ['upper', 'Uppercase', 'AA'], ['lower', 'Lowercase', 'aa']] as const).map(([c, label, shown]) => (
            <button key={label} type="button" role="radio" aria-checked={node.case === c} aria-label={label} title={label} onClick={() => onNode((n) => { if (c) n.case = c; else delete n.case; })}>{shown}</button>
          ))}
        </div>
      </div>
    </>
  );
}

/** A shape's or frame's fill: one colour, or a gradient. */
export function FillSection({ fill, gradient, doc, onFill, onGradient, fills, onFills }: { fill: string; gradient: Gradient | undefined; doc: DesignDoc; onFill: (c: string) => void; onGradient: (g: Gradient | null) => void; /** More fills over it, for shapes. */ fills?: readonly Paint[]; onFills?: (list: Paint[]) => void }) {
  return (
    <Section title="Fill" add={fills && onFills && fills.length < 8 ? { label: 'Add fill', title: 'another over this one, such as a see-through color to tint it', run: () => onFills([...fills, { color: '#00000040' }]) } : undefined}>
      <div className="design-segment" data-pair role="radiogroup" aria-label="Fill kind">
        <button type="button" role="radio" aria-checked={!gradient} onClick={() => onGradient(null)}>Solid</button>
        <button type="button" role="radio" aria-checked={!!gradient} onClick={() => { if (!gradient) onGradient({ angle: 180, from: fill === 'transparent' ? '#ffffff' : fill, to: '#5856d6' }); }}>Gradient</button>
      </div>
      {gradient ? (
        <GradientEditor gradient={gradient} css={(c) => resolveColor(c, doc.styles)} onChange={onGradient}
          color={(label, value, set) => <ColorField label={label} value={value} doc={doc} onChange={set} />}
          field={(label, value, set) => <Field label={label} value={value} onChange={set} />} />
      ) : <ColorField label="Fill" bare value={fill} doc={doc} onChange={onFill} />}
      {fills && onFills && (
        <>
          {fills.map((p, i) => (
            <div key={i} className="design-row design-fill-more">
              {'gradient' in p
                ? <div className="design-fill-gradient" role="group" aria-label={`Fill ${i + 2}`}>
                    <GradientEditor gradient={p.gradient} css={(c) => resolveColor(c, doc.styles)} onChange={(g) => onFills(fills.map((x, j) => (j === i ? { gradient: g } : x)))}
                      color={(label, value, set) => <ColorField label={label} value={value} doc={doc} onChange={set} />}
                      field={(label, value, set) => <Field label={label} value={value} onChange={set} />} />
                  </div>
                : <ColorField label={`Fill ${i + 2}`} value={p.color} doc={doc} onChange={(c) => onFills(fills.map((x, j) => (j === i ? { color: c } : x)))} />}
              {'color' in p && <button type="button" className="strip-btn" aria-label={`Make fill ${i + 2} a gradient`} title="Make this fill a gradient, fading out"
                onClick={() => onFills(fills.map((x, j) => (j === i ? { gradient: fading(resolveColor(p.color, doc.styles)) } : x)))}><Icon d="M4 4h12v12H4zM4 16 16 4" /></button>}
              <button type="button" className="strip-btn" aria-label={`Remove fill ${i + 2}`} title="Remove this fill" onClick={() => onFills(fills.filter((_, j) => j !== i))}><Icon d="M5 10h10" /></button>
            </div>
          ))}
        </>
      )}
    </Section>
  );
}

/** A drop shadow (offset, blur, spread, colour), added and taken off, and for a layer its own blur. */
export const BLEND_NAME: Record<Blend, string> = { multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', darken: 'Darken', lighten: 'Lighten', 'color-dodge': 'Color dodge', 'color-burn': 'Color burn', 'soft-light': 'Soft light', 'hard-light': 'Hard light', difference: 'Difference', exclusion: 'Exclusion', hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity' };

/**
 * A layer's or frame's effects: its shadows (drop or inner, as many as it needs), layer blur, background blur (frosted
 * glass, for a shape over something) and how its colours blend with what is under it.
 */
export function EffectsSection({ item, doc, onShadows, onBlur, onBlend, onBackdrop }: { item: { shadow?: Shadow; shadows?: Shadow[]; blur?: number; type?: NodeType; blend?: Blend; backdrop?: number }; doc: DesignDoc; onShadows: (list: Shadow[]) => void; onBlur?: (px: number) => void; onBlend?: (b: Blend | undefined) => void; onBackdrop?: (px: number) => void }) {
  const list = shadowsOf(item);
  const set = (i: number, sh: Shadow | null) => onShadows(sh ? list.map((x, j) => (j === i ? sh : x)) : list.filter((_, j) => j !== i));
  const outlineOnly = item.type === 'text' || item.type === 'line' || item.type === 'path';
  return (
    <Section title="Effects" add={list.length < 8 ? { label: list.length ? 'Add another shadow' : 'Add drop shadow', run: () => onShadows([...list, { x: 0, y: list.length ? 1 : 4, blur: list.length ? 3 : 12, spread: 0, color: list.length ? '#0000001f' : '#00000040' }]) } : undefined}>
      {list.map((sh, i) => {
        const name = `${sh.inner ? 'Inner shadow' : 'Drop shadow'}${list.length > 1 ? ` ${i + 1}` : ''}`;
        return (
          <div key={i} className="design-grid-row" role="group" aria-label={name}>
            <div className="design-row">
              <select aria-label={`${name} kind`} value={sh.inner ? 'inner' : 'drop'} onChange={(e) => { const { inner: _i, ...rest } = sh; set(i, e.target.value === 'inner' ? { ...rest, inner: true } : rest); }}>
                <option value="drop">Drop shadow</option>
                {!outlineOnly && <option value="inner">Inner shadow</option>}
              </select>
              <button type="button" className="strip-btn" aria-label={`Remove ${name.toLowerCase()}`} title="Remove this shadow" onClick={() => set(i, null)}><Icon d="M5 10h10" /></button>
            </div>
            <div className="design-grid">
              <Field label="Offset X" value={sh.x} onChange={(v) => set(i, { ...sh, x: v })} />
              <Field label="Offset Y" value={sh.y} onChange={(v) => set(i, { ...sh, y: v })} />
              <Field label="Blur" value={sh.blur} min={0} onChange={(v) => set(i, { ...sh, blur: v })} />
              {!outlineOnly && <Field label="Spread" value={sh.spread} onChange={(v) => set(i, { ...sh, spread: v })} />}
            </div>
            <ColorField label="Shadow" value={sh.color} doc={doc} onChange={(c) => set(i, { ...sh, color: c })} />
          </div>
        );
      })}
      {(onBlur || onBackdrop) && (
        <div className="design-grid">
          {onBlur && <Field label="Layer blur" value={item.blur ?? 0} min={0} onChange={(v) => onBlur(Math.min(500, v))} />}
          {onBackdrop && <Field label="Background blur" value={item.backdrop ?? 0} min={0} onChange={(v) => onBackdrop(Math.min(200, v))} />}
        </div>
      )}
      {onBlend && (
        <label className="design-text" data-row><span>Blend</span>
          <select aria-label="Blend" value={item.blend ?? ''} onChange={(e) => onBlend((e.target.value || undefined) as Blend | undefined)}>
            <option value="">Normal</option>
            {BLENDS.map((b) => <option key={b} value={b}>{BLEND_NAME[b]}</option>)}
          </select>
        </label>
      )}
    </Section>
  );
}

/** A frame's layout grids: columns, rows or squares, each with its count, gutter and margin (or size), added and taken off. */
export function GridSection({ grids, shown, onShow, onChange }: { grids: readonly LayoutGrid[]; shown: boolean; onShow: () => void; onChange: (list: LayoutGrid[]) => void }) {
  const set = (i: number, g: LayoutGrid) => onChange(grids.map((x, j) => (j === i ? g : x)));
  return (
    <Section title="Layout grid" add={{ label: 'Add layout grid', title: 'columns to line layers up on, snapped to as they move', run: () => onChange([...grids, { type: 'columns', count: 4, gutter: 16, margin: 16 }]) }}>
      {grids.map((g, i) => (
        <div key={i} className="design-grid-row">
          <div className="design-row">
            <select aria-label={`Grid ${i + 1} kind`} value={g.type} onChange={(e) => { const t = e.target.value as LayoutGrid['type']; set(i, t === 'grid' ? { type: 'grid', size: 8 } : { type: t, count: g.type === 'grid' ? 4 : g.count, gutter: g.type === 'grid' ? 16 : g.gutter, margin: g.type === 'grid' ? 16 : g.margin }); }}>
              <option value="columns">Columns</option><option value="rows">Rows</option><option value="grid">Squares</option>
            </select>
            <button type="button" className="strip-btn" aria-label={`Remove grid ${i + 1}`} title="Remove this grid" onClick={() => onChange(grids.filter((_, j) => j !== i))}><Icon d="M5 10h10" /></button>
          </div>
          <div className="design-grid">
            {g.type === 'grid'
              ? <Field label="Size" value={g.size} min={1} onChange={(v) => set(i, { ...g, size: Math.max(1, v) })} />
              : (
                <>
                  <Field label="Count" value={g.count} min={1} onChange={(v) => set(i, { ...g, count: Math.max(1, Math.round(v)) })} />
                  <Field label="Gutter" value={g.gutter} min={0} onChange={(v) => set(i, { ...g, gutter: Math.max(0, v) })} />
                  <Field label="Margin" value={g.margin} min={0} onChange={(v) => set(i, { ...g, margin: Math.max(0, v) })} />
                </>
              )}
          </div>
        </div>
      ))}
      {!shown && grids.length > 0 && <p className="design-hint">Grids are hidden. <button type="button" className="link-btn" onClick={onShow}>Show them</button> (Ctrl+Shift+4).</p>}
    </Section>
  );
}

/** How a layer or group in an auto layout takes its size: its own, or all the room the layout has for it, across or along. */
export function StretchSection({ stretch, onChange, layer }: { stretch: Stretch | undefined; onChange: (s: Stretch | undefined) => void; /** A layer (not a group): its limits, and whether the layout places it at all. */ layer?: { node: DesignNode; onLimits: (l: Limits | undefined) => void; onAbsolute: (on: boolean) => void } }) {
  const w = stretch === 'w' || stretch === 'both', h = stretch === 'h' || stretch === 'both';
  const set = (nw: boolean, nh: boolean) => onChange(nw && nh ? 'both' : nw ? 'w' : nh ? 'h' : undefined);
  const lim = layer?.node.limits ?? {};
  const setLimit = (k: keyof Limits, v: number) => { const next = { ...lim }; if (v >= 1) next[k] = v; else delete next[k]; layer?.onLimits(Object.keys(next).length ? next : undefined); };
  return (
    <Section title="Resizing">
      {!layer?.node.absolute && <Checkbox label="Fill width" checked={w} onChange={(on) => set(on, h)} />}
      {!layer?.node.absolute && <Checkbox label="Fill height" checked={h} onChange={(on) => set(w, on)} />}
      {layer && !layer.node.absolute && (w || h) && (
        <div className="design-grid">
          {w && <Field label="Min W" value={lim.minW ?? 0} min={0} onChange={(v) => setLimit('minW', v)} />}
          {w && <Field label="Max W" value={lim.maxW ?? 0} min={0} onChange={(v) => setLimit('maxW', v)} />}
          {h && <Field label="Min H" value={lim.minH ?? 0} min={0} onChange={(v) => setLimit('minH', v)} />}
          {h && <Field label="Max H" value={lim.maxH ?? 0} min={0} onChange={(v) => setLimit('maxH', v)} />}
        </div>
      )}
      {layer && <Checkbox label="Ignore auto layout" checked={layer.node.absolute === true} onChange={layer.onAbsolute} />}
    </Section>
  );
}

/** A frame's auto layout (Figma's): which way its layers run, the gap between them, the padding, how they line up across, and whether the frame hugs them. */
export function LayoutSection({ layout, hint, onChange }: { layout: Layout | undefined; hint?: string; onChange: (l: Layout | null) => void }) {
  if (!layout) {
    return (
      <Section title="Auto layout" add={{ label: 'Add auto layout', title: `${hint ?? "places this frame's layers one after another, so they move up when one grows"} (Shift+A)`, run: () => onChange({ dir: 'column', gap: 16, pad: 24, align: 'start' }) }} />
    );
  }
  const set = (part: Partial<Layout>) => onChange({ ...layout, ...part });
  return (
    <Section title="Auto layout">
      <div className="design-row">
        <div className="design-segment" role="radiogroup" aria-label="Direction">
          <button type="button" role="radio" aria-checked={layout.dir === 'column'} aria-label="Down" title="One under another" onClick={() => { const { wrap: _w, ...rest } = layout; onChange({ ...rest, dir: 'column' }); }}><Icon d="M10 3v14M6 13l4 4 4-4" /></button>
          <button type="button" role="radio" aria-checked={layout.dir === 'row'} aria-label="Across" title="Side by side" onClick={() => set({ dir: 'row' })}><Icon d="M3 10h14M13 6l4 4-4 4" /></button>
        </div>
        <div className="design-segment" role="radiogroup" aria-label="Line up">
          {(['start', 'center', 'end'] as const).map((a) => (
            <button key={a} type="button" role="radio" aria-checked={layout.align === a} aria-label={a === 'start' ? (layout.dir === 'row' ? 'Top' : 'Left') : a === 'center' ? 'Center' : layout.dir === 'row' ? 'Bottom' : 'Right'} onClick={() => set({ align: a })}>
              <Icon d={layout.dir === 'row' ? (a === 'start' ? ICON.alignTop : a === 'center' ? ICON.alignMiddle : ICON.alignBottom) : (a === 'start' ? ICON.alignLeft : a === 'center' ? ICON.alignCenter : ICON.alignRight)} />
            </button>
          ))}
        </div>
      </div>
      <div className="design-grid">
        <Field label="Gap" value={layout.gap} onChange={(v) => set({ gap: v })} />
        <Field label="Padding" value={layout.pad} min={0} onChange={(v) => set({ pad: v })} />
      </div>
      {layout.dir === 'row' && <Checkbox label="Wrap" checked={layout.wrap === true} onChange={(on) => { const { wrap: _w, ...rest } = layout; onChange(on ? { ...rest, wrap: true } : rest); }} />}
      <Checkbox label="Hug contents" checked={layout.hug === true} onChange={(on) => { const { hug: _h, ...rest } = layout; onChange(on ? { ...rest, hug: true } : rest); }} />
      <button type="button" className="btn" title="Remove auto layout (Shift+A)" onClick={() => onChange(null)}>Remove auto layout</button>
    </Section>
  );
}

export function FormatPick({ value, onChange }: { value: ImageFormat; onChange: (f: ImageFormat) => void }) {
  return (
    <div className="design-segment" role="radiogroup" aria-label="Export format">
      {IMAGE_FORMATS.map((f) => <button key={f.id} type="button" role="radio" aria-checked={value === f.id} onClick={() => onChange(f.id)}>{f.label}</button>)}
    </div>
  );
}

export interface SectionAdd { label: string; title?: string; run: () => void; disabled?: boolean }
export const ADDRESS = 'address:';
/** The web or email address a layer opens on a website: typed as people type them, kept as a link needs them. */
export function AddressField({ value, onSet }: { value: string; onSet: (href: string | null) => void }) {
  const [bad, setBad] = useState(false);
  return (
    <label className="design-text"><span>Address</span>
      <input aria-label="Address" defaultValue={value.replace(/^mailto:/i, '')} placeholder="example.com or name@example.com" autoFocus={!value} aria-invalid={bad || undefined}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        onBlur={(e) => { const typed = e.target.value.trim(), href = typed ? addressOf(typed) : null; if (typed && !href) { setBad(true); return; } setBad(false); if (href !== (value || null)) onSet(href); }} />
      {bad && <span className="design-hint" data-bad>That is not a web or email address.</span>}
    </label>
  );
}

export function Section({ title, add, children }: { title: string; /** Its plus, at the end of its title. */ add?: SectionAdd | undefined; children?: ReactNode }) {
  return <section className="design-section" aria-label={title}><SectionHead title={title} add={add} />{children}</section>;
}
export function SectionHead({ title, add }: { title: string; add?: SectionAdd | undefined }) {
  return (
    <div className="design-section-head">
      <div className="design-section-title">{title}</div>
      {add && <button type="button" className="design-section-add" aria-label={add.label} title={add.title ? `${add.label}: ${add.title}` : add.label} onClick={add.run}><Icon d="M10 5v10M5 10h10" /></button>}
    </div>
  );
}

/** Line layers up: to the frame for one, to each other for several, and equal gaps for three or more. */
export function AlignBar({ onAlign, onSpread }: { onAlign: (how: AlignHow) => void; onSpread?: ((axis: 'x' | 'y') => void) | undefined }) {
  const items: [AlignHow, string, string][] = [['left', 'Align left', ICON.alignLeft], ['center', 'Align centers', ICON.alignCenter], ['right', 'Align right', ICON.alignRight], ['top', 'Align tops', ICON.alignTop], ['middle', 'Align middles', ICON.alignMiddle], ['bottom', 'Align bottoms', ICON.alignBottom]];
  return (
    <div className="design-align" role="group" aria-label="Align">
      {items.map(([how, label, d]) => <button key={how} type="button" aria-label={label} title={label} onClick={() => onAlign(how)}><Icon d={d} /></button>)}
      {onSpread && <button type="button" aria-label="Space evenly across" title="Space evenly across" onClick={() => onSpread('x')}><Icon d={ICON.spreadX} /></button>}
      {onSpread && <button type="button" aria-label="Space evenly down" title="Space evenly down" onClick={() => onSpread('y')}><Icon d={ICON.spreadY} /></button>}
    </div>
  );
}

export function PagesList({ pages, page, onPick, onAdd, onRename, onDelete }: { pages: readonly { id: string; name: string }[]; page: string; onPick: (id: string) => void; onAdd: () => void; onRename: (id: string, name: string) => void; onDelete: (id: string) => void }) {
  const [renaming, setRenaming] = useState<string | null>(null);
  return (
    <section className="design-pages" aria-label="Pages" data-one-page={pages.length === 1 || undefined}>
      <div className="design-pages-head">
        <span>Pages</span>
        <button type="button" className="design-layer-flag" data-on aria-label="Add page" title="Add page" onClick={onAdd}><Icon d="M10 5v10M5 10h10" /></button>
      </div>
      <ul>
        {pages.map((p) => (
          <li key={p.id}>
            {renaming === p.id ? <RenameField name={p.name} onDone={(name) => { setRenaming(null); if (name && name !== p.name) onRename(p.id, name); }} /> : (
              <div className="design-layer-row" aria-current={p.id === page || undefined}>
                <button type="button" className="design-layer" aria-current={p.id === page ? 'page' : undefined} onClick={() => onPick(p.id)} onDoubleClick={() => setRenaming(p.id)}><span className="design-layer-name">{p.name}</span></button>
                {pages.length > 1 && <button type="button" className="design-layer-flag" aria-label={`Delete ${p.name}`} title="Delete the page and its frames" onClick={() => onDelete(p.id)}><Icon d="M5 5l10 10M15 5 5 15" /></button>}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
