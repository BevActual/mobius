import { describe, expect, it } from 'vitest';
import { coverageArgs, parseGoCover, parseLcov, readCoverage } from './code-coverage';

describe('coverage', () => {
  it('reads LCOV and Go cover profiles as the project\'s files', () => {
    const lcov = 'TN:\nSF:/home/me/proj/src/a.ts\nDA:1,3\nDA:2,0\nDA:4,1\nend_of_record\nSF:/elsewhere/lib.ts\nDA:1,1\nend_of_record\n';
    expect([...parseLcov(lcov).get('/home/me/proj/src/a.ts')!]).toEqual([[1, 3], [2, 0], [4, 1]]);
    const cov = readCoverage('coverage/lcov.info', lcov, new Set(['src/a.ts']));
    expect(cov.files.get('src/a.ts')).toEqual({ ran: new Set([0, 3]), missed: new Set([1]) });
    expect([cov.lines, cov.covered]).toEqual([3, 2]);
    const go = 'mode: set\nexample.com/proj/calc/sum.go:3.20,5.2 1 1\nexample.com/proj/calc/sum.go:7.10,8.2 1 0\n';
    expect([...parseGoCover(go).get('example.com/proj/calc/sum.go')!.keys()]).toEqual([3, 4, 5, 7, 8]);
    expect(readCoverage('coverage.out', go, new Set(['calc/sum.go'])).files.get('calc/sum.go')!.missed).toEqual(new Set([6, 7]));
  });

  it('adds what makes each runner write coverage, or nothing it cannot', () => {
    expect(coverageArgs('npx vitest run')).toBe(' --coverage.enabled --coverage.reporter=lcov --coverage.reportsDirectory=coverage');
    expect(coverageArgs('npm test', 'vitest run')).toBe(' -- --coverage.enabled --coverage.reporter=lcov --coverage.reportsDirectory=coverage');
    expect(coverageArgs('npm test', 'jest')).toBe(' -- --coverage --coverageReporters=lcov --coverageDirectory=coverage');
    expect(coverageArgs('npm test', 'mocha')).toBeNull();
    expect(coverageArgs('node --test')).toContain('--test-reporter=lcov');
    expect(coverageArgs('node --test tests/')).toBeNull();
    expect(coverageArgs('pytest -q')).toBe(' --cov --cov-report=lcov:lcov.info');
    expect(coverageArgs('go test ./...')).toBe(' -coverprofile=coverage.out');
    expect(coverageArgs('cargo test')).toBeNull();
  });
});
