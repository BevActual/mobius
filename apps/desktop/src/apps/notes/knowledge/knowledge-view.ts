import type { ReactNode } from 'react';
import type { Notebook, NotePage } from '@mobius/shared';
import type { GuestFolder } from '../../../common/people/guest-pages';
import { linkTo } from '../../../common/pages/note-links';
import { DRAFTS, newHead, writeHead } from './knowledge-page';

/** Every page of the wiki with its folder. */
const allPages = (notebooks: readonly Notebook[]) => notebooks.flatMap((nb) => nb.pages.map((pg) => ({ ...pg, notebook: nb.name })));

/**
 * Knowledge's sections as Notes lists them: Pages first, each with its pages, Mobius's drafts left out (they wait below).
 * A project's page goes in the notebook named like the project, as Memory, and stays under Projects when there is none.
 */
export function wikiFolders(sections: readonly Notebook[], notebooks: readonly string[], mark?: ReactNode): GuestFolder[] {
  const named = new Map(notebooks.map((n) => [n.trim().toLowerCase(), n]));
  const out: GuestFolder[] = [];
  const order = ['Pages', 'Projects', 'Shared'];
  const rank = (name: string) => { const i = order.indexOf(name); return i < 0 ? order.length : i; };
  for (const nb of [...sections].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name))) {
    if (nb.name === DRAFTS || nb.pages.length === 0) continue;
    const homed = nb.name === 'Projects' ? nb.pages.filter((pg) => named.has(pg.title.trim().toLowerCase())) : [];
    for (const pg of homed) out.push({ name: named.get(pg.title.trim().toLowerCase())!, pages: [{ ...pg, as: 'Memory', mark }] });
    const rest = homed.length ? nb.pages.filter((pg) => !homed.includes(pg)) : nb.pages;
    if (rest.length > 0) out.push({ name: nb.name, pages: rest });
  }
  return out;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Where `title` is mentioned in `text` as a whole word, outside a link, a heading's #s and code: the index of the first
 * such mention, or -1. Ignores case, as Obsidian's unlinked mentions do.
 */
export function firstMention(text: string, title: string): number {
  const t = title.trim();
  if (t.length < 3) return -1;
  // Spans that do not count: links `[..](..)`, autolinks `<..>`, inline code and fenced blocks.
  const skip: [number, number][] = [];
  for (const re of [/\[[^\]]*\]\([^)]*\)/g, /<[^>\s]+>/g, /`[^`\n]*`/g, /```[\s\S]*?```/g]) for (const m of text.matchAll(re)) skip.push([m.index, m.index + m[0].length]);
  const word = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escapeRe(t)})(?=$|[^\\p{L}\\p{N}_])`, 'giu');
  for (const m of text.matchAll(word)) {
    const at = m.index + m[1]!.length;
    if (!skip.some(([a, b]) => at >= a && at < b)) return at;
  }
  return -1;
}

/** The text with its first unlinked mention of the page made a link to it (kept as written), or null when there is none. */
export function linkMention(text: string, title: string, from: string, to: string): string | null {
  const at = firstMention(text, title);
  if (at < 0) return null;
  const said = text.slice(at, at + title.trim().length);
  return `${text.slice(0, at)}[${said}](${linkTo(from, to)})${text.slice(at + said.length)}`;
}

/** Wikipedia's Recent changes: pages by when they last changed, newest first, under Today, Yesterday, then each day. */
export function recentChanges(notebooks: readonly Notebook[], now: Date, max = 60): { day: string; pages: (NotePage & { notebook: string })[] }[] {
  const pages = allPages(notebooks).sort((a, b) => b.modified - a.modified).slice(0, max);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const label = (ms: number) => {
    const d = new Date(ms);
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    if (day === today) return 'Today';
    if (day === today - 86_400_000) return 'Yesterday';
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  };
  const out: { day: string; pages: (NotePage & { notebook: string })[] }[] = [];
  for (const pg of pages) {
    const day = label(pg.modified);
    const last = out.at(-1);
    if (last?.day === day) last.pages.push(pg); else out.push({ day, pages: [pg] });
  }
  return out;
}

/** A node of the graph: a page, where it sits (0 to 1 each way), how many links it has, and which group of pages it
 *  belongs with (0 for the largest; none for a page alone or in a pair). */
export interface GraphNode { path: string; title: string; notebook: string; x: number; y: number; degree: number; group?: number }
export interface Graph { nodes: GraphNode[]; edges: [number, number][] }

