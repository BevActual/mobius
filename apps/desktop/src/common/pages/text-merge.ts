/**
 * Two people's changes to one text put together: what each did to the text they both started from. Used when a file
 * changes elsewhere (a sync, another program) while it is being typed in (useNotes). The sync engine merges the same
 * way between computers (crates/mobius-sync, doc.rs and json.rs).
 *
 * Words are never thrown away here: where both changed the very same words, there is no merged text (null) and the
 * person is asked which to keep.
 */

/** Where `b` differs from `a`: `a`'s items aFrom..aTo stand for `b`'s bFrom..bTo. */
export interface Hunk { aFrom: number; aTo: number; bFrom: number; bTo: number }

/** The hunks between two lists, by their longest common run of items when they are small enough to work it out;
 *  otherwise one hunk from the first difference to the last. */
export function listHunks<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean = (x, y) => x === y, most = 1_000_000): Hunk[] {
  let start = 0;
  while (start < a.length && start < b.length && same(a[start]!, b[start]!)) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && same(a[a.length - 1 - end]!, b[b.length - 1 - end]!)) end++;
  const n = a.length - end - start, m = b.length - end - start;
  const pairs: Array<[number, number]> = [];
  if (n && m && n * m <= most) {
    const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) table[i]![j] = same(a[start + i]!, b[start + j]!) ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (same(a[start + i]!, b[start + j]!)) { pairs.push([start + i, start + j]); i++; j++; } else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++; else j++;
    }
  }
  const hunks: Hunk[] = [];
  let i = start, j = start;
  for (const [pi, pj] of [...pairs, [a.length - end, b.length - end] as [number, number]]) {
    if (pi > i || pj > j) hunks.push({ aFrom: i, aTo: pi, bFrom: j, bTo: pj });
    i = pi + 1; j = pj + 1;
  }
  return hunks;
}

function textHunks(a: string, b: string, pattern: RegExp): Hunk[] {
  const [x, y] = [a.match(pattern) ?? [], b.match(pattern) ?? []];
  const offsets = (list: string[]) => { const o = [0]; for (const l of list) o.push(o[o.length - 1]! + l.length); return o; };
  const [ox, oy] = [offsets(x), offsets(y)];
  return listHunks(x, y).map((h) => ({ aFrom: ox[h.aFrom]!, aTo: ox[h.aTo]!, bFrom: oy[h.bFrom]!, bTo: oy[h.bTo]! }));
}
/** Where `b` differs from `a`, line by line, in characters. */
export const lineHunks = (a: string, b: string): Hunk[] => textHunks(a, b, /[^\n]*\n|[^\n]+$/g);
/** The same, word by word inside the lines that differ. */
function wordHunks(a: string, b: string): Hunk[] {
  const words = lineHunks(a, b).flatMap((h) => textHunks(a.slice(h.aFrom, h.aTo), b.slice(h.bFrom, h.bTo), /[\p{L}\p{N}_'’]+|\s|[^\p{L}\p{N}_'’\s]/gu)
    .map((w) => ({ aFrom: w.aFrom + h.aFrom, aTo: w.aTo + h.aFrom, bFrom: w.bFrom + h.bFrom, bTo: w.bTo + h.bFrom })));
  // Words replaced on both sides of a space are one change: that the new words have a space too means nothing.
  const out: Hunk[] = [];
  for (const h of words) {
    const last = out[out.length - 1];
    if (last && last.aTo > last.aFrom && h.aTo > h.aFrom && /^\s*$/.test(a.slice(last.aTo, h.aFrom))) { last.aTo = h.aTo; last.bTo = h.bTo; } else out.push({ ...h });
  }
  return out;
}

const wordEnd = /[\p{L}\p{N}]$/u, wordStart = /^[\p{L}\p{N}]/u;

