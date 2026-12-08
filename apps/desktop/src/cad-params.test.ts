import { describe, expect, it } from 'vitest';
import { applyExprs, evaluate, freshName, goodName, isPlainNumber, namesIn, resolveParams } from './cad-params';

describe('CAD parameters', () => {
  it('works sums out: order, brackets, powers, units, functions in degrees', () => {
    expect(evaluate('2 + 3 * 4')).toBe(14);
    expect(evaluate('=(2 + 3) * 4')).toBe(20);
    expect(evaluate('2^3^2')).toBe(512);
    expect(evaluate('-2 * -3')).toBe(6);
    expect(evaluate('1in + 1cm')).toBeCloseTo(35.4);
    expect(evaluate('max(3, wall * 2, 1)', { wall: 2 })).toBe(4);
    expect(evaluate('cos(60) * 10')).toBeCloseTo(5);
    expect(evaluate('pi')).toBeCloseTo(Math.PI);
    expect(evaluate('width / 2 - wall', { width: 80, wall: 3 })).toBe(37);
  });

  it('says plainly what is wrong with a sum', () => {
    expect(() => evaluate('(2 + 3')).toThrow('a bracket is not closed');
    expect(() => evaluate('wall * 2')).toThrow('there is no parameter called wall');
    expect(() => evaluate('4 / 0')).toThrow('it divides by nothing');
    expect(() => evaluate('2 $ 3')).toThrow('not understood');
    expect(() => evaluate('')).toThrow('empty');
    expect(() => evaluate('sqrt 4')).toThrow('needs brackets');
  });

  it('resolves parameters in the order they use each other, and finds circles', () => {
    const { values, problems } = resolveParams([{ name: 'width', expr: 'depth * 1.5' }, { name: 'depth', expr: '40' }, { name: 'a', expr: 'b + 1' }, { name: 'b', expr: 'a + 1' }, { name: 'c', expr: 'c' }, { name: 'bad', expr: 'nope' }]);
    expect(values).toMatchObject({ depth: 40, width: 60 });
    expect(Object.keys(problems).sort()).toEqual(['a', 'b', 'bad', 'c']);
    expect(problems.c).toBe('it uses itself');
    expect(problems.a).toContain('circle');
  });

  it('remakes sizes from their sums when a parameter changes', () => {
    const shapes = [{ id: 's1', at: [0, 0, 0] as [number, number, number], size: [10, 10, 10] as [number, number, number], exprs: { 'size.0': 'width', 'size.2': 'wall * 2', 'at.2': 'oops' } }];
    const problems = applyExprs(shapes, [{ name: 'width', expr: '80' }, { name: 'wall', expr: '3' }]);
    expect(shapes[0]!.size).toEqual([80, 10, 6]);
    expect(problems).toEqual([{ id: 's1', key: 'at.2', problem: 'there is no parameter called oops' }]);
  });

  it('knows names, plain numbers and fresh names', () => {
    expect(goodName('wall_2')).toBe(true);
    expect(goodName('sqrt')).toBe(false);
    expect(goodName('2wall')).toBe(false);
    expect(goodName('in')).toBe(false);
    expect(namesIn('max(wall, 2in) + width * pi')).toEqual(['wall', 'width']);
    expect(['12', '-0.5', ' 3 ', '=3', 'wall', '2*3'].map(isPlainNumber)).toEqual([true, true, true, false, false, false]);
    expect(freshName([{ name: 'size', expr: '1' }, { name: 'size2', expr: '1' }])).toBe('size3');
  });
});