/** How the graph is drawn, in the picture's own units: its size, a dot's radius and the size of its words. */
export const GRAPH = { width: 1000, height: 700, words: 15 };
export const dotSize = (degree: number): number => 5 + Math.min(10, Math.sqrt(degree) * 3);

/** Which pages belong together: groups join, best first, for as long as that leaves more links inside groups than
 *  chance would (modularity, as Clauset, Newman and Moore's). The largest comes first; small ones have no number. */
export function graphGroups(n: number, edges: readonly [number, number][]): (number | undefined)[] {
  const of = Array.from({ length: n }, (_, i) => i);
  const weight = Array.from({ length: n }, () => 0);
  const between = Array.from({ length: n }, () => new Map<number, number>());
  for (const [a, b] of edges) {
    weight[a]!++; weight[b]!++;
    between[a]!.set(b, (between[a]!.get(b) ?? 0) + 1);
    between[b]!.set(a, (between[b]!.get(a) ?? 0) + 1);
  }
  const m = edges.length;
  for (;;) {
    let best = 1e-9, from = -1, into = -1;
    between.forEach((near, a) => near.forEach((links, b) => {
      if (a > b) return;
      const gain = links / m - (weight[a]! * weight[b]!) / (2 * m * m);
      if (gain > best) { best = gain; into = a; from = b; }
    }));
    if (from < 0) break;
    for (let i = 0; i < n; i++) if (of[i] === from) of[i] = into;
    weight[into]! += weight[from]!;
    between[from]!.forEach((links, c) => {
      between[c]!.delete(from);
      if (c === into) return;
      between[into]!.set(c, (between[into]!.get(c) ?? 0) + links);
      between[c]!.set(into, between[into]!.get(c)!);
    });
    between[from]!.clear();
  }
  const size = new Map<number, number>();
  for (const g of of) size.set(g, (size.get(g) ?? 0) + 1);
  const order = [...size].filter(([, count]) => count > 2).sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([g]) => g);
  return of.map((g) => { const at = order.indexOf(g); return at < 0 ? undefined : at; });
}

/** Moves pages apart until no title lies on another page's dot or title, as far as the picture has room. */
function spread(nodes: GraphNode[]): void {
  const { width: W, height: H, words } = GRAPH;
  const at = nodes.map((n) => {
    const r = dotSize(n.degree);
    return { x: n.x * W, y: n.y * H, half: Math.max(r, n.title.length * words * 0.28) + 4, up: r + 3, down: r + words + 6 };
  });
  for (let round = 0; round < 120; round++) {
    let moved = false;
    for (let a = 0; a < at.length; a++) for (let b = a + 1; b < at.length; b++) {
      const A = at[a]!, B = at[b]!;
      const x = A.half + B.half - Math.abs(A.x - B.x);
      const y = A.y <= B.y ? A.y + A.down - (B.y - B.up) : B.y + B.down - (A.y - A.up);
      if (x <= 0 || y <= 0) continue;
      moved = true;
      // Whichever way is shorter, each page half of it.
      if (y <= x) { const d = (A.y <= B.y ? -y : y) / 2; A.y += d; B.y -= d; }
      else { const d = (A.x <= B.x ? -x : x) / 2; A.x += d; B.x -= d; }
    }
    for (const p of at) { p.x = Math.min(W - p.half, Math.max(p.half, p.x)); p.y = Math.min(H - p.down, Math.max(p.up, p.y)); }
    if (!moved) break;
  }
  nodes.forEach((n, i) => { n.x = at[i]!.x / W; n.y = at[i]!.y / H; });
}

/**
 * Obsidian's graph: every page a dot, every link a line. Laid out by a small force simulation (linked pages pull
 * together, all push apart) that starts from a circle, so the same pages always give the same picture.
 */
