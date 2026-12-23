import { type DesignDoc, type DesignNode, resolveColor } from './design-format';

/** A color the design is drawn with: how many places use it, the layers that do, and its style's name when it has one. */
export interface UsedColor { color: string; count: number; ids: string[]; style?: string }

/** The color values a layer is drawn with: its text's for a text layer, else its fill, gradient and line. */
function colorsOf(n: DesignNode): string[] {
  if (n.type === 'image' || n.type === 'instance') return [];
  if (n.type === 'line') return [n.stroke];
  const fill = n.gradient ? [n.gradient.from, n.gradient.to] : [n.fill];
  const more = (n.fills ?? []).flatMap((p) => ('gradient' in p ? [p.gradient.from, p.gradient.to] : [p.color]));
  return [...(n.type === 'text' ? [n.color] : []), ...fill, ...more, ...(n.strokeWidth > 0 ? [n.stroke] : [])];
}

const seen = (c: string) => c !== 'transparent' && !/^#[0-9a-f]{6}00$/i.test(c);

/** The colors on some frames' layers, the most used first: what the design is made of, named in styles or not. */
export function usedColors(doc: DesignDoc, frames: DesignDoc['frames'] = doc.frames): UsedColor[] {
  const all = new Map<string, UsedColor>();
  const add = (value: string, id: string) => {
    if (!value) return;
    const color = resolveColor(value, doc.styles).toLowerCase();
    if (!seen(color)) return;
    const at = all.get(color) ?? { color, count: 0, ids: [] };
    if (!at.ids.includes(id)) { at.ids.push(id); at.count++; }
    if (value.startsWith('style:')) at.style = value.slice(6);
    all.set(color, at);
  };
  for (const f of frames) for (const n of f.children) if (!n.hidden) for (const c of colorsOf(n)) add(c, n.id);
  return [...all.values()].sort((a, b) => b.count - a.count);
}

/** Makes a color a style: every layer that has it written out follows the style from now on. */
export function styleFromColor(doc: DesignDoc, color: string): string {
  let k = doc.styles.length + 1;
  while (doc.styles.some((s) => s.name === `Color ${k}`)) k++;
  const name = `Color ${k}`, ref = `style:${name}`;
  doc.styles.push({ name, color });
  const to = (c: string) => (c.toLowerCase() === color.toLowerCase() ? ref : c);
  for (const f of doc.frames) {
    f.fill = to(f.fill);
    for (const n of f.children) {
      n.fill = to(n.fill); n.color = to(n.color); n.stroke = to(n.stroke);
      if (n.gradient) n.gradient = { ...n.gradient, from: to(n.gradient.from), to: to(n.gradient.to) };
      if (n.fills) n.fills = n.fills.map((p) => ('gradient' in p ? { gradient: { ...p.gradient, from: to(p.gradient.from), to: to(p.gradient.to) } } : { color: to(p.color) }));
    }
  }
  return name;
}
