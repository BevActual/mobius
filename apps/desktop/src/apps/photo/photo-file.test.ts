import { afterEach, describe, expect, it, vi } from 'vitest';
import { editedPhoto } from './photo-file';

afterEach(() => vi.unstubAllGlobals());

// Drawing needs a real canvas: a photo with edits is tried in e2e/apps/photo/photo.spec.ts.
describe('a photo for another app', () => {
  it('with no edits is its own file, byte for byte', async () => {
    const read = vi.fn(async () => ({ dataUrl: `data:image/png;base64,${btoa('the picture')}`, edits: null, editsModified: null }));
    vi.stubGlobal('window', { mobius: { photos: { read } } });
    const file = await editedPhoto('Lisbon/coast.png');
    expect([file.name, file.type, await file.text()]).toEqual(['coast.png', 'image/png', 'the picture']);
  });
  it('that cannot be read says why', async () => {
    vi.stubGlobal('window', { mobius: { photos: { read: async () => ({ ok: false, message: 'that photo is not there' }) } } });
    await expect(editedPhoto('Lisbon/gone.png')).rejects.toThrow('that photo is not there');
  });
});
