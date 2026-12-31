import type { CodeTestRun } from '@mobius/shared';
import type { CodeTests } from './useCode';

/** What the capsule at Code's foot says (CodeFoot.tsx), read from what the project's own runs printed and nothing else. */

/** How many tests a run says passed and failed, as the usual runners sum it up; null when its output gives no numbers. */
export function testCount(output: string): { passed: number; failed: number } | null {
  // eslint-disable-next-line no-control-regex
  const lines = output.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/).map((l) => l.trim());
  let passed = 0, failed = 0, said = false;
  const add = (p: string | undefined, f: string | undefined) => { passed += Number(p ?? 0); failed += Number(f ?? 0); said = true; };
  for (const l of lines) {
    // node --test: "# pass 14" (TAP) or "ℹ pass 14".
    const node = /^[#ℹ] (pass|fail) (\d+)$/.exec(l);
    if (node) { if (node[1] === 'pass') add(node[2], undefined); else add(undefined, node[2]); continue; }
    // cargo test, once for each program of tests.
    const cargo = /^test result: \w+\. (\d+) passed; (\d+) failed;/.exec(l);
    if (cargo) { add(cargo[1], cargo[2]); continue; }
    // Vitest "Tests  2 failed | 12 passed (14)", Jest "Tests: 2 failed, 12 passed, 14 total", pytest "== 2 failed, 12 passed in 0.12s ==".
    if (/^Tests:?\s+.*\d+ (passed|failed)/.test(l) || /^(=+ )?\d+ (passed|failed|error).* in [\d.]+s/.test(l)) { add(/(\d+) passed/.exec(l)?.[1], /(\d+) failed/.exec(l)?.[1]); continue; }
    // Mocha: "14 passing (20ms)", "2 failing".
    const mocha = /^(\d+) (passing|failing)\b/.exec(l);
    if (mocha) add(mocha[2] === 'passing' ? mocha[1] : undefined, mocha[2] === 'failing' ? mocha[1] : undefined);
  }
  return said && passed + failed > 0 ? { passed, failed } : null;
}

export type TestsState = 'none' | 'running' | 'passed' | 'failed' | 'stopped';
const many = (n: number, verb: [string, string]) => (n === 1 ? `1 test ${verb[0]}` : `${n} tests ${verb[1]}`);

/** Whether the tests pass, in a few words. `old`: files changed since that run, so it is said as what was. */
export function testsSaid(tests: Pick<CodeTests, 'command' | 'running' | 'last' | 'ran'>, old: boolean): { state: TestsState; words: string } {
  if (tests.running) return { state: 'running', words: 'Running tests…' };
  const last: CodeTestRun | null = tests.last;
  if (!last) return { state: 'none', words: 'Tests' };
  if (last.stopped) return { state: 'stopped', words: 'Tests stopped' };
  if (last.timedOut) return { state: 'failed', words: 'Tests took too long' };
  const count = testCount(last.output);
  if (last.passed) return { state: 'passed', words: count?.passed ? many(count.passed, old ? ['passed', 'passed'] : ['passes', 'pass']) : old ? 'Tests passed' : 'Tests pass' };
  return { state: 'failed', words: count?.failed ? many(count.failed, old ? ['failed', 'failed'] : ['fails', 'fail']) : old ? 'Tests failed' : 'Tests fail' };
}

/** How many files differ from the last commit. */
export const changesSaid = (n: number): string => (n === 0 ? 'No changes' : n === 1 ? '1 change' : `${n} changes`);

/** What a change did, in lines: "3 lines added", "1 line removed", "2 lines changed". */
export function changeSaid(added: number, removed: number): string {
  const lines = (n: number) => (n === 1 ? '1 line' : `${n} lines`);
  if (removed === 0) return `${lines(added)} added`;
  if (added === 0) return `${lines(removed)} removed`;
  return added === removed ? `${lines(added)} changed` : `${lines(removed)} now ${added}`;
}

/** The first sentence of what Mobius said, when it is short enough to stand beside Keep; else null. */
export function firstSaid(said: string | null, most = 64): string | null {
  const first = /^.+?(?=[.!?](\s|$)|$)/.exec(said?.trim() ?? '')?.[0]?.trim();
  return first && first.length <= most ? first : null;
}
