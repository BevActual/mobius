import type { DesignDoc, TextRun } from './design-format';

/** Where a word is found in a design: a text layer (or a copy's own text for one of its component's layers). */
export interface FoundText { frame: string; layer: string; /** Set for a copy's own text: the component layer it overrides. */ override?: string; count: number }

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The places `find` starts in `text`, not overlapping, left to right. */
export function matchesIn(text: string, find: string, matchCase: boolean): number[] {
  if (!find) return [];
  const re = new RegExp(escape(find), matchCase ? 'g' : 'gi');
  const out: number[] = [];
  for (let m = re.exec(text); m; m = re.exec(text)) out.push(m.index);
  return out;
}

/**
 * `find` replaced by `replace` everywhere in one text, its styled runs moved with it: a run before or after a match
 * keeps its letters; one ending inside a match ends within what replaced it.
 */
export function replaceInText(text: string, runs: readonly TextRun[] | undefined, find: string, replace: string, matchCase: boolean): { text: string; runs: TextRun[] | undefined; count: number } {
  const at = matchesIn(text, find, matchCase);
  if (at.length === 0) return { text, runs: runs ? [...runs] : undefined, count: 0 };
  let out = '', last = 0;
  for (const s of at) { out += text.slice(last, s) + replace; last = s + find.length; }
  out += text.slice(last);
  const delta = replace.length - find.length;
  // A place in the old text, in the new one.
  const move = (p: number) => {
    let shift = 0;
    for (const s of at) {
      if (p <= s) break;
      if (p < s + find.length) return s + shift + Math.min(p - s, replace.length);
      shift += delta;
    }
    return p + shift;
  };
  const moved = runs?.map((r) => ({ ...r, from: move(r.from), to: move(r.to) })).filter((r) => r.to > r.from);
  return { text: out, runs: moved?.length ? moved : undefined, count: at.length };
}

/** Every text in the design that holds `find`: text layers, then copies' own texts, frame by frame. */
export function findText(doc: DesignDoc, find: string, matchCase: boolean): FoundText[] {
  const out: FoundText[] = [];
  if (!find) return out;
  for (const f of doc.frames) {
    for (const n of f.children) {
      if (n.type === 'text') {
        const count = matchesIn(n.text, find, matchCase).length;
        if (count) out.push({ frame: f.id, layer: n.id, count });
      }
      for (const [id, o] of Object.entries(n.overrides ?? {})) {
        const count = typeof o.text === 'string' ? matchesIn(o.text, find, matchCase).length : 0;
        if (count) out.push({ frame: f.id, layer: n.id, override: id, count });
      }
    }
  }
  return out;
}

/** Replaces `find` everywhere in the design (in place). Returns how many it replaced and in how many layers. */
export function replaceAllText(doc: DesignDoc, find: string, replace: string, matchCase: boolean): { count: number; layers: number } {
  let count = 0, layers = 0;
  if (!find) return { count, layers };
  for (const f of doc.frames) {
    for (const n of f.children) {
      let here = 0;
      if (n.type === 'text') {
        const r = replaceInText(n.text, n.runs, find, replace, matchCase);
        if (r.count) { n.text = r.text; if (r.runs) n.runs = r.runs; else delete n.runs; here += r.count; }
      }
      for (const o of Object.values(n.overrides ?? {})) {
        if (typeof o.text !== 'string') continue;
        const r = replaceInText(o.text, undefined, find, replace, matchCase);
        if (r.count) { o.text = r.text; here += r.count; }
      }
      if (here) { count += here; layers++; }
    }
  }
  return { count, layers };
}
