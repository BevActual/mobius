/**
 * How a picture in a document is shown: its width, what is cropped away and where it stands. Kept on a comment line above
 * the picture, which other Markdown readers pass over (docx_picture.rs reads and writes the same for Word):
 *
 *     <!-- picture: width 45; crop 10 0 5 20; beside right -->
 *     ![The sled](Plan%20files/sled.png)
 *
 * The picture's file is never changed, so a crop can be taken back. In a table's cell or inside a line the comment
 * stands right before the picture.
 */
import { Extension, type Editor, type JSONContent, type MarkdownToken } from '@tiptap/core';
import { NodeSelection, Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type NodeView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { fileAddress, noteImage } from '../library/note-files';
import { GRIPS, SIDE_NAMES, dragCrop, pictureCrop, tenth, within, type PictureCrop } from '../media/picture-crop';

export type PicturePlace = 'center' | 'right' | 'beside left' | 'beside right';
export interface PictureLook { width?: number; crop?: PictureCrop; place?: PicturePlace; /** The notebook's figure or workbook's chart it is (notebook-figure.ts). It stays in the file, never in a copy. */ from?: string }

export const PICTURE_PLACES: readonly { place: PicturePlace | undefined; label: string }[] = [
  { place: undefined, label: 'Left' }, { place: 'center', label: 'Center' }, { place: 'right', label: 'Right' },
  { place: 'beside left', label: 'Left, words beside it' }, { place: 'beside right', label: 'Right, words beside it' },
];
export const PICTURE_WIDTHS: readonly { width: number | undefined; label: string }[] = [
  { width: 25, label: 'Small' }, { width: 50, label: 'Half the page' }, { width: 75, label: 'Large' }, { width: 100, label: 'Full width' }, { width: undefined, label: 'Its own size' },
];

const NARROWEST = 3;

/** The look as the comment has it (`width 45; center`); null for a picture that is only itself. */
export function pictureLookText(look: PictureLook): string | null {
  const parts: string[] = [];
  if (look.width) parts.push(`width ${tenth(look.width)}`);
  if (look.crop?.some((v) => tenth(v) > 0)) parts.push(`crop ${look.crop.map(tenth).join(' ')}`);
  if (look.place) parts.push(look.place);
  if (look.from) parts.push(`from ${look.from}`);
  return parts.length ? parts.join('; ') : null;
}

export function readPictureLook(text: unknown): PictureLook {
  const look: PictureLook = {};
  if (typeof text !== 'string') return look;
  for (const part of text.split(';').map((p) => p.trim())) {
    if (part.startsWith('width ')) {
      const w = Number(part.slice(6));
      if (w >= 1 && w <= 100) look.width = tenth(w);
    } else if (part.startsWith('crop ')) {
      const crop = pictureCrop(part.slice(5).trim().split(/\s+/).map(Number));
      if (crop) look.crop = crop;
    } else if (part.startsWith('from ')) look.from = part.slice(5);
    else if (PICTURE_PLACES.some((p) => p.place === part)) look.place = part as PicturePlace;
  }
  return look;
}

/** The width (percent of the text) a drag ends at: to half and the full width it is drawn when it comes near. */
export function dragWidth(width: number): number {
  const near = [50, 100].find((s) => Math.abs(s - width) < 1.5);
  return near ?? tenth(within(width, NARROWEST, 100));
}

/** The change that puts a picture at a place. Words beside it need room: a wide picture is made narrower for them. */
export function placedLook(look: PictureLook | null, place: PicturePlace | undefined): { place: PicturePlace | undefined; width?: number } {
  return { place, ...(place?.startsWith('beside') && (look?.width ?? 100) > 70 ? { width: 40 } : {}) };
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    docPicture: {
      /** Changes how the chosen picture is shown. */
      setPictureLook: (change: { [K in keyof PictureLook]?: PictureLook[K] | undefined }) => ReturnType;
      /** The whole picture shows, to choose what stays of it. `stopCrop(true)` puts back the crop it had. */
      startCrop: () => ReturnType;
      stopCrop: (putBack?: boolean) => ReturnType;
    };
  }
}

