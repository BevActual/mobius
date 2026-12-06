import { describe, expect, it } from 'vitest';
import { LAYOUTS, clock, dropIndex, jumpTarget, layoutOf, moveSlide, movedTo, playOrder, showSlideWith, slideWith, takeWantedSlide, talkMinutes } from './slides-view';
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
    for (const l of LAYOUTS) expect(layoutOf(l.make())).toBe(l.id);
  });
  it('matches none when a slide has body text and no bullets', () => {
    expect(layoutOf({ ...LAYOUTS[0]!.make(), text: 'A paragraph' })).toBeNull();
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
