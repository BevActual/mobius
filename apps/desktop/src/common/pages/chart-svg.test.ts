import { expect, it } from 'vitest';
import { barRows, chartDrawing } from './chart-svg';

it('a bar chart is a row for each name with its figure, as tall as its rows; what bars can’t show stands as columns', () => {
  const one = [{ name: 'Cost', values: [48000, 9400.5, null] }];
  const rows = barRows(['Packs & more', 'Motor', 'None yet'], one, 688)!;
  expect(rows.marks.match(/<rect/g)).toHaveLength(2);
  expect(rows.marks).toContain('Packs &amp; more');
  expect(rows.marks).toContain('>9,400.5</text>');
  expect(chartDrawing('Cost by Item', ['Packs', 'Motor', 'None yet'], one, 'bar').height).toBeLessThan(chartDrawing('Cost by Item', ['Packs', 'Motor', 'None yet'], one, 'column').height);
  expect(barRows(['A', 'B'], [{ name: 'Left', values: [1, -2] }], 688)).toBeNull();
  expect(barRows(['A'], [...one, ...one], 688)).toBeNull();
});
