import { plainLines, withoutMarks } from '../../common/pages/markdown';

/** The things to tick in a document, read from its words and ticked in them without opening it (DocKept.tsx). */
export interface DocCheck { line: number; text: string; done: boolean }

const FENCE = /^\s*(?:```|~~~)/;
const CHECK = /^(\s*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\][ \t]+)(\S.*)$/;

export function docChecks(content: string): DocCheck[] {
  let code = false;
  return content.split('\n').flatMap((line, i) => {
    if (FENCE.test(line)) { code = !code; return []; }
    const m = code ? null : CHECK.exec(line);
    return m ? [{ line: i, text: plainLines(withoutMarks(m[4]!)) || m[4]!.trim(), done: m[2] !== ' ' }] : [];
  });
}

/** The document with this one ticked, or its tick taken back. It is found by its words when lines were put in above it. Null when it is not there any more. */
export function withCheck(content: string, check: DocCheck, done: boolean): string | null {
  const same = docChecks(content).filter((c) => c.text === check.text).sort((a, b) => Math.abs(a.line - check.line) - Math.abs(b.line - check.line))[0];
  if (!same) return null;
  const lines = content.split('\n');
  lines[same.line] = lines[same.line]!.replace(CHECK, (_, a: string, _was, b: string, words: string) => `${a}${done ? 'x' : ' '}${b}${words}`);
  return lines.join('\n');
}
