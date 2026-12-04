import { projectFile } from './code-tasks';

/**
 * Test coverage for Code's gutter: which lines the last run with coverage ran, read from the file the project's test
 * tool wrote (LCOV, which Vitest, Jest, Node, pytest-cov and cargo-llvm-cov write; or Go's cover profile).
 */

/** Where coverage is looked for in a project, first found wins. */
export const COVERAGE_FILES = ['coverage/lcov.info', 'lcov.info', 'coverage.lcov', 'coverage.out'] as const;

/** Lines (from 1) and how many times each ran, file by file as the tool named them. */
export type RawCoverage = Map<string, Map<number, number>>;

/** LCOV: `SF:` a file, `DA:line,hits` its lines, `end_of_record`. */
export function parseLcov(text: string): RawCoverage {
  const out: RawCoverage = new Map();
  let file: Map<number, number> | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('SF:')) {
      const name = line.slice(3);
      file = out.get(name) ?? new Map();
      out.set(name, file);
    } else if (line.startsWith('DA:') && file) {
      const [n, hits] = line.slice(3).split(',');
      const row = Number(n);
      const count = Number(hits);
      if (row >= 1 && Number.isFinite(count)) file.set(row, Math.max(file.get(row) ?? 0, count));
    } else if (line === 'end_of_record') file = null;
  }
  return out;
}

/** Go's cover profile: `mode:` then `file:startLine.col,endLine.col statements count` blocks. */
export function parseGoCover(text: string): RawCoverage {
  const out: RawCoverage = new Map();
  for (const line of text.split('\n')) {
    const m = /^(.+):(\d+)\.\d+,(\d+)\.\d+ \d+ (\d+)$/.exec(line.trim());
    if (!m) continue;
    const file = out.get(m[1]!) ?? new Map<number, number>();
    out.set(m[1]!, file);
    const count = Number(m[4]);
    for (let row = Number(m[2]); row <= Number(m[3]); row += 1) file.set(row, Math.max(file.get(row) ?? 0, count));
  }
  return out;
}

/** A file's coverage: lines (from 0) that ran and that did not. */
export interface FileCoverage { ran: ReadonlySet<number>; missed: ReadonlySet<number> }
export interface Coverage { from: string; files: Map<string, FileCoverage>; lines: number; covered: number }

/** Coverage read from `from`, given the project's files: tool paths (absolute, or a Go import path) become the project's. */
export function readCoverage(from: string, text: string, files: ReadonlySet<string>): Coverage {
  const raw = from.endsWith('.out') ? parseGoCover(text) : parseLcov(text);
  const out = new Map<string, FileCoverage>();
  let lines = 0;
  let covered = 0;
  for (const [name, rows] of raw) {
    const path = projectFile(name, files);
    if (!path) continue;
    const ran = new Set<number>();
    const missed = new Set<number>();
    for (const [row, hits] of rows) (hits > 0 ? ran : missed).add(row - 1);
    for (const row of ran) missed.delete(row);
    out.set(path, { ran, missed });
    lines += ran.size + missed.size;
    covered += ran.size;
  }
  return { from, files: out, lines, covered };
}

/**
 * What to add to the test command so its run writes coverage where Code reads it, for the runners that can; null for
 * others. `script` is package.json's test script, when the command runs it.
 */
export function coverageArgs(command: string, script?: string): string | null {
  const c = command.trim();
  const direct = (tool: RegExp) => new RegExp(`^((npx|bunx)\\s+|(pnpm|yarn)\\s+(exec\\s+)?)?${tool.source}\\b`).test(c);
  const viaNpm = /^(npm|pnpm|yarn|bun)(\s+run)?\s+test\b/.test(c);
  const pass = /^npm\b/.test(c) && !/\s--(\s|$)/.test(c) ? ' --' : '';
  const runner = direct(/vitest/) || (viaNpm && /\bvitest\b/.test(script ?? '')) ? 'vitest' : direct(/jest/) || (viaNpm && /\bjest\b/.test(script ?? '')) ? 'jest' : null;
  if (runner === 'vitest') return `${viaNpm ? pass : ''} --coverage.enabled --coverage.reporter=lcov --coverage.reportsDirectory=coverage`;
  if (runner === 'jest') return `${viaNpm ? pass : ''} --coverage --coverageReporters=lcov --coverageDirectory=coverage`;
  // Node's own runner, with nothing after --test that its options would have to come before.
  if (/^node\s+--test$/.test(c)) return ' --experimental-test-coverage --test-reporter=spec --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=lcov.info';
  if (/^((python3?|py)\s+-m\s+|(uv|poetry|pipenv)\s+run\s+)?pytest\b/.test(c)) return ' --cov --cov-report=lcov:lcov.info';
  if (/^go\s+test\b/.test(c)) return ' -coverprofile=coverage.out';
  return null;
}
