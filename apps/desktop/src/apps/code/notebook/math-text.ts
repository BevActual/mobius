import { BLOCK_MATH, INLINE_MATH } from '../../../common/pages/math';

/** Text cut where its equations stand: those one right after the other are one derivation. Code keeps its dollar signs. */
export function piecesOf(source: string): ({ text: string } | { tex: string })[] {
  const out: ({ text: string } | { tex: string })[] = [];
  let text = '', fence = '';
  const flush = () => { if (text.trim()) out.push({ text }); text = ''; };
  for (let rest = source; rest;) {
    const maths = fence ? null : BLOCK_MATH.exec(rest);
    if (maths) {
      const last = text.trim() ? null : out.at(-1);
      flush();
      if (last && 'tex' in last) last.tex += ` \\\\ ${maths[1]!.trim()}`; else out.push({ tex: maths[1]!.trim() });
      rest = rest.slice(maths[0].length);
      continue;
    }
    const line = /^[^\n]*(?:\n|$)/.exec(rest)![0], mark = /^\s{0,3}(```+|~~~+)/.exec(line)?.[1];
    if (mark) fence = !fence ? mark : mark.startsWith(fence) ? '' : fence;
    text += line;
    rest = rest.slice(line.length);
  }
  flush();
  return out;
}
/** Equations inside a line, put aside while the Markdown is read, so its `_` and `*` stay theirs. */
export function setAside(text: string): { text: string; aside: string[] } {
  const aside: string[] = [];
  let out = '', code = '';
  for (let i = 0; i < text.length;) {
    const ticks = /^`+/.exec(text.slice(i))?.[0];
    if (ticks) { if (!code) code = ticks; else if (code === ticks) code = ''; out += ticks; i += ticks.length; continue; }
    if (text[i] === '\\' && text[i + 1] === '$') { out += '$'; i += 2; continue; }
    const m = !code && text[i] === '$' ? INLINE_MATH.exec(text.slice(i)) : null;
    if (m && !m[1]!.includes('`')) { out += `\uE000${aside.length}\uE001`; aside.push(m[1]!); i += m[0].length; } else { out += text[i]; i += 1; }
  }
  return { text: out, aside };
}
