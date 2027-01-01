import { describe, expect, it } from 'vitest';
import { laidIn, loudStretches, mouthsOf, nearestDrawn, placeFaces, placeMouths, reworded, shareOut, timeWords, type Pose, type Spoken } from './paint-mouths';

const said = (w: string) => mouthsOf(w).join(' ');
/** A sound 60 readings a second, loud (90) in the stretches given, near silent out of them. */
const loud = (seconds: number, ...on: [number, number][]) => ({ rate: 60, heights: Array.from({ length: seconds * 60 }, (_, i) => (on.some(([a, b]) => i / 60 >= a && i / 60 < b) ? 90 : 2)) });

describe('the mouths a word is said with', () => {
  it('goes by the spelling, and knows the common words that are not said as they are spelled', () => {
    expect(said('moon')).toBe('mbp oo c');
    expect(said('time')).toBe('c ah ee mbp');
    expect(said('bone')).toBe('mbp oh c');
    expect(said('five')).toBe('fv ah ee fv');
    expect(said('little')).toBe('lth ee c lth');
    expect(said('father')).toBe('fv ah lth c');
    expect(said('Hello,')).toBe('c ee lth oh');
    expect(said('you’re')).toBe('c oh c');
    expect(said('2')).toBe('c oo');
    expect(said('—')).toBe('');
  });
  it('takes the nearest mouth there is', () => {
    const drawn = new Set<Pose>(['mbp', 'ah', 'blink']);
    expect([nearestDrawn('ah', drawn), nearestDrawn('oo', drawn), nearestDrawn('rest', drawn), nearestDrawn('ee', drawn)]).toEqual(['ah', 'mbp', 'mbp', 'ah']);
    expect(nearestDrawn('ah', new Set(['blink']))).toBe(null);
  });
});

describe('where the words fall', () => {
  it('puts each word where the voice is loud, and the pause between them where it is quiet', () => {
    const s = timeWords({ from: 0.5, to: 2.5, text: 'Hey moon' }, loud(3, [0.5, 1], [1.8, 2.5]));
    expect(s.words.map((w) => w.text)).toEqual(['Hey', 'moon']);
    expect(s.words[0]!.from).toBeCloseTo(0.5, 1);
    expect(s.words[0]!.to).toBeLessThan(1.25);
    expect(s.words[1]!.from).toBeGreaterThan(1.5);
    expect(s.words[1]!.from).toBeLessThan(1.9);
    expect(s.words[1]!.to).toBeCloseTo(2.5, 1);
    // In order, touching or apart, never over each other.
    s.parts.forEach((p, i) => { expect(p.to).toBeGreaterThan(p.from); if (i) expect(p.from).toBeGreaterThanOrEqual(s.parts[i - 1]!.to - 1e-9); });
  });
  it('copes with more words than there is time for, and with none', () => {
    const s = timeWords({ from: 0, to: 0.3, text: 'many many words said in almost no time at all by nobody' }, loud(1, [0, 0.3]));
    expect(s.parts.length).toBeGreaterThan(5);
    expect(s.parts[s.parts.length - 1]!.to).toBeLessThanOrEqual(0.301);
    expect(timeWords({ from: 0, to: 1, text: '…' }, loud(1, [0, 1]))).toEqual({ words: [], parts: [] });
  });
  it('shares typed words out over the stretches someone speaks in; one word put right stays in its place', () => {
    const at: [number, number][] = [[0, 1], [2, 4]];
    expect(shareOut('one two three four five six', at).map((s) => [s.from, s.text])).toEqual([[0, 'one two'], [2, 'three four five six']]);
    const heard = [{ from: 0, to: 1, text: 'Hay moon' }, { from: 2, to: 4, text: 'wait for me' }];
    expect(reworded(heard, 'Hey moon, wait for me', at).map((s) => s.text)).toEqual(['Hey moon,', 'wait for me']);
    expect(reworded(heard, 'Wait', at)).toEqual(shareOut('Wait', at));
  });
});

describe('the frames they show on', () => {
  const w = { at: 3, from: 0, fps: 24, last: 74 };
  const spoken: Spoken[] = [timeWords({ from: 0.5, to: 2.5, text: 'Hey moon, my friend' }, loud(3, [0.5, 1], [1.2, 2.5]))];
  it('covers the voice from its first frame to its last with no gap, resting where nobody speaks', () => {
    const all = placeMouths(spoken, w);
    expect(all[0]).toMatchObject({ pose: 'rest', cel: { at: 3 } });
    expect(all[0]!.cel.hold).toBeGreaterThan(8);
    expect(all[all.length - 1]!.pose).toBe('rest');
    let next = 3;
    all.forEach((p, i) => { expect(p.cel.at).toBe(next); expect(p.cel.hold).toBeGreaterThan(1); next += p.cel.hold; if (i) expect(p.pose).not.toBe(all[i - 1]!.pose); });
    expect(next).toBe(75);
    // Both the m of "moon" and the m of "my" close the lips.
    expect(all.filter((p) => p.pose === 'mbp').length).toBe(2);
    expect(all.some((p) => p.pose === 'oo')).toBe(true);
  });
  it('starts into the sound with it, and on ones at a low speed', () => {
    const late = placeMouths(spoken, { ...w, from: 0.5, last: 50 });
    expect(late[0]!.pose).not.toBe('rest');
    expect(placeMouths(spoken, { at: 1, from: 0, fps: 8, last: 24 }).reduce((n, p) => n + p.cel.hold, 0)).toBe(24);
    expect(placeMouths([], w)).toEqual([{ pose: 'rest', cel: { at: 3, hold: 72 } }]);
  });
  it('blinks now and then and lifts the brows once a phrase, within the voice', () => {
    const long = { at: 1, from: 0, fps: 24, last: 480 };
    const faces = placeFaces([timeWords({ from: 1, to: 4, text: 'wait for me over there' }, loud(20, [1, 4]))], long, loud(20, [1, 4]));
    const blinks = faces.filter((f) => f.pose === 'blink');
    expect(blinks.length).toBeGreaterThan(3);
    expect(blinks.length).toBeLessThan(10);
    for (const f of faces) expect(f.cel.at + f.cel.hold - 1).toBeLessThanOrEqual(480);
    expect(faces.filter((f) => f.pose === 'brows').length).toBe(1);
  });
});

describe('mouths laid into a row', () => {
  const ah = (at: number, hold: number) => ({ pose: 'ah' as const, cel: { at, hold } });
  it('takes the place of the mouths that were there, and goes round drawings of the person’s own', () => {
    const row = [{ id: 'early', pose: 'rest', cel: { at: 1, hold: 6 } }, { id: 'mid', pose: 'ah', cel: { at: 7, hold: 3 } }, { id: 'own', cel: { at: 10, hold: 2 } }, { id: 'late', pose: 'ee', cel: { at: 12, hold: 6 } }];
    const { kept, placed } = laidIn(row, [ah(5, 4), ah(9, 6)], 5, 14);
    expect(kept.map((d) => [d.id, d.cel.at, d.cel.hold])).toEqual([['early', 1, 4], ['own', 10, 2], ['late', 15, 3]]);
    expect(placed).toEqual([ah(5, 5), ah(12, 3)]);
  });
  it('finds where someone speaks by loudness alone', () => {
    const heights = Array.from({ length: 300 }, (_, i) => ((i >= 50 && i < 100) || (i >= 110 && i < 150) || (i >= 220 && i < 260) ? 60 : 1));
    expect(loudStretches({ heights, rate: 100 })).toEqual([[0.5, 1.5], [2.2, 2.6]]);
  });
});
