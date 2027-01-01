import { describe, expect, it } from 'vitest';
import { unitIn, unitOf, unitSay, unitsOf, withUnit } from './sheets-units';

/** One formula under its heading, beside a length, a time, a length in cm and an angle: what it comes to, and what is wrong. */
const HEADS = ['Length (m)', 'Time (s)', 'Width (cm)', 'Angle (°)', 'Count', 'Temp (°C)', 'Mass (kg)'];
const one = (heading: string, formula: string) => {
  const u = unitsOf([[...HEADS, heading], ['1', '2', '3', '4', '5', '6', '7', formula]]), c = u.columns.find((x) => x.col === 7);
  return c?.off?.says ?? c?.made ?? null;
};

describe('units', () => {
  it('reads them as people write them', () => {
    for (const [a, b] of [['m/s²', 'm s^-2'], ['m/s^2', 'm·s⁻²'], ['N', 'kg m/s2'], ['J/(kg K)', 'm2 s-2 K-1'], ['kWh', 'kWh'], ['Ω', 'V/A']]) expect(unitSay(unitIn(a!)!), a).toEqual(unitSay(unitIn(b!)!));
    expect(unitIn('km')!.scale).toBe(1000);
    expect(unitIn('µg')!.scale).toBeCloseTo(1e-9, 20);
    for (const no of ['', '%', '10 swings', 'per year', 'out of 5', 'constructor', 'USD m', 'a/b/c']) expect(unitIn(no), no).toBeNull();
  });
  it('takes them from a heading', () => {
    expect(unitOf('Length (m)')).toMatchObject({ name: 'Length', said: 'm' });
    expect(unitOf('Heat [J/(kg K)]')).toMatchObject({ name: 'Heat', said: 'J/(kg K)' });
    expect(unitOf('Name (first)')).toBeNull();
    expect(unitOf('Length')).toBeNull();
  });
  it('works out what a formula comes to', () => {
    expect(one('Squared', '=B2^2')).toBe('s²');
    expect(one('One swing', '=B2/10')).toBe('s');
    expect(one('Speed', '=A2/B2')).toBe('m/s');
    expect(one('Force', '=G2*A2/B2^2')).toBe('N');
    expect(one('g', '=4*PI()^2*A2/B2^2')).toBe('m/s²');
    expect(one('Back', '=SQRT(B2^2)')).toBe('s');
    expect(one('Average', '=AVERAGE(A2:A9)')).toBe('m');
    expect(one('Area', '=C2*C2')).toBe('cm²');
    expect(one('Slope', '=SLOPE(B2:B9,A2:A9)')).toBe('s/m');
    expect(one('Longer', '=A2+0.5')).toBe('m');
  });
  it('says when two things can’t go together', () => {
    expect(one('Sum', '=A2+B2')).toBe('This adds m and s, which can’t go together.');
    expect(one('Sum', '=A2-C2')).toBe('This subtracts m and cm, which can’t go together.');
    expect(one('Sum', '=SUM(A2,B2)')).toBe('This adds m and s, which can’t go together.');
    expect(one('Sine', '=SIN(D2)')).toBe('SIN takes radians, and is given °.');
    expect(one('Log', '=LN(A2)')).toBe('LN takes a plain number, and is given m.');
    expect(one('Test', '=IF(A2>B2,1,2)')).toBe('This compares m and s, which can’t go together.');
  });
  it('holds a formula against its own heading', () => {
    expect(one('Squared (s)', '=B2^2')).toBe('This comes to s², and its heading says s.');
    expect(one('Length (cm)', '=A2')).toBe('This comes to m, and its heading says cm. It needs × 100.');
    expect(one('Length (km)', '=A2')).toBe('This comes to m, and its heading says km. It needs ÷ 1,000.');
    expect(one('Length (cm)', '=A2/100')).toBe('This turns m into cm the wrong way round. It needs × 100.');
    expect(one('Length (cm)', '=A2*100')).toBe('cm');
    expect(one('Speed (km/h)', '=A2/B2*3.6')).toBe('km/h');
    expect(one('Force (N)', '=G2*A2/B2^2')).toBe('N');
  });
  it('says nothing where it can’t be sure', () => {
    for (const f of ['=A2+E2', '=E2*2', '=F2+273.15', '=A2*100+C2', '=SIN(RADIANS(D2))', '=SIN(D2*PI()/180)', "='Other'!A2+B2", '=Other!B2+A2', '=VLOOKUP(A2,A2:B9,2)', '=IF(A2>1,A2,"")+B2', '=IF(E2,,1)', '=A2&" m"', '=A1', '=LOG10(A2/A3)', '=(', '="m"', '=A2:B2']) expect(one('X', f), f).toSatisfy((s: string | null) => s === null || !/[.]$/.test(s));
    expect(unitsOf([['Name', 'Total'], ['a', '=A2+B2']])).toEqual({ columns: [], off: new Map() });
  });
  it('follows a column with no unit in its heading, and one that goes round in a circle', () => {
    const u = unitsOf([['Length (m)', 'Twice', 'Sum (s)'], ['1', '=A2*2', '=B2+C1'], ['2', '=A3*2', '=B3']]);
    expect(u.columns.map((c) => [c.name, c.said, c.made, c.off?.says])).toEqual([['Length', 'm', undefined, undefined], ['Twice', '', 'm', undefined], ['Sum', 's', 'm', 'This comes to m, and its heading says s.']]);
    expect(unitsOf([['A (m)', 'B', 'C'], ['1', '=C2', '=B2']]).off.size).toBe(0);
  });
  it('says how, in the columns’ own names, and changes a heading’s unit', () => {
    const how = (f: string) => unitsOf([['Ten swings (s)', 'x'], ['1', f]]).columns[1]?.how;
    expect([how('=A2/10'), how('=$A2^2'), how('=A2*A2'), how('=AVERAGE(A2:A3)')]).toEqual(['Ten swings ÷ 10', 'Ten swings²', 'Ten swings × Ten swings', undefined]);
    expect([withUnit('Length (m)', 'cm'), withUnit('Length', ' m '), withUnit('Length (m)', '')]).toEqual(['Length (cm)', 'Length (m)', 'Length']);
  });
  it('counts every cell that doesn’t agree', () => {
    const u = unitsOf([['Length (m)', 'Time (s)', 'Sum'], ...Array.from({ length: 5 }, (_, i) => ['1', '2', `=A${i + 2}+B${i + 2}`])]);
    expect(u.columns[2]!.off).toEqual({ row: 1, cells: 5, says: 'This adds m and s, which can’t go together.' });
    expect(u.off.get('1:2')).toMatchObject({ mixed: true });
    expect([...u.off.keys()]).toEqual(['1:2', '2:2', '3:2', '4:2', '5:2']);
  });
});
