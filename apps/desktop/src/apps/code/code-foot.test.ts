import { describe, expect, it } from 'vitest';
import type { CodeTestRun } from '@mobius/shared';
import { changeSaid, changesSaid, firstSaid, testCount, testsSaid } from './code-foot';

const run = (over: Partial<CodeTestRun>): CodeTestRun => ({ ok: true, passed: true, code: 0, output: '', seconds: 1, timedOut: false, ...over });
const tests = (last: CodeTestRun | null, running = false) => ({ command: 'npm test', ran: null, running, last });

describe('the numbers in a test run', () => {
  it('are read from what each runner prints', () => {
    expect(testCount('✔ a (1ms)\nℹ tests 15\nℹ pass 14\nℹ fail 1\n')).toEqual({ passed: 14, failed: 1 });
    expect(testCount('ok 1 - a\n# pass 3\n# fail 0')).toEqual({ passed: 3, failed: 0 });
    expect(testCount(' Test Files  1 passed (1)\n      Tests  2 failed | 12 passed (14)')).toEqual({ passed: 12, failed: 2 });
    expect(testCount('\u001b[1mTests:\u001b[22m       1 failed, 13 passed, 14 total')).toEqual({ passed: 13, failed: 1 });
    expect(testCount('test result: ok. 4 passed; 0 failed; 0 ignored; 0 measured\ntest result: ok. 2 passed; 0 failed; 0 ignored')).toEqual({ passed: 6, failed: 0 });
    expect(testCount('===== 1 failed, 5 passed in 0.12s =====')).toEqual({ passed: 5, failed: 1 });
    expect(testCount('  14 passing (20ms)\n  2 failing')).toEqual({ passed: 14, failed: 2 });
  });
  it('are never made up', () => {
    expect(testCount('✓ splits 5420 across 7\nall good')).toBeNull();
    expect(testCount('')).toBeNull();
  });
});

describe('what the foot says', () => {
  it('says whether the tests pass, and says it as past once files changed', () => {
    expect(testsSaid(tests(null), false)).toEqual({ state: 'none', words: 'Tests' });
    expect(testsSaid(tests(null, true), false).state).toBe('running');
    expect(testsSaid(tests(run({ output: '# pass 14\n# fail 0' })), false).words).toBe('14 tests pass');
    expect(testsSaid(tests(run({ output: '# pass 14\n# fail 0' })), true).words).toBe('14 tests passed');
    expect(testsSaid(tests(run({ output: 'fine' })), false).words).toBe('Tests pass');
    expect(testsSaid(tests(run({ passed: false, output: '# pass 13\n# fail 1' })), false)).toEqual({ state: 'failed', words: '1 test fails' });
    expect(testsSaid(tests(run({ passed: false, stopped: true })), false).state).toBe('stopped');
  });
  it('counts changes and a change’s lines', () => {
    expect([0, 1, 2].map(changesSaid)).toEqual(['No changes', '1 change', '2 changes']);
    expect([changeSaid(4, 0), changeSaid(0, 1), changeSaid(2, 2), changeSaid(3, 2)]).toEqual(['4 lines added', '1 line removed', '2 lines changed', '2 lines now 3']);
  });
  it('quotes only a short first sentence', () => {
    expect(firstSaid('The shares now add up. I hand out the rest.')).toBe('The shares now add up');
    expect(firstSaid('Fixed src/a.js')).toBe('Fixed src/a.js');
    expect(firstSaid('x'.repeat(80))).toBeNull();
    expect(firstSaid(null)).toBeNull();
  });
});
