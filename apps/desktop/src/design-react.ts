import { shadowsOf, componentOf, fontStack, inMode, isMask, lineEnds, masksOf, typeOf, withOverride, type DesignDoc, type DesignFrame, type DesignGroup, type DesignNode, type Gradient } from './design-format';
import { cornersCss } from './design-shapes';
import { placedSegs, segsD, shapeSegs } from './design-path';
import { pieces } from './design-text';

/**
 * A frame as a React component (Figma's Dev Mode code, made here): one `.tsx` file with no dependencies beyond React.
 * The frame is a box its layers sit in where the design puts them; a frame with auto layout (and no groups) lays them
 * out with flexbox instead, so the code grows as content changes. Colour styles become CSS custom properties set on
 * the frame (`var(--ink)`), so a theme can change them in one place. Each component the frame places copies of
 * becomes a component of its own in the file; a copy with its own text or colours is drawn in place. Paths, lines and
 * boolean groups are inline SVG; pictures keep their file name, to be copied next to the code.
 */

const r2 = (v: number) => Math.round(v * 100) / 100;
/** A name as a component's: words joined, each capitalised, starting with a letter. */
export function componentName(name: string, fallback = 'Screen'): string {
  const words = name.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
  const joined = words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join('');
  return /^\p{L}/u.test(joined) ? joined.slice(0, 60) : `${fallback}${joined}`.slice(0, 60);
}
/** A colour style's name as a CSS custom property. */
export const varName = (style: string) => `--${style.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'colour'}`;

type Style = Record<string, string | number>;

/** One style object as JSX: `{{ left: 24, color: 'var(--ink)' }}`. */
const styleJsx = (s: Style): string => `{{ ${Object.entries(s).map(([k, v]) => `${/^[a-zA-Z]\w*$/.test(k) ? k : `'${k}'`}: ${typeof v === 'number' ? r2(v) : `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`}`).join(', ')} }}`;
const attr = (v: string) => JSON.stringify(v);

