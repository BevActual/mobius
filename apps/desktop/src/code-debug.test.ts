import { describe, expect, it } from 'vitest';
import { addOutput, canDebug, forHost, stopReason, stoppedLine, toggled } from './code-debug';

const stop = { reason: 'breakpoint', thread: 1, scopes: [], frames: [{ id: 3, name: 'add', path: 'app.py', line: 3, column: 1 }, { id: 4, name: '<module>', path: 'app.py', line: 5, column: 1 }] };

describe('debugging', () => {
  it('sets and clears breakpoints, and hands them over with lines from 1', () => {
    expect(toggled([], 4)).toEqual([4]);
    expect(toggled([9, 2], 5)).toEqual([2, 5, 9]);
    expect(toggled([2, 5], 5)).toEqual([2]);
    expect(forHost(new Map([['app.py', [2, 4]], ['empty.py', []]]))).toEqual({ 'app.py': [3, 5] });
  });

  it('shows where the program stopped, in the frame looked at', () => {
    expect(stoppedLine(stop, 0, 'app.py')).toBe(2);
    expect(stoppedLine(stop, 1, 'app.py')).toBe(4);
    expect(stoppedLine(stop, 0, 'other.py')).toBeNull();
    expect(stoppedLine(null, 0, 'app.py')).toBeNull();
    expect(stopReason(stop)).toBe('Stopped at a breakpoint in add, app.py line 3');
    expect(stopReason({ ...stop, reason: 'exception', description: 'ZeroDivisionError' })).toBe('Stopped on an error: ZeroDivisionError in add, app.py line 3');
  });

  it('joins printed text until its line ends', () => {
    let lines = addOutput([], 'out', 'tot');
    lines = addOutput(lines, 'out', 'al 5\n');
    lines = addOutput(lines, 'out', 'next');
    lines = addOutput(lines, 'ask', 'total');
    expect(lines).toEqual([{ kind: 'out', text: 'total 5\n' }, { kind: 'out', text: 'next' }, { kind: 'ask', text: 'total' }]);
  });

  it('debugs JavaScript, TypeScript, Python, Rust, C and C++', () => {
    expect(['app.js', 'server.mjs', 'src/cli.ts', 'app.py', 'src/main.rs', 'main.c', 'x.cpp'].every(canDebug)).toBe(true);
    expect(canDebug('src/App.tsx')).toBe(false);
    expect(canDebug('README.md')).toBe(false);
  });
});
