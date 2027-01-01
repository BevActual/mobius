import { addPage, pagesOf, type DesignDoc, type DesignFrame, type DesignNode, type DesignStyle, type TextStyle, gradientStops, type Gradient, type Paint } from './design-format';
import { apartId } from '../../common/basics/apart-id';

/**
 * Libraries: a design marked `"library": true` shares its components and styles with every other design, from their
 * Assets. Placing a library component brings a copy of it into the design, on a page called Library, with `"from":
 * { "design": "<library's path>", "id": "<its id there>" }`; copies of it are then placed as of any component. When the
 * library changes, the design can take the changes: each brought-in component takes the library's again (its place
 * and id stay, so its copies and their overrides keep working), with the styles it uses.
 */

/** What a library shares: its components and its colour and text styles. */
export function shared(lib: DesignDoc): { components: DesignFrame[]; styles: DesignStyle[]; textStyles: TextStyle[] } {
  return { components: lib.frames.filter((f) => f.component), styles: lib.styles, textStyles: lib.textStyles ?? [] };
}

/** The style names a component uses: colours (`style:<name>`) and text styles. */
function stylesUsed(f: DesignFrame): { colours: Set<string>; texts: Set<string> } {
  const colours = new Set<string>(), texts = new Set<string>();
  const see = (c: string | undefined) => { if (c?.startsWith('style:')) colours.add(c.slice(6)); };
  const painted = (x: { gradient?: Gradient; fills?: readonly Paint[] }) => [...(x.gradient ? gradientStops(x.gradient) : []), ...(x.fills ?? []).flatMap((p) => ('gradient' in p ? gradientStops(p.gradient) : [p]))].map((s) => s.color);
  for (const c of [f.fill, f.stroke, ...painted(f)]) see(c);
  for (const n of f.children) {
    for (const c of [n.fill, n.color, n.stroke, ...painted(n), ...Object.values(n.overrides ?? {}).flatMap((o) => [o.fill, o.color])]) see(c);
    if (n.textStyle) texts.add(n.textStyle);
  }
  return { colours, texts };
}

/** The components a component places copies of, in the library, itself not counted, nearest first. */
function needs(lib: DesignDoc, id: string, seen = new Set<string>()): string[] {
  const f = lib.frames.find((x) => x.id === id && x.component);
  if (!f || seen.has(id)) return [];
  seen.add(id);
  const out: string[] = [];
  for (const n of f.children) if (n.type === 'instance' && n.of && !seen.has(n.of)) out.push(...needs(lib, n.of, seen), n.of);
  return [...new Set(out)].filter((x) => x !== id && lib.frames.some((y) => y.id === x && y.component));
}

const usedIds = (doc: DesignDoc) => new Set(doc.frames.flatMap((f) => [f.id, ...f.children.map((c) => c.id), ...(f.groups ?? []).map((g) => g.id)]));

/** The page brought-in components sit on, made when there is none. */
function libraryPage(doc: DesignDoc): string {
  const had = pagesOf(doc).find((p) => p.name === 'Library');
  if (had) return had.id;
  const id = addPage(doc);
  doc.pages = pagesOf(doc).map((p) => (p.id === id ? { ...p, name: 'Library' } : p));
  return id;
}

/**
 * A library component's content put on a frame of this design: its size, look and layers, each layer's id prefixed by
 * the frame's own (so ids stay unique, and stay the same each time, which keeps copies' overrides pointing at them),
 * and copies inside it pointing at this design's brought-in components.
 */
function fill(target: DesignFrame, src: DesignFrame, localOf: (libId: string) => string | undefined): void {
  const id = (x: string) => `${target.id}-${x}`;
  Object.assign(target, { name: src.name, w: src.w, h: src.h, fill: src.fill, radius: src.radius, stroke: src.stroke, strokeWidth: src.strokeWidth, component: true });
  for (const k of ['variant', 'layout', 'shadow', 'gradient'] as const) { if (src[k]) (target as unknown as Record<string, unknown>)[k] = structuredClone(src[k]); else delete target[k]; }
  target.children = src.children.map((c): DesignNode => {
    const n = structuredClone(c);
    n.id = id(c.id);
    if (n.group) n.group = id(n.group);
    if (n.type === 'instance' && n.of) n.of = localOf(n.of) ?? n.of;
    if (n.link) { delete n.link; delete n.transition; delete n.overlay; }
    return n;
  });
  if (src.groups?.length) target.groups = src.groups.map((g) => ({ ...structuredClone(g), id: id(g.id), ...(g.parent ? { parent: id(g.parent) } : {}), ...(g.box ? { box: id(g.box) } : {}) }));
  else delete target.groups;
}

/** The library's modes, added to the design's, so the styles' colours in them show. */
function takeModes(doc: DesignDoc, lib: DesignDoc): void {
  if (!lib.modes || lib.modes.length < 2) return;
  const mine = doc.modes && doc.modes.length > 1 ? doc.modes : [lib.modes[0]!];
  doc.modes = [...mine, ...lib.modes.filter((m) => !mine.includes(m))];
}

