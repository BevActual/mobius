import { describe, expect, it } from 'vitest';
import { placeIn, sameUrl } from './web-link';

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
