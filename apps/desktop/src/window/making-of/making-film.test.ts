import { describe, expect, it } from 'vitest';
import { chosen, endingOf, planFilm, shotsOf, whenAt, type Piece } from './making-film';
import { changesOf, linesOf, reworded, withoutAmounts } from './making-pieces';

const DAY = 24 * 3_600_000;
const piece = (name: string, first: number, points = 1, app: Piece['app'] = 'docs'): Piece => ({ app, name, size: [700, 500], whens: Array.from({ length: points }, (_, i) => (first + i) * DAY), shares: Array.from({ length: points }, () => 1 / points), draw: () => undefined });

describe('planFilm', () => {
  it('shows every piece in turn from the title to the end, and pulls back to all of them', () => {
    const film = planFilm('Sunroom', [piece('Ideas', 0, 3), piece('Costs', 2), piece('Plan', 5, 9)], 30, 'wide');
    expect(film.placed[0]!.from).toBe(film.opening);
    film.placed.slice(1).forEach((p, i) => expect(p.from).toBe(film.placed[i]!.to));
    expect(film.placed.at(-1)!.to).toBeCloseTo(film.all);
    // What changed more is on screen longer.
    const [ideas, costs, plan] = film.placed.map((p) => p.to - p.from);
    expect(plan!).toBeGreaterThan(ideas!);
    expect(ideas!).toBeGreaterThan(costs!);
    const last = film.views.at(-1)!, left = Math.min(...film.placed.map((p) => p.x)), right = Math.max(...film.placed.map((p) => p.x + p.piece.size[0]));
    expect(last.x - last.w / 2).toBeLessThan(left);
    expect(last.x + last.w / 2).toBeGreaterThan(right);
    // No two lie over each other.
    for (const a of film.placed) for (const b of film.placed) if (a !== b) expect(a.x + a.piece.size[0] <= b.x || b.x + b.piece.size[0] <= a.x || a.y + a.piece.size[1] <= b.y || b.y + b.piece.size[1] <= a.y).toBe(true);
  });

  it('is cut into shots that follow each other over the whole film', () => {
    const shots = shotsOf(planFilm('Sunroom', [piece('Ideas', 0), piece('Costs', 2)], 15, 'tall'));
    expect(shots.map((s) => s.name)).toEqual(['Title', 'Ideas', 'Costs', 'Everything']);
    expect(shots[0]!.from).toBe(0);
    expect(shots.at(-1)!.to).toBe(15);
    shots.slice(1).forEach((s, i) => expect(s.from).toBeCloseTo(shots[i]!.to));
  });
});

it('a short film has the pieces that changed most, in the order they were begun', () => {
  const all = [piece('Late', 9, 5), piece('Once', 1), piece('Also once', 2), piece('Early', 0, 4), piece('Mid', 4, 3), piece('Two', 5, 2)];
  expect(chosen(all, 15).map((p) => p.name)).toEqual(['Early', 'Mid', 'Two', 'Late']);
});

it('the ending says how long it took and what came first', () => {
  expect(endingOf([piece('Plan', 3, 1), piece('Ideas', 0, 1, 'notes'), piece('Deck', 35, 1, 'slides')])).toBe('Five weeks, from first note to last change');
  expect(endingOf([piece('Plan', 3)])).toBe('From first draft to last change');
});

it('a piece shows the day each point was kept', () => {
  const p = piece('Plan', 1, 2);
  expect([whenAt(p, 0), whenAt(p, 0.6), whenAt(p, 1)]).toEqual([DAY, 2 * DAY, 2 * DAY]);
});

describe('what a page shows', () => {
  it('is its words, without marks, comments or pictures', () => {
    expect(linesOf('# Plan\n<!-- note -->\n\nA **glass** [room](https://a.b) ![](x.png)\n1. Floor\n- [x] Paint\n---\n')).toEqual([
      { kind: 'h1', text: 'Plan' }, { kind: 'p', text: 'A glass room' }, { kind: 'li', text: 'Floor' }, { kind: 'li', text: 'Paint' }]);
  });

  it('changes only where the words did', () => {
    expect(changesOf(['a', 'b', 'c'], ['a', 'x', 'c'], (a, b) => a === b).map((c) => `${c.is} ${c.item}`)).toEqual(['same a', 'cut b', 'new x', 'same c']);
    const now = 'Lay the floor, with heating under it', r = reworded('Lay the floor', now)!;
    expect(now.slice(r.start, now.length - r.end)).toBe(', with heating under it');
    const then = 'open to the garden and the kitchen', w = reworded('open to the kitchen', then)!;
    expect(then.slice(w.start, then.length - w.end)).toBe('garden and the ');
    expect(reworded('Glass on three sides', 'Warm floor for winter')).toBeNull();
  });

  it('can leave amounts of money out', () => {
    expect(withoutAmounts('Windows cost $16,400.50, or €2k. 3 weeks, 40 dollars.')).toBe('Windows cost $•••, or €•••. 3 weeks, ••• dollars.');
  });
});
