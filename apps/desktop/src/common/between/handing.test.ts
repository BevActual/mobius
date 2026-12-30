import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_CARDS } from '@mobius/shared';
import { fits, givesOf, handTo, pictureFile, takeFor, takersOf } from './handing';

afterEach(() => vi.unstubAllGlobals());

describe('what fits is known from the cards', () => {
  it('a part’s picture goes on a slide, and a document goes nowhere yet', () => {
    expect(fits('cad/Bench/Bracket.json', 'slides/Work/Plan.md')).toBe('On a new slide');
    expect(fits('photos/Trip/Red.png', 'boards/Work/Ideas.json')).toBe('On the board');
    expect(fits('docs/Work/Plan.md', 'slides/Work/Plan.md')).toBeNull();
    expect(fits('cad/Bench/Bracket.json', 'cad/Bench/Lid.json')).toBeNull();
  });
  it('a picture that is no app’s own gives itself, and nothing goes into itself', () => {
    expect(givesOf('Downloads/logo.svg')).toEqual(['picture']);
    expect(givesOf('Downloads/notes.txt')).toEqual([]);
    expect(fits('boards/Work/Ideas.json', 'boards/Work/Ideas.json')).toBeNull();
  });
  it('every app that takes says how, and what a new one is called', () => {
    const takes = takersOf(['picture']);
    expect(takes.map((t) => t.app)).toEqual(['board', 'docs', 'notes', 'slides']);
    for (const t of takes) expect(t.as && t.fresh).toBeTruthy();
    for (const c of APP_CARDS) if (c.gives || c.takes) expect(c.things.length, c.id).toBeGreaterThan(0);
  });
});

describe('what waits for the thing it was sent to', () => {
  const file = new File(['x'], 'Red.png', { type: 'image/png' });
  it('is given once, to that thing, whatever its capitals', () => {
    vi.stubGlobal('window', new EventTarget());
    handTo('docs/Trip/Plan.md', [file], 1000);
    expect(takeFor('docs', 'Trip/Other.md', 1000)).toBeNull();
    expect(takeFor('notes', 'Trip/Plan.md', 1000)).toBeNull();
    expect(takeFor('docs', 'trip/plan.md', 1000)).toEqual([file]);
    expect(takeFor('docs', 'Trip/Plan.md', 1000)).toBeNull();
  });
  it('is let go when the thing did not open in time', () => {
    vi.stubGlobal('window', new EventTarget());
    handTo('docs/Trip/Plan.md', [file], 1000);
    expect(takeFor('docs', 'Trip/Plan.md', 60_000)).toBeNull();
  });
});

it('a picture is a file named after the thing, without what a file name can’t have', async () => {
  const got = await pictureFile('data:image/jpeg;base64,AAAA', 'Lid: top/bottom');
  expect([got.name, got.type, got.size]).toEqual(['Lid top bottom.jpg', 'image/jpeg', 3]);
});