/** The picture being cropped: where it is, and the look it had. */
interface Cropping { at: number; was: string | null }
const cropping = new PluginKey<Cropping | null>('docPictureCrop');
export const croppingNow = (state: EditorState): Cropping | null => cropping.getState(state) ?? null;

/** The look of the chosen picture, or null when none is chosen. */
export function chosenPicture(state: EditorState): PictureLook | null {
  const node = state.selection instanceof NodeSelection ? state.selection.node : null;
  return node?.type.name === 'image' ? readPictureLook(node.attrs.look) : null;
}

const inLine = (ctx: { parentType?: unknown } | undefined): boolean => { const t = ctx?.parentType; return (typeof t === 'string' ? t : (t as { name?: string } | undefined)?.name) === 'paragraph'; };
type Render = (node: JSONContent, h: unknown, ctx: { parentType?: unknown } | undefined) => string;


/** One picture on the page: shown in its look, with grips to size it when it is chosen and, while cropping, to crop it. */
class PictureView implements NodeView {
  dom = document.createElement('figure');
  private frame = document.createElement('div');
  private clip = document.createElement('div');
  private img = document.createElement('img');
  private grips = document.createElement('div');
  private src = '';
  private crops = false;
  /** What a drag has made of the look so far; kept in the page when it ends. */
  private draft: PictureLook | null = null;

  constructor(private node: PmNode, private editor: Editor, private getPos: () => number | undefined, private page: () => string | undefined, decorations: readonly Decoration[]) {
    this.dom.className = 'note-figure doc-picture';
    this.frame.className = 'doc-picture-frame';
    this.grips.className = 'picture-grips';
    this.grips.contentEditable = 'false';
    this.img.draggable = false;
    this.clip.className = 'doc-picture-clip';
    this.clip.append(this.img);
    this.frame.append(this.clip, this.grips);
    this.dom.append(this.frame);
    this.img.addEventListener('load', () => this.draw());
    this.grips.addEventListener('pointerdown', (e) => this.press(e));
    this.grips.addEventListener('keydown', (e) => this.key(e));
    this.dom.addEventListener('dblclick', () => { if (this.editor.isEditable && !this.crops) this.editor.commands.startCrop(); });
    this.read();
    this.mode(decorations);
    this.draw();
  }

  update(node: PmNode, decorations: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.read();
    this.mode(decorations);
    this.draw();
    return true;
  }

  selectNode(): void { this.dom.classList.add('ProseMirror-selectednode'); }
  deselectNode(): void { this.dom.classList.remove('ProseMirror-selectednode'); }
  stopEvent(e: Event): boolean { return this.grips.contains(e.target as Node | null) && e.type !== 'contextmenu'; }
  ignoreMutation(): boolean { return true; }

  /** The picture's file, read again only when it is another one. */
  private read(): void {
    const src = String(this.node.attrs.src ?? '');
    this.img.alt = String(this.node.attrs.alt ?? '');
    if (src === this.src && this.dom.dataset.missing !== '') return;
    this.src = src;
    this.dom.dataset.missing = '';
    const at = this.page();
    if (!at) return;
    void fileAddress(at, src, 'docs').then((url) => {
      if (this.src !== src) return;
      if (url) { this.img.src = url; delete this.dom.dataset.missing; } else {
        this.img.removeAttribute('src');
        this.dom.dataset.missing = 'true';
        this.dom.title = `${src.replace(/%20/g, ' ')} is not there`;
      }
    });
  }

  /** The grips: corners to size it, or every side and corner while it is being cropped. */
  private mode(decorations: readonly Decoration[]): void {
    const crops = decorations.some((d) => (d.spec as { cropping?: boolean }).cropping);
    if (crops === this.crops && this.grips.childElementCount) return;
    this.crops = crops;
    this.dom.toggleAttribute('data-cropping', crops);
    const grip = (at: string) => {
      const b = document.createElement('span');
      b.dataset.grip = at;
      // The sides are worked from the keyboard too; the corners are the same two sides at once.
      if (crops && at.length === 1) {
        b.tabIndex = 0;
        b.setAttribute('role', 'slider');
        b.setAttribute('aria-label', `Crop from the ${SIDE_NAMES[at]}`);
        b.setAttribute('aria-valuemin', '0');
        b.setAttribute('aria-valuemax', '95');
      } else b.setAttribute('aria-hidden', 'true');
      return b;
    };
    const keep = document.createElement('div');
    keep.className = 'picture-keep';
    if (crops) keep.dataset.grip = 'move';
    keep.append(...(crops ? GRIPS : GRIPS.filter((g) => g.length === 2)).map(grip));
    this.grips.replaceChildren(keep);
  }

