// Sizes, choices and small pieces that several parts of Code's editor use.
import { type Lang, colourLines, type Token } from '../code-view';
import type { Cells } from '../code-doc';
import type { CodeProblem, CodePlace } from '@mobius/shared';
import type { InlineSpan } from '../code-mobius';


export const PAD_TOP = 8;
export const PAD_LEFT = 8;
export const PAD_BOTTOM = 40;
/** Lines drawn past each edge of the view, so a quick scroll never shows a gap. */
export const OVERSCAN = 30;
export const NO_PROBLEMS: CodeProblem[] = [];
/** How long the pointer rests on a word before what the language server says about it shows. */
export const HOVER_DELAY = 450;
export const COMPLETE_DELAY = 120;
/** How long the caret rests before its word's uses are marked. */
export const USES_DELAY = 250;
export const wordStartBefore = (t: string, at: number): number => { let a = at; while (a > 0 && /[\p{L}\p{N}_$]/u.test(t[a - 1]!)) a -= 1; return a; };
export const KIND_MARK: Record<string, string> = { method: 'm', function: 'f', constructor: 'c', field: 'p', variable: 'v', class: 'C', interface: 'I', module: 'M', property: 'p', enum: 'E', keyword: 'k', snippet: 's', constant: 'K', struct: 'S', type: 'T', file: 'F', folder: 'F' };

/** Hover text from a language server: its code blocks coloured as code, the rest as written. */
export function HoverText({ text, lang }: { text: string; lang: Lang }) {
  const parts: React.ReactNode[] = [];
  const re = /```[^\n]*\n([\s\S]*?)```/g;
  let at = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const before = text.slice(at, m.index).trim();
    if (before) parts.push(<p key={`t${at}`}>{before}</p>);
    const lines = m[1]!.replace(/\n$/, '').split('\n');
    const toks = colourLines(lines, lang);
    parts.push(<pre key={`c${m.index}`} className="ed-hover-code">{lines.map((_, i) => <div key={i}>{(toks[i] ?? []).map((t, k) => <span key={k} className={`tok-${t.k}`}>{t.t}</span>)}</div>)}</pre>);
    at = m.index + m[0].length;
  }
  const rest = text.slice(at).trim();
  if (rest) parts.push(<p key="rest">{rest}</p>);
  return <>{parts}</>;
}

export type BarMode = 'find' | 'replace' | 'line';

export type CodeReference = CodePlace & { text?: string };

/** The span where two texts differ, for input the editor did not make itself (a word chosen in an input method, a fill). */
export function diffSpan(before: string, after: string): { from: number; to: number; insert: string } | null {
  if (before === after) return null;
  let a = 0;
  while (a < before.length && a < after.length && before[a] === after[a]) a += 1;
  let b = 0;
  while (b < before.length - a && b < after.length - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b += 1;
  return { from: a, to: before.length - b, insert: after.slice(a, after.length - b) };
}

/**
 * The Code editor: it draws its own text, cursors and selections, so it can have many cursors at once and stays quick
 * in long files (only the lines in view are drawn). Keys go to a hidden text field that holds the text (of a
 * long file, the lines round the cursor: `fieldPart`), so input methods, screen readers and the clipboard work as in any text field; every change is made by the editor
 * itself, at every cursor, and kept for its own undo. Keys follow VS Code: Ctrl+D adds the next match, Alt+click
 * and Ctrl+Alt+Up or Down add cursors, Alt+Up or Down move lines, Shift+Alt+Up or Down copy them, Ctrl+Shift+K
 * deletes them, Ctrl+L selects a line, Esc goes back to one cursor.
 */
/** Inline blame is on unless the person turned it off. */
export const BLAME_KEY = 'mobius.code.blame';
/** How long typing rests before the blame is read again. */
/** A line's tokens with its inlay hints between them, each in the cells it takes. */
export function withHints(toks: readonly Token[], hints: readonly (Cells & { label: string; kind: number })[], cw: number): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let at = 0;
  let h = 0;
  const hint = (x: Cells & { label: string; kind: number }) => out.push(<span key={`h${h}`} className="ed-hint" data-kind={x.kind === 2 ? 'param' : x.kind === 1 ? 'type' : undefined} style={{ width: x.w * cw }} aria-hidden="true">{x.label.trim()}</span>);
  toks.forEach((t, k) => {
    let rest = t.t;
    let part = 0;
    while (h < hints.length && hints[h]!.col < at + rest.length) {
      const cut = hints[h]!.col - at;
      if (cut > 0) out.push(<span key={`${k}.${part++}`} className={`tok-${t.k}`}>{rest.slice(0, cut)}</span>);
      rest = rest.slice(Math.max(0, cut));
      at += Math.max(0, cut);
      hint(hints[h]!);
      h += 1;
    }
    if (rest) out.push(<span key={`${k}.${part}`} className={`tok-${t.k}`}>{rest}</span>);
    at += rest.length;
  });
  while (h < hints.length) { hint(hints[h]!); h += 1; }
  return out;
}

export const BLAME_DELAY = 700;
export const LENS_KEY = 'mobius.code.references';
export const HINTS_KEY = 'mobius.code.inlayHints';
export const SEMANTIC_KEY = 'mobius.code.semantic';
export const EMMET_KEY = 'mobius.code.emmet';
export const PASTE_FIT_KEY = 'mobius.code.pasteIndent';
export const VIM_KEY = 'mobius.code.vim';
/** How long typing rests before reference counts are asked again, and the most definitions counted in a file. */
export const LENS_DELAY = 1200;
export const LENS_MAX = 40;

/** How long typing rests before a suggestion is asked for. */
export const SUGGEST_DELAY = 350;
/** How long typing rests before a word just changed is looked for elsewhere (next edit). */
export const NEXT_EDIT_DELAY = 500;

/** Edit with Mobius: the lines, what they were, and where the asking is. */
export interface InlineEdit {
  span: InlineSpan;
  was: string;
  chat: string;
  state: 'asking' | 'working' | 'shown' | 'failed';
  /** How many times it was asked: the first ask carries the lines, the rest follow on in the same chat. */
  asks: number;
  /** The answer as it streams. */
  answer: string;
  last?: string;
  problem?: string | undefined;
  /** Mobius's change in the file: where its lines are, and the file's text with it. */
  made?: { from: number; to: number; text: string } | undefined;
}
