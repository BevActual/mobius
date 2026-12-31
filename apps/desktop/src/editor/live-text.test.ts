import { afterEach, describe, expect, it } from 'vitest';
import { applyText, cameFrom, carried, carriedAll, LiveText, stepPast, stopLiveTextHeartbeat, textStep } from './live-text';
import { host } from './live-host.fake';
import type { LiveApi } from './live-document';

afterEach(() => stopLiveTextHeartbeat());

/** A window showing one text, as useNotes does: what it shows, whether it saves, and the live copy behind it. */
function window_(api: LiveApi, path: string, text: string, accept?: (t: string) => boolean) {
  const w = { text, owner: [] as boolean[], doc: null as unknown as LiveText, type(next: string) { w.text = next; w.doc.changed(next); } };
  w.doc = new LiveText(api, path, { text: () => w.text, show: (t) => { w.text = t; }, accept }, (o) => w.owner.push(o));
  return w;
}

describe('text steps', () => {
  it('finds the one replacement between two texts', () => {
    expect(textStep('abc', 'abc')).toBeNull();
    expect(textStep('hello world', 'hello there world')).toEqual({ from: 6, to: 6, insert: 'there ' });
    expect(textStep('aaa', 'aa')).toEqual({ from: 2, to: 3, insert: '' });
    const s = textStep('{"a":1,"b":2}', '{"a":1,"b":3,"c":4}')!;
    expect(applyText('{"a":1,"b":2}', s)).toBe('{"a":1,"b":3,"c":4}');
  });

  it('two changes made at once end on the same text whichever is put first', () => {
    const texts = ['', 'a', 'hello world', 'one two three four', '{"x":[1,2,3],"y":"z"}'];
    let seed = 7;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % (n + 1); };
    const any = (t: string) => { const a = rand(t.length); const b = a + rand(t.length - a); return { from: a, to: b, insert: ['', 'Q', 'xy', 'long insert'][rand(3)]! }; };
    for (const t of texts) {
      for (let i = 0; i < 300; i++) {
        const first = any(t);
        const second = any(t);
        // The host takes `first`, then `second` moved past it; the window that made `second` sees the same.
        const there = applyText(applyText(t, first), stepPast(second, first));
        // Apart from each other, each change lands as made: the same text as making them one after the other by hand.
        if (first.to < second.from) expect(there).toBe(applyText(applyText(t, second), first));
        if (second.to < first.from) expect(there).toBe(applyText(applyText(t, first), second));
        // Neither one's new words are lost to the other unless it replaced the very spot.
        if (first.insert && !(second.from < first.from && second.to > first.from)) expect(there).toContain(first.insert);
      }
    }
    // Two inserts at one place: the one put first comes first.
    expect(applyText(applyText('ab', { from: 1, to: 1, insert: 'X' }), stepPast({ from: 1, to: 1, insert: 'Y' }, { from: 1, to: 1, insert: 'X' }))).toBe('aXYb');
    // A deletion around what the other changed takes it too (a whole object deleted while one of its values changed);
    // one that only overlaps it keeps the other's new words.
    expect(applyText(applyText('abcdef', { from: 2, to: 4, insert: 'ZZ' }), stepPast({ from: 1, to: 5, insert: '' }, { from: 2, to: 4, insert: 'ZZ' }))).toBe('af');
    expect(applyText(applyText('abcdef', { from: 2, to: 4, insert: 'ZZ' }), stepPast({ from: 3, to: 5, insert: '' }, { from: 2, to: 4, insert: 'ZZ' }))).toBe('abZZf');
  });

  it('an undo step held as a whole text takes in a change made elsewhere', () => {
    // Here: a line was added; elsewhere another line was changed.
    expect(carried('# Deck\nOne\n', '# Deck\nOne\nTwo\n', '# Deck!\nOne\nTwo\n')).toBe('# Deck!\nOne\n');
    // Elsewhere the very line this one differs on was changed: it cannot be carried, so the history goes.
    expect(carriedAll(['# Deck\nOne\n'], '# Deck\nOne more\n', '# Deck\nOne more!\n')).toBeNull();
    // JSON is carried by its values, even laid out otherwise than the app writes it (as read from the file).
    const read = JSON.stringify({ items: [{ id: 'a', text: 'Walkable' }, { id: 'b', text: 'Under $6k' }] });
    const before = JSON.stringify({ items: [{ id: 'a', text: 'Walkable' }] }, null, 2);
    const after = JSON.stringify({ items: [{ id: 'a', text: 'Walkable town' }, { id: 'c', text: 'New' }] }, null, 2);
    expect(JSON.parse(carried(read, before, after)!)).toEqual({ items: [{ id: 'a', text: 'Walkable town' }, { id: 'c', text: 'New' }, { id: 'b', text: 'Under $6k' }] }); // new there: after what it follows there
    // Taken away elsewhere: it stays away when this step is undone.
    expect(JSON.parse(carried(read, read, JSON.stringify({ items: [{ id: 'b', text: 'Under $6k' }] }))!)).toEqual({ items: [{ id: 'b', text: 'Under $6k' }] });
  });
});

