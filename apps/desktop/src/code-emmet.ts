/**
 * Emmet abbreviations in HTML (and JSX, Vue, Svelte) and CSS: Tab after `ul>li.item*3` writes the elements out, and
 * after `m10` or `df` the CSS property. Only what is typed right before the caret, with no space in it, is read.
 */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
/** Attributes an element is written with when it is given none. */
const DEFAULT_ATTRS: Record<string, string> = { a: ' href=""', img: ' src="" alt=""', input: ' type="text"', link: ' rel="stylesheet" href=""', script: ' src=""', form: ' action=""', label: ' for=""' };

interface Node { tag: string; id: string; classes: string[]; attrs: string; text: string; children: Node[] }

/** Reads an abbreviation into elements; null when it is not one. */
function parse(abbr: string): Node[] | null {
  let i = 0;
  const peek = () => abbr[i];
  const element = (): Node[] | null => {
    if (peek() === '(') {
      i += 1;
      const group = siblings();
      if (!group || peek() !== ')') return null;
      i += 1;
      return times(group);
    }
    const node: Node = { tag: '', id: '', classes: [], attrs: '', text: '', children: [] };
    const name = /^[a-zA-Z][\w:-]*/.exec(abbr.slice(i));
    if (name) { node.tag = name[0]; i += name[0].length; }
    for (;;) {
      const c = peek();
      if (c === '.' || c === '#') {
        const m = /^[\w$-]+/.exec(abbr.slice(i + 1));
        if (!m) return null;
        if (c === '.') node.classes.push(m[0]); else node.id = m[0];
        i += 1 + m[0].length;
      } else if (c === '[') {
        const close = abbr.indexOf(']', i);
        if (close < 0) return null;
        node.attrs += abbr.slice(i + 1, close).trim().split(/\s+/).filter(Boolean).map((a) => {
          const [k, ...v] = a.split('=');
          return ` ${k}="${v.join('=').replace(/^["']|["']$/g, '')}"`;
        }).join('');
        i = close + 1;
      } else if (c === '{') {
        const close = abbr.indexOf('}', i);
        if (close < 0) return null;
        node.text = abbr.slice(i + 1, close);
        i = close + 1;
      } else break;
    }
    if (!node.tag && !node.id && node.classes.length === 0 && !node.text) return null;
    if (!node.tag) node.tag = 'div';
    const list = times([node]);
    if (peek() === '>') {
      i += 1;
      const kids = siblings();
      if (!kids) return null;
      for (const n of list) n.children = kids.map(clone);
    }
    return list;
  };
  const times = (nodes: Node[]): Node[] => {
    const m = /^\*(\d+)/.exec(abbr.slice(i));
    if (!m) return nodes;
    i += m[0].length;
    const n = Math.min(100, Number(m[1]));
    return Array.from({ length: n }, (_, k) => nodes.map((x) => numbered(clone(x), k + 1))).flat();
  };
  const siblings = (): Node[] | null => {
    const out: Node[] = [];
    for (;;) {
      const got = element();
      if (!got) return null;
      out.push(...got);
      if (peek() === '+') { i += 1; continue; }
      return out;
    }
  };
  const all = siblings();
  return all && i === abbr.length ? all : null;
}

const clone = (n: Node): Node => ({ ...n, classes: [...n.classes], children: n.children.map(clone) });
/** `$` in names and text is the element's number in its repeat. */
function numbered(n: Node, k: number): Node {
  const f = (s: string) => s.replace(/\$+/g, (d) => String(k).padStart(d.length, '0'));
  return { ...n, id: f(n.id), classes: n.classes.map(f), attrs: f(n.attrs), text: f(n.text), children: n.children.map((c) => numbered(c, k)) };
}

/** HTML for the elements, indented by `unit` under `indent`; `|` marks the first place to type (taken out after). */
function write(nodes: Node[], indent: string, unit: string, jsx: boolean): string {
  return nodes.map((n) => {
    const attrs = `${n.id ? ` id="${n.id}"` : ''}${n.classes.length ? ` ${jsx ? 'className' : 'class'}="${n.classes.join(' ')}"` : ''}${n.attrs || (n.id || n.classes.length ? '' : DEFAULT_ATTRS[n.tag] ?? '')}`;
    if (VOID.has(n.tag)) return `${indent}<${n.tag}${attrs}${jsx ? ' />' : '>'}`;
    if (n.children.length === 0) return `${indent}<${n.tag}${attrs}>${n.text || '|'}</${n.tag}>`;
    return `${indent}<${n.tag}${attrs}>${n.text}\n${write(n.children, indent + unit, unit, jsx)}\n${indent}</${n.tag}>`;
  }).join('\n');
}

