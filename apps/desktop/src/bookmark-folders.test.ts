import { describe, expect, it } from 'vitest';
import type { BookmarkEntry } from '@mobius/shared';
import { BAR, allFolders, barShown, cleanFolder, folderLabel, folderName, folderTree, foldersIn, pagesIn, parentOf } from './bookmark-folders';

const page = (url: string, folder: string | undefined, order = 0, added = 1): BookmarkEntry => ({ url, title: url, added, ...(folder ? { folder } : {}), ...(order ? { order } : {}) });

describe('bookmark folders', () => {
  const entries = [page('a', BAR, 2), page('b', BAR, 1), page('c', `${BAR}/Work`), page('d', undefined), page('e', 'Recipes/Soup')];
  it('reads names, parents and labels', () => {
    expect(folderName(`${BAR}/Work`)).toBe('Work');
    expect(folderName('')).toBe('Other bookmarks');
    expect(parentOf(`${BAR}/Work`)).toBe(BAR);
    expect(parentOf(BAR)).toBe('');
    expect(folderLabel('Recipes/Soup')).toBe('Recipes › Soup');
    expect(cleanFolder(' Work / / Q1 ')).toBe('Work/Q1');
  });
  it('lists folders with the bar first, and pages in their order', () => {
    expect(allFolders(entries)).toEqual([BAR, `${BAR}/Work`, 'Recipes', 'Recipes/Soup']);
    expect(allFolders([], ['New'])).toEqual([BAR, 'New']);
    expect(foldersIn(allFolders(entries), '')).toEqual([BAR, 'Recipes']);
    expect(pagesIn(entries, BAR).map((e) => e.url)).toEqual(['b', 'a']);
    expect(pagesIn(entries, '').map((e) => e.url)).toEqual(['d']);
    expect(folderTree(entries, allFolders(entries), BAR).map((x) => (x.kind === 'page' ? x.page.url : x.path))).toEqual([`${BAR}/Work`, 'c', 'b', 'a']);
  });
  it('shows the bar when chosen, else when it holds something', () => {
    expect(barShown(null, entries)).toBe(true);
    expect(barShown(null, [page('d', undefined)])).toBe(false);
    expect(barShown(false, entries)).toBe(false);
    expect(barShown(true, [])).toBe(true);
  });
});
