import { describe, expect, it } from 'vitest';
import { wrapText } from './design-export';
import { parseDesign, writeDesign, type DesignDoc, type DesignNode } from './design-format';
import { frameReact } from './design-react';
import { frameSvg } from './design-svg';
import { fitText, linePieces, pieces, placeLines, rangeHas, shiftRuns, startSize, styleRange, typeWords } from './design-text';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };
const TEXT = 'Book your trip today';

describe('rich text', () => {
  it('reads runs that fit the text and keeps them on save; overlapping or plain ones are dropped', () => {
    const d = read({ version: 1, styles: [], frames: [{ id: 'f', name: 'F', w: 300, h: 300, children: [
      { id: 't', type: 'text', text: TEXT, autoSize: 'width', runs: [{ from: 5, to: 9, weight: 700 }, { from: 7, to: 12, italic: true }, { from: 10, to: 14 }, { from: 15, to: 99, color: '#ff0000', decoration: 'underline' }] },
    ] }] });
    const t = d.frames[0]!.children[0]!;
    expect(t.autoSize).toBe('width');
    expect(t.runs).toEqual([{ from: 5, to: 9, weight: 700 }, { from: 15, to: 20, color: '#ff0000', decoration: 'underline' }]);
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });

  it('splits the text into pieces by run, and sets or takes off a look on a range', () => {
    let runs = styleRange(TEXT, undefined, 5, 9, { weight: 700 });
    expect(runs).toEqual([{ from: 5, to: 9, weight: 700 }]);
    runs = styleRange(TEXT, runs, 7, 14, { italic: true });
    expect(pieces(TEXT, runs).map((p) => [p.text, p.weight ?? 0, p.italic ?? false])).toEqual([['Book ', 0, false], ['yo', 700, false], ['ur', 700, true], [' trip', 0, true], [' today', 0, false]]);
    expect(rangeHas(TEXT, runs, 5, 9, 'weight', 700)).toBe(true);
    expect(rangeHas(TEXT, runs, 5, 12, 'weight', 700)).toBe(false);
    runs = styleRange(TEXT, runs, 0, TEXT.length, { weight: null, italic: null });
    expect(runs).toEqual([]);
  });

  it('moves runs with what is typed: before, inside and at the end of one', () => {
    const runs = [{ from: 5, to: 9, weight: 700 }];
    expect(shiftRuns(TEXT, 'Now book your trip today', [{ from: 5, to: 9, weight: 700 }])).toEqual([{ from: 9, to: 13, weight: 700 }]);
    expect(shiftRuns(TEXT, 'Book yoXur trip today', runs)).toEqual([{ from: 5, to: 10, weight: 700 }]);
    expect(shiftRuns(TEXT, 'Book yours trip today', runs)).toEqual([{ from: 5, to: 10, weight: 700 }]);
    expect(shiftRuns(TEXT, 'Book trip today', runs)).toBeUndefined();
    expect(shiftRuns(TEXT, 'Book, your trip today', runs)).toEqual([{ from: 6, to: 10, weight: 700 }]);
    expect(shiftRuns(TEXT, 'Go Book your trip today', [{ from: 0, to: 4, weight: 700 }])).toEqual([{ from: 0, to: 7, weight: 700 }]);
  });

  it('finds each wrapped line in the text and its pieces', () => {
    const all = pieces(TEXT, [{ from: 5, to: 14, weight: 700 }]);
    const lines = placeLines(TEXT, ['Book your', 'trip today']);
    expect(lines).toEqual([{ text: 'Book your', from: 0 }, { text: 'trip today', from: 10 }]);
    expect(linePieces(all, lines[1]!).map((p) => [p.text, p.weight ?? 0])).toEqual([['trip', 700], [' today', 0]]);
  });

  it('fits an auto-sized box to its words', () => {
    const n = { type: 'text', text: 'Hello\nWide world', w: 10, h: 10, size: 20, weight: 400, lineHeight: 1.5, autoSize: 'width' } as unknown as DesignNode;
    const m = (s: string) => s.length * 10;
    fitText(n, {}, m, (s, w) => wrapText(s, w, m));
    expect([n.w, n.h]).toEqual([101, 60]);
    n.autoSize = 'height';
    n.w = 60;
    fitText(n, {}, m, (s, w) => wrapText(s, w, m));
    expect(n.h).toBe(90);
  });

  it('gives a bold part the room it takes', () => {
    const n = { type: 'text', text: 'ab\ncde', w: 1, h: 1, size: 20, weight: 400, lineHeight: 1, autoSize: 'width', runs: [{ from: 3, to: 5, weight: 700 }] } as unknown as DesignNode;
    const m = (s: string) => s.length * 10;
    fitText(n, {}, m, (s, w) => wrapText(s, w, m), (p) => p.text.length * (p.weight === 700 ? 15 : 10));
    expect(n.w).toBe(41);
  });

  it('starts new text at a size that reads in its frame', () => {
    expect([[393, 852], [820, 1180], [1440, 900], [1920, 1080], [24, 24]].map(([w, h]) => startSize({ w: w!, h: h! }))).toEqual([20, 32, 32, 36, 12]);
  });

  it('never leaves typed words outside their box or their frame', () => {
    const m = (s: string) => s.length * 10, fit = (n: DesignNode) => fitText(n, {}, m, (s, w) => wrapText(s, w, m));
    const text = (more: object) => ({ type: 'text', text: 'Text', x: 100, y: 0, w: 41, h: 20, size: 20, weight: 400, lineHeight: 1, ...more }) as unknown as DesignNode;
    const wide = text({ autoSize: 'width' });
    typeWords(wide, { w: 400 }, 'Before: 14% of a core', fit);
    expect([wide.autoSize, wide.w, wide.h]).toEqual(['width', 211, 20]);
    // Out of the frame: it wraps, a letter's height in from the edge.
    typeWords(wide, { w: 400 }, 'Before: 14% of a core, all day long', fit);
    expect([wide.autoSize, wide.w, wide.h]).toEqual(['height', 280, 40]);
    // A box of a set size grows down when its words no longer fit, and stays as it is when they never did.
    const set = text({ w: 200 });
    typeWords(set, { w: 400 }, 'Before: 14% of a core', fit);
    expect([set.autoSize, set.w, set.h]).toEqual(['height', 200, 40]);
    const cut = text({ w: 20, h: 10 });
    typeWords(cut, { w: 400 }, 'Before', fit);
    expect([cut.autoSize, cut.h]).toEqual([undefined, 10]);
  });

  it('exports the parts set apart to SVG and React', () => {
    const d = read({ version: 1, styles: [], frames: [{ id: 'f', name: 'Card', w: 300, h: 100, children: [
      { id: 't', type: 'text', name: 'Title', x: 0, y: 0, w: 300, h: 40, text: TEXT, runs: [{ from: 5, to: 9, weight: 700, color: '#ff0000' }] },
    ] }] });
    const svg = frameSvg(d, d.frames[0]!, {}, (s) => s.length * 8);
    expect(svg).toContain('<tspan x="0" y="10">Book <tspan font-weight="700" fill="#ff0000">your</tspan> trip today</tspan>');
    expect(frameReact(d, d.frames[0]!).text).toContain(`{"Book "}<span style={{ fontWeight: 700, color: '#ff0000' }}>{"your"}</span>{" trip today"}`);
  });
});