/** `base` with what `ours` and `theirs` each did to it, word by word; null where both changed the same words. */
export function mergeText(base: string, ours: string, theirs: string): string | null {
  if (ours === theirs || base === theirs) return ours;
  if (base === ours) return theirs;
  const [mine, other] = [wordHunks(base, ours), wordHunks(base, theirs)];
  let out = '', at = 0, i = 0, j = 0;
  while (i < mine.length || j < other.length) {
    const m = mine[i], o = other[j];
    if (m && o && m.aFrom === o.aFrom && m.aTo === o.aTo) {
      const [a, b] = [ours.slice(m.bFrom, m.bTo), theirs.slice(o.bFrom, o.bTo)];
      // Both changed the same words, to different ones. Both adding at one place is no clash: theirs, then ours.
      if (a !== b && m.aFrom !== m.aTo) return null;
      out += base.slice(at, m.aFrom) + (a === b ? a : b + (wordEnd.test(b) && wordStart.test(a) ? ' ' : '') + a);
      at = m.aTo; i++; j++;
      continue;
    }
    if (m && o && m.aFrom < o.aTo && o.aFrom < m.aTo) return null;
    // An addition where the other's change starts goes before it.
    const first = !o || (m && (m.aFrom < o.aFrom || (m.aFrom === o.aFrom && m.aTo < o.aTo)));
    const h = first ? m! : o!;
    out += base.slice(at, h.aFrom) + (first ? ours : theirs).slice(h.bFrom, h.bTo);
    at = h.aTo;
    if (first) i++; else j++;
  }
  return out + base.slice(at);
}

/** A deck both changed, whole slides at a time, for when word by word there is no telling (two slides beside each other
 *  taken out, one here and one there). Null where both changed the same slide, or it is no text in slides. */
export function mergeSlides(base: string, ours: string, theirs: string): string | null {
  const [b, o, t] = [base, ours, theirs].map((text) => text.trimEnd().split(/\n---\n/).map((s) => s.replace(/^\n+|\n+$/g, '')));
  if (b!.length < 2 || o!.join('\n\n---\n\n') !== ours.trimEnd()) return null;
  const [mine, other] = [listHunks(b!, o!), listHunks(b!, t!)];
  const out: string[] = [];
  let at = 0;
  let last: (Hunk & { from: string[]; words: string[] }) | null = null;
  for (const h of [...mine.map((m) => ({ ...m, from: o! })), ...other.map((m) => ({ ...m, from: t! }))].sort((x, y) => x.aFrom - y.aFrom || x.aTo - y.aTo)) {
    const words = h.from.slice(h.bFrom, h.bTo);
    // Both did the very same.
    if (last && h.from !== last.from && h.aFrom === last.aFrom && h.aTo === last.aTo && words.join('\n') === last.words.join('\n')) continue;
    // Both took slides out, one more than the other: they are all out.
    if (last && !words.length && !last.words.length && h.aFrom < at) { at = Math.max(at, h.aTo); continue; }
    if (h.aFrom < at) return null;
    last = { ...h, words };
    out.push(...b!.slice(at, h.aFrom), ...words);
    at = h.aTo;
  }
  out.push(...b!.slice(at));
  return out.length ? out.join('\n\n---\n\n') + ours.slice(ours.trimEnd().length) : null;
}

const CLASH = Symbol('clash');
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const sameValue = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, n) => sameValue(v, b[n]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && sameValue(a[k], b[k]));
};
/** The ids of a list of things with one each; null for any other list. */
export function idsOf(list: readonly unknown[]): string[] | null {
  const out = list.map((v) => (isObject(v) && typeof v.id === 'string' ? v.id : null));
  return out.every((v) => v !== null) && new Set(out).size === out.length ? (out as string[]) : null;
}

const numbers = (list: readonly unknown[]): boolean => list.length > 0 && list.every((v) => typeof v === 'number' || (Array.isArray(v) && numbers(v)));

/** Values merged one by one: a value both changed is ours (a shape both moved stays where we put it), words both
 *  changed are merged as text, and things in a list are kept from both. */
