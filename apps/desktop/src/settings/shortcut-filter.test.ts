import { describe, expect, it } from 'vitest';
import { shortcutMatches } from './sections';

describe('the Keyboard filter', () => {
  it('finds a shortcut by its name or its keys, in any case, every word', () => {
    expect(shortcutMatches('', 'Close tab', 'Ctrl+W')).toBe(true);
    expect(shortcutMatches('tab', 'Close tab', 'Ctrl+W')).toBe(true);
    expect(shortcutMatches('CLOSE', 'Close tab', 'Ctrl+W')).toBe(true);
    expect(shortcutMatches('ctrl+w', 'Close tab', 'Ctrl+W')).toBe(true);
    expect(shortcutMatches('ctrl w', 'Close tab', 'Ctrl+W')).toBe(true);
    expect(shortcutMatches('close k', 'Close tab', 'Ctrl+W')).toBe(false);
    expect(shortcutMatches('launcher', 'Close tab', 'Ctrl+W')).toBe(false);
  });
});
