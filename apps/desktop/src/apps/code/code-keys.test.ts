import { describe, expect, it } from 'vitest';
import { chordOf, mapChord, normalChord } from './code-keys';

const press = (key: string, code: string, m: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean } = {}) => ({ key, code, ctrlKey: !!m.ctrl, metaKey: !!m.meta, shiftKey: !!m.shift, altKey: !!m.alt });

describe('the editor\'s keys', () => {
  it('writes a key press the same way on each system', () => {
    expect(chordOf(press('K', 'KeyK', { ctrl: true, shift: true }), false)).toBe('Mod+Shift+K');
    expect(chordOf(press('k', 'KeyK', { meta: true, shift: true }), true)).toBe('Mod+Shift+K');
    expect(chordOf(press('{', 'BracketLeft', { ctrl: true, shift: true }), false)).toBe('Mod+Shift+[');
    expect(chordOf(press('F12', 'F12'), false)).toBe('F12');
    expect(chordOf(press('Shift', 'ShiftLeft', { shift: true }), false)).toBeNull();
    expect(normalChord('shift+mod+k')).toBe('Mod+Shift+K');
  });

  it('turns new keys into the command\'s usual ones, and the usual ones into nothing', () => {
    const map = { deleteLine: 'Mod+E', save: 'Mod+Shift+S' };
    expect(mapChord('Mod+E', map)).toBe('Mod+Shift+K');
    expect(mapChord('Mod+Shift+K', map)).toBeNull();
    expect(mapChord('Mod+Shift+S', map)).toBe('Mod+S');
    expect(mapChord('Mod+S', map)).toBeNull();
    expect(mapChord('Mod+F', map)).toBe('Mod+F');
    // Given another command's usual keys, those keys now mean the new command.
    expect(mapChord('Mod+F', { replace: 'Mod+F' })).toBe('Mod+H');
  });
});