export function frameReact(source: DesignDoc, frame: DesignFrame, onStyle?: (id: string, style: Readonly<Record<string, string | number>>) => void): { name: string; file: string; text: string } {
  const doc = inMode(source, frame.mode);
  const styles = new Map<string, string>();
  /** A colour as CSS: a style's custom property (with its colour, so it shows without the theme), or the colour. */
  const colour = (c: string): string => {
    if (!c.startsWith('style:')) return c;
    const s = doc.styles.find((x) => x.name === c.slice(6));
    if (!s) return '#ff00ff';
    styles.set(varName(s.name), s.color);
    return `var(${varName(s.name)})`;
  };
  const gradient = (g: Gradient) => `linear-gradient(${g.angle}deg, ${colour(g.from)}, ${colour(g.to)})`;
  const components = new Map<string, { name: string; body: string }>();
  const taken = new Set<string>();
  const nameFor = (base: string) => { let n = base, k = 2; while (taken.has(n)) n = `${base}${k++}`; taken.add(n); return n; };
  const main = nameFor(componentName(frame.name));

  const effects = (n: { type?: string; rotate?: number; opacity?: number; shadow?: DesignNode['shadow']; shadows?: DesignNode['shadows']; blur?: number; blend?: DesignNode['blend']; backdrop?: number }, svg = false): Style => {
    const s: Style = {};
    if (n.rotate) s.transform = `rotate(${n.rotate}deg)`;
    if (n.opacity !== undefined && n.opacity !== 1) s.opacity = n.opacity;
    const filters: string[] = [], boxes: string[] = [];
    for (const sh of shadowsOf(n)) {
      const c = colour(sh.color);
      if (svg || n.type === 'text') { if (!sh.inner) filters.push(`drop-shadow(${sh.x}px ${sh.y}px ${r2(sh.blur / 2)}px ${c})`); }
      else boxes.push(`${sh.inner ? 'inset ' : ''}${sh.x}px ${sh.y}px ${sh.blur}px ${sh.spread}px ${c}`);
    }
    if (boxes.length) s.boxShadow = boxes.join(', ');
    if (n.blur) filters.push(`blur(${n.blur}px)`);
    if (filters.length) s.filter = filters.join(' ');
    if (n.blend) s.mixBlendMode = n.blend;
    if (n.backdrop) s.backdropFilter = `blur(${n.backdrop}px)`;
    return s;
  };
  const box = (n: { x: number; y: number; w: number; h: number }, flow: boolean): Style => (flow ? { width: n.w, height: n.h, flexShrink: 0 } : { position: 'absolute', left: n.x, top: n.y, width: n.w, height: n.h });
  const fills = (n: DesignNode): Style => {
    const extra = [...(n.fills ?? [])].reverse().map((p) => ('gradient' in p ? gradient(p.gradient) : `linear-gradient(${colour(p.color)}, ${colour(p.color)})`));
    if (n.gradient) return { background: [...extra, gradient(n.gradient)].join(', ') };
    if (extra.length) return { background: [...extra, ...(n.fill === 'transparent' ? [] : [`linear-gradient(${colour(n.fill)}, ${colour(n.fill)})`])].join(', ') };
    return n.fill === 'transparent' ? {} : { background: colour(n.fill) };
  };
  const border = (n: { stroke: string; strokeWidth: number }): Style => (n.strokeWidth > 0 && n.stroke !== 'transparent' ? { border: `${n.strokeWidth}px solid ${colour(n.stroke)}`, boxSizing: 'border-box' } : {});
  /** The innermost mask over a layer, as a clip in its own box. */
  const clip = (f: Pick<DesignFrame, 'groups' | 'children'>, n: DesignNode): Style => {
    const m = masksOf(f, n)[0];
    if (!m) return {};
    const local = placedSegs(m).map((sg) => ({ c: sg.c, p: sg.p.map((v, i) => r2(v - (i % 2 === 0 ? n.x : n.y))) }));
    return { clipPath: `path('${segsD(local)}')` };
  };

  /** An inline SVG at a box, drawing paths given in the frame's coordinates. */
  const svgAt = (b: { x: number; y: number; w: number; h: number; id?: string }, inner: string, s: Style, flow: boolean, pad = 0): string => {
    const at = { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
    if (b.id) onStyle?.(b.id, { ...box(at, flow), ...s });
    return `<svg width={${r2(at.w)}} height={${r2(at.h)}} viewBox=${attr(`${r2(at.x)} ${r2(at.y)} ${r2(at.w)} ${r2(at.h)}`)} style=${styleJsx({ ...box(at, flow), overflow: 'visible', ...s })}>${inner}</svg>`;
  };
  const paintAttrs = (fill: string, stroke: string, width: number) => {
    const out = [`fill=${attr(fill === 'transparent' ? 'none' : colour(fill))}`];
    if (width > 0 && stroke !== 'transparent') out.push(`stroke=${attr(colour(stroke))}`, `strokeWidth={${width}}`, 'strokeLinejoin="round"', 'strokeLinecap="round"');
    return out.join(' ');
  };

  const layer = (n: DesignNode, f: Pick<DesignFrame, 'groups' | 'children'>, list: readonly DesignNode[], drawn: Set<string>, flow: boolean, depth: number, pad: string): string => {
    const label = n.name ? ` aria-label=${attr(n.name)}` : '';
    const g = n.group && ['rect', 'ellipse', 'path'].includes(n.type) ? f.groups?.find((x) => x.id === n.group && x.op) : undefined;
    if (g) {
      if (drawn.has(g.id)) return '';
      drawn.add(g.id);
      const parts = list.filter((c) => c.group === g.id && !c.hidden && ['rect', 'ellipse', 'path'].includes(c.type));
      const base = parts[0]!;
      const x = Math.min(...parts.map((p) => p.x)), y = Math.min(...parts.map((p) => p.y));
      const b = { x, y, w: Math.max(...parts.map((p) => p.x + p.w)) - x, h: Math.max(...parts.map((p) => p.y + p.h)) - y };
      const ds = parts.map((p) => segsD(placedSegs(p)));
      const fill = paintAttrs(base.fill, base.stroke, base.strokeWidth);
      const id = `${main.toLowerCase()}-${g.id}`;
      let inner: string;
      if (g.op === 'union') inner = `<g ${fill}>${ds.map((d) => `<path d=${attr(d)} />`).join('')}</g>`;
      else if (g.op === 'exclude') inner = `<path d=${attr(ds.join(''))} fillRule="evenodd" ${fill} />`;
      else if (g.op === 'subtract') inner = `<defs><mask id=${attr(id)} maskUnits="userSpaceOnUse" x={${b.x - 1}} y={${b.y - 1}} width={${b.w + 2}} height={${b.h + 2}}><path d=${attr(ds[0]!)} fill="#fff" />${ds.slice(1).map((d) => `<path d=${attr(d)} fill="#000" />`).join('')}</mask></defs><path d=${attr(ds[0]!)} mask=${attr(`url(#${id})`)} ${fill} />`;
      else inner = ds.slice(1).reduce((body, d, i) => `<defs><clipPath id=${attr(`${id}-${i}`)}><path d=${attr(d)} /></clipPath></defs><g clipPath=${attr(`url(#${id}-${i})`)}>${body}</g>`, `<path d=${attr(ds[0]!)} ${fill} />`);
      return `${pad}${svgAt(b, inner, { ...effects({ ...base, type: 'path', rotate: undefined }, true), ...clip(f, base) }, flow, base.strokeWidth)}`.replace('<svg ', `<svg aria-label=${attr(f.groups?.find((x) => x.id === g.id)?.name ?? 'Shape')} `);
    }
    if (n.type === 'text') {
      const t = typeOf(n, doc);
      const s: Style = {
        ...box(n, flow), margin: 0, color: colour(n.color), fontFamily: fontStack(t.font), fontSize: t.size, fontWeight: t.weight, lineHeight: t.lineHeight,
        ...(n.align !== 'left' ? { textAlign: n.align } : {}), ...(t.letter ? { letterSpacing: t.letter } : {}),
        ...(n.decoration ? { textDecoration: n.decoration === 'strike' ? 'line-through' : 'underline' } : {}),
        ...(n.case ? { textTransform: n.case === 'upper' ? 'uppercase' : 'lowercase' } : {}),
        ...effects(n), ...clip(f, n),
      };
      delete s.height;
      onStyle?.(n.id, s);
      const words = n.runs?.length
        ? pieces(n.text, n.runs).map((p) => {
            const look: Style = { ...(p.weight ? { fontWeight: p.weight } : {}), ...(p.italic ? { fontStyle: 'italic' } : {}), ...(p.color ? { color: colour(p.color) } : {}), ...(p.decoration ? { textDecoration: p.decoration === 'strike' ? 'line-through' : 'underline' } : {}) };
            return Object.keys(look).length ? `<span style=${styleJsx(look)}>{${JSON.stringify(p.text)}}</span>` : `{${JSON.stringify(p.text)}}`;
          }).join('')
        : `{${JSON.stringify(n.text)}}`;
      return `${pad}<p style=${styleJsx(s)}>${words}</p>`;
    }
    if (n.type === 'line') {
      if (n.strokeWidth <= 0 || n.stroke === 'transparent') return '';
      const e = lineEnds(n);
      return `${pad}${svgAt(n, `<line x1={${r2(n.x + e.x1)}} y1={${r2(n.y + e.y1)}} x2={${r2(n.x + e.x2)}} y2={${r2(n.y + e.y2)}} stroke=${attr(colour(n.stroke))} strokeWidth={${n.strokeWidth}} strokeLinecap="round"${n.dash ? ` strokeDasharray=${attr(`${n.strokeWidth * 3} ${n.strokeWidth * 2}`)}` : ''} />`, { ...effects(n, true), ...clip(f, n) }, flow, n.strokeWidth)}`.replace('<svg ', `<svg${label} `);
    }
    if (n.type === 'path') {
      return `${pad}${svgAt(n, `<path d=${attr(segsD(placedSegs({ ...n, rotate: undefined })))} ${paintAttrs(n.closed ? n.fill : 'transparent', n.stroke, n.strokeWidth)} />`, { ...effects(n, true), ...clip(f, n) }, flow, n.strokeWidth)}`.replace('<svg ', `<svg${label} `);
    }
    if (n.type === 'image') {
      const file = decodeURIComponent((n.src ?? '').split('/').pop() ?? '');
      const look: Style = { ...box(n, flow), objectFit: n.fit === 'contain' ? 'contain' : n.fit === 'stretch' ? 'fill' : 'cover', ...(n.radius ? { borderRadius: n.radius } : {}), ...border(n), ...effects(n), ...clip(f, n) };
      onStyle?.(n.id, look);
      return `${pad}<img src=${attr(file)} alt=${attr(n.name)} style=${styleJsx(look)} />`;
    }
    if (n.type === 'instance') {
      const comp = componentOf(doc, n);
      if (!comp || depth > 4) return '';
      const scale: Style = n.w !== comp.w || n.h !== comp.h ? { transform: `scale(${r2(n.w / (comp.w || 1))}, ${r2(n.h / (comp.h || 1))})`, transformOrigin: '0 0' } : {};
      const place: Style = { ...box({ ...n, w: comp.w, h: comp.h }, flow), ...scale, ...effects(n), ...clip(f, n) };
      if (!n.overrides || Object.keys(n.overrides).length === 0) {
        let made = components.get(comp.id);
        if (!made) {
          made = { name: nameFor(componentName(comp.name, 'Part')), body: '' };
          components.set(comp.id, made);
          made.body = frameBody(comp, depth + 1, (c) => c);
        }
        return `${pad}<div style=${styleJsx(place)}>\n${pad}  <${made.name} />\n${pad}</div>`;
      }
      return `${pad}<div${label} style=${styleJsx(place)}>\n${frameBody(comp, depth + 1, (c) => withOverride(c, n), `${pad}  `)}\n${pad}</div>`;
    }
    const shape: Style = { ...box(n, flow), ...fills(n), ...(n.type === 'ellipse' ? { borderRadius: '50%' } : n.corners ? { borderRadius: cornersCss(n) } : n.radius ? { borderRadius: n.radius } : {}), ...border(n), ...effects(n), ...clip(f, n) };
    onStyle?.(n.id, shape);
    return `${pad}<div${label} style=${styleJsx(shape)} />`;
  };

  const layersOf = (f: Pick<DesignFrame, 'groups' | 'children'>, list: readonly DesignNode[], flow: boolean, depth: number, pad: string): string => {
    const drawn = new Set<string>();
    return list.filter((n) => !n.hidden && !isMask(f, n)).map((n) => layer(n, f, list, drawn, flow, depth, pad)).filter(Boolean).join('\n');
  };

  /** A frame's (or component's) box and what is in it. */
  function frameBody(f: DesignFrame, depth: number, shown: (n: DesignNode) => DesignNode, pad = '    ', vars?: Style): string {
    const flow = !!f.layout && !(f.groups as DesignGroup[] | undefined)?.length;
    const l = f.layout;
    const s: Style = {
      ...(vars ?? {}), position: 'relative', width: f.w, ...(l?.hug && flow ? {} : { height: f.h }), overflow: 'hidden',
      ...(f.gradient ? { background: gradient(f.gradient) } : f.fill !== 'transparent' ? { background: colour(f.fill) } : {}),
      ...(f.radius ? { borderRadius: f.radius } : {}), ...border(f), ...effects(f),
      ...(flow && l ? { display: 'flex', flexDirection: l.dir, gap: l.gap, padding: l.pad, alignItems: l.align === 'start' ? 'flex-start' : l.align === 'end' ? 'flex-end' : 'center', boxSizing: 'border-box' } : {}),
    };
    if (flow && l?.hug) delete s.width;
    const list = f.children.map(shown);
    const body = layersOf({ groups: f.groups, children: list }, list, flow, depth, `${pad}  `);
    return `${pad}<div${f === frame ? '' : ` aria-label=${attr(f.name)}`} style=${styleJsx(s)}>${body ? `\n${body}\n${pad}` : ''}</div>`;
  }

  // The frame first, so the styles it uses are known for its root.
  const inner = frameBody(frame, 0, (n) => n);
  const vars = Object.fromEntries(styles);
  const root = Object.keys(vars).length ? inner.replace(/^(\s*<div style=\{\{ )/, `$1...({ ${Object.entries(vars).map(([k, v]) => `'${k}': '${v}'`).join(', ')} } as CSSProperties), `) : inner;
  const parts = [
    `// ${frame.name}, from Design. Colour styles are the custom properties on the outer box.`,
    "import type { CSSProperties } from 'react';",
    '',
    ...[...components.values()].reverse().flatMap((c) => [`function ${c.name}() {`, '  return (', c.body, '  );', '}', '']),
    `export default function ${main}({ style }: { style?: CSSProperties }) {`,
    '  return (',
    root.replace(/^(\s*<div style=\{\{ )([^\n]*?) \}\}>/, (_m, a: string, b: string) => `${a}${b}, ...style }}>`),
    '  );',
    '}',
    '',
  ];
  return { name: main, file: `${main}.tsx`, text: parts.join('\n') };
}

/** Numbers CSS takes without a unit. */
const UNITLESS = new Set(['opacity', 'fontWeight', 'lineHeight', 'flexShrink', 'zIndex']);

/**
 * A layer's CSS as a developer reads it in an inspect panel: what the React code gives it, one property a line, with
 * the colour styles it uses noted at the top. Null for a layer drawn only inside another (a boolean group's).
 */
export function layerCss(doc: DesignDoc, frame: DesignFrame, id: string): string | null {
  let found: Readonly<Record<string, string | number>> | null = null;
  const made = frameReact(doc, frame, (at, style) => { if (at === id) found = style; });
  if (!found) return null;
  const lines = Object.entries(found as Record<string, string | number>).map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${typeof v === 'number' && !UNITLESS.has(k) ? `${r2(v)}px` : v};`);
  const used = [...made.text.matchAll(/'(--[a-z0-9-]+)': '([^']+)'/g)].filter(([, name]) => lines.some((l) => l.includes(`var(${name})`)));
  return [...used.map(([, name, value]) => `/* ${name}: ${value} */`), ...lines].join('\n');
}
