/**
 * A Knowledge page about one thing, as a Wikipedia article: front matter at the top of its Markdown says what kind of
 * thing it is and holds its info box, the facts at a glance. Obsidian and other editors read the same front matter as
 * the page's properties, so the file stays ordinary Markdown:
 *
 * ```markdown
 * ---
 * kind: person
 * about: world
 * aliases: [Sam, S. Okafor]
 * facts:
 *   Role: Supplier contact
 *   Works at: Veltro
 * ---
 *
 * # Sam Okafor
 * ```
 *
 * Only this small part of YAML is read: `key: value`, a `[list]`, and `facts:` with indented `key: value` lines. Other
 * keys are kept as they were written.
 */

export type PageKind = 'person' | 'organisation' | 'project' | 'place' | 'topic' | 'thing';

/** Each kind, its names, and the facts its info box offers first (as a Wikipedia infobox template does). */
export const PAGE_KINDS: readonly { id: PageKind; name: string; plural: string; facts: readonly string[] }[] = [
  { id: 'person', name: 'Person', plural: 'People', facts: ['Role', 'Works at', 'Email', 'Phone', 'Met'] },
  { id: 'organisation', name: 'Organisation', plural: 'Organisations', facts: ['What it does', 'Website', 'Based in', 'Your contact'] },
  { id: 'project', name: 'Project', plural: 'Projects', facts: ['Goal', 'Status', 'Started', 'Lead'] },
  { id: 'place', name: 'Place', plural: 'Places', facts: ['Address', 'Kind of place', 'Website'] },
  { id: 'topic', name: 'Topic', plural: 'Topics', facts: ['Field', 'Also called', 'In short'] },
  { id: 'thing', name: 'Thing', plural: 'Things', facts: ['Made by', 'Model', 'Bought', 'Where it is'] },
];

export const kindInfo = (kind: string | undefined) => PAGE_KINDS.find((k) => k.id === kind);

export interface PageHead {
  kind?: string;
  /** `world`: about the person's own world, from their apps. `general`: general knowledge, from the web. */
  about?: 'world' | 'general';
  aliases: string[];
  /** The info box, in order. A fact with no value yet is shown waiting to be filled. */
  facts: [string, string][];
  /** The last day the page was checked against its sources, as YYYY-MM-DD. */
  checked?: string;
  /** Other front-matter lines, kept as written. */
  extra: string[];
}

/** How many lines of the text are front matter (both `---` lines included), or 0 when it has none. */
export function frontMatterLines(text: string): number {
  const lines = text.split('\n');
  if (lines[0]?.trim() !== '---') return 0;
  for (let i = 1; i < Math.min(lines.length, 200); i++) if (lines[i]!.trim() === '---') return i + 1;
  return 0;
}

const unquote = (v: string): string => {
  const t = v.trim();
  if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) { try { return String(JSON.parse(t)); } catch { return t.slice(1, -1); } }
  if (t.startsWith("'") && t.endsWith("'") && t.length >= 2) return t.slice(1, -1).replace(/''/g, "'");
  return t;
};

