import { colourIn, fontStack, type DesignDoc } from './design-format';
import { varName } from './design-react';

/**
 * A design's colour and text styles as tokens for code: a CSS file of custom properties (the first mode on `:root`, each
 * other mode under `[data-mode="<name>"]`) with a class per text style, and a JSON file in the Design Tokens Community
 * Group's format (`$type` and `$value`), the other modes' colours under `$extensions`.
 */

const slug = (name: string) => varName(name).slice(2);

export function tokensCss(doc: DesignDoc): string {
  const modes = doc.modes && doc.modes.length > 1 ? doc.modes : [];
  const block = (sel: string, lines: string[]) => (lines.length ? [`${sel} {`, ...lines.map((l) => `  ${l}`), '}', ''] : []);
  const out = ['/* Colour and text styles, from Design. */', ''];
  out.push(...block(':root', doc.styles.map((s) => `${varName(s.name)}: ${s.color};`)));
  for (const m of modes.slice(1)) out.push(...block(`[data-mode="${m.replace(/"/g, '')}"]`, doc.styles.filter((s) => colourIn(s, doc, m) !== s.color).map((s) => `${varName(s.name)}: ${colourIn(s, doc, m)};`)));
  for (const t of doc.textStyles ?? []) {
    out.push(...block(`.text-${slug(t.name)}`, [`font-family: ${fontStack(t.font)};`, `font-size: ${t.size}px;`, `font-weight: ${t.weight};`, `line-height: ${t.lineHeight};`, ...(t.letter ? [`letter-spacing: ${t.letter}px;`] : [])]));
  }
  return out.join('\n');
}

export function tokensJson(doc: DesignDoc): string {
  const modes = doc.modes && doc.modes.length > 1 ? doc.modes : [];
  const color = Object.fromEntries(doc.styles.map((s) => [s.name, {
    $type: 'color', $value: s.color,
    ...(modes.length > 1 ? { $extensions: { 'app.mobius.modes': Object.fromEntries(modes.map((m) => [m, colourIn(s, doc, m)])) } } : {}),
  }]));
  const typography = Object.fromEntries((doc.textStyles ?? []).map((t) => [t.name, {
    $type: 'typography', $value: { fontFamily: t.font, fontSize: `${t.size}px`, fontWeight: t.weight, lineHeight: t.lineHeight, letterSpacing: `${t.letter}px` },
  }]));
  return `${JSON.stringify({ ...(doc.styles.length ? { color } : {}), ...(doc.textStyles?.length ? { typography } : {}) }, null, 2)}\n`;
}
