import Image from '@tiptap/extension-image';
import { Marked, marked } from 'marked';
import { linkTarget } from '../pages/note-kept';

/** A link in a page that points beside it (`Battery%20files/cell.png`), not to the web or another place. */
export const isPageFile = (src: string) => !!src && !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith('/') && !src.startsWith('#');

/** Files read for the page once, by page and link, so typing does not read them again. */
const shown = new Map<string, Promise<string | null>>();
export function fileAddress(page: string, src: string, kind: 'notes' | 'docs' = 'notes'): Promise<string | null> {
  if (!isPageFile(src)) return Promise.resolve(/^https:\/\//i.test(src) || src.startsWith('data:image/') ? src : null);
  const key = `${kind}\n${page}\n${src}`;
  let got = shown.get(key);
  if (!got) {
    const read = window.mobius[kind]?.asset;
    got = read ? read(page, src).then((r) => ('dataUrl' in r ? r.dataUrl : null)).catch(() => null) : Promise.resolve(null);
    shown.set(key, got);
    void got.then((v) => { if (v === null) shown.delete(key); });
  }
  return got;
}

/** A film or a voice in a page: written as a picture is, and played there. */
export const isFilmFile = (src: string) => isPageFile(src) && /\.(webm|mp4)$/i.test(src);
/** A film read from the page's files, as an address a player takes. */
export async function filmAddress(page: string, src: string, kind: 'notes' | 'docs' = 'notes'): Promise<string | null> {
  const data = await fileAddress(page, src, kind);
  if (!data) return null;
  const bytes = Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: /\.mp4$/i.test(src) ? 'video/mp4' : 'video/webm' }));
}

/** The Markdown for a file added to a page: a picture shows in it, anything else is a link to the file. */
export function fileMarkdown(ref: string, name: string, image: boolean): string {
  const label = name.replace(/[[\]]/g, '');
  return image ? `![${label}](${ref})` : `[${label}](${ref})`;
}

/** A file as base64 (a `data:` address), for the bridge. */
export function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(file);
  });
}

/**
 * A Markdown reader for one editor. The shared `marked` keeps every tokenizer an editor registers, and through them
 * every editor that was ever open; this one goes with its editor. `getDefaults` is the shared one's (the type asks for
 * the module's function, whose other parts the editor doesn't use).
 */
export function ownMarked(): typeof marked {
  const own = new Marked();
  const use = own.use.bind(own);
  own.use = (...added) => use(...added.map((one) => ({ ...one, extensions: one.extensions?.map(startsInParagraph) ?? null })));
  return Object.assign(own, { getDefaults: marked.getDefaults }) as unknown as typeof marked;
}

/**
 * Before each paragraph, `marked` asks every block where it next starts, to end the paragraph there. Most answer by
 * searching all the rest of the page, so a page twice as long took four times as long to open. A paragraph ends at the
 * first blank line whatever they say, so they are only shown the page up to it.
 */
function startsInParagraph<T extends object>(block: T): T {
  const { level, start } = block as { level?: string; start?: (this: unknown, src: string) => number | void };
  if (level !== 'block' || !start) return block;
  return { ...block, start(this: unknown, src: string) { const end = src.indexOf('\n\n'); return start.call(this, end < 0 ? src : src.slice(0, end + 1)); } };
}

/** Pictures in a page: kept in Markdown with the link as written (beside the page), shown from the page's files. */
export function noteImage(page: () => string | undefined, kind: 'notes' | 'docs' = 'notes') {
  return Image.extend({
    // A picture beside the page whose name has a space is written in angle brackets, as other Markdown readers need.
    renderMarkdown: (node) => {
      const src = linkTarget(String(node.attrs?.src ?? ''));
      const alt = String(node.attrs?.alt ?? '');
      const title = String(node.attrs?.title ?? '');
      return title ? `![${alt}](${src} "${title.replace(/"/g, '\\"')}")` : `![${alt}](${src})`;
    },
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement('figure');
        dom.className = 'note-figure';
        const img = document.createElement('img');
        img.draggable = false;
        // A whole scrolled page as one picture: kept as wide as the text, or its words are too small to read.
        img.onload = () => { dom.toggleAttribute('data-tall', img.naturalHeight > img.naturalWidth * 2.5); };
        dom.append(img);
        let film: HTMLVideoElement | null = null;
        const noFilm = () => { if (film?.src) URL.revokeObjectURL(film.src); film?.remove(); film = null; img.hidden = false; };
        const show = (src: string, alt: string) => {
          img.alt = alt;
          img.dataset.src = src;
          dom.dataset.missing = '';
          const at = page();
          noFilm();
          if (!at) return;
          if (isFilmFile(src)) {
            const el = document.createElement('video');
            film = el;
            el.controls = true;
            el.preload = 'metadata';
            el.setAttribute('aria-label', alt);
            // A voice has no picture: only its controls show.
            el.onloadedmetadata = () => { dom.dataset.film = el.videoWidth ? 'film' : 'voice'; if (el.videoWidth) el.currentTime = 0.1; };
            img.hidden = true;
            dom.append(el);
            void filmAddress(at, src, kind).then((url) => {
              if (film !== el) { if (url) URL.revokeObjectURL(url); return; }
              if (url) { el.src = url; delete dom.dataset.missing; } else { dom.dataset.missing = 'true'; dom.title = `${src.replace(/%20/g, ' ')} is not there`; }
            });
            return;
          }
          void fileAddress(at, src, kind).then((url) => {
            if (img.dataset.src !== src) return;
            if (url) { img.src = url; delete dom.dataset.missing; }
            else { img.removeAttribute('src'); dom.dataset.missing = 'true'; dom.title = `${src.replace(/%20/g, ' ')} is not there`; }
          });
        };
        show(String(node.attrs.src ?? ''), String(node.attrs.alt ?? ''));
        return {
          dom,
          update: (next) => {
            if (next.type !== node.type) return false;
            if (next.attrs.src !== img.dataset.src || next.attrs.alt !== img.alt) show(String(next.attrs.src ?? ''), String(next.attrs.alt ?? ''));
            return true;
          },
          // The player's own buttons are pressed, not the page under them.
          stopEvent: (e) => film !== null && e.target === film && !/^(drag|drop)/.test(e.type),
          destroy: noFilm,
        };
      };
    },
  }).configure({ inline: false, allowBase64: false });
}

/** Ask for one file from the computer (the system's own picker), then hand it on. Nothing happens if none is chosen. */
export function pickFile(accept: string, then: (file: File) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.hidden = true;
  input.setAttribute('aria-label', 'File to open');
  input.addEventListener('change', () => { const file = input.files?.[0]; input.remove(); if (file) then(file); }, { once: true });
  document.body.append(input);
  input.click();
}
