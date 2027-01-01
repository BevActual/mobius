import { describe, expect, it } from 'vitest';
import { LAYOUTS, clock, dropIndex, jumpTarget, laidOut, layoutOf, moveSlide, movedTo, pace, playOrder, showSlideWith, slideWith, takeWantedSlide, talkMinutes } from './slides-view';
import { blankSlide, parseDeck, writeDeck } from './slides-format';

describe('moveSlide', () => {
  it('moves a slide later, landing before what was at the target', () => {
    expect(moveSlide(['a', 'b', 'c', 'd'], 0, 3)).toEqual(['b', 'c', 'a', 'd']);
    expect(movedTo(0, 3)).toBe(2);
  });
  it('moves a slide earlier and to the very end', () => {
    expect(moveSlide(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(moveSlide(['a', 'b', 'c'], 0, 3)).toEqual(['b', 'c', 'a']);
    expect(movedTo(0, 3)).toBe(2);
  });
  it('leaves the list as it is for a drop on itself or out of range', () => {
    expect(moveSlide(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
    expect(moveSlide(['a', 'b'], 1, 2)).toEqual(['a', 'b']);
    expect(moveSlide(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });
});

describe('dropIndex', () => {
  it('lands before a thumbnail in its top half and after it in its bottom half', () => {
    expect(dropIndex(2, 105, 100, 40)).toBe(2);
    expect(dropIndex(2, 130, 100, 40)).toBe(3);
  });
});

describe('layouts', () => {
  it('start each slide with words to replace, and survive the Markdown file', () => {
    for (const l of LAYOUTS) {
      const slide = l.make();
      const back = parseDeck(writeDeck([slide]))[0]!;
      expect(back).toEqual(slide);
    }
    expect(LAYOUTS.find((l) => l.id === 'blank')!.make()).toEqual(blankSlide());
  });
});

describe('clock', () => {
  it('reads as minutes and seconds, and hours past an hour', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(245_400)).toBe('4:05');
    expect(clock(3_729_000)).toBe('1:02:09');
  });
});

describe('jumpTarget', () => {
  it('names a slide by its number, or none', () => {
    expect(jumpTarget('3', 5)).toBe(2);
    expect(jumpTarget('0', 5)).toBeNull();
    expect(jumpTarget('6', 5)).toBeNull();
    expect(jumpTarget('', 5)).toBeNull();
  });
});

describe('talkMinutes', () => {
  it('reads notes at 130 words a minute, with at least half a minute a slide', () => {
    expect(talkMinutes([blankSlide(), blankSlide()])).toBe(1);
    const long = { ...blankSlide(), notes: Array.from({ length: 260 }, () => 'word').join(' ') };
    expect(talkMinutes([long, blankSlide()])).toBe(3);
  });
});

describe('layoutOf', () => {
  it('reads each layout back from the slide it makes', () => {
    for (const l of LAYOUTS) expect(layoutOf(l.show())).toBe(l.id);
    // With no words yet, Title and bullets is as blank as Blank.
    for (const l of LAYOUTS) expect(layoutOf(l.make())).toBe(l.id === 'bullets' ? 'blank' : l.id);
  });
  it('changes the style of a slide and keeps its words', () => {
    const slide = { ...blankSlide(), title: 'Q4', bullets: ['Up 12%'], notes: 'Say why' };
    expect(laidOut(slide, LAYOUTS[2]!)).toEqual({ ...slide, style: 'dark' });
    expect(laidOut(slide, LAYOUTS[4]!)).toEqual({ ...blankSlide(), notes: 'Say why' });
  });
  it('matches none when a slide has body text and no bullets', () => {
    expect(layoutOf({ ...LAYOUTS[0]!.show(), text: 'A paragraph' })).toBeNull();
  });
});

describe('playOrder', () => {
  it('leaves skipped slides out of Play', () => {
    const s = blankSlide();
    expect(playOrder([s, { ...s, skip: true }, s])).toEqual([0, 2]);
  });
});

describe('slideWith', () => {
  const deck = parseDeck('# One\n- apples\n\n---\n\n# Two\n- No laptops on day two\nNotes: bring pears\n');
  it('finds the first slide with the words, in any case, notes included', () => {
    expect(slideWith(deck, 'NO LAPTOPS')).toBe(1);
    expect(slideWith(deck, 'pears')).toBe(1);
    expect(slideWith(deck, 'apples')).toBe(0);
    expect(slideWith(deck, 'kiwi')).toBeNull();
    expect(slideWith(deck, '  ')).toBeNull();
  });
  it('gives the asked-for slide once, and only for that deck', () => {
    showSlideWith('a.md', '- No laptops on day two');
    expect(takeWantedSlide('b.md', deck)).toBeNull();
    expect(takeWantedSlide('a.md', [])).toBeNull();
    expect(takeWantedSlide('a.md', deck)).toBe(1);
    expect(takeWantedSlide('a.md', deck)).toBeNull();
  });
});

describe('snapping boxes', () => {
  it('pulls a moved box onto the slide’s middle and other boxes’ edges, and leaves it alone out of reach', async () => {
    const { snapBox } = await import('./slides-view');
    // Its left edge at 10.5 meets the other box's left at 10; nothing is near its top, middle or bottom.
    expect(snapBox({ x: 10.5, y: 60, w: 30, h: 10 }, [{ x: 10, y: 5, w: 20, h: 10 }], false)).toMatchObject({ x: 10, y: 60, guides: { x: [10], y: [] } });
    // Its middle on the slide's middle.
    expect(snapBox({ x: 34.6, y: 44.5, w: 30, h: 10 }, [], false)).toMatchObject({ x: 35, y: 45, guides: { x: [50], y: [50] } });
    expect(snapBox({ x: 23, y: 23, w: 10, h: 10 }, [], false).guides).toEqual({ x: [], y: [] });
    // Sizing pulls the far corner.
    expect(snapBox({ x: 10, y: 10, w: 89.4, h: 20 }, [], true)).toMatchObject({ w: 90, guides: { x: [100] } });
  });
});

describe('lining boxes up', () => {
  const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
  it('aligns several boxes on the block they make, and one box on the slide', async () => {
    const { alignBoxes } = await import('./slides-view');
    const boxes = [box(10, 10, 20, 10), box(40, 30, 10, 20), box(70, 5, 5, 5)];
    expect(alignBoxes(boxes, [0, 1], 'left').map((b) => b.x)).toEqual([10, 10, 70]);
    expect(alignBoxes(boxes, [0, 1], 'right').map((b) => b.x)).toEqual([30, 40, 70]);
    expect(alignBoxes(boxes, [0, 1], 'centre').map((b) => b.x)).toEqual([20, 25, 70]);
    expect(alignBoxes(boxes, [0, 1, 2], 'bottom').map((b) => b.y)).toEqual([40, 30, 45]);
    expect(alignBoxes(boxes, [0, 1], 'middle').map((b) => b.y)).toEqual([25, 20, 5]);
    expect(alignBoxes(boxes, [2], 'centre')[2]).toEqual(box(47.5, 5, 5, 5));
    expect(alignBoxes(boxes, [2], 'bottom')[2]!.y).toBe(95);
  });
  it('spaces three or more evenly between the first and the last', async () => {
    const { distributeBoxes } = await import('./slides-view');
    const boxes = [box(60, 0, 10, 10), box(0, 50, 10, 10), box(20, 20, 20, 10), box(90, 80, 10, 10)];
    const across = distributeBoxes(boxes, [0, 1, 2, 3], true);
    // 0..100 holds 50 of boxes: 3 gaps of 50/3.
    expect(across.map((b) => b.x)).toEqual([63.3, 0, 26.7, 90]);
    expect(distributeBoxes(boxes, [0, 1], true)).toEqual(boxes);
    expect(distributeBoxes(boxes, [0, 1, 3], false).map((b) => b.y)).toEqual([0, 40, 20, 80]);
  });
});

describe('pace', () => {
  const slides = [blankSlide(), { ...blankSlide(), skip: true }, blankSlide(), blankSlide(), blankSlide()];
  const at = (slide: number, spent: number, from = 0) => pace({ slides, shown: playOrder(slides), from, at: slide, minutes: 8, spent: spent * 60_000 });
  it('gives each slide that plays its share, and says how long is left on this one', () => {
    expect(at(0, 0.5)).toEqual({ total: 480_000, words: 'On time. You have about a minute and a half left on this slide.' });
    expect(at(2, 2).words).toBe('On time. You have about two minutes left on this slide.');
    expect(at(2, 4).words).toBe('On time. Time for the next slide.');
    expect(at(4, 8).words).toBe('On time. Time to finish.');
  });
  it('says behind, ahead and over', () => {
    expect(at(0, 3.5).words).toBe('You are about a minute and a half behind.');
    expect(at(3, 1).words).toBe('You are about three minutes ahead.');
    expect(at(4, 10.5).words).toBe('You are about two and a half minutes over.');
  });
  it('begun part way through, counts the slides from there', () => {
    expect(at(3, 0, 3)).toEqual({ total: 240_000, words: 'On time. You have about two minutes left on this slide.' });
  });
  it('gives a slide with more to say more of the time', () => {
    const long = [{ ...blankSlide(), notes: 'word '.repeat(130) }, blankSlide()];
    expect(pace({ slides: long, shown: [0, 1], from: 0, at: 0, minutes: 3, spent: 0 }).words).toContain('about two minutes left');
  });
});
