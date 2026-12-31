import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error A script of the repository, without types.
import { ALWAYS, OWNERS, apps, machines, pick, specs } from '../../../scripts/e2e-pick.mjs';
// @ts-expect-error A script of the repository, without types.
import { chosen } from '../../../scripts/e2e-share.mjs';

type Picked = { code: boolean; all: boolean; files: string[]; why: string };
const need = (files: string[], onlyAdded: string[] = []) => pick(files, new Set(onlyAdded)) as Picked;
const circuits = 'apps/desktop/src/apps/circuits/CircuitsApp.tsx';

describe('which app tests a change needs', () => {
  it('runs an app’s own tests, those that name it, and the ones every change gets', () => {
    const { all, files } = need([circuits]);
    expect(all).toBe(false);
    expect(files).toEqual(expect.arrayContaining(['apps/circuits/circuits-app.spec.ts', 'apps/store/skills.spec.ts', ...ALWAYS]));
    expect(files).not.toContain('apps/mail/mail.spec.ts');
    expect(machines(files)).toBeLessThan(3);
  });
  it('knows the engine’s side of an app, and apps whose folder has another name', () => {
    expect(need(['crates/mobius-host/src/apps/three_d/mod.rs']).files).toContain('apps/3d/three-d-app.spec.ts');
    expect((apps() as Record<string, string[]>)['whiteboard']).toContain('board');
    expect((apps() as Record<string, string[]>)['docs']).toContain('PDF');
  });
  it('runs the tests of every app that uses a shared piece', () => {
    const { files } = need(['apps/desktop/src/apps/3d/scene-format.ts']);
    expect(files).toEqual(expect.arrayContaining(['apps/3d/three-d-app.spec.ts', 'apps/rooms/rooms-app.spec.ts']));
  });
  it('runs everything for what all of Mobius uses, and for what it does not know', () => {
    for (const f of ['apps/desktop/src/App.tsx', 'crates/mobius-host/src/bridge.rs', 'apps/desktop/e2e/harness.ts', '.github/workflows/windows-e2e.yml', 'something/new.xyz', 'apps/desktop/src/apps/brand-new/New.tsx']) {
      expect([f, need([circuits, f]).all]).toEqual([f, true]);
    }
  });
  it('runs nothing for docs and unit tests', () => {
    expect(need(['docs/guide/README.md', 'README.md', 'apps/desktop/src/apps/mail/mail-view.test.ts']).code).toBe(false);
    expect(need(['docs/guide/README.md', circuits]).code).toBe(true);
  });
  it('runs only a test that changed by itself, and nothing for one that went', () => {
    expect(need(['apps/desktop/e2e/apps/mail/mail.spec.ts']).files).toEqual(['apps/mail/mail.spec.ts']);
    expect(need(['apps/desktop/e2e/apps/mail/gone.spec.ts']).code).toBe(false);
  });
  it('takes a new library with the app that uses it, and a changed one everywhere', () => {
    expect(need([circuits, 'Cargo.lock'], ['Cargo.lock']).all).toBe(false);
    expect(need(['Cargo.lock'], ['Cargo.lock']).files).toEqual([...ALWAYS].sort());
    expect(need([circuits, 'Cargo.lock']).all).toBe(true);
  });
  it('names only tests and files that are there', () => {
    expect(specs()).toEqual(expect.arrayContaining(ALWAYS));
    const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n');
    expect((OWNERS as [RegExp][]).map(([p]) => p).filter((p) => !tracked.some((f) => p.test(f))).map(String)).toEqual([]);
  });
  it('is not taken for all of them when a file is misspelt', () => {
    expect(() => chosen([{ file: 'a.spec.ts', tests: 1 }], ['b.spec.ts'])).toThrow('b.spec.ts');
    expect(chosen([{ file: 'a.spec.ts', tests: 1 }], [])).toHaveLength(1);
  });
});