export function pageGraph(notebooks: readonly Notebook[], steps = 300): Graph {
  const pages = allPages(notebooks);
  const index = new Map(pages.map((p, i) => [p.path, i]));
  const seen = new Set<string>();
  const edges: [number, number][] = [];
  pages.forEach((p, i) => {
    for (const to of p.links ?? []) {
      const j = index.get(to);
      if (j === undefined || j === i) continue;
      const key = i < j ? `${i}:${j}` : `${j}:${i}`;
      if (!seen.has(key)) { seen.add(key); edges.push([i, j]); }
    }
  });
  const n = pages.length;
  const pos = pages.map((_, i) => ({ x: 0.5 + 0.35 * Math.cos((2 * Math.PI * i) / Math.max(1, n)), y: 0.5 + 0.35 * Math.sin((2 * Math.PI * i) / Math.max(1, n)) }));
  const k = Math.sqrt(1 / Math.max(1, n)) * 0.6;
  for (let step = 0; step < steps && n > 1; step++) {
    const heat = 0.08 * (1 - step / steps);
    const move = pos.map(() => ({ x: 0, y: 0 }));
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      const dx = pos[a]!.x - pos[b]!.x, dy = pos[a]!.y - pos[b]!.y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const f = (k * k) / d;
      move[a]!.x += (dx / d) * f; move[a]!.y += (dy / d) * f;
      move[b]!.x -= (dx / d) * f; move[b]!.y -= (dy / d) * f;
    }
    for (const [a, b] of edges) {
      const dx = pos[a]!.x - pos[b]!.x, dy = pos[a]!.y - pos[b]!.y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const f = (d * d) / k;
      move[a]!.x -= (dx / d) * f; move[a]!.y -= (dy / d) * f;
      move[b]!.x += (dx / d) * f; move[b]!.y += (dy / d) * f;
    }
    // A gentle pull to the middle keeps pages without links on the page.
    pos.forEach((p, i) => {
      const m = move[i]!;
      m.x += (0.5 - p.x) * 0.05; m.y += (0.5 - p.y) * 0.05;
      const len = Math.hypot(m.x, m.y);
      if (len > 0) { p.x += (m.x / len) * Math.min(len, heat); p.y += (m.y / len) * Math.min(len, heat); }
    });
  }
  // Fitted into the square with a margin.
  const xs = pos.map((p) => p.x), ys = pos.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const fit = (v: number, lo: number, hi: number) => (hi - lo < 1e-6 ? 0.5 : 0.08 + ((v - lo) / (hi - lo)) * 0.84);
  const degree = pages.map(() => 0);
  for (const [a, b] of edges) { degree[a]!++; degree[b]!++; }
  const groups = graphGroups(n, edges);
  const nodes: GraphNode[] = pages.map((p, i) => ({ path: p.path, title: p.title, notebook: p.notebook, x: fit(pos[i]!.x, x0, x1), y: fit(pos[i]!.y, y0, y1), degree: degree[i]!, ...(groups[i] === undefined ? {} : { group: groups[i] }) }));
  spread(nodes);
  return { nodes, edges };
}

/** Starting pages, as Notion's wiki templates: what a new page of each kind holds. `{title}` is the page's title. */
export const PAGE_TEMPLATES: readonly { id: string; name: string; body: string }[] = [
  { id: 'blank', name: 'Blank', body: '' },
  // Pages about one thing start with their kind's info box (knowledge-page.ts), waiting to be filled in.
  { id: 'person', name: 'Person', body: `${writeHead(newHead('person'))}# {title}\n\nWho they are, in a sentence.\n\n## How we know each other\n\n\n## Things to remember\n\n- \n` },
  { id: 'organisation', name: 'Organization', body: `${writeHead(newHead('organisation'))}# {title}\n\nWhat it is, in a sentence.\n\n## Work with us\n\n- \n\n## People there\n\n- \n` },
  { id: 'place', name: 'Place', body: `${writeHead(newHead('place'))}# {title}\n\nWhat it is and why it matters.\n\n## Getting there\n\n\n## Notes\n\n- \n` },
  { id: 'topic', name: 'Topic', body: `${writeHead(newHead('topic'))}# {title}\n\nWhat it is, in two or three sentences.\n\n## How it works\n\n\n## Why it matters to me\n\n\n## Read more\n\n- \n` },
  { id: 'meeting', name: 'Meeting notes', body: '# {title}\n\n**When:** {today}\n**Who:** \n\n## Agenda\n\n- \n\n## Notes\n\n- \n\n## Decisions\n\n- \n\n## Next steps\n\n- [ ] \n' },
  { id: 'howto', name: 'How-to', body: '# {title}\n\nWhat this is for, in one line.\n\n## Before you start\n\n- \n\n## Steps\n\n1. \n2. \n3. \n\n## If it goes wrong\n\n- \n' },
  { id: 'decision', name: 'Decision', body: '# {title}\n\n**Decided:** {today}\n**Status:** Proposed\n\n## The question\n\n\n## Options\n\n1. \n2. \n\n## What we chose, and why\n\n\n## What follows from it\n\n- \n' },
];
/** A template's text for a page: its title and today's day filled in. */
export function templateText(id: string, title: string, now: Date): string {
  const t = PAGE_TEMPLATES.find((x) => x.id === id);
  if (!t || !t.body) return '';
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return t.body.replace(/\{title\}/g, title).replace(/\{today\}/g, day);
}
