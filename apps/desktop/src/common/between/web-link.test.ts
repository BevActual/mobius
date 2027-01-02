import { afterEach, describe, expect, it, vi } from 'vitest';
import { openPage, placeIn, sameUrl } from './web-link';

describe('sameUrl', () => {
  it('treats a trailing slash or a #part as the same page', () => {
    expect(sameUrl('https://veltro.example/', 'https://veltro.example')).toBe(true);
    expect(sameUrl('https://veltro.example/packs#price', 'https://veltro.example/packs')).toBe(true);
    expect(sameUrl('https://veltro.example/packs', 'https://ardent.example/packs')).toBe(false);
  });
});

describe('placeIn', () => {
  it('is the tab’s own address with the link’s place, and nothing for a link to the whole page', () => {
    expect(placeIn('https://veltro.example/packs/#top', 'https://veltro.example/packs#:~:text=60%20kWh')).toBe('https://veltro.example/packs/#:~:text=60%20kWh');
    expect(placeIn('https://veltro.example/packs', 'https://veltro.example/packs')).toBeNull();
    expect(placeIn('https://veltro.example/packs', 'https://veltro.example/packs#')).toBeNull();
  });
});

describe('openPage', () => {
  afterEach(() => vi.unstubAllGlobals());
  const pressed = async (url: string, tabs: { id: string; url: string }[] | null) => {
    const calls: unknown[][] = [], note = (name: string) => (...args: unknown[]) => { calls.push([name, ...args]); return Promise.resolve(null); };
    vi.stubGlobal('window', { mobius: { browser: { open: note('open'), activate: note('activate'), navigate: note('navigate'), getState: () => (tabs ? Promise.resolve({ tabs }) : Promise.reject(new Error('gone'))) } } });
    await openPage(url);
    return calls;
  };
  it('goes to the tab the page is open in, at the words, and opens no second one', async () => {
    const tabs = [{ id: 'a', url: 'https://other.example/' }, { id: 'b', url: 'https://veltro.example/packs/' }];
    expect(await pressed('https://veltro.example/packs#:~:text=60', tabs)).toEqual([['activate', 'b'], ['navigate', 'b', 'https://veltro.example/packs/#:~:text=60']]);
    expect(await pressed('https://veltro.example/packs', tabs)).toEqual([['activate', 'b']]);
  });
  it('opens one that is not open, also when the tabs can not be read', async () => {
    expect(await pressed('https://new.example/', [])).toEqual([['open', 'https://new.example/']]);
    expect(await pressed('https://new.example/', null)).toEqual([['open', 'https://new.example/']]);
  });
});
