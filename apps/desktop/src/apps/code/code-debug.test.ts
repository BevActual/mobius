import { describe, expect, it } from 'vitest';
import { addOutput, canDebug, described, envOf, forHost, readBreakpoints, readKept, stopReason, stoppedLine, toggled } from './code-debug';

const stop = { reason: 'breakpoint', thread: 1, scopes: [], frames: [{ id: 3, name: 'add', path: 'app.py', line: 3, column: 1 }, { id: 4, name: '<module>', path: 'app.py', line: 5, column: 1 }] };

describe('debugging', () => {
  it('sets and clears breakpoints, and hands them over with lines from 1', () => {
    expect(toggled([], 4)).toEqual([{ line: 4 }]);
    expect(toggled([{ line: 2 }, { line: 9 }], 5)).toEqual([{ line: 2 }, { line: 5 }, { line: 9 }]);
    expect(toggled([{ line: 2 }, { line: 5, condition: 'n > 1' }], 5)).toEqual([{ line: 2 }]);
    expect(forHost(new Map([['app.py', [{ line: 2 }, { line: 4, log: 'n is {n}' }]], ['empty.py', []]]))).toEqual({ 'app.py': [{ line: 3 }, { line: 5, log: 'n is {n}' }] });
  });

  it('gives a breakpoint a condition and a message, and takes them off when emptied', () => {
    const when = described([{ line: 7 }], 2, ' n > 1 ', '');
    expect(when).toEqual([{ line: 2, condition: 'n > 1' }, { line: 7 }]);
    expect(described(when, 2, '', 'n is {n}')).toEqual([{ line: 2, log: 'n is {n}' }, { line: 7 }]);
    expect(described(when, 2, '', ' ')).toEqual([{ line: 2 }, { line: 7 }]);
  });

  it('reads breakpoints saved as plain lines, and what a project kept', () => {
    expect([...readBreakpoints('{"app.py":[2,{"line":4,"condition":"n"}],"empty.py":[]}')]).toEqual([['app.py', [{ line: 2 }, { line: 4, condition: 'n' }]]]);
    expect(readKept(null)).toEqual({ watches: [], setups: [], chosen: null, errors: 'uncaught' });
    expect(readKept('not json').errors).toBe('uncaught');
    const setup = { id: 'a', name: 'Server', kind: 'launch', file: 'a.js', args: '', env: '', cwd: '', number: null };
    expect(readKept(JSON.stringify({ watches: ['n', 3], setups: [setup, { id: 4 }], chosen: 'gone', errors: 'all' }))).toEqual({ watches: ['n'], setups: [setup], chosen: null, errors: 'all' });
  });

  it('reads an environment as NAME=value lines', () => {
    expect(envOf('MODE=test\n\n# a note\n URL = http://x/?a=b ')).toEqual({ MODE: 'test', URL: 'http://x/?a=b' });
    expect(envOf('')).toEqual({});
    expect(envOf('MODE')).toBeNull();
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
