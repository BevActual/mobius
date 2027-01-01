import { describe, expect, it } from 'vitest';
import { foldersWith, placeKey, placeOf, readSets, withFolder, withoutFolder, workingIn } from './code-folders';

describe('folders open together', () => {
  it('adds a folder after the others, and moves one that was in another set', () => {
    const one = withFolder([], 'web', 'api');
    expect(one).toEqual([{ folders: ['web', 'api'] }]);
    const two = withFolder(withFolder(one, 'api', 'lib'), 'docs', 'site');
    expect(foldersWith(two, 'lib')).toEqual(['web', 'api', 'lib']);
    const moved = withFolder(two, 'site', 'api');
    expect(foldersWith(moved, 'web')).toEqual(['web', 'lib']);
    expect(foldersWith(moved, 'docs')).toEqual(['docs', 'site', 'api']);
    expect(withFolder(one, 'web', 'web')).toEqual(one);
  });
  it('drops a set left with one folder, and forgets the folder last worked in when it goes', () => {
    const sets = workingIn(withFolder(withFolder([], 'web', 'api'), 'web', 'lib'), 'api');
    expect(sets[0]!.at).toBe('api');
    expect(workingIn(sets, 'api')).toBe(sets);
    expect(withoutFolder(sets, 'api')).toEqual([{ folders: ['web', 'lib'] }]);
    expect(withoutFolder(withoutFolder(sets, 'api'), 'web')).toEqual([]);
    expect(foldersWith([], 'web')).toEqual(['web']);
  });
  it('reads what was kept, leaving out what makes no sense', () => {
    expect(readSets('[{"folders":["a","b","b"],"at":"z"},{"folders":["b","c"]},{"folders":["d"]},7]')).toEqual([{ folders: ['a', 'b'] }]);
    expect(readSets('nope')).toEqual([]);
    expect(readSets(null)).toEqual([]);
  });
  it('names a file with its folder and reads it back', () => {
    expect(placeOf(placeKey('my api', 'src/a b.ts'), 'web')).toEqual({ project: 'my api', path: 'src/a b.ts' });
    expect(placeOf('src/a.ts', 'web')).toEqual({ project: 'web', path: 'src/a.ts' });
  });
});
