import { MAX_CONTEXT_ITEM_CHARS, type CodeProblem, type CodeTestFailure, type ContextItem } from '@mobius/shared';
import { withoutToolTags } from '../../common/pages/markdown';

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

/** How many tries a Fix with Mobius loop gets: the host stops code.test after this many failed runs in a row. */
export const FIX_TRIES = 6;

/** One failure as the Failing list gives it: `name - file:line - message`, leaving out what is not known. */
export function failureLine(f: CodeTestFailure): string {
  return [f.name, f.file ? (f.line != null ? `${f.file}:${f.line}` : f.file) : null, f.message].filter((x): x is string => !!x).join(' - ');
}

/** What `only` takes for a failure: the test's name, or its file when it has none (an error in a file). */
export function onlyFor(failures: readonly CodeTestFailure[]): string[] {
  const out: string[] = [];
  for (const f of failures) {
    const item = f.name ?? f.file;
    if (item && !out.includes(item)) out.push(item);
  }
  return out.slice(0, 30);
}

/**
 * Fix with Mobius on failing tests: the loop it runs (change the code, run the failing tests with code.test `only`,
 * again until they pass, then the whole suite), capped at FIX_TRIES failed runs, then a report.
 */
export function testFixPrompt(project: string, failures: readonly CodeTestFailure[]): string {
  const listed = failures.slice(0, 20).map((f) => `- ${failureLine(f)}`);
  const only = onlyFor(failures);
  return [
    `The tests of the Code project "${project}" fail.${listed.length ? ' Failing:' : ' Run code.test to see what fails.'}`,
    ...listed,
    ...(failures.length > 20 ? [`- and ${failures.length - 20} more`] : []),
    '',
    `Fix them in a loop: find the cause, change the code with the smallest fix, then run code.test${only.length ? ` with only ${JSON.stringify(only)}` : ''} to check. Repeat until they pass, then run code.test once without only for the whole suite.`,
    `Change a test only when the test itself is wrong, and say so. Stop after ${FIX_TRIES} failed runs: tell me what still fails, what you tried and what you would try next. When it passes, say in a line or two what was wrong.`,
  ].join('\n');
}

/**
 * Fix with Mobius on a command that failed in the Terminal: what ran, where, and the end of what it printed (as the
 * message's attachment, read as untrusted). Mobius cannot type into the terminal: it checks with code.test in a Code
 * project, or asks to run the command again with code.run.
 */
export function terminalFixPrompt(command: string, cwd: string, code: number | null, output: string): { prompt: string; item: ContextItem } {
  const project = /^code\/([^/]+)/.exec(cwd)?.[1] ?? null;
  const where = cwd ? `~/${cwd}` : '~';
  const prompt = [
    `This command failed in my terminal${code != null ? ` with exit code ${code}` : ''}, run in ${where}:`,
    '',
    `    ${command}`,
    '',
    'What it printed is attached. Find the cause and fix it.',
    project
      ? `It is in the Code project "${project}": after each change, check with code.test (pass only with the failing tests or files), or ask me to run the command again with code.run when the tests do not cover it. Repeat until it passes, at most ${FIX_TRIES} failed tries, then tell me what still fails.`
      : `To check a fix, ask me to run the command again with code.run. Try at most ${FIX_TRIES} times, then tell me what still fails.`,
    'You cannot type into my terminal; do not ask to.',
  ].join('\n');
  return { prompt, item: { kind: 'file', title: `Terminal: ${command}`.slice(0, 120), source: `terminal/${cwd || '~'}`, text: `$ ${command}   (in ${where})\n${output.slice(-MAX_CONTEXT_ITEM_CHARS + 400)}\n${code != null ? `Exit code ${code}` : 'No exit code'}` } };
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
