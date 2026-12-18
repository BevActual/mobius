import { describe, expect, it } from 'vitest';
import { newPart, sessionTitle, shellName } from './terminal-shell';

describe('real terminals', () => {
  it('names shells and tabs as people know them', () => {
    expect(shellName('C:\\Program Files\\PowerShell\\7\\pwsh.exe')).toBe('PowerShell');
    expect(shellName('cmd.exe')).toBe('Command Prompt');
    expect(shellName('/bin/zsh')).toBe('zsh');
    expect(sessionTitle({ shell: '/bin/bash', cwd: 'notes/' })).toBe('bash · notes');
    expect(sessionTitle({ shell: '/bin/bash', cwd: '' })).toBe('bash · Workspace');
  });
  it('draws only what is past what was drawn, counted in bytes, never half a letter', () => {
    expect(newPart({ data: 'hello', end: 5 }, 5)).toBe('');
    expect(newPart({ data: 'hello', end: 10 }, 5)).toBe('hello');
    expect(newPart({ data: 'hello', end: 10 }, 7)).toBe('llo');
    // "é" is two bytes: drawn up to its middle, the letter is not drawn again in half.
    expect(newPart({ data: 'aéb', end: 4 }, 2)).toBe('b');
    expect(newPart({ data: 'aéb', end: 4 }, 1)).toBe('éb');
  });
});