function mergeValue(base: unknown, ours: unknown, theirs: unknown): unknown {
  if (sameValue(base, theirs) || sameValue(ours, theirs)) return ours;
  if (sameValue(base, ours)) return theirs;
  if (typeof base === 'string' && typeof ours === 'string' && typeof theirs === 'string') {
    // A colour or a kind is one word and is ours; sentences are merged.
    return /\s/.test(base + ours + theirs) ? mergeText(base, ours, theirs) ?? CLASH : ours;
  }
  if (isObject(ours) && isObject(theirs)) {
    const from = isObject(base) ? base : {};
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
      const v = mergeValue(from[k], ours[k], theirs[k]);
      if (v === CLASH) return CLASH;
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(ours) && Array.isArray(theirs)) {
    const from = Array.isArray(base) ? base : [];
    // Where something is, or a line's points: a place like x and y.
    if (numbers(ours) && numbers(theirs)) return ours;
    const [bi, oi, ti] = [idsOf(from), idsOf(ours), idsOf(theirs)];
    // Tags and other plain lists have nothing to tell one item from another by.
    if (!bi || !oi || !ti) return CLASH;
    const at = (list: readonly unknown[], ids: string[]) => new Map(ids.map((id, n) => [id, list[n]]));
    const [b, o, t] = [at(from, bi), at(ours, oi), at(theirs, ti)];
    const out: unknown[] = [];
    const ids: string[] = [];
    for (const id of oi) {
      const [was, mine] = [b.get(id), o.get(id)];
      // Taken away there, and not changed here.
      if (b.has(id) && !t.has(id) && sameValue(was, mine)) continue;
      const v = t.has(id) ? mergeValue(was, mine, t.get(id)) : mine;
      if (v === CLASH) return CLASH;
      out.push(v);
      ids.push(id);
    }
    ti.forEach((id, n) => {
      if (o.has(id)) return;
      // Taken away here, and not changed there.
      if (b.has(id) && sameValue(b.get(id), t.get(id))) return;
      const after = n > 0 ? ids.indexOf(ti[n - 1]!) : -1;
      const place = n > 0 && after < 0 ? ids.length : after + 1;
      out.splice(place, 0, t.get(id));
      ids.splice(place, 0, id);
    });
    return out;
  }
  return ours;
}

function parsed(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}

/** Whether every setting kept in a comment (a slide's box: `<!-- box: {…} -->`) still reads, with nothing in it twice:
 *  put together word by word, two texts given to one empty box would both be there, and only the last be read. */
function settingsHold(text: string): boolean {
  const names = (json: string) => json.match(/"(?:[^"\\]|\\.)*"(?=\s*:)/g)?.length ?? 0;
  return [...text.matchAll(/^<!--\s*[\w-]+:\s*(\{.*\})\s*-->$/gm)].every(([, json]) => { const v = parsed(json!); return v !== undefined && names(json!) === names(JSON.stringify(v)); });
}

/** A file both changed: `ours` with what changed from `base` to `theirs` made too. A JSON file is merged by its
 *  values, any other as text. Null when the person has to choose. */
export function mergeFile(base: string, ours: string, theirs: string): string | null {
  if (ours === theirs || base === theirs) return ours;
  if (base === ours) return theirs;
  if (!/^\s*[[{]/.test(ours)) {
    const both = mergeText(base, ours, theirs);
    return both !== null && (settingsHold(both) || !settingsHold(ours) || !settingsHold(theirs)) ? both : mergeSlides(base, ours, theirs);
  }
  const [b, o, t] = [base, ours, theirs].map(parsed);
  // Not JSON after all (a page that starts with a link): it is text.
  if (o === undefined) return mergeText(base, ours, theirs);
  if (b === undefined || t === undefined) return null;
  const v = mergeValue(b, o, t);
  return v === CLASH ? null : JSON.stringify(v, null, ours.trim().includes('\n') ? 2 : undefined) + (ours.endsWith('\n') ? '\n' : '');
}

/** Whether all that `ours` did to `base` is in `theirs` too: it was made from ours, with nothing of it taken out. */
export function holdsAll(base: string, ours: string, theirs: string): boolean {
  if (mergeFile(base, ours, theirs) === theirs) return true;
  if (/^\s*[[{]/.test(ours) && parsed(ours) !== undefined) return false;
  const since = wordHunks(ours, theirs);
  return wordHunks(base, ours).every((o) => since.every((h) => (o.bFrom === o.bTo
    // Taken out by us: nothing is put back in its place.
    ? h.aTo < o.bFrom || h.aFrom > o.bFrom
    // Written by us: something may be added in it or beside it, none of it is gone.
    : h.aFrom === h.aTo || h.aTo <= o.bFrom || h.aFrom >= o.bTo)));
}
