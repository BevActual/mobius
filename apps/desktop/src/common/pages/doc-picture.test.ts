import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { AlignedHeading, AlignedParagraph, DocAlignment } from '../../apps/docs/doc-align';
import { docImage, DocPictureInLine, DocPictureLook, dragWidth, pictureLookText, placedLook, readPictureLook } from './doc-picture';
import { DocTableKit, DocTableLook } from '../../apps/docs/doc-table';
import { ownMarked } from '../library/note-files';
import { dragCrop, fitted, keptOf, wholeAround } from '../media/picture-crop';

const extensions = [StarterKit.configure({ paragraph: false, heading: false }), AlignedParagraph, AlignedHeading, DocAlignment, docImage(() => undefined), DocPictureLook, DocPictureInLine, ...DocTableKit, DocTableLook];
getSchema(extensions);
const markdown = new MarkdownManager({ marked: ownMarked(), extensions });
const roundTrip = (md: string) => markdown.serialize(markdown.parse(md)).trim();
const looks = (md: string) => { const found: unknown[] = []; const walk = (n: { type?: string; attrs?: Record<string, unknown>; content?: unknown[] }) => { if (n.type === 'image') found.push(n.attrs?.look ?? null); (n.content as typeof n[] | undefined)?.forEach(walk); }; walk(markdown.parse(md) as never); return found; };

describe('how a picture in a document is shown', () => {
  const page = 'Before\n\n<!-- picture: width 45; crop 10 0 5.5 20; beside right -->\n![The sled](Plan%20files/sled.png)\n\nAfter';
  it('is read from the comment above the picture and written back', () => {
    expect(looks(page)).toEqual(['width 45; crop 10 0 5.5 20; beside right']);
    expect(markdown.parse(page).content?.map((n) => n.type)).toEqual(['paragraph', 'image', 'paragraph']);
    expect(roundTrip(page)).toBe(page);
  });
  it('is kept in a list, a quote, a line and a table’s cell', () => {
    for (const md of [
      '- one\n\n  <!-- picture: width 20 -->\n  ![a](x.png)\n- two',
      '> <!-- picture: center -->\n> ![a](x.png)',
      'Press <!-- picture: width 4 -->![the button](x.png) to start.',
      'One\n\n<!-- picture: width 20 -->\n![a](x.png)\n\n<!-- picture: width 30 -->\n![b](<a (1).png> "Title")',
    ]) {
      expect(looks(md), md).not.toContain(null);
      expect(looks(roundTrip(md)), md).toEqual(looks(md));
    }
    const cell = '| A | B |\n| --- | --- |\n| <!-- picture: width 40 -->![a](x.png) | two |';
    expect(looks(roundTrip(cell))).toEqual(['width 40']);
  });
  it('takes the centering a Word file gave a picture before pictures had a look', () => {
    expect(roundTrip('<!-- align: center -->\n![a](x.png)')).toBe('<!-- picture: center -->\n![a](x.png)');
    expect(roundTrip('<!-- align: center -->\nWords')).toBe('<!-- align: center -->\nWords');
  });
  it('leaves a plain picture plain, and what makes no sense out', () => {
    expect(roundTrip('![a](x.png)')).toBe('![a](x.png)');
    expect(readPictureLook('width 0; crop 60 0 60 0; sideways')).toEqual({});
    expect(pictureLookText({ width: 33.333, crop: [0, 0, 0, 0] })).toBe('width 33.3');
  });
});

describe('cropping and sizing by hand', () => {
  it('finds the whole picture round the part kept, and the part again', () => {
    const kept = { x: 30, y: 20, w: 40, h: 30 };
    const whole = wholeAround(kept, [25, 0, 25, 40]);
    expect(whole).toEqual({ x: 10, y: 20, w: 80, h: 50 });
    expect(keptOf(whole, [25, 0, 25, 40])).toEqual(kept);
    expect(fitted({ x: 0, y: 0, w: 40, h: 40 }, 2)).toEqual({ x: 0, y: 10, w: 40, h: 20 });
  });
  it('a side moves alone, a corner moves two, and something of the picture is always left', () => {
    expect(dragCrop([10, 10, 10, 10], 'w', 5, 30)).toEqual([15, 10, 10, 10]);
    expect(dragCrop([10, 10, 10, 10], 'se', -5, -20)).toEqual([10, 10, 15, 30]);
    expect(dragCrop([10, 0, 10, 0], 'w', 500, 0)[0]).toBe(85);
    expect(dragCrop([10, 0, 10, 0], 'e', 500, 0)[2]).toBe(0);
  });
  it('the part kept slides over the picture and stops at its edges', () => {
    expect(dragCrop([10, 20, 30, 0], 'move', 100, 5)).toEqual([40, 20, 0, 0]);
  });
  it('a width is drawn to half and to the whole, and stays on the page', () => {
    expect([dragWidth(49), dragWidth(99.2), dragWidth(140), dragWidth(33.33), dragWidth(-5)]).toEqual([50, 100, 100, 33.3, 3]);
  });
  it('a wide picture is made narrower when words go beside it', () => {
    expect(placedLook({}, 'beside left')).toEqual({ place: 'beside left', width: 40 });
    expect(placedLook({ width: 30 }, 'beside left')).toEqual({ place: 'beside left' });
    expect(placedLook({ width: 90 }, 'center')).toEqual({ place: 'center' });
  });
});
