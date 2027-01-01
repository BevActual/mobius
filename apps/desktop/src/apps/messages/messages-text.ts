/**
 * A chat message's text as pieces to show: links, bold, italic, struck-out and code, the way Slack, Matrix and
 * Discord write them (`*bold*` or `**bold**`, `_italic_`, `~gone~` or `~~gone~~`, `` `code` `` and fenced blocks).
 * Nothing here is HTML: each piece is shown as text with a style, so a message can never put markup on the page.
 */
export type TextPiece =
  | { kind: 'text'; text: string }
  | { kind: 'bold' | 'italic' | 'strike'; pieces: TextPiece[] }
  | { kind: 'code'; text: string }
  | { kind: 'block'; text: string }
  | { kind: 'link'; text: string; url: string }
  | { kind: 'quote'; pieces: TextPiece[] };

/** http(s) and www. addresses; the trailing full stop, comma or bracket of a sentence is left out. */
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
const TRAILING = /[.,;:!?)\]'"]+$/;

/** A link is only ever http or https. */
export function safeUrl(raw: string): string | null {
  const url = /^www\./i.test(raw) ? `https://${raw}` : raw;
  try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; }
}

function links(text: string): TextPiece[] {
  const out: TextPiece[] = [];
  let at = 0;
  for (const m of text.matchAll(URL_RE)) {
    let raw = m[0];
    // Keep a closing bracket that has its opening one in the address, as in Wikipedia links.
    const tail = raw.match(TRAILING)?.[0] ?? '';
    if (tail) {
      let cut = tail.length;
      if (tail.startsWith(')') && (raw.match(/\(/g)?.length ?? 0) >= (raw.match(/\)/g)?.length ?? 0)) cut = 0;
      raw = raw.slice(0, raw.length - cut);
    }
    const url = safeUrl(raw);
    if (!url) continue;
    if (m.index! > at) out.push({ kind: 'text', text: text.slice(at, m.index) });
    out.push({ kind: 'link', text: raw, url });
    at = m.index! + raw.length;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
}

// Emphasis opens after a space or start and closes before a space, punctuation or end, as Slack reads it, so
// snake_case_names and 2*3*4 stay as written.
const MARKS: { re: RegExp; kind: 'bold' | 'italic' | 'strike' }[] = [
  { re: /(^|[\s([{"'])\*\*(?=\S)([^\n]*?\S)\*\*(?=$|[\s.,;:!?)\]}"'])/, kind: 'bold' },
  { re: /(^|[\s([{"'])\*(?=\S)([^*\n]*?\S)\*(?=$|[\s.,;:!?)\]}"'])/, kind: 'bold' },
  { re: /(^|[\s([{"'])__(?=\S)([^\n]*?\S)__(?=$|[\s.,;:!?)\]}"'])/, kind: 'bold' },
  { re: /(^|[\s([{"'])_(?=\S)([^_\n]*?\S)_(?=$|[\s.,;:!?)\]}"'])/, kind: 'italic' },
  { re: /(^|[\s([{"'])~~(?=\S)([^\n]*?\S)~~(?=$|[\s.,;:!?)\]}"'])/, kind: 'strike' },
  { re: /(^|[\s([{"'])~(?=\S)([^~\n]*?\S)~(?=$|[\s.,;:!?)\]}"'])/, kind: 'strike' },
];

function emphasis(text: string, depth = 0): TextPiece[] {
  if (depth > 3 || !/[*_~]/.test(text)) return links(text);
  let best: { at: number; len: number; inner: string; lead: string; kind: 'bold' | 'italic' | 'strike' } | null = null;
  for (const { re, kind } of MARKS) {
    const m = re.exec(text);
    if (m && (!best || m.index < best.at)) best = { at: m.index, len: m[0].length, inner: m[2]!, lead: m[1]!, kind };
  }
  if (!best) return links(text);
  return [
    ...links(text.slice(0, best.at) + best.lead),
    { kind: best.kind, pieces: emphasis(best.inner, depth + 1) },
    ...emphasis(text.slice(best.at + best.len), depth),
  ].filter((p) => p.kind !== 'text' || p.text);
}

/** Inline code first (nothing inside it is read), then links and emphasis in what is left. */
function inline(text: string): TextPiece[] {
  const out: TextPiece[] = [];
  let at = 0;
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    if (m.index! > at) out.push(...emphasis(text.slice(at, m.index)));
    out.push({ kind: 'code', text: m[1]! });
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push(...emphasis(text.slice(at)));
  return out;
}

/** The whole message: fenced blocks, quoted lines (`> `), then the inline pieces. */
export function messagePieces(text: string): TextPiece[] {
  const out: TextPiece[] = [];
  let at = 0;
  const rest = (s: string) => {
    // Quoted lines run together as one quote.
    const lines = s.split('\n');
    let plain: string[] = [];
    let quote: string[] = [];
    const flush = () => {
      if (plain.length) { out.push(...inline(plain.join('\n'))); plain = []; }
      if (quote.length) { out.push({ kind: 'quote', pieces: inline(quote.join('\n')) }); quote = []; }
    };
    for (const line of lines) {
      const q = /^(?:>|&gt;) ?(.*)$/.exec(line);
      if (q) { if (plain.length) flush(); quote.push(q[1]!); }
      else { if (quote.length) flush(); plain.push(line); }
    }
    flush();
  };
  for (const m of text.matchAll(/```(?:[\w+-]*\n)?([\s\S]*?)```/g)) {
    if (m.index! > at) rest(text.slice(at, m.index).replace(/\n$/, ''));
    out.push({ kind: 'block', text: m[1]!.replace(/\n$/, '') });
    at = m.index! + m[0].length;
    if (text[at] === '\n') at += 1;
  }
  if (at < text.length) rest(text.slice(at));
  return merge(out);
}

/** Neighbouring plain pieces as one. */
function merge(list: TextPiece[]): TextPiece[] {
  const out: TextPiece[] = [];
  for (const p of list) {
    const last = out[out.length - 1];
    if (p.kind === 'text' && last?.kind === 'text') out[out.length - 1] = { kind: 'text', text: last.text + p.text };
    else out.push(p);
  }
  return out;
}

/** The message as plain words, its marks taken off: for search and for what is read aloud. */
export function plainText(pieces: readonly TextPiece[]): string {
  return pieces.map((p) => ('pieces' in p ? plainText(p.pieces) : p.text)).join('');
}
