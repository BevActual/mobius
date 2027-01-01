import { describe, expect, it } from 'vitest';
import { checkSteps, linesOf } from './math-steps';

const states = (...lines: string[]) => checkSteps(lines.join(' \\\\ '))!.map((s) => s.state).join(' ');

describe('steps of math', () => {
  it('follows a derivation, and stops at the first line that does not follow', () => {
    const got = checkSteps(String.raw`\begin{aligned} T &= 2\pi\sqrt{\frac{L}{g}} \\ T^2 &= 4\pi^2 L/g \\ g &= \frac{4\pi^2 L}{T^2} \\ g &= \frac{2\pi^2 L}{T^2} \\ L &= 3 \end{aligned}`)!;
    expect(got.map((s) => s.state)).toEqual(['start', 'follows', 'follows', 'wrong', 'after']);
    expect(got[3]!.why).toMatch(/^With T = \d and L = \d, the lines above give g = [\d.]+, and this one gives [\d.]+\. The right side is half of what it should be\.$|^With L = \d and T = \d, .* half of what it should be\.$/);
  });
  it('knows what is always true, what is new, and what is given', () => {
    expect(states('(a+b)^2 = a^2 + 2ab + b^2')).toBe('always');
    expect(states('(a+b)^2', '= a^2 + b^2')).toBe('start wrong');
    expect(states('(a+b)^2', '= a^2 + 2ab + b^2')).toBe('start always');
    expect(states('F = ma', 'E = F d', 'E = m a d')).toBe('start new follows');
    expect(states('v = \\frac{d_1}{t}', 't = 3', 'v = \\frac{d_1}{3}')).toBe('start given follows');
    expect(states('\\sin^2 x + \\cos^2 x = 1', '\\sin 2x = 2 \\sin x \\cos x')).toBe('always always');
  });
  it('solves for a letter, takes either root, and catches a slip', () => {
    expect(states('2x + 3 = 11', '2x = 8', 'x = 4')).toBe('start follows follows');
    expect(states('2x + 3 = 11', '2x = 14')).toBe('start wrong');
    expect(states('x^2 = 9', 'x = -3')).toBe('start follows');
    expect(states('x^2 - x - 6 = 0', '(x-3)(x+2) = 0', 'x = 3')).toBe('start follows follows');
    expect(states('ax^2 + bx + c = 0', 'x = \\frac{-b + \\sqrt{b^2 - 4ac}}{2a}')).toMatch(/^start (follows|unread)$/);
    expect(states('E = \\frac{1}{2} m v^2', 'v = \\sqrt{\\frac{E}{2m}}')).toBe('start wrong');
    expect(states('\\ln y = a x + b', 'y = e^{ax+b}', 'y = e^{ax} + e^{b}')).toBe('start follows wrong');
  });
  it('reads derivatives, definite integrals and sums', () => {
    expect(states('\\frac{d}{dx} x^3 = 3x^2')).toBe('always');
    expect(states('\\int_0^a x^2 \\,dx = \\frac{a^3}{3}')).toBe('always');
    expect(states('A = \\int_0^r 2\\pi s \\, ds', 'A = \\pi r^2')).toBe('start follows');
    expect(states('S = \\sum_{k=1}^{4} k', 'S = 10')).toBe('start follows');
    expect(states('y = \\frac{d}{dx} \\sin x', 'y = -\\cos x')).toBe('start wrong');
  });
  it('allows for rounding', () => {
    expect(states('g = \\frac{4\\pi^2 \\cdot 1}{2.007^2}', 'g = 9.80')).toBe('start rounded');
    expect(states('g = 4\\pi^2 / 2.007^2 = 9.80')).toBe('rounded');
    expect(states('g = \\frac{4\\pi^2}{2.007^2}', 'g = 4.90')).toBe('start wrong');
    expect(states('2 + 2 = 5')).toBe('wrong');
  });
  it('leaves alone what it cannot read or be sure of', () => {
    for (const odd of ['y\' = 2x', '\\vec{F} = m\\vec{a}', 'a \\approx b', 'e^{i\\pi} = -1', '\\int x \\,dx = \\frac{x^2}{2} + C', '\\lim_{x \\to 0} x = 0', 'a/bc = d', '\\frac{dy}{dx} = 2x', 'A = \\begin{pmatrix} 1 \\end{pmatrix}']) expect(checkSteps(odd)?.map((s) => s.state) ?? ['unread']).toEqual(['unread']);
    expect(states('f(x) = x^2', 'f(3) = 9')).toBe('unread unread');
    expect(states('x + y = 5', 'x - y = 1')).toBe('start wrong');
    expect(checkSteps('x + y = 5 \\\\ x - y = 1 \\\\ x = 3', new Set(['x - y = 1']))!.map((s) => s.state)).toEqual(['start', 'given', 'follows']);
    expect(states('E = mc^2', 'a \\approx b', 'E = 2mc^2')).toBe('start unread unread');
    expect(linesOf('a &= b \\tag{1} \\\\[2pt] &= c,')).toEqual(['a  = b', '= c']);
  });
  it('is quick', () => {
    const at = performance.now();
    checkSteps(Array.from({ length: 12 }, (_, k) => `${k + 1} a b^2 = ${k + 1} c \\sqrt{d + e_1}`).join('\\\\'));
    expect(performance.now() - at).toBeLessThan(1500);
  });
});
