/**
 * A draft's body is what the person writes, then (when there is one) what Mail put under it: the signature, a quoted
 * message or a forwarded one. The formatted message box edits only the first; the rest is shown under it as it is
 * and goes back on unchanged, so a quote or a signature is never read and rewritten as Markdown.
 */
export interface BodyParts { own: string; tail: string }

/** Where Mail's own lines start: a signature ("-- "), a reply's "On … wrote:", or a forward's head. */
const TAIL = /(^|\n\n)(?=-- \n|On [^\n]* wrote:\n|Begin forwarded message:\n)/;

export function splitBody(body: string): BodyParts {
  const m = TAIL.exec(body);
  if (!m) return { own: body, tail: '' };
  return { own: body.slice(0, m.index), tail: body.slice(m.index + m[1]!.length) };
}

/** The body again: what was written, a blank line, then Mail's lines as they were. */
export function joinBody({ own, tail }: BodyParts): string {
  if (!tail) return own;
  return `${own.replace(/\s+$/, '')}\n\n${tail}`;
}

/** The tail cut in two for showing: the signature (shown) and a quote or forward (folded until asked for). */
export function tailParts(tail: string): { signature: string; quote: string } {
  const at = tail.search(/(^|\n)(?=On [^\n]* wrote:\n|Begin forwarded message:\n)/);
  const sig = at < 0 ? tail : tail.slice(0, at);
  const quote = at < 0 ? '' : tail.slice(at).replace(/^\n+/, '');
  return { signature: sig.replace(/^-- \n/, '').replace(/\s+$/, ''), quote };
}
