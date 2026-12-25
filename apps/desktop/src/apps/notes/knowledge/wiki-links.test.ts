import { describe, expect, it } from 'vitest';
import type { Notebook } from '@mobius/shared';
import { fileNameFor, missingLinks, pageExists, titleOfPath, typedWikiLink, wantedPages, wikiLink, wikiTarget } from './wiki-links';

const BOOKS: Notebook[] = [
  { name: 'Pages', pages: [
    { path: 'Pages/Sam Okafor.md', title: 'Sam Okafor', modified: 1, links: ['Pages/Veltro.md', 'Pages/Cell quote.md'] },
    { path: 'Pages/Onboarding.md', title: 'Onboarding', modified: 2, links: ['Pages/Veltro.md', 'Pages/Sam Okafor.md'] },
  ] },
  { name: 'Projects', pages: [{ path: 'Projects/Kestrel.md', title: 'Kestrel', modified: 3, links: ['Pages/Veltro.md'] }] },
];

describe('wiki links', () => {
  it('names files as the host does', () => {
    expect(fileNameFor('  Sam:  Okafor? ')).toBe('Sam Okafor');
    expect(fileNameFor('con')).toBe('Untitled con');
    expect(fileNameFor('...')).toBe('Untitled');
    expect(fileNameFor('x'.repeat(100)).length).toBe(80);
  });

  it('points [[Name]] at the page of that name, or at a page to write', () => {
    expect(wikiTarget(BOOKS, 'kestrel')).toBe('Projects/Kestrel.md');
    expect(wikiTarget(BOOKS, 'Battery cells')).toBe('Pages/Battery cells.md');
    expect(wikiLink(BOOKS, 'Battery cells', 'Pages/Sam Okafor.md')).toEqual({ text: 'Battery cells', href: 'Battery%20cells.md' });
    expect(wikiLink(BOOKS, 'Kestrel', 'Pages/Sam Okafor.md').href).toBe('../Projects/Kestrel.md');
    expect(typedWikiLink('See [[Battery cells]')).toBe('Battery cells');
    expect(typedWikiLink('See [[]')).toBeNull();
    expect(typedWikiLink('See [Battery]')).toBeNull();
  });

  it('lists wanted pages, most wanted first', () => {
    expect(pageExists(BOOKS, 'Pages/Veltro.md')).toBe(false);
    expect(titleOfPath('Pages/Cell quote.md')).toBe('Cell quote');
    expect(wantedPages(BOOKS)).toEqual([
      { path: 'Pages/Veltro.md', title: 'Veltro', from: [{ path: 'Pages/Sam Okafor.md', title: 'Sam Okafor' }, { path: 'Pages/Onboarding.md', title: 'Onboarding' }, { path: 'Projects/Kestrel.md', title: 'Kestrel' }] },
      { path: 'Pages/Cell quote.md', title: 'Cell quote', from: [{ path: 'Pages/Sam Okafor.md', title: 'Sam Okafor' }] },
    ]);
  });

  it('finds the links in a page to pages not written yet', () => {
    const text = '# Sam\n\nAt [Veltro](Veltro.md), on [Kestrel](../Projects/Kestrel.md), see [site](https://x.example) and `[code](Nope.md)` and ![pic](Pic.md) and [Veltro again](Veltro.md).\n';
    expect(missingLinks(text, 'Pages/Sam Okafor.md', BOOKS)).toEqual(['Veltro.md']);
  });
});