  private look(): PictureLook { return this.draft ?? readPictureLook(this.node.attrs.look); }

  private draw(): void {
    const look = this.look();
    const { naturalWidth: w, naturalHeight: h } = this.img;
    const [l, t, r, b] = look.crop ?? [0, 0, 0, 0];
    const kept = { x: (100 - l - r) / 100, y: (100 - t - b) / 100 };
    if (look.place) this.dom.dataset.place = look.place; else delete this.dom.dataset.place;
    // Beside words, the whole figure is as wide as the picture; else it is a line of the page and the picture stands in it.
    const beside = look.place?.startsWith('beside');
    const frame = beside ? this.dom.style : this.frame.style, img = this.img.style;
    (beside ? this.frame : this.dom).style.width = '';
    // A picture that is only itself is laid out by the page's own rules (docs.css).
    const own = !look.width && !look.crop && !this.crops;
    this.dom.toggleAttribute('data-sized', !own && w > 0);
    if (own || !w || !h) {
      frame.width = look.width ? `${look.width}%` : '';
      this.frame.style.aspectRatio = '';
      img.cssText = '';
      return;
    }
    const aspect = (w * kept.x) / (h * kept.y);
    // What is left of it fits the page as a whole picture would: 560 high at most, unless it has a width of its own.
    const width = look.width ? `${look.width}%` : `min(100%, ${Math.round(Math.min(w * kept.x, 560 * aspect))}px)`;
    if (this.crops) {
      // The whole picture, at the size the part kept is shown at where the page has the room.
      frame.width = `min(100%, calc(${width} / ${kept.x.toFixed(4)}))`;
      this.frame.style.aspectRatio = `${w} / ${h}`;
      img.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%';
      const keep = this.grips.firstElementChild as HTMLElement;
      keep.style.inset = `${t}% ${r}% ${b}% ${l}%`;
      const cut: Record<string, number> = { n: t, e: r, s: b, w: l };
      for (const g of keep.querySelectorAll<HTMLElement>('[role="slider"]')) {
        const v = tenth(cut[g.dataset.grip!]!);
        g.setAttribute('aria-valuenow', String(v));
        g.setAttribute('aria-valuetext', `${v}% cut away`);
      }
      return;
    }
    frame.width = width;
    this.frame.style.aspectRatio = String(aspect);
    img.cssText = `position: absolute; max-width: none; width: ${100 / kept.x}%; height: ${100 / kept.y}%; left: ${-l / kept.x}%; top: ${-t / kept.y}%`;
  }

  private keep(look: PictureLook): void {
    this.draft = null;
    const at = this.getPos();
    const text = pictureLookText(look);
    if (at === undefined || text === (this.node.attrs.look ?? null)) { this.draw(); return; }
    this.editor.view.dispatch(this.editor.state.tr.setNodeAttribute(at, 'look', text));
  }

