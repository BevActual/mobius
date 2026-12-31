import { describe, expect, it } from 'vitest';
import { wallThings } from './wall-card';
import { inPlace, placeStill, placesOf } from './notes-places';

const page = (path: string, modified: number, tags?: string[]) => ({ path, title: path.split('/')[1]!.replace(/\.\w+$/, ''), modified, ...(tags ? { tags } : {}) });
const notebooks = [
  { name: 'Work', pages: [page('Work/Plan.md', 5, ['Kestrel']), page('Work/Call.md', 9, ['kestrel', 'call'])] },
  { name: 'Home', pages: [] }, { name: 'Templates', pages: [page('Templates/T.md', 1)] },
];
const things = wallThings({ notes: notebooks, cards: [{ name: 'Work', pages: [page('Work/Deck.json', 7)] }], wiki: [{ name: 'Pages', pages: [page('Pages/Glossary.md', 3)] }] }, 'edited', null);
const none = new Set<string>();

describe('the notebooks beside the notes', () => {
  it('are by name, with decks in the notebook of their name, an empty one too, and never the templates', () => {
    expect(placesOf(things, notebooks, none, true).books.map((b) => [b.label, b.things.map((t) => t.title), b.own])).toEqual([['Home', [], true], ['Knowledge', ['Glossary'], false], ['Work', ['Call', 'Deck', 'Plan'], true]]);
  });
  it('are only those with something in them in a space', () => {
    expect(placesOf(things.slice(0, 1), notebooks, none, false).books.map((b) => b.name)).toEqual(['Work']);
  });
  it('count a tag once however it is written, the most used first', () => {
    expect(placesOf(things, notebooks, none, true).tags.map((t) => [t.tag, t.count])).toEqual([['kestrel', 2], ['call', 1]]);
  });
  it('choose what the wall shows', () => {
    const shown = (place: Parameters<typeof inPlace>[1], pinned = none) => things.filter((t) => inPlace(t, place, pinned)).map((t) => t.title);
    expect(shown('all')).toHaveLength(4);
    expect(shown('book:Work')).toEqual(['Call', 'Deck', 'Plan']);
    expect(shown('tag:kestrel')).toEqual(['Call', 'Plan']);
    expect(shown('pinned', new Set(['Work/Plan.md']))).toEqual(['Plan']);
  });
  it('fall back to everything when the chosen one is gone', () => {
    const list = placesOf(things, notebooks, none, true);
    expect(placeStill('book:Work', list)).toBe('book:Work');
    expect(placeStill('book:Gone', list)).toBe('all');
    expect(placeStill('pinned', list)).toBe('all');
  });
});
