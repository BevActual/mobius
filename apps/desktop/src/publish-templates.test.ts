import { describe, expect, it } from 'vitest';
import { TEMPLATES } from './publish-templates';
import { MAX_ITEMS, parsePublication, threadOf, writePublication } from './publish-format';

describe('Publish templates', () => {
  it.each(TEMPLATES.map((t) => [t.id, t] as const))('%s is a publication that keeps as written, every frame on a story it has', (_id, t) => {
    const pub = t.make();
    const back = parsePublication(writePublication(pub));
    expect('pub' in back && back.pub).toEqual(pub);
    const ids = [...pub.pages, ...pub.masters].flatMap((pg) => pg.items.map((it) => it.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const pg of pub.pages) expect(pg.items.length).toBeLessThanOrEqual(MAX_ITEMS);
    for (const it of [...pub.pages, ...pub.masters].flatMap((pg) => pg.items)) if (it.kind === 'text') expect(pub.stories[it.story!]).toBeTruthy();
    for (const story of Object.keys(pub.stories)) expect(threadOf(pub, story).length + pub.masters.flatMap((m) => m.items).filter((it) => it.story === story).length).toBeGreaterThan(0);
  });

  it('makes a fresh copy each time', () => {
    const a = TEMPLATES[0]!.make();
    a.stories.s1 = 'changed';
    expect(TEMPLATES[0]!.make().stories.s1).not.toBe('changed');
  });
});
