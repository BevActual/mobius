import { describe, expect, it } from 'vitest';
import { isLockedNote, lockedTitle, makeKey, seal, sealedOf, unseal, unsealWith } from './note-lock';

describe('a locked note', () => {
  it('keeps its title in the open and its words sealed, opened only with its password', async () => {
    const key = await makeKey('correct horse', undefined, 100_000);
    const md = '# Diary\n\nThe secret is ==here==.\n';
    const locked = await seal(md, key);
    expect(isLockedNote(locked)).toBe(true);
    expect(lockedTitle(locked)).toBe('Diary');
    expect(locked).not.toContain('secret');
    expect(locked.startsWith('# Diary\n\n<!-- mobius-locked: {')).toBe(true);
    expect(await unseal(locked, 'wrong')).toBeNull();
    expect((await unseal(locked, 'correct horse'))?.markdown).toBe(md);
    // Sealed again with the same key, a fresh IV each time; the key opens it without being made again.
    const again = await seal(md, key);
    expect(again).not.toBe(locked);
    expect(await unsealWith(again, key)).toBe(md);
  });
  it('a long note seals and opens whole', async () => {
    const key = await makeKey('pw', undefined, 100_000);
    const md = `# Long\n\n${'word '.repeat(60_000)}\n`;
    expect(await unsealWith(await seal(md, key), key)).toBe(md);
  });
  it('a damaged or foreign line is not a locked note it can open', () => {
    expect(sealedOf('# A\n\n<!-- mobius-locked: {"v":2} -->')).toBeNull();
    expect(isLockedNote('# A\n\nplain')).toBe(false);
  });
});