const CSS: Record<string, string> = {
  m: 'margin', mt: 'margin-top', mr: 'margin-right', mb: 'margin-bottom', ml: 'margin-left', p: 'padding', pt: 'padding-top', pr: 'padding-right', pb: 'padding-bottom', pl: 'padding-left',
  w: 'width', h: 'height', mw: 'max-width', mh: 'max-height', fz: 'font-size', fw: 'font-weight', lh: 'line-height', gap: 'gap', t: 'top', r: 'right', b: 'bottom', l: 'left', zi: 'z-index', op: 'opacity', bdrs: 'border-radius',
};
const CSS_WORDS: Record<string, string> = {
  df: 'display: flex;', dg: 'display: grid;', db: 'display: block;', dib: 'display: inline-block;', dn: 'display: none;', posr: 'position: relative;', posa: 'position: absolute;', posf: 'position: fixed;', poss: 'position: sticky;',
  fdc: 'flex-direction: column;', aic: 'align-items: center;', jcc: 'justify-content: center;', jcsb: 'justify-content: space-between;', tac: 'text-align: center;', ovh: 'overflow: hidden;', cup: 'cursor: pointer;', bxz: 'box-sizing: border-box;',
};

/** A CSS property for an abbreviation such as `m10`, `w100p`, `df`; null when it is not one. */
export function cssAbbreviation(abbr: string): string | null {
  if (CSS_WORDS[abbr]) return CSS_WORDS[abbr]!;
  const m = /^([a-z]+)(-?\d*\.?\d+)?(p|e|r|x)?$/.exec(abbr);
  if (!m || !CSS[m[1]!]) return null;
  if (m[2] === undefined) return `${CSS[m[1]!]}: |;`;
  const unit = m[3] === 'p' ? '%' : m[3] === 'e' ? 'em' : m[3] === 'r' ? 'rem' : m[3] === 'x' ? 'ex' : ['zi', 'op', 'fw', 'lh'].includes(m[1]!) || m[2] === '0' ? '' : 'px';
  return `${CSS[m[1]!]}: ${m[2]}${unit};`;
}

/**
 * The abbreviation before the caret written out, as the edit that replaces it and where the caret goes; null when
 * there is none (Tab then indents as usual).
 */
export function expandAbbreviation(text: string, caret: number, mode: 'html' | 'jsx' | 'css', unit = '  '): { from: number; to: number; insert: string; caret: number } | null {
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1;
  const before = text.slice(lineStart, caret);
  const m = /[\w.#>+*$()[\]={}:/'"&%@?!-]+$/.exec(before);
  if (!m) return null;
  let abbr = m[0];
  // In JSX, a word after `=` or `(` is code, not an element.
  if (mode === 'jsx' && /[=(,]\s*$/.test(before.slice(0, before.length - abbr.length))) return null;
  if (mode === 'css') {
    const out = cssAbbreviation(abbr);
    if (!out) return null;
    const at = out.indexOf('|');
    const insert = out.replace('|', '');
    const from = caret - abbr.length;
    return { from, to: caret, insert, caret: from + (at < 0 ? insert.length : at) };
  }
  // It starts with an element Emmet knows (or a class, id or group), so a variable, `e.g.` or a word in text is left
  // for Tab to indent. In JSX it is only read at the start of a line or after a tag.
  const TAGS = 'a|abbr|address|article|aside|audio|b|blockquote|body|br|button|canvas|caption|code|col|dd|details|dialog|div|dl|dt|em|fieldset|figure|footer|form|h[1-6]|head|header|hr|html|i|iframe|img|input|label|legend|li|link|main|meta|nav|ol|option|p|pre|script|section|select|small|source|span|strong|style|summary|sup|sub|table|tbody|td|textarea|tfoot|th|thead|title|tr|u|ul|video';
  if (!new RegExp(`^(?:[.#(]|(?:${TAGS})(?![\\w-]))`).test(abbr)) return null;
  if (mode === 'jsx' && !/(^\s*|>\s*)$/.test(before.slice(0, before.length - abbr.length))) return null;
  abbr = abbr.replace(/^[>+]+/, '');
  const nodes = parse(abbr);
  if (!nodes) return null;
  const indent = /^[ \t]*/.exec(before)![0];
  const out = write(nodes, indent, unit, mode === 'jsx').slice(indent.length);
  const at = out.indexOf('|');
  const insert = out.replace(/\|/g, '');
  const from = caret - abbr.length;
  return { from, to: caret, insert, caret: from + (at < 0 ? insert.length : at) };
}
