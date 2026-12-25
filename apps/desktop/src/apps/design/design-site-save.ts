/** A design's website as it is looked at in Design and as it is saved: its pictures made small, its fonts brought along. */
import interMore from '@fontsource-variable/inter/files/inter-latin-ext-opsz-normal.woff2?url';
import inter from '@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2?url';
import mono from '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2?url';
import { toBase64 } from './design-export';
import { FONT_FILES, slug, type Site, type SiteFont, type SitePicture } from './design-site';

const FONT_URLS: Record<SiteFont, string> = { inter, 'inter-more': interMore, mono };
/** No screen needs more of a picture than this, and a phone's copy is smaller again. */
const WIDEST = 2400, SMALL = 900;
const kindOf = (dataUrl: string) => /^data:image\/([a-z+]+)/i.exec(dataUrl)?.[1]?.toLowerCase() ?? 'png';
/** Drawings and moving pictures are kept as they are; photographs become WebP. */
const asIs = (kind: string) => kind === 'svg+xml' || kind === 'gif';

/** What each picture will be called on the site and how big it is there, read from the pictures themselves. */
export async function sitePictures(urls: Readonly<Record<string, string>>): Promise<Record<string, SitePicture>> {
  const taken = new Set<string>(), out: Record<string, SitePicture> = {};
  const sizes = await Promise.all(Object.entries(urls).map(([src, url]) => new Promise<[string, string, number, number]>((done) => {
    const img = new Image();
    img.onload = () => done([src, url, img.naturalWidth || 300, img.naturalHeight || 150]);
    img.onerror = () => done([src, url, 0, 0]);
    img.src = url;
  })));
  for (const [src, url, w, h] of sizes.sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!w || !h) continue;
    let leaf = src.split('/').pop() ?? '';
    try { leaf = decodeURIComponent(leaf); } catch { /* A name with a stray % is used as it is. */ }
    const base = slug(leaf.replace(/\.[a-z0-9]+$/i, '')) || 'picture';
    let name = base;
    for (let k = 2; taken.has(name); k++) name = `${base}-${k}`;
    taken.add(name);
    const kind = kindOf(url), keep = asIs(kind), scale = keep ? 1 : Math.min(1, WIDEST / w);
    out[src] = {
      file: `pictures/${name}.${kind === 'svg+xml' ? 'svg' : kind === 'gif' ? 'gif' : 'webp'}`, w: Math.round(w * scale), h: Math.round(h * scale),
      ...(!keep && w * scale > SMALL * 1.3 ? { small: { file: `pictures/${name}-small.webp`, w: SMALL } } : {}),
    };
  }
  return out;
}

/** A page of the site as one document, its style, pictures and fonts inside it, to look at in a frame. */
export function lookAt(site: Site, file: string, pictures: Readonly<Record<string, SitePicture>>, urls: Readonly<Record<string, string>>): string {
  let css = site.files['style.css'] ?? '';
  for (const f of site.fonts) css = css.replace(FONT_FILES[f], new URL(FONT_URLS[f], location.href).href);
  const byFile = new Map(Object.entries(pictures).map(([src, p]) => [p.file, urls[src] ?? '']));
  return (site.files[file] ?? '')
    .replace('<link rel="stylesheet" href="style.css">', () => `<style>${css.replace(/<\//g, "<\\/")}</style>`)
    .replace(/ srcset="[^"]*" sizes="[^"]*"/g, '')
    .replace(/ src="(pictures\/[^"]+)"/g, (_all, f: string) => ` src="${byFile.get(f) ?? ''}"`);
}

async function shrunk(img: HTMLImageElement, w: number): Promise<string> {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = Math.max(1, Math.round((img.naturalHeight * w) / (img.naturalWidth || 1)));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/webp', 0.86));
  if (!blob) throw new Error('A picture could not be made smaller.');
  return toBase64(new Uint8Array(await blob.arrayBuffer()));
}

export type SiteFile = { path: string; text?: string; base64?: string };

/** Every file of the site, ready to be written: pages, style, the pictures its pages show, fonts and their license. */
export async function siteFiles(site: Site, pictures: Readonly<Record<string, SitePicture>>, urls: Readonly<Record<string, string>>): Promise<SiteFile[]> {
  const out: SiteFile[] = Object.entries(site.files).map(([path, text]) => ({ path, text }));
  const html = Object.entries(site.files).filter(([f]) => f.endsWith('.html')).map(([, t]) => t).join('');
  for (const [src, p] of Object.entries(pictures)) {
    const url = urls[src];
    if (!url || !html.includes(`"${p.file}"`)) continue;
    if (asIs(kindOf(url))) { out.push({ path: p.file, base64: /;base64,/.test(url) ? url.slice(url.indexOf(',') + 1) : toBase64(new TextEncoder().encode(decodeURIComponent(url.slice(url.indexOf(',') + 1)))) }); continue; }
    const img = new Image();
    img.src = url;
    await img.decode();
    out.push({ path: p.file, base64: await shrunk(img, p.w) });
    if (p.small) out.push({ path: p.small.file, base64: await shrunk(img, p.small.w) });
  }
  for (const f of site.fonts) out.push({ path: FONT_FILES[f], base64: toBase64(new Uint8Array(await (await fetch(FONT_URLS[f])).arrayBuffer())) });
  if (site.fonts.length) out.push({ path: 'fonts/license.txt', text: LICENSE });
  return out;
}
const LICENSE = `The fonts in this folder are free to use and to share, under the SIL Open Font License 1.1 (https://openfontlicense.org).

Inter: Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)
JetBrains Mono: Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)
`;

/** The widths a page is tried at before it goes out. */
export const TRIED = [320, 390, 768, 1024, 1440, 2560] as const;

/** What does not fit a page as it stands in a frame: the first words or pictures that reach past its edge, if any. */
export function pastTheEdge(doc: Document): string | null {
  const wide = doc.documentElement.clientWidth;
  for (const el of doc.querySelectorAll<HTMLElement>('h1, h2, h3, p, a, button, img')) {
    if (el.closest('[popover]')) continue;
    const r = el.getBoundingClientRect();
    // Pictures behind words may reach past the edge on purpose; words and buttons may not.
    if (r.width < 1 || r.height < 1 || (el.tagName === 'IMG' && el.getAttribute('alt') === '' && getComputedStyle(el).position === 'absolute')) continue;
    if (r.right > wide + 1.5 || r.left < -1.5) return (el.textContent?.trim() || el.getAttribute('alt') || el.className).slice(0, 40);
  }
  return null;
}
