/**
 * Type's UFO in and out: Unified Font Object 3 (https://unifiedfontobject.org/versions/ufo3/), the open folder
 * format Glyphs, FontLab, RoboFont and fontmake read and write. Out: metainfo, fontinfo, layercontents, the default
 * layer's glyphs (contents.plist and one .glif a glyph), kerning and the glyph order in lib. In: the same, plus
 * kerning groups (spread to glyph pairs) and components (drawn into the glyph). Other layers, guidelines, anchors,
 * features and images are not read in this round.
 */
import { nameOk, onCurve, type Contour, type Face, type Glyph, type Kern, type Pt } from './type-format';

// ---- a small XML reader, enough for plists and GLIF ----
export interface El { tag: string; attrs: Record<string, string>; kids: El[]; text: string }
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string): string => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
  if (e[0] === '#') { const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''; }
  return ENT[e] ?? m;
});
export function parseXml(text: string): El | null {
  const root: El = { tag: '#root', attrs: {}, kids: [], text: '' };
  const stack: El[] = [root];
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    const top = stack[stack.length - 1]!;
    if (lt < 0) { top.text += unescape(text.slice(i)); break; }
    if (lt > i) top.text += unescape(text.slice(i, lt));
    if (text.startsWith('<!--', lt)) { const e = text.indexOf('-->', lt); if (e < 0) return null; i = e + 3; continue; }
    if (text.startsWith('<![CDATA[', lt)) { const e = text.indexOf(']]>', lt); if (e < 0) return null; top.text += text.slice(lt + 9, e); i = e + 3; continue; }
    if (text.startsWith('<?', lt)) { const e = text.indexOf('?>', lt); if (e < 0) return null; i = e + 2; continue; }
    if (text.startsWith('<!', lt)) { const e = text.indexOf('>', lt); if (e < 0) return null; i = e + 1; continue; }
    const gt = text.indexOf('>', lt);
    if (gt < 0) return null;
    const body = text.slice(lt + 1, gt);
    i = gt + 1;
    if (body.startsWith('/')) {
      const tag = body.slice(1).trim();
      if (top.tag !== tag || stack.length < 2) return null;
      stack.pop();
      continue;
    }
    const self = body.endsWith('/');
    const inner = self ? body.slice(0, -1) : body;
    const m = /^([^\s/>]+)/.exec(inner);
    if (!m) return null;
    const el: El = { tag: m[1]!, attrs: {}, kids: [], text: '' };
    for (const a of inner.slice(m[1]!.length).matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) el.attrs[a[1]!] = unescape(a[3] ?? a[4] ?? '');
    top.kids.push(el);
    if (!self) stack.push(el);
    if (stack.length > 64) return null;
  }
  return stack.length === 1 ? root : null;
}
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- property lists ----
export type Plist = string | number | boolean | Plist[] | { [k: string]: Plist };
function plistValue(e: El): Plist {
  switch (e.tag) {
    case 'dict': {
      const out: Record<string, Plist> = {};
      for (let k = 0; k + 1 < e.kids.length; k += 2) if (e.kids[k]!.tag === 'key') out[e.kids[k]!.text] = plistValue(e.kids[k + 1]!);
      return out;
    }
    case 'array': return e.kids.map(plistValue);
    case 'integer': case 'real': return Number(e.text.trim()) || 0;
    case 'true': return true;
    case 'false': return false;
    default: return e.text;
  }
}
export function parsePlist(text: string): Plist | null {
  const root = parseXml(text);
  const pl = root?.kids.find((k) => k.tag === 'plist');
  return pl?.kids[0] ? plistValue(pl.kids[0]) : null;
}
function plistXml(v: Plist, pad: string): string {
  if (typeof v === 'string') return `${pad}<string>${esc(v)}</string>`;
  if (typeof v === 'boolean') return `${pad}<${v}/>`;
  if (typeof v === 'number') return Number.isInteger(v) ? `${pad}<integer>${v}</integer>` : `${pad}<real>${v}</real>`;
  if (Array.isArray(v)) return v.length ? `${pad}<array>\n${v.map((x) => plistXml(x, `${pad}  `)).join('\n')}\n${pad}</array>` : `${pad}<array/>`;
  const keys = Object.keys(v);
  return keys.length ? `${pad}<dict>\n${keys.map((k) => `${pad}  <key>${esc(k)}</key>\n${plistXml(v[k]!, `${pad}  `)}`).join('\n')}\n${pad}</dict>` : `${pad}<dict/>`;
}
export function writePlist(v: Plist): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${plistXml(v, '  ')}\n</plist>\n`;
}

// ---- file names (the UFO 3 user-name-to-file-name rules) ----
const ILLEGAL = new Set([...'"*+/:<>?[\\]|'].map((c) => c.charCodeAt(0)));
const RESERVED = new Set(['con', 'prn', 'aux', 'clock$', 'nul', 'a:-z:', 'com1', 'lpt1', 'lpt2', 'lpt3', 'com2', 'com3', 'com4']);
export function glifName(name: string, taken: Set<string>): string {
  let s = '';
  for (const ch of name) {
    const c = ch.codePointAt(0)!;
    if (c < 32 || c === 0x7f || ILLEGAL.has(c)) s += '_';
    else if (ch !== ch.toLowerCase()) s += `${ch}_`;
    else s += ch;
  }
  if (s.startsWith('.')) s = `_${s.slice(1)}`;
  s = s.split('.').map((part) => (RESERVED.has(part.toLowerCase()) ? `_${part}` : part)).join('.');
  s = s.slice(0, 255 - 5);
  let file = `${s}.glif`; let n = 1;
  while (taken.has(file.toLowerCase())) { file = `${s.slice(0, 240)}${String(n).padStart(15, '0')}.glif`; n += 1; }
  taken.add(file.toLowerCase());
  return file;
}

/** A glyph as GLIF format 2. */
export function writeGlif(g: Glyph): string {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', `<glyph name="${esc(g.name)}" format="2">`, `  <advance width="${g.advance}"/>`];
  for (const ch of g.chars ?? '') lines.push(`  <unicode hex="${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}"/>`);
  if (g.contours.length || g.components?.length) {
    lines.push('  <outline>');
    for (const c of g.components ?? []) lines.push(`    <component base="${esc(c.glyph)}"${c.x ? ` xOffset="${c.x}"` : ''}${c.y ? ` yOffset="${c.y}"` : ''}/>`);
    for (const c of g.contours) {
      lines.push('    <contour>');
      const n = c.length;
      c.forEach((p, i) => {
        if (!onCurve(p)) { lines.push(`      <point x="${p[0]}" y="${p[1]}"/>`); return; }
        let offs = 0;
        for (let k = 1; k < n && !onCurve(c[(i - k + n) % n]!); k += 1) offs += 1;
        const type = offs === 0 ? 'line' : offs === 2 ? 'curve' : 'qcurve';
        lines.push(`      <point x="${p[0]}" y="${p[1]}" type="${type}"${p[2] === 's' ? ' smooth="yes"' : ''}/>`);
      });
      lines.push('    </contour>');
    }
    lines.push('  </outline>');
  }
  lines.push('</glyph>', '');
  return lines.join('\n');
}

/** The typeface as UFO 3 files, by path inside the .ufo folder. */
export function writeUfo(f: Face, family: string): Record<string, string> {
  const files: Record<string, string> = {};
  files['metainfo.plist'] = writePlist({ creator: 'com.mobius.type', formatVersion: 3 });
  files['fontinfo.plist'] = writePlist({ familyName: family, styleName: f.style || 'Regular', unitsPerEm: f.unitsPerEm, ascender: f.ascender, descender: f.descender, xHeight: f.xHeight, capHeight: f.capHeight, versionMajor: 1, versionMinor: 0 });
  files['layercontents.plist'] = writePlist([['public.default', 'glyphs']]);
  const taken = new Set<string>(); const contents: Record<string, string> = {};
  for (const g of f.glyphs) { const file = glifName(g.name, taken); contents[g.name] = file; files[`glyphs/${file}`] = writeGlif(g); }
  files['glyphs/contents.plist'] = writePlist(contents);
  if (f.kerning.length) {
    const k: Record<string, Record<string, number>> = {};
    for (const p of f.kerning) (k[p.left] ??= {})[p.right] = p.value;
    files['kerning.plist'] = writePlist(k);
  }
  files['lib.plist'] = writePlist({ 'public.glyphOrder': f.glyphs.map((g) => g.name) });
  return files;
}

type Matrix = [number, number, number, number, number, number];
const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** One GLIF's glyph: its outline, with components still to draw in. */
function readGlif(text: string): { glyph: Glyph; components: Array<{ base: string; m: Matrix }> } | null {
  const g = parseXml(text)?.kids.find((k) => k.tag === 'glyph');
  if (!g) return null;
  const glyph: Glyph = { name: g.attrs.name ?? '', advance: 0, contours: [] };
  const components: Array<{ base: string; m: Matrix }> = [];
  let chars = '';
  for (const k of g.kids) {
    if (k.tag === 'advance') glyph.advance = Math.max(0, Math.round(Number(k.attrs.width) || 0));
    if (k.tag === 'unicode') { const cp = parseInt(k.attrs.hex ?? '', 16); if (cp >= 0 && cp <= 0x10ffff) chars += String.fromCodePoint(cp); }
    if (k.tag !== 'outline') continue;
    for (const c of k.kids) {
      if (c.tag === 'component') {
        const n = (a: string, d: number): number => (c.attrs[a] !== undefined && Number.isFinite(Number(c.attrs[a])) ? Number(c.attrs[a]) : d);
        if (c.attrs.base) components.push({ base: c.attrs.base, m: [n('xScale', 1), n('xyScale', 0), n('yxScale', 0), n('yScale', 1), n('xOffset', 0), n('yOffset', 0)] });
        continue;
      }
      if (c.tag !== 'contour') continue;
      const pts = c.kids.filter((p) => p.tag === 'point');
      if (pts.some((p) => p.attrs.type === 'move')) continue; // open contours and old anchors draw nothing
      const out: Contour = [];
      const n = pts.length;
      pts.forEach((p, i) => {
        const x = Math.round(Number(p.attrs.x) || 0); const y = Math.round(Number(p.attrs.y) || 0);
        const type = p.attrs.type;
        if (!type || type === 'offcurve') { out.push([x, y, 'o']); return; }
        if (type === 'qcurve') {
          // two control points before a qcurve are a TrueType pair with a halfway point between them, not a cubic
          let offs = 0;
          for (let k2 = 1; k2 < n && !(pts[(i - k2 + n) % n]!.attrs.type ?? '').match(/^(line|curve|qcurve|move)$/); k2 += 1) offs += 1;
          if (offs === 2 && out.length >= 2 && !onCurve(out[out.length - 1]!) && !onCurve(out[out.length - 2]!)) {
            const a = out[out.length - 2]!; const b = out[out.length - 1]!;
            out.splice(out.length - 1, 0, [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2), 's']);
          }
        }
        out.push(p.attrs.smooth === 'yes' ? [x, y, 's'] : [x, y]);
      });
      if (out.length >= 2) glyph.contours.push(out);
    }
  }
  if (chars) glyph.chars = [...new Set([...chars])].join('');
  return { glyph, components };
}

export interface UfoRead { face: Face; family?: string; problems: string[] }

/** A UFO (2 or 3) from its files, by path inside the .ufo folder. */
export function readUfo(files: Record<string, string>): UfoRead | { problem: string } {
  const problems: string[] = [];
  if (!files['metainfo.plist']) return { problem: 'This folder is not a UFO: it has no metainfo.plist.' };
  const info = (parsePlist(files['fontinfo.plist'] ?? '') ?? {}) as Record<string, Plist>;
  const nb = (k: string, d: number): number => (typeof info[k] === 'number' ? Math.round(info[k] as number) : d);
  const upm = nb('unitsPerEm', 1000);
  const layers = parsePlist(files['layercontents.plist'] ?? '');
  const dir = Array.isArray(layers) && Array.isArray(layers[0]) && typeof layers[0][1] === 'string' ? layers[0][1] : 'glyphs';
  const contents = parsePlist(files[`${dir}/contents.plist`] ?? '');
  if (!contents || typeof contents !== 'object' || Array.isArray(contents)) return { problem: 'This UFO has no glyph list (glyphs/contents.plist).' };
  const read = new Map<string, NonNullable<ReturnType<typeof readGlif>>>();
  for (const [name, file] of Object.entries(contents)) {
    if (typeof file !== 'string') continue;
    const text = files[`${dir}/${file}`];
    if (text === undefined) { problems.push(`The glyph ${name} has no file.`); continue; }
    const r = readGlif(text);
    if (!r) { problems.push(`The glyph ${name} could not be read.`); continue; }
    r.glyph.name = name;
    read.set(name, r);
  }
  const drawn = new Map<string, Contour[]>();
  const draw = (name: string, depth: number): Contour[] => {
    const have = drawn.get(name);
    if (have) return have;
    const r = read.get(name);
    if (!r || depth > 8) return [];
    const out = [...r.glyph.contours];
    for (const c of r.components) {
      out.push(...draw(c.base, depth + 1).map((con) => con.map((p): Pt => { const [x, y] = apply(c.m, p[0], p[1]); return p[2] ? [Math.round(x), Math.round(y), p[2]] : [Math.round(x), Math.round(y)]; })));
    }
    drawn.set(name, out);
    return out;
  };
  const lib = parsePlist(files['lib.plist'] ?? '') as Record<string, Plist> | null;
  const order = lib && Array.isArray(lib['public.glyphOrder']) ? (lib['public.glyphOrder'] as Plist[]).filter((n): n is string => typeof n === 'string' && read.has(n)) : [];
  const names = [...new Set([...order, ...read.keys()])];
  const glyphs: Glyph[] = [];
  // A component that only moves its glyph stays a component; one that scales or turns it is drawn in as outlines.
  const moves = (m: Matrix): boolean => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1;
  for (const name of names) {
    if (!nameOk(name)) { problems.push(`The glyph "${name}" has a name fonts cannot use; it was left out.`); continue; }
    const r = read.get(name)!;
    const g = r.glyph;
    const keep = r.components.length > 0 && r.components.every((c) => moves(c.m) && read.has(c.base) && nameOk(c.base) && c.base !== name);
    if (keep) glyphs.push({ ...g, components: r.components.map((c) => ({ glyph: c.base, x: Math.round(c.m[4]), y: Math.round(c.m[5]) })) });
    else glyphs.push({ ...g, contours: draw(name, 0) });
  }
  const kept = new Set(glyphs.map((g) => g.name));
  const groups = (parsePlist(files['groups.plist'] ?? '') ?? {}) as Record<string, Plist>;
  const side = (n: string): string[] => (n.startsWith('public.kern') && Array.isArray(groups[n]) ? (groups[n] as Plist[]).filter((x): x is string => typeof x === 'string') : [n]);
  const kerning: Kern[] = [];
  const kern = (parsePlist(files['kerning.plist'] ?? '') ?? {}) as Record<string, Plist>;
  const byPair = new Map<string, { k: Kern; rank: number }>();
  for (const [l, row] of Object.entries(kern)) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    for (const [r, v] of Object.entries(row)) {
      if (typeof v !== 'number') continue;
      const rank = (l.startsWith('public.kern') ? 0 : 2) + (r.startsWith('public.kern') ? 0 : 1); // glyph pairs win over groups
      for (const a of side(l)) for (const b of side(r)) {
        if (!kept.has(a) || !kept.has(b)) continue;
        const key = `${a} ${b}`; const had = byPair.get(key);
        if (!had || had.rank < rank) byPair.set(key, { k: { left: a, right: b, value: Math.round(v) }, rank });
      }
    }
  }
  for (const { k } of byPair.values()) if (k.value) kerning.push(k);
  if (kerning.length > 20000) { problems.push(`This UFO kerns ${kerning.length} pairs; the first 20,000 were kept.`); kerning.length = 20000; }
  const face: Face = {
    version: 1, unitsPerEm: upm, ascender: nb('ascender', Math.round(upm * 0.8)), descender: nb('descender', -Math.round(upm * 0.2)),
    xHeight: nb('xHeight', Math.round(upm * 0.5)), capHeight: nb('capHeight', Math.round(upm * 0.7)), glyphs, kerning,
  };
  if (typeof info.styleName === 'string' && info.styleName) face.style = info.styleName;
  const family = typeof info.familyName === 'string' && info.familyName ? info.familyName : undefined;
  if (family) face.family = family;
  return { face, family, problems };
}

