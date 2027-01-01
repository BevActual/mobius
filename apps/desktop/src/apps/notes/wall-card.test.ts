import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLocaleForTests } from '../../common/time/dates';
import { withBoxAt } from './note-ticks';
import { cardWhen, faceOf, heldInPlace, wallThings, writtenNote } from './wall-card';

beforeEach(() => setLocaleForTests('en-US'));
afterEach(() => setLocaleForTests(null));
const page = (path: string, modified: number, more = {}) => ({ path, title: path.split('/')[1]!.replace(/\.\w+$/, ''), modified, ...more });

describe('a note as its card', () => {
  it('has its title, words, list and first picture, as they show in the note', () => {
    const face = faceOf('---\ntags: [a]\n---\n# Trip **north**\n\n![view](Trip%20files/a.png)\nUp at *four*,\nabove the clouds.\n\n- [ ] Gloves\n- [x] ~~Hat~~\n  - [ ] Wool\n1. First\n- Dot\n\n> Said\n\n---\n', 'Trip');
    expect(face).toMatchObject({ title: 'Trip north', picture: 'Trip%20files/a.png', more: 0, recorded: false });
    expect(face.lines).toEqual([
      { kind: 'text', text: 'Up at four, above the clouds.' },
      { kind: 'tick', text: 'Gloves', done: false, at: 9, in: 0 }, { kind: 'tick', text: 'Hat', done: true, at: 10, in: 0 }, { kind: 'tick', text: 'Wool', done: false, at: 11, in: 1 },
      { kind: 'number', text: 'First', mark: '1.', in: 0 }, { kind: 'bullet', text: 'Dot', in: 0 }, { kind: 'quote', text: 'Said' },
    ]);
  });
  it('stops after a few lines and says how many more there are to tick', () => {
    const face = faceOf(`# L\n${Array.from({ length: 14 }, (_, i) => `- [ ] Thing ${i}`).join('\n')}`, 'L');
    expect([face.lines.length, face.more]).toEqual([9, 5]);
  });
  it('shows no name where the words begin with it, and the file’s where they do not', () => {
    expect(faceOf('“Make the thing you’d be sad to lose.”\n', 'Make the thing you’d be').title).toBe('');
    expect(faceOf('Rye.\n', 'Bread').title).toBe('Bread');
  });
  it('knows a recording by the heading Notes gave it', () => expect(faceOf('# Call\n\n## Meeting · 10:00 · 3:20\n', 'Call').recorded).toBe(true));
  it('leaves code, tables’ rules and web pictures as they should be', () => {
    const face = faceOf('# T\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```\n- [ ] not a box\n```\n![x](https://a.b/c.png)', 'T');
    expect(face.lines.map((l) => [l.kind, l.text])).toEqual([['text', 'A · B'], ['text', '1 · 2'], ['code', '- [ ] not a box']]);
    expect(face.picture).toBeNull();
  });
});

it('says when in the fewest words', () => {
  const now = new Date(2026, 11, 30, 15).getTime(), at = (d: number, h = 9) => cardWhen(new Date(2026, 11, d, h, 41).getTime(), now);
  expect([at(30), at(29), at(28), at(23), cardWhen(new Date(2025, 4, 2).getTime(), now)]).toEqual(['9:41 AM', 'Yesterday', 'Monday', 'December 23', 'May 2, 2025']);
});

describe('what is on the wall', () => {
  const books = {
    notes: [{ name: 'Home', pages: [page('Home/A.md', 5), page('Home/B.md', 9)] }, { name: 'Kestrel', pages: [page('Kestrel/K.md', 7)] }, { name: 'Templates', pages: [page('Templates/T.md', 99)] }],
    cards: [{ name: 'Languages', pages: [page('Languages/Spanish.json', 8)] }],
    wiki: [{ name: 'Pages', pages: [page('Pages/G.md', 1), page('Pages/H.md', 2, { links: ['Pages/G.md'] })] }, { name: 'From Mobius', pages: [page('From Mobius/D.md', 50)] }],
  };
  it('is notes, decks and pages together, without templates and drafts', () => {
    expect(wallThings(books, 'edited', null).map((t) => t.title)).toEqual(['B', 'Spanish', 'K', 'A', 'H', 'G']);
    expect(wallThings(books, 'edited', null).at(-1)).toMatchObject({ linked: 1, place: '' });
  });
  it('is the space’s own in a space, with what is in its folder', () => {
    expect(wallThings(books, 'edited', { name: 'Kestrel', holds: (kind, path) => kind === 'notes' && path === 'Home/A.md' }).map((t) => [t.title, t.place])).toEqual([['K', ''], ['A', 'Home']]);
  });
  it('keeps its order while it shows, and puts what is new first', () => {
    const all = wallThings(books, 'edited', null);
    expect(heldInPlace(all, ['notes/Home/A.md', 'notes/Home/B.md']).map((t) => t.title)).toEqual(['Spanish', 'K', 'H', 'G', 'A', 'B']);
  });
});

it('makes a note of what was written', () => {
  expect(writtenNote('  \n ')).toBeNull();
  expect(writtenNote('Groceries\nOats\nLemons')).toEqual({ title: 'Groceries', content: '# Groceries\n\nOats\nLemons\n' });
  expect(writtenNote('Ask Sam about the loan pack, before Friday if we can.')).toEqual({ title: 'Ask Sam about the loan pack, before', content: 'Ask Sam about the loan pack, before Friday if we can.\n' });
  expect(writtenNote('- [ ] Oats\n- [ ] Lemons')).toEqual({ title: 'Oats', content: '- [ ] Oats\n- [ ] Lemons\n' });
});

it('ticks the line the card shows, also when the note changed meanwhile, and none when it can’t tell', () => {
  const note = '# G\n- [ ] Oats\r\n- [x] **Tea**\n- [ ] Oats';
  expect(withBoxAt(note, 1, 'Oats', true)).toBe('# G\n- [x] Oats\r\n- [x] **Tea**\n- [ ] Oats');
  expect(withBoxAt(`New\n${note}`, 2, 'Tea', false)).toBe(`New\n${note.replace('[x]', '[ ]')}`);
  expect(withBoxAt(`New\n\n${note}`, 1, 'Oats', true)).toBeNull();
  expect(withBoxAt(note, 2, 'Tea', true)).toBeNull();
});
