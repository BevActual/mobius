import { describe, expect, it } from 'vitest';
import { blankSlide, changedSlides, newOnSlide, slideBefore, cellsChart, chartCells, titleAtTop, chartTable, defaultTheme, parseDeck, parseTheme, tableBox, tableChart, writeDeck, wideBox } from './slides-format';
import { inkOn, themeVars } from './slides-theme';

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
  it('keep a picture behind a slide as a line of its own, and only a link into the deck\'s files', () => {
    const [slide] = parseDeck('<!-- style: dark -->\n<!-- background: Deck%20files/sky.jpg -->\n## Over a photo');
    expect(slide).toEqual({ ...blankSlide(), style: 'dark', title: 'Over a photo', background: 'Deck%20files/sky.jpg' });
    expect(writeDeck([slide!])).toBe('<!-- style: dark -->\n<!-- background: Deck%20files/sky.jpg -->\n## Over a photo\n');
    // An address, a way out of the folder or a file that is not a picture is not kept.
    for (const bad of ['https://example.com/a.png', '../a.png', 'notes.txt']) expect(parseDeck(`<!-- background: ${bad} -->\n## X`)[0]!.background).toBeUndefined();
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
  it('drops boxes it cannot read and keeps numbers and colors sane', () => {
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

describe('deck theme', () => {
  it('is left out for the default, so a plain deck stays plain', () => {
    const deck = writeDeck([{ ...blankSlide(), title: 'One' }], defaultTheme());
    expect(deck).toBe('## One\n');
    expect(parseTheme(deck)).toEqual(defaultTheme());
  });
  it('is written before the first slide and read back, without becoming a slide or its text', () => {
    const theme = { palette: 'ocean' as const, heading: 'serif' as const, body: 'sans' as const, accent: '#0a84ff' };
    const deck = writeDeck([{ ...blankSlide(), title: 'One' }, { ...blankSlide(), title: 'Two' }], theme);
    expect(deck.split('\n')[0]).toBe('<!-- theme: {"palette":"ocean","heading":"serif","accent":"#0a84ff"} -->');
    expect(parseTheme(deck)).toEqual(theme);
    const slides = parseDeck(deck);
    expect(slides.map((s) => s.title)).toEqual(['One', 'Two']);
    expect(slides[0]!.text).toBe('');
  });
  it('keeps the time set for the talk, within reason', () => {
    const deck = writeDeck([{ ...blankSlide(), title: 'One' }], { ...defaultTheme(), minutes: 10 });
    expect(deck.split('\n')[0]).toBe('<!-- theme: {"minutes":10} -->');
    expect(parseTheme(deck).minutes).toBe(10);
    expect(parseTheme('<!-- theme: {"minutes":0} -->').minutes).toBeUndefined();
    expect(parseTheme('<!-- theme: {"minutes":99999} -->').minutes).toBe(600);
  });
  it('keeps the font of a box, where it has words', () => {
    const box = (json: string) => parseDeck(`# A\n\n<!-- box: ${json} -->\n`)[0]!.boxes[0]!;
    expect(box('{"kind":"text","text":"Hi","font":"serif"}').font).toBe('serif');
    expect(box('{"kind":"text","text":"Hi","font":"Comic"}').font).toBeUndefined();
    expect(box('{"kind":"line","font":"serif"}').font).toBeUndefined();
  });
  it('drops what it does not know and keeps the rest', () => {
    expect(parseTheme('<!-- theme: {"palette":"neon","heading":"mono","accent":"red"} -->\n# A')).toEqual({ palette: 'classic', heading: 'mono', body: 'sans' });
    expect(parseTheme('<!-- theme: {nope} -->')).toEqual(defaultTheme());
  });
  it('alone before a --- makes no empty slide', () => {
    expect(parseDeck('<!-- theme: {"palette":"mono"} -->\n---\n# A\n').length).toBe(1);
  });
});

describe('theme colors', () => {
  it('puts dark words on a light accent and white on a dark one', () => {
    expect(inkOn('#ffcc00')).toBe('#111111');
    expect(inkOn('#5856d6')).toBe('#ffffff');
  });
  it('sets every style and both fonts as variables', () => {
    const vars = themeVars({ palette: 'paper', heading: 'serif', body: 'mono', accent: '#30a46c' }) as Record<string, string>;
    expect(vars['--slide-light-bg']).toBe('#ffffff');
    expect(vars['--slide-accent-bg']).toContain('#30a46c');
    expect(vars['--slide-heading-font']).toContain('serif');
    expect(vars['--slide-body-font']).toBe('var(--font-mono)');
  });
});

describe('builds', () => {
  it('a slide that builds keeps its line, and a slide that does not writes none', () => {
    const deck = '<!-- build -->\n## Plan\n- One\n- Two\n\n---\n\n## Plain\n- Three\n';
    const slides = parseDeck(deck);
    expect(slides.map((s) => Boolean(s.build))).toEqual([true, false]);
    expect(writeDeck(slides)).toBe(deck);
  });
});

describe('videos', () => {
  it('keeps a clip box to one of the deck’s own files, with its playback choices', async () => {
    const { readBox, writeBox } = await import('./slides-format');
    const box = readBox('{"kind":"video","x":26,"y":26,"w":48,"h":48,"src":"Deck%20files/demo.mp4","autoplay":true,"loop":"yes","fill":"#ff0000","text":"x"}');
    expect(box).toEqual({ kind: 'video', x: 26, y: 26, w: 48, h: 48, src: 'Deck%20files/demo.mp4', autoplay: true });
    expect(readBox(writeBox(box!).slice('<!-- box: '.length, -' -->'.length))).toEqual(box);
    for (const src of ['https://example.com/a.mp4', '/etc/a.mp4', 'Deck files/../../a.mp4', 'Deck files/a.exe', '', undefined]) {
      expect(readBox(JSON.stringify({ kind: 'video', x: 1, y: 1, w: 1, h: 1, src }))).toBeNull();
    }
  });
});

describe('pictures in boxes', () => {
  it('keeps a picture box to one of the deck’s own files, with no words or colors', async () => {
    const { readBox, writeBox, parseDeck, writeDeck } = await import('./slides-format');
    const box = readBox('{"kind":"picture","x":30,"y":25,"w":40,"h":50,"src":"Deck%20files/logo.png","fill":"#ff0000","text":"x","size":2}');
    expect(box).toEqual({ kind: 'picture', x: 30, y: 25, w: 40, h: 50, src: 'Deck%20files/logo.png' });
    expect(readBox(writeBox(box!).slice('<!-- box: '.length, -' -->'.length))).toEqual(box);
    for (const src of ['https://example.com/a.png', '/etc/a.png', 'Deck files/../../a.png', 'Deck files/a.mp4', '', undefined]) {
      expect(readBox(JSON.stringify({ kind: 'picture', x: 1, y: 1, w: 1, h: 1, src }))).toBeNull();
    }
    // Beside the slide's own picture in the file, each where it is written.
    const deck = `## Two views\n\n![](Deck%20files/photo.png)\n\n${writeBox(box!)}\n`;
    expect(writeDeck(parseDeck(deck))).toBe(deck);
  });
});

describe('tables', () => {
  it('from another app are as big as the slide has room for', () => {
    const of = (rows: number, cols: number) => tableBox({ header: true, rows: Array.from({ length: rows }, () => Array<string>(cols).fill('1,200')) });
    expect([of(3, 2).size, of(12, 3).size, of(20, 10).size]).toEqual([1.8, 1.04, 0.62]);
    for (const b of [of(3, 2), of(20, 10)]) expect(b.y + b.h).toBeLessThanOrEqual(94);
  });
  it('reads a table box safely and writes it back', async () => {
    const { readBox, writeBox, textTable, tableText } = await import('./slides-format');
    const box = readBox('{"kind":"table","x":10,"y":20,"w":60,"h":40,"text":"x","table":{"rows":[["Day","Where"],["Mon"]]}}');
    expect(box).toEqual({ kind: 'table', x: 10, y: 20, w: 60, h: 40, table: { header: true, rows: [['Day', 'Where'], ['Mon', '']] } });
    expect(readBox(writeBox(box!).slice('<!-- box: '.length, -' -->'.length))).toEqual(box);
    expect(readBox('{"kind":"table","x":1,"y":1,"w":1,"h":1,"table":{"rows":[]}}')).toBeNull();
    // Pasted, a table stops at 20 rows of 10; one already longer than that keeps its size.
    const big = { rows: Array.from({ length: 30 }, () => Array.from({ length: 14 }, () => 'a')), header: false };
    const pasted = textTable(tableText(big), false)!;
    expect([pasted.rows.length, pasted.rows[0]!.length, pasted.header]).toEqual([20, 10, false]);
    expect(textTable(tableText(big), false, big)).toEqual(big);
  });
  it('pastes cells and adds or takes out rows and columns', async () => {
    const { textTable, tableText, reshapeTable } = await import('./slides-format');
    const t = textTable('Day\tWhere\nMon\tLisbon\n', true)!;
    expect(t.rows).toEqual([['Day', 'Where'], ['Mon', 'Lisbon']]);
    expect(tableText(t)).toBe('Day\tWhere\nMon\tLisbon');
    expect(textTable('a, b\nc', false)!.rows).toEqual([['a', 'b'], ['c', '']]);
    expect(reshapeTable(t, { add: 'row', at: 1 }).rows).toEqual([['Day', 'Where'], ['', ''], ['Mon', 'Lisbon']]);
    expect(reshapeTable(t, { add: 'column', at: 2 }).rows[1]).toEqual(['Mon', 'Lisbon', '']);
    expect(reshapeTable(t, { remove: 'column', at: 0 }).rows).toEqual([['Where'], ['Lisbon']]);
    expect(reshapeTable({ rows: [['a']], header: true }, { remove: 'row', at: 0 }).rows).toEqual([['a']]);
  });
});

describe('newOnSlide', () => {
  it('names every part of a new slide, and only the changed parts of one that was there', () => {
    const [was] = parseDeck('### Agenda\n## Three days\n- Arrive\n- Plan\n');
    const [now] = parseDeck('### Agenda\n## Four days\n- Arrive\n- Walk\n- Plan\n');
    expect(newOnSlide(null, was!)).toMatchObject({ kicker: true, title: true, text: false, picture: false, bullets: [0, 1], boxes: [] });
    expect(newOnSlide(was!, now!)).toMatchObject({ kicker: false, title: true, bullets: [1] });
  });
});

describe('slideBefore', () => {
  it('pairs a slide with the one it was, also when others came in beside it', () => {
    const was = parseDeck('## One\n\n---\n\n## Two\n- a\n');
    const now = parseDeck('## New\n\n---\n\n## One\n\n---\n\n## Two\n- a\n- b\n');
    expect([0, 1, 2].map((i) => slideBefore(was, now, i)?.title ?? null)).toEqual([null, 'One', 'Two']);
    expect(slideBefore(was, parseDeck('## One\n\n---\n\n## Three\n'), 1)?.title).toBe('Two');
  });
});

it('a deck with more in it than Slides lets a person type is written back whole', () => {
  const long = 'word '.repeat(600).trim();
  const boxes = [
    { kind: 'text', x: 10, y: 10, w: 50, h: 20, text: long },
    { kind: 'table', x: 10, y: 40, w: 50, h: 20, table: { rows: Array.from({ length: 30 }, () => Array.from({ length: 14 }, () => long)), header: true } },
    { kind: 'chart', x: 10, y: 60, w: 50, h: 20, chart: { type: 'line', labels: Array.from({ length: 90 }, () => long), series: Array.from({ length: 12 }, () => ({ name: long, values: Array.from({ length: 90 }, (_, n) => n) })) } },
  ];
  const text = `## One\n\n${boxes.map((b) => `<!-- box: ${JSON.stringify(b)} -->`).join('\n')}\n`;
  const [slide] = parseDeck(text);
  expect(slide!.boxes).toEqual(boxes);
  expect(parseDeck(writeDeck([{ ...slide!, title: 'Two' }]))[0]!.boxes).toEqual(boxes);
  const chart = slide!.boxes[2]!.chart!;
  expect(tableChart(chartTable(chart), 'line', chart)).toEqual(chart);
});

it('a chart\'s cells become its numbers, without the rows and columns left empty', () => {
  const chart = cellsChart([['', 'Before', '', 'After', ''], ['Code', '25', '', '8', ''], ['', '', '', '', ''], ['Tasks', '14', '', '', '']], 'column')!;
  expect(chart).toEqual({ type: 'column', labels: ['Code', 'Tasks'], series: [{ name: 'Before', values: [25, 14] }, { name: 'After', values: [8, null] }] });
  expect(cellsChart(chartCells(chart), 'column', chart)).toEqual(chart);
  expect(cellsChart([['', 'Before'], ['', '']], 'column')).toBeNull();
});

it('the places for words make way for a chart before anything is typed in them', () => {
  const [slide] = parseDeck('<!-- box: {"kind":"chart","x":20,"y":28,"w":60,"h":62,"chart":{"labels":["a"],"series":[{"name":"s","values":[1]}]}} -->');
  expect(titleAtTop(slide!)).toBe(true);
  expect(titleAtTop({ ...slide!, text: 'A line' })).toBe(false);
  expect(titleAtTop(blankSlide())).toBe(false);
});

it('a diagram stands whole under the title, where the place for a picture would cut its ends off', () => {
  const s = { ...blankSlide(), title: 'How we work' };
  const box = wideBox(s, 'a.png', 3.7)!;
  expect(box.w / box.h * (16 / 9)).toBeCloseTo(3.7, 1);
  expect([box.w, box.y >= 32, box.y + box.h <= 94, titleAtTop({ ...s, boxes: [box] })]).toEqual([88, true, true, true]);
  for (const ratio of [2, 30]) { const b = wideBox(s, 'a.png', ratio)!; expect([b.y >= 32, b.y + b.h <= 95, titleAtTop({ ...s, boxes: [b] })], String(ratio)).toEqual([true, true, true]); }
  expect([wideBox(s, 'a.png', 1.5), wideBox({ ...s, bullets: ['One'] }, 'a.png', 3), wideBox({ ...s, picture: 'b.png' }, 'a.png', 3)]).toEqual([null, null, null]);
});
