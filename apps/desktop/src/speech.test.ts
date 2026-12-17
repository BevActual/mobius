import { describe, expect, it } from 'vitest';
import { SPEECH_IDLE, isSpeaking, readAloudNow, speakableUpTo, speechNext, speechParts, spokenText } from './speech';

describe('reading replies aloud', () => {
  it('speaks one reply at a time: starting another takes over, and stop ends it', () => {
    let s = speechNext(SPEECH_IDLE, { kind: 'start', id: 'a' });
    expect(s).toEqual({ state: 'loading', id: 'a' });
    s = speechNext(s, { kind: 'ready', id: 'a' });
    expect(isSpeaking(s, 'a')).toBe(true);
    s = speechNext(s, { kind: 'start', id: 'b' });
    expect(isSpeaking(s, 'a')).toBe(false);
    expect(isSpeaking(s, 'b')).toBe(true);
    expect(speechNext(s, { kind: 'stop' })).toEqual(SPEECH_IDLE);
  });

  it('ignores a late answer for a reply no longer asked for', () => {
    const s = speechNext(speechNext(SPEECH_IDLE, { kind: 'start', id: 'a' }), { kind: 'start', id: 'b' });
    expect(speechNext(s, { kind: 'ready', id: 'a' })).toEqual(s);
    expect(speechNext(s, { kind: 'ended', id: 'a' })).toEqual(s);
    expect(speechNext(s, { kind: 'failed', id: 'a', error: 'x', setup: false })).toEqual(s);
  });

  it('says why it could not speak, and whether Settings, Models is the place to fix it', () => {
    const s = speechNext(speechNext(SPEECH_IDLE, { kind: 'start', id: 'a' }), { kind: 'failed', id: 'a', error: 'Speaking is off.', setup: true });
    expect(s).toEqual({ state: 'failed', id: 'a', error: 'Speaking is off.', setup: true });
    expect(speechNext(speechNext(s, { kind: 'start', id: 'a' }), { kind: 'ended', id: 'a' })).toEqual(SPEECH_IDLE);
  });

  it('reads a reply by itself only when chosen, once, as its turn ends', () => {
    const reply = { id: 'r1', text: 'Hello.' };
    expect(readAloudNow(true, true, false, reply, null)).toBe(true);
    expect(readAloudNow(false, true, false, reply, null)).toBe(false);
    expect(readAloudNow(true, false, false, reply, null)).toBe(false);
    expect(readAloudNow(true, true, true, reply, null)).toBe(false);
    expect(readAloudNow(true, true, false, reply, 'r1')).toBe(false);
    expect(readAloudNow(true, true, false, { id: 'r2', text: '  ' }, null)).toBe(false);
  });
});

describe('spokenText', () => {
  it('reads markdown as words: no marks, link text without its address, no code', () => {
    const md = '# Garden\n\n- [ ] Plant the **tulips**\n- See [the guide](https://x.test/a)\n\n```\nlet x = 1;\n```\n\n> Quoted _line_\n\n![photo](a.png)';
    expect(spokenText(md)).toBe('Garden.\n\nPlant the tulips\nSee the guide\n\nQuoted line');
  });
});

describe('speechParts', () => {
  it('keeps short text whole and gives each paragraph a pause', () => {
    expect(speechParts('Hello there.\n\nA list item\n\nDone')).toEqual(['Hello there. A list item. Done.']);
  });
  it('splits long text at sentences, each part under the limit', () => {
    const sentence = 'This sentence is about forty characters. ';
    const parts = speechParts(sentence.repeat(30), 200);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.every((p) => p.length <= 200)).toBe(true);
    expect(parts.join(' ').split('This sentence').length - 1).toBe(30);
  });
  it('cuts a sentence longer than the limit at a space', () => {
    const parts = speechParts('word '.repeat(100), 120);
    expect(parts.every((p) => p.length <= 120 && !p.startsWith(' '))).toBe(true);
  });
  it('leaves out parts with nothing to say', () => {
    expect(speechParts(' \n\n ... ')).toEqual([]);
  });
});

describe('a title with a full stop', () => {
  it('does not end the part', () => {
    expect(speechParts('Dr. Chen came.\n\nThen Mr. Box.', 16)).toEqual(['Dr. Chen came.', 'Then Mr. Box.']);
  });
});

describe('the first part', () => {
  it('is short, and each next part at most a quarter longer than the one before', () => {
    const text = 'One two three. Four five six. Seven eight nine. Ten eleven twelve.';
    expect(speechParts(text, 40, 15)).toEqual(['One two three.', 'Four five six.', 'Seven eight nine.', 'Ten eleven twelve.']);
    const parts = speechParts('Word word. '.repeat(40), 60, 20);
    parts.forEach((p, i) => expect(p.length).toBeLessThanOrEqual(Math.min(60, Math.round(20 * 1.25 ** i))));
    expect(parts.at(-2)!.length).toBeGreaterThan(40);
  });
});

describe('titles read aloud', () => {
  it('are said in full', () => {
    expect(spokenText("Dr. Chen's ferries and Mr. Box.")).toBe("Doctor Chen's ferries and Mister Box.");
  });
});

describe('speakableUpTo', () => {
  it('reads a reply as it comes, a whole sentence at a time', () => {
    const text = 'Sure. I found three files with Dr. Chen in them and I am still look';
    const first = speakableUpTo(text, 0, false);
    expect(text.slice(0, first)).toBe('Sure. I found three files with Dr. Chen in them and I am still look'.slice(0, 'Sure.'.length));
    expect(speakableUpTo(text, first, false)).toBe(first);
    expect(speakableUpTo(text, first, true)).toBe(text.length);
    const more = `${text}ing. Next`;
    expect(more.slice(first, speakableUpTo(more, first, false)).trim()).toBe('I found three files with Dr. Chen in them and I am still looking.');
  });

  it('waits for a paragraph or a code block to close', () => {
    expect(speakableUpTo('A list\n\n- one', 0, false)).toBe('A list\n\n'.length);
    const fence = '`'.repeat(3);
    const code = 'Run this.\n\n' + fence + 'sh\nnpm test. Then\n';
    expect(speakableUpTo(code, 0, false)).toBe('Run this.\n\n'.length);
    expect(speakableUpTo(code + fence + '\n\nDone. ', 0, false)).toBe((code + fence + '\n\nDone.').length);
  });
});

describe('speechParts, opening phrase first', () => {
  it('says the opening phrase alone when the first sentence is long', () => {
    const text = 'Sure, I moved the meeting with Dana to Thursday at three and told everyone invited. Anything else?';
    expect(speechParts(text, 500, 100, true)[0]).toBe('Sure,');
    expect(speechParts(text, 500, 100, true).join(' ')).toBe(speechParts(text, 500, 100).join(' '));
    expect(speechParts('Yes, done.', 500, 100, true)).toEqual(['Yes, done.']);
    expect(speechParts(text, 500, 100)[0]).not.toBe('Sure,');
    // A long rest is cut once more at its next phrase break; the opening keeps its comma and gets no full stop.
    const long = 'Sure, I found the file you were looking for, but it was last changed in March.';
    expect(speechParts(long, 500, 100, true)).toEqual(['Sure,', 'I found the file you were looking for,', 'but it was last changed in March.']);
  });
});

