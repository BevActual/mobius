import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_CARDS } from '@mobius/shared';
import { answerTitle, fits, formOf, givesOf, goesInto, handTo, linesOf, listOf, pictureFile, takeFor, takersOf, underTitle, waysFor } from './handing';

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
    for (const form of ['picture', 'lines'] as const) {
      const takes = takersOf([form]);
      expect(takes.map((t) => t.app)).toEqual([...(form === 'lines' ? ['calendar'] : []), 'board', 'docs', 'mail', 'notes', 'slides', ...(form === 'picture' ? ['video'] : [])].sort((a, b) => APP_CARDS.findIndex((c) => c.id === a) - APP_CARDS.findIndex((c) => c.id === b)));
      for (const t of takes) expect(t.as && t.fresh).toBeTruthy();
    }
    expect(takersOf(['table']).map((t) => t.app)).toEqual(['docs', 'notes', 'sheets', 'slides']);
    for (const c of APP_CARDS) if ((c.gives || c.takes) && c.id !== 'mail' /* An email is no file; Mail writes a draft. */) expect(c.things.length, c.id).toBeGreaterThan(0);
  });
});

describe('lines', () => {
  it('lose what marks a list, and a ticked one is still a line', () => {
    expect(linesOf('- [ ] Call Ruth by Friday\n\n2. Pack\r\n[x] Tent\n---\n• 3 pegs')).toEqual(['Call Ruth by Friday', 'Pack', 'Tent', '3 pegs']);
  });
  it('are a list that says what they say', () => {
    expect(listOf(['2 * 3 [a]', 'my_file _so_', '<b>'])).toBe('- 2 \\* 3 \\[a\\]\n- my_file \\_so\\_\n- \\<b\\>');
  });
  it('formatted words go into documents and notes, and into a thing that is open when it takes them', () => {
    const answer = [{ from: { title: 'Plan' }, words: '# Plan\n\n| a | b |\n| - | - |\n| 1 | 2 |' }];
    expect(formOf(answer)).toBe('words');
    expect(takersOf(['words']).map((t) => t.app)).toEqual(['docs', 'notes']);
    expect(['docs/Work/Plan.md', 'notes/Work/A.md', 'slides/Work/A.md', 'docs/Work', 'docs/Work/a.png'].map((p) => goesInto(answer, p))).toEqual([true, true, false, false, false]);
  });
  it('go as lines only when all have them', () => {
    const lines = { from: { title: 'A' }, lines: ['x'] }, picture = { from: { title: 'B' }, picture: () => Promise.reject(new Error('no')) };
    expect([formOf([lines]), formOf([lines, picture]), formOf([picture])]).toEqual(['lines', 'picture', 'picture']);
  });
  it('an app is given the first form it takes: an event is a page’s words, and a slide’s lines', () => {
    const event = [{ from: { title: 'Review' }, words: '## Review', lines: ['When: Friday'] }];
    expect(waysFor(event).map((t) => `${t.app} ${t.form}`).sort()).toEqual(['board lines', 'calendar lines', 'docs words', 'mail lines', 'notes words', 'slides lines']);
  });
});

describe('films, sounds and shapes', () => {
  const make = () => Promise.reject(new Error('no'));
  it('a page takes a scene’s picture, a film its film, and another scene its shapes', () => {
    const scene = [{ from: { title: 'Shed' }, picture: make, film: make, shape: make }];
    expect(Object.fromEntries(waysFor(scene).map((t) => [t.app, t.form]))).toEqual({ board: 'picture', docs: 'picture', mail: 'picture', notes: 'picture', slides: 'picture', scene: 'shape', video: 'film' });
    expect(waysFor([{ from: { title: 'Cape' }, picture: make }]).find((t) => t.app === 'video')).toMatchObject({ form: 'picture', as: 'As a shot at the end' });
  });
  it('a film with no picture goes where films play, and a sound where it is heard', () => {
    expect(waysFor([{ from: { title: 'Logo' }, film: make }]).map((t) => t.app).sort()).toEqual(['mail', 'notes', 'slides', 'video']);
    expect(waysFor([{ from: { title: 'Tune' }, sound: make }]).map((t) => t.app).sort()).toEqual(['mail', 'notes', 'studio', 'video']);
  });
  it('things on the Desk and files fit by their kind', () => {
    expect([fits('motion/Titles/Logo.json', 'video/Trip'), fits('studio/Songs/Tune.json', 'video/Trip'), fits('cad/Bench/Lid.json', 'scene/Work/Shed.json'), fits('video/Trip', 'video/Trip')]).toEqual(['At the end', 'Under the film', 'In the scene', null]);
    expect(['Downloads/a.MP4', 'Downloads/a.wav', 'Downloads/a.glb', 'Downloads/a.zip'].map(givesOf)).toEqual([['film'], ['sound'], ['shape'], []]);
  });
  it('every form an app’s card gives is one that is made for it from its file', async () => {
    const { workParcel } = await import('../../window/desk/work-parcel');
    for (const c of APP_CARDS) for (const form of c.gives ?? []) expect(workParcel(`${c.things[0]!.folder}/A/B${c.things[0]!.ends[0] ?? ''}`), `${c.id} ${form}`).toHaveProperty(form);
  }, 30_000);
});

describe('what waits for the thing it was sent to', () => {
  const what = { files: [new File(['x'], 'Red.png', { type: 'image/png' })], lines: [], words: '', title: 'Red' };
  it('is given once, to that thing, whatever its capitals', () => {
    vi.stubGlobal('window', new EventTarget());
    handTo('docs/Trip/Plan.md', what, 1000);
    expect(takeFor('docs', 'Trip/Other.md', 1000)).toBeNull();
    expect(takeFor('notes', 'Trip/Plan.md', 1000)).toBeNull();
    expect(takeFor('docs', 'trip/plan.md', 1000)).toEqual(what);
    expect(takeFor('docs', 'Trip/Plan.md', 1000)).toBeNull();
  });
  it('is let go when the thing did not open in time', () => {
    vi.stubGlobal('window', new EventTarget());
    handTo('docs/Trip/Plan.md', what, 1000);
    expect(takeFor('docs', 'Trip/Plan.md', 60_000)).toBeNull();
  });
});

it('a picture is a file named after the thing, without what a file name can’t have', async () => {
  const got = await pictureFile('data:image/jpeg;base64,AAAA', 'Lid: top/bottom');
  expect([got.name, got.type, got.size]).toEqual(['Lid top bottom.jpg', 'image/jpeg', 3]);
});

it('a new document of an answer is named by its own heading, or after the thread', () => {
  expect(answerTitle('Here it is.\n\n## **Next** steps\n\n- One', 'Plan')).toBe('Next steps');
  expect(answerTitle('Just words, 5 # 3.', ' Plan the move ')).toBe('Plan the move');
});

it('a page named after an email does not say its name twice', () => {
  expect(underTitle('## Re: Lamp \\*new\\*\n\n*From Ruth*\n\nHello', 'Re: Lamp *new*')).toBe('*From Ruth*\n\nHello');
  expect(underTitle('## Plan\n\nHello', 'Lamp')).toBe('## Plan\n\nHello');
  expect(underTitle('## Lamp', 'Lamp')).toBe('## Lamp');
});
