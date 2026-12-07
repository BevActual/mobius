import { describe, expect, it } from 'vitest';
import { forgetTags, movedTags, readTags, tagCounts, taggedWith, toggleTag } from './files-tags';

describe('files tags', () => {
  it('reads only known colours, in Finder order, and drops empty or broken entries', () => {
    expect(readTags('{"a.md":{"tags":["blue","red","pink"]},"b":{"tags":[]},"c":5,"d":{"tags":["grey"],"folder":true}}')).toEqual({
      'a.md': { tags: ['red', 'blue'] },
      d: { tags: ['grey'], folder: true },
    });
    expect(readTags('not json')).toEqual({});
    expect(readTags(null)).toEqual({});
    expect(readTags('[1]')).toEqual({});
  });

  it('toggles a colour on and off, and forgets a path with none left', () => {
    let t = toggleTag({}, 'docs/Plan.md', 'green', false);
    t = toggleTag(t, 'docs/Plan.md', 'red', false);
    expect(t).toEqual({ 'docs/Plan.md': { tags: ['red', 'green'] } });
    t = toggleTag(t, 'docs/Plan.md', 'red', false);
    t = toggleTag(t, 'docs/Plan.md', 'green', false);
    expect(t).toEqual({});
  });

  it('follows a rename or move, with everything inside a folder', () => {
    const t = { work: { tags: ['blue'] as const, folder: true }, 'work/a.md': { tags: ['red'] as const }, 'workshop/b.md': { tags: ['red'] as const } };
    expect(movedTags(t, 'work', 'archive/work')).toEqual({
      'archive/work': { tags: ['blue'], folder: true },
      'archive/work/a.md': { tags: ['red'] },
      'workshop/b.md': { tags: ['red'] },
    });
    expect(movedTags(t, 'other', 'x')).toBe(t);
  });

  it('the Trash takes a folder’s tags and those inside it', () => {
    const t = { work: { tags: ['blue'] as const, folder: true }, 'work/a.md': { tags: ['red'] as const }, 'workshop/b.md': { tags: ['red'] as const } };
    expect(forgetTags(t, 'work')).toEqual({ 'workshop/b.md': { tags: ['red'] } });
  });

  it('lists what wears a colour, folders first, and counts each colour', () => {
    const t = { 'z/b.md': { tags: ['red'] as const }, 'a/A.md': { tags: ['red', 'blue'] as const }, q: { tags: ['red'] as const, folder: true } };
    expect(taggedWith(t, 'red').map((x) => x.path)).toEqual(['q', 'a/A.md', 'z/b.md']);
    expect(tagCounts(t)).toMatchObject({ red: 3, blue: 1, green: 0 });
  });
});
