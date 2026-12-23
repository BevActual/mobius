import { describe, expect, it } from 'vitest';
import type { Notebook } from '@mobius/shared';
import { GRAPH, dotSize, firstMention, graphGroups, linkMention, pageGraph, recentChanges, templateText, wikiFolders } from './knowledge-view';

describe('knowledge', () => {
  it('finds a page mentioned without a link, and links it in place', () => {
    const text = 'See [Sam Okafor](Sam%20Okafor.md) and `Veltro` code.\nWe buy cells from veltro each May.';
    expect(firstMention(text, 'Veltro')).toBe(text.indexOf('veltro'));
    expect(linkMention(text, 'Veltro', 'Pages/Plan.md', 'Pages/Veltro.md')).toBe('See [Sam Okafor](Sam%20Okafor.md) and `Veltro` code.\nWe buy cells from [veltro](Veltro.md) each May.');
    expect(firstMention('Sam Okafor is in [Sam Okafor](x.md)', 'Sam Okafor')).toBe(0);
    expect(firstMention('Veltronics is not it', 'Veltro')).toBe(-1);
    expect(firstMention('Hi', 'Hi')).toBe(-1);
    expect(linkMention('Read the Offsite plan', 'Offsite', 'Pages/A.md', 'Projects/Offsite.md')).toBe('Read the [Offsite](../Projects/Offsite.md) plan');
    expect(linkMention('nothing here', 'Offsite', 'Pages/A.md', 'Pages/Offsite.md')).toBeNull();
  });

  it('lists recent changes under their day, newest first', () => {
    const now = new Date(2026, 11, 6, 15);
    const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
    const books: Notebook[] = [{ name: 'Pages', pages: [{ path: 'Pages/A.md', title: 'A', modified: at(6, 9) }, { path: 'Pages/B.md', title: 'B', modified: at(5, 9) }, { path: 'Pages/C.md', title: 'C', modified: at(1, 9) }] }, { name: 'Projects', pages: [{ path: 'Projects/D.md', title: 'D', modified: at(6, 12) }] }];
    const r = recentChanges(books, now);
    expect(r.map((g) => [g.day, g.pages.map((p) => p.title)])).toEqual([['Today', ['D', 'A']], ['Yesterday', ['B']], ['Tuesday, Dec 1', ['C']]]);
  });

  it('lays out a graph of pages and links, the same each time', () => {
    const books: Notebook[] = [{ name: 'Pages', pages: [
      { path: 'Pages/A.md', title: 'A', modified: 1, links: ['Pages/B.md', 'Pages/C.md', 'Pages/Gone.md'] },
      { path: 'Pages/B.md', title: 'B', modified: 1, links: ['Pages/A.md'] },
      { path: 'Pages/C.md', title: 'C', modified: 1 },
      { path: 'Pages/D.md', title: 'D', modified: 1 },
    ] }];
    const g = pageGraph(books);
    expect(g.edges).toEqual([[0, 1], [0, 2]]);
    expect(g.nodes.map((n) => n.degree)).toEqual([2, 1, 1, 0]);
    for (const n of g.nodes) { expect(n.x).toBeGreaterThanOrEqual(0); expect(n.x).toBeLessThanOrEqual(1); expect(n.y).toBeGreaterThanOrEqual(0); expect(n.y).toBeLessThanOrEqual(1); }
    expect(pageGraph(books)).toEqual(g);
    // Linked pages end up nearer each other than the page with no links is to A.
    const d = (i: number, j: number) => Math.hypot(g.nodes[i]!.x - g.nodes[j]!.x, g.nodes[i]!.y - g.nodes[j]!.y);
    expect(d(0, 1)).toBeLessThan(d(0, 3));
    expect(pageGraph([]).nodes).toEqual([]);
  });

  it('gives pages that lead to one another a group, and leaves a page alone without one', () => {
    // Two triangles joined by one link, a pair, and a page alone.
    expect(graphGroups(9, [[0, 1], [1, 2], [0, 2], [3, 4], [4, 5], [3, 5], [2, 3], [6, 7]])).toEqual([0, 0, 0, 1, 1, 1, undefined, undefined, undefined]);
    expect(graphGroups(2, [])).toEqual([undefined, undefined]);
  });

  it('keeps every title clear of the other pages', () => {
    const names = Array.from({ length: 36 }, (_, i) => `Page number ${i}`);
    const g = pageGraph([{ name: 'Pages', pages: names.map((title, i) => ({ path: `Pages/${title}.md`, title, modified: 1, links: [`Pages/${names[(i * 7 + 1) % 36]}.md`, `Pages/${names[(i + 5) % 6]}.md`] })) }]);
    const box = g.nodes.map((n) => { const r = dotSize(n.degree), half = Math.max(r, n.title.length * GRAPH.words * 0.28); return { l: n.x * GRAPH.width - half, r: n.x * GRAPH.width + half, t: n.y * GRAPH.height - r, b: n.y * GRAPH.height + r + GRAPH.words }; });
    const over = box.flatMap((a, i) => box.slice(i + 1).filter((b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b));
    expect(over).toEqual([]);
    for (const b of box) { expect(b.l).toBeGreaterThanOrEqual(0); expect(b.r).toBeLessThanOrEqual(GRAPH.width); expect(b.t).toBeGreaterThanOrEqual(0); expect(b.b).toBeLessThanOrEqual(GRAPH.height); }
  });

  it('fills a template with the title and today', () => {
    const text = templateText('meeting', 'Kickoff', new Date(2026, 11, 6));
    expect(text.startsWith('# Kickoff\n\n**When:** 2026-12-06\n')).toBe(true);
    expect(templateText('blank', 'x', new Date())).toBe('');
    expect(templateText('nope', 'x', new Date())).toBe('');
  });
});

describe('Knowledge in the Notes list', () => {
  const pg = (path: string) => ({ path, title: path.split('/')[1]!.replace('.md', ''), modified: 1 });
  it('lists Pages first, leaves drafts and empty sections out, and puts a project’s page in the notebook of its name', () => {
    const sections = [
      { name: 'Team', pages: [pg('Team/Rota.md')] }, { name: 'From Mobius', pages: [pg('From Mobius/Veltro.md')] }, { name: 'Empty', pages: [] },
      { name: 'Projects', pages: [pg('Projects/Kestrel.md'), pg('Projects/Lisbon.md')] }, { name: 'Pages', pages: [pg('Pages/Garden.md')] },
    ];
    expect(wikiFolders(sections, ['kestrel', 'Home']).map((f) => [f.name, f.pages.map((p) => p.as ?? p.title)])).toEqual([
      ['Pages', ['Garden']], ['kestrel', ['Memory']], ['Projects', ['Lisbon']], ['Team', ['Rota']],
    ]);
    // With no notebook of that name it stays under Projects, under its own name.
    expect(wikiFolders(sections, []).find((f) => f.name === 'Projects')?.pages.map((p) => p.as ?? p.title)).toEqual(['Kestrel', 'Lisbon']);
  });
});
