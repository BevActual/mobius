import { expect, it } from 'vitest';
import { chartDrawing } from './chart-svg';

it('a bar chart is a row for each name with its figure, as tall as its rows; without rows it stands as columns', () => {
  const one = [{ name: 'Cost', values: [48000, 9400.5] }], names = ['Packs & more', 'Motor'];
  const rows = chartDrawing({ says: null, about: 'Cost by Item', bars: [{ name: names[0]!, value: 48000, text: '$48,000' }, { name: 'Motor', value: 9400.5, text: '$9,400.50' }] }, names, one, 'bar');
  expect(rows.svg.match(/<rect [^>]*rx="3"/g)).toHaveLength(2);
  expect(rows.svg).toContain('Packs &amp; more');
  expect(rows.svg).toContain('>$9,400.50</text>');
  const stands = chartDrawing({ says: null, about: 'Cost by Item', bars: null }, names, one, 'bar');
  expect(stands.svg).toContain('>40K<');
  expect(rows.height).toBeLessThan(stands.height);
});
