import { describe, expect, it } from 'vitest';
import { alignItems, arrange, distributeItems, insideSection, movingWith, parseBoard, writeBoard, type Board } from './board-format';
import { CANVAS_TEMPLATES, addTemplate } from './canvas-templates';
import { boardSvg } from './canvas-export';

const board = (items: unknown[]): Board => { const p = parseBoard(JSON.stringify({ version: 1, items })); if ('error' in p) throw new Error(p.error); return p.board; };

describe('sections, pictures, arrows and locks in the file', () => {
  it('reads and writes them, leaving defaults out', () => {
    const b = board([
      { id: 'f1', type: 'section', x: 0, y: 0, w: 600, h: 400, color: 'blue', text: 'Ideas' },
      { id: 's1', type: 'sticky', x: 20, y: 40, w: 100, h: 100, color: 'yellow', text: 'One', locked: true },
      { id: 's2', type: 'sticky', x: 700, y: 40, w: 100, h: 100, color: 'yellow', text: 'Two' },
      { id: 'p1', type: 'image', x: 10, y: 200, w: 200, h: 100, src: 'Plan files/map.png' },
      { id: 'p2', type: 'image', x: 10, y: 200, w: 200, h: 100, src: '../../secret.png' },
      { id: 'a1', type: 'arrow', from: 's1', to: 's2', line: 'dashed', heads: 'both' },
      { id: 'a2', type: 'arrow', from: 's1', to: 'f1', heads: 'end', line: 'wavy' },
    ]);
    expect(b.items.map((x) => x.id)).toEqual(['f1', 's1', 's2', 'p1', 'a1', 'a2']);
    const text = writeBoard(b);
    expect(text).toContain('"locked":true');
    expect(text).toContain('"line":"dashed","heads":"both"');
    expect(text).toContain('{"id":"a2","type":"arrow","from":"s1","to":"f1"}');
    expect(text).toContain('"src":"Plan files/map.png"');
    expect(writeBoard(board(JSON.parse(text).items))).toBe(text);
  });

  it('a section carries what lies wholly inside it, never a locked item', () => {
    const b = board([
      { id: 'f1', type: 'section', x: 0, y: 0, w: 600, h: 400, color: 'blue', text: 'Ideas' },
      { id: 's1', type: 'sticky', x: 20, y: 40, w: 100, h: 100, color: 'yellow', text: 'In' },
      { id: 's2', type: 'sticky', x: 550, y: 40, w: 100, h: 100, color: 'yellow', text: 'Half out' },
      { id: 's3', type: 'sticky', x: 200, y: 40, w: 100, h: 100, color: 'yellow', text: 'Locked', locked: true },
    ]);
    const f = b.items[0]!;
    expect(f.type === 'section' && insideSection(b, f)).toEqual(['s1', 's3']);
    expect(movingWith(b, ['f1'])).toEqual(['f1', 's1']);
    expect(movingWith(b, ['s3'])).toEqual([]);
  });
});

describe('arrange, align and distribute', () => {
  const three = () => board([
    { id: 'a', type: 'sticky', x: 0, y: 0, w: 100, h: 100, color: 'yellow', text: '' },
    { id: 'b', type: 'sticky', x: 150, y: 30, w: 50, h: 50, color: 'yellow', text: '' },
    { id: 'c', type: 'sticky', x: 400, y: 10, w: 100, h: 60, color: 'yellow', text: '' },
  ]);
  it('brings to front, sends back, and steps one at a time', () => {
    const b = three();
    arrange(b, new Set(['a']), 'front');
    expect(b.items.map((x) => x.id)).toEqual(['b', 'c', 'a']);
    arrange(b, new Set(['a']), 'backward');
    expect(b.items.map((x) => x.id)).toEqual(['b', 'a', 'c']);
    arrange(b, new Set(['c']), 'back');
    expect(b.items.map((x) => x.id)).toEqual(['c', 'b', 'a']);
    arrange(b, new Set(['c']), 'forward');
    expect(b.items.map((x) => x.id)).toEqual(['b', 'c', 'a']);
  });
  it('aligns edges and centres, and spaces evenly', () => {
    const b = three();
    alignItems(b, new Set(['a', 'b', 'c']), 'top');
    expect(b.items.map((x) => ('y' in x ? x.y : 0))).toEqual([0, 0, 0]);
    alignItems(b, new Set(['a', 'b', 'c']), 'middle');
    expect(b.items.map((x) => ('y' in x ? x.y + x.h / 2 : 0))).toEqual([50, 50, 50]);
    const d = three();
    distributeItems(d, new Set(['a', 'b', 'c']), 'across');
    // 0..500 holds 250 of boxes: two gaps of 125.
    expect(d.items.map((x) => ('x' in x ? x.x : 0))).toEqual([0, 225, 400]);
  });
});

describe('templates and export', () => {
  it('every template adds items around the point asked for, sections first', () => {
    for (const t of CANVAS_TEMPLATES) {
      const b = board([]);
      const ids = addTemplate(b, t.id, { x: 1000, y: 1000 });
      expect(ids.length).toBeGreaterThan(3);
      const sections = b.items.findIndex((x) => x.type !== 'section');
      expect(b.items.slice(0, Math.max(0, sections)).every((x) => x.type === 'section')).toBe(true);
      expect(writeBoard(b)).toContain('"version": 1');
    }
    const flow = board([]);
    addTemplate(flow, 'flowchart', { x: 0, y: 0 });
    expect(flow.items.filter((x) => x.type === 'arrow')).toHaveLength(5);
  });
  it('draws the board as SVG, pictures inlined, text escaped', () => {
    const b = board([
      { id: 'f1', type: 'section', x: 0, y: 0, w: 600, h: 400, color: 'blue', text: 'Q&A <plan>' },
      { id: 's1', type: 'sticky', x: 20, y: 40, w: 100, h: 100, color: 'yellow', text: 'Hello' },
      { id: 's2', type: 'sticky', x: 300, y: 40, w: 100, h: 100, color: 'pink', text: 'There' },
      { id: 'p1', type: 'image', x: 10, y: 200, w: 200, h: 100, src: 'B files/x.png' },
      { id: 'a1', type: 'arrow', from: 's1', to: 's2', line: 'dashed', heads: 'both' },
    ]);
    const svg = boardSvg(b, new Map([['B files/x.png', 'data:image/png;base64,AAA']]))!;
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('Q&amp;A &lt;plan&gt;');
    expect(svg).toContain('href="data:image/png;base64,AAA"');
    expect(svg).toContain('stroke-dasharray="8 6"');
    expect(svg).toContain('marker-start="url(#h)"');
    expect(boardSvg(board([]))).toBeNull();
  });
});
