import { describe, expect, it } from 'vitest';
import { CITE_HOLE as C, citedSentence, closestPassage, pagesCited, type PageLine } from './doc-passage';

const page = (n: number, text: string): PageLine[] => text.split('\n').map((t, i) => ({ page: n, text: t, x: 50, y: 60 + i * 12, w: 400, h: 10 }));
const PAPER = [
  ...page(1, 'The pendulum: Rich physics from a simple system\nThe pendulum is a rich physical system. We describe a measure-\nment of the acceleration of gravity to one part in ten thousand.\nCorrections for the mass of the wire are made. The amplitude was 3.0 degrees.'),
  ...page(2, 'For small oscillations the period of a pendulum\ndepends only on its length and on the local\nacceleration of gravity, and not on its mass.\nAir changes the period by buoyancy and by damping.\nWe weighed the bob twice.'),
  ...page(3, 'References\n1. A. Author, The period of a pendulum depends on length and gravity, not on mass, J. Phys. 1 (1960).'),
];
const text = (p: ReturnType<typeof closestPassage>) => p?.marked.map((l) => l.text).join(' ');

describe('the sentence a citation is for', () => {
  it('is the one it stands in, or the one before', () => {
    const t = `First one. For small swings, the time depends on length ${C}. Measuring both gives gravity. ${C} The last.`;
    expect(citedSentence(t, t.indexOf(C))).toBe('For small swings, the time depends on length .');
    expect(citedSentence(t, t.lastIndexOf(C))).toBe('Measuring both gives gravity.');
    expect(citedSentence(`${C} showed it, e.g. here. Then more.`, 0)).toBe('showed it, e.g. here.');
    expect(citedSentence('', 0)).toBe('');
  });
});

describe('the closest passage', () => {
  it('is found by the words shared, in its own lines, and never in the reference list', () => {
    const p = closestPassage('For small swings, the period of a pendulum depends on its length and on gravity alone.', PAPER);
    expect(p).toMatchObject({ page: 2, quoted: false });
    expect(text(p)).toBe('For small oscillations the period of a pendulum depends only on its length and on the local acceleration of gravity, and not on its mass.');
    expect(p!.around.map((l) => l.page)).toEqual([2, 2, 2, 2, 2]);
  });
  it('is said to be word for word only when quoted words are there', () => {
    expect(closestPassage('They “describe a measurement of the acceleration of gravity” there.', PAPER)).toMatchObject({ page: 1, quoted: true });
    expect(closestPassage('They “describe a measurement of the acceleration of light” there.', PAPER)?.quoted ?? false).toBe(false);
  });
  it('is nothing when nothing is close', () => {
    expect(closestPassage('Lithium cells lose capacity when charged quickly in the cold.', PAPER)).toBeNull();
    expect(closestPassage('As shown.', PAPER)).toBeNull();
    expect(closestPassage('Anything at all here.', [])).toBeNull();
  });
  it('looks at the page cited first', () => {
    const twice = [...page(1, 'The period of the pendulum depends on length.'), ...page(2, 'The period of the pendulum depends on length.')];
    expect(closestPassage('The period of the pendulum depends on length.', twice)?.page).toBe(1);
    expect(closestPassage('The period of the pendulum depends on length.', twice, [2])?.page).toBe(2);
  });
  it('counts pages from the paper’s own first one', () => {
    expect(pagesCited('p. 113', '112-121')).toEqual([2]);
    expect(pagesCited('pp. 112-114', '112-121')).toEqual([1, 2, 3]);
    expect(pagesCited('p. 3', '112-121')).toEqual([3]);
    expect(pagesCited('chapter 2', undefined)).toEqual([]);
  });
});
