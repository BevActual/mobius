import { describe, expect, it } from 'vitest';
import { docPictures, layoutFromDoc, settleEmptyFrames, splitTitle } from './publish-layout';
import { parsePublication, threadOf, writePublication } from './publish-format';

const DOC = '# Spring fair\n\nOn the green.\n\n![The green](Fair files/green.jpg)\n\n## Stalls\n\nCakes.\n\n![](Fair files/cakes.png)\n';

describe('laying out a doc', () => {
  it('finds the title and the pictures', () => {
    expect(splitTitle(DOC, 'Fair')).toEqual({ title: 'Spring fair', body: 'On the green.\n\n![The green](Fair files/green.jpg)\n\n## Stalls\n\nCakes.\n\n![](Fair files/cakes.png)' });
    expect(splitTitle('Words first\n\n# Later', 'Fair').title).toBe('Fair');
    expect(docPictures(DOC)).toEqual(['Fair files/green.jpg', 'Fair files/cakes.png']);
  });

  it('puts the title on page 1, a page for each picture, the words threaded through, and a numbered master', () => {
    const pub = layoutFromDoc(DOC, 'Fair', { paper: 'a4', facing: true, pictures: ['Flyer files/green.jpg', 'Flyer files/cakes.png'] });
    expect(pub.pages).toHaveLength(3);
    expect(pub.stories.s1).toBe('# Spring fair');
    expect(pub.stories.s2).not.toContain('![');
    expect(threadOf(pub, 's2')).toHaveLength(3);
    expect(pub.pages[1]!.items[0]).toMatchObject({ kind: 'picture', src: 'Flyer files/green.jpg' });
    expect(pub.masters[0]!.items[0]!.kind).toBe('number');
    expect(pub.pages.every((pg) => pg.master === 'A')).toBe(true);
    const back = parsePublication(writePublication(pub));
    expect('pub' in back && back.pub).toEqual(pub);

    // The words end on page 2: page 3's empty frame goes and its picture fills the page.
    const filled = new Set(threadOf(pub, 's2').slice(0, 2).map((t) => t.item.id));
    settleEmptyFrames(pub, filled);
    expect(pub.pages).toHaveLength(3);
    expect(pub.pages[2]!.items).toHaveLength(1);
    expect(pub.pages[2]!.items[0]!.h).toBeGreaterThan(200);
  });
});
