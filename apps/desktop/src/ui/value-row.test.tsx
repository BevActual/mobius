import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TextRow, ValueRow, dragged } from './ValueRow';

const noop = () => {};

describe('a setting without a box', () => {
  it('names its field, so it is found by its name', () => {
    const html = renderToStaticMarkup(<ValueRow label="Width" value={2.4} min={0} max={10} step={0.1} unit="m" onChange={noop} />);
    const id = /for="([^"]+)"/.exec(html)![1]!;
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain('type="number"');
    expect(html).toContain('value="2.4"');
  });
  it('has the same row for words', () => {
    expect(renderToStaticMarkup(<TextRow label="Name" value="Kitchen" onChange={noop} />)).toContain('value="Kitchen"');
  });
});

describe('dragging the name', () => {
  it('goes in whole steps, finer with Shift, and stops at the ends', () => {
    expect(dragged(1, 3, 0.1, 0, 5)).toBe(1);
    expect(dragged(1, 12, 0.1, 0, 5)).toBe(1.3);
    expect(dragged(1, -12, 0.1, 0, 5)).toBe(0.7);
    expect(dragged(1, 12, 0.1, 0, 5, true)).toBe(1.03);
    expect(dragged(1, 4000, 0.1, 0, 5)).toBe(5);
    expect(dragged(1, -4000, 0.1, 0, 5)).toBe(0);
  });
});
