const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The places `find` starts in `text`, not overlapping, left to right. */
export function matchesIn(text: string, find: string, matchCase: boolean): number[] {
  if (!find) return [];
  const re = new RegExp(escape(find), matchCase ? 'g' : 'gi');
  const out: number[] = [];
  for (let m = re.exec(text); m; m = re.exec(text)) out.push(m.index);
  return out;
}

/** `find` replaced by `replace` everywhere in `text`, and how many times. */
export function replaceIn(text: string, find: string, replace: string, matchCase: boolean): { text: string; count: number } {
  const at = matchesIn(text, find, matchCase);
  if (at.length === 0) return { text, count: 0 };
  let out = '', last = 0;
  for (const s of at) { out += text.slice(last, s) + replace; last = s + find.length; }
  return { text: out + text.slice(last), count: at.length };
}
