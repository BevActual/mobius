import { describe, expect, it, vi } from 'vitest';
import { focusAfterKeyUp, isTerminalReply, newPart, splitAnswered, sessionTitle, shellName } from './terminal-shell';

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
  it('closing find with Esc gives the terminal the keys only once Esc is up, so no ESC reaches the shell', () => {
    vi.useFakeTimers();
    const listeners = new Set<(e: { key: string }) => void>();
    const target = { addEventListener: (_t: 'keyup', fn: (e: { key: string }) => void) => { listeners.add(fn); }, removeEventListener: (_t: 'keyup', fn: (e: { key: string }) => void) => { listeners.delete(fn); } };
    const focus = vi.fn();
    focusAfterKeyUp(target, 'Escape', focus);
    expect(focus).not.toHaveBeenCalled();
    listeners.forEach((fn) => fn({ key: 'Shift' }));
    expect(focus).not.toHaveBeenCalled();
    [...listeners].forEach((fn) => fn({ key: 'Escape' }));
    expect(focus).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(focus).toHaveBeenCalledTimes(1);
    // No key-up seen (the window lost focus): the terminal still gets the keys back.
    const later = vi.fn();
    focusAfterKeyUp(target, 'Escape', later, 500);
    vi.advanceTimersByTime(500);
    expect(later).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
  it('tells the terminal\'s own answers from keys, so old questions drawn again get no answer', () => {
    expect(isTerminalReply('\x1b[1;1R')).toBe(true);
    expect(isTerminalReply('\x1b[?1;2c')).toBe(true);
    expect(isTerminalReply('\x1b[>0;276;0c')).toBe(true);
    expect(isTerminalReply('\x1b[0n')).toBe(true);
    expect(isTerminalReply('\x1b]11;rgb:0000/0000/0000\x1b\\')).toBe(true);
    expect(isTerminalReply('e')).toBe(false);
    expect(isTerminalReply('\x1b[A')).toBe(false);
    expect(isTerminalReply('\x1b[I')).toBe(false);
    expect(isTerminalReply('\r')).toBe(false);
  });
  it('splits a backlog where its questions were last answered, never inside a letter', () => {
    // Nothing typed yet: ConPTY's first question is still waiting, so all of it is fresh.
    expect(splitAnswered('\x1b[6nPS> ', 8, 0)).toEqual({ old: '', fresh: '\x1b[6nPS> ' });
    // Typed after all of it: drawing it again answers nothing.
    expect(splitAnswered('\x1b[6nPS> ', 8, 8)).toEqual({ old: '\x1b[6nPS> ', fresh: '' });
    // A backlog that lost its start (kept only the last part): offsets count from the start of all output.
    expect(splitAnswered('abcdef', 106, 103)).toEqual({ old: 'abc', fresh: 'def' });
    expect(splitAnswered('abc', 103, 50)).toEqual({ old: '', fresh: 'abc' });
    // 'é' is two bytes: a cut inside it moves past it.
    expect(splitAnswered('aéb', 4, 2)).toEqual({ old: 'aé', fresh: 'b' });
  });
});