/** A value written so YAML reads it back as the same text. */
const quote = (v: string): string => (v === '' || /^[\s\-?:,[\]{}#&*!|>'"%@`]|:\s|\s#|\s$|^(true|false|null|yes|no|~)$/i.test(v) || /^[\d.+-]+$/.test(v) ? JSON.stringify(v) : v);
const keyOk = (k: string) => k.replace(/[:\n#]/g, ' ').replace(/\s+/g, ' ').trim();

const list = (v: string): string[] => {
  const t = v.trim();
  if (!t) return [];
  const inner = t.startsWith('[') && t.endsWith(']') ? t.slice(1, -1) : t;
  // Split at commas outside quotes.
  const out: string[] = [];
  let cur = '';
  let q: string | null = null;
  for (const ch of inner) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === ',') { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map(unquote).filter(Boolean);
};

/** The page split into its head (null when it has no front matter) and the rest, which is what the editor shows. */
export function splitPage(text: string): { head: PageHead | null; body: string } {
  const n = frontMatterLines(text);
  if (n === 0) return { head: null, body: text };
  const lines = text.split('\n');
  const head: PageHead = { aliases: [], facts: [], extra: [] };
  let inFacts = false;
  let inExtra = false;
  for (const line of lines.slice(1, n - 1)) {
    const indented = /^\s+\S/.test(line);
    if (indented && inFacts) {
      const m = /^\s+([^:]+):(.*)$/.exec(line);
      if (m) head.facts.push([unquote(m[1]!), unquote(m[2]!)]);
      continue;
    }
    if ((indented || !line.trim()) && inExtra) { head.extra.push(line); continue; }
    inFacts = false; inExtra = false;
    const m = /^([A-Za-z_][\w-]*):(.*)$/.exec(line);
    if (!m) { if (line.trim()) { head.extra.push(line); inExtra = true; } continue; }
    const [, key, value] = m as unknown as [string, string, string];
    if (key === 'kind') head.kind = unquote(value).toLowerCase();
    else if (key === 'about') { const a = unquote(value).toLowerCase(); if (a === 'world' || a === 'general') head.about = a; }
    else if (key === 'aliases') head.aliases = list(value);
    else if (key === 'checked') head.checked = unquote(value);
    else if (key === 'facts' && !value.trim()) inFacts = true;
    else { head.extra.push(line); inExtra = true; }
  }
  // The blank line under the front matter belongs to it, so the editor's text starts at the title.
  const rest = lines.slice(n);
  if (rest[0]?.trim() === '') rest.shift();
  return { head, body: rest.join('\n') };
}

/** The head as front matter, ending in a blank line; empty when there is nothing to say. */
export function writeHead(head: PageHead | null): string {
  if (!head) return '';
  const out: string[] = [];
  if (head.kind) out.push(`kind: ${quote(head.kind)}`);
  if (head.about) out.push(`about: ${head.about}`);
  if (head.aliases.length > 0) out.push(`aliases: [${head.aliases.map((a) => (/[,[\]]/.test(a) ? JSON.stringify(a) : quote(a))).join(', ')}]`);
  const facts = head.facts.map(([k, v]) => [keyOk(k), v.replace(/\n/g, ' ')] as const).filter(([k]) => k);
  if (facts.length > 0) { out.push('facts:'); for (const [k, v] of facts) out.push(`  ${quote(k)}: ${quote(v)}`); }
  if (head.checked) out.push(`checked: ${head.checked}`);
  out.push(...head.extra);
  if (out.length === 0) return '';
  return `---\n${out.join('\n')}\n---\n\n`;
}

/** The page put back together from its head and the editor's text. */
export const joinPage = (head: PageHead | null, body: string): string => `${writeHead(head)}${body}`;

/** A new info box for a kind, with no facts yet: the box offers the kind's usual ones to fill in. */
export const newHead = (kind: PageKind, about: 'world' | 'general' = 'world'): PageHead => ({ kind, about, aliases: [], facts: [], extra: [] });

/** The facts worth showing: those with a value, or all of them while the box is being filled in. */
export const shownFacts = (head: PageHead): [string, string][] => head.facts.filter(([, v]) => v.trim());

/** A fact's value as a link when it is a web address or an email, else null. */
export function factLink(value: string): string | null {
  const v = value.trim();
  if (/^https?:\/\/\S+$/i.test(v)) return v;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `mailto:${v}`;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(v)) return `https://${v}`;
  return null;
}

/** Today as YYYY-MM-DD, as `checked:` keeps it. */
/** A page's sections for its Contents box, as Wikipedia's: the headings under the title (## and deeper), in order, fenced
 * code left out. `at` counts them, matching the page's h2-h6 elements in the same order. */
export function pageSections(body: string): { at: number; level: number; text: string }[] {
  const out: { at: number; level: number; text: string }[] = [];
  let fenced = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue; }
    const m = fenced ? null : /^(#{2,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) out.push({ at: out.length, level: m[1]!.length, text: m[2]!.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '') });
  }
  return out;
}
/** A Contents box shows once a page has this many sections. */
export const CONTENTS_FROM = 3;

export const isoDay = (at: Date): string => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;

/** "Checked 2 Dec" for the info box, from `checked:`; empty when the page was never checked. */
export function checkedLabel(checked: string | undefined, now: Date): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(checked ?? '');
  if (!m) return '';
  const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `Checked ${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(day.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })}`;
}

/**
 * What Mobius is asked by Check against sources: re-read each numbered source, fix what changed (citing the newer
 * source), say what it could not confirm, give the facts it wrote without one a source, and date the check.
 */
export function checkPrompt(file: string, today: string): string {
  return [
    `Check the attached Knowledge page (${file}) against its sources. Today is ${today}.`,
    'Its sources are numbered footnotes: [^1] after a fact, and a line `[^1]: <where it came from>` under the page. Re-read each one with the tool for it (mail.read or mail.search for mail, files.read for files and pages, calendar.list for events, web.read for web pages), and look for anything newer in my mail, notes and files.',
    '- Where a fact is out of date or wrong, correct it and cite the newer source as a new footnote.',
    '- Where a source no longer says it, or could not be read, mark the fact as [the fact](trust:unsure "why") instead of guessing.',
    '- Give every fact you can source a footnote; leave facts I wrote myself without one as they are.',
    '- Keep the front matter (and its info box facts in step with the text), and set `checked: ' + today + '` in it.',
    'Change the page with files.write, keeping everything else as it is, and tell me in a sentence or two what changed.',
  ].join('\n');
}

/** Where Mobius's drafted pages wait, in the wiki, until they are kept (moved to Pages) or discarded. */
export const DRAFTS = 'From Mobius';

/**
 * What Mobius is asked to draft pages: about the people, organisations, projects and places that keep coming up in the
 * person's mail, calendar, notes and docs and have no page yet (or the ones named), each with its info box and a
 * numbered source on every fact, into the drafts folder, where they wait to be kept.
 */
export function draftPrompt(today: string | null, have: readonly string[] | null, named: readonly string[] = []): string {
  const when = today ? ` Today is ${today}.` : '';
  return [
    named.length > 0
      ? `Draft Knowledge pages for: ${named.map((n) => `"${n}"`).join(', ')}.${when}`
      : `Draft up to three new Knowledge pages about the people, organisations, projects or places that keep coming up in my mail, calendar, notes and docs lately and have no page yet.${when}`,
    'Look with mail.search, calendar.list, contacts.search and search.everything; pick only what comes up several times or clearly matters, never someone mentioned once.',
    have === null ? 'First see which pages exist with files.list on wiki/ (drafts waiting in wiki/' + DRAFTS + '/ count too), and draft none of those.' : have.length > 0 ? `Pages that already exist (do not draft these): ${have.slice(0, 200).join(', ')}.` : 'There are no pages yet.',
    `Write each page with files.write to wiki/${DRAFTS}/<Name>.md as Markdown: front matter with kind (person, organisation, project, place, topic or thing), about: world and facts (indented \`Key: value\` lines: the info box), then \`# <Name>\`, two or three sentences on who or what it is and how it matters to me, a few short sections, and a numbered source on every fact: [^1] after it and a \`[^1]: <App> · <item> · <date>\` line at the end.`,
    'Link other pages as [Name](../Pages/Name.md). Only what my own things say: nothing guessed, and nothing from the web. Never put passwords, account numbers or health details in a page.',
    'If nothing qualifies, write nothing and say so. Otherwise tell me in a sentence which pages you drafted.',
  ].join('\n');
}

/** A Wikipedia article's address for a title, in English: spaces as underscores, the rest escaped. */
export function wikipediaUrl(title: string): string {
  const t = title.trim().replace(/\s+/g, '_');
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(t).replace(/%2F/g, '/')}`;
}

/**
 * What Mobius is asked to write a general-knowledge page from Wikipedia: read the article on demand (nothing is
 * downloaded ahead), keep it short, cite it on every fact and credit it under CC BY-SA, as the design asks. The page
 * is a draft under From Mobius, so it waits for Keep or Discard like every page Mobius writes.
 */
export function wikipediaPrompt(title: string, today: string): string {
  const url = wikipediaUrl(title);
  return [
    `Write a general-knowledge Knowledge page about "${title.trim()}" from Wikipedia. Today is ${today}.`,
    `Read the article with web.read at ${url} (if there is no such article, or it is about something else, write nothing and tell me in a sentence).`,
    `Write it with files.write to wiki/${DRAFTS}/${title.trim()}.md as Markdown: front matter with kind (person, organisation, project, place, topic or thing), about: general, checked: ${today}, and facts (indented \`Key: value\` lines: the info box, from the article's own infobox where it has one); then \`# ${title.trim()}\`, a short summary in your own words (three to six sentences), and at most three short sections.`,
    `Put a numbered source on every fact: [^1] after it and a \`[^1]: Wikipedia · ${title.trim()} · ${url}\` line at the end. Link pages that already exist as [Name](../Pages/Name.md).`,
    'End with the line: "Text from Wikipedia, under CC BY-SA 4.0. Changed and shortened." Nothing from my own things goes in a general page.',
  ].join('\n');
}
