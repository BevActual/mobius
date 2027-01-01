/**
 * Papers cited in Docs, written as Pandoc writes them, so the file stays Markdown that other tools can build from:
 * - `[@whittingham2004]` in the text, `[@whittingham2004, p. 4275]` with a page, `[@a; @b]` for two together,
 *   `[-@whittingham2004]` for the year alone;
 * - the reference list as one line, `<!-- references: apa -->`, which also says the document's style.
 * What they show comes from the library (`papers.show`, crates/mobius-workspace/src/papers.rs) and is never in the
 * file, so the list keeps itself right: cite a paper and it is listed, take the last citation out and it goes.
 */
import { InputRule, Node, type JSONContent } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { DOMOutputSpec, Node as PmNode } from '@tiptap/pm/model';
import type { EditorView, NodeView } from '@tiptap/pm/view';
import { openWebLink } from '../../common/between/web-link';
import type { CiteRun, Paper, ShownCites } from '@mobius/shared';

export const FIRST_STYLE = 'apa';

// A key as papers.rs `key_end` reads it: letters, digits and a few marks, not ending in one of them.
const KEY = String.raw`[\p{L}\p{N}_](?:[\p{L}\p{N}_:./+-]*[\p{L}\p{N}_])?`;
const PIECE = new RegExp(`^(.*?)(-?)@(${KEY})(.*)$`, 'su');
const STARTS = new RegExp(`^\\s*(?:see also |see |e\\.g\\., |e\\.g\\. |cf\\. )?\\s*-?@${KEY}`, 'iu');
const CITE = /^\[([^[\]\n]+)\](?![([])/;
const LIST_LINE = /^<!-- references:([^\n]*?)-->[ \t]*(?:\n|$)/;

/** The citation some text starts with, as papers.rs `cites_in` finds it: brackets, and a key first inside them. */
export function citeAt(src: string): { raw: string; source: string } | null {
  const m = CITE.exec(src);
  return m && STARTS.test(m[1]!) ? { raw: m[0], source: m[1]! } : null;
}

/** One paper in a citation. `rest` is what follows its key: a page, or the person's own words. */
export interface CitePart { before: string; key: string; yearOnly: boolean; rest: string }

export function citeParts(source: string): CitePart[] {
  return source.split(';').flatMap((piece) => {
    const m = PIECE.exec(piece);
    return m ? [{ before: m[1]!.trim(), yearOnly: m[2] === '-', key: m[3]!, rest: m[4]!.replace(/^[,\s]+/, '').trimEnd() }] : [];
  });
}

export const citeSource = (parts: readonly CitePart[]): string =>
  parts.map((p) => `${p.before ? `${p.before} ` : ''}${p.yearOnly ? '-' : ''}@${p.key}${p.rest ? `, ${p.rest}` : ''}`).join('; ');

/** What the Page box shows for a citation's place: "p. 4275" is 4275; a chapter or a figure keeps its word. */
export const placeShown = (rest: string): string => rest.replace(/^pp?\.\s*/i, '');
/** What was typed in the Page box, as the file has it. Nothing that would end the citation. */
export function placeWritten(typed: string): string {
  const words = typed.replace(/[[\]\n;@]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/^[\divxlc]+(?:\s*[-–,]\s*[\divxlc]+)*$/i.test(words)) return words;
  return `${/[-–,]/.test(words) ? 'pp.' : 'p.'} ${words}`;
}

// ---- A paper in words ------------------------------------------------------------------------------------------------

export const yearOf = (p: Paper): string => String(p.issued?.['date-parts']?.[0]?.[0] ?? '');
export function peopleOf(p: Paper): string {
  const names = (p.author ?? []).map((a) => a.family ?? a.literal ?? '').filter(Boolean);
  return names.length > 2 ? `${names[0]} and others` : names.join(' and ');
}
/** "Whittingham · 2004 · Chemical Reviews". */
export const paperLine = (p: Paper): string => [peopleOf(p), yearOf(p), p['container-title'] ?? p.publisher ?? ''].filter(Boolean).join(' · ');
export const paperTitle = (p: Paper): string => (p.title ?? '').replace(/<[^>]+>/g, '') || p.URL || p.id || 'Untitled';

/** The papers that hold every word typed, in their title, people, year, journal or key. */
export function papersMatching(papers: readonly Paper[], typed: string): Paper[] {
  const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const wanted = plain(typed).split(/\s+/).filter(Boolean);
  return papers.filter((p) => {
    const hay = plain([paperTitle(p), ...(p.author ?? []).map((a) => `${a.family ?? ''} ${a.literal ?? ''}`), yearOf(p), p['container-title'] ?? '', p.DOI ?? '', p.id ?? ''].join(' '));
    return wanted.every((w) => hay.includes(w));
  });
}

/** Where a paper can be read on the web. */
export const paperLink = (p: Paper): string | null => (p.DOI ? `https://doi.org/${p.DOI}` : webOnly(p.URL));

/** Text that names one paper by itself: a DOI, or a link. */
export const namesOnePaper = (typed: string): boolean => /^\s*(?:https?:\/\/\S+|(?:doi:\s*)?10\.\d{4,9}\/\S+|arxiv:\s*\S+)\s*$/i.test(typed);

// ---- What the page's citations show ----------------------------------------------------------------------------------

/** What one editor's citations show now, and what is asked of the window when one is pressed. */
export class CiteBook {
  private readonly cites = new Map<string, { runs: CiteRun[]; missing: string[] }>();
  private readonly listeners = new Set<() => void>();
  private asked = '';
  private turn = 0;
  private last: { cites: string[]; style: string } = { cites: [], style: FIRST_STYLE };
  list: ShownCites['list'] = [];
  hanging = true;
  problem: string | null = null;
  /** The style names, for the list's own button. */
  styles: { id: string; name: string }[] = [];
  onCite: (pos: number) => void = () => undefined;
  onStyle: (pos: number, at: DOMRect) => void = () => undefined;
  /** Opens the card that finds a paper, and says whether it did; `typed` when `[@` was typed for it. */
  onFind: (typed: boolean) => boolean = () => false;

  shown(source: string) { return this.cites.get(source); }
  styleName(id: string): string { return (this.styles.find((s) => s.id === id)?.name ?? id.toUpperCase()).replace(/ \(.*/, ''); }
  listen(on: () => void): () => void { this.listeners.add(on); return () => { this.listeners.delete(on); }; }
  private tell(): void { for (const on of [...this.listeners]) on(); }

  /** The page has these citations now, in this style: asked only when that is new. */
  want(cites: string[], style: string): void {
    const key = `${style}\n${cites.join('\n')}`;
    if (key === this.asked) return;
    this.asked = key;
    this.last = { cites, style };
    void this.ask();
  }

  /** The papers cited are not listed yet: a style is downloaded the first time it is used. */
  get waiting(): boolean { return !this.problem && !this.list.length && this.last.cites.length > 0; }

  /** The internet is back: what could not be shown without it is asked for again. */
  online(): void { if (this.problem) this.again(); }

  /** A paper's details changed, or the library did. */
  again(): void { if (this.last.cites.length) void this.ask(); }

  private async ask(): Promise<void> {
    const turn = ++this.turn;
    const { cites, style } = this.last;
    if (this.waiting) this.tell();
    const api = window.mobius.papers;
    if (!this.styles.length && api) this.styles = await api.styles().catch(() => []);
    const got = cites.length && api ? await api.show(cites, style).catch(() => null) : { cites: [], list: [], hanging: true };
    if (turn !== this.turn) return;
    if (!got || 'ok' in got) {
      this.problem = got && 'message' in got ? got.message : 'your papers could not be read';
    } else {
      this.problem = null;
      this.list = got.list;
      this.hanging = got.hanging;
      cites.forEach((c, i) => { const said = got.cites[i]; if (said) this.cites.set(c, said); });
    }
    this.tell();
  }
}

/** A citation as it reads: its words, and any paper the library does not have by its key. */
export function runsShown(book: CiteBook, source: string): CiteRun[] {
  const said = book.shown(source);
  if (!said) return [{ text: `[${source}]` }];
  if (!said.missing.length) return said.runs;
  return [...said.runs, { text: `${said.runs.length ? ' ' : ''}[missing paper: ${said.missing.join(', ')}]` }];
}

/** A reference's link, when it is a web address: a library file from elsewhere can say anything. */
const webOnly = (link: string | undefined): string | null => (link && /^https?:\/\//i.test(link) ? link : null);
const TAGS = [['italic', 'em'], ['bold', 'strong'], ['underline', 'u'], ['sup', 'sup'], ['sub', 'sub']] as const;
/** Runs for ProseMirror's own drawing: what is copied, exported as a web page and emailed. */
const specOf = (runs: readonly CiteRun[]): DOMOutputSpec[] => runs.map((r) => {
  let spec: DOMOutputSpec | string = r.text;
  for (const [key, tag] of TAGS) if (r[key]) spec = [tag, spec];
  if (r.smallCaps) spec = ['span', { style: 'font-variant: small-caps' }, spec];
  const href = webOnly(r.link);
  if (href) spec = ['a', { href }, spec];
  return (typeof spec === 'string' ? ['span', spec] : spec) as DOMOutputSpec;
});
function nodesOf(runs: readonly CiteRun[], doc: Document, links: boolean): globalThis.Node[] {
  return runs.map((r) => {
    let at: globalThis.Node = doc.createTextNode(r.text);
    const wrap = (tag: string) => { const el = doc.createElement(tag); el.append(at); at = el; return el; };
    for (const [key, tag] of TAGS) if (r[key]) wrap(tag);
    if (r.smallCaps) wrap('span').style.fontVariant = 'small-caps';
    const href = links && webOnly(r.link);
    if (href) wrap('a').setAttribute('href', href);
    return at;
  });
}
const textOf = (runs: readonly CiteRun[]): string => runs.map((r) => r.text).join('');

/** The first citation of a paper on the page, as words that can be marked. */
export function citeOnPage(page: Element, key: string): Range | null {
  const el = [...page.querySelectorAll<HTMLElement>('.doc-cite')].find((c) => citeParts(c.dataset.cite ?? '').some((p) => p.key === key));
  if (!el) return null;
  const range = document.createRange();
  range.selectNodeContents(el);
  return range;
}

const citesIn = new WeakMap<PmNode, string[]>();
/** The document's citations in reading order, and its list's style. Blocks that did not change are not read again. */
export function citesOf(doc: PmNode): { cites: string[]; style: string | null } {
  const cites: string[] = [];
  let style: string | null = null;
  doc.forEach((block) => {
    if (block.type.name === 'references') style ??= String(block.attrs.style);
    let inside = citesIn.get(block);
    if (!inside) {
      inside = [];
      const found = inside;
      block.descendants((n) => { if (n.type.name === 'citation') found.push(String(n.attrs.source)); });
      citesIn.set(block, inside);
    }
    cites.push(...inside);
  });
  return { cites, style };
}

const STYLE_KEY = 'mobius.docs.cite-style';
/** The style a document starts with: the one chosen last. */
export const styleToStart = (): string => { try { return window.localStorage.getItem(STYLE_KEY) || FIRST_STYLE; } catch { return FIRST_STYLE; } };
export const keepStyle = (id: string): void => { try { window.localStorage.setItem(STYLE_KEY, id); } catch { /* Not kept. */ } };

const REFERENCES = /^(references|bibliography|works cited|literature cited)$/i;
/**
 * Cites a paper at the cursor: in the citation it stands beside, or as one of its own. A document's first citation
 * brings the reference list, under its own heading at the end; taken out later, the list stays out.
 */
export function citeHere(state: EditorState, key: string, style: string): Transaction | null {
  const cite = state.schema.nodes.citation;
  const refs = state.schema.nodes.references;
  if (!cite || !refs) return null;
  const { tr } = state;
  const first = citesOf(state.doc);
  const { $from, from, to } = state.selection;
  if (!$from.parent.inlineContent || $from.parent.type.spec.code) return null;
  const beside = $from.nodeBefore?.type === cite ? { node: $from.nodeBefore, at: from - $from.nodeBefore.nodeSize }
    : state.selection.empty && $from.nodeAfter?.type === cite ? { node: $from.nodeAfter, at: from } : null;
  if (beside) {
    const parts = citeParts(String(beside.node.attrs.source));
    if (!parts.some((p) => p.key === key)) tr.setNodeMarkup(beside.at, undefined, { source: `${String(beside.node.attrs.source)}; @${key}` });
    tr.setSelection(TextSelection.create(tr.doc, beside.at + 1));
  } else {
    // After the chosen words, never in place of them.
    const before = $from.parent.type === state.doc.resolve(to).parent.type ? state.doc.resolve(to).parent.textBetween(0, state.doc.resolve(to).parentOffset, undefined, '\ufffc') : '';
    const gap = before && !/[\s([“‘"']$/.test(before);
    const node = cite.create({ source: `@${key}` });
    tr.insert(to, gap ? [state.schema.text(' '), node] : node);
    tr.setSelection(TextSelection.create(tr.doc, to + (gap ? 2 : 1)));
  }
  if (!first.cites.length && first.style === null) {
    // Before what belongs at the very end: footnotes, a watermark, and the empty line the page ends with.
    let at = tr.doc.content.size;
    let last = tr.doc.childCount - 1;
    for (; last > 0; last -= 1) {
      const n = tr.doc.child(last);
      if (!(n.type.name === 'footnote' || n.type.name === 'watermark' || (n.type.name === 'paragraph' && n.content.size === 0))) break;
      at -= n.nodeSize;
    }
    const end = tr.doc.child(Math.max(0, last));
    const list = refs.create({ style });
    // A "References" heading with nothing under it was put there for this.
    const headed = end.type.name === 'heading' && REFERENCES.test(end.textContent.trim());
    const heading = state.schema.nodes.heading?.create({ level: 2 }, state.schema.text('References'));
    tr.insert(at, headed || !heading ? list : [heading, list]);
  }
  return tr.scrollIntoView();
}

function citationView(book: CiteBook) {
  return ({ node, view, getPos }: { node: PmNode; view: EditorView; getPos: () => number | undefined }): NodeView => {
    const dom = document.createElement('span');
    dom.className = 'doc-cite';
    dom.contentEditable = 'false';
    let source = String(node.attrs.source);
    const draw = () => {
      dom.dataset.cite = source;
      const runs = runsShown(book, source);
      dom.replaceChildren(...nodesOf(runs, document, false));
      dom.toggleAttribute('data-missing', Boolean(book.shown(source)?.missing.length));
      dom.toggleAttribute('data-waiting', !book.shown(source));
      dom.setAttribute('aria-label', `Citation: ${textOf(runs)}`);
    };
    draw();
    const off = book.listen(draw);
    const press = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const pos = getPos();
      if (pos !== undefined) { e.preventDefault(); view.focus(); book.onCite(pos); }
    };
    dom.addEventListener('mousedown', press);
    return {
      dom,
      update: (next) => { if (next.type.name !== 'citation') return false; if (String(next.attrs.source) !== source) { source = String(next.attrs.source); draw(); } return true; },
      ignoreMutation: () => true,
      destroy: off,
    };
  };
}

const EMPTY_LIST = 'The papers you cite are listed here.';

function referencesView(book: CiteBook) {
  return ({ node, view, getPos }: { node: PmNode; view: EditorView; getPos: () => number | undefined }): NodeView => {
    const dom = document.createElement('div');
    dom.className = 'doc-refs';
    dom.contentEditable = 'false';
    dom.setAttribute('role', 'group');
    dom.setAttribute('aria-label', 'Reference list');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'doc-refs-style';
    button.setAttribute('aria-haspopup', 'menu');
    const lines = document.createElement('div');
    dom.append(button, lines);
    let style = String(node.attrs.style);
    const draw = () => {
      dom.dataset.references = style;
      const name = book.styleName(style);
      button.innerHTML = '<span></span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.500l3 3 3-3" /></svg>';
      button.firstElementChild!.textContent = name;
      button.setAttribute('aria-label', `Reference style: ${name}`);
      button.title = 'Reference style';
      lines.className = 'doc-refs-list';
      lines.toggleAttribute('data-hanging', book.hanging);
      if (book.problem || !book.list.length) {
        const p = document.createElement('p');
        p.className = 'doc-refs-none';
        p.textContent = book.problem ? `${book.problem[0]!.toUpperCase()}${book.problem.slice(1)}. ` : book.waiting ? 'Making the list…' : EMPTY_LIST;
        if (book.problem) {
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.className = 'doc-refs-retry';
          retry.textContent = 'Try again';
          retry.addEventListener('mousedown', (e) => e.preventDefault());
          retry.addEventListener('click', (e) => { e.preventDefault(); book.again(); });
          p.append(retry);
        }
        lines.replaceChildren(p);
        return;
      }
      lines.replaceChildren(...book.list.map((ref) => {
        const p = document.createElement('p');
        p.className = 'doc-ref';
        p.dataset.paper = ref.id;
        p.append(...nodesOf(ref.runs, document, true));
        return p;
      }));
    };
    draw();
    const off = book.listen(draw);
    button.addEventListener('mousedown', (e) => e.preventDefault());
    button.addEventListener('click', (e) => {
      e.preventDefault();
      const pos = getPos();
      if (view.editable && pos !== undefined) book.onStyle(pos, button.getBoundingClientRect());
    });
    // The list is not text to edit, so its links open with a plain press, in the Browser.
    lines.addEventListener('click', (e) => {
      const href = (e.target as HTMLElement).closest('a')?.getAttribute('href');
      if (href) { e.preventDefault(); e.stopPropagation(); openWebLink(href, true); }
    });
    return {
      dom,
      update: (next) => { if (next.type.name !== 'references') return false; if (String(next.attrs.style) !== style) { style = String(next.attrs.style); draw(); } return true; },
      stopEvent: (e) => (e.target as Element).closest?.('button') != null,
      ignoreMutation: () => true,
      destroy: off,
    };
  };
}

/** Docs' two nodes for papers, showing what `book` says. */
export function docCite(book: CiteBook) {
  const Citation = Node.create({
    name: 'citation',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: () => ({ source: { default: '', rendered: false } }),
    parseHTML: () => [{ tag: 'span[data-cite]', getAttrs: (el) => { const source = (el as HTMLElement).dataset.cite ?? ''; return citeAt(`[${source}]`) ? { source } : false; } }],
    renderHTML: ({ node }) => ['span', { 'data-cite': String(node.attrs.source), class: 'doc-cite' }, ...specOf(runsShown(book, String(node.attrs.source)))] as unknown as DOMOutputSpec,
    renderText: ({ node }) => textOf(runsShown(book, String(node.attrs.source))),
    markdownTokenName: 'citation',
    parseMarkdown: (token, helpers) => helpers.createNode('citation', { source: (token as { source?: string }).source ?? '' }),
    renderMarkdown: (node: JSONContent) => `[${String(node.attrs?.source ?? '')}]`,
    markdownTokenizer: {
      name: 'citation',
      level: 'inline',
      start: (src: string) => { for (let i = src.indexOf('['); i !== -1; i = src.indexOf('[', i + 1)) if (citeAt(src.slice(i, i + 2000))) return i; return -1; },
      tokenize: (src: string) => {
        const got = citeAt(src);
        return got ? { type: 'citation', raw: got.raw, source: got.source } : undefined;
      },
    },
    addNodeView: () => citationView(book),
    // Ctrl+Alt+R opens the card that finds a paper.
    addKeyboardShortcuts: () => ({ 'Mod-Alt-r': () => book.onFind(false) }),
    // A citation typed or pasted by hand, `[@whittingham2004]`, becomes one at its last bracket.
    addInputRules() {
      return [new InputRule({
        find: /\[[^[\]\n]*@[^[\]\n]*\]$/,
        handler: ({ state, range, match }) => {
          const got = citeAt(match[0]);
          if (!got) return null;
          state.tr.replaceWith(range.from, range.to, this.type.create({ source: got.source }));
          return undefined;
        },
      })];
    },
    addProseMirrorPlugins() {
      const read = (doc: PmNode) => { const { cites, style } = citesOf(doc); book.want(cites, style ?? styleToStart()); };
      return [new Plugin({
        key: new PluginKey('docCite'),
        view: (view) => {
          read(view.state.doc);
          const off = window.mobius?.papers?.onChanged(() => book.again());
          const online = () => book.online();
          window.addEventListener?.('online', online);
          return { update: (v, was) => { if (!v.state.doc.eq(was.doc)) read(v.state.doc); }, destroy: () => { off?.(); window.removeEventListener?.('online', online); } };
        },
        props: {
          // `[@`: the card opens in the bracket's place.
          handleTextInput: (view, from, to, text) => {
            if (text !== '@' || from !== to) return false;
            const $from = view.state.doc.resolve(from);
            if ($from.parent.type.spec.code || $from.marks().some((m) => m.type.spec.code)) return false;
            const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
            if (!/(?:^|[^\\\]])\[$/.test(before)) return false;
            return book.onFind(true);
          },
        },
      })];
    },
  });
  const References = Node.create({
    name: 'references',
    group: 'block',
    atom: true,
    selectable: true,
    addAttributes: () => ({ style: { default: FIRST_STYLE, rendered: false } }),
    parseHTML: () => [{ tag: 'div[data-references]', getAttrs: (el) => ({ style: (el as HTMLElement).dataset.references || FIRST_STYLE }) }],
    renderHTML: ({ node }) => ['div', { 'data-references': String(node.attrs.style) },
      ...book.list.map((ref) => ['p', book.hanging ? { style: 'padding-left: 2em; text-indent: -2em' } : {}, ...specOf(ref.runs)])] as unknown as DOMOutputSpec,
    renderText: () => book.list.map((ref) => textOf(ref.runs)).join('\n'),
    markdownTokenName: 'references',
    parseMarkdown: (token, helpers) => helpers.createNode('references', { style: (token as { style?: string }).style ?? FIRST_STYLE }),
    renderMarkdown: (node: JSONContent) => `<!-- references: ${String(node.attrs?.style ?? FIRST_STYLE)} -->`,
    markdownTokenizer: {
      name: 'references',
      level: 'block',
      start: (src: string) => src.search(/^<!-- references:/m),
      tokenize: (src: string) => {
        const m = LIST_LINE.exec(src);
        const style = m?.[1]!.trim();
        return m && style ? { type: 'references', raw: m[0], style } : undefined;
      },
    },
    addNodeView: () => referencesView(book),
  });
  return [Citation, References];
}
