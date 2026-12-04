import { MAX_CONTEXT_ITEM_CHARS, type CodeProblem, type ContextItem } from '@mobius/shared';
import { withoutToolTags } from './markdown';

/**
 * What Code asks Mobius: to fix a problem a language server found (Fix with Mobius, Ctrl+.), and to review what
 * changed since the last commit (Review with Mobius). Each request carries what Mobius needs to start: the problem
 * and its place, or the diff.
 */

/**
 * Fix with Mobius: the problem and where it is. The open file travels with the message as its attachment; Mobius
 * reads any other file itself, so the message stays a few lines the person can read in the chat.
 */
export function fixPrompt(project: string, path: string, problem: CodeProblem): string {
  const what = problem.severity === 'error' ? 'error' : problem.severity === 'warning' ? 'warning' : 'problem';
  const source = problem.source ? ` (${problem.source}${problem.code != null ? ` ${problem.code}` : ''})` : '';
  return [
    `Fix this ${what} in ${path} of the Code project "${project}", line ${problem.line + 1}, column ${problem.character + 1}${source}:`,
    '',
    `> ${problem.message.split('\n').join('\n> ')}`,
    '',
    'Change only what the fix needs, and say in a line what was wrong.',
  ].join('\n');
}

/** Review with Mobius: what to look for, with the diff as the message's attachment. Mobius answers; it changes nothing. */
export function reviewRequest(project: string, branch: string, diff: string, truncated: boolean): { prompt: string; item: ContextItem } {
  const prompt = [
    `Review my changes in the Code project "${project}"${branch ? ` on the branch ${branch}` : ''}: everything since the last commit, attached as a diff.${truncated ? ' The diff was cut for length; read the changed files for the rest.' : ''}`,
    '',
    'Look for bugs first (wrong logic, missed cases, errors not handled), then security, then anything hard to read. For each finding name the file and line, say what goes wrong and when, and suggest the fix. Say plainly if you find nothing worth changing. Do not change any files.',
  ].join('\n');
  return { prompt, item: { kind: 'file', title: 'Changes since the last commit', source: `${project} (git diff)`, text: diff.slice(0, MAX_CONTEXT_ITEM_CHARS) } };
}

/** The problem at a place in a file, or nearest it on the same line: errors before warnings before the rest. */
export function problemAt(problems: readonly CodeProblem[], line: number, character: number): CodeProblem | null {
  const rank = (p: CodeProblem) => ({ error: 0, warning: 1, info: 2, hint: 3 })[p.severity];
  const covers = (p: CodeProblem) => (p.line < line || (p.line === line && p.character <= character)) && (p.endLine > line || (p.endLine === line && p.endCharacter >= character));
  const onLine = problems.filter((p) => p.line <= line && p.endLine >= line);
  const pick = (list: CodeProblem[]) => list.sort((a, b) => rank(a) - rank(b))[0] ?? null;
  return pick(onLine.filter(covers)) ?? pick([...onLine]);
}

/**
 * Edit with Mobius (Ctrl+I, as in VS Code and Cursor): the whole lines a selection touches, or the caret's line
 * with nothing selected. A blank caret line is where new code goes; any other is edited.
 */
export interface InlineSpan { from: number; to: number; first: number; last: number; blank: boolean }

export function inlineSpan(text: string, selFrom: number, selTo: number): InlineSpan {
  const startOf = (at: number) => text.lastIndexOf('\n', at - 1) + 1;
  const endOf = (at: number) => { const n = text.indexOf('\n', at); return n < 0 ? text.length : n; };
  // A selection that ends at the start of a line leaves that line out, as a whole-line selection does.
  const end = selTo > selFrom && selTo === startOf(selTo) ? selTo - 1 : selTo;
  const from = startOf(selFrom);
  const to = endOf(Math.max(from, end));
  const lineNo = (at: number) => text.slice(0, at).split('\n').length - 1;
  return { from, to, first: lineNo(from), last: lineNo(to), blank: text.slice(from, to).trim() === '' };
}

/** What Code sends: the instruction, the lines (or the place for new code), and how to answer. The file goes as the message's attachment. */
export function inlinePrompt(o: { project: string; path: string; lang: string; span: InlineSpan; was: string; ask: string }): string {
  const fence = '```';
  const where = o.span.first === o.span.last ? `line ${o.span.first + 1}` : `lines ${o.span.first + 1} to ${o.span.last + 1}`;
  return (o.span.blank
    ? [
      `Write code for ${o.path} of the Code project "${o.project}", to go at ${where} (the file is attached):`,
      '',
      o.ask.trim(),
    ]
    : [
      `Edit ${where} of ${o.path} in the Code project "${o.project}" (the file is attached):`,
      '',
      o.ask.trim(),
      '',
      `The lines now:`,
      `${fence}${o.lang}`,
      o.was,
      fence,
    ]).concat([
    '',
    `Answer with only the new code for ${o.span.blank ? 'that place' : 'those lines'}, in one ${fence}${o.lang} block, indented as the file is. Do not change any files, and add no other words.`,
  ]).join('\n');
}

/** The code in an answer: its first fenced block, or the whole answer when it has none. */
export function codeFromAnswer(markdown: string): string {
  const text = withoutToolTags(markdown).replace(/\r\n?/g, '\n');
  const open = /^[ \t]*(```+|~~~+)[^\n]*\n/m.exec(text);
  if (!open) return text.replace(/^\n+|\s+$/g, '');
  const rest = text.slice(open.index + open[0].length);
  const close = new RegExp(`^[ \\t]*${open[1]!.replace(/~/g, '\\~')}[ \\t]*$`, 'm').exec(rest);
  return (close ? rest.slice(0, close.index) : rest).replace(/\n+$/, '');
}

const leading = (line: string) => /^[ \t]*/.exec(line)![0];

/**
 * The new code indented where it goes: when the model dropped the indentation the lines had (it often starts
 * from the left edge), every line moves in by the first line's indentation; otherwise it stands as written.
 */
export function fitIndent(code: string, indent: string): string {
  if (!indent) return code;
  const lines = code.split('\n');
  const filled = lines.filter((l) => l.trim() !== '');
  if (filled.length === 0 || leading(filled[0]!).length > 0) return code;
  return lines.map((l) => (l.trim() === '' ? l : indent + l)).join('\n');
}

/** The indentation new code takes at a span: its first line's own, or for a blank line the nearest line above that has some text. */
export function indentAt(text: string, span: InlineSpan): string {
  const lines = text.split('\n');
  for (let l = span.first; l >= 0; l -= 1) {
    const line = lines[l] ?? '';
    if (line.trim() !== '') return leading(line);
    if (l === span.first && line.length > 0) return line;
  }
  return '';
}
