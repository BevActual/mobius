/**
 * Snippets, as Superhuman's and Gmail's templates: text you write often (a thank-you, directions, a booking reply),
 * put in a message at the caret. `{first name}` and `{name}` take the first person in To. Kept on this computer.
 */
export interface Snippet { name: string; body: string }

const KEY = 'mobius.mail.snippets';
export const MAX_SNIPPETS = 100;
export const MAX_SNIPPET = 10_000;

/** The snippets kept, A to Z; none when nothing is kept or it cannot be read. */
export function readSnippets(text: string | null = localStorage.getItem(KEY)): Snippet[] {
  try {
    const raw: unknown = JSON.parse(text ?? '[]');
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    return raw.flatMap((x): Snippet[] => {
      if (typeof x !== 'object' || x === null) return [];
      const o = x as Record<string, unknown>;
      const name = typeof o.name === 'string' ? o.name.trim().slice(0, 80) : '';
      const body = typeof o.body === 'string' ? o.body.slice(0, MAX_SNIPPET) : '';
      if (!name || !body || seen.has(name.toLowerCase())) return [];
      seen.add(name.toLowerCase());
      return [{ name, body }];
    }).slice(0, MAX_SNIPPETS).sort((a, b) => a.name.localeCompare(b.name));
  } catch { return []; }
}

export function keepSnippets(list: readonly Snippet[]): void {
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_SNIPPETS)));
}

/** The list with `s` put in (a snippet of the same name, any case, is replaced), or without `name`. */
export function withSnippet(list: readonly Snippet[], s: Snippet, was?: string): Snippet[] {
  const drop = new Set([s.name.trim().toLowerCase(), (was ?? '').trim().toLowerCase()]);
  return [...list.filter((x) => !drop.has(x.name.toLowerCase())), { name: s.name.trim().slice(0, 80), body: s.body.slice(0, MAX_SNIPPET) }].sort((a, b) => a.name.localeCompare(b.name));
}
export const withoutSnippet = (list: readonly Snippet[], name: string): Snippet[] => list.filter((x) => x.name !== name);

/** The first person in a To line: their name (or the part of the address before @, as a name) and its first word. */
export function firstPerson(to: string): { name: string; first: string } {
  const first = to.split(/[,;]/)[0]?.trim() ?? '';
  const named = first.match(/^"?([^"<]+?)"?\s*</)?.[1]?.trim();
  const local = first.replace(/^.*</, '').replace(/>.*$/, '').split('@')[0] ?? '';
  const name = named || local.split(/[._-]+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');
  return { name, first: name.split(/\s+/)[0] ?? '' };
}

/** A snippet's text for this message: `{first name}` and `{name}` filled from To, or left out when nobody is in To yet. */
export function fillSnippet(body: string, to: string): string {
  const p = firstPerson(to);
  // Nobody in To yet: the blanks go, with the space before them ("Hi {first name}," reads "Hi,").
  if (!p.name) return body.replace(/[ \t]?\{\s*(first )?name\s*\}/gi, '');
  return body.replace(/\{\s*first name\s*\}/gi, p.first).replace(/\{\s*name\s*\}/gi, p.name);
}

/** `text` with `put` at the caret (replacing what is chosen), and where the caret goes after it. */
export function putAt(text: string, start: number, end: number, put: string): { text: string; caret: number } {
  const a = Math.max(0, Math.min(start, text.length)), b = Math.max(a, Math.min(end, text.length));
  return { text: text.slice(0, a) + put + text.slice(b), caret: a + put.length };
}