  private press(e: PointerEvent): void {
    const grip = (e.target as HTMLElement).closest<HTMLElement>('[data-grip]');
    if (!grip || e.button !== 0 || !this.editor.isEditable) return;
    e.preventDefault();
    e.stopPropagation();
    const which = grip.dataset.grip!, look = this.look(), whole = this.frame.getBoundingClientRect();
    const column = this.dom.parentElement!.getBoundingClientRect(), pad = getComputedStyle(this.dom.parentElement!);
    const room = column.width - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
    // The page may be zoomed: its lengths and the pointer's are both as seen, so shares of them agree.
    const start = { x: e.clientX, y: e.clientY };
    const crop = look.crop ?? [0, 0, 0, 0] as const;
    if (this.crops && grip.tabIndex === 0) grip.focus({ preventScroll: true });
    grip.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => {
      const dx = m.clientX - start.x, dy = m.clientY - start.y;
      if (this.crops) this.draft = { ...look, crop: dragCrop(crop, which, (dx / whole.width) * 100, (dy / whole.height) * 100) };
      else {
        // From the middle it grows both ways.
        const grown = dx * (which.includes('w') ? -1 : 1) * (look.place === 'center' ? 2 : 1);
        this.draft = { ...look, width: dragWidth(((whole.width + grown) / room) * 100) };
        this.dom.dataset.size = `${Math.round(this.draft.width!)}%`;
      }
      this.draw();
    };
    const end = (keep: boolean) => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', cancel);
      delete this.dom.dataset.size;
      if (keep && this.draft) this.keep(this.draft); else { this.draft = null; this.draw(); }
    };
    const up = () => end(true), cancel = () => end(false);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', cancel);
  }

  /** On a side of the crop: the arrows move it, Enter is done and Esc puts back the crop it had. */
  private key(e: KeyboardEvent): void {
    const which = (e.target as HTMLElement).dataset.grip;
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.editor.chain().stopCrop(e.key === 'Escape').focus().run();
      return;
    }
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!which || !by || !this.crops) return;
    e.preventDefault();
    const look = this.look(), step = e.shiftKey ? 5 : 1;
    this.keep({ ...look, crop: dragCrop(look.crop ?? [0, 0, 0, 0], which, by[0] * step, by[1] * step) });
  }
}

/** Docs' picture: the notes' own, with a look. */
export function docImage(page: () => string | undefined) {
  const base = noteImage(page, 'docs');
  const plain = (base.config as unknown as { renderMarkdown: Render }).renderMarkdown;
  return base.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        look: {
          default: null as string | null,
          parseHTML: (el: HTMLElement) => pictureLookText(readPictureLook(el.getAttribute('data-look'))),
          renderHTML: (attrs: { look?: unknown }) => { const shown = pictureLookText({ ...readPictureLook(attrs.look), from: undefined }); return shown ? { 'data-look': shown } : {}; },
        },
      };
    },
    renderMarkdown: ((node, h, ctx) => {
      const text = plain(node, h, ctx);
      const look = pictureLookText(readPictureLook(node.attrs?.look));
      return look ? `<!-- picture: ${look} -->${inLine(ctx) ? '' : '\n'}${text}` : text;
    }) as Render,
    addNodeView() {
      return ({ node, editor, getPos, decorations }) => new PictureView(node, editor, getPos as () => number | undefined, page, decorations as readonly Decoration[]);
    },
  }).configure({ inline: false, allowBase64: false });
}

