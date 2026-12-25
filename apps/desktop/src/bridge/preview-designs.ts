import { writeDesign, type DesignDoc } from '../apps/design/design-format';

/** The preview's Design app: designs kept in memory while the preview is open, so the canvas can be used without the core. */
const now = Date.now();
const t = (id: string, name: string, x: number, y: number, w: number, h: number, text: string, size: number, weight: number, color: string, align: 'left' | 'center' = 'left') =>
  ({ id, type: 'text' as const, name, x, y, w, h, fill: 'transparent', radius: 0, opacity: 1, text, size, weight, color, align, stroke: 'transparent', strokeWidth: 0 });
const r = (id: string, name: string, x: number, y: number, w: number, h: number, fill: string, radius = 0, type: 'rect' | 'ellipse' = 'rect') =>
  ({ id, type, name, x, y, w, h, fill, radius, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left' as const, stroke: 'transparent', strokeWidth: 0 });
const HOME: DesignDoc = {
  version: 1,
  styles: [{ name: 'Primary', color: '#5856d6' }, { name: 'Ink', color: '#1d1d1f' }, { name: 'Muted', color: '#6e6e73' }],
  frames: [
    { id: 'f1', name: 'Home', x: 0, y: 0, w: 393, h: 852, fill: '#ffffff', radius: 0, stroke: 'transparent', strokeWidth: 0, children: [
      t('n1', 'Title', 24, 96, 345, 40, 'Lisbon offsite', 32, 700, 'style:Ink'),
      t('n2', 'Dates', 24, 140, 345, 24, '23 to 26 June · 14 people', 16, 400, 'style:Muted'),
      r('n3', 'Hero', 24, 188, 345, 220, '#e9e8ff', 20),
      r('n4', 'Sun', 268, 214, 72, 72, '#ffcc00', 0, 'ellipse'),
      t('n5', 'Section', 24, 440, 345, 28, 'Plan', 22, 700, 'style:Ink'),
      r('n6', 'Card 1', 24, 480, 345, 76, '#f2f2f7', 14),
      r('n7', 'Card 2', 24, 568, 345, 76, '#f2f2f7', 14),
      r('n8', 'Button', 24, 760, 345, 52, 'style:Primary', 14),
      t('n9', 'Button label', 24, 774, 345, 24, 'Book the flights', 17, 600, '#ffffff', 'center'),
    ] },
    { id: 'f2', name: 'Trip detail', x: 473, y: 0, w: 393, h: 852, fill: '#f9f9fb', radius: 0, stroke: 'transparent', strokeWidth: 0, children: [
      t('n10', 'Heading', 24, 96, 345, 36, 'Day one', 28, 700, 'style:Ink'),
      r('n11', 'Map', 24, 150, 345, 260, '#dfe9f5', 16),
    ] },
  ],
};
const TEXT: Record<string, string> = { 'Trip app/Home.json': writeDesign(HOME) };
const MODIFIED: Record<string, number> = { 'Trip app/Home.json': now - 3_600_000 };
const FILES: Record<string, string> = {};
/** Versions kept as the preview is used: what a design held before a save (one every few minutes), and named ones. */
const VERSIONS: Record<string, { whenMs: number; content: string; source: 'kept'; name?: string }[]> = {};
export const SITES: Record<string, { folder: string; files: { path: string; text?: string; base64?: string }[] }> = {};
const title = (path: string) => path.slice(path.indexOf('/') + 1, -5);

export const PREVIEW_DESIGNS: Record<string, (...args: never[]) => unknown> = {
  'designs.list': () => [{ name: 'Trip app', pages: Object.keys(TEXT).map((path) => ({ path, title: title(path), modified: MODIFIED[path] ?? now })) }],
  'designs.read': ((path: string) => (path in TEXT ? { path, content: TEXT[path], modified: MODIFIED[path] ?? now } : { ok: false, message: 'that design is not there' })) as never,
  'designs.save': ((path: string, content: string) => {
    const before = TEXT[path], kept = (VERSIONS[path] ??= []), last = kept.filter((v) => !v.name).at(-1);
    if (before !== undefined && before !== content && (!last || Date.now() - last.whenMs > 5 * 60_000)) kept.push({ whenMs: MODIFIED[path] ?? now, content: before, source: 'kept' });
    TEXT[path] = content; MODIFIED[path] = Date.now();
    return { path, modified: MODIFIED[path] };
  }) as never,
  'designs.versions': ((path: string) => {
    const list = [...(VERSIONS[path] ?? [])].sort((a, b) => b.whenMs - a.whenMs);
    return list.filter((v) => v.name || v.content !== TEXT[path]).map((v) => ({ ...v }));
  }) as never,
  'designs.nameVersion': ((path: string, name: string, whenMs?: number) => {
    const kept = (VERSIONS[path] ??= []);
    name = name.trim().slice(0, 120);
    if (whenMs === undefined) {
      if (!name) return { ok: false, message: 'a name is needed' };
      const at = Math.max(Date.now(), (kept.at(-1)?.whenMs ?? 0) + 1);
      kept.push({ whenMs: at, content: TEXT[path] ?? '', source: 'kept', name });
      return { whenMs: at, name };
    }
    const v = kept.find((x) => x.whenMs === whenMs);
    if (!v) return { ok: false, message: 'that version is not there' };
    if (name) v.name = name; else delete v.name;
    return { whenMs, name };
  }) as never,
  'designs.createPage': ((folder: string, name?: string) => {
    const path = `${folder}/${(name ?? '').trim() || 'Untitled design'}.json`;
    TEXT[path] = writeDesign({ version: 1, styles: [], frames: [{ id: 'f1', name: 'Frame 1', x: 0, y: 0, w: 393, h: 852, fill: '#ffffff', radius: 0, stroke: 'transparent', strokeWidth: 0, children: [] }] });
    MODIFIED[path] = Date.now();
    return { path, content: TEXT[path], modified: MODIFIED[path] };
  }) as never,
  // Pictures added to a design are kept for as long as the preview is open.
  'designs.attach': ((path: string, name: string, base64: string) => {
    const ref = `${title(path)} files/${name}`.replace(/ /g, '%20');
    FILES[ref] = `data:${/\.svg$/i.test(name) ? 'image/svg+xml' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : 'image/png'};base64,${base64}`;
    return { path, ref, name, image: true };
  }) as never,
  'designs.asset': ((_path: string, ref: string) => (FILES[ref] ? { dataUrl: FILES[ref], size: 1 } : { ok: false, message: 'that file is not there' })) as never,
  // A website saved in the preview is kept in memory, so what would be written can be read back.
  'designs.saveSite': ((path: string, name: string, files: { path: string; text?: string; base64?: string }[]) => {
    const had = SITES[path];
    SITES[path] = { folder: had?.folder ?? `pages/${name}`, files };
    return { folder: SITES[path].folder, files: files.length, kept: [] };
  }) as never,
  'designs.site': ((path: string) => (SITES[path] ? { folder: SITES[path].folder, files: SITES[path].files.length } : null)) as never,
  'designs.remove': ((path: string) => { delete TEXT[path]; return { path }; }) as never,
};
