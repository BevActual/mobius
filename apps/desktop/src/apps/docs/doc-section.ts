import { Node } from '@tiptap/core';

/**
 * Section breaks in Docs, so a Word file's sections come through: a comment line where the new section starts, saying
 * how it starts and what differs from the page's own setup, as `crates/mobius-workspace/src/docx.rs` (SectionBreak)
 * reads and writes it: `<!-- section break: continuous; landscape; 2 columns -->`.
 */

export type SectionStart = 'next' | 'continuous' | 'even' | 'odd';
export interface SectionLook {
  start: SectionStart;
  /** Pages turned on their side (true), upright (false), or as the page's own setup (null). */
  landscape: boolean | null;
  /** Columns of text, 1 to 4. */
  columns: number;
}

const STARTS: [SectionStart, string][] = [['next', 'next page'], ['continuous', 'continuous'], ['even', 'even page'], ['odd', 'odd page']];
const LINE = /^<!--\s*section break(?:\s*:([^\n]*?))?\s*-->[ \t]*(?:\n|$)/i;

export const PLAIN_SECTION: SectionLook = { start: 'next', landscape: null, columns: 1 };

/** The break on a comment line, or null when it is not one. Words it does not know are passed over. */
export function parseSection(line: string): SectionLook | null {
  const m = LINE.exec(line.trim());
  if (!m) return null;
  const out: SectionLook = { ...PLAIN_SECTION };
  for (const part of (m[1] ?? '').split(';').map((p) => p.trim().toLowerCase()).filter(Boolean)) {
    const start = STARTS.find(([, name]) => name === part);
    const cols = /^(\d+)\s+columns?$/.exec(part);
    if (start) out.start = start[0];
    else if (part === 'landscape' || part === 'portrait') out.landscape = part === 'landscape';
    else if (cols) out.columns = Math.min(4, Math.max(1, Number(cols[1])));
  }
  return out;
}

export function sectionLine(look: SectionLook): string {
  const parts: string[] = [];
  if (look.start !== 'next') parts.push(STARTS.find(([s]) => s === look.start)?.[1] ?? 'next page');
  if (look.landscape !== null) parts.push(look.landscape ? 'landscape' : 'portrait');
  if (look.columns > 1) parts.push(`${look.columns} columns`);
  return parts.length ? `<!-- section break: ${parts.join('; ')} -->` : '<!-- section break -->';
}

/** What the break says on screen: `Section break · Continuous · Landscape pages · 2 columns`. */
export function sectionLabel(look: SectionLook): string {
  const parts = ['Section break'];
  if (look.start === 'continuous') parts.push('Same page');
  if (look.start === 'even') parts.push('Next even page');
  if (look.start === 'odd') parts.push('Next odd page');
  if (look.landscape !== null) parts.push(look.landscape ? 'Landscape pages' : 'Upright pages');
  if (look.columns > 1) parts.push(`${look.columns} columns`);
  return parts.join(' · ');
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    sectionBreak: { setSectionBreak: (look?: Partial<SectionLook>) => ReturnType };
  }
}

/** A new section from here: a dashed line saying how it differs; in Word, a section break. */
export const DocSectionBreak = Node.create({
  name: 'sectionBreak',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      start: { default: 'next' },
      landscape: { default: null },
      columns: { default: 1 },
    };
  },
  parseHTML() {
    return [{
      tag: 'div[data-section-break]',
      getAttrs: (el) => parseSection((el as HTMLElement).getAttribute('data-section-break') ?? '') ?? PLAIN_SECTION,
    }];
  },
  renderHTML({ node }) {
    const look = node.attrs as SectionLook;
    return ['div', { 'data-section-break': sectionLine(look), class: 'doc-page-break doc-section-break', contenteditable: 'false' }, ['span', {}, sectionLabel(look)]];
  },
  addCommands() {
    return {
      setSectionBreak: (look = {}) => ({ chain }) => chain().insertContent([{ type: this.name, attrs: { ...PLAIN_SECTION, ...look } }, { type: 'paragraph' }]).run(),
    };
  },
  parseMarkdown(token, helpers) { return helpers.createNode('sectionBreak', (token as unknown as { look: SectionLook }).look ?? PLAIN_SECTION); },
  renderMarkdown(node) { return sectionLine((node.attrs ?? PLAIN_SECTION) as SectionLook); },
  markdownTokenizer: {
    name: 'sectionBreak',
    level: 'block',
    start(src) { return src.search(/^<!--\s*section break/im); },
    tokenize(src) {
      const m = LINE.exec(src);
      if (!m) return undefined;
      return { type: 'sectionBreak', raw: m[0], look: parseSection(m[0]) ?? PLAIN_SECTION } as unknown as { type: string; raw: string };
    },
  },
});