describe('LiveText', () => {
  it('keeps what is changed before the copy has come, with what the copy has', async () => {
    const { api, flush } = host();
    const a = window_(api, 'slides/deck.md', '# One\n\nFirst.\n');
    await a.doc.start();
    a.type('# One\n\nFirst.\nLast.\n');
    await flush();
    // Read from the file, which another program wrote; changed at once.
    const b = window_(api, 'slides/deck.md', '# One\n\nFirst.\n');
    const joining = b.doc.start();
    b.type('# One and two\n\nFirst.\n');
    await joining;
    await flush();
    expect(b.text).toBe('# One and two\n\nFirst.\nLast.\n');
    expect(a.text).toBe(b.text);
    // Nothing else had been changed: it is this window's text.
    const c = host();
    const d = window_(c.api, 'slides/deck.md', 'x');
    await d.doc.start();
    const e = window_(c.api, 'slides/deck.md', 'x');
    const opening = e.doc.start();
    e.type('x y');
    await opening;
    await c.flush();
    expect([d.text, e.text]).toEqual(['x y', 'x y']);
  });
  it('a window opening a text another has open shows that copy, and changes go both ways', async () => {
    const { api, flush } = host();
    const a = window_(api, 'slides/deck.md', '# One');
    await a.doc.start();
    expect(a.doc.owner).toBe(true);
    a.type('# One\n\nTwo');
    const b = window_(api, 'slides/deck.md', '# One'); // read from the file, which does not have "Two" yet
    await b.doc.start();
    await flush();
    expect(b.text).toBe('# One\n\nTwo');
    expect(cameFrom(b.text)).toBe('# One');
    expect(b.doc.owner).toBe(false);
    b.type('# One!\n\nTwo');
    await flush();
    expect(a.text).toBe('# One!\n\nTwo');
    a.type('# One!\n\nTwo\n\nThree');
    await flush();
    expect(b.text).toBe('# One!\n\nTwo\n\nThree');
  });

  it('changes made at once in two windows end the same in both', async () => {
    const { api, flush } = host();
    const a = window_(api, 'boards/b.json', 'start middle end');
    await a.doc.start();
    const b = window_(api, 'boards/b.json', 'start middle end');
    await b.doc.start();
    await flush();
    a.type('START middle end');
    b.type('start middle END');
    b.type('start middle END!');
    await flush();
    expect(a.text).toBe('START middle END!');
    expect(b.text).toBe('START middle END!');
  });

  it("a change that would break the other window's JSON gives way", async () => {
    const { api, flush } = host();
    const json = (t: string) => { try { JSON.parse(t); return true; } catch { return false; } };
    const a = window_(api, 'designs/d.json', '{"n":"a"}', json);
    await a.doc.start();
    const b = window_(api, 'designs/d.json', '{"n":"a"}', json);
    await b.doc.start();
    await flush();
    // Both replace the same value at once: the host keeps the first, the second window takes it.
    a.type('{"n":"b"}');
    b.type('{"n":7}');
    await flush();
    expect(json(a.text)).toBe(true);
    expect(a.text).toBe(b.text);
  });

  it('when the owner leaves, the other window owns the text', async () => {
    const { api, flush } = host();
    const a = window_(api, 'cad/p.json', '{}');
    await a.doc.start();
    const b = window_(api, 'cad/p.json', '{}');
    await b.doc.start();
    await flush();
    a.doc.stop();
    await flush();
    expect(b.owner.at(-1)).toBe(true);
  });
});