const IMAGE = /^!\[(?:\\.|[^\]\\\n])*\]\((?:<[^>\n]*>|[^()\s\n]*(?:\([^()\n]*\)[^()\s\n]*)*)(?:[ \t]+"(?:\\.|[^"\\\n])*")?\)/;
const BLOCK = /^<!-- picture: ([^\n]*?) -->[ \t]*\n[ \t]*(?=!\[)/;
const LINE = /^<!-- picture: ([^\n]*?) -->(?=!\[)/;

type Looked = MarkdownToken & { look?: string };
const withLook = (token: Looked, nodes: JSONContent[]): JSONContent[] => nodes.map((n) => (n.type === 'image' ? { ...n, attrs: { ...n.attrs, look: pictureLookText(readPictureLook(token.look)) } } : n));

/** Reads the comment with the picture under it; the commands; and cropping. */
export const DocPictureLook = Extension.create({
  name: 'docPictureLook',
  markdownTokenName: 'docPictureLook',
  parseMarkdown: (token, helpers) => withLook(token as Looked, helpers.parseChildren((token.tokens ?? []) as MarkdownToken[])),
  markdownTokenizer: {
    name: 'docPictureLook',
    level: 'block',
    start: (src: string) => src.indexOf('<!-- picture: '),
    tokenize: (src, _tokens, lexer) => {
      const head = BLOCK.exec(src);
      if (!head) return undefined;
      const image = IMAGE.exec(src.slice(head[0].length))?.[0];
      // Alone on its line: a picture with words after it is a paragraph.
      const end = image === undefined ? null : /^[ \t]*(?:\n|$)(?=[ \t]*(?:\n|$|<!--|#))/.exec(src.slice(head[0].length + image.length));
      if (!image || !end) return undefined;
      return { type: 'docPictureLook', raw: head[0] + image + end[0], look: head[1], tokens: lexer.blockTokens(image) };
    },
  },
  addCommands() {
    return {
      setPictureLook: (change) => ({ state, tr, dispatch }) => {
        const look = chosenPicture(state);
        if (!look) return false;
        const next = { ...look, ...change } as PictureLook;
        if (dispatch) dispatch(tr.setNodeAttribute(state.selection.from, 'look', pictureLookText(next)));
        return true;
      },
      startCrop: () => ({ state, tr, dispatch }) => {
        const node = state.selection instanceof NodeSelection ? state.selection.node : null;
        if (node?.type.name !== 'image') return false;
        if (dispatch) dispatch(tr.setMeta(cropping, { at: state.selection.from, was: (node.attrs.look as string | null) ?? null }));
        return true;
      },
      stopCrop: (putBack = false) => ({ state, tr, dispatch }) => {
        const now = croppingNow(state);
        if (!now) return false;
        if (putBack) {
          const look = readPictureLook(state.doc.nodeAt(now.at)?.attrs.look), { crop: _crop, ...rest } = look;
          const was = readPictureLook(now.was).crop;
          tr.setNodeAttribute(now.at, 'look', pictureLookText(was ? { ...rest, crop: was } : rest));
        }
        if (dispatch) dispatch(tr.setMeta(cropping, 'done'));
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    const { editor } = this;
    return [new Plugin<Cropping | null>({
      key: cropping,
      state: {
        init: () => null,
        apply(tr, was, _old, state) {
          const said = tr.getMeta(cropping) as Cropping | 'done' | undefined;
          if (said) return said === 'done' ? null : said;
          if (!was) return null;
          const { pos, deleted } = tr.mapping.mapResult(was.at);
          // Choosing anything else ends it.
          return deleted || !(state.selection instanceof NodeSelection) || state.selection.from !== pos || state.doc.nodeAt(pos)?.type.name !== 'image' ? null : { ...was, at: pos };
        },
      },
      props: {
        decorations(state) {
          const now = cropping.getState(state);
          const node = now && state.doc.nodeAt(now.at);
          return node ? DecorationSet.create(state.doc, [Decoration.node(now.at, now.at + node.nodeSize, {}, { cropping: true })]) : null;
        },
        handleKeyDown(view, e) {
          const now = cropping.getState(view.state);
          if (!now) return false;
          if (e.key === 'Enter' || e.key === 'Escape') { editor.commands.stopCrop(e.key === 'Escape'); return true; }
          if (e.key === 'Tab') { (view.nodeDOM(now.at) as HTMLElement | null)?.querySelector<HTMLElement>('[role="slider"]')?.focus(); return true; }
          return false;
        },
      },
    })];
  },
});

/** Reads the comment right before a picture inside a line or a table's cell. */
export const DocPictureInLine = Extension.create({
  name: 'docPictureInLine',
  markdownTokenName: 'docPictureInLine',
  parseMarkdown: (token, helpers) => withLook(token as Looked, helpers.parseInline((token.tokens ?? []) as MarkdownToken[])),
  markdownTokenizer: {
    name: 'docPictureInLine',
    level: 'inline',
    start: (src: string) => src.indexOf('<!-- picture: '),
    tokenize: (src, _tokens, lexer) => {
      const head = LINE.exec(src);
      const image = head && IMAGE.exec(src.slice(head[0].length))?.[0];
      if (!head || !image) return undefined;
      return { type: 'docPictureInLine', raw: head[0] + image, look: head[1], tokens: lexer.inlineTokens(image) };
    },
  },
});