/** The styles brought-in components use, taken from the library: added where missing, and (with `replace`) made the same where they differ. */
function bringStyles(doc: DesignDoc, lib: DesignDoc, frames: readonly DesignFrame[], replace: boolean): void {
  if (frames.length) takeModes(doc, lib);
  for (const f of frames) {
    const { colours, texts } = stylesUsed(f);
    for (const name of colours) {
      const s = lib.styles.find((x) => x.name === name);
      if (!s) continue;
      const mine = doc.styles.find((x) => x.name === name);
      if (!mine) doc.styles.push(structuredClone(s)); else if (replace) { mine.color = s.color; if (s.modes) mine.modes = { ...s.modes }; else delete mine.modes; }
    }
    for (const name of texts) {
      const t = lib.textStyles?.find((x) => x.name === name);
      if (!t) continue;
      const list = (doc.textStyles ??= []);
      const at = list.findIndex((x) => x.name === name);
      if (at < 0) list.push({ ...t }); else if (replace) list[at] = { ...t };
    }
  }
}

/**
 * A library's component brought into the design (with the components its copies need), or the one already brought
 * in. Returns its id here.
 */
export function bringIn(doc: DesignDoc, lib: DesignDoc, libPath: string, id: string): string | null {
  if (!lib.frames.some((f) => f.id === id && f.component)) return null;
  const local = (libId: string) => doc.frames.find((f) => f.from?.design === libPath && f.from.id === libId)?.id;
  let page: string | null = null;
  const made: DesignFrame[] = [];
  for (const want of [...needs(lib, id), id]) {
    if (local(want)) continue;
    page ??= libraryPage(doc);
    const taken = usedIds(doc);
    const id = apartId('f', doc.frames.length + 1, taken);
    const onPage = doc.frames.filter((f) => f.page === page);
    const x = onPage.reduce((m, f) => Math.max(m, f.x + f.w + 80), 0);
    const frame: DesignFrame = { id, name: '', x, y: 0, w: 1, h: 1, fill: 'transparent', radius: 0, stroke: 'transparent', strokeWidth: 0, page: page === pagesOf(doc)[0]?.id ? undefined : page, from: { design: libPath, id: want }, children: [] };
    if (!frame.page) delete frame.page;
    doc.frames.push(frame);
    fill(frame, lib.frames.find((f) => f.id === want)!, local);
    made.push(frame);
  }
  bringStyles(doc, lib, made, false);
  return local(id) ?? null;
}

/** The brought-in components that differ from their library's now (or whose library no longer has them: those are left as they are). */
export function outOfDate(doc: DesignDoc, lib: DesignDoc, libPath: string): string[] {
  const out: string[] = [];
  const local = (libId: string) => doc.frames.find((f) => f.from?.design === libPath && f.from.id === libId)?.id;
  for (const f of doc.frames) {
    if (f.from?.design !== libPath) continue;
    const src = lib.frames.find((x) => x.id === f.from!.id && x.component);
    if (!src) continue;
    const fresh = structuredClone(f);
    fill(fresh, src, local);
    if (JSON.stringify(fresh) !== JSON.stringify(f)) { out.push(f.id); continue; }
    const { colours, texts } = stylesUsed(f);
    if ([...colours].some((name) => { const a = lib.styles.find((s) => s.name === name), b = doc.styles.find((s) => s.name === name); return a && b && (a.color !== b.color || JSON.stringify(a.modes ?? {}) !== JSON.stringify(b.modes ?? {})); })
      || [...texts].some((name) => { const a = lib.textStyles?.find((s) => s.name === name), b = doc.textStyles?.find((s) => s.name === name); return a && b && JSON.stringify(a) !== JSON.stringify(b); })) out.push(f.id);
  }
  return out;
}

/** The library's changes taken: each brought-in component made as the library's is now, with the styles it uses. */
export function takeUpdates(doc: DesignDoc, lib: DesignDoc, libPath: string): number {
  const ids = outOfDate(doc, lib, libPath);
  const local = (libId: string) => doc.frames.find((f) => f.from?.design === libPath && f.from.id === libId)?.id;
  const frames = doc.frames.filter((f) => ids.includes(f.id));
  for (const f of frames) fill(f, lib.frames.find((x) => x.id === f.from!.id)!, local);
  bringStyles(doc, lib, frames, true);
  return frames.length;
}

/** A library's colour and text styles added to the design, where it has none of the same name. */
export function bringAllStyles(doc: DesignDoc, lib: DesignDoc): number {
  let n = 0;
  takeModes(doc, lib);
  for (const s of lib.styles) if (!doc.styles.some((x) => x.name === s.name)) { doc.styles.push(structuredClone(s)); n++; }
  for (const t of lib.textStyles ?? []) if (!doc.textStyles?.some((x) => x.name === t.name)) { (doc.textStyles ??= []).push({ ...t }); n++; }
  return n;
}
