import { linePieces, pieces, placeLines } from './design-text';
import { insetRadii } from './design-shapes';
import { shadowsOf, inMode, isMask, masksOf, componentOf, DEFAULT_FONT, fontStack, gradientCircle, gradientLine, gradientStops, lineEnds, resolveColor, typeOf, withOverride, type DesignDoc, type DesignFrame, type DesignGroup, type DesignNode, type Gradient } from './design-format';
import { boundsOf, outlined, placedSegs, segsD, shapeSegs, type BoolOp } from './design-path';
import { wrapText } from './design-export';

/**
 * A frame as an SVG file, drawn as the canvas shows it: shapes, paths and boolean groups as paths, text as text (so it
 * stays text in other tools), pictures inside it, gradients, drop shadows, blurs and turns. `pictures` are the
 * design's pictures as `data:` addresses; `measure` gives a run of text's width in a font, to break lines where the
 * canvas does.
 */
/**
 * `tag` marks the background (data-back) and each top-level layer with its id (data-layer), so Present can move them
 * smartly between frames. `ids` goes before every id inside, for pictures that share a page.
 */
export function frameSvg(doc: DesignDoc, frame: DesignFrame, pictures: Readonly<Record<string, string>>, measure: (text: string, font: string) => number, opts: { tag?: boolean; ids?: string } = {}): string {
  doc = inMode(doc, frame.mode);
  const defs: string[] = [];
  let next = 0;
  const uid = (kind: string) => `${opts.ids ?? ''}${kind}${++next}`;

  /** A colour as an SVG paint and its opacity, since not every tool reads #rrggbbaa. */
  const paint = (c: string, name: 'fill' | 'stroke' | 'stop' | 'flood'): string => {
    const v = resolveColor(c, doc.styles);
    if (v === 'transparent') return name === 'stop' || name === 'flood' ? `${name}-color="#000" ${name}-opacity="0"` : `${name}="none"`;
    const long = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.test(v) ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}` : v;
    const m = /^(#[0-9a-f]{6})([0-9a-f]{2})$/i.exec(long);
    const key = name === 'stop' || name === 'flood' ? `${name}-color` : name;
    return m ? `${key}="${m[1]}" ${name}-opacity="${r3(parseInt(m[2]!, 16) / 255)}"` : `${key}="${esc(long)}"`;
  };
  const gradient = (g: Gradient, box: { x: number; y: number; w: number; h: number }): string => {
    const id = uid('g');
    const stops = gradientStops(g).map((s) => `<stop offset="${r3(s.at)}" ${paint(s.color, 'stop')}/>`).join('');
    if (g.radial) {
      const c = gradientCircle(g, box.w, box.h);
      defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${r2(box.x + c.x)}" cy="${r2(box.y + c.y)}" r="${r2(c.r)}">${stops}</radialGradient>`);
      return `fill="url(#${id})"`;
    }
    const l = gradientLine(g.angle, box.w, box.h);
    defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${r2(box.x + l.x0)}" y1="${r2(box.y + l.y0)}" x2="${r2(box.x + l.x1)}" y2="${r2(box.y + l.y1)}">${stops}</linearGradient>`);
    return `fill="url(#${id})"`;
  };
  /** A layer's drop shadow and blur as a filter, and its turn, around what it draws. */
  const effects = (n: { x: number; y: number; w: number; h: number; rotate?: number; shadow?: DesignNode['shadow']; shadows?: DesignNode['shadows']; blur?: number; opacity?: number; blend?: DesignNode['blend'] }, body: string): string => {
    const attrs: string[] = [];
    if (n.rotate) attrs.push(`transform="rotate(${n.rotate} ${r2(n.x + n.w / 2)} ${r2(n.y + n.h / 2)})"`);
    if (n.opacity !== undefined && n.opacity !== 1) attrs.push(`opacity="${n.opacity}"`);
    if (n.blend) attrs.push(`style="mix-blend-mode:${n.blend}"`);
    const all = shadowsOf(n);
    if (all.length || n.blur) {
      const id = uid('fx');
      const parts: string[] = [];
      const under: string[] = [], over: string[] = [];
      all.forEach((sh, k) => {
        const spread = sh.spread ? `<feMorphology in="${sh.inner ? 'inv' : 'SourceAlpha'}" operator="${sh.spread > 0 ? 'dilate' : 'erode'}" radius="${Math.abs(sh.spread)}" result="m${k}"/>` : '';
        const from = sh.spread ? `m${k}` : sh.inner ? 'inv' : 'SourceAlpha';
        const shade = `${spread}<feOffset in="${from}" dx="${sh.x}" dy="${sh.y}" result="o${k}"/><feGaussianBlur in="o${k}" stdDeviation="${r2(sh.blur / 2)}" result="b${k}"/><feFlood ${paint(sh.color, 'flood')}/><feComposite in2="b${k}" operator="in" result="s${k}"/>`;
        if (sh.inner) { parts.push(`${shade}<feComposite in="s${k}" in2="SourceAlpha" operator="in" result="i${k}"/>`); over.push(`i${k}`); }
        else { parts.push(shade); under.push(`s${k}`); }
      });
      // Inner shadows start from the outside of the shape: its alpha turned inside out.
      const inv = over.length ? '<feComponentTransfer in="SourceAlpha" result="inv"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>' : '';
      const src = n.blur ? `<feGaussianBlur in="SourceGraphic" stdDeviation="${n.blur}" result="src"/>` : '';
      const merge = all.length ? `<feMerge>${[...under, n.blur ? 'src' : 'SourceGraphic', ...over].map((x) => `<feMergeNode in="${x}"/>`).join('')}</feMerge>` : '';
      defs.push(`<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%">${inv}${src}${parts.join('')}${merge}</filter>`);
      attrs.push(`filter="url(#${id})"`);
    }
    return attrs.length ? `<g ${attrs.join(' ')}>${body}</g>` : body;
  };
  const at = (x: number, y: number) => (x || y ? ` transform="translate(${r2(x)} ${r2(y)})"` : '');
  /** A border inside the edge, as the canvas draws it: the outline pulled in by half its width. */
  const border = (n: DesignNode): string => {
    if (n.strokeWidth <= 0 || n.stroke === 'transparent') return '';
    const i = n.strokeWidth / 2;
    const inner = { ...n, w: Math.max(0, n.w - n.strokeWidth), h: Math.max(0, n.h - n.strokeWidth), radius: Math.max(0, n.radius - i), ...(n.corners ? { corners: insetRadii(n, i) } : {}) };
    return `<path d="${segsD(shapeSegs(inner))}"${at(n.x + i, n.y + i)} fill="none" ${paint(n.stroke, 'stroke')} stroke-width="${n.strokeWidth}"/>`;
  };
  // The path is moved into place, so its gradient is laid out in its own box.
  const fillOf = (n: DesignNode) => (n.gradient ? gradient(n.gradient, { x: 0, y: 0, w: n.w, h: n.h }) : paint(n.fill, 'fill'));

  const bool = (nodes: DesignNode[], op: BoolOp): string => {
    const base = nodes[0]!;
    const ds = nodes.map((n) => segsD(placedSegs(n)));
    const fill = base.gradient ? gradient(base.gradient, boundsOf(nodes)) : paint(base.fill, 'fill');
    const [first, ...rest] = ds;
    let body: string;
    if (op === 'union') body = `<g ${fill}>${ds.map((d) => `<path d="${d}"/>`).join('')}</g>`;
    else if (op === 'exclude') body = `<path d="${ds.join('')}" fill-rule="evenodd" ${fill}/>`;
    else if (op === 'subtract') {
      const id = uid('m');
      defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${frame.w}" height="${frame.h}"><path d="${first}" fill="#fff"/>${rest.map((d) => `<path d="${d}" fill="#000"/>`).join('')}</mask>`);
      body = `<path d="${first}" ${fill} mask="url(#${id})"/>`;
    } else {
      body = `<path d="${first}" ${fill}/>`;
      for (const d of rest) { const id = uid('c'); defs.push(`<clipPath id="${id}"><path d="${d}"/></clipPath>`); body = `<g clip-path="url(#${id})">${body}</g>`; }
    }
    if (base.strokeWidth > 0 && base.stroke !== 'transparent') {
      // The border is only on the outline the group makes: its shape worn away by the width, and the rest coloured.
      const id = uid('b');
      defs.push(`<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="${frame.w}" height="${frame.h}"><feMorphology in="SourceAlpha" operator="erode" radius="${base.strokeWidth}" result="inner"/><feComposite in="SourceAlpha" in2="inner" operator="out" result="ring"/><feFlood ${paint(base.stroke, 'flood')}/><feComposite in2="ring" operator="in"/></filter>`);
      body += `<g filter="url(#${id})">${body}</g>`;
    }
    return effects({ ...base, rotate: undefined }, body);
  };

  const text = (n: DesignNode): string => {
    const t = typeOf(n, doc);
    const family = t.font === DEFAULT_FONT ? `Inter, system-ui, sans-serif` : fontStack(t.font);
    const shown = n.case === 'upper' ? n.text.toUpperCase() : n.case === 'lower' ? n.text.toLowerCase() : n.text;
    const font = `${t.weight} ${t.size}px ${family}`;
    const lh = t.size * t.lineHeight;
    const x = n.align === 'center' ? n.x + n.w / 2 : n.align === 'right' ? n.x + n.w : n.x;
    const lines = wrapText(shown, n.w, (s) => measure(s, font) + (t.letter ? t.letter * s.length : 0));
    const anchor = n.align === 'center' ? ' text-anchor="middle"' : n.align === 'right' ? ' text-anchor="end"' : '';
    const deco = n.decoration ? ` text-decoration="${n.decoration === 'strike' ? 'line-through' : 'underline'}"` : '';
    const spacing = t.letter ? ` letter-spacing="${t.letter}"` : '';
    // Parts set apart are spans of their own look inside each line.
    const all = n.runs?.length ? pieces(shown, n.runs) : null;
    const inner = (line: { text: string; from: number }) => (all ? linePieces(all, line).map((p) => (p.weight || p.italic || p.color || p.decoration ? `<tspan${p.weight ? ` font-weight="${p.weight}"` : ''}${p.italic ? ' font-style="italic"' : ''}${p.color ? ` ${paint(p.color, 'fill')}` : ''}${p.decoration ? ` text-decoration="${p.decoration === 'strike' ? 'line-through' : 'underline'}"` : ''}>${esc(p.text)}</tspan>` : esc(p.text))).join('') : esc(line.text));
    return `<text font-family="${esc(family)}" font-size="${t.size}" font-weight="${t.weight}" ${paint(n.color, 'fill')}${anchor}${deco}${spacing} dominant-baseline="central">${placeLines(shown, lines).map((line, i) => `<tspan x="${r2(x)}" y="${r2(n.y + lh * i + lh / 2)}">${inner(line)}</tspan>`).join('')}</text>`;
  };

  const line = (n: DesignNode): string => {
    if (n.strokeWidth <= 0 || n.stroke === 'transparent') return '';
    const e = lineEnds(n);
    const ends = n.ends ?? 'none';
    let marker = '';
    if (ends !== 'none') {
      const id = uid('a');
      defs.push(`<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 1 9 5 0 9z" ${paint(n.stroke, 'fill')}/></marker>`);
      marker = ` marker-end="url(#${id})"${ends === 'both' ? ` marker-start="url(#${id})"` : ''}`;
    }
    return `<line x1="${r2(n.x + e.x1)}" y1="${r2(n.y + e.y1)}" x2="${r2(n.x + e.x2)}" y2="${r2(n.y + e.y2)}" ${paint(n.stroke, 'stroke')} stroke-width="${n.strokeWidth}" stroke-linecap="${ends === 'none' ? 'round' : 'butt'}"${n.dash ? ` stroke-dasharray="${n.strokeWidth * 3} ${n.strokeWidth * 2}"` : ''}${marker}/>`;
  };

  /** Extra fills over a shape's own, each its outline again. */
  const fillsOf = (n: DesignNode, d: string, move: string): string => (n.fills ?? []).map((p) => `<path d="${d}"${move} ${'gradient' in p ? gradient(p.gradient, { x: 0, y: 0, w: n.w, h: n.h }) : paint(p.color, 'fill')}/>`).join('');

  const layers = (list: readonly DesignNode[], groups: readonly DesignGroup[] | undefined, depth: number): string => {
    const out: string[] = [];
    const drawn = new Set<string>();
    const here = { groups: groups as DesignGroup[] | undefined, children: list as DesignNode[] };
    const clips = new Map<string, string>();
    /** What a layer draws, clipped by the masks it is under. */
    const masked = (n: DesignNode, body: string): string => masksOf(here, n).reduce((b, m) => {
      let id = clips.get(m.id);
      if (!id) { id = uid('k'); clips.set(m.id, id); defs.push(`<clipPath id="${id}"><path d="${segsD(placedSegs(m))}"/></clipPath>`); }
      return `<g clip-path="url(#${id})">${b}</g>`;
    }, body);
    for (const n of list) {
      if (n.hidden || isMask(here, n)) continue;
      const g = n.group && outlined(n.type) ? groups?.find((x) => x.id === n.group && x.op) : undefined;
      if (g) {
        if (!drawn.has(g.id)) { drawn.add(g.id); out.push(masked(n, bool(list.filter((c) => c.group === g.id && !c.hidden && outlined(c.type)), g.op!))); }
        continue;
      }
      let body = '';
      if (n.type === 'text') body = text(n);
      else if (n.type === 'line') body = line(n);
      else if (n.type === 'path') {
        const fill = n.gradient ? gradient(n.gradient, { x: 0, y: 0, w: n.w, h: n.h }) : paint(n.fill, 'fill');
        const stroke = n.strokeWidth > 0 && n.stroke !== 'transparent' ? ` ${paint(n.stroke, 'stroke')} stroke-width="${n.strokeWidth}" stroke-linejoin="round" stroke-linecap="round"` : '';
        const d = segsD(shapeSegs(n));
        body = n.fills?.length ? `<path d="${d}"${at(n.x, n.y)} ${fill}/>${fillsOf(n, d, at(n.x, n.y))}${stroke ? `<path d="${d}"${at(n.x, n.y)} fill="none"${stroke}/>` : ''}` : `<path d="${d}"${at(n.x, n.y)} ${fill}${stroke}/>`;
      } else if (n.type === 'image') {
        const id = uid('c');
        defs.push(`<clipPath id="${id}"><path d="${segsD(shapeSegs(n))}"${at(n.x, n.y)}/></clipPath>`);
        const url = n.src ? pictures[n.src] : undefined;
        body = (url ? `<image href="${esc(url)}" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" preserveAspectRatio="${n.fit === 'contain' ? 'xMidYMid meet' : n.fit === 'stretch' ? 'none' : 'xMidYMid slice'}" clip-path="url(#${id})"/>` : '') + border(n);
      } else if (n.type === 'instance') {
        const main = componentOf(doc, n);
        if (main && depth < 4) {
          const id = uid('c');
          defs.push(`<clipPath id="${id}"><path d="${segsD(shapeSegs({ type: 'rect', x: 0, y: 0, w: main.w, h: main.h, radius: main.radius }))}"/></clipPath>`);
          const back = main.fill !== 'transparent' ? `<rect width="${main.w}" height="${main.h}" ${paint(main.fill, 'fill')}/>` : '';
          body = `<g transform="translate(${n.x} ${n.y}) scale(${r3(n.w / (main.w || 1))} ${r3(n.h / (main.h || 1))})"><g clip-path="url(#${id})">${back}${layers(main.children.map((c) => withOverride(c, n)), main.groups, depth + 1)}</g></g>`;
        }
      } else {
        const d = segsD(shapeSegs(n));
        body = `<path d="${d}"${at(n.x, n.y)} ${fillOf(n)}/>${fillsOf(n, d, at(n.x, n.y))}${border(n)}`;
      }
      if (body) {
        const drawnBody = masked(n, effects(n, body));
        out.push(opts.tag && depth === 0 ? `<g data-layer="${esc(n.id)}">${drawnBody}</g>` : drawnBody);
      }
    }
    return out.join('\n');
  };

  const clip = uid('frame');
  const box = { type: 'rect', x: 0, y: 0, w: frame.w, h: frame.h, radius: frame.radius };
  defs.push(`<clipPath id="${clip}"><path d="${segsD(shapeSegs(box))}"/></clipPath>`);
  const back = frame.gradient ? `<path d="${segsD(shapeSegs(box))}" ${gradient(frame.gradient, box)}/>` : frame.fill !== 'transparent' ? `<path d="${segsD(shapeSegs(box))}" ${paint(frame.fill, 'fill')}/>` : '';
  const body = layers(frame.children, frame.groups, 0);
  const edge = frame.strokeWidth > 0 && frame.stroke !== 'transparent' ? border({ ...box, stroke: frame.stroke, strokeWidth: frame.strokeWidth } as DesignNode) : '';
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.w}" height="${frame.h}" viewBox="0 0 ${frame.w} ${frame.h}">`,
    `<title>${esc(frame.name)}</title>`,
    `<defs>${defs.join('')}</defs>`,
    `<g clip-path="url(#${clip})">`,
    opts.tag && back ? `<g data-back="">${back}</g>` : back,
    body,
    edge,
    '</g>',
    '</svg>',
    '',
  ].join('\n');
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
