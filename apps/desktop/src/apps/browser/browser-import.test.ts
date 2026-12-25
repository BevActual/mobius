import { describe, expect, it } from 'vitest';
import { bringSearch, openBroughtTabs } from './browser-import';
import { searchUrl, type FallbackSettings } from '../../launcher/launcher-fallbacks';

const base: FallbackSettings = { choices: [], engine: 'duckduckgo' };

describe('bringing search over from another browser', () => {
  it('keeps one of Mobius’s engines when the other browser used the same site', () => {
    const got = bringSearch([{ name: 'Kagi', keyword: 'k', url: 'https://kagi.com/search?q={query}', default: true }], base, []);
    expect(got.settings.engine).toBe('kagi');
    expect(got.settings.custom).toBeUndefined();
    expect(got.engine).toBe('Kagi');
  });

  it('keeps the person’s own engine when Mobius has no such one, and searches with it', () => {
    const got = bringSearch([{ name: 'Startpage', keyword: 'sp', url: 'https://www.startpage.com/do/search?q={query}', default: true }], base, []);
    expect(got.settings).toMatchObject({ engine: 'custom', custom: { label: 'Startpage', url: 'https://www.startpage.com/do/search?q={query}' } });
    expect(searchUrl(got.settings, 'red fox')).toBe('https://www.startpage.com/do/search?q=red%20fox');
  });

  it('makes quicklinks of site searches with a keyword, once each', () => {
    const engines = [
      { name: 'YouTube', keyword: 'yt', url: 'https://www.youtube.com/results?search_query={query}', default: false },
      { name: 'Wikipedia', keyword: 'w', url: 'https://en.wikipedia.org/wiki/Special:Search/{query}', default: false },
      { name: 'No keyword', keyword: '', url: 'https://nokey.example/?q={query}', default: false },
      { name: 'Bing', keyword: 'bing.com', url: 'https://www.bing.com/search?q={query}', default: false },
      { name: 'Broken', keyword: 'b', url: 'javascript:{query}', default: false },
    ];
    const kept = [{ id: 'mine', name: 'My wiki', url: 'https://en.wikipedia.org/wiki/Special:Search/{query}' }];
    const got = bringSearch(engines, base, kept);
    expect(got.settings.engine).toBe('duckduckgo');
    expect(got.engine).toBeNull();
    expect(got.added).toBe(1);
    expect(got.links.map((l) => l.name)).toEqual(['My wiki', 'YouTube']);
  });

  it('opens the tabs in order and pins the pinned ones', async () => {
    const opened: string[] = [];
    const pinned: string[] = [];
    const browser = { open: async (url?: string) => { opened.push(url ?? ''); return `t${opened.length}`; }, pin: (id: string) => { pinned.push(id); } };
    const n = await openBroughtTabs([
      { url: 'https://pin.example/', title: 'P', pinned: true, window: 0 },
      { url: 'https://a.example/', title: 'A', pinned: false, window: 0 },
      { url: 'file:///C:/secret.txt', title: 'F', pinned: false, window: 0 },
    ], browser);
    expect(n).toBe(2);
    expect(opened).toEqual(['https://pin.example/', 'https://a.example/']);
    expect(pinned).toEqual(['t1']);
  });
});
