import { Mark, mergeAttributes } from '@tiptap/core';

/**
 * Words' own look in Docs: colour, font and size, written as an HTML span so the file stays Markdown other apps read
 * (`<span style="color:#c00000; font-family:Georgia; font-size:14pt">words</span>`), and as Word's run properties in a
 * Word file (crates/mobius-workspace/src/docx.rs reads and writes the same span, with the same fonts).
 */

/** The fonts offered, as Word names them (docx.rs FONTS). */
export const DOC_FONTS = ['Arial', 'Calibri', 'Cambria', 'Courier New', 'Garamond', 'Georgia', 'Helvetica', 'Times New Roman', 'Trebuchet MS', 'Verdana'] as const;
/** Sizes offered, in points, as Word's list. */
export const DOC_SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72] as const;
/** Word's standard colours, named. */
export const DOC_COLOURS: { name: string; value: string }[] = [
  { name: 'Dark red', value: '#c00000' }, { name: 'Red', value: '#ff0000' }, { name: 'Orange', value: '#ffc000' }, { name: 'Yellow', value: '#ffff00' },
  { name: 'Light green', value: '#92d050' }, { name: 'Green', value: '#00b050' }, { name: 'Light blue', value: '#00b0f0' }, { name: 'Blue', value: '#0070c0' },
  { name: 'Dark blue', value: '#002060' }, { name: 'Purple', value: '#7030a0' }, { name: 'Grey', value: '#7f7f7f' },
];

export interface WordsLook { color?: string; font?: string; size?: number }

const HEX = /^#[0-9a-f]{6}$/i;

/** A look from a span's style, made safe: only a known font, a colour as #rrggbb and a size from 4 to 96 points. */
export function lookFromStyle(style: string): WordsLook {
  const look: WordsLook = {};
  for (const part of style.split(';')) {
    const at = part.indexOf(':');
    if (at < 0) continue;
    const key = part.slice(0, at).trim().toLowerCase();
    const value = part.slice(at + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key === 'color' && HEX.test(value)) look.color = value.toLowerCase();
    if (key === 'font-family') { const f = DOC_FONTS.find((x) => x.toLowerCase() === value.toLowerCase()); if (f) look.font = f; }
    if (key === 'font-size') { const n = Number(value.replace(/pt$/i, '')); if (/pt$/i.test(value) && n >= 4 && n <= 96) look.size = Math.round(n * 2) / 2; }
  }
  return look;
}

/** The span's style for a look, in docx.rs's order; '' for plain words. */
export function styleOf(look: WordsLook): string {
  const parts: string[] = [];
  if (look.color && HEX.test(look.color)) parts.push(`color:${look.color.toLowerCase()}`);
  if (look.font && (DOC_FONTS as readonly string[]).includes(look.font)) parts.push(`font-family:${look.font}`);
  if (typeof look.size === 'number' && look.size >= 4 && look.size <= 96) parts.push(`font-size:${look.size}pt`);
  return parts.join('; ');
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    wordsLook: { setWordsLook: (look: WordsLook) => ReturnType };
  }
}

const SPAN = /^<span style="([^"<>]*)">([\s\S]*?)<\/span>/;

export const WordsLookMark = Mark.create({
  name: 'wordsLook',
  addAttributes() {
    return { color: { default: null }, font: { default: null }, size: { default: null } };
  },
  parseHTML() {
    return [{ tag: 'span[style]', getAttrs: (el) => { const l = lookFromStyle((el as HTMLElement).getAttribute('style') ?? ''); return styleOf(l) ? { color: l.color ?? null, font: l.font ?? null, size: l.size ?? null } : false; } }];
  },
  renderHTML({ mark }) {
    const look: WordsLook = { color: mark.attrs.color ?? undefined, font: mark.attrs.font ?? undefined, size: mark.attrs.size ?? undefined };
    // On the page a font falls back to one this computer has; the file keeps the one chosen.
    const css = [look.color ? `color:${look.color}` : '', look.font ? `font-family:"${look.font}", var(--doc-font)` : '', look.size ? `font-size:${look.size}pt` : ''].filter(Boolean).join('; ');
    return ['span', mergeAttributes({ style: css, class: 'doc-words-look' }), 0];
  },
  addCommands() {
    return {
      // Each part given replaces that part of the look on the chosen words; an empty part takes it away.
      setWordsLook: (look) => ({ editor, chain }) => {
        const was = editor.getAttributes(this.name) as WordsLook;
        const next: WordsLook = { color: was.color ?? undefined, font: was.font ?? undefined, size: was.size ?? undefined, ...look };
        if (!styleOf(next)) return chain().unsetMark(this.name).run();
        return chain().setMark(this.name, { color: next.color ?? null, font: next.font ?? null, size: next.size ?? null }).run();
      },
    };
  },
  parseMarkdown(token, helpers) {
    const l = lookFromStyle(String((token as { style?: string }).style ?? ''));
    return helpers.applyMark(this.name, helpers.parseInline(token.tokens ?? []), { color: l.color ?? null, font: l.font ?? null, size: l.size ?? null });
  },
  renderMarkdown(node, helpers) {
    const inner = helpers.renderChildren(node);
    const style = styleOf({ color: node.attrs?.color ?? undefined, font: node.attrs?.font ?? undefined, size: node.attrs?.size ?? undefined });
    return style && inner ? `<span style="${style}">${inner}</span>` : inner;
  },
  markdownTokenizer: {
    name: 'wordsLook',
    level: 'inline',
    start(src) { return src.indexOf('<span style='); },
    tokenize(src, _tokens, lexer) {
      const m = SPAN.exec(src);
      if (!m) return undefined;
      return { type: 'wordsLook', raw: m[0], style: m[1]!, text: m[2]!, tokens: lexer.inlineTokens(m[2]!) };
    },
  },
});
