import { describe, expect, it } from 'vitest';
import { blankSlide, changedSlides, chartTable, parseDeck, tableChart, writeDeck } from './slides-format';

const DECK = `<!-- style: warm -->
### Offsite 2027
# Lisbon, together
Notes: Welcome everyone, 30 seconds.

---

### Why
## Plan next year in one place
- Three days, eight people
- No laptops on day two

Keep it short and friendly.

Notes:
Keep it short.
`;

describe('decks', () => {
  it('read kicker, title, bullets, text, style and notes from Markdown', () => {
    const [a, b] = parseDeck(DECK);
    expect(a).toEqual({ ...blankSlide(), style: 'warm', kicker: 'Offsite 2027', title: 'Lisbon, together', bullets: [], text: '', notes: 'Welcome everyone, 30 seconds.' });
    expect(b).toEqual({ ...blankSlide(), style: 'light', kicker: 'Why', title: 'Plan next year in one place', bullets: ['Three days, eight people', 'No laptops on day two'], text: 'Keep it short and friendly.', notes: 'Keep it short.' });
  });
  it('write back what they read, and an empty file is one blank slide', () => {
    const slides = parseDeck(DECK);
    expect(parseDeck(writeDeck(slides))).toEqual(slides);
    expect(writeDeck(slides)).toContain('<!-- style: warm -->\n### Offsite 2027\n## Lisbon, together\n\nNotes:\nWelcome everyone, 30 seconds.\n\n---\n\n### Why');
    expect(parseDeck('')).toHaveLength(1);
    const withBlank = writeDeck([...slides, blankSlide()]);
    expect(withBlank.endsWith('---\n\n<!-- slide -->\n')).toBe(true);
    expect(parseDeck(withBlank)).toHaveLength(3);
  });
  it('find the slides a turn added or changed', () => {
    const before = parseDeck(DECK);
    const after = [...before.slice(0, 1), { ...before[1]!, title: 'Plan 2027 together' }, { ...blankSlide(), kicker: 'Agenda', title: 'Three days' }];
    expect([...changedSlides(before, after)]).toEqual([1, 2]);
  });
});

describe('pictures, skipped slides and transitions', () => {
  const deck = '<!-- style: dark -->\n<!-- skip -->\n<!-- transition: push -->\n## Site visit\n\n![](Kickoff%20files/site.jpg)\n\n---\n\n## Next\n';
  it('reads them from comments and an image line, and writes them back the same', () => {
    const [first, second] = parseDeck(deck);
    expect(first).toMatchObject({ style: 'dark', skip: true, transition: 'push', title: 'Site visit', picture: 'Kickoff%20files/site.jpg', text: '' });
    expect(second).toMatchObject({ skip: false, transition: 'dissolve', picture: '' });
    expect(writeDeck(parseDeck(deck))).toBe(deck);
  });
  it('leaves an unknown transition as Dissolve and writes nothing for the defaults', () => {
    const [slide] = parseDeck('<!-- transition: spin -->\n## A');
    expect(slide!.transition).toBe('dissolve');
    expect(writeDeck([slide!])).toBe('## A\n');
  });
});

describe('free boxes', () => {
  const deck = '## Doors\n\n<!-- box: {"kind":"text","x":10,"y":70,"w":40,"h":12,"text":"Doors at 9 -- sharp","size":2} -->\n<!-- box: {"kind":"rect","x":60,"y":20,"w":30,"h":30,"fill":"#ffcc00"} -->\n\nNotes:\nPoint at the box.\n';
  it('reads text boxes and shapes in order, back to front, and writes them back the same', () => {
    const [slide] = parseDeck(deck);
    expect(slide!.boxes).toEqual([
      { kind: 'text', x: 10, y: 70, w: 40, h: 12, text: 'Doors at 9 -- sharp', size: 2 },
      { kind: 'rect', x: 60, y: 20, w: 30, h: 30, fill: '#ffcc00' },
    ]);
    expect(slide!.notes).toBe('Point at the box.');
    const written = writeDeck(parseDeck(deck));
    // "--" inside the words is escaped, so the comment cannot end early; it reads back the same.
    expect(written).not.toContain('9 --');
    expect(parseDeck(written)[0]!.boxes).toEqual(slide!.boxes);
  });
  it('drops boxes it cannot read and keeps numbers and colours sane', () => {
    const [slide] = parseDeck('## A\n<!-- box: {"kind":"star","x":1} -->\n<!-- box: not json -->\n<!-- box: {"kind":"ellipse","x":"5","y":999,"w":-4,"h":10,"fill":"red","flip":true,"extra":1} -->');
    expect(slide!.boxes).toEqual([{ kind: 'ellipse', x: 10, y: 150, w: 0, h: 10 }]);
  });
});

describe('charts', () => {
  it('reads a chart box, keeps its numbers safe, and writes it back', () => {
    const [slide] = parseDeck('## Sales\n<!-- box: {"kind":"chart","x":20,"y":20,"w":60,"h":60,"fill":"#ff0000","chart":{"type":"pie","labels":["A","B","C"],"series":[{"name":"Share","values":[1,"x",3,9]}]}} -->');
    expect(slide!.boxes).toEqual([{ kind: 'chart', x: 20, y: 20, w: 60, h: 60, chart: { type: 'pie', labels: ['A', 'B', 'C'], series: [{ name: 'Share', values: [1, null, 3] }] } }]);
    expect(parseDeck(writeDeck([slide!]))[0]!.boxes).toEqual(slide!.boxes);
    // A chart with nothing to draw is no chart.
    expect(parseDeck('<!-- box: {"kind":"chart","x":1,"y":1,"w":1,"h":1,"chart":{"labels":[],"series":[]}} -->')[0]!.boxes).toEqual([]);
  });
  it('turns a pasted table into numbers and back', () => {
    const chart = tableChart('\tSales\tCosts\nQ1\t12\t$1,000\nQ2\t18\t\n', 'line')!;
    expect(chart).toEqual({ type: 'line', labels: ['Q1', 'Q2'], series: [{ name: 'Sales', values: [12, 18] }, { name: 'Costs', values: [1000, null] }] });
    expect(tableChart(chartTable(chart), 'line')).toEqual(chart);
    expect(tableChart('Month,Visits\nJan,40\nFeb,55', 'column')!.series[0]).toEqual({ name: 'Visits', values: [40, 55] });
    expect(tableChart('just words', 'column')).toBeNull();
  });
});
