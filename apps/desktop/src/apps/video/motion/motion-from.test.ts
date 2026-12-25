import { describe, expect, it } from 'vitest';
import { defaultStage, isAnimated, type Composition } from './motion-format';
import { animatePrompt, fromSlide, wrap } from './motion-from';
import { blankSlide } from '../../slides/slides-format';

const empty = (): Composition => ({ version: 1, stage: defaultStage(), layers: [] });

describe('a slide as an animation', () => {
  it('breaks long words into lines, and stops at the most it may have', () => {
    expect(wrap('Spring fair on the green this Saturday', 16)).toBe('Spring fair on\nthe green this\nSaturday');
    expect(wrap('one two three four five', 3, 2)).toBe('one\ntwo…');
  });

  it('makes the kicker, title and each bullet a layer, coming in one after another, on the slide color', () => {
    const slide = { ...blankSlide(), style: 'dark' as const, kicker: 'This Saturday', title: 'Spring fair', bullets: ['Stalls', 'Food'], boxes: [{ kind: 'rect' as const, x: 70, y: 70, w: 20, h: 20, fill: '#ffcc00', text: 'Free' }, { kind: 'chart' as const, x: 0, y: 0, w: 10, h: 10 }] };
    const comp = empty();
    const made = fromSlide(slide, undefined, comp.stage, comp);
    expect(made.layers.map((l) => l.name)).toEqual(['Shape', 'Free', 'Kicker', 'Title', 'Stalls', 'Food']);
    expect(made.left).toBe(1);
    expect(made.background).toBe('#1d1a2e');
    const starts = made.layers.slice(2).map((l) => (isAnimated(l.props.opacity) ? l.props.opacity[0]!.t : -1));
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    expect(new Set(made.layers.map((l) => l.id)).size).toBe(made.layers.length);
    expect(made.layers[1]!.props.fill).toBe('#111111');
    expect(made.layers[0]!.props.x).toBe(1536);
  });
});

describe('Animate with Mobius', () => {
  it('names the layers, the chosen one and the playhead, and points at the format', () => {
    const comp = empty();
    comp.layers.push({ id: 'l1', kind: 'text', name: 'Title', in: 0, out: 4, text: 'Hi', props: { x: 1, y: 1, w: 1, h: 1, scale: 1, rotation: 0, opacity: 1, fill: '#ffffff' } });
    const p = animatePrompt('  make it bounce ', comp, comp.layers[0]!, 1.234);
    expect(p).toContain('Animate this: "make it bounce".');
    expect(p).toContain('Title (text, id l1)');
    expect(p).toContain('The chosen layer is Title (id l1).');
    expect(p).toContain('The playhead is at 1.23 s.');
    expect(p).toContain('skills.read app:motion');
  });
});
