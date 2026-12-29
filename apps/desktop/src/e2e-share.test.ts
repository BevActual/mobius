import { describe, expect, it } from 'vitest';
// @ts-expect-error A script of the repository, without types.
import { only, shares, timesIn, whyNot } from '../../../scripts/e2e-share.mjs';

type Share = { files: string[]; seconds: number };

describe("each machine's share of the app tests", () => {
  const files = ['studio', 'notes', 'docs', 'mail', 'new', 'files'].map((n) => ({ file: `${n}.spec.ts`, tests: 10 }));
  const times = { 'studio.spec.ts': 1500, 'notes.spec.ts': 400, 'docs.spec.ts': 300, 'mail.spec.ts': 300, 'files.spec.ts': 100, 'gone.spec.ts': 900 };

  it('holds every file once, one without a time too', () => {
    for (const of of [1, 2, 3, 8]) {
      const all = (shares(files, times, of) as Share[]).flatMap((s) => s.files);
      expect([...all].sort()).toEqual(files.map((f) => f.file).sort());
    }
  });
  it('takes about as long as the others', () => {
    expect((shares(files, times, 2) as Share[]).map((s) => s.seconds)).toEqual([1500, 1170]);
  });
  it('is found by its whole name, in any folder and on any system', () => {
    const files = new RegExp(only('files.spec.ts')), mail = new RegExp(only('apps/mail/mail.spec.ts'));
    expect([files.test('/r/e2e/files.spec.ts'), files.test('D:\\r\\e2e\\files.spec.ts'), files.test('/r/e2e/my-files.spec.ts'), files.test('/r/e2e/files.spec.tsx')]).toEqual([true, true, false, false]);
    expect([mail.test('D:\\r\\apps\\mail\\mail.spec.ts'), mail.test('/r/mail.spec.ts')]).toEqual([true, false]);
  });
  it('is timed by the lines of a run, second tries too', () => {
    expect(timesIn(['2026-12-25T04:00:00.1Z   ok   1 e2e\\mail.spec.ts:12:1 › reads (a lot) (1.5s)', '  x   2 e2e\\mail.spec.ts:20:1 › sends (1.0m)', '  ok   3 e2e\\mail.spec.ts:20:1 › sends (retry #1) (900ms)', '  -   4 e2e\\docs.spec.ts:1:1 › skipped', '  ✓  5 e2e/docs.spec.ts:9:1 › opens (3s)'].join('\n'))).toEqual({ 'docs.spec.ts': 3, 'mail.spec.ts': 62 });
  });

  it('says why the tests could not be listed, which the report has after all its settings', () => {
    expect(whyNot(`said before it\n${JSON.stringify({ config: { a: 'x'.repeat(5000) }, errors: [{ message: 'no such file' }, { message: 'no such file' }] })}`)).toBe('no such file');
    expect(whyNot('it stopped')).toBe('it stopped');
  });
});
